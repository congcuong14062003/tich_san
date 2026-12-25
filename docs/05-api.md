# API REST v1

Base path /api/v1. Các thao tác ghi từ web yêu cầu Origin khớp APP_ORIGIN. Endpoint bảo vệ dùng cookie access. Lỗi theo HTTP và JSON từ NestJS. Tài nguyên ngoài tenant trả 404. Dữ liệu phiên và hồ sơ dùng Cache-Control: no-store. Tài liệu OpenAPI có tại /api/docs và /api/openapi.json ở môi trường phát triển khi bật cấu hình.

| Method | Path | Dữ liệu và kết quả |
|---|---|---|
| GET | /health/live, /health/ready | Liveness và readiness PostgreSQL |
| GET | /health/metrics | Bộ đếm instance, Bearer OPS_METRICS_TOKEN riêng ít nhất 32 ký tự, thiếu cấu hình trả 403 |
| POST | /auth/register | email, password, name. 202 |
| POST | /auth/resend-verification, /auth/forgot-password | email. 202 |
| POST | /auth/verify-email | token. 204 |
| POST | /auth/reset-password | token, password. 204 |
| POST | /auth/login | email, password, code tùy theo 2FA. 204 và cookie |
| POST | /auth/refresh, /auth/logout | Quay vòng hoặc hủy phiên. 204 |
| GET, PATCH | /account | Hồ sơ, ngôn ngữ và tiền tệ hiển thị |
| GET | /account/sessions | Phiên đang hoạt động và thiết bị hiện tại |
| DELETE | /account/sessions/:id | Thu hồi phiên của chính mình. 204 |
| POST | /account/password | password, newPassword, code nếu bật 2FA. Hủy phiên cũ. |
| POST | /account/2fa/setup | password. Trả secret để nhập vào ứng dụng xác thực. |
| POST | /account/2fa/enable | code. Trả recoveryCodes dùng một lần. |
| POST | /account/2fa/disable | password, code. 204 |
| GET | /account/export | JSON tải xuống, gồm phạm vi dữ liệu Phase 1 |
| POST | /account/delete | password, code nếu bật 2FA. 204 |
| GET | /workspaces, /workspaces/:id | Workspace có membership |

Mật khẩu từ 12 đến 128 ký tự. Mã TOTP gồm sáu chữ số. Khi cần mã 2FA, login trả 401 với code MFA_REQUIRED. Endpoint ghi áp giới hạn theo IP. Đăng nhập và gửi liên kết áp thêm giới hạn theo tài khoản. Web hiển thị thông báo trung lập khi yêu cầu gửi email.

## Phase 2 — tài chính cá nhân

Các tuyến bên dưới bắt đầu bằng `/api/v1/workspaces/:workspaceId`. Chỉ chủ workspace cá nhân có quyền. Kiểm tra phạm vi áp dụng cho cả đối tượng được tham chiếu trong body và query.

| Method | Path | Yêu cầu và kết quả |
|---|---|---|
| GET, POST | /wallets | Danh sách hoặc tạo từ name, kind, currency, openingMinor, openedOn tùy chọn. |
| PATCH | /wallets/:id | name, archived. Ví có giá trị hoặc tài sản liên kết đang hoạt động không thể lưu trữ. |
| GET, POST | /transactions | GET nhận kind, walletId, debtId, from, to, search, after, limit. POST nhận kind, walletId, destinationWalletId nếu chuyển, amountMinor, occurredOn, requestId và category/note tùy chọn. |
| PATCH, DELETE | /transactions/:id | PATCH thay thế giao dịch từ cùng cấu trúc POST. DELETE hủy giao dịch và trả 204. |
| GET, POST | /assets | Danh sách hoặc tạo từ name, kind, currency và ticker, costMinor, includedWalletId tùy chọn. |
| PATCH | /assets/:id | name, kind, archived và các trường tùy chọn. Tiền tệ giữ theo bản ghi. |
| GET, POST | /assets/:id/valuations | GET trả tối đa 100 định giá gần nhất. POST nhận valueMinor và valuedOn, cập nhật nếu cùng ngày. |
| GET, POST | /debts | Danh sách hoặc tạo từ name, kind, currency, principalMinor và annualRateBps, dueOn tùy chọn. |
| PATCH | /debts/:id | name, kind, archived và annualRateBps, dueOn tùy chọn. |
| POST | /debts/:id/payments | walletId, principalMinor, interestMinor, occurredOn, requestId và note tùy chọn. |
| GET | /dashboard | period tùy chọn. Với custom, cung cấp from và to dạng YYYY-MM-DD. |

