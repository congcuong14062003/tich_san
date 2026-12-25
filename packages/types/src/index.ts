export type * from './advanced';
export type * from './personal';

export interface Account {
  id: string;
  email: string;
  verifiedAt: string;
  roleKey: string;
  isDemo?: boolean;
  permissions: string[];
  createdAt: string;
  mfaEnabled: boolean;
  hasPassword?: boolean;
  profile: { name: string };
  settings: { locale: 'vi' | 'en'; currency: 'VND' | 'USD' | 'EUR' | 'JPY' };
}

export interface Workspace {
  id: string;
  name: string;
  kind: 'PERSONAL' | 'FAMILY';
  role: 'OWNER' | 'MEMBER' | 'VIEWER';
}

export interface AccountSession {
  id: string;
  device: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  current: boolean;
}

export type Confirmation = { password: string; code?: string };

export type Currency = 'VND' | 'USD' | 'EUR' | 'JPY';
export type WalletKind = 'CASH' | 'BANK' | 'E_WALLET' | 'SAVINGS' | 'INVESTMENT' | 'CRYPTO' | 'CREDIT' | 'OTHER';
export type AssetKind = 'CASH' | 'DEPOSIT' | 'STOCK' | 'BOND' | 'ETF' | 'FUND' | 'GOLD' | 'SILVER' | 'CRYPTO' | 'REAL_ESTATE' | 'FX' | 'BUSINESS' | 'RECEIVABLE' | 'OTHER';
export type DebtKind = 'BANK' | 'MORTGAGE' | 'AUTO' | 'PERSONAL' | 'OTHER';
export type MovementKind = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type EntryKind = MovementKind | 'ADJUSTMENT' | 'OPENING' | 'DEBT_PAYMENT' | 'INVESTMENT_BUY' | 'INVESTMENT_SELL' | 'INVESTMENT_INCOME' | 'LOAN_DISBURSEMENT' | 'LOAN_COLLECTION';

export interface Wallet {
  id: string; name: string; kind: WalletKind; currency: Currency;
  balanceMinor: string; archivedAt: string | null;
  creditLimitMinor?: string | null; statementDay?: number | null; dueDay?: number | null; creditMode?: string | null;
}
export interface WalletInput {
  name: string; kind: WalletKind; currency: Currency; openingMinor: string; openedOn?: string;
  creditLimitMinor?: string | null; statementDay?: number | null; dueDay?: number | null; creditMode?: string | null;
}
export interface MovementInput {
  kind: MovementKind; walletId: string; destinationWalletId?: string; amountMinor: string;
  occurredOn: string; category?: string; categoryId?: string; note?: string; requestId: string;
}
export interface FinanceTransaction {
  id: string; kind: EntryKind; currency: Currency; amountMinor: string; occurredOn: string;
  categoryId?: string | null;
  category: string | null; note: string | null; principalMinor: string | null; interestMinor: string | null;
  entries: { walletId: string; amountMinor: string; wallet: { name: string } }[];
  debt: { name: string } | null;
}
export interface HistoryQuery {
  kind?: EntryKind; search?: string; from?: string; to?: string; walletId?: string; debtId?: string; after?: string;
}
export interface FinanceHistory { items: FinanceTransaction[]; nextCursor: string | null }

export interface AssetDetails {
  name: string; kind: AssetKind; ticker: string | null; costMinor: string | null; includedWalletId: string | null;
}
export interface AssetValuation { id: string; valueMinor: string; valuedOn: string }
export interface Asset extends AssetDetails {
  loanManaged?: boolean; loanStartedOn?: string | null; loanDueOn?: string | null;
  id: string; currency: Currency; latest: AssetValuation | null; gainMinor: string | null; archivedAt: string | null;
  includedWallet: { id: string; name: string } | null; valuationStatus: 'CURRENT' | 'MISSING' | 'STALE';
}

export interface LoanInput {
  name: string; walletId: string; amountMinor: string; occurredOn: string; dueOn?: string; note?: string; requestId: string;
}
export interface ReceivableCollectionInput {
  amountMinor: string; interestMinor?: string; occurredOn: string; walletId: string; requestId: string; note?: string;
}
export interface Loan {
  id: string; name: string; currency: Currency; principalMinor: string; remainingMinor: string;
  startedOn: string; dueOn: string | null;
  transactions: { id: string; kind: EntryKind; occurredOn: string; principalMinor: string; interestMinor: string; walletName: string; note: string | null }[];
}

