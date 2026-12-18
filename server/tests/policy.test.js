/* Unit tests for the location access policy (lib/access.js) and the parent redaction (lib/gps-store.js). No database. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../lib/config');
const { GpsStore } = require('../lib/gps-store');
const { viewFor } = require('../lib/access');
const { FLEET } = require('../lib/fleet');

const store = new GpsStore(null, config);
const now = Date.now();
function state({ trip = null, lastTripEndedAt = null, busId = 1 } = {}) {
  return store.buildState({ id: busId, bus_number: 'GBA895', route_id: 1, route_code: 'GBA-895', lat: 32.5, lng: 74.0, location_recorded_at: now - 1000,
    last_seen: now - 1000, gps_source_mode: 'auto', driver: 'Saim Bilal', colour: 'Yellow', tracking_method: 'phone',
    trip_id: trip ? 7 : null, trip_type: trip, trip_started_at: trip ? now - 60000 : null, last_trip_ended_at: lastTripEndedAt },
  { phone: { lat: 32.5, lng: 74.0, speed_kmh: 30, recorded_at: now - 1000, received_at: now - 900, sharing: 1, accuracy_m: 5 } }, null, now);
}
const admin = { id: 1, role: 'admin' }, driver = { id: 2, role: 'driver' }, student = { id: 3, role: 'student' };

test('fleet data: two buses, stops as supplied, no coordinates anywhere', () => {
  assert.deepEqual(FLEET.map(f => f.busNumber), ['GBA895', 'GTG70']);
  assert.equal(FLEET[0].stops.length, 15); assert.equal(FLEET[1].stops.length, 20);
  assert.equal(FLEET[0].tracker, null); assert.equal(FLEET[1].tracker.imei, '865023073370427');
  assert.ok(!JSON.stringify(FLEET).match(/"lat"|"lng"/));
});

test('admin sees every bus with coordinates, trip or not', () => {
  const v = viewFor(store, state(), admin, null);
  assert.deepEqual([v.lat, v.freshness, v.trip.active], [32.5, 'live', false]);
});

test('driver sees only their own bus', () => {
  assert.equal(viewFor(store, state(), driver, 1).lat, 32.5);
  assert.equal(viewFor(store, state(), driver, 2), null);
});

test('parent: hidden before a trip, visible during, hidden after with the trip-ended message', () => {
  const before = viewFor(store, state(), student, 1);
  assert.deepEqual([before.lat, before.lng, before.speed, before.recordedAt, before.locationHidden, before.message], [null, null, null, null, true, 'Bus has not started its trip.']);
  assert.equal(before.phone.lat, undefined); assert.equal(before.phone.accuracy, undefined); assert.equal(before.hardware.lat, undefined);
  const during = viewFor(store, state({ trip: 'regular' }), student, 1);
  assert.deepEqual([during.lat, during.freshness, during.trip.active], [32.5, 'live', true]);
  const after = viewFor(store, state({ lastTripEndedAt: now - 60000 }), student, 1);
  assert.equal(after.lat, null); assert.match(after.message, /trip has ended/);
  assert.equal(viewFor(store, state({ trip: 'regular' }), student, 2), null, 'another bus: nothing');
});

test('freshness: live / stale / unavailable', () => {
  const stale = store.buildState({ id: 1, bus_number: 'X', lat: 32.5, lng: 74, location_recorded_at: now - 3600000, last_seen: now - 3600000, location_source: 'phone' }, {}, null, now);
  assert.equal(store.view(stale, true).freshness, 'stale');
  const none = store.buildState({ id: 1, bus_number: 'X' }, {}, null, now);
  assert.equal(store.view(none, true).freshness, 'unavailable');
});

test('alert thresholds are configurable and sane by default', () => {
  const a = config.alerts;
  assert.ok(a.overspeedMinSamples >= 2 && a.overspeedMinMs >= 10000, 'one stray reading never raises over-speed by default');
  assert.equal(a.stoppageOnlyDuringTrip, true);
  assert.ok(config.emergency.dedupMs > 0);
});
