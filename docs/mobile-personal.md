# Mobile: tài chính cá nhân và đồng bộ offline

Android/iOS bổ sung các màn hình tài chính đã có trên web. Từ Tổng quan, chọn **Dòng tiền, ngân sách và 6 hũ**; chọn **Đồng bộ và bản nháp** để kiểm tra thay đổi đang chờ.

## Màn hình

| Màn hình | Chức năng |
|---|---|
| Dòng tiền | Thanh khoản, nghĩa vụ, thực được tiêu, hạn mức/ngày, thu nhập thụ động/chi thiết yếu, chuỗi ghi chép, cảnh báo, đối soát và thu hồi ứng hộ. |
| Ngân sách | Thực chi theo kỳ/tiền tệ, tạo/sửa/ẩn ngân sách, chuyển hạn mức chưa dùng giữa hai danh mục. |
| Danh mục | Thu/chi, nguồn thu, chi thiết yếu, hũ, sửa/ẩn/mở lại. Giao dịch thường cũng chọn được danh mục dùng chung với web. |
| Định kỳ | Lịch ngày/tuần/tháng/năm, tạm dừng/bật lại, ghi đúng kỳ đến hạn, tự động theo quyền Premium. Lịch trả góp sinh từ câu lệnh chỉ xem/ghi kỳ/tạm dừng, không sửa tiền bằng form lịch thường. |
| Ghi nhanh | Mẫu thu/chi, doanh thu kèm giá vốn, câu lệnh/SMS xem trước rồi xác nhận, chia tiền, mua trả góp, mua đầu tư và hoàn tác còn hiệu lực. |
| Chu kỳ và 6 hũ | Ngày bắt đầu kỳ, ví mặc định, tỷ lệ tổng 100%, phân bổ và chi theo hũ. |
| Đồng bộ | Bản nháp chờ gửi, thử lại, lỗi quyền/hạn mức và xem xét xung đột. |
| Ảnh hóa đơn | Trong Giao dịch: chọn/chụp, xem, lưu/xóa ảnh riêng tư qua API. |

Số liệu lấy từ snapshot API đã xác nhận, tách tiền tệ; bản nháp chưa được cộng vào số dư. Danh mục/mẫu/lịch mới cần được đồng bộ tạo xong trước khi chọn dùng trong thao tác khác. Ngân sách hiện hiển thị kỳ tài chính hiện tại; lịch sử kỳ trước vẫn có trên web. Quản trị thanh toán tiếp tục dùng web.

## Gửi lại và chống trùng

GET /api/v1/workspaces/:workspaceId/sync mở rộng trường personal: tổng quan theo tiền tệ, danh mục, mẫu, lịch, thao tác gần đây, metadata hóa đơn và token phiên bản. Phần tài chính không có nội dung ảnh hay khóa xác thực.

POST /api/v1/workspaces/:workspaceId/sync/personal nhận requestId UUID, kind, data và entityId/baseVersion/otherVersion khi cần. Chỉ phiên MOBILE được dùng; API kiểm tra membership/quyền ghi rồi gọi các service nghiệp vụ chung với web. Không tính số dư hoặc cấp quyền Free/Premium riêng ở client.

Các loại thao tác: CATEGORY, BUDGET, TEMPLATE, ROUTINE, PREFERENCES, RUN_TEMPLATE, RUN_ROUTINE, RECONCILE, COMMAND, REBALANCE, COLLECT, UNDO, ALERTS, CHECKIN. Payload được kiểm tra theo DTO nghiệp vụ; trường không được phép bị từ chối.

SQLCipher lưu thêm personalQueue, tương thích kho cũ chưa có trường này. Mỗi bản nháp giữ UUID/nội dung qua mất mạng, đóng/mở app và thử lại. Máy chủ ghi nghiệp vụ và MobilePersonalMutation trong cùng transaction PostgreSQL có khóa workspace. Retry cùng UUID/nội dung trả kết quả cũ; đổi nội dung cùng UUID bị từ chối. Receipt giữ theo vòng đời workspace, không xóa theo một TTL tùy ý làm mất khả năng chống trùng.

Lỗi mạng, 408, 429 do giới hạn tốc độ và 5xx chờ tăng dần tối đa 120 giây. Hết lượt thông minh trong ngày (SMART_QUOTA) giữ bản nháp để người dùng thử lại, không tự ghi sang ngày sau. Lỗi quyền/hạn mức/dữ liệu giữ bản nháp để xem, thử lại hoặc bỏ. Hết phiên dừng gửi, yêu cầu đăng nhập lại và giữ kho. Trước khi gửi, engine kiểm tra workspace của snapshot và hàng đợi.

## Xung đột

Token phiên bản dựa trên trường nghiệp vụ, nên nhận diện được thay đổi từ web dù web không dùng endpoint sync.

