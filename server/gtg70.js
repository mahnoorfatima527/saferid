/* GTG70 (White bus): the one bus SafeRide tracks. Stops, tracking rules and arrival-alert rules.
   If you change the stops here, change the same list in js/gtg70.js. */
const STOPS = ['Banth (Nawab Marque)', 'Area Gate', 'Ram Talai Chowk', 'Larri Adda', 'GTS Chowk', 'Eid Gah', 'Jattu aqall',
  'Service Mor', 'Shadman colony', 'Usman Plaza', 'Jail Chowk', 'Taimoor Chowk', 'Airport Chowk', 'Model Town',
  'Purani Chungi', 'Kachehri Chowk', 'Bakar Khana Pulli', 'Beo Wali', 'Sook Kalan', 'Kala Chak'];
const BUS = { number: 'GTG70', colour: 'White', route: 'GTG-70', driver: 'Atif Nawaz', driverPhone: '', conductor: 'Syed Abdullah', conductorPhone: '03244567156' };

/* Arrival alerts are sent only inside these two windows (Pakistan time). Change them in .env if college hours change. */
const mins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const range = (v, d) => String(v || d).split('-').map(mins);
const MORNING = range(process.env.ALERT_MORNING, '06:00-09:00');
const EVENING = range(process.env.ALERT_EVENING, '13:45-16:30');
/* The evening trip runs the stops in the opposite order (college to home). Set EVENING_REVERSE=0 if it does not. */
const EVENING_REVERSE = process.env.EVENING_REVERSE !== '0';

const ARRIVE_M = 150;       /* this close to a stop counts as "reached" */
const ALERT_MIN = 10;       /* alert when the bus is this many minutes away (or one stop before) */
const ROAD_FACTOR = 1.3;    /* roads are longer than straight lines */
const MIN_KMH = 20;         /* slowest average speed assumed for the arrival time */
const FRESH_MS = 90000;     /* a position older than this is not live */
const MOVING_KMH = 3;

/* Pakistan is UTC+5 all year; the cloud server clock is UTC */
function clock(now) {
  const d = new Date(now + 5 * 3600000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const window = m >= MORNING[0] && m < MORNING[1] ? 'am' : m >= EVENING[0] && m < EVENING[1] ? 'pm' : null;
  const half = window || (m < 12 * 60 ? 'am' : 'pm');
  return { window, key: d.toISOString().slice(0, 10) + '-' + half + (window ? '' : '-x'), reverse: half === 'pm' && EVENING_REVERSE };
}
/* stop numbers (0..19) in the order the bus visits them */
const order = reverse => { const o = STOPS.map((_, i) => i); return reverse ? o.reverse() : o; };
function metres(a, b) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}
const has = s => !!s && s.lat != null && s.lng != null;

/* reached = position (in run order) of the last stop the bus got to, -1 before the first */
function advance(reached, pos, stops, ord) {
  /* a trip starts in the first half of the route, so a bus parked near the far end does not mark every stop as passed */
  const to = Math.min(ord.length - 1, reached < 0 ? 9 : reached + 6);
  for (let k = reached + 1; k <= to; k++) if (has(stops[ord[k]]) && metres(pos, stops[ord[k]]) <= ARRIVE_M) return k;
  return reached;
}
/* position (in run order) of the next stop; null when unknown or the route is finished */
function nextPos(reached, pos, stops, ord) {
  if (reached >= 0) return reached + 1 < ord.length ? reached + 1 : null;
  if (!pos) return null;
  let best = null, at = Infinity;
  ord.forEach((i, k) => { if (has(stops[i])) { const d = metres(pos, stops[i]); if (d < at) { at = d; best = k; } } });
  return best;
}
/* minutes until the bus reaches run position k, or null when it cannot be worked out */
function eta(k, reached, pos, speed, stops, ord) {
  const n = nextPos(reached, pos, stops, ord);
  if (n == null || !pos || k < n || !has(stops[ord[k]]) || !has(stops[ord[n]])) return null;
  let d = metres(pos, stops[ord[n]]), from = stops[ord[n]];
  for (let j = n + 1; j <= k; j++) if (has(stops[ord[j]])) { d += metres(from, stops[ord[j]]); from = stops[ord[j]]; }
  return Math.max(1, Math.ceil(d * ROAD_FACTOR / 1000 / Math.max(speed || 0, MIN_KMH) * 60));
}
/* should the student whose stop is at run position k be alerted now? returns null or { minutes, previous } */
function alertFor(k, reached, pos, speed, stops, ord) {
  if (reached >= k) return null;                       /* already there or passed */
  const minutes = eta(k, reached, pos, speed, stops, ord);
  const oneBefore = k > 0 && reached === k - 1;        /* e.g. bus at Area Gate, student at Ram Talai Chowk */
  if (!oneBefore && !(minutes != null && minutes <= ALERT_MIN)) return null;
  return { minutes, previous: k > 0 ? STOPS[ord[k - 1]] : null };
}
const alertText = a => a.minutes != null ? 'ALERT!!! Bus will be at your stop in ' + a.minutes + ' minute' + (a.minutes === 1 ? '' : 's')
  : 'ALERT!!! Bus will be at your stop shortly (it has reached ' + a.previous + ')';

module.exports = { STOPS, BUS, clock, order, metres, advance, nextPos, eta, alertFor, alertText, FRESH_MS, MOVING_KMH, ALERT_MIN };