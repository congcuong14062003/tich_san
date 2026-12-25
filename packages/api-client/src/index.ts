import type { Account, AccountSession, Confirmation, Workspace } from '@tichsan/types';
import type {
  AdminBillingPlan, AdminPayment, BillingAccess, BillingActivity, BillingPlan, BillingPlanCode, BillingRevenue, PaymentOrder, PaymentState,
} from '@tichsan/types';
import type {
  AssetKind, CalculationInput, CalculationResult, Contribution, ContributionInput, CostMethod, Goal, GoalDetails,
  Holding, Plan, PlanDetails, PlanProjection, Portfolio, PortfolioDetail, PortfolioPrice, TradeHistory, TradeInput,
} from '@tichsan/types';
import type {
  Asset, AssetDetails, AssetValuation, Currency, DashboardQuery, Debt, DebtDetails, DebtPayment,
  FinanceDashboard, FinanceHistory, FinanceTransaction, HistoryQuery, MovementInput, Wallet, WalletInput,
} from '@tichsan/types';

interface ErrorBody { code?: string; message?: string | string[] }

export class ApiError extends Error {
  constructor(readonly status: number, readonly body: ErrorBody) {
    super(Array.isArray(body.message) ? body.message.join(' ') : body.message ?? 'Request failed');
  }
}

import { makePersonalApi } from './personal';
export const personalApi = (workspace: string) => makePersonalApi(request, workspace);

const base = '/api/v1';
let refreshing: Promise<void> | undefined;

async function toError(response: Response) {
  let body: ErrorBody = {};
  try { body = await response.json(); } catch { /* The proxy may return a non-JSON error */ }
  return new ApiError(response.status, body);
}

