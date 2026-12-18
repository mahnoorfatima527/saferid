# What changed in version 3 (production completion)

## Fleet and data
* Exactly two buses: **GBA895** (Yellow, Saim Bilal, conductor Syed Abdullah, phone GPS only) and **GTG70** (White,
  Atif Nawaz, J16 tracker primary + phone backup), with all 15 / 20 stops in the supplied order and no invented
  coordinates (stop positions can be entered later by the office). The three sample buses and their sketched routes are
  removed from the database, the base schema, the dashboards and the map. J16 865023073370427 is assigned to GTG70.

## New
* **Student assignment:** bus + stop chosen at sign-up and validated on the server; locked afterwards; change requests
  (one pending at a time) with admin approve / reject and notifications; admin direct correction; full history.
* **Driver accounts by the office only** (`POST /api/drivers`, `npm run provision-drivers`, reset password); public
  sign-up is for students only. Each driver controls only their own bus (checked on the server).
* **Trips:** START / END TRIP with type (regular, fuel, workshop, other + description), start/end position and source,
  one active trip per bus, admin trip history and "end forgotten trip"; parents notified on start and end.
* **Parent location privacy on the server:** a student/parent account receives coordinates only for their own bus and
  only during an active trip, on every endpoint (`/live`, `/buses/live`, `/buses/:id/live`).
* **Manual SOS:** red button with incident type and confirmation; stored first (idempotent client key, double-press
  protection), with the driver, bus, trip, time and the best available location; admin portal shows a full-screen alert
  with a **repeating alarm** until acknowledged; stays visible until resolved; nothing is deleted; works without a trip;
  driver sees the office's acknowledgement.
* **Automatic alerts with a lifecycle:** status active / acknowledged / recovered / resolved, occurrence counting
  instead of duplicates, recovery recorded when the condition clears, a new incident when it comes back; over-speed now
  needs sustained readings; unexpected stop needs an active trip and prior movement; GPS lost considers the trip.
* **Live / stale / unavailable** status on every location; source-switch history (`gps_source_events`).
* **In-app notifications** (bell on every dashboard) for trips, requests, decisions, SOS acknowledgement, replies;
  push and SMS are reported as not configured when they are not.
* **Vercel API:** the same Express API runs as a Vercel function (`api/index.js`); the website is built into `dist/`;
  `server/worker.js` runs the monitor on the VPS next to the TCP service; local Vercel stand-in for tests.

## Fixed
| Problem in version 2 | Effect | Fix |
|---|---|---|
| `/api/live` and `/api/buses/live` returned every bus to every signed-in user | parents could follow any bus at any time | access rule in `lib/access.js` on every location endpoint |
| SOS / over-speed / call used the bus label sent by the browser | a user could raise alerts for another bus | bus taken from the account |
| Alert SMS to students included a Google Maps link | location sent to parents outside a trip | links only to admins |
| Students could change their own stop (`PATCH /me/route`) and only stops 0–3 existed | | locked; real stop rows |
| The driver page started GPS sharing (and the permission prompt) on page load | | only on "Start sharing" or START TRIP; silent resume during a trip if permission is already granted |
| One over-speed reading raised an alert; alerts could not be acknowledged or resolved | false alerts, no workflow | sustained rule, lifecycle |
| "Clear stored alerts" deleted the whole alert history | history lost | keeps open alerts and all SOS; removes only old resolved records |
| `js/config.js` sent pages on any non-3000 localhost port to port 3000 | API unreachable when the server ran on another port | only Live Server / Vite ports redirect |
| The schematic map drew stops of real routes on an invented curve | fake map | no sketch without real stop coordinates |
| Web push silently generated a new key on read-only hosts (Vercel) | phones stopped receiving | `VAPID_PRIVATE_JWK` required there; status reported |
| `server/add_gba895.sql` (non-idempotent ALTER) | failed when run twice | replaced by migration 006 |

---

# What changed in version 2

