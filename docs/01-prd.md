# Yêu cầu sản phẩm

TichSan giúp cá nhân và gia đình quản lý tiền, theo dõi tăng trưởng tài sản và lên kế hoạch dài hạn. Thị trường đầu tiên là Việt Nam. Ngôn ngữ mặc định là tiếng Việt, tiền hiển thị mặc định VND và múi giờ mặc định Asia/Ho_Chi_Minh.

| Người dùng | Nhu cầu |
|---|---|
| Cá nhân | Thu chi, tài sản, nợ, danh mục, tích sản, mục tiêu và công cụ tính |
| Thành viên gia đình | Quản lý phần được chia sẻ trong workspace chung |
| Người dùng Premium | FIRE, DCA, báo cáo nâng cao, cảnh báo và AI theo hạn mức |
| Nhân viên vận hành | Hỗ trợ, quản lý gói, doanh thu và audit trong phạm vi được cấp |

Phase 1 hoàn thành khi người dùng đăng ký và xác minh email, đăng nhập, cập nhật cài đặt, quản lý phiên, xuất dữ liệu, yêu cầu xóa và truy cập workspace cá nhân. Một tài khoản độc lập phải nhận 404 khi yêu cầu workspace của người khác. Kiểm thử dùng PostgreSQL và HTTP thực. TOTP dùng ứng dụng xác thực và mã khôi phục dùng một lần.

Quyền dùng tính năng trả phí được kiểm tra phía máy chủ theo entitlement có thời hạn. Gói Free có tối đa 3 ví, 1 danh mục và 2 mục tiêu. Các mức giá 49.000 ₫/tháng, 399.000 ₫/năm và 599.000 ₫/năm là giả định sản phẩm cho Phase 4. Người dùng giữ quyền xem và xuất dữ liệu cá nhân khi hết hạn.

Nghiệm thu sản phẩm đầy đủ bao gồm sổ cái cân bằng, tài sản không trùng, kế hoạch tích sản, đồng bộ web/mobile, giới hạn Free, kích hoạt và hết hạn Premium, quản trị doanh thu, phục hồi từ backup, API có tài liệu và kiểm thử. Dữ liệu giá phải có nguồn và thời điểm cập nhật. Dự phóng ghi rõ các giả định. AI chỉ dùng dữ liệu được cấp quyền và lấy kết quả từ bộ máy tính toán.
