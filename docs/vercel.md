# Triển khai Tích Sản trên Vercel

Xem [hướng dẫn production từng bước](vercel-production.md) để tạo Neon PostgreSQL, phân quyền database, điền biến môi trường và chọn lịch thông báo đẩy.

Một project tại thư mục gốc repo triển khai đồng thời hai Services.
`/api/*` tới NestJS tại `apps/api`, các đường dẫn còn lại tới Next.js tại `apps/web`.
Cả hai dùng chung domain và commit.

## Thiết lập lần đầu

1. Import repo `congcuong14062003/tich_san` và giữ Root Directory là `./`.
2. Dùng cấu hình Services từ `vercel.json`. Gỡ override Container, Build Command và Output Directory cũ nếu đã cấu hình trong Dashboard. Không chọn riêng `apps/web` làm Root Directory.
3. Chọn Node.js 24 và bật quyền truy cập System Environment Variables.
4. Thêm các biến trong `.env.vercel.example` vào Environment Variables. Điền giá trị thật trong Dashboard.
5. Cấu hình Git Production Branch là `main`, kết nối đúng repo. Push hoặc merge vào main sẽ tạo deployment cho cả hai service. Build thất bại không thay thế bản production đang hoạt động.
6. Đăng ký callback Google bằng `APP_ORIGIN + /api/v1/auth/google/callback`. URL webhook payOS dùng `APP_ORIGIN + /api/v1/billing/webhooks/payos`.
7. Deploy rồi kiểm tra `/auth/login`, `/api/v1/health/ready`, đăng nhập, đọc/ghi dữ liệu và Google OAuth.

## Database và mail

Dùng PostgreSQL production có địa chỉ truy cập được từ Vercel. Database local/staging vẫn riêng.
`DATABASE_URL` là kết nối runtime, có thể dùng connection pooler của nhà cung cấp.
`MIGRATION_DATABASE_URL` là kết nối migration có quyền DDL, ưu tiên direct connection.
Build API chạy Prisma generate và chỉ chạy migrate deploy khi `VERCEL_ENV=production`.
Preview không tự migrate. Nếu bật Preview, cấu hình database preview riêng và migrate database đó trước.
Không seed hoặc reset database production trong build.
Production yêu cầu SMTP thật và MAIL_FROM. Mailpit local không truy cập được từ Vercel.

`AUTH_ENCRYPTION_KEY` cần 32 byte hex (64 ký tự), giữ ổn định giữa các deployment.
`CRON_SECRET` là secret riêng tối thiểu 32 ký tự.
Tạo từng giá trị bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
Không thêm key vào Git. Nếu chuyển database cũ, cần giữ encryption key tương ứng với dữ liệu đã mã hóa.

## Tác vụ định kỳ

Vercel không dùng setInterval của backend. Cron gọi GET `/api/v1/cron/personal-finance` với Authorization Bearer từ CRON_SECRET.
Cấu hình mặc định chạy mỗi ngày lúc 00 giờ UTC (07 giờ Việt Nam), phù hợp giới hạn cron hằng ngày của Hobby. Giờ thực tế có thể lệch trong cửa sổ của nhà cung cấp.
Mỗi lượt xử lý tối đa 200 lịch đến hạn. Nếu hệ thống vượt mức này cần tăng tần suất hoặc chuyển sang hàng đợi.
Nếu gói Vercel cho phép chạy mỗi phút, đổi schedule thành `* * * * *`.
Cron push mới ở GET /api/v1/cron/push-deliveries dùng cùng CRON_SECRET, chờ xử lý tối đa 20 job/lượt. Mặc định chạy hằng ngày lúc 00 giờ 30 UTC để tương thích Hobby. Đổi sang mỗi phút trên gói hỗ trợ nếu cần thông báo đều trong ngày. Bộ hẹn giờ push trong tiến trình được tắt trên Vercel.
Email được chờ đến khi SMTP xử lý xong hoặc timeout trước khi trả response. SMTP lỗi được ghi log và người dùng có thể gửi lại email.
Không gọi endpoint này từ trình duyệt và không đưa CRON_SECRET vào biến NEXT_PUBLIC.

## Web, API và mobile

Push main cập nhật web và backend API. Ứng dụng mobile đã cài sẽ sử dụng API mới nếu base URL trỏ tới domain production.
Thay đổi mã mobile cần build/phát hành bản mobile riêng. Không có OTA update mobile được cấu hình bởi thay đổi này.
Docker Compose và các lệnh local/staging tiếp tục hoạt động như trước.

## Tài liệu

- https://vercel.com/docs/services/config-reference
- https://vercel.com/docs/services/routing
- https://vercel.com/docs/frameworks/backend/nestjs
- https://vercel.com/docs/schedules/cron-jobs/quickstart
