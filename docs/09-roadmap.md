# Lộ trình và cổng nghiệm thu

| Phase | Phạm vi | Điều kiện kiểm thử |
|---|---|---|
| 1 | Kiến trúc, ứng dụng nền, tài khoản, phân quyền | Đăng ký, xác minh, đăng nhập, đổi/khôi phục mật khẩu, 2FA, phiên, xuất, xóa và cách ly hai workspace |
| 2 | Ví, thu chi, tài sản, nợ, dashboard | Bút toán cân bằng, chuyển nội bộ, giao dịch đồng thời, tài sản ròng và tránh trùng tài sản |
| 3 | Danh mục, tích sản, mục tiêu, calculation engine | Giá vốn bình quân/FIFO, XIRR/TWR, tích sản, lãi kép và tiền tệ |
| 4 | Entitlement, Premium, payment, admin | Giới hạn Free, webhook trùng, thanh toán xác minh, hết hạn, khôi phục giao dịch, doanh thu |
| 5 | Expo, biometric, push, offline | Android/iOS, đồng bộ web/mobile, retry và xung đột |
| 6 | FIRE, AI, gia đình, báo cáo | Quyền chia sẻ, quota, sai số mô phỏng, xuất báo cáo |
| 7 | Audit, backup/restore, load và vận hành | Khôi phục có kiểm chứng, kiểm thử tải và rà soát trước khi phát hành |

Sau mỗi phase chạy build, lint, typecheck và test, cập nhật kết quả và phụ thuộc. Bối cảnh của các hệ thống cung cấp bên ngoài phải được xác định trước khi thử nghiệm thực tế. Tích hợp đăng nhập bên thứ ba cần ứng dụng OAuth được đăng ký và callback thực.
