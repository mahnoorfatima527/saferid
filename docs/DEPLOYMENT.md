# Deployment

## 1. The architecture and why

| Part | Runs on | Why |
|---|---|---|
| Website (pages, css, js, assets) | **Vercel** (static, from `dist/`) | fast HTTPS hosting |
| HTTP API (login, trips, SOS, assignments, alerts, location) | **Vercel** serverless function `api/index.js` | same address as the pages: no CORS, HTTPS by default |
| J16 / GT06 tracker listener, TCP port 5023 | **VPS** – `server/tcp/gps-tcp-server.js` | the tracker keeps a raw TCP connection open; Vercel functions cannot listen on a TCP port |
| Worker: GPS monitor, automatic alerts, source switching, stop notifications, migrations | **VPS** – `server/worker.js` | needs a timer that runs every few seconds; Vercel functions only run per request |
| MySQL 8 | a **hosted MySQL** both can reach over TLS (or MySQL on the VPS, opened to Vercel with TLS + a strong password) | one database for everything |

Everything talks through the database: the API, the TCP service and the worker never call each other. Real-time on the
dashboards is short polling (every 3 s for SOS, 3–10 s for the rest), so it works the same on Vercel and on a VPS.

**Alternative (all on one VPS):** `docker compose up -d --build` with the root `docker-compose.yml` runs MySQL, the API
(which then also serves the website and runs the monitor), the TCP service and Caddy for HTTPS. Section 7.

## 2. Database
1. Create a MySQL 8 database (UTF8MB4) and a user. For a hosted database note host, port, user, password and whether a
   CA certificate is required (`DB_SSL_CA`).
2. New installation: `mysql -h HOST -u USER -p < database/saferide_full_schema.sql`
   Existing SafeRide database: do **not** run that file; the migrations upgrade it in place.
3. Run the migrations from any machine with Node.js and access to the database (normally the VPS):
   ```bash
   cd server && npm ci && cp .env.example .env   # fill in DB_*, DB_SSL=true for a hosted database
   npm run migrate                                # idempotent; data steps run once; a lock prevents parallel runs
   ```
   The worker and the VPS API server also run them at start. The Vercel function does not (no migration on cold start).
4. First admin and the two drivers:
   ```bash
   node create-admin.js office 'AStrongPassword1' "Transport Office"
   npm run provision-drivers     # saim.bilal -> GBA895, atif.nawaz -> GTG70; prints each new password once
   ```
   Give each driver their password privately. New passwords later: Admin › Buses and crew › Reset password.
5. Backups: `mysqldump --single-transaction saferide > saferide-$(date +%F).sql` (contains personal data: keep it private).

## 3. Vercel (website + API)
1. Import the repository in Vercel. Settings: Framework preset **Other**; root directory = the project root. `vercel.json`
   sets install `npm ci`, build `npm run build` (copies only the public site into `dist/`), output `dist/`, the function
   `api/index.js` (10 s max) and the rewrite `/api/*` → the function. Node.js version: **24.x** (`package.json` engines).
