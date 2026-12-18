/* Database side of the dual GPS system. Used by the API server (phone GPS, dashboards, monitor) and by the
 * GPS TCP service (tracker GPS). All SQL is parameterised. All times are milliseconds since 1970 (UTC). */
'use strict';
const { selectSource, hardwareStatus, phoneStatus, invalidReason } = require('./select-source');

const n = v => (v == null ? null : +v);
const fixFromRow = (r, source) => r ? {
  source, lat: n(r.lat), lng: n(r.lng), speed: n(r.speed_kmh), heading: r.heading == null ? null : +r.heading,
  accuracy: n(r.accuracy_m), satellites: r.satellites == null ? null : +r.satellites,
  recordedAt: n(r.recorded_at), receivedAt: n(r.received_at), sharing: r.sharing == null ? true : !!r.sharing,
  deviceId: r.device_id == null ? null : +r.device_id, driverId: r.driver_id == null ? null : +r.driver_id
} : null;

class GpsStore {
  constructor(db, cfg) {
    this.db = db;
    this.cfg = cfg;            /* the whole config object (config.gps + config.alerts) */
    this.lastPhoneLog = {};    /* bus id -> ms of the last phone history row written by this process */
  }

  /* ---------------- devices ---------------- */
  async deviceByImei(imei) {
    const [[d]] = await this.db.query('SELECT * FROM gps_devices WHERE imei=?', [String(imei)]);
    return d || null;
  }
  async recordUnknown(imei, ip, reason) {
    const now = Date.now();
    await this.db.query(`INSERT INTO gps_unknown_devices (imei,first_seen,last_seen,attempts,last_ip,reason) VALUES (?,?,?,1,?,?)
      ON DUPLICATE KEY UPDATE last_seen=VALUES(last_seen), attempts=attempts+1, last_ip=VALUES(last_ip), reason=VALUES(reason)`,
    [String(imei).slice(0, 16), now, now, ip || null, reason || null]);
  }
  async event(deviceId, imei, event, detail, ip) {
    await this.db.query('INSERT INTO gps_device_events (device_id,imei,event,detail,ip,created_at) VALUES (?,?,?,?,?,?)',
      [deviceId || null, imei ? String(imei).slice(0, 16) : null, String(event).slice(0, 30), detail ? String(detail).slice(0, 255) : null, ip || null, Date.now()]);
  }
  async markConnected(device, ip, extra = {}) {
    const now = Date.now();
    await this.db.query(`UPDATE gps_devices SET connection_status='online', last_ip=?, last_connected_at=?, last_login_at=?, last_seen_at=?,
      last_packet_type='login' WHERE id=?`, [ip || null, now, now, now, device.id]);
    await this.event(device.id, device.imei, 'login', extra.detail || null, ip);
  }
  async markDisconnected(device, ip, why) {
    const now = Date.now();
    await this.db.query("UPDATE gps_devices SET connection_status='offline', last_disconnected_at=? WHERE id=?", [now, device.id]);
    await this.event(device.id, device.imei, 'disconnect', why || null, ip);
  }
  /* status fields from heartbeats / alarm packets; only known columns are written */
  async updateDeviceStatus(deviceId, s) {
    const cols = [], vals = [];
    const set = (c, v) => { if (v !== undefined) { cols.push(c + '=?'); vals.push(v); } };
    set('last_seen_at', s.lastSeenAt); set('last_packet_type', s.packetType);
    set('voltage', s.voltage); set('voltage_level', s.voltageLevel); set('gsm_signal', s.gsmSignal);
    set('acc_on', s.acc == null ? undefined : s.acc ? 1 : 0); set('charging', s.charging == null ? undefined : s.charging ? 1 : 0);
    set('gps_fixed', s.gpsFixed == null ? undefined : s.gpsFixed ? 1 : 0); set('satellites', s.satellites);
    set('last_alarm', s.alarm); set('last_alarm_at', s.alarm ? s.lastSeenAt : undefined); set('last_message', s.message);
    if (s.connectionStatus) set('connection_status', s.connectionStatus);
    if (!cols.length) return;
    vals.push(deviceId);
    await this.db.query('UPDATE gps_devices SET ' + cols.join(',') + ' WHERE id=?', vals);
  }

