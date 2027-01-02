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

## 8. Flash sale: không mất chỗ, không mua hai lần

- **State machine là hàm thuần** `step(state, event)` trong `src/flash/queue.ts`. Giờ, số ngẫu nhiên và kết quả mạng đi vào cùng sự kiện, nên test không cần mạng hay đồng hồ giả. Thời điểm hỏi server lần tới (`askAt`) cũng là một phần của trạng thái.
- **Một đường duy nhất để biết mình ở đâu** (`inquire.ts`): đọc IndexedDB, giải quyết đơn dở dang nếu có, rồi hỏi bằng ticket. Tải lại trang, hỏi định kỳ, mở lại tab đều đi qua đây. Nó không bao giờ tự vào hàng; chỉ nút bấm mới gọi `POST /queue`.
- **Không có trả lời không phải là mất chỗ.** Mất mạng, hết giờ, 5xx thì giữ nguyên trạng thái và hỏi lại sau 1 đến 8 giây, cộng phần ngẫu nhiên để khách không dồn vào cùng lúc. Chỉ 404 mới là hết chỗ.
- **404 có nhiều nghĩa**, xét theo thứ tự: tab khác vừa đổi ticket hoặc vừa mua, đã mua ở máy khác, sale hết giờ hay bị đóng sớm, đã từng tới lượt thì là hết lượt, còn lại là mất chỗ.
- **Mua mà rớt câu trả lời.** Gửi lại thì server trả đơn cũ, nhưng nếu thanh toán đã bị từ chối thì server chỉ báo "không phải lượt của bạn". Vì vậy trước khi mua ghi lại số đơn mới nhất của khách; khi chưa rõ thì tìm đơn mới hơn số đó, kể cả đơn đã huỷ, rồi mới gửi lại. Đơn quá 2 phút (một lượt mua) chỉ tìm, không gửi lại.
- **Giờ của trang** (`clock.ts`): mọi mốc thời gian đổi sang `performance.now()` nhờ header `Date` hoặc `secondsLeft` của server. Đồng hồ máy sai hay bị chỉnh giữa chừng không ảnh hưởng. Sai số khoảng nửa giây, vì `Date` không có phần lẻ.
- **Hẹn giờ bằng Web Worker** (`alarm.ts`). Tab ẩn quá 5 phút thì Chrome chỉ cho timer chạy mỗi phút một lần, trong khi im lặng 45 giây là có thể mất chỗ. [Thí nghiệm](experiments/hidden-tab-queue.mjs) trên Chrome 161, Windows 11, chạy một lần, tab ẩn 75 giây, thời gian chờ 5 phút rút còn 10 giây, cả hai muốn chạy mỗi 2 giây:

| | Số lần chạy | Im lặng lâu nhất |
|---|---|---|
| Timer thường | 7 | 39,3 giây |
| Request của app, hẹn giờ trong worker | 37 | 2,1 giây |

- **Giới hạn.** Điện thoại và máy tính ngủ có thể dừng cả worker; trang hỏi lại ngay khi hiện trở lại, nhưng nếu đúng lúc đó tới lượt thì vẫn mất. Rời trang flash sale sang trang khác của web cũng ngừng hỏi. Giao diện nói rõ cả hai. Muốn hết hẳn thì backend phải báo khách bằng push.
- **"Book again"** của đơn flash sale thất bại: sale còn mở thì phòng đã quay về sale và không đặt thường được, nên nút thành "Back to the flash sale". Sale đã hết thì nút ghi rõ giá thường.

## 9. Manager: không tạo trùng, không đè, không làm mà không báo

