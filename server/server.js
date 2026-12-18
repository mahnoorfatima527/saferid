/* SafeRide API server (VPS / local): serves the website and the JSON API, connected to MySQL.  Start with:  npm start
   The GPS tracker TCP service is a separate process:  npm run tcp   (tcp/gps-tcp-server.js)
   The GPS monitor (automatic alerts) runs here unless GPS_MONITOR=off; when the API runs on Vercel, run  npm run worker  instead. */
'use strict';
const config = require('./lib/config');
const { createApp } = require('./app');
const { migrate } = require('./lib/migrate');
const { createMonitor } = require('./lib/monitor');

let built;
try { built = createApp(); } catch (e) { console.error(e.message); process.exit(1); }
const { app, db, store, notifier, trackStops } = built;

let server = null;
const monitor = createMonitor({ db, store, cfg: config, notify: (id, type, data) => notifier.notifyAlert(id, type, data).catch(e => console.error('alert notify', e.message)), trackStops });
migrate(db).then(() => {
  server = app.listen(process.env.PORT || 3000, () => console.log('SafeRide running at http://localhost:' + (process.env.PORT || 3000)));
  if (process.env.GPS_MONITOR !== 'off') monitor.start(); else console.log('GPS monitor is off here (GPS_MONITOR=off): run "npm run worker" on the VPS.');
}).catch(e => { console.error('Database setup failed:', e.message); process.exit(1); });
const shutdown = sig => { console.log(sig, 'received, shutting down'); monitor.stop(); if (server) server.close(() => db.end().finally(() => process.exit(0))); else process.exit(0); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', () => shutdown('SIGTERM')); process.on('SIGINT', () => shutdown('SIGINT'));
