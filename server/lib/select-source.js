/* Dual GPS source selection (pure functions, unit tested in tests/select-source.test.js).
 *
 * Rules (in this order, deterministic, no random switching):
 *  1. hardware fix is fresh                         -> hardware            (primary source)
 *  2. hardware missing/stale, phone fix is fresh     -> phone               (automatic fallback)
 *  3. hardware becomes fresh again                   -> hardware            (automatic recovery: rule 1 wins again)
 *  4. neither fresh                                  -> newest known fix, status "last_known", original timestamp kept
 *  5. nothing ever received                          -> status "none"
 *  A location is always one source's own fix: coordinates of the two sources are never mixed.
 *  The admin can pin a bus to one source with gps_source_mode = 'hardware' | 'phone' (default 'auto').
 */
'use strict';

function isFresh(fix, now, maxAgeMs, futureToleranceMs) {
  if (!fix || fix.recordedAt == null) return false;
  const age = now - fix.recordedAt;
  return age <= maxAgeMs && age >= -futureToleranceMs;
}

/* fix: { source, lat, lng, speed, heading, recordedAt, receivedAt, sharing } */
function selectSource({ hardware, phone, lastKnown, now, cfg, mode = 'auto', deviceOnline = true }) {
  const hwFresh = !!hardware && deviceOnline !== false && isFresh(hardware, now, cfg.hardwareFreshMs, cfg.futureToleranceMs);
  const phFresh = !!phone && phone.sharing !== false && isFresh(phone, now, cfg.phoneFreshMs, cfg.futureToleranceMs);
  const useHw = mode !== 'phone', usePh = mode !== 'hardware';

  if (useHw && hwFresh) return { status: 'live', source: 'hardware', fix: hardware, reason: mode === 'hardware' ? 'pinned to tracker' : 'tracker fix is fresh' };
  if (usePh && phFresh) return { status: 'live', source: 'phone', fix: phone,
    reason: mode === 'phone' ? 'pinned to phone' : (hardware ? 'tracker fix is stale, using phone' : 'no tracker fix, using phone') };

  /* nothing live: newest fix we have ever seen, with its own timestamp and source */
  const cands = [hardware, phone, lastKnown].filter(f => f && f.recordedAt != null && f.lat != null && f.lng != null
    && f.recordedAt - now <= cfg.futureToleranceMs);
  if (!cands.length) return { status: 'none', source: null, fix: null, reason: 'no location received yet' };
  cands.sort((a, b) => b.recordedAt - a.recordedAt);
  return { status: 'last_known', source: cands[0].source || null, fix: cands[0], reason: 'no fresh source' };
}

/* Tracker status shown on the dashboards: online | no_fix | offline | not_installed | disabled */
function hardwareStatus({ device, hardware, now, cfg }) {
  if (!device) return 'not_installed';
  if (!device.isActive) return 'disabled';
  if (isFresh(hardware, now, cfg.hardwareFreshMs, cfg.futureToleranceMs)) return 'online';
  const seen = device.lastSeenAt != null && now - device.lastSeenAt <= cfg.deviceOnlineMs;
  if (!seen || device.connectionStatus !== 'online') return 'offline';
  return 'no_fix';     /* connected and talking (heartbeats) but no fresh fixed position */
}

function phoneStatus({ phone, now, cfg }) {
  return phone && phone.sharing !== false && isFresh(phone, now, cfg.phoneFreshMs, cfg.futureToleranceMs) ? 'active' : 'inactive';
}

/* Validation shared by both ingestion paths. Returns null when OK, else a short reason. */
function invalidReason(fix, now, cfg, previous) {
  const { lat, lng, recordedAt } = fix;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'coordinates not numeric';
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return 'coordinates out of range';
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return 'coordinates are 0,0';
  if (!Number.isFinite(recordedAt)) return 'missing timestamp';
  if (recordedAt - now > cfg.futureToleranceMs) return 'timestamp is in the future (check the tracker time zone)';
  if (now - recordedAt > cfg.maxFixAgeMs) return 'timestamp too old';
  if (fix.speed != null && (!Number.isFinite(fix.speed) || fix.speed < 0 || fix.speed > 300)) return 'speed out of range';
  if (previous && previous.lat != null && Math.abs(recordedAt - previous.recordedAt) >= 1000) {
    const km = haversineMeters(previous.lat, previous.lng, lat, lng) / 1000;
    const h = Math.abs(recordedAt - previous.recordedAt) / 3600000;
    if (km > 1 && km / h > cfg.maxJumpKmh) return 'impossible jump (' + Math.round(km / h) + ' km/h)';
  }
  return null;
}

function haversineMeters(a, b, c, d) {
  const R = 6371000, r = Math.PI / 180, dl = (c - a) * r, dg = (d - b) * r;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dg / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function isValidImei(s) {
  s = String(s || '');
  if (!/^\d{15}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) { let d = +s[14 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  return sum % 10 === 0;
}

module.exports = { selectSource, hardwareStatus, phoneStatus, invalidReason, isFresh, haversineMeters, isValidImei };