  /* ---------------- tracker (hardware) fixes ---------------- */
  /* fix = { lat, lng, speed, heading, satellites, fixed, recordedAt, historical, packetType, meta } */
  async ingestHardwareFix(device, fix, now = Date.now()) {
    if (!fix.fixed) {
      await this.updateDeviceStatus(device.id, { lastSeenAt: now, packetType: fix.packetType, gpsFixed: false, satellites: fix.satellites });
      return { stored: false, reason: 'no GPS fix' };
    }
    const prev = device.last_fix_at != null && device.last_lat != null
      ? { lat: +device.last_lat, lng: +device.last_lng, recordedAt: +device.last_fix_at } : null;
    const bad = invalidReason(fix, now, this.cfg.gps, prev);
    if (bad) return { stored: false, invalid: true, reason: bad };

    const [ins] = await this.db.query(`INSERT IGNORE INTO gps_hardware_locations
      (device_id,imei,bus_id,lat,lng,speed_kmh,heading,satellites,gps_fixed,recorded_at,received_at,is_historical,packet_type,meta)
      VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?)`,
    [device.id, device.imei, device.bus_id || null, fix.lat, fix.lng, fix.speed, fix.heading, fix.satellites, fix.recordedAt, now,
      fix.historical ? 1 : 0, fix.packetType || null, fix.meta ? JSON.stringify(fix.meta) : null]);
    if (!ins.affectedRows) {
      await this.updateDeviceStatus(device.id, { lastSeenAt: now });
      return { stored: false, duplicate: true, reason: 'duplicate fix' };
    }

    /* newest-fix columns on the device: an older (re-uploaded) fix never replaces a newer one */
    await this.db.query(`UPDATE gps_devices SET last_seen_at=?, last_packet_type=?, gps_fixed=1, satellites=?,
      last_lat=IF(last_fix_at IS NULL OR ?>last_fix_at, ?, last_lat), last_lng=IF(last_fix_at IS NULL OR ?>last_fix_at, ?, last_lng),
      last_speed_kmh=IF(last_fix_at IS NULL OR ?>last_fix_at, ?, last_speed_kmh), last_heading=IF(last_fix_at IS NULL OR ?>last_fix_at, ?, last_heading),
      last_fix_at=GREATEST(COALESCE(last_fix_at,0), ?) WHERE id=?`,
    [now, fix.packetType || null, fix.satellites, fix.recordedAt, fix.lat, fix.recordedAt, fix.lng, fix.recordedAt, fix.speed, fix.recordedAt, fix.heading, fix.recordedAt, device.id]);
    if (prev == null || fix.recordedAt > prev.recordedAt) Object.assign(device, { last_lat: fix.lat, last_lng: fix.lng, last_fix_at: fix.recordedAt });

    if (device.bus_id && device.is_active) {
      await this.upsertSource(device.bus_id, 'hardware', { ...fix, deviceId: device.id, receivedAt: now, sharing: true });
      await this.refreshBus(device.bus_id, now);
      /* valid data again after invalid GPS data: record recovery */
      if (!fix.historical) await this.recoverAlerts("type='invalid_gps' AND device_id=?", [device.id]);
    }
    return { stored: true };
  }

