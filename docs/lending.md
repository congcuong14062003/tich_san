# Cho vay và thu hồi

Mở **Vay và cho vay** (`/debts`) → **Cho vay tiền**. Chọn ví xuất tiền, nhập người vay, tiền gốc, ngày cho vay và ngày hẹn trả nếu có. API trừ tiền khỏi ví và tạo đúng một tài sản loại khoản phải thu trong cùng transaction database.

Trên thẻ khoản cho vay, chọn **Thu hồi gốc/lãi**, chọn ví nhận cùng tiền tệ và nhập riêng tiền gốc, lãi thực nhận. Có thể thu nhiều lần, chỉ thu lãi (gốc bằng 0), hoặc nhận phần lãi còn lại sau khi đã thu đủ gốc. Không tự tính hoặc cộng dồn lãi chưa thu. Không dùng ví tín dụng, ví lưu trữ hoặc ví của workspace khác.

- Cho vay: số dư ví giảm, phải thu tăng cùng giá trị. Gốc không tính vào chi tiêu.
- Thu gốc: số dư ví tăng, phải thu giảm cùng giá trị. Gốc không tính vào thu nhập.
- Thu lãi: số dư ví, thu nhập thụ động và tài sản ròng tăng đúng phần lãi thực nhận. Dashboard, dòng tiền thông minh và phân bổ 6 hũ dùng cùng cách tính.
- Khoản phải thu chỉ được tính trong danh sách tài sản một lần. Không liên kết lại vào số dư ví; giá trị gốc còn lại được cập nhật qua nghiệp vụ thu hồi. Không coi gốc đã thu là lỗ định giá hoặc khoản phải thu lâu ngày là báo giá thị trường cũ.
- Ngày ghi nhận không vượt hôm nay và không sớm hơn lần ghi nhận gần nhất của khoản phải thu. Thu gốc không vượt số còn lại.
- Mỗi yêu cầu có `requestId`. Gửi lại cùng nội dung trả cùng kết quả, kể cả khi mất phản hồi sau khi đã ghi. Cùng mã với nội dung khác bị từ chối. Khóa workspace tuần tự hóa các thay đổi tiền đồng thời.
- Lịch sử hiển thị tối đa 100 lần ghi nhận gần nhất; bản xuất dữ liệu cá nhân vẫn có đầy đủ giao dịch. Bút toán cho vay/thu hồi được giữ nguyên trong sổ, không sửa hoặc hủy như một giao dịch thu chi thường.

API dùng chung cho web và mobile:

| Endpoint (sau `/api/v1/workspaces/:workspaceId/personal`) | Nội dung |
|---|---|
| `GET /loans` | Danh sách khoản cho vay, gốc còn lại và lịch sử |
| `POST /loans` | `name`, `walletId`, `amountMinor`, `occurredOn`, `requestId`; tùy chọn `dueOn`, `note` |
| `POST /receivables/:id/collect` | `walletId`, `amountMinor` (gốc), `occurredOn`, `requestId`; tùy chọn `interestMinor`, `note` |

`amountMinor` và `interestMinor` là chuỗi số nguyên theo đơn vị tiền nhỏ nhất. API thu hồi cũ giữ tương thích khi không gửi `interestMinor` (mặc định 0). Màn hình ứng hộ trong dòng tiền thông minh dùng chung biểu mẫu thu hồi. Mobile hiện nhận số dư, tài sản và nhãn giao dịch mới qua API/đồng bộ; màn hình tạo khoản cho vay được cung cấp trên web.

Kiểm thử bằng database riêng đã migrate và API build mới:

```powershell
pnpm db:generate
pnpm --filter @tichsan/api build
# Đặt TICHSAN_TEST_DATABASE_URL trỏ tới database kiểm thử riêng đã migrate.
pnpm test:lending
```

Kiểm thử trình duyệt dùng hai tài khoản thử nghiệm mới, chưa có ví, qua `TICHSAN_BROWSER_EMAIL`, `TICHSAN_BROWSER_PASSWORD`, `TICHSAN_BROWSER_OTHER_EMAIL`, `TICHSAN_BROWSER_OTHER_PASSWORD`, cùng `TICHSAN_BROWSER_URL` và `TICHSAN_BROWSER_EXECUTABLE` nếu cần. Chạy `pnpm --filter @tichsan/web test:lending-browser`. Bài kiểm thử tạo dữ liệu cho vay thật trong hai tài khoản thử, mô phỏng mất phản hồi và gửi lại trên giao diện, kiểm tra số dư, tài sản, lãi, cách ly, tải lại và màn hình nhỏ.
