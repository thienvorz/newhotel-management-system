# Kế hoạch frontend

Viết lại `frontend/` bằng React, chia 5 PR (PR 4 tách thành 4a và 4b), mỗi session làm một PR. Từ PR 6 trở đi là tính năng mới, làm cả backend lẫn frontend. PR 1 đến 5 **không sửa backend**, thiếu API thì báo chủ dự án trước. Ngoại lệ duy nhất đã duyệt: API lịch phòng.

Đọc thêm: [decisions.md](decisions.md) (vì sao chọn như vậy), [measurements/](measurements/README.md) (số đo), [../README.md](../README.md) (cách chạy).

## Tiến độ

| PR | Nội dung | Trạng thái |
|---|---|---|
| 1 | Khung dự án, CI, đăng nhập, tìm phòng, chi tiết khách sạn | Đã merge (#12) |
| 2 | Đặt phòng, chờ thanh toán, đơn của tôi, huỷ đơn | Đã merge (#14) |
| 3 | Flash sale có hàng đợi | Đã merge (#15) |
| 4a | API lịch phòng; manager: khách sạn, phòng, đơn, check-in, check-out; trang admin | Đã merge (#16) |
| 4b | Manager: giao diện lịch phòng và flash sale | Đã merge (#17) |
| 6 | Hồ sơ người dùng: ảnh, tên, số điện thoại, đổi mật khẩu (sửa cả backend) | Đã merge (#18) |
| 7 | Khách sạn: tải nhiều ảnh, ảnh bìa, số điện thoại, giờ nhận và trả phòng, nội quy, chống ghi đè, mở lại khách sạn (sửa cả backend) | Đã merge (#19) |
| 8 | Đánh giá khách sạn: chấm sao, nhận xét, trả lời, admin ẩn, lọc và sắp xếp theo điểm (sửa cả backend) | Đã merge (#20) |
| 9 | Tích điểm: cộng điểm khi trả phòng, dùng điểm để giảm giá, hạng thành viên, admin điều chỉnh (sửa cả backend) | Xong code, chờ merge (nhánh `feat/loyalty-points`) |
| 5 | Đo tổng thể và tối ưu | Chưa, để sau các tính năng |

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

## PR 4a: khách sạn, phòng, đơn, admin

- API đã thêm: `GET /manager/hotels/{id}/calendar?from&to`, tính cả hai đầu, tối đa 366 ngày, chạy được với khách sạn đã đóng. Trả mọi phòng và các khoảng đêm đã có người. Không có `reservationId` là đang giữ cho flash sale; đêm không có trong `blocks` là trống.
- **Đóng khách sạn** không huỷ đơn, không hoàn tiền. Mở lại được từ PR 7. Đơn đang thanh toán vẫn được xác nhận. Flash sale đang mở ngừng bán. Trang đơn vẫn mở được bằng địa chỉ cũ.
- **Khoá phòng** áp dụng cho cả phòng, không theo ngày. Đơn cũ giữ nguyên và vẫn check-in được.
- "Hôm nay" là của server (UTC), lấy từ header `Date`.

## PR 4b: lịch phòng và flash sale

- Lịch: hàng là phòng, cột là ngày, dữ liệu từ API lịch ở trên. 200 phòng x 90 ngày dùng `@tanstack/react-virtual`; vẫn dùng được bằng bàn phím, trình đọc màn hình và điện thoại. Không đo ở đây.
- Flash sale: danh sách (phân trang), tạo, kết thúc sớm (hỏi lại, không quay lại được). Thêm hai tab vào `HotelFrame`; khách sạn đã đóng vẫn xem được cả hai.
- Form tạo: phòng cùng loại, cùng sức chứa, trống mọi đêm (`GET /hotels/{id}/rooms?checkIn&checkOut`); giá thấp hơn giá thường của từng phòng; kết thúc trước ngày nhận phòng theo UTC. Nhập giờ máy, gửi UTC. Hàm thuần, có test riêng.
- Tạo sale hai lần với cùng phòng và ngày thì lần sau bị 409, vì lần đầu đã giữ phòng. Sau khi mất câu trả lời mà gặp 409 thì tìm trong **mọi trang** của danh sách sale trước khi báo lỗi. Tải lại trang thì chỉ tìm, không tự gửi lại.
- Phòng bị giữ ngay khi tạo, không đợi tới giờ mở bán. Sale kết thúc rồi thì phòng chưa bán quay lại bán thường sau tối đa khoảng 1 phút.

## PR 7: thông tin và ảnh khách sạn

- Ảnh là file tải lên, không còn link. Migration V11 **dừng và báo lỗi nếu `hotel_images` còn dòng nào**, vì không tự chuyển được link thành file. Lưu lại link cần giữ, xoá bảng cho trống rồi chạy lại.
- Ảnh bìa là ảnh đứng đầu, không có cờ riêng. Tối đa 20 ảnh (`MAX_PHOTOS`, có ở cả `HotelPhotoService.java` và `src/manage/uploads.ts`).
- Bảng nào mới trỏ tới `images` thì phải thêm vào `ImageService.deleteUnused`, nếu không job dọn mỗi giờ xoá mất ảnh.
- `PUT` khách sạn và phòng bắt buộc có `version`. Trang manager đọc `GET /manager/hotels/{id}`, không đọc bản của khách: bản đó nằm trong cache, version cũ thì lưu mãi không được.
- Đổi cấu trúc dữ liệu trong cache thì tăng số ở `SearchService` (hiện là `search:v3`) và `CacheConfig` (hiện là `v2:`).
- Mở lại khách sạn thì flash sale chưa hết giờ bán tiếp; hộp thoại có nói trước.

## PR 8: đánh giá khách sạn

- Chủ dự án đã chốt: viết trong 90 ngày kể từ ngày trả phòng ghi trên đơn; sửa được tới khi khách sạn trả lời; xoá lúc nào cũng được nhưng không viết lại; tên hiện dạng "Jane C."; admin ẩn từ tab Reviews của khách sạn và phải ghi lý do; nhận xét bắt buộc, tối đa 2.000 ký tự.
- **Hai loại sao:** `starRating` là hạng sao, giao diện gọi là "Hotel class", địa chỉ dùng `stars`. `guestRating` là điểm của khách, "Guest rating", địa chỉ dùng `rating`.
- Mọi thay đổi của đánh giá phải đi qua `ReviewService.change` để bảng `hotel_ratings` luôn đúng. Sửa hay xoá thẳng bằng SQL thì điểm sẽ lệch.
- Điểm không nằm trong `HotelResponse`, nên `CacheConfig` không đổi số. Đưa vào đó thì khách không thấy ngay đánh giá vừa gửi.
- Trang tìm phòng có thể hiện điểm cũ tối đa 1 phút.

Ghi lại, chưa làm:

- Manager không bấm trả phòng thì khách không đánh giá được. Có thể tự trả phòng sau vài ngày.
- Chưa có nút báo cáo vi phạm. Admin phải mở từng khách sạn mới thấy đánh giá mới.
- Manager có thể dùng tài khoản khách đặt phòng ở khách sạn của mình rồi tự khen.

## PR 9: tích điểm

- Chủ dự án đã chốt: 100 điểm = $1; dùng điểm trả tối đa 50% một đơn; Member 5 điểm cho mỗi $1, Silver (từ $1.000) 6 điểm, Gold (từ $3.000) 8 điểm, tính theo tiền thật đã trả cho các kỳ ở trả phòng trong 12 tháng gần nhất; điểm không hết hạn; không cộng bù cho kỳ ở đã trả phòng trước khi có tính năng; admin điều chỉnh mỗi lần tối đa 100.000 điểm, không trừ quá số đang có, khách thấy lý do nhưng không thấy tên admin.
- **`totalAmount` vẫn là giá đầy đủ**, `amountDue` là tiền thật phải trả. `expectedTotal` so với giá đầy đủ, nên code đặt phòng và `isFrom` không phải đổi.
- Backend chỉ quy đổi điểm và tiền ở `Points.java`, frontend ở `src/lib/money.ts`. Tỷ lệ 50% và bảng hạng lấy từ API, không ghi cứng ở frontend.
- Mọi lần huỷ đơn phải đi qua `ReservationService.cancelAndRelease`, nếu không khách mất điểm.
- Thứ tự khoá: đơn, `room_inventory`, `points_accounts` (luôn cuối cùng).
- Sổ điểm không xoá được, nên tài khoản, đơn và khách sạn đã có dòng trong sổ cũng không xoá được. `e2e/points.spec.ts` vì vậy tạo khách sạn riêng và để lại.

Ghi lại, chưa làm:

- Điểm không hết hạn nên số điểm khách đang giữ chỉ tăng. Muốn thêm hạn thì phải biết điểm nào tiêu trước.
- Manager không bấm trả phòng thì khách không được cộng điểm (giống PR 8).
- Manager có thể tự đặt phòng ở khách sạn mình bằng tài khoản khách để lấy điểm. Chưa có cách phát hiện.
- Admin điều chỉnh được nhiều lần, mỗi lần tối đa 100.000 điểm; chưa có giới hạn theo ngày hay người duyệt thứ hai.

## PR 5: tối ưu và đo

- Đo Web Vitals, bundle và các trang chính; chỉ tối ưu chỗ số liệu chỉ ra.
- Đo lịch phòng có và không có `@tanstack/react-virtual` (200 phòng x 90 ngày).

## Điểm còn thiếu của backend

| Vấn đề | Cách xử lý tạm |
|---|---|
| Không có danh sách tiện nghi | `AMENITIES` trong `src/lib/labels.ts`, theo migration V2 |
| Không có danh sách thành phố, tìm phải khớp cả tên | Gợi ý thành phố của 50 khách sạn hạng sao cao nhất |
| OpenAPI thiếu trường bắt buộc, null, kiểu lỗi; sai `Pageable` | `scripts/generate-api.mjs` bổ sung, danh sách null khai tay |
| **Refresh token đã đổi mà phản hồi bị rớt thì mọi phiên bị đăng xuất** | Không sửa hết được ở frontend. Backend cần chấp nhận lại token cũ trong vài giây |
| Lỗi không có mã riêng | Chọn câu báo lỗi theo mã HTTP và ngữ cảnh |
| Đơn không có tên khách sạn, số phòng | Trang đơn gọi thêm API khách sạn (mỗi khách sạn một request) và phòng. Khách sạn đã đóng thì khách không lấy được tên |
| Đơn không có lý do huỷ, trạng thái hoàn tiền | `CANCELLED` mà còn `expiresAt` là chưa từng thanh toán (`wasNeverPaid`). Không phân biệt được bị từ chối, quá hạn hay khách tự huỷ |
| Không tra được đơn theo `Idempotency-Key` | Muốn biết kết quả chỉ có cách gửi lại đơn, nên để lâu thì phải hỏi khách trước |
| `GET /reservations/me` không phân trang | Hiện tất cả |
| Đơn không có `flashSaleId` | Nhận ra bằng khách sạn, ngày, tổng tiền, loại phòng và giá thường cao hơn (`isFrom` trong `src/flash/sale.ts`) |
| Mua flash sale không nhận `Idempotency-Key` | Ghi lại số đơn mới nhất trước khi mua, rồi tìm đơn mới hơn trong `GET /reservations/me` |
| Không cho biết hàng đợi mở trước bao lâu (`app.flash-sale.lobby`) | `LOBBY_MS` = 10 phút trong `src/flash/sale.ts`, đổi cấu hình thì phải sửa cả đây |
| Không có API rời hàng đợi | Đóng trang thì server tự bỏ qua sau 45 giây im lặng; nếu đang tới lượt thì giữ chỗ đến hết 2 phút |
| Flash sale không có giá gốc và danh sách phòng | PR 3, 4 không hiện % giảm chính xác. Manager xem phòng nào trong sale bằng trang lịch |
| Sale kết thúc thì phòng chưa bán rời khỏi sale, `roomsLeft` về 0, nên không biết đã bán bao nhiêu | Sale đã kết thúc chỉ hiện tổng số phòng, không hiện "còn lại". Backend cần trả số phòng đã bán |
| Tạo flash sale không nhận `Idempotency-Key`, 409 không nói phòng nào bị trùng | Gửi một lần, mất câu trả lời thì tìm trong mọi trang; gặp 400, 409 thì hỏi lại danh sách phòng trống để biết phòng nào mất (`src/manage/newSale.ts`) |
| Không lưu đơn vị tiền | Hiển thị USD |
| Tạo khách sạn không nhận `Idempotency-Key` | Ghi lại trước khi gửi, gửi một lần, mất câu trả lời thì tìm trong mọi trang (`src/manage/newHotel.ts`). Không chống được trùng giữa hai máy |
| Không lấy được một đơn theo số ở phía khách sạn | Tìm trong mọi trang các đơn chạm ngày nhận phòng (`find` trong `src/manage/desk.ts`) |
| Manager không huỷ đơn, không chuyển phòng cho khách được | Khi khoá phòng thì liệt kê các đơn bị ảnh hưởng để manager tự liên hệ |
| Khoá phòng đang nằm trong flash sale: phòng ngừng bán nhưng `roomsLeft` vẫn đếm, khách chờ mà không tới lượt | Cảnh báo khi khoá phòng. Backend cần đếm như `countUnsold` |
| `GET /manager/hotels` không tìm theo tên, không có tên người quản lý | Admin phải lật từng trang |
