# SafeRide API

Base URL: `https://<your-site>/api` (Vercel function or VPS API; locally `http://localhost:3000/api`). JSON in and out.
Authentication: `Authorization: Bearer <token>` from `POST /api/login` (JWT, 12 h). Roles: `admin`, `driver`, `student`.
Errors: `400` invalid input, `401` not signed in, `403` wrong role, `404`, `409` conflict, `429` rate limited, `500`.
Times are milliseconds since 1970 (UTC) unless noted.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{ok, db, uptimeS, version, runtime}`; 503 when the database is unreachable (Vercel: 503 `not_configured` without `JWT_SECRET`) |
| GET | `/public-config` | `{mapsKey, speedLimit, hardwareFreshS, phoneFreshS, pushConfigured}` (browser-safe values only) |
| GET | `/public/routes` | buses for the sign-up form: `[{id, busNumber, colour, routeCode, stops:[{id, order, name}]}]` – no coordinates, no phone numbers; 120 / 10 min per IP |
| POST | `/login` | `{username,password}` → `{token, role, name}`; 30/15 min per IP, 10/15 min per username |
| POST | `/signup` | **students only**: `{role:'student', name, father, cnic, phone, email, dept, roll, photo, busId, stopId}`; the stop must be on that bus's route (400 `stop_not_on_bus`); `role:'driver'` → 403 `drivers_by_admin`; 10/h per IP |
| POST | `/alerts` | `{type:'reset', who, phone}` password-reset request (no sign-in) |
| GET | `/alert-number`, `/push/key` | SMS sender number, Web Push public key |

## Signed in (any role)
| Method | Path | Notes |
|---|---|---|
| GET | `/me` · POST `/me/password` | profile · change password |
| GET | `/me/stops` | the student's route stops (read-only, `locked:true`) |
| PATCH | `/me/route` | **always 403 `assignment_locked`** – changes go through `/assignment-requests` |
| GET | `/live` | existing, keyed by route code, **with the access rule below** (a parent gets `{}` outside an active trip) |
| GET | `/buses` | buses with route code, colour, tracking method, driver, conductor, device id, student count and stops `{id, order, name, lat|null, lng|null}`; IMEI and phone numbers for admin only |
| GET | `/buses/live` | unified location (object below) for the buses this user may see |
| GET | `/buses/:id/live` | one bus; 403 `not_your_bus` for another bus |
| POST | `/alerts` | `{type:'call'|'spd', lat, lng, speed}` – the bus is taken from the account (driver's bus / student's bus), never from the request; `type:'sos'` creates a manual emergency (same as `POST /emergencies`) |
| GET | `/alerts/feed?since=<id>` | new alert ids for the sound (admin: all types; driver: own bus; parent: own bus over-speed during an active trip only) |
| GET | `/alerts/mine` | last 30 alerts of the student's / driver's bus, no coordinates |
| GET | `/notifications` · POST `/notifications/read` | in-app notifications `{unread, items:[{id, kind, title, body, push, at, readAt}]}` · mark `{ids}` (or all) read |
| GET | `/trips/current` | admin: all active trips; driver: own bus `{trip, bus}`; student: own bus trip without coordinates |

### Who may see a bus's location (server/lib/access.js)
| Role | Buses | Coordinates |
|---|---|---|
| admin | all | always |
| driver | own bus (`buses.driver_id`) | always |
| student / parent | own assigned bus | **only while that bus has an active trip**; otherwise the object has `lat/lng/speed/recordedAt = null`, `locationHidden: true` and `message` ("Bus has not started its trip." / "The trip has ended…") |
History, bus records, devices, alerts, emergencies and source events are admin-only.
| POST | `/complaints` · GET `/complaints/mine` · PATCH `/complaints/:id` | complaints (edit within 10 min) |
| POST | `/push/subscribe` | Web Push subscription |

### Unified location object (`/buses/live`, `/buses/:id/live`)
```json
{ "id": 4, "busNumber": "GTG70", "routeCode": "GTG-70", "driver": "Atif Nawaz", "mode": "auto",
  "colour": "White", "trackingMethod": "tracker_with_phone_backup", "trip": { "active": true, "id": 12, "type": "regular", "startedAt": 0 },
  "status": "live | last_known | none", "freshness": "live | stale | unavailable", "source": "hardware | phone | null", "reason": "tracker fix is fresh",
  "lat": 32.567967, "lng": 74.099215, "speed": 22, "heading": 90, "recordedAt": 1797448800000, "receivedAt": 1797448800412,
  "hardware": { "status": "online | no_fix | offline | not_installed | disabled", "installed": true, "lastSeenAt": 0, "lastFixAt": 0,
                "lat": 0, "lng": 0, "speed": 0, "satellites": 11, "acc": true,
                "deviceId": 1, "imei": "…", "label": "…", "connection": "online", "voltage": 12.0, "gsmSignal": 4 },
  "phone": { "status": "active | inactive", "sharing": true, "lastAt": 0, "lat": 0, "lng": 0, "speed": 0, "accuracy": 8 } }
