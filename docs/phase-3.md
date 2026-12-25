# Phase 3 — Danh mục, tích sản, mục tiêu và tính toán

## Luồng sử dụng

| Trang | Chức năng |
|---|---|
| `/portfolios` | Danh mục gắn với ví đầu tư, mã tài sản, lệnh mua/bán, cổ tức, lãi, giá thủ công theo ngày, lịch sử lệnh, giá vốn bình quân hoặc FIFO, lãi/lỗ, tỷ trọng và tái cân bằng giả định. |
| `/savings` | Kế hoạch góp hàng tuần, tháng, quý hoặc năm. So sánh vốn góp thực tế với lịch góp. Dự phóng ba kịch bản và sức mua sau lạm phát. |
| `/goals` | Mục tiêu, lịch sử đóng góp, số tiền còn thiếu, mức góp cần thiết hằng tháng, ngày dự kiến theo mức góp đang đặt và các mốc 25%, 50%, 75%, 100%. |
| `/calculators` | Lãi kép và góp định kỳ, thời gian đạt mục tiêu, giá trị hiện tại, lạm phát và lịch trả nợ. Gọi API khi tính hoặc thay đổi giả định sau lần tính đầu. |

## Quy tắc danh mục đầu tư

- Ví liên kết đại diện cho tiền mặt trong danh mục. Mua trừ tổng giá khớp, phí và thuế. Bán cộng tiền ròng sau phí và thuế. Cổ tức và lãi cộng thu nhập ròng. API ghi lệnh, bút toán, số lượng và giá vốn trong cùng giao dịch PostgreSQL. Lệnh có khóa idempotency và được lưu theo thứ tự ngày của từng mã. Ví có tài sản đã tính sẵn trong số dư cần được đối soát trước khi liên kết.
- Giá vốn bình quân xuất theo tỷ lệ số lượng bán trên tổng đang nắm giữ. FIFO lấy các lô cũ nhất. Phần giá vốn lẻ được làm tròn đến đơn vị tiền nhỏ nhất, phần còn lại giữ trong vị thế hoặc lô cho đến khi bán hết. Lãi/lỗ đã thực hiện bằng tiền bán ròng trừ giá vốn đã xuất. Lãi/lỗ chưa thực hiện bằng giá trị vị thế trừ giá vốn còn lại.
- Giá đo theo số tiền mỗi đơn vị tài sản, có tối đa tám chữ số thập phân trong đơn vị tiền nhỏ nhất. Giá nhập tay quá 30 ngày hiện cảnh báo. Vị thế thiếu giá hiện trạng thái riêng. Dashboard cộng vị thế có giá và số dư tiền mặt đúng một lần, theo từng tiền tệ. Không suy giá thị trường từ lệnh khớp.
- Tỷ trọng dùng tài sản đã định giá và tiền mặt cộng lại. Điều chỉnh giả định bằng giá trị mục tiêu trừ giá trị đang nắm giữ, trước phí và thuế. Tính được tỷ trọng khi mọi vị thế mở có giá.
- CAGR cần đúng một giao dịch mua và mốc định giá muộn hơn ngày mua. XIRR dùng dòng tiền mua, bán, cổ tức, lãi và giá trị cuối kỳ của các vị thế theo năm 365 ngày. Vị thế mở phải có giá cuối kỳ cùng ngày, tại hoặc sau ngày giao dịch cuối. API chỉ công bố nghiệm trong khoảng hỗ trợ khi chuỗi dòng tiền sau gộp theo ngày có một lần đổi dấu. Các chỉ số ở đây chỉ đo phần vốn đã đầu tư. [Công thức XIRR của Microsoft](https://support.microsoft.com/en-us/excel/functions/xirr-function)
- Bộ máy có hàm TWR kết hợp hình học khi được cung cấp giá trị đầu và cuối mỗi tiểu kỳ đã tách dòng vốn. Bản danh mục hiện chưa thu thập đủ mốc định giá quanh dòng vốn để công bố TWR. So sánh benchmark cần chuỗi tham chiếu hợp lệ. [Phương pháp tính TWR trong GIPS](https://www.cfainstitute.org/insights/professional-learning/refresher-readings/2026/overview-of-the-global-investment-performance-standards)

## Quy tắc tích sản và tính toán

Khoản đóng góp vào mục tiêu và kế hoạch chỉ ghi tiến độ. Số dư ví có thể được cập nhật riêng qua sổ giao dịch nếu phát sinh chuyển tiền thật. Mục tiêu dùng tiến độ gốc, không tự cộng lãi. Bản hiện tại giới hạn một danh mục và hai mục tiêu đang hoạt động cho workspace cá nhân.

Kế hoạch đặt mốc góp theo lịch, bắt đầu sau một kỳ, và dừng ở kỳ cuối không vượt ngày kết thúc. Phần thời gian sau kỳ góp cuối không phát sinh lãi trong mô phỏng kế hoạch. Lợi suất hiệu dụng năm được đổi theo số kỳ bằng `(1 + r)^(1/n) - 1`. Công cụ lãi kép hỗ trợ góp đầu hoặc cuối tháng. Sức mua chia giá trị danh nghĩa cho hệ số lạm phát. Công cụ khoản vay dùng lãi suất danh nghĩa năm chia 12 và làm tròn khoản trả theo đơn vị tiền nhỏ nhất. Kỳ cuối điều chỉnh để tất toán dư nợ. [Tương lai của khoản góp định kỳ](https://support.microsoft.com/en-gb/access/functions/fv-function)

Mô phỏng phụ thuộc vào giả định người dùng nhập. Chưa có nguồn giá trực tiếp, dữ liệu benchmark hoặc thiết lập nhắc đóng góp qua email hay push. Giao dịch danh mục được ghi nối tiếp để bảo toàn thứ tự giá vốn. Sổ thu chi không hỗ trợ sửa hoặc hủy các bút toán đầu tư độc lập.

## Chạy kiểm thử

Áp dụng migration Phase 3 bằng `pnpm db:generate` và `pnpm db:migrate`. Chạy `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` và `pnpm test:integration`. Bài `pnpm test:planning-browser` chạy với biến Chrome và tài khoản như các bài web ở Phase 2. Dùng workspace thử nghiệm có một chỗ trống cho ví và chưa có danh mục, kế hoạch, mục tiêu từ lần chạy trước.

| Kiểm tra cục bộ | Kết quả |
|---|---|
| Build, lint, typecheck | Đạt |
| Unit | 10 bài đạt, gồm phân bổ giá vốn, lãi kép, mốc lịch, XIRR, TWR với dữ liệu tiểu kỳ và lịch trả nợ |
| Tích hợp PostgreSQL | 7 bài đạt, gồm bình quân và FIFO, lãi/lỗ có phí và thuế, vị thế thiếu giá, bút toán ví, dự phóng, xuất và xóa dữ liệu, cách ly hai tài khoản |
| Chrome | 3 bài đạt, gồm luồng tài khoản, tài chính Phase 2 và các màn hình Phase 3. Bài Phase 3 kiểm tra danh mục và công cụ tính ở chiều rộng 390 px. |
| Migration | Đạt trên database đã chạy Phase 2 và trên database mới |
