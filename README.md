# TichSan – Wealth Management

TichSan là monorepo quản lý tài chính cá nhân, hướng tới thị trường Việt Nam. Bản hiện tại có ví, giao dịch, tài sản, khoản nợ, dashboard, danh mục đầu tư, kế hoạch tích sản, mục tiêu, công cụ tính, gói Premium và quản trị thanh toán.

## Đăng nhập Google

Web hỗ trợ Google và email/mật khẩu trên cùng tài khoản. Xem [hướng dẫn cấu hình](docs/google-sign-in.md) để đăng ký URI callback và thay khóa.

## Chạy trên máy phát triển

Yêu cầu Node.js 24, pnpm 10.34.0 và Docker Compose. Có thể dùng PostgreSQL và SMTP cục bộ sẵn có. Nếu cổng 5432 đang dùng, đặt `POSTGRES_PORT` và cập nhật cùng cổng trong `DATABASE_URL`.

1. Nếu chưa có `.env`, sao chép `.env.example` thành `.env`. Nếu đã có, giữ cấu hình hiện tại và bổ sung biến còn thiếu từ mẫu. Tạo riêng từng giá trị cho `POSTGRES_PASSWORD` và `AUTH_ENCRYPTION_KEY` bằng lệnh dưới đây. Điền mật khẩu PostgreSQL vào `DATABASE_URL`.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. Khởi động cơ sở dữ liệu và hộp thư phát triển, cài phụ thuộc rồi áp migration.

   ```sh
   docker compose up -d
   pnpm install --frozen-lockfile
   pnpm db:generate
   pnpm db:migrate
   pnpm --filter @tichsan/api build
   ```

