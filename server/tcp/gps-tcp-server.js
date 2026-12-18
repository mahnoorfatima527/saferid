/* SafeRide GPS TCP service: a persistent TCP listener for GT06-protocol trackers (J16).
 *
 * Run it on a host that accepts public TCP connections (a VPS), NOT on Vercel:
 *     cd server && npm run tcp          (or: node tcp/gps-tcp-server.js)
 *
 * It writes straight into the same MySQL database as the API (use DB_SSL=true when the database is remote),
 * so the API server, the dashboards and this service never need to talk to each other directly.
 *
 * Device authentication: GT06 has no password or token. The strongest checks the protocol allows are used:
 *   1. a connection must start with a valid login packet (CRC-checked) within TCP_LOGIN_TIMEOUT_SECONDS;
 *   2. the IMEI must be registered by an admin AND active, otherwise nothing is stored and the socket is closed;
 *   3. every later packet must pass CRC, length and value checks and must arrive on that logged-in socket;
 *   4. optional source-address allow list (TCP_ALLOWED_CIDRS), connection caps and packet-rate limits.
 * Anyone who knows a registered IMEI can still impersonate the device; see docs/SECURITY.md for mitigations.
 */
'use strict';
const net = require('net');
const http = require('http');
const config = require('../lib/config');
const { createPool } = require('../lib/db');
const { migrate } = require('../lib/migrate');
const { GpsStore } = require('../lib/gps-store');
const gt06 = require('../lib/gt06');

const log = (...a) => console.log(new Date().toISOString(), '[tcp]', ...a);
const warn = (...a) => console.warn(new Date().toISOString(), '[tcp]', ...a);