Các trường tiền dùng chuỗi đơn vị nhỏ nhất. Ngày nghiệp vụ dùng YYYY-MM-DD theo lịch Việt Nam. Khi số dư không đủ hoặc dùng lại requestId với payload khác, API trả 409. Dữ liệu và quy tắc Phase 2 được mô tả trong [tài liệu Phase 2](phase-2.md).

## Phase 3 — danh mục, kế hoạch và mục tiêu

Những tuyến riêng tư dưới đây bắt đầu bằng `/api/v1/workspaces/:workspaceId`. Path params và đối tượng tham chiếu trong body đều được giới hạn trong workspace cá nhân của phiên.

| Method | Path | Phạm vi |
|---|---|---|
| GET, POST | /portfolios | Danh sách hoặc tạo từ name, walletId, costMethod. |
| GET, PATCH | /portfolios/:id | Tổng giá trị, vị thế, lãi/lỗ, tỷ trọng và hiệu suất. PATCH đổi tên hoặc lưu trữ. |
| POST | /portfolios/:id/holdings | Tạo mã từ ticker, name, kind và targetBps tùy chọn. |
| PATCH | /portfolios/:id/holdings/:holdingId | Cập nhật tỷ trọng mục tiêu targetBps. |
| GET, POST | /portfolios/:id/holdings/:holdingId/prices | Lịch sử giá hoặc ghi priceMinor và valuedOn. |
| GET, POST | /portfolios/:id/trades | Danh sách có cursor after hoặc ghi giao dịch từ holdingId, kind, quantity, grossMinor, feesMinor, taxMinor, occurredOn và requestId. |
| GET, POST | /savings-plans | Danh sách có tiến độ hoặc tạo kế hoạch và giả định dự phóng. |
| PATCH | /savings-plans/:id | Sửa điều kiện kế hoạch hoặc lưu trữ. |
| GET | /savings-plans/:id/projection | Ba kịch bản và sức mua sau lạm phát. |
| GET, POST | /savings-plans/:id/contributions | Danh sách hoặc ghi amountMinor, occurredOn, note tùy chọn và requestId. |
| GET, POST | /goals | Danh sách có tiến độ hoặc tạo mục tiêu. |
| PATCH | /goals/:id | Sửa điều kiện mục tiêu hoặc lưu trữ. |
| GET, POST | /goals/:id/contributions | Danh sách hoặc ghi khoản đóng góp. |

`POST /api/v1/calculations` nhận kind, currency, amountMinor, months, annualBps và các giả định liên quan. Đây là phép tính thuần trên dữ liệu request. Số tiền thực dùng chuỗi integer minor units. quantity và priceMinor của vị thế hỗ trợ chữ số thập phân. Tỷ lệ API dùng basis points. Xem [quy tắc Phase 3](phase-3.md).

## Phase 4 — quyền tính năng và thanh toán

| Method | Path dưới /api/v1 | Nội dung |
|---|---|---|
| GET | /billing/plans | Danh mục công khai và trạng thái kênh checkout. |
| GET | /billing/entitlements | Quyền hiện tại và các kỳ đã xác nhận của tài khoản. |
| GET | /billing/payments, /billing/payments/:id | Lịch sử có cursor before và chi tiết đơn của chính mình. |
| POST | /billing/checkout | planCode, requestKey. Trả đơn và link payOS đã xác minh khi cấu hình kênh. |
| POST | /billing/payments/:id/restore | Đối soát lại với nhà cung cấp để khôi phục giao dịch của tài khoản. |
| POST | /billing/payments/:id/cancel | Hủy link nếu chưa được thanh toán. |
| POST | /billing/webhooks/payos | Nhận sự kiện có chữ ký. |
| GET | /workspaces/:workspaceId/reports/transactions.csv | Yêu cầu quyền báo cáo Premium. Hỗ trợ khoảng ngày from/to. |
| GET | /admin/billing/stats, /plans, /payments, /activity | Tài khoản quản trị có 2FA và quyền đọc. stats hỗ trợ month, payments hỗ trợ before/state. |
| PATCH | /admin/billing/plans/:code | Quyền sửa gói, nhận amountMinor và listed. |
| POST | /admin/billing/payments/:id/record-refund | Quyền ghi nhận hoàn tiền, nhận reference của giao dịch đã chuyển hoàn. |

