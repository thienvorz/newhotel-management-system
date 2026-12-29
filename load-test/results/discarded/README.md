# Các lượt đo bị loại (giữ lại để minh bạch, không dùng trong SUMMARY)

- `warmup-20s/`: warm-up 20 giây, JVM chưa nóng. Xem `../warmup-calibration.json`: throughput chỉ ổn định sau khoảng 160 giây.
- `dirty-warmup/`: DB không được reset trước warm-up nên warm-up nhận 409 thay vì đặt phòng thành công;
  đồng thời Windows Update và trình duyệt đang chiếm CPU. Các con số đếm của kịch bản tranh chấp ở đây vẫn hợp lệ
  nhưng được đo lại cho đồng nhất.
