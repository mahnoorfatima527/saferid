/* Who may see which bus, enforced on the server for every location endpoint.
 *   admin   : every bus, always, with tracker details.
 *   driver  : only the bus assigned to them (buses.driver_id), always (they are on it).
 *   student : (student / parent account) only their assigned bus, and its coordinates ONLY while that bus has an
 *             active trip. Before START TRIP and after END TRIP the location fields are removed from the response. */
'use strict';
const { redact } = require('./gps-store');

async function busIdForUser(db, user) {
  if (!user) return null;
  if (user.role === 'driver') { const [[b]] = await db.query('SELECT id FROM buses WHERE driver_id=? ORDER BY id LIMIT 1', [user.id]); return b ? b.id : null; }
  if (user.role === 'student') { const [[s]] = await db.query('SELECT bus_id FROM students WHERE user_id=?', [user.id]); return s && s.bus_id ? s.bus_id : null; }
  return null;
}

const TRIP_ENDED = 'The trip has ended. Live location is shown again when the driver starts the next trip.';
const NOT_STARTED = 'Bus has not started its trip.';

/* One bus's state -> what this user may receive (null = nothing at all). */
function viewFor(store, st, user, ownBusId) {
  if (user.role === 'admin') return store.view(st, true);
  if (st.bus.id !== ownBusId) return null;
  const v = store.view(st, false);
  if (user.role === 'driver') return v;
  if (user.role === 'student') return st.bus.trip ? v : redact(v, st.bus.lastTripEndedAt && Date.now() - st.bus.lastTripEndedAt < 12 * 3600000 ? TRIP_ENDED : NOT_STARTED);
  return null;
}

/* States this user may see (admin: all, others: their own bus) */
async function visibleStates(db, store, user, now = Date.now()) {
  if (user.role === 'admin') return { states: await store.loadStates(null, now), ownBusId: null };
  const own = await busIdForUser(db, user);
  if (!own) return { states: [], ownBusId: null };
  return { states: await store.loadStates([own], now), ownBusId: own };
}

module.exports = { busIdForUser, viewFor, visibleStates, NOT_STARTED, TRIP_ENDED };
