/* Production workflow tests (spec section 13): real MySQL + the real API server + the real GPS TCP service.
 * Tracker data is SIMULATED (tools/gt06-test-packets.js) and phone GPS is SIMULATED (HTTP posts with coordinates);
 * these tests prove the software paths, not the real J16 hardware or a real phone.
 * Needs a MySQL user that may create the test database (DB_HOST, DB_USER, DB_PASSWORD). Run: npm run test:integration */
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
const DB = (process.env.TEST_DB_NAME || 'saferide_test') + '_prod';
if (!/^[A-Za-z0-9_]+$/.test(DB) || DB === (process.env.DB_NAME || 'saferide')) throw new Error('test database must be separate');
const API_PORT = 3997, TCP_PORT = 15025, HEALTH_PORT = 15026;
const BASE = 'http://127.0.0.1:' + API_PORT + '/api';
const IMEI = '865023073370427';
const ENV = Object.assign({}, process.env, {
  DB_NAME: DB, PORT: String(API_PORT), TCP_PORT: String(TCP_PORT), TCP_HEALTH_PORT: String(HEALTH_PORT), TCP_HOST: '127.0.0.1',
  JWT_SECRET: 'production-test-secret-0123456789abcdefghijklmnop',
  GPS_HARDWARE_FRESH_SECONDS: '4', GPS_PHONE_FRESH_SECONDS: '4', GPS_MONITOR_INTERVAL_SECONDS: '1', GPS_DEVICE_ONLINE_SECONDS: '30',
  DEVICE_OFFLINE_ALERT_MINUTES: '0.1', GPS_LOST_ALERT_MINUTES: '0.1', STOPPAGE_ALERT_MINUTES: '0.1',
  OVERSPEED_MIN_SAMPLES: '2', OVERSPEED_MIN_SECONDS: '1', SOS_DEDUP_SECONDS: '60',
  TCP_UNKNOWN_DEVICE_BLOCK_SECONDS: '0', SMS_GATEWAY_USER: '', TWILIO_SID: '', SMTP_HOST: '', NODE_ENV: 'test',
  VAPID_PRIVATE_JWK: '', VAPID_KEY_FILE: '/nonexistent-dir/vapid.json'      /* web push NOT configured: must be reported as such */
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
let db, logs = '';
const T = {};       /* tokens */
const B = {};       /* bus ids */
const S = {};       /* students */

async function call(method, p, body, tok) {
  const r = await fetch(BASE + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}),
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function login(u, p) { const r = await call('POST', '/login', { username: u, password: p }); assert.equal(r.status, 200, 'login ' + u); return r.body.token; }
function start(file) {
  const c = spawn(process.execPath, [file], { cwd: ROOT, env: ENV });
  c.stdout.on('data', d => { logs += d; }); c.stderr.on('data', d => { logs += d; });
  procs.push(c); return c;
}
async function waitFor(fn, ms = 15000, what = 'condition') {
  const t0 = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch (e) {} if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what + '\n' + logs.slice(-2500)); await sleep(150); }
}
function tracker() {
  const sock = net.connect(TCP_PORT, '127.0.0.1');
  const split = new gt06.FrameSplitter(), replies = [];
  let closed = false;
  sock.on('data', d => split.push(d).frames.forEach(f => replies.push(f)));
  sock.on('close', () => { closed = true; }); sock.on('error', () => {});
  return { sock, replies, get closed() { return closed; }, send: b => sock.write(b), ready: new Promise(r => sock.once('connect', r)), end: () => sock.destroy() };
}
const q = async (sql, a = []) => (await db.query(sql, a))[0];
const one = async (sql, a = []) => (await q(sql, a))[0];
const photo = () => 'data:image/jpeg;base64,' + execFileSync('python3', ['-c', "from PIL import Image;import io,base64;b=io.BytesIO();Image.new('RGB',(350,450),(9,9,9)).save(b,'JPEG',quality=50);print(base64.b64encode(b.getvalue()).decode())"]).toString().trim();
const phoneFix = (tok, lat, lng, extra) => call('POST', '/location', Object.assign({ lat, lng, speed: 20, heading: 0, accuracy: 6, ts: Date.now(), on: true }, extra), tok);
const busLive = (id, tok) => call('GET', '/buses/' + id + '/live', undefined, tok);
/* simulated GTG70 route: each call moves about 22 m (realistic: the jump filter rejects impossible movement) */
const pt = { lat: 32.6, lng: 74.08 };
const step = (d = 0.0002) => { pt.lat = +(pt.lat + d).toFixed(6); return { lat: pt.lat, lng: pt.lng }; };

