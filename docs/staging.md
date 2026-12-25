# Staging Docker cục bộ

Môi trường này dùng image build từ Dockerfile của dự án, NODE_ENV=production, Nginx HTTPS, PostgreSQL 18 và SMTP Mailpit bắt buộc STARTTLS. Project Compose là tichsan_staging, volume database riêng. Chỉ công bố HTTPS 127.0.0.1:8443, HTTP redirect 127.0.0.1:8080 và hộp thư 127.0.0.1:8026. API, web và PostgreSQL không publish cổng ra host.

## Chạy trên máy

Cần Node 24, pnpm 10 và Docker engine đang chạy. Trên Windows, runner nhận đường dẫn Docker Desktop cài theo user mặc định. Đặt DOCKER_PATH nếu cài nơi khác. Không cần đổi PATH toàn máy. Runner thêm thư mục Docker CLI vào PATH của tiến trình con để credential helper hoạt động.

Chạy tại thư mục gốc dự án.

```powershell
pnpm staging:build
pnpm staging:init
pnpm staging:up
pnpm staging:docker-check
pnpm staging:check
pnpm staging:load
pnpm staging:restart-check
pnpm staging:status
```

Web chạy tại [HTTPS staging](https://localhost:8443), hộp thư tại [Mailpit](http://localhost:8026). HTTP 8080 chuyển 308 sang HTTPS và giữ path/query. Header proxy giữ port của Host cho origin staging.

staging:init tạo secrets tại .local/staging/secrets.env và CA dùng riêng tại .local/staging/ca. Chứng chỉ server 14 ngày cùng CA public nằm trong .local/staging/tls. Khóa CA không mount vào dịch vụ ứng dụng. Node API chỉ nhận CA public để xác thực Mailpit. Khóa 2FA và credential database độc lập với development.

CA cục bộ chưa được thêm vào trust store của Windows hoặc trình duyệt. Trình duyệt có thể cảnh báo issuer chưa tin cậy khi mở lần đầu. Các bài kiểm tra và k6 nạp CA public trực tiếp, bật xác thực chứng chỉ và hostname đầy đủ. Không dùng insecureSkipTLSVerify hoặc NODE_TLS_REJECT_UNAUTHORIZED=0.

Có thể kiểm tra từ terminal bằng CA public của môi trường.

```powershell
curl.exe --cacert .local/staging/tls/ca.pem https://localhost:8443/api/v1/health/ready
```

staging:check tạo hai tài khoản thử ngẫu nhiên, đăng ký và xác minh email qua API, đăng nhập web/mobile, tạo hai ví cùng 24 giao dịch thu chi bằng API thật. Thông tin đăng nhập nằm ở .local/staging/fixtures.json, không commit hoặc đưa vào artifact. Mỗi lần chạy check tạo fixture mới. Đọc owner.email và owner.password để đăng nhập dữ liệu đã kiểm tra.

Các lệnh quản lý giữ dữ liệu để anh xem sau kiểm thử.

```powershell
pnpm staging:stop
pnpm staging:up
```

Database dùng volume tồn tại qua restart. Không xóa volume khi muốn giữ dữ liệu. Nếu dựng lại từ đầu, giữ secrets tương ứng với volume cũ hoặc tạo project/volume mới. Init giữ nguyên secrets và chứng chỉ đã có để tránh vô hiệu hóa ciphertext 2FA. Khi chứng chỉ hết hạn, cần cấp lại leaf bằng CA hiện có và restart Nginx, Mailpit cùng API. Chưa cấu hình tự động gia hạn cho CA cục bộ.

## Kiểm tra Docker và TLS

Migration dùng tichsan_migrator. API kết nối bằng tichsan_runtime không có quyền tạo role/database hoặc DDL, bị thu hồi sửa/xóa audit. Job permissions chạy sau migration và trước API. Runner ép cấu hình staging từ secrets.env cho tiến trình Compose, tránh biến DATABASE_URL hoặc provider key của terminal trỏ nhầm sang môi trường khác. API/web chạy uid 1000, bỏ Linux capabilities, bật no-new-privileges và giới hạn tài nguyên. API dùng tối đa 2 CPU/1,5 GiB, database 2 CPU/1 GiB, web 1 CPU/768 MiB và Nginx 1 CPU/256 MiB.

staging:check kiểm tra handshake TLS 1.2 và 1.3, issuer và hạn chứng chỉ, từ chối hostname khác và CA chưa tin cậy, HTTP redirect, Secure/HttpOnly/SameSite/Path của cookie, CSRF, phiên đã logout, cách ly hai workspace, metrics cần token, đăng ký/xác minh email thông qua SMTP STARTTLS. Đây là kiểm tra cấu hình và luồng hoạt động. Bài này không thay thế pentest hoặc quét toàn bộ CVE của image hệ điều hành.

Cấu hình Nginx dùng template với APP_ORIGIN, được thay thế khi container khởi động. Tham khảo [Nginx HTTPS](https://nginx.org/en/docs/http/configuring_https_servers.html), [Mailpit STARTTLS](https://mailpit.axllent.org/docs/configuration/smtp/) và [Docker Compose cho staging/production](https://docs.docker.com/compose/how-tos/production/).

## Kịch bản tải và cách đọc kết quả

staging:load dùng image k6 được khóa digest trong scripts/staging-load.cjs, đọc token fixture và chạy qua cổng HTTPS công bố trên host. Windows dùng host.docker.internal:8443, Linux dùng host network với localhost:8443. Cả hai đi qua Nginx TLS rồi tới API và PostgreSQL thật. CA và tên máy chủ được xác thực trong k6.

Kịch bản đọc tăng từ 5 lên 25 lượt/giây trong 30 giây, lên 50 trong 60 giây tiếp, lên 75 trong 60 giây, giảm về 0 trong 30 giây cuối. 10% đọc HTML trang đăng nhập Next.js, 35% đọc dashboard, 25% đọc ví, 10% đọc lịch sử, 10% đồng bộ và 10% kiểm tra workspace bằng tài khoản khác với 404 dự kiến. Bài đo HTML không chạy JavaScript trình duyệt hoặc tải toàn bộ asset. Có sẵn 50 VU và tối đa 100 VU để giữ arrival rate.

Một writer bắt đầu từ giây 65 để tôn trọng giới hạn IP 60 thao tác ghi/phút sau bước tạo fixture. Writer thực hiện 20 chuyển tiền, mỗi lần gửi lại cùng operation key, nghỉ 3 giây. Bộ kiểm tra đối soát lại số dư, số giao dịch, mobile receipt và tổng bút toán sau tải. Tải ghi cao hơn giới hạn sẽ được ghi nhận là 429 theo chính sách hiện có.

Ngưỡng nghiệm thu tạm thời gồm lỗi ngoài dự kiến bằng 0, không bỏ iteration, read p95 dưới 1.000 ms, read p99 dưới 2.000 ms, HTML web p95 dưới 1.500 ms/p99 dưới 3.000 ms, write p95 dưới 2.000 ms và 20 giao dịch chỉ ghi một lần. [k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/).

Sau bài đo, runner gửi thêm 125 lần đăng nhập sai với email ngẫu nhiên và header forwarded khác nhau, kiểm tra giới hạn IP vẫn từ chối. Burst phải hoàn thành dưới 60 giây và có ít nhất 5 yêu cầu bị chặn, xét cả trường hợp đi qua hai cửa sổ cố định 60 yêu cầu/phút. Có thể chạy riêng bằng pnpm staging:rate-check. Bài này tách khỏi số đo tải. Các thao tác ghi từ cùng IP có thể bị 429 trong tối đa một phút sau bước này.

Báo cáo nằm tại .local/staging/checks.json và .local/staging/results. verification.json tóm tắt latency và đối soát, load-summary.json chứa toàn bộ metric k6, resources.json lấy mẫu CPU/RAM container 15 giây/lần, rate-limit.json ghi kết quả giới hạn IP. docker.json kiểm tra trạng thái và cấu hình container thực tế, restart.json đối chiếu phiên/số dư trước và sau restart API. Chỉ các báo cáo này được giữ làm artifact trong workflow Docker staging verification. Workflow có thể chạy thủ công trên GitHub sau khi mã đã được đẩy lên repository.

## Kết quả nghiệm thu ngày 24/12/2026

Bài tải cuối chạy 3 phút bằng k6 2.4.0 trên Docker Desktop Linux, qua cổng HTTPS 8443 công bố trên host. Docker VM có 20 CPU và khoảng 15,5 GiB RAM; giới hạn từng dịch vụ như trên. [Báo cáo đo và kiểm chứng](staging-results.json) lưu số liệu cùng image ID, không chứa mật khẩu/token hoặc khóa riêng.

| Hạng mục | Kết quả |
|---|---|
| Build và Docker | Image build thành công; 7 service đúng vòng đời; migrate/permissions exit 0; API/web uid 1000; cổng database riêng |
| TLS | TLS 1.2/1.3 qua; CA và hostname sai bị từ chối; HTTP chuyển 308 sang HTTPS; không tắt xác thực chứng chỉ |
| Luồng tài khoản | Hai đăng ký/xác minh qua SMTP STARTTLS, cookie an toàn, CSRF, logout và cách ly workspace đều qua |
| Tổng request k6 | 7.614 trong 3 phút, gồm 800 trang HTML; arrival rate cao nhất 75 lượt đọc/giây |
| Latency API đọc | p95 31,96 ms, p99 92,71 ms |
| Latency HTML web | p95 33,71 ms |
| Latency ghi | p95 355,60 ms |
| Lỗi và bỏ tải | 0 lỗi ngoài dự kiến, 0 dropped iteration; tất cả threshold qua |
| Chuyển tiền và retry | 20 giao dịch mới, 20 lần gửi lại, số dư đối soát khớp và ledger cân bằng |
| Cách ly trong tải | 734 truy vấn sai tài khoản bị từ chối đúng |
| Giới hạn IP | Probe riêng 125 yêu cầu trong 6.187 ms, 65 bị chặn; header forwarded giả không vượt giới hạn |
| Restart API | Readiness trở lại sau 2.813 ms, phiên và số dư giữ nguyên |
| Mẫu tài nguyên | API đỉnh CPU lấy mẫu 51,5% một core/RAM 133,3 MiB; web 19,1%/133,4 MiB; PostgreSQL 13,39%/88,49 MiB |

Số CPU/RAM trên là đỉnh lấy mẫu 15 giây/lần, có thể bỏ qua burst ngắn. Bài đọc API ban đầu cũng đã qua, sau đó mở rộng thêm HTML web cho bài đo cuối. Probe giới hạn IP được kiểm tra riêng sau khi sửa phép thử để chấp nhận việc đi qua hai cửa sổ cố định; chính sách rate limit của API giữ nguyên.

Workflow Docker staging verification đã được thêm để chạy lại build, Docker, TLS, load và restart trên GitHub. Chưa thực thi workflow trên GitHub trong phiên triển khai này.

## Bản mở rộng đối chiếu Finora

Đã nâng image và migrate dữ liệu cho bộ quản trị người dùng/đăng ký, ngân sách, danh mục thu chi, lịch định kỳ, ghi nhanh, 6 hũ và các nghiệp vụ liên quan. Xem [đối chiếu và cách tạo dữ liệu mẫu](finora-comparison.md), [báo cáo kiểm chứng bản mở rộng](finora-results.json). Bảng tải ở trên là mốc đo trước bản mở rộng; không coi đó là kết quả đo lại image mới.

`pnpm staging:up` khởi động lại Nginx sau khi các service sẵn sàng, rồi chạy `nginx -t`. Bước này áp dụng template được mount và làm mới upstream sau khi container ứng dụng được thay thế. Tuyến upload hóa đơn cho phép tối đa 2 MiB ở proxy; API giới hạn nội dung ảnh 1 MiB, các tuyến JSON thông thường giữ giới hạn riêng.

## Phạm vi kết quả

Đây là staging cục bộ với dữ liệu thử được ghi qua API trên database riêng. Image hiện dùng chung cho web/API/migration và còn chứa dependency build/mobile, dung lượng khoảng 2,3 GB chưa nén. Cần tách hoặc thu gọn runtime image trước khi tối ưu dung lượng phát hành. Kết quả đo có Nginx, TLS, network Docker, application runtime và PostgreSQL thật. Dung lượng fixture nhỏ và các container chia sẻ máy vật lý với load generator nên số đo không quy đổi thành sức chứa production.

Để nghiệm thu staging Internet, cần máy chủ và tên miền cụ thể, chứng chỉ CA công cộng, SMTP/provider sandbox và máy phát tải riêng. Khi có hạ tầng, chạy lại cùng các ngưỡng theo SLO đã thống nhất với dữ liệu có kích thước thực tế. Chưa mở payOS, AI hay Expo push trong môi trường local này.
