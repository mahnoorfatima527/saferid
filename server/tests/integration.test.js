/* Integration tests: real MySQL + the real API server + the real GPS TCP service, talking over HTTP and TCP.
 * All tracker packets here are SIMULATED test data built by tools/gt06-test-packets.js.
 *
 * Needs a MySQL user that may create the test database, set in server/.env or the environment:
 *   TEST_DB_NAME (default saferide_test), DB_HOST, DB_USER, DB_PASSWORD
 * Run: npm run test:integration          (the test database is dropped and recreated) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
require('../lib/config');
const mysql = require('mysql2/promise');
const gt06 = require('../lib/gt06');
const { P } = require('../tools/gt06-test-packets');

const ROOT = path.join(__dirname, '..');
const DB = process.env.TEST_DB_NAME || 'saferide_test';
if (!/^[A-Za-z0-9_]+$/.test(DB) || DB === (process.env.DB_NAME || 'saferide')) throw new Error('TEST_DB_NAME must be a separate database');
const API_PORT = 3999, TCP_PORT = 15023, HEALTH_PORT = 15024;
const BASE = 'http://127.0.0.1:' + API_PORT + '/api';
const IMEI = '865023073370427', IMEI2 = '356307042441013';
const ENV = Object.assign({}, process.env, {
  DB_NAME: DB, PORT: String(API_PORT), TCP_PORT: String(TCP_PORT), TCP_HEALTH_PORT: String(HEALTH_PORT), TCP_HOST: '127.0.0.1',
  JWT_SECRET: 'integration-test-secret-0123456789abcdefghijklmnop',
  GPS_HARDWARE_FRESH_SECONDS: '4', GPS_PHONE_FRESH_SECONDS: '3', GPS_MONITOR_INTERVAL_SECONDS: '2', GPS_DEVICE_ONLINE_SECONDS: '30',
  OVERSPEED_ALERT_COOLDOWN_SECONDS: '300', OVERSPEED_MIN_SAMPLES: '2', OVERSPEED_MIN_SECONDS: '1',
  TCP_UNKNOWN_DEVICE_BLOCK_SECONDS: '0', SMS_GATEWAY_USER: '', TWILIO_SID: '', SMTP_HOST: '', NODE_ENV: 'test', VAPID_KEY_FILE: '/nonexistent-dir/vapid.json'
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
let db, admin, driverTok, studentTok, busId, phoneBusId, logs = '';

async function call(method, p, body, tok) {
  const r = await fetch(BASE + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}),
    body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, body: d };
}
async function login(u, p) { const r = await call('POST', '/login', { username: u, password: p }); assert.equal(r.status, 200, 'login ' + u); return r.body.token; }
function start(file) {
  const c = spawn(process.execPath, [file], { cwd: ROOT, env: ENV });
  c.stdout.on('data', d => { logs += d; }); c.stderr.on('data', d => { logs += d; });
  procs.push(c); return c;
}
async function waitFor(fn, ms = 15000, what = 'condition') {
  const t0 = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch (e) {} if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what + '\n' + logs.slice(-3000)); await sleep(150); }
}
/* a tiny tracker client */
function tracker() {
  const sock = net.connect(TCP_PORT, '127.0.0.1');
  const split = new gt06.FrameSplitter(), replies = [];
  let closed = false;
  sock.on('data', d => split.push(d).frames.forEach(f => replies.push(f)));
  sock.on('close', () => { closed = true; });
  sock.on('error', () => {});
  return { sock, replies, get closed() { return closed; }, send: b => sock.write(b), ready: new Promise(r => sock.once('connect', r)), end: () => sock.destroy() };
}
const live = async () => (await call('GET', '/buses/' + busId + '/live', undefined, admin)).body;
const count = async (sql, a = []) => (await db.query(sql, a))[0][0].n;

