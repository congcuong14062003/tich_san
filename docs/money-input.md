# Định dạng ô nhập tiền

Ô tiền trên web và Android/iOS tự thêm dấu chấm hàng nghìn: 1000 → 1.000, 1000000 → 1.000.000. Áp dụng cho giao dịch, ngân sách, lịch định kỳ, mẫu ghi nhanh, đối soát, thu hồi ứng hộ và các form tiền trên web (ví, nợ, tài sản, tích sản, mục tiêu, FIRE, giá gói và định giá).

USD/EUR dùng dấu phẩy cho phần lẻ, ví dụ 1.234.567,89. Tỷ lệ phần trăm, ngày tháng, số lượng tài sản và câu lệnh nguyên văn giữ cách nhập riêng. Các biểu thức VND như 45k, 1,5tr hoặc 30k + 15k tiếp tục dùng được.

Dấu phân cách chỉ thuộc phần hiển thị. Trước khi tạo request hoặc bản nháp offline, số được chuyển thành minor unit dạng chuỗi đúng theo tiền tệ. Không chuyển qua số dấu phẩy động. Paste sai nhóm hoặc số lẻ không hợp lệ được giữ để báo lỗi; không tự nhân tiền lên do xóa nhầm dấu thập phân.

Đã kiểm tra nhập liên tục, dán, xóa, sửa giữa số/giữ con trỏ trên web, nút số tiền gợi ý, input controlled và độ chính xác giá đơn vị nhỏ. Bộ pnpm test:mobile có thêm các ca format/parse/caret. Lint và typecheck toàn workspace qua.

Báo cáo trình duyệt tại .local/money-input-browser-report.json; kiểm chứng staging tại .local/staging/money-input-check.json. Cần tải bản JavaScript mobile mới để nhận thay đổi; không cần thêm module native.
