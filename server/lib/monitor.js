/* GPS monitor (automatic alerts). Runs every GPS_MONITOR_INTERVAL_SECONDS in exactly one process
 * (the API server, or server/worker.js when the API runs on Vercel); a MySQL named lock makes a second copy skip its turn.
 *  - re-selects the source of every bus (stale tracker -> phone, and back) and saves it, with a source-switch history;
 *  - automatic alerts, each raised ONCE per incident and marked "recovered" when the condition ends:
 *      over-speed (sustained: OVERSPEED_MIN_SAMPLES readings over OVERSPEED_MIN_SECONDS, not one stray reading),
 *      unexpected stop (during an active trip, after the bus has moved, away from any stop with known coordinates,
 *                       engine not switched off), GPS lost (live before, nothing fresh now, trip still running),
 *      tracker connected without a GPS fix, tracker offline (only for a tracker that has connected before);
 *    invalid GPS data, tracker SOS / power cut / tamper are raised by the TCP service (merged while open);
 *  - sends the notifications for alerts the TCP service saved; runs stop notifications during active trips; prunes history. */
'use strict';
const { haversineMeters } = require('./select-source');

function createMonitor({ db, store, cfg, notify, trackStops, logger = console }) {
  const A = cfg.alerts;
  const mem = {};            /* bus id -> per-bus state */
  const cond = new Map();    /* cond_key -> { active, alertId } */
  let loaded = false, running = false, lastPrune = 0;
  let stopsCache = { t: 0, v: {} };

  async function loadConditions() {
    const [r] = await db.query('SELECT cond_key,active,alert_id FROM alert_conditions');
    r.forEach(x => cond.set(x.cond_key, { active: !!x.active, alertId: x.alert_id }));
    loaded = true;
  }
  /* raise when a condition starts, stay quiet while it lasts, record recovery and re-arm when it ends */
  async function condition(key, active, raise) {
    const was = cond.get(key) || { active: false, alertId: null };
    if (active === was.active) return was.alertId;
    let id = was.alertId;
    if (active) id = await raise();
    else if (was.alertId) await store.recoverAlerts('id=?', [was.alertId]);
    cond.set(key, { active, alertId: id });
    await db.query(`INSERT INTO alert_conditions (cond_key,active,since,alert_id,updated_at) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE active=VALUES(active), since=IF(VALUES(active)=1,VALUES(since),since), alert_id=IF(VALUES(active)=1,VALUES(alert_id),alert_id), updated_at=VALUES(updated_at)`,
    [key, active ? 1 : 0, Date.now(), id, Date.now()]);
    return id;
  }
  async function raise(a, key) {
    const id = await store.raiseAlert(Object.assign({ condKey: key }, a));
    if (id) notify(id, a.type, { who: a.who, bus: a.busLabel, lat: a.lat, lng: a.lng, speed: a.speed, detail: a.detail });
    return id;
  }
  async function routeStops() {
    if (Date.now() - stopsCache.t < 60000) return stopsCache.v;
    const [r] = await db.query('SELECT route_id,lat,lng FROM route_stops WHERE lat IS NOT NULL AND lng IS NOT NULL');
    const v = {}; r.forEach(s => { (v[s.route_id] = v[s.route_id] || []).push([+s.lat, +s.lng]); });
    stopsCache = { t: Date.now(), v }; return v;
  }

  async function checkBus(st, now, stops) {
    const b = st.bus, sel = st.selection, f = sel.fix, m = mem[b.id] = mem[b.id] || {};
    await store.persistSelection(st, now);
    const label = b.busNumber, live = sel.status === 'live', trip = b.trip;
    const base = { busId: b.id, busLabel: label, source: sel.source || 'system', lat: f ? f.lat : null, lng: f ? f.lng : null };
    /* a new trip starts the movement context afresh */
    const tripId = trip ? trip.id : null;
    if (m.tripId !== tripId) { m.tripId = tripId; m.moved = false; m.stillSince = null; }
    if (live && f.speed != null && f.speed >= A.movingKmh) m.moved = true;

    /* ---- over-speed: sustained readings on the selected live source ---- */
    const overNow = live && f.speed != null && f.speed > A.speedLimitKmh;
    if (overNow) {
      if (!m.over) m.over = { since: f.recordedAt, last: f.recordedAt, fixes: new Set(), max: 0 };
      m.over.fixes.add(f.recordedAt); m.over.last = Math.max(m.over.last, f.recordedAt); m.over.max = Math.max(m.over.max, f.speed);
    } else if (!live || (f && f.speed != null && f.speed <= A.speedLimitKmh - A.overspeedHysteresisKmh)) m.over = null;
    const key = 'overspeed:' + b.id, prev = cond.get(key);
    const sustained = !!m.over && m.over.fixes.size >= A.overspeedMinSamples && m.over.last - m.over.since >= A.overspeedMinMs;
    const overActive = sustained || (!!(prev && prev.active) && !!m.over);
    const oid = await condition(key, overActive, () => raise(Object.assign({}, base, { type: 'overspeed',
      who: sel.source === 'hardware' ? 'GPS tracker' : (b.driver || 'Driver phone'), speed: Math.round(m.over.max),
      detail: 'Speed ' + Math.round(m.over.max) + ' km/h for ' + Math.round((m.over.last - m.over.since) / 1000) + ' s, limit ' + A.speedLimitKmh + ' km/h' }), key));
    if (overActive && oid && m.over) await db.query('UPDATE alerts SET speed_kmh=GREATEST(COALESCE(speed_kmh,0),?), last_seen_at=? WHERE id=?', [Math.round(m.over.max), now, oid]);

    /* ---- unexpected stop ---- */
    const engineOff = st.device && st.device.acc === false && sel.source === 'hardware';
    if (live && !engineOff && f.speed != null && f.speed < A.stillKmh) { if (!m.stillSince) m.stillSince = f.recordedAt; }
    else if (!live || (f && f.speed != null && f.speed >= A.movingKmh) || engineOff) m.stillSince = null;
    const nearStop = live && (stops[b.routeId] || []).some(p => haversineMeters(p[0], p[1], f.lat, f.lng) < A.stopRadiusM);
    const tripOk = A.stoppageOnlyDuringTrip ? !!trip : true;
    const stopped = !!(m.stillSince && now - m.stillSince >= A.stoppageMs && !nearStop && tripOk && m.moved);
    await condition('stoppage:' + b.id, stopped, () => raise(Object.assign({}, base, { type: 'stoppage', who: 'SafeRide monitor', speed: 0,
      detail: 'Stopped for ' + Math.round((now - m.stillSince) / 60000) + ' min during the trip, away from any stop with known coordinates' }), 'stoppage:' + b.id));

    /* ---- GPS lost: was live, nothing fresh now, while the trip is evidently still running ---- */
    if (live) { m.wasLive = true; m.lostSince = null; }
    else if (m.wasLive && !m.lostSince) m.lostSince = now;
    const tripRunning = !!trip || !!(st.phone && st.phone.sharing) || !!(st.device && st.device.acc === true);
    const lost = !live && !!m.lostSince && now - m.lostSince >= A.gpsLostMs && tripRunning;
    if (!live && !tripRunning && m.lostSince) { m.wasLive = false; m.lostSince = null; }
    await condition('gps_lost:' + b.id, lost, () => raise(Object.assign({}, base, { type: 'gps_lost', who: 'SafeRide monitor',
      detail: b.trackingMethod === 'phone' ? 'No live location from the driver phone' : 'No live location from the tracker or the driver phone' }), 'gps_lost:' + b.id));

    /* ---- tracker health (only buses with an active tracker assigned) ---- */
    if (st.device && st.device.isActive) {
      const noFix = st.hwStatus === 'no_fix' && st.device.acc !== false;
      if (noFix) { if (!m.noFixSince) m.noFixSince = now; } else m.noFixSince = null;
      await condition('hw_nofix:' + st.device.id, !!(m.noFixSince && now - m.noFixSince >= A.gpsLostMs), () =>
        raise(Object.assign({}, base, { type: 'gps_lost', who: 'GPS tracker', source: 'hardware', deviceId: st.device.id,
          detail: 'Tracker is connected but has no GPS fix' }), 'hw_nofix:' + st.device.id));
      /* communication failure: heard before (a never-connected tracker is not "offline"), silent now */
      const silent = st.device.lastSeenAt != null && now - st.device.lastSeenAt >= A.deviceOfflineMs;
      await condition('dev_off:' + st.device.id, silent, () => raise(Object.assign({}, base, { type: 'device_offline', who: 'GPS tracker',
        source: 'hardware', deviceId: st.device.id, detail: 'No data from the tracker for ' + Math.round((now - st.device.lastSeenAt) / 60000) + ' min' }), 'dev_off:' + st.device.id));
    }

    /* stop notifications to students run only during an active trip (parents' location privacy) */
    if (live && trip && trackStops && m.lastStopFix !== f.recordedAt) {
      m.lastStopFix = f.recordedAt;
      trackStops({ id: b.id, bus_number: label, route_id: b.routeId }, f.lat, f.lng, f.speed || 0, now).catch(e => logger.error('stops', e.message));
    }
  }

  let lockCon = null;
  async function haveLock() {
    try {
      if (!lockCon) lockCon = await db.getConnection();
      const [[r]] = await lockCon.query("SELECT IS_USED_LOCK('saferide_monitor')=CONNECTION_ID() mine");
      if (r.mine) return true;
      const [[g]] = await lockCon.query("SELECT GET_LOCK('saferide_monitor', 0) ok");
      return !!g.ok;
    } catch (e) { if (lockCon) { try { lockCon.destroy(); } catch (x) {} lockCon = null; } throw e; }
  }

  async function tick() {
    if (running) return; running = true;
    try {
      if (!(await haveLock())) return;             /* another process is the monitor */
      if (!loaded) await loadConditions();
      const now = Date.now();
      const states = await store.loadStates(null, now);
      const stops = await routeStops();
      for (const st of states) { try { await checkBus(st, now, stops); } catch (e) { logger.error('monitor bus', st.bus.id, e.message); } }
      /* alerts saved by the TCP service that still need SMS / push */
      const [pending] = await db.query('SELECT id,type,who,bus_label,lat,lng,speed_kmh FROM alerts WHERE needs_notify=1 ORDER BY id LIMIT 20');
      for (const a of pending) {
        await db.query('UPDATE alerts SET needs_notify=0 WHERE id=?', [a.id]);
        notify(a.id, a.type, { who: a.who, bus: a.bus_label, lat: a.lat, lng: a.lng, speed: a.speed_kmh });
      }
      if (now - lastPrune > 3600000) { lastPrune = now; await prune(now); }
    } catch (e) { logger.error('monitor', e.message); }
    finally { running = false; }
  }

  async function prune(now) {
    const cut = now - cfg.gps.historyRetentionDays * 86400000;
    await db.query('DELETE FROM gps_hardware_locations WHERE received_at<? LIMIT 50000', [cut]);
    await db.query('DELETE FROM gps_phone_locations WHERE received_at<? LIMIT 50000', [cut]);
    await db.query('DELETE FROM gps_source_events WHERE created_at<? LIMIT 50000', [cut]);
    await db.query('DELETE FROM gps_device_events WHERE created_at<? LIMIT 50000', [now - 30 * 86400000]);
  }

  let timer = null;
  return {
    tick, mem, cond,
    start() { if (!timer) { timer = setInterval(tick, A.monitorIntervalMs); timer.unref(); setTimeout(tick, 1500).unref(); } },
    stop() { clearInterval(timer); timer = null; if (lockCon) { lockCon.query("SELECT RELEASE_LOCK('saferide_monitor')").catch(() => {}).finally(() => { try { lockCon.release(); } catch (e) {} lockCon = null; }); } }
  };
}

module.exports = { createMonitor };