test.before(async () => {
  const root = await mysql.createConnection({ host: ENV.DB_HOST || 'localhost', port: +(ENV.DB_PORT || 3306), user: ENV.DB_USER, password: ENV.DB_PASSWORD, multipleStatements: true, allowPublicKeyRetrieval: true });
  await root.query('DROP DATABASE IF EXISTS `' + DB + '`');
  const schema = fs.readFileSync(path.join(ROOT, 'saferide_schema.sql'), 'utf8').replace(/CREATE DATABASE IF NOT EXISTS saferide\b/, 'CREATE DATABASE `' + DB + '`').replace(/USE saferide;/, 'USE `' + DB + '`;');
  await root.query(schema);
  await root.end();
  db = mysql.createPool({ host: ENV.DB_HOST || 'localhost', port: +(ENV.DB_PORT || 3306), user: ENV.DB_USER, password: ENV.DB_PASSWORD, database: DB, allowPublicKeyRetrieval: true });
  start('server.js');
  await waitFor(async () => (await fetch(BASE + '/health')).ok, 20000, 'API');
  start('tcp/gps-tcp-server.js');
  await waitFor(async () => (await fetch('http://127.0.0.1:' + HEALTH_PORT + '/')).ok, 20000, 'TCP service');
  execFileSync(process.execPath, ['create-admin.js', 'office', 'OfficePass123', 'Transport Office'], { cwd: ROOT, env: ENV });
  admin = await login('office', 'OfficePass123');
  /* the tracker bus is GTG70 (J16 primary, driver phone backup); GBA895 has driver phone GPS only */
  busId = (await db.query("SELECT id FROM buses WHERE bus_number='GTG70'"))[0][0].id;
  phoneBusId = (await db.query("SELECT id FROM buses WHERE bus_number='GBA895'"))[0][0].id;
});
test.after(async () => {
  for (const p of procs) p.kill('SIGTERM');
  await sleep(300);
  if (db) await db.end();
});

test('health, public config and static file protection', async () => {
  const h = await call('GET', '/health'); assert.equal(h.status, 200); assert.equal(h.body.db, true);
  const c = await call('GET', '/public-config'); assert.equal(c.body.speedLimit, 45); assert.equal(c.body.hardwareFreshS, 4);
  for (const p of ['/server/.env', '/.env.local', '/server/server.js', '/server/saferide_schema.sql', '/README.md', '/.vercel/project.json'])
    assert.equal((await fetch('http://127.0.0.1:' + API_PORT + p)).status, 404, p);
  assert.equal((await fetch('http://127.0.0.1:' + API_PORT + '/admin.html')).status, 200);
  assert.equal((await fetch('http://127.0.0.1:' + API_PORT + '/js/livemap.js')).status, 200);
});

