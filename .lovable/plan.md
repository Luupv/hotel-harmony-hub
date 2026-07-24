## Mục tiêu

Cho phép nhân viên **check-in** và **check-out** ngay cả khi backend chết hoặc mất mạng. Thao tác được lưu vào hàng đợi trên máy, tự động gửi lên server khi có mạng lại. Nếu 2 người cùng thao tác 1 booking offline → **bản đồng bộ lên trước thắng**, bản sau bị bỏ qua kèm thông báo.

Phạm vi giai đoạn này: **chỉ check-in / check-out**. Tạo booking mới, đổi phòng, sửa giá vẫn cần online (sẽ làm sau).

## Trải nghiệm người dùng

- Ấn "Check-in" hoặc "Check-out" khi offline → toast xanh **"Đã lưu tạm, sẽ đồng bộ khi có mạng"**. Trạng thái booking đổi ngay trên UI (optimistic).
- Banner đầu trang hiện **"Đang có N thay đổi chờ đồng bộ"** kèm nút **"Đồng bộ ngay"**.
- Khi có mạng lại → tự flush trong nền, banner biến mất, toast **"Đã đồng bộ N thao tác"**.
- Nếu backend từ chối (ví dụ đồng nghiệp đã check-in trước) → toast cam **"Booking #XXX đã được xử lý trước đó, thao tác của bạn bị bỏ qua"**, xoá khỏi queue.

## Thay đổi kỹ thuật

**1. `src/lib/offline/queue.ts` (mới)**
- `enqueueMutation({ endpoint, method, kind, bookingId })` — ghi vào bảng `mutations` (Dexie đã có sẵn).
- `listPending()`, `pendingCount()`, `subscribe(cb)` — cho UI.
- `flushQueue()` — chạy tuần tự theo `createdAt` tăng dần (đảm bảo thứ tự = "first wins"). Với mỗi mutation:
  - Gọi endpoint thật qua fetch trực tiếp.
  - Thành công (2xx) → xoá khỏi queue, cập nhật cache booking từ response.
  - 400/409 (booking đã ở trạng thái khác) → coi là **xung đột đã giải quyết**, xoá khỏi queue, phát event conflict.
  - 401 → dừng flush (token hỏng), giữ nguyên queue.
  - Lỗi mạng → tăng `attempts`, dừng flush, thử lại lần sau.
- `startAutoFlush()` — chạy khi:
  - `window` event `online` fire.
  - App boot xong (sau khi có token).
  - Mỗi 30 giây khi đang online và queue > 0.

**2. `src/lib/offline/cache.ts` — thêm 2 helper**
- `patchBookingStatus(id, status, extra)` — cập nhật booking trong cache của `/bookings/:id`, `/bookings*`, `/dashboard/today`, `/dashboard/stats` để UI phản ánh ngay.

**3. `src/lib/db.ts` — sửa `apiRequest`**
- Thêm whitelist các endpoint hỗ trợ offline:
  - `POST /bookings/:id/check-in`
  - `POST /bookings/:id/check-out`
- Với các endpoint này, khi `navigator.onLine === false` **hoặc** fetch fail (timeout/mạng):
  - Enqueue mutation.
  - Patch cache local (status = `checked_in` / `checked_out`, timestamp = now).
  - Trả `{ data: <bản patch>, error: null, queued: true }` để UI xử lý như thành công.
- Các mutation khác (create/update/delete) khi offline vẫn trả lỗi như hiện tại.

**4. `src/components/OfflineBanner.tsx`**
- Đăng ký `subscribe` để cập nhật số pending realtime (bỏ polling 5s).
- Thêm nút **"Đồng bộ ngay"** khi online + pending > 0.

**5. `src/App.tsx`**
- Gọi `startAutoFlush()` 1 lần sau khi mount.
- Đăng ký listener toast xung đột (dùng `sonner` đã có).

**6. `src/main.tsx` hoặc App**
- Không cần đổi service worker — logic offline hoàn toàn ở tầng JS, không phụ thuộc SW.

## Luật "First wins" — vì sao đủ an toàn

Backend hiện tại **đã** enforce:
- Check-in: `WHERE status='pending'` → nếu ai đó check-in trước, booking đã sang `checked_in`, request sau nhận 400 "không ở trạng thái chờ".
- Check-out: tương tự chỉ chấp nhận từ `checked_in`.

Nên khi flush queue tuần tự, người đầu tiên push lên sẽ thắng. Người thứ hai nhận 400 → coi là "đã có người xử lý", bỏ mutation, không cần merge logic phức tạp.

## Ngoài phạm vi (làm sau)

- Tạo booking mới offline (cần sinh `tempId` và remap khi sync).
- Đổi phòng offline (phụ thuộc kiểm tra xung đột phải chạy trên server).
- Sửa giá / thêm surcharge offline.
- Conflict resolution có UI cho user chọn (hiện tại chỉ thông báo).

## Kiểm thử

Sau khi cài, test trên server production:
1. Login khi online, xem 1 booking pending để cache load về.
2. `pm2 stop all` trên VPS.
3. Ấn Check-in → thấy toast "Đã lưu tạm", trạng thái đổi trên UI.
4. `pm2 start all` → trong 30s banner biến mất, mở lại booking thấy status đã đồng bộ trên DB.
5. Test xung đột: mở 2 máy cùng offline, cùng check-in 1 booking, bật mạng cả 2 → máy sync trước thắng, máy sau nhận toast xung đột.
