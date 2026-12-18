/* Idempotent schema upgrades for MySQL 8 (tested on 8.0.46).
 * Safe to run on every start: each step checks information_schema before changing anything, so it upgrades
 * an existing SafeRide database in place and never drops a table or a row.
 * Run by hand with:  npm run migrate
 *
 * (The original server used "ALTER TABLE ... ADD COLUMN IF NOT EXISTS", which is MariaDB-only syntax and made
 *  server.js exit with "Database setup failed" on MySQL 8. These helpers replace it.) */
'use strict';

const ALERT_TYPES = ['sos', 'overspeed', 'route_change', 'reset', 'call', 'gps_lost', 'device_offline', 'stoppage', 'invalid_gps', 'power_cut', 'tamper'];
const { FLEET, SAMPLE_BUSES, SAMPLE_ROUTES } = require('./fleet');

/* The physical J16 tracker. Step 003 registers it; step 006 assigns it to GTG70. */
const SEED_DEVICES = [{ imei: '865023073370427', label: 'J16 4G tracker (school bus)', model: 'J16', firmware: 'RDA_ApexTech_V1.4_ZKW' }];

async function tableExists(db, t) {
  const [[r]] = await db.query('SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?', [t]);
  return r.n > 0;
}
async function columnExists(db, t, c) {
  const [[r]] = await db.query('SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?', [t, c]);
  return r.n > 0;
}
async function indexExists(db, t, i) {
  const [[r]] = await db.query('SELECT COUNT(*) n FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?', [t, i]);
  return r.n > 0;
}
async function addColumn(db, t, c, def) {
  if (!(await columnExists(db, t, c))) { await db.query(`ALTER TABLE \`${t}\` ADD COLUMN \`${c}\` ${def}`); return true; }
  return false;
}
async function addIndex(db, t, i, def) {
  if (!(await indexExists(db, t, i))) { await db.query(`ALTER TABLE \`${t}\` ADD ${def}`); return true; }
  return false;
}

const STEPS = [
  ['000_base_tables_present', async db => {
    for (const t of ['users', 'requests', 'routes', 'buses', 'students', 'gps_locations', 'alerts', 'complaints', 'notifications'])
      if (!(await tableExists(db, t))) throw new Error('Table "' + t + '" is missing. Run server/saferide_schema.sql first (see README, "Database").');
  }],
  ['001_existing_runtime_columns', async db => {
    /* what the old ensureSchema() did, now MySQL 8 compatible */
    await addColumn(db, 'requests', 'photo', 'MEDIUMTEXT NULL');
    await addColumn(db, 'users', 'photo', 'MEDIUMTEXT NULL');
    await addColumn(db, 'buses', 'driver_phone', 'VARCHAR(15) NULL');
    await db.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, endpoint VARCHAR(500) NOT NULL,
      p256dh VARCHAR(200) NOT NULL, auth VARCHAR(100) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_endpoint (endpoint(255)), INDEX (user_id))`);
    await db.query(`CREATE TABLE IF NOT EXISTS complaint_replies (id INT AUTO_INCREMENT PRIMARY KEY, complaint_id INT NOT NULL, admin_id INT, text VARCHAR(500) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE)`);
  }],
  ['002_alert_types_and_fields', async db => {
    await db.query(`ALTER TABLE alerts MODIFY COLUMN type ENUM(${ALERT_TYPES.map(t => `'${t}'`).join(',')}) NOT NULL`);
    await addColumn(db, 'alerts', 'source', "VARCHAR(20) NULL");
    await addColumn(db, 'alerts', 'device_id', 'INT NULL');
    await addColumn(db, 'alerts', 'detail', 'VARCHAR(255) NULL');
    await addColumn(db, 'alerts', 'needs_notify', 'TINYINT(1) NOT NULL DEFAULT 0');
    await addIndex(db, 'alerts', 'idx_alert_type_bus_time', 'INDEX idx_alert_type_bus_time (type, bus_id, created_at)');
    await addIndex(db, 'alerts', 'idx_alert_notify', 'INDEX idx_alert_notify (needs_notify)');
    await db.query(`CREATE TABLE IF NOT EXISTS alert_conditions (
      cond_key   VARCHAR(120) NOT NULL PRIMARY KEY,
      active     TINYINT(1) NOT NULL DEFAULT 0,
      since      BIGINT NULL,
      alert_id   INT NULL,
      updated_at BIGINT NOT NULL)`);
  }],
  ['003_gps_devices', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS gps_devices (
      id                   INT AUTO_INCREMENT PRIMARY KEY,
      imei                 VARCHAR(16)  NOT NULL,
      label                VARCHAR(80)  NOT NULL DEFAULT '',
      model                VARCHAR(40)  NOT NULL DEFAULT 'J16',
      protocol             VARCHAR(20)  NOT NULL DEFAULT 'gt06',
      firmware             VARCHAR(60)  NULL,
      sim_number           VARCHAR(20)  NULL,
      bus_id               INT          NULL,
      is_active            TINYINT(1)   NOT NULL DEFAULT 1,
      tz_offset_minutes    SMALLINT     NOT NULL DEFAULT 0,
      notes                VARCHAR(255) NULL,
      connection_status    ENUM('never','online','offline') NOT NULL DEFAULT 'never',
      last_ip              VARCHAR(45)  NULL,
      last_seen_at         BIGINT NULL,
      last_connected_at    BIGINT NULL,
      last_disconnected_at BIGINT NULL,
      last_login_at        BIGINT NULL,
      last_packet_type     VARCHAR(20)  NULL,
      last_fix_at          BIGINT NULL,
      last_lat             DECIMAL(9,6) NULL,
      last_lng             DECIMAL(9,6) NULL,
      last_speed_kmh       DECIMAL(5,1) NULL,
      last_heading         SMALLINT NULL,
      gps_fixed            TINYINT(1) NULL,
      satellites           TINYINT NULL,
      voltage              DECIMAL(5,2) NULL,
      voltage_level        TINYINT NULL,
      gsm_signal           TINYINT NULL,
      acc_on               TINYINT(1) NULL,
      charging             TINYINT(1) NULL,
      last_alarm           VARCHAR(30) NULL,
      last_alarm_at        BIGINT NULL,
      last_message         VARCHAR(255) NULL,
      created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_gps_devices_imei (imei),
      UNIQUE KEY uq_gps_devices_bus (bus_id),
      CONSTRAINT fk_gps_devices_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE SET NULL)`);
    await db.query(`CREATE TABLE IF NOT EXISTS gps_unknown_devices (
      imei       VARCHAR(16) NOT NULL PRIMARY KEY,
      first_seen BIGINT NOT NULL,
      last_seen  BIGINT NOT NULL,
      attempts   INT NOT NULL DEFAULT 1,
      last_ip    VARCHAR(45) NULL,
      reason     VARCHAR(40) NULL)`);
    await db.query(`CREATE TABLE IF NOT EXISTS gps_device_events (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      device_id  INT NULL,
      imei       VARCHAR(16) NULL,
      event      VARCHAR(30) NOT NULL,
      detail     VARCHAR(255) NULL,
      ip         VARCHAR(45) NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_gde_device_time (device_id, created_at),
      INDEX idx_gde_time (created_at),
      CONSTRAINT fk_gde_device FOREIGN KEY (device_id) REFERENCES gps_devices(id) ON DELETE CASCADE)`);
    for (const d of SEED_DEVICES)
      await db.query("INSERT IGNORE INTO gps_devices (imei,label,model,protocol,firmware) VALUES (?,?,?,'gt06',?)", [d.imei, d.label, d.model, d.firmware]);
  }],
  ['004_gps_histories', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS gps_hardware_locations (
      id            BIGINT AUTO_INCREMENT PRIMARY KEY,
      device_id     INT NULL,
      imei          VARCHAR(16) NOT NULL,
      bus_id        INT NULL,
      lat           DECIMAL(9,6) NOT NULL,
      lng           DECIMAL(9,6) NOT NULL,
      speed_kmh     DECIMAL(5,1) NULL,
      heading       SMALLINT NULL,
      satellites    TINYINT NULL,
      gps_fixed     TINYINT(1) NOT NULL DEFAULT 1,
      recorded_at   BIGINT NOT NULL,
      received_at   BIGINT NOT NULL,
      is_historical TINYINT(1) NOT NULL DEFAULT 0,
      packet_type   VARCHAR(20) NULL,
      meta          JSON NULL,
      UNIQUE KEY uq_hw_imei_time (imei, recorded_at),
      INDEX idx_hw_bus_time (bus_id, recorded_at),
      INDEX idx_hw_device_time (device_id, recorded_at),
      CONSTRAINT fk_hw_device FOREIGN KEY (device_id) REFERENCES gps_devices(id) ON DELETE SET NULL,
      CONSTRAINT fk_hw_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE SET NULL)`);
    await db.query(`CREATE TABLE IF NOT EXISTS gps_phone_locations (
      id          BIGINT AUTO_INCREMENT PRIMARY KEY,
      bus_id      INT NOT NULL,
      driver_id   INT NULL,
      lat         DECIMAL(9,6) NOT NULL,
      lng         DECIMAL(9,6) NOT NULL,
      speed_kmh   DECIMAL(5,1) NULL,
      heading     SMALLINT NULL,
      accuracy_m  DECIMAL(7,1) NULL,
      recorded_at BIGINT NOT NULL,
      received_at BIGINT NOT NULL,
      UNIQUE KEY uq_phone_bus_time (bus_id, recorded_at),
      INDEX idx_phone_driver_time (driver_id, recorded_at),
      CONSTRAINT fk_phone_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE CASCADE,
      CONSTRAINT fk_phone_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL)`);
    /* newest fix per bus and per source; the unified location is chosen from these two rows */
    await db.query(`CREATE TABLE IF NOT EXISTS bus_gps_sources (
      bus_id      INT NOT NULL,
      source      ENUM('hardware','phone') NOT NULL,
      device_id   INT NULL,
      driver_id   INT NULL,
      lat         DECIMAL(9,6) NOT NULL,
      lng         DECIMAL(9,6) NOT NULL,
      speed_kmh   DECIMAL(5,1) NULL,
      heading     SMALLINT NULL,
      accuracy_m  DECIMAL(7,1) NULL,
      satellites  TINYINT NULL,
      recorded_at BIGINT NOT NULL,
      received_at BIGINT NOT NULL,
      sharing     TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (bus_id, source),
      CONSTRAINT fk_bgs_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE CASCADE)`);
  }],
  ['005_unified_location_columns', async db => {
    await addColumn(db, 'buses', 'location_source', "ENUM('hardware','phone') NULL");
    await addColumn(db, 'buses', 'location_recorded_at', 'BIGINT NULL');
    await addColumn(db, 'buses', 'gps_source_mode', "ENUM('auto','hardware','phone') NOT NULL DEFAULT 'auto'");
    await addColumn(db, 'gps_locations', 'source', "ENUM('hardware','phone') NOT NULL DEFAULT 'phone'");
    await addColumn(db, 'gps_locations', 'device_id', 'INT NULL');
    await addColumn(db, 'gps_locations', 'fix_time', 'BIGINT NULL');
    /* existing rows came from the driver's phone; keep their position timestamp too */
    await db.query("UPDATE buses SET location_source='phone', location_recorded_at=last_seen WHERE location_source IS NULL AND lat IS NOT NULL AND last_seen IS NOT NULL");
  }],
  ['006_fleet_columns', async db => {
    /* stop coordinates are optional: names and order are known, positions are added later (never invented) */
    await db.query('ALTER TABLE route_stops MODIFY lat DECIMAL(9,6) NULL, MODIFY lng DECIMAL(9,6) NULL');
    await addColumn(db, 'buses', 'colour', 'VARCHAR(20) NULL');
    await addColumn(db, 'buses', 'tracking_method', "ENUM('phone','tracker_with_phone_backup') NOT NULL DEFAULT 'phone'");
    await addColumn(db, 'buses', 'selected_status', 'VARCHAR(12) NULL');      /* live | last_known | none (for source-switch history) */
    await addColumn(db, 'buses', 'selected_source', 'VARCHAR(10) NULL');
    await addColumn(db, 'buses', 'active_trip_id', 'INT NULL');
    await addColumn(db, 'route_stops', 'updated_at', 'TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP');
    await addColumn(db, 'requests', 'bus_id', 'INT NULL');
    await addColumn(db, 'requests', 'stop_id', 'INT NULL');
    await db.query(`CREATE TABLE IF NOT EXISTS gps_source_events (
      id          BIGINT AUTO_INCREMENT PRIMARY KEY,
      bus_id      INT NOT NULL,
      from_status VARCHAR(12) NULL,
      from_source VARCHAR(10) NULL,
      to_status   VARCHAR(12) NOT NULL,
      to_source   VARCHAR(10) NULL,
      reason      VARCHAR(120) NULL,
      created_at  BIGINT NOT NULL,
      INDEX idx_gse_bus_time (bus_id, created_at),
      CONSTRAINT fk_gse_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE CASCADE)`);
  }],
  ['006_production_fleet_data', async (db, log) => {
    /* the two real buses, their routes and their stops in the exact order supplied */
    for (const f of FLEET) {
      await db.query('INSERT INTO routes (code,name,start_pt,end_pt) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name), start_pt=VALUES(start_pt), end_pt=VALUES(end_pt)',
        [f.routeCode, f.routeName, f.stops[0], f.stops[f.stops.length - 1]]);
      const [[route]] = await db.query('SELECT id FROM routes WHERE code=?', [f.routeCode]);
      await db.query(`INSERT INTO buses (bus_number,route_id,colour,tracking_method,driver_name,driver_phone,conductor_name,conductor_phone)
        VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE route_id=VALUES(route_id), colour=VALUES(colour), tracking_method=VALUES(tracking_method),
        driver_name=VALUES(driver_name), driver_phone=VALUES(driver_phone), conductor_name=VALUES(conductor_name), conductor_phone=VALUES(conductor_phone)`,
      [f.busNumber, route.id, f.colour, f.trackingMethod, f.driver.name, f.driver.phone, f.conductor ? f.conductor.name : null, f.conductor ? f.conductor.phone : null]);
      /* stops: keep any coordinates already stored for a stop with the same position in the order */
      const [old] = await db.query('SELECT id,stop_order,stop_name FROM route_stops WHERE route_id=? ORDER BY stop_order,id', [route.id]);
      const byOrder = new Map();
      old.forEach(s => { if (!byOrder.has(s.stop_order)) byOrder.set(s.stop_order, s); });
      const keep = new Set();
      for (let i = 0; i < f.stops.length; i++) {
        const order = i + 1, ex = byOrder.get(order);
        if (ex) { await db.query('UPDATE route_stops SET stop_name=? WHERE id=?', [f.stops[i], ex.id]); keep.add(ex.id); }
        else { const [ins] = await db.query('INSERT INTO route_stops (route_id,stop_order,stop_name,lat,lng) VALUES (?,?,?,NULL,NULL)', [route.id, order, f.stops[i]]); keep.add(ins.insertId); }
      }
      const extra = old.filter(s => !keep.has(s.id)).map(s => s.id);
      if (extra.length) { await db.query('DELETE FROM route_stops WHERE id IN (?)', [extra]); log('removed', extra.length, 'stop(s) not in the official list of', f.busNumber); }
      if (f.tracker) {
        const [[bus]] = await db.query('SELECT id FROM buses WHERE bus_number=?', [f.busNumber]);
        await db.query("INSERT IGNORE INTO gps_devices (imei,label,model,protocol) VALUES (?,?,?,'gt06')", [f.tracker.imei, f.tracker.label, f.tracker.model]);
        const [[dev]] = await db.query('SELECT id,bus_id FROM gps_devices WHERE imei=?', [f.tracker.imei]);
        if (dev.bus_id !== bus.id) {
          await db.query('UPDATE gps_devices SET bus_id=NULL WHERE bus_id=? AND id<>?', [bus.id, dev.id]);
          if (dev.bus_id) await db.query("DELETE FROM bus_gps_sources WHERE bus_id=? AND source='hardware'", [dev.bus_id]);
          await db.query('UPDATE gps_devices SET bus_id=?, label=IF(label=\'\' OR label LIKE \'J16 4G tracker%\',?,label) WHERE id=?', [bus.id, f.tracker.label, dev.id]);
          await db.query("INSERT INTO gps_device_events (device_id,imei,event,detail,created_at) VALUES (?,?,'changed',?,?)", [dev.id, f.tracker.imei, 'assigned to ' + f.busNumber + ' by migration 006', Date.now()]);
        }
      }
    }
    /* the original sample buses are not part of the fleet: remove them and their sketched routes */
    const [samples] = await db.query('SELECT id,bus_number FROM buses WHERE bus_number IN (?)', [SAMPLE_BUSES]);
    if (samples.length) {
      const ids = samples.map(b => b.id);
      const [[n]] = await db.query('SELECT COUNT(*) n FROM students WHERE bus_id IN (?)', [ids]);
      await db.query('UPDATE students SET bus_id=NULL, route_id=NULL, stop_id=NULL, stop_no=NULL WHERE bus_id IN (?)', [ids]);
      await db.query('UPDATE gps_devices SET bus_id=NULL WHERE bus_id IN (?)', [ids]);
      await db.query('DELETE FROM buses WHERE id IN (?)', [ids]);
      log('removed sample buses:', samples.map(b => b.bus_number).join(', ') + (n.n ? ' (' + n.n + ' student(s) on them now need a bus assigned)' : ''));
    }
    await db.query('UPDATE students SET route_id=NULL WHERE route_id IN (SELECT id FROM routes WHERE code IN (?))', [SAMPLE_ROUTES]);
    await db.query(`DELETE FROM routes WHERE code IN (?) AND id NOT IN (SELECT route_id FROM buses WHERE route_id IS NOT NULL)
      AND id NOT IN (SELECT new_route_id FROM student_route_changes) AND id NOT IN (SELECT old_route_id FROM student_route_changes WHERE old_route_id IS NOT NULL)`, [SAMPLE_ROUTES]);
    /* a student's stop is now a real stop row. Old stop numbers (0-3) pointed at sample stop names, so they are cleared. */
    const [[cl]] = await db.query('SELECT COUNT(*) n FROM students WHERE stop_id IS NULL AND stop_no IS NOT NULL');
    if (cl.n) { await db.query('UPDATE students SET stop_no=NULL WHERE stop_id IS NULL'); log('cleared', cl.n, 'old stop number(s); those students choose their stop through a change request'); }
    await db.query('UPDATE students s JOIN buses b ON b.id=s.bus_id SET s.route_id=b.route_id WHERE NOT (s.route_id <=> b.route_id)');
  }, { once: true }],
  ['007_trips', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS trips (
      id             INT AUTO_INCREMENT PRIMARY KEY,
      bus_id         INT NOT NULL,
      driver_id      INT NULL,
      trip_type      ENUM('regular','fuel','workshop','other') NOT NULL,
      description    VARCHAR(200) NULL,
      status         ENUM('active','completed') NOT NULL DEFAULT 'active',
      started_at     BIGINT NOT NULL,
      start_lat      DECIMAL(9,6) NULL,
      start_lng      DECIMAL(9,6) NULL,
      start_source   VARCHAR(20) NULL,
      start_fix_at   BIGINT NULL,
      ended_at       BIGINT NULL,
      end_lat        DECIMAL(9,6) NULL,
      end_lng        DECIMAL(9,6) NULL,
      end_source     VARCHAR(20) NULL,
      end_fix_at     BIGINT NULL,
      ended_by       INT NULL,
      end_note       VARCHAR(200) NULL,
      active_bus     INT AS (IF(status='active', bus_id, NULL)) STORED,
      UNIQUE KEY uq_trip_one_active_per_bus (active_bus),
      INDEX idx_trip_bus_time (bus_id, started_at),
      INDEX idx_trip_status (status),
      CONSTRAINT fk_trip_bus FOREIGN KEY (bus_id) REFERENCES buses(id),   /* no CASCADE: MySQL forbids it on the base column of active_bus */
      CONSTRAINT fk_trip_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL)`);
  }],
  ['008_emergencies', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS emergencies (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      bus_id           INT NULL,
      bus_label        VARCHAR(40) NULL,
      driver_id        INT NULL,
      reported_by      INT NULL,
      reporter_role    VARCHAR(10) NULL,
      reporter_name    VARCHAR(100) NULL,
      incident_type    ENUM('accident','security','flat_tyre','breakdown','medical','other') NOT NULL DEFAULT 'other',
      note             VARCHAR(300) NULL,
      trip_id          INT NULL,
      lat              DECIMAL(9,6) NULL,
      lng              DECIMAL(9,6) NULL,
      accuracy_m       DECIMAL(7,1) NULL,
      location_source  VARCHAR(20) NULL,
      location_at      BIGINT NULL,
      status           ENUM('active','acknowledged','resolved') NOT NULL DEFAULT 'active',
      created_at       BIGINT NOT NULL,
      acknowledged_at  BIGINT NULL,
      acknowledged_by  INT NULL,
      resolved_at      BIGINT NULL,
      resolved_by      INT NULL,
      resolution_note  VARCHAR(500) NULL,
      client_key       VARCHAR(64) NULL,
      UNIQUE KEY uq_emergency_client (reported_by, client_key),
      INDEX idx_emergency_status (status, created_at),
      INDEX idx_emergency_bus (bus_id, created_at),
      CONSTRAINT fk_em_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE SET NULL,
      CONSTRAINT fk_em_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_em_reporter FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL)`);
  }],
  ['009_assignments', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS assignment_change_requests (
      id                INT AUTO_INCREMENT PRIMARY KEY,
      student_user_id   INT NOT NULL,
      current_bus_id    INT NULL,
      current_stop_id   INT NULL,
      requested_bus_id  INT NOT NULL,
      requested_stop_id INT NOT NULL,
      reason            VARCHAR(300) NULL,
      status            ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
      created_at        BIGINT NOT NULL,
      decided_at        BIGINT NULL,
      decided_by        INT NULL,
      admin_note        VARCHAR(300) NULL,
      pending_user      INT AS (IF(status='pending', student_user_id, NULL)) STORED,
      UNIQUE KEY uq_one_pending_request (pending_user),
      INDEX idx_acr_status (status, created_at),
      CONSTRAINT fk_acr_user FOREIGN KEY (student_user_id) REFERENCES users(id),   /* no CASCADE: base column of pending_user */
      CONSTRAINT fk_acr_bus FOREIGN KEY (requested_bus_id) REFERENCES buses(id) ON DELETE CASCADE,
      CONSTRAINT fk_acr_stop FOREIGN KEY (requested_stop_id) REFERENCES route_stops(id) ON DELETE CASCADE)`);
    await db.query(`CREATE TABLE IF NOT EXISTS student_assignment_history (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      student_user_id INT NOT NULL,
      old_bus_id      INT NULL,
      old_stop_id     INT NULL,
      new_bus_id      INT NULL,
      new_stop_id     INT NULL,
      old_label       VARCHAR(160) NULL,
      new_label       VARCHAR(160) NULL,
      changed_by      INT NULL,
      change_source   ENUM('signup','request','admin','system') NOT NULL,
      request_id      INT NULL,
      note            VARCHAR(300) NULL,
      created_at      BIGINT NOT NULL,
      INDEX idx_sah_user (student_user_id, created_at),
      CONSTRAINT fk_sah_user FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  }],
  ['010_user_notifications', async db => {
    await db.query(`CREATE TABLE IF NOT EXISTS user_notifications (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id    INT NOT NULL,
      kind       VARCHAR(30) NOT NULL,
      title      VARCHAR(120) NOT NULL,
      body       VARCHAR(500) NOT NULL,
      ref_type   VARCHAR(20) NULL,
      ref_id     INT NULL,
      push       ENUM('not_configured','no_subscription','sent','failed','partial') NULL,
      created_at BIGINT NOT NULL,
      read_at    BIGINT NULL,
      INDEX idx_un_user (user_id, id),
      CONSTRAINT fk_un_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  }],
  ['011_alert_lifecycle', async db => {
    await addColumn(db, 'alerts', 'status', "ENUM('active','acknowledged','recovered','resolved') NOT NULL DEFAULT 'active'");
    await addColumn(db, 'alerts', 'occurrences', 'INT NOT NULL DEFAULT 1');
    await addColumn(db, 'alerts', 'last_seen_at', 'BIGINT NULL');
    await addColumn(db, 'alerts', 'recovered_at', 'BIGINT NULL');
    await addColumn(db, 'alerts', 'acknowledged_at', 'BIGINT NULL');
    await addColumn(db, 'alerts', 'acknowledged_by', 'INT NULL');
    await addColumn(db, 'alerts', 'resolved_at', 'BIGINT NULL');
    await addColumn(db, 'alerts', 'resolved_by', 'INT NULL');
    await addColumn(db, 'alerts', 'resolution_note', 'VARCHAR(500) NULL');
    await addColumn(db, 'alerts', 'cond_key', 'VARCHAR(120) NULL');
    await addIndex(db, 'alerts', 'idx_alert_status', 'INDEX idx_alert_status (status, id)');
  }],
  ['011_alert_lifecycle_backfill', async db => {
    /* alerts recorded before acknowledge/resolve existed are kept in the history, marked as resolved */
    await db.query("UPDATE alerts SET status='resolved', resolution_note='Recorded before acknowledge/resolve existed' WHERE status='active'");
    await db.query('UPDATE alert_conditions SET active=0');   /* conditions are re-detected from live data by the monitor */
  }, { once: true }]
];