export interface DebtDetails {
  name: string; kind: DebtKind; annualRateBps: number | null; dueOn: string | null;
}
export interface Debt extends DebtDetails {
  id: string; currency: Currency; principalMinor: string; remainingMinor: string; archivedAt: string | null;
}
export interface DebtPayment {
  walletId: string; principalMinor: string; interestMinor: string; occurredOn: string; note?: string; requestId: string;
}

export type DashboardPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
export interface DashboardQuery { period: DashboardPeriod; from?: string; to?: string }
export interface DashboardTotals {
  currency: Currency; walletAssetsMinor: string; otherAssetsMinor: string; assetsMinor: string;
  debtsMinor: string; netWorthMinor: string; incomeMinor: string; expensesMinor: string; netCashFlowMinor: string;
  missingValuations: number; staleValuations: number;
}
export interface FinanceDashboard {
  from: string; to: string; today: string; grouping: 'day' | 'month'; groups: DashboardTotals[];
  cashFlow: { currency: Currency; bucket: string; income: string; expenses: string }[];
  expenseCategories: { currency: Currency; category: string; amountMinor: string }[];
  recent: FinanceTransaction[];
}

export type CostMethod = 'AVERAGE' | 'FIFO';
export type PortfolioTradeKind = 'BUY' | 'SELL' | 'DIVIDEND' | 'INTEREST';
export interface Portfolio {
  id: string; name: string; walletId: string; currency: Currency; costMethod: CostMethod;
  tradeCount: number; archivedAt: string | null; wallet: { name: string; balanceMinor: string };
}
export interface PortfolioPrice {
  id: string; priceMinor: string; valuedOn: string;
}
export interface Holding {
  id: string; name: string; ticker: string; kind: AssetKind; quantity: string; targetBps: number | null;
  basisMinor: string; realizedMinor: string; unrealizedMinor: string | null; distributionMinor: string;
  marketMinor: string | null; price: PortfolioPrice | null; priceStatus: 'CURRENT' | 'STALE' | 'MISSING' | 'CLOSED';
  actualWeightBps: number | null; rebalanceMinor: string | null;
}
export interface PortfolioDetail extends Portfolio {
  holdings: Holding[]; marketMinor: string; totalMinor: string; realizedMinor: string; unrealizedMinor: string | null;
  distributionMinor: string; missingValuations: number; staleValuations: number; cagrBps: string | null;
  xirrBps: string | null; valuedOn: string | null;
}
export interface TradeInput {
  holdingId: string; kind: PortfolioTradeKind; quantity: string; grossMinor: string; feesMinor: string; taxMinor: string;
  occurredOn: string; requestId: string;
}
export interface PortfolioTrade extends TradeInput {
  id: string; tradeNo: number; netMinor: string; basisMinor: string; profitMinor: string | null;
  holding: { ticker: string };
}
export interface TradeHistory { items: PortfolioTrade[]; nextCursor: number | null }

export type SavingsKind = 'STOCK' | 'GOLD' | 'ETF' | 'BANK' | 'REAL_ESTATE' | 'CUSTOM';
export type ContributionFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
export type GoalKind = 'HOME' | 'CAR' | 'WEDDING' | 'TRAVEL' | 'EMERGENCY' | 'EDUCATION' | 'RETIREMENT' | 'WEALTH' | 'OTHER';
export interface PlanDetails {
  name: string; kind: SavingsKind; periodicMinor: string; targetMinor: string; frequency: ContributionFrequency;
  startsOn: string; endsOn: string; annualBps: number; lowBps: number; highBps: number; inflationBps: number;
}
export interface Plan extends PlanDetails {
  id: string; currency: Currency; initialMinor: string; archivedAt: string | null;
  currentMinor: string; remainingMinor: string; progressBps: number; expectedMinor: string; differenceMinor: string; nextContributionOn: string | null;
}
export interface GoalDetails {
  name: string; kind: GoalKind; targetMinor: string; monthlyMinor: string; dueOn: string;
}
export interface Goal extends GoalDetails {
  id: string; currency: Currency; initialMinor: string; archivedAt: string | null;
  currentMinor: string; remainingMinor: string; progressBps: number; monthlyRequiredMinor: string | null; estimatedOn: string | null;
  milestones: { percent: number; reached: boolean }[];
}
export interface ContributionInput { amountMinor: string; occurredOn: string; note?: string; requestId: string }
export interface Contribution { id: string; amountMinor: string; occurredOn: string; note: string | null }
export interface ProjectionRow { period: number; contributedMinor: string; futureMinor: string; realMinor: string; growthMinor: string }
export interface PlanProjection {
  currency: Currency; frequency: ContributionFrequency; endsOn: string; lastContributionOn: string;
  baseMinor: string; lowMinor: string; highMinor: string; realMinor: string; contributedMinor: string;
  rows: (ProjectionRow & { through: string; lowMinor: string; highMinor: string })[];
}
export type CalculationKind = 'COMPOUND' | 'PRESENT_VALUE' | 'INFLATION' | 'LOAN' | 'TARGET';
export interface CalculationInput {
  kind: CalculationKind; currency: Currency; amountMinor: string; months: number;
  annualBps: number; inflationBps?: number; monthlyMinor?: string; targetMinor?: string; timing?: 'START' | 'END';
}
export type CalculationResult = { currency: Currency } & (
  | ({ kind: 'COMPOUND' | 'TARGET'; rows: ProjectionRow[]; reachedPeriod: number | null } & ProjectionRow)
  | { kind: 'PRESENT_VALUE' | 'INFLATION'; presentMinor: string }
  | { kind: 'LOAN'; installmentMinor: string; totalInterestMinor: string; totalMinor: string; rows: LoanRow[] }
);
export interface LoanRow { period: number; paymentMinor: string; interestMinor: string; principalMinor: string; remainingMinor: string }

