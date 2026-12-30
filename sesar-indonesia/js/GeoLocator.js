// Lokasi pengguna + sesar & megathrust terdekat.
// Muat setelah skrip utama peta (memakai `map`, `searchableFeatures`, `focusFeature`).
(() => {
  const locationLayer = L.layerGroup().addTo(map);
  const RAD = Math.PI / 180;
  const R = 6371; // km

  // Titik terdekat pada ruas a-b, dalam proyeksi datar berpusat di pengguna.
  // Koordinat GeoJSON: [lng, lat]
  function nearestOnSegment(user, a, b) {
    const k = Math.cos(user.lat * RAD);
    const ax = (a[0] - user.lng) * k, ay = a[1] - user.lat;
    const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    const point = L.latLng(a[1] + t * (b[1] - a[1]), a[0] + t * (b[0] - a[0]));
    return { point, km: map.distance(user, point) / 1000 };
  }

  function insideRing(user, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > user.lat) !== (yj > user.lat) &&
          user.lng < (xj - xi) * (user.lat - yi) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function nearestOnGeometry(user, g) {
    let best = { km: Infinity, point: null };
    const keep = c => { if (c.km < best.km) best = c; };
    const line = pts => {
      for (let i = 1; i < pts.length; i++) {
        keep(nearestOnSegment(user, pts[i - 1], pts[i]));
      }
    };
    const polygon = rings => {
      const inOuter = insideRing(user, rings[0]);
      const inHole = rings.slice(1).some(r => insideRing(user, r));
      if (inOuter && !inHole) keep({ km: 0, point: user });
      else rings.forEach(line);
    };

    if (!g) return best;
    if (g.type === "LineString") line(g.coordinates);
    else if (g.type === "MultiLineString") g.coordinates.forEach(line);
    else if (g.type === "Polygon") polygon(g.coordinates);
    else if (g.type === "MultiPolygon") g.coordinates.forEach(polygon);
    else if (g.type === "GeometryCollection") {
      g.geometries.forEach(x => keep(nearestOnGeometry(user, x)));
    }
    return best;
  }

  function findNearest(user, type) {
    let best = null;
    for (const item of searchableFeatures) {
      if (item.type !== type) continue;
      const result = nearestOnGeometry(user, item.feature.geometry);
      if (result.point && (!best || result.km < best.km)) {
        best = { ...result, item };
      }
    }
    return best;
  }

  // ---------- Tombol dan panel ----------
  const control = L.control({ position: "bottomright" });
  let button, panel;

  control.onAdd = () => {
    const box = L.DomUtil.create("div");
    box.style.cssText =
      "background:#fff;color:#334155;padding:8px;border-radius:8px;" +
      "box-shadow:0 2px 10px #0002;max-width:220px;font-size:12px;line-height:1.5";

    panel = L.DomUtil.create("div", "", box);
    panel.setAttribute("aria-live", "polite");

    button = L.DomUtil.create("button", "", box);
    button.type = "button";
    button.textContent = "Lokasi saya";
    button.style.cssText =
      "width:100%;min-height:36px;border:1px solid #cbd5e1;border-radius:6px;" +
      "background:#fff;color:#334155;font:inherit;font-weight:600;cursor:pointer";

    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    L.DomEvent.on(button, "click", locate);
    return box;
  };
  control.addTo(map);

  function addText(text) {
    const div = document.createElement("div");
    div.textContent = text;
    div.style.marginBottom = "6px";
    panel.appendChild(div);
    return div;
  }

  function addResult(user, type, color) {
    const found = findNearest(user, type);
    if (!found) {
      addText(`Data ${type.toLowerCase()} belum tersedia.`);
      return null;
    }

    const distance = found.km === 0
      ? "Anda berada di dalam zona ini"
      : `± ${found.km.toFixed(found.km < 10 ? 1 : 0)} km`;

    const row = addText(`${type} terdekat: ${found.item.name} (${distance})`);
    row.style.cssText += `border-left:4px solid ${color};padding-left:6px;cursor:pointer`;
    row.onclick = () => focusFeature(found.item);

    if (found.km > 0) {
      L.polyline([user, found.point], { color, weight: 2, dashArray: "6 6" })
        .addTo(locationLayer);
    }
    return found.point;
  }

  function locate() {
    panel.replaceChildren();
    if (!navigator.geolocation) {
      addText("Browser ini tidak mendukung lokasi.");
      return;
    }

    button.disabled = true;
    button.textContent = "Mencari lokasi...";
    const done = () => {
      button.disabled = false;
      button.textContent = "Lokasi saya";
    };

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        done();
        const user = L.latLng(coords.latitude, coords.longitude);
        locationLayer.clearLayers();

        L.circle(user, { radius: coords.accuracy, weight: 1, interactive: false })
          .addTo(locationLayer);
        L.circleMarker(user, {
          radius: 7, color: "#fff", weight: 2, fillColor: "#2563eb", fillOpacity: 1
        }).bindTooltip("Lokasi Anda").addTo(locationLayer);

        const points = [
          user,
          addResult(user, "Sesar", "#ff9900"),
          addResult(user, "Megathrust", "#dc2626")
        ].filter(Boolean);

        addText("Merupakan jarak lokasi anda saat ini dengan sesar/megathrust aktif di sekitar anda.");
        map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 10 });
      },
      error => {
        done();
        addText(error.code === 1
          ? "Izin lokasi ditolak. Aktifkan di pengaturan browser."
          : "Lokasi tidak ditemukan. Coba lagi.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }
})();
