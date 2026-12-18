/* Vercel layout test: "npm run build" (root) + the Vercel function file api/index.js, served by scripts/vercel-local.js.
 * This is a LOCAL stand-in for Vercel (same function file, same dist/ output); it is not a deployment to Vercel itself.
 * Needs the root dependencies (npm ci in the project root) and a MySQL test user (DB_HOST, DB_USER, DB_PASSWORD). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
require('../lib/config');
const mysql = require('mysql2/promise');

const ROOT = path.join(__dirname, '..', '..');
const DB = (process.env.TEST_DB_NAME || 'saferide_test') + '_vc';
const PORT = 3994, O = 'http://127.0.0.1:' + PORT;
const ENV = Object.assign({}, process.env, { DB_NAME: DB, PORT: String(PORT), JWT_SECRET: 'vercel-test-secret-0123456789abcdefghijklmnopqrst',
  NODE_ENV: 'production', TRUST_PROXY: '1', DB_POOL_SIZE: '3', VAPID_KEY_FILE: '/nonexistent-dir/vapid.json' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
let logs = '';
const skip = !fs.existsSync(path.join(ROOT, 'node_modules', 'express')) ? 'run "npm ci" in the project root first' : false;

function start(env) { const c = spawn(process.execPath, ['scripts/vercel-local.js'], { cwd: ROOT, env }); c.stdout.on('data', d => { logs += d; }); c.stderr.on('data', d => { logs += d; }); procs.push(c); return c; }
async function up(url) { for (let i = 0; i < 80; i++) { try { await fetch(url); return; } catch (e) { await sleep(150); } } throw new Error('not up ' + url + '\n' + logs); }

test.before(async () => {
  if (skip) return;
  const root = await mysql.createConnection({ host: ENV.DB_HOST || 'localhost', user: ENV.DB_USER, password: ENV.DB_PASSWORD, multipleStatements: true, allowPublicKeyRetrieval: true });
  await root.query('DROP DATABASE IF EXISTS `' + DB + '`');
  await root.query(fs.readFileSync(path.join(ROOT, 'server', 'saferide_schema.sql'), 'utf8').replace(/CREATE DATABASE IF NOT EXISTS saferide\b/, 'CREATE DATABASE `' + DB + '`').replace(/USE saferide;/, 'USE `' + DB + '`;'));
  await root.end();
  /* on Vercel the function does not migrate: the VPS worker / "npm run migrate" does */
  execFileSync(process.execPath, ['lib/migrate.js'], { cwd: path.join(ROOT, 'server'), env: ENV });
  execFileSync(process.execPath, ['create-admin.js', 'office', 'OfficePass123', 'Transport Office'], { cwd: path.join(ROOT, 'server'), env: ENV });
  execFileSync(process.execPath, ['scripts/build-static.js'], { cwd: ROOT });
  start(ENV);
  await up(O + '/');
});
test.after(async () => { for (const p of procs) p.kill('SIGTERM'); await sleep(200); });

test('static build: pages served, server source and data files are not', { skip }, async () => {
  for (const p of ['/', '/admin.html', '/driver.html', '/student.html', '/signup.html', '/js/pages/admin-ops.js', '/css/ops.css', '/assets/alert-siren.wav'])
    assert.equal((await fetch(O + p)).status, 200, p);
  for (const p of ['/server/app.js', '/server/.env.example', '/server/saferide_schema.sql', '/README.md', '/docs/DEPLOYMENT.md', '/api/index.js', '/package.json', '/server/tcp/gps-tcp-server.js'])
    assert.notEqual((await fetch(O + p)).status, 200, p + ' must not be public');
  const dist = fs.readdirSync(path.join(ROOT, 'dist')).sort();
  assert.deepEqual(dist, ['about.html', 'admin.html', 'assets', 'css', 'driver.html', 'index.html', 'js', 'signup.html', 'student.html']);
});

test('the Vercel function serves the API: health, public routes, login, admin data', { skip }, async () => {
  const h = await (await fetch(O + '/api/health')).json();
  assert.equal(h.db, true);
  const routes = await (await fetch(O + '/api/public/routes')).json();
  assert.deepEqual(routes.map(r => r.busNumber).sort(), ['GBA895', 'GTG70']);
  const lg = await (await fetch(O + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'office', password: 'OfficePass123' }) })).json();
  assert.ok(lg.token);
  const live = await (await fetch(O + '/api/buses/live', { headers: { Authorization: 'Bearer ' + lg.token } })).json();
  assert.equal(live.buses.length, 2);
  assert.equal((await fetch(O + '/api/buses/live')).status, 401);
  const r = await fetch(O + '/api/nope'); assert.equal(r.status, 404); assert.equal((await r.json()).error, 'not found');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('a missing JWT_SECRET gives a clear 503 instead of a crash', { skip }, async () => {
  const env = Object.assign({}, ENV, { PORT: String(PORT - 2), JWT_SECRET: '' });
  start(env); await up('http://127.0.0.1:' + (PORT - 2) + '/');
  const r = await fetch('http://127.0.0.1:' + (PORT - 2) + '/api/health');
  assert.equal(r.status, 503); assert.equal((await r.json()).error, 'not_configured');
});
