# Đối chiếu Finora và mở rộng staging

Nguồn tham chiếu là mã trong D:/project/financial/finora, đã đọc README.md, SYSTEM.md, src/types.ts, các module features và các hàm finance, habit, subscription, nlpParser, riskAndInsightEngine, bankSmsParser, webmcp. Finora hiện lưu nghiệp vụ trong localStorage, server chưa có backend thực thi. UPDATE_FEATURE.md là đặc tả định hướng; các mục dưới đây đối chiếu với chức năng thực có trong mã nguồn.

## Những phần đã có

TichSan có sẵn tài khoản/xác minh email/2FA, RBAC, cách ly workspace, ví và chuyển tiền có ledger, tài sản/nợ, danh mục FIFO/bình quân, giá vốn/lãi lỗ, tích sản, mục tiêu, tính lãi kép/khoản vay, FIRE, gia đình, xuất báo cáo, Premium/payOS, Expo và đồng bộ offline. Các phần này tiếp tục dùng chung sổ giao dịch và API.

## Chức năng bổ sung

| Nhóm trong Finora | Phần bổ sung vào TichSan |
|---|---|
| Danh mục thu chi | API CRUD/ẩn danh mục, loại thu/chi, nguồn thu chủ động/thụ động/kinh doanh, chi thiết yếu, gán hũ. Giao dịch lưu categoryId, các giao dịch cũ được gắn danh mục khi migrate. |
| Ngân sách | Theo kỳ, danh mục hoặc tổng kỳ, tiền tệ tách riêng, so thực chi, cảnh báo và chuyển hạn mức giữa hai ngân sách có đối soát tổng. Free tối đa 3 ngân sách mỗi kỳ. |
| Lịch định kỳ | Ngày/tuần/tháng/năm, giữ ngày gốc khi gặp cuối tháng, bật/tắt, ghi một kỳ bằng tay, Premium có worker tự động mỗi phút. Receipt mỗi lịch/ngày ngăn ghi trùng giữa nhiều instance. |
| Nhập nhanh | Mẫu một chạm, gói doanh thu/giá vốn nguyên tử, phép tính tiền k/tr và +/-, nút gợi ý mệnh giá. Free tối đa 3 mẫu. |
| Câu lệnh và SMS | API xem trước và xác nhận cho thu, chi, đối soát, chia tiền, mua đầu tư, mua trả góp, doanh thu kèm tỷ lệ giá vốn. Parse số VND từ SMS do người dùng dán. Free 5 lần thực thi/ngày, kiểm tra phía server. |
| Cân bằng số dư | Bút toán ADJUSTMENT riêng, không cộng chênh lệch vào thu/chi tiêu dùng. Retry không ghi hai lần. |
| Chia tiền / ứng hộ | Chỉ phần cá nhân thành chi tiêu, phần ứng hộ là tài sản phải thu. Thu hồi làm tăng tiền trong ví và giảm khoản phải thu, tài sản ròng giữ nguyên. |
| Tín dụng / trả góp | Hạn mức, ngày chốt/đến hạn, thẻ hoặc BNPL. Chặn vượt hạn mức. Mua trả góp ghi chi một lần rồi lập lịch chuyển trả gốc; kỳ cuối xử lý chênh lệch làm tròn. |
| Số thực được tiêu | Thanh khoản trừ nghĩa vụ dự kiến, hạn mức chi/ngày và runway theo tốc độ 7 ngày. Hiển thị giả định bảo thủ và yêu cầu đối chiếu sao kê. |
| Rủi ro và thu nhập | Cảnh báo nợ/thẻ/ngân sách/lịch đến hạn, chi tăng nhanh hơn thu, nguồn thu thụ động so với chi thiết yếu. Không gộp số tiền khác loại tiền tệ. |
| Thói quen / thông báo | Chuỗi ghi chép, check-in không chi, danh sách cảnh báo có đánh dấu đã đọc, bộ đếm trên header. |
| 6 hũ | Cấu hình tỷ lệ tổng 100%, phân bổ thu nhập theo từng tiền tệ, làm tròn giữ tổng chính xác, hiển thị chi theo hũ. Đây là kế hoạch, không tạo chuyển tiền tự động. |
| Chu kỳ tài chính | Chọn ngày 1–28 bắt đầu kỳ, áp dụng overview/ngân sách và mặc định tháng của dashboard. |
| Hoàn tác | Receipt thao tác và cửa sổ 5 phút cho mẫu ghi nhanh, thu/chi, đối soát, chia tiền, mua trả góp chưa trả. Chặn sau khi sửa giao dịch hoặc đã thu hồi khoản ứng hộ. |
| Ảnh hóa đơn | PNG/JPEG/WebP tối đa 1 MiB, kiểm tra type/chữ ký file, lưu cùng transaction có kiểm tra workspace, xem/tải/xóa qua API có xác thực. Không nhận SVG. |
| WebMCP | Trên Dòng tiền/Ghi nhanh, đăng ký 5 tool đọc tổng quan, rủi ro, xem trước câu lệnh, chuẩn bị giao dịch và đầu tư vào form xác nhận. Ghi sổ qua API khi người dùng xác nhận trên trang. Các trang quản lý khác chỉ đăng ký tool đọc/xem trước. Có feature detection và cleanup theo vòng đời React. |
| Sao lưu / đồng bộ | Tiếp tục dùng export tài khoản, backup database và API đồng bộ thật. Export thêm danh mục, ngân sách, lịch, mẫu, check-in, receipt thao tác và metadata hóa đơn; ảnh tải riêng qua endpoint có xác thực. |

