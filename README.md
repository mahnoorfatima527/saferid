# SafeRide – College Transport Management System (version 3)

SafeRide runs the college's **two buses** for the transport office, the drivers and the students / parents:

| Bus | Colour | Driver | Conductor | GPS |
|---|---|---|---|---|
| **GBA895** | Yellow | Saim Bilal · 03110486385 | Syed Abdullah · 03244567156 | driver's mobile GPS only (no tracker fitted) |
| **GTG70** | White | Atif Nawaz · 03016363945 | – | J16 tracker (IMEI 865023073370427) primary, driver's phone as backup |

Both routes are stored with every stop in the exact order supplied (15 and 20 stops). **No stop coordinates are stored**:
the office enters them later (Admin › Buses and crew › Stops) and nothing in SafeRide guesses them.

What each person can do:
* **Students / parents** sign up with their bus and stop. After approval the assignment is locked; changes go through a
  request that the office approves or rejects. They see their bus **only during an active trip**.
* **Drivers** (accounts created by the office) control only their own bus: START / END TRIP with a trip type, phone GPS
  sharing, a red **SOS** button with confirmation, and the tracker / phone status.
* **The transport office** sees both buses at all times, gets a **repeating alarm** for every SOS until acknowledged,
  handles automatic tracker / GPS alerts (acknowledge, resolve, recovery history), trips, students, change requests,
  drivers, the J16 tracker and stop coordinates.

## Layout
```
index.html signup.html about.html student.html driver.html admin.html   the website
css/ js/ assets/                     js/api.js = API calls, js/pages/* = one file per dashboard, js/inbox.js = notifications
api/index.js                         Vercel serverless function = the whole HTTP API (server/app.js)
server/app.js                        the API (Express): auth, trips, SOS, assignments, privacy rules, alerts, notifications
server/server.js                     API server for a VPS / local use (also serves the website, runs the monitor)
server/worker.js                     GPS monitor + automatic alerts as a separate process (when the API is on Vercel)
server/tcp/gps-tcp-server.js         J16 / GT06 tracker TCP listener (always-on process on a VPS)
server/lib/                          gt06 codec, source selection, GPS store, monitor, access rules, notifications,
                                     fleet data (fleet.js), migrations (migrate.js), config
server/routes/                       gps.js, trips.js, emergencies.js, assignments.js
server/tools/                        provision-drivers.js, vapid.js, tracker simulator (TEST data only)
server/tests/                        unit, policy, integration, production-workflow, browser and Vercel-layout tests
database/                            full schema for new installs (generated from the migrations)
deploy/ Dockerfile docker-compose.yml   VPS deployment (Docker + Caddy, PM2 or systemd)
vercel.json .vercelignore scripts/   Vercel deployment (static build + API function)
docs/                                deployment, database, API, security, hardware, testing, viva, troubleshooting
```

## How it fits together
```
 J16 tracker (GTG70) ──TCP 5023, GT06──► GPS TCP service (VPS) ─┐
                                                                  ├─► MySQL ◄── HTTP API (Vercel function or VPS) ◄── website
 Driver phones ──HTTPS /api/location (own bus only)─────────────►┘    ▲                                          (Vercel)
                                                                       └── worker (VPS): source selection, automatic alerts
```
* **Location source per bus.** Tracker fix fresh → tracker; else phone fix fresh → phone; tracker fresh again → tracker.
  Nothing fresh → the last fix, shown as **stale** with its own time; nothing ever → **unavailable**. Both sources run at
  the same time; tracker ingestion never stops (not when a trip ends, not when the phone shares).
* **Privacy.** The server decides who gets coordinates (`server/lib/access.js`): admin = every bus always; driver = own
  bus; student/parent = own bus **only while a trip is active**. Every location endpoint uses the same rule.
* **SOS** is stored first, then notified; the admin portal polls the database, so an SOS sent while the portal was closed
  is there (and alarms) when it opens.

## Run locally
Requirements: **Node.js 20+** (tested on 24.24.0 and 22.23.5), **MySQL 8** (tested on 8.0.46), Google Chrome for the
browser tests.
```bash
# 1. database (new installation) and a MySQL user
mysql -u root -p < database/saferide_full_schema.sql
mysql -u root -p -e "CREATE USER 'saferide'@'localhost' IDENTIFIED BY 'a-strong-password'; GRANT ALL ON saferide.* TO 'saferide'@'localhost';"
# 2. server
cd server
npm ci
cp .env.example .env          # set DB_HOST=localhost, DB_PASSWORD, JWT_SECRET (see the comment in the file), TRUST_PROXY=
npm run migrate               # safe to repeat; upgrades an existing SafeRide database in place
node create-admin.js office 'AStrongPassword1' "Transport Office"
npm run provision-drivers     # creates saim.bilal (GBA895) and atif.nawaz (GTG70); prints each password ONCE
npm start                     # http://localhost:3000  (website + API + monitor)
npm run tcp                   # second terminal: tracker TCP service on port 5023
```
Upgrading the existing SafeRide database: skip step 1 and run `npm run migrate` (it removes the three sample buses,
adds GBA895 and GTG70 with their stops, the new tables and columns, and keeps every account and history row).

Try the tracker without hardware (clearly labelled **simulated** data):
`npm run simulate:tracker -- --count 30 --interval 5`. Phone GPS needs `https://` or `localhost`.

## Deploy (summary)
* **Vercel:** the website (static build) **and** the HTTP API (`api/index.js`).
* **VPS:** the J16 TCP service (port 5023) and the worker (automatic alerts), with `docker compose -f deploy/docker-compose.vps.yml up -d`.
* **MySQL:** a hosted MySQL 8 that both reach over TLS (`DB_SSL=true`).

Vercel cannot keep a TCP listener or a timer running, so those two stay on the VPS. Full steps, environment variables,
migrations, HTTPS, CORS and health checks: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. Pointing the real J16 at your
server: **[docs/HARDWARE_VERIFICATION.md](docs/HARDWARE_VERIFICATION.md)**.

## Tests
```bash
cd server
npm test                 # unit + access-policy tests (no database)
npm run test:integration # API + TCP + MySQL end to end, incl. every workflow of the spec (simulated tracker / phone)
npm run test:browser     # headless Chrome: GPS permission, SOS confirmation, admin alarm, parent privacy, sign-up
npm run test:vercel      # needs "npm ci" in the project root: static build + Vercel function layout
npm run test:all         # everything
```
The integration, browser and Vercel tests need `DB_HOST`, `DB_USER`, `DB_PASSWORD` for a MySQL user that may create
and drop the `saferide_test*` databases. Results: **[docs/TESTING_REPORT.md](docs/TESTING_REPORT.md)**.

## Documentation
[DEPLOYMENT](docs/DEPLOYMENT.md) · [DATABASE](docs/DATABASE.md) · [API](docs/API.md) · [SECURITY](docs/SECURITY.md) ·
[HARDWARE_VERIFICATION](docs/HARDWARE_VERIFICATION.md) · [TESTING_REPORT](docs/TESTING_REPORT.md) ·
[CHANGES](docs/CHANGES.md) · [VIVA_GUIDE](docs/VIVA_GUIDE.md) · [TROUBLESHOOTING](docs/TROUBLESHOOTING.md)

## What is not verified yet
Real J16 packets reaching a SafeRide server, a real phone on a moving bus, real web-push / SMS / call delivery, and the
deployment on Vercel itself. See "Still needs real hardware or credentials" in [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md).
