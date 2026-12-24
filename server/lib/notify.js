/* Notifications, shared by the API (server.js / Vercel function) and the worker (monitor).
 *  - in-app notifications: stored in user_notifications, shown in the dashboards (always works);
 *  - web push to phones/browsers (only when VAPID keys are configured and the person allowed notifications);
 *  - SMS (SMS gateway app or Twilio), Twilio voice calls and e-mail, each only when configured.
 * Every function reports what really happened; nothing is reported as delivered when its channel is not set up. */
'use strict';
const nodemailer = require('nodemailer');

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const GPS_ALERT_TITLES = { gps_lost: 'SafeRide: GPS lost', device_offline: 'SafeRide: tracker offline', stoppage: 'SafeRide: unexpected stop',
  invalid_gps: 'SafeRide: invalid GPS data', power_cut: 'SafeRide: tracker power cut', tamper: 'SafeRide: tracker tamper alarm' };
const INCIDENTS = { accident: 'Road accident', security: 'Hijacking / security threat', flat_tyre: 'Flat tyre', breakdown: 'Mechanical breakdown',
  medical: 'Medical emergency', other: 'Other emergency' };

function createNotifier({ db, webpush, env = process.env, logger = console }) {
  const mailer = env.SMTP_HOST && env.SMTP_USER ? nodemailer.createTransport({ host: env.SMTP_HOST, port: +(env.SMTP_PORT || 465),
    secure: +(env.SMTP_PORT || 465) === 465, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }) : null;
  const twilioOn = !!(env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM);
  const gatewayOn = !!(env.SMS_GATEWAY_USER && env.SMS_GATEWAY_PASS);
  const smsOn = gatewayOn || twilioOn;
  const twAuth = () => 'Basic ' + Buffer.from(env.TWILIO_SID + ':' + env.TWILIO_TOKEN).toString('base64');

  /* place an automated phone call that speaks the alert (Twilio only) */
  async function twilioCall(to, spoken) {
    const say = String(spoken).replace(/[<>&"']/g, ' ');
    const site = (env.SITE_URL || '').replace(/\/+$/, ''), url = env.ALERT_SOUND_URL || (/^https:/.test(site) ? site + '/assets/alert-siren.wav' : '');
    const twiml = '<Response>' + (url ? '<Play loop="3">' + url + '</Play>' : '') + '<Say voice="alice" loop="2">' + say + '</Say></Response>';
    const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + env.TWILIO_SID + '/Calls.json', { method: 'POST',
      headers: { Authorization: twAuth(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: env.TWILIO_FROM, To: to, Twiml: twiml }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('Twilio call ' + r.status);
  }
  async function twilio(from, to, body) {
    const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + env.TWILIO_SID + '/Messages.json', { method: 'POST',
      headers: { Authorization: twAuth(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: from, To: to, Body: body }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('Twilio ' + r.status);
  }
  /* SMS from your own SIM: the "SMS Gateway for Android" app */
  async function gatewaySms(to, body) {
    const base = (env.SMS_GATEWAY_URL || 'https://api.sms-gate.app').replace(/\/+$/, '');
    const r = await fetch(base + '/3rdparty/v1/messages', { method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(env.SMS_GATEWAY_USER + ':' + env.SMS_GATEWAY_PASS).toString('base64'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumbers: [to], textMessage: { text: body } }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('SMS gateway ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 150));
  }
  const sendSms = (to, body) => gatewayOn ? gatewaySms(to, body) : twilio(env.TWILIO_FROM, to, body);
  async function logSms(userId, alertId, to, kind, msg, fn) {
    let st = 'sent', err = null;
    try { await fn(); } catch (e) { st = 'failed'; err = String(e.message || e).slice(0, 250); }
    await db.query("INSERT INTO notifications (user_id,alert_id,channel,sent_to,kind,message,status,error_text,sent_at) VALUES (?,?,'sms',?,?,?,?,?,?)",
      [userId, alertId, to, kind, String(msg).slice(0, 1000), st, err, st === 'sent' ? new Date() : null]).catch(() => {});
    return st;
  }

  /* ---------- web push ---------- */
  async function pushTo(userId, data) {
    if (!webpush.configured) return 'not_configured';
    const [subs] = await db.query('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?', [userId]).catch(() => [[]]);
    if (!subs.length) return 'no_subscription';
    let ok = 0, bad = 0;
    for (const s of subs) {
      try {
        const r = await webpush.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data);
        if (r.gone) { await db.query('DELETE FROM push_subscriptions WHERE id=?', [s.id]); bad++; } else ok++;
      } catch (e) { bad++; logger.error('push', e.message); }
    }
    return ok && bad ? 'partial' : ok ? 'sent' : 'failed';
  }

  /* ---------- in-app notifications (+ push) ---------- */
  async function adminIds() { const [r] = await db.query("SELECT id FROM users WHERE role='admin' AND status='approved'"); return r.map(x => x.id); }
  async function studentIdsOfBus(busId) {
    const [r] = await db.query("SELECT s.user_id id FROM students s JOIN users u ON u.id=s.user_id WHERE s.bus_id=? AND u.status='approved'", [busId]);
    return r.map(x => x.id);
  }
  /* n = { kind, title, body, refType, refId, url }. Returns { users, push: { sent, failed, no_subscription, not_configured } } */
  async function notifyUsers(userIds, n, { push = true } = {}) {
    const ids = [...new Set(userIds.filter(Boolean))];
    const summary = { users: ids.length, push: { sent: 0, partial: 0, failed: 0, no_subscription: 0, not_configured: 0 } };
    if (!ids.length) return summary;
    const now = Date.now();
    await Promise.all(ids.map(async id => {
      const [ins] = await db.query('INSERT INTO user_notifications (user_id,kind,title,body,ref_type,ref_id,created_at) VALUES (?,?,?,?,?,?,?)',
        [id, str(n.kind, 30), str(n.title, 120), str(n.body, 500), n.refType || null, n.refId || null, now]);
      if (!push) return;
      const st = await pushTo(id, { title: n.title, body: n.body, url: n.url || '/', type: n.kind }).catch(() => 'failed');
      summary.push[st] = (summary.push[st] || 0) + 1;
      await db.query('UPDATE user_notifications SET push=? WHERE id=?', [st, ins.insertId]).catch(() => {});
    }));
    return summary;
  }

  /* ---------- alerts (existing behaviour, kept) ----------
     b = { who, bus, lat, lng, speed, detail }. Location links go to ADMINS ONLY: parents never receive coordinates here. */
  async function notifyAlert(alertId, type, b) {
    if (GPS_ALERT_TITLES[type]) {   /* device / GPS health alerts: phone notification to the admins only (no SMS cost) */
      const body = (b.bus ? str(b.bus, 40) + ': ' : '') + (str(b.detail, 160) || type.replace('_', ' '));
      for (const id of await adminIds()) pushTo(id, { title: GPS_ALERT_TITLES[type], body, url: '/admin.html', type }).catch(() => {});
      return;
    }
    const map = b.lat != null && b.lng != null ? ' Map: https://maps.google.com/?q=' + (+b.lat) + ',' + (+b.lng) : '';
    const base = type === 'call'
      ? 'SafeRide: ' + (str(b.who, 60) || 'A driver') + (b.bus ? ' on ' + str(b.bus, 40) : '') + ' asks the transport office to call back.'
      : 'SafeRide: ' + (b.bus ? str(b.bus, 40) + ' is' : 'A bus is') + ' over-speeding' + (b.speed != null ? ' at ' + Math.round(+b.speed) + ' km/h' : '') + '.';
    const [admins] = await db.query("SELECT id,phone FROM users WHERE role='admin' AND status='approved' AND phone<>''");
    const title = type === 'call' ? 'SafeRide call request' : 'SafeRide over-speed';
    for (const u of admins) pushTo(u.id, { title, body: base, url: '/admin.html', type }).catch(() => {});
    if (!smsOn) return;
    const kind = type === 'call' ? 'call' : 'overspeed', seen = new Set();
    for (const u of admins) { if (seen.has(u.phone)) continue; seen.add(u.phone); await logSms(u.id, alertId, u.phone, kind, base + map, () => sendSms(u.phone, base + map)); }
    if (twilioOn) {
      const ring = (env.ALERT_CALL_TYPES || 'sos').split(',').map(x => x.trim());
      const spoken = type === 'call' ? 'SafeRide call request from ' + (str(b.who, 60) || 'a driver') + (b.bus ? ' on ' + str(b.bus, 40) : '') + '. Please call the driver back.'
        : ring.includes('spd') ? 'SafeRide alert. ' + (b.bus ? str(b.bus, 40) : 'A bus') + ' is over speeding.' : null;
      if (spoken) for (const u of admins) { try { await twilioCall(u.phone, spoken); } catch (e) { logger.error('alert call', e.message); } }
    }
  }

  /* ---------- manual SOS emergency ----------
     e = emergency row joined with bus. Admins: push + SMS (with map link) + voice call (Twilio, ALERT_CALL_TYPES contains sos).
     Passengers of that bus are told only when SOS_NOTIFY_PASSENGERS=true, and never receive the location. */
  async function notifyEmergency(e) {
    const what = INCIDENTS[e.incident_type] || 'Emergency';
    const who = (e.reporter_name || 'Driver') + (e.reporter_role === 'driver' ? ' (driver)' : e.reporter_role === 'student' ? ' (passenger)' : '');
    const text = 'SafeRide SOS: ' + what + ' on ' + (e.bus_label || 'a bus') + ', reported by ' + who + '.';
    const map = e.lat != null ? ' Map: https://maps.google.com/?q=' + (+e.lat) + ',' + (+e.lng) : ' Location not available.';
    const out = { push: { sent: 0, partial: 0, failed: 0, no_subscription: 0, not_configured: 0 }, sms: smsOn ? { sent: 0, failed: 0 } : 'not_configured', calls: 0 };
    const [admins] = await db.query("SELECT id,phone FROM users WHERE role='admin' AND status='approved'");
    await Promise.all(admins.map(async u => { const st = await pushTo(u.id, { title: 'SafeRide SOS', body: text, url: '/admin.html', type: 'sos' }).catch(() => 'failed'); out.push[st]++; }));
    if (smsOn) {
      const seen = new Set();
      for (const u of admins.filter(a => a.phone)) { if (seen.has(u.phone)) continue; seen.add(u.phone); out.sms[await logSms(u.id, null, u.phone, 'sos', text + map, () => sendSms(u.phone, text + map))]++; }
    }
    const ring = (env.ALERT_CALL_TYPES || 'sos').split(',').map(x => x.trim());
    if (twilioOn && ring.includes('sos')) {
      const spoken = 'SafeRide S O S. ' + what + ' on ' + (e.bus_label || 'a bus') + '. Please open the SafeRide admin portal.';
      for (const u of admins.filter(a => a.phone)) { try { await twilioCall(u.phone, spoken); out.calls++; } catch (err) { logger.error('sos call', err.message); } }
    }
    if (/^(1|true|yes)$/i.test(env.SOS_NOTIFY_PASSENGERS || '') && e.bus_id) {
      out.passengers = await notifyUsers(await studentIdsOfBus(e.bus_id), { kind: 'sos', title: 'SafeRide: emergency on ' + (e.bus_label || 'your bus'),
        body: 'The driver reported an emergency (' + what.toLowerCase() + '). The transport office has been alerted.', refType: 'emergency', refId: e.id });
    }
    return out;
  }

  /* SMS to one student (stop approach). Logged in the notifications table like every other SMS. */
  async function sendStopSms(userId, phone, msg) {
    if (!smsOn || !phone) return 'not_configured';
    return logSms(userId, null, phone, 'eta', msg, () => sendSms(phone, msg));
  }

  /* send a new login to the person's registered phone and e-mail, and log each attempt (never the password) */
  async function sendLogin(userId, q, username, password) {
    const site = env.SITE_URL || 'http://localhost:' + (env.PORT || 3000);
    const msg = 'SafeRide: your request is approved.\nUsername: ' + username + '\nPassword: ' + password + '\nSign in at ' + site;
    const jobs = [
      ['email', q.email, mailer && q.email && (() => mailer.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to: q.email, subject: 'Your SafeRide login', text: msg }))],
      ['sms', q.phone, smsOn && q.phone && (() => sendSms(q.phone, msg))],
      ['whatsapp', q.phone, twilioOn && env.TWILIO_WHATSAPP_FROM && q.phone && (() => twilio(env.TWILIO_WHATSAPP_FROM, 'whatsapp:' + q.phone, msg))]];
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

  async function replyToComplaint(c, text) {
    const msg = 'SafeRide, about your complaint: ' + text, sent = { sms: false, email: false };
    if (smsOn && c.phone) { try { await sendSms(c.phone, msg); sent.sms = true; } catch (e) { logger.error('reply sms', e.message); } }
    if (mailer && c.email) { try { await mailer.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to: c.email, subject: 'SafeRide: your complaint', text: msg }); sent.email = true; } catch (e) { logger.error('reply email', e.message); } }
    return sent;
  }

  return { pushTo, sendStopSms, notifyUsers, notifyAlert, notifyEmergency, sendLogin, replyToComplaint, adminIds, studentIdsOfBus,
    channels: () => ({ push: !!webpush.configured, sms: smsOn, email: !!mailer, calls: twilioOn }) };
}

module.exports = { createNotifier, INCIDENTS };