# Security

## 1. Credentials found in the supplied ZIP – rotate these
The original ZIP contained live secrets. They are **removed from the delivered project**, but anyone who received the
original ZIP has them, so treat them as exposed:

| Where | What | Action |
|---|---|---|
| `server/.env` | `SMTP_PASS` (Gmail app password of the SafeRide mailbox) | Google Account → Security → App passwords: **delete it and create a new one** |
| `server/.env` | `SMS_GATEWAY_USER` / `SMS_GATEWAY_PASS` (SMS Gateway for Android) | change the password in the SMS Gateway app/cloud account |
| `server/.env` | `JWT_SECRET` was the **placeholder text from `.env.example`** | anyone could forge admin tokens. Set a new random 32+ character secret (the server now refuses placeholders). All users simply sign in again |
| `.env.local` | `VERCEL_OIDC_TOKEN` (from `vercel env pull`) | short-lived, but revoke: Vercel → Settings → Tokens / re-link the project; never ship `.env.local` |
| `.vercel/project.json` | project and team IDs | not secret by themselves; do not publish them |
| `server/vapid.json` | Web Push private key | a new key is created automatically (or set `VAPID_PRIVATE_JWK`); existing phones re-subscribe when they next open the site |
| `js/gmap-config.js` | Google Maps browser key | browser keys are visible to every visitor by design; **restrict** it (HTTP referrers = your domains, API = Maps JavaScript API) or create a new restricted key and put it in `GOOGLE_MAPS_BROWSER_KEY` on the server |
| `server/saferide_backup.sql` | database dump with students' CNIC numbers, phone numbers, emails, photos and password hashes | removed from the delivery; delete other copies; do not commit dumps |
| `server/.env` | MySQL user `root` with an empty password | create the dedicated `saferide` MySQL user with a strong password (README) |

The delivered project contains **only** `.env.example` templates with placeholders; none of the exposed values above was
restored in version 3.

## 1b. Version 3: what is enforced on the server (not only hidden in the page)
| Rule | Where | Tested in |
|---|---|---|
| Parents (student accounts) get their **own** bus's coordinates **only during an active trip**; before START and after END the location fields are removed from every response (`/live`, `/buses/live`, `/buses/:id/live`); another bus → 403 / nothing | `server/lib/access.js`, `routes/gps.js`, `app.js` | `tests/production.test.js`, `tests/policy.test.js`, `tests/browser.test.js` |
| No other route returns positions to non-admins: histories, bus records, devices, alerts with coordinates, emergencies, source events are admin-only; `alerts/mine` and the feed carry no coordinates; texts to parents never contain a map link | routes | `production.test.js` ("no alternative location endpoint") |
| Drivers control only their own bus: location, trips and SOS use `buses.driver_id` of the signed-in driver; a bus id or label in the request is ignored | `app.js`, `routes/trips.js`, `routes/emergencies.js` | `production.test.js` ("drivers: each controls only their own bus") |
| No public driver sign-up; driver accounts are created by an admin (`POST /api/drivers`, `npm run provision-drivers`) | `app.js` | `integration.test.js` |
| Students cannot change their bus or stop (`PATCH /me/route` always 403, students' bus/stop not changeable via `/users`); only approved requests or an admin correction change it, and every change is recorded | `routes/assignments.js` | `production.test.js` |
| Only admins acknowledge / resolve SOS and alerts; SOS records are never deleted | `routes/emergencies.js`, `app.js` | `production.test.js` |
| SOS idempotency (client key, unique index) and double-press protection; 10 SOS per 10 min per person | `routes/emergencies.js` | `production.test.js` |
| Rate limits added: trips 10/min, change requests 5/h, `call`/`spd` reports 10/min, public route list 120/10 min | routes | – |
| Notifications are reported truthfully: push `not_configured` / `no_subscription` / `sent` / `failed` per recipient; SMS `not_configured` when not set up | `lib/notify.js` | `production.test.js` |

**Rate limits on Vercel** are kept in memory per function instance, so several warm instances each count separately.
For a public deployment add Vercel's firewall rate limiting (or move the limits to the database) if abuse is a concern.

## 2. What protects the system now
* **Users**: bcrypt password hashes; JWT (HS256, 12 h) checked on every request together with the user's current role and
  status in MySQL (a suspended user is locked out immediately). Admin-only routes check the role on the server.
* **Rate limits**: sign-in 30/15 min per IP and 10/15 min per username; sign-up 10/h per IP; password-reset requests;
  driver position posts 4 per 2 s. Behind a proxy set `TRUST_PROXY=1` so limits use the real client address.
* **Input validation** on every new endpoint (IMEI with Luhn check digit, coordinates, timestamps, speeds, bus/route
  codes, enum values); parameterised SQL everywhere; JSON body size limit 300 KB; malformed JSON → 400.
* **CORS**: only `CORS_ORIGIN` origins; localhost origins are accepted only when `NODE_ENV` is not `production`.
* **Headers**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, HSTS on HTTPS,
  `Cache-Control: no-store` for the API; `X-Powered-By` removed.
* **Static files**: the API serves only `*.html`, `css/`, `js/`, `assets/`; never `server/`, `.env*`, SQL, docs or dot-files.
  Server-only code (`webpush.js`, `create-admin.js`) was moved out of the public `js/` folder.
* **Secrets** are read only from environment variables. Vercel serves only `dist/` (pages, css, js, assets, built by
  `scripts/build-static.js`); the function bundles `server/app.js`, `server/lib`, `server/routes`. Error responses never
  include stack traces or SQL. The Vercel function answers 503 `not_configured` instead of starting without `JWT_SECRET`.
* **Web push keys**: `VAPID_PRIVATE_JWK` (environment) or a key file written with mode 600; on Vercel no key file is
  written and push is reported as not configured until the variable is set.

## 3. Tracker (TCP) authentication and its limits
GT06 has no password, token or encryption; the device identifies itself only by IMEI, in clear text. The service does
everything the protocol allows: login must come first and be CRC-valid; IMEI must be registered **and** active; one live
connection per IMEI; every packet CRC/length/value checked; connection caps per IP and in total; packet-rate limit; idle
and login timeouts; unknown-IMEI logins recorded and the address briefly blocked; optional `TCP_ALLOWED_CIDRS` allow list;
nothing from an unknown or deactivated tracker is stored. **Remaining risk:** someone who knows a registered IMEI could
send false positions. Mitigate with an operator private APN/VPN, an address allow list, keeping the IMEI private and
reviewing the device connection log. The TCP link itself is unencrypted (a protocol limit); the TCP service talks to MySQL
over TLS when `DB_SSL=true`.

## 4. Operating checklist
* `server/.env` permissions `600`, owned by the service user; never in Git (`.gitignore` covers it).
* Strong, unique `DB_PASSWORD`, `MYSQL_ROOT_PASSWORD`, admin passwords.
* Keep MySQL's port closed to the internet (Docker Compose does not publish 3306).
* Open only TCP 80, 443 and 5023 (and SSH, preferably key-only). The health checks (5024 TCP service, 5025 worker) stay local.
* Update the server (`apt upgrade`) and dependencies (`npm audit`) regularly.