Các tuyến của người dùng yêu cầu phiên hợp lệ, ngoại trừ catalog và webhook. Webhook dùng xác minh chữ ký theo hợp đồng payOS. Khi đang hết quyền Premium, các tuyến tài chính hiện có giữ quyền đọc và xuất dữ liệu cá nhân, còn việc tạo tài nguyên mới dùng hạn mức Free. [Quy tắc và cấu hình Phase 4](phase-4.md)

## Phase 5 · Mobile

| Method | Path dưới /api/v1 | Nội dung |
|---|---|---|
| POST | /auth/mobile/login | Xác thực email, mật khẩu và 2FA khi cần. Trả token phiên mobile. |
| POST | /auth/mobile/refresh | Xoay token từ token refresh và requestId. Cùng requestId có thể nhận lại kết quả của lần xoay hiện tại. |
| POST | /auth/mobile/logout | Thu hồi phiên mobile từ token refresh. |
| GET | /workspaces/:workspaceId/sync | Tải ảnh chụp nhất quán của workspace cá nhân và tối đa 100 giao dịch gần nhất. |
| POST | /workspaces/:workspaceId/sync/transactions | Gửi requestId và thao tác CREATE, UPDATE hoặc DELETE. Trả APPLIED với transactionId hoặc CONFLICT với bản hiện tại nếu còn. |
| GET, PUT, DELETE | /mobile/push | Đọc trạng thái, đăng ký Expo Push Token hoặc hủy đăng ký phiên hiện tại. |

Native sử dụng bearer token cho các tuyến đã đăng nhập. Xử lý xung đột và số dư dùng sổ cái chung với web. [Hướng dẫn Phase 5](phase-5.md)

## Phase 6

| Method | Path dưới /api/v1 | Nội dung |
|---|---|---|
| POST | /workspaces/:workspaceId/fire | Dự phóng FIRE từ các giả định, yêu cầu quyền FIRE. |
| GET | /workspaces/:workspaceId/reports/advanced | Báo cáo theo from, to, yêu cầu ADVANCED_REPORTS. |
| GET | /workspaces/:workspaceId/reports/advanced.csv | Tải CSV tổng hợp từ cùng bộ số liệu báo cáo. |
| POST | /families | Tạo workspace gia đình từ name. |
| GET | /families/:workspaceId/members | Thành viên và lời mời đang chờ trong phạm vi được cấp. |
| POST | /families/:workspaceId/invitations | Chủ tạo mã mời theo email và role MEMBER hoặc VIEWER. |
| POST | /families/accept | Chấp nhận token bằng tài khoản đúng email đã xác minh. |
| DELETE | /families/:workspaceId/invitations/:id | Chủ thu hồi lời mời. |
| PATCH, DELETE | /families/:workspaceId/members/:userId | Chủ đổi role hoặc xóa thành viên. |
| GET | /assistant/status | Tình trạng kết nối, quota tháng, số lượt đã dùng. |
| GET | /assistant/history | Lịch sử câu trả lời của người đăng nhập, limit tối đa 30. |
| POST | /workspaces/:workspaceId/assistant | question, consent, requestId cho workspace cá nhân. |

Các tuyến tài chính dùng membership của workspace. MEMBER có thể ghi và VIEWER chỉ xem. API dùng entitlement của chủ khi kiểm tra hạn mức tài nguyên gia đình và khóa ghi khi Family hết hạn. Quyền FIRE và quota AI thuộc tài khoản gửi yêu cầu. [Cấu hình và giả định Phase 6](phase-6.md)

## Đồng bộ tài chính cá nhân trên mobile

GET /workspaces/:workspaceId/sync trả thêm personal: tổng quan từng tiền tệ, danh mục, ngân sách kỳ hiện tại, mẫu, lịch, cấu hình, token phiên bản, thao tác gần đây và metadata hóa đơn.

