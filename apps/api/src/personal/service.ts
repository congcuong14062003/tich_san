import { ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { digest } from '../crypto';
import { audit } from '../database';
import { Entitlements } from '../billing/entitlements';
import { Ledger } from '../finance/ledger';
import { FinanceResources } from '../finance/resources';
import { currentDay, dateKey, financeError, jsonMoney, parseDay, positive, postedDay } from '../finance/money';
import { Portfolios } from '../planning/portfolios';
import { RateLimit } from '../throttle';
import type { AlertReadDto, BudgetDto, CategoryDto, CollectDto, CommandDto, LendDto, PreferencesDto, RebalanceDto, ReconcileDto, RoutineDto, RunDto, TemplateDto } from './dto';
import { insights } from './insights';
import { nextOccurrence, normalize, parseCommand, stableId } from './math';
type Tx = Prisma.TransactionClient;
type ActionResult = { transactionIds: string[]; assetId?: string; routineId?: string; amountMinor?: string; portfolioId?: string; canUndo?: boolean };
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
}
@Injectable()
export class PersonalFinance {
  constructor(private readonly ledger: Ledger, private readonly resources: FinanceResources, private readonly rights: Entitlements,
    private readonly portfolios: Portfolios, private readonly limiter: RateLimit) {}
  overview = insights;
  async owner(tx: Tx, workspaceId: string) {
    const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    return (workspace.personalOwnerId ?? workspace.familyOwnerId)!;
  }
  async category(tx: Tx, workspaceId: string, id?: string | null, kind?: string) {
    if (!id) return null;
    const row = await tx.flowCategory.findFirst({ where: { id, workspaceId, archived: false, kind } });
    if (!row) throw new NotFoundException();
    return row;
  }
  categories(tx: Tx, workspaceId: string) { return tx.flowCategory.findMany({ where: { workspaceId }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] }); }
  async saveCategory(tx: Tx, workspaceId: string, input: CategoryDto, id?: string) {
    if (id && !await tx.flowCategory.findFirst({ where: { workspaceId, id } })) throw new NotFoundException();
    const duplicate = await tx.flowCategory.findFirst({ where: { workspaceId, kind: input.kind, name: input.name, id: id ? { not: id } : undefined } });
    if (duplicate) throw new ConflictException({ code: 'CATEGORY_EXISTS', message: 'Category already exists' });
    if (id) {
      const current = await tx.flowCategory.findUniqueOrThrow({ where: { id } });
      if (current.kind !== input.kind) financeError(409, 'CATEGORY_KIND', 'Category type cannot be changed');
      return tx.flowCategory.update({ where: { id }, data: input });
    }
    return tx.flowCategory.create({ data: { ...input, workspaceId } });
  }
  async saveBudget(tx: Tx, workspaceId: string, input: BudgetDto, id?: string) {
    if (id && !await tx.budget.findFirst({ where: { workspaceId, id } })) throw new NotFoundException();
    positive(BigInt(input.limitMinor));
    await this.category(tx, workspaceId, input.categoryId, 'EXPENSE');
    const duplicate = await tx.budget.findFirst({ where: { workspaceId, month: input.month, currency: input.currency,
      categoryId: input.categoryId ?? null, archived: false, id: id ? { not: id } : undefined } });
    if (!input.archived && duplicate) financeError(409, 'BUDGET_EXISTS', 'This category already has a budget for the period');
    const old = id ? await tx.budget.findUniqueOrThrow({ where: { id } }) : null;
    if (!input.archived && (!old || old.archived || old.month !== input.month)) {
      const count = await tx.budget.count({ where: { workspaceId, month: input.month, archived: false, id: id ? { not: id } : undefined } });
      await this.rights.checkCapacity(tx, workspaceId, 'BUDGETS', count, 'BUDGET_LIMIT');
    }
    return id ? tx.budget.update({ where: { id }, data: { ...input, categoryId: input.categoryId ?? null, limitMinor: BigInt(input.limitMinor) } })
      : tx.budget.create({ data: { ...input, categoryId: input.categoryId ?? null, workspaceId, limitMinor: BigInt(input.limitMinor) } });
  }
  async preferences(tx: Tx, workspaceId: string, input: PreferencesDto) {
    if (input.jars.reduce((sum, value) => sum + value, 0) !== 10000) financeError(400, 'JAR_TOTAL', 'Six jar weights must add to 100%');
    if (input.defaultWalletId) await this.ledger.wallet(tx, workspaceId, input.defaultWalletId);
    return tx.flowPreferences.upsert({ where: { workspaceId }, create: { workspaceId, ...input }, update: input });
  }
  readAlerts(tx: Tx, workspaceId: string, input: AlertReadDto) {
    return tx.flowPreferences.upsert({ where: { workspaceId }, create: { workspaceId, readAlerts: input.ids }, update: { readAlerts: input.ids } });
  }
  async action<T extends { requestId: string }>(tx: Tx, workspaceId: string, kind: string, input: T, fn: () => Promise<ActionResult>) {
    const requestHash = digest(canonical([kind, input]));
    const prior = await tx.financeAction.findUnique({ where: { workspaceId_requestId: { workspaceId, requestId: input.requestId } } });
    if (prior) {
      if (prior.requestHash !== requestHash) financeError(409, 'REQUEST_ALREADY_USED', 'Request ID has different input');
      return { ...(prior.result as object), actionId: prior.id, undone: !!prior.undoneAt };
    }
    const result = await fn();
    const row = await tx.financeAction.create({ data: { workspaceId, kind, requestId: input.requestId, requestHash, result: jsonMoney(result) as Prisma.InputJsonValue } });
    await tx.financeCheckin.upsert({ where: { workspaceId_occurredOn: { workspaceId, occurredOn: currentDay() } }, create: { workspaceId, occurredOn: currentDay() }, update: {} });
    return { ...result, actionId: row.id, undone: false };
  }
  async checkin(tx: Tx, workspaceId: string) {
    const today = currentDay();
    if (await tx.ledgerTransaction.count({ where: { workspaceId, kind: 'EXPENSE', voidedAt: null, occurredOn: today } })) financeError(409, 'HAS_EXPENSE', 'An expense is already recorded today');
    return tx.financeCheckin.upsert({ where: { workspaceId_occurredOn: { workspaceId, occurredOn: today } }, create: { workspaceId, occurredOn: today }, update: {} });
  }
  async rebalance(tx: Tx, workspaceId: string, input: RebalanceDto) {
    return this.action(tx, workspaceId, 'BUDGET_REBALANCE', input, async () => {
      const source = await tx.budget.findFirst({ where: { id: input.sourceId, workspaceId, archived: false } });
      const target = await tx.budget.findFirst({ where: { id: input.destinationId, workspaceId, archived: false } });
      if (!source || !target) throw new NotFoundException();
      if (source.id === target.id || source.currency !== target.currency || source.month !== target.month || !source.categoryId || !target.categoryId)
        financeError(400, 'BUDGET_SCOPE', 'Choose category budgets in the same period and currency');
      const overview = await insights(tx, workspaceId, source.currency, source.month);
      const amount = positive(BigInt(input.amountMinor));
      const available = overview.budgets.find(row => row.id === source.id)!;
      if (amount > available.remainingMinor || amount >= source.limitMinor) financeError(409, 'BUDGET_FUNDS', 'The source has insufficient unused budget');
      await tx.budget.update({ where: { id: source.id }, data: { limitMinor: { decrement: amount } } });
      await tx.budget.update({ where: { id: target.id }, data: { limitMinor: { increment: amount } } });
      return { transactionIds: [], canUndo: false };
    });
  }
  templates(tx: Tx, workspaceId: string) { return tx.quickTemplate.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } }); }
  async saveTemplate(tx: Tx, workspaceId: string, input: TemplateDto, id?: string) {
    const old = id ? await tx.quickTemplate.findFirst({ where: { id, workspaceId } }) : null;
    if (id && !old) throw new NotFoundException();
    const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
    if (wallet.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'Choose an active wallet');
    positive(BigInt(input.amountMinor));
    await this.category(tx, workspaceId, input.categoryId, input.kind);
    if (input.businessCostBps && input.kind !== 'INCOME') financeError(400, 'TEMPLATE_BUNDLE', 'Business cost is only used with income');
    if (!input.archived && (!old || old.archived)) await this.rights.checkCapacity(tx, workspaceId, 'QUICK_TEMPLATES',
      await tx.quickTemplate.count({ where: { workspaceId, archived: false } }), 'TEMPLATE_LIMIT');
    const data = { ...input, currency: wallet.currency, categoryId: input.categoryId ?? null, businessCostBps: input.businessCostBps ?? null, amountMinor: BigInt(input.amountMinor) };
    return id ? tx.quickTemplate.update({ where: { id }, data }) : tx.quickTemplate.create({ data: { ...data, workspaceId } });
  }
  async executeTemplate(tx: Tx, workspaceId: string, id: string, input: RunDto) {
    return this.action(tx, workspaceId, 'TEMPLATE', { ...input, id }, async () => {
      const template = await tx.quickTemplate.findFirst({ where: { workspaceId, id, archived: false } });
      if (!template) throw new NotFoundException();
      const income = await this.ledger.movement(tx, workspaceId, { kind: template.kind as 'INCOME' | 'EXPENSE', walletId: template.walletId,
        categoryId: template.categoryId ?? undefined, amountMinor: template.amountMinor.toString(), occurredOn: input.occurredOn,
        note: template.name, requestId: input.requestId });
      const ids = [income.id], cost = template.amountMinor * BigInt(template.businessCostBps ?? 0) / 10000n;
      if (cost) {
        const expense = await this.ledger.movement(tx, workspaceId, { kind: 'EXPENSE', walletId: template.walletId,
          amountMinor: cost.toString(), occurredOn: input.occurredOn, note: 'Giá vốn · ' + template.name,
          category: 'Giá vốn kinh doanh', requestId: stableId(input.requestId + ':cost') });
        ids.push(expense.id);
      }
      return { transactionIds: ids, canUndo: true };
    });
  }
  routines(tx: Tx, workspaceId: string) { return tx.routine.findMany({ where: { workspaceId }, orderBy: { nextOn: 'asc' } }); }
  async saveRoutine(tx: Tx, workspaceId: string, input: RoutineDto, id?: string) {
    const old = id ? await tx.routine.findFirst({ where: { id, workspaceId } }) : null;
    if (id && !old) throw new NotFoundException();
    const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
    if (wallet.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'Choose an active wallet');
    positive(BigInt(input.amountMinor));
    const date = parseDay(input.startsOn);
    if (input.kind === 'TRANSFER') {
      if (!input.destinationWalletId || input.destinationWalletId === wallet.id) financeError(400, 'TRANSFER_TARGET', 'Choose another wallet');
      const destination = await this.ledger.wallet(tx, workspaceId, input.destinationWalletId!);
      if (destination.currency !== wallet.currency) financeError(400, 'CURRENCY_MISMATCH', 'Choose wallets in the same currency');
      if (input.categoryId) financeError(400, 'TRANSFER_CATEGORY', 'Transfers have no category');
    } else if (input.destinationWalletId) financeError(400, 'TRANSFER_TARGET', 'Only transfers have a destination');
    await this.category(tx, workspaceId, input.categoryId, input.kind);
    if (input.autoExecute) await this.rights.require(tx, await this.owner(tx, workspaceId), 'AUTO_RECURRING');
    if (old && dateKey(old.startsOn) !== input.startsOn) financeError(409, 'ROUTINE_ANCHOR', 'The initial date is immutable; create another schedule');
    const data = { ...input, startsOn: date, categoryId: input.categoryId ?? null, destinationWalletId: input.destinationWalletId ?? null,
      currency: wallet.currency, amountMinor: BigInt(input.amountMinor), lastError: null };
    return id ? tx.routine.update({ where: { id }, data }) : tx.routine.create({ data: { ...data, nextOn: date, workspaceId } });
  }
  async runRoutine(tx: Tx, workspaceId: string, id: string, input: RunDto, automatic = false) {
    const routine = await tx.routine.findFirst({ where: { id, workspaceId } });
    if (!routine) throw new NotFoundException();
    const date = postedDay(input.occurredOn);
    const prior = await tx.routineRun.findUnique({ where: { routineId_occurredOn: { routineId: id, occurredOn: date } } });
    if (prior) return { transactionId: prior.transactionId, repeated: true };
    if (!routine.active || routine.nextOn.getTime() !== date.getTime() || routine.remainingRuns === 0) financeError(409, 'ROUTINE_DUE', 'This period is not the next due occurrence');
    if (automatic) await this.rights.require(tx, await this.owner(tx, workspaceId), 'AUTO_RECURRING');
    const movement = await this.ledger.movement(tx, workspaceId, { kind: routine.kind as 'INCOME' | 'EXPENSE' | 'TRANSFER',
      walletId: routine.walletId, destinationWalletId: routine.destinationWalletId ?? undefined, categoryId: routine.categoryId ?? undefined,
      amountMinor: (routine.remainingRuns === 1 && routine.finalAmountMinor !== null ? routine.finalAmountMinor : routine.amountMinor).toString(),
      occurredOn: input.occurredOn, note: 'Định kỳ · ' + routine.name, requestId: stableId(id + ':' + input.occurredOn) });
    await tx.routineRun.create({ data: { routineId: id, occurredOn: date, transactionId: movement.id } });
    await tx.routine.update({ where: { id }, data: { nextOn: nextOccurrence(date, routine.frequency, routine.startsOn),
      lastError: null, remainingRuns: routine.remainingRuns === null ? null : routine.remainingRuns - 1,
      active: routine.remainingRuns !== 1 } });
    return { transactionId: movement.id, repeated: false };
  }
  async reconcile(tx: Tx, workspaceId: string, input: ReconcileDto) {
    return this.action(tx, workspaceId, 'RECONCILE', input, async () => {
      const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
      const delta = BigInt(input.actualMinor) - wallet.balanceMinor;
      const row = await this.ledger.adjustment(tx, workspaceId, wallet.id, delta, input.occurredOn, input.requestId, input.reason);
      return { transactionIds: row ? [row.id] : [], amountMinor: delta.toString(), canUndo: true };
    });
  }
  async split(tx: Tx, workspaceId: string, input: CommandDto, amount: bigint, people: number): Promise<ActionResult> {
    const categoryId = input.categoryId ?? undefined;
    const personal = (amount + BigInt(people - 1)) / BigInt(people), others = amount - personal;
    const row = await this.ledger.movement(tx, workspaceId, { kind: 'EXPENSE', walletId: input.walletId, categoryId,
      amountMinor: personal.toString(), occurredOn: input.occurredOn!, requestId: input.requestId, note: input.text.slice(0, 500) });
    const ids = [row.id];
    let assetId: string | undefined;
    if (others) {
      const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
      const adjustment = await this.ledger.adjustment(tx, workspaceId, wallet.id, -others, input.occurredOn!, stableId(input.requestId + ':receivable'), 'Ứng hộ · ' + input.text.slice(0, 150));
      ids.push(adjustment!.id);
      const asset = await this.resources.createAsset(tx, workspaceId, { name: 'Phải thu · ' + input.text.slice(0, 85), kind: 'RECEIVABLE',
        currency: wallet.currency, costMinor: others.toString() });
      await this.resources.valueAsset(tx, workspaceId, asset.id, { valueMinor: others.toString(), valuedOn: input.occurredOn! });
      assetId = asset.id;
    }
    return { transactionIds: ids, assetId, amountMinor: others.toString(), canUndo: true };
  }
  async loans(tx: Tx, workspaceId: string) {
    const assets = await tx.asset.findMany({ where: { workspaceId, loanStartedOn: { not: null } },
      orderBy: [{ loanStartedOn: 'desc' }, { id: 'desc' }], include: {
        valuations: { orderBy: { valuedOn: 'desc' }, take: 1 },
        loanTransactions: { orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }], take: 100,
          include: { entries: { where: { account: 'WALLET', reversing: false }, select: { wallet: { select: { name: true } } } } } },
      } });
    return assets.map(asset => ({ id: asset.id, name: asset.name, currency: asset.currency,
      principalMinor: asset.costMinor, remainingMinor: asset.valuations[0]?.valueMinor ?? 0n,
      startedOn: asset.loanStartedOn, dueOn: asset.loanDueOn,
      transactions: asset.loanTransactions.map(row => ({ id: row.id, kind: row.kind, occurredOn: row.occurredOn,
        principalMinor: row.principalMinor, interestMinor: row.interestMinor, walletName: row.entries[0]?.wallet?.name, note: row.note })) }));
  }
  async lend(tx: Tx, workspaceId: string, input: LendDto) {
    return this.action(tx, workspaceId, 'LEND', input, async () => {
      const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
      const amount = positive(BigInt(input.amountMinor)), occurredOn = postedDay(input.occurredOn);
      const dueOn = input.dueOn ? parseDay(input.dueOn) : null;
      if (!input.name.trim() || (dueOn && dueOn < occurredOn)) financeError(400, 'LOAN_INPUT', 'Enter a borrower and a due date on or after the loan date');
      const asset = await this.resources.createAsset(tx, workspaceId, { name: input.name.trim(), kind: 'RECEIVABLE', currency: wallet.currency, costMinor: amount.toString() });
      await tx.asset.update({ where: { id: asset.id }, data: { loanStartedOn: occurredOn, loanDueOn: dueOn } });
      await this.resources.valueAsset(tx, workspaceId, asset.id, { valueMinor: amount.toString(), valuedOn: input.occurredOn }, true);
      const row = await this.ledger.receivable(tx, workspaceId, asset.id, wallet.id, amount, 0n, true,
        input.occurredOn, input.requestId, input.note?.trim() || 'Cho vay · ' + asset.name);
      return { transactionIds: [row.id], assetId: asset.id, amountMinor: amount.toString(), canUndo: false };
    });
  }
  async collect(tx: Tx, workspaceId: string, id: string, input: CollectDto) {
    return this.action(tx, workspaceId, 'COLLECT', { ...input, id }, async () => {
      const asset = await tx.asset.findFirst({ where: { id, workspaceId, kind: 'RECEIVABLE', archivedAt: null }, include: { valuations: { orderBy: { valuedOn: 'desc' }, take: 1 } } });
      if (!asset) throw new NotFoundException();
      const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
      const latest = asset.valuations[0], amount = BigInt(input.amountMinor), interest = BigInt(input.interestMinor ?? '0');
      positive(amount + interest);
      if (asset.includedWalletId || wallet.currency !== asset.currency || !latest || amount > latest.valueMinor || postedDay(input.occurredOn) < latest.valuedOn)
        financeError(409, 'RECEIVABLE_AMOUNT', 'Check currency, date and remaining receivable');
      await this.resources.valueAsset(tx, workspaceId, id, { valueMinor: (latest.valueMinor - amount).toString(), valuedOn: input.occurredOn }, true);
      const row = await this.ledger.receivable(tx, workspaceId, id, wallet.id, amount, interest, false,
        input.occurredOn, input.requestId, input.note?.trim() || 'Thu hồi · ' + asset.name);
      return { transactionIds: [row.id], assetId: id, canUndo: false };
    });
  }
  async preview(text: string, tx?: Tx, workspaceId?: string) {
    const draft = parseCommand(text);
    if (!tx || !workspaceId) return draft;
    const [wallets, categories, prefs] = await Promise.all([tx.wallet.findMany({ where: { workspaceId, archivedAt: null, currency: 'VND' } }), this.categories(tx, workspaceId), tx.flowPreferences.findUnique({ where: { workspaceId } })]);
    const normalized = normalize(text);
    const matches = wallets.filter(wallet => wallet.name.length >= 2 && normalized.includes(normalize(wallet.name)));
    draft.walletId = matches.length === 1 ? matches[0].id : prefs?.defaultWalletId ?? undefined;
    const kind = draft.intent === 'INCOME' || draft.intent === 'BUSINESS' ? 'INCOME' : 'EXPENSE';
    const groups: [RegExp, string[]][] = kind === 'INCOME' ? [
      [/doanh thu|kinh doanh|ban hang/, ['doanh thu','kinh doanh','business']],
      [/co tuc|tien lai|cho thue/, ['cho thue','thu nhap thu dong','lai']],
      [/luong|thuong/, ['luong','thuong','salary']],
    ] : [
      [/gui xe|xang|taxi|grab|xe buyt/, ['di lai','giao thong','transport']],
      [/thue nha|dien|nuoc|internet/, ['nha o','dien nuoc']],
      [/phim|giai tri|netflix|game/, ['giai tri','entertainment']],
      [/an |cafe|ca phe|tra sua|lau|bun|pho|com /, ['an uong','food','ca phe']],
    ];
    for (const [pattern, names] of groups) {
      if (!pattern.test(normalized)) continue;
      const category = categories.find(row => !row.archived && row.kind === kind && names.some(name => normalize(row.name).includes(name)));
      if (category) { draft.categoryId = category.id; break; }
    }
    return draft;
  }
  async command(tx: Tx, workspaceId: string, actorId: string, input: CommandDto) {
    return this.action(tx, workspaceId, 'COMMAND', input, async () => {
      const draft = await this.preview(input.text, tx, workspaceId), wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
      const categoryId = input.categoryId === undefined ? draft.categoryId : input.categoryId ?? undefined;
      if (wallet.currency !== 'VND') financeError(400, 'COMMAND_CURRENCY', 'Text amounts are VND; use regular forms for other currencies');
      const rights = await this.rights.forUser(tx, await this.owner(tx, workspaceId));
      const quota = rights.features.find(row => row.feature === 'SMART_COMMANDS_DAILY');
      if (!quota?.enabled) financeError(409, 'PREMIUM_REQUIRED', 'Smart entry is not enabled');
      if (quota.quota !== null) {
        try { await this.limiter.check('smart:' + actorId + ':' + dateKey(currentDay()), quota.quota, 86400000); }
        catch (error) {
          if (error instanceof HttpException && error.getStatus() === 429) throw new HttpException({ code: 'SMART_QUOTA', message: 'Daily smart-entry quota reached' }, 429);
          throw error;
        }
      }
      const occurredOn = input.occurredOn ?? dateKey(currentDay());
      postedDay(occurredOn);
      const complete = { ...input, categoryId, occurredOn };
      const amount = BigInt(draft.amountMinor);
      if (draft.intent === 'SPLIT') return this.split(tx, workspaceId, complete, amount, draft.people!);
      if (draft.intent === 'RECONCILE') {
        const row = await this.ledger.adjustment(tx, workspaceId, wallet.id, amount - wallet.balanceMinor, occurredOn, input.requestId, draft.description);
        return { transactionIds: row ? [row.id] : [], canUndo: true };
      }
      if (draft.intent === 'BUSINESS') {
        const income = await this.ledger.movement(tx, workspaceId, { kind: 'INCOME', walletId: wallet.id, categoryId,
          amountMinor: amount.toString(), occurredOn, requestId: input.requestId, note: draft.description });
        const ids = [income.id], cost = amount * BigInt(draft.costBps!) / 10000n;
        if (cost) {
          const expense = await this.ledger.movement(tx, workspaceId, { kind: 'EXPENSE', walletId: wallet.id, category: 'Giá vốn kinh doanh',
            amountMinor: cost.toString(), occurredOn, requestId: stableId(input.requestId + ':cost'), note: 'Giá vốn · ' + draft.description });
          ids.push(expense.id);
        }
        return { transactionIds: ids, canUndo: true };
      }
      if (draft.intent === 'INSTALLMENT') {
        if (wallet.kind !== 'CREDIT' || !input.repaymentWalletId) financeError(400, 'INSTALLMENT_WALLETS', 'Select a credit wallet and a repayment wallet');
        const repayment = await this.ledger.wallet(tx, workspaceId, input.repaymentWalletId!);
        if (repayment.kind === 'CREDIT' || repayment.currency !== wallet.currency) financeError(400, 'INSTALLMENT_WALLETS', 'Select a cash/bank repayment wallet in the same currency');
        const purchase = await this.ledger.movement(tx, workspaceId, { kind: 'EXPENSE', walletId: wallet.id, categoryId,
          amountMinor: amount.toString(), occurredOn, requestId: input.requestId, note: draft.description });
        const months = draft.months!, installment = positive(amount / BigInt(months));
        const startsOn = nextOccurrence(parseDay(occurredOn), 'MONTHLY', parseDay(occurredOn));
        const routine = await tx.routine.create({ data: { workspaceId, walletId: repayment.id, destinationWalletId: wallet.id, currency: wallet.currency,
          name: 'Trả góp · ' + draft.description.slice(0, 85), kind: 'TRANSFER', amountMinor: installment, frequency: 'MONTHLY',
          startsOn: parseDay(occurredOn), nextOn: startsOn, remainingRuns: months, finalAmountMinor: amount - installment * BigInt(months - 1) } });
        return { transactionIds: [purchase.id], routineId: routine.id, canUndo: true };
      }
      if (draft.intent === 'INVESTMENT') {
        let portfolio = await tx.portfolio.findFirst({ where: { workspaceId, currency: wallet.currency, archivedAt: null } });
        if (!portfolio) {
          const investmentWallet = wallet.kind === 'INVESTMENT' ? wallet : await this.resources.createWallet(tx, workspaceId,
            { name: 'Ví đầu tư', kind: 'INVESTMENT', currency: wallet.currency, openingMinor: '0' });
          portfolio = await this.portfolios.create(tx, workspaceId, { name: 'Danh mục đầu tư', walletId: investmentWallet.id, costMethod: 'AVERAGE' });
        }
        const holding = await tx.portfolioHolding.findFirst({ where: { workspaceId, portfolioId: portfolio.id, ticker: draft.ticker } })
          ?? await this.portfolios.createHolding(tx, workspaceId, portfolio.id, { name: draft.ticker!, ticker: draft.ticker!, kind: draft.assetKind! });
        const ids: string[] = [];
        if (portfolio.walletId !== wallet.id) {
          const transfer = await this.ledger.movement(tx, workspaceId, { kind: 'TRANSFER', walletId: wallet.id, destinationWalletId: portfolio.walletId,
            amountMinor: amount.toString(), occurredOn, requestId: stableId(input.requestId + ':fund') });
          ids.push(transfer.id);
        }
        await this.portfolios.trade(tx, workspaceId, portfolio.id, { kind: 'BUY', holdingId: holding.id, quantity: draft.quantity!,
          grossMinor: amount.toString(), feesMinor: '0', taxMinor: '0', occurredOn, requestId: input.requestId });
        return { transactionIds: ids, portfolioId: portfolio.id, canUndo: false };
      }
      const movement = await this.ledger.movement(tx, workspaceId, { kind: draft.intent, walletId: wallet.id, categoryId,
        amountMinor: amount.toString(), occurredOn, requestId: input.requestId, note: draft.description });
      return { transactionIds: [movement.id], canUndo: true };
    });
  }
  async undo(tx: Tx, workspaceId: string, actorId: string, id: string) {
    const action = await tx.financeAction.findFirst({ where: { id, workspaceId } });
    if (!action) throw new NotFoundException();
    if (action.undoneAt) return { undone: true };
    const result = action.result as unknown as ActionResult;
    if (!result.canUndo || Date.now() - action.createdAt.getTime() > 300000) financeError(409, 'UNDO_WINDOW', 'Undo is available for five minutes on supported entries');
    if (await tx.ledgerTransaction.count({ where: { workspaceId, replacesId: { in: result.transactionIds } } })) financeError(409, 'UNDO_DEPENDENCY', 'A transaction was edited after this action');
    if (result.assetId) {
      if (await tx.ledgerTransaction.count({ where: { workspaceId, loanAssetId: result.assetId } })) financeError(409, 'UNDO_DEPENDENCY', 'Collections have already been recorded');
      const asset = await tx.asset.findFirstOrThrow({ where: { id: result.assetId, workspaceId }, include: { valuations: { orderBy: { valuedOn: 'desc' }, take: 1 } } });
      if (asset.valuations[0]?.valueMinor.toString() !== result.amountMinor) financeError(409, 'UNDO_DEPENDENCY', 'The receivable has changed');
      await tx.asset.update({ where: { id: asset.id }, data: { archivedAt: new Date() } });
    }
    if (result.routineId) {
      if (await tx.routineRun.count({ where: { routineId: result.routineId } })) financeError(409, 'UNDO_DEPENDENCY', 'Installment payments already exist');
      await tx.routine.update({ where: { id: result.routineId }, data: { active: false } });
    }
    for (const transactionId of [...result.transactionIds].reverse()) await this.ledger.void(tx, workspaceId, transactionId);
    await tx.financeAction.update({ where: { id }, data: { undoneAt: new Date() } });
    await audit(tx, actorId, 'finance.action.undone');
    return { undone: true };
  }
}