  /* newest fix per bus+source. The guarded assignments keep an older timestamp from overwriting a newer one;
     recorded_at must stay the LAST assignment because MySQL applies them left to right. */
  async upsertSource(busId, source, f) {
    const newer = 'VALUES(recorded_at)>recorded_at';
    await this.db.query(`INSERT INTO bus_gps_sources (bus_id,source,device_id,driver_id,lat,lng,speed_kmh,heading,accuracy_m,satellites,recorded_at,received_at,sharing)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE
        device_id=IF(${newer},VALUES(device_id),device_id), driver_id=IF(${newer},VALUES(driver_id),driver_id),
        lat=IF(${newer},VALUES(lat),lat), lng=IF(${newer},VALUES(lng),lng), speed_kmh=IF(${newer},VALUES(speed_kmh),speed_kmh),
        heading=IF(${newer},VALUES(heading),heading), accuracy_m=IF(${newer},VALUES(accuracy_m),accuracy_m), satellites=IF(${newer},VALUES(satellites),satellites),
        received_at=IF(${newer},VALUES(received_at),received_at), sharing=IF(VALUES(recorded_at)>=recorded_at,VALUES(sharing),sharing),
        recorded_at=GREATEST(recorded_at,VALUES(recorded_at))`,
    [busId, source, f.deviceId || null, f.driverId || null, f.lat, f.lng, f.speed == null ? null : f.speed, f.heading == null ? null : f.heading,
      f.accuracy == null ? null : f.accuracy, f.satellites == null ? null : f.satellites, f.recordedAt, f.receivedAt, f.sharing === false ? 0 : 1]);
  }

  /* ---------------- phone fixes ---------------- */
  async ingestPhoneFix(bus, driverId, fix, now = Date.now()) {
    const [[prevRow]] = await this.db.query("SELECT lat,lng,recorded_at FROM bus_gps_sources WHERE bus_id=? AND source='phone'", [bus.id]);
    const prev = prevRow ? { lat: +prevRow.lat, lng: +prevRow.lng, recordedAt: +prevRow.recorded_at } : null;
    const bad = invalidReason(fix, now, this.cfg.gps, prev && now - prev.recordedAt < 120000 ? prev : null);
    if (bad) return { stored: false, invalid: true, reason: bad };
    if (prev && fix.recordedAt < prev.recordedAt) return { stored: false, reason: 'older than the newest phone fix' };
    if (now - (this.lastPhoneLog[bus.id] || 0) >= this.cfg.gps.phoneHistoryMinMs) {
      this.lastPhoneLog[bus.id] = now;
      await this.db.query(`INSERT IGNORE INTO gps_phone_locations (bus_id,driver_id,lat,lng,speed_kmh,heading,accuracy_m,recorded_at,received_at)
        VALUES (?,?,?,?,?,?,?,?,?)`, [bus.id, driverId, fix.lat, fix.lng, fix.speed, fix.heading, fix.accuracy, fix.recordedAt, now]);
    }
    await this.upsertSource(bus.id, 'phone', { ...fix, driverId, receivedAt: now, sharing: true });
    const sel = await this.refreshBus(bus.id, now);
    return { stored: true, selection: sel };
  }
  async stopPhone(busId, now = Date.now()) {
    await this.db.query("UPDATE bus_gps_sources SET sharing=0 WHERE bus_id=? AND source='phone'", [busId]);
    return this.refreshBus(busId, now);
  }

  /* ---------------- unified location ---------------- */
  async loadStates(busIds, now = Date.now()) {
    const where = busIds ? ' WHERE b.id IN (?)' : '';
    const args = busIds ? [busIds] : [];
    if (busIds && !busIds.length) return [];
    const [buses] = await this.db.query(`SELECT b.id,b.bus_number,b.route_id,r.code route_code,r.name route_name,b.lat,b.lng,b.speed_kmh,b.heading,b.last_seen,
      b.on_trip,b.location_source,b.location_recorded_at,b.gps_source_mode,b.driver_id,COALESCE(u.name,b.driver_name) driver,COALESCE(u.phone,b.driver_phone) driver_phone,
      b.availability,b.unavailable_reason,b.colour,b.tracking_method,b.selected_status,b.selected_source,
      t.id trip_id,t.trip_type,t.description trip_description,t.started_at trip_started_at,t.driver_id trip_driver_id,
      (SELECT MAX(x.ended_at) FROM trips x WHERE x.bus_id=b.id AND x.status='completed') last_trip_ended_at
      FROM buses b LEFT JOIN routes r ON r.id=b.route_id LEFT JOIN users u ON u.id=b.driver_id
      LEFT JOIN trips t ON t.bus_id=b.id AND t.status='active'${where} ORDER BY b.id`, args);
    const ids = buses.map(b => b.id);
    if (!ids.length) return [];
    const [srcs] = await this.db.query('SELECT * FROM bus_gps_sources WHERE bus_id IN (?)', [ids]);
    const [devs] = await this.db.query(`SELECT id,imei,label,model,bus_id,is_active,connection_status,last_seen_at,last_fix_at,last_lat,last_lng,gps_fixed,satellites,
      voltage,voltage_level,gsm_signal,acc_on,charging,last_alarm,last_alarm_at,last_ip FROM gps_devices WHERE bus_id IN (?)`, [ids]);
    const src = {}, dev = {};
    srcs.forEach(s => { (src[s.bus_id] = src[s.bus_id] || {})[s.source] = s; });
    devs.forEach(d => { dev[d.bus_id] = d; });
    return buses.map(b => this.buildState(b, src[b.id] || {}, dev[b.id] || null, now));
  }

