# Code Review Fixes — 23/07/2026

Đây là bản ghi các sửa đổi từ đợt review toàn diện.

## Đã sửa

### Bảo mật
- **`backend/src/middleware/auth.middleware.js`**: `JWT_SECRET` fail-fast ở production (thoát process nếu thiếu), dev chỉ warn.
- **`backend/src/controllers/auth.controller.js`**: `setupAdmin` giờ kiểm tra `SETUP_ADMIN_TOKEN` (env). Nếu env được set, request phải kèm header `X-Setup-Token` hoặc field `setupToken`. Không set env thì giữ hành vi cũ (chỉ cho phép khi chưa có admin nào).
- **`backend/src/index.js`**: `CORS_ORIGIN` fail-fast trong production. Giới hạn body 1 MB (giảm rủi ro DoS payload lớn).

### Hiệu năng
- **`backend/src/index.js`**: `autoSyncIcal` dùng `Promise.allSettled` để chạy song song — 1 nguồn treo không block phần còn lại. `morgan('tiny')` cho production để giảm log.
- **`backend/src/controllers/booking.controller.js`** `getById`: gộp 3 query motorbikes/surcharges/additional_rooms bằng `Promise.all` (giảm ~2/3 latency).

### UX/Chất lượng
- **`src/lib/db.ts`**: `apiRequest` tự phát hiện 401 → xoá token và điều hướng `/login` (bỏ qua endpoint `/auth/login`).
- **`backend/src/utils/vietnamTime.js`**: Helper timezone dùng chung (`getVietnamToday`, `formatDateString`, `compareDateString`). Các controller sẽ dần thay các bản copy-paste cũ.

### Database
- Migration thêm index cho các query nóng (booking theo phòng + ngày). File riêng, cần chạy: `docs/database-update-notes.txt`.

## Cần làm tiếp (khuyến nghị)

Các mục lớn hơn, chưa thực hiện trong pass này vì ảnh hưởng rộng — nên tách PR riêng:

1. **Tách `src/pages/BookingDetail.tsx` (1672 dòng)** thành `sections/`, `dialogs/`, `hooks/` — độ rủi ro cao nếu làm chung với các thay đổi khác.
2. **Optimistic locking** cho `bookings.update` (thêm `version` column) — cần migration + review kỹ tất cả call sites.
3. **Audit log** cho các thay đổi booking, giá, quyền — cần thiết kế bảng và policy hiển thị.
4. **Rate-limit login/export** — dự án chưa có primitive rate-limit chung; nên gắn qua reverse proxy (Nginx `limit_req`) trước khi thêm middleware.
5. **Chuẩn hóa camel/snake case** ở API response — hiện đang trả cả hai để tương thích cũ.
6. **Test cho `parseIcalEvents`, `checkRoomConflictInTx`, `pricing.ts`** — hạ tầng vitest đã có nhưng chưa có test.
7. **Webhook Google Sheet** nên gửi diff (dùng `updated_at`) thay vì full-dump mỗi 10 phút.
8. **Chuyển token lưu trữ** từ localStorage sang httpOnly cookie để giảm rủi ro XSS (yêu cầu backend cấp cookie + CSRF token).

## Ghi chú vận hành

- Trước khi deploy production, đảm bảo các env sau đã có:
  - `JWT_SECRET` (32+ ký tự random, `openssl rand -hex 32`)
  - `CORS_ORIGIN` (domain frontend, ví dụ `https://app.thanhnhahouse.com`)
  - `SETUP_ADMIN_TOKEN` (nếu muốn khóa endpoint bootstrap sau khi đã tạo admin đầu tiên)
- Sau khi apply migration index, chạy `ANALYZE TABLE bookings, booking_rooms, external_bookings;` để cập nhật thống kê.
