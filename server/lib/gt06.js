/* GT06 (Concox) binary protocol codec for the J16 4G tracker.
 *
 * Status of protocol verification (see docs/HARDWARE_VERIFICATION.md):
 *  - The J16's configured server port 5023 is the port Traccar uses for its "gt06" decoder, and Traccar
 *    forum reports for J16 units say they talk GT06 on that port (and that they do NOT use the GT06 "V4"/4G
 *    extensions). So this decoder targets classic GT06 framing first, and also accepts the 2G-new and 4G
 *    packet variants (0x22/0x26/0xA0/0xA4) defensively, because firmware builds differ.
 *  - Our own server has NOT yet received a real packet from IMEI 865023073370427. Treat every packet layout
 *    here as provisional until docs/HARDWARE_VERIFICATION.md step 4 has been done with the real device.
 *
 * Frame:  0x78 0x78 | len(1) | proto(1) | content | serial(2) | crc(2) | 0x0D 0x0A
 *         0x79 0x79 | len(2) | proto(1) | content | serial(2) | crc(2) | 0x0D 0x0A
 * len counts proto..crc. CRC is CRC-16/X-25 ("CRC-ITU" in the Concox documents) over len..serial.
 */
'use strict';

const PROTO = {
  LOGIN: 0x01,
  GPS: 0x10, GPS_LBS: 0x12, GPS_LBS_2: 0x22, GPS_LBS_4G: 0xA0, GPS_LBS_STATUS: 0x16, GPS_LBS_RFID: 0x17,
  STATUS: 0x13, HEARTBEAT: 0x23,
  STRING: 0x15, STRING_INFO: 0x21,
  LBS: 0x18, LBS_2: 0x28, LBS_4G: 0xA1, LBS_PHONE: 0x1A,
  ALARM: 0x26, ALARM_2: 0x27, ALARM_4G: 0xA4, GPS_ADDRESS: 0x2A,
  TIME_REQUEST: 0x8A, INFO: 0x94, COMMAND: 0x80
};
const NAMES = Object.fromEntries(Object.entries(PROTO).map(([k, v]) => [v, k.toLowerCase()]));
/* packets carrying a GPS position block (datetime + sats + lat + lng + speed + course) */
const GPS_TYPES = new Set([PROTO.GPS, PROTO.GPS_LBS, PROTO.GPS_LBS_2, PROTO.GPS_LBS_4G, PROTO.GPS_LBS_STATUS, PROTO.GPS_LBS_RFID,
  PROTO.ALARM, PROTO.ALARM_2, PROTO.ALARM_4G]);
/* packets the Concox protocol expects the server to answer (echo of protocol number + serial) */
const ACK_TYPES = new Set([PROTO.LOGIN, PROTO.STATUS, PROTO.HEARTBEAT, PROTO.GPS_LBS_STATUS, PROTO.ALARM, PROTO.ALARM_2, PROTO.ALARM_4G]);

const ALARMS = { 0x01: 'sos', 0x02: 'power_cut', 0x03: 'vibration', 0x04: 'geofence_enter', 0x05: 'geofence_exit', 0x06: 'overspeed',
  0x09: 'moving', 0x0E: 'low_battery', 0x0F: 'low_battery', 0x11: 'power_off', 0x13: 'tamper', 0x19: 'low_battery', 0x29: 'acceleration',
  0x2A: 'braking', 0x2C: 'cornering' };
/* alarm bits inside the terminal-information byte (heartbeat 0x13 and alarm packets) */
const INFO_ALARM = { 4: 'sos', 3: 'low_battery', 2: 'power_cut', 1: 'vibration' };

const MAX_FRAME = 1024;          /* nothing legitimate from this device class is longer */

/* CRC-16/X-25 (poly 0x1021 reflected = 0x8408, init 0xFFFF, xorout 0xFFFF) */
function crc16(buf, start = 0, end = buf.length) {
  let crc = 0xFFFF;
  for (let i = start; i < end; i++) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b++) crc = (crc & 1) ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return (~crc) & 0xFFFF;
}