  buildState(b, s, d, now) {
    const cfg = this.cfg.gps;
    const device = d ? { id: d.id, imei: d.imei, label: d.label, model: d.model, isActive: !!d.is_active, connectionStatus: d.connection_status,
      lastSeenAt: n(d.last_seen_at), lastFixAt: n(d.last_fix_at), gpsFixed: d.gps_fixed == null ? null : !!d.gps_fixed, satellites: d.satellites,
      voltage: n(d.voltage), voltageLevel: d.voltage_level, gsmSignal: d.gsm_signal, acc: d.acc_on == null ? null : !!d.acc_on,
      charging: d.charging == null ? null : !!d.charging, lastAlarm: d.last_alarm, lastAlarmAt: n(d.last_alarm_at), lastIp: d.last_ip } : null;
    const hwRow = fixFromRow(s.hardware, 'hardware');
    const hw = device && device.isActive && hwRow && (!hwRow.deviceId || hwRow.deviceId === device.id) ? hwRow : null;
    const phone = fixFromRow(s.phone, 'phone');
    const lastKnown = b.lat != null ? { source: b.location_source || null, lat: +b.lat, lng: +b.lng, speed: n(b.speed_kmh), heading: b.heading,
      recordedAt: n(b.location_recorded_at != null ? b.location_recorded_at : b.last_seen), receivedAt: n(b.last_seen) } : null;
    const selection = selectSource({ hardware: hw, phone, lastKnown: lastKnown && lastKnown.recordedAt != null ? lastKnown : null, now, cfg, mode: b.gps_source_mode || 'auto' });
    return {
      bus: { id: b.id, busNumber: b.bus_number, routeId: b.route_id, routeCode: b.route_code || null, routeName: b.route_name || null,
        driverId: b.driver_id, driver: b.driver || null, driverPhone: b.driver_phone || null, mode: b.gps_source_mode || 'auto',
        onTrip: b.trip_id != null, availability: b.availability, unavailableReason: b.unavailable_reason,
        colour: b.colour || null, trackingMethod: b.tracking_method || 'phone', selectedStatus: b.selected_status || null, selectedSource: b.selected_source || null,
        lastTripEndedAt: n(b.last_trip_ended_at),
        trip: b.trip_id != null ? { id: b.trip_id, type: b.trip_type, description: b.trip_description || null, startedAt: n(b.trip_started_at), driverId: b.trip_driver_id } : null,
        persisted: { source: b.location_source, recordedAt: n(b.location_recorded_at) } },
      device, hardware: hwRow, phone, selection,
      hwStatus: hardwareStatus({ device, hardware: hw, now, cfg }),
      phoneStatus: phoneStatus({ phone, now, cfg })
    };
  }

