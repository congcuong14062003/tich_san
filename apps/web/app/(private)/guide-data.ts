export const tours = [
  { id: 'start', title: 'Bắt đầu quản lý tiền', description: 'Tạo ví, ghi thu chi và đọc tổng quan đầu tiên.', steps: [
    ['/wallets', 'Tạo ví', 'Thêm tiền mặt, tài khoản ngân hàng hoặc ví điện tử và nhập số dư đầu kỳ.'],
    ['/transactions', 'Ghi giao dịch', 'Chọn ví và ghi khoản thu, chi hoặc chuyển giữa hai ví.'],
    ['/dashboard', 'Xem tổng quan', 'Theo dõi tài sản ròng, thu chi theo kỳ và giao dịch gần đây.'],
  ] },
  { id: 'cash', title: 'Kiểm soát chi tiêu', description: 'Phân loại giao dịch, lập ngân sách và theo dõi dòng tiền.', steps: [
    ['/categories', 'Danh mục thu chi', 'Tạo danh mục để phân loại các khoản thu và chi.'],
    ['/budgets', 'Lập ngân sách', 'Đặt giới hạn theo tháng và danh mục để theo dõi mức sử dụng.'],
    ['/cashflow', 'Dòng tiền thông minh', 'Xem số tiền có thể chi, cảnh báo và phân bổ 6 hũ.'],
    ['/recurring', 'Giao dịch định kỳ', 'Lập lịch cho tiền thuê nhà, lương hoặc các khoản lặp lại.'],
    ['/quick-entry', 'Ghi nhanh', 'Lưu mẫu cho các giao dịch thường dùng.'],
    ['/jars', '6 hũ', 'Xem và điều chỉnh tỷ lệ phân bổ thu nhập.'],
  ] },
  { id: 'loans', title: 'Quản lý vay và cho vay', description: 'Theo dõi tiền mình nợ và tiền người khác nợ mình.', steps: [
    ['/debts', 'Vay và cho vay', 'Thêm khoản nợ để ghi trả gốc/lãi, hoặc chọn Cho vay tiền để trừ ví và tạo khoản phải thu. Thu hồi gốc/lãi vào ví trên thẻ khoản cho vay.'],
    ['/transactions', 'Kiểm tra giao dịch', 'Xem các lần trả nợ, cho vay và thu hồi trong lịch sử.'],
    ['/assets', 'Tài sản', 'Khoản phải thu được tính vào tài sản. Quản lý khoản cho vay tại Vay và cho vay.'],
  ] },
  { id: 'invest', title: 'Đầu tư và tích sản', description: 'Theo dõi giá vốn, danh mục và tiến độ mục tiêu.', steps: [
    ['/portfolios', 'Danh mục đầu tư', 'Ghi mua bán, giá vốn và giá tham chiếu để theo dõi lãi lỗ.'],
    ['/savings', 'Kế hoạch tích sản', 'Lập kế hoạch đóng góp và xem dự phóng theo giả định.'],
    ['/goals', 'Mục tiêu tài chính', 'Đặt số tiền và thời hạn, ghi đóng góp để theo dõi tiến độ.'],
    ['/assets', 'Tài sản', 'Theo dõi tài sản riêng và định giá. Liên kết ví nếu giá trị đã nằm trong số dư ví.'],
  ] },
  { id: 'advanced', title: 'Lập kế hoạch dài hạn', description: 'Mô phỏng, theo dõi tự do tài chính và phân tích báo cáo.', steps: [
    ['/calculators', 'Công cụ tính', 'Thử các giả định lãi kép, khoản vay và mục tiêu. Kết quả là mô phỏng.'],
    ['/fire', 'Tự do tài chính', 'Ước tính mức tài sản cần thiết theo giả định chi tiêu và lợi suất.'],
    ['/reports', 'Báo cáo nâng cao', 'Phân tích thu chi theo khoảng thời gian và xem báo cáo chi tiết.'],
    ['/assistant', 'Trợ lý AI', 'Đặt câu hỏi về tài chính khi tính năng được cấu hình và tài khoản có quyền.'],
  ] },
  { id: 'account', title: 'Tài khoản và chia sẻ', description: 'Quản lý bảo mật, gia đình và gói sử dụng.', steps: [
    ['/account', 'Tài khoản', 'Cập nhật hồ sơ, bảo mật hai lớp và quản lý phiên đăng nhập.'],
    ['/family', 'Gia đình', 'Tạo không gian chung và mời thành viên nếu gói hỗ trợ.'],
    ['/billing', 'Gói và thanh toán', 'Xem quyền của gói hiện tại và các lựa chọn nâng cấp.'],
  ] },
] as const;

export type TourId = typeof tours[number]['id'];
export type TourProgress = { id: TourId; step: number };
export const progressKey = 'tichsan-guide-progress';
export function readProgress(): TourProgress | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(progressKey) ?? 'null') as TourProgress | null;
    const tour = tours.find(row => row.id === value?.id);
    return tour && value && Number.isInteger(value.step) && value.step >= 0 && value.step < tour.steps.length ? value : null;
  } catch { return null; }
}
export function saveProgress(value: TourProgress | null) {
  if (value) sessionStorage.setItem(progressKey, JSON.stringify(value));
  else sessionStorage.removeItem(progressKey);
  window.dispatchEvent(new Event('tichsan-guide-change'));
}
