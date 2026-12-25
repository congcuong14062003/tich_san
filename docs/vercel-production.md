# Tạo database và cấu hình production Tích Sản

Web Next.js và API NestJS dùng chung một project và domain Vercel. Hướng dẫn này chọn Neon PostgreSQL cho database production.

## 1. Tạo database trên Neon

1. Mở [Neon Console](https://console.neon.tech), đăng nhập và tạo project tichsan-production.
2. Chọn vùng gần vùng chạy API Vercel. Chọn PostgreSQL 18 nếu tài khoản và vùng hỗ trợ. Có thể giữ tên database mặc định neondb.
3. Chọn branch dùng cho production, không dùng branch này cho Preview hoặc staging.
4. Mở Connect, chọn database và role chủ sở hữu. Tắt Connection pooling, sao chép URL direct làm MIGRATION_DATABASE_URL. Giữ nguyên tham số TLS của Neon.
5. Mở SQL Editor bằng đúng role chủ sở hữu ở bước trên và tạo role runtime. Thay mật khẩu mẫu trước khi chạy.

```sql
CREATE ROLE tichsan_runtime LOGIN PASSWORD 'THAY_BANG_MAT_KHAU_NGAU_NHIEN';
GRANT USAGE ON SCHEMA public TO tichsan_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO tichsan_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO tichsan_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tichsan_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO tichsan_runtime;
```

ALTER DEFAULT PRIVILEGES chỉ áp dụng cho bảng do role đang chạy câu lệnh tạo. Vì vậy role này phải trùng role trong MIGRATION_DATABASE_URL.

6. Mở Connect lần nữa, chọn role tichsan_runtime, bật Connection pooling và sao chép URL làm DATABASE_URL. Host pooled thường có hậu tố -pooler. Thêm connection_limit=5 và pool_timeout=20, giữ nguyên các tham số SSL hiện có.
7. Sau deployment đầu tiên đã tạo bảng, dùng role chủ sở hữu chạy lệnh dưới để hạn chế thay đổi nhật ký.

```sql
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM tichsan_runtime;
```

Ví dụ dưới đây dùng tên role chủ sở hữu neondb_owner. Thay bằng role thực tế của anh.

```dotenv
DATABASE_URL=postgresql://tichsan_runtime:PASSWORD@ep-example-pooler.region.aws.neon.tech/neondb?sslmode=require&connection_limit=5&pool_timeout=20
MIGRATION_DATABASE_URL=postgresql://neondb_owner:PASSWORD@ep-example.region.aws.neon.tech/neondb?sslmode=require
```

Nếu tự ghép URL, encode phần mật khẩu có ký tự đặc biệt. Không encode cả URL. Database được tạo mới cho production, không trỏ vào localhost. Tham khảo [Neon với Prisma](https://neon.com/docs/guides/prisma).

## 2. Thiết lập project Vercel

1. Import repo congcuong14062003/tich_san và giữ Root Directory là ./.
2. Dùng hai Services từ vercel.json. Gỡ override Container, Build Command và Output Directory cũ nếu có. Không chọn riêng apps/web làm Root Directory.
3. Chọn Node.js 24, bật System Environment Variables, kết nối đúng repo và đặt Production Branch là main.
4. Trong Settings → Environment Variables, thêm các giá trị ở bảng bên dưới vào môi trường Production.
5. Deploy commit chứa các thay đổi. Những lần push hoặc merge vào main tiếp theo sẽ build web và API chung một deployment.

Nếu chưa có tên miền riêng, dùng domain production cố định được project cấp, ví dụ https://tich-san-example.vercel.app. Có thể tạo project trước để lấy domain, hoàn thiện APP_ORIGIN rồi Redeploy. APP_ORIGIN phải khớp origin người dùng mở.

## 3. Điền biến môi trường

File .env.vercel.example chứa tên biến và giá trị mẫu. Các secret chỉ điền trực tiếp trong Vercel.

| Biến | Giá trị |
| --- | --- |
| NODE_ENV | production |
| APP_ORIGIN | Origin HTTPS production, không có đường dẫn, ví dụ https://tichsan.example.com |
| DATABASE_URL | URL Neon pooled của role tichsan_runtime |
| MIGRATION_DATABASE_URL | URL Neon direct của role chủ sở hữu có quyền migration |
| AUTH_ENCRYPTION_KEY | 64 ký tự hex ngẫu nhiên, giữ ổn định qua các deployment |
| SMTP_URL | SMTP thật, ví dụ smtps://USER:PASSWORD@smtp.example.com:465 |
| MAIL_FROM | Địa chỉ gửi hợp lệ với SMTP, ví dụ TichSan <account@example.com> |
| CRON_SECRET | Secret ngẫu nhiên riêng, ít nhất 32 ký tự |
| GOOGLE_CLIENT_ID | Google OAuth Web client ID nếu dùng đăng nhập Google |
| GOOGLE_CLIENT_SECRET | Secret tương ứng của Google OAuth |
| EXPO_PUSH_ENABLED | false lúc chưa cấu hình push, true khi đã hoàn tất Expo và lịch cron |
| EXPO_PUSH_ACCESS_TOKEN | Expo access token khi project Expo bật bảo vệ truy cập push |
| PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY | Điền đủ cả ba khi bật thanh toán payOS |
| AI_API_KEY, AI_MODEL | Điền khi dùng trợ lý AI |
| OPS_METRICS_TOKEN | Tùy chọn, secret riêng cho endpoint metrics |

Tạo mỗi secret bằng một lần chạy lệnh sau trên máy của anh, sau đó lưu trực tiếp vào Vercel.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

AUTH_ENCRYPTION_KEY và CRON_SECRET dùng hai giá trị riêng. Nếu chuyển database có dữ liệu mã hóa sẵn, phải giữ AUTH_ENCRYPTION_KEY tương ứng để đọc được dữ liệu như khóa TOTP.

Có thể dùng SMTP từ .env local nếu nhà cung cấp cho phép gửi từ Vercel. Với Gmail, dùng mật khẩu ứng dụng phù hợp tài khoản và MAIL_FROM hợp lệ. Port 465 dùng smtps, port 587 dùng smtp với STARTTLS. Encode phần username/password khi ghép URL. Không dùng Mailpit hoặc localhost trên Vercel.

Không thêm NEXT_PUBLIC_ trước các secret. Để PORT, BIND_HOST, TRUST_PROXY và API_PROXY_TARGET trống trên Vercel. VERCEL và VERCEL_ENV do nền tảng cung cấp.

Preview cần database và secret riêng. Không chọn All Environments cho DATABASE_URL production. Build Preview không tự migrate, cần chuẩn bị schema trên database Preview trước.

## 4. Google, thanh toán và mobile

Google Cloud → OAuth client Web application → Authorized JavaScript origins thêm APP_ORIGIN. Authorized redirect URIs thêm origin cùng đường dẫn /api/v1/auth/google/callback.

Ví dụ callback Google là https://tichsan.example.com/api/v1/auth/google/callback.

Nếu bật payOS, đăng ký webhook https://tichsan.example.com/api/v1/billing/webhooks/payos.

Mobile dùng EXPO_PUBLIC_API_URL bằng cùng origin production, ví dụ https://tichsan.example.com, không nối thêm /api/v1. EXPO_PUBLIC_EAS_PROJECT_ID là project ID thật trên Expo. Hai biến này thuộc cấu hình build mobile, không thay thế biến backend trên Vercel.

Cần cấu hình FCM cho Android và APNs cho iOS tại Expo trước khi bật push. Push main cập nhật web và API. Thay đổi mã hoặc giao diện mobile cần build/phát hành riêng. Cấu hình hiện tại chưa có OTA mobile.

## 5. Email và lịch thông báo đẩy

Email xác minh và đặt lại mật khẩu được chờ trong request đến khi SMTP trả kết quả hoặc hết thời gian chờ. Khi SMTP lỗi, máy chủ ghi cảnh báo chung, người dùng có thể gửi lại email. Chưa có hàng đợi tự gửi lại email.

Trên Vercel, scheduler tài chính và push không chạy bằng setInterval. Cron gọi endpoint có Authorization Bearer CRON_SECRET và chờ công việc hoàn tất.

| Endpoint | Công việc mỗi lượt | Lịch mặc định |
| --- | --- | --- |
| /api/v1/cron/personal-finance | Tối đa 200 lịch tài chính đến hạn | 00 giờ UTC hằng ngày |
| /api/v1/cron/push-deliveries | Tối đa 20 job push hoặc kiểm tra receipt | 00 giờ 30 UTC hằng ngày |

Lịch mặc định tương thích cron hằng ngày của Hobby, tương ứng khoảng 07 giờ và 07 giờ 30 Việt Nam. Vercel có thể chạy trong cửa sổ thời gian của gói. Thông báo, gửi lại và receipt sẽ chờ lượt cron kế tiếp.

**Để thông báo đồng bộ được gửi đều trong ngày, dùng gói hỗ trợ cron mỗi phút và đổi schedule của push-deliveries thành `* * * * *`.** Hoặc dùng dịch vụ lập lịch bên ngoài gọi cùng endpoint qua HTTPS mỗi phút với header Authorization Bearer CRON_SECRET. Không đưa secret vào query string hoặc client. Commit/push sau khi đổi lịch để redeploy.

Hàng đợi push nằm trong PostgreSQL. Worker dùng SKIP LOCKED lấy job, giữ lease hai phút. Job lỗi tạm thời chờ gửi lại. Job có ticket được kiểm tra receipt sau ít nhất 15 phút. Worker bị dừng thì cron sau có thể lấy lại job hết lease.

Push vẫn có thể được giao lặp nếu nhà cung cấp nhận thành công nhưng response bị mất. Mobile tiếp tục dùng API và cơ chế sync chống trùng để lấy dữ liệu. Không dùng push làm nguồn số dư.

EXPO_PUSH_ENABLED=false khiến cron push không lấy job. Xem lịch sử chạy trong Vercel Cron Jobs và Function Logs. Một cron lỗi không được bảo đảm tự chạy lại ngay, job chưa hoàn tất vẫn chờ lượt kế tiếp.

## 6. Migration và kiểm tra sau deploy

Build API chạy Prisma generate rồi migrate deploy khi VERCEL_ENV=production, dùng MIGRATION_DATABASE_URL. Không seed hoặc reset database trong build.

Migration thay đổi database trước khi deployment được đưa lên production. Nếu build web hoặc bước sau thất bại, database vẫn có thể đã thay đổi. Migration mới cần tương thích với API đang phục vụ và cần có backup phù hợp.

1. Mở /api/v1/health/ready và xác nhận HTTP 200.
2. Đăng ký bằng email thử của anh, nhận thư, xác minh rồi đăng nhập. Thử Quên mật khẩu.
3. Tạo ví và giao dịch thử, tải lại trang để xác nhận dữ liệu đã lưu.
4. Thử Google sau khi thêm callback đúng domain.
5. Mở /api/v1/cron/push-deliveries trực tiếp phải nhận HTTP 401. Kiểm tra lượt gọi hợp lệ qua Vercel Cron Jobs.
6. Khi đã cấu hình Expo, dùng hai thiết bị thử đồng bộ và xem job, ticket, receipt.

## Nguồn tham khảo

- [Vercel Services](https://vercel.com/docs/services)
- [Giới hạn Cron Jobs](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
- [Quản lý Cron Jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)
- [Neon với Prisma](https://neon.com/docs/guides/prisma)
- [Neon với Vercel](https://neon.com/docs/guides/vercel)
