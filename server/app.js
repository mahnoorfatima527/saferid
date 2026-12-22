/* SafeRide API as an Express app, without starting a listener. Used by:
 *   server.js        - the API server (VPS / local): serves the website and the API, runs the monitor;
 *   ../api/index.js  - the Vercel serverless function (HTTP API only; the monitor then runs in worker.js on the VPS);
 *   tests.            */
'use strict';
const config = require('./lib/config');      /* loads server/.env */
const express = require('express'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'), crypto = require('crypto'), path = require('path');
const { GpsStore } = require('./lib/gps-store');
const { createNotifier } = require('./lib/notify');
const { busIdForUser, viewFor, visibleStates } = require('./lib/access');
const { FLEET } = require('./lib/fleet');
const { createStopNotifier } = require('./lib/stops');

function jwtSecret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32 || /change-this|your_|example/i.test(s)) {
    const msg = 'Set JWT_SECRET to a long random value (32+ characters). Generate one with:\n  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"';
    throw Object.assign(new Error(msg), { code: 'NO_JWT_SECRET' });
  }
  return s;
}

function createApp({ db, serveSite = true } = {}) {
  const SECRET = jwtSecret();
  db = db || require('./lib/db').createPool();
  const store = new GpsStore(db, config);
  const webpush = require('./lib/webpush');
  const notifier = createNotifier({ db, webpush });

  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? +process.env.TRUST_PROXY : process.env.TRUST_PROXY);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  /* CORS for separately hosted pages: CORS_ORIGIN=https://saferide.vercel.app (comma separated). Loopback origins only outside production. */
  const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean);
  const prod = process.env.NODE_ENV === 'production';
  app.use((req, res, next) => {
    const o = req.headers.origin;
    const localDevOrigin = !prod && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(o || '');
    const allowedOrigin = o && (corsOrigins.includes(o) || localDevOrigin);
    if (allowedOrigin) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS'); res.setHeader('Access-Control-Max-Age', '600'); }
    if (req.method === 'OPTIONS' && (allowedOrigin || corsOrigins.length)) return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '300kb' }));
  const h = fn => (req, res) => fn(req, res).catch(e => { console.error(req.method, req.path, e.message); if (!res.headersSent) res.status(500).json({ error: 'server' }); });
  app.use((err, req, res, next) => { if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' }); if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'too large' }); next(err); });
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const ms = col => 'UNIX_TIMESTAMP(' + col + ')*1000';

  /* in-memory rate limit (per process; on Vercel per function instance - see docs/SECURITY.md) */
  const rlHits = {};
  function limited(key, max, win) {
    const now = Date.now(), a = (rlHits[key] || []).filter(t => now - t < win);
    if (a.length >= max) { rlHits[key] = a; return true; }
    a.push(now); rlHits[key] = a; return false;
  }
  setInterval(() => { const now = Date.now(); for (const k in rlHits) { rlHits[k] = rlHits[k].filter(t => now - t < 86400000); if (!rlHits[k].length) delete rlHits[k]; } }, 3600000).unref();
  /* behind a reverse proxy or on Vercel set TRUST_PROXY=1 so the real client address is used */
  const clientIp = req => String(process.env.TRUST_PROXY ? (req.headers['cf-connecting-ip'] || req.ip) : req.socket.remoteAddress || '');

  /* ---- sign in checks (role and status re-read from the database on every request) ---- */
  async function getUser(req) {
    try {
      const id = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET).id;
      const [[u]] = await db.query('SELECT id,role,status,name FROM users WHERE id=?', [id]);
      return u && u.status === 'approved' ? u : null;
    } catch (e) { return null; }
  }
  const auth = roles => async (req, res, next) => {
    const u = await getUser(req).catch(() => null);
    if (!u) return res.status(401).json({});
    if (roles && !roles.includes(u.role)) return res.status(403).json({});
    req.user = u; next();
  };
  const admin = auth(['admin']);
  const anyone = auth();

  const gps = require('./routes/gps')({ db, store, cfg: config, admin, anyone, h, str, limited });
  let stops = null;
  const invalidate = () => { gps.invalidate(); if (stops) stops.clearCache(); };
  const ctx = { db, store, cfg: config, notifier, auth, admin, anyone, h, str, limited, clientIp, invalidate, onChange: invalidate };
  const emergencies = require('./routes/emergencies')(ctx);
  const assignments = require('./routes/assignments')(ctx);
  app.use('/api', gps);
  app.use('/api', require('./routes/trips')(ctx));
  app.use('/api', emergencies);
  app.use('/api', assignments);

  /* a user in the shape the website expects (busId = route code, kept for the existing pages) */
  const USER_SQL = `SELECT u.id uid,u.username,u.name,u.father_name father,u.cnic,u.phone,u.email,u.role,u.photo,(u.status='approved') approved,
    s.dept,s.roll_no roll,s.stop_no stop,s.stop_id stopId,rs.stop_name stopName,COALESCE(sr.code,br.code,'') busId,COALESCE(sb.id,b.id) busDbId,COALESCE(sb.bus_number,b.bus_number) busNumber
    FROM users u LEFT JOIN students s ON s.user_id=u.id LEFT JOIN buses sb ON sb.id=s.bus_id LEFT JOIN routes sr ON sr.id=sb.route_id LEFT JOIN route_stops rs ON rs.id=s.stop_id
    LEFT JOIN buses b ON b.driver_id=u.id LEFT JOIN routes br ON br.id=b.route_id`;
  const shape = u => Object.assign({}, u, { approved: !!u.approved, dept: u.dept || '', roll: u.roll || '', stop: u.stop == null ? null : u.stop });

  app.get('/api/health', h(async (q, r) => {
    let dbOk = false, dbErr = null;
    try { await db.query('SELECT 1'); dbOk = true; }
    catch (e) { dbErr = { code: e.code || null, message: String(e.message || '').slice(0, 200) }; }
    r.status(dbOk ? 200 : 503).json({ ok: dbOk ? 1 : 0, db: dbOk, dbErr, uptimeS: Math.round(process.uptime()), version: require('./package.json').version,
      runtime: process.env.VERCEL ? 'vercel' : 'node' });
  }));
  /* browser-safe settings: the Google Maps BROWSER key (restrict it by HTTP referrer), thresholds, which channels work */
  app.get('/api/public-config', (q, r) => r.json({ mapsKey: process.env.GOOGLE_MAPS_BROWSER_KEY || '', speedLimit: config.alerts.speedLimitKmh,
    hardwareFreshS: config.gps.hardwareFreshMs / 1000, phoneFreshS: config.gps.phoneFreshMs / 1000, pushConfigured: !!webpush.configured }));

  app.post('/api/login', h(async (req, res) => {
    if (limited('lip:' + clientIp(req), 30, 900000) || limited('lu:' + str(req.body.username, 60).toLowerCase(), 10, 900000)) return res.status(429).json({ error: 'rate' });
    const [[u]] = await db.query('SELECT id,password_hash,role,status,name FROM users WHERE username=?', [str(req.body.username, 60).toLowerCase()]);
    if (!u || !(await bcrypt.compare(String(req.body.password || ''), u.password_hash))) return res.status(401).json({});
    if (u.status !== 'approved') return res.status(403).json({ declined: 1 });
    res.json({ token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '12h' }), role: u.role, name: u.name });
  }));
  app.post('/api/me/password', anyone, h(async (req, res) => {
    const cur = String(req.body.current || ''), next = String(req.body.next || '');
    if (next.length < 8) return res.status(400).json({ error: 'weak' });
    const [[u]] = await db.query('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
    if (!u || !(await bcrypt.compare(cur, u.password_hash))) return res.status(403).json({ error: 'wrong' });
    await db.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(next, 10), req.user.id]);
    res.json({ ok: true });
  }));
  app.get('/api/me', anyone, h(async (req, res) => { const [[u]] = await db.query(USER_SQL + ' WHERE u.id=?', [req.user.id]); res.json(shape(u)); }));

  /* ---- sign up (students only; driver accounts are created by the transport office) ---- */
  function jpegSize(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xFF) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  app.post('/api/signup', h(async (req, res) => {
    if (limited('sip:' + clientIp(req), 10, 3600000)) return res.status(429).json({ error: 'rate' });
    const b = req.body;
    if (b.role === 'driver' || b.role === 'admin') return res.status(403).json({ error: 'drivers_by_admin' });
    if (b.role !== 'student') return res.status(400).json({ error: 'invalid' });
    if (!str(b.name, 100) || !/^\d{13}$/.test(str(b.cnic, 13)) || !/^\+923\d{9}$/.test(str(b.phone, 15)) || !/^\S+@\S+\.\S+$/.test(str(b.email, 120)))
      return res.status(400).json({ error: 'invalid' });
    const rollNo = str(b.roll, 30).toUpperCase();
    if (!/^\d{2}-[A-Z]-\d{2}$/.test(rollNo)) return res.status(400).json({ error: 'roll_format' });
    /* bus and stop: the stop must be on the chosen bus's route */
    const busId = Number(b.busId), stopId = Number(b.stopId);
    if (!Number.isInteger(busId) || !Number.isInteger(stopId)) return res.status(400).json({ error: 'bus_stop_required' });
    const pick = await assignments.helpers.stopOnBus(db, busId, stopId);
    if (!pick) return res.status(400).json({ error: 'stop_not_on_bus' });
    const [[rUsed]] = await db.query("SELECT (SELECT COUNT(*) FROM students WHERE roll_no=?) + (SELECT COUNT(*) FROM requests WHERE roll_no=? AND status<>'declined') n", [rollNo, rollNo]);
    if (rUsed.n > 0) return res.status(409).json({ error: 'roll_used' });
    const [[d]] = await db.query("SELECT id FROM requests WHERE (cnic=? OR email=?) AND status='pending'", [b.cnic, b.email]);
    if (d) return res.status(409).json({ error: 'duplicate' });
    const [[acc]] = await db.query('SELECT id FROM users WHERE cnic=?', [b.cnic]);
    if (acc) return res.status(409).json({ error: 'has_account' });
    const [[em]] = await db.query('SELECT id FROM users WHERE email=?', [b.email]);
    if (em) return res.status(409).json({ error: 'email_taken' });
    const photo = typeof b.photo === 'string' && /^data:image\/jpeg;base64,/.test(b.photo) && b.photo.length <= 100000 ? b.photo : null;
    if (!photo) return res.status(400).json({ error: 'photo' });
    const dim = jpegSize(Buffer.from(photo.split(',')[1], 'base64'));
    if (!dim || dim.h < 300 || Math.abs(dim.w / dim.h - 35 / 45) > 0.03) return res.status(400).json({ error: 'photo_size' });
    await db.query('INSERT INTO requests (name,father_name,cnic,phone,email,role,dept,roll_no,photo,bus_id,stop_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [str(b.name, 100), str(b.father, 100), b.cnic, b.phone, str(b.email, 120), 'student', str(b.dept, 80) || null, rollNo, photo, pick.bus_id, pick.stop_id]);
    const admins = await notifier.adminIds().catch(() => []);
    notifier.notifyUsers(admins, { kind: 'signup', title: 'New sign-up request', body: str(b.name, 100) + ' (' + rollNo + ') asks for ' + assignments.helpers.label(pick) + '.', url: '/admin.html' }, { push: false }).catch(() => {});
    res.json({ ok: 1 });
  }));
  app.get('/api/requests', admin, h(async (req, res) => {
    const [r] = await db.query(`SELECT q.id,q.name,q.father_name father,q.cnic,q.phone,q.email,q.role,q.dept,q.roll_no roll,q.staff_id sid,q.trade,q.scale,q.photo,q.status,q.username,
      ${ms('q.created_at')} createdAt,q.bus_id busDbId,b.bus_number busNumber,q.stop_id stopId,s.stop_order stopOrder,s.stop_name stopName
      FROM requests q LEFT JOIN buses b ON b.id=q.bus_id LEFT JOIN route_stops s ON s.id=q.stop_id ORDER BY q.id DESC LIMIT 200`);
    res.json(r);
  }));
  const pw = () => { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; let o = ''; for (let i = 0; i < 12; i++) o += A[crypto.randomInt(A.length)]; return o; };
  app.post('/api/requests/:id/approve', admin, h(async (req, res) => {
    const [[q]] = await db.query('SELECT * FROM requests WHERE id=?', [req.params.id]);
    if (!q || q.status === 'approved') return res.status(409).json({ error: 'already' });
    const [[taken]] = await db.query('SELECT id FROM users WHERE cnic=?', [q.cnic]);
    if (taken) return res.status(409).json({ error: 'cnic_taken' });
    if (q.role === 'student' && q.roll_no) {
      const [[rollUsed]] = await db.query('SELECT id FROM students WHERE roll_no=?', [q.roll_no]);
      if (rollUsed) return res.status(409).json({ error: 'roll_used' });
    }
    const [[emailTaken]] = await db.query('SELECT id FROM users WHERE email=?', [q.email]);
    if (emailTaken) return res.status(409).json({ error: 'email_taken' });
    /* the stop chosen at sign-up must still be on that bus (the office may have changed the route meanwhile) */
    const pick = q.role === 'student' && q.bus_id && q.stop_id ? await assignments.helpers.stopOnBus(db, q.bus_id, q.stop_id) : null;
    const first = q.name.toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '').slice(0, 8) || 'user', password = pw(), hash = await bcrypt.hash(password, 10);
    const con = await db.getConnection();
    let result = null;
    try {
      for (let n = 0; n < 10; n++) {
        const un = first + crypto.randomInt(1000, 10000);
        await con.beginTransaction();
        try {
          const [r] = await con.query('INSERT INTO users (username,password_hash,name,father_name,cnic,phone,email,role,request_id,photo) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [un, hash, q.name, q.father_name, q.cnic, q.phone, q.email, q.role, q.id, q.photo || null]);
          if (q.role === 'student') {
            await con.query('INSERT INTO students (user_id,dept,roll_no) VALUES (?,?,?)', [r.insertId, q.dept || '-', q.roll_no || String(r.insertId)]);
            if (pick) await assignments.helpers.apply(con, r.insertId, pick.bus_id, pick.stop_id, { by: req.user.id, source: 'signup', note: 'Chosen at sign-up' });
          }
          await con.query("UPDATE requests SET status='approved',username=?,reviewed_at=NOW() WHERE id=?", [un, q.id]);
          await con.commit();
          result = { un, id: r.insertId }; break;
        } catch (e) { await con.rollback(); if (e.code !== 'ER_DUP_ENTRY' || /cnic|roll_no/.test(e.message)) throw e; }
      }
      if (!result) return res.status(500).json({ error: 'no unique username' });
    } finally { con.release(); }
    invalidate();
    /* the password is shown once to the admin and is never stored in plain text */
    res.json({ username: result.un, password, assigned: pick ? assignments.helpers.label(pick) : null, sent: await notifier.sendLogin(result.id, q, result.un, password) });
  }));
  app.post('/api/requests/:id/decline', admin, h(async (req, res) => { await db.query("UPDATE requests SET status='declined',reviewed_at=NOW() WHERE id=? AND status<>'approved'", [req.params.id]); res.json({ ok: 1 }); }));

  /* ---- accounts ---- */
  app.get('/api/users', admin, h(async (req, res) => { const [r] = await db.query(USER_SQL + ' ORDER BY u.id DESC'); res.json(r.map(shape)); }));
  app.patch('/api/users/:id', admin, h(async (req, res) => {
    const id = +req.params.id, b = req.body, [[u]] = await db.query('SELECT role FROM users WHERE id=?', [id]);
    if (!u) return res.status(404).json({});
    if (['approved', 'suspended'].includes(b.status)) await db.query('UPDATE users SET status=? WHERE id=?', [b.status, id]);
    if ('busId' in b && u.role === 'driver') {
      /* busId = route code (existing pages) or the bus's numeric id. One driver per bus. */
      const code = str(b.busId, 10) || null;
      await db.query('UPDATE buses SET driver_id=NULL WHERE driver_id=?', [id]);
      if (code) await db.query('UPDATE buses b JOIN routes r ON r.id=b.route_id SET b.driver_id=? WHERE r.code=? OR b.id=?', [id, code, /^\d+$/.test(code) ? +code : 0]);
    }
    if (('busId' in b || 'stop' in b) && u.role === 'student')
      return res.status(400).json({ error: 'use_assignment_endpoint', detail: 'Use PUT /api/students/:id/assignment with busId and stopId.' });
    invalidate();
    res.json({ ok: 1 });
  }));
  /* driver accounts are provisioned by the office (no public driver sign-up) */
  app.post('/api/drivers', admin, h(async (req, res) => {
    const b = req.body || {}, name = str(b.name, 100), busId = b.busId == null || b.busId === '' ? null : Number(b.busId);
    let phone = str(b.phone, 15).replace(/[\s-]/g, ''); if (/^03\d{9}$/.test(phone)) phone = '+92' + phone.slice(1);
    const username = (str(b.username, 30) || name.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.')).toLowerCase();
    if (!/^[A-Za-z .'-]{2,}$/.test(name) || !/^\+923\d{9}$/.test(phone) || !/^[a-z][a-z0-9._]{2,29}$/.test(username))
      return res.status(400).json({ error: 'invalid', detail: 'Name (letters), phone 03XXXXXXXXX and a username of 3-30 letters, digits, "." or "_" are required.' });
    if (busId != null) { const [[bus]] = await db.query('SELECT id FROM buses WHERE id=?', [busId]); if (!bus) return res.status(404).json({ error: 'bus_not_found' }); }
    const password = pw();
    let id;
    try {
      const [ins] = await db.query("INSERT INTO users (username,password_hash,name,phone,email,role,status) VALUES (?,?,?,?,?,'driver','approved')",
        [username, await bcrypt.hash(password, 10), name, phone, str(b.email, 120)]);
      id = ins.insertId;
    } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'username_taken' }); throw e; }
    if (busId != null) { await db.query('UPDATE buses SET driver_id=NULL WHERE driver_id=?', [id]); await db.query('UPDATE buses SET driver_id=?, driver_name=?, driver_phone=? WHERE id=?', [id, name, phone, busId]); }
    invalidate();
    res.status(201).json({ ok: 1, id, username, password });
  }));
  app.post('/api/drivers/:id/reset-password', admin, h(async (req, res) => {
    const [[u]] = await db.query("SELECT id,username FROM users WHERE id=? AND role='driver'", [+req.params.id]);
    if (!u) return res.status(404).json({});
    const password = pw();
    await db.query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 10), u.id]);
    res.json({ ok: 1, username: u.username, password });
  }));

  /* stop notifications (during active trips, stops with coordinates only): lib/stops.js */
  stops = createStopNotifier({ db, notifier });
  const trackStops = stops.trackStops;

  /* the student's stops (read-only list; changing needs a change request) */
  app.get('/api/me/stops', anyone, h(async (req, res) => {
    const [[s]] = await db.query('SELECT route_id,stop_id FROM students WHERE user_id=?', [req.user.id]);
    if (!s || !s.route_id) return res.json({ stops: [], mine: null, locked: true });
    const [r] = await db.query('SELECT id,stop_order,stop_name FROM route_stops WHERE route_id=? ORDER BY stop_order', [s.route_id]);
    res.json({ stops: r.map(x => ({ id: x.id, order: x.stop_order, name: x.stop_name })), mine: s.stop_id, locked: true });
  }));
  /* the bus/stop assignment is locked after registration: changes go through POST /api/assignment-requests */
  app.patch('/api/me/route', anyone, (req, res) => res.status(403).json({ error: 'assignment_locked', detail: 'Ask the transport office with a change request.' }));

  /* Driver phone GPS. The bus is the driver's own bus (server side); the phone is the only source of GBA895 and the backup of GTG70. */
  app.post('/api/location', auth(['driver']), h(async (req, res) => {
    const [[bus]] = await db.query('SELECT id,bus_number,route_id FROM buses WHERE driver_id=?', [req.user.id]);
    if (!bus) return res.status(403).json({ error: 'no bus assigned' });
    if (limited('loc:' + req.user.id, 4, 2000)) return res.status(429).json({ error: 'rate' });
    const b = req.body || {}, now = Date.now();
    if (b.on === false) {          /* the driver stopped sharing: only the phone source stops, the tracker carries on */
      const sel = await store.stopPhone(bus.id, now);
      gps.invalidate();
      if (!sel || sel.status !== 'live') stops.forget(bus.id);
      return res.json({ ok: 1, selected: sel && sel.source, status: sel && sel.status });
    }
    const num = v => (v === null || v === undefined || v === '' ? NaN : +v);
    const ts = num(b.ts);
    const fix = { lat: num(b.lat), lng: num(b.lng), speed: Math.max(0, Math.min(200, +b.speed || 0)), heading: Number.isFinite(+b.heading) ? Math.round(+b.heading) % 360 : null,
      accuracy: Number.isFinite(num(b.accuracy)) ? Math.min(99999, Math.max(0, num(b.accuracy))) : null,
      recordedAt: Number.isFinite(ts) && ts <= now + 30000 && ts >= now - 600000 ? Math.round(ts) : now };
    const r = await store.ingestPhoneFix(bus, req.user.id, fix, now);
    if (r.invalid) return res.status(400).json({ error: 'invalid', reason: r.reason });
    await db.query('UPDATE buses SET driver_name=? WHERE id=?', [req.user.name, bus.id]);
    gps.invalidate();
    res.json({ ok: 1, stored: r.stored, selected: r.selection && r.selection.source, status: r.selection && r.selection.status });
  }));
  /* existing endpoint (route code -> position), with the same access rules as /api/buses/live */
  app.get('/api/live', anyone, h(async (req, res) => {
    const { states, ownBusId } = await visibleStates(db, store, req.user), m = {};
    states.forEach(st => {
      const v = viewFor(store, st, req.user, ownBusId);
      if (!v || !st.bus.routeCode || v.lat == null) return;
      m[st.bus.routeCode] = { lat: v.lat, lng: v.lng, speed: v.speed == null ? 0 : v.speed, heading: v.heading, at: v.recordedAt, on: v.status === 'live',
        driver: v.driver, source: v.source, status: v.status, freshness: v.freshness, bus: v.busNumber, busId: v.id, hardware: v.hardware, phone: v.phone };
    });
    res.json(m);
  }));
  app.get('/api/buslog', admin, h(async (req, res) => {
    const [r] = await db.query(`SELECT g.id,b.bus_number busNumber,r.code bus,g.lat,g.lng,g.speed_kmh speed,b.driver_name driver,g.source,COALESCE(g.fix_time,${ms('g.recorded_at')}) at
      FROM gps_locations g JOIN buses b ON b.id=g.bus_id LEFT JOIN routes r ON r.id=b.route_id ORDER BY g.id DESC LIMIT 200`);
    res.json(r.map(x => Object.assign(x, { bus: x.bus || x.busNumber, lat: +x.lat, lng: +x.lng, speed: +x.speed, at: +x.at })));
  }));
  app.delete('/api/buslog', admin, h(async (req, res) => { await db.query('DELETE FROM gps_locations'); res.json({ ok: 1 }); }));

  /* ---- alerts ---- */
  app.post('/api/alerts', h(async (req, res) => {
    const b = req.body, type = { sos: 'sos', spd: 'overspeed', reset: 'reset', call: 'call' }[b.type];
    if (!type) return res.status(400).json({});
    if (type === 'reset') {   /* password-reset request: no sign-in, rate limited */
      if (limited('rip:' + clientIp(req), 5, 3600000) || limited('ru:' + str(b.who, 40).toLowerCase(), 2, 1800000)) return res.status(429).json({ error: 'rate' });
      await store.raiseAlert({ type, who: str(b.who, 100), phone: str(b.phone, 15) || null });
      return res.json({ ok: 1 });
    }
    const u = await getUser(req); if (!u) return res.status(401).json({});
    if (type === 'sos') {     /* old pages: an SOS becomes a manual emergency record */
      if (!['driver', 'student'].includes(u.role)) return res.status(403).json({});
      const out = await emergencies.createEmergency(u, Object.assign({}, b, { incidentType: b.incidentType || 'other' }));
      if (!out.duplicate) notifier.notifyEmergency(await emergencies.emergencyById(out.id)).catch(e => console.error('sos notify', e.message));
      return res.json({ ok: 1, emergencyId: out.id, duplicate: out.duplicate || undefined });
    }
    if (limited('al:' + u.id, 10, 60000)) return res.status(429).json({ error: 'rate' });
    /* the bus comes from the account, never from the request */
    const busId = await busIdForUser(db, u);
    const [[bus]] = busId ? await db.query('SELECT id,bus_number FROM buses WHERE id=?', [busId]) : [[null]];
    if (!bus) return res.status(403).json({ error: 'no_bus' });
    const num = v => (v == null || !Number.isFinite(+v) ? null : +v);
    const id = await store.raiseAlert({ type, busId: bus.id, busLabel: bus.bus_number, userId: u.id, who: u.name + (u.role === 'driver' ? ' (driver)' : ''), lat: num(b.lat), lng: num(b.lng),
      speed: num(b.speed) == null ? null : Math.max(0, Math.min(999, num(b.speed))), source: 'user', cooldownMs: type === 'overspeed' ? config.alerts.overspeedCooldownMs : 120000 });
    res.json({ ok: 1, duplicate: id ? undefined : 1 });
    if (id) notifier.notifyAlert(id, type, { who: u.name, bus: bus.bus_number, lat: num(b.lat), lng: num(b.lng), speed: num(b.speed) }).catch(e => console.error('alert notify', e.message));
  }));
  const ALERT_COLS = `a.id,a.type,a.who,a.bus_label bus,a.bus_id busId,a.phone,a.lat,a.lng,a.speed_kmh speed,a.source,a.detail,${ms('a.created_at')} at,
    a.status,a.occurrences,a.last_seen_at lastSeenAt,a.recovered_at recoveredAt,a.acknowledged_at acknowledgedAt,ua.name acknowledgedBy,a.resolved_at resolvedAt,ur.name resolvedBy,a.resolution_note resolutionNote`;
  const alertShape = x => Object.assign(x, { type: x.type === 'overspeed' ? 'spd' : x.type, kind: x.type === 'reset' ? 'request' : 'automatic',
    lat: x.lat == null ? null : +x.lat, lng: x.lng == null ? null : +x.lng, speed: x.speed == null ? null : +x.speed, at: +x.at,
    lastSeenAt: x.lastSeenAt == null ? null : +x.lastSeenAt, recoveredAt: x.recoveredAt == null ? null : +x.recoveredAt,
    acknowledgedAt: x.acknowledgedAt == null ? null : +x.acknowledgedAt, resolvedAt: x.resolvedAt == null ? null : +x.resolvedAt });
  app.get('/api/alerts', admin, h(async (req, res) => {
    const st = String(req.query.status || 'all');
    const where = st === 'open' ? " WHERE a.status IN ('active','acknowledged')" : ['active', 'acknowledged', 'recovered', 'resolved'].includes(st) ? ' WHERE a.status=?' : '';
    const [r] = await db.query(`SELECT ${ALERT_COLS} FROM alerts a LEFT JOIN users ua ON ua.id=a.acknowledged_by LEFT JOIN users ur ON ur.id=a.resolved_by${where}
      ORDER BY a.id DESC LIMIT ?`, where.includes('?') ? [st, Math.min(500, +req.query.limit || 200)] : [Math.min(500, +req.query.limit || 200)]);
    res.json(r.map(alertShape));
  }));
  app.post('/api/alerts/:id/acknowledge', admin, h(async (req, res) => {
    const [u] = await db.query("UPDATE alerts SET status='acknowledged', acknowledged_at=?, acknowledged_by=? WHERE id=? AND status='active'", [Date.now(), req.user.id, +req.params.id]);
    const [[a]] = await db.query('SELECT id,status FROM alerts WHERE id=?', [+req.params.id]);
    if (!a) return res.status(404).json({});
    if (!u.affectedRows && a.status === 'resolved') return res.status(409).json({ error: 'already_resolved' });
    res.json({ ok: 1, status: u.affectedRows ? 'acknowledged' : a.status });
  }));
  app.post('/api/alerts/:id/resolve', admin, h(async (req, res) => {
    const now = Date.now();
    const [u] = await db.query(`UPDATE alerts SET status='resolved', resolved=1, resolved_at=?, resolved_by=?, resolution_note=?, acknowledged_at=COALESCE(acknowledged_at,?),
      acknowledged_by=COALESCE(acknowledged_by,?) WHERE id=? AND status<>'resolved'`, [now, req.user.id, str((req.body || {}).note, 500) || null, now, req.user.id, +req.params.id]);
    if (!u.affectedRows) { const [[a]] = await db.query('SELECT id FROM alerts WHERE id=?', [+req.params.id]); return res.status(a ? 409 : 404).json({ error: a ? 'already_resolved' : 'not_found' }); }
    res.json({ ok: 1 });
  }));
  /* the alert and SOS history is kept: only password-reset requests and resolved alerts older than ALERT_HISTORY_DAYS (default 180) can be removed */
  app.delete('/api/alerts', admin, h(async (req, res) => {
    const days = Math.max(30, Number(process.env.ALERT_HISTORY_DAYS) || 180);
    const [r] = await db.query("DELETE FROM alerts WHERE (type='reset' AND created_at < NOW() - INTERVAL 7 DAY) OR (status IN ('resolved','recovered') AND created_at < NOW() - INTERVAL ? DAY)", [days]);
    res.json({ ok: 1, removed: r.affectedRows, keptDays: days });
  }));
  app.get('/api/alert-number', (q, r) => r.json({ number: process.env.ALERT_SENDER_NUMBER || '' }));
  app.get('/api/push/key', (q, r) => r.json({ key: webpush.publicKey, configured: !!webpush.configured }));
  app.post('/api/push/subscribe', anyone, h(async (req, res) => {
    const s = req.body || {}, k = s.keys || {};
    if (!s.endpoint || !k.p256dh || !k.auth || String(s.endpoint).length > 500 || !/^https:\/\//.test(String(s.endpoint))) return res.status(400).json({});
    await db.query('INSERT INTO push_subscriptions (user_id,endpoint,p256dh,auth) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),p256dh=VALUES(p256dh),auth=VALUES(auth)', [req.user.id, s.endpoint, k.p256dh, k.auth]);
    res.json({ ok: 1, configured: !!webpush.configured });
  }));
  /* sound feed: new alerts since an id. Admin: every alert type (automatic ones beep; SOS uses /api/emergencies).
     Student/driver: own bus only, no coordinates. Without ?since only the newest id is returned (old alerts do not ring). */
  app.get('/api/alerts/feed', anyone, h(async (req, res) => {
    const [[m]] = await db.query('SELECT COALESCE(MAX(id),0) last FROM alerts');
    const [[em]] = await db.query('SELECT COALESCE(MAX(id),0) last FROM emergencies');
    if (req.query.since === undefined) return res.json({ last: m.last, lastEmergency: em.last, items: [] });
    const since = Math.max(0, parseInt(req.query.since, 10) || 0);
    const types = req.user.role === 'admin' ? "'sos','overspeed','call','gps_lost','device_offline','stoppage','invalid_gps','power_cut','tamper'" : "'overspeed','call'";
    let sql = 'SELECT a.id,a.type,a.who,a.bus_label bus,a.speed_kmh speed,a.detail FROM alerts a WHERE a.id>? AND a.type IN (' + types + ')', args = [since];
    if (req.user.role !== 'admin') { const own = await busIdForUser(db, req.user); if (!own) return res.json({ last: Math.max(m.last, since), items: [] }); sql += ' AND a.bus_id=?'; args.push(own); }
    if (req.user.role === 'student') {   /* parents: their bus's over-speed sound only while it is on a trip they can follow */
      const [[t]] = await db.query("SELECT id FROM trips WHERE bus_id=? AND status='active'", [args[1]]);
      if (!t) return res.json({ last: Math.max(m.last, since), items: [] });
      sql += " AND a.type='overspeed'";
    }
    const [r] = await db.query(sql + ' ORDER BY a.id LIMIT 20', args);
    res.json({ last: Math.max(m.last, since), lastEmergency: em.last, items: r.map(x => Object.assign(x, { type: x.type === 'overspeed' ? 'spd' : x.type, speed: x.speed == null ? null : +x.speed })) });
  }));
  /* recent alerts for the signed-in student's or driver's own bus (no coordinates) */
  app.get('/api/alerts/mine', anyone, h(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'student') return res.json([]);
    const own = await busIdForUser(db, req.user); if (!own) return res.json([]);
    const [r] = await db.query(`SELECT a.id,a.type,a.who,a.bus_label bus,a.speed_kmh speed,a.detail,a.status,${ms('a.created_at')} at FROM alerts a
      WHERE a.type IN ('sos','overspeed','call','gps_lost','device_offline','stoppage') AND a.bus_id=? ORDER BY a.id DESC LIMIT 30`, [own]);
    res.json(r.map(x => Object.assign(x, { type: x.type === 'overspeed' ? 'spd' : x.type, speed: x.speed == null ? null : +x.speed, at: +x.at })));
  }));

  /* ---- in-app notifications ---- */
  app.get('/api/notifications', anyone, h(async (req, res) => {
    const since = Math.max(0, parseInt(req.query.since, 10) || 0);
    const [rows] = await db.query('SELECT id,kind,title,body,ref_type refType,ref_id refId,push,created_at at,read_at readAt FROM user_notifications WHERE user_id=? AND id>? ORDER BY id DESC LIMIT 50', [req.user.id, since]);
    const [[c]] = await db.query('SELECT COUNT(*) n FROM user_notifications WHERE user_id=? AND read_at IS NULL', [req.user.id]);
    res.json({ unread: c.n, items: rows.map(x => Object.assign(x, { at: +x.at, readAt: x.readAt == null ? null : +x.readAt })) });
  }));
  app.post('/api/notifications/read', anyone, h(async (req, res) => {
    const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter(Number.isInteger).slice(0, 200) : null;
    if (ids && ids.length) await db.query('UPDATE user_notifications SET read_at=? WHERE user_id=? AND id IN (?) AND read_at IS NULL', [Date.now(), req.user.id, ids]);
    else await db.query('UPDATE user_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', [Date.now(), req.user.id]);
    res.json({ ok: 1 });
  }));

  /* ---- complaints ---- */
  app.post('/api/complaints', anyone, h(async (req, res) => {
    if (!str(req.body.text, 1000)) return res.status(400).json({});
    await db.query('INSERT INTO complaints (user_id,who,bus_label,text) VALUES (?,?,?,?)', [req.user.id, req.user.name, str(req.body.bus, 40), str(req.body.text, 1000)]); res.json({ ok: 1 });
  }));
  const EDIT_SECS = 600;
  app.get('/api/complaints/mine', anyone, h(async (req, res) => {
    const [r] = await db.query(`SELECT id,bus_label bus,text,${ms('created_at')} at,(TIMESTAMPDIFF(SECOND,created_at,NOW())<=? AND resolved=0) can,(SELECT text FROM complaint_replies WHERE complaint_id=complaints.id ORDER BY id DESC LIMIT 1) reply,(SELECT UNIX_TIMESTAMP(complaint_replies.created_at)*1000 FROM complaint_replies WHERE complaint_id=complaints.id ORDER BY id DESC LIMIT 1) replyAt FROM complaints WHERE user_id=? ORDER BY id DESC LIMIT 10`, [EDIT_SECS, req.user.id]);
    res.json(r.map(x => Object.assign(x, { can: !!x.can })));
  }));
  app.patch('/api/complaints/:id', anyone, h(async (req, res) => {
    const text = str(req.body.text, 1000); if (!text) return res.status(400).json({});
    const [r] = await db.query('UPDATE complaints SET text=?, bus_label=COALESCE(NULLIF(?,\'\'),bus_label) WHERE id=? AND user_id=? AND resolved=0 AND TIMESTAMPDIFF(SECOND,created_at,NOW())<=?',
      [text, str(req.body.bus, 40), +req.params.id, req.user.id, EDIT_SECS]);
    if (!r.affectedRows) return res.status(403).json({ expired: 1 });
    res.json({ ok: 1 });
  }));
  app.get('/api/complaints', admin, h(async (req, res) => {
    const [r] = await db.query(`SELECT c.id,c.who,c.bus_label bus,c.text,${ms('c.created_at')} at,c.user_id,u.username,u.role,u.phone,u.email FROM complaints c LEFT JOIN users u ON u.id=c.user_id WHERE c.resolved=0 ORDER BY c.id DESC LIMIT 100`); res.json(r);
  }));
  app.delete('/api/complaints/:id', admin, h(async (req, res) => { await db.query('UPDATE complaints SET resolved=1 WHERE id=?', [req.params.id]); res.json({ ok: 1 }); }));
  app.post('/api/complaints/:id/reply', admin, h(async (req, res) => {
    const text = str(req.body.text, 500);
    if (!text) return res.status(400).json({ error: 'empty' });
    const [rows] = await db.query('SELECT c.id,c.user_id,u.phone,u.email FROM complaints c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=?', [req.params.id]);
    const c = rows[0];
    if (!c) return res.status(404).json({ error: 'not found' });
    await db.query('INSERT INTO complaint_replies (complaint_id,admin_id,text) VALUES (?,?,?)', [c.id, req.user.id, text]);
    const sent = await notifier.replyToComplaint(c, text);
    if (c.user_id) notifier.notifyUsers([c.user_id], { kind: 'complaint_reply', title: 'Reply to your complaint', body: text, refType: 'complaint', refId: c.id }, { push: false }).catch(() => {});
    if (req.body.resolve) await db.query('UPDATE complaints SET resolved=1 WHERE id=?', [c.id]);
    res.json({ ok: 1, sent });
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

  /* ---- the website itself, for local use and single-host deployments. Only the public pages and folders are served. ---- */
  if (serveSite) {
    const SITE = path.join(__dirname, '..');
    const PUBLIC = /^\/(?:$|[a-z0-9-]+\.html$|(?:css|js|assets)\/[\w ./-]+$|favicon\.ico$)/i;
    app.use((req, res, next) => (req.method === 'GET' || req.method === 'HEAD') && PUBLIC.test(req.path) && !req.path.includes('..') ? next() : res.status(404).end());
    app.use(express.static(SITE, { dotfiles: 'deny', index: 'index.html', maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  }

  return { app, db, store, notifier, trackStops, invalidate };
}

module.exports = { createApp, jwtSecret, FLEET };