import type { Prisma, Currency } from '@prisma/client';
import { currentDay, dateKey } from '../finance/money';
import { cycle, currentCycle, jars, scheduledAmount } from './math';
export async function insights(tx: Prisma.TransactionClient, workspaceId: string, currency: Currency, month?: string) {
  const now = currentDay(), today = dateKey(now);
  const prefs = await tx.flowPreferences.findUnique({ where: { workspaceId } });
  const selected = month ?? currentCycle(now, prefs?.financialDay ?? 1);
  const { from, end } = cycle(selected, prefs?.financialDay ?? 1);
  const rows = await tx.ledgerTransaction.findMany({ where: { workspaceId, currency, voidedAt: null, occurredOn: { gte: from, lte: end } },
    include: { categoryRef: true } });
  const budgets = await tx.budget.findMany({ where: { workspaceId, month: selected, currency, archived: false }, include: { category: true }, orderBy: { name: 'asc' } });
  const wallets = await tx.wallet.findMany({ where: { workspaceId, currency, archivedAt: null } });
  const debts = await tx.debt.findMany({ where: { workspaceId, currency, archivedAt: null, remainingMinor: { gt: 0 } } });
  const routines = await tx.routine.findMany({ where: { workspaceId, currency, active: true }, orderBy: { nextOn: 'asc' } });
  const checkins = await tx.financeCheckin.findMany({ where: { workspaceId }, orderBy: { occurredOn: 'desc' }, take: 370 });
  const expense = rows.filter(row => row.kind === 'EXPENSE' || (row.kind === 'DEBT_PAYMENT' && (row.interestMinor ?? 0n) > 0n));
  const income = rows.filter(row => row.kind === 'INCOME' || row.kind === 'INVESTMENT_INCOME' || row.kind === 'LOAN_COLLECTION');
  const sum = (values: typeof rows) => values.reduce((total, row) => total + (row.kind === 'LOAN_COLLECTION' ? row.interestMinor ?? 0n : row.amountMinor), 0n);
  const spent = (values: typeof rows) => values.reduce((total, row) => total + (row.kind === 'DEBT_PAYMENT' ? row.interestMinor ?? 0n : row.amountMinor), 0n);
  const incomeMinor = sum(income), expenseMinor = spent(expense);
  const essentialMinor = spent(expense.filter(row => row.categoryRef?.essential));
  const passiveMinor = sum(income.filter(row => row.kind === 'INVESTMENT_INCOME' || row.kind === 'LOAN_COLLECTION' || row.categoryRef?.incomeKind === 'PASSIVE'));
  const budgetRows = budgets.map(budget => {
    const used = spent(expense.filter(row => !budget.categoryId || row.categoryId === budget.categoryId));
    return { ...budget, spentMinor: used, remainingMinor: budget.limitMinor - used,
      usedBps: Number(used * 10000n / budget.limitMinor) };
  });
  const liquidity = wallets.filter(wallet => ['CASH', 'BANK', 'E_WALLET'].includes(wallet.kind)).reduce((total, row) => total + row.balanceMinor, 0n);
  const scheduled = routines.filter(row => row.kind === 'EXPENSE' && row.nextOn <= end)
    .reduce((total, row) => total + scheduledAmount(row, end), 0n);
  const debtDue = debts.filter(row => row.dueOn && row.dueOn <= end).reduce((total, row) => total + row.remainingMinor, 0n);
  const creditDue = wallets.filter(row => row.kind === 'CREDIT' && row.balanceMinor < 0n).reduce((total, row) => total - row.balanceMinor, 0n);
  const obligationsMinor = scheduled + debtDue + creditDue;
  const trueBalanceMinor = liquidity - obligationsMinor;
  const remainingDays = Math.max(1, Math.floor((end.getTime() - now.getTime()) / 86400000) + 1);
  const overall = budgetRows.find(row => !row.categoryId);
  const remainingBudget = overall ? overall.remainingMinor : budgetRows.reduce((total, row) => total + row.remainingMinor, 0n);
  const safePool = budgetRows.length ? (remainingBudget < trueBalanceMinor ? remainingBudget : trueBalanceMinor) : trueBalanceMinor;
  const dailySafeMinor = (safePool > 0n ? safePool : 0n) / BigInt(remainingDays);
  const week = await tx.ledgerTransaction.aggregate({ where: { workspaceId, currency, kind: 'EXPENSE', voidedAt: null,
    occurredOn: { gte: new Date(now.getTime() - 6 * 86400000), lte: now } }, _sum: { amountMinor: true } });
  const weekExpense = week._sum.amountMinor ?? 0n;
  const burnRateDays = weekExpense > 0n ? Number((trueBalanceMinor > 0n ? trueBalanceMinor : 0n) * 7n / weekExpense) : null;
  const read = new Set(Array.isArray(prefs?.readAlerts) ? prefs.readAlerts as string[] : []);
  const alerts: { id: string; level: 'CRITICAL' | 'WARNING' | 'INFO'; text: string; read: boolean }[] = [];
  function alert(id: string, level: 'CRITICAL' | 'WARNING' | 'INFO', text: string) { alerts.push({ id, level, text, read: read.has(id) }); }
  if (trueBalanceMinor < 0n) alert('liquidity:' + today, 'CRITICAL', 'Thanh khoản thấp hơn nghĩa vụ dự kiến trong kỳ. Đối chiếu lịch thanh toán và sao kê.');
  for (const debt of debts) if (debt.dueOn && debt.dueOn.getTime() - now.getTime() <= 3 * 86400000)
    alert('debt:' + debt.id + ':' + dateKey(debt.dueOn), 'CRITICAL', 'Khoản nợ “' + debt.name + '” đã hoặc sắp đến hạn trong 3 ngày.');
  const progress = (now.getTime() - from.getTime()) / (end.getTime() - from.getTime() + 86400000);
  for (const budget of budgetRows) if (budget.usedBps > 10000 || (budget.usedBps >= 8000 && progress < 0.5))
    alert('budget:' + budget.id + ':' + selected, budget.usedBps > 10000 ? 'CRITICAL' : 'WARNING', 'Ngân sách “' + budget.name + '” đã dùng ' + (budget.usedBps / 100).toFixed(0) + '%.');
  for (const wallet of wallets) if (wallet.kind === 'CREDIT' && wallet.balanceMinor < 0n && wallet.dueDay) {
    const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(wallet.dueDay, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate())));
    if (due >= now && due.getTime() - now.getTime() <= 3 * 86400000)
      alert('credit:' + wallet.id + ':' + selected, 'CRITICAL', 'Thẻ “' + wallet.name + '” sắp tới ngày thanh toán. Kiểm tra số phải trả trên sao kê.');
  }
  const previousFrom = new Date(from); previousFrom.setUTCMonth(previousFrom.getUTCMonth() - 1);
  const previousEnd = new Date(from.getTime() - 86400000);
  const previousThrough = new Date(Math.min(previousEnd.getTime(), previousFrom.getTime() + Math.max(0, now.getTime() - from.getTime())));
  const previous = await tx.ledgerTransaction.groupBy({ by: ['kind'], where: { workspaceId, currency, voidedAt: null, occurredOn: { gte: previousFrom, lte: previousThrough }, kind: { in: ['INCOME', 'INVESTMENT_INCOME', 'LOAN_COLLECTION', 'EXPENSE'] } }, _sum: { amountMinor: true, interestMinor: true } });
  const priorExpense = previous.find(row => row.kind === 'EXPENSE')?._sum.amountMinor ?? 0n;
  const priorIncome = previous.filter(row => row.kind !== 'EXPENSE').reduce((sum, row) => sum + ((row.kind === 'LOAN_COLLECTION' ? row._sum.interestMinor : row._sum.amountMinor) ?? 0n), 0n);
  if (priorExpense > 0n && priorIncome > 0n && incomeMinor > 0n && expenseMinor > priorExpense && expenseMinor * priorIncome > priorExpense * incomeMinor)
    alert('lifestyle:' + selected, 'WARNING', 'Chi tiêu đang tăng nhanh hơn thu nhập so với phần kỳ tương ứng trước. Kiểm tra các danh mục linh hoạt.');
  for (const routine of routines) if (routine.nextOn <= now) alert('routine:' + routine.id + ':' + dateKey(routine.nextOn), 'INFO',
    'Lịch “' + routine.name + '” đến hạn' + (routine.lastError ? ': ' + routine.lastError : '.'));
  const weights = (prefs?.jars as number[] | undefined) ?? [5500, 1000, 1000, 1000, 1000, 500];
  let distributed = 0n;
  const jarRows = jars.map((jar, index) => {
    const allocated = index === 5 ? incomeMinor - distributed : incomeMinor * BigInt(weights[index]) / 10000n;
    distributed += allocated;
    return { jar, weightBps: weights[index], allocatedMinor: allocated,
      spentMinor: spent(expense.filter(row => (row.categoryRef?.jar ?? 'NEC') === jar)) };
  });
  let streak = 0, expected = new Date(now);
  if (!checkins.some(row => dateKey(row.occurredOn) === today)) expected = new Date(now.getTime() - 86400000);
  const days = new Set(checkins.map(row => dateKey(row.occurredOn)));
  while (days.has(dateKey(expected))) { streak++; expected = new Date(expected.getTime() - 86400000); }
  const suggestions = budgetRows.filter(row => row.categoryId && row.remainingMinor < 0n).flatMap(over => {
    const donor = budgetRows.find(row => row.categoryId && row.remainingMinor > 0n && row.id !== over.id);
    return donor ? [{ sourceId: donor.id, destinationId: over.id, amountMinor: donor.remainingMinor < -over.remainingMinor ? donor.remainingMinor : -over.remainingMinor }] : [];
  });
  return { currency, month: selected, from: dateKey(from), to: dateKey(end), today, prefs: prefs ?? { financialDay: 1, defaultWalletId: null, jars: weights, readAlerts: [] },
    incomeMinor, expenseMinor, passiveMinor, essentialMinor, liquidityMinor: liquidity, obligationsMinor, trueBalanceMinor, dailySafeMinor, burnRateDays,
    exhaustionOn: burnRateDays === null || burnRateDays > 36500 ? null : dateKey(new Date(now.getTime() + burnRateDays * 86400000)),
    freedomBps: essentialMinor > 0n ? Number(passiveMinor * 10000n / essentialMinor) : null,
    runwayMonths: essentialMinor > 0n ? Number(liquidity * 100n / essentialMinor) / 100 : null,
    budgets: budgetRows, jars: jarRows, alerts, suggestions, streak, checkedInToday: days.has(today), checkinCount: checkins.length };
}