export type BillingPlanCode = 'FREE' | 'PREMIUM_MONTHLY' | 'PREMIUM_YEARLY' | 'PREMIUM_FAMILY';
export type BillingFeature = 'BUDGETS' | 'QUICK_TEMPLATES' | 'SMART_COMMANDS_DAILY' | 'AUTO_RECURRING' | 'WALLETS' | 'PORTFOLIOS' | 'GOALS' | 'TRANSACTION_REPORT' | 'FIRE' | 'AI_MONTHLY' | 'FAMILY_MEMBERS' | 'ADVANCED_REPORTS';
export interface BillingRule { feature: BillingFeature; enabled: boolean; quota: number | null }
export interface BillingPlan {
  code: BillingPlanCode; name: string; currency: Currency; amountMinor: string;
  durationMonths: number; purchasable: boolean; features: BillingRule[];
}
export interface AdminBillingPlan extends Omit<BillingPlan, 'features'> { listed: boolean; entitlements: BillingRule[] }
export interface BillingAccess {
  entitlement: { planCode: BillingPlanCode; planName: string; validUntil: string | null; features: BillingRule[] };
  checkoutAvailable: boolean;
  terms: { paymentId: string | null; startsAt: string; endsAt: string; planCode: BillingPlanCode }[];
}
export type PaymentState = 'PENDING' | 'PAID' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED' | 'FAILED';
export interface PaymentOrder {
  id: string; orderCode: number; planCode: BillingPlanCode; planName: string; durationMonths: number; amountMinor: string;
  currency: Currency; state: PaymentState; createdAt: string; expiresAt: string;
  paidAt: string | null; refundedAt: string | null; checkoutUrl: string | null;
}
export interface AdminPayment extends Omit<PaymentOrder, 'checkoutUrl' | 'durationMonths' | 'expiresAt'> {
  userId: string | null; refundReference: string | null; isDemo: boolean; user: import('./personal').AdminCustomer | null;
}
export interface BillingRevenue {
  month: string; currency: Currency; users: number; premium: number; grossMinor: string; returnedMinor: string; netMinor: string;
  paymentCount: number; refundCount: number; demoPayments: number; dataSet: import('./personal').DataSet;
}
export interface BillingActivity { id: string; action: string; actorId: string | null; createdAt: string }

// Native API and the encrypted synchronization state share the web's finance DTOs.
export interface MobileCredentials {
  access: string;
  refresh: string;
  expiresAt: string;
}
export * from './mobile-personal';
export interface MobileSnapshot {
  personal?: import('./mobile-personal').MobilePersonalSnapshot;
  workspaceId: string;
  syncedAt: string;
  day: string;
  wallets: Wallet[];
  assets: Asset[];
  debts: Debt[];
  history: FinanceHistory;
  dashboard: FinanceDashboard;
  plans: Plan[];
  goals: Goal[];
}
export type MobileOperation =
  | { action: 'CREATE'; requestId: string; movement: MovementInput }
  | { action: 'UPDATE'; requestId: string; transactionId: string; movement: MovementInput }
  | { action: 'DELETE'; requestId: string; transactionId: string };
export type MobileResult =
  | { status: 'APPLIED'; transactionId: string }
  | { status: 'CONFLICT'; current: FinanceTransaction | null };
