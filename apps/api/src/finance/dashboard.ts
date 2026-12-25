import { Injectable } from '@nestjs/common';
import { Prisma, type Currency } from '@prisma/client';
import type { DashboardQuery } from './dto';
import { receipt } from './ledger';
import { blankSummary, currentDay, dateKey, dateRange, valuationState } from './money';
import { cycle, currentCycle } from '../personal/math';
import { Portfolios } from '../planning/portfolios';

type Flow = { currency: Currency; bucket: string; income: string; expenses: string };

@Injectable()
export class Dashboard {
  constructor(private readonly portfolios: Portfolios) {}

  async get(tx: Prisma.TransactionClient, workspaceId: string, query: DashboardQuery) {
    const prefs = await tx.flowPreferences.findUnique({ where: { workspaceId }, select: { financialDay: true } });
    const adjusted = (query.period ?? 'month') === 'month' && (prefs?.financialDay ?? 1) > 1
      ? { period: 'custom' as const, from: dateKey(cycle(currentCycle(currentDay(), prefs!.financialDay), prefs!.financialDay).from), to: dateKey(currentDay()) } : query;
    const range = dateRange(adjusted);
    const today = currentDay();
    const wallets = await tx.wallet.findMany({ where: { workspaceId, archivedAt: null }, select: { kind: true, currency: true, balanceMinor: true } });
    const assets = await tx.asset.findMany({
      where: { workspaceId, archivedAt: null, includedWalletId: null },
      select: { kind: true, currency: true, valuations: { orderBy: { valuedOn: 'desc' }, take: 1, select: { valuedOn: true, valueMinor: true } } },
    });
    const debts = await tx.debt.findMany({
      where: { workspaceId, archivedAt: null }, select: { currency: true, remainingMinor: true },
    });
    const cashFlow = await tx.$queryRaw<Flow[]>`
      SELECT currency, to_char(date_trunc(${range.group}::text, occurred_on::timestamp), 'YYYY-MM-DD') AS bucket,
        coalesce(sum(CASE WHEN kind = 'LOAN_COLLECTION' THEN interest_minor ELSE amount_minor END) FILTER (WHERE kind IN ('INCOME', 'INVESTMENT_INCOME', 'LOAN_COLLECTION')), 0)::text AS income,
        coalesce(sum(CASE WHEN kind = 'EXPENSE' THEN amount_minor WHEN kind = 'DEBT_PAYMENT' THEN interest_minor ELSE 0 END), 0)::text AS expenses
      FROM transactions
      WHERE workspace_id = ${workspaceId}::uuid AND voided_at IS NULL AND occurred_on BETWEEN ${dateKey(range.from)}::date AND ${dateKey(range.to)}::date
        AND kind IN ('INCOME', 'EXPENSE', 'DEBT_PAYMENT', 'INVESTMENT_INCOME', 'LOAN_COLLECTION')
      GROUP BY currency, bucket ORDER BY bucket, currency`;
    const expenseCategories = await tx.$queryRaw<{ currency: Currency; category: string; amountMinor: string }[]>`
      SELECT currency, coalesce(category, 'Chưa phân loại') AS category,
        sum(CASE WHEN kind = 'EXPENSE' THEN amount_minor ELSE interest_minor END)::text AS "amountMinor"
      FROM transactions
      WHERE workspace_id = ${workspaceId}::uuid AND voided_at IS NULL AND occurred_on BETWEEN ${dateKey(range.from)}::date AND ${dateKey(range.to)}::date
        AND (kind = 'EXPENSE' OR (kind = 'DEBT_PAYMENT' AND interest_minor > 0))
      GROUP BY currency, coalesce(category, 'Chưa phân loại')
      ORDER BY currency, sum(CASE WHEN kind = 'EXPENSE' THEN amount_minor ELSE interest_minor END) DESC, category`;
    const summary = new Map<Currency, ReturnType<typeof blankSummary>>();
    function totals(currency: Currency) {
      const existing = summary.get(currency);
      if (existing) return existing;
      const next = blankSummary(currency);
      summary.set(currency, next);
      return next;
    }
    for (const wallet of wallets) {
      const row = totals(wallet.currency);
      if (wallet.kind === 'CREDIT') row.debtsMinor -= wallet.balanceMinor;
      else row.walletAssetsMinor += wallet.balanceMinor;
    }
    for (const asset of assets) {
      const row = totals(asset.currency);
      const latest = asset.valuations[0];
      if (latest) {
        row.otherAssetsMinor += latest.valueMinor;
        if (asset.kind !== 'RECEIVABLE' && valuationState(latest.valuedOn, today) === 'STALE') row.staleValuations++;
      } else row.missingValuations++;
    }
    for (const position of await this.portfolios.dashboardPositions(tx, workspaceId)) {
      const row = totals(position.currency);
      if (position.marketMinor === null) row.missingValuations++;
      else row.otherAssetsMinor += position.marketMinor;
      if (position.priceStatus === 'STALE') row.staleValuations++;
    }
    for (const debt of debts) totals(debt.currency).debtsMinor += debt.remainingMinor;
    for (const flow of cashFlow) {
      const row = totals(flow.currency);
      row.incomeMinor += BigInt(flow.income);
      row.expensesMinor += BigInt(flow.expenses);
    }
    const groups = [...summary.values()].sort((a, b) => a.currency.localeCompare(b.currency));
    for (const row of groups) {
      row.assetsMinor = row.walletAssetsMinor + row.otherAssetsMinor;
      row.netWorthMinor = row.assetsMinor - row.debtsMinor;
      row.netCashFlowMinor = row.incomeMinor - row.expensesMinor;
    }
    const recent = await tx.ledgerTransaction.findMany({
      where: { workspaceId, voidedAt: null }, orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }], take: 6, include: receipt,
    });
    return { from: dateKey(range.from), to: dateKey(range.to), grouping: range.group, today: dateKey(today), groups, cashFlow, expenseCategories, recent };
  }
}