- **Tạo khách sạn gửi đúng một lần** (`newHotel.ts`, phần dùng chung với flash sale ở `sentOnce.ts`). Backend không nhận `Idempotency-Key` và chấp nhận hai khách sạn giống hệt nhau, nên không thể "cứ gửi lại" như đặt phòng. Trước khi gửi: tìm khách sạn cùng tên và địa chỉ, rồi ghi form và số của chúng vào IndexedDB. Mất câu trả lời thì tìm một khách sạn giống vậy nhưng **không có trong danh sách ghi trước**. Không thấy thì hỏi, không tự gửi lại. Cả quá trình nằm trong Web Lock, nên bấm đúp hay tab thứ hai phải đợi rồi sẽ thấy khách sạn của lần đầu.
- **Gửi lại an toàn vì server tự chặn trùng:** thêm phòng (số phòng là duy nhất trong khách sạn), đổi trạng thái phòng, đóng và mở lại khách sạn. Sau khi mất câu trả lời, "số phòng đã có" hay "không tìm thấy khách sạn" nghĩa là lần trước đã thành công.
- **Check-in, check-out bị 409** (`desk.ts`): đọc lại đơn. Đã ở trạng thái mong muốn là thành công; chưa đổi mà đúng ngày thì lý do còn lại là khách trước chưa trả phòng. Không dò chữ trong message.
- **Hai người cùng sửa** (`edits.ts`): form nhớ nội dung và `version` lúc mở, và gửi version đó khi lưu. Người khác đã lưu trước thì backend trả 409, form hiện từng trường "trước, bây giờ, của bạn". "Save my changes on top" chỉ đặt những trường mình đã sửa lên bản mới, nên không xoá thay đổi của người kia. Trước PR 7 frontend tự đọc lại rồi so sánh, giữa lúc đọc và lúc ghi vẫn có khe hở; nay quyết định nằm ở database.
- **"Hôm nay" của server:** check-in và số đêm còn lại tính theo ngày UTC của backend, lấy từ header `Date` chứ không từ đồng hồ máy. Ở Việt Nam từ 0 đến 7 giờ sáng hai bên lệch một ngày, và giao diện nói rõ.
- **Danh sách nhiều trang:** chỗ nào cần tìm hay đếm đều dùng `everyOne` (đi hết mọi trang) hoặc `totalElements` của server, không bao giờ chỉ xem trang đầu.
- **API lịch trả khoảng đêm, không trả từng ô:** một đơn hay một sale luôn giữ các đêm liền nhau, nên SQL chỉ cần gom nhóm lấy đêm đầu và đêm cuối.
- **Code manager không vào trang khách:** mỗi trang là một file tải riêng. Ba hàm dùng chung (`isAnswer`, `oneAtATime`, `Pager`) được tách khỏi code cũ thay vì chép lại.

## 10. Manager: lịch phòng và flash sale

- **Chỉ vẽ phần đang nhìn thấy, theo cả hai chiều** (`CalendarGrid.tsx`). 200 phòng x 90 ngày là 18.000 ô. Kích thước ô cố định nên không phải đo từng ô. Có lợi bao nhiêu thì PR 5 mới đo.
- **Lịch ảo vẫn phải dùng được bằng bàn phím và trình đọc màn hình:**
  - `role="grid"` kèm `aria-rowcount`, `aria-colcount` và chỉ số của từng hàng, cột, vì trình đọc màn hình không đếm được ô chưa vẽ.
  - Mỗi ô tự đọc đủ phòng, đêm, tình trạng và tên khách. Các thanh màu chỉ để nhìn (`aria-hidden`).
  - Tab chỉ dừng ở một ô, rồi đi bằng phím mũi tên, Home, End, Page Up, Page Down. Ô đang chọn **luôn được vẽ** dù đã cuộn đi xa (`rangeExtractor`); nếu nó bị gỡ khỏi trang thì bàn phím mất chỗ.
  - Cuộn tới ô bằng `scrollIntoView` chứ không bằng hàm của thư viện: nó cuộn cả trang lẫn khung, và `scroll-padding` giữ ô không nằm dưới hàng tiêu đề và cột phòng.
- **Không chỉ phân biệt bằng màu:** giữ cho flash sale có viền đứt, chờ thanh toán có viền liền và nền trắng, phòng bị khoá có ghi chữ, mọi ô đều có lời.
- **Hỏi dư một đêm ở mỗi đầu:** API cắt đơn theo khoảng ngày được hỏi. Có thêm một đêm thì mới biết đơn còn kéo dài ra ngoài, nên hộp chi tiết ghi "Before", "After" thay vì ghi sai ngày.
- **Giờ mở bán nhập theo giờ máy, gửi UTC** (`localTime.ts`). Khi đổi giờ mùa hè có giờ không tồn tại (báo lỗi) và giờ lặp lại hai lần (lấy lần đầu và nói rõ). Giờ UTC tương ứng hiện ngay dưới ô nhập. Điều kiện "kết thúc trước ngày nhận phòng" so theo UTC như backend, không theo ngày trên máy.
- **Phòng mất trong lúc điền form** (`newSale.ts`). Trước khi gửi, và khi bị 400 hoặc 409, hỏi lại danh sách phòng trống, rồi nêu đúng phòng đã mất hoặc đã rẻ hơn. Phòng đó bị bỏ khỏi lựa chọn, không có gì được tạo cho tới khi manager bấm lại.
- **Gửi lại một sale an toàn hơn gửi lại khách sạn:** lần đầu thành công thì đã giữ phòng, nên lần hai bị 409. Vì vậy gặp 409 khi gửi lại thì tìm sale một lần nữa trước khi báo lỗi.
- **Focus khi chuyển trang:** `Layout` chuyển focus bằng `useLayoutEffect`, chạy trước effect của trang con. Trước đó, khi dữ liệu đã có sẵn trong cache, nó giành lại focus của thông báo "đã tạo" và trình đọc màn hình không đọc thông báo.