test.before(async () => {
  const root = await mysql.createConnection({ host: ENV.DB_HOST || 'localhost', port: +(ENV.DB_PORT || 3306), user: ENV.DB_USER, password: ENV.DB_PASSWORD, multipleStatements: true, allowPublicKeyRetrieval: true });
  await root.query('DROP DATABASE IF EXISTS `' + DB + '`');
  const schema = fs.readFileSync(path.join(ROOT, 'saferide_schema.sql'), 'utf8').replace(/CREATE DATABASE IF NOT EXISTS saferide\b/, 'CREATE DATABASE `' + DB + '`').replace(/USE saferide;/, 'USE `' + DB + '`;');
  await root.query(schema); await root.end();
  db = mysql.createPool({ host: ENV.DB_HOST || 'localhost', port: +(ENV.DB_PORT || 3306), user: ENV.DB_USER, password: ENV.DB_PASSWORD, database: DB, allowPublicKeyRetrieval: true });
  start('server.js');
  await waitFor(async () => (await fetch(BASE + '/health')).ok, 20000, 'API');
  start('tcp/gps-tcp-server.js');
  await waitFor(async () => (await fetch('http://127.0.0.1:' + HEALTH_PORT + '/')).ok, 20000, 'TCP service');
  execFileSync(process.execPath, ['create-admin.js', 'office', 'OfficePass123', 'Transport Office'], { cwd: ROOT, env: ENV });
  T.admin = await login('office', 'OfficePass123');
  /* the two drivers, provisioned by the office tool (passwords generated, printed once) */
  const out = execFileSync(process.execPath, ['tools/provision-drivers.js'], { cwd: ROOT, env: ENV }).toString();
  const pwOf = u => (out.match(new RegExp('username: ' + u.replace('.', '\\.') + '\\s+password: (\\S+)')) || [])[1];
  T.saim = await login('saim.bilal', pwOf('saim.bilal'));
  T.atif = await login('atif.nawaz', pwOf('atif.nawaz'));
  for (const b of await q('SELECT id,bus_number FROM buses')) B[b.bus_number] = b.id;
});
test.after(async () => { for (const p of procs) p.kill('SIGTERM'); await sleep(300); if (db) await db.end(); });