  /* recompute the selected source for one bus and save it to buses.* (the "unified" location) + the unified log */
  async refreshBus(busId, now = Date.now()) {
    const [st] = await this.loadStates([busId], now);
    if (!st) return null;
    await this.persistSelection(st, now);
    return st.selection;
  }
  async persistSelection(st, now = Date.now()) {
    const sel = st.selection, b = st.bus, src = sel.source || null;
    /* source switching / recovery history: written once per change (the conditional UPDATE lets only one process record it) */
    if (b.selectedStatus !== sel.status || b.selectedSource !== src) {
      const [c] = await this.db.query('UPDATE buses SET selected_status=?, selected_source=? WHERE id=? AND selected_status<=>? AND selected_source<=>?',
        [sel.status, src, b.id, b.selectedStatus, b.selectedSource]);
      if (c.affectedRows) {
        await this.db.query('INSERT INTO gps_source_events (bus_id,from_status,from_source,to_status,to_source,reason,created_at) VALUES (?,?,?,?,?,?,?)',
          [b.id, b.selectedStatus, b.selectedSource, sel.status, src, String(sel.reason || '').slice(0, 120), now]);
        b.selectedStatus = sel.status; b.selectedSource = src;
      }
    }
    if (sel.status === 'live') {
      const f = sel.fix;
      const [r] = await this.db.query(`UPDATE buses SET lat=?,lng=?,speed_kmh=?,heading=?,last_seen=?,location_source=?,location_recorded_at=?
        WHERE id=? AND (location_recorded_at IS NULL OR location_recorded_at<? OR location_source IS NULL OR location_source<>?)`,
      [f.lat, f.lng, f.speed == null ? 0 : Math.min(999, f.speed), f.heading == null ? 0 : Math.round(f.heading) % 360, now, sel.source, f.recordedAt, b.id, f.recordedAt, sel.source]);
      if (r.affectedRows) {
        /* existing "Bus records" table: one row per bus and source every GPS_UNIFIED_LOG_SECONDS (a source switch is logged at once) */
        await this.db.query(`INSERT INTO gps_locations (bus_id,lat,lng,speed_kmh,heading,source,device_id,fix_time)
          SELECT ?,?,?,?,?,?,?,? FROM DUAL WHERE NOT EXISTS
          (SELECT 1 FROM gps_locations WHERE bus_id=? AND source=? AND fix_time IS NOT NULL AND fix_time>? AND fix_time<=?)`,
        [b.id, f.lat, f.lng, f.speed == null ? 0 : Math.min(999, f.speed), f.heading == null ? 0 : Math.round(f.heading) % 360, sel.source,
          sel.source === 'hardware' ? (f.deviceId || null) : null, f.recordedAt, b.id, sel.source, f.recordedAt - this.cfg.gps.unifiedLogMinMs, f.recordedAt + this.cfg.gps.unifiedLogMinMs]);
      }
    }
  }

  /* JSON for the dashboards. Non-admins do not get the IMEI, IP or electrical details of the tracker. */
  view(st, isAdmin) {
    const sel = st.selection, f = sel.fix;
    const hwFix = st.hardware, ph = st.phone, d = st.device;
    const out = {
      id: st.bus.id, busNumber: st.bus.busNumber, routeCode: st.bus.routeCode, routeName: st.bus.routeName, driver: st.bus.driver, mode: st.bus.mode,
      colour: st.bus.colour, trackingMethod: st.bus.trackingMethod,
      trip: st.bus.trip ? { active: true, id: st.bus.trip.id, type: st.bus.trip.type, description: st.bus.trip.description, startedAt: st.bus.trip.startedAt } : { active: false },
      status: sel.status, source: sel.source, reason: sel.reason,
      /* live = a fresh fix from the selected source; stale = only an older fix exists (shown with its time); unavailable = nothing received */
      freshness: sel.status === 'live' ? 'live' : sel.status === 'last_known' ? 'stale' : 'unavailable',
      lat: f ? f.lat : null, lng: f ? f.lng : null, speed: f && sel.status === 'live' ? f.speed : null, heading: f ? f.heading : null,
      recordedAt: f ? f.recordedAt : null, receivedAt: f ? f.receivedAt : null,
      hardware: { status: st.hwStatus, installed: !!d, lastSeenAt: d ? d.lastSeenAt : null, lastFixAt: hwFix ? hwFix.recordedAt : (d ? d.lastFixAt : null),
        lat: hwFix ? hwFix.lat : null, lng: hwFix ? hwFix.lng : null, speed: hwFix ? hwFix.speed : null, satellites: hwFix ? hwFix.satellites : (d ? d.satellites : null),
        acc: d ? d.acc : null },
      phone: { status: st.phoneStatus, sharing: ph ? ph.sharing : false, lastAt: ph ? ph.recordedAt : null, lat: ph ? ph.lat : null, lng: ph ? ph.lng : null,
        speed: ph ? ph.speed : null, accuracy: ph ? ph.accuracy : null }
    };
    if (isAdmin && d) Object.assign(out.hardware, { deviceId: d.id, imei: d.imei, label: d.label, connection: d.connectionStatus, voltage: d.voltage,
      voltageLevel: d.voltageLevel, gsmSignal: d.gsmSignal, charging: d.charging, gpsFixed: d.gpsFixed, lastAlarm: d.lastAlarm, lastAlarmAt: d.lastAlarmAt });
    if (isAdmin) out.driverPhone = st.bus.driverPhone;
    return out;
  }

