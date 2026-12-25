import type { Currency, BillingPlanCode, BillingRule } from './index';
export type DataSet = 'ALL' | 'LIVE' | 'DEMO';
export interface AdminFilters { search?: string; after?: string; tier?: 'FREE' | 'PREMIUM'; planCode?: BillingPlanCode; status?: 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'REVOKED'; dataSet?: DataSet }
export interface AdminCustomer { id: string; email: string; isDemo: boolean; profile: { name: string } | null }
export interface AdminUser extends AdminCustomer { roleKey: string; createdAt: string; verifiedAt: string | null; planCode: BillingPlanCode; validUntil: string | null; _count: { paymentOrders: number; subscriptions: number } }
export interface AdminSubscription {
  id: string; userId: string; planCode: BillingPlanCode; paymentId: string | null; source: string;
  startsAt: string; endsAt: string; revokedAt: string | null; grantReason: string | null; revokeReason: string | null;
  status: 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'REVOKED'; user: AdminCustomer; plan: { name: string }; payment: { orderCode: number; isDemo: boolean } | null;
}
export interface GrantInput { userId: string; planCode: BillingPlanCode; days: number; reason: string; requestId: string }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface FlowCategory { id: string; name: string; kind: 'INCOME' | 'EXPENSE'; incomeKind: 'ACTIVE' | 'PASSIVE' | 'BUSINESS'; essential: boolean; jar: string; archived: boolean }
export interface Budget { id: string; name: string; month: string; currency: Currency; categoryId: string | null; limitMinor: string; spentMinor: string; remainingMinor: string; usedBps: number; archived: boolean }
export interface FlowPreferences { financialDay: number; defaultWalletId: string | null; jars: number[]; readAlerts: string[] }
export interface FlowOverview {
  currency: Currency; month: string; from: string; to: string; today: string; prefs: FlowPreferences;
  incomeMinor: string; expenseMinor: string; passiveMinor: string; essentialMinor: string; liquidityMinor: string;
  obligationsMinor: string; trueBalanceMinor: string; dailySafeMinor: string; burnRateDays: number | null; exhaustionOn: string | null;
  freedomBps: number | null; runwayMonths: number | null; budgets: Budget[];
  jars: { jar: string; weightBps: number; allocatedMinor: string; spentMinor: string }[];
  alerts: { id: string; text: string; level: 'CRITICAL' | 'WARNING' | 'INFO'; read: boolean }[];
  suggestions: { sourceId: string; destinationId: string; amountMinor: string }[];
  streak: number; checkedInToday: boolean; checkinCount: number;
}
export interface QuickTemplate {
  id: string; name: string; kind: 'INCOME' | 'EXPENSE'; walletId: string; categoryId: string | null; currency: Currency;
  amountMinor: string; businessCostBps: number | null; archived: boolean;
}
export interface Routine {
  id: string; name: string; kind: 'INCOME' | 'EXPENSE' | 'TRANSFER'; walletId: string; destinationWalletId: string | null;
  categoryId: string | null; currency: Currency; amountMinor: string; frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  startsOn: string; nextOn: string; autoExecute: boolean; active: boolean; remainingRuns: number | null; finalAmountMinor: string | null; lastError: string | null;
}
export interface FlowAction { actionId: string; transactionIds?: string[]; canUndo?: boolean; undone?: boolean; portfolioId?: string; assetId?: string }
export interface CommandDraft { intent: 'INCOME' | 'EXPENSE' | 'RECONCILE' | 'SPLIT' | 'INSTALLMENT' | 'INVESTMENT' | 'BUSINESS'; walletId?: string; categoryId?: string; costBps?: number; amountMinor: string; description: string; people?: number; months?: number; quantity?: string; ticker?: string }
export interface CommandInput { requestId: string; walletId: string; text: string; categoryId?: string | null; repaymentWalletId?: string; occurredOn?: string }
export type FlowAccess = { features: BillingRule[] };