## 11. Hồ sơ và đổi mật khẩu

- **Đổi mật khẩu giữ khoá `hotel-session` từ đầu tới cuối** (`changePassword` trong `src/session/session.ts`). Server kết thúc mọi phiên, kể cả phiên này, rồi trả token mới. Nếu một tab khác làm mới phiên đúng lúc đó, nó gặp token đã bị xoá và đăng xuất người dùng. Có khoá thì tab đó phải chờ và thấy token mới.
- **Không đi qua `authFetch`:** hàm đó cũng lấy khoá này khi gặp 401, nên sẽ tự chờ chính mình mãi mãi. Phần làm mới phiên được tách ra (`renew`) để dùng khi đang giữ khoá.
- **Mất câu trả lời thì thử đăng nhập bằng mật khẩu mới.** Được là đã đổi, không được là chưa đổi. Không làm vậy thì người dùng bị đăng xuất mà không biết phải dùng mật khẩu nào.
- **Sai mật khẩu hiện tại là 422, không phải 401:** 401 nghĩa là phiên hết hạn và frontend sẽ đi làm mới phiên.
- **Bắt nhập mật khẩu mới hai lần**, vì chưa có chức năng quên mật khẩu: gõ nhầm là mất tài khoản.
- **Ảnh tải lên ngay khi chọn**, không có bước xem trước: kết quả chính là bản xem trước, và đổi lại chỉ mất một lần bấm. Trình duyệt chặn sớm file sai loại hoặc quá lớn, còn quyết định là của server.
- **Cache hồ sơ có email trong khoá:** câu trả lời về muộn, sau khi người khác đã đăng nhập, không bị nhận nhầm là của họ.
- **Header cần hồ sơ nên mọi trang tải thêm khoảng 3 KB** (client API và TanStack Query, trước đây trang đăng nhập không cần).

## 12. Ảnh và thông tin khách sạn

- **Hai version cho một khách sạn:** `version` cho thông tin, `photosVersion` cho ảnh. Dùng chung một số thì người đang viết nội quy bị báo trùng chỉ vì có người thêm một tấm ảnh.
- **409 rồi vẫn có thể là đã lưu** (`saveFrom` trong `edits.ts`): lần gửi trước thành công nhưng mất câu trả lời, gửi lại thì version đã cũ. Vì vậy gặp 409 thì đọc lại: giống hệt bản của mình là đã lưu. Chỉ khác version mà các trường vẫn như cũ (ví dụ đổi trạng thái phòng) thì lưu tiếp, không hỏi.
- **Mỗi ảnh một request, gửi lần lượt** (`uploads.ts`). Một ảnh lỗi không làm hỏng ảnh khác, thứ tự đúng như lúc chọn, và server không phải xử lý 20 ảnh cùng lúc. Mất mạng giữa chừng thì báo "không biết đã thêm chưa" thay vì tự gửi lại, vì gửi lại có thể thành hai ảnh giống nhau.
- **Thứ tự ảnh đổi ngay trên màn hình, bấm tiếp không phải chờ** (`Photos.tsx`). Trong lúc một lần lưu đang chạy, chỉ nhớ thứ tự mới nhất rồi gửi nó sau, nên bấm nhanh mười lần không thành mười request và không mất lần bấm nào. Bản đầu bỏ qua cú bấm đến sớm mà không báo; E2E bắt được lỗi này.
- **Sắp bằng nút, không kéo thả:** dùng được bằng bàn phím, điện thoại và trình đọc màn hình mà không cần thêm thư viện. Sau khi chuyển chỗ, focus đi theo tấm ảnh.
- **Chọn cỡ ảnh bằng `srcset`, backend nói mỗi ảnh có những cỡ nào** (`widths`). Frontend không đoán, vì ảnh nhỏ không được phóng to nên có ít cỡ hơn. Khung ảnh có chiều cao cố định nên trang không nhảy khi ảnh tải xong.
- **CSP chỉ còn `img-src 'self'`:** mọi ảnh đều từ server của mình. Trước đây phải cho mọi trang `https:` vì ảnh là link.
- **Giờ nhận, trả phòng là chữ `HH:mm`**, không kèm múi giờ: đó là giờ ở khách sạn, không đổi theo máy của khách.
- **Nội quy hiện dạng chữ thường** (`whitespace-pre-line`), giữ xuống dòng, không hiểu HTML.