/* ------------------------------------------------------------------ fleet */
test('fleet: exactly two buses, exact stops and order, no invented coordinates, J16 on GTG70', async () => {
  const buses = (await call('GET', '/buses', undefined, T.admin)).body;
  assert.deepEqual(buses.map(b => b.busNumber).sort(), ['GBA895', 'GTG70']);
  const gba = buses.find(b => b.busNumber === 'GBA895'), gtg = buses.find(b => b.busNumber === 'GTG70');
  assert.deepEqual([gba.colour, gba.trackingMethod, gba.driver, gba.conductor, gba.imei], ['Yellow', 'phone', 'Saim Bilal', 'Syed Abdullah', null]);
  assert.deepEqual([gtg.colour, gtg.trackingMethod, gtg.driver, gtg.imei], ['White', 'tracker_with_phone_backup', 'Atif Nawaz', IMEI]);
  assert.deepEqual(gba.stops.map(s => s.name), ['Moin u din pur', 'Sook kallan', 'Pindi Hasna', 'Ladda Sadda', 'Gilli Wala', 'Pindi Loharan', 'Noora Mandheleya',
    'Kot Nikka', 'Kherian Wali', 'Sheikh Pur', 'Chak Sada', 'Manzoor Marque', 'Churasta', 'New Gilla Wala', 'Gilla Wala']);
  assert.deepEqual(gtg.stops.map(s => s.order), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(gtg.stops[0].name, 'Banth (Nawab Marque)'); assert.equal(gtg.stops[19].name, 'Kala Chak');
  assert.ok([...gba.stops, ...gtg.stops].every(s => s.lat === null && s.lng === null), 'no coordinates invented');
  assert.equal(gba.driverPhone, '+923110486385'); assert.equal(gba.conductorPhone, '03244567156');
  /* stop coordinates can be entered later by the office (and only by the office) */
  assert.equal((await call('PATCH', '/stops/' + gtg.stops[0].id, { lat: 32.6, lng: 74.07 }, T.atif)).status, 403);
  assert.equal((await call('PATCH', '/stops/' + gtg.stops[0].id, { lat: 999, lng: 74.07 }, T.admin)).status, 400);
  assert.equal((await call('PATCH', '/stops/' + gtg.stops[0].id, { lat: 32.6, lng: 74.07 }, T.admin)).status, 200);
  assert.equal((await call('PATCH', '/stops/' + gtg.stops[0].id, { lat: null, lng: null }, T.admin)).status, 200);
});

/* ------------------------------------------------------------------ students */
test('student: sign-up with bus + stop, persistence, cannot change it independently', async () => {
  const routes = (await call('GET', '/public/routes')).body, gba = routes.find(r => r.busNumber === 'GBA895'), gtg = routes.find(r => r.busNumber === 'GTG70');
  const pic = photo();
  const people = [['Hira Nadeem', '3520100000011', '24-C-11', gba, 4], ['Sana Iqbal', '3520100000012', '24-C-12', gtg, 9]];
  for (const [name, cnic, roll, bus, k] of people)
    assert.equal((await call('POST', '/signup', { role: 'student', name, father: 'F', cnic, phone: '+92300000' + cnic.slice(-4), email: roll + '@x.pk', photo: pic, dept: 'CIT', roll, busId: bus.id, stopId: bus.stops[k].id })).status, 200);
  const admins = await q("SELECT id FROM users WHERE role='admin'");
  assert.ok((await one("SELECT COUNT(*) n FROM user_notifications WHERE kind='signup' AND user_id=?", [admins[0].id])).n >= 2, 'office notified of sign-ups');
  for (const r of (await call('GET', '/requests', undefined, T.admin)).body.filter(x => x.status === 'pending')) {
    const a = (await call('POST', '/requests/' + r.id + '/approve', undefined, T.admin)).body;
    S[r.name] = { tok: await login(a.username, a.password), id: (await one('SELECT id FROM users WHERE username=?', [a.username])).id };
  }
  const hira = S['Hira Nadeem'], sana = S['Sana Iqbal'];
  let a = (await call('GET', '/me/assignment', undefined, hira.tok)).body;
  assert.deepEqual([a.busNumber, a.stopOrder, a.stopName, a.locked], ['GBA895', 5, 'Gilli Wala', true]);
  a = (await call('GET', '/me/assignment', undefined, sana.tok)).body;
  assert.deepEqual([a.busNumber, a.stopName], ['GTG70', 'Usman Plaza']);
  assert.equal((await one("SELECT COUNT(*) n FROM student_assignment_history WHERE student_user_id=? AND change_source='signup'", [hira.id])).n, 1);
  /* protected fields: every way a student could try */
  assert.equal((await call('PATCH', '/me/route', { stop: 1 }, hira.tok)).status, 403);
  assert.equal((await call('PUT', '/students/' + hira.id + '/assignment', { busId: B.GTG70, stopId: gtg.stops[0].id }, hira.tok)).status, 403);
  assert.equal((await call('PATCH', '/users/' + hira.id, { busId: 'GTG-70' }, hira.tok)).status, 403);
  assert.equal((await call('POST', '/assignment-requests/1/approve', undefined, hira.tok)).status, 403);
  assert.equal((await call('GET', '/me/assignment', undefined, hira.tok)).body.busNumber, 'GBA895', 'unchanged');
});

test('student: change request -> admin notified -> reject keeps, approve updates, history kept', async () => {
  const hira = S['Hira Nadeem'];
  const routes = (await call('GET', '/public/routes')).body, gtg = routes.find(r => r.busNumber === 'GTG70'), gba = routes.find(r => r.busNumber === 'GBA895');
  assert.equal((await call('POST', '/assignment-requests', { busId: B.GBA895, stopId: gba.stops[4].id }, hira.tok)).body.error, 'same_assignment');
  assert.equal((await call('POST', '/assignment-requests', { busId: B.GBA895, stopId: gtg.stops[0].id }, hira.tok)).body.error, 'stop_not_on_bus');
  let r = await call('POST', '/assignment-requests', { busId: B.GTG70, stopId: gtg.stops[13].id, reason: 'Moved house' }, hira.tok);
  assert.equal(r.status, 201);
  assert.equal(r.body.notified.push.not_configured, 1, 'push honestly reported as not configured');
  assert.equal((await call('POST', '/assignment-requests', { busId: B.GTG70, stopId: gtg.stops[1].id }, hira.tok)).body.error, 'pending_exists', 'one pending request');
  const inbox = (await call('GET', '/notifications', undefined, T.admin)).body;
  assert.ok(inbox.items.find(n => n.kind === 'assignment_request' && /Hira Nadeem/.test(n.body)), 'admin receives the request');
  let list = (await call('GET', '/assignment-requests?status=pending', undefined, T.admin)).body;
  assert.deepEqual([list[0].current.bus, list[0].current.stop, list[0].requested.bus, list[0].requested.stop], ['GBA895', 'Gilli Wala', 'GTG70', 'Model Town']);
  /* reject: assignment stays */
  assert.equal((await call('POST', '/assignment-requests/' + r.body.id + '/reject', { note: 'No seats' }, T.admin)).status, 200);
  assert.equal((await call('GET', '/me/assignment', undefined, hira.tok)).body.busNumber, 'GBA895');
  assert.equal((await call('POST', '/assignment-requests/' + r.body.id + '/approve', undefined, T.admin)).body.error, 'not_pending');
  let mine = (await call('GET', '/notifications', undefined, hira.tok)).body.items;
  assert.ok(mine.find(n => n.kind === 'assignment_rejected' && /No seats/.test(n.body)));
  /* new request, approved */
  r = await call('POST', '/assignment-requests', { busId: B.GTG70, stopId: gtg.stops[13].id }, hira.tok);
  assert.equal((await call('POST', '/assignment-requests/' + r.body.id + '/approve', { note: 'OK from Monday' }, T.admin)).status, 200);
  const a = (await call('GET', '/me/assignment', undefined, hira.tok)).body;
  assert.deepEqual([a.busNumber, a.stopName, a.lastDecision.status], ['GTG70', 'Model Town', 'approved']);
  mine = (await call('GET', '/notifications', undefined, hira.tok)).body.items;
  assert.ok(mine.find(n => n.kind === 'assignment_approved'));
  /* direct correction by the admin */
  const d = await call('PUT', '/students/' + hira.id + '/assignment', { busId: B.GBA895, stopId: gba.stops[4].id, note: 'Corrected' }, T.admin);
  assert.equal(d.status, 200); assert.match(d.body.to, /GBA895/);
  assert.equal((await call('PUT', '/students/' + hira.id + '/assignment', { busId: B.GBA895, stopId: gtg.stops[0].id }, T.admin)).body.error, 'stop_not_on_bus');
  const h = (await call('GET', '/students/' + hira.id + '/assignment-history', undefined, T.admin)).body;
  assert.deepEqual(h.map(x => x.source), ['admin', 'request', 'signup'], 'every change recorded');
  assert.match(h[1].from, /GBA895/); assert.match(h[1].to, /Model Town/);
  assert.equal((await call('GET', '/students/' + hira.id + '/assignment-history', undefined, hira.tok)).status, 403);
  assert.equal((await call('GET', '/me/assignment-history', undefined, hira.tok)).body.length, 3);
});

/* ------------------------------------------------------------------ drivers + trips + privacy */
test('drivers: each controls only their own bus', async () => {
  const meS = (await call('GET', '/me', undefined, T.saim)).body, meA = (await call('GET', '/me', undefined, T.atif)).body;
  assert.equal(meS.busNumber, 'GBA895'); assert.equal(meA.busNumber, 'GTG70');
  const ls = (await call('GET', '/buses/live', undefined, T.saim)).body.buses;
  assert.deepEqual(ls.map(b => b.busNumber), ['GBA895'], 'Saim sees only GBA895');
  assert.equal((await busLive(B.GTG70, T.saim)).status, 403, 'Saim cannot read GTG70');
  assert.equal((await busLive(B.GBA895, T.atif)).status, 403, 'Atif cannot read GBA895');
  assert.equal((await call('PUT', '/buses/' + B.GTG70 + '/gps-source', { mode: 'phone' }, T.saim)).status, 403);
  assert.equal((await call('GET', '/buses/' + B.GTG70 + '/history', undefined, T.atif)).status, 403, 'history is admin only');
  /* a phone fix from Saim always lands on GBA895, whatever the request says */
  assert.equal((await phoneFix(T.saim, 32.5801, 74.0101, { busId: B.GTG70, bus: 'GTG70' })).status, 200);
  assert.equal((await one("SELECT COUNT(*) n FROM gps_phone_locations WHERE bus_id=?", [B.GTG70])).n, 0);
  assert.equal((await one("SELECT COUNT(*) n FROM gps_phone_locations WHERE bus_id=?", [B.GBA895])).n, 1);
  assert.equal((await call('POST', '/trips/start', { type: 'regular' }, T.admin)).status, 403, 'trip controls are for drivers');
  assert.equal((await call('POST', '/trips/start', { type: 'regular' }, S['Sana Iqbal'].tok)).status, 403);
});

test('GBA895: mobile GPS only; admin sees it with no trip; parents do not before START TRIP', async () => {
  await phoneFix(T.saim, 32.5802, 74.0102, { speed: 12 });
  const adm = (await busLive(B.GBA895, T.admin)).body;
  assert.deepEqual([adm.status, adm.freshness, adm.source, adm.lat, adm.hardware.status, adm.trip.active], ['live', 'live', 'phone', 32.5802, 'not_installed', false]);
  const hira = S['Hira Nadeem'];       /* on GBA895 after the correction */
  const p = (await busLive(B.GBA895, hira.tok)).body;
  assert.deepEqual([p.lat, p.lng, p.speed, p.recordedAt, p.locationHidden, p.message], [null, null, null, null, true, 'Bus has not started its trip.']);
  assert.equal(p.phone.lat, undefined); assert.equal(p.hardware.lat, undefined);
  const all = (await call('GET', '/buses/live', undefined, hira.tok)).body.buses;
  assert.equal(all.length, 1); assert.equal(all[0].lat, null);
  assert.deepEqual((await call('GET', '/live', undefined, hira.tok)).body, {});
  assert.equal((await busLive(B.GTG70, hira.tok)).status, 403, 'another bus');
  for (const p2 of ['/buslog', '/alerts', '/buses/' + B.GBA895 + '/history', '/devices', '/emergencies', '/trips'])
    assert.equal((await call('GET', p2, undefined, hira.tok)).status, 403, 'no alternative location endpoint: ' + p2);
});

test('trips: START -> parents notified and see the bus; END -> access revoked at once; history kept', async () => {
  const hira = S['Hira Nadeem'];
  assert.equal((await call('POST', '/trips/start', { type: 'nonsense' }, T.saim)).status, 400);
  assert.equal((await call('POST', '/trips/end', {}, T.saim)).body.error, 'no_active_trip');
  const st = await call('POST', '/trips/start', { type: 'regular', lat: 32.5803, lng: 74.0103, ts: Date.now() }, T.saim);
  assert.equal(st.status, 200);
  assert.deepEqual([st.body.trip.busNumber, st.body.trip.type, st.body.trip.status, st.body.trip.start.source, st.body.trip.start.lat], ['GBA895', 'regular', 'active', 'phone', 32.5803]);
  assert.equal(st.body.notified.users, 1, 'Hira (the only GBA895 student) notified');
  assert.equal((await call('POST', '/trips/start', { type: 'regular' }, T.saim)).body.error, 'trip_active', 'one active trip per bus');
  assert.equal((await call('POST', '/trips/end', {}, T.atif)).body.error, 'no_active_trip', 'Atif cannot end Saim\'s trip');
  assert.ok((await call('GET', '/notifications', undefined, hira.tok)).body.items.find(n => n.kind === 'trip_started' && /GBA895/.test(n.title)));
  assert.equal((await call('GET', '/notifications', undefined, S['Sana Iqbal'].tok)).body.items.filter(n => n.kind === 'trip_started').length, 0, 'GTG70 parents not told');
  await phoneFix(T.saim, 32.5810, 74.0110, { speed: 25 });
  let p = (await busLive(B.GBA895, hira.tok)).body;
  assert.deepEqual([p.status, p.freshness, p.source, p.lat, p.trip.active, p.trip.type], ['live', 'live', 'phone', 32.581, true, 'regular']);
  assert.ok(p.recordedAt > 0, 'parent sees the last update time');
  assert.equal(p.hardware.imei, undefined);
  assert.equal((await call('GET', '/live', undefined, hira.tok)).body['GBA-895'].lat, 32.581);
  const cur = (await call('GET', '/trips/current', undefined, hira.tok)).body;
  assert.equal(cur.trip.type, 'regular'); assert.equal(cur.trip.start, undefined, 'no trip coordinates for parents');
  /* stale during a trip: shown as stale, not as live */
  await sleep(4600);
  p = (await busLive(B.GBA895, hira.tok)).body;
  assert.deepEqual([p.status, p.freshness, p.lat, p.speed], ['last_known', 'stale', 32.581, null]);
  /* END TRIP */
  const en = await call('POST', '/trips/end', { lat: 32.59, lng: 74.02, ts: Date.now() }, T.saim);
  assert.equal(en.status, 200); assert.equal(en.body.trip.status, 'completed'); assert.equal(en.body.trip.end.lat, 32.59);
  p = (await busLive(B.GBA895, hira.tok)).body;
  assert.deepEqual([p.lat, p.locationHidden], [null, true]);
  assert.match(p.message, /trip has ended/);
  assert.deepEqual((await call('GET', '/live', undefined, hira.tok)).body, {});
  assert.ok((await call('GET', '/notifications', undefined, hira.tok)).body.items.find(n => n.kind === 'trip_ended'));
  assert.notEqual((await busLive(B.GBA895, T.admin)).body.lat, null, 'admin access does not depend on trips');
  /* other trip types + description, history */
  assert.equal((await call('POST', '/trips/start', { type: 'other', description: 'Taking the principal to the board office' }, T.saim)).status, 200);
  const en2 = await call('POST', '/trips/end', {}, T.saim);
  assert.equal(en2.body.trip.description, 'Taking the principal to the board office');
  const hist = (await call('GET', '/trips?busId=' + B.GBA895, undefined, T.admin)).body;
  assert.deepEqual(hist.map(t => [t.type, t.status]), [['other', 'completed'], ['regular', 'completed']]);
  assert.ok(hist[1].durationMin >= 0 && hist[1].driver === 'Saim Bilal');
  assert.equal((await call('GET', '/trips', undefined, T.atif)).body.length, 0, 'drivers see only their own bus history');
  /* the office can end a forgotten trip */
  await call('POST', '/trips/start', { type: 'fuel' }, T.saim);
  const act = (await call('GET', '/trips/current', undefined, T.admin)).body;
  assert.equal(act.length, 1);
  assert.equal((await call('POST', '/trips/' + act[0].id + '/end', { note: 'Driver forgot' }, T.atif)).status, 403);
  assert.equal((await call('POST', '/trips/' + act[0].id + '/end', { note: 'Driver forgot' }, T.admin)).body.trip.endNote, 'Driver forgot');
});

/* ------------------------------------------------------------------ GTG70: tracker + phone */
let trk;
test('GTG70: tracker primary, phone backup, failover and recovery, both at once, source history', async () => {
  trk = tracker(); await trk.ready;
  trk.send(P.login(IMEI, 1)); await waitFor(() => trk.replies.length >= 1, 5000, 'login ack');
  trk.send(P.heartbeat23({ acc: true, voltage: 12.4, gsm: 4 }, 2));
  trk.send(P.gps22({ time: Date.now(), ...step(), speed: 20 }, 3));
  await waitFor(async () => (await busLive(B.GTG70, T.admin)).body.source === 'hardware', 6000, 'tracker selected');
  assert.equal((await phoneFix(T.atif, pt.lat + 0.0003, 74.0802)).body.selected, 'hardware', 'both fresh: tracker has priority');
  const v = (await busLive(B.GTG70, T.admin)).body;
  assert.deepEqual([v.phone.status, v.hardware.status, v.lat], ['active', 'online', pt.lat], 'both operating at the same time');
  for (let i = 0; i < 4; i++) { await sleep(1300); await phoneFix(T.atif, pt.lat + 0.0004 + i * 0.0002, 74.0803); }
  let w = (await busLive(B.GTG70, T.admin)).body;
  assert.deepEqual([w.source, w.freshness], ['phone', 'live'], 'stale tracker -> phone');
  await sleep(1100);
  trk.send(P.gps22({ time: Date.now(), ...step(), speed: 22 }, 4));
  await waitFor(async () => (await busLive(B.GTG70, T.admin)).body.source === 'hardware', 6000, 'recovery to tracker');
  await waitFor(async () => (await call('GET', '/buses/' + B.GTG70 + '/source-events', undefined, T.admin)).body.length >= 3, 6000, 'source events');
  const ev = (await call('GET', '/buses/' + B.GTG70 + '/source-events', undefined, T.admin)).body.reverse();
  const path2 = ev.map(e => e.toStatus + ':' + e.toSource);
  const i1 = path2.indexOf('live:hardware'), i2 = path2.indexOf('live:phone', i1), i3 = path2.indexOf('live:hardware', i2);
  assert.ok(i1 >= 0 && i2 > i1 && i3 > i2, 'recorded hardware -> phone -> hardware: ' + path2.join(' '));
  assert.equal((await call('GET', '/buses/' + B.GTG70 + '/source-events', undefined, T.atif)).status, 403);
});

/* ------------------------------------------------------------------ SOS */
test('SOS: confirmed driver emergency stored with driver, bus, type, coordinates; idempotent; works with no trip', async () => {
  assert.equal((await one("SELECT COUNT(*) n FROM trips WHERE bus_id=? AND status='active'", [B.GTG70])).n, 0, 'no active trip on GTG70');
  const key = 'k-' + Date.now().toString(36) + 'abc';
  const r = await call('POST', '/emergencies', { incidentType: 'accident', note: 'Minor collision at Jail Chowk', lat: 32.6111, lng: 74.0911, accuracy: 9, ts: Date.now(), clientKey: key }, T.atif);
  assert.equal(r.status, 201);
  assert.deepEqual([r.body.emergency.bus, r.body.emergency.driver, r.body.emergency.incidentType, r.body.emergency.status, r.body.locationSource], ['GTG70', 'Atif Nawaz', 'accident', 'active', 'phone']);
  assert.equal(r.body.notified.push.not_configured, 1, 'push not configured -> reported, not pretended');
  assert.equal(r.body.notified.sms, 'not_configured');
  const again = await call('POST', '/emergencies', { incidentType: 'accident', clientKey: key }, T.atif);
  assert.deepEqual([again.status, again.body.id, again.body.duplicate], [200, r.body.id, true], 'network retry: same record');
  const dbl = await call('POST', '/emergencies', { incidentType: 'accident', clientKey: key + 'x2' }, T.atif);
  assert.deepEqual([dbl.body.id, dbl.body.duplicate], [r.body.id, true], 'accidental second press: same record');
  assert.equal((await one('SELECT COUNT(*) n FROM emergencies')).n, 1);
  const row = await one('SELECT * FROM emergencies WHERE id=?', [r.body.id]);
  assert.deepEqual([+row.lat, +row.lng, row.trip_id, row.reporter_role], [32.6111, 74.0911, null, 'driver']);
  assert.equal((await call('POST', '/emergencies', { incidentType: 'medical' }, T.admin)).status, 403, 'admins resolve, they do not raise');
});

test('SOS: pending after the admin portal reconnects; acknowledge stops alarm state, resolve keeps history', async () => {
  const fresh = await login('office', 'OfficePass123');      /* the admin was away: a new session */
  let open = (await call('GET', '/emergencies?status=open', undefined, fresh)).body;
  assert.equal(open.length, 1); assert.equal(open[0].status, 'active');
  assert.deepEqual([open[0].location.lat, open[0].location.source, open[0].incident, open[0].kind], [32.6111, 'phone', 'Road accident', 'manual_sos']);
  assert.equal(open[0].driverPhone, '+923016363945');
  for (const tok of [T.atif, T.saim, S['Hira Nadeem'].tok]) {
    assert.equal((await call('POST', '/emergencies/' + open[0].id + '/acknowledge', {}, tok)).status, 403);
    assert.equal((await call('POST', '/emergencies/' + open[0].id + '/resolve', {}, tok)).status, 403);
  }
  assert.equal((await call('POST', '/emergencies/' + open[0].id + '/acknowledge', {}, fresh)).body.emergency.status, 'acknowledged');
  open = (await call('GET', '/emergencies?status=open', undefined, fresh)).body;
  assert.deepEqual([open.length, open[0].status, open[0].acknowledgedBy], [1, 'acknowledged', 'Transport Office'], 'still visible until resolved');
  const mine = (await call('GET', '/emergencies/mine', undefined, T.atif)).body;
  assert.equal(mine[0].status, 'acknowledged', 'driver sees the office acknowledged');
  assert.ok((await call('GET', '/notifications', undefined, T.atif)).body.items.find(n => n.kind === 'sos_ack'));
  assert.equal((await call('POST', '/emergencies/' + open[0].id + '/resolve', { note: 'Ambulance not needed, bus continued' }, fresh)).status, 200);
  assert.equal((await call('POST', '/emergencies/' + open[0].id + '/resolve', {}, fresh)).status, 409);
  assert.equal((await call('POST', '/emergencies/' + open[0].id + '/acknowledge', {}, fresh)).status, 409);
  assert.equal((await call('GET', '/emergencies?status=open', undefined, fresh)).body.length, 0);
  const all = (await call('GET', '/emergencies', undefined, fresh)).body;
  assert.deepEqual([all.length, all[0].status, all[0].resolutionNote], [1, 'resolved', 'Ambulance not needed, bus continued'], 'incident stays in history');
  assert.equal((await call('DELETE', '/alerts', undefined, fresh)).status, 200);
  assert.equal((await one('SELECT COUNT(*) n FROM emergencies')).n, 1, '"clear alerts" never removes emergencies');
});

test('SOS: without phone coordinates the bus position is used and labelled; passenger SOS; old endpoint', async () => {
  const r = await call('POST', '/emergencies', { incidentType: 'breakdown', clientKey: 'saim-breakdown-1' }, T.saim);
  assert.equal(r.status, 201);
  assert.equal(r.body.locationSource, 'last_known_phone', 'GBA895 last known phone fix, labelled as last known');
  const legacy = await call('POST', '/alerts', { type: 'sos', bus: 'GTG70' }, S['Sana Iqbal'].tok);
  assert.equal(legacy.status, 200);
  const e = await one('SELECT * FROM emergencies WHERE id=?', [legacy.body.emergencyId]);
  assert.deepEqual([e.reporter_role, e.bus_label], ['student', 'GTG70'], 'bus from the passenger account');
  assert.equal((await one("SELECT COUNT(*) n FROM alerts WHERE type='sos' AND source='user'")).n, 0, 'manual SOS is not an automatic alert');
});

/* ------------------------------------------------------------------ automatic alerts (simulated tracker) */
const alertsOf = async (type, busId) => q('SELECT * FROM alerts WHERE type=? AND bus_id=? ORDER BY id', [type, busId]);

test('auto: invalid GPS data alerted once (merged), recovered when valid data resumes', async () => {
  const now = Date.now();
  trk.send(P.gps22({ time: now, lat: 0, lng: 0 }, 10));
  await waitFor(async () => (await alertsOf('invalid_gps', B.GTG70)).length === 1, 6000, 'invalid alert');
  trk.send(P.gps22({ time: now + 5 * 3600000, lat: 32.61, lng: 74.09 }, 11));
  await waitFor(async () => (await alertsOf('invalid_gps', B.GTG70))[0].occurrences === 2, 6000, 'merged');
  assert.equal((await alertsOf('invalid_gps', B.GTG70)).length, 1, 'one ongoing problem = one alert');
  await sleep(1100);
  trk.send(P.gps22({ time: Date.now(), ...step(), speed: 15 }, 12));
  await waitFor(async () => (await alertsOf('invalid_gps', B.GTG70))[0].status === 'recovered', 6000, 'recovered');
});

test('auto: over-speed needs sustained readings, then recovers', async () => {
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 95 }, 13));
  await sleep(2200);
  assert.equal((await alertsOf('overspeed', B.GTG70)).length, 0, 'a single reading is ignored');
  trk.send(P.gps22({ time: Date.now(), ...step(), speed: 25 }, 14));     /* back to normal: the incident is forgotten */
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 70 }, 15));
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 74 }, 16));
  await waitFor(async () => (await alertsOf('overspeed', B.GTG70)).length === 1, 6000, 'overspeed');
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 80 }, 17));
  await sleep(2000);
  let a = await alertsOf('overspeed', B.GTG70);
  assert.deepEqual([a.length, +a[0].speed_kmh], [1, 80], 'one incident, highest speed kept');
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 30 }, 18));
  await waitFor(async () => (await alertsOf('overspeed', B.GTG70))[0].status === 'recovered', 6000, 'overspeed recovered');
});