/* Build a frame (server -> device) */
function frame(proto, content, serial) {
  content = content || Buffer.alloc(0);
  const long = content.length + 5 > 0xFF;
  const head = long ? Buffer.from([0x79, 0x79, 0, 0]) : Buffer.from([0x78, 0x78, 0]);
  const len = 1 + content.length + 2 + 2;
  if (long) head.writeUInt16BE(len, 2); else head[2] = len;
  const body = Buffer.concat([Buffer.from([proto]), content, u16(serial & 0xFFFF)]);
  const crcPart = Buffer.concat([head.subarray(2), body]);
  return Buffer.concat([head, body, u16(crc16(crcPart)), Buffer.from([0x0D, 0x0A])]);
}
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

function ack(proto, serial) { return frame(proto, Buffer.alloc(0), serial); }
function timeResponse(serial, date = new Date()) {
  return frame(PROTO.TIME_REQUEST, Buffer.from([date.getUTCFullYear() % 100, date.getUTCMonth() + 1, date.getUTCDate(),
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()]), serial);
}
/* online command 0x80: e.g. command('WHERE#') — sent only by an administrator action, never automatically */
function command(text, serial, serverFlag = 0) {
  const cmd = Buffer.from(String(text), 'ascii');
  const flag = Buffer.alloc(4); flag.writeUInt32BE(serverFlag >>> 0);
  return frame(PROTO.COMMAND, Buffer.concat([Buffer.from([4 + cmd.length]), flag, cmd]), serial);
}

/* ---------- stream splitter: TCP delivers bytes, not packets ---------- */
class FrameSplitter {
  constructor() { this.buf = Buffer.alloc(0); }
  /* returns { frames: [Buffer], errors: [string] } ; never throws */
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const frames = [], errors = [];
    for (;;) {
      if (this.buf.length < 2) break;
      const s0 = this.buf[0], s1 = this.buf[1];
      if (!((s0 === 0x78 && s1 === 0x78) || (s0 === 0x79 && s1 === 0x79))) {
        /* resynchronise on the next start marker */
        let i = 1;
        while (i < this.buf.length - 1 && !((this.buf[i] === 0x78 && this.buf[i + 1] === 0x78) || (this.buf[i] === 0x79 && this.buf[i + 1] === 0x79))) i++;
        errors.push('discarded ' + i + ' bytes of noise');
        this.buf = this.buf.subarray(i);
        continue;
      }
      const long = s0 === 0x79, hdr = long ? 4 : 3;
      if (this.buf.length < hdr) break;
      const len = long ? this.buf.readUInt16BE(2) : this.buf[2];
      const total = hdr + len + 2;
      if (len < 5 || total > MAX_FRAME) { errors.push('bad length ' + len); this.buf = this.buf.subarray(2); continue; }
      if (this.buf.length < total) break;
      const f = this.buf.subarray(0, total);
      if (f[total - 2] !== 0x0D || f[total - 1] !== 0x0A) { errors.push('missing stop bytes'); this.buf = this.buf.subarray(2); continue; }
      frames.push(Buffer.from(f));
      this.buf = this.buf.subarray(total);
    }
    if (this.buf.length > MAX_FRAME * 4) { errors.push('buffer overflow, cleared'); this.buf = Buffer.alloc(0); }
    return { frames, errors };
  }
}

/* ---------- decoding ---------- */
class ProtocolError extends Error {}

function bcdImei(b) {
  const hex = b.toString('hex');
  if (!/^\d+$/.test(hex)) throw new ProtocolError('IMEI is not BCD');
  return hex.replace(/^0/, '');
}

function readDate(c, o, tzOffsetMinutes) {
  const y = 2000 + c[o], mo = c[o + 1], d = c[o + 2], h = c[o + 3], mi = c[o + 4], s = c[o + 5];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  /* GT06 devices send UTC unless their GMT setting says otherwise; tzOffsetMinutes corrects a device set to local time */
  return Date.UTC(y, mo - 1, d, h, mi, s) - (tzOffsetMinutes || 0) * 60000;
}

