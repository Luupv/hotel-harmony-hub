-- ============================================================
-- iCal Sync Tables for MySQL
-- Run this on your MySQL database to enable iCal sync feature
-- ============================================================

-- Table to store iCal import sources (OTA calendar URLs)
CREATE TABLE IF NOT EXISTS ical_sources (
  id CHAR(36) NOT NULL PRIMARY KEY,
  room_id CHAR(36) NOT NULL,
  source_name VARCHAR(100) NOT NULL COMMENT 'e.g. Booking.com, Airbnb, Agoda',
  ical_url TEXT NOT NULL,
  force_create_booking TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Luôn tạo booking cho mọi event (dùng cho Booking.com)',
  last_synced_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_ical_sources_room (room_id),
  CONSTRAINT fk_ical_sources_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Trigger to auto-generate UUID
DELIMITER //
CREATE TRIGGER before_insert_ical_sources
BEFORE INSERT ON ical_sources
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END //
DELIMITER ;

-- Table to store external bookings imported from OTA iCal feeds
CREATE TABLE IF NOT EXISTS external_bookings (
  id CHAR(36) NOT NULL PRIMARY KEY,
  room_id CHAR(36) NOT NULL,
  ical_source_id CHAR(36) NULL,
  ical_uid VARCHAR(500) NOT NULL COMMENT 'UID from iCal event, used for deduplication',
  summary VARCHAR(500) NULL COMMENT 'SUMMARY from iCal event',
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  source_name VARCHAR(100) NULL,
  booking_id CHAR(36) NULL COMMENT 'Linked booking in bookings table',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_ext_bookings_room (room_id),
  INDEX idx_ext_bookings_uid (ical_uid),
  INDEX idx_ext_bookings_dates (check_in_date, check_out_date),
  INDEX idx_ext_bookings_booking (booking_id),
  UNIQUE KEY uq_ext_bookings_uid_room (ical_uid, room_id),
  CONSTRAINT fk_ext_bookings_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  CONSTRAINT fk_ext_bookings_source FOREIGN KEY (ical_source_id) REFERENCES ical_sources(id) ON DELETE SET NULL,
  CONSTRAINT fk_ext_bookings_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Trigger to auto-generate UUID
DELIMITER //
CREATE TRIGGER before_insert_external_bookings
BEFORE INSERT ON external_bookings
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END //
DELIMITER ;
