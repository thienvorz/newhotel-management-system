# Đo hiệu năng và tính đúng đắn của luồng đặt phòng

Kết quả đầy đủ: [results/SUMMARY.md](results/SUMMARY.md) · Cấu hình máy: [results/environment.json](results/environment.json) · Bullet CV: [CV_BULLETS.md](CV_BULLETS.md)

## Kết quả chính (median của 3 lần)

| Câu hỏi | Kết quả |
|---|---|
| Code trên `main` có đặt được phòng không? | **Không.** 0/500 thành công ở cả 6 lượt; request nào qua được Redis lock đều trả 500 |
| Sau khi sửa, 500 request tranh 1 phòng? | Đúng 1 thành công, 499 bị 409, 0 lỗi 5xx, 0 trùng phòng ở cả 6 lượt |
| Tải 50 / 100 / 200 VU? | 189 / 202 / 214 đơn/giây; p95 470 / 902 / 1.725 ms; 0% lỗi |
| Đơn không thanh toán có được trả phòng? | Có, đủ 100/100 đêm phòng mỗi lượt; trễ median 29,7 giây, lâu nhất 60,3 giây sau hạn |
| Redis lock đóng góp gì? | Không phải lớp quyết định việc chống trùng: tắt đi vẫn 0 trùng. Nó tránh 2–9 lỗi 500 mỗi đợt 500 request khi phòng/ngày chưa có dòng inventory, và giảm p95 lúc tranh chấp |

## Gateway chậm 1 giây: thanh toán đồng bộ và bất đồng bộ

100 VU, mỗi VU đặt phòng riêng, 30 giây ổn định mỗi lượt. Đơn/giây tính theo đơn **đã thanh toán** trong DB.

| Bản | Gateway | Pool DB | Đơn/giây (từng lượt) | p50 HTTP | p95 HTTP |
|---|---|---|---|---|---|
| Đồng bộ | 0 ms | 10 | 136 / 193 | 653 / 494 ms | 1.227 / 933 ms |
| Đồng bộ | 1 giây | 10 | **9,7 / 9,3** | 10.124 / 10.088 ms | 13.062 / 15.708 ms |
| Đồng bộ | 1 giây | 50 | 34 / 43 | 2.876 / 2.303 ms | 4.201 / 3.350 ms |
| **Bất đồng bộ** | 1 giây | 10 | **123 / 131** | 771 / 696 ms | 1.503 / 1.392 ms |

- **Nguyên nhân:** bản đồng bộ giữ một kết nối DB trong suốt lúc chờ gateway, nên trần là 10 kết nối / 1 giây = 10 đơn/giây. Tăng pool chỉ nâng trần.
- **Cách sửa:** `POST /reservations` giữ phòng rồi trả về ngay; kết quả đến qua webhook. Độ trễ của gateway không còn chiếm kết nối.
- **Cái giá:** HTTP trả về `PAYMENT_PENDING`, đơn được xác nhận khoảng 1,3 giây sau khi giữ phòng (trung vị). Mỗi đơn tốn thêm một request và một transaction cho webhook, nên thấp hơn bản đồng bộ với gateway 0 ms.
- **Tính đúng đắn không đổi:** 0 lỗi, 0 trùng phòng. 500 request tranh 1 phòng vẫn đúng 1 đơn thắng; 50 đơn không trả tiền trả đủ 100 đêm phòng.
- **Độ tin cậy:** mỗi cấu hình chỉ 2 lượt, dao động tới khoảng 40% giữa các lượt. Ba lượt đầu của bản bất đồng bộ (45–88 đơn/giây) bị loại vì máy đang chạy việc khác, xem [results/discarded](results/discarded/README.md).

```bash
tar cf - Dockerfile pom.xml src | docker build -t hre-loadtest:async-payment -   # bản đồng bộ: build từ commit 4ecd0be
WARMUP_SECONDS=180 node load-test/slow-gateway.mjs async-payment 10 2
```

## Mất webhook và app chết giữa chừng: không mất tiền của khách

Bỏ ngẫu nhiên 30% webhook, 40 luồng đặt phòng liên tục, `docker kill` app sau 15 giây rồi khởi động lại. Sau đó đối chiếu sổ của gateway giả lập (nằm ngoài app) với DB.

