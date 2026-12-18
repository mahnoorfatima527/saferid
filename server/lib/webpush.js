/* Web Push without extra packages (RFC 8291 encryption + VAPID). Lets a phone show a notification with sound even when SafeRide is closed. */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const b64u = b => Buffer.from(b).toString('base64url');
const KEYFILE = process.env.VAPID_KEY_FILE || path.join(__dirname, '..', 'vapid.json');

/* The key pair must stay the same, otherwise every saved phone subscription stops working.
   VAPID_PRIVATE_JWK (environment) is required where the disk is not writable or not kept (Vercel).
   "configured" is false when only a temporary key exists, and callers then report push as not configured. */
let configured = false;
function loadKeys() {
  if (process.env.VAPID_PRIVATE_JWK) { configured = true; return JSON.parse(process.env.VAPID_PRIVATE_JWK); }
  try { const k = JSON.parse(fs.readFileSync(KEYFILE, 'utf8')); configured = true; return k; } catch (e) {}
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  if (process.env.VERCEL) { console.warn('Web push is off: set VAPID_PRIVATE_JWK (npm run vapid) in the Vercel environment.'); return jwk; }
  try { fs.writeFileSync(KEYFILE, JSON.stringify(jwk), { mode: 0o600 }); configured = true; } catch (e) { console.error('Could not save vapid.json, web push is off:', e.message); }
  return jwk;
}
const jwk = loadKeys();
const privKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
const publicKey = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));

function vapidHeader(endpoint) {
  const aud = new URL(endpoint).origin, sub = process.env.VAPID_SUBJECT || 'mailto:' + (process.env.SMTP_USER || 'admin@saferide.local');
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: privKey, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + body + '.' + b64u(sig) + ', k=' + publicKey;
}

/* encrypt a payload for one subscription (aes128gcm) */
function encrypt(sub, payload) {
  const uaPub = Buffer.from(sub.keys.p256dh, 'base64url'), auth = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), secret = ecdh.computeSecret(uaPub), salt = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}

/* send one push. Resolves { gone:true } when the phone has unsubscribed (HTTP 404/410) so the caller can delete it. */
async function send(sub, data) {
  const r = await fetch(sub.endpoint, { method: 'POST', body: encrypt(sub, JSON.stringify(data)), signal: AbortSignal.timeout(15000),
    headers: { Authorization: vapidHeader(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' } });
  if (r.status === 404 || r.status === 410) return { gone: true };
  if (!r.ok) throw new Error('push ' + r.status);
  return { ok: true };
}
module.exports = { publicKey, send, encrypt, get configured() { return configured; } };