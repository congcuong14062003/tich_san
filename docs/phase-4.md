# Phase 4 — Gói, quyền tính năng và thanh toán

## Phạm vi

- `/billing` đọc danh mục gói, quyền hiện hành, kỳ nối tiếp và đơn thanh toán từ PostgreSQL qua API. Free duy trì tối đa 3 ví, 1 danh mục và 2 mục tiêu đang hoạt động. Premium tháng và năm bỏ các giới hạn này và cho phép xuất báo cáo giao dịch CSV. Xuất dữ liệu cá nhân JSON tiếp tục dùng được ở gói Free.
- Giá khởi tạo là 49.000 ₫ cho 1 tháng và 399.000 ₫ cho 12 tháng. Quản trị viên có thể đổi giá và ẩn/mở bán các gói đã hỗ trợ. Đơn đã tạo giữ nguyên giá, tiền tệ và thời lượng đã chốt. Premium Gia đình có bản ghi giá dự kiến 599.000 ₫ nhưng chỉ mở bán khi có workspace gia đình.
- payOS là kênh VND trên web theo hình thức trả trước từng kỳ. Người dùng có thể mua kỳ nối tiếp trước khi hết hạn, hủy một link chưa thanh toán hoặc đối soát giao dịch trước đó từ lịch sử. Link trả về trình duyệt chỉ mở trang đối soát. Việc kích hoạt dựa trên trạng thái có chữ ký trả từ API payOS. [API payOS](https://payos.vn/docs/api/)
- `/admin/billing` hiển thị doanh thu theo tháng Việt Nam, số tài khoản và số người đang hưởng Premium, giá gói, đơn, và nhật ký. Trang quản trị yêu cầu quyền phía server và TOTP. `ADMIN` có quyền đọc và chỉnh gói. `SUPER_ADMIN` có thêm quyền ghi nhận khoản đã hoàn bên ngoài. Quyền này dùng cho xác nhận hoàn toàn phần theo mã giao dịch và thu hồi kỳ từ đơn đó. Việc chuyển tiền hoàn được thực hiện qua quy trình đối soát của đơn vị vận hành.

## Xác minh và vòng đời

1. Checkout tạo một đơn với khóa idempotency riêng theo tài khoản, giá được đóng băng từ catalog. Hai lần gửi cùng khóa và gói trả về cùng một đơn. TichSan ký yêu cầu tạo link và xác minh chữ ký phản hồi trước khi hiển thị.
2. Webhook đi qua đúng endpoint được cấu hình và được xác minh theo chữ ký HMAC-SHA256 của phần dữ liệu. TichSan dùng mã đơn để gọi payOS, đối chiếu ID link, giá trị đơn, số tiền đã nhận, phần còn thiếu và thời điểm thanh toán. Giao dịch cần được xác nhận `PAID`, đủ đúng tiền và có thời điểm nhận tiền hợp lệ. [Quy tắc chữ ký payOS](https://payos.vn/docs/tich-hop-webhook/kiem-tra-du-lieu-voi-signature/)
3. Hệ thống khóa bản ghi khi xác nhận. Khóa sự kiện chống nhân bản webhook. Mỗi đơn chỉ tạo một kỳ thuê bao. Các đơn đã thu được sắp theo thời điểm thanh toán. Mua trước hạn nối kỳ từ khi kỳ hiện tại kết thúc. Hệ thống dùng tháng lịch Việt Nam và lấy ngày cuối tháng khi ngày gốc không tồn tại trong tháng đến hạn.
4. Quyền hết hiệu lực ngay tại mốc kết thúc dựa trên thời gian của backend. Giới hạn Free chỉ áp lại khi tạo hoặc mở lại tài nguyên. Dữ liệu đã có giữ nguyên. Đối soát một đơn cũ dùng ngày thanh toán đã xác minh và không bắt đầu lại kỳ đã hết hạn.
5. Webhook và thao tác khôi phục dùng chung đường xác minh. Khôi phục cần đúng chủ đơn. Lỗi mạng, chữ ký sai, số tiền chưa khớp hoặc chưa xác minh đều không cấp quyền. Phần vượt tiền, thiếu tiền và hoàn tiền do vận hành đối chiếu trước khi ghi nhận. TichSan giữ sổ đơn tối thiểu sau khi xóa tài khoản, tách liên kết chủ đơn và xóa kỳ thuê bao. Chính sách lưu giữ hồ sơ kế toán cần được tổ chức vận hành xác định trước khi mở kênh thật.

## Cấu hình kênh thật

1. Tạo kênh thanh toán riêng dành cho TichSan. Đặt `PAYOS_CLIENT_ID`, `PAYOS_API_KEY` và `PAYOS_CHECKSUM_KEY` trong secrets manager, khác nhau giữa các môi trường. Khi chưa cấu hình kênh, catalog vẫn đọc được và checkout báo không khả dụng.
2. Cấu hình `APP_ORIGIN` đúng HTTPS. Đăng ký webhook chính xác `https://<domain>/api/v1/billing/webhooks/payos` trong cổng payOS. Endpoint chấp nhận mẫu đăng ký đã ký cho đơn bên ngoài hệ thống. Kiểm tra một thanh toán có ủy quyền ở môi trường đích trước khi mở bán. [Tài liệu webhook](https://payos.vn/docs/api/)
3. Cấp vai trò quản trị cho tài khoản đã kiểm tra qua quy trình vận hành cơ sở dữ liệu. Tài khoản phải bật TOTP trước khi truy cập. Quyền quản trị thanh toán chỉ đọc dữ liệu đơn và số tổng hợp, giữ nguyên quyền riêng tư của ví, danh mục và dữ liệu tài chính cá nhân.
4. Đối soát doanh thu theo tháng với sao kê của đơn vị nhận tiền. Đối chiếu cả đơn đã thu và hoàn trong tháng, gồm các đơn tài khoản đã xóa. Chi tiết đơn là bản ghi thanh toán trong ứng dụng. Hóa đơn điện tử, mã ưu đãi, dùng thử, tự động thu tiền và các kênh khác cần cấu hình hoặc triển khai riêng.

Kênh payOS trong Phase 4 dùng cho web. Các luồng mua và khôi phục trên App Store hoặc Google Play cần bộ xác minh riêng theo chính sách phân phối. [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Google Play Payments](https://support.google.com/googleplay/android-developer/answer/9858738)

## Kiểm thử

Sau khi chạy `pnpm db:generate` và `pnpm db:migrate`, chạy build, lint, typecheck, unit, tích hợp và Chrome. Bộ tích hợp dùng PostgreSQL thật và máy chủ HTTP payOS loopback chỉ bật ở `NODE_ENV=test`. Máy chủ thử nghiệm ký phản hồi và phát webhook theo hợp đồng để kiểm tra xác thực, idempotency, thanh toán thiếu/hoàn tất, hết hạn và khôi phục. Đây là kết quả kiểm thử cục bộ. Một lần đối soát với merchant thật vẫn cần kênh và thông tin do người vận hành cung cấp.

`pnpm test:billing-browser` dùng tài khoản seed Free và cấu hình Chrome như các phase trước, với payOS tắt. Để chạy thêm ca quản trị, provision tài khoản thử nghiệm `billing-admin@tichsan.test` có quyền sửa gói và đã bật 2FA. Đặt `TICHSAN_BROWSER_BILLING_ADMIN_PASSWORD` và `TICHSAN_BROWSER_BILLING_ADMIN_TOTP` cho riêng tiến trình test. Dùng cơ sở dữ liệu thử nghiệm biệt lập.

| Kiểm tra cục bộ | Kết quả |
|---|---|
| Build, lint, typecheck | Đạt |
| Unit | 14 bài đạt, gồm chữ ký, kiểm tra URL checkout, thời hạn kỳ và an toàn ô CSV |
| Tích hợp PostgreSQL | 8 bài đạt, gồm giới hạn Free, quyền Premium, webhook trùng đồng thời, thiếu tiền, thất bại, hết hạn, khôi phục đúng chủ đơn và ghi nhận hoàn tiền |
| Chrome | 5 bài đạt, gồm ba luồng hồi quy và hai luồng thanh toán/quản trị. Quản trị viên đăng nhập bằng 2FA, sửa giá, đọc lại catalog và kiểm tra nhật ký. |
| Migration | Đạt trên cơ sở dữ liệu đã chạy Phase 3 và trên cơ sở dữ liệu thử nghiệm mới |
