# J16 tracker: protocol findings, known limitations and pending hardware verification

**Status: the SafeRide GPS TCP service is implemented and tested with simulated GT06 packets. A connection from the
real tracker (IMEI 865023073370427, fitted to bus GTG70) to a SafeRide server has NOT been verified yet.** Nothing in this
project claims otherwise. The steps at the end of this file are what remains to be done with the physical device.
Bus GBA895 has no tracker: it is tracked by the driver's phone only, and no tracker alerts are ever raised for it.

## 1. What is known about the device

| Item | Value | Source |
|---|---|---|
| Device | J16 4G GPS tracker | project owner |
| IMEI | 865023073370427 (valid Luhn check digit) | project owner |
| Firmware | RDA_ApexTech_V1.4_ZKW | project owner |
| SIM / network | Mobilink-Jazz, APN `connect.mobilinkworld.com`, user/pass `Mobilink` | project owner |
| GPS works | SMS location reply: 32.567967, 74.099215, speed 0, mileage 267169, time 2026-12-16 15:38:25 | project owner |
| Configured server | `46.101.24.212:5023` (originally `39.109.70.78:8018`) | project owner |
| Status (latest) | GPS OFF, ACC OFF, 12.0 V | project owner |

## 2. Protocol: why GT06

* The manual link (Scribd) could not be read from the build environment (the page only shows a title), so the exact
  firmware command list was **not** confirmed from the manual.
* Port **5023 is the port Traccar uses for its GT06 decoder**, and Traccar forum reports for J16 units state that they
  use GT06 on that port; one user who asked the vendor reports that J16 trackers do **not** support the GT06 "V4"/4G
  extensions. Vendors' listings say J16 builds can also speak JT808, Tianqin or H02, selected by SMS.
* Therefore the decoder (`server/lib/gt06.js`) implements classic GT06 framing and packets first and, defensively,
  also accepts the 2G-new and 4G layouts (`0x22`, `0x26`, `0xA0`, `0xA4`) because firmware builds differ.

Packets handled: login `0x01`, location `0x10 0x12 0x22 0xA0`, location+status/alarm `0x16 0x26 0x27 0xA4`,
heartbeat/status `0x13 0x23`, time request `0x8A`, information `0x94`, command replies `0x15 0x21`, cell-only
`0x18 0x28 0xA1 0x1A 0x2A` (no GPS fix – not stored as a location). Acknowledged: login, heartbeat/status and alarm
packets (echo of protocol number + serial, CRC-16/X-25) and time requests (UTC time). Unknown protocol numbers are logged.

CRC and framing were checked against the login example and server reply printed in the Concox GT06 document, and against
a real-world `0x22` frame whose CRC is valid (see `tests/unit.test.js`).

### Provisional points (verify with the real device)
1. **Packet variant** – which location packet the firmware sends (`0x12`, `0x22` or `0xA0`) and whether its heartbeat is
   `0x13` (battery level 0–6) or `0x23` (voltage in 0.01 V). Both are supported; the log shows which one arrives.
2. **Clock time zone** – GT06 devices normally send UTC. If the tracker was set to local time (for example with a GMT
   command), every fix would look 5 hours in the future and be rejected as invalid. Fix: Admin › GPS devices › Clock
   → 300, or set the tracker back to GMT 0.
3. **Login extension** – some builds add a type and time-zone word to the login packet; both forms are accepted.
4. **Alarm codes** – SOS (`0x01`), power cut (`0x02`), over-speed (`0x06`), tamper (`0x13`) are mapped; other codes are
   stored as `alarm_0x..` in the device event log.

## 3. The currently configured server 46.101.24.212:5023

* It is **not** a SafeRide server. Port 5023 is Traccar's GT06 port, and in a Traccar forum thread a user reports
  obtaining 46.101.24.212 by pinging `demo.traccar.org`. That points to the **public Traccar demo server**, which is run
  by a third party, but its ownership was **not** confirmed (nobody from Traccar confirmed the address in that thread).
