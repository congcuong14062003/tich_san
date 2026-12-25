'use client';

import { useQuery } from '@tanstack/react-query';
import { billingApi } from '@tichsan/api-client';
import type { BillingFeature, BillingPlanCode, PaymentState } from '@tichsan/types';

export const planNames: Record<BillingPlanCode, string> = {
  FREE: 'Free', PREMIUM_MONTHLY: 'Premium tháng', PREMIUM_YEARLY: 'Premium năm', PREMIUM_FAMILY: 'Premium Gia đình',
};

export const paymentNames: Record<PaymentState, string> = {
  PENDING: 'Chờ xác minh', PAID: 'Đã xác minh thanh toán', CANCELLED: 'Đã hủy', EXPIRED: 'Link hết hạn', REFUNDED: 'Đã ghi nhận hoàn tiền', FAILED: 'Thanh toán thất bại',
};

export const featureNames: Record<BillingFeature, string> = {
  BUDGETS: 'Ngân sách mỗi kỳ', QUICK_TEMPLATES: 'Mẫu ghi nhanh', SMART_COMMANDS_DAILY: 'Lệnh thông minh mỗi ngày', AUTO_RECURRING: 'Tự động ghi lịch định kỳ',
  WALLETS: 'Ví đang hoạt động', PORTFOLIOS: 'Danh mục đang hoạt động', GOALS: 'Mục tiêu đang hoạt động', FIRE: 'Kế hoạch FIRE', AI_MONTHLY: 'Lượt AI mỗi tháng', FAMILY_MEMBERS: 'Thành viên gia đình', ADVANCED_REPORTS: 'Báo cáo nâng cao',
  TRANSACTION_REPORT: 'Xuất báo cáo giao dịch CSV',
};

export function useBillingAccess() {
  return useQuery({ queryKey: ['billing', 'access'], queryFn: billingApi.access });
}