/* ---------- small helpers ---------- */
function ipv4ToInt(ip) { const p = ip.split('.').map(Number); return p.length === 4 && p.every(x => x >= 0 && x <= 255) ? ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0 : null; }
function cidrMatch(ip, cidr) {
  ip = String(ip || '').replace(/^::ffff:/, '');
  const [base, bitsS] = cidr.split('/'); const bits = bitsS == null ? 32 : +bitsS;
  const a = ipv4ToInt(ip), b = ipv4ToInt(base);
  if (a == null || b == null || !(bits >= 0 && bits <= 32)) return ip === cidr;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

function createGpsTcpServer({ db, store, cfg = config, logger = { log, warn } } = {}) {
  const sessions = new Set();          /* every open socket */
  const byImei = new Map();            /* imei -> session (one live connection per device) */
  const perIp = new Map();
  const blocked = new Map();           /* ip -> unblock time (after unknown-device logins) */
  const retry = [];                    /* fixes that failed to save because the database was unreachable */
  const stats = { started: Date.now(), accepted: 0, rejected: 0, packets: 0, badPackets: 0, fixes: 0, duplicates: 0, invalid: 0 };
  const T = cfg.tcp;

  const safe = (p, what) => Promise.resolve(p).catch(e => logger.warn(what + ':', e.message));

  async function handleMessage(s, msg) {
    const now = Date.now();
    s.lastPacketAt = now;
    if (!s.device) {
      if (msg.proto !== gt06.PROTO.LOGIN) {
        await safe(store.event(null, null, 'rejected', 'packet 0x' + msg.proto.toString(16) + ' before login', s.ip), 'event');
        return close(s, 'packet before login');
      }
      const dev = await store.deviceByImei(msg.imei);
      if (!dev || !dev.is_active) {
        stats.rejected++;
        const reason = dev ? 'device deactivated' : 'unknown IMEI';
        logger.warn('rejected login', msg.imei, 'from', s.ip, '-', reason);
        await safe(store.recordUnknown(msg.imei, s.ip, reason), 'unknown');
        await safe(store.event(dev ? dev.id : null, msg.imei, 'rejected', reason, s.ip), 'event');
        if (T.unknownBlockMs) blocked.set(s.ip, now + T.unknownBlockMs);
        return close(s, reason);             /* no acknowledgement: the device is not accepted */
      }
      /* a reconnect replaces the old socket of the same device */
      const old = byImei.get(dev.imei);
      if (old && old !== s) { old.replaced = true; close(old, 'replaced by a new connection'); }
      s.device = dev; s.imei = dev.imei; byImei.set(dev.imei, s);
      clearTimeout(s.loginTimer);
      if (msg.timezoneMinutes != null) s.loginTz = msg.timezoneMinutes;
      await store.markConnected(dev, s.ip, { detail: msg.typeId != null ? 'type 0x' + msg.typeId.toString(16) : null });
      logger.log('login', dev.imei, 'from', s.ip, dev.bus_id ? 'bus ' + dev.bus_id : '(not assigned to a bus)');
      return reply(s, msg);
    }
    if (msg.proto === gt06.PROTO.LOGIN) {
      if (msg.imei !== s.imei) return close(s, 'IMEI changed on an open connection');
      return reply(s, msg);
    }

    const dev = s.device;
    reply(s, msg);   /* acknowledge first: the tracker waits for it before sending the next packet */

    if (gt06.GPS_TYPES.has(msg.proto)) {
      const fix = { lat: msg.lat, lng: msg.lng, speed: msg.speed, heading: msg.course, satellites: msg.satellites, fixed: msg.fixed,
        recordedAt: msg.time, historical: !!msg.historical, packetType: msg.type,
        meta: { serial: msg.serial, mcc: msg.mcc, mnc: msg.mnc, lac: msg.lac, cell: msg.cellId, acc: msg.acc, mileage: msg.mileage } };
      await saveFix(dev, fix, s);
      const status = { lastSeenAt: now, packetType: msg.type };
      if (msg.acc != null) status.acc = msg.acc;
      if (msg.voltageLevel != null) status.voltageLevel = msg.voltageLevel;
      if (msg.gsmSignal != null) status.gsmSignal = msg.gsmSignal;
      if (msg.charging != null) status.charging = msg.charging;
      if (msg.alarm) status.alarm = msg.alarm;
      await safe(store.updateDeviceStatus(dev.id, status), 'status');
      if (msg.alarm) await deviceAlarm(dev, msg.alarm, fix, s);
      return;
    }
    if (msg.proto === gt06.PROTO.STATUS || msg.proto === gt06.PROTO.HEARTBEAT) {
      await safe(store.updateDeviceStatus(dev.id, { lastSeenAt: now, packetType: msg.type, acc: msg.acc, charging: msg.charging,
        voltage: msg.voltage, voltageLevel: msg.voltageLevel, gsmSignal: msg.gsmSignal, connectionStatus: 'online',
        gpsFixed: msg.gpsTracking === false ? false : undefined, alarm: msg.alarm || undefined }), 'heartbeat');
      if (msg.alarm) await deviceAlarm(dev, msg.alarm, null, s);
      return;
    }
    if (msg.proto === gt06.PROTO.INFO) {
      return safe(store.updateDeviceStatus(dev.id, { lastSeenAt: now, packetType: msg.type, voltage: msg.voltage, message: msg.text }), 'info');
    }
    if (msg.proto === gt06.PROTO.STRING || msg.proto === gt06.PROTO.STRING_INFO) {
      await safe(store.updateDeviceStatus(dev.id, { lastSeenAt: now, packetType: msg.type, message: msg.text || '' }), 'string');
      return safe(store.event(dev.id, dev.imei, 'message', msg.text, s.ip), 'event');
    }
    /* time request, LBS-only (no GPS fix) and unknown types: keep the device marked as alive */
    await safe(store.updateDeviceStatus(dev.id, { lastSeenAt: now, packetType: msg.type, gpsFixed: msg.lbsOnly ? false : undefined }), 'touch');
    if (msg.unknown) await safe(store.event(dev.id, dev.imei, 'unknown_packet', 'protocol 0x' + msg.proto.toString(16), s.ip), 'event');
  }

  async function saveFix(dev, fix, s) {
    try {
      const r = await store.ingestHardwareFix(dev, fix);
      if (r.stored) stats.fixes++;
      else if (r.duplicate) stats.duplicates++;
      else if (r.invalid) {
        stats.invalid++;
        await safe(store.event(dev.id, dev.imei, 'invalid_gps', r.reason, s.ip), 'event');
        if (dev.bus_id) await safe(store.raiseAlert({ type: 'invalid_gps', busId: dev.bus_id, busLabel: await busLabel(dev.bus_id), who: 'GPS tracker',
          source: 'hardware', deviceId: dev.id, lat: fix.lat, lng: fix.lng, detail: r.reason, cooldownMs: 30 * 60000 }), 'alert');
      }
    } catch (e) {
      logger.warn('could not save fix for', dev.imei, '-', e.message, '(queued for retry)');
      if (retry.length < 2000) retry.push({ dev, fix, tries: 0 });
    }
  }
  const labels = {};
  async function busLabel(busId) {
    if (labels[busId] && Date.now() - labels[busId].t < 60000) return labels[busId].v;
    const [[b]] = await db.query('SELECT bus_number FROM buses WHERE id=?', [busId]);
    labels[busId] = { t: Date.now(), v: b ? b.bus_number : null }; return labels[busId].v;
  }
  async function deviceAlarm(dev, alarm, fix, s) {
    /* heartbeats repeat the alarm bits until the alarm clears: record each alarm once per minute per connection */
    if (s.lastAlarm === alarm && Date.now() - s.lastAlarmAt < 60000) return;
    s.lastAlarm = alarm; s.lastAlarmAt = Date.now();
    await safe(store.event(dev.id, dev.imei, 'alarm', alarm, s.ip), 'event');
    if (!dev.bus_id) return;
    const map = { sos: 'sos', overspeed: 'overspeed', power_cut: 'power_cut', tamper: 'tamper' };
    const type = map[alarm]; if (!type) return;
    await safe(store.raiseAlert({ type, busId: dev.bus_id, busLabel: await busLabel(dev.bus_id), who: 'GPS tracker (' + alarm.replace('_', ' ') + ')',
      source: 'hardware', deviceId: dev.id, lat: fix && fix.fixed ? fix.lat : null, lng: fix && fix.fixed ? fix.lng : null, speed: fix ? fix.speed : null,
      detail: 'Alarm sent by the tracker', needsNotify: type === 'sos' || type === 'overspeed', cooldownMs: type === 'sos' ? 60000 : 5 * 60000 }), 'alarm');
  }

  function reply(s, msg) {
    const out = gt06.responseFor(msg);
    if (out && !s.socket.destroyed) s.socket.write(out);
  }

  function close(s, why) {
    if (s.closed) return;
    s.closed = true; s.why = why;
    try { s.socket.end(); } catch (e) {}
    setTimeout(() => { try { s.socket.destroy(); } catch (e) {} }, 2000).unref();
  }

  function onConnection(socket) {
    const ip = String(socket.remoteAddress || '').replace(/^::ffff:/, '');
    const now = Date.now();
    if (T.allowedCidrs.length && !T.allowedCidrs.some(c => cidrMatch(ip, c))) { stats.rejected++; return socket.destroy(); }
    if ((blocked.get(ip) || 0) > now) { stats.rejected++; return socket.destroy(); }
    if (sessions.size >= T.maxConnections || (perIp.get(ip) || 0) >= T.maxPerIp) { stats.rejected++; return socket.destroy(); }
    stats.accepted++;
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    const s = { socket, ip, splitter: new gt06.FrameSplitter(), device: null, imei: null, connectedAt: now, lastPacketAt: now, window: [], queue: Promise.resolve() };
    sessions.add(s);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 60000);
    socket.setTimeout(T.idleTimeoutMs, () => close(s, 'idle timeout'));
    s.loginTimer = setTimeout(() => { if (!s.device) close(s, 'no login packet'); }, T.loginTimeoutMs);

    socket.on('data', chunk => {
      const t = Date.now();
      s.window = s.window.filter(x => t - x < 10000); s.window.push(t);
      if (s.window.length > T.maxPacketsPer10s) { logger.warn('rate limit', ip, s.imei || ''); return close(s, 'too many packets'); }
      const { frames, errors } = s.splitter.push(chunk);
      if (errors.length) {
        stats.badPackets += errors.length; logger.warn('framing', ip, s.imei || '', errors.join('; '));
        if (!s.device) return close(s, 'invalid data before login');   /* scanners, HTTP probes, wrong protocol */
      }
      for (const f of frames) {
        stats.packets++;
        let msg;
        try { msg = gt06.decode(f, { tzOffsetMinutes: s.device ? s.device.tz_offset_minutes : 0 }); }
        catch (e) {
          stats.badPackets++;
          logger.warn('bad packet from', ip, s.imei || '(not logged in)', '-', e.message, f.toString('hex').slice(0, 80));
          if (s.device) safe(store.event(s.device.id, s.imei, 'parse_error', e.message, ip), 'event');
          if (!s.device) { close(s, 'malformed packet before login'); return; }
          continue;
        }
        /* process packets of one socket strictly in order */
        s.queue = s.queue.then(() => handleMessage(s, msg)).catch(e => logger.warn('handler', s.imei || ip, e.message));
      }
    });
    socket.on('error', e => { if (e.code !== 'ECONNRESET') logger.warn('socket', ip, s.imei || '', e.message); });
    socket.on('close', () => {
      clearTimeout(s.loginTimer);
      sessions.delete(s);
      perIp.set(ip, Math.max(0, (perIp.get(ip) || 1) - 1)); if (!perIp.get(ip)) perIp.delete(ip);
      if (s.device) {
        if (byImei.get(s.imei) === s) byImei.delete(s.imei);
        logger.log('disconnect', s.imei, s.why || 'closed by device/network');
        if (!s.replaced) safe(store.markDisconnected(s.device, ip, s.why || 'closed by device/network'), 'disconnect');
      }
    });
  }

  const server = net.createServer(onConnection);
  server.maxConnections = T.maxConnections + 10;

  /* retry fixes that failed while the database was unreachable; refresh device rows (bus assignment changes) */
  const timers = [];
  timers.push(setInterval(async () => {
    for (let i = 0; i < Math.min(retry.length, 200); i++) {
      const r = retry.shift();
      try { await store.ingestHardwareFix(r.dev, r.fix); } catch (e) { if (++r.tries < 20) retry.push(r); }
    }
    for (const s of sessions) if (s.device) {
      try { const d = await store.deviceByImei(s.imei); if (!d || !d.is_active) close(s, 'device removed or deactivated'); else s.device = Object.assign(s.device, d); }
      catch (e) { /* database briefly unavailable */ }
    }
    const now = Date.now(); for (const [ip, t] of blocked) if (t < now) blocked.delete(ip);
  }, 5000));
  timers.forEach(t => t.unref());

  return {
    server, sessions, stats,
    listen(port = T.port, host = T.host) { return new Promise((res, rej) => { server.once('error', rej); server.listen(port, host, () => { server.off('error', rej); res(server.address()); }); }); },
    async close() {
      timers.forEach(clearInterval);
      await new Promise(r => server.close(() => r()));
      for (const s of sessions) close(s, 'server shutting down');
    },
    status() {
      return { ok: true, uptimeS: Math.round((Date.now() - stats.started) / 1000), connections: sessions.size,
        devices: [...byImei.keys()], retryQueue: retry.length, stats };
    }
  };
}

