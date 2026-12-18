/* Central configuration. Every GPS threshold can be changed in server/.env without touching code. */
'use strict';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const num = (name, def, min = 0) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= min ? v : def;
};
const bool = (name, def) => {
  const v = String(process.env[name] || '').trim().toLowerCase();
  return v ? ['1', 'true', 'yes', 'on'].includes(v) : def;
};

const config = {
  env: process.env.NODE_ENV || 'development',
  gps: {
    /* a source counts as "fresh" while its newest fix is younger than this */
    hardwareFreshMs: num('GPS_HARDWARE_FRESH_SECONDS', 60, 1) * 1000,
    phoneFreshMs: num('GPS_PHONE_FRESH_SECONDS', 20, 1) * 1000,
    /* the tracker counts as connected while it has sent ANY packet (heartbeat included) this recently */
    deviceOnlineMs: num('GPS_DEVICE_ONLINE_SECONDS', 300, 10) * 1000,
    /* fixes stamped further in the future than this are rejected as invalid */
    futureToleranceMs: num('GPS_FUTURE_TOLERANCE_SECONDS', 120, 0) * 1000,
    /* re-uploaded (buffered) tracker fixes older than this are ignored */
    maxFixAgeMs: num('GPS_MAX_FIX_AGE_HOURS', 72, 1) * 3600000,
    /* two consecutive fixes implying a faster speed than this are rejected as a GPS jump */
    maxJumpKmh: num('GPS_MAX_JUMP_KMH', 250, 50),
    /* history sampling */
    phoneHistoryMinMs: num('GPS_PHONE_HISTORY_MIN_SECONDS', 5, 0) * 1000,
    unifiedLogMinMs: num('GPS_UNIFIED_LOG_SECONDS', 30, 1) * 1000,
    historyRetentionDays: num('GPS_HISTORY_RETENTION_DAYS', 90, 1)
  },
  alerts: {
    speedLimitKmh: num('SPEED_LIMIT_KMH', 45, 5),
    overspeedCooldownMs: num('OVERSPEED_ALERT_COOLDOWN_SECONDS', 300, 30) * 1000,
    /* over-speed must be sustained: at least this many separate readings over the limit, spanning at least this long */
    overspeedMinSamples: num('OVERSPEED_MIN_SAMPLES', 2, 1),
    overspeedMinMs: num('OVERSPEED_MIN_SECONDS', 15, 0) * 1000,
    /* the incident ends (recovered) once the speed is this far below the limit */
    overspeedHysteresisKmh: num('OVERSPEED_HYSTERESIS_KMH', 5, 0),
    /* unexpected stop: below stillKmh counts as standing, at or above movingKmh as moving; stops within stopRadiusM are expected */
    stillKmh: num('STOPPAGE_STILL_KMH', 3, 0),
    movingKmh: num('STOPPAGE_MOVING_KMH', 8, 1),
    stopRadiusM: num('STOPPAGE_STOP_RADIUS_METERS', 150, 10),
    stoppageOnlyDuringTrip: bool('STOPPAGE_ONLY_DURING_TRIP', true),
    stoppageMs: num('STOPPAGE_ALERT_MINUTES', 10, 0.05) * 60000,
    gpsLostMs: num('GPS_LOST_ALERT_MINUTES', 5, 0.05) * 60000,
    deviceOfflineMs: num('DEVICE_OFFLINE_ALERT_MINUTES', 15, 0.05) * 60000,
    monitorIntervalMs: num('GPS_MONITOR_INTERVAL_SECONDS', 10, 1) * 1000
  },
  emergency: {
    /* a second SOS from the same person within this time, while the first is still open, returns the first one */
    dedupMs: num('SOS_DEDUP_SECONDS', 60, 0) * 1000
  },
  tcp: {
    host: process.env.TCP_HOST || '0.0.0.0',
    port: num('TCP_PORT', 5023, 1),
    idleTimeoutMs: num('TCP_IDLE_TIMEOUT_SECONDS', 600, 30) * 1000,
    maxConnections: num('TCP_MAX_CONNECTIONS', 500, 1),
    maxPerIp: num('TCP_MAX_CONNECTIONS_PER_IP', 50, 1),
    maxPacketsPer10s: num('TCP_MAX_PACKETS_PER_10S', 100, 5),
    loginTimeoutMs: num('TCP_LOGIN_TIMEOUT_SECONDS', 60, 5) * 1000,
    unknownBlockMs: num('TCP_UNKNOWN_DEVICE_BLOCK_SECONDS', 120, 0) * 1000,
    allowedCidrs: String(process.env.TCP_ALLOWED_CIDRS || '').split(',').map(s => s.trim()).filter(Boolean),
    healthHost: process.env.TCP_HEALTH_HOST || '127.0.0.1',
    healthPort: num('TCP_HEALTH_PORT', 5024, 0)
  },
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: num('DB_PORT', 3306, 1),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'saferide',
    ssl: bool('DB_SSL', false),
    sslRejectUnauthorized: bool('DB_SSL_REJECT_UNAUTHORIZED', true),
    sslCa: process.env.DB_SSL_CA || '',
    connectionLimit: num('DB_POOL_SIZE', 10, 1)
  }
};

module.exports = config;