2. Environment variables (Production, and Preview if you use it) – names and meaning in `.env.example`:

   | Variable | Value |
   |---|---|
   | `JWT_SECRET` | 32+ random characters (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`) |
   | `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | the hosted MySQL |
   | `DB_SSL=true` (`DB_SSL_CA` if the provider needs it) | encrypt the connection |
   | `DB_POOL_SIZE=3` | many short-lived function instances share the database's connection limit |
   | `TRUST_PROXY=1` | rate limits use the real client address |
   | `NODEJS_HELPERS=0` | Express reads request bodies itself |
   | `NODE_ENV=production` | no localhost CORS allowance |
   | `SITE_URL=https://<your-project>.vercel.app` | used in login messages |
   | `VAPID_PRIVATE_JWK` | from `cd server && npm run vapid`; the SAME value on the VPS. Without it push is "not configured" (in-app notifications still work) |
   | `GOOGLE_MAPS_BROWSER_KEY` (optional) | restricted to your Vercel domain; empty = OpenStreetMap |
   | SMS / e-mail / Twilio (optional) | `SMS_GATEWAY_*`, `SMTP_*`, `TWILIO_*`, `ALERT_CALL_TYPES` |
   | `CORS_ORIGIN` | leave empty (pages and API share the Vercel address) |

3. `js/config.js`: leave `SAFERIDE_PRODUCTION_API = ''` (same address). Only if the API is NOT on Vercel, put its https
   address there and set `CORS_ORIGIN` on that API to the Vercel address.
4. Deploy. Check `https://<your-project>.vercel.app/api/health` → `{"ok":1,"db":true,...}`. A 503 `not_configured` means
   `JWT_SECRET` is missing; `"db":false` means the database is unreachable (address, TLS, allow-list of the provider).
5. Known limits on Vercel: rate limits are per function instance (weaker than on one server; see docs/SECURITY.md);
   cold starts add ~1 s to the first request.

## 4. VPS (tracker TCP service + worker)
Any small Linux VPS with a public IPv4 address (the J16 needs an IP or domain it can reach on port 5023).
```bash
git clone <repo> /opt/saferide && cd /opt/saferide
cp server/.env.example server/.env        # same DB_* and VAPID_PRIVATE_JWK as on Vercel; NODE_ENV=production
docker compose -f deploy/docker-compose.vps.yml up -d --build
sudo ufw allow 5023/tcp                   # the tracker port; keep 5024/5025 closed (health checks are local)
curl -s 127.0.0.1:5024/   # TCP service health: {"ok":true,"connections":..,"devices":[..],"db":true}
curl -s 127.0.0.1:5025/   # worker health:      {"ok":true,"role":"worker",...}
```
Without Docker (Node.js 20+ installed): `cd server && npm ci --omit=dev`, then PM2
`pm2 start deploy/ecosystem.config.js --only saferide-gps,saferide-worker && pm2 save && pm2 startup`, or systemd with
`deploy/systemd/saferide-gps.service` and `deploy/systemd/saferide-worker.service` (user `saferide`, `/opt/saferide/server`).

Optional hardening for the tracker port: `TCP_ALLOWED_CIDRS` = the mobile operator's address ranges (docs/SECURITY.md).

## 5. The real J16 tracker
Only after section 4 works and `nc -vz <VPS IP> 5023` succeeds from outside: follow docs/HARDWARE_VERIFICATION.md (send
the server SMS command with your VPS IP and port 5023, check the login in `docker compose -f deploy/docker-compose.vps.yml logs -f gps`).
Do not describe the tracker as working until real packets have arrived and been checked.

## 6. After deployment – checklist
1. `/api/health` on Vercel: `db:true`. VPS health checks (5024, 5025): `ok:true`.
2. Sign in as the admin; Overview shows **GBA895** and **GTG70** only; Buses and crew › Stops lists 15 / 20 stops.
3. Admin › GPS devices: J16 865023073370427 on GTG70 (status "Never connected" until the real tracker connects).
4. Sign in as a driver on a phone over **https**; START TRIP → the browser asks for location (GBA895). END TRIP.
5. Driver SOS → the admin portal shows the red full-screen alert and the alarm repeats until Acknowledge. Click
   "Enable emergency alarm sound" once per admin browser session (browsers block sound until the page is clicked).
6. A student account: the bus is hidden before START TRIP, visible during it, hidden after END TRIP.

## 7. Alternative: everything on one VPS
```bash
cp server/.env.example server/.env   # DB_HOST is set by compose; set JWT_SECRET, SITE_URL=https://api.your-domain, TRUST_PROXY=1
export API_DOMAIN=saferide.your-domain.com MYSQL_ROOT_PASSWORD='...' DB_PASSWORD='...'
docker compose up -d --build          # mysql + api (website + API + monitor) + gps (5023) + caddy (HTTPS on 443)
docker compose exec api node lib/migrate.js
docker compose exec api node create-admin.js office 'AStrongPassword1' "Transport Office"
docker compose exec api node tools/provision-drivers.js
```
Point a DNS A record for `API_DOMAIN` at the VPS before starting (Caddy gets the certificate). The website is then served
by the API at `https://API_DOMAIN`; Vercel is optional in this layout (if you also host the pages there, set
`SAFERIDE_PRODUCTION_API` in `js/config.js` and `CORS_ORIGIN`).

## 8. Commands reference
| Purpose | Command (in `server/` unless noted) |
|---|---|
| install (VPS / local) | `npm ci` (production only: `npm ci --omit=dev`) |
| install + build (Vercel, project root) | `npm ci && npm run build` |
| migrate | `npm run migrate` |
| first admin | `node create-admin.js <user> <password> "<name>"` |
| driver accounts | `npm run provision-drivers` (`-- --reset` issues new passwords) |
| web-push key | `npm run vapid` |
| run API + website (+ monitor) | `npm start` |
| run tracker TCP service | `npm run tcp` |
| run worker (monitor) | `npm run worker` |
| simulated tracker (test data) | `npm run simulate:tracker -- --count 30 --interval 5` |
| local Vercel stand-in (project root, after build) | `npm run vercel:local` |
| tests | `npm test`, `npm run test:integration`, `npm run test:browser`, `npm run test:vercel`, `npm run test:all` |