/* GPS block shared by every location/alarm packet. Returns { pos, next } */
function readGps(c, o, tz) {
  if (c.length < o + 18) throw new ProtocolError('GPS block too short');
  const time = readDate(c, o, tz);
  const satByte = c[o + 6];
  const satellites = satByte & 0x0F;
  let lat = c.readUInt32BE(o + 7) / 30000 / 60;
  let lng = c.readUInt32BE(o + 11) / 30000 / 60;
  const speed = c[o + 15];
  const flags = c.readUInt16BE(o + 16);
  const course = flags & 0x03FF;
  const fixed = !!(flags & 0x1000);
  const realtimeDiff = !!(flags & 0x2000);
  if (!(flags & 0x0400)) lat = -lat;     /* bit 10: 1 = north */
  if (flags & 0x0800) lng = -lng;        /* bit 11: 1 = west */
  return { pos: { time, satellites, lat: +lat.toFixed(6), lng: +lng.toFixed(6), speed, course, fixed, differential: realtimeDiff }, next: o + 18 };
}

function terminalInfo(b) {
  const alarmBits = (b >> 3) & 0x07;
  return { fuelCut: !!(b & 0x80), gpsTracking: !!(b & 0x40), alarm: INFO_ALARM[alarmBits] || null, charging: !!(b & 0x04), acc: !!(b & 0x02), armed: !!(b & 0x01) };
}

/*  decode(frameBuffer, { tzOffsetMinutes }) -> message
 *  message = { proto, type, serial, ...fields }  Throws ProtocolError on malformed / bad-CRC frames. */
