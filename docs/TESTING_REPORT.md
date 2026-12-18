# Testing report – SafeRide version 3

Three kinds of verification are kept apart in this report:
* **Automated** – executed by the test suites below, with a real MySQL 8 database, the real API server, the real GPS TCP
  service and (browser tests) a real headless Google Chrome.
* **Simulated** – the tracker packets and the phone GPS in those tests are **simulated**: GT06 frames built by
  `server/tools/gt06-test-packets.js`, phone fixes sent as HTTP requests or by Chrome's geolocation emulation.
* **Real-world** – the physical J16, real phones on a moving bus, real push / SMS / call delivery, the Vercel platform.
  **None of these has been verified** (section 4).

## 1. Environment and result
Run from the **extracted release ZIP after a clean install** (`npm ci` in the project root and in `server/`), 18 December 2026:

| Item | Result |
|---|---|
| Node.js 24.24.0 / npm 11.6.2 | `npm run test:all`: **57 tests, 57 passed, 0 failed, 0 skipped** |
| Node.js 22.23.5 / npm 10.9.9 | `npm run test:all`: **57 tests, 57 passed, 0 failed, 0 skipped** |
| MySQL | 8.0.46 (Ubuntu) |
| Browser | Google Chrome (headless) via playwright-core 1.66.0; external fonts and map tiles blocked in the test machine |
| `npm audit` | 0 vulnerabilities (root and `server/`) |
| `npm ls` | no errors |
| Fresh installation with the documented commands | full schema → `npm run migrate` ("up to date") → `create-admin.js` → `npm run provision-drivers` → `npm start`, `npm run tcp`, `npm run worker`: all three healthy (`/api/health` db:true, TCP health ok, worker health ok); `/admin.html` 200, `/server/.env` 404 |
| Migrations | fresh DB (twice, second run no change); the original version-1 DB with sample buses (upgrade path); generated full schema + migrate (no change) |
| Secret scan of the release | none of the values from the originally supplied `server/.env` is present; no private keys, live keys or `.env` files |

Existing tests were run first (before any change): 11 unit + 15 integration passed. The integration harness needed one
fix to connect to MySQL 8 (`allowPublicKeyRetrieval` on its own test connections); the application code was unchanged.

## 2. Suites
| Suite | Command | Tests | What it covers |
|---|---|---|---|
| Unit | `npm test` | 11 | GT06 codec, CRC, framing, IMEI, source selection, data validation (existing) |
| Policy | `npm test` | 6 | fleet data, location access rule per role, parent redaction, live/stale/unavailable, default thresholds |
| Integration | `npm run test:integration` | 15 | existing behaviour adapted to the real fleet: sign-up, devices, TCP, dual GPS, histories, alerts, complaints, rate limits |
| Production workflows | `npm run test:integration` | 14 | every workflow of spec section 13 (table below) |
| Browser | `npm run test:browser` | 8 | the pages in Chrome: GPS permission, SOS confirmation, admin alarm, parent privacy, sign-up |
| Vercel layout | `npm run test:vercel` | 3 | static build + the Vercel function file behind a local stand-in (not Vercel itself) |

