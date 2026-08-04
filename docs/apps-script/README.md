# Google Apps Script – Nhận dữ liệu đồng bộ vào Google Sheet

File: `docs/apps-script/Code.gs`

## Cài đặt

1. Mở Google Sheet muốn dùng làm bản sao → **Extensions → Apps Script**.
2. Xoá nội dung `Code.gs` mặc định, dán toàn bộ nội dung file `docs/apps-script/Code.gs`.
3. Sửa dòng `var SECRET = 'DOI_THANH_SECRET_CUA_BAN';` cho khớp **Webhook secret** khai báo trong app (trang *Đồng bộ iCal*). Nếu không dùng secret, để chuỗi rỗng `''`.
4. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Copy **Web app URL** → dán vào ô **Webhook URL** trong app → bấm **Đồng bộ ngay**.

Mỗi lần sửa code phải **Deploy → Manage deployments → Edit → New version** thì URL cũ mới nhận code mới.

## Các sheet được tạo tự động

| Sheet | Nội dung |
|---|---|
| `Bookings` | Toàn bộ booking (phòng chính, phòng phụ, booking OTA) |
| `Lịch` | Lịch tổng quan 60 ngày, tô màu theo trạng thái (CI/PE/CO/EX) |
| `Xe máy` | Danh sách thuê xe máy |
| `Buồng phòng` | Tình trạng dọn phòng + ngày nhận việc + tên người nhận dọn |
| `P<số phòng>` | Một tab riêng cho mỗi phòng, liệt kê lịch khách của phòng đó |
| `Snapshot` | JSON snapshot cho chế độ offline (sheet ẩn) |

Cột trong **Buồng phòng**: Phòng · Tình trạng · Khách vừa trả · Ngày trả · Người dọn · Dọn lúc · Ngày nhận việc · Người nhận dọn. Ô *Tình trạng* tự tô đỏ (Cần dọn), vàng (Đang dọn), xanh (Đã dọn).

Cuối mỗi sheet chính có dòng “Cập nhật lúc: …” theo giờ Việt Nam để biết dữ liệu mới đến đâu.

## Lưu ý

- Script khoá đồng thời (`LockService`) nên nhiều lần đồng bộ chồng nhau vẫn an toàn.
- Tab phòng đã xoá trong app sẽ tự bị xoá khỏi Sheet ở lần đồng bộ kế tiếp.
- Sheet chỉ để tra cứu; thao tác “nhận dọn / đã dọn” vẫn cần server chạy.
- Đồng bộ tự động mỗi 10 phút, cộng với các sự kiện (tạo/sửa booking, check-in/out, sync iCal).
