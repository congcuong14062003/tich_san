# Đăng nhập Google

TichSan hỗ trợ đăng nhập Google trên web cùng tài khoản email và mật khẩu. Dữ liệu ví, giao dịch, gói và quyền vẫn thuộc cùng một user ID.

## Cấu hình

Tạo OAuth client loại **Web application** trong Google Cloud Console. Cấu hình màn hình đồng ý, đối tượng sử dụng và người dùng thử nếu ứng dụng đang ở chế độ Testing.

Trong **Authorized JavaScript origins**, thêm origin đang dùng, chẳng hạn `http://localhost:3000`. Trong **Authorized redirect URIs**, thêm chính xác `http://localhost:3000/api/v1/auth/google/callback`.

Với staging local, dùng `https://localhost:8443` và `https://localhost:8443/api/v1/auth/google/callback` nếu Google Cloud chấp nhận URI này cho client của anh. Với tên miền thật, thay bằng origin HTTPS tương ứng. URI phải khớp hoàn toàn với `APP_ORIGIN`.

Đặt `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` ở môi trường API. Không đưa secret vào biến công khai của web hoặc mobile. Sau khi đổi khóa, khởi động lại API. Với Docker, tạo lại container để nhận biến môi trường mới.

File `.env` local đã nhận cấu hình Google và SMTP từ dự án study-en. SMTP được chuyển từ các biến SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD và SMTP_FROM sang SMTP_URL và MAIL_FROM. Staging local tiếp tục dùng Mailpit cho email thử nghiệm. Script staging đọc hai biến Google từ `.env`.

## Cách liên kết

- Email Gmail hoặc Google Workspace đã xác minh được liên kết với tài khoản TichSan cùng email. Tài khoản đã bật 2FA vẫn phải nhập mã xác thực.
- Với email bên thứ ba mà Google không xác nhận quyền quản lý hiện tại, người dùng có tài khoản sẵn phải xác nhận mật khẩu TichSan trước khi liên kết. Tài khoản mới cần xác minh email qua TichSan.
- Tài khoản chỉ tạo bằng Google có thể đặt mật khẩu qua chức năng Quên mật khẩu. Sau đó có thể dùng các chức năng bảo mật yêu cầu mật khẩu.
- Danh tính Google được lưu theo mã subject ổn định. Không tạo ví hoặc tài khoản thứ hai khi đăng nhập lại.

## Kiểm thử

Chạy migration Prisma trước khi khởi động phiên bản API mới. Bộ kiểm thử `apps/api/test/google.test.cjs` cần database PostgreSQL kiểm thử riêng đã chạy migration và API đã build.

Các bài kiểm thử mô phỏng phản hồi Google và kiểm tra chữ ký, state, PKCE, nonce, liên kết tài khoản và 2FA. Đăng nhập thực tế cần OAuth client hợp lệ cùng redirect URI đã đăng ký trên Google Cloud.

Tính năng này hiện dành cho web. Ứng dụng Expo tiếp tục dùng luồng đăng nhập email và mật khẩu.
