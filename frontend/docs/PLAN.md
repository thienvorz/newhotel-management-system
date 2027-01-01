# Kế hoạch frontend

Viết lại `frontend/` bằng React, chia 5 PR, mỗi session làm một PR. Backend đã xong: **không sửa backend**, thiếu API thì báo chủ dự án trước.

Đọc thêm: [decisions.md](decisions.md) (vì sao chọn như vậy), [measurements/](measurements/README.md) (số đo), [../README.md](../README.md) (cách chạy).

## Tiến độ

| PR | Nội dung | Trạng thái |
|---|---|---|
| 1 | Khung dự án, CI, đăng nhập, tìm phòng, chi tiết khách sạn | Đã merge (#12) |
| 2 | Đặt phòng, chờ thanh toán, đơn của tôi, huỷ đơn | Đã merge (#14) |
| 3 | Flash sale có hàng đợi | Xong code, chờ merge (nhánh `feat/frontend-flash-sale`) |
| 4 | Manager và admin | Chưa, cần chốt API lịch phòng trước |
| 5 | Đo tổng thể và tối ưu | Chưa |

## Quy tắc chung

- Tạo nhánh mới từ `origin/main`. Hỏi chủ dự án trước khi commit và push. Mở trình duyệt kiểm tra thật rồi mới báo xong.
- TypeScript strict; type của API luôn sinh bằng `npm run api`, không gõ tay.
- Không dùng `dangerouslySetInnerHTML` và `localStorage` (ESLint chặn cả hai, lý do trong decisions.md).
- Thêm trang mới thì thêm giới hạn vào `bundle-limits.json`, nếu không CI báo lỗi.
- Không đo hiệu năng ở PR 2–4, để dành cho PR 5. Số liệu đã ghi thì phải đo được, lưu script, kết quả và điều kiện đo; kết quả không đẹp vẫn ghi.
- Giao diện và đường dẫn bằng tiếng Anh (chủ dự án đổi từ tiếng Việt), navy + cam, tiền hiển thị bằng USD. Cuối PR giải thích kỹ thuật bằng tiếng Việt kèm câu hỏi phỏng vấn.

## PR 2: đặt phòng

- Trước khi gửi, lưu ý định đặt phòng (phòng, ngày, số khách, cổng thanh toán, `Idempotency-Key`) vào IndexedDB, **riêng cho từng tài khoản**. Chỉ xoá khi biết chắc kết quả.
- `expectedTotal` tính bằng `stayTotal` trong `src/lib/money.ts`.
- Chưa rõ kết quả (mất mạng, hết giờ, 5xx) thì gửi lại **đúng key cũ**.
- 409 có ba nghĩa và không có mã lỗi: hết phòng, đổi giá, hoặc chính request trước đang được xử lý. Nếu lần gửi trước chưa rõ kết quả thì thử lại key cũ trước. Sau đó tải lại danh sách phòng: phòng biến mất là hết, giá khác là đổi giá. Không dò chữ trong `message`.
- Đơn đã `CANCELLED` mà gửi lại key cũ sẽ nhận lại đơn đã huỷ: đặt lại phải tạo key mới.
- Hỏi lại `GET /reservations/{id}` tới khi khác `PAYMENT_PENDING`. Gateway giả lập mất khoảng 1 giây và từ chối 8–12% số đơn.
- Chỉ nhận phòng từ ngày mai trở đi (theo giờ UTC), dùng `firstCheckIn`. Chỉ vai trò CUSTOMER đặt được.
- E2E: bấm đúp, mất mạng sau khi server đã nhận, tải lại trang giữa chừng; đếm số đơn qua `GET /reservations/me`.

## PR 3: flash sale

- State machine là hàm thuần, test riêng: LOBBY, WAITING, ADMITTED, mất chỗ, hết sale, đã mua.
- Vào hàng lại bằng `POST /queue` khi **chưa** mất chỗ thì giữ chỗ; khi **đã** mất thì xuống cuối hàng. Vì vậy tải lại trang phải hỏi bằng ticket đã lưu trước, gặp 404 mới báo mất chỗ và để khách tự bấm vào lại.
- 404 có ba nghĩa: hết sale, hết lượt mua, im lặng quá lâu. Phân biệt bằng trạng thái trước đó và `endsAt`.
- **Im lặng quá 45 giây chỉ mất chỗ nếu đúng lúc đó tới lượt** (`FlashSaleQueue.ADMIT`). Bài tái hiện cần hàng đợi đang chạy.
- Chrome chỉ làm chậm timer còn 1 lần/phút sau khi tab ẩn 5 phút. Playwright mặc định tắt cơ chế này (`--disable-background-timer-throttling`, `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`), phải bỏ bằng `ignoreDefaultArgs`.
- Điện thoại có thể đóng băng cả tab lẫn Web Worker: ghi rõ giới hạn này, và hỏi lại ngay khi tab hiện trở lại.

## PR 4: manager và admin

- **Cần chốt với chủ dự án:** không có API lịch phòng. Ghép từ `GET /manager/hotels/{id}/reservations` (100 đơn/trang) tốn khoảng 36 request cho 200 phòng x 90 ngày (ước tính), và đêm bị flash sale giữ không có trong danh sách đơn nên trông như còn trống. Đề xuất: `GET /manager/hotels/{id}/calendar?from&to`.
- Khoá phòng áp dụng cho cả phòng, không theo ngày.
- Lịch dùng `@tanstack/react-virtual`, đo trước và sau. Thay `src/app/ComingSoon.tsx`.

## PR 5: tối ưu và đo

- Đo Web Vitals, bundle và các trang chính; chỉ tối ưu chỗ số liệu chỉ ra.

## Điểm còn thiếu của backend

| Vấn đề | Cách xử lý tạm |
|---|---|
| Không có danh sách tiện nghi | `AMENITIES` trong `src/lib/labels.ts`, theo migration V2 |
| Không có danh sách thành phố, tìm phải khớp cả tên | Gợi ý thành phố của 50 khách sạn hạng sao cao nhất |
| OpenAPI thiếu trường bắt buộc, null, kiểu lỗi; sai `Pageable` | `scripts/generate-api.mjs` bổ sung, danh sách null khai tay |
| **Refresh token đã đổi mà phản hồi bị rớt thì mọi phiên bị đăng xuất** | Không sửa hết được ở frontend. Backend cần chấp nhận lại token cũ trong vài giây |
| Lỗi không có mã riêng | Chọn câu báo lỗi theo mã HTTP và ngữ cảnh |
| Đơn không có tên khách sạn, số phòng | Trang đơn gọi thêm API khách sạn (mỗi khách sạn một request) và phòng. Khách sạn đã đóng thì không lấy được tên |
| Đơn không có lý do huỷ, trạng thái hoàn tiền | `CANCELLED` mà còn `expiresAt` là chưa từng thanh toán (`wasNeverPaid`). Không phân biệt được bị từ chối, quá hạn hay khách tự huỷ |
| Không tra được đơn theo `Idempotency-Key` | Muốn biết kết quả chỉ có cách gửi lại đơn, nên để lâu thì phải hỏi khách trước |
| `GET /reservations/me` không phân trang | Hiện tất cả |
| Đơn không có `flashSaleId` | Nhận ra bằng khách sạn, ngày, tổng tiền, loại phòng và giá thường cao hơn (`isFrom` trong `src/flash/sale.ts`) |
| Mua flash sale không nhận `Idempotency-Key` | Ghi lại số đơn mới nhất trước khi mua, rồi tìm đơn mới hơn trong `GET /reservations/me` |
| Không cho biết hàng đợi mở trước bao lâu (`app.flash-sale.lobby`) | `LOBBY_MS` = 10 phút trong `src/flash/sale.ts`, đổi cấu hình thì phải sửa cả đây |
| Không có API rời hàng đợi | Đóng trang thì server tự bỏ qua sau 45 giây im lặng; nếu đang tới lượt thì giữ chỗ đến hết 2 phút |
| Flash sale không có giá gốc và danh sách phòng | PR 3, 4 không hiện % giảm chính xác |
| Không lưu đơn vị tiền | Hiển thị USD |
