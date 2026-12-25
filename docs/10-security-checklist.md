# Kiểm soát bảo mật và cổng phát hành

| Kiểm soát | Bằng chứng cần có |
|---|---|
| Băm mật khẩu và token | Mật khẩu Argon2id với salt ngẫu nhiên, giới hạn đầu vào. Token có entropy cao, lưu digest. TOTP lưu bằng AES-GCM. |
| Phiên và CSRF | Test cookie, origin, refresh rotation và revoke. TOTP và mã khôi phục chỉ dùng một lần. |
| RBAC và tenant | Test hai người dùng có ID hợp lệ, membership và thao tác thu hồi phiên. Vai trò vận hành riêng với quyền truy cập tài chính. |
| Rate limit | Kiểm thử giới hạn đồng thời nhiều instance, cấu hình proxy tin cậy và chính sách lưu bộ đếm. |
| Dữ liệu cá nhân | Xác định chủ thể xử lý, lịch lưu giữ, bảo mật bản sao lưu và luồng xóa sau khôi phục. Rà soát yêu cầu theo [Luật 91/2025/QH15](https://congbao.chinhphu.vn/van-ban/luat-so-91-2025-qh15-45578.htm). |
| Phát hành thương mại | Rà soát phạm vi theo [Luật 122/2025/QH15](https://congbao.chinhphu.vn/van-ban/luat-so-122-2025-qh15-468683/61714.htm) và văn bản áp dụng. Xác minh chính sách cửa hàng và điều kiện nhà cung cấp khi triển khai mobile billing. |
| Vận hành | Phase 7 có role runtime bị chặn sửa/xóa audit, log giới hạn trường, lỗi 500 được che, metrics có token riêng, backup snapshot và restore kiểm chứng 40 bảng. TLS, kho backup mã hóa ngoài máy, cảnh báo và xoay khóa phải cấu hình tại hạ tầng đích. |
| Cổng staging | Chạy lại kiểm thử webhook signature/replay, quyền chia sẻ, tối thiểu hóa ngữ cảnh AI, tải và restore với cấu hình dịch vụ thật. Rà soát upload khi bổ sung luồng tệp. |

Nguồn triển khai nền tảng: [NestJS Deployment](https://docs.nestjs.com/deployment), [Prisma và NestJS](https://www.prisma.io/docs/guides/frameworks/nestjs).