## 13. Đánh giá khách sạn

- **Điểm nằm ở bảng riêng `hotel_ratings`**, lưu số lượng từng mức sao. Để trong `hotels` thì mỗi đánh giá mới phải sửa dòng của khách sạn, dễ làm tăng `version` và manager đang sửa thông tin bị 409 vô cớ. Tính lại từ bảng `reviews` ở mỗi lần tìm phòng thì càng nhiều đánh giá càng chậm.
- **Cộng trừ bằng SQL (`rated_5 = rated_5 + 1`), không đọc ra rồi ghi lại.** Hai người gửi cùng lúc thì người sau chờ người trước rồi cộng tiếp. Đọc ra, tính trong Java rồi ghi vào thì cả hai cùng đọc một số và mất một đánh giá. Trung bình và điểm xếp hạng là cột do database tự tính, nên không thể lệch với số lượng.
- **Khoá đánh giá trước, dòng điểm sau, luôn theo thứ tự đó.** Admin ẩn đúng lúc khách đang sửa thì một bên phải chờ, nên không trừ nhầm số sao cũ. Thứ tự cố định thì không có deadlock.
- **Xếp hạng bằng Bayesian average:** (35 + tổng số sao) / (10 + số đánh giá), như thể ai cũng có sẵn 10 đánh giá 3,5 sao. Dùng hằng số chứ không dùng trung bình toàn hệ thống, vì số đó thay đổi sau mỗi đánh giá và phải tính lại mọi khách sạn. Khách chỉ thấy trung bình thật, và trang tìm phòng có một câu giải thích thứ tự.
- **Lọc theo điểm đã làm tròn:** 3,95 hiện là "4.0" nên phải nằm trong "4.0 or more".
- **Cursor là số của đánh giá cuối cùng đã xem** (`useInfiniteQuery`). Dùng số trang thì có một đánh giá mới là trang sau lặp lại một cái. Số chỉ tăng, và phép so sánh vẫn đúng khi chính đánh giá đó đã bị xoá.
- **Chưa chọn sao thì không chọn sẵn,** vì nhiều người sẽ gửi luôn giá trị có sẵn.
- **Chọn sao là năm radio button thật** (`StarPicker.tsx`), chỉ vẽ thành hình sao. Trình duyệt lo phím mũi tên, Tab và số thứ tự cho trình đọc màn hình; tự viết bằng `div` thì phải làm lại tất cả.
- **Mất câu trả lời:** đọc lại đánh giá. Giống hệt cái vừa gửi là đã lưu. Gửi lại vẫn an toàn, vì database chỉ nhận một đánh giá mỗi đơn.
- **409 khi đang sửa:** còn sửa được thì giữ nguyên chữ khách đã gõ và hỏi có muốn thay không; khách sạn đã trả lời hoặc admin đã ẩn thì nói rõ lý do. Form nhớ `version` lúc mở, không lấy bản mới mà TanStack Query vừa tải về, nếu không sẽ đè lên mà không ai biết.
- **Manager trả lời đúng bản đã đọc:** khách sửa trong lúc manager đang gõ thì hộp thoại hiện bản mới và yêu cầu đọc lại.
- **Tên được rút gọn ở backend.** Rút gọn ở frontend thì tên đầy đủ vẫn nằm trong câu trả lời của API. Có người nhập email hay số điện thoại vào ô tên, nên từ đầu tiên không phải toàn chữ cái thì chỉ giữ một chữ.
- **Hộp bộ lọc trên điện thoại:** thêm một ô lọc làm nút "Show results" che mất một ô đánh dấu, axe trong E2E báo lỗi. Nay chỉ phần bộ lọc cuộn, hàng nút đứng yên bên dưới.