module.exports = { createGpsTcpServer, cidrMatch };

/* ---------- entry point ---------- */
if (require.main === module) {
  (async () => {
    const db = createPool();
    await migrate(db, (...a) => log(...a));
    /* every tracker shown as online before a restart is offline until it logs in again */
    await db.query("UPDATE gps_devices SET connection_status='offline' WHERE connection_status='online'");
    const store = new GpsStore(db, config);
    const svc = createGpsTcpServer({ db, store });
    const addr = await svc.listen();
    log('GPS TCP service listening on', addr.address + ':' + addr.port, '(GT06 / J16)');
    if (config.tcp.healthPort) {
      http.createServer(async (req, res) => {
        let dbOk = false; try { await db.query('SELECT 1'); dbOk = true; } catch (e) {}
        const body = Object.assign(svc.status(), { db: dbOk });
        res.writeHead(dbOk ? 200 : 503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
      }).listen(config.tcp.healthPort, config.tcp.healthHost, () => log('health check on http://' + config.tcp.healthHost + ':' + config.tcp.healthPort + '/'));
    }
    const stop = async sig => {
      log(sig, 'received, closing');
      try { await svc.close(); await db.query("UPDATE gps_devices SET connection_status='offline' WHERE connection_status='online'"); await db.end(); } catch (e) {}
      process.exit(0);
    };
    process.on('SIGINT', () => stop('SIGINT')); process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('unhandledRejection', e => warn('unhandled', e && e.message));
  })().catch(e => { console.error('GPS TCP service failed to start:', e.message); process.exit(1); });
}
