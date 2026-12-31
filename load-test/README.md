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

## Bug phát hiện

1. **`main` không đặt được phòng.** `book()` gọi `reserveInventory()` và `settlePayment()` trong cùng class, bỏ qua proxy của Spring nên `@Transactional` không có tác dụng. Truy vấn `FOR UPDATE` ném `Query requires transaction be in progress`. Đã sửa trên nhánh `fix/booking-transaction` bằng `TransactionTemplate`. Test JUnit lúc đó không bắt được vì chỉ yêu cầu số thành công ≤ 1; sau khi đo đã sửa thành đúng 1.
2. **Vi phạm unique constraint trả 500 thay vì 409.** Chỉ thấy khi tắt Redis lock. Chưa sửa.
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