function decode(f, opts = {}) {
  const tz = opts.tzOffsetMinutes || 0;
  if (!Buffer.isBuffer(f) || f.length < 10) throw new ProtocolError('frame too short');
  const long = f[0] === 0x79;
  const hdr = long ? 4 : 3;
  const len = long ? f.readUInt16BE(2) : f[2];
  if (f.length !== hdr + len + 2) throw new ProtocolError('length mismatch');
  const crcGot = f.readUInt16BE(hdr + len - 2);
  const crcCalc = crc16(f, 2, hdr + len - 2);
  if (crcGot !== crcCalc) throw new ProtocolError('CRC mismatch (got ' + crcGot.toString(16) + ', expected ' + crcCalc.toString(16) + ')');
  const proto = f[hdr];
  const content = f.subarray(hdr + 1, hdr + len - 4);
  const serial = f.readUInt16BE(hdr + len - 4);
  const msg = { proto, type: NAMES[proto] || ('0x' + proto.toString(16).padStart(2, '0')), serial, long };
  const c = content;

  if (proto === PROTO.LOGIN) {
    if (c.length < 8) throw new ProtocolError('login too short');
    msg.imei = bcdImei(c.subarray(0, 8));
    if (!/^\d{15,16}$/.test(msg.imei)) throw new ProtocolError('invalid IMEI');
    if (c.length >= 10) msg.typeId = c.readUInt16BE(8);
    if (c.length >= 12) {
      const ext = c.readUInt16BE(10), v = ext >> 4;
      const mins = Math.floor(v / 100) * 60 + (v % 100);
      msg.timezoneMinutes = (ext & 0x08) ? -mins : mins;
    }
    return msg;
  }

  if (GPS_TYPES.has(proto)) {
    const { pos, next } = readGps(c, 0, tz);
    Object.assign(msg, pos);
    let o = next;
    try {
      if (proto === PROTO.GPS_LBS_4G || proto === PROTO.ALARM_4G) {
        const mcc = c.readUInt16BE(o); o += 2;
        msg.mcc = mcc & 0x7FFF;
        msg.mnc = (mcc & 0x8000) ? c.readUInt16BE(o) : c[o]; o += (mcc & 0x8000) ? 2 : 1;
        msg.lac = c.readUInt32BE(o); o += 4;
        msg.cellId = Number(c.readBigUInt64BE(o)); o += 8;
      } else if (proto === PROTO.GPS_LBS_STATUS || proto === PROTO.ALARM || proto === PROTO.ALARM_2) {
        const lbsLen = c[o]; o += 1;
        if (lbsLen >= 8) { msg.mcc = c.readUInt16BE(o); msg.mnc = c[o + 2]; msg.lac = c.readUInt16BE(o + 3); msg.cellId = c.readUIntBE(o + 5, 3); }
        o += Math.max(0, lbsLen - 1);
      } else if (proto !== PROTO.GPS && c.length >= o + 8) {
        msg.mcc = c.readUInt16BE(o); msg.mnc = c[o + 2]; msg.lac = c.readUInt16BE(o + 3); msg.cellId = c.readUIntBE(o + 5, 3); o += 8;
      }
      if (proto === PROTO.GPS_LBS_2 || proto === PROTO.GPS_LBS_4G) {
        if (c.length >= o + 3) { msg.acc = c[o] === 1; msg.uploadMode = c[o + 1]; msg.historical = c[o + 2] === 1; o += 3; }
        if (c.length >= o + 4) { msg.mileage = c.readUInt32BE(o); o += 4; }
      }
      if (proto === PROTO.GPS_LBS_STATUS || proto === PROTO.ALARM || proto === PROTO.ALARM_2 || proto === PROTO.ALARM_4G) {
        if (c.length >= o + 5) {
          msg.info = terminalInfo(c[o]); msg.acc = msg.info.acc; msg.charging = msg.info.charging;
          msg.voltageLevel = c[o + 1]; msg.gsmSignal = c[o + 2];
          msg.alarm = ALARMS[c[o + 3]] || (c[o + 3] ? 'alarm_0x' + c[o + 3].toString(16) : msg.info.alarm);
        }
      }
    } catch (e) { msg.partial = true; /* trailing cell/status data is optional; keep the GPS part */ }
    return msg;
  }

  if (proto === PROTO.STATUS) {
    if (c.length < 3) throw new ProtocolError('status too short');
    msg.info = terminalInfo(c[0]); msg.acc = msg.info.acc; msg.charging = msg.info.charging; msg.gpsTracking = msg.info.gpsTracking;
    msg.voltageLevel = c[1]; msg.gsmSignal = c[2];
    if (c.length >= 4 && c[3]) msg.alarm = ALARMS[c[3]] || null;
    if (!msg.alarm && msg.info.alarm) msg.alarm = msg.info.alarm;
    return msg;
  }
  if (proto === PROTO.HEARTBEAT) {
    if (c.length < 4) throw new ProtocolError('heartbeat too short');
    msg.info = terminalInfo(c[0]); msg.acc = msg.info.acc; msg.charging = msg.info.charging; msg.gpsTracking = msg.info.gpsTracking;
    msg.voltage = c.readUInt16BE(1) / 100; msg.gsmSignal = c[3];
    if (msg.info.alarm) msg.alarm = msg.info.alarm;
    return msg;
  }
  if (proto === PROTO.TIME_REQUEST) return msg;
  if (proto === PROTO.INFO) {
    if (c.length >= 1) {
      msg.subType = c[0];
      if (c[0] === 0x00 && c.length >= 3) msg.voltage = c.readUInt16BE(1) / 100;
      else if (c[0] === 0x04) msg.text = c.subarray(1).toString('latin1').replace(/[^\x20-\x7E]/g, '').slice(0, 300);
    }
    return msg;
  }
  if (proto === PROTO.STRING) {
    if (c.length >= 5) msg.text = c.subarray(5).toString('latin1').replace(/[^\x20-\x7E\r\n]/g, '').slice(0, 500);
    return msg;
  }
  if (proto === PROTO.STRING_INFO) {
    if (c.length >= 5) msg.text = c.subarray(5).toString('latin1').replace(/[^\x20-\x7E\r\n]/g, '').slice(0, 500);
    return msg;
  }
  if (proto === PROTO.LBS || proto === PROTO.LBS_2 || proto === PROTO.LBS_4G || proto === PROTO.LBS_PHONE || proto === PROTO.GPS_ADDRESS) {
    msg.lbsOnly = true;   /* cell-tower only: no GPS fix; not stored as a GPS location */
    if (c.length >= 6) msg.time = readDate(c, 0, tz);
    return msg;
  }
  msg.unknown = true;
  return msg;
}

/* What the server must send back for a decoded message (Buffer or null) */
function responseFor(msg, now = new Date()) {
  if (msg.proto === PROTO.TIME_REQUEST) return timeResponse(msg.serial, now);
  if (ACK_TYPES.has(msg.proto)) return ack(msg.proto, msg.serial);
  return null;
}

module.exports = { PROTO, NAMES, GPS_TYPES, ACK_TYPES, ALARMS, crc16, frame, ack, timeResponse, command, decode, responseFor, FrameSplitter, ProtocolError, readDate };
