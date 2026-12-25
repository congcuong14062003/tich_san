# Phase 5 · Mobile và đồng bộ đa thiết bị

Ứng dụng Expo SDK 55 cho Android và iOS dùng tài khoản TichSan và chung API với web. Các tab hiển thị tổng quan, ví, tài sản, nợ, giao dịch và tiến độ tích sản/mục tiêu. Phạm vi ghi ngoại tuyến ban đầu gồm thêm, sửa và xóa giao dịch thu, chi và chuyển tiền trong workspace cá nhân. Bản [mở rộng màn hình và đồng bộ tài chính cá nhân](mobile-personal.md) bổ sung ngân sách, danh mục, lịch định kỳ, mẫu ghi nhanh, 6 hũ, đối soát và xử lý xung đột cấu hình dùng chung với web. Mobile tải ảnh chụp nhất quán gồm tối đa 100 giao dịch gần nhất cùng các số liệu đã xác nhận. Lịch sử đầy đủ và quản lý ví, tài sản, nợ hoặc kế hoạch tiếp tục dùng web.

## Chạy ứng dụng

1. Cài Node 24 và pnpm theo phiên bản trong `package.json`. Kiểm tra `node --version` trong terminal dùng để chạy Gradle. Chạy `pnpm install --frozen-lockfile`, `pnpm db:generate` và `pnpm db:migrate` ở thư mục gốc.
2. Tạo `apps/mobile/.env` từ `apps/mobile/.env.example`. Đặt `EXPO_PUBLIC_API_URL` là origin API mà điện thoại truy cập được, ví dụ `https://tichsan.example`. Expo gắn sẵn đường dẫn `/api/v1` khi gọi API. Với Android Emulator và API chạy ở cổng 4000 trên máy host, bản debug có thể dùng `http://10.0.2.2:4000` cùng `TICHSAN_MOBILE_DEV_HTTP=1`. Bản phân phối yêu cầu HTTPS.
3. Chạy `pnpm --filter @tichsan/mobile android` với Android SDK và JDK 17 đầy đủ có `jlink`, hoặc `pnpm --filter @tichsan/mobile ios` trên macOS có Xcode. Dùng bản native vì kho dữ liệu dùng SQLCipher và Face ID cần cấu hình native. Để thử trên thiết bị qua EAS, liên kết dự án Expo và dùng profile `development` trong `apps/mobile/eas.json`. [Expo SQLite](https://docs.expo.dev/versions/v55.0.0/sdk/sqlite/) · [Expo SecureStore](https://docs.expo.dev/versions/v55.0.0/sdk/securestore/).
4. Đăng nhập trực tuyến bằng email đã xác minh và mật khẩu. Nhập mã 2FA khi tài khoản yêu cầu. Bật mở khóa sinh trắc học trong tab **Cá nhân** sau khi đăng ký Face ID hoặc vân tay mức bảo mật cao trên thiết bị.

Kho SQLCipher chứa ảnh chụp, phiên mobile và hàng đợi. Khóa mã hóa dùng SecureStore dành riêng cho thiết bị. Khi bật sinh trắc học, thiết bị yêu cầu xác thực để mở kho sau khi app chạy nền. Nếu hệ điều hành vô hiệu hóa khóa vì dữ liệu sinh trắc bị thay đổi, người dùng có thể xóa kho cục bộ rồi đăng nhập lại. Bản nháp chưa gửi sẽ mất khi xóa kho.

Bản Android dùng bản vá Foojay 1.0.0 cho React Native 0.83.10 để tương thích Gradle 9 khi cấu hình Java toolchain. [Theo dõi bản vá upstream](https://github.com/reactwg/react-native-releases/issues/1349).

Prebuild trên Windows dùng thư mục CMake ngắn trong project để tương thích giới hạn 260 ký tự của Ninja. Nếu đã có thư mục Android sinh từ cấu hình cũ, chạy lại `pnpm --filter @tichsan/mobile exec expo prebuild --platform android` trước khi build. [Giới hạn đường dẫn trên Windows](https://docs.expo.dev/troubleshooting/windows-long-paths/).

## Đồng bộ và thông báo

- Mobile gửi các thay đổi đang chờ, sau đó lấy ảnh chụp mới từ cùng sổ cái với web. Việc đồng bộ tự kích hoạt khi mở ứng dụng, có kết nối trở lại và định kỳ khi app đang mở. Kéo để làm mới hoặc bấm **Đồng bộ ngay** để thử thủ công. Số dư hiển thị theo giao dịch đã được API xác nhận.
- Thay đổi giữ nguyên UUID qua lần gửi lại. API ghi giao dịch và xác nhận UUID trong cùng một transaction PostgreSQL. Nếu mất phản hồi sau khi ghi, lần gửi lại trả về ID giao dịch đã áp dụng. Kho cục bộ giữ hàng đợi qua lần khởi động lại.
- Sửa hoặc xóa dựa trên ID phiên bản đã tải. Khi web đã đổi giao dịch, mobile hiển thị bản hiện tại và giữ bản nháp để người dùng quyết định. Áp dụng bản nháp lên phiên bản mới tạo một UUID mới. Khi giao dịch gốc đã bị xóa, người dùng có thể giữ trạng thái máy chủ.
- Sau khi liên kết dự án EAS, đặt `EXPO_PUBLIC_EAS_PROJECT_ID`, cấu hình FCM v1 và tệp Android dành cho ứng dụng, cấu hình APNs cho iOS rồi build lại. Trên API, đặt `EXPO_PUSH_ENABLED=true` và cấu hình `EXPO_PUSH_ACCESS_TOKEN` nếu đã bật bảo mật token Expo. Người dùng cấp quyền trong tab **Cá nhân**. Thay đổi giao dịch gửi thông báo chung tới các phiên mobile đã đăng ký của cùng tài khoản trên thiết bị khác. API lưu hàng đợi gửi, kiểm tra biên nhận Expo và loại thiết bị đã hủy đăng ký. [Expo Notifications](https://docs.expo.dev/versions/v55.0.0/sdk/notifications/) · [Expo Push tickets và receipts](https://docs.expo.dev/push-notifications/sending-notifications/).

## Kiểm thử

- `pnpm test:mobile` kiểm tra lưu hàng đợi, gửi lại sau khi mất phản hồi, xử lý xung đột, phiên hết hạn và ảnh chụp sai workspace.
- `pnpm test:integration` chạy trên PostgreSQL riêng đã migrate. Các ca Phase 5 dùng API thực và client mobile để kiểm tra đồng bộ hai chiều, số dư, gửi lặp, sửa và xóa cạnh tranh, xoay phiên, cách ly tài khoản và hàng đợi thông báo. Phản hồi dịch vụ Expo được mô phỏng trong ca thông báo.
- `pnpm build:mobile` xuất bundle JavaScript Android và iOS. Để nghiệm thu trên thiết bị, kiểm tra đăng nhập, bật sinh trắc học rồi đưa app về nền, khởi động lại khi ngoại tuyến và gửi thay đổi sau khi mở mạng. Với hai thiết bị cùng tài khoản, sửa giao dịch từ web để kiểm tra thông báo FCM/APNs và xác nhận thiết bị tài khoản khác không nhận thông báo.

Bản APK debug x86_64 đã được cài trên Android Emulator. Ca kiểm thử dùng API thật để tải ví 100.000 ₫, ghi khoản chi 25.000 ₫ khi mất mạng, khởi động lại và xác nhận bản nháp còn trong kho mã hóa. Sau khi khôi phục kết nối, web và mobile cùng hiển thị 75.000 ₫ với đúng một khoản chi. Ứng dụng cũng đã kiểm tra được trạng thái thiết bị chưa đăng ký sinh trắc học. Mở khóa sinh trắc học trên thiết bị thật, bản native iOS và việc nhận push FCM/APNs cần được nghiệm thu tại môi trường có thiết bị và cấu hình tương ứng.
