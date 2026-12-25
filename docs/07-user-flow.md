# Luồng người dùng

1. Khách đăng ký. Hệ thống tạo user, profile, cài đặt và workspace cá nhân trong một transaction. Người dùng mở link email và chủ động xác nhận.
2. Người dùng đăng nhập. Nếu đã bật TOTP, nhập mã từ ứng dụng xác thực hoặc mã khôi phục. Hệ thống tạo phiên và đưa người dùng đến workspace.
3. Từ trang tài khoản, người dùng thay đổi hồ sơ, bật 2FA, tải dữ liệu, thu hồi một phiên hoặc đổi mật khẩu. Thay đổi thông tin xác thực có hiệu lực với các phiên từ thiết bị khác.
4. Người dùng yêu cầu đặt lại mật khẩu. Link một lần cấp thông qua SMTP. Sau khi đổi, các phiên cũ bị thu hồi và 2FA vẫn có hiệu lực.
5. Người dùng tải dữ liệu trước khi xóa nếu cần. Form yêu cầu xác thực lại. Phase 1 xóa trực tiếp dữ liệu tài khoản và workspace cá nhân khỏi dữ liệu hoạt động.
6. Phase 2 ghi nhận giao dịch qua workspace đã xác thực. Phase 4 chỉ nâng quyền sau khi xác minh trạng thái thanh toán. Phase 5 đồng bộ outbox offline theo idempotency key. Phase 6 mỗi chia sẻ gia đình cần cấp quyền chủ động.
