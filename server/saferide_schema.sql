-- SafeRide MySQL schema (MySQL 8+)
-- Run in MySQL Workbench or: mysql -u root -p < saferide_schema.sql

CREATE DATABASE IF NOT EXISTS saferide
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE saferide;

-- 1. Sign-up requests (what the sign-up form sends, waiting for the admin)
CREATE TABLE requests (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  father_name VARCHAR(100) NOT NULL,
  cnic        CHAR(13)     NOT NULL,
  phone       VARCHAR(15)  NOT NULL,            -- +923460602252
  email       VARCHAR(120) NOT NULL,
  photo       MEDIUMTEXT,
  role        ENUM('student','driver','admin') NOT NULL,
  dept        VARCHAR(80),                      -- students
  roll_no     VARCHAR(30),                      -- students
  staff_id    VARCHAR(30),                      -- driver / instructor ID
  trade       VARCHAR(60),
  scale       VARCHAR(20),
  status      ENUM('pending','approved','declined') NOT NULL DEFAULT 'pending',
  username    VARCHAR(30),                      -- filled when approved
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL
);

-- 2. Users (approved accounts). Store only a HASH of the password, never the password.
CREATE TABLE users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(30)  NOT NULL UNIQUE,   -- UNIQUE = no two people share a username
  password_hash VARCHAR(255) NOT NULL,          -- bcrypt hash made by your server code
  name          VARCHAR(100) NOT NULL,
  father_name   VARCHAR(100),
  cnic          CHAR(13) UNIQUE,
  phone         VARCHAR(15)  NOT NULL,
  email         VARCHAR(120) NOT NULL,
  photo         MEDIUMTEXT,
  role          ENUM('student','driver','admin') NOT NULL,
  status        ENUM('approved','suspended') NOT NULL DEFAULT 'approved',
  request_id    INT,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (request_id) REFERENCES requests(id)
);

-- 3. Routes
CREATE TABLE routes (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  code      VARCHAR(10) NOT NULL UNIQUE,        -- R-12
  name      VARCHAR(100) NOT NULL,
  start_pt  VARCHAR(100),
  end_pt    VARCHAR(100) DEFAULT 'College'
);

CREATE TABLE route_stops (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  route_id   INT NOT NULL,
  stop_order INT NOT NULL,
  stop_name  VARCHAR(100) NOT NULL,
  lat        DECIMAL(9,6) NOT NULL,
  lng        DECIMAL(9,6) NOT NULL,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
);

-- 4. Buses (fleet overview: available or not, and why)
CREATE TABLE buses (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  bus_number    VARCHAR(20) NOT NULL UNIQUE,
  route_id      INT,
  driver_id     INT,                            -- a user with role 'driver'
  conductor_name  VARCHAR(100),
  conductor_phone VARCHAR(15),
  availability  ENUM('available','unavailable') NOT NULL DEFAULT 'available',
  on_trip       TINYINT(1) NOT NULL DEFAULT 0,  -- 1 after the driver presses Start trip
  unavailable_reason VARCHAR(100),              -- e.g. no diesel, tyre puncture
  lat           DECIMAL(9,6),                   -- last known position (live map)
  lng           DECIMAL(9,6),
  speed_kmh     DECIMAL(5,1),
  heading       SMALLINT,
  last_seen     BIGINT,                         -- time of last update, in milliseconds
  driver_name   VARCHAR(100),
  driver_phone  VARCHAR(15),
  FOREIGN KEY (route_id)  REFERENCES routes(id) ON DELETE SET NULL,
  FOREIGN KEY (driver_id) REFERENCES users(id)  ON DELETE SET NULL
);

-- 5. Students (extra details for student users)
CREATE TABLE students (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  user_id   INT NOT NULL UNIQUE,
  dept      VARCHAR(80) NOT NULL,
  roll_no   VARCHAR(30) NOT NULL UNIQUE,
  route_id  INT,
  stop_id   INT,                                -- the student's own boarding stop
  stop_no   TINYINT,                            -- stop number 0-3 chosen on the website
  bus_id    INT,
  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE CASCADE,
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE SET NULL,
  FOREIGN KEY (stop_id)  REFERENCES route_stops(id) ON DELETE SET NULL,
  FOREIGN KEY (bus_id)   REFERENCES buses(id)  ON DELETE SET NULL
);

-- 6. GPS locations (one row per position update, about every 4 seconds while on a trip)
CREATE TABLE gps_locations (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  bus_id      INT NOT NULL,
  lat         DECIMAL(9,6) NOT NULL,
  lng         DECIMAL(9,6) NOT NULL,
  speed_kmh   DECIMAL(5,1),
  heading     SMALLINT,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bus_time (bus_id, recorded_at),
  FOREIGN KEY (bus_id) REFERENCES buses(id) ON DELETE CASCADE
);