## 14. Tích điểm

- **Sổ chỉ ghi thêm, không chỉ lưu một con số.** Mỗi lần cộng hay trừ là một dòng có lý do, nên khách hỏi "sao tôi còn từng này điểm" là trả lời được. Trigger trong database cộng dòng mới vào số dư, và database từ chối sửa sổ hay sửa thẳng số dư. Ghi sai thì thêm một dòng bù.
- **Vẫn lưu số dư ở bảng riêng (`points_accounts`)** thay vì cộng cả sổ mỗi lần đọc. Quan trọng hơn tốc độ: dòng đó là chỗ để khoá. Hai đơn cùng dùng điểm thì đơn sau phải chờ rồi mới đọc số dư, và `CHECK (balance >= 0)` chặn nếu code có lỗi.
- **Một điểm bằng đúng một cent,** nên đổi điểm ra tiền không bao giờ phải làm tròn. Chỉ làm tròn xuống khi cộng điểm và khi tính mức tối đa. Backend dùng `BigDecimal`, frontend tính theo cent.
- **Trừ điểm trong cùng transaction với giữ phòng.** Tách ra hai bước thì mất điện ở giữa là khách mất điểm mà không có phòng.
- **Trả điểm đúng một lần** dù thanh toán lỗi, hết hạn và khách huỷ xảy ra cùng lúc: cả ba khoá đơn trước, ai tới sau thấy đơn đã huỷ thì dừng. `UNIQUE (reservation_id, type)` là lớp chặn cuối, và cũng làm cho một kỳ ở chỉ được cộng điểm một lần.
- **Cộng điểm khi trả phòng, không phải khi trả tiền:** tới lúc đó đơn không còn huỷ được, nên không có chuyện phải đòi lại điểm khách đã tiêu.
- **Hạng tính từ sổ mỗi lần đọc, không lưu.** Kỳ ở cũ hơn 12 tháng tự ra khỏi tổng, không cần job hạ hạng.
- **Số điểm nằm trong ý định đặt phòng (`intents.ts`).** Gửi lại với key cũ phải gửi đúng số điểm cũ: server coi cùng key mà khác điểm là đơn khác và trả 422. Ý định lưu từ trước khi có tính năng không có `points`, coi như 0.
- **Không tải được điểm thì vẫn đặt phòng được.** Ô nhập chỉ hiện một câu báo, không chặn nút đặt.
- **422 khi đặt phòng nghĩa là không đủ điểm** (ví dụ vừa tiêu ở tab khác). Trang tải lại số dư rồi mới báo, để mức tối đa hiện ra là số mới.
- **Admin bấm Save mà mất câu trả lời:** tự gửi lại với đúng `Idempotency-Key`. Vẫn không rõ thì khoá form và chỉ cho gửi lại đúng lần điều chỉnh đó, vì sửa số rồi gửi bằng key mới có thể cộng hai lần.
- **Khách không thấy tên admin:** API của khách không trả trường đó, không phải frontend giấu đi.

## 15. Kiểm thử

- **Chromium thật thay cho jsdom:** jsdom không có Web Locks, IndexedDB và `<dialog>`, đúng những thứ cần test.
- **E2E trên stack riêng** (`e2e/docker-compose.yml`): image thật của backend và nginx, database trong RAM, không đụng dữ liệu phát triển.
- **Check-in phải có khách tới hôm nay, mà API chỉ nhận đặt từ ngày mai:** E2E ghi thẳng đơn vào Postgres của stack E2E (`sql` trong `e2e/manager.ts`), và mỗi test tự xoá dữ liệu của mình.
- **Không cho thử lại test lỗi:** test đạt ở lần hai thường đang che một race.

## 16. Phiên bản thư viện

TypeScript 5.9 và ESLint 9 chứ không phải bản mới nhất: tại 01/2027, `openapi-typescript` và `typescript-eslint` chưa hỗ trợ TypeScript 7, `eslint-plugin-jsx-a11y` chưa hỗ trợ ESLint 10.
