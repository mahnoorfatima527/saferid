/* Trips: START TRIP / END TRIP by the driver of the bus (server-side bus ownership), trip history for the admin.
 * An active trip is what gives parents (student accounts) access to their bus's live location (lib/access.js).
 * Ending a trip never stops the tracker ingestion: the admin keeps seeing the bus. */
'use strict';
const express = require('express');
const { invalidReason } = require('../lib/select-source');
const { busIdForUser } = require('../lib/access');

const TYPES = { regular: 'Regular college route', fuel: 'Fuel / petrol', workshop: 'Workshop / maintenance', other: 'Other official movement' };
const n = v => (v == null ? null : +v);

module.exports = function tripRoutes({ db, store, cfg, notifier, auth, admin, anyone, h, str, limited, invalidate }) {
  const r = express.Router();
  const driver = auth(['driver']);

  /* coordinates for the start / end of a trip: the driver's own phone fix if it is valid and recent,
     otherwise the bus's current LIVE location from the selected source; never an old position */
  async function tripFix(busId, b, now) {
    const lat = Number(b && b.lat), lng = Number(b && b.lng);
    if (b && b.lat != null && b.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      const ts = Number.isFinite(Number(b.ts)) ? Number(b.ts) : now;
      if (!invalidReason({ lat, lng, recordedAt: ts }, now, cfg.gps, null) && now - ts <= 120000) return { lat, lng, source: 'phone', at: ts };
    }
    const [st] = await store.loadStates([busId], now);
    if (st && st.selection.status === 'live') return { lat: st.selection.fix.lat, lng: st.selection.fix.lng, source: st.selection.source, at: st.selection.fix.recordedAt };
    return null;
  }
  const shape = t => t && {
    id: t.id, busId: t.bus_id, busNumber: t.bus_number, driverId: t.driver_id, driver: t.driver_name || null, type: t.trip_type, typeLabel: TYPES[t.trip_type],
    description: t.description, status: t.status, startedAt: n(t.started_at), endedAt: n(t.ended_at),
    start: t.start_lat != null ? { lat: +t.start_lat, lng: +t.start_lng, source: t.start_source, at: n(t.start_fix_at) } : null,
    end: t.end_lat != null ? { lat: +t.end_lat, lng: +t.end_lng, source: t.end_source, at: n(t.end_fix_at) } : null,
    endedBy: t.ended_by_name || null, endNote: t.end_note || null,
    durationMin: t.ended_at ? Math.round((t.ended_at - t.started_at) / 60000) : null
  };
  const TRIP_SQL = `SELECT t.*,b.bus_number,u.name driver_name,e.name ended_by_name FROM trips t JOIN buses b ON b.id=t.bus_id
    LEFT JOIN users u ON u.id=t.driver_id LEFT JOIN users e ON e.id=t.ended_by`;
  async function tripById(id) { const [[t]] = await db.query(TRIP_SQL + ' WHERE t.id=?', [id]); return t; }

  async function announce(t, started) {
    const ids = await notifier.studentIdsOfBus(t.bus_id);
    return notifier.notifyUsers(ids, started
      ? { kind: 'trip_started', title: t.bus_number + ' has started its trip', refType: 'trip', refId: t.id, url: '/student.html',
        body: TYPES[t.trip_type] + (t.description ? ' (' + t.description + ')' : '') + '. You can follow the bus live in SafeRide until the trip ends.' }
      : { kind: 'trip_ended', title: t.bus_number + ' has ended its trip', refType: 'trip', refId: t.id, url: '/student.html',
        body: 'The live location of the bus is no longer shared.' });
  }

  r.post('/trips/start', driver, h(async (req, res) => {
    const busId = await busIdForUser(db, req.user);
    if (!busId) return res.status(403).json({ error: 'no_bus', detail: 'No bus is assigned to your account.' });
    if (limited('trip:' + req.user.id, 10, 60000)) return res.status(429).json({ error: 'rate' });
    const b = req.body || {}, type = String(b.type || '');
    if (!TYPES[type]) return res.status(400).json({ error: 'type', detail: 'Trip type must be regular, fuel, workshop or other.' });
    const description = type === 'other' ? str(b.description, 200) || null : null;
    const now = Date.now(), fix = await tripFix(busId, b, now);
    let id;
    try {
      const [ins] = await db.query(`INSERT INTO trips (bus_id,driver_id,trip_type,description,status,started_at,start_lat,start_lng,start_source,start_fix_at)
        VALUES (?,?,?,?,'active',?,?,?,?,?)`, [busId, req.user.id, type, description, now, fix ? fix.lat : null, fix ? fix.lng : null, fix ? fix.source : null, fix ? fix.at : null]);
      id = ins.insertId;
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY') throw e;
      const [[act]] = await db.query("SELECT id FROM trips WHERE bus_id=? AND status='active'", [busId]);
      return res.status(409).json({ error: 'trip_active', detail: 'This bus already has an active trip.', trip: shape(await tripById(act.id)) });
    }
    await db.query('UPDATE buses SET active_trip_id=?, on_trip=1 WHERE id=?', [id, busId]);
    invalidate();
    const t = await tripById(id);
    const notified = await announce(t, true).catch(e => { console.error('trip notify', e.message); return null; });
    res.json({ ok: 1, trip: shape(t), notified, locationRecorded: !!fix });
  }));

  async function endTrip(t, user, b, note) {
    const now = Date.now(), fix = await tripFix(t.bus_id, user.role === 'driver' ? b : null, now);
    const [u] = await db.query(`UPDATE trips SET status='completed', ended_at=?, end_lat=?, end_lng=?, end_source=?, end_fix_at=?, ended_by=?, end_note=?
      WHERE id=? AND status='active'`, [now, fix ? fix.lat : null, fix ? fix.lng : null, fix ? fix.source : null, fix ? fix.at : null, user.id, note || null, t.id]);
    if (!u.affectedRows) return null;
    await db.query('UPDATE buses SET active_trip_id=NULL, on_trip=0 WHERE id=? AND (active_trip_id=? OR active_trip_id IS NULL)', [t.bus_id, t.id]);
    invalidate();
    const done = await tripById(t.id);
    const notified = await announce(done, false).catch(e => { console.error('trip notify', e.message); return null; });
    return { trip: shape(done), notified, locationRecorded: !!fix };
  }
  r.post('/trips/end', driver, h(async (req, res) => {
    const busId = await busIdForUser(db, req.user);
    if (!busId) return res.status(403).json({ error: 'no_bus' });
    if (limited('trip:' + req.user.id, 10, 60000)) return res.status(429).json({ error: 'rate' });
    const [[t]] = await db.query("SELECT * FROM trips WHERE bus_id=? AND status='active'", [busId]);
    if (!t) return res.status(409).json({ error: 'no_active_trip', detail: 'There is no active trip to end.' });
    const out = await endTrip(t, req.user, req.body || {}, null);
    if (!out) return res.status(409).json({ error: 'no_active_trip' });
    res.json(Object.assign({ ok: 1 }, out));
  }));
  /* the office can close a trip the driver forgot to end */
  r.post('/trips/:id/end', admin, h(async (req, res) => {
    const [[t]] = await db.query('SELECT * FROM trips WHERE id=?', [Number(req.params.id) || 0]);
    if (!t) return res.status(404).json({});
    if (t.status !== 'active') return res.status(409).json({ error: 'not_active' });
    const out = await endTrip(t, req.user, null, str((req.body || {}).note, 200) || 'Ended by the transport office');
    if (!out) return res.status(409).json({ error: 'not_active' });
    res.json(Object.assign({ ok: 1 }, out));
  }));

  /* current trip: admin = all active trips; driver = own bus; student = own bus (no coordinates) */
  r.get('/trips/current', anyone, h(async (req, res) => {
    if (req.user.role === 'admin') { const [rows] = await db.query(TRIP_SQL + " WHERE t.status='active' ORDER BY t.started_at"); return res.json(rows.map(shape)); }
    const busId = await busIdForUser(db, req.user);
    if (!busId) return res.json({ trip: null, bus: null });
    const [[bus]] = await db.query('SELECT id,bus_number busNumber FROM buses WHERE id=?', [busId]);
    const [[t]] = await db.query(TRIP_SQL + " WHERE t.bus_id=? AND t.status='active'", [busId]);
    if (!t) return res.json({ trip: null, bus });
    const v = shape(t);
    if (req.user.role !== 'driver') { delete v.start; delete v.end; delete v.driverId; }
    res.json({ trip: v, bus });
  }));

  /* history: admin = all (filters), driver = own bus */
  r.get('/trips', anyone, h(async (req, res) => {
    const q = req.query, args = [], where = [];
    const limit = Math.max(1, Math.min(500, parseInt(q.limit, 10) || 100));
    if (req.user.role === 'admin') { if (q.busId) { where.push('t.bus_id=?'); args.push(Number(q.busId) || 0); } }
    else if (req.user.role === 'driver') { const own = await busIdForUser(db, req.user); if (!own) return res.json([]); where.push('t.bus_id=?'); args.push(own); }
    else return res.status(403).json({});
    if (q.status === 'active' || q.status === 'completed') { where.push('t.status=?'); args.push(q.status); }
    if (q.type && TYPES[q.type]) { where.push('t.trip_type=?'); args.push(q.type); }
    const [rows] = await db.query(TRIP_SQL + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY t.started_at DESC LIMIT ?', [...args, limit]);
    res.json(rows.map(shape));
  }));

  return r;
};
module.exports.TYPES = TYPES;
