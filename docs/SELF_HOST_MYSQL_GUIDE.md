# Hướng dẫn Triển khai Self-Host Hoàn Chỉnh

Hướng dẫn chi tiết từng bước để triển khai hệ thống quản lý khách sạn trên server riêng.
**Không sử dụng Lovable/Supabase** - hoàn toàn độc lập.

---

## Mục lục

1. [Yêu cầu hệ thống](#1-yêu-cầu-hệ-thống)
2. [Cấu trúc dự án](#2-cấu-trúc-dự-án)
3. [Cài đặt MySQL](#3-cài-đặt-mysql)
4. [Tạo Database Schema](#4-tạo-database-schema)
5. [Cài đặt Backend](#5-cài-đặt-backend)
6. [Build Frontend](#6-build-frontend)
7. [Cấu hình Nginx](#7-cấu-hình-nginx)
8. [Chạy với PM2](#8-chạy-với-pm2)
9. [SSL Certificate](#9-ssl-certificate)
10. [Tạo tài khoản Admin](#10-tạo-tài-khoản-admin)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Yêu cầu hệ thống

| Thành phần | Phiên bản tối thiểu |
|------------|---------------------|
| Ubuntu/Debian | 20.04+ |
| Node.js | 18.0+ |
| MySQL | 8.0+ |
| Nginx | 1.18+ |
| PM2 | 5.0+ |

```bash
# Kiểm tra phiên bản
node -v && mysql --version && nginx -v
```

---

## 2. Cấu trúc dự án

```
/var/www/hotel-app/
├── backend/                 # Express.js API Server
│   ├── src/
│   │   ├── config/
│   │   │   └── database.js
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── routes/
│   │   └── index.js
│   ├── .env
│   └── package.json
│
└── frontend/                # React Build (static files)
    ├── index.html
    └── assets/
```

---

## 3. Cài đặt MySQL

### 3.1. Cài đặt MySQL Server

```bash
sudo apt update
sudo apt install mysql-server -y
sudo mysql_secure_installation
```

### 3.2. Tạo Database và User

```bash
sudo mysql -u root -p
```

```sql
-- Tạo database
CREATE DATABASE hotel_management 
  CHARACTER SET utf8mb4 
  COLLATE utf8mb4_unicode_ci;

-- Tạo user
CREATE USER 'hotel_admin'@'localhost' IDENTIFIED BY 'YourStrongP@ssw0rd!';

-- Cấp quyền
GRANT ALL PRIVILEGES ON hotel_management.* TO 'hotel_admin'@'localhost';
FLUSH PRIVILEGES;

-- Kiểm tra
SHOW DATABASES;
EXIT;
```

---

## 4. Tạo Database Schema

### 4.1. Kết nối database

```bash
mysql -u hotel_admin -p hotel_management
```

### 4.2. Chạy schema SQL

Copy và chạy toàn bộ SQL bên dưới:

```sql
-- =====================================================
-- HOTEL MANAGEMENT SYSTEM - COMPLETE DATABASE SCHEMA
-- =====================================================

-- Bật timezone support
SET time_zone = '+07:00';

-- =====================================================
-- 1. BẢNG USERS (Người dùng)
-- =====================================================
CREATE TABLE users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role ENUM('admin', 'staff') NOT NULL DEFAULT 'staff',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_username (username),
    INDEX idx_role (role),
    INDEX idx_is_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Trigger tự động tạo UUID cho users
DELIMITER //
CREATE TRIGGER before_insert_users
BEFORE INSERT ON users
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 2. BẢNG ROOM_TYPES (Loại phòng)
-- =====================================================
CREATE TABLE room_types (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    base_price DECIMAL(12,0) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_room_types
BEFORE INSERT ON room_types
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 3. BẢNG ROOMS (Phòng)
-- =====================================================
CREATE TABLE rooms (
    id CHAR(36) NOT NULL PRIMARY KEY,
    room_number VARCHAR(20) NOT NULL UNIQUE,
    room_type_id CHAR(36),
    status ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (room_type_id) REFERENCES room_types(id) ON DELETE SET NULL,
    INDEX idx_room_number (room_number),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_rooms
BEFORE INSERT ON rooms
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 4. BẢNG MOTORBIKES (Xe máy cho thuê)
-- =====================================================
CREATE TABLE motorbikes (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    license_plate VARCHAR(20),
    price_per_day DECIMAL(12,0) NOT NULL DEFAULT 0,
    holiday_price_per_day DECIMAL(12,0) NOT NULL DEFAULT 0,
    status ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_license_plate (license_plate),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_motorbikes
BEFORE INSERT ON motorbikes
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 5. BẢNG BOOKINGS (Đặt phòng)
-- =====================================================
CREATE TABLE bookings (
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
    INDEX idx_room_id (room_id),
    INDEX idx_status (status),
    INDEX idx_check_in_date (check_in_date),
    INDEX idx_check_out_date (check_out_date),
    INDEX idx_guest_phone (guest_phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_bookings
BEFORE INSERT ON bookings
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 6. BẢNG BOOKING_MOTORBIKES (Thuê xe trong booking)
-- =====================================================
CREATE TABLE booking_motorbikes (
    id CHAR(36) NOT NULL PRIMARY KEY,
    booking_id CHAR(36) NOT NULL,
    motorbike_id CHAR(36),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    price_per_day DECIMAL(12,0) NOT NULL DEFAULT 0,
    deposit DECIMAL(12,0) NOT NULL DEFAULT 0,
    total_amount DECIMAL(12,0) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
    FOREIGN KEY (motorbike_id) REFERENCES motorbikes(id) ON DELETE SET NULL,
    INDEX idx_booking_id (booking_id),
    INDEX idx_motorbike_id (motorbike_id),
    INDEX idx_start_date (start_date),
    INDEX idx_end_date (end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_booking_motorbikes
BEFORE INSERT ON booking_motorbikes
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 7. BẢNG SURCHARGES (Phụ thu)
-- =====================================================
CREATE TABLE surcharges (
    id CHAR(36) NOT NULL PRIMARY KEY,
    booking_id CHAR(36) NOT NULL,
    description VARCHAR(255) NOT NULL,
    amount DECIMAL(12,0) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
    INDEX idx_booking_id (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_surcharges
BEFORE INSERT ON surcharges
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 8. BẢNG HOLIDAYS (Ngày lễ - tăng giá phòng)
-- =====================================================
CREATE TABLE holidays (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    room_price_multiplier DECIMAL(3,2) NOT NULL DEFAULT 1.00,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_dates (start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_holidays
BEFORE INSERT ON holidays
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- 9. BẢNG MOTORBIKE_HOLIDAYS (Ngày lễ - tăng giá xe)
-- =====================================================
CREATE TABLE motorbike_holidays (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_dates (start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER //
CREATE TRIGGER before_insert_motorbike_holidays
BEFORE INSERT ON motorbike_holidays
FOR EACH ROW
BEGIN
    IF NEW.id IS NULL OR NEW.id = '' THEN
        SET NEW.id = UUID();
    END IF;
END//
DELIMITER ;

-- =====================================================
-- KIỂM TRA
-- =====================================================
SHOW TABLES;
```

### 4.3. Kiểm tra tables đã tạo

```bash
mysql -u hotel_admin -p hotel_management -e "SHOW TABLES;"
```

Kết quả mong đợi:
```
+----------------------------+
| Tables_in_hotel_management |
+----------------------------+
| booking_motorbikes         |
| bookings                   |
| holidays                   |
| motorbike_holidays         |
| motorbikes                 |
| room_types                 |
| rooms                      |
| surcharges                 |
| users                      |
+----------------------------+
```

---

## 5. Cài đặt Backend

### 5.1. Clone/Copy source code

```bash
# Tạo thư mục
sudo mkdir -p /var/www/hotel-app
sudo chown -R $USER:$USER /var/www/hotel-app

# Copy backend folder từ source
cp -r /path/to/source/backend /var/www/hotel-app/
```

### 5.2. Cài đặt dependencies

```bash
cd /var/www/hotel-app/backend
npm install --production
```

### 5.3. Tạo file .env

```bash
cat > /var/www/hotel-app/backend/.env << 'EOF'
# Server
PORT=3001
NODE_ENV=production

# Database
DB_HOST=localhost
DB_PORT=3306
DB_USER=hotel_admin
DB_PASSWORD=YourStrongP@ssw0rd!
DB_NAME=hotel_management

# JWT (QUAN TRỌNG: Đổi secret key!)
JWT_SECRET=thay-doi-secret-key-nay-cho-bao-mat-64-ky-tu-random
JWT_EXPIRES_IN=7d

# CORS (domain frontend)
CORS_ORIGIN=https://app.thanhnhahouse.com
EOF
```

### 5.4. Test kết nối database

```bash
cd /var/www/hotel-app/backend
node -e "
require('dotenv').config();
const mysql = require('mysql2/promise');
async function test() {
  try {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });
    console.log('✅ Database connection successful!');
    await conn.end();
  } catch (e) {
    console.error('❌ Database connection failed:', e.message);
  }
}
test();
"
```

---

## 6. Build Frontend

### 6.1. Build trên máy local (có source code)

```bash
# Tại thư mục gốc source code (không phải server)
cd /path/to/hotel-source

# Cài dependencies
npm install

# Build production
npm run build
```

### 6.2. Upload lên server

```bash
# Tạo thư mục frontend trên server
ssh user@server "mkdir -p /var/www/hotel-app/frontend"

# Copy build files
scp -r dist/* user@server:/var/www/hotel-app/frontend/
```

### 6.3. Kiểm tra files

```bash
# Trên server
ls -la /var/www/hotel-app/frontend/
```

Kết quả mong đợi:
```
index.html
assets/
```

> **Lưu ý**: Frontend tự động nhận diện domain:
> - Hostname `app.*` → API calls đến `api.*`
> - Không cần cấu hình environment variables

---

## 7. Cấu hình Nginx

### 7.1. Tạo config cho Frontend (app.domain.com)

```bash
sudo nano /etc/nginx/sites-available/hotel-frontend
```

```nginx
server {
    listen 80;
    server_name app.thanhnhahouse.com;
    
    root /var/www/hotel-app/frontend;
    index index.html;
    
    # Gzip compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;
    gzip_min_length 1000;
    
    # Cache static assets
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    
    # SPA fallback - quan trọng cho React Router
    location / {
        try_files $uri $uri/ /index.html;
    }
    
    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
}
```

### 7.2. Tạo config cho Backend (api.domain.com)

```bash
sudo nano /etc/nginx/sites-available/hotel-backend
```

```nginx
server {
    listen 80;
    server_name api.thanhnhahouse.com;
    
    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        
        # Timeout settings
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }
}
```

### 7.3. Enable sites

```bash
sudo ln -sf /etc/nginx/sites-available/hotel-frontend /etc/nginx/sites-enabled/
sudo ln -sf /etc/nginx/sites-available/hotel-backend /etc/nginx/sites-enabled/

# Test config
sudo nginx -t

# Reload
sudo systemctl reload nginx
```

---

## 8. Chạy với PM2

### 8.1. Cài đặt PM2

```bash
sudo npm install -g pm2
```

### 8.2. Start backend

```bash
cd /var/www/hotel-app/backend
pm2 start src/index.js --name hotel-api --env production
```

### 8.3. Thiết lập auto-start khi reboot

```bash
pm2 save
pm2 startup
# Chạy lệnh mà PM2 hiển thị
```

### 8.4. Các lệnh PM2 thường dùng

```bash
# Xem status
pm2 status

# Xem logs
pm2 logs hotel-api

# Restart
pm2 restart hotel-api

# Stop
pm2 stop hotel-api

# Monitor realtime
pm2 monit
```

---

## 9. SSL Certificate

### 9.1. Cài Certbot

```bash
sudo apt install certbot python3-certbot-nginx -y
```

### 9.2. Cấp SSL cho cả 2 domain

```bash
sudo certbot --nginx -d app.thanhnhahouse.com -d api.thanhnhahouse.com
```

### 9.3. Tự động gia hạn

```bash
# Test dry-run
sudo certbot renew --dry-run

# Certbot tự động thêm cron job
```

---

## 10. Tạo tài khoản Admin

### Cách 1: Qua giao diện web

Truy cập: `https://app.thanhnhahouse.com/setup-admin`

> Chỉ hoạt động khi chưa có user nào trong database.

### Cách 2: Qua command line

```bash
cd /var/www/hotel-app/backend
node -e "
require('dotenv').config();
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const { v4: uuidv4 } = require('uuid');

async function createAdmin() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
  });
  
  const password = 'Admin@123'; // Đổi password tại đây
  const hash = await bcrypt.hash(password, 10);
  
  await conn.execute(
    'INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    [uuidv4(), 'admin', hash, 'Administrator', 'admin', 1]
  );
  
  console.log('✅ Admin created: admin / Admin@123');
  await conn.end();
}
createAdmin().catch(console.error);
"
```

---

## 11. Troubleshooting

### Lỗi CORS

```bash
# Kiểm tra CORS_ORIGIN trong .env
cat /var/www/hotel-app/backend/.env | grep CORS

# Phải khớp chính xác với domain frontend (bao gồm https://)
# CORS_ORIGIN=https://app.thanhnhahouse.com
```

### Lỗi kết nối Database

```bash
# Kiểm tra MySQL đang chạy
sudo systemctl status mysql

# Test connection
mysql -u hotel_admin -p hotel_management -e "SELECT 1;"

# Kiểm tra credentials trong .env
cat /var/www/hotel-app/backend/.env | grep DB_
```

### Lỗi 502 Bad Gateway

```bash
# Kiểm tra backend có đang chạy không
pm2 status

# Xem logs
pm2 logs hotel-api --lines 50

# Restart nếu cần
pm2 restart hotel-api
```

### Lỗi Permission

```bash
# Fix ownership
sudo chown -R www-data:www-data /var/www/hotel-app/frontend
sudo chown -R $USER:$USER /var/www/hotel-app/backend
```

### Account bị lock

```bash
mysql -u hotel_admin -p hotel_management -e "UPDATE users SET is_active=1 WHERE username='admin';"
```

### Xem logs chi tiết

```bash
# Backend logs
pm2 logs hotel-api

# Nginx access logs
tail -f /var/log/nginx/access.log

# Nginx error logs  
tail -f /var/log/nginx/error.log
```

---

## Checklist triển khai

- [ ] MySQL đã cài và chạy
- [ ] Database `hotel_management` đã tạo
- [ ] User `hotel_admin` có quyền truy cập
- [ ] Tất cả 9 tables đã tạo
- [ ] Backend dependencies đã cài (`npm install`)
- [ ] File `.env` đã cấu hình đúng
- [ ] Backend chạy được (`pm2 status`)
- [ ] Frontend đã build và copy lên server
- [ ] Nginx config cho cả 2 domain
- [ ] SSL certificate đã cấp
- [ ] Tài khoản admin đã tạo
- [ ] Test đăng nhập thành công

---

## Cập nhật ứng dụng

### Cập nhật Frontend

```bash
# Build lại trên máy dev
npm run build

# Upload lên server
scp -r dist/* user@server:/var/www/hotel-app/frontend/
```

### Cập nhật Backend

```bash
# Upload code mới
scp -r backend/* user@server:/var/www/hotel-app/backend/

# Cài dependencies mới (nếu có)
ssh user@server "cd /var/www/hotel-app/backend && npm install --production"

# Restart
ssh user@server "pm2 restart hotel-api"
```
