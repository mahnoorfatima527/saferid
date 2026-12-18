# Troubleshooting

| Symptom | Check / fix |
|---|---|
| `Set JWT_SECRET in server/.env to a long random value` and the server stops | Generate one: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `Database setup failed: Table "users" is missing` | Load `database/saferide_full_schema.sql` (new install) or check `DB_NAME` |
| `Database setup failed: Access denied` / `ECONNREFUSED` | `DB_HOST/DB_USER/DB_PASSWORD`; is MySQL running? Hosted DB: `DB_SSL=true` |
| Red chip "Server not running" / "Cannot reach the SafeRide server" | API not started, wrong `SAFERIDE_PRODUCTION_API` in `js/config.js`, or `CORS_ORIGIN` missing the website address (browser console shows a CORS error) |
| Sign-in says "too many attempts" (429) | Wait 15 minutes; behind a proxy set `TRUST_PROXY=1` so everyone is not seen as one address |
| Map shows "No location received yet" | Correct: nothing has been received for that bus. Start phone sharing or the tracker |
| Map is plain (no streets) | Street tiles blocked by the network, or the Google key is rejected (the site then falls back to OpenStreetMap automatically) |
| Driver: "Location permission: Blocked" | Browser site settings → Location → Allow, then press Start sharing |
| Driver: phone GPS never becomes Active | The site must be HTTPS (or localhost); the phone's location must be on; stay outdoors; keep the screen on |
| Driver: "No bus is assigned" | Admin › Buses and crew › Driver accounts → choose the bus (or `npm run provision-drivers`) |
| Parent sees "Bus has not started its trip." | Correct: parents see the bus only during an active trip. The driver presses START TRIP |
| Admin: SOS shows but no sound | Click "Enable emergency alarm sound" (browsers block sound until the page is clicked); check the computer volume |
| Driver: START TRIP says location is blocked (GBA895) | Allow location for the site; GBA895 has no tracker, so without the phone nobody can see the bus |
| A student is "Not assigned" after the upgrade | They were on a removed sample bus: Admin › Students › Change |
| Vercel `/api/health` 503 `not_configured` | `JWT_SECRET` missing in the Vercel project; redeploy after adding it |
| Vercel `/api/health` `"db":false` | Database address / password / `DB_SSL=true` / the provider's IP allow-list (Vercel uses changing addresses) |
| Automatic alerts never appear with the API on Vercel | The worker is not running on the VPS (`curl 127.0.0.1:5025`) |
| Tracker never appears online | `docker compose logs -f gps`: no "login" line → the tracker is not reaching the server: check the VPS firewall/security list for TCP 5023 (`nc -vz <ip> 5023` from outside), the tracker's server command, APN, SIM data balance, and that ACC is ON. "rejected login … unknown IMEI" → register the IMEI. "device deactivated" → activate it |
| Tracker online but status "No fix" | GPS is off or has no sky view (latest SMS status said GPS OFF / ACC OFF); turn the ignition on |
| Tracker fixes rejected as "timestamp is in the future" | The tracker clock is set to local time: Admin › GPS devices › Clock = 300 (UTC+5), or set the tracker to GMT 0 |
| "impossible jump" in the device log | A wild GPS fix (cold start/multipath). It is ignored; persistent jumps mean a bad antenna position |
| `bad packet … CRC mismatch` repeatedly | The tracker is probably using another protocol (JT808/H02). Set it to GT06 by SMS (see the manual) |
| Bus stays on the phone although the tracker is connected | Tracker fixes older than `GPS_HARDWARE_FRESH_SECONDS` (60) → increase the tracker's reporting rate (e.g. `TIMER,10,300#`, check the manual) or raise the threshold; or the bus is pinned to "Phone only" (Admin › Buses and crew) |
| Many "GPS lost" alerts | Raise `GPS_LOST_ALERT_MINUTES`; drivers should press **Stop sharing** at the end of a trip |
| No push notifications | Needs HTTPS; on iPhone add the site to the Home Screen; tap "Alert sound" once and allow notifications |
| Integration tests fail to start | MySQL user needs rights to create/drop `saferide_test`, `saferide_test_prod`, `saferide_test_ui`, `saferide_test_vc`; ports 3990-3999, 15023-15026 must be free; `npm run test:browser` needs Google Chrome (`CHROME_PATH`) |