test('authentication and authorisation (existing behaviour)', async () => {
  assert.equal((await call('POST', '/login', { username: 'office', password: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/users')).status, 401);
  assert.equal((await call('GET', '/devices')).status, 401);
  assert.equal((await call('GET', '/users', undefined, 'not-a-token')).status, 401);
  const me = await call('GET', '/me', undefined, admin); assert.equal(me.body.role, 'admin');
});

test('sign up with bus + stop, approval, admin-provisioned driver accounts', async () => {
  const photo = 'data:image/jpeg;base64,' + execFileSync('python3', ['-c', "from PIL import Image;import io,base64;b=io.BytesIO();Image.new('RGB',(350,450),(9,9,9)).save(b,'JPEG',quality=50);print(base64.b64encode(b.getvalue()).decode())"]).toString().trim();
  const routes = (await call('GET', '/public/routes')).body;
  assert.deepEqual(routes.map(r => r.busNumber).sort(), ['GBA895', 'GTG70'], 'exactly the two college buses');
  const gtg = routes.find(r => r.busNumber === 'GTG70'), stop = gtg.stops[2];
  assert.equal(stop.name, 'Ram Talai Chowk'); assert.equal(stop.lat, undefined, 'no coordinates on the public list');
  assert.equal((await call('POST', '/signup', { role: 'driver', name: 'Test Driver', father: 'F', cnic: '3520100000001', phone: '+923000000001', email: 'drv@example.com', photo, sid: 'D1' })).status, 403, 'no public driver sign-up');
  const stu = { role: 'student', name: 'Test Student', father: 'F', cnic: '3520100000002', phone: '+923000000002', email: 'stu@example.com', photo, dept: 'CIT', roll: '24-C-99' };
  assert.equal((await call('POST', '/signup', Object.assign({}, stu, { busId: gtg.id }))).status, 400, 'stop required');
  assert.equal((await call('POST', '/signup', Object.assign({}, stu, { busId: gtg.id, stopId: routes.find(r => r.busNumber === 'GBA895').stops[0].id }))).body.error, 'stop_not_on_bus');
  assert.equal((await call('POST', '/signup', Object.assign({}, stu, { busId: gtg.id, stopId: stop.id }))).status, 200);
  assert.equal((await call('POST', '/signup', Object.assign({}, stu, { name: 'Dup', roll: '24-C-98', busId: gtg.id, stopId: stop.id }))).status, 409);
  const reqs = (await call('GET', '/requests', undefined, admin)).body;
  assert.equal(reqs[0].busNumber, 'GTG70'); assert.equal(reqs[0].stopName, 'Ram Talai Chowk');
  const a = await call('POST', '/requests/' + reqs[0].id + '/approve', undefined, admin); assert.equal(a.status, 200);
  studentTok = await login(a.body.username, a.body.password);
  const me = (await call('GET', '/me', undefined, studentTok)).body;
  assert.deepEqual([me.busId, me.busNumber, me.stopName, me.stop], ['GTG-70', 'GTG70', 'Ram Talai Chowk', 3]);
  /* drivers are created by the office */
  const d = await call('POST', '/drivers', { name: 'Atif Nawaz', phone: '03016363945', busId, username: 'atif.nawaz' }, admin);
  assert.equal(d.status, 201);
  assert.equal((await call('POST', '/drivers', { name: 'Another Person', phone: '03000000000', username: 'atif.nawaz' }, admin)).status, 409);
  assert.equal((await call('POST', '/drivers', { name: 'Y', phone: '03000000000', username: 'yy1' }, studentTok)).status, 403);
  driverTok = await login('atif.nawaz', d.body.password);
  assert.equal((await call('GET', '/me', undefined, driverTok)).body.busId, 'GTG-70');
  assert.equal((await call('GET', '/devices', undefined, studentTok)).status, 403, 'students cannot manage devices');
  assert.equal((await call('GET', '/devices', undefined, driverTok)).status, 403, 'drivers cannot manage devices');
  const buses = (await call('GET', '/buses', undefined, studentTok)).body;
  assert.ok(buses.find(b => b.busNumber === 'GTG70' && b.routeCode === 'GTG-70' && b.students === 1 && b.colour === 'White' && b.stops.length === 20));
  assert.equal(buses[0].imei, undefined, 'IMEI hidden from non-admins');
});

test('device registration, validation, duplicates and assignment', async () => {
  const list = (await call('GET', '/devices', undefined, admin)).body;
  const seeded = list.find(d => d.imei === IMEI);
  assert.ok(seeded, 'the physical J16 tracker is pre-registered');
  assert.equal(seeded.busId, busId, 'and assigned to GTG70');
  assert.equal(seeded.busNumber, 'GTG70');
  assert.equal((await call('POST', '/devices', { imei: IMEI }, admin)).status, 409, 'duplicate IMEI');
  assert.equal((await call('POST', '/devices', { imei: '12345' }, admin)).status, 400, 'short IMEI');
  assert.equal((await call('POST', '/devices', { imei: '865023073370428' }, admin)).status, 400, 'bad check digit');
  assert.equal((await call('POST', '/devices', { imei: IMEI2, label: 'Spare tracker', busId }, admin)).body.error, 'bus_has_device');
  const d2 = await call('POST', '/devices', { imei: IMEI2, label: 'Spare tracker' }, admin);
  assert.equal(d2.status, 200);
  const clash = await call('PATCH', '/devices/' + d2.body.id, { busId }, admin);
  assert.equal(clash.status, 409); assert.equal(clash.body.error, 'bus_has_device');
  assert.equal((await call('PATCH', '/devices/' + d2.body.id, { busId, force: true }, admin)).status, 200, 'move with force');
  assert.equal((await call('GET', '/devices', undefined, admin)).body.find(d => d.imei === IMEI).busId, null);
  assert.equal((await call('PATCH', '/devices/' + seeded.id, { busId, force: true }, admin)).status, 200, 'J16 back on GTG70');
  const after = (await call('GET', '/devices', undefined, admin)).body;
  assert.equal(after.find(d => d.imei === IMEI).busId, busId);
  assert.equal(after.find(d => d.imei === IMEI2).busId, null);
  assert.equal((await call('PATCH', '/devices/' + seeded.id, { tzOffsetMinutes: 9999 }, admin)).status, 400);
});

test('TCP: unknown device and packets before login are rejected, nothing stored', async () => {
  const t = tracker(); await t.ready;
  t.send(P.login('490154203237518', 1));
  await waitFor(() => t.closed, 5000, 'unknown device disconnect');
  assert.equal(t.replies.length, 0, 'no login acknowledgement for an unknown IMEI');
  assert.equal(await count("SELECT COUNT(*) n FROM gps_unknown_devices WHERE imei='490154203237518'"), 1);
  const unk = (await call('GET', '/devices/unknown', undefined, admin)).body;
  assert.ok(unk.find(u => u.imei === '490154203237518'));
  const t2 = tracker(); await t2.ready;
  t2.send(P.gps22({ time: Date.now(), lat: 32.5, lng: 74.1 }));
  await waitFor(() => t2.closed, 5000, 'pre-login disconnect');
  const t3 = tracker(); await t3.ready;
  t3.send(Buffer.from('this is not a tracker\r\n\r\n'));
  t3.send(Buffer.concat([Buffer.from([0x78, 0x78, 0x0d, 0x01]), Buffer.alloc(14, 0x11)]));
  await waitFor(() => t3.closed, 5000, 'garbage disconnect');
  assert.equal(await count('SELECT COUNT(*) n FROM gps_hardware_locations'), 0);
});

let trk;
test('TCP: login, heartbeat, time request, GPS fix, duplicate and bad packets', async () => {
  trk = tracker(); await trk.ready;
  trk.send(P.login(IMEI, 1));
  await waitFor(() => trk.replies.length >= 1, 5000, 'login ack');
  assert.equal(trk.replies[0].toString('hex'), gt06.ack(0x01, 1).toString('hex'));
  trk.send(P.heartbeat23({ acc: true, voltage: 12.0, gsm: 4 }, 2));
  trk.send(P.timeRequest(3));
  await waitFor(() => trk.replies.length >= 3, 5000, 'heartbeat ack + time');
  assert.equal(trk.replies[1][3], 0x23, 'heartbeat acknowledged with protocol 0x23');
  assert.equal(gt06.decode(trk.replies[2]).proto, 0x8A);
  const t0 = Date.now() - 500;
  const fix = P.gps22({ time: t0, lat: 32.567967, lng: 74.099215, speed: 20, course: 90, sats: 12 }, 4);
  trk.send(fix); trk.send(fix);                      /* the same fix twice (retransmission) */
  const bad = Buffer.from(P.gps22({ time: t0 + 1000, lat: 32.57, lng: 74.1 }, 5)); bad[9] ^= 0x55;
  trk.send(bad);                                     /* corrupted: CRC fails, must be ignored */
  await waitFor(async () => (await count('SELECT COUNT(*) n FROM gps_hardware_locations')) >= 1, 5000, 'stored fix');
  await sleep(400);
  assert.equal(await count('SELECT COUNT(*) n FROM gps_hardware_locations'), 1, 'duplicate and corrupted packets not stored');
  assert.equal(trk.closed, false, 'a bad packet does not drop a logged-in tracker');
  const dev = (await call('GET', '/devices', undefined, admin)).body.find(d => d.imei === IMEI);
  assert.equal(dev.status, 'online'); assert.equal(dev.connection, 'online'); assert.equal(dev.voltage, 12);
  assert.equal(dev.lastLat, 32.567967); assert.ok(dev.lastSeenAt > 0);
  const v = await live();
  assert.deepEqual([v.status, v.source, v.lat, v.lng], ['live', 'hardware', 32.567967, 74.099215]);
  assert.equal(v.recordedAt, Math.floor(t0 / 1000) * 1000, 'original GPS time kept');
  const ev = (await call('GET', '/devices/' + dev.id + '/events', undefined, admin)).body;
  assert.ok(ev.find(e => e.event === 'login'));
});

test('TCP: invalid GPS data is rejected and alerted once; older fixes never replace newer ones', async () => {
  const now = Date.now();
  trk.send(P.gps22({ time: now, lat: 0, lng: 0 }, 6));
  trk.send(P.gps22({ time: now + 3600000, lat: 32.6, lng: 74.1 }, 7));       /* one hour in the future */
  await waitFor(async () => (await count("SELECT COUNT(*) n FROM alerts WHERE type='invalid_gps'")) >= 1, 5000, 'invalid_gps alert');
  await sleep(300);
  assert.equal(await count("SELECT COUNT(*) n FROM alerts WHERE type='invalid_gps'"), 1, 'deduplicated');
  assert.equal(await count('SELECT COUNT(*) n FROM gps_hardware_locations'), 1);
  const before = await live();
  trk.send(P.gps22({ time: before.recordedAt - 60000, lat: 32.5662, lng: 74.0981 }, 8, { historical: 1 }));   /* buffered old fix */
  await waitFor(async () => (await count('SELECT COUNT(*) n FROM gps_hardware_locations')) === 2, 5000, 'historical fix stored');
  const after = await live();
  assert.equal(after.lat, before.lat, 'older fix kept in history only');
  assert.equal(after.recordedAt, before.recordedAt);
});

test('dual GPS: hardware primary, phone fallback, hardware recovery, last known, none', async () => {
  const phone = (lat, extra) => call('POST', '/location', Object.assign({ lat, lng: 74.2, speed: 15, heading: 10, accuracy: 8, ts: Date.now(), on: true }, extra), driverTok);
  trk.send(P.gps22({ time: Date.now(), lat: 32.568, lng: 74.0995, speed: 22 }, 10));
  await waitFor(async () => (await live()).hardware.status === 'online', 5000, 'hardware online');
  let r = await phone(32.6);
  assert.equal(r.status, 200); assert.equal(r.body.selected, 'hardware', 'both fresh -> tracker wins');
  let v = await live();
  assert.deepEqual([v.source, v.lat, v.phone.status], ['hardware', 32.568, 'active']);
  /* let the tracker go stale (4 s) while the phone keeps reporting */
  for (let i = 0; i < 4; i++) { await sleep(1300); r = await phone(32.601 + i / 1000); }
  v = await live();
  assert.deepEqual([v.status, v.source], ['live', 'phone'], 'tracker stale -> phone');
  assert.ok(Math.abs(v.lat - 32.604) < 1e-9, 'phone coordinates, not mixed');
  assert.equal(v.hardware.status, 'no_fix', 'tracker still connected but no fresh fix');
  /* tracker comes back (GT06 time has 1 s resolution, so wait a moment to make its fix the newest) */
  await sleep(1200);
  trk.send(P.gps22({ time: Date.now(), lat: 32.569, lng: 74.0998, speed: 25 }, 11));
  await waitFor(async () => (await live()).source === 'hardware', 5000, 'switch back to tracker');
  v = await live(); assert.equal(v.lat, 32.569);
  /* driver stops sharing; tracker goes quiet -> last known (tracker fix, original time) */
  r = await call('POST', '/location', { on: false }, driverTok); assert.equal(r.status, 200);
  await sleep(4500);
  v = await live();
  assert.deepEqual([v.status, v.source, v.lat, v.phone.status], ['last_known', 'hardware', 32.569, 'inactive']);
  assert.equal(v.speed, null, 'no live speed for a last-known position');
  assert.equal(v.freshness, 'stale');
  /* a bus that never had a fix (GBA895: phone GPS only, no tracker) */
  const other = (await call('GET', '/buses/live', undefined, admin)).body.buses.find(b => b.busNumber === 'GBA895');
  assert.deepEqual([other.status, other.freshness, other.lat, other.hardware.status], ['none', 'unavailable', null, 'not_installed']);
  /* existing /api/live stays keyed by route code (admin sees every bus) */
  const old = (await call('GET', '/live', undefined, admin)).body;
  assert.ok(old['GTG-70'] && old['GTG-70'].lat === 32.569 && old['GTG-70'].source === 'hardware' && old['GTG-70'].on === false);
  assert.deepEqual((await call('GET', '/live', undefined, studentTok)).body, {}, 'parent: nothing without an active trip');
});

test('phone GPS validation and source pinning', async () => {
  assert.equal((await call('POST', '/location', { lat: 'abc', lng: 74 }, driverTok)).status, 400);
  assert.equal((await call('POST', '/location', { lat: 0, lng: 0 }, driverTok)).status, 400);
  assert.equal((await call('POST', '/location', { lat: 32.5, lng: 74.1 }, studentTok)).status, 403, 'only drivers send phone GPS');
  const r = await call('POST', '/location', { lat: 32.6045, lng: 74.2004, ts: Date.now() }, driverTok);
  assert.equal(r.body.selected, 'phone');
  trk.send(P.gps22({ time: Date.now(), lat: 32.57, lng: 74.1, speed: 10 }, 12));
  await waitFor(async () => (await live()).source === 'hardware', 5000, 'tracker');
  assert.equal((await call('PUT', '/buses/' + busId + '/gps-source', { mode: 'phone' }, admin)).body.selected, 'phone');
  assert.equal((await call('PUT', '/buses/' + busId + '/gps-source', { mode: 'phone' }, studentTok)).status, 403);
  assert.equal((await call('PUT', '/buses/' + busId + '/gps-source', { mode: 'nonsense' }, admin)).status, 400);
  assert.equal((await call('PUT', '/buses/' + busId + '/gps-source', { mode: 'auto' }, admin)).body.selected, 'hardware');
});

test('separate hardware, phone and unified histories', async () => {
  const hw = (await call('GET', '/buses/' + busId + '/history?source=hardware', undefined, admin)).body;
  const ph = (await call('GET', '/buses/' + busId + '/history?source=phone', undefined, admin)).body;
  const un = (await call('GET', '/buses/' + busId + '/history?source=unified', undefined, admin)).body;
  assert.ok(hw.length >= 4 && hw.every(x => x.imei === IMEI));
  assert.ok(ph.length >= 2 && ph.every(x => x.lat > 32.59));
  assert.ok(un.length >= 2 && un.some(x => x.source === 'hardware') && un.some(x => x.source === 'phone'));
  assert.equal((await call('GET', '/buses/' + busId + '/history?source=x', undefined, admin)).status, 400);
  const bl = (await call('GET', '/buslog', undefined, admin)).body;
  assert.ok(bl.length >= 2 && bl[0].source);
});

test('alerts: sustained over-speed once, tracker SOS, phone over-speed reports deduplicated', async () => {
  await sleep(1100);   /* GT06 timestamps have 1 s resolution; a second fix in the same second is a duplicate */
  trk.send(P.gps22({ time: Date.now(), lat: 32.571, lng: 74.101, speed: 80 }, 20));
  await sleep(2500);
  assert.equal(await count("SELECT COUNT(*) n FROM alerts WHERE type='overspeed'"), 0, 'one reading over the limit is not an alert');
  trk.send(P.gps22({ time: Date.now(), lat: 32.5712, lng: 74.1012, speed: 85 }, 21));
  await waitFor(async () => (await count("SELECT COUNT(*) n FROM alerts WHERE type='overspeed'")) >= 1, 8000, 'overspeed alert');
  await sleep(1100);
  trk.send(P.gps22({ time: Date.now(), lat: 32.5714, lng: 74.1014, speed: 90 }, 23));
  await sleep(4500);
  assert.equal(await count("SELECT COUNT(*) n FROM alerts WHERE type='overspeed'"), 1, 'still one over-speed alert');
  const r1 = await call('POST', '/alerts', { type: 'spd', bus: 'GBA895', speed: 70, who: 'driver' }, driverTok);
  assert.equal(r1.body.duplicate, 1, 'same over-speed reported by the phone is not repeated');
  const ov = (await db.query("SELECT bus_id,occurrences FROM alerts WHERE type='overspeed'"))[0][0];
  assert.equal(ov.bus_id, busId, 'bus taken from the driver account, not from the request (GBA895 was sent)');
  trk.send(P.alarm16({ time: Date.now() + 2000, lat: 32.5713, lng: 74.1013, speed: 0 }, 0x01, 22));
  await waitFor(async () => (await count("SELECT COUNT(*) n FROM alerts WHERE type='sos' AND source='hardware'")) === 1, 5000, 'tracker SOS');
  await waitFor(async () => (await count('SELECT COUNT(*) n FROM alerts WHERE needs_notify=1')) === 0, 8000, 'notified');
  const all = (await call('GET', '/alerts', undefined, admin)).body;
  assert.ok(all.find(a => a.type === 'spd') && all.find(a => a.type === 'sos') && all.find(a => a.type === 'invalid_gps'));
  const mine = (await call('GET', '/alerts/mine', undefined, studentTok)).body;
  assert.ok(mine.find(a => a.type === 'sos'), 'student sees alerts for their bus');
  assert.ok(mine.every(a => a.lat === undefined), 'without coordinates');
  const feed = (await call('GET', '/alerts/feed?since=0', undefined, studentTok)).body;
  assert.deepEqual(feed.items, [], 'no alert sounds for parents outside an active trip');
});

test('TCP: reconnect replaces the old connection; deactivated device is refused', async () => {
  const again = tracker(); await again.ready;
  again.send(P.login(IMEI, 1));
  await waitFor(() => again.replies.length >= 1, 5000, 'second login');
  await waitFor(() => trk.closed, 5000, 'old socket closed');
  again.send(P.gps22({ time: Date.now() + 3000, lat: 32.572, lng: 74.102, speed: 5 }, 2));
  await waitFor(async () => (await live()).lat === 32.572, 5000, 'fix after reconnect');
  const dev = (await call('GET', '/devices', undefined, admin)).body.find(d => d.imei === IMEI);
  assert.equal((await call('PATCH', '/devices/' + dev.id, { active: false }, admin)).status, 200);
  await waitFor(() => again.closed, 8000, 'deactivated device disconnected');
  const t = tracker(); await t.ready; t.send(P.login(IMEI, 1));
  await waitFor(() => t.closed, 5000, 'deactivated login refused');
  assert.equal(t.replies.length, 0);
  assert.equal((await live()).hardware.status, 'disabled');
  assert.equal((await call('PATCH', '/devices/' + dev.id, { active: true }, admin)).status, 200);
});

test('device history, unassignment and bus creation', async () => {
  const dev = (await call('GET', '/devices', undefined, admin)).body.find(d => d.imei === IMEI);
  const h = (await call('GET', '/devices/' + dev.id + '/history?limit=5', undefined, admin)).body;
  assert.equal(h.length, 5); assert.ok(h[0].recordedAt >= h[4].recordedAt);
  assert.equal((await call('PATCH', '/devices/' + dev.id, { busId: null }, admin)).status, 200);
  assert.equal((await live()).hardware.status, 'not_installed');
  assert.equal((await call('PATCH', '/devices/' + dev.id, { busId }, admin)).status, 200);
  const nb = await call('POST', '/buses', { busNumber: 'BUS-TEST', routeCode: 'R-77' }, admin);
  assert.equal(nb.status, 200);
  assert.equal((await call('POST', '/buses', { busNumber: 'BUS-TEST', routeCode: 'R-78' }, admin)).status, 409);
  assert.equal((await call('POST', '/buses', { busNumber: 'X', routeCode: 'bad code!' }, admin)).status, 400);
  assert.equal((await call('POST', '/buses', { busNumber: 'Y', routeCode: 'R-79' }, driverTok)).status, 403);
});

test('complaints: create, list own, edit, admin reply (helpers that the pages call)', async () => {
  assert.equal((await call('POST', '/complaints', { bus: 'GBA895', text: 'Bus was late' }, studentTok)).status, 200);
  const mine = (await call('GET', '/complaints/mine', undefined, studentTok)).body;
  assert.equal(mine[0].text, 'Bus was late'); assert.equal(mine[0].can, true);
  assert.equal((await call('PATCH', '/complaints/' + mine[0].id, { text: 'Bus was 20 minutes late' }, studentTok)).status, 200);
  const rep = await call('POST', '/complaints/' + mine[0].id + '/reply', { text: 'Sorry, we are on it.', resolve: true }, admin);
  assert.equal(rep.status, 200);
  const again = (await call('GET', '/complaints/mine', undefined, studentTok)).body;
  assert.equal(again[0].reply, 'Sorry, we are on it.');
});

test('rate limiting on login', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/login', { username: 'ratelimit-user', password: 'x' });
  assert.equal(last.status, 429);
});