POST /workspaces/:workspaceId/sync/personal nhận requestId, kind, data, entityId và baseVersion/otherVersion tùy nghiệp vụ. Trả APPLIED với result đã lưu hoặc CONFLICT với current { key, version, value }. Chỉ phiên MOBILE được dùng. Retry cùng nội dung trả kết quả cũ; đổi nội dung cùng UUID trả 409 REQUEST_ALREADY_USED. [Hợp đồng và quy tắc xung đột](mobile-personal.md).

## Mở rộng quản trị và tài chính cá nhân

Các tuyến dưới đây giữ phiên, CSRF với cookie web và quyền workspace. JSON trả tiền theo minor unit dạng chuỗi; không cộng gộp khác tiền tệ.

| Method | Path dưới /api/v1 | Nội dung |
|---|---|---|
| GET | /admin/billing/users | search, tier, dataSet ALL/LIVE/DEMO, after; kèm gói đang hiệu lực. |
| GET | /admin/billing/subscriptions | search, status ACTIVE/SCHEDULED/EXPIRED/REVOKED, planCode, dataSet, after. |
| POST | /admin/billing/subscriptions | userId, planCode, days 1–366, reason, requestId UUID. Cấp nối tiếp, retry cùng nội dung trả kỳ cũ. |
| POST | /admin/billing/subscriptions/:id/revoke | reason; thu hồi kỳ chọn, không thực hiện hoàn tiền. |
| GET | /workspaces/:workspaceId/personal/overview | currency, month YYYY-MM; ngân sách, hũ, rủi ro, nghĩa vụ và hạn mức chi dự kiến. |
| GET, POST | /workspaces/:workspaceId/personal/categories | Danh sách hoặc tạo danh mục; PATCH /categories/:id để sửa/ẩn. |
| POST, PATCH | /workspaces/:workspaceId/personal/budgets[/:id] | Tạo/sửa ngân sách; POST /budgets/rebalance để chuyển hạn mức chưa dùng, giữ nguyên tổng. |
| PATCH | /workspaces/:workspaceId/personal/preferences | financialDay, defaultWalletId, tỷ lệ 6 hũ. |
| POST | /workspaces/:workspaceId/personal/alerts/read, /checkin | Đánh dấu cảnh báo hoặc ngày không chi. |
| GET, POST | /workspaces/:workspaceId/personal/templates | Danh sách/tạo mẫu; PATCH /templates/:id, POST /templates/:id/run. |
| GET, POST | /workspaces/:workspaceId/personal/routines | Danh sách/tạo lịch; PATCH /routines/:id, POST /routines/:id/run ghi một kỳ. |
| POST | /workspaces/:workspaceId/personal/reconcile | Cân bằng số dư bằng bút toán điều chỉnh, không ghi thu/chi tiêu dùng. |
| POST | /workspaces/:workspaceId/personal/commands/preview | text; trả đề xuất thao tác, số tiền, ví và danh mục; không ghi sổ. |
| POST | /workspaces/:workspaceId/personal/commands | Xác nhận câu lệnh với requestId và các lựa chọn đã xem trước. |
| POST | /workspaces/:workspaceId/personal/receivables/:id/collect | Thu hồi phần ứng hộ vào ví; giảm tài sản phải thu tương ứng. |
| GET | /workspaces/:workspaceId/personal/actions | Lịch sử thao tác gộp, limit tối đa 100. |
| POST | /workspaces/:workspaceId/personal/actions/:id/undo | Hoàn tác trong 5 phút nếu chưa có sửa đổi/nghiệp vụ phụ thuộc. |
| GET | /workspaces/:workspaceId/transactions/:transactionId/receipt/meta | Metadata ảnh hóa đơn trong workspace. |
| POST | /workspaces/:workspaceId/transactions/:transactionId/receipt | multipart/form-data trường file; PNG/JPEG/WebP tối đa 1 MiB. |
| GET, DELETE | /workspaces/:workspaceId/transactions/:transactionId/receipt | Tải nội dung ảnh có xác thực hoặc xóa ảnh. |

Các tuyến admin đọc yêu cầu BILLING_READ, cấp/thu hồi yêu cầu BILLING_WRITE; mọi tuyến admin giữ yêu cầu 2FA. Bộ lọc dataSet cũng áp dụng cho stats và payments; payments nhận thêm search. Tài khoản dùng chung API ghi vẫn phải được kiểm tra quota Premium, quyền ghi workspace và nguồn tài nguyên. [Đối chiếu và quy tắc tính toán](finora-comparison.md).