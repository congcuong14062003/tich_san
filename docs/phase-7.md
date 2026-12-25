# Phase 7 · Kiểm chứng vận hành

Phase này bổ sung công cụ backup/restore và bảo trì, kiểm thử tải API, rà soát phụ thuộc, quyền database, thông tin lỗi và cấu hình triển khai. Các kết quả đo trong tài liệu thuộc máy local với PostgreSQL và API loopback.

## Sao lưu và khôi phục

Cài PostgreSQL client cùng major version với server và chạy pnpm db:generate. PG_BIN trỏ đến thư mục chứa pg_dump, pg_restore và psql nếu các chương trình chưa có trong PATH. DATABASE_URL là kết nối nguồn. Công cụ dùng biến môi trường libpq để truyền thông tin xác thực tới chương trình PostgreSQL. Cấu hình chứng chỉ bằng PGSSLROOTCERT, PGSSLCERT, PGSSLKEY hoặc các tham số tương ứng của URL và chọn chế độ TLS phù hợp môi trường.

Chạy pnpm ops:backup /duong-dan/tichsan.dump để tạo archive cùng manifest .json. Hai tiến trình không được ghi cùng một tên backup. Công cụ giữ transaction RepeatableRead, xuất snapshot cho pg_dump và tính số dòng cùng SHA-256 nội dung từng bảng trong cùng snapshot. Manifest chứa schema và hash file. Đường dẫn backup đã tồn tại sẽ được từ chối. Công cụ bảo vệ file bằng quyền owner đọc/ghi trên hệ điều hành hỗ trợ quyền này.

Dùng kho lưu trữ được mã hóa và phân quyền cho archive cùng manifest. Backup chứa dữ liệu cá nhân và các secret đã mã hóa trong database. Manifest và archive cần được bảo vệ cùng nhau vì checksum kiểm tra tính toàn vẹn của cặp file đã tin cậy. Khóa AUTH_ENCRYPTION_KEY phải được bảo quản độc lập để giải mã 2FA. [PostgreSQL pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html).

Tạo database đích rỗng, đặt RESTORE_DATABASE_URL rồi chạy pnpm ops:restore /duong-dan/tichsan.dump /duong-dan/deleted-users.json. File deleted-users.json chứa mảng UUID tài khoản cần xóa sau thời điểm backup, lấy từ sổ yêu cầu xóa được lưu ngoài vòng quay backup. Mảng rỗng biểu thị đã đối soát và không có yêu cầu xóa cần áp dụng. Đích có bảng public sẽ bị từ chối.

Restore kiểm tra hash file, phục hồi bằng single transaction với exit-on-error, kiểm tra số dòng, digest từng bảng, cấu trúc cột và chữ ký ràng buộc. Các biểu thức CHECK được lưu trong manifest để rà soát, chữ ký tự động đối chiếu tên, loại và trạng thái đã validate. PostgreSQL có thể viết lại các phép cast tương đương khi tạo lại CHECK nên biểu thức văn bản được giữ cho người vận hành kiểm tra. Archive đã xác minh chứa DDL gốc và pg_restore kiểm tra ràng buộc khi nạp dữ liệu. [PostgreSQL pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html).

Sau khi khớp dữ liệu gốc, công cụ áp dụng danh sách xóa, xóa toàn bộ phiên và email token đã phục hồi, chuyển AI request đang PENDING sang FAILED. Người dùng đăng nhập lại sau khi hệ thống được mở. Restore thất bại giữ database đích để điều tra. Dùng đích rỗng mới khi chạy lại.

Trước khi định tuyến, đối soát thanh toán và các thay đổi ngoài database sau thời điểm backup, cấp lại quyền role runtime và thử đăng nhập 2FA, đọc số dư cùng kiểm tra quyền workspace. Giữ push và tác vụ gửi ra ngoài ở trạng thái tắt trong lúc diễn tập. PITR, kho backup ngoài máy và lịch lưu giữ được cấu hình theo hạ tầng đích.

Công cụ fingerprint hiện đọc từng bảng vào bộ nhớ để đối soát. Đo thời gian, dung lượng và bộ nhớ với bản sao dữ liệu có kích thước thực tế trước khi dùng cho database lớn. Transaction backup có timeout 15 phút. Việc quét dữ liệu và giữ snapshot cần được đưa vào lịch vận hành.

## Quyền và bảo trì

Role migration và role runtime là hai login riêng. Chạy infra/runtime-role.sql bằng psql với biến migration_role và runtime_role sau mỗi lần migrate. Script cấp quyền DML, sequence và schema usage cho runtime, thu hồi tạo đối tượng public từ PUBLIC và chặn runtime sửa/xóa audit_logs. Cấu hình role runtime với NOSUPERUSER, NOCREATEDB và NOCREATEROLE bằng công cụ quản lý secret của môi trường.

Chạy pnpm ops:maintenance 1000 theo lịch của môi trường vận hành. Mỗi lần xóa tối đa 1.000 rate limit hết hạn, 1.000 email token hết hạn và 1.000 phiên đã hết hạn/thu hồi quá 30 ngày. FOR UPDATE SKIP LOCKED cho phép nhiều worker tránh chờ cùng bản ghi. Lịch này có thể thay đổi theo chính sách lưu giữ thực tế.

## Theo dõi và phát hành

