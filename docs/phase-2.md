# Phase 2 — Ví, giao dịch, tài sản, khoản nợ và dashboard

## Phạm vi

| Trang | Luồng |
|---|---|
| `/wallets` | Tạo ví, ghi số dư đầu kỳ, xem số dư, đổi tên, lưu trữ và mở lại. Tối đa ba ví đang hoạt động trong workspace cá nhân. |
| `/transactions` | Ghi thu, chi, chuyển tiền, danh mục tự nhập, ghi chú, lọc theo ví, loại, ngày và tìm kiếm. Sửa hoặc hủy ghi bút toán đảo. Lịch sử dùng cursor. |
| `/assets` | Ghi tài sản, tổng giá vốn, định giá thủ công theo ngày, lịch sử định giá và lãi/lỗ tuyệt đối. Có thể ghi rằng giá trị đã nằm trong một ví. |
| `/debts` | Ghi dư nợ gốc, lãi suất và ngày đến hạn. Thanh toán ghi tiền gốc và lãi từ một ví. Xem lịch sử hoặc hủy khoản đã ghi. Theo dõi thẻ tín dụng trong trang ví. |
| `/dashboard` | Tổng tài sản, tổng dư nợ, tài sản ròng, tổng thu, tổng chi, dòng tiền ròng, biểu đồ thu chi, chi theo danh mục và giao dịch mới nhất. Có bộ lọc ngày, tuần, tháng, quý, năm, khoảng tùy chỉnh và chế độ ẩn số dư. |

## Số tiền và đối soát

API nhận và trả tiền dưới dạng chuỗi số nguyên theo đơn vị nhỏ nhất. VND và JPY dùng đơn vị nguyên. USD và EUR dùng cent. Dashboard giữ từng tiền tệ riêng. Chuyển tiền yêu cầu hai ví cùng tiền tệ. Số dư ví tài sản không được xuống dưới 0 và dư nợ thẻ không được trả quá số gốc đang ghi nhận.

Các thao tác thay đổi tiền chạy trong một transaction PostgreSQL, khóa workspace cá nhân theo người dùng đã xác thực. Bút toán ghi số tiền có dấu và tổng bằng 0 theo từng giao dịch. Sửa tạo giao dịch thay thế và đảo các bút toán gốc. Hủy lưu bút toán đảo. `requestId` cho phép gửi lại yêu cầu thu, chi, chuyển tiền hoặc thanh toán với cùng nội dung mà chỉ ghi một lần. Ràng buộc khóa ngoại tổng hợp giữ ví, khoản nợ và bút toán trong cùng workspace và tiền tệ. [Prisma transactions](https://www.prisma.io/docs/orm/fundamentals/transactions) · [PostgreSQL constraints](https://www.postgresql.org/docs/18/ddl-constraints.html)

- **Tổng tài sản** = số dư ví tài sản + định giá mới nhất của các tài sản theo dõi riêng. Tài sản có `includedWalletId` chỉ hiển thị chi tiết vì giá trị đã nằm trong số dư của ví tương ứng. Ví liên kết phải là ví đầu tư, tiết kiệm hoặc tiền mã hóa, cùng tiền tệ. Tài sản chưa có giá không tham gia tổng. Định giá quá 30 ngày tham gia tổng theo giá trị gần nhất và hiện trạng thái cũ.
- **Tổng dư nợ** = dư nợ gốc còn lại + dư nợ thẻ tín dụng. Trả gốc giảm tiền trong ví và dư nợ cùng một mức. Phần lãi giảm số dư ví và được ghi vào chi tiêu.
- **Tài sản ròng** = tổng tài sản trừ tổng dư nợ. Đây là số liệu hiện tại. Bộ lọc thời gian chỉ áp dụng cho thu chi. Ngày giao dịch tính theo lịch Việt Nam. Số dư mở ví, chuyển nội bộ và tiền gốc trả nợ được loại khỏi tổng thu chi.
- Một thao tác nhập tài sản riêng không tự tạo giao dịch mua hoặc thay đổi số dư ví. Khi ghi lại tài sản đã có trong số dư ví, chọn ví liên kết để tránh tính trùng. Dòng tiền mua/bán danh mục và lịch sử tài sản ròng theo ngày cần các nguồn bổ sung ở những phase tiếp theo.

Dữ liệu tài chính cá nhân được đưa vào bản xuất JSON miễn phí và được xóa cùng workspace cá nhân. Tài nguyên ngoài workspace trả `404`.

## Chạy kiểm tra

Chạy `pnpm db:generate` và `pnpm db:migrate` trước khi khởi động API. `pnpm test:integration` cần PostgreSQL thử nghiệm đã migrate, còn `pnpm test:finance-browser` cần một tài khoản seed trong database thử nghiệm mới hoặc một tài khoản thử nghiệm chưa có dữ liệu tài chính. Biến cấu hình Chrome và HTTP dùng chung với `pnpm test:browser`. Bài Chrome tạo dữ liệu tài chính qua biểu mẫu và xác nhận số tiền còn đúng sau khi tải lại.

| Kiểm tra cục bộ | Kết quả |
|---|---|
| Build, lint, typecheck | Đạt |
| Unit | 6 bài đạt, gồm ngày theo lịch Việt Nam, chính xác bigint và dấu số dư thẻ |
| Tích hợp | 6 bài đạt trên PostgreSQL 18.6, gồm đối soát bút toán, chuyển tiền gửi lại, chi đồng thời, hủy thanh toán, loại trừ tài sản trùng, cách ly hai tài khoản, xuất và xóa dữ liệu |
| Chrome | 2 bài đạt, gồm luồng tài khoản Phase 1 và ghi ví, thu chi, chuyển tiền, định giá, trả nợ, tổng hợp và ẩn số dư trên dashboard |
| Migration | Đạt trên database đã chạy Phase 1 và trên database mới |

Tích hợp giá thị trường, tỷ giá ngoại hối, lịch trả nợ tự động, đồng bộ ngân hàng, nhập file và ngân sách không nằm trong bản Phase 2 này. Các thanh toán khoản nợ là ghi nhận kế toán do người dùng nhập.