| Lượt | Gateway đã trừ tiền | DB chưa biết lúc app chết | Đối soát tìm lại | Trừ tiền mà không có phòng hay hoàn tiền |
|---|---|---|---|---|
| 1 | 333 | 120 | 120 | **0** |
| 2 | 419 | 170 | 170 | **0** |

- Mọi đơn đã trả tiền đều được `CONFIRMED`; mọi đơn khác được hủy và trả phòng, khoảng 110 giây sau khi bắt đầu khởi động lại app.
- Để đo nhanh, kịch bản này hỏi gateway sau 10 giây và quét mỗi 5 giây; mặc định của app là 2 phút và 1 phút. Hạn thanh toán là 1 phút thay vì 15.
- Gateway là giả lập; chưa thử với Stripe thật.

```bash
tar cf - Dockerfile pom.xml src | docker build -t hre-loadtest:reconcile -
node load-test/lost-webhooks.mjs reconcile 1
```

## Tìm phòng trống trên 1 triệu dòng inventory

2.000 khách sạn, 40.000 phòng, khoảng 1 triệu đêm đã đặt ([seed-search.sql](sql/seed-search.sql)). 50 VU tìm liên tục trong 30 giây, 2 lượt mỗi bản.

| Bản | Lượt tìm/giây | p50 | p95 |
|---|---|---|---|
| Cũ (N+1, **bỏ qua ngày**) | 74 / 65 | 664 / 789 ms | 1.001 / 1.092 ms |
| Mới, lọc đúng phòng trống, không cache | 125 / 124 | 377 / 381 ms | 823 / 841 ms |
| **Mới, có cache** | **339 / 419** | **76 / 66 ms** | 552 / 410 ms |

**Cache stampede** (200 lượt tìm toàn quốc giống hệt nhau cùng lúc, cache trống):

| Bản | Số lần chạy truy vấn | Trung vị | Chậm nhất |
|---|---|---|---|
| Không cache | 200 | 3.538 / 2.497 ms | 5.291 / 4.392 ms |
| Có cache | **1** | 777 / 609 ms | 916 / 730 ms |

Chọn index bằng `EXPLAIN ANALYZE` (thời gian trong Postgres, cache ấm):

| Thử | Tìm trong 1 thành phố | Tìm toàn quốc |
|---|---|---|
| Ban đầu | 17 ms | 125 ms |
| Thêm `lower(city)` | 29 ms, chậm hơn | không đo |
| **Thêm `(stay_date, room_id) WHERE booked`** | 19-24 ms | **46 ms** |

- **Giữ index partial** vì tìm toàn quốc là trường hợp nặng nhất; tìm theo thành phố gần như không đổi.
- **Bỏ `lower(city)`:** bảng hotels nhỏ nên quét hết cũng chỉ mất khoảng 1 ms, và index này làm Postgres chọn kế hoạch kém hơn.
- **Xóa `idx_inventory_room_date`** (42 MB): trùng hoàn toàn với index của unique constraint.
- **Đọc số có cache:** mỗi lượt bắt đầu với cache trống và chỉ có khoảng 2.100 tổ hợp tìm kiếm. Thực tế nhiều tổ hợp hơn thì tỉ lệ trúng cache thấp hơn.
- **Warm-up chỉ 40 giây** cho mỗi bản, nên so sánh giữa các bản đáng tin hơn con số tuyệt đối.

```bash
tar cf - Dockerfile pom.xml src | docker build -t hre-loadtest:search -   # bản cũ: build từ commit 6af3e43, tag reconcile
node load-test/search.mjs search on 2
```

## Bug phát hiện