function refresh() {
  async function renew() {
    const session = await fetch(base + '/account', { cache: 'no-store' });
    if (session.ok) return;
    const response = await fetch(base + '/auth/refresh', { method: 'POST' });
    if (!response.ok) throw await toError(response);
  }
  if (!refreshing) {
    async function withLock() {
      if (navigator.locks) await navigator.locks.request('tichsan-session-refresh', renew);
      else await renew();
    }
    refreshing = withLock().finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

async function request(path: string, method = 'GET', data?: unknown, download = false) {
  const init: RequestInit = { method, cache: 'no-store' };
  if (data !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(data);
  }
  let response = await fetch(base + path, init);
  if (!response.ok) {
    const error = await toError(response);
    if (error.body.code !== 'SESSION_REQUIRED') throw error;
    await refresh();
    response = await fetch(base + path, init);
    if (!response.ok) throw await toError(response);
  }
  if (download) return response.blob();
  if (response.status === 204 || response.status === 202) return undefined;
  return response.json();
}

export const advancedApi = {
  fire: (workspace: string, input: import('@tichsan/types').FireInput): Promise<import('@tichsan/types').FireResult> => request('/workspaces/' + workspace + '/fire', 'POST', input),
  report: (workspace: string, from: string, to: string): Promise<FinanceDashboard> =>
    request('/workspaces/' + workspace + '/reports/advanced?' + new URLSearchParams({ from, to })),
  reportCsv: (workspace: string, from: string, to: string): Promise<Blob> =>
    request('/workspaces/' + workspace + '/reports/advanced.csv?' + new URLSearchParams({ from, to }), 'GET', undefined, true),
  createFamily: (name: string): Promise<Workspace> => request('/families', 'POST', { name }),
  members: (workspace: string): Promise<import('@tichsan/types').FamilyMembers> => request('/families/' + workspace + '/members'),
  invite: (workspace: string, email: string, role: 'MEMBER' | 'VIEWER'): Promise<import('@tichsan/types').FamilyInvite> =>
    request('/families/' + workspace + '/invitations', 'POST', { email, role }),
  accept: (token: string) => request('/families/accept', 'POST', { token }),
  revokeInvite: (workspace: string, id: string) => request('/families/' + workspace + '/invitations/' + id, 'DELETE'),
  changeRole: (workspace: string, id: string, role: 'MEMBER' | 'VIEWER') =>
    request('/families/' + workspace + '/members/' + id, 'PATCH', { role }),
  removeMember: (workspace: string, id: string) => request('/families/' + workspace + '/members/' + id, 'DELETE'),
  aiStatus: (): Promise<import('@tichsan/types').AiStatus> => request('/assistant/status'),
  ask: (workspace: string, question: string, consent: boolean, requestId: string): Promise<import('@tichsan/types').AiAnswer> =>
    request('/workspaces/' + workspace + '/assistant', 'POST', { question, consent, requestId }),
};

export const api = {
  login: (input: { email: string; password: string; code?: string }) => request('/auth/login', 'POST', input),
  register: (input: { name: string; email: string; password: string }) => request('/auth/register', 'POST', input),
  resend: (email: string) => request('/auth/resend-verification', 'POST', { email }),
  forgot: (email: string) => request('/auth/forgot-password', 'POST', { email }),
  reset: (token: string, password: string) => request('/auth/reset-password', 'POST', { token, password }),
  verify: (token: string) => request('/auth/verify-email', 'POST', { token }),
  logout: () => request('/auth/logout', 'POST'),
  account: (): Promise<Account> => request('/account'),
  update: (input: Account['settings'] & { name: string }): Promise<Account> => request('/account', 'PATCH', input),
  workspaces: (): Promise<Workspace[]> => request('/workspaces'),
  sessions: (): Promise<AccountSession[]> => request('/account/sessions'),
  revoke: (id: string) => request('/account/sessions/' + encodeURIComponent(id), 'DELETE'),
  changePassword: (input: Confirmation & { newPassword: string }) => request('/account/password', 'POST', input),
  setupMfa: (password: string): Promise<{ secret: string }> => request('/account/2fa/setup', 'POST', { password }),
  enableMfa: (code: string): Promise<{ recoveryCodes: string[] }> => request('/account/2fa/enable', 'POST', { code }),
  disableMfa: (input: Confirmation) => request('/account/2fa/disable', 'POST', input),
  export: (): Promise<Blob> => request('/account/export', 'GET', undefined, true),
  delete: (input: Confirmation) => request('/account/delete', 'POST', input),
  calculate: (input: CalculationInput): Promise<CalculationResult> => request('/calculations', 'POST', input),
};

async function uploadReceipt(path: string, file: File) {
  const form = new FormData(); form.set('file', file);
  const send = () => fetch(base + path, { method: 'POST', credentials: 'include', body: form });
  let response = await send();
  if (response.status === 401) { await refresh(); response = await send(); }
  if (!response.ok) throw await toError(response);
  return response.json();
}

function queryString(filters: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params.size ? '?' + params.toString() : '';
}

export function financeApi(workspace: string) {
  const root = '/workspaces/' + encodeURIComponent(workspace);
  return {
    receipt: (id: string): Promise<Blob> => request(root + '/transactions/' + encodeURIComponent(id) + '/receipt', 'GET', undefined, true),
    receiptMeta: (id: string): Promise<{ filename: string; mime: string; byteLength: number } | null> => request(root + '/transactions/' + encodeURIComponent(id) + '/receipt/meta'),
    uploadReceipt: (id: string, file: File) => uploadReceipt(root + '/transactions/' + encodeURIComponent(id) + '/receipt', file),
    deleteReceipt: (id: string) => request(root + '/transactions/' + encodeURIComponent(id) + '/receipt', 'DELETE'),
    dashboard: (query: DashboardQuery): Promise<FinanceDashboard> => request(root + '/dashboard' + queryString({ ...query })),
    wallets: (): Promise<Wallet[]> => request(root + '/wallets'),
    createWallet: (data: WalletInput): Promise<Wallet> => request(root + '/wallets', 'POST', data),
    updateWallet: (id: string, data: { name: string; archived: boolean; creditLimitMinor?: string | null; statementDay?: number | null; dueDay?: number | null; creditMode?: string | null }): Promise<Wallet> => request(root + '/wallets/' + id, 'PATCH', data),
    history: (query: HistoryQuery): Promise<FinanceHistory> => request(root + '/transactions' + queryString({ ...query })),
    post: (data: MovementInput, id?: string): Promise<FinanceTransaction> =>
      request(root + '/transactions' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', data),
    void: (id: string) => request(root + '/transactions/' + id, 'DELETE'),
    assets: (): Promise<Asset[]> => request(root + '/assets'),
    createAsset: (data: AssetDetails & { currency: Currency }): Promise<Asset> => request(root + '/assets', 'POST', data),
    updateAsset: (id: string, data: AssetDetails & { archived: boolean }): Promise<Asset> => request(root + '/assets/' + id, 'PATCH', data),
    valuations: (id: string): Promise<AssetValuation[]> => request(root + '/assets/' + id + '/valuations'),
    valueAsset: (id: string, data: { valueMinor: string; valuedOn: string }): Promise<AssetValuation> => request(root + '/assets/' + id + '/valuations', 'POST', data),
    debts: (): Promise<Debt[]> => request(root + '/debts'),
    createDebt: (data: DebtDetails & { currency: Currency; principalMinor: string }): Promise<Debt> => request(root + '/debts', 'POST', data),
    updateDebt: (id: string, data: DebtDetails & { archived: boolean }): Promise<Debt> => request(root + '/debts/' + id, 'PATCH', data),
    pay: (id: string, data: DebtPayment): Promise<FinanceTransaction> => request(root + '/debts/' + id + '/payments', 'POST', data),
  };
}

export function planningApi(workspace: string) {
  const root = '/workspaces/' + encodeURIComponent(workspace);
  const portfolios = root + '/portfolios';
  const plans = root + '/savings-plans';
  const goals = root + '/goals';
  return {
    portfolios: (): Promise<Portfolio[]> => request(portfolios),
    portfolio: (id: string): Promise<PortfolioDetail> => request(portfolios + '/' + id),
    createPortfolio: (input: { name: string; walletId: string; costMethod: CostMethod }) => request(portfolios, 'POST', input),
    updatePortfolio: (id: string, input: { name: string; archived: boolean }) => request(portfolios + '/' + id, 'PATCH', input),
    createHolding: (id: string, input: { name: string; ticker: string; kind: AssetKind; targetBps?: number | null }) => request(portfolios + '/' + id + '/holdings', 'POST', input),
    holdingTarget: (id: string, holding: string, targetBps: number | null): Promise<Holding> =>
      request(portfolios + '/' + id + '/holdings/' + holding, 'PATCH', { targetBps }),
    prices: (id: string, holding: string): Promise<PortfolioPrice[]> => request(portfolios + '/' + id + '/holdings/' + holding + '/prices'),
    price: (id: string, holding: string, input: { priceMinor: string; valuedOn: string }) =>
      request(portfolios + '/' + id + '/holdings/' + holding + '/prices', 'POST', input),
    trades: (id: string, after?: number): Promise<TradeHistory> => request(portfolios + '/' + id + '/trades' + queryString({ after: after?.toString() })),
    trade: (id: string, input: TradeInput) => request(portfolios + '/' + id + '/trades', 'POST', input),
    plans: (): Promise<Plan[]> => request(plans),
    createPlan: (input: PlanDetails & { currency: Currency; initialMinor: string }) => request(plans, 'POST', input),
    updatePlan: (id: string, input: PlanDetails & { archived: boolean }) => request(plans + '/' + id, 'PATCH', input),
    projection: (id: string): Promise<PlanProjection> => request(plans + '/' + id + '/projection'),
    planHistory: (id: string): Promise<Contribution[]> => request(plans + '/' + id + '/contributions'),
    contributePlan: (id: string, input: ContributionInput) => request(plans + '/' + id + '/contributions', 'POST', input),
    goals: (): Promise<Goal[]> => request(goals),
    createGoal: (input: GoalDetails & { currency: Currency; initialMinor: string }) => request(goals, 'POST', input),
    updateGoal: (id: string, input: GoalDetails & { archived: boolean }) => request(goals + '/' + id, 'PATCH', input),
    goalHistory: (id: string): Promise<Contribution[]> => request(goals + '/' + id + '/contributions'),
    contributeGoal: (id: string, input: ContributionInput) => request(goals + '/' + id + '/contributions', 'POST', input),
  };
}

export const billingApi = {
  plans: (): Promise<{ plans: BillingPlan[]; checkoutAvailable: boolean }> => request('/billing/plans'),
  access: (): Promise<BillingAccess> => request('/billing/entitlements'),
  order: (id: string): Promise<PaymentOrder> => request('/billing/payments/' + encodeURIComponent(id)),
  orders: (before?: number): Promise<{ items: PaymentOrder[]; nextCursor: number | null }> =>
    request('/billing/payments' + queryString({ before: before?.toString() })),
  checkout: (planCode: BillingPlanCode, requestKey: string): Promise<PaymentOrder> => request('/billing/checkout', 'POST', { planCode, requestKey }),
  restore: (id: string): Promise<PaymentOrder> => request('/billing/payments/' + encodeURIComponent(id) + '/restore', 'POST'),
  cancel: (id: string): Promise<PaymentOrder> => request('/billing/payments/' + encodeURIComponent(id) + '/cancel', 'POST'),
  report: (workspace: string, from?: string, to?: string): Promise<Blob> =>
    request('/workspaces/' + encodeURIComponent(workspace) + '/reports/transactions.csv' + queryString({ from, to }), 'GET', undefined, true),
};

export const billingAdminApi = {
  stats: (month?: string, dataSet?: import('@tichsan/types').DataSet): Promise<BillingRevenue> => request('/admin/billing/stats' + queryString({ month, dataSet })),
  users: (filters: import('@tichsan/types').AdminFilters = {}): Promise<import('@tichsan/types').Page<import('@tichsan/types').AdminUser>> => request('/admin/billing/users' + queryString({ ...filters })),
  subscriptions: (filters: import('@tichsan/types').AdminFilters = {}): Promise<import('@tichsan/types').Page<import('@tichsan/types').AdminSubscription>> => request('/admin/billing/subscriptions' + queryString({ ...filters })),
  grant: (input: import('@tichsan/types').GrantInput) => request('/admin/billing/subscriptions', 'POST', input),
  revoke: (id: string, reason: string) => request('/admin/billing/subscriptions/' + encodeURIComponent(id) + '/revoke', 'POST', { reason }),
  plans: (): Promise<AdminBillingPlan[]> => request('/admin/billing/plans'),
  updatePlan: (code: BillingPlanCode, input: { amountMinor: string; listed: boolean }) => request('/admin/billing/plans/' + code, 'PATCH', input),
  orders: (before?: number, state?: PaymentState, filters: { search?: string; month?: string; dataSet?: import('@tichsan/types').DataSet } = {}): Promise<{ items: AdminPayment[]; nextCursor: number | null }> =>
    request('/admin/billing/payments' + queryString({ before: before?.toString(), state, ...filters })),
  activity: (): Promise<BillingActivity[]> => request('/admin/billing/activity'),
  refund: (id: string, reference: string): Promise<PaymentOrder> =>
    request('/admin/billing/payments/' + encodeURIComponent(id) + '/record-refund', 'POST', { reference }),
};