- Sửa danh mục/ngân sách/mẫu/lịch/cấu hình yêu cầu token của bản đã xem.
- Ghi theo mẫu kiểm tra mẫu chưa đổi. Ghi định kỳ kiểm tra đúng kỳ được chọn, không tự chuyển bản nháp sang kỳ kế tiếp.
- Đối soát kiểm tra số dư ví; chuyển hạn mức kiểm tra cả hai ngân sách; thu hồi ứng hộ kiểm tra giá trị còn phải thu.
- CONFLICT trả current { key, version, value }, chưa ghi nghiệp vụ hay receipt thành công.
- Người dùng giữ bản máy chủ hoặc xem lại rồi xác nhận áp dụng bản nháp bằng UUID mới. Nếu lại có người sửa, tiếp tục trả xung đột.
- Kỳ đã chạy/tài nguyên đã mất không được áp dụng lại. Check-in sang ngày mới bị từ chối để tránh ghi nhầm ngày. Hoàn tác giữ cửa sổ 5 phút phía API.

## Phần cần mạng và build native

Phân tích câu lệnh cần API để có cùng cách hiểu với web. Bản đã xem trước có thể xác nhận vào hàng đợi khi mất mạng. Giao dịch thường và mẫu đã đồng bộ dùng được offline.

Ảnh hóa đơn cần mạng, không đưa vào queue SQLCipher. Quyền máy ảnh chỉ hỏi khi chụp; không thêm quyền thu âm. API giới hạn PNG/JPEG/WebP 1 MiB. [Expo ImagePicker SDK 55](https://docs.expo.dev/versions/v55.0.0/sdk/imagepicker/) cần build lại binary sau khi cập nhật dependency/config plugin; tải lại JavaScript vào binary cũ không đủ.

Khi bật sinh trắc học, ứng dụng che nội dung trước khi mở trình chọn ảnh/máy ảnh, yêu cầu xác thực mạnh khi quay lại rồi mới tiếp tục form. Hủy xác thực, đổi phiên hoặc chưa trở lại foreground đều khóa kho trước khi bỏ lớp che. Push FCM/APNs và đăng ký sinh trắc học giữ cấu hình Phase 5. iOS bundle không thay cho bản native được ký trên macOS/Xcode.

## Kiểm thử và vận hành

- pnpm test:mobile: hàng đợi ledger/personal, retry, backoff, xung đột, hết phiên, sai workspace.
- pnpm test:mobile-personal: API/PostgreSQL thật; đồng bộ web-mobile, gửi đồng thời/mất phản hồi, số dư, cấu hình, Free/Premium hết hạn, hóa đơn và xóa tài khoản.
- pnpm test:integration và pnpm test:extensions: hồi quy các service dùng chung.
- pnpm build:mobile: bundle Android/iOS.
- pnpm staging:build rồi pnpm staging:up: cập nhật API/migration, giữ volume.

Đặt EXPO_PUBLIC_API_URL theo [Phase 5](phase-5.md). Bản phân phối yêu cầu HTTPS được thiết bị tin cậy. Localhost staging chỉ chạy trên máy phát triển; điện thoại thật cần địa chỉ/chứng chỉ phù hợp. API thử emulator dùng loopback host qua 10.0.2.2 trong bản debug, không mở listener ra LAN.

## Kết quả nghiệm thu ngày 24/12/2026

[Kết quả kiểm chứng](mobile-personal-results.json) ghi image ID, checksum bundle và phạm vi môi trường, không chứa thông tin đăng nhập.

- Lint, typecheck, build web/API, 16 unit nghiệp vụ, 11 integration hiện có, 6 nhóm tài chính mở rộng, 5 nhóm đồng bộ mobile/API và 10 unit mobile đều qua: tổng 48 ca, 0 thất bại.
- APK debug x86_64 đã build/cài và chạy với Metro trên Android Emulator riêng. Cả 7 màn hình tài chính đã render; root navigation quay về tab chính hoạt động.
- Tắt mạng, sửa ngân sách thành 450.000đ, force-stop rồi mở lại: bản nháp vẫn có trong SQLCipher. Web đổi thành 250.000đ trong lúc mobile offline; kết nối lại trả xung đột và chỉ áp dụng 450.000đ sau xác nhận.
- Ghi mẫu offline 25.000đ, đồng bộ lặp và ghi một kỳ 10.000đ: từ 1.000.000đ còn đúng 965.000đ, chỉ có 2 khoản chi mới. Lịch chuyển sang kỳ tiếp theo.
- Trình chọn ảnh hệ thống, crop, tải lên, xem ảnh có xác thực và xóa qua giao diện native đều qua. Xóa ảnh không đổi số dư. Log ReactNativeJS/AndroidRuntime của phiên cuối không có lỗi chưa xử lý.
- Lớp bảo vệ khi quay về từ trình chọn ảnh đã có unit test cho xác thực thành công, hủy xác thực, app còn background, đổi vault và lỗi picker. Face ID/vân tay vật lý vẫn cần thiết bị để nghiệm thu.
- API staging HTTPS đã migrate, Docker isolation/lifecycle qua. Probe dùng CA thật của local staging xác nhận hai tài khoản cách ly, xung đột web/mobile, retry đồng thời chỉ ghi một khoản chi và retry hoàn tác khôi phục chính xác số dư.
- Bundle Hermes Android và iOS cuối đã xuất thành công. Chưa tạo IPA được ký hoặc chạy iOS native vì môi trường hiện tại là Windows.
- Mạng emulator đã trả về trạng thái ban đầu; emulator, Metro, API/DB kiểm thử riêng đã dừng. Các service staging và dữ liệu/tài khoản cũ được giữ lại.
