#!/usr/bin/env node
/* SIMULATED TRACKER - for demonstrations and testing only.
 * Connects to the SafeRide GPS TCP service and behaves like a GT06/J16 tracker: login, heartbeat, then GPS packets
 * that move along a short line. The coordinates are generated test data and are labelled as such in the logs.
 * It does NOT prove that the physical tracker works; see docs/HARDWARE_VERIFICATION.md for that.
 *
 *   node tools/simulate-tracker.js --imei 865023073370427 --host 127.0.0.1 --port 5023 --count 20 --interval 5
 *   options: --lat 32.5680 --lng 74.0992 --speed 30 --sos (send one SOS alarm) --bad (also send a corrupted packet)
 */
'use strict';
const net = require('net');
const { P } = require('./gt06-test-packets');
const gt06 = require('../lib/gt06');

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true; opt[k] = v; }
const imei = String(opt.imei || '865023073370427'), host = opt.host || '127.0.0.1', port = +(opt.port || 5023);
const count = +(opt.count || 10), every = +(opt.interval || 5) * 1000;
let lat = +(opt.lat || 32.5680), lng = +(opt.lng || 74.0992);
const speed = +(opt.speed || 30);

console.log('[SIMULATED TRACKER] TEST DATA ONLY - IMEI', imei, '->', host + ':' + port);
const sock = net.connect(port, host);
const splitter = new gt06.FrameSplitter();
let serial = 1;
sock.on('data', d => splitter.push(d).frames.forEach(f => console.log('[SIMULATED TRACKER] server replied', f.toString('hex'))));
sock.on('close', () => { console.log('[SIMULATED TRACKER] connection closed'); process.exit(0); });
sock.on('error', e => { console.error('[SIMULATED TRACKER] error', e.message); process.exit(1); });
sock.on('connect', async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  sock.write(P.login(imei, serial++)); await wait(800);
  sock.write(P.heartbeat23({ acc: true, voltage: 12.0, gsm: 4 }, serial++)); await wait(300);
  for (let i = 0; i < count; i++) {
    lat += 0.0004; lng += 0.0003;
    sock.write(P.gps22({ time: Date.now(), lat, lng, speed, course: 45, sats: 11 }, serial++));
    console.log('[SIMULATED TRACKER] sent TEST fix', lat.toFixed(6), lng.toFixed(6), speed + ' km/h');
    if (i === 1 && opt.sos) { sock.write(P.alarm16({ time: Date.now(), lat, lng, speed }, 0x01, serial++)); console.log('[SIMULATED TRACKER] sent TEST SOS alarm'); }
    if (i === 1 && opt.bad) { const b = P.gps22({ time: Date.now(), lat, lng }, serial++); b[10] ^= 0xFF; sock.write(b); console.log('[SIMULATED TRACKER] sent corrupted packet (bad CRC)'); }
    if (i < count - 1) await wait(every);
  }
  await wait(500); sock.end();
});
