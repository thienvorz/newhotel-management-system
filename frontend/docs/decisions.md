# Các quyết định kỹ thuật

## 1. Giữ token trong IndexedDB, không phải localStorage

**Vấn đề.** Refresh token chỉ dùng được một lần; gửi lại là mọi phiên của người dùng bị kết thúc. Nhiều tab cùng hết hạn access token thì chỉ một tab được refresh. Web Locks bảo đảm mỗi lúc một tab chạy, nhưng **không** bảo đảm tab sau thấy ngay thứ tab trước vừa ghi vào `localStorage`: mỗi tiến trình của trình duyệt giữ một bản sao và cập nhật cho nhau sau.

**Thí nghiệm.** 4 tab cùng tăng một biến đếm, mỗi lần đều giữ khoá ([script](experiments/lock-storage-visibility.mjs), Chrome 159, Windows 11):

| Nơi lưu | Số lần tăng | Bị mất do đọc giá trị cũ |
|---|---|---|
| `localStorage` | 6.000 | **2.219** |
| IndexedDB | 6.000 | 0 |

Thí nghiệm cố tình chuyển khoá liên tục, nên tỉ lệ này không phải xác suất lỗi khi dùng thật. Nó chỉ chứng minh là lỗi có thể xảy ra, và refresh cũng nhả khoá ngay sau khi ghi.

**Các lựa chọn.**
- `localStorage`: đơn giản, đọc đồng bộ, nhưng không an toàn như trên.
- Access token chỉ trong bộ nhớ: mỗi lần mở hay tải lại tab phải refresh một lần, tăng nguy cơ rớt mạng đúng lúc đổi token.
- Cookie `httpOnly`: tốt nhất trước XSS, nhưng backend trả token trong body và không được sửa.
- **IndexedDB (đã chọn):** transaction luôn thấy mọi lần ghi đã xong trước nó, ở mọi tab.

**Cái giá.** Đọc bất đồng bộ nên phải đọc phiên trước lần render đầu. Script chạy trong trang vẫn đọc được token, như `localStorage`; vì vậy nginx gửi CSP chỉ cho chạy script của chính trang, và ESLint cấm `dangerouslySetInnerHTML`.

## 2. Làm mới phiên khi nhận 401

`refresh()` trong `src/session/session.ts`: lấy khoá, đọc lại IndexedDB, chỉ gọi server nếu access token bị từ chối vẫn là token đang lưu.

- **Đăng xuất dùng chung khoá.** Nếu không, một refresh đang chạy sẽ ghi token mới sau khi đã đăng xuất và phiên sống lại.
- **Không gửi lại request dưới tên người khác.** Nếu trong lúc đó tab khác đã đăng nhập tài khoản khác, request cũ trả về 401 chứ không chạy bằng tài khoản mới.
- **Mất mạng thì giữ phiên.** Chỉ 401 mới kết thúc phiên.
- **Giới hạn.** Nếu server đã đổi token mà phản hồi bị rớt, lần gửi lại sẽ bị coi là đánh cắp và mọi phiên kết thúc. Frontend không phân biệt được. Muốn hết hẳn, backend phải chấp nhận lại token cũ trong vài giây.
- **Giới hạn.** Web Locks chỉ có trên HTTPS hoặc localhost. Mở bằng `http://192.168...` thì chỉ an toàn trong từng tab.

## 3. Type sinh từ OpenAPI, có chỉnh trước

Spec của backend không ghi trường nào bắt buộc, không mô tả lỗi, và mô tả sai tham số phân trang. Dùng thẳng thì mọi trường đều "có thể undefined" và code đầy kiểm tra thừa. `scripts/generate-api.mjs` bổ sung các phần này rồi mới sinh type. Danh sách trường có thể null phải khai tay theo schema database; script báo lỗi nếu trường không còn tồn tại.

CI sinh lại từ backend thật và báo lỗi nếu khác bản đã commit. `openapi-typescript` đã ngừng phát triển (chỉ bảo trì), nhưng chỉ dùng lúc phát triển; `openapi-fetch` chạy thật thì nhỏ và thay được.

## 4. Trạng thái nằm ở đâu

| Loại | Nơi giữ | Lý do |
|---|---|---|
| Bộ lọc, ngày, trang | URL | Tải lại, chia sẻ, nút quay lại đều đúng |
| Dữ liệu server | TanStack Query | Cache, huỷ request, thử lại |
| Phiên | Store nhỏ + `useSyncExternalStore` | Chỉ một giá trị, và đến từ ngoài React |

