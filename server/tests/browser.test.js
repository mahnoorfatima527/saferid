/* Browser tests (headless Google Chrome through playwright-core) against the real API server and MySQL.
 * Phone GPS is SIMULATED by Chrome's geolocation emulation; no real phone or tracker is involved.
 *   - driver page does not ask for location on load; START TRIP on the phone-only bus asks for it and records it
 *   - location permission denied is reported clearly
 *   - SOS needs a confirmation; cancel sends nothing; confirm creates one record with the chosen type
 *   - admin portal: pending SOS shows a full-screen alert and a REPEATING audible alarm (Web Audio running);
 *     acknowledge stops the alarm but keeps the emergency visible; when sound is blocked the page says so
 *   - parent page hides the bus before START TRIP and shows it during the trip
 *   - sign-up page lists the two buses and the chosen bus's stops
 * Run: npm run test:browser   (CHROME_PATH=/path/to/chrome if Chrome is not in a standard place) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
require('../lib/config');
const mysql = require('mysql2/promise');

let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { chromium = null; }
const CHROME = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && fs.existsSync(p));
const skip = !chromium ? 'playwright-core is not installed (npm install)' : !CHROME ? 'Google Chrome not found: set CHROME_PATH' : false;

const ROOT = path.join(__dirname, '..');
const DB = (process.env.TEST_DB_NAME || 'saferide_test') + '_ui';
const PORT = 3996, ORIGIN = 'http://127.0.0.1:' + PORT, BASE = ORIGIN + '/api';
const ENV = Object.assign({}, process.env, { DB_NAME: DB, PORT: String(PORT), JWT_SECRET: 'browser-test-secret-0123456789abcdefghijklmnopqr',
  GPS_MONITOR_INTERVAL_SECONDS: '2', SMS_GATEWAY_USER: '', TWILIO_SID: '', SMTP_HOST: '', NODE_ENV: 'test', VAPID_KEY_FILE: '/nonexistent-dir/vapid.json' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let srv, db, browser, logs = '';
const T = {}, B = {};

async function call(method, p, body, tok) {
  const r = await fetch(BASE + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function login(u, p) { const r = await call('POST', '/login', { username: u, password: p }); assert.equal(r.status, 200, 'login ' + u); return r.body.token; }
async function waitFor(fn, ms = 15000, what = 'condition') {
  const t0 = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch (e) {} if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what + '\n' + logs.slice(-1500)); await sleep(200); }
}
/* this test machine has no internet: fail web fonts and map tiles at once instead of letting Chrome wait for them */
const offline = ctx => ctx.route(u => !String(u).startsWith(ORIGIN), r => r.abort());
/* a signed-in page: the token goes into sessionStorage before the page scripts run; geolocation calls are counted */
async function page(token, { geo = null, autoplay = true } = {}) {
  const ctx = await (autoplay ? browser : browser.noAutoplay).newContext(geo ? { geolocation: geo, permissions: ['geolocation'] } : {});
  await offline(ctx);
  /* like a normal desktop browser: no sound at all until the person clicks the page once */
  if (!autoplay) await ctx.addInitScript(() => {
    let gesture = false; addEventListener('pointerdown', () => { gesture = true; }, true); addEventListener('click', () => { gesture = true; }, true);
    const AC = window.AudioContext;
    window.AudioContext = function () { const c = new AC(); const resume = c.resume.bind(c); c.suspend();
      Object.defineProperty(c, 'state', { get: () => (gesture ? 'running' : 'suspended') });
      c.resume = () => (gesture ? resume() : Promise.resolve()); return c; };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { return gesture ? play.call(this) : Promise.reject(new DOMException('blocked', 'NotAllowedError')); };
  });
  await ctx.addInitScript(t => {
    try { sessionStorage.setItem('sr_token', t); } catch (e) {}
    window.__geoCalls = 0;
    if (navigator.geolocation) {
      const g = navigator.geolocation, w = g.watchPosition.bind(g), c = g.getCurrentPosition.bind(g);
      g.watchPosition = function () { window.__geoCalls++; return w.apply(null, arguments); };
      g.getCurrentPosition = function () { window.__geoCalls++; return c.apply(null, arguments); };
    }
  }, token);
  const p = await ctx.newPage();
  p.on('dialog', d => d.accept().catch(() => {}));     /* confirm()/prompt() in the pages */
  p.on('pageerror', e => { logs += '\n[pageerror] ' + e.message; });
  return p;
}