## Existing bugs found and fixed
| Problem in the supplied project | Effect | Fix |
|---|---|---|
| `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` in `server.js` (MariaDB-only syntax) | On MySQL 8 the server **exited at start** with "Database setup failed" (reproduced on MySQL 8.0.46) | `server/lib/migrate.js`: MySQL 8 compatible, idempotent migrations |
| `JWT_SECRET` in `server/.env` was the placeholder from `.env.example` | Anyone could forge an admin token | Server refuses short/placeholder secrets; README shows how to generate one |
| `js/pages/admin.js` calls `SRF.reply`, `js/pages/student.js` calls `SRF.myComplaints`, `SRF.editComplaint`, `SRF.list('myComplaints')` – none existed in `js/api.js` | Admin "Send reply" threw an error; students never saw their complaints, edit button or office replies | Added the missing API helpers |
| Service worker registered as `sw.js` but the file is `js/sw.js` | Phone push notifications never registered (404) | Registers `js/sw.js` and waits for its own registration |
| Bus position on the maps was the live fix *projected onto hard-coded sample route lines*; buses without a sample line (e.g. GBA895) were never drawn, a bus with no data was drawn at the start of its route | Map could show a position that was never received | `js/livemap.js`: marker only at received coordinates; "No location received yet" / "Last known" states |
| Dashboards used the three hard-coded sample buses (Bus 12/07/21, fake driver names) | Real buses such as GBA895 could not be selected or assigned | Buses, routes and stops are loaded from the database (`/api/buses`) |
| Admin "Alert rules" settings were a local preview not connected to anything; student "Your alerts" panel was static text with filter buttons that did nothing | Non-functional UI | Alert rules show the server's real thresholds; student alerts list the bus's real alerts with working filters |
| The student "running on time" chip never changed | Misleading status | Shows live / not live / no location |
| `nav.js` waits for an `sr-user` event that was never sent | Student profile never refreshed | Event is sent after sign-in data arrives |
| `/api/live` and over-speed alerts trusted the phone only; over-speed could repeat every 30 s per phone | Duplicate alerts | Server-side detection from the selected source with cooldown; duplicate reports ignored |
| `X-Forwarded-For` used for rate limiting without a proxy | Limits could be bypassed by a forged header | Only used when `TRUST_PROXY` is set |
| Express served the whole project folder (only `/server` blocked) | README and scripts in the project root were reachable over HTTP | Allow list: pages, `css/`, `js/`, `assets/` only |
| `nodemailer` 6.x had known vulnerabilities (`npm audit`: 1 high) | – | Upgraded to nodemailer 10 (Node 20+) |
| Exposed secrets and a personal-data database dump in the ZIP | see docs/SECURITY.md | Removed from the delivery; rotation list provided |

## New
* GPS TCP service for the J16 / GT06 protocol (`server/tcp/gps-tcp-server.js`, `server/lib/gt06.js`).
* Dual GPS with tracker priority and phone fallback (`server/lib/select-source.js`, `server/lib/gps-store.js`).
* GPS monitor: source re-selection, over-speed, unexpected stoppage, GPS lost, tracker offline, invalid data, tracker SOS /
  power cut / tamper alarms – each raised once per condition (`server/lib/monitor.js`).
* GPS device management (Admin › GPS devices), unknown-device list, device history and connection log, clock time zone.
* Bus management: add buses in live mode, per-bus GPS device, tracking status, last location, student count, source pinning.
* Driver: start/stop phone sharing, permission and GPS status, coordinates and accuracy, tracker status, selected source.
* Student: selected source, last update, last-known and no-location states; ETA only when the route's stops are known.
* Separate tracker, phone and unified histories; API documentation; deployment files (Vercel, Docker Compose + Caddy,
  PM2, systemd); unit and integration tests; tracker simulator for demonstrations (labelled test data).

## Removed from the delivered ZIP
`server/.env`, `.env.local`, `.vercel/`, `server/vapid.json`, `server/saferide_backup.sql` (secrets / personal data),
`server/test sms.js` (duplicate of `test-sms.js`), `server/patch.js` (one-off patcher for an older `server.js`),
`js/gmap.js` and the three inline OpenStreetMap scripts (replaced by `js/livemap.js`), `js/create-admin.js` and
`js/webpush.js` (server code in the public folder; now `server/create-admin.js` and `server/lib/webpush.js`).
