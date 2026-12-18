/* REST API for the dual GPS system: buses, unified live location, histories, GPS devices (admin), source selection.
 * Mounted by server.js. Every query is parameterised; admin-only routes use the existing JWT role check. */
'use strict';
const express = require('express');
const { isValidImei } = require('../lib/select-source');
const { viewFor, visibleStates } = require('../lib/access');

module.exports = function gpsRoutes({ db, store, cfg, admin, anyone, h, str, limited }) {
  const r = express.Router();
  const int = v => { const x = Number(v); return Number.isInteger(x) ? x : null; };
  const clampLimit = (v, d, max) => Math.max(1, Math.min(max, int(v) || d));
  const range = q => {
    const from = q.from != null && q.from !== '' ? Number(q.from) : null, to = q.to != null && q.to !== '' ? Number(q.to) : null;
    return { from: Number.isFinite(from) ? from : null, to: Number.isFinite(to) ? to : null };
  };

  /* ---- live data for the dashboards ---- */
  let cache = { t: 0, v: null };
  async function states() {
    const now = Date.now();
    if (cache.v && now - cache.t < 1000) return cache.v;
    cache = { t: now, v: await store.loadStates(null, now) };
    return cache.v;
  }
  r.invalidate = () => { cache = { t: 0, v: null }; };

  /* buses with their selected source, both source statuses and the last known position.
     Admin: all buses. Driver: own bus. Student/parent: own bus, coordinates only during an active trip (lib/access.js). */
  r.get('/buses/live', anyone, h(async (req, res) => {
    const u = req.user;
    let list;
    if (u.role === 'admin') list = (await states()).map(s => store.view(s, true));
    else { const { states: st, ownBusId } = await visibleStates(db, store, u); list = st.map(s => viewFor(store, s, u, ownBusId)).filter(Boolean); }
    res.json({ now: Date.now(), thresholds: { hardwareFreshS: cfg.gps.hardwareFreshMs / 1000, phoneFreshS: cfg.gps.phoneFreshMs / 1000 },
      speedLimit: cfg.alerts.speedLimitKmh, buses: list });
  }));
  r.get('/buses/:id/live', anyone, h(async (req, res) => {
    const id = int(req.params.id); if (id == null) return res.status(400).json({ error: 'id' });
    const [st] = await store.loadStates([id]);
    if (!st) return res.status(404).json({ error: 'not found' });
    const own = req.user.role === 'admin' ? null : (await visibleStates(db, store, req.user)).ownBusId;
    const v = viewFor(store, st, req.user, own);
    if (!v) return res.status(403).json({ error: 'not_your_bus' });
    res.json(v);
  }));

  /* bus list (identification, route, driver, device, students) */
  r.get('/buses', anyone, h(async (req, res) => {
    const [rows] = await db.query(`SELECT b.id,b.bus_number busNumber,r.code routeCode,r.name routeName,b.driver_id driverId,COALESCE(u.name,b.driver_name) driver,
      b.availability,b.gps_source_mode mode,b.colour,b.tracking_method trackingMethod,b.conductor_name conductor,d.id deviceId,d.label deviceLabel,
      ${req.user.role === 'admin' ? 'd.imei,COALESCE(u.phone,b.driver_phone) driverPhone,b.conductor_phone conductorPhone,' : ''}
      (SELECT COUNT(*) FROM students s WHERE s.bus_id=b.id) students
      FROM buses b LEFT JOIN routes r ON r.id=b.route_id LEFT JOIN users u ON u.id=b.driver_id LEFT JOIN gps_devices d ON d.bus_id=b.id ORDER BY b.id`);
    const [stops] = await db.query('SELECT rs.id,rs.route_id,r.code,rs.stop_order,rs.stop_name,rs.lat,rs.lng FROM route_stops rs JOIN routes r ON r.id=rs.route_id ORDER BY rs.route_id,rs.stop_order');
    const byRoute = {};
    /* stop positions are route information (not the bus position); lat/lng are null until the office enters them */
    stops.forEach(s => { (byRoute[s.code] = byRoute[s.code] || []).push({ id: s.id, order: s.stop_order, name: s.stop_name,
      lat: s.lat == null ? null : +s.lat, lng: s.lng == null ? null : +s.lng }); });
    res.json(rows.map(b => Object.assign(b, { students: +b.students, stops: byRoute[b.routeCode] || [] })));
  }));

  /* create a bus (and its route code, so drivers and students can be assigned to it like the existing buses) */
  r.post('/buses', admin, h(async (req, res) => {
    const busNumber = str(req.body.busNumber, 20), code = str(req.body.routeCode, 10).toUpperCase(), name = str(req.body.routeName, 100) || ('Route ' + code);
    if (!busNumber || !/^[A-Z0-9-]{2,10}$/.test(code)) return res.status(400).json({ error: 'invalid', detail: 'Bus number and a route code of 2-10 letters, digits or "-" are required.' });
    const con = await db.getConnection();
    try {
      await con.beginTransaction();
      const [[dupBus]] = await con.query('SELECT id FROM buses WHERE bus_number=?', [busNumber]);
      if (dupBus) { await con.rollback(); return res.status(409).json({ error: 'bus_exists' }); }
      let [[route]] = await con.query('SELECT id FROM routes WHERE code=?', [code]);
      if (route) {
        const [[used]] = await con.query('SELECT id FROM buses WHERE route_id=?', [route.id]);
        if (used) { await con.rollback(); return res.status(409).json({ error: 'route_in_use' }); }
      } else {
        const [ins] = await con.query('INSERT INTO routes (code,name,start_pt) VALUES (?,?,?)', [code, name, str(req.body.startPoint, 100) || null]);
        route = { id: ins.insertId };
      }
      const [b] = await con.query('INSERT INTO buses (bus_number,route_id) VALUES (?,?)', [busNumber, route.id]);
      await con.commit();
      r.invalidate();
      res.json({ ok: 1, id: b.insertId });
    } catch (e) { await con.rollback().catch(() => {}); throw e; } finally { con.release(); }
  }));
  r.patch('/buses/:id', admin, h(async (req, res) => {
    const id = int(req.params.id), b = req.body || {};
    const [[bus]] = await db.query('SELECT id FROM buses WHERE id=?', [id]); if (!bus) return res.status(404).json({});
    if ('busNumber' in b) {
      const v = str(b.busNumber, 20); if (!v) return res.status(400).json({ error: 'invalid' });
      const [[d]] = await db.query('SELECT id FROM buses WHERE bus_number=? AND id<>?', [v, id]); if (d) return res.status(409).json({ error: 'bus_exists' });
      await db.query('UPDATE buses SET bus_number=? WHERE id=?', [v, id]);
    }
    if ('availability' in b && ['available', 'unavailable'].includes(b.availability))
      await db.query('UPDATE buses SET availability=?,unavailable_reason=? WHERE id=?', [b.availability, b.availability === 'unavailable' ? str(b.reason, 100) || null : null, id]);
    if ('mode' in b) {
      if (!['auto', 'hardware', 'phone'].includes(b.mode)) return res.status(400).json({ error: 'mode' });
      await db.query('UPDATE buses SET gps_source_mode=? WHERE id=?', [b.mode, id]);
      await store.refreshBus(id);
    }
    r.invalidate();
    res.json({ ok: 1 });
  }));
  /* GPS source selection for one bus: auto (tracker first, phone fallback) or pinned to one source */
  r.put('/buses/:id/gps-source', admin, h(async (req, res) => {
    const id = int(req.params.id), mode = req.body && req.body.mode;
    if (!['auto', 'hardware', 'phone'].includes(mode)) return res.status(400).json({ error: 'mode must be auto, hardware or phone' });
    const [u] = await db.query('UPDATE buses SET gps_source_mode=? WHERE id=?', [mode, id]);
    if (!u.affectedRows) return res.status(404).json({});
    const sel = await store.refreshBus(id);
    r.invalidate();
    res.json({ ok: 1, mode, selected: sel && sel.source, status: sel && sel.status });
  }));

  /* histories: source = hardware | phone | unified (unified = the existing "Bus records") */
  r.get('/buses/:id/history', admin, h(async (req, res) => {
    const id = int(req.params.id), source = String(req.query.source || 'unified'), limit = clampLimit(req.query.limit, 200, 5000), { from, to } = range(req.query);
    if (id == null) return res.status(400).json({});
    let sql, args = [id];
    if (source === 'hardware') sql = 'SELECT id,device_id deviceId,imei,lat,lng,speed_kmh speed,heading,satellites,recorded_at recordedAt,received_at receivedAt,is_historical historical FROM gps_hardware_locations WHERE bus_id=?';
    else if (source === 'phone') sql = 'SELECT p.id,p.driver_id driverId,u.name driver,p.lat,p.lng,p.speed_kmh speed,p.heading,p.accuracy_m accuracy,p.recorded_at recordedAt,p.received_at receivedAt FROM gps_phone_locations p LEFT JOIN users u ON u.id=p.driver_id WHERE p.bus_id=?';
    else if (source === 'unified') sql = 'SELECT id,source,device_id deviceId,lat,lng,speed_kmh speed,heading,COALESCE(fix_time,UNIX_TIMESTAMP(recorded_at)*1000) recordedAt FROM gps_locations WHERE bus_id=?';
    else return res.status(400).json({ error: 'source must be hardware, phone or unified' });
    const col = source === 'unified' ? 'COALESCE(fix_time,UNIX_TIMESTAMP(recorded_at)*1000)' : (source === 'phone' ? 'p.recorded_at' : 'recorded_at');
    if (from != null) { sql += ` AND ${col}>=?`; args.push(from); }
    if (to != null) { sql += ` AND ${col}<=?`; args.push(to); }
    sql += ` ORDER BY ${col} DESC LIMIT ?`; args.push(limit);
    const [rows] = await db.query(sql, args);
    res.json(rows.map(x => Object.assign(x, { lat: +x.lat, lng: +x.lng, speed: x.speed == null ? null : +x.speed, recordedAt: +x.recordedAt, receivedAt: x.receivedAt == null ? undefined : +x.receivedAt })));
  }));

  /* ---- GPS device management (admin) ---- */
  const DEVICE_SQL = `SELECT d.id,d.imei,d.label,d.model,d.protocol,d.firmware,d.sim_number simNumber,d.bus_id busId,b.bus_number busNumber,r.code routeCode,
    d.is_active active,d.tz_offset_minutes tzOffsetMinutes,d.notes,d.connection_status connection,d.last_ip lastIp,d.last_seen_at lastSeenAt,d.last_connected_at lastConnectedAt,
    d.last_disconnected_at lastDisconnectedAt,d.last_login_at lastLoginAt,d.last_packet_type lastPacketType,d.last_fix_at lastFixAt,d.last_lat lastLat,d.last_lng lastLng,
    d.last_speed_kmh lastSpeed,d.last_heading lastHeading,d.gps_fixed gpsFixed,d.satellites,d.voltage,d.voltage_level voltageLevel,d.gsm_signal gsmSignal,d.acc_on acc,
    d.charging,d.last_alarm lastAlarm,d.last_alarm_at lastAlarmAt,d.last_message lastMessage,UNIX_TIMESTAMP(d.created_at)*1000 createdAt
    FROM gps_devices d LEFT JOIN buses b ON b.id=d.bus_id LEFT JOIN routes r ON r.id=b.route_id`;
  function shapeDevice(d, now) {
    const num = v => v == null ? null : +v, bool = v => v == null ? null : !!v;
    const out = Object.assign({}, d, { active: !!d.active, lastSeenAt: num(d.lastSeenAt), lastConnectedAt: num(d.lastConnectedAt), lastDisconnectedAt: num(d.lastDisconnectedAt),
      lastLoginAt: num(d.lastLoginAt), lastFixAt: num(d.lastFixAt), lastLat: num(d.lastLat), lastLng: num(d.lastLng), lastSpeed: num(d.lastSpeed), voltage: num(d.voltage),
      gpsFixed: bool(d.gpsFixed), acc: bool(d.acc), charging: bool(d.charging), lastAlarmAt: num(d.lastAlarmAt), createdAt: num(d.createdAt) });
    const seen = out.lastSeenAt != null && now - out.lastSeenAt <= cfg.gps.deviceOnlineMs;
    const fresh = out.lastFixAt != null && now - out.lastFixAt <= cfg.gps.hardwareFreshMs;
    out.status = !out.active ? 'disabled' : out.lastSeenAt == null ? 'never_connected' : fresh ? 'online' : seen && out.connection === 'online' ? 'no_fix' : 'offline';
    return out;
  }
  r.get('/devices', admin, h(async (req, res) => {
    const [rows] = await db.query(DEVICE_SQL + ' ORDER BY d.id'); const now = Date.now();
    res.json(rows.map(d => shapeDevice(d, now)));
  }));
  r.get('/devices/unknown', admin, h(async (req, res) => {
    const [rows] = await db.query(`SELECT u.imei,u.first_seen firstSeen,u.last_seen lastSeen,u.attempts,u.last_ip lastIp,u.reason FROM gps_unknown_devices u
      LEFT JOIN gps_devices d ON d.imei=u.imei WHERE d.id IS NULL OR d.is_active=0 ORDER BY u.last_seen DESC LIMIT 100`);
    res.json(rows.map(x => Object.assign(x, { firstSeen: +x.firstSeen, lastSeen: +x.lastSeen })));
  }));
  r.get('/devices/:id', admin, h(async (req, res) => {
    const [[d]] = await db.query(DEVICE_SQL + ' WHERE d.id=?', [int(req.params.id)]);
    if (!d) return res.status(404).json({});
    res.json(shapeDevice(d, Date.now()));
  }));

  function deviceInput(b, partial) {
    const out = {}, err = [];
    if (!partial || 'imei' in b) { const imei = str(b.imei, 20).replace(/\s+/g, ''); if (!isValidImei(imei)) err.push('IMEI must be 15 digits with a valid check digit'); out.imei = imei; }
    if ('label' in b) out.label = str(b.label, 80);
    if ('model' in b) out.model = str(b.model, 40) || 'J16';
    if ('firmware' in b) out.firmware = str(b.firmware, 60) || null;
    if ('simNumber' in b) { const v = str(b.simNumber, 20); if (v && !/^\+?\d{7,15}$/.test(v)) err.push('SIM number must be digits, optionally starting with +'); out.sim_number = v || null; }
    if ('notes' in b) out.notes = str(b.notes, 255) || null;
    if ('active' in b) out.is_active = b.active ? 1 : 0;
    if ('tzOffsetMinutes' in b) { const t = int(b.tzOffsetMinutes); if (t == null || t < -720 || t > 840) err.push('time zone offset must be between -720 and 840 minutes'); out.tz_offset_minutes = t; }
    if ('busId' in b) out.bus_id = b.busId === null || b.busId === '' ? null : int(b.busId);
    if ('busId' in b && b.busId !== null && b.busId !== '' && out.bus_id == null) err.push('busId must be a number or null');
    return { out, err };
  }
  /* assign inside a transaction: a bus has at most one tracker; "force" moves a tracker off the bus that has it */
  async function applyDevice(con, id, out, force) {
    if (out.bus_id != null) {
      const [[bus]] = await con.query('SELECT id FROM buses WHERE id=? FOR UPDATE', [out.bus_id]);
      if (!bus) return { status: 404, body: { error: 'bus_not_found' } };
      const [[other]] = await con.query('SELECT id,imei FROM gps_devices WHERE bus_id=? AND (? IS NULL OR id<>?) FOR UPDATE', [out.bus_id, id, id]);
      if (other) {
        if (!force) return { status: 409, body: { error: 'bus_has_device', imei: other.imei, deviceId: other.id } };
        await con.query('UPDATE gps_devices SET bus_id=NULL WHERE id=?', [other.id]);
        await con.query("DELETE FROM bus_gps_sources WHERE bus_id=? AND source='hardware'", [out.bus_id]);
      }
    }
    return null;
  }
  r.post('/devices', admin, h(async (req, res) => {
    const { out, err } = deviceInput(req.body || {}, false);
    if (err.length) return res.status(400).json({ error: 'invalid', detail: err.join('; ') });
    const con = await db.getConnection();
    try {
      await con.beginTransaction();
      const [[dup]] = await con.query('SELECT id FROM gps_devices WHERE imei=?', [out.imei]);
      if (dup) { await con.rollback(); return res.status(409).json({ error: 'imei_exists', deviceId: dup.id }); }
      const bad = await applyDevice(con, null, out, !!req.body.force);
      if (bad) { await con.rollback(); return res.status(bad.status).json(bad.body); }
      const cols = Object.keys(out);
      const [ins] = await con.query(`INSERT INTO gps_devices (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map(c => out[c]));
      await con.query('INSERT INTO gps_device_events (device_id,imei,event,detail,created_at) VALUES (?,?,?,?,?)', [ins.insertId, out.imei, 'registered', 'by ' + req.user.name, Date.now()]);
      await con.commit();
      r.invalidate();
      res.json({ ok: 1, id: ins.insertId });
    } catch (e) {
      await con.rollback().catch(() => {});
      if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: /bus/.test(e.message) ? 'bus_has_device' : 'imei_exists' });
      throw e;
    } finally { con.release(); }
  }));
  r.patch('/devices/:id', admin, h(async (req, res) => {
    const id = int(req.params.id);
    const { out, err } = deviceInput(req.body || {}, true);
    if (err.length) return res.status(400).json({ error: 'invalid', detail: err.join('; ') });
    if (!Object.keys(out).length) return res.status(400).json({ error: 'nothing to change' });
    const con = await db.getConnection();
    try {
      await con.beginTransaction();
      const [[d]] = await con.query('SELECT id,imei,bus_id FROM gps_devices WHERE id=? FOR UPDATE', [id]);
      if (!d) { await con.rollback(); return res.status(404).json({}); }
      if (out.imei && out.imei !== d.imei) {
        const [[dup]] = await con.query('SELECT id FROM gps_devices WHERE imei=? AND id<>?', [out.imei, id]);
        if (dup) { await con.rollback(); return res.status(409).json({ error: 'imei_exists' }); }
      }
      const bad = await applyDevice(con, id, out, !!req.body.force);
      if (bad) { await con.rollback(); return res.status(bad.status).json(bad.body); }
      /* moving or unassigning a tracker: its old bus must not keep showing the tracker's position as "hardware" */
      if ('bus_id' in out && d.bus_id && d.bus_id !== out.bus_id) await con.query("DELETE FROM bus_gps_sources WHERE bus_id=? AND source='hardware'", [d.bus_id]);
      const cols = Object.keys(out);
      await con.query(`UPDATE gps_devices SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, [...cols.map(c => out[c]), id]);
      const what = [];
      if ('bus_id' in out) what.push(out.bus_id ? 'assigned to bus ' + out.bus_id : 'unassigned');
      if ('is_active' in out) what.push(out.is_active ? 'activated' : 'deactivated');
      if (what.length) await con.query('INSERT INTO gps_device_events (device_id,imei,event,detail,created_at) VALUES (?,?,?,?,?)', [id, d.imei, 'changed', what.join(', ') + ' by ' + req.user.name, Date.now()]);
      await con.commit();
      if (d.bus_id) await store.refreshBus(d.bus_id).catch(() => {});
      if (out.bus_id) await store.refreshBus(out.bus_id).catch(() => {});
      r.invalidate();
      res.json({ ok: 1 });
    } catch (e) {
      await con.rollback().catch(() => {});
      if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: /bus/.test(e.message) ? 'bus_has_device' : 'imei_exists' });
      throw e;
    } finally { con.release(); }
  }));
  r.delete('/devices/:id', admin, h(async (req, res) => {
    const id = int(req.params.id);
    const [[d]] = await db.query('SELECT id,bus_id FROM gps_devices WHERE id=?', [id]);
    if (!d) return res.status(404).json({});
    if (d.bus_id) await db.query("DELETE FROM bus_gps_sources WHERE bus_id=? AND source='hardware'", [d.bus_id]);
    await db.query('DELETE FROM gps_devices WHERE id=?', [id]);   /* history rows keep the IMEI; device_id becomes NULL */
    if (d.bus_id) await store.refreshBus(d.bus_id).catch(() => {});
    r.invalidate();
    res.json({ ok: 1 });
  }));
  r.get('/devices/:id/history', admin, h(async (req, res) => {
    const id = int(req.params.id), limit = clampLimit(req.query.limit, 200, 5000), { from, to } = range(req.query);
    let sql = `SELECT h.id,h.bus_id busId,b.bus_number busNumber,h.lat,h.lng,h.speed_kmh speed,h.heading,h.satellites,h.recorded_at recordedAt,h.received_at receivedAt,
      h.is_historical historical,h.packet_type packetType FROM gps_hardware_locations h LEFT JOIN buses b ON b.id=h.bus_id WHERE h.device_id=?`;
    const args = [id];
    if (from != null) { sql += ' AND h.recorded_at>=?'; args.push(from); }
    if (to != null) { sql += ' AND h.recorded_at<=?'; args.push(to); }
    sql += ' ORDER BY h.recorded_at DESC LIMIT ?'; args.push(limit);
    const [rows] = await db.query(sql, args);
    res.json(rows.map(x => Object.assign(x, { lat: +x.lat, lng: +x.lng, speed: x.speed == null ? null : +x.speed, recordedAt: +x.recordedAt, receivedAt: +x.receivedAt, historical: !!x.historical })));
  }));
  r.get('/devices/:id/events', admin, h(async (req, res) => {
    const [rows] = await db.query('SELECT id,event,detail,ip,created_at at FROM gps_device_events WHERE device_id=? ORDER BY id DESC LIMIT ?',
      [int(req.params.id), clampLimit(req.query.limit, 100, 1000)]);
    res.json(rows.map(x => Object.assign(x, { at: +x.at })));
  }));

  /* source switching and recovery history of one bus (admin) */
  r.get('/buses/:id/source-events', admin, h(async (req, res) => {
    const [rows] = await db.query('SELECT id,from_status fromStatus,from_source fromSource,to_status toStatus,to_source toSource,reason,created_at at FROM gps_source_events WHERE bus_id=? ORDER BY id DESC LIMIT ?',
      [int(req.params.id), clampLimit(req.query.limit, 50, 500)]);
    res.json(rows.map(x => Object.assign(x, { at: +x.at })));
  }));

  /* stop coordinates, entered by the office when they are known (never generated) */
  r.patch('/stops/:id', admin, h(async (req, res) => {
    const id = int(req.params.id), b = req.body || {};
    const [[stop]] = await db.query('SELECT id FROM route_stops WHERE id=?', [id]); if (!stop) return res.status(404).json({});
    const clear = b.lat === null && b.lng === null;
    const lat = Number(b.lat), lng = Number(b.lng);
    if (!clear && !(b.lat !== '' && b.lng !== '' && Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0)))
      return res.status(400).json({ error: 'invalid', detail: 'Enter a latitude between -90 and 90 and a longitude between -180 and 180, or null for both.' });
    await db.query('UPDATE route_stops SET lat=?, lng=? WHERE id=?', clear ? [null, null, id] : [lat, lng, id]);
    r.invalidate();
    res.json({ ok: 1 });
  }));

  /* thresholds in use (admin) */
  r.get('/gps/config', admin, (req, res) => res.json({ gps: cfg.gps, alerts: cfg.alerts, tcpPort: cfg.tcp.port }));

  return r;
};