test.before(async () => {
  if (skip) return;
  const root = await mysql.createConnection({ host: ENV.DB_HOST || 'localhost', user: ENV.DB_USER, password: ENV.DB_PASSWORD, multipleStatements: true, allowPublicKeyRetrieval: true });
  await root.query('DROP DATABASE IF EXISTS `' + DB + '`');
  await root.query(fs.readFileSync(path.join(ROOT, 'saferide_schema.sql'), 'utf8').replace(/CREATE DATABASE IF NOT EXISTS saferide\b/, 'CREATE DATABASE `' + DB + '`').replace(/USE saferide;/, 'USE `' + DB + '`;'));
  await root.end();
  db = mysql.createPool({ host: ENV.DB_HOST || 'localhost', user: ENV.DB_USER, password: ENV.DB_PASSWORD, database: DB, allowPublicKeyRetrieval: true });
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: ENV });
  srv.stdout.on('data', d => { logs += d; }); srv.stderr.on('data', d => { logs += d; });
  await waitFor(async () => (await fetch(BASE + '/health')).ok, 20000, 'API');
  execFileSync(process.execPath, ['create-admin.js', 'office', 'OfficePass123', 'Transport Office'], { cwd: ROOT, env: ENV });
  T.admin = await login('office', 'OfficePass123');
  const out = execFileSync(process.execPath, ['tools/provision-drivers.js'], { cwd: ROOT, env: ENV }).toString();
  const pw = u => (out.match(new RegExp('username: ' + u.replace('.', '\\.') + '\\s+password: (\\S+)')) || [])[1];
  T.saim = await login('saim.bilal', pw('saim.bilal')); T.atif = await login('atif.nawaz', pw('atif.nawaz'));
  for (const b of (await db.query('SELECT id,bus_number FROM buses'))[0]) B[b.bus_number] = b.id;
  /* one parent account on GBA895 */
  const r = (await call('GET', '/public/routes')).body.find(x => x.busNumber === 'GBA895');
  const photo = 'data:image/jpeg;base64,' + execFileSync('python3', ['-c', "from PIL import Image;import io,base64;b=io.BytesIO();Image.new('RGB',(350,450),(9,9,9)).save(b,'JPEG',quality=50);print(base64.b64encode(b.getvalue()).decode())"]).toString().trim();
  assert.equal((await call('POST', '/signup', { role: 'student', name: 'Hira Nadeem', father: 'F', cnic: '3520100000031', phone: '+923000000031', email: 'h@x.pk', photo, dept: 'CIT', roll: '24-C-31', busId: r.id, stopId: r.stops[2].id })).status, 200);
  const q = (await call('GET', '/requests', undefined, T.admin)).body[0];
  const a = (await call('POST', '/requests/' + q.id + '/approve', undefined, T.admin)).body;
  T.hira = await login(a.username, a.password);
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  browser.noAutoplay = await chromium.launch({ executablePath: CHROME, headless: true });
});
test.after(async () => {
  if (browser) { await browser.noAutoplay.close().catch(() => {}); await browser.close().catch(() => {}); }
  if (srv) srv.kill('SIGTERM'); await sleep(300); if (db) await db.end();
});