API trả X-Request-Id do máy chủ tạo. HTTP_LOG_ENABLED=true ghi method, status, thời gian và request ID. Log được tối thiểu hóa để tránh lưu URL/query, token, email và payload tài chính. Lỗi nội bộ trả INTERNAL_ERROR cùng mã request để tra cứu.

GET /api/v1/health/live kiểm tra tiến trình. GET /api/v1/health/ready kiểm tra kết nối database. GET /api/v1/health/metrics yêu cầu Authorization Bearer với OPS_METRICS_TOKEN riêng ít nhất 32 ký tự, mặc định tắt khi thiếu token. Metrics gồm uptime, tổng request, số lỗi 5xx và tổng thời gian xử lý. Đây là bộ đếm trên từng instance, reset khi khởi động lại.

Giám sát readiness, lỗi 5xx, tăng đột biến 429, thời gian request, lỗi SMTP và kết quả job backup/restore. Giữ metrics trên mạng quản trị. Nginx ghi đè các header forwarded cho đường đi một proxy tới API và có timeout proxy. [Express proxy trust](https://expressjs.com/en/guide/behind-proxies/).

Compose production bổ sung init, no-new-privileges, bỏ capabilities của các container ứng dụng, thời gian graceful shutdown và giới hạn log. Dùng tài khoản/khóa dịch vụ riêng cho staging. Chạy CI, build image theo commit bất biến, kiểm tra cấu hình Compose với secrets tại môi trường đích, migrate rồi kiểm tra health qua TLS trước khi chuyển lưu lượng. Rollback ứng dụng về image trước khi schema vẫn tương thích. Restore/PITR tạo instance đích riêng khi cần phục hồi dữ liệu.

## Các lệnh nghiệm thu

- pnpm audit --prod kiểm tra phụ thuộc production theo advisory hiện tại.
- pnpm build, pnpm lint, pnpm typecheck, pnpm test, pnpm test:integration và pnpm test:mobile kiểm tra hồi quy.
- pnpm build:mobile xác nhận bundle Android/iOS sau cập nhật thư viện.
- pnpm test:ops cần TICHSAN_OPS_ADMIN_URL trỏ đến PostgreSQL thử nghiệm với quyền CREATEDB và CREATEROLE. Test tạo ba database có tên ngẫu nhiên và một role NOLOGIN dùng riêng, sau đó dọn các fixture này.
- OPS_REPORT_FILE nhận đường dẫn JSON kết quả đo. OPS_LOAD_P95_MS đặt ngưỡng p95 của workload local, mặc định 5.000 ms.

Workload local có 150 request, concurrency 8, gồm 20 chuyển tiền gửi hai lần, 100 truy vấn đọc và 10 truy vấn bị từ chối do sai tài khoản. Test kiểm tra số dư, số giao dịch, bút toán cân bằng và lỗi trả về. Sau backup, test restore database mới, đăng nhập với 2FA, đối soát số dư, từ chối token cũ và tài khoản khác. Lần restore thứ hai kiểm tra xóa tài khoản sau backup. Test cũng từ chối archive bị đổi nội dung và từ chối ghi đè database đích đã có dữ liệu.

## Kết quả kiểm chứng local

Lần chạy cuối ngày 24/12/2026 dùng Node 24, PostgreSQL 18, API NestJS loopback và Chrome headless. Không gọi nhà cung cấp thanh toán, AI hoặc push trong bài đo.

| Hạng mục | Kết quả |
|---|---|
| Workload API | 150 request, concurrency 8, p50 17 ms, p95 107 ms, 236 request/giây trong workload ngắn |
| Cách ly | 10 truy vấn sai tài khoản bị từ chối đúng, không có lỗi ngoài dự kiến |
| Ledger và retry | 20 giao dịch chuyển tiền, gửi lại 20 lần, chỉ ghi 20 giao dịch, số dư và bút toán cân bằng |
| Backup | 40 bảng, 119.557 byte, 441 ms |
| Restore | Đối soát đủ 40 bảng, 471 ms, vô hiệu hóa 3 phiên, đăng nhập lại bằng 2FA và đọc đúng số dư |
| Xóa sau restore | Đối soát rồi áp dụng danh sách xóa, xóa 1 tài khoản, 820 ms |
| Giới hạn vận hành | Runtime ghi audit được, sửa/xóa audit và tạo bảng bị chặn; metrics thiếu token bị chặn; lỗi database trả 500 không lộ truy vấn |
| Hồi quy | 15 unit, 11 integration, 4 mobile và 5 browser test qua, gồm quản trị thanh toán với 2FA |
| Phụ thuộc production | pnpm audit trả 0 advisory trên 855 dependency tại thời điểm chạy |
| Build | Web/API, lint, typecheck và bundle Expo Android/iOS qua |

Docker/TLS và tải qua container đã được kiểm chứng ở lần triển khai tiếp theo, xem [kết quả staging](staging.md). Bảng trên giữ số đo loopback ban đầu của Phase 7. Các workflow đã cập nhật nhưng chưa được thực thi trên GitHub trong phiên này.

Các số đo local cung cấp đường cơ sở cho bộ kiểm thử. Quy mô người dùng, RPO/RTO, đường truyền, dữ liệu lớn, dịch vụ thanh toán/AI/push và TLS thực tế cần được nghiệm thu trên staging.
