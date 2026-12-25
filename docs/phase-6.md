# Phase 6

Ứng dụng web bổ sung các trang /fire, /family, /reports và /assistant. Tất cả dùng API NestJS, phiên và cơ sở dữ liệu chung với các phase trước.

## FIRE

Premium mở tính mục tiêu FIRE theo chi tiêu năm và tỷ lệ rút vốn do người dùng chọn. Các kết quả Lean và Fat dùng lần lượt 75% và 150% chi tiêu. Coast tính số vốn hiện tại cần có để đạt mục tiêu ở tuổi nghỉ hưu khi dừng góp thêm. Bảng và biểu đồ năm dùng sức mua hiện tại, giả định thu nhập, chi tiêu cùng tăng theo lạm phát, phần chênh lệch được góp cuối tháng. Lợi suất thực tính từ (1 + lợi suất danh nghĩa) / (1 + lạm phát). Số âm do chi vượt thu được rút từ vốn đến mức 0.

Dùng số học Decimal 48 chữ số và làm tròn khi trả minor units. Chọn vốn thủ công hoặc điền tài sản ròng từ dashboard cùng tiền tệ. Người dùng chọn phần tài sản có thể sử dụng khi nghỉ hưu. Dữ liệu thiếu định giá được hiển thị để đối soát. Kết quả là dự phóng theo giả định người dùng, tỷ lệ rút vốn có thể điều chỉnh.

## Gia đình

Gói Premium Family mở một workspace gia đình thuộc chủ gói, mặc định 5 người gồm chủ, thành viên và lời mời còn hạn. Chủ tạo mã mời gắn đúng email đã xác minh, chọn quyền MEMBER được ghi hoặc VIEWER chỉ xem. Mã được trả một lần cho chủ để tự gửi tới thành viên và được lưu dạng digest trong database. Mã hết hạn sau 72 giờ. Chủ có thể thu hồi mã, đổi quyền và xóa thành viên.

Trong trang ví, giao dịch, tài sản, nợ, danh mục, mục tiêu và kế hoạch, chọn workspace để xem và thao tác dữ liệu chung. Tài nguyên mới trong workspace gia đình được chia sẻ với thành viên của workspace. Dữ liệu workspace cá nhân chỉ có chủ tài khoản truy cập. Các thao tác ghi và thu hồi quyền khóa cùng hàng workspace. API áp dụng quyền và giới hạn độc lập với giao diện. Hết hạn gói chủ làm ngừng ghi dữ liệu gia đình, dữ liệu cũ vẫn có thể xem. Chủ có thể tiếp tục thu hồi quyền sau khi hết hạn.

Xóa tài khoản chủ xóa workspace thuộc chủ cùng dữ liệu theo các khóa ngoại hiện có. Cần giữ dữ liệu dùng chung trước khi thực hiện luồng xóa tài khoản.

## Báo cáo

Premium mở báo cáo thu chi theo khoảng ngày tối đa 366 ngày, theo từng tiền tệ. Báo cáo gồm thu, chi, dòng tiền từng kỳ, phân nhóm chi tiêu và tài sản ròng hiện tại. Chuyển nội bộ được loại khỏi thu chi. Định giá tài sản và danh mục sử dụng logic dashboard chung để tránh cộng trùng. Tài sản ròng hiển thị theo thời điểm xem báo cáo. CSV chứa dòng tiền, nhóm chi tiêu, tài sản ròng và chống công thức bảng tính.

Quyền báo cáo gia đình dựa theo gói của chủ gia đình và membership còn hiệu lực của người xem.

## Trợ lý AI

AI_API_KEY và AI_MODEL cấu hình trên API. AI_API_KEY là khóa riêng của nhà cung cấp, AI_MODEL là tên model Chat Completions hỗ trợ max_completion_tokens. Nhà cung cấp mặc định gọi OpenAI qua interface AiProvider và có thể thay qua dependency injection. API có timeout 25 giây, giới hạn 1.000 ký tự câu hỏi và 600 output tokens. [Hợp đồng Chat Completions](https://developers.openai.com/api/reference/resources/chat).

Người dùng xác nhận đồng ý trước khi gửi câu hỏi cùng các tổng thu chi, tài sản và dư nợ của workspace cá nhân trong tháng hiện tại. Ngữ cảnh lấy từ calculation/dashboard engine. AI nhận tổng số theo tiền tệ, có hướng dẫn giải thích các số đã có và chuyển phép tính mới sang công cụ tính. Trang hiển thị câu trả lời dạng văn bản.

Quyền AI kiểm tra trên API, mặc định 30 lượt/tháng cho các gói Premium. Bộ đếm tháng theo lịch Việt Nam khóa theo user trước khi giữ chỗ. UUID giữ nguyên khi gửi lại để trả lại câu trả lời đã có. Lượt đã gửi nhưng lỗi nhà cung cấp vẫn tính quota vì có thể đã phát sinh chi phí. Request bị gián đoạn được giữ để đối soát. Nút bắt đầu lượt mới tạo yêu cầu mới khi người dùng chủ động gửi. API lưu output, token usage và trạng thái, hỗ trợ xuất dữ liệu và xóa cùng tài khoản.

API trả AI_UNAVAILABLE khi thiếu cấu hình nhà cung cấp. Khóa AI thực tế chưa được cung cấp trong phiên triển khai. Kiểm thử dùng HTTP API thật với PostgreSQL và giả lập riêng phản hồi nhà cung cấp.

## Migration và kiểm thử

Chạy pnpm db:generate và pnpm db:migrate trước khi khởi động API mới. Hai migration riêng commit enum trước khi thêm entitlement. Gói Family được mở trong catalog, giữ giá đã cấu hình ở Phase 4.

pnpm build, pnpm lint, pnpm typecheck, pnpm test, pnpm test:integration và pnpm test:mobile chạy các cổng kiểm tra. Integration test Phase 6 kiểm tra FIRE, Free/Premium, chia sẻ và thu hồi quyền, mã mời sai người/hết hạn, quota thành viên, không gian cá nhân, giao dịch gửi lặp, số dư và CSV. Kiểm thử AI gửi đồng thời hai yêu cầu khi chỉ còn một lượt và xác nhận đúng một lần gọi nhà cung cấp. Unit test đối soát FIRE khi lợi suất bằng lạm phát, hết vốn và tỷ lệ rút vốn lẻ.

## Kết quả xác minh

- Build web/API, lint và typecheck đã chạy thành công.
- 15 ca unit, 11 ca tích hợp PostgreSQL và 4 ca mobile đã qua.
- Chrome headless đã chạy luồng đăng nhập, tính FIRE, tạo gia đình, mã mời, ví chung, báo cáo và tải CSV. Giao diện trợ lý AI được kiểm tra khi chưa có cấu hình nhà cung cấp.
- Migration đã chạy trên database từ Phase 5 và một database mới.
- Cuộc gọi OpenAI dùng phản hồi giả lập trong kiểm thử. Kết nối OpenAI thật cần AI_API_KEY và AI_MODEL của môi trường đích.