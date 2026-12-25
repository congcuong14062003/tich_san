# Triển khai TichSan

Mỗi môi trường dùng origin, instance hoặc database riêng, user database riêng, người gửi email, mật khẩu và khóa 2FA riêng. Dùng cấu hình staging và production độc lập với cấu hình development.

1. Dùng PostgreSQL 18 đã bật backup/PITR. Tạo database riêng, role migration có quyền DDL và role runtime chỉ có quyền kết nối, đọc/ghi schema ứng dụng. Cấp quyền theo mặc định cho bảng tương lai. Dùng TLS xác thực chứng chỉ và kết nối private network. Đặt `DATABASE_URL` cho runtime và `MIGRATION_DATABASE_URL` cho migration.
2. Tạo khóa bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Lưu trong secrets manager và bảo vệ bản sao dùng cho phục hồi. Khi xoay khóa, di chuyển ciphertext với cơ chế đọc cả hai khóa trước khi bỏ khóa cũ.
3. Cấu hình SMTP có TLS, người gửi đã xác minh, DKIM và SPF. Dùng `APP_ORIGIN` là origin HTTPS đúng với domain người dùng truy cập. Chỉ để Nginx truy cập API. Cài chứng chỉ gồm `fullchain.pem` và `privkey.pem` trong thư mục `TLS_DIR`.
4. Sau khi CI xanh, chạy `docker build -t tichsan:0.1.0 .` hoặc kích hoạt workflow **Build release image** để đưa image của commit chọn vào GitHub Container Registry. Cấu hình `TICHSAN_IMAGE` bằng tag bất biến hoặc digest. Chạy `docker compose --env-file /path/to/secrets.env -f compose.production.yaml up -d`. Migration phải hoàn thành trước khi API bắt đầu.
5. Kiểm tra `/api/v1/health/ready`, đăng ký và gửi thư SMTP trên staging, kiểm tra cookie Secure/HttpOnly và đăng xuất thiết bị. Bật giám sát readiness, lỗi SMTP, 5xx và tốc độ trả 429. Chuyển truy cập sau khi kiểm tra ở môi trường đúng origin.
6. Xác định thời hạn giữ dữ liệu, hoàn thành rà soát pháp lý và diễn tập restore trước khi mở production. Audit Phase 1 chỉ chứa loại sự kiện, thời gian và actor nếu còn tồn tại. Sau khi xóa tài khoản, bản sao lưu lưu theo vòng quay của nhà vận hành. Phải có quy trình xử lý xóa sau khôi phục backup trước khi dùng cho dữ liệu thực.
7. Khi mở thanh toán, cấu hình kênh payOS và webhook riêng cho từng môi trường, kiểm tra đối soát từ trạng thái nhà cung cấp, TOTP quản trị và quy trình xử lý hoàn tiền. [Cấu hình thanh toán](phase-4.md)

Đã bổ sung [staging Docker cục bộ](staging.md) với HTTPS, SMTP STARTTLS, role database riêng và k6 qua cổng HTTPS. Bản local dùng CA riêng được nạp trực tiếp trong bài kiểm tra, không thay đổi trust store của hệ điều hành.

Các công cụ và lệnh kiểm chứng được triển khai trong [Phase 7](phase-7.md). Workflow phát hành chạy lại bộ CI trước khi build và publish image.

Bộ [mở rộng đối chiếu Finora](finora-comparison.md) bổ sung migration tương thích dữ liệu cũ, cấu hình Nginx cho ảnh hóa đơn và worker định kỳ có receipt chống trùng. Deploy cần image mới, migrate và cập nhật/reload proxy; dữ liệu demo chỉ tạo bằng các lệnh staging có kiểm tra môi trường cục bộ.

## Bảo trì và khôi phục

Lập lịch xóa `rate_limits` và `email_tokens` hết hạn, xóa phiên quá hạn theo chính sách lưu giữ và xóa audit khi hết hạn. Mẫu SQL dưới đây chỉ dùng ngoài luồng request, với user bảo trì giới hạn quyền. Với nhiều bản ghi, xóa theo lô.

```sql
DELETE FROM rate_limits WHERE expires_at < now();
DELETE FROM email_tokens WHERE expires_at < now();
```

Tạo bản sao logic bằng `pg_dump --format=custom --no-owner --file=tichsan.dump` qua kết nối quản trị đã cấu hình bằng service file hoặc secrets manager. Khôi phục vào database rỗng tách biệt bằng `pg_restore --exit-on-error --no-owner --dbname=tichsan_restore tichsan.dump`. Sau đó kiểm tra user count, tenant isolation, đăng nhập, xuất dữ liệu và khóa giải mã TOTP. Không định tuyến người dùng sang bản khôi phục trước khi đối soát các yêu cầu xóa. Mục tiêu RPO/RTO cần chốt và đo tại môi trường triển khai.

Khi rollback ứng dụng, giữ migration tương thích ngược và phát hành lại image trước. Với migration đã phá hủy dữ liệu, dừng ghi, phục hồi theo PITR vào instance mới và đối soát thay đổi từ bản sao có thể phục hồi. `prisma migrate resolve` chỉ dùng để sửa trạng thái migration sau khi đã xác minh schema và lý do lỗi.
