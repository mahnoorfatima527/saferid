require('dotenv').config();
const to = process.argv[2];
if (!to) { console.log('Usage: node test-sms.js +923XXXXXXXXX'); process.exit(1); }
const u = process.env.SMS_GATEWAY_USER, p = process.env.SMS_GATEWAY_PASS;
if (!u || !p) { console.log('SMS_GATEWAY_USER / SMS_GATEWAY_PASS are missing in .env'); process.exit(1); }
const base = (process.env.SMS_GATEWAY_URL || 'https://api.sms-gate.app').replace(/\/+$/, '');
console.log('Sending through', base, 'as user', u);
fetch(base + '/3rdparty/v1/messages', { method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(u + ':' + p).toString('base64'), 'Content-Type': 'application/json' },
  body: JSON.stringify({ phoneNumbers: [to], textMessage: { text: 'SafeRide test message' } }), signal: AbortSignal.timeout(15000) })
  .then(async r => { console.log('HTTP', r.status, await r.text()); })
  .catch(e => console.log('Could not reach the gateway:', e.message));