Không dùng Redux: không còn trạng thái chung nào khác để giữ.

## 5. Tìm phòng

- **Địa chỉ là dữ liệu không tin được:** `parseCriteria` bỏ mọi giá trị sai hoặc đã cũ (ngày đã qua trong link lưu lại).
- **Tải trước trang kế** bằng một observer thứ hai thay vì `prefetchQuery`. Khi bộ lọc đổi, observer rời trang kế cũ và request tự bị huỷ; khi khách sang trang đó, observer chính tiếp quản nên không bị huỷ nhầm.
- **Bộ lọc phản hồi ngay** nhờ `useOptimistic`. React Router cập nhật URL trễ một nhịp; nếu chỉ đọc từ URL thì ô đánh dấu bị nhả ra rồi mới tích lại, và bấm nhanh hai ô thì ô đầu bị mất. Lỗi này do một test E2E thỉnh thoảng đỏ chỉ ra, nay có test tái hiện.
- **Huỷ request** giải phóng kết nối và băng thông của trình duyệt. Backend vẫn chạy hết truy vấn. Kết quả cũ không bao giờ đè kết quả mới, kể cả khi không huỷ, vì mỗi bộ lọc có khoá cache riêng.

## 6. Ngày và tiền

- Ngày là chuỗi `YYYY-MM-DD`, không phải `Date`, để múi giờ không làm lệch một ngày.
- Backend chạy giờ UTC và chỉ nhận check-in sau "hôm nay" của nó. `firstCheckIn` lấy ngày muộn hơn giữa giờ máy khách và UTC.
- Tổng tiền tính theo cent, vì backend so sánh tuyệt đối và `0.1 * 3 !== 0.3`.

## 7. Đặt phòng không tạo đơn trùng

Database đã chặn hai đơn còn hiệu lực cho cùng phòng, cùng đêm. Frontend phải lo hai việc còn lại: không báo "hết phòng" khi người giữ phòng chính là khách, và không để khách đặt thêm phòng khác khi chưa rõ đơn trước.

- **Lưu trước, gửi sau.** Đơn và `Idempotency-Key` được ghi vào IndexedDB trước khi gửi, mỗi tài khoản nhiều nhất một đơn dở dang. Đọc và ghi trong cùng một transaction, nên hai tab bấm cùng lúc dùng chung một key.
- **Chưa rõ kết quả thì gửi lại đúng key cũ** (mất mạng, hết giờ, 5xx). Vẫn không rõ thì giữ đơn lại và không cho đặt đơn khác cho tới khi khách chọn "Finish this booking" hoặc bỏ.
- **Một lần 409 chưa phải là từ chối.** 409 có thể do lần gửi trước hoặc tab khác, cùng key, đang giữ phòng. Phải thấy phòng đã mất trong danh sách rồi gửi lại key thêm một lần: server tra key trước, nếu đơn là của khách thì trả về đơn đó.
- **Tải lại trang thì tự gửi tiếp, nhưng chỉ trong 10 phút.** Để lâu hơn, khách có thể đã đổi ý, nên phải hỏi.
- **Database riêng (`hotel-bookings`)** thay vì nâng phiên bản database của phiên đăng nhập: tab còn chạy code cũ sẽ không mở được phiên bản mới và trông như bị đăng xuất.
- **Giới hạn.** Chỉ chống trùng trong một trình duyệt. Khách bấm "I don't want it anymore" khi server thật ra đã nhận đơn thì đơn vẫn còn, nên trang chuyển sang My bookings để khách kiểm tra.

Chờ thanh toán và kết quả cùng nằm ở `/my-bookings/{id}`, nên tải lại lúc nào cũng đúng. Trang hỏi lại mỗi giây, sau 15 lần thì mỗi 5 giây, và dừng khi tab bị ẩn.

## 8. Kiểm thử

- **Chromium thật thay cho jsdom:** jsdom không có Web Locks, IndexedDB và `<dialog>`, đúng những thứ cần test.
- **E2E trên stack riêng** (`e2e/docker-compose.yml`): image thật của backend và nginx, database trong RAM, không đụng dữ liệu phát triển.
- **Không cho thử lại test lỗi:** test đạt ở lần hai thường đang che một race.

## 9. Phiên bản thư viện

TypeScript 5.9 và ESLint 9 chứ không phải bản mới nhất: tại 01/2027, `openapi-typescript` và `typescript-eslint` chưa hỗ trợ TypeScript 7, `eslint-plugin-jsx-a11y` chưa hỗ trợ ESLint 10.
