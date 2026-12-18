/* Unit tests: GT06 codec and dual-source selection. Run: npm test (or node --test tests/) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gt06 = require('../lib/gt06');
const { selectSource, hardwareStatus, phoneStatus, invalidReason, isValidImei } = require('../lib/select-source');
const { P } = require('../tools/gt06-test-packets');

const cfg = { hardwareFreshMs: 60000, phoneFreshMs: 20000, deviceOnlineMs: 300000, futureToleranceMs: 120000, maxFixAgeMs: 72 * 3600000, maxJumpKmh: 250 };

test('CRC-16/X-25 matches the Concox document login example', () => {
  /* login 78 78 0D 01 0123456789012345 0001 8CDD 0D 0A from the GT06 protocol document */
  const f = Buffer.from('78780D01012345678901234500018CDD0D0A', 'hex');
  const m = gt06.decode(f);
  assert.equal(m.type, 'login');
  assert.equal(m.imei, '123456789012345');
  assert.equal(m.serial, 1);
  assert.equal(gt06.ack(0x01, 1).toString('hex'), '787805010001d9dc0d0a');   /* server reply from the same document */
});

test('decodes a real-world GT06 0x22 location frame (CRC verified)', () => {
  const m = gt06.decode(Buffer.from('787822220f0c1d023305c9027ac8180c46586000140001cc00287d001f71000001000820860d0a', 'hex'));
  assert.equal(m.type, 'gps_lbs_2');
  assert.equal(m.satellites, 9);
  assert.ok(Math.abs(m.lat - 23.111693) < 1e-6 && Math.abs(m.lng - 114.409298) < 1e-6);
  assert.equal(m.fixed, true);
  assert.equal(m.mcc, 460);
  assert.equal(m.historical, true);
  assert.equal(m.time, Date.UTC(2015, 11, 29, 2, 51, 5));
});

test('round trip: login with time zone, GPS 0x12/0x22, heartbeats, alarm, time request', () => {
  const t = Date.UTC(2026, 11, 16, 10, 38, 25);
  const login = gt06.decode(P.login('865023073370427', 7, 300));
  assert.deepEqual([login.imei, login.serial, login.timezoneMinutes], ['865023073370427', 7, 300]);
  for (const make of [P.gps12, P.gps22]) {
    const g = gt06.decode(make({ time: t, lat: 32.567967, lng: 74.099215, speed: 42, course: 270, sats: 11 }));
    assert.equal(g.time, t); assert.equal(g.speed, 42); assert.equal(g.course, 270); assert.equal(g.satellites, 11); assert.equal(g.fixed, true);
    assert.ok(Math.abs(g.lat - 32.567967) < 1e-5 && Math.abs(g.lng - 74.099215) < 1e-5);
  }
  const sw = gt06.decode(P.gps12({ time: t, lat: -33.86, lng: -70.65 }));
  assert.ok(sw.lat < 0 && sw.lng < 0, 'south / west hemispheres');
  const hb = gt06.decode(P.heartbeat13({ acc: false, voltageLevel: 4, gsm: 3 }));
  assert.deepEqual([hb.type, hb.acc, hb.voltageLevel, hb.gsmSignal], ['status', false, 4, 3]);
  const hb2 = gt06.decode(P.heartbeat23({ voltage: 11.3 }));
  assert.equal(hb2.voltage, 11.3);
  const al = gt06.decode(P.alarm16({ time: t, lat: 32.5, lng: 74.1, speed: 0 }, 0x01));
  assert.equal(al.alarm, 'sos');
  const tr = gt06.decode(P.timeRequest(9));
  const resp = gt06.decode(gt06.responseFor(tr, new Date(t)));
  assert.equal(resp.proto, gt06.PROTO.TIME_REQUEST);
});

test('time zone offset from the device settings is applied', () => {
  const local = Date.UTC(2026, 11, 16, 15, 38, 25);   /* device clock set to PKT (UTC+5) */
  const g = gt06.decode(P.gps22({ time: local, lat: 32.5, lng: 74.1 }), { tzOffsetMinutes: 300 });
  assert.equal(g.time, Date.UTC(2026, 11, 16, 10, 38, 25));
});

test('acknowledgements: login/heartbeat/alarm acked, GPS not acked', () => {
  const t = Date.now();
  assert.ok(gt06.responseFor(gt06.decode(P.login('865023073370427', 3))));
  assert.ok(gt06.responseFor(gt06.decode(P.heartbeat13())));
  assert.ok(gt06.responseFor(gt06.decode(P.alarm16({ time: t, lat: 32.5, lng: 74.1 }))));
  assert.equal(gt06.responseFor(gt06.decode(P.gps22({ time: t, lat: 32.5, lng: 74.1 }))), null);
  assert.equal(gt06.ack(0x13, 0x0102).toString('hex').slice(0, 12), '787805130102');
});

test('malformed frames are rejected', () => {
  const good = P.gps22({ time: Date.now(), lat: 32.5, lng: 74.1 });
  const badCrc = Buffer.from(good); badCrc[8] ^= 0xFF;
  assert.throws(() => gt06.decode(badCrc), /CRC/);
  assert.throws(() => gt06.decode(good.subarray(0, good.length - 3)), /length|short/);
  assert.throws(() => gt06.decode(Buffer.from('7878050100', 'hex')), gt06.ProtocolError);
  const notBcd = gt06.frame(0x01, Buffer.from('0A6502307337042F', 'hex'), 1);
  assert.throws(() => gt06.decode(notBcd), /BCD/);
});

