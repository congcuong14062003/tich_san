# Kiến trúc hệ thống

```mermaid
flowchart LR
  B[Trình duyệt] --> N[Nginx cùng origin]
  N --> W[Next.js]
  N --> A[NestJS REST /api/v1]
  M[Expo từ Phase 5] --> A
  A --> P[(PostgreSQL)]
  A --> S[SMTP]
  A -. phase sau .-> Q[Redis và BullMQ]
  A -. phase sau .-> O[S3]
```

Modular monolith tổ chức theo identity, workspace, ledger, investments, planning, billing, notifications và operations. Mỗi module giữ quy tắc nghiệp vụ của mình. Các thao tác xuyên module dùng transaction hoặc outbox khi cần gửi sự kiện. Phase 1 triển khai identity và workspace, với PostgreSQL dùng cho cả session và bộ đếm rate limit phân tán. SMTP nằm sau port gửi thư. Redis và hàng đợi được đưa vào khi có job nền đầu tiên.

Web gọi cùng origin. API kiểm tra origin trên các request ghi dữ liệu. Cookie access và refresh dạng opaque, HttpOnly, SameSite=Lax và Secure trên HTTPS. Session chính thức lưu trong PostgreSQL, token chỉ lưu digest. Access hết hạn sau 15 phút, refresh quay vòng trong giới hạn 30 ngày của phiên. Thu hồi phiên có hiệu lực cả với access token hiện tại. Đăng nhập native cần hợp đồng riêng dùng SecureStore và bearer, sẽ được cung cấp trong Phase 5.

Phân quyền quản trị hệ thống và phân quyền workspace tách biệt. Kiểm tra tenant truy vấn theo cả ID đối tượng và membership của user. Mỗi bản ghi tài chính cần mang workspace_id, với FK tổng hợp cho tham chiếu nội bộ workspace. Khi bật công việc nền, payload gồm workspace ID và job phải áp dụng lại phạm vi.

Phase 4 thêm billing, entitlement và quản trị thanh toán. payOS được truy cập qua giao diện provider, tách khỏi quyền tạo tài nguyên và sổ tài chính cá nhân. Thời hạn cấp quyền và sự kiện thanh toán được ghi cùng giao dịch PostgreSQL khi server đối soát thành công. [Thiết kế quyền và đối soát](phase-4.md)