test('auto: unexpected stop only during a trip after moving; GPS signal lost; offline -> recovery -> new incident', async () => {
  /* standing still with the engine on, NO trip: no alert */
  for (let i = 0; i < 8; i++) { await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(0), speed: 0 }, 20 + i)); }
  assert.equal((await alertsOf('stoppage', B.GTG70)).length, 0, 'parked without a trip is not an unexpected stop');
  assert.equal((await call('POST', '/trips/start', { type: 'regular' }, T.atif)).status, 200);
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 30 }, 30));
  for (let i = 0; i < 9; i++) { await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(0), speed: 0 }, 31 + i)); }
  await waitFor(async () => (await alertsOf('stoppage', B.GTG70)).length === 1, 6000, 'stoppage alert');
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 25 }, 41));
  await waitFor(async () => (await alertsOf('stoppage', B.GTG70))[0].status === 'recovered', 6000, 'moving again');
  /* GPS signal lost: the tracker keeps talking but has no fix */
  for (let i = 0; i < 12; i++) { await sleep(700); trk.send(P.gps22({ time: Date.now(), ...step(0), fixed: false }, 50 + i)); if (i % 3 === 0) trk.send(P.heartbeat23({ acc: true }, 70 + i)); }
  await waitFor(async () => (await q("SELECT * FROM alerts WHERE type='gps_lost' AND detail LIKE 'Tracker is connected%'")).length === 1, 6000, 'no-fix alert');
  await sleep(1100); trk.send(P.gps22({ time: Date.now(), ...step(), speed: 20 }, 90));
  await waitFor(async () => (await q("SELECT status FROM alerts WHERE type='gps_lost' AND detail LIKE 'Tracker is connected%'"))[0].status === 'recovered', 6000, 'fix back');
  assert.equal((await call('POST', '/trips/end', {}, T.atif)).status, 200);
  /* tracker goes silent -> offline alert once; reconnects -> recovery; silent again -> NEW incident */
  trk.end();
  await waitFor(async () => (await alertsOf('device_offline', B.GTG70)).length === 1, 15000, 'offline alert');
  await sleep(2500);
  assert.equal((await alertsOf('device_offline', B.GTG70)).length, 1, 'deduplicated while offline');
  trk = tracker(); await trk.ready; trk.send(P.login(IMEI, 1));
  await waitFor(() => trk.replies.length >= 1, 5000, 'relogin');
  await waitFor(async () => (await alertsOf('device_offline', B.GTG70))[0].status === 'recovered', 6000, 'offline recovered');
  trk.end();
  await waitFor(async () => (await alertsOf('device_offline', B.GTG70)).length === 2, 15000, 'second incident');
  /* GBA895 has no tracker: no tracker alerts for it, ever */
  assert.equal((await one("SELECT COUNT(*) n FROM alerts WHERE bus_id=? AND type IN ('device_offline','invalid_gps','power_cut','tamper')", [B.GBA895])).n, 0);
  assert.equal((await one("SELECT COUNT(*) n FROM alerts WHERE bus_id=? AND source='hardware'", [B.GBA895])).n, 0);
});

