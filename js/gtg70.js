/* GTG70 (White bus): shared by the sign-up, student, driver and admin pages.
   If you change the stops here, change the same list in server/gtg70.js. */
(function (w) {
  var STOPS = ['Banth (Nawab Marque)', 'Area Gate', 'Ram Talai Chowk', 'Larri Adda', 'GTS Chowk', 'Eid Gah', 'Jattu aqall',
    'Service Mor', 'Shadman colony', 'Usman Plaza', 'Jail Chowk', 'Taimoor Chowk', 'Airport Chowk', 'Model Town',
    'Purani Chungi', 'Kachehri Chowk', 'Bakar Khana Pulli', 'Beo Wali', 'Sook Kalan', 'Kala Chak'];
  var G = { STOPS: STOPS, NAME: 'GTG70 (White bus)', NUMBER: 'GTG70', ROUTE: 'GTG-70', data: null, cbs: [] };
  G.stopLabel = function (i) { return i == null || i === '' || !STOPS[i] ? 'Not selected' : 'R' + (+i + 1) + ' · ' + STOPS[i]; };
  G.complaintLabel = function (i) { return 'GTG70 · ' + STOPS[i] + ' R' + (i + 1); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  G.esc = esc;
  G.next = function (d) { return !d || d.next == null ? '-' : STOPS[d.next]; };
  G.status = function (d) { return d && d.moving ? 'On route' : 'Stopped'; };

  /* stops in the order the bus visits them, with done / current marks */
  G.progress = function (d, extra) {
    var order = d && d.order || STOPS.map(function (_, i) { return i; }), reached = d ? d.reached : -1;
    return order.map(function (i, k) {
      return { i: i, name: STOPS[i], done: k <= reached, cur: !!d && d.next === i, note: extra ? extra(i) : '' };
    });
  };

  /* live data from the server every 3 seconds */
  G.watch = function (cb) {
    G.cbs.push(cb); if (G.data) cb(G.data);
    if (G.stop) return;
    G.stop = SRF.watchBuses(function (d) { if (!d || !d.bus) return; G.data = d; G.cbs.forEach(function (f) { try { f(d); } catch (e) { console.error(e); } }); });
  };

  /* ---------- map: Google Maps when the key works, otherwise OpenStreetMap (no key) ---------- */
  var CENTRE = [32.572, 74.079];   /* Gujrat: only the first view, before any position is known */
  function load(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  function leaflet(el) {
    var c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
    return load('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js').then(function () {
      var L = w.L, m = L.map(el, { preferCanvas: true }).setView(CENTRE, 13), layer = L.layerGroup().addTo(m), bus = null, fitted = false;
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
      return {
        draw: function (d, mine) {
          layer.clearLayers(); var pts = [];
          d.stops.forEach(function (s, i) { if (s.lat == null) return; pts.push([s.lat, s.lng]);
            L.circleMarker([s.lat, s.lng], { radius: i === mine ? 8 : 5, color: '#f0d98f', weight: 2, fillColor: i === mine ? '#dcb868' : '#081a3d', fillOpacity: 1 }).bindTooltip(esc(G.stopLabel(i))).addTo(layer); });
          if (d.lat != null) { pts.push([d.lat, d.lng]);
            if (!bus) bus = L.marker([d.lat, d.lng], { icon: L.divIcon({ className: '', iconSize: null, html: '<div style="background:#fff;color:#0a1a36;font:700 11px Inter,sans-serif;padding:3px 7px;border-radius:6px;border:2px solid #dcb868;white-space:nowrap">GTG70</div>' }) }).addTo(m);
            bus.setLatLng([d.lat, d.lng]); }
          else if (bus) { bus.remove(); bus = null; }
          if (!fitted && pts.length) { fitted = true; m.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); }
        },
        resize: function () { m.invalidateSize(); }
      };
    });
  }
  function google_(el) {
    var key = w.GOOGLE_MAPS_KEY;
    if (!key || key.indexOf('PASTE') >= 0) return Promise.reject();
    return new Promise(function (ok, no) {
      w.__gtgMap = ok; w.gm_authFailure = function () { el.innerHTML = ''; el.removeAttribute('style'); G.map(el, G.mine, true); };
      load('https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&callback=__gtgMap').catch(no);
    }).then(function () {
      var g = w.google.maps, m = new g.Map(el, { center: { lat: CENTRE[0], lng: CENTRE[1] }, zoom: 13, disableDefaultUI: true, zoomControl: true }), marks = [], bus = null, fitted = false;
      return {
        draw: function (d, mine) {
          marks.forEach(function (x) { x.setMap(null); }); marks = []; var b = new g.LatLngBounds(), any = false;
          d.stops.forEach(function (s, i) { if (s.lat == null) return; var p = { lat: s.lat, lng: s.lng }; b.extend(p); any = true;
            marks.push(new g.Marker({ map: m, position: p, title: G.stopLabel(i), icon: { path: g.SymbolPath.CIRCLE, scale: i === mine ? 9 : 6, fillColor: i === mine ? '#dcb868' : '#081a3d', fillOpacity: 1, strokeColor: '#f0d98f', strokeWeight: 2 } })); });
          if (d.lat != null) { var q = { lat: d.lat, lng: d.lng }; b.extend(q); any = true;
            if (!bus) bus = new g.Marker({ map: m, position: q, title: G.NAME, label: 'GTG70', zIndex: 10 }); bus.setPosition(q); }
          else if (bus) { bus.setMap(null); bus = null; }
          if (!fitted && any) { fitted = true; m.fitBounds(b, 40); g.event.addListenerOnce(m, 'idle', function () { if (m.getZoom() > 15) m.setZoom(15); }); }
        },
        resize: function () { g.event.trigger(m, 'resize'); }
      };
    });
  }
  G.map = function (el, mine, noGoogle) {
    G.mine = mine; var api = null;
    (noGoogle ? leaflet(el) : google_(el).catch(function () { return leaflet(el); })).then(function (a) { api = a; if (G.data) api.draw(G.data, G.mine); }, function () { el.textContent = 'The map could not load. Check the internet connection.'; });
    if (!noGoogle) {
      G.watch(function (d) { if (api) api.draw(d, G.mine); });
      w.SRMAPS = { refresh: function () { if (api) api.resize(); } };
    } else G.cbs.push(function (d) { if (api) api.draw(d, G.mine); });
  };
  w.GTG = G;
})(window);