test('stream splitter handles split, merged and noisy TCP data', () => {
  const s = new gt06.FrameSplitter();
  const a = P.login('865023073370427', 1), b = P.heartbeat13({}, 2), c = P.gps22({ time: Date.now(), lat: 32.5, lng: 74.1 }, 3);
  let out = s.push(Buffer.concat([Buffer.from('GET / HTTP/1.1\r\n'), a.subarray(0, 5)]));
  assert.equal(out.frames.length, 0); assert.ok(out.errors.length >= 1);
  out = s.push(Buffer.concat([a.subarray(5), b, c.subarray(0, 10)]));
  assert.equal(out.frames.length, 2);
  out = s.push(c.subarray(10));
  assert.equal(out.frames.length, 1);
  assert.equal(gt06.decode(out.frames[0]).serial, 3);
  const big = Buffer.from([0x79, 0x79, 0xFF, 0xFF, 0x01]);
  assert.ok(s.push(big).errors.some(e => /length/.test(e)));
});

test('IMEI validation (15 digits, Luhn check digit)', () => {
  assert.equal(isValidImei('865023073370427'), true);
  assert.equal(isValidImei('865023073370428'), false);
  assert.equal(isValidImei('86502307337042'), false);
  assert.equal(isValidImei('86502307337042a'), false);
});

test('source selection: hardware primary, phone fallback, recovery, last known, none', () => {
  const now = 1_800_000_000_000;
  const hw = (age, extra) => Object.assign({ source: 'hardware', lat: 32.1, lng: 74.1, speed: 10, recordedAt: now - age }, extra);
  const ph = (age, extra) => Object.assign({ source: 'phone', lat: 32.2, lng: 74.2, speed: 12, recordedAt: now - age, sharing: true }, extra);
  let s = selectSource({ hardware: hw(5000), phone: ph(2000), now, cfg });
  assert.deepEqual([s.status, s.source], ['live', 'hardware']);                 /* both fresh -> hardware */
  assert.equal(s.fix.lat, 32.1);                                                 /* never mixed with the phone */
  s = selectSource({ hardware: hw(61000), phone: ph(2000), now, cfg });
  assert.deepEqual([s.status, s.source], ['live', 'phone']);                    /* hardware stale -> phone */
  s = selectSource({ hardware: null, phone: ph(2000), now, cfg });
  assert.deepEqual([s.status, s.source], ['live', 'phone']);
  s = selectSource({ hardware: hw(1000), phone: ph(2000), now, cfg });
  assert.equal(s.source, 'hardware');                                           /* recovery */
  s = selectSource({ hardware: hw(90000), phone: ph(30000), now, cfg });
  assert.deepEqual([s.status, s.source, s.fix.recordedAt], ['last_known', 'phone', now - 30000]);   /* newest, original time */
  s = selectSource({ hardware: null, phone: ph(5000, { sharing: false }), now, cfg });
  assert.equal(s.status, 'last_known');                                        /* driver stopped sharing */
  s = selectSource({ hardware: null, phone: null, lastKnown: null, now, cfg });
  assert.deepEqual([s.status, s.source], ['none', null]);
  s = selectSource({ hardware: hw(-600000), phone: null, now, cfg });
  assert.equal(s.status, 'none');                                               /* future-stamped fix is never live */
  s = selectSource({ hardware: hw(1000), phone: ph(1000), now, cfg, mode: 'phone' });
  assert.equal(s.source, 'phone');                                              /* admin pin */
  s = selectSource({ hardware: hw(1000), phone: ph(1000), now, cfg, mode: 'hardware' });
  assert.equal(s.source, 'hardware');
  /* deterministic: the same inputs always give the same answer */
  for (let i = 0; i < 50; i++) assert.equal(selectSource({ hardware: hw(30000), phone: ph(3000), now, cfg }).source, 'hardware');
});

test('dashboard statuses', () => {
  const now = Date.now();
  const dev = { isActive: true, lastSeenAt: now - 1000, connectionStatus: 'online' };
  assert.equal(hardwareStatus({ device: null, now, cfg }), 'not_installed');
  assert.equal(hardwareStatus({ device: dev, hardware: { recordedAt: now - 1000 }, now, cfg }), 'online');
  assert.equal(hardwareStatus({ device: dev, hardware: { recordedAt: now - 120000 }, now, cfg }), 'no_fix');
  assert.equal(hardwareStatus({ device: Object.assign({}, dev, { lastSeenAt: now - 600000 }), hardware: null, now, cfg }), 'offline');
  assert.equal(hardwareStatus({ device: Object.assign({}, dev, { isActive: false }), now, cfg }), 'disabled');
  assert.equal(phoneStatus({ phone: { recordedAt: now - 1000, sharing: true }, now, cfg }), 'active');
  assert.equal(phoneStatus({ phone: { recordedAt: now - 25000, sharing: true }, now, cfg }), 'inactive');
});

test('GPS data validation', () => {
  const now = Date.now();
  assert.equal(invalidReason({ lat: 32.5, lng: 74.1, recordedAt: now }, now, cfg), null);
  assert.match(invalidReason({ lat: 0, lng: 0, recordedAt: now }, now, cfg), /0,0/);
  assert.match(invalidReason({ lat: 95, lng: 74.1, recordedAt: now }, now, cfg), /range/);
  assert.match(invalidReason({ lat: NaN, lng: 74.1, recordedAt: now }, now, cfg), /numeric/);
  assert.match(invalidReason({ lat: 32.5, lng: 74.1, recordedAt: now + 3600000 }, now, cfg), /future/);
  assert.match(invalidReason({ lat: 32.5, lng: 74.1, recordedAt: now - 100 * 3600000 }, now, cfg), /old/);
  assert.match(invalidReason({ lat: 33.5, lng: 74.1, recordedAt: now }, now, cfg, { lat: 32.5, lng: 74.1, recordedAt: now - 60000 }), /jump/);
});
