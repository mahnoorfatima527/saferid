/* Vercel serverless function: the whole SafeRide HTTP API (server/app.js), reached through the /api/* rewrite in vercel.json.
 * Not here (they need a process that keeps running):
 *   - the J16 / GT06 TCP tracker service  -> VPS: server/tcp/gps-tcp-server.js
 *   - the GPS monitor (automatic alerts)   -> VPS: server/worker.js
 * Database migrations are run by the worker / "npm run migrate" on the VPS, not on every cold start.
 * Required Vercel environment variables: see docs/DEPLOYMENT.md (JWT_SECRET, DB_*, DB_SSL, VAPID_PRIVATE_JWK, TRUST_PROXY=1, NODEJS_HELPERS=0). */
'use strict';
const { createApp } = require('../server/app');

let handler = null, failed = null;
module.exports = (req, res) => {
  if (!handler && !failed) {
    try { handler = createApp({ serveSite: false }).app; }
    catch (e) { failed = e; console.error('SafeRide API could not start:', e.code || '', e.message); }
  }
  if (failed) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ error: 'not_configured', detail: failed.code === 'NO_JWT_SECRET' ? 'JWT_SECRET is missing or too short in the Vercel environment.' : 'The API failed to start; see the function logs.', ...(process.env.SHOW_START_ERROR === '1' ? { cause: String(failed.code || failed.name) + ': ' + String(failed.message).slice(0, 200) } : {}) }));
  }
  return handler(req, res);
};