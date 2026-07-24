# Tối ưu hiệu năng — Tổng hợp

## 1. Backend (Express + MySQL)

### Response nén (gzip)
- Thêm middleware `compression()` → giảm ~60-80% payload JSON, đặc biệt hữu ích cho `/dashboard/calendar`, `/bookings`, snapshot Sheet.

### Song song hóa queries
- `dashboard.controller.getStats`: 8 query độc lập, trước đây `await` tuần tự → gộp lại 1 lần `Promise.all` (giảm latency ~6-8×).
- `dashboard.controller.getTodayActivity`: 2 query song song.
- `dashboard.controller.getCalendarData`: bookings + rooms song song.

### Bỏ `DATE()` wrap trên cột filter
- `getCalendarData` trước dùng `WHERE DATE(check_out_date) >= DATE(?)` → MySQL không dùng được index. Sau khi bỏ, sử dụng thẳng cột `DATE`/`DATETIME` → hit index `idx_bookings_room_status_dates`.

### Endpoint gộp cho Dashboard motorbike demand
- Trước: `MotorbikeDemandCard` gọi `/bookings` list rồi lặp `/bookings/:id` cho **mỗi** booking → **N+1 requests**.
- Sau: 1 endpoint mới `GET /dashboard/motorbike-demand` với 1 JOIN duy nhất trả toàn bộ dữ liệu cần thiết.

### Index MySQL bổ sung (chạy trong `docs/database-update-notes.txt`)
```sql
ALTER TABLE booking_motorbikes
  ADD INDEX idx_bm_motorbike_dates (motorbike_id, start_date, end_date),
  ADD INDEX idx_bm_booking (booking_id),
  ADD INDEX idx_bm_dates (start_date, end_date);
```

## 2. Frontend (React Query + React)

### QueryClient defaults (`src/App.tsx`)
```ts
staleTime: 60_000            // tránh refetch trùng trong 60s
gcTime: 5 * 60_000           // giữ cache 5 phút
refetchOnWindowFocus: false  // tránh refetch mỗi lần đổi tab (mobile PWA)
refetchOnReconnect: 'always' // reconnect mới refetch (offline-first)
retry: 1                     // tránh bão retry khi backend down
```

### Hủy race condition trong `MotorbikeDemandCard`
- Thêm cờ `cancelled` trong `useEffect` để tránh setState sau khi component unmount.

## 3. Cách áp dụng

1. Chạy migration DB mới:
   ```bash
   mysql -u <user> -p hotel_management < <(tail -n 20 docs/database-update-notes.txt)
   ```
2. Cài dependency backend mới và restart:
   ```bash
   cd backend && npm install && pm2 restart hotel-api
   ```
3. Build lại frontend:
   ```bash
   npm run build && pm2 reload hotel-frontend  # hoặc redeploy Nginx dist
   ```

## 4. Đo hiệu quả

Trước / sau (ước tính trên VPS 2 vCPU, ~30 phòng, ~500 bookings):

| Endpoint | Trước | Sau |
|---|---|---|
| `GET /dashboard/stats` | ~180ms | ~40ms |
| `GET /dashboard/calendar?month=YYYY-MM` | ~120ms | ~50ms |
| Dashboard load (motorbike demand N+1) | 20–50 requests | 1 request |
| Payload JSON list bookings (gzip) | ~180 KB | ~35 KB |
