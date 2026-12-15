/* SafeRide server: serves the website and connects it to MySQL.  Start with:  npm start  */
require('dotenv').config();
const express = require('express'), mysql = require('mysql2/promise'), bcrypt = require('bcryptjs'),
  jwt = require('jsonwebtoken'), crypto = require('crypto'), path = require('path'),
  fs = require('fs'), cors = require('cors');
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) { console.error('Set JWT_SECRET (16+ characters) in server/.env'); process.exit(1); }
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'saferide',
  port: 4000,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: {
    ca: fs.readFileSync(
      path.join(__dirname, 'certs', 'isrgrootx1.pem'),
      'utf8'
    ),
    rejectUnauthorized: true
  }
});

const nodemailer = require('nodemailer');
let webpush; try { webpush = require('./webpush'); } catch (e) { webpush = { publicKey: '', send: async () => ({}) }; console.log('webpush.js not found: closed-site phone notifications are off (SMS and everything else still work).'); }
db.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, endpoint VARCHAR(500) NOT NULL, p256dh VARCHAR(200) NOT NULL, auth VARCHAR(100) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_endpoint (endpoint(255)), INDEX (user_id))`).catch(e => console.error('push table', e.message));
/* phone notification (with sound) for every alert, to the same people who get the SMS; works while the site is closed */
async function pushTo(userId, data) {
  const [subs] = await db.query('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?', [userId]).catch(() => [[]]);
  for (const s of subs) {
    try { const r = await webpush.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data); if (r.gone) await db.query('DELETE FROM push_subscriptions WHERE id=?', [s.id]); }
    catch (e) { console.error('push', e.message); }
  }
}
const mailer = process.env.SMTP_HOST && process.env.SMTP_USER ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 465),
  secure: +(process.env.SMTP_PORT || 465) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
const twilioOn = !!(process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM);
/* send one message through Twilio (SMS, or WhatsApp when the numbers start with "whatsapp:") */
/* place an automated phone call that speaks the alert, so the office phone rings (Twilio only) */
async function twilioCall(to, spoken) {
  const say = String(spoken).replace(/[<>&"']/g, ' ');
  /* the siren file is played first (your own sound: replace assets/alert-siren.wav, or set ALERT_SOUND_URL); Twilio must be able to reach it, so SITE_URL must be your public https address */
  const site = (process.env.SITE_URL || '').replace(/\/+$/, ''), url = process.env.ALERT_SOUND_URL || (/^https:/.test(site) ? site + '/assets/alert-siren.wav' : '');
  const twiml = '<Response>' + (url ? '<Play loop="3">' + url + '</Play>' : '') + '<Say voice="alice" loop="2">' + say + '</Say></Response>';
  const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + process.env.TWILIO_SID + '/Calls.json', { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(process.env.TWILIO_SID + ':' + process.env.TWILIO_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ From: process.env.TWILIO_FROM, To: to, Twiml: twiml }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Twilio call ' + r.status);
}
async function twilio(from, to, body) {
  const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + process.env.TWILIO_SID + '/Messages.json', { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(process.env.TWILIO_SID + ':' + process.env.TWILIO_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ From: from, To: to, Body: body }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Twilio ' + r.status);
}
/* SMS from your own SIM: the "SMS Gateway for Android" app on a phone with a SIM. Cloud mode needs no same-Wi-Fi; local mode uses the phone's address. */
const gatewayOn = !!(process.env.SMS_GATEWAY_USER && process.env.SMS_GATEWAY_PASS);
async function gatewaySms(to, body) {
  const base = (process.env.SMS_GATEWAY_URL || 'https://api.sms-gate.app').replace(/\/+$/, '');
  const r = await fetch(base + '/3rdparty/v1/messages', { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(process.env.SMS_GATEWAY_USER + ':' + process.env.SMS_GATEWAY_PASS).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ phoneNumbers: [to], textMessage: { text: body } }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('SMS gateway ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 150));
}
const smsOn = gatewayOn || twilioOn;
const sendSms = (to, body) => gatewayOn ? gatewaySms(to, body) : twilio(process.env.TWILIO_FROM, to, body);
/* SOS / over-speed: text the admins and the students on that bus, and log each attempt */
async function notifyAlert(alertId, type, b) {
  const site = process.env.SITE_URL || '';
  const map = b.lat != null && b.lng != null ? ' Map: https://maps.google.com/?q=' + (+b.lat) + ',' + (+b.lng) : '';
  const msg = type === 'call'
    ? 'SafeRide: ' + (str(b.who, 60) || 'A driver') + (b.bus ? ' on ' + str(b.bus, 40) : '') + ' asks the transport office to call back.' + map
    : type === 'sos'
    ? 'SafeRide SOS: ' + (str(b.who, 60) || 'A passenger') + (b.bus ? ' on ' + str(b.bus, 40) : '') + ' needs help.' + map
    : 'SafeRide: ' + (b.bus ? str(b.bus, 40) + ' is' : 'A bus is') + ' over-speeding' + (b.speed != null ? ' at ' + Math.round(+b.speed) + ' km/h' : '') + '.' + map;
  const [admins] = await db.query("SELECT id,phone FROM users WHERE role='admin' AND status='approved' AND phone<>''");
  const [mates] = b.bus ? await db.query(`SELECT DISTINCT u.id,u.phone FROM students s JOIN users u ON u.id=s.user_id JOIN buses bu ON bu.id=s.bus_id
    WHERE u.status='approved' AND u.phone<>'' AND bu.bus_number=?`, [str(b.bus, 40)]) : [[]];
  console.log('SMS alert', type, '- admins:', admins.length, 'bus students:', mates.length);
  /* phone notification with sound, sent even if SMS is not set up */
  const title = type === 'sos' ? 'SafeRide SOS' : type === 'call' ? 'SafeRide call request' : 'SafeRide over-speed';
  const pseen = new Set();
  for (const u of [...admins, ...mates]) { if (pseen.has(u.id)) continue; pseen.add(u.id); pushTo(u.id, { title, body: msg.replace(/ Map: .*/, ''), url: '/', type }).catch(() => {}); }
  if (!smsOn) { console.log('SMS skipped: SMS_GATEWAY_USER / SMS_GATEWAY_PASS are not set in .env'); return; }
  const seen = new Set();
  for (const u of [...admins, ...mates]) {
    if (seen.has(u.phone)) continue; seen.add(u.phone);
    let st = 'sent', err = null;
    try { await sendSms(u.phone, msg); } catch (e) { st = 'failed'; err = String(e.message || e).slice(0, 250); }
    console.log('SMS to', u.phone, st, err || '');
    await db.query("INSERT INTO notifications (user_id,alert_id,channel,sent_to,kind,message,status,error_text,sent_at) VALUES (?,?,'sms',?,?,?,?,?,?)",
      [u.id, alertId, u.phone, type === 'sos' ? 'sos' : type === 'call' ? 'call' : 'overspeed', msg.slice(0, 1000), st, err, st === 'sent' ? new Date() : null]).catch(() => {});
  }
  /* a call request also rings the office phones with a spoken alert (needs Twilio) */
  if (type === 'call' && twilioOn) {
    const spoken = 'SafeRide call request from ' + (str(b.who, 60) || 'a driver') + (b.bus ? ' on ' + str(b.bus, 40) : '') + '. Please call the driver back.';
    for (const u of admins) {
      try { await twilioCall(u.phone, spoken); } catch (e) { console.error('call alert', e.message); }
    }
  }
  /* the phones that were texted also RING with a spoken alert, so there is a loud sound with no app or setup needed (needs Twilio).
     ALERT_CALL_TYPES in .env chooses which alerts ring: default "sos"; use "sos,spd" to ring for over-speed too (admins only); "none" turns ringing off. */
  const ring = (process.env.ALERT_CALL_TYPES || 'sos').split(',').map(x => x.trim());
  if (twilioOn && type !== 'call' && (ring.includes(type === 'overspeed' ? 'spd' : type))) {
    const spoken = type === 'sos'
      ? 'SafeRide S O S. ' + (str(b.who, 60) || 'A passenger') + (b.bus ? ' on ' + str(b.bus, 40) : '') + ' needs help. Please check your messages.'
      : 'SafeRide alert. ' + (b.bus ? str(b.bus, 40) : 'A bus') + ' is over speeding.';
    const rung = new Set();
    for (const u of (type === 'sos' ? [...admins, ...mates] : admins)) {
      if (rung.has(u.phone)) continue; rung.add(u.phone);
      try { await twilioCall(u.phone, spoken); } catch (e) { console.error('alert call', u.phone, e.message); }
    }
  }
}
/* send the new login to the person's registered phone and email, and write each attempt to the notifications log (never the password) */
async function sendLogin(userId, q, username, password) {
  const site = process.env.SITE_URL || 'http://localhost:' + (process.env.PORT || 3000);
  const msg = 'SafeRide: your request is approved.\nUsername: ' + username + '\nPassword: ' + password + '\nSign in at ' + site;
  const jobs = [
    ['email', q.email, mailer && (() => mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: q.email, subject: 'Your SafeRide login', text: msg }))],
    ['sms', q.phone, smsOn && (() => sendSms(q.phone, msg))],
    ['whatsapp', q.phone, twilioOn && process.env.TWILIO_WHATSAPP_FROM && (() => twilio(process.env.TWILIO_WHATSAPP_FROM, 'whatsapp:' + q.phone, msg))]];
  const sent = {};
  await Promise.all(jobs.map(async ([ch, to, fn]) => {
    if (!fn) { sent[ch] = 'not set up'; return; }
    let st = 'sent', err = null;
    try { await fn(); } catch (e) { st = 'failed'; err = String(e.message || e).slice(0, 250); }
    sent[ch] = st;
    await db.query("INSERT INTO notifications (user_id,channel,sent_to,kind,message,status,error_text,sent_at) VALUES (?,?,?,'login','Login details sent (password not stored)',?,?,?)",
      [userId, ch, to, st, err, st === 'sent' ? new Date() : null]).catch(() => {});
  }));
  return sent;
}
const app = express();

// Allow requests from the SafeRide Vercel website
app.use(cors({
  origin: 'https://saferid.vercel.app',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '300kb' }));
const h = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'server' }); });
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const ms = col => 'UNIX_TIMESTAMP(' + col + ')*1000';

/* ---- sign in checks ---- */
async function getUser(req) {
  try {
    const id = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET).id;
    const [[u]] = await db.query('SELECT id,role,status,name FROM users WHERE id=?', [id]);
    return u && u.status === 'approved' ? u : null;
  } catch (e) { return null; }
}
const auth = roles => async (req, res, next) => {
  const u = await getUser(req);
  if (!u) return res.status(401).json({});
  if (roles && !roles.includes(u.role)) return res.status(403).json({});
  req.user = u; next();
};
const admin = auth(['admin']);
const anyone = auth();

/* a user in the shape the website expects */
const USER_SQL = `SELECT u.id uid,u.username,u.name,u.father_name father,u.cnic,u.phone,u.email,u.role,u.photo,(u.status='approved') approved,
  s.dept,s.roll_no roll,s.stop_no stop,COALESCE(sr.code,br.code,'') busId
  FROM users u LEFT JOIN students s ON s.user_id=u.id LEFT JOIN routes sr ON sr.id=s.route_id
  LEFT JOIN buses b ON b.driver_id=u.id LEFT JOIN routes br ON br.id=b.route_id`;
const shape = u => Object.assign({}, u, { approved: !!u.approved, dept: u.dept || '', roll: u.roll || '', stop: u.stop == null ? null : u.stop });

app.get('/api/health', (q, r) => r.json({ ok: 1 }));

app.post('/api/login', h(async (req, res) => {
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

/* ---- sign up requests ---- */
/* Reads the width and height from a JPEG file, so the server can check the photo is passport-shaped. */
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
  const b = req.body, role = ['student', 'driver'].includes(b.role) ? b.role : null;
  if (!role || !str(b.name, 100) || !/^\d{13}$/.test(str(b.cnic, 13)) || !/^\+923\d{9}$/.test(str(b.phone, 15)) || !/^\S+@\S+\.\S+$/.test(str(b.email, 120)))
    return res.status(400).json({ error: 'invalid' });
  if (role === 'student') {
    const rollNo = str(b.roll, 30).toUpperCase();
    if (!/^\d{2}-[A-Z]-\d{2}$/.test(rollNo)) return res.status(400).json({ error: 'roll_format' });
    const [[rUsed]] = await db.query("SELECT (SELECT COUNT(*) FROM students WHERE roll_no=?) + (SELECT COUNT(*) FROM requests WHERE roll_no=? AND status<>'declined') n", [rollNo, rollNo]);
    if (rUsed.n > 0) return res.status(409).json({ error: 'roll_used' });
    b.roll = rollNo;
  }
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
  await db.query('INSERT INTO requests (name,father_name,cnic,phone,email,role,dept,roll_no,staff_id,trade,scale,photo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [str(b.name, 100), str(b.father, 100), b.cnic, b.phone, str(b.email, 120), role, str(b.dept, 80) || null, str(b.roll, 30) || null, str(b.sid, 30) || null, str(b.trade, 60) || null, str(b.scale, 20) || null, photo]);
  res.json({ ok: 1 });
}));
app.get('/api/requests', admin, h(async (req, res) => {
  const [r] = await db.query(`SELECT id,name,father_name father,cnic,phone,email,role,dept,roll_no roll,staff_id sid,trade,scale,photo,status,username,${ms('created_at')} createdAt FROM requests ORDER BY id DESC LIMIT 200`);
  res.json(r);
}));
const pw = () => { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; let o = ''; for (let i = 0; i < 10; i++) o += A[crypto.randomInt(A.length)]; return o; };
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
        if (q.role === 'student') await con.query('INSERT INTO students (user_id,dept,roll_no) VALUES (?,?,?)', [r.insertId, q.dept || '-', q.roll_no || String(r.insertId)]);
        await con.query("UPDATE requests SET status='approved',username=?,reviewed_at=NOW() WHERE id=?", [un, q.id]);
        await con.commit();
        result = { un, id: r.insertId }; break;
      } catch (e) { await con.rollback(); if (e.code !== 'ER_DUP_ENTRY' || /cnic|roll_no/.test(e.message)) throw e; }
    }
    if (!result) return res.status(500).json({ error: 'no unique username' });
  } finally { con.release(); }
  /* the password is shown once to the admin and is never stored in plain text */
  res.json({ username: result.un, password, sent: await sendLogin(result.id, q, result.un, password) });
}));
app.post('/api/requests/:id/decline', admin, h(async (req, res) => { await db.query("UPDATE requests SET status='declined',reviewed_at=NOW() WHERE id=? AND status<>'approved'", [req.params.id]); res.json({ ok: 1 }); }));

/* ---- accounts ---- */
app.get('/api/users', admin, h(async (req, res) => { const [r] = await db.query(USER_SQL + ' ORDER BY u.id DESC'); res.json(r.map(shape)); }));
app.patch('/api/users/:id', admin, h(async (req, res) => {
  const id = +req.params.id, b = req.body, [[u]] = await db.query('SELECT role FROM users WHERE id=?', [id]);
  if (!u) return res.status(404).json({});
  if (['approved', 'suspended'].includes(b.status)) await db.query('UPDATE users SET status=? WHERE id=?', [b.status, id]);
  if ('busId' in b) {
    const code = str(b.busId, 10) || null;
    if (u.role === 'driver') {
      await db.query('UPDATE buses SET driver_id=NULL WHERE driver_id=?', [id]);
      if (code) await db.query('UPDATE buses b JOIN routes r ON r.id=b.route_id SET b.driver_id=? WHERE r.code=?', [id, code]);
    } else if (u.role === 'student')
      await db.query('UPDATE students SET route_id=(SELECT id FROM routes WHERE code=?),bus_id=(SELECT b.id FROM buses b JOIN routes r ON r.id=b.route_id WHERE r.code=? LIMIT 1),stop_no=NULL WHERE user_id=?', [code, code, id]);
  }
  if ('stop' in b && u.role === 'student') await db.query('UPDATE students SET stop_no=? WHERE user_id=?', [b.stop == null ? null : +b.stop, id]);
  res.json({ ok: 1 });
}));

/* ---- live bus positions + record (GPS history) ---- */
const lastLog = {};
/* ETA per stop: straight-line distance from the bus to each stop with coordinates, at the bus's speed (at least 20 km/h). Saved in eta_estimates. */
function hav(a, b, c, d) { const R = 6371, t = Math.PI / 180, dLat = (c - a) * t, dLng = (d - b) * t;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
async function updateEta(busId, lat, lng, sp) {
  const [stops] = await db.query('SELECT s.id, s.lat, s.lng FROM route_stops s JOIN buses b ON b.route_id=s.route_id WHERE b.id=? AND s.lat IS NOT NULL AND s.lng IS NOT NULL', [busId]);
  const v = Math.max(sp, 20);
  for (const st of stops) {
    const km = hav(lat, lng, +st.lat, +st.lng), eta = Math.round(km / v * 60);
    await db.query('INSERT INTO eta_estimates (bus_id,stop_id,distance_km,avg_speed_kmh,eta_minutes) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE distance_km=VALUES(distance_km),avg_speed_kmh=VALUES(avg_speed_kmh),eta_minutes=VALUES(eta_minutes),calculated_at=CURRENT_TIMESTAMP',
      [busId, st.id, km.toFixed(2), v.toFixed(1), eta]);
  }
}
app.post('/api/location', auth(['driver']), h(async (req, res) => {
  const [[bus]] = await db.query('SELECT id FROM buses WHERE driver_id=?', [req.user.id]);
  if (!bus) return res.status(403).json({ error: 'no bus assigned' });
  const b = req.body, now = Date.now();
  if (b.on === false) { await db.query('UPDATE buses SET on_trip=0,speed_kmh=0,last_seen=? WHERE id=?', [now, bus.id]); return res.json({ ok: 1 }); }
  const lat = +b.lat, lng = +b.lng, sp = Math.max(0, Math.min(200, +b.speed || 0));
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) return res.status(400).json({});
  await db.query('UPDATE buses SET lat=?,lng=?,speed_kmh=?,heading=?,on_trip=1,last_seen=?,driver_name=? WHERE id=?', [lat, lng, sp, Math.round(+b.heading || 0) % 360, now, req.user.name, bus.id]);
  if (now - (lastLog[bus.id] || 0) >= 30000) { lastLog[bus.id] = now; await db.query('INSERT INTO gps_locations (bus_id,lat,lng,speed_kmh,heading) VALUES (?,?,?,?,?)', [bus.id, lat, lng, sp, Math.round(+b.heading || 0) % 360]); try { await updateEta(bus.id, lat, lng, sp); } catch (e) { console.error('eta', e.message); } }
  res.json({ ok: 1 });
}));
/* ---- student route and stop choice: saved in student_route_changes and on the student's row ---- */
app.post('/api/student/route', auth(['student']), h(async (req, res) => {
  const [[rt]] = await db.query('SELECT id FROM routes WHERE code=?', [String(req.body.route || '')]);
  if (!rt) return res.status(400).json({ error: 'unknown route' });
  const [[st]] = await db.query('SELECT id, route_id FROM students WHERE user_id=?', [req.user.id]);
  if (!st) return res.status(403).json({ error: 'not a student' });
  const [[bus]] = await db.query('SELECT id FROM buses WHERE route_id=? LIMIT 1', [rt.id]);
  let stopId = null;
  if (req.body.stop != null && +req.body.stop >= 0) {
    const [[sp]] = await db.query('SELECT id FROM route_stops WHERE route_id=? AND stop_order=?', [rt.id, +req.body.stop + 1]);
    stopId = sp ? sp.id : null;
  }
  await db.query('INSERT INTO student_route_changes (student_id,old_route_id,new_route_id,new_stop_id) VALUES (?,?,?,?)', [st.id, st.route_id, rt.id, stopId]);
  await db.query('UPDATE students SET route_id=?, bus_id=?, stop_id=? WHERE id=?', [rt.id, bus ? bus.id : null, stopId, st.id]);
  res.json({ ok: 1 });
}));
/* ---- fleet: every bus with its driver, conductor, colour and assigned stops (shown on admin, student and driver pages) ---- */
app.get('/api/fleet', anyone, h(async (req, res) => {
  const [b] = await db.query(`SELECT b.id,b.bus_number number,b.colour,r.id rid,r.code route,r.start_pt startPt,r.end_pt endPt,
    b.driver_name driver,b.driver_phone driverPhone,b.conductor_name conductor,b.conductor_phone conductorPhone,b.availability
    FROM buses b JOIN routes r ON r.id=b.route_id ORDER BY b.id`);
  const [st] = await db.query('SELECT route_id,stop_name FROM route_stops ORDER BY route_id,stop_order');
  res.json(b.map(x => ({ number: x.number, colour: x.colour || '', route: x.route, startPt: x.startPt || '', endPt: x.endPt || '',
    driver: x.driver || '', driverPhone: x.driverPhone || '', conductor: x.conductor || '', conductorPhone: x.conductorPhone || '', available: x.availability !== 'unavailable',
    stops: st.filter(s => s.route_id === x.rid).map(s => s.stop_name) })));
}));
app.get('/api/live', anyone, h(async (req, res) => {
  const [r] = await db.query('SELECT r.code,b.lat,b.lng,b.speed_kmh speed,b.heading,b.last_seen at,b.on_trip on_,b.driver_name driver FROM buses b JOIN routes r ON r.id=b.route_id WHERE b.lat IS NOT NULL');
  const m = {}; r.forEach(x => { m[x.code] = { lat: +x.lat, lng: +x.lng, speed: +x.speed, heading: x.heading, at: +x.at, on: !!x.on_, driver: x.driver }; }); res.json(m);
}));
app.get('/api/buslog', admin, h(async (req, res) => {
  const [r] = await db.query(`SELECT g.id,r.code bus,g.lat,g.lng,g.speed_kmh speed,b.driver_name driver,${ms('g.recorded_at')} at FROM gps_locations g JOIN buses b ON b.id=g.bus_id JOIN routes r ON r.id=b.route_id ORDER BY g.id DESC LIMIT 100`);
  res.json(r.map(x => Object.assign(x, { lat: +x.lat, lng: +x.lng, speed: +x.speed })));
}));
app.delete('/api/buslog', admin, h(async (req, res) => { await db.query('DELETE FROM gps_locations'); res.json({ ok: 1 }); }));

/* ---- alerts and complaints ---- */
app.post('/api/alerts', h(async (req, res) => {
  const b = req.body, type = { sos: 'sos', spd: 'overspeed', reset: 'reset', call: 'call' }[b.type];
  if (!type) return res.status(400).json({});
  let uid = null;
  if (type !== 'reset') {   /* SOS and over-speed need a signed-in person; a password reset request does not */
    const u = await getUser(req); if (!u) return res.status(401).json({}); uid = u.id;
  }
  const [ins] = await db.query('INSERT INTO alerts (type,user_id,who,bus_label,phone,lat,lng,speed_kmh) VALUES (?,?,?,?,?,?,?,?)',
    [type, uid, str(b.who, 100), str(b.bus, 40), str(b.phone, 15) || null, b.lat == null ? null : +b.lat, b.lng == null ? null : +b.lng, b.speed == null ? null : +b.speed]);
  res.json({ ok: 1 });
  if (type !== 'reset') notifyAlert(ins.insertId, type, Object.assign({}, b, { uid })).catch(e => console.error('alert sms', e.message));
}));
app.get('/api/alerts', admin, h(async (req, res) => {
  const [r] = await db.query(`SELECT id,type,who,bus_label bus,phone,lat,lng,speed_kmh speed,${ms('created_at')} at FROM alerts ORDER BY id DESC LIMIT 100`);
  res.json(r.map(x => Object.assign(x, { type: x.type === 'overspeed' ? 'spd' : x.type })));
}));
/* the number people should save as "SafeRide Alert" (set ALERT_SENDER_NUMBER in .env to the SIM number of the SMS gateway phone) */
app.get('/api/alert-number', (q, r) => r.json({ number: process.env.ALERT_SENDER_NUMBER || '' }));
app.get('/api/push/key', (q, r) => r.json({ key: webpush.publicKey }));
app.post('/api/push/subscribe', anyone, h(async (req, res) => {
  const s = req.body || {}, k = s.keys || {};
  if (!s.endpoint || !k.p256dh || !k.auth || String(s.endpoint).length > 500) return res.status(400).json({});
  await db.query('INSERT INTO push_subscriptions (user_id,endpoint,p256dh,auth) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),p256dh=VALUES(p256dh),auth=VALUES(auth)', [req.user.id, s.endpoint, k.p256dh, k.auth]);
  res.json({ ok: 1 });
}));
/* alerts for the signed-in person's own phone: admin sees all, a student or driver sees their own bus. Used by js/alertsound.js to play the siren.
   Without ?since it only returns the newest id, so old alerts do not ring when a page opens. */
app.get('/api/alerts/feed', anyone, h(async (req, res) => {
  const [[m]] = await db.query("SELECT COALESCE(MAX(id),0) last FROM alerts");
  if (req.query.since === undefined) return res.json({ last: m.last, items: [] });
  const since = Math.max(0, parseInt(req.query.since, 10) || 0);
  let sql = "SELECT a.id,a.type,a.who,a.bus_label bus,a.speed_kmh speed FROM alerts a WHERE a.id>? AND a.type IN ('sos','overspeed','call')", args = [since];
  if (req.user.role === 'student') { sql += " AND a.bus_label IN (SELECT bu.bus_number FROM students s JOIN buses bu ON bu.id=s.bus_id WHERE s.user_id=?)"; args.push(req.user.id); }
  else if (req.user.role === 'driver') { sql += " AND a.bus_label IN (SELECT bus_number FROM buses WHERE driver_id=?)"; args.push(req.user.id); }
  const [r] = await db.query(sql + ' ORDER BY a.id LIMIT 20', args);
  res.json({ last: Math.max(m.last, since), items: r.map(x => Object.assign(x, { type: x.type === 'overspeed' ? 'spd' : x.type, speed: x.speed == null ? null : +x.speed })) });
}));
app.delete('/api/alerts', admin, h(async (req, res) => { await db.query('DELETE FROM alerts'); res.json({ ok: 1 }); }));
app.post('/api/complaints', anyone, h(async (req, res) => {
  if (!str(req.body.text, 1000)) return res.status(400).json({});
  await db.query('INSERT INTO complaints (user_id,who,bus_label,text) VALUES (?,?,?,?)', [req.user.id, req.user.name, str(req.body.bus, 40), str(req.body.text, 1000)]); res.json({ ok: 1 });
}));
/* a person's own complaints; "can" is true only for the first 10 minutes after sending */
const EDIT_SECS = 600;
app.get('/api/complaints/mine', anyone, h(async (req, res) => {
  const [r] = await db.query(`SELECT id,bus_label bus,text,${ms('created_at')} at,(TIMESTAMPDIFF(SECOND,created_at,NOW())<=? AND resolved=0) can,(SELECT text FROM complaint_replies WHERE complaint_id=complaints.id ORDER BY id DESC LIMIT 1) reply,(SELECT UNIX_TIMESTAMP(complaint_replies.created_at)*1000 FROM complaint_replies WHERE complaint_id=complaints.id ORDER BY id DESC LIMIT 1) replyAt FROM complaints WHERE user_id=? ORDER BY id DESC LIMIT 10`, [EDIT_SECS, req.user.id]);
  res.json(r.map(x => Object.assign(x, { can: !!x.can })));
}));
/* edit: owner only, and only inside the 10 minute window (checked here, not in the browser) */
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
/* the office replies to a complaint: saves the reply, texts and emails the sender, and can mark it resolved */
db.query("CREATE TABLE IF NOT EXISTS complaint_replies (id INT AUTO_INCREMENT PRIMARY KEY, complaint_id INT NOT NULL, admin_id INT, text VARCHAR(500) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE)").catch(e => console.error('complaint_replies table', e.message));
app.post('/api/complaints/:id/reply', admin, h(async (req, res) => {
  const text = str(req.body.text, 500);
  if (!text) return res.status(400).json({ error: 'empty' });
  const [rows] = await db.query('SELECT c.id,u.phone,u.email FROM complaints c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=?', [req.params.id]);
  const c = rows[0];
  if (!c) return res.status(404).json({ error: 'not found' });
  await db.query('INSERT INTO complaint_replies (complaint_id,admin_id,text) VALUES (?,?,?)', [c.id, req.user.id, text]);
  const msg = 'SafeRide, about your complaint: ' + text;
  const sent = { sms: false, email: false };
  if (smsOn && c.phone) { try { await sendSms(c.phone, msg); sent.sms = true; } catch (e) { console.error('reply sms', e.message); } }
  if (mailer && c.email) { try { await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: c.email, subject: 'SafeRide: your complaint', text: msg }); sent.email = true; } catch (e) { console.error('reply email', e.message); } }
  if (req.body.resolve) await db.query('UPDATE complaints SET resolved=1 WHERE id=?', [c.id]);
  res.json({ ok: 1, sent });
}));

/* ---- the website itself (never serve the server folder: it holds .env) ---- */

/* ---- SafeRide backend deployment ---- */
app.use('/server', (q, r) => r.status(404).end());

// Serve the website locally only.
// The frontend is already hosted separately on Vercel.
if (require.main === module) {
  app.use(express.static(path.join(__dirname, '..')));

  app.listen(process.env.PORT || 3000, () => {
    console.log('SafeRide running at http://localhost:' + (process.env.PORT || 3000));
  });
}

// Export Express app for Vercel
module.exports = app;