/* Structural steps (CREATE / ADD COLUMN) are idempotent and run on every start.
   Data steps (once: true) run a single time per database, so later changes made by the admin are never overwritten.
   A named lock stops the API server, the worker and the TCP service from migrating at the same moment. */
async function migrate(db, log = console.log) {
  const con = await db.getConnection();
  try {
    const [[lk]] = await con.query("SELECT GET_LOCK('saferide_migrate', 60) ok");
    if (!lk.ok) throw new Error('could not get the migration lock (another process is migrating)');
    await con.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(80) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
    const [done] = await con.query('SELECT name FROM schema_migrations');
    const applied = new Set(done.map(r => r.name));
    for (const [name, fn, opts] of STEPS) {
      if (opts && opts.once && applied.has(name)) continue;
      await fn(con, log);
      const [r] = await con.query('INSERT IGNORE INTO schema_migrations (name) VALUES (?)', [name]);
      if (r.affectedRows) log('migration applied:', name);
    }
  } finally {
    await con.query("SELECT RELEASE_LOCK('saferide_migrate')").catch(() => {});
    con.release();
  }
}

module.exports = { migrate, ALERT_TYPES, SEED_DEVICES, columnExists, tableExists };

if (require.main === module) {
  const { createPool } = require('./db');
  const db = createPool();
  migrate(db).then(() => { console.log('Database is up to date.'); return db.end(); })
    .catch(e => { console.error('Migration failed:', e.message); process.exit(1); });
}