  /* Parent (student) view: no coordinates, speed or tracker position unless the bus has an active trip. */
  static redact(v, message) {
    const out = Object.assign({}, v, { lat: null, lng: null, speed: null, heading: null, recordedAt: null, receivedAt: null, reason: null, source: null,
      status: 'hidden', freshness: 'hidden', locationHidden: true, message: message || 'Bus has not started its trip.' });
    out.hardware = { status: v.hardware.status, installed: v.hardware.installed };
    out.phone = { status: v.phone.status };
    delete out.driverPhone;
    return out;
  }

  /* ---------------- alerts ---------------- */
  /* Insert an alert. With cooldownMs, a repeat of the same type for the same bus while an earlier one is still open
     (active / acknowledged) and younger than the cooldown is merged into it (occurrences + 1) instead of creating a new
     row: one ongoing problem stays one alert. Returns the new id, or null when merged. */
  async raiseAlert(a) {
    const busKey = a.busId ? ['bus_id=?', a.busId] : ['bus_label<=>?', a.busLabel || null];
    const now = Date.now();
    if (a.cooldownMs) {
      const [[dup]] = await this.db.query(`SELECT id FROM alerts WHERE type=? AND ${busKey[0]} AND status IN ('active','acknowledged')
        AND created_at > NOW() - INTERVAL ? SECOND ORDER BY id DESC LIMIT 1`, [a.type, busKey[1], Math.ceil(a.cooldownMs / 1000)]);
      if (dup) {
        await this.db.query('UPDATE alerts SET occurrences=occurrences+1, last_seen_at=?, speed_kmh=GREATEST(COALESCE(speed_kmh,0),COALESCE(?,0)) WHERE id=?',
          [now, a.speed == null ? null : Math.min(9999, a.speed), dup.id]);
        return null;
      }
    }
    const [r] = await this.db.query(`INSERT INTO alerts (type,bus_id,user_id,who,bus_label,phone,lat,lng,speed_kmh,source,device_id,detail,needs_notify,status,last_seen_at,cond_key)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [a.type, a.busId || null, a.userId || null, a.who ? String(a.who).slice(0, 100) : null, a.busLabel ? String(a.busLabel).slice(0, 40) : null,
      a.phone || null, a.lat == null ? null : a.lat, a.lng == null ? null : a.lng, a.speed == null ? null : Math.min(9999, a.speed),
      a.source || null, a.deviceId || null, a.detail ? String(a.detail).slice(0, 255) : null, a.needsNotify ? 1 : 0,
      'active', now, a.condKey || null]);
    return r.insertId;
  }
  /* the problem has gone away by itself: record recovery on open alerts (they stay in the history) */
  async recoverAlerts(where, args, detail) {
    const [r] = await this.db.query(`UPDATE alerts SET status=IF(status IN ('active','acknowledged'),'recovered',status), recovered_at=COALESCE(recovered_at,?)
      WHERE status IN ('active','acknowledged') AND ${where}`, [Date.now(), ...args]);
    return r.affectedRows;
  }
}

module.exports = { GpsStore, fixFromRow, redact: GpsStore.redact };
