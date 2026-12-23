/* Stop notifications to students ("bus is about N min away", "bus is at your stop", "bus last stopped at ...").
   Called by the GPS monitor during ACTIVE TRIPS only. Needs stop coordinates; stops without coordinates are skipped,
   so nothing is sent until the transport office enters them. */
'use strict';

function createStopNotifier({ db, notifier }) {
  const stopState = {}, stopCache = {};
  const meters = (a, b, c, d) => { const R = 6371000, r = Math.PI / 180, dl = (c - a) * r, dg = (d - b) * r,
    x = Math.sin(dl / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  async function cached(key, sql, args) {
    const c = stopCache[key]; if (c && Date.now() - c.t < 60000) return c.v;
    const [v] = await db.query(sql, args); stopCache[key] = { t: Date.now(), v }; return v;
  }
  const hhmm = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' });
  async function trackStops(bus, lat, lng, sp, now) {
    if (!bus.route_id) return;
    const stops = await cached('s' + bus.route_id, 'SELECT id,stop_order,stop_name,lat,lng FROM route_stops WHERE route_id=? AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY stop_order', [bus.route_id]);
    if (!stops.length) return;
    const people = await cached('p' + bus.id, 'SELECT s.user_id,s.stop_id,u.phone FROM students s JOIN users u ON u.id=s.user_id WHERE s.bus_id=? AND s.stop_id IS NOT NULL AND u.status=\'approved\'', [bus.id]);
    const dist = {}; stops.forEach(s => { dist[s.id] = meters(lat, lng, +s.lat, +s.lng); });
    const first = stops[0].id, last = stops[stops.length - 1].id;
    let st = stopState[bus.id];
    if (!st || now - st.t > 600000) st = stopState[bus.id] = { sent: {}, prev: {}, still: 0, marked: false, dir: dist[last] < dist[first] ? 'drop' : 'pick' };
    st.t = now;
    const bn = bus.bus_number, order = {}; stops.forEach(s => { order[s.id] = s.stop_order; });
    for (const p of people) {
      const stop = stops.find(s => s.id === p.stop_id); if (!stop) continue;
      const d = dist[stop.id], prev = st.prev[stop.id], k = p.user_id;
      if (d <= 300 && !st.sent[k + 'b']) { st.sent[k + 'a'] = st.sent[k + 'b'] = 1;
        notifier.pushTo(k, { title: st.dir === 'drop' ? 'Bus at your drop-off stop' : 'Bus at your stop', body: bn + ' is at ' + stop.stop_name + ' (' + hhmm(now) + ').', url: '/', type: 'stop' }).catch(() => {}); }
      else if (d <= 1500 && d > 300 && prev !== undefined && d < prev && !st.sent[k + 'a']) { st.sent[k + 'a'] = 1;
        const m = Math.max(1, Math.round(d / 1000 / Math.max(sp, 15) * 60));
        notifier.pushTo(k, { title: 'Bus is coming', body: bn + ' is about ' + m + ' min from ' + stop.stop_name + '.', url: '/', type: 'stop' }).catch(() => {}); }
    }
    /* SMS once per student per trip when the bus is 10 minutes or less away.
       Estimate = straight-line distance / current speed (at least 15 km/h). Sent only if the bus is not yet at the stop. */
    for (const p of people) {
      const stop = stops.find(x => x.id === p.stop_id), k = p.user_id, d = stop ? dist[stop.id] : 0;
      if (!stop || !p.phone || st.sent[k + 't'] || d <= 300) continue;
      const mins = (d / 1000) / Math.max(sp, 15) * 60;
      if (mins > 10) continue;
      st.sent[k + 't'] = 1;
      notifier.sendStopSms(k, p.phone, 'SafeRide: ' + bn + ' is about ' + Math.max(1, Math.round(mins)) + ' min from ' + stop.stop_name + ' (' + hhmm(now) + ').').catch(() => {});
    }
    stops.forEach(s => { st.prev[s.id] = dist[s.id]; });
    if (sp < 3) {
      if (!st.still) st.still = now;
      if (!st.marked && now - st.still >= 20000) {
        const near = stops.filter(s => s.id !== last && dist[s.id] <= 150).sort((a, b) => dist[a.id] - dist[b.id])[0];
        if (near) { st.marked = true;
          for (const p of people) { const o = order[p.stop_id]; if (o != null && (st.dir === 'pick' ? o > near.stop_order : o < near.stop_order) && !st.sent[p.user_id + 'b'])
            notifier.pushTo(p.user_id, { title: 'Bus update', body: bn + ' last stopped at ' + near.stop_name + ' at ' + hhmm(now) + '.', url: '/', type: 'stop' }).catch(() => {}); } }
      }
    } else if (sp >= 8) { st.still = 0; st.marked = false; }
    if (st.dir === 'pick' && dist[last] <= 200) delete stopState[bus.id];
  }

  return { trackStops, clearCache() { Object.keys(stopCache).forEach(k => delete stopCache[k]); }, forget(busId) { delete stopState[busId]; } };
}

module.exports = { createStopNotifier };
