-- SafeRide migration 002: dual GPS (tracker + phone), GPS devices, alert types, MySQL 8 fixes.
-- Generated from server/lib/migrate.js on a fresh saferide_schema.sql database.
-- You normally do NOT need this file: the API server and "npm run migrate" apply the same changes automatically and safely
-- (they check information_schema first, so they can run on an already-upgraded database). Run this file by hand only on a
-- database created from server/saferide_schema.sql that has never been upgraded:  mysql -u root -p saferide < 002_dual_gps_and_devices.sql

USE saferide;

CREATE TABLE IF NOT EXISTS push_subscriptions (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, endpoint VARCHAR(500) NOT NULL,
      p256dh VARCHAR(200) NOT NULL, auth VARCHAR(100) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_endpoint (endpoint(255)), INDEX (user_id));

CREATE TABLE IF NOT EXISTS complaint_replies (id INT AUTO_INCREMENT PRIMARY KEY, complaint_id INT NOT NULL, admin_id INT, text VARCHAR(500) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE);

ALTER TABLE alerts MODIFY COLUMN type ENUM('sos','overspeed','route_change','reset','call','gps_lost','device_offline','stoppage','invalid_gps','power_cut','tamper') NOT NULL;

ALTER TABLE `alerts` ADD COLUMN `source` VARCHAR(20) NULL;

ALTER TABLE `alerts` ADD COLUMN `device_id` INT NULL;

ALTER TABLE `alerts` ADD COLUMN `detail` VARCHAR(255) NULL;

ALTER TABLE `alerts` ADD COLUMN `needs_notify` TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE `alerts` ADD INDEX idx_alert_type_bus_time (type, bus_id, created_at);

ALTER TABLE `alerts` ADD INDEX idx_alert_notify (needs_notify);

CREATE TABLE IF NOT EXISTS alert_conditions (
      cond_key   VARCHAR(120) NOT NULL PRIMARY KEY,
      active     TINYINT(1) NOT NULL DEFAULT 0,
      since      BIGINT NULL,
      alert_id   INT NULL,
      updated_at BIGINT NOT NULL);

CREATE TABLE IF NOT EXISTS gps_devices (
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
      CONSTRAINT fk_gps_devices_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE SET NULL);

CREATE TABLE IF NOT EXISTS gps_unknown_devices (
      imei       VARCHAR(16) NOT NULL PRIMARY KEY,
      first_seen BIGINT NOT NULL,
      last_seen  BIGINT NOT NULL,
      attempts   INT NOT NULL DEFAULT 1,
      last_ip    VARCHAR(45) NULL,
      reason     VARCHAR(40) NULL);

CREATE TABLE IF NOT EXISTS gps_device_events (
      id         BIGINT AUTO_INCREMENT PRIMARY KEY,
      device_id  INT NULL,
      imei       VARCHAR(16) NULL,
      event      VARCHAR(30) NOT NULL,
      detail     VARCHAR(255) NULL,
      ip         VARCHAR(45) NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_gde_device_time (device_id, created_at),
      INDEX idx_gde_time (created_at),
      CONSTRAINT fk_gde_device FOREIGN KEY (device_id) REFERENCES gps_devices(id) ON DELETE CASCADE);

INSERT IGNORE INTO gps_devices (imei,label,model,protocol,firmware) VALUES ('865023073370427','J16 4G tracker (school bus)','J16','gt06','RDA_ApexTech_V1.4_ZKW');

CREATE TABLE IF NOT EXISTS gps_hardware_locations (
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
      CONSTRAINT fk_hw_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE SET NULL);

CREATE TABLE IF NOT EXISTS gps_phone_locations (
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
      CONSTRAINT fk_phone_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL);

CREATE TABLE IF NOT EXISTS bus_gps_sources (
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
      CONSTRAINT fk_bgs_bus FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE CASCADE);

ALTER TABLE `buses` ADD COLUMN `location_source` ENUM('hardware','phone') NULL;

ALTER TABLE `buses` ADD COLUMN `location_recorded_at` BIGINT NULL;

ALTER TABLE `buses` ADD COLUMN `gps_source_mode` ENUM('auto','hardware','phone') NOT NULL DEFAULT 'auto';

ALTER TABLE `gps_locations` ADD COLUMN `source` ENUM('hardware','phone') NOT NULL DEFAULT 'phone';

ALTER TABLE `gps_locations` ADD COLUMN `device_id` INT NULL;

ALTER TABLE `gps_locations` ADD COLUMN `fix_time` BIGINT NULL;

UPDATE buses SET location_source='phone', location_recorded_at=last_seen WHERE location_source IS NULL AND lat IS NOT NULL AND last_seen IS NOT NULL;
