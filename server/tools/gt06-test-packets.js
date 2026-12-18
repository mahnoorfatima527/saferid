/* TEST PACKET BUILDER - produces GT06 frames in the same layout the decoder expects.
 * Used only by the automated tests and by tools/simulate-tracker.js. Packets built here are SIMULATED data,
 * never evidence that the real J16 tracker has connected. */
'use strict';
const gt06 = require('../lib/gt06');

function imeiBytes(imei) { return Buffer.from(('0' + imei).slice(-16), 'hex'); }
function dateBytes(ms) {
  const d = new Date(ms);
  return Buffer.from([d.getUTCFullYear() % 100, d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]);
}
function gpsBlock({ time, lat, lng, speed = 0, course = 0, sats = 9, fixed = true }) {
  const b = Buffer.alloc(18);
  dateBytes(time).copy(b, 0);
  b[6] = 0xC0 | (sats & 0x0F);
  b.writeUInt32BE(Math.round(Math.abs(lat) * 60 * 30000), 7);
  b.writeUInt32BE(Math.round(Math.abs(lng) * 60 * 30000), 11);
  b[15] = Math.max(0, Math.min(255, Math.round(speed)));
  let flags = course & 0x3FF;
  if (lat >= 0) flags |= 0x0400;
  if (lng < 0) flags |= 0x0800;
  if (fixed) flags |= 0x1000;
  b.writeUInt16BE(flags, 16);
  return b;
}
const lbs = () => Buffer.from([0x01, 0x9A, 0x01, 0x00, 0x64, 0x00, 0x12, 0x34]);   /* MCC 410 (Pakistan), MNC 1, LAC 100, cell 0x001234 */

const P = {
  login: (imei, serial = 1, tz = null) => {
    let c = imeiBytes(imei);
    if (tz != null) c = Buffer.concat([c, Buffer.from([0x36, 0x08]), (() => { const v = Buffer.alloc(2); v.writeUInt16BE(((Math.abs(tz) / 60 * 100) << 4) | (tz < 0 ? 0x08 : 0) | 0x02); return v; })()]);
    return gt06.frame(gt06.PROTO.LOGIN, c, serial);
  },
  gps12: (fix, serial = 2) => gt06.frame(gt06.PROTO.GPS_LBS, Buffer.concat([gpsBlock(fix), lbs()]), serial),
  gps22: (fix, serial = 2, { acc = 1, historical = 0 } = {}) => gt06.frame(gt06.PROTO.GPS_LBS_2, Buffer.concat([gpsBlock(fix), lbs(), Buffer.from([acc, 0, historical])]), serial),
  heartbeat13: ({ acc = true, gpsTracking = true, charging = true, voltageLevel = 6, gsm = 4, alarmBits = 0 } = {}, serial = 3) =>
    gt06.frame(gt06.PROTO.STATUS, Buffer.from([(gpsTracking ? 0x40 : 0) | (alarmBits << 3) | (charging ? 0x04 : 0) | (acc ? 0x02 : 0), voltageLevel, gsm, 0x00, 0x02]), serial),
  heartbeat23: ({ acc = true, voltage = 12.0, gsm = 4 } = {}, serial = 3) => {
    const c = Buffer.alloc(6); c[0] = 0x40 | (acc ? 0x02 : 0) | 0x04; c.writeUInt16BE(Math.round(voltage * 100), 1); c[3] = gsm; c[4] = 0; c[5] = 2;
    return gt06.frame(gt06.PROTO.HEARTBEAT, c, serial);
  },
  alarm16: (fix, alarmCode = 0x01, serial = 4) => gt06.frame(gt06.PROTO.GPS_LBS_STATUS,
    Buffer.concat([gpsBlock(fix), Buffer.from([0x09]), lbs(), Buffer.from([0x46, 0x06, 0x04, alarmCode, 0x02])]), serial),
  timeRequest: (serial = 5) => gt06.frame(gt06.PROTO.TIME_REQUEST, Buffer.alloc(0), serial)
};

module.exports = { P, gpsBlock, imeiBytes };