## 3. Spec section 13 – where each item is verified (all automated, tracker/phone simulated)
| Item | Test |
|---|---|
| **Student:** signup, bus selection, stop selection, persistence | production "student: sign-up with bus + stop…", integration "sign up with bus + stop…", browser "sign-up page…" |
| Student cannot change assignment independently | production (PATCH /me/route, PUT assignment, PATCH users, approve – all 403/refused) |
| Admin receives change request; approval updates; rejection preserves; history | production "student: change request -> admin notified -> reject keeps, approve updates, history kept" |
| **Driver:** Saim only GBA895, Atif only GTG70, cross-bus rejected | production "drivers: each controls only their own bus" (+ Atif cannot end Saim's trip) |
| START / END TRIP, trip history | production "trips: …", browser "driver: … START TRIP … records it", admin "trips … render" |
| GPS permission handling | browser: no location request on page load; requested on START TRIP (GBA895); denied permission reported |
| **GPS:** GBA895 mobile GPS | production "GBA895: mobile GPS only…" |
| GTG70 tracker primary, mobile backup, failover, recovery, both simultaneously | production "GTG70: …", integration "dual GPS: …" |
| Stale and unavailable handling | production trips test (stale during a trip), integration (last known / none), policy "freshness" |
| Admin visibility independent of trip status | production GBA895 + trips tests, policy "admin sees every bus…" |
| Parent privacy before, during and after trips | production trips test (`/live`, `/buses/live`, `/buses/:id/live`), browser "parent: …", policy |
| **SOS:** confirmation | browser "driver SOS: confirmation required; cancel sends nothing" |
| Record created; driver + bus association; coordinates saved | production "SOS: confirmed driver emergency…", browser |
| Admin receives it; audible alarm activates (repeating) | browser "admin: pending SOS -> full-screen alert + repeating audible alarm" (Web Audio running, ≥3 bursts) |
| Acknowledge; resolve; stays in history | production "SOS: pending after the admin portal reconnects…", browser |
| SOS outside an active trip | production (no active trip on GTG70 when raised) |
| Pending SOS visible after the admin reconnects | production (new admin session lists it as active), browser (portal opened after the SOS) |
| Sound blocked by the browser | browser: page reports it and the button turns the alarm on (simulated browser block until the first click) |
| **Automatic alerts:** tracker offline, GPS signal lost, unexpected stop, over-speed, invalid GPS | production "auto: …" tests |
| Recovery after reconnect; new incident when it happens again | production (device_offline: alert → recovered → second alert) |
| Deduplication of ongoing incidents | production (one offline alert while offline; invalid GPS merged, occurrences 2; one over-speed incident) |
| Manual SOS distinct from automatic alerts | production "alerts centre: …" |
| No tracker alerts for GBA895 | production (zero hardware / device alerts for GBA895) |
| **Security:** parent cannot access another bus / outside a trip; student cannot modify assignment; driver cannot control another bus; non-admin cannot acknowledge or resolve | production tests listed above (403 checks for each role) |
| Notifications: trip started / ended, request, approved / rejected, SOS, automatic alerts | production (in-app notifications checked per recipient; push reported `not_configured` because no VAPID key is set in the tests) |

## 4. Still needs real hardware or production credentials (NOT verified)
| Item | Why it is not verified | How to verify |
|---|---|---|
| J16 tracker connecting to the SafeRide TCP service | the device is still configured for another server; this project sent it no command | docs/HARDWARE_VERIFICATION.md §5 |
| Real GT06 packet variant, clock time zone, alarm codes of this firmware | needs real packets | same |
| Tracker offline / no-fix / alarm behaviour with the real device | simulated only | same, steps 7–9 |
| Driver phone GPS on a moving bus (accuracy, update rate, screen-lock behaviour of Android/iOS browsers) | no phone available here; browser GPS may stop when the page is suspended | drive a trip with the screen on, then lock the screen and observe "stale" |
| Web push delivery to phones | needs `VAPID_PRIVATE_JWK`, HTTPS and a real browser subscription | allow notifications on a phone, start a trip |
| SMS (gateway / Twilio), Twilio voice calls, e-mail | needs the operator accounts and credentials (the old ones must be rotated) | set the variables, trigger an SOS and a login approval |
| Audible alarm on the office computer | proven in headless Chrome (Web Audio running, repeating); real speakers / volume not checked | trigger a test SOS with the office PC |
| Deployment on Vercel and on a VPS | no Vercel account or VPS used here; the Vercel function was tested only through `scripts/vercel-local.js` | docs/DEPLOYMENT.md §6 checklist |
| Hosted MySQL over TLS | tested only with a local MySQL without TLS | `/api/health` db:true on Vercel |

## 5. Real-world verification
*(To be filled in after the physical checks: date, who, device firmware, packet types seen, time zone setting, results
of each step in docs/HARDWARE_VERIFICATION.md §5 and the deployment checklist.)*
