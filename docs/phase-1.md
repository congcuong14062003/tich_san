# Nghiệm thu Phase 1

## Đã triển khai và chạy kiểm thử

- Đăng ký bằng email, xác minh qua SMTP, đặt lại và đổi mật khẩu. Mật khẩu dùng Argon2id và liên kết email dùng một lần.
- Đăng nhập với phiên cookie, refresh rotation, thu hồi phiên theo thiết bị, TOTP và mã khôi phục dùng một lần.
- Workspace cá nhân được tạo cùng tài khoản trong một transaction. API lọc theo membership và trả 404 cho ID thuộc tài khoản khác.
- Cài đặt hồ sơ, lưu ngôn ngữ và tiền tệ ưu tiên, xuất JSON và xóa dữ liệu tài khoản trong phạm vi Phase 1. Giao diện đang dùng tiếng Việt.
- Landing, màn hình tài khoản responsive, giao diện sáng/tối, PWA manifest và trang ngoại tuyến. Đồng bộ dữ liệu ngoại tuyến thuộc Phase 5.
- Prisma schema, migration, seed development, Swagger/OpenAPI, cấu hình Compose và Nginx, workflow CI và tạo image phát hành.

| Kiểm tra cục bộ | Kết quả |
|---|---|
| `pnpm build`, `pnpm lint`, `pnpm typecheck` | Đạt |
| `pnpm test` | 4 bài unit đạt |
| `pnpm test:integration` | 5 bài đạt trên PostgreSQL 18.6 và SMTP cục bộ |
| `pnpm test:browser` | 1 bài Chrome đạt gồm đăng nhập, lưu hồ sơ, tải dữ liệu, giao diện tối, đăng xuất và điều hướng trên màn hình 390 px |
| `pg_dump` và `pg_restore` | Khôi phục sang database riêng, đối chiếu hồ sơ, membership và workspace seed |
| YAML triển khai và CI | Phân tích cú pháp cục bộ thành công |

## Hạng mục còn mở

- Google và Apple có hợp đồng adapter. Còn triển khai adapter, cấu hình ứng dụng OAuth, client và callback, sau đó kiểm thử với tài khoản nhà cung cấp.
- Các vai trò vận hành mới có dữ liệu nền. API admin, quyền thực thi theo permission và entitlement thuộc các phase có chức năng tương ứng.
- Cần xác minh SMTP, Compose/Nginx/TLS và pipeline trên môi trường đích. Máy kiểm thử cục bộ có PostgreSQL và Chrome, chưa có Docker CLI. Chưa phát hành image hoặc triển khai môi trường thương mại.
- Phase 2–7 gồm sổ giao dịch, ví, tài sản, nợ, dashboard, đầu tư, tích sản, Premium, mobile, AI, tài chính gia đình và audit vận hành. Xem [roadmap](09-roadmap.md).