-- 7. Alerts (SOS, overspeed, route change, password reset request)
CREATE TABLE alerts (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  type       ENUM('sos','overspeed','route_change','reset','call') NOT NULL,
  bus_id     INT,
  user_id    INT,
  who        VARCHAR(100),
  bus_label  VARCHAR(40),                       -- e.g. Bus 12
  phone      VARCHAR(15),
  lat        DECIMAL(9,6),
  lng        DECIMAL(9,6),
  speed_kmh  DECIMAL(5,1),
  stop_minutes INT,                             -- how long the bus has been stopped (SOS)
  off_route_minutes INT,
  km_travelled DECIMAL(6,1),
  resolved   TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (bus_id)  REFERENCES buses(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 8. Complaints (students, about a bus)
CREATE TABLE complaints (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  who        VARCHAR(100),
  bus_label  VARCHAR(40),
  bus_id     INT,
  text       VARCHAR(1000) NOT NULL,
  resolved   TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  edited_at  TIMESTAMP NULL DEFAULT NULL,        -- set when the student edits it (allowed for 10 minutes)
  FOREIGN KEY (user_id) REFERENCES users(id)  ON DELETE CASCADE,
  FOREIGN KEY (bus_id)  REFERENCES buses(id)  ON DELETE SET NULL
);

-- 9. Student's own route: history of route/stop changes (Personal info page)
CREATE TABLE student_route_changes (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  student_id    INT NOT NULL,
  old_route_id  INT,
  new_route_id  INT NOT NULL,
  new_stop_id   INT,
  changed_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id)   REFERENCES students(id)   ON DELETE CASCADE,
  FOREIGN KEY (old_route_id) REFERENCES routes(id)     ON DELETE SET NULL,
  FOREIGN KEY (new_route_id) REFERENCES routes(id),
  FOREIGN KEY (new_stop_id)  REFERENCES route_stops(id) ON DELETE SET NULL
);

-- 10. Smart ETA: latest estimate for each bus and stop, refreshed by the server
CREATE TABLE eta_estimates (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  bus_id        INT NOT NULL,
  stop_id       INT NOT NULL,
  distance_km   DECIMAL(6,2),                   -- distance left to the stop
  avg_speed_kmh DECIMAL(5,1),                   -- recent average speed used
  eta_minutes   INT NOT NULL,
  calculated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bus_stop (bus_id, stop_id),     -- one current row per bus and stop
  FOREIGN KEY (bus_id)  REFERENCES buses(id)       ON DELETE CASCADE,
  FOREIGN KEY (stop_id) REFERENCES route_stops(id) ON DELETE CASCADE
);

-- 11. Notification log: every SMS / WhatsApp / email sent, and whether it worked
CREATE TABLE notifications (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  user_id      INT,                             -- who received it
  alert_id     INT,                             -- the alert that caused it, if any
  channel      ENUM('sms','whatsapp','email') NOT NULL,
  sent_to      VARCHAR(120) NOT NULL,           -- phone number or email used
  kind         ENUM('login','sos','overspeed','route_change','eta','other','call') NOT NULL,
  message      VARCHAR(1000) NOT NULL,          -- do not put passwords here
  status       ENUM('queued','sent','failed') NOT NULL DEFAULT 'queued',
  error_text   VARCHAR(255),
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  sent_at      TIMESTAMP NULL,
  INDEX idx_user_time (user_id, created_at),
  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE SET NULL,
  FOREIGN KEY (alert_id) REFERENCES alerts(id) ON DELETE SET NULL
);

-- Sample data to test with
INSERT INTO routes (code, name, start_pt) VALUES ('R-12','Route 12','Gujrat City'),('R-07','Route 07','Gujrat City'),('R-21','Route 21','Gujrat City');
INSERT INTO buses (bus_number, route_id) VALUES ('Bus 12',1),('Bus 07',2),('Bus 21',3);

-- replies the transport office sends back to a complaint (texted and emailed to the sender)
CREATE TABLE IF NOT EXISTS complaint_replies (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  complaint_id INT NOT NULL,
  admin_id     INT,
  text         VARCHAR(500) NOT NULL,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE CASCADE
);

-- Bus GBA895 (yellow bus): driver, conductor and route
INSERT IGNORE INTO routes (code, name, start_pt) VALUES ('GBA-895', 'GBA895 route', 'Moin u din pur');
INSERT INTO buses (bus_number, route_id, driver_name, driver_phone, conductor_name, conductor_phone)
  VALUES ('GBA895', (SELECT id FROM routes WHERE code='GBA-895'), 'Saim Bilal', '03110486385', 'Syed Abdullah', '03244567156')
  ON DUPLICATE KEY UPDATE driver_name=VALUES(driver_name), driver_phone=VALUES(driver_phone),
    conductor_name=VALUES(conductor_name), conductor_phone=VALUES(conductor_phone), route_id=VALUES(route_id);