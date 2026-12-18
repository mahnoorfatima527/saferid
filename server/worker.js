/* SafeRide background worker: the GPS monitor (automatic alerts, source switching, stop notifications, history pruning)
   without the web API. Use it when the HTTP API runs on Vercel (serverless functions cannot run a timer):
       cd server && npm run worker          (on the same VPS as the GPS TCP service)
   Only one monitor works at a time (MySQL named lock), so running it next to an API server with the monitor on is safe.
   A small health endpoint answers on WORKER_HEALTH_PORT (default 5025, 127.0.0.1). */
'use strict';
const http = require('http');
const config = require('./lib/config');
const { createPool } = require('./lib/db');
const { migrate } = require('./lib/migrate');
const { GpsStore } = require('./lib/gps-store');
const { createMonitor } = require('./lib/monitor');
const { createNotifier } = require('./lib/notify');
const webpush = require('./lib/webpush');

(async () => {
  const db = createPool();
  await migrate(db);
  const store = new GpsStore(db, config);
  const notifier = createNotifier({ db, webpush });
  const { trackStops } = require('./lib/stops').createStopNotifier({ db, notifier });
  const monitor = createMonitor({ db, store, cfg: config, notify: (id, type, data) => notifier.notifyAlert(id, type, data).catch(e => console.error('alert notify', e.message)), trackStops });
  monitor.start();
  console.log('SafeRide worker running: GPS monitor every', config.alerts.monitorIntervalMs / 1000, 's');
  const port = Number(process.env.WORKER_HEALTH_PORT || 5025);
  let lastOk = Date.now();
  setInterval(() => db.query('SELECT 1').then(() => { lastOk = Date.now(); }, () => {}), 15000).unref();
  if (port) http.createServer((req, res) => { const ok = Date.now() - lastOk < 60000; res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok, role: 'worker', uptimeS: Math.round(process.uptime()) })); }).listen(port, process.env.WORKER_HEALTH_HOST || '127.0.0.1');
  const stop = sig => { console.log(sig, 'received, stopping'); monitor.stop(); setTimeout(() => db.end().finally(() => process.exit(0)), 300); };
  process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
})().catch(e => { console.error('Worker failed to start:', e.message); process.exit(1); });