3. Mở hai terminal. Chạy `pnpm --filter @tichsan/api start` và `pnpm --filter @tichsan/web dev`. Mở [TichSan](http://localhost:3000). Sau khi đăng ký, mở [Mailpit](http://localhost:8025) để nhận liên kết xác minh. Web gọi cùng origin qua Next.js. Nếu đổi hostname, cập nhật `APP_ORIGIN` và mở đúng origin đó trong trình duyệt.
4. Tài liệu API có ở [Swagger UI](http://localhost:3000/api/docs) khi bật `ENABLE_API_DOCS` và API chạy trong môi trường phát triển. Để tạo tài khoản phát triển có email xác minh sẵn, đặt `ALLOW_DEV_SEED=true` và `DEV_SEED_PASSWORD` tối thiểu 12 ký tự, chạy `pnpm db:seed`, rồi đăng nhập bằng `dev@tichsan.test`.

## Kiểm tra

```sh
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:extensions
pnpm test:mobile
pnpm test:mobile-personal
```

Integration test cần `TICHSAN_TEST_DATABASE_URL` trỏ tới database kiểm thử riêng đã được migrate. Suite khởi động NestJS trên cổng ngẫu nhiên và tự tạo SMTP receiver trên loopback. Chạy `pnpm build` trước integration test để tạo `apps/api/dist`.

Để chạy `pnpm test:browser`, khởi động web và API với database thử nghiệm riêng có seed. Đặt `TICHSAN_BROWSER_EMAIL=dev@tichsan.test` và `TICHSAN_BROWSER_PASSWORD` theo mật khẩu seed trong terminal chạy test. Cài Chromium bằng `pnpm --filter @tichsan/web exec playwright install chromium` hoặc trỏ `TICHSAN_BROWSER_EXECUTABLE` đến Chrome cục bộ. Test dùng `http://localhost:3000` mặc định và cho phép đổi qua `TICHSAN_BROWSER_URL`.

`pnpm test:finance-browser` dùng cùng cấu hình và tạo ví, giao dịch, tài sản, khoản nợ, nên cần tài khoản thử nghiệm chưa có dữ liệu tài chính.

`pnpm --filter @tichsan/web test:auth-browser` dùng cùng cấu hình tài khoản thử nghiệm để kiểm tra chuyển khỏi trang đăng nhập/đăng ký khi đã đăng nhập, tab mới, Back/Forward, gia hạn phiên, đăng xuất, phiên bị thu hồi và thử lại khi API gián đoạn. Bài này chỉ thay đổi phiên đăng nhập của tài khoản thử.

`pnpm test:planning-browser` dùng cùng cấu hình để tạo ví đầu tư, danh mục, kế hoạch và mục tiêu qua API và giao diện. Dùng tài khoản thử nghiệm với ít nhất một vị trí ví còn trống và chưa chạy kịch bản Phase 3.

`pnpm test:billing-browser` kiểm tra catalog, quyền truy cập và giao diện quản trị theo cấu hình trong [Phase 4](docs/phase-4.md). Bộ tích hợp kiểm tra webhook payOS bằng HTTP loopback có chữ ký, cùng PostgreSQL kiểm thử.

## Vận hành Phase 7

Có công cụ backup/restore kèm đối soát dữ liệu, bảo trì theo lô, metrics và bộ kiểm thử tải/phục hồi. [Hướng dẫn Phase 7](docs/phase-7.md)

## Staging Docker và HTTPS

Chạy `pnpm staging:build`, `pnpm staging:init`, `pnpm staging:up` để mở staging tại https://localhost:8443. Dùng `pnpm staging:check` để kiểm tra TLS và API, `pnpm staging:load` để đo tải qua Nginx/HTTPS. [Hướng dẫn và kết quả staging](docs/staging.md).

## Mở rộng từ Finora và dữ liệu quản trị mẫu

Sau khi build và nâng staging bằng `pnpm staging:up`, chạy `pnpm staging:demo` rồi `pnpm staging:finance-demo` để tạo bộ 8 người dùng Free/Premium, lịch sử đăng ký/thanh toán và dữ liệu tài chính mẫu. Hai lệnh giữ dữ liệu đã tạo khi chạy lại; thông tin đăng nhập nằm trong `.local/staging/demo-accounts.json`.

Mở `/admin/billing` để tìm người dùng, cấp/thu hồi Premium và lọc dữ liệu mẫu. Mở `/cashflow`, `/budgets`, `/categories`, `/recurring`, `/quick-entry`, `/jars` để thử các module bổ sung. [Đối chiếu chức năng và giới hạn](docs/finora-comparison.md), [kết quả kiểm chứng](docs/finora-results.json).

Android/iOS cũng có các màn hình tài chính mới cùng hàng đợi offline và xử lý xung đột: [hướng dẫn mobile mở rộng](docs/mobile-personal.md).

## Tài liệu

Chức năng [cho vay và thu hồi gốc/lãi](docs/lending.md) nằm tại **Vay và cho vay** (`/debts`), dùng API/sổ cái chung và giữ nguyên tài sản ròng khi chuyển tiền giữa ví với khoản phải thu.

1. [Product requirements](docs/01-prd.md)
2. [Kiến trúc hệ thống](docs/02-architecture.md)
3. [ERD](docs/03-erd.md)
4. [Database schema](docs/04-database.md)
5. [API specification](docs/05-api.md)
6. [UI sitemap](docs/06-ui-sitemap.md)
7. [User flow](docs/07-user-flow.md)
8. [Project structure](docs/08-project-structure.md)
9. [Roadmap](docs/09-roadmap.md)
10. [Security checklist](docs/10-security-checklist.md)

Xem [hướng dẫn staging và production](docs/production.md), [Phase 1](docs/phase-1.md), [Phase 2](docs/phase-2.md), [Phase 3](docs/phase-3.md), [cấu hình thanh toán Phase 4](docs/phase-4.md) và [ứng dụng Android/iOS Phase 5](docs/phase-5.md). Đăng nhập Google và Apple cần adapter từ `apps/api/src/identity-provider.ts`, ứng dụng được đăng ký và thông tin callback tại môi trường đích. FIRE, trợ lý AI theo quota, workspace gia đình và báo cáo nâng cao được triển khai trong [Phase 6](docs/phase-6.md). AI cần cấu hình nhà cung cấp trước khi sử dụng.
