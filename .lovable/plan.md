
# Cải tiến logic iCal — Xử lý CLOSED events từ Booking.com

## Vấn đề hiện tại

Booking.com iCal export **mọi** thứ (booking thật + block do chủ tự chặn) dưới cùng một summary `CLOSED - Not available` — không thể phân biệt từ feed. Hệ quả:
- Tạo loạt "🔒 Block Booking.com" trong bảng `bookings` → làm nhiễu danh sách booking / báo cáo doanh thu.
- Nhân viên không có chỗ để nhập tên khách / SĐT / giá thật khi khách check-in.
- Không rõ đâu là "khoá lịch trống" đâu là "khách sắp đến".

## Hướng giải quyết

Tách rõ 2 loại: **Block OTA** (chỉ để chặn lịch chéo) và **Booking thật** (có doanh thu, có thông tin khách).

### 1. Backend — Sync

- Với event từ Booking.com có summary `CLOSED - Not available` (hoặc các block-keywords): **KHÔNG** tạo record trong bảng `bookings`. Chỉ ghi vào `external_bookings` — đủ để `exportRoomCalendar` chặn OTA khác qua feed.
- Với event có tên khách rõ ràng (Airbnb, Agoda thường có): tạo booking như hiện tại.
- Thêm cột mới `external_bookings.is_manual_booking` (default 0). Khi nhân viên convert 1 block thành booking thật (bước 3), set = 1 để lần sync sau không đụng vào.

### 2. Backend — Export iCal

Giữ nguyên: `exportRoomCalendar` đã UNION cả `bookings` + `external_bookings` → block vẫn được chặn chéo trên các OTA khác.

### 3. Frontend — Trang OTA / Lịch phòng

- **Danh sách "Block OTA chưa xử lý"**: hiển thị các `external_bookings` chưa link booking thật, mỗi row có nút **"Chuyển thành booking"**.
- Nút mở dialog nhập nhanh: tên khách, SĐT, giá phòng, cọc, ghi chú. Ngày check-in/out prefill từ external_booking, cho phép chỉnh.
- Submit → tạo `bookings` mới (status `pending`), link `external_bookings.booking_id`, set `is_manual_booking=1`, set `manual_edited=1`.
- Trên **lịch phòng** (calendar view): 2 màu khác nhau — block OTA (xám mờ có icon 🔒) vs booking thật (màu chính). Block OTA click được → mở dialog convert luôn.

### 4. Backfill

Migration một lần: xoá các booking `guest_name LIKE '🔒 Block %'` chưa có ai sửa (`manual_edited=0`, `total_amount=0`) và unlink khỏi `external_bookings` → dữ liệu sạch lại từ đầu.

## Technical details

**Files sẽ đổi:**
- `backend/src/db/migrations/` — thêm migration: cột `is_manual_booking BOOLEAN DEFAULT 0` trên `external_bookings`, backfill xoá block bookings cũ.
- `backend/src/controllers/ical.controller.js` — sửa `syncSource`: nhánh `isBlockEvent(summary)` chỉ ghi `external_bookings`, không insert `bookings`. Bỏ nhánh backfill tạo booking cho block. Hàm `resolveGuestName` không cần trả `🔒 Block ...` nữa.
- `backend/src/controllers/ical.controller.js` — thêm endpoint `POST /api/ical/external/:extId/convert` → tạo booking từ external_booking, set flags.
- `backend/src/routes/ical.routes.js` — mount route mới.
- `src/api/ical.ts` (hoặc file API client tương ứng) — thêm hàm `convertExternalBooking(extId, payload)`.
- `src/pages/OtaSync.tsx` (hoặc trang OTA hiện có) — thêm section "Block OTA chưa xử lý" + nút convert.
- Dialog convert: có thể tái sử dụng dialog tạo booking hiện có, hoặc tạo `ConvertBlockDialog.tsx` gọn.
- `src/pages/Rooms.tsx` / component calendar (nếu có) — style block khác booking thật, click block → mở dialog convert.

**Không đổi:**
- Logic export iCal (`exportRoomCalendar`), auto-lock maintenance, khóa lễ, bảo vệ manual_edited khi sync — đã đúng.
- Cross-OTA blocking vẫn hoạt động vì `external_bookings` được include trong export.

## Ngoài phạm vi

- Không tích hợp API thật của Booking.com/Channel Manager (đã trao đổi ở tin trước — không khả thi).
- Không đổi UI báo cáo doanh thu (sau khi tách xong, block không còn nằm trong `bookings` nên báo cáo tự chuẩn).