```
`speed` is `null` unless live. Fields after `acc` in `hardware`, and `driverPhone`, are returned to admins only.

## Driver
| Method | Path | Notes |
|---|---|---|
| POST | `/location` | phone GPS for the driver's **own** bus: `{lat, lng, speed, heading, accuracy, ts, on:true}` → `{ok, stored, selected, status}`. `ts` = the phone's fix time (accepted if within −10 min…+30 s). `{on:false}` stops phone sharing only. Invalid → 400 `{reason}`. Max 4 per 2 s |
| POST | `/trips/start` | `{type:'regular'|'fuel'|'workshop'|'other', description? (other), lat?, lng?, ts?}` → `{trip, notified, locationRecorded}`; start position = the phone fix if valid and recent, else the bus's live source, else none. 409 `trip_active` (with the trip). Parents of the bus are notified |
| POST | `/trips/end` | `{lat?, lng?, ts?}` → completed trip; parents lose location access at once and are notified. 409 `no_active_trip`. Tracker ingestion continues |
| GET | `/trips` | the driver's own bus history |

## Driver or student (manual SOS)
| Method | Path | Notes |
|---|---|---|
| POST | `/emergencies` | `{incidentType:'accident'|'security'|'flat_tyre'|'breakdown'|'medical'|'other', note?, lat?, lng?, accuracy?, ts?, clientKey}` → 201 `{id, emergency, locationRecorded, locationSource, notified}`. The bus comes from the account. Same `clientKey` again → 200 same `id`, `duplicate:true`; a second SOS by the same person within `SOS_DEDUP_SECONDS` while the first is open → the first. Works with or without a trip. 10 per 10 min |
| GET | `/emergencies/mine` | the reporter's own SOS with their status (acknowledged / resolved) |

## Student
| Method | Path | Notes |
|---|---|---|
| GET | `/me/assignment` | `{busId, busNumber, stopId, stopOrder, stopName, locked:true, pending, lastDecision}` |
| POST | `/assignment-requests` | `{busId, stopId, reason?}` → 201; 400 `same_assignment` / `stop_not_on_bus`; 409 `pending_exists`. Admins notified |
| GET | `/assignment-requests/mine` · POST `/assignment-requests/:id/cancel` | own requests · cancel a pending one |
| GET | `/me/assignment-history` | own assignment changes |

## Admin
| Method | Path | Notes |
|---|---|---|
| GET | `/requests` · POST `/requests/:id/approve` · POST `/requests/:id/decline` | sign-up requests |
| GET | `/users` · PATCH `/users/:id` | accounts; `{status}`; drivers `{busId:'<routeCode>'|<bus id>}`. Students' bus/stop → 400, use the assignment endpoint |
| POST | `/drivers` | create a driver account `{name, phone, username, busId?}` → 201 `{id, username, password}` (password shown once) |
| POST | `/drivers/:id/reset-password` | → `{username, password}` (shown once) |
| PUT | `/students/:userId/assignment` | direct correction `{busId, stopId, note?}` (`busId:null` = unassign); recorded and the student is notified |
| GET | `/assignment-requests?status=pending|approved|rejected|cancelled|all` | with current and requested bus/stop |
| POST | `/assignment-requests/:id/approve` · `/reject` | `{note?}`; approve updates the assignment; reject keeps it; student notified; 409 `not_pending` |
| GET | `/students/:userId/assignment-history` · `/assignment-history` | one student · everyone (newest first) |
| GET | `/trips?busId=&status=&type=&limit=` · POST `/trips/:id/end` | trip history · end a forgotten trip `{note}` |
| GET | `/emergencies?status=open|active|acknowledged|resolved|all` | manual SOS with location, driver phone, trip |
| POST | `/emergencies/:id/acknowledge` · `/resolve` | acknowledge (stops the alarm, stays open) · resolve `{note?}`; 409 `already_resolved` |
| GET | `/alerts?status=open|active|acknowledged|recovered|resolved|all` | automatic alerts with `status`, `occurrences`, `lastSeenAt`, `recoveredAt`, acknowledged/resolved by + note |
| POST | `/alerts/:id/acknowledge` · `/resolve` | `{note?}`; 409 `already_resolved` |
| DELETE | `/alerts` | removes only password-reset requests older than 7 days and resolved/recovered alerts older than `ALERT_HISTORY_DAYS`; never emergencies |
| GET | `/buses/:id/source-events` | source switching / recovery history |
| PATCH | `/stops/:id` | `{lat, lng}` (or both `null`) – stop coordinates entered by the office |
| GET/DELETE | `/complaints` · DELETE `/complaints/:id` · POST `/complaints/:id/reply` | complaints |
| GET/DELETE | `/buslog` | unified "Bus records" (latest 200, with `source`) |
| POST | `/buses` | `{busNumber, routeCode, routeName?}` → creates route + bus; 409 `bus_exists` / `route_in_use` |
| PATCH | `/buses/:id` | `{busNumber}`, `{availability, reason}`, `{mode}` |
| PUT | `/buses/:id/gps-source` | **GPS source selection**: `{mode:'auto'|'hardware'|'phone'}` → `{selected, status}` |
| GET | `/buses/:id/history?source=hardware|phone|unified&limit=&from=&to=` | separate histories (newest first, max 5000) |
| GET | `/devices` | trackers with `status` (`online`, `no_fix`, `offline`, `never_connected`, `disabled`), last communication, last fix, voltage, GSM, ACC, last alarm |
| POST | `/devices` | register `{imei, label?, model?, firmware?, simNumber?, busId?, tzOffsetMinutes?, active?, force?}`; IMEI must be 15 digits with a valid check digit; 409 `imei_exists`, 409 `bus_has_device` (send `force:true` to move the other tracker off that bus) |
| GET/PATCH/DELETE | `/devices/:id` | details / change (assign `busId`, `null` to unassign, `active`, `tzOffsetMinutes`, …) / remove (history kept) |
| GET | `/devices/:id/history?limit=&from=&to=` | tracker fixes |
| GET | `/devices/:id/events` | connection log: login, disconnect, rejected, alarm, parse_error, invalid_gps, message, changed |
| GET | `/devices/unknown` | IMEIs that tried to connect without being registered/active |
| GET | `/gps/config` | thresholds in use |

## GPS tracker ingestion (TCP, not HTTP)
`<server>:5023` (`TCP_PORT`), GT06 binary protocol. Not reachable through the HTTP API on purpose. See
`server/tcp/gps-tcp-server.js` and docs/HARDWARE_VERIFICATION.md. Health: `http://127.0.0.1:5024/` on the server.
