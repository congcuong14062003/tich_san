import { ApiError } from '@tichsan/api-client';

export function errorText(error: unknown) {
  if (!(error instanceof ApiError)) return 'Không kết nối được với TichSan. Vui lòng thử lại.';
  if (error.body.code === 'EMAIL_UNVERIFIED') return 'Hãy xác minh email trước khi đăng nhập.';
  if (error.body.code === 'MFA_REQUIRED') return 'Nhập mã xác thực hoặc mã khôi phục của bạn.';
  if (error.body.code === 'MFA_INVALID') return 'Mã không hợp lệ hoặc đã được sử dụng.';
  if (error.status === 429) return 'Bạn đã thử quá nhiều lần. Vui lòng đợi trước khi thử lại.';
  if (error.status === 401) return 'Thông tin xác thực không hợp lệ hoặc phiên đã hết hạn.';
  if (error.status === 400) return 'Thông tin không hợp lệ hoặc liên kết đã hết hạn.';
  if (error.status === 409) return 'Cài đặt xác thực đã thay đổi. Vui lòng tải lại trang.';
  return 'Có lỗi khi xử lý yêu cầu. Vui lòng thử lại.';
}