test('alerts centre: automatic alerts are distinct from manual SOS; acknowledge / resolve are admin only', async () => {
  const al = (await call('GET', '/alerts?status=all', undefined, T.admin)).body;
  assert.ok(al.length >= 5 && al.every(a => a.kind === 'automatic' || a.kind === 'request'));
  assert.ok(!al.find(a => a.type === 'sos' && a.source === 'user'), 'manual SOS lives in /api/emergencies only');
  const open = al.find(a => a.status === 'active') || al.find(a => a.status === 'recovered');
  for (const tok of [T.atif, S['Sana Iqbal'].tok]) assert.equal((await call('POST', '/alerts/' + open.id + '/resolve', {}, tok)).status, 403);
  if (open.status === 'active') assert.equal((await call('POST', '/alerts/' + open.id + '/acknowledge', {}, T.admin)).body.status, 'acknowledged');
  assert.equal((await call('POST', '/alerts/' + open.id + '/resolve', { note: 'Checked' }, T.admin)).status, 200);
  assert.equal((await call('POST', '/alerts/' + open.id + '/resolve', { note: 'again' }, T.admin)).status, 409);
  const r = (await call('GET', '/alerts?status=resolved', undefined, T.admin)).body.find(a => a.id === open.id);
  assert.deepEqual([r.resolutionNote, r.resolvedBy], ['Checked', 'Transport Office']);
  const feed = (await call('GET', '/alerts/feed', undefined, T.admin)).body;
  assert.ok(feed.last > 0 && feed.lastEmergency > 0, 'feed gives the newest alert and emergency ids');
});