test('driver: no location request on login; START TRIP on the phone-only bus asks for it and records it', { skip }, async () => {
  const p = await page(T.saim, { geo: { latitude: 32.5791, longitude: 74.0123, accuracy: 8 } });
  await p.goto(ORIGIN + '/driver.html');
  await p.waitForFunction(() => document.getElementById('tripTxt') && document.getElementById('gBus').textContent.includes('GBA895'), null, { timeout: 15000 });
  await sleep(2500);
  assert.equal(await p.evaluate(() => window.__geoCalls), 0, 'no geolocation call just because the driver opened the page');
  assert.match(await p.textContent('#tripHelp'), /asks for this phone's location/);
  await p.selectOption('#tripType', 'regular');
  await p.click('#tripStart');
  await waitFor(async () => (await db.query("SELECT COUNT(*) n FROM trips WHERE status='active'"))[0][0].n === 1, 15000, 'trip created');
  assert.ok(await p.evaluate(() => window.__geoCalls) >= 1, 'location requested when starting the trip');
  const t = (await db.query("SELECT * FROM trips WHERE status='active'"))[0][0];
  assert.deepEqual([t.trip_type, t.start_source, +t.start_lat], ['regular', 'phone', 32.5791]);
  await p.waitForFunction(() => document.getElementById('tripPill').textContent === 'Trip active', null, { timeout: 8000 });
  await waitFor(async () => (await call('GET', '/buses/' + B.GBA895 + '/live', undefined, T.admin)).body.source === 'phone', 15000, 'phone fixes arriving');
  await p.context().close();
});

test('parent: bus hidden before START TRIP, shown during the trip', { skip }, async () => {
  const p = await page(T.hira);
  await p.goto(ORIGIN + '/student.html');
  await p.waitForFunction(() => /on a trip/.test(document.getElementById('tripGate').textContent), null, { timeout: 15000 });
  assert.match(await p.textContent('#aBus'), /GBA895/);
  assert.match(await p.textContent('#aStop'), /3\. Pindi Hasna/);
  assert.equal(await p.locator('#stopSave').count(), 0, 'no self-service stop change');
  /* end the trip: the page switches to the hidden state */
  assert.equal((await call('POST', '/trips/end', {}, T.saim)).status, 200);
  await p.waitForFunction(() => /trip has ended/.test(document.getElementById('tripGate').textContent), null, { timeout: 15000 });
  assert.deepEqual(await p.evaluate(() => Object.keys(SR.LIVE).length), 0, 'no coordinates held by the page');
  await p.context().close();
});

test('driver: location permission denied is reported clearly', { skip }, async () => {
  const p = await page(T.atif);           /* no geolocation permission granted */
  await p.goto(ORIGIN + '/driver.html');
  await p.waitForFunction(() => document.getElementById('gBus').textContent.includes('GTG70'), null, { timeout: 15000 });
  await p.click('#gToggle');
  await p.waitForFunction(() => /Blocked|denied/i.test(document.getElementById('gPerm').textContent + document.getElementById('gPhone').textContent + (document.getElementById('toast') || {}).textContent), null, { timeout: 15000 });
  await p.context().close();
});

test('driver SOS: confirmation required; cancel sends nothing; confirm creates one record', { skip }, async () => {
  const p = await page(T.atif, { geo: { latitude: 32.6, longitude: 74.08, accuracy: 10 } });
  await p.goto(ORIGIN + '/driver.html');
  await p.waitForFunction(() => document.getElementById('gBus').textContent.includes('GTG70'), null, { timeout: 15000 });
  await p.click('#sos');
  await p.waitForSelector('#sosDlg2[open]');
  await p.click('#sosNo2');
  await sleep(800);
  assert.equal((await db.query('SELECT COUNT(*) n FROM emergencies'))[0][0].n, 0, 'cancel: nothing sent');
  await p.click('#sos');
  await p.check('input[name=sosT][value=medical]');
  await p.fill('#sosNote', 'Student fainted near Jail Chowk');
  await p.click('#sosYes2');
  await p.waitForFunction(() => /SOS sent/.test(document.getElementById('sosStatus').textContent), null, { timeout: 15000 });
  const e = (await db.query('SELECT * FROM emergencies'))[0];
  assert.equal(e.length, 1);
  assert.deepEqual([e[0].incident_type, e[0].bus_label, e[0].reporter_role, e[0].note], ['medical', 'GTG70', 'driver', 'Student fainted near Jail Chowk']);
  assert.ok(e[0].lat != null, 'coordinates saved');
  T.page = p;    /* kept open: it shows the acknowledgement later */
});

test('admin: pending SOS -> full-screen alert + repeating audible alarm; acknowledge stops it, stays visible until resolved', { skip }, async () => {
  const p = await page(T.admin);
  await p.goto(ORIGIN + '/admin.html');
  await p.waitForSelector('#sosOverlay:not([hidden])', { timeout: 15000 });
  assert.match(await p.textContent('#sosOverlay'), /Medical emergency/);
  assert.match(await p.textContent('#sosOverlay'), /GTG70/);
  assert.match(await p.textContent('#sosOverlay'), /Atif Nawaz/);
  await sleep(3600);
  const st = await p.evaluate(() => SROPS.alarmState());
  assert.equal(st.ringing, true); assert.equal(st.overlay, true);
  assert.equal(st.sound, 'webaudio', 'the alarm is actually playing through Web Audio');
  assert.ok(st.bursts >= 3, 'the alarm repeats (bursts: ' + st.bursts + ')');
  await p.click('#sosOverlay [data-em-ack]');
  await p.waitForSelector('#sosOverlay[hidden]', { state: 'attached', timeout: 10000 });
  const after = await p.evaluate(() => SROPS.alarmState());
  assert.equal(after.ringing, false, 'alarm stops after acknowledge');
  await p.waitForSelector('#sosBar:not([hidden])');
  assert.match(await p.textContent('#sosBar'), /OPEN EMERGENCY/);
  assert.equal((await db.query("SELECT status FROM emergencies"))[0][0].status, 'acknowledged');
  await T.page.waitForFunction(() => /acknowledged/.test(document.getElementById('sosStatus').textContent), null, { timeout: 15000 });
  await T.page.context().close();
  /* resolve from the bar */
  await p.click('#sosBar [data-em-res]');
  await p.waitForSelector('#sosBar[hidden]', { state: 'attached', timeout: 10000 });
  assert.equal((await db.query('SELECT status FROM emergencies'))[0][0].status, 'resolved');
  await p.evaluate(() => { location.hash = 'alerts'; });
  await p.selectOption('#emf', 'all');
  await p.waitForFunction(() => /Resolved/.test(document.getElementById('eml').textContent), null, { timeout: 8000 });
  await p.context().close();
});

test('admin: when the browser blocks sound, the page says so and offers to turn the alarm on', { skip }, async t => {
  assert.equal((await call('POST', '/emergencies', { incidentType: 'breakdown', clientKey: 'browser-test-2' }, T.saim)).status, 201);
  const p = await page(T.admin, { autoplay: false });
  await p.goto(ORIGIN + '/admin.html');
  await p.waitForSelector('#sosOverlay:not([hidden])', { timeout: 15000 });
  await sleep(2000);
  const st = await p.evaluate(() => SROPS.alarmState());
  assert.equal(st.ringing, true);
  t.diagnostic('sound state before any click: ' + st.sound);
  assert.equal(st.sound, 'blocked', 'the browser blocks sound before the first click');
  assert.equal(await p.isVisible('#sosSnd'), true, 'blocked sound is explained, with a button');
  await p.click('#sosSndBtn');
  await waitFor(async () => (await p.evaluate(() => SROPS.alarmState())).sound === 'webaudio', 8000, 'sound after the click');
  const n0 = (await p.evaluate(() => SROPS.alarmState())).bursts; await sleep(3400);
  assert.ok((await p.evaluate(() => SROPS.alarmState())).bursts >= n0 + 2, 'and keeps repeating');
  await p.click('#sosOverlay [data-em-ack]');
  await p.context().close();
});

test('admin: trips, change requests and assignment controls render from the server', { skip }, async () => {
  const p = await page(T.admin);
  await p.goto(ORIGIN + '/admin.html');
  await p.waitForFunction(() => /GBA895/.test(document.getElementById('fleet').textContent) && /GTG70/.test(document.getElementById('fleet').textContent), null, { timeout: 15000 });
  assert.match(await p.textContent('#fleet'), /driver phone GPS only/);
  assert.match(await p.textContent('#fleet'), /J16 tracker \+ phone backup/);
  await p.evaluate(() => { location.hash = 'trips'; });
  await p.waitForFunction(() => /Regular college route/.test(document.getElementById('trh').textContent), null, { timeout: 8000 });
  await p.evaluate(() => { location.hash = 'students'; });
  await p.waitForFunction(() => /Hira Nadeem/.test(document.getElementById('stb').textContent), null, { timeout: 8000 });
  assert.match(await p.textContent('#stb'), /Pindi Hasna/);
  await p.waitForFunction(() => /Sign-up/.test(document.getElementById('ahb').textContent), null, { timeout: 8000 });
  await p.context().close();
});

test('sign-up page: two buses, stops follow the chosen bus, no driver sign-up', { skip }, async () => {
  const ctx = await browser.newContext(); await offline(ctx); const p = await ctx.newPage();
  await p.goto(ORIGIN + '/signup.html');
  await p.waitForFunction(() => document.querySelectorAll('#bus option').length === 3, null, { timeout: 10000 });
  const buses = await p.$$eval('#bus option', o => o.map(x => x.textContent));
  assert.deepEqual(buses.slice(1), ['GBA895 (Yellow bus)', 'GTG70 (White bus)']);
  await p.selectOption('#bus', { label: 'GTG70 (White bus)' });
  const stops = await p.$$eval('#stop option', o => o.map(x => x.textContent));
  assert.equal(stops.length, 21); assert.equal(stops[1], '1. Banth (Nawab Marque)'); assert.equal(stops[20], '20. Kala Chak');
  assert.equal(await p.locator('[data-role="driver"]').count(), 0);
  await ctx.close();
});
