-- SafeRide FULL schema (MySQL 8), version 3: the original tables plus every migration, for a NEW installation.
-- Generated from a fresh database after server/saferide_schema.sql + "npm run migrate" (server/lib/migrate.js).
-- Contains the two college buses (GBA895, GTG70), their routes and stops (no coordinates), the J16 tracker on GTG70.
-- No people, passwords or personal data. Existing databases: do NOT run this file (it stops at the first existing table); run  cd server && npm run migrate
--   mysql -u root -p < database/saferide_full_schema.sql
--   cd server && npm run migrate && node create-admin.js <username> <password> "Transport Office" && npm run provision-drivers

CREATE DATABASE IF NOT EXISTS saferide CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE saferide;


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `alert_conditions` (
  `cond_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '0',
  `since` bigint DEFAULT NULL,
  `alert_id` int DEFAULT NULL,
  `updated_at` bigint NOT NULL,
  PRIMARY KEY (`cond_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `alerts` (
  `id` int NOT NULL AUTO_INCREMENT,
  `type` enum('sos','overspeed','route_change','reset','call','gps_lost','device_offline','stoppage','invalid_gps','power_cut','tamper') COLLATE utf8mb4_unicode_ci NOT NULL,
  `bus_id` int DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  `who` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bus_label` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(15) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lat` decimal(9,6) DEFAULT NULL,
  `lng` decimal(9,6) DEFAULT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `stop_minutes` int DEFAULT NULL,
  `off_route_minutes` int DEFAULT NULL,
  `km_travelled` decimal(6,1) DEFAULT NULL,
  `resolved` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `source` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `device_id` int DEFAULT NULL,
  `detail` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `needs_notify` tinyint(1) NOT NULL DEFAULT '0',
  `status` enum('active','acknowledged','recovered','resolved') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `occurrences` int NOT NULL DEFAULT '1',
  `last_seen_at` bigint DEFAULT NULL,
  `recovered_at` bigint DEFAULT NULL,
  `acknowledged_at` bigint DEFAULT NULL,
  `acknowledged_by` int DEFAULT NULL,
  `resolved_at` bigint DEFAULT NULL,
  `resolved_by` int DEFAULT NULL,
  `resolution_note` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cond_key` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `bus_id` (`bus_id`),
  KEY `user_id` (`user_id`),
  KEY `idx_alert_type_bus_time` (`type`,`bus_id`,`created_at`),
  KEY `idx_alert_notify` (`needs_notify`),
  KEY `idx_alert_status` (`status`,`id`),
  CONSTRAINT `alerts_ibfk_1` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL,
  CONSTRAINT `alerts_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `assignment_change_requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `student_user_id` int NOT NULL,
  `current_bus_id` int DEFAULT NULL,
  `current_stop_id` int DEFAULT NULL,
  `requested_bus_id` int NOT NULL,
  `requested_stop_id` int NOT NULL,
  `reason` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('pending','approved','rejected','cancelled') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `created_at` bigint NOT NULL,
  `decided_at` bigint DEFAULT NULL,
  `decided_by` int DEFAULT NULL,
  `admin_note` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `pending_user` int GENERATED ALWAYS AS (if((`status` = _utf8mb4'pending'),`student_user_id`,NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_one_pending_request` (`pending_user`),
  KEY `idx_acr_status` (`status`,`created_at`),
  KEY `fk_acr_user` (`student_user_id`),
  KEY `fk_acr_bus` (`requested_bus_id`),
  KEY `fk_acr_stop` (`requested_stop_id`),
  CONSTRAINT `fk_acr_bus` FOREIGN KEY (`requested_bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_acr_stop` FOREIGN KEY (`requested_stop_id`) REFERENCES `route_stops` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_acr_user` FOREIGN KEY (`student_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `bus_gps_sources` (
  `bus_id` int NOT NULL,
  `source` enum('hardware','phone') COLLATE utf8mb4_unicode_ci NOT NULL,
  `device_id` int DEFAULT NULL,
  `driver_id` int DEFAULT NULL,
  `lat` decimal(9,6) NOT NULL,
  `lng` decimal(9,6) NOT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `heading` smallint DEFAULT NULL,
  `accuracy_m` decimal(7,1) DEFAULT NULL,
  `satellites` tinyint DEFAULT NULL,
  `recorded_at` bigint NOT NULL,
  `received_at` bigint NOT NULL,
  `sharing` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`bus_id`,`source`),
  CONSTRAINT `fk_bgs_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `buses` (
  `id` int NOT NULL AUTO_INCREMENT,
  `bus_number` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `route_id` int DEFAULT NULL,
  `driver_id` int DEFAULT NULL,
  `conductor_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `conductor_phone` varchar(15) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `availability` enum('available','unavailable') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'available',
  `on_trip` tinyint(1) NOT NULL DEFAULT '0',
  `unavailable_reason` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lat` decimal(9,6) DEFAULT NULL,
  `lng` decimal(9,6) DEFAULT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `heading` smallint DEFAULT NULL,
  `last_seen` bigint DEFAULT NULL,
  `driver_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `driver_phone` varchar(15) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location_source` enum('hardware','phone') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location_recorded_at` bigint DEFAULT NULL,
  `gps_source_mode` enum('auto','hardware','phone') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'auto',
  `colour` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tracking_method` enum('phone','tracker_with_phone_backup') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'phone',
  `selected_status` varchar(12) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `selected_source` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `active_trip_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bus_number` (`bus_number`),
  KEY `route_id` (`route_id`),
  KEY `driver_id` (`driver_id`),
  CONSTRAINT `buses_ibfk_1` FOREIGN KEY (`route_id`) REFERENCES `routes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `buses_ibfk_2` FOREIGN KEY (`driver_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `complaint_replies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `complaint_id` int NOT NULL,
  `admin_id` int DEFAULT NULL,
  `text` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `complaint_id` (`complaint_id`),
  CONSTRAINT `complaint_replies_ibfk_1` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `complaints` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `who` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bus_label` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bus_id` int DEFAULT NULL,
  `text` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `resolved` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `edited_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_id` (`user_id`),
  KEY `bus_id` (`bus_id`),
  CONSTRAINT `complaints_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `complaints_ibfk_2` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `emergencies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `bus_id` int DEFAULT NULL,
  `bus_label` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `driver_id` int DEFAULT NULL,
  `reported_by` int DEFAULT NULL,
  `reporter_role` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reporter_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `incident_type` enum('accident','security','flat_tyre','breakdown','medical','other') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'other',
  `note` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `trip_id` int DEFAULT NULL,
  `lat` decimal(9,6) DEFAULT NULL,
  `lng` decimal(9,6) DEFAULT NULL,
  `accuracy_m` decimal(7,1) DEFAULT NULL,
  `location_source` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location_at` bigint DEFAULT NULL,
  `status` enum('active','acknowledged','resolved') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `created_at` bigint NOT NULL,
  `acknowledged_at` bigint DEFAULT NULL,
  `acknowledged_by` int DEFAULT NULL,
  `resolved_at` bigint DEFAULT NULL,
  `resolved_by` int DEFAULT NULL,
  `resolution_note` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `client_key` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_emergency_client` (`reported_by`,`client_key`),
  KEY `idx_emergency_status` (`status`,`created_at`),
  KEY `idx_emergency_bus` (`bus_id`,`created_at`),
  KEY `fk_em_driver` (`driver_id`),
  CONSTRAINT `fk_em_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_em_driver` FOREIGN KEY (`driver_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_em_reporter` FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `eta_estimates` (
  `id` int NOT NULL AUTO_INCREMENT,
  `bus_id` int NOT NULL,
  `stop_id` int NOT NULL,
  `distance_km` decimal(6,2) DEFAULT NULL,
  `avg_speed_kmh` decimal(5,1) DEFAULT NULL,
  `eta_minutes` int NOT NULL,
  `calculated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bus_stop` (`bus_id`,`stop_id`),
  KEY `stop_id` (`stop_id`),
  CONSTRAINT `eta_estimates_ibfk_1` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `eta_estimates_ibfk_2` FOREIGN KEY (`stop_id`) REFERENCES `route_stops` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_device_events` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `device_id` int DEFAULT NULL,
  `imei` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `event` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `detail` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` bigint NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_gde_device_time` (`device_id`,`created_at`),
  KEY `idx_gde_time` (`created_at`),
  CONSTRAINT `fk_gde_device` FOREIGN KEY (`device_id`) REFERENCES `gps_devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_devices` (
  `id` int NOT NULL AUTO_INCREMENT,
  `imei` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `model` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'J16',
  `protocol` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'gt06',
  `firmware` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sim_number` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bus_id` int DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `tz_offset_minutes` smallint NOT NULL DEFAULT '0',
  `notes` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `connection_status` enum('never','online','offline') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'never',
  `last_ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_seen_at` bigint DEFAULT NULL,
  `last_connected_at` bigint DEFAULT NULL,
  `last_disconnected_at` bigint DEFAULT NULL,
  `last_login_at` bigint DEFAULT NULL,
  `last_packet_type` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_fix_at` bigint DEFAULT NULL,
  `last_lat` decimal(9,6) DEFAULT NULL,
  `last_lng` decimal(9,6) DEFAULT NULL,
  `last_speed_kmh` decimal(5,1) DEFAULT NULL,
  `last_heading` smallint DEFAULT NULL,
  `gps_fixed` tinyint(1) DEFAULT NULL,
  `satellites` tinyint DEFAULT NULL,
  `voltage` decimal(5,2) DEFAULT NULL,
  `voltage_level` tinyint DEFAULT NULL,
  `gsm_signal` tinyint DEFAULT NULL,
  `acc_on` tinyint(1) DEFAULT NULL,
  `charging` tinyint(1) DEFAULT NULL,
  `last_alarm` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_alarm_at` bigint DEFAULT NULL,
  `last_message` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_gps_devices_imei` (`imei`),
  UNIQUE KEY `uq_gps_devices_bus` (`bus_id`),
  CONSTRAINT `fk_gps_devices_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_hardware_locations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `device_id` int DEFAULT NULL,
  `imei` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `bus_id` int DEFAULT NULL,
  `lat` decimal(9,6) NOT NULL,
  `lng` decimal(9,6) NOT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `heading` smallint DEFAULT NULL,
  `satellites` tinyint DEFAULT NULL,
  `gps_fixed` tinyint(1) NOT NULL DEFAULT '1',
  `recorded_at` bigint NOT NULL,
  `received_at` bigint NOT NULL,
  `is_historical` tinyint(1) NOT NULL DEFAULT '0',
  `packet_type` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `meta` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_hw_imei_time` (`imei`,`recorded_at`),
  KEY `idx_hw_bus_time` (`bus_id`,`recorded_at`),
  KEY `idx_hw_device_time` (`device_id`,`recorded_at`),
  CONSTRAINT `fk_hw_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_hw_device` FOREIGN KEY (`device_id`) REFERENCES `gps_devices` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_locations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `bus_id` int NOT NULL,
  `lat` decimal(9,6) NOT NULL,
  `lng` decimal(9,6) NOT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `heading` smallint DEFAULT NULL,
  `recorded_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `source` enum('hardware','phone') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'phone',
  `device_id` int DEFAULT NULL,
  `fix_time` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_bus_time` (`bus_id`,`recorded_at`),
  CONSTRAINT `gps_locations_ibfk_1` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_phone_locations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `bus_id` int NOT NULL,
  `driver_id` int DEFAULT NULL,
  `lat` decimal(9,6) NOT NULL,
  `lng` decimal(9,6) NOT NULL,
  `speed_kmh` decimal(5,1) DEFAULT NULL,
  `heading` smallint DEFAULT NULL,
  `accuracy_m` decimal(7,1) DEFAULT NULL,
  `recorded_at` bigint NOT NULL,
  `received_at` bigint NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_phone_bus_time` (`bus_id`,`recorded_at`),
  KEY `idx_phone_driver_time` (`driver_id`,`recorded_at`),
  CONSTRAINT `fk_phone_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_phone_driver` FOREIGN KEY (`driver_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_source_events` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `bus_id` int NOT NULL,
  `from_status` varchar(12) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `from_source` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `to_status` varchar(12) COLLATE utf8mb4_unicode_ci NOT NULL,
  `to_source` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` bigint NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_gse_bus_time` (`bus_id`,`created_at`),
  CONSTRAINT `fk_gse_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gps_unknown_devices` (
  `imei` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `first_seen` bigint NOT NULL,
  `last_seen` bigint NOT NULL,
  `attempts` int NOT NULL DEFAULT '1',
  `last_ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`imei`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int DEFAULT NULL,
  `alert_id` int DEFAULT NULL,
  `channel` enum('sms','whatsapp','email') COLLATE utf8mb4_unicode_ci NOT NULL,
  `sent_to` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `kind` enum('login','sos','overspeed','route_change','eta','other','call') COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('queued','sent','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'queued',
  `error_text` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_user_time` (`user_id`,`created_at`),
  KEY `alert_id` (`alert_id`),
  CONSTRAINT `notifications_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `notifications_ibfk_2` FOREIGN KEY (`alert_id`) REFERENCES `alerts` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `push_subscriptions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `endpoint` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `p256dh` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `auth` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_endpoint` (`endpoint`(255)),
  KEY `user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `requests` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `father_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `cnic` char(13) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone` varchar(15) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('student','driver','admin') COLLATE utf8mb4_unicode_ci NOT NULL,
  `dept` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `roll_no` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `staff_id` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `trade` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `scale` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `photo` mediumtext COLLATE utf8mb4_unicode_ci,
  `status` enum('pending','approved','declined') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `username` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `bus_id` int DEFAULT NULL,
  `stop_id` int DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `route_stops` (
  `id` int NOT NULL AUTO_INCREMENT,
  `route_id` int NOT NULL,
  `stop_order` int NOT NULL,
  `stop_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `lat` decimal(9,6) DEFAULT NULL,
  `lng` decimal(9,6) DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `route_id` (`route_id`),
  CONSTRAINT `route_stops_ibfk_1` FOREIGN KEY (`route_id`) REFERENCES `routes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=36 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `routes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `start_pt` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `end_pt` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'College',
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `schema_migrations` (
  `name` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `applied_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `student_assignment_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `student_user_id` int NOT NULL,
  `old_bus_id` int DEFAULT NULL,
  `old_stop_id` int DEFAULT NULL,
  `new_bus_id` int DEFAULT NULL,
  `new_stop_id` int DEFAULT NULL,
  `old_label` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `new_label` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `changed_by` int DEFAULT NULL,
  `change_source` enum('signup','request','admin','system') COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_id` int DEFAULT NULL,
  `note` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` bigint NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sah_user` (`student_user_id`,`created_at`),
  CONSTRAINT `fk_sah_user` FOREIGN KEY (`student_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `student_route_changes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `student_id` int NOT NULL,
  `old_route_id` int DEFAULT NULL,
  `new_route_id` int NOT NULL,
  `new_stop_id` int DEFAULT NULL,
  `changed_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `student_id` (`student_id`),
  KEY `old_route_id` (`old_route_id`),
  KEY `new_route_id` (`new_route_id`),
  KEY `new_stop_id` (`new_stop_id`),
  CONSTRAINT `student_route_changes_ibfk_1` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`) ON DELETE CASCADE,
  CONSTRAINT `student_route_changes_ibfk_2` FOREIGN KEY (`old_route_id`) REFERENCES `routes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `student_route_changes_ibfk_3` FOREIGN KEY (`new_route_id`) REFERENCES `routes` (`id`),
  CONSTRAINT `student_route_changes_ibfk_4` FOREIGN KEY (`new_stop_id`) REFERENCES `route_stops` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `students` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `dept` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `roll_no` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `route_id` int DEFAULT NULL,
  `stop_id` int DEFAULT NULL,
  `stop_no` tinyint DEFAULT NULL,
  `bus_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_id` (`user_id`),
  UNIQUE KEY `roll_no` (`roll_no`),
  KEY `route_id` (`route_id`),
  KEY `stop_id` (`stop_id`),
  KEY `bus_id` (`bus_id`),
  CONSTRAINT `students_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `students_ibfk_2` FOREIGN KEY (`route_id`) REFERENCES `routes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `students_ibfk_3` FOREIGN KEY (`stop_id`) REFERENCES `route_stops` (`id`) ON DELETE SET NULL,
  CONSTRAINT `students_ibfk_4` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `trips` (
  `id` int NOT NULL AUTO_INCREMENT,
  `bus_id` int NOT NULL,
  `driver_id` int DEFAULT NULL,
  `trip_type` enum('regular','fuel','workshop','other') COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('active','completed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `started_at` bigint NOT NULL,
  `start_lat` decimal(9,6) DEFAULT NULL,
  `start_lng` decimal(9,6) DEFAULT NULL,
  `start_source` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `start_fix_at` bigint DEFAULT NULL,
  `ended_at` bigint DEFAULT NULL,
  `end_lat` decimal(9,6) DEFAULT NULL,
  `end_lng` decimal(9,6) DEFAULT NULL,
  `end_source` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `end_fix_at` bigint DEFAULT NULL,
  `ended_by` int DEFAULT NULL,
  `end_note` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `active_bus` int GENERATED ALWAYS AS (if((`status` = _utf8mb4'active'),`bus_id`,NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trip_one_active_per_bus` (`active_bus`),
  KEY `idx_trip_bus_time` (`bus_id`,`started_at`),
  KEY `idx_trip_status` (`status`),
  KEY `fk_trip_driver` (`driver_id`),
  CONSTRAINT `fk_trip_bus` FOREIGN KEY (`bus_id`) REFERENCES `buses` (`id`),
  CONSTRAINT `fk_trip_driver` FOREIGN KEY (`driver_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_notifications` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `kind` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `body` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ref_type` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ref_id` int DEFAULT NULL,
  `push` enum('not_configured','no_subscription','sent','failed','partial') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` bigint NOT NULL,
  `read_at` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_un_user` (`user_id`,`id`),
  CONSTRAINT `fk_un_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `father_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cnic` char(13) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phone` varchar(15) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('student','driver','admin') COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('approved','suspended') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'approved',
  `photo` mediumtext COLLATE utf8mb4_unicode_ci,
  `request_id` int DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`),
  UNIQUE KEY `cnic` (`cnic`),
  KEY `request_id` (`request_id`),
  CONSTRAINT `users_ibfk_1` FOREIGN KEY (`request_id`) REFERENCES `requests` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

LOCK TABLES `routes` WRITE;
/*!40000 ALTER TABLE `routes` DISABLE KEYS */;
INSERT INTO `routes` (`id`, `code`, `name`, `start_pt`, `end_pt`) VALUES (1,'GBA-895','GBA895 route','Moin u din pur','Gilla Wala'),(2,'GTG-70','GTG70 route','Banth (Nawab Marque)','Kala Chak');
/*!40000 ALTER TABLE `routes` ENABLE KEYS */;
UNLOCK TABLES;

LOCK TABLES `route_stops` WRITE;
/*!40000 ALTER TABLE `route_stops` DISABLE KEYS */;
INSERT INTO `route_stops` (`id`, `route_id`, `stop_order`, `stop_name`, `lat`, `lng`, `updated_at`) VALUES (1,1,1,'Moin u din pur',NULL,NULL,NULL),(2,1,2,'Sook kallan',NULL,NULL,NULL),(3,1,3,'Pindi Hasna',NULL,NULL,NULL),(4,1,4,'Ladda Sadda',NULL,NULL,NULL),(5,1,5,'Gilli Wala',NULL,NULL,NULL),(6,1,6,'Pindi Loharan',NULL,NULL,NULL),(7,1,7,'Noora Mandheleya',NULL,NULL,NULL),(8,1,8,'Kot Nikka',NULL,NULL,NULL),(9,1,9,'Kherian Wali',NULL,NULL,NULL),(10,1,10,'Sheikh Pur',NULL,NULL,NULL),(11,1,11,'Chak Sada',NULL,NULL,NULL),(12,1,12,'Manzoor Marque',NULL,NULL,NULL),(13,1,13,'Churasta',NULL,NULL,NULL),(14,1,14,'New Gilla Wala',NULL,NULL,NULL),(15,1,15,'Gilla Wala',NULL,NULL,NULL),(16,2,1,'Banth (Nawab Marque)',NULL,NULL,NULL),(17,2,2,'Area Gate',NULL,NULL,NULL),(18,2,3,'Ram Talai Chowk',NULL,NULL,NULL),(19,2,4,'Larri Adda',NULL,NULL,NULL),(20,2,5,'GTS Chowk',NULL,NULL,NULL),(21,2,6,'Eid Gah',NULL,NULL,NULL),(22,2,7,'Jattu aqall',NULL,NULL,NULL),(23,2,8,'Service Mor',NULL,NULL,NULL),(24,2,9,'Shadman colony',NULL,NULL,NULL),(25,2,10,'Usman Plaza',NULL,NULL,NULL),(26,2,11,'Jail Chowk',NULL,NULL,NULL),(27,2,12,'Taimoor Chowk',NULL,NULL,NULL),(28,2,13,'Airport Chowk',NULL,NULL,NULL),(29,2,14,'Model Town',NULL,NULL,NULL),(30,2,15,'Purani Chungi',NULL,NULL,NULL),(31,2,16,'Kachehri Chowk',NULL,NULL,NULL),(32,2,17,'Bakar Khana Pulli',NULL,NULL,NULL),(33,2,18,'Lal wadi',NULL,NULL,NULL),(34,2,19,'Sook Kalan',NULL,NULL,NULL),(35,2,20,'Kala Chak',NULL,NULL,NULL);
/*!40000 ALTER TABLE `route_stops` ENABLE KEYS */;
UNLOCK TABLES;

LOCK TABLES `buses` WRITE;
/*!40000 ALTER TABLE `buses` DISABLE KEYS */;
INSERT INTO `buses` (`id`, `bus_number`, `route_id`, `driver_id`, `conductor_name`, `conductor_phone`, `availability`, `on_trip`, `unavailable_reason`, `lat`, `lng`, `speed_kmh`, `heading`, `last_seen`, `driver_name`, `driver_phone`, `location_source`, `location_recorded_at`, `gps_source_mode`, `colour`, `tracking_method`, `selected_status`, `selected_source`, `active_trip_id`) VALUES (1,'GBA895',1,NULL,'Syed Abdullah','03244567156','available',0,NULL,NULL,NULL,NULL,NULL,NULL,'Saim Bilal','03110486385',NULL,NULL,'auto','Yellow','phone',NULL,NULL,NULL),(2,'GTG70',2,NULL,NULL,NULL,'available',0,NULL,NULL,NULL,NULL,NULL,NULL,'Atif Nawaz','03016363945',NULL,NULL,'auto','White','tracker_with_phone_backup',NULL,NULL,NULL);
/*!40000 ALTER TABLE `buses` ENABLE KEYS */;
UNLOCK TABLES;

LOCK TABLES `gps_devices` WRITE;
/*!40000 ALTER TABLE `gps_devices` DISABLE KEYS */;
INSERT INTO `gps_devices` (`id`, `imei`, `label`, `model`, `protocol`, `firmware`, `sim_number`, `bus_id`, `is_active`, `tz_offset_minutes`, `notes`, `connection_status`, `last_ip`, `last_seen_at`, `last_connected_at`, `last_disconnected_at`, `last_login_at`, `last_packet_type`, `last_fix_at`, `last_lat`, `last_lng`, `last_speed_kmh`, `last_heading`, `gps_fixed`, `satellites`, `voltage`, `voltage_level`, `gsm_signal`, `acc_on`, `charging`, `last_alarm`, `last_alarm_at`, `last_message`, `created_at`, `updated_at`) VALUES (1,'865023073370427','J16 tracker (GTG70)','J16','gt06','RDA_ApexTech_V1.4_ZKW',NULL,2,1,0,NULL,'never',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'2026-12-17 19:33:37','2026-12-17 19:33:37');
/*!40000 ALTER TABLE `gps_devices` ENABLE KEYS */;
UNLOCK TABLES;

LOCK TABLES `gps_device_events` WRITE;
/*!40000 ALTER TABLE `gps_device_events` DISABLE KEYS */;
INSERT INTO `gps_device_events` (`id`, `device_id`, `imei`, `event`, `detail`, `ip`, `created_at`) VALUES (1,1,'865023073370427','changed','assigned to GTG70 by migration 006',NULL,1797536017635);
/*!40000 ALTER TABLE `gps_device_events` ENABLE KEYS */;
UNLOCK TABLES;

LOCK TABLES `schema_migrations` WRITE;
/*!40000 ALTER TABLE `schema_migrations` DISABLE KEYS */;
INSERT INTO `schema_migrations` (`name`, `applied_at`) VALUES ('000_base_tables_present','2026-12-17 19:33:37'),('001_existing_runtime_columns','2026-12-17 19:33:37'),('002_alert_types_and_fields','2026-12-17 19:33:37'),('003_gps_devices','2026-12-17 19:33:37'),('004_gps_histories','2026-12-17 19:33:37'),('005_unified_location_columns','2026-12-17 19:33:37'),('006_fleet_columns','2026-12-17 19:33:37'),('006_production_fleet_data','2026-12-17 19:33:37'),('007_trips','2026-12-17 19:33:37'),('008_emergencies','2026-12-17 19:33:37'),('009_assignments','2026-12-17 19:33:37'),('010_user_notifications','2026-12-17 19:33:37'),('011_alert_lifecycle','2026-12-17 19:33:37'),('011_alert_lifecycle_backfill','2026-12-17 19:33:37');
/*!40000 ALTER TABLE `schema_migrations` ENABLE KEYS */;
UNLOCK TABLES;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