1. **`main` không đặt được phòng.** `book()` gọi `reserveInventory()` và `settlePayment()` trong cùng class, bỏ qua proxy của Spring nên `@Transactional` không có tác dụng. Truy vấn `FOR UPDATE` ném `Query requires transaction be in progress`. Đã sửa trên nhánh `fix/booking-transaction` bằng `TransactionTemplate`. Test JUnit lúc đó không bắt được vì chỉ yêu cầu số thành công ≤ 1; sau khi đo đã sửa thành đúng 1.
2. **Vi phạm unique constraint trả 500 thay vì 409.** Chỉ thấy khi tắt Redis lock. Đã xử lý trên nhánh `feat/async-payment`, chưa đo lại với bản tắt lock.
3. **Tài khoản seed không đăng nhập được** bằng `password123` như README gốc ghi, và sai mật khẩu trả 500 thay vì 401. Đã sửa sau khi đo.
4. **Ai cũng đăng ký được quyền ADMIN**, vì `/auth/register` nhận `role` từ client. Đã sửa sau khi đo: đăng ký luôn tạo `CUSTOMER`.

## Chạy lại

Cần Docker, Node 20+ và Git Bash. Không cần cài k6. Stack test dùng project Compose, dữ liệu và cổng (18080) riêng.

```bash
bash load-test/build-images.sh                          # build main, fix, nolock
bash load-test/run-all.sh                               # kịch bản 1-4, khoảng 50 phút
node load-test/run.mjs contention main 1,2,3            # baseline trên main
node load-test/summarize.mjs                            # sinh lại SUMMARY.md
docker compose -f load-test/docker-compose.yml down -v  # dọn stack test
```

Chạy lẻ: `node load-test/run.mjs <contention|load|expiry> <main|fix|nolock> <số lượt>`, ví dụ `contention fix 1`. Chạy lại sẽ **ghi đè** kết quả cùng số lượt. Trước khi đo, hãy cắm sạc và đóng trình duyệt.

## Cách đo

- **Bản đo:** `main` (nguyên trạng), `fix` (đã sửa transaction), `nolock` (bản `fix` nhưng tắt Redis lock).
- **Môi trường:** Ryzen 5 3450U (4 nhân/8 luồng), RAM 13,9 GB, Docker được cấp 6,7 GiB. 1 app instance, Hikari pool 10, Tomcat mặc định 200 thread.
- **Dữ liệu:** 2.006 phòng, 504 user; bảng đơn, thanh toán và inventory được xóa trước mỗi lượt.
- **Warm-up:** 180 giây ở 100 VU mỗi lần khởi động app. [Hiệu chỉnh](results/warmup-calibration.json) cho thấy throughput chỉ ổn định sau khoảng 160 giây. Riêng kịch bản hết hạn dùng 20 giây.
- **Thứ tự:** `fix` và `nolock` chạy xen kẽ, chờ máy rảnh trước mỗi lượt tải.

| Kịch bản | Chi tiết |
|---|---|
| 1. Tranh chấp | 500 VU, mỗi VU 1 request, cùng 1 phòng/đêm. Đo cả khi dòng inventory đã có và chưa có. Đối chiếu bằng [sql/check.sql](sql/check.sql) |
| 2. Tải | 60 giây mỗi mức, không nghỉ giữa các request, mỗi VU đặt phòng riêng. Throughput = số request / 60 giây |
| 3. Hết hạn | 50 đơn × 2 đêm tạo rải trong 60 giây, gateway giả lập timeout, hạn thanh toán 1 phút (mặc định của app là 15), 20 đơn đã trả tiền làm đối chứng. Trễ = `updated_at − expires_at` |
| 4. So sánh | Kịch bản 1 và 2 trên `nolock` |

## Giới hạn khi đọc số

- Thanh toán là mock trong tiến trình, độ trễ 0 ms. Lock được giữ trong lúc thanh toán, nên gateway thật sẽ làm thay đổi kết quả.
- k6, app, PostgreSQL, Redis và Kafka chạy chung một laptop. Đây không phải năng lực production.
- Chỉ đo 1 app instance; chưa kiểm chứng khi chạy nhiều instance.
- "500 đồng thời" là 500 request gửi cùng lúc (lệch tối đa 247 ms); Tomcat xử lý tối đa 200 cái một lúc.
- Ở kịch bản tải, chênh lệch `fix`/`nolock` nhỏ và phần lớn nằm trong dao động giữa các lượt, không đủ để kết luận lock làm nhanh hay chậm.
- JWT của user test được ký sẵn bằng secret riêng của stack test, nên không đo hiệu năng đăng nhập.
- Các lượt bị loại và lý do nằm ở [results/discarded](results/discarded/README.md).