Giá thị trường mẫu cố định và nút bật Pro chỉ trên trình duyệt của Finora không được đưa vào luồng dữ liệu thực. Giá vốn và quyền Premium tiếp tục được kiểm tra tại API. Danh mục thương mại hiện tại giữ Free, Premium tháng, năm và Gia đình; lựa chọn trọn đời trong demo Finora không tự động trở thành sản phẩm thanh toán mới.

WebMCP là API trình duyệt đang thay đổi. Tích hợp ưu tiên document.modelContext, có fallback navigator.modelContext, không ảnh hưởng ứng dụng nếu trình duyệt chưa hỗ trợ. [Tài liệu WebMCP](https://developer.chrome.com/docs/ai/webmcp/updates).

## Quản trị bổ sung

Trang /admin/billing có danh sách người dùng tìm theo email/tên và Free/Premium, danh sách kỳ đăng ký theo trạng thái, nguồn thanh toán/cấp thủ công, cấp nối tiếp một kỳ Premium và thu hồi có lý do. Mọi thao tác quản trị giữ yêu cầu 2FA và phân quyền. Cấp thủ công không tạo payment hay doanh thu; ghi audit riêng và có idempotency key. Các lần thanh toán tiếp theo tôn trọng khoảng thời gian đã cấp thủ công.

Đơn thanh toán bổ sung thông tin người dùng, tìm theo email/tên/mã đơn, bộ lọc trạng thái và dữ liệu mẫu/thật. isDemo được lưu riêng trên user/payment, hiển thị nhãn dữ liệu mẫu; doanh thu có thể loại bỏ dữ liệu mẫu. Quyền ghi nhận hoàn tiền vẫn chỉ dành cho SUPER_ADMIN theo phân quyền hiện có.

## Dữ liệu thử staging

Chạy pnpm staging:demo để tạo 8 người dùng và 36 đơn theo 6 trạng thái. Tên snapshot có “Mẫu staging”, không gọi nhà cung cấp thanh toán. Có tài khoản Free, Premium tháng/năm/Gia đình, đã hết hạn và chờ thanh toán, cùng lịch sử hoàn tiền.

Chạy pnpm staging:finance-demo sau khi nâng cấp image và migrate để thêm ví, thẻ, thu/chi, ngân sách, danh mục, mẫu một chạm, lịch, khoản nợ, mục tiêu và danh mục đầu tư mẫu qua các service nghiệp vụ đang chạy trong image API. Dùng receipt cố định để chạy lại không nhân đôi hoặc reset dữ liệu anh đã sửa. Một kỳ Premium thủ công nối tiếp được tạo để thử trạng thái chờ đến kỳ.

Thông tin đăng nhập demo nằm tại .local/staging/demo-accounts.json, mật khẩu dùng riêng cho bộ mẫu và được lưu ngoài mã nguồn. Tài khoản admin đã tạo giữ nguyên mật khẩu và cấu hình 2FA. Backup trước migrate nằm trong .local/staging/backups. Các khóa/chứng chỉ/mật khẩu không được đưa vào báo cáo hay Docker context.

## Nghiệm thu

Bộ mở rộng là pnpm test:extensions, bên cạnh unit/integration hiện có. Các ca gồm số tiền tiếng Việt, cuối tháng, nghĩa vụ định kỳ, MFA/RBAC, lọc dữ liệu mẫu, cấp lặp, hết hạn/thu hồi, bảo toàn ngân sách, retry/undo, đối soát, chia tiền–thu hồi, khóa workspace, trả góp, giá vốn, quyền ảnh hóa đơn và giới hạn Free.

Kết quả staging và kiểm tra trình duyệt được ghi trong .local/staging. Thay đổi này cần build lại image rồi pnpm staging:up; job migrate và permissions chạy trước API. Lệnh up khởi động lại Nginx và kiểm tra cú pháp để áp dụng template cùng địa chỉ upstream mới. Không xóa volume để giữ dữ liệu và tài khoản cũ.

### Kết quả ngày 24/12/2026

[Báo cáo đã loại thông tin đăng nhập](finora-results.json) lưu image ID và kết quả thực thi:

- Lint/typecheck, build Docker đầy đủ, 16 unit, 11 integration, 6 nhóm kiểm thử mở rộng, 4 mobile và 1 operations đều qua.
- Xuất bundle Expo Android và iOS thành công. Chưa thử trên thiết bị vật lý trong đợt mở rộng này.
- Qua giao diện HTTPS: admin đăng nhập TOTP, tìm/lọc dữ liệu mẫu, cấp/thu hồi Premium; tạo danh mục/ngân sách bằng biểu thức tiền; doanh thu kèm giá vốn và hoàn tác khớp số dư; ghi nhanh ưu tiên ví mặc định; lịch định kỳ; tải/xem/xóa ảnh hóa đơn hơn 24 KiB. Khung nhìn 390 px không tràn ngang, không có lỗi JavaScript chưa xử lý.
- WebMCP được kiểm tra bằng registry chèn trong ngữ cảnh trình duyệt thử nghiệm: đề xuất không ghi tiền trước khi người dùng xác nhận. Chưa nghiệm thu với tác nhân bên ngoài dùng WebMCP native.
- Image đang chạy đã qua Docker isolation/lifecycle, TLS 1.2/1.3, từ chối CA/hostname sai, cookie/CSRF, SMTP STARTTLS và cách ly hai tài khoản. Tài khoản admin, tài khoản thử trước đó và volume staging được giữ lại.
- Diễn tập operations trên PostgreSQL kiểm thử riêng: 150 yêu cầu, 20 lần chuyển mới + 20 lần gửi lại, ledger cân bằng, 0 lỗi ngoài dự kiến; backup/restore và xử lý yêu cầu xóa đối soát đủ 49 bảng. Bài này chạy API loopback khi có build song song, không phải số đo sức tải HTTPS của bản staging mới. Kết quả k6 của phiên trước được giữ riêng tại staging-results.json.
- Bộ mẫu hiện có 8 người dùng, 36 đơn (6 đơn cho mỗi trạng thái), 19 kỳ đăng ký gồm cả lịch sử cấp/thu hồi do bài kiểm tra giao diện. Không phát sinh thu tiền bên ngoài. Chạy lại cả hai lệnh tạo mẫu đã xác nhận số người dùng, payment, subscription, ví, giao dịch, ngân sách, lịch và receipt thao tác giữ nguyên; mật khẩu cũng giữ nguyên.

Bản đối chiếu ban đầu bổ sung các màn hình trên web trước. Các màn hình tài chính native và đồng bộ cấu hình tiếp tục được triển khai trong [bản mobile mở rộng](mobile-personal.md). Staging tiếp tục là https://localhost:8443 trên máy này, chưa có tên miền Internet.
