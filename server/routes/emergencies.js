/* Manual SOS emergencies (driver, or a passenger account), separate from the automatic tracker alerts.
 *  - the bus is taken from the account on the server (a driver's own bus / a student's assigned bus), never from the request;
 *  - works with or without an active trip;
 *  - idempotent: the page sends a client key, so a network retry or a double press returns the same record;
 *    a second SOS from the same person within SOS_DEDUP_SECONDS while the first is still open also returns the first;
 *  - stored before anyone is notified, so the admin portal shows it as pending even if it was closed when it arrived;
 *  - admin acknowledges (stops the alarm, keeps it visible) and resolves (with a note). Nothing is ever deleted. */
'use strict';
const express = require('express');
const { invalidReason } = require('../lib/select-source');
const { busIdForUser } = require('../lib/access');
const { INCIDENTS } = require('../lib/notify');

const n = v => (v == null ? null : +v);

module.exports = function emergencyRoutes({ db, store, cfg, notifier, auth, admin, h, str, limited }) {
  const r = express.Router();
  const reporter = auth(['driver', 'student']);

  const SQL = `SELECT e.*,b.bus_number,b.colour,u.name driver_name,u.phone driver_phone,a.name ack_name,z.name res_name,t.trip_type
    FROM emergencies e LEFT JOIN buses b ON b.id=e.bus_id LEFT JOIN users u ON u.id=e.driver_id
    LEFT JOIN users a ON a.id=e.acknowledged_by LEFT JOIN users z ON z.id=e.resolved_by LEFT JOIN trips t ON t.id=e.trip_id`;
  const shape = (e, full) => {
    const o = {
      id: e.id, kind: 'manual_sos', busId: e.bus_id, bus: e.bus_number || e.bus_label, colour: e.colour || null,
      incidentType: e.incident_type, incident: INCIDENTS[e.incident_type], note: e.note, status: e.status,
      reporter: e.reporter_name, reporterRole: e.reporter_role, driver: e.driver_name || null,
      createdAt: n(e.created_at), acknowledgedAt: n(e.acknowledged_at), acknowledgedBy: e.ack_name || null,
      resolvedAt: n(e.resolved_at), resolvedBy: e.res_name || null, resolutionNote: e.resolution_note,
      tripId: e.trip_id, tripType: e.trip_type || null
    };
    if (full) Object.assign(o, { driverPhone: e.driver_phone || null,
      location: e.lat != null ? { lat: +e.lat, lng: +e.lng, accuracy: n(e.accuracy_m), source: e.location_source, at: n(e.location_at) } : null });
    return o;
  };
  async function byId(id) { const [[e]] = await db.query(SQL + ' WHERE e.id=?', [id]); return e; }

  /* location: the reporter's phone fix when valid; otherwise the bus's selected source (live, or the last known
     fix labelled as such with its own time); otherwise none */
  async function locate(busId, b, now) {
    const lat = Number(b.lat), lng = Number(b.lng);
    if (b.lat != null && b.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      const ts = Number.isFinite(Number(b.ts)) ? Number(b.ts) : now;
      if (!invalidReason({ lat, lng, recordedAt: ts }, now, cfg.gps, null) && now - ts <= 300000)
        return { lat, lng, accuracy: Number.isFinite(Number(b.accuracy)) ? Math.min(99999, Math.max(0, Number(b.accuracy))) : null, source: 'phone', at: ts };
    }
    if (!busId) return null;
    const [st] = await store.loadStates([busId], now);
    if (!st || !st.selection.fix) return null;
    const f = st.selection.fix;
    return { lat: f.lat, lng: f.lng, accuracy: f.accuracy == null ? null : f.accuracy,
      source: (st.selection.status === 'live' ? '' : 'last_known_') + (st.selection.source || 'unknown'), at: f.recordedAt };
  }

  async function create(user, b) {
    const now = Date.now();
    const key = typeof b.clientKey === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(b.clientKey) ? b.clientKey : null;
    if (key) {
      const [[dup]] = await db.query('SELECT id FROM emergencies WHERE reported_by=? AND client_key=?', [user.id, key]);
      if (dup) return { id: dup.id, duplicate: true };
    }
    if (cfg.emergency.dedupMs) {
      const [[recent]] = await db.query("SELECT id FROM emergencies WHERE reported_by=? AND status<>'resolved' AND created_at>? ORDER BY id DESC LIMIT 1",
        [user.id, now - cfg.emergency.dedupMs]);
      if (recent) return { id: recent.id, duplicate: true };
    }
    const busId = await busIdForUser(db, user);
    const [[bus]] = busId ? await db.query('SELECT id,bus_number,driver_id,active_trip_id FROM buses WHERE id=?', [busId]) : [[null]];
    const type = INCIDENTS[b.incidentType] ? b.incidentType : 'other';
    const loc = await locate(busId, b, now);
    let id;
    try {
      const [ins] = await db.query(`INSERT INTO emergencies (bus_id,bus_label,driver_id,reported_by,reporter_role,reporter_name,incident_type,note,trip_id,
        lat,lng,accuracy_m,location_source,location_at,status,created_at,client_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?)`,
      [bus ? bus.id : null, bus ? bus.bus_number : null, bus ? bus.driver_id : null, user.id, user.role, user.name, type, str(b.note, 300) || null,
        bus ? bus.active_trip_id : null, loc ? loc.lat : null, loc ? loc.lng : null, loc ? loc.accuracy : null, loc ? loc.source : null, loc ? loc.at : null, now, key]);
      id = ins.insertId;
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY') throw e;           /* the same key arrived twice at the same moment */
      const [[dup]] = await db.query('SELECT id FROM emergencies WHERE reported_by=? AND client_key=?', [user.id, key]);
      return { id: dup.id, duplicate: true };
    }
    return { id, duplicate: false };
  }

  r.post('/emergencies', reporter, h(async (req, res) => {
    if (limited('sos:' + req.user.id, 10, 600000)) return res.status(429).json({ error: 'rate' });
    const b = req.body || {};
    const out = await create(req.user, b);
    const e = await byId(out.id);
    let notified = null;
    if (!out.duplicate) notified = await notifier.notifyEmergency(e).catch(err => { console.error('sos notify', err.message); return { error: 'notify_failed' }; });
    res.status(out.duplicate ? 200 : 201).json({ ok: 1, id: out.id, duplicate: out.duplicate, emergency: shape(e, false),
      locationRecorded: e.lat != null, locationSource: e.location_source, notified });
  }));

  /* the reporter's own emergencies (so the driver sees "acknowledged" / "resolved") */
  r.get('/emergencies/mine', reporter, h(async (req, res) => {
    const [rows] = await db.query(SQL + ' WHERE e.reported_by=? ORDER BY e.id DESC LIMIT 20', [req.user.id]);
    res.json(rows.map(e => shape(e, false)));
  }));

  /* admin: open (active + acknowledged) first, or the whole history */
  r.get('/emergencies', admin, h(async (req, res) => {
    const st = String(req.query.status || 'all'), limit = Math.max(1, Math.min(500, parseInt(req.query.limit, 10) || 100));
    const where = st === 'open' ? " WHERE e.status IN ('active','acknowledged')" : ['active', 'acknowledged', 'resolved'].includes(st) ? ' WHERE e.status=?' : '';
    const [rows] = await db.query(SQL + where + " ORDER BY FIELD(e.status,'active','acknowledged','resolved'), e.id DESC LIMIT ?",
      where.includes('?') ? [st, limit] : [limit]);
    res.json(rows.map(e => shape(e, true)));
  }));

  r.post('/emergencies/:id/acknowledge', admin, h(async (req, res) => {
    const id = Number(req.params.id) || 0, now = Date.now();
    const [u] = await db.query("UPDATE emergencies SET status='acknowledged', acknowledged_at=?, acknowledged_by=? WHERE id=? AND status='active'", [now, req.user.id, id]);
    const e = await byId(id);
    if (!e) return res.status(404).json({});
    if (!u.affectedRows && e.status === 'resolved') return res.status(409).json({ error: 'already_resolved', emergency: shape(e, true) });
    if (u.affectedRows && e.reported_by) notifier.notifyUsers([e.reported_by], { kind: 'sos_ack', title: 'SOS acknowledged',
      body: 'The transport office has seen your emergency and is responding.', refType: 'emergency', refId: id }).catch(() => {});
    res.json({ ok: 1, emergency: shape(e, true) });
  }));

  r.post('/emergencies/:id/resolve', admin, h(async (req, res) => {
    const id = Number(req.params.id) || 0, now = Date.now(), note = str((req.body || {}).note, 500) || null;
    const [u] = await db.query(`UPDATE emergencies SET status='resolved', resolved_at=?, resolved_by=?, resolution_note=?,
      acknowledged_at=COALESCE(acknowledged_at,?), acknowledged_by=COALESCE(acknowledged_by,?) WHERE id=? AND status IN ('active','acknowledged')`,
    [now, req.user.id, note, now, req.user.id, id]);
    const e = await byId(id);
    if (!e) return res.status(404).json({});
    if (!u.affectedRows) return res.status(409).json({ error: 'already_resolved', emergency: shape(e, true) });
    if (e.reported_by) notifier.notifyUsers([e.reported_by], { kind: 'sos_resolved', title: 'SOS resolved',
      body: 'The transport office marked your emergency as resolved' + (note ? ': ' + note : '.'), refType: 'emergency', refId: id }).catch(() => {});
    res.json({ ok: 1, emergency: shape(e, true) });
  }));

  r.createEmergency = create;
  r.emergencyById = byId;
  return r;
};
