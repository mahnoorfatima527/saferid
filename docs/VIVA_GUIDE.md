# Viva demonstration guide (about 15 minutes)

## Before the viva
* Deployed (Vercel + VPS) or local (`npm start`, `npm run tcp`). Driver phones need **HTTPS** (or `localhost`).
* Accounts: the admin; `saim.bilal` (GBA895) and `atif.nawaz` (GTG70) from `npm run provision-drivers`; one student on
  each bus (sign up with bus + stop, approve).
* Windows: admin (laptop, click **Enable emergency alarm sound** once), Saim's phone, a parent account (second phone).
* If the real J16 is not connected yet, use the simulator for GTG70 and **say that it is simulated**:
  `cd server && npm run simulate:tracker -- --host <server> --port 5023 --count 120 --interval 5`

## Script
1. **Architecture (1 min).** README diagram: website + API on Vercel, J16 TCP service + worker on the VPS, one MySQL.
   Why the TCP listener and the monitor cannot run on Vercel.
2. **Fleet (1 min).** Admin overview: only GBA895 (Yellow, phone only) and GTG70 (White, J16 + phone). Buses and crew ›
   Stops: 15 / 20 stops in order, no coordinates yet ("we do not invent them").
3. **Sign-up and assignment (2 min).** Sign up a student choosing GTG70 and a stop. Approve. The student cannot change
   the stop; they send a change request → the admin's bell shows it → reject (assignment unchanged) → new request →
   approve (updated). Show the history table.
4. **Privacy + trip (3 min).** Parent page: "Bus has not started its trip." Saim presses START TRIP (Regular) → the phone
   asks for location only now → parent gets "GBA895 has started its trip" and sees the bus live with its update time.
   END TRIP → the parent page hides the bus at once. The admin still sees GBA895 (admin access does not depend on trips).
   Show `GET /api/buses/<id>/live` with the parent's token returning `lat: null` – enforced on the server.
5. **GTG70 dual GPS (2 min).** Tracker (or simulator) → source "GPS tracker". Atif shares his phone too (both at once).
   Stop the tracker: after 60 s the source becomes "Driver phone"; start it again – back to the tracker. Location status
   live / stale / unavailable. Source history for the bus.
6. **SOS (3 min).** Saim presses SOS → confirmation with incident type → "Road accident". The admin portal goes red
   with a repeating alarm, bus, driver, time, location. Acknowledge → alarm stops, red bar stays → Saim's phone shows
   "acknowledged". Resolve with a note → in the history. Mention: stored before notifying, idempotent, works without a trip,
   pending SOS appears when an admin opens the portal later.
7. **Automatic alerts (2 min).** Simulator `--speed 70` for a while → one over-speed alert (not one per packet) that
   becomes "recovered" when the speed drops; stop the tracker → "Tracker offline" once → reconnect → recovered. GBA895
   never gets tracker alerts. Acknowledge / resolve.
8. **Quality (1 min).** `npm run test:all` (unit, integration with simulated tracker/phone, headless-browser, Vercel
   layout). Point out what is NOT verified: real J16 packets, real phones on a moving bus, real push/SMS delivery.

## Likely questions
* *Why can't parents see the bus before the trip?* Privacy of the driver and the bus outside duty; the server removes the
  coordinates, so hiding them in the page is not what protects them.
* *What if the browser blocks the alarm sound?* Browsers allow sound only after a click: the portal shows "Enable
  emergency alarm sound", and the SOS box shows a button when sound is blocked; the visual alert works regardless.
* *Phone GPS in the background?* A web page can stop sending when the screen locks; we keep the screen awake and tell the
  driver, but we do not claim background tracking (that needs a native app).
* *Why GT06?* Port 5023 is Traccar's GT06 port and J16 reports use GT06; the decoder also accepts 2G/4G variants;
  physical verification is listed as pending (docs/HARDWARE_VERIFICATION.md).
* *Two admins press Acknowledge together?* The update only applies while the SOS is still active; the second gets
  "already done".