* If it is the Traccar demo server, then (a) the tracker's positions are going to a public third-party service, and
  (b) you can quickly check that the tracker connects at all by adding the IMEI as a device on demo.traccar.org
  (protocol identification: open Traccar, add device with identifier 865023073370427, watch it come online).
* This project did **not** send any command to the tracker and did **not** change its server. Redirecting it is your
  decision; do it only after the SafeRide TCP service is deployed and reachable (section 5).

## 4. Authentication limits of GT06 (read this)
GT06 carries no password or token – only the IMEI, which is printed on the device. The service applies every check the
protocol allows (valid login first, registered + active IMEI, CRC/length/value validation, one connection per IMEI,
connection and packet-rate limits, temporary block after unknown logins, optional source-IP allow list
`TCP_ALLOWED_CIDRS`). Someone who knows a registered IMEI could still send fake positions. Mitigations, strongest first:
a private APN/VPN from the mobile operator, an IP allow list of the operator's address ranges, keeping the IMEI private,
and watching the device event log for logins from unexpected addresses (Admin › GPS devices › History).

## 5. Pending physical verification – step by step
1. Deploy the VPS part (docs/DEPLOYMENT.md §4: `docker compose -f deploy/docker-compose.vps.yml up -d --build`, firewall
   port 5023 open) and confirm from outside: `nc -vz YOUR_SERVER_IP 5023` succeeds.
2. Admin › GPS devices: tracker 865023073370427 is listed, **already assigned to GTG70** by the migrations, status
   "Never connected". (No offline alert is raised for a tracker that has never connected.)
3. Find the server command the tracker accepts – it is the one you used to set `46.101.24.212,5023`. Send that same SMS
   with your server IP and port 5023. Typical GT06-family formats are shown below **for reference only – confirm the
   exact syntax in your manual or send the tracker's parameter query (often `PARAM#`) first**:
   * server: `SERVER,0,<ip>,5023,0#` (some builds: `SERVER,1,<domain>,5023,0#`)
   * APN: `APN,connect.mobilinkworld.com,Mobilink,Mobilink#`
   * time zone UTC: `GMT,E,0,0#`
   * reporting interval while moving: `TIMER,10,300#` (seconds while ACC on, seconds while ACC off)
4. Turn the ignition on (ACC ON) so the tracker wakes GPS; park with a clear view of the sky.
5. On the server run `docker compose -f deploy/docker-compose.vps.yml logs -f gps` (or `pm2 logs saferide-gps`). Expected:
   `login 865023073370427 from …`, then location packets. Record the protocol numbers seen. `curl -s 127.0.0.1:5024/`
   lists the IMEI under `devices` while it is connected.
6. Admin › GPS devices: status becomes **Online**, voltage/GSM fill in, History shows fixes whose *fix time* matches the
   real time (if they are ±5 h off, set **Clock** as in section 2). Compare one position with the SMS location reply.
7. Atif starts a trip; a parent account on GTG70 now sees the bus with source "GPS tracker". Atif turns on phone sharing
   too (both sources at once; the tracker keeps priority). Unplug the tracker antenna or wait with ACC OFF: after
   `GPS_HARDWARE_FRESH_SECONDS` (60 s) the bus switches to the phone; when the tracker sends a fix again it switches back.
   Admin › Buses and crew shows the switches; `GET /api/buses/<id>/source-events` lists them with times.
8. Disconnect the tracker's power or SIM for longer than `DEVICE_OFFLINE_ALERT_MINUTES` (15): a "Tracker offline" alert
   appears once; when it reconnects the alert is marked recovered.
9. Press the tracker's SOS input if wired: an "SOS button on the tracker" automatic alert appears (the driver's red SOS
   button in the dashboard is the separate, manual emergency with the repeating alarm).
10. Write the results (date, packet types, time zone, any errors from the device event log) into
   docs/TESTING_REPORT.md under "Real-world verification".

Until step 5 succeeds, describe the tracker integration in the viva as **implemented and tested with simulated packets,
physical connection pending**.
