# Hotel Management API

Backend API cho hệ thống quản lý khách sạn, sử dụng Express.js và MySQL.

## Cấu trúc thư mục

```
backend/
├── src/
│   ├── config/
│   │   └── database.js      # Kết nối MySQL
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── user.controller.js
│   │   ├── roomType.controller.js
│   │   ├── room.controller.js
│   │   ├── motorbike.controller.js
│   │   ├── booking.controller.js
│   │   ├── holiday.controller.js
│   │   └── dashboard.controller.js
│   ├── middleware/
│   │   ├── auth.middleware.js    # JWT authentication
│   │   └── validate.middleware.js
│   ├── routes/
│   │   ├── auth.routes.js
│   │   ├── user.routes.js
│   │   ├── roomType.routes.js
│   │   ├── room.routes.js
│   │   ├── motorbike.routes.js
│   │   ├── booking.routes.js
│   │   ├── holiday.routes.js
│   │   └── dashboard.routes.js
│   └── index.js             # Entry point
├── .env.example
├── package.json
└── README.md
```

## Cài đặt

### 1. Cài dependencies

```bash
cd backend
npm install
```

### 2. Cấu hình environment

```bash
cp .env.example .env
# Chỉnh sửa .env với thông tin database của bạn
```

### 3. Tạo database MySQL

Chạy SQL schema từ file `docs/SELF_HOST_MYSQL_GUIDE.md` để tạo các bảng.

### 4. Chạy server

```bash
# Development
npm run dev

# Production
npm start
```

Server sẽ chạy tại `http://localhost:3001`

## API Endpoints

### Authentication
- `POST /api/auth/login` - Đăng nhập
- `POST /api/auth/setup-admin` - Tạo admin đầu tiên
- `GET /api/auth/me` - Lấy thông tin user hiện tại
- `POST /api/auth/change-password` - Đổi mật khẩu

### Users (Admin only)
- `GET /api/users` - Danh sách users
- `POST /api/users` - Tạo user mới
- `PUT /api/users/:id` - Cập nhật user
- `DELETE /api/users/:id` - Xóa user
- `POST /api/users/:id/reset-password` - Reset mật khẩu

### Room Types
- `GET /api/room-types` - Danh sách loại phòng
- `GET /api/room-types/:id` - Chi tiết loại phòng
- `POST /api/room-types` - Tạo loại phòng (Admin)
- `PUT /api/room-types/:id` - Cập nhật (Admin)
- `DELETE /api/room-types/:id` - Xóa (Admin)

### Rooms
- `GET /api/rooms` - Danh sách phòng
- `GET /api/rooms/available?checkIn=...&checkOut=...` - Phòng trống
- `GET /api/rooms/:id` - Chi tiết phòng
- `POST /api/rooms` - Tạo phòng (Admin)
- `PUT /api/rooms/:id` - Cập nhật (Admin)
- `DELETE /api/rooms/:id` - Xóa (Admin)

### Motorbikes
- `GET /api/motorbikes` - Danh sách xe
- `GET /api/motorbikes/available?startDate=...&endDate=...` - Xe trống
- `GET /api/motorbikes/:id` - Chi tiết xe
- `POST /api/motorbikes` - Tạo xe (Admin)
- `PUT /api/motorbikes/:id` - Cập nhật (Admin)
- `DELETE /api/motorbikes/:id` - Xóa (Admin)

### Bookings
- `GET /api/bookings` - Danh sách booking
- `GET /api/bookings/:id` - Chi tiết booking
- `POST /api/bookings` - Tạo booking
- `PUT /api/bookings/:id` - Cập nhật booking
- `DELETE /api/bookings/:id` - Xóa (Admin)
- `POST /api/bookings/:id/check-in` - Check-in
- `POST /api/bookings/:id/check-out` - Check-out
- `POST /api/bookings/:id/motorbikes` - Thêm thuê xe
- `DELETE /api/bookings/:id/motorbikes/:motorbikeRentalId` - Xóa thuê xe
- `POST /api/bookings/:id/surcharges` - Thêm phụ thu
- `DELETE /api/bookings/:id/surcharges/:surchargeId` - Xóa phụ thu

### Holidays
- `GET /api/holidays/rooms` - Ngày lễ phòng
- `POST /api/holidays/rooms` - Tạo (Admin)
- `PUT /api/holidays/rooms/:id` - Cập nhật (Admin)
- `DELETE /api/holidays/rooms/:id` - Xóa (Admin)
- `GET /api/holidays/motorbikes` - Ngày lễ xe
- `POST /api/holidays/motorbikes` - Tạo (Admin)
- `PUT /api/holidays/motorbikes/:id` - Cập nhật (Admin)
- `DELETE /api/holidays/motorbikes/:id` - Xóa (Admin)

### Dashboard
- `GET /api/dashboard/stats` - Thống kê tổng quan
- `GET /api/dashboard/today` - Hoạt động hôm nay
- `GET /api/dashboard/calendar?month=YYYY-MM` - Dữ liệu lịch

## Authentication

Tất cả API (trừ login và setup-admin) yêu cầu JWT token trong header:

```
Authorization: Bearer <token>
```

## Deployment với PM2

```bash
# Cài PM2
npm install -g pm2

# Start
pm2 start src/index.js --name hotel-api

# Xem logs
pm2 logs hotel-api

# Restart
pm2 restart hotel-api
```

## Google Sheets backup sync

Backend calendar backup sync can be enabled with Google Sheets service account credentials.

1. Copy `.env.example` to `.env`.
2. Set `GOOGLE_SHEETS_ID` to your target Google Sheet ID.
3. Set either `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` or `GOOGLE_SERVICE_ACCOUNT_KEY`.
4. Optionally set `GOOGLE_SHEETS_SYNC_SHEET_NAME` (default: `Calendar`).

When configured, the backend automatically:

- syncs calendar rows to Google Sheets every 10 minutes
- pushes sheet updates after room, room type, booking, and iCal sync operations

Manual sync is also available via `POST /api/google-sheets/sync`.
