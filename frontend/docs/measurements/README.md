# Số đo

Máy đo: AMD Ryzen 5 3450U (8 luồng), 14 GB RAM, Windows 11, Node 26.13, Chromium 161 chạy ẩn. Backend, database và trình duyệt chạy **chung một máy**, nên chỉ so sánh trước và sau với nhau, không coi là số của môi trường thật.

## Tải trước trang kết quả kế tiếp

Thời gian từ lúc bấm "Next" (trang sau) tới khi kết quả mới hiện ra. 24 lần bấm cho mỗi ô (3 lượt x 8 trang, đổi thứ tự bản chạy trước sau mỗi lượt). Dữ liệu: 2.042 khách sạn, khoảng 1 triệu đêm phòng đã đặt.

| Tình huống | Không tải trước: p50 / p95 | Có tải trước: p50 / p95 |
|---|---|---|
| Fast 4G, đọc 1 giây rồi bấm | 237 / 257 ms | **31 / 40 ms** |
| Fast 4G, bấm liên tục | 239 / 249 ms | 197 / 214 ms |
| localhost, đọc 1 giây rồi bấm | 89 / 117 ms | **30 / 38 ms** |

- **Cái giá:** 30 request thay vì 27 cho mỗi 3 lượt, tức mỗi lượt duyệt tốn thêm một request cho trang cuối không ai xem. Người chỉ xem trang đầu thì tốn 2 request thay vì 1.
- **Bấm liên tục gần như không lợi:** trang kế chưa kịp về.
- **Giới hạn:** "Fast 4G" là giả lập của Chrome (trễ 165 ms, 8,1 Mbps), không phải mạng thật. Mỗi lượt dùng điều kiện tìm khác nhau để không trúng cache của lượt trước. Với 24 mẫu, p95 gần như là giá trị lớn nhất.
- Không tải trước khi người dùng bật chế độ tiết kiệm dữ liệu.

```bash
node docs/measurements/search-prefetch.mjs   # khoảng 4 phút, cần stack E2E
```

Số gốc: [results/search-prefetch.json](results/search-prefetch.json).

## Tách code theo trang

JavaScript (gzip mức 6) tải ở lần đầu vào trang:

| Trang | Không tách | Có tách |
|---|---|---|
| Đăng nhập | 143,3 KB | 114,0 KB |
| Trang chủ | 143,3 KB | 121,8 KB |
| Chi tiết khách sạn | 143,3 KB | 122,8 KB |
| Tìm phòng | 143,3 KB | 124,9 KB |

- Chỉ giảm 13–20%. Phần chung 112,4 KB là React, React Router và TanStack Query, không tách được.
- Phần lớn mức giảm đến từ lịch chọn ngày (20 KB), chỉ tải khi mở.
- Lợi ích sẽ rõ hơn khi có trang manager và admin (PR 4), vì khách không phải tải chúng.
- CI báo lỗi khi vượt giới hạn trong `bundle-limits.json` (số đo đầu tiên cộng khoảng 4%).

```bash
node docs/measurements/bundle.mjs            # bản không tách
npm run build && npm run bundle              # bản có tách
```
