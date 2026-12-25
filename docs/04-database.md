# Thiết kế cơ sở dữ liệu

Phase 1 dùng users, user_profiles, user_settings, roles, permissions, role_permissions, sessions, used_refresh_tokens, email_tokens, recovery_codes, workspaces, workspace_members, audit_logs và rate_limits. Schema Prisma là hợp đồng triển khai. UUID dùng cho tài nguyên. Email chuẩn hóa duy nhất. Membership có PK (workspace_id, user_id). Bảng token có digest duy nhất và thời hạn. Xóa tài khoản cascade qua thông tin định danh, phiên, membership và workspace cá nhân. Audit giữ sự kiện không chứa payload nhạy cảm, khóa ngoại actor được xóa liên kết khi tài khoản bị xóa.

| Nhóm | Bảng dự kiến và ràng buộc |
|---|---|
| Sổ cái | wallets, transactions, transaction_entries, transaction_categories, recurring_transactions, budgets. Entries có currency, amount_minor có dấu, wallet_id. Tổng theo currency phải cân bằng khi post. Chuyển nội bộ dùng chung transaction ID. Dùng clearing accounts cho giao dịch bên ngoài. |
| Đầu tư | assets, asset_prices, portfolios, portfolio_transactions, portfolio_snapshots, dividends. Mỗi định giá có timestamp và nguồn. Tiền mặt trong danh mục là wallet, vị thế là asset. Dòng sự kiện mua bán liên kết bút toán sổ cái qua source ID duy nhất. |
| Tích sản và nợ | savings_plans, financial_goals, goal_contributions, debts, debt_payments, net_worth_snapshots. Đóng góp và thanh toán tham chiếu bút toán, tránh tính trùng. |
| Thông báo | notifications, notification_preferences. Deduplicate theo workspace/user, loại và mốc thời gian. |
| Thanh toán | subscription_plans, subscriptions, plan_entitlements, user_entitlements, payments, payment_events, invoices, coupons, coupon_redemptions. Unique theo provider/event và provider/payment. Bản ghi có trạng thái và thời hạn có hiệu lực. |
| AI | ai_conversations, ai_messages, ai_usage. Áp quota theo user/gói/kỳ và giới hạn dữ liệu đưa vào provider. |
| Vận hành | support_tickets, feature_flags, exchange_rates, attachments. Tệp trỏ object key riêng tenant. Tỷ giá unique theo cặp, nguồn và thời điểm. |

Amount dùng bigint minor units, số lượng và tỷ giá dùng numeric có precision theo nghiệp vụ. Truyền decimal và bigint dưới dạng chuỗi qua JSON. Chuyển khác tiền cần hai bút toán cân bằng theo từng currency, tỷ giá và phí rõ ràng. Tiền hiển thị được quy đổi theo timestamp báo cáo. Khi thiếu tỷ giá, nhóm riêng theo tiền tệ và báo thiếu dữ liệu.

Bảng nghiệp vụ dùng created_at, updated_at, index (workspace_id, occurred_at, id) khi sắp xếp theo thời gian, version khi ghi offline và deleted_at cho tài nguyên có thể khôi phục. Bút toán đã ghi sổ dùng giao dịch đảo để giữ đối soát. Dùng cursor ổn định trên cặp thời gian và ID. Triển khai schema qua migration append-only, ưu tiên expand/contract. Khôi phục sau migration phá hủy dùng backup đã kiểm chứng và kế hoạch replay.

Migration Phase 2 tạo wallets, transactions, transaction_entries, assets, asset_prices và debts. Ngày nghiệp vụ dùng cột DATE. Khoản thanh toán nợ là một loại giao dịch có tiền gốc và tiền lãi, liên kết tới khoản nợ bằng khóa ngoại tổng hợp. Tài sản có thể tham chiếu ví đã bao gồm giá trị của tài sản đó. Xem [quy tắc đối soát](phase-2.md).

Migration Phase 3 thêm portfolios, portfolio_holdings, portfolio_transactions, portfolio_lots, portfolio_prices, savings_plans, plan_contributions, financial_goals và goal_contributions. Lệnh đầu tư tham chiếu vị thế và bút toán cùng tenant, cùng tiền tệ. Giá nhập tay có cột NUMERIC. Số lượng dùng BIGINT theo phần chia 10⁸. Các bảng đóng góp tham chiếu kế hoạch hoặc mục tiêu cùng tenant. Xem [quy tắc danh mục và kế hoạch](phase-3.md).

Migration Phase 4 thêm subscription_plans, plan_entitlements, payments, payment_events và subscriptions. Đơn chốt giá và kỳ thanh toán tại thời điểm tạo. Mỗi đơn cấp tối đa một kỳ. Khóa ngoại tổng hợp ràng buộc kỳ theo cùng chủ đơn và gói. Dữ liệu webhook lưu khóa băm của sự kiện đã xác minh để chống ghi trùng. Khi xóa tài khoản, kỳ thuê bao được xóa và hồ sơ đơn được tách liên kết chủ tài khoản. [Quy tắc đối soát](phase-4.md)
