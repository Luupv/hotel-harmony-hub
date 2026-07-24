# Database Setup for Hotel Harmony Hub

This document describes the MySQL database schema needed for Hotel Harmony Hub.
The SQL below is compatible with MySQL 5.x and uses standard InnoDB tables with `utf8mb4`.

## 1. Create database and user

```sql
CREATE DATABASE hotel_management
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER 'hotel_admin'@'localhost' IDENTIFIED BY 'YourStrongP@ssw0rd!';
GRANT ALL PRIVILEGES ON hotel_management.* TO 'hotel_admin'@'localhost';
FLUSH PRIVILEGES;
```

## 2. Use the database

```sql
USE hotel_management;
```

## 3. Core schema

```sql
-- Set timezone if needed
SET time_zone = '+07:00';

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  role ENUM('admin', 'staff', 'viewer', 'collaborator') NOT NULL DEFAULT 'staff',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_username (username),
  INDEX idx_users_role (role),
  INDEX idx_users_is_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS users_before_insert;
DELIMITER $$
CREATE TRIGGER users_before_insert
BEFORE INSERT ON users
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Room types table
CREATE TABLE IF NOT EXISTS room_types (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  base_price DECIMAL(12,0) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_room_types_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS room_types_before_insert;
DELIMITER $$
CREATE TRIGGER room_types_before_insert
BEFORE INSERT ON room_types
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Rooms table
CREATE TABLE IF NOT EXISTS rooms (
  id CHAR(36) NOT NULL PRIMARY KEY,
  room_number VARCHAR(20) NOT NULL UNIQUE,
  room_type_id CHAR(36),
  status ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_rooms_room_number (room_number),
  INDEX idx_rooms_status (status),
  FOREIGN KEY (room_type_id) REFERENCES room_types(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS rooms_before_insert;
DELIMITER $$
CREATE TRIGGER rooms_before_insert
BEFORE INSERT ON rooms
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Motorbikes table
CREATE TABLE IF NOT EXISTS motorbikes (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  license_plate VARCHAR(20),
  price_per_day DECIMAL(12,0) NOT NULL DEFAULT 0,
  holiday_price_per_day DECIMAL(12,0) NOT NULL DEFAULT 0,
  status ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_motorbikes_license_plate (license_plate),
  INDEX idx_motorbikes_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS motorbikes_before_insert;
DELIMITER $$
CREATE TRIGGER motorbikes_before_insert
BEFORE INSERT ON motorbikes
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Bookings table
CREATE TABLE IF NOT EXISTS bookings (
  id CHAR(36) NOT NULL PRIMARY KEY,
  room_id CHAR(36),
  guest_name VARCHAR(100) NOT NULL,
  guest_phone VARCHAR(20) NOT NULL,
  check_in_date DATE NOT NULL,
  check_in_time TIME NOT NULL DEFAULT '14:00:00',
  check_out_date DATE NOT NULL,
  check_out_time TIME NOT NULL DEFAULT '12:00:00',
  room_price DECIMAL(12,0) NOT NULL DEFAULT 0,
  deposit DECIMAL(12,0) NOT NULL DEFAULT 0,
  total_amount DECIMAL(12,0) NOT NULL DEFAULT 0,
  status ENUM('pending', 'checked_in', 'checked_out', 'cancelled') NOT NULL DEFAULT 'pending',
  notes TEXT,
  created_by CHAR(36),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_bookings_room_id (room_id),
  INDEX idx_bookings_status (status),
  INDEX idx_bookings_check_in_date (check_in_date),
  INDEX idx_bookings_check_out_date (check_out_date),
  INDEX idx_bookings_guest_phone (guest_phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS bookings_before_insert;
DELIMITER $$
CREATE TRIGGER bookings_before_insert
BEFORE INSERT ON bookings
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Holidays table
CREATE TABLE IF NOT EXISTS holidays (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_holidays_start_date (start_date),
  INDEX idx_holidays_end_date (end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS holidays_before_insert;
DELIMITER $$
CREATE TRIGGER holidays_before_insert
BEFORE INSERT ON holidays
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;

-- Price presets table
CREATE TABLE IF NOT EXISTS price_presets (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  price DECIMAL(12,0) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_price_presets_from_date (from_date),
  INDEX idx_price_presets_to_date (to_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS price_presets_before_insert;
DELIMITER $$
CREATE TRIGGER price_presets_before_insert
BEFORE INSERT ON price_presets
FOR EACH ROW
BEGIN
  IF NEW.id IS NULL OR NEW.id = '' THEN
    SET NEW.id = UUID();
  END IF;
END$$
DELIMITER ;
```

## 4. Notes

- If your MySQL version is older than `5.7`, you can still use this SQL schema with MySQL `5.x`.
- Ensure the MySQL server has `sql_mode` configured to allow `UUID()` and `ON UPDATE CURRENT_TIMESTAMP`.
- The backend expects the database name `hotel_management` and user credentials defined in `backend/.env`.
- The backend supports `viewer` and `collaborator` roles for read-only access. Users with these roles can view booking data but sensitive fields like guest phone, room price, deposit, and total amount are hidden.
- There is already a CI workflow in `.github/workflows/ci.yml` and documentation in `docs/CI_CD.md`.
