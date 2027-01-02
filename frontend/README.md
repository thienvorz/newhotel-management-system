# Frontend

Giao diện đặt phòng khách sạn: React 19, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS.

- [docs/PLAN.md](docs/PLAN.md): kế hoạch và tiến độ
- [docs/decisions.md](docs/decisions.md): các quyết định kỹ thuật
- [docs/measurements/](docs/measurements/README.md): số đo và cách đo

## Chạy

Cần Node 22.12 trở lên và backend ở cổng 8080.

```bash
npm ci
npm run dev          # http://localhost:5174, /api được chuyển tới 127.0.0.1:8080
```

Backend ở nơi khác: đặt biến `API_URL`. Bản production là image Docker của folder này (nginx, chuyển `/api` tới `app:8080`).

Tạo một flash sale để thử (backend cần `DEMO_ACCOUNTS=true`; lệnh này ghi vào database của backend đó):

```bash
npm run sale -- http://127.0.0.1:8080        # mở sau 1 phút
npm run sale -- http://127.0.0.1:8080 1 6    # thêm 6 khách khác cùng xếp hàng
```

## Kiểm tra

```bash
npm run lint
npm run build        # gồm cả kiểm tra type
npm run bundle       # giới hạn JavaScript mỗi trang, xem bundle-limits.json
npm test             # cần: npx playwright install chromium
```

E2E chạy với backend thật, trong stack riêng ở cổng 15173 và 18082:

```bash
docker compose -f e2e/docker-compose.yml up -d --build --wait
npm run seed -- http://127.0.0.1:18082
npm run e2e
docker compose -f e2e/docker-compose.yml down
```

Chạy trên một stack khác thì phải đặt **cả hai** biến `E2E_URL` và `COMPOSE_PROJECT_NAME`: vài test ghi thẳng vào Postgres của project đó.

Khi API của backend đổi: `npm run api`, hoặc `npm run api -- http://127.0.0.1:18082`.

## Cấu trúc

```
src/
├── api/        # client có type, làm mới phiên khi 401, lỗi
├── app/        # router, khung trang, phân quyền
├── session/    # đăng nhập, token, đồng bộ nhiều tab, đổi mật khẩu
├── account/    # hồ sơ: ảnh, tên, số điện thoại, mật khẩu
├── search/     # tìm phòng
├── hotel/      # chi tiết khách sạn
├── reviews/    # đánh giá: điểm, danh sách, chọn sao
├── booking/    # xác nhận và gửi đơn, dùng điểm, chống đơn trùng
├── points/     # điểm của tôi: số dư, hạng, lịch sử
├── flash/      # flash sale: hàng đợi, tới lượt, mua
├── trips/      # đơn của tôi, chờ thanh toán, huỷ, viết đánh giá
├── manage/     # manager: khách sạn, phòng, đơn, check-in, check-out, lịch phòng, flash sale, trả lời đánh giá
├── admin/      # số liệu, tra cứu và điều chỉnh điểm của khách
├── lib/        # ngày, tiền, nhãn, khoá giữa các tab
└── ui/         # thành phần dùng chung
```
