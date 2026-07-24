# Hướng dẫn cấu hình biến môi trường (Backend)

File `.env` đặt tại thư mục `backend/`. Sau khi thay đổi phải **restart PM2/Node** để có hiệu lực.

## 1. Bắt buộc (Required)

| Biến | Mô tả | Ví dụ | Ghi chú |
|---|---|---|---|
| `NODE_ENV` | Môi trường chạy | `production` | Bắt buộc `production` khi deploy |
| `PORT` | Cổng backend lắng nghe | `3001` | Trùng với cấu hình Nginx proxy |
| `DB_HOST` | Địa chỉ MySQL | `localhost` | |
| `DB_PORT` | Cổng MySQL | `3306` | |
| `DB_USER` | User MySQL | `hotel_admin` | |
| `DB_PASSWORD` | Mật khẩu MySQL | `••••••••` | Mật khẩu mạnh |
| `DB_NAME` | Tên database | `hotel_management` | |
| `JWT_SECRET` | Khóa ký JWT | Chuỗi ngẫu nhiên ≥ 32 ký tự | **Bắt buộc trên production**, thiếu app sẽ thoát. Tạo: `openssl rand -hex 32` |
| `CORS_ORIGIN` | Domain frontend được phép | `https://myhotel.com` | **Bắt buộc trên production**. Nhiều domain: cách bằng dấu phẩy |

## 2. Khuyến nghị (Recommended)

| Biến | Mô tả | Ví dụ | Ghi chú |
|---|---|---|---|
| `JWT_EXPIRES_IN` | Thời hạn token | `7d` | Mặc định `7d` |
| `SETUP_ADMIN_TOKEN` | Bảo vệ endpoint `/api/auth/setup-admin` | Chuỗi ngẫu nhiên | Nếu đặt, phải gửi header `x-setup-token` khi gọi API tạo admin đầu tiên |

## 3. Tuỳ chọn - Google Sheets Sync

| Biến | Mô tả | Ví dụ |
|---|---|---|
| `GOOGLE_SHEETS_ID` | ID sheet trong URL | `1AbC...XyZ` |
| `GOOGLE_SHEETS_SYNC_SHEET_NAME` | Tên tab trong sheet | `Calendar` |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Đường dẫn file JSON service account | `./secrets/gsa.json` |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | Hoặc paste trực tiếp JSON key | `{"type":"service_account",...}` |
| `WEBHOOK_URL` | URL Apps Script Webhook (thay cho Sheet API) | `https://script.google.com/...` |

> Chọn **một** trong hai: Google Service Account **HOẶC** Webhook (Apps Script).

## 4. Tuỳ chọn - Đồng bộ iCal

| Biến | Mô tả | Mặc định |
|---|---|---|
| `ICAL_SYNC_INTERVAL_MINUTES` | Chu kỳ auto-sync iCal (phút) | `5` |
| `ICAL_HOLIDAY_BUFFER_DAYS` | Số ngày chặn trước/sau lễ VN | `5` |

## 5. Ví dụ file `.env` production hoàn chỉnh

```env
NODE_ENV=production
PORT=3001

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=hotel_admin
DB_PASSWORD=Sup3rStr0ng!Pass
DB_NAME=hotel_management

JWT_SECRET=a1b2c3d4e5f6...  # openssl rand -hex 32
JWT_EXPIRES_IN=7d

CORS_ORIGIN=https://myhotel.com

SETUP_ADMIN_TOKEN=one-time-secret-for-first-admin

GOOGLE_SHEETS_ID=1AbCdEfGhIjKlMnOpQrStUvWxYz
GOOGLE_SHEETS_SYNC_SHEET_NAME=Calendar
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=/var/secrets/gsa.json
```

## 6. Biến môi trường Frontend (Vite)

File `.env` ở **thư mục gốc** dự án (không phải trong `backend/`):

| Biến | Mô tả | Ví dụ |
|---|---|---|
| `VITE_API_URL` | URL backend API | `https://api.myhotel.com` |

> Sau khi đổi biến `VITE_*` phải **build lại** frontend (`npm run build`).

## 7. Checklist trước khi deploy

- [ ] `NODE_ENV=production`
- [ ] `JWT_SECRET` đủ dài, ngẫu nhiên
- [ ] `CORS_ORIGIN` khớp domain frontend (có `https://`, không có dấu `/` cuối)
- [ ] `DB_PASSWORD` mạnh
- [ ] `SETUP_ADMIN_TOKEN` đã đặt (nếu chưa có admin)
- [ ] Chạy migration index trong `docs/database-update-notes.txt`
- [ ] Restart PM2: `pm2 restart hotel-backend --update-env`
