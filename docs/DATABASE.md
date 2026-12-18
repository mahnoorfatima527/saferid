# Database (MySQL 8)

## Files and how upgrades work
* `server/saferide_schema.sql` – the original base tables (no sample buses any more).
* `server/lib/migrate.js` – every change since, as numbered steps. **Structural steps** (CREATE TABLE IF NOT EXISTS,
  ADD COLUMN only when missing) run on every start; **data steps** (`once: true`) run a single time per database and are
  recorded in `schema_migrations`, so later changes made by the office are never overwritten. A MySQL named lock
  (`saferide_migrate`) stops the API, the worker and the TCP service from migrating at the same moment.
  Run by hand: `cd server && npm run migrate`. Nothing is dropped; rows are only removed where listed below.
* `server/lib/fleet.js` – the two buses, drivers, conductor, tracker and the stop lists (single source for step 006).
* `database/saferide_full_schema.sql` – generated from a fresh database after all migrations, for new installations.
  Contains the fleet (buses, routes, stops, the J16 record) and `schema_migrations`; no people, passwords or personal data.
  It has no `DROP TABLE`, so running it on an existing database stops at the first table instead of deleting anything.
* `database/migrations/002_dual_gps_and_devices.sql` – version 2's SQL, kept for reference.

Tested: fresh database (schema + migrate, then migrate again = no change); the original version-1 database with the
sample buses and a student on "Bus 12" (upgrade path); the generated full schema followed by migrate (no change).

## Version 3 changes

### 006_fleet_columns (structural)
| Table | Change |
|---|---|
| `route_stops` | `lat`, `lng` now **NULL-able** (stop names and order are known, positions are entered later); `updated_at` |
| `buses` | `colour`, `tracking_method` (`phone` / `tracker_with_phone_backup`), `selected_status`, `selected_source` (for the source-switch history), `active_trip_id` |
| `requests` | `bus_id`, `stop_id` (bus and stop chosen at sign-up) |
| **`gps_source_events`** (new) | one row per change of the selected source/status of a bus: `from_status`, `from_source`, `to_status`, `to_source`, `reason`, `created_at` – shows tracker→phone failover and recovery |

### 006_production_fleet_data (data, once)
* Routes `GBA-895` and `GTG-70`, buses **GBA895** (Yellow, phone GPS only, driver Saim Bilal 03110486385, conductor
  Syed Abdullah 03244567156) and **GTG70** (White, tracker + phone backup, driver Atif Nawaz 03016363945).
* Stops in the exact order supplied: 15 for GBA895, 20 for GTG70, `stop_order` 1…n, **no coordinates**. If a stop with
  the same position already existed its coordinates are kept and its name corrected; extra stops on these two routes are removed.
* The J16 (IMEI 865023073370427) is assigned to GTG70.
* The three sample buses (`Bus 12`, `Bus 07`, `Bus 21`) and their routes `R-12`, `R-07`, `R-21` are removed. Students who
  were on them keep their account; their bus/stop becomes "not assigned" (the office reassigns them). The count is printed.
* Old stop numbers (`students.stop_no` 0–3) pointed at sample stop names, so they are cleared for students without a real stop.

### 007_trips – `trips` (new)
`bus_id`, `driver_id`, `trip_type` (`regular` / `fuel` / `workshop` / `other`), `description`, `status` (`active` /
`completed`), `started_at`, `start_lat/lng/source/fix_at`, `ended_at`, `end_lat/lng/source/fix_at`, `ended_by`, `end_note`.
A generated column `active_bus` with a UNIQUE key guarantees **at most one active trip per bus**, even under concurrent
requests. `buses.active_trip_id` and `buses.on_trip` mirror the active trip (`on_trip` now means "trip started", as the
original schema comment said; it is no longer used for "location is live").

### 008_emergencies – `emergencies` (new)
Manual SOS: `bus_id`, `bus_label`, `driver_id`, `reported_by`, `reporter_role`, `reporter_name`, `incident_type`
(`accident`, `security`, `flat_tyre`, `breakdown`, `medical`, `other`), `note`, `trip_id`, `lat`, `lng`, `accuracy_m`,
`location_source` (`phone`, or the bus source, prefixed `last_known_` when not live), `location_at`, `status` (`active` /
`acknowledged` / `resolved`), `created_at`, `acknowledged_at/by`, `resolved_at/by`, `resolution_note`, `client_key`.
UNIQUE (`reported_by`, `client_key`) makes the SOS request idempotent. Rows are never deleted by the application.

### 009_assignments (new)
* `assignment_change_requests`: `student_user_id`, `current_bus_id/stop_id`, `requested_bus_id/stop_id`, `reason`,
  `status` (`pending` / `approved` / `rejected` / `cancelled`), `created_at`, `decided_at`, `decided_by`, `admin_note`.
  A generated `pending_user` column with a UNIQUE key allows **one pending request per student**.
* `student_assignment_history`: every change with `old/new_bus_id`, `old/new_stop_id`, readable `old_label`/`new_label`,
  `changed_by`, `change_source` (`signup` / `request` / `admin` / `system`), `request_id`, `note`, `created_at`.
* A student's stop is now `students.stop_id` (a real `route_stops` row); `stop_no` holds that stop's order for the
  existing stop-notification code.

### 010_user_notifications – `user_notifications` (new)
In-app notifications: `user_id`, `kind`, `title`, `body`, `ref_type`, `ref_id`, `push` (what happened with web push:
`not_configured` / `no_subscription` / `sent` / `failed` / `partial`), `created_at`, `read_at`.

### 011_alert_lifecycle (structural) and backfill (data, once)
`alerts` gains `status` (`active` / `acknowledged` / `recovered` / `resolved`), `occurrences`, `last_seen_at`,
`recovered_at`, `acknowledged_at/by`, `resolved_at/by`, `resolution_note`, `cond_key`, index `(status, id)`.
Alerts recorded before this version are kept and marked `resolved` ("Recorded before acknowledge/resolve existed");
`alert_conditions` are reset so the monitor re-detects ongoing problems from live data.

## Relationships (main)
```
routes 1─n route_stops            buses n─1 routes, buses 1─1 users(driver) via buses.driver_id
students 1─1 users, students n─1 buses, students n─1 route_stops (stop_id)
gps_devices 0..1─1 buses (UNIQUE bus_id)        trips n─1 buses, n─1 users(driver)
emergencies n─1 buses, n─1 users(reporter, driver), n─1 trips
assignment_change_requests n─1 users(student), n─1 buses/route_stops (requested)
student_assignment_history n─1 users(student)   user_notifications n─1 users
alerts n─1 buses (+ gps_devices)                gps_source_events n─1 buses
```

## Indexes added in version 3
`trips (bus_id, started_at)`, `trips (status)`, unique `trips (active_bus)`; `emergencies (status, created_at)`,
`(bus_id, created_at)`, unique `(reported_by, client_key)`; `assignment_change_requests (status, created_at)`, unique
`(pending_user)`; `student_assignment_history (student_user_id, created_at)`; `user_notifications (user_id, id)`;
`alerts (status, id)`; `gps_source_events (bus_id, created_at)`.

## Retention
GPS histories and source events: `GPS_HISTORY_RETENTION_DAYS` (90). Device events: 30 days. Resolved / recovered alerts:
removable after `ALERT_HISTORY_DAYS` (180) with "Tidy old history". Emergencies, trips and assignment history: kept.
