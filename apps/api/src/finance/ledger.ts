import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Currency, type LedgerAccount, type Wallet } from '@prisma/client';
import { digest } from '../crypto';
import type { DebtPaymentDto, HistoryQuery, MovementDto } from './dto';
import { assertWalletBalance, financeError, parseDay, positive, postedDay } from './money';

type Posting = { account: LedgerAccount; walletId?: string | null; amountMinor: bigint };
type Draft = Omit<Prisma.LedgerTransactionUncheckedCreateInput, 'entries' | 'workspaceId'>;
type Booked = Prisma.LedgerTransactionGetPayload<{ include: typeof receipt }>;
const editableKinds = ['INCOME', 'EXPENSE', 'TRANSFER'];

export const receipt = {
  entries: {
    where: { reversing: false, account: 'WALLET' },
    select: { walletId: true, amountMinor: true, wallet: { select: { name: true } } },
  },
  debt: { select: { name: true } },
} as const satisfies Prisma.LedgerTransactionInclude;

@Injectable()
export class Ledger {
  async wallet(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const wallet = await tx.wallet.findFirst({ where: { workspaceId, id } });
    if (!wallet) throw new NotFoundException();
    return wallet;
  }

  async debt(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const debt = await tx.debt.findFirst({ where: { workspaceId, id } });
    if (!debt) throw new NotFoundException();
    return debt;
  }

  private async apply(tx: Prisma.TransactionClient, workspaceId: string, postings: Posting[]) {
    const changes = new Map<string, bigint>();
    for (const entry of postings) {
      if (entry.walletId) changes.set(entry.walletId, (changes.get(entry.walletId) ?? 0n) + entry.amountMinor);
    }
    for (const [walletId, delta] of changes) {
      const wallet = await this.wallet(tx, workspaceId, walletId);
      const balanceMinor = wallet.balanceMinor + delta;
      if (wallet.archivedAt && balanceMinor !== 0n) financeError(409, 'WALLET_ARCHIVED', 'Restore this wallet before changing its balance');
      assertWalletBalance(balanceMinor, wallet.kind === 'CREDIT');
      if (wallet.kind === 'CREDIT' && wallet.creditLimitMinor !== null && -balanceMinor > wallet.creditLimitMinor) financeError(409, 'CREDIT_LIMIT', 'Credit limit exceeded');
      await tx.wallet.update({ where: { workspaceId_id_currency: { workspaceId, id: walletId, currency: wallet.currency } }, data: { balanceMinor } });
    }
  }

  private async recordEntries(tx: Prisma.TransactionClient, workspaceId: string, transactionId: string, currency: Currency, postings: Posting[], reversing = false) {
    const total = postings.reduce((sum, entry) => sum + entry.amountMinor, 0n);
    if (total !== 0n) throw new Error('Unbalanced ledger transaction');
    await tx.transactionEntry.createMany({
      data: postings.filter(entry => entry.amountMinor !== 0n).map(entry => ({
        workspaceId, transactionId, currency, ...entry, reversing,
      })),
    });
  }

  private async create(tx: Prisma.TransactionClient, workspaceId: string, draft: Draft, postings: Posting[]) {
    const row = await tx.ledgerTransaction.create({ data: { ...draft, workspaceId } });
    await this.recordEntries(tx, workspaceId, row.id, draft.currency, postings);
    if (draft.kind !== 'OPENING') await tx.financeCheckin.upsert({ where: { workspaceId_occurredOn: { workspaceId, occurredOn: postedDay() } }, create: { workspaceId, occurredOn: postedDay() }, update: {} });
    return tx.ledgerTransaction.findFirstOrThrow({ where: { workspaceId, id: row.id }, include: receipt });
  }

  private async repeated(tx: Prisma.TransactionClient, workspaceId: string, requestId: string, requestHash: string) {
    const prior = await tx.ledgerTransaction.findUnique({
      where: { workspaceId_requestId: { workspaceId, requestId } }, include: receipt,
    });
    if (prior && prior.requestHash !== requestHash) financeError(409, 'REQUEST_ALREADY_USED', 'An idempotency key was used with a different request');
    return prior;
  }

  async opening(tx: Prisma.TransactionClient, wallet: Wallet, amount: bigint, date: Date) {
    if (!amount) return;
    const postings = [
      { account: 'WALLET', walletId: wallet.id, amountMinor: amount },
      { account: 'OPENING', amountMinor: -amount },
    ] satisfies Posting[];
    await this.apply(tx, wallet.workspaceId, postings);
    await this.create(tx, wallet.workspaceId, {
      kind: 'OPENING', currency: wallet.currency, amountMinor: amount > 0n ? amount : -amount, occurredOn: date,
    }, postings);
  }

  async investment(tx: Prisma.TransactionClient, wallet: Wallet, kind: 'INVESTMENT_BUY' | 'INVESTMENT_SELL' | 'INVESTMENT_INCOME', cash: bigint, occurredOn: Date, note: string) {
    if (wallet.archivedAt || wallet.kind !== 'INVESTMENT') financeError(409, 'INVESTMENT_WALLET', 'An active investment wallet is required');
    const postings: Posting[] = [
      { account: 'WALLET', walletId: wallet.id, amountMinor: cash },
      { account: kind === 'INVESTMENT_INCOME' ? 'INCOME' : 'INVESTMENT', amountMinor: -cash },
    ];
    await this.apply(tx, wallet.workspaceId, postings);
    return this.create(tx, wallet.workspaceId, {
      kind, currency: wallet.currency, occurredOn, amountMinor: cash < 0n ? -cash : cash, note,
      category: kind === 'INVESTMENT_INCOME' ? 'Thu nhập đầu tư' : null,
    }, postings);
  }

  private async live(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const row = await tx.ledgerTransaction.findFirst({ where: { workspaceId, id, voidedAt: null }, include: { entries: { where: { reversing: false } } } });
    if (!row) throw new NotFoundException();
    return row;
  }

  private async reverse(tx: Prisma.TransactionClient, row: Awaited<ReturnType<Ledger['live']>>, postings: Posting[]) {
    await this.recordEntries(tx, row.workspaceId, row.id, row.currency, postings, true);
    await tx.ledgerTransaction.update({
      where: { workspaceId_id_currency: { workspaceId: row.workspaceId, id: row.id, currency: row.currency } },
      data: { voidedAt: new Date() },
    });
  }

  async movement(tx: Prisma.TransactionClient, workspaceId: string, input: MovementDto, replacesId?: string): Promise<Booked> {
    const note = input.note?.trim() || null;
    let category = input.category?.trim() || null;
    const hashInput = [replacesId, input.kind, input.walletId, input.destinationWalletId, input.amountMinor, input.occurredOn, category, note];
    const requestHash = digest(JSON.stringify(input.categoryId ? [...hashInput, input.categoryId] : hashInput));
    const prior = await this.repeated(tx, workspaceId, input.requestId, requestHash);
    if (prior) return prior;
    let categoryId: string | null = null;
    if (input.categoryId) {
      const row = await tx.flowCategory.findFirst({ where: { id: input.categoryId, workspaceId, kind: input.kind, archived: false } });
      if (!row) throw new NotFoundException();
      categoryId = row.id; category = row.name;
    } else if (category && input.kind !== 'TRANSFER') {
      const row = await tx.flowCategory.upsert({ where: { workspaceId_kind_name: { workspaceId, kind: input.kind, name: category } },
        create: { workspaceId, kind: input.kind, name: category }, update: {} });
      if (row.archived) financeError(409, 'CATEGORY_ARCHIVED', 'Restore this category first');
      categoryId = row.id;
    }
    const wallet = await this.wallet(tx, workspaceId, input.walletId);
    const destination = input.destinationWalletId ? await this.wallet(tx, workspaceId, input.destinationWalletId) : undefined;
    if (input.kind === 'TRANSFER') {
      if (!destination || wallet.id === destination.id) financeError(400, 'TRANSFER_TARGET', 'Select a different destination wallet');
      if (wallet.currency !== destination.currency) financeError(400, 'CURRENCY_MISMATCH', 'Transfer requires matching currencies');
      if (category) financeError(400, 'TRANSFER_CATEGORY', 'Transfers have no income or expense category');
    } else if (destination) {
      financeError(400, 'TRANSFER_TARGET', 'Only a transfer has a destination wallet');
    }
    if (wallet.archivedAt || destination?.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'An archived wallet cannot receive new entries');
    const amount = positive(BigInt(input.amountMinor));
    const occurredOn = postedDay(input.occurredOn);
    const postings: Posting[] = input.kind === 'INCOME'
      ? [{ account: 'WALLET', walletId: wallet.id, amountMinor: amount }, { account: 'INCOME', amountMinor: -amount }]
      : [{ account: 'WALLET', walletId: wallet.id, amountMinor: -amount }, destination
        ? { account: 'WALLET', walletId: destination.id, amountMinor: amount }
        : { account: 'EXPENSE', amountMinor: amount }];
    const old = replacesId ? await this.live(tx, workspaceId, replacesId) : undefined;
    const reversing = old?.entries.map(entry => ({ account: entry.account, walletId: entry.walletId, amountMinor: -entry.amountMinor })) ?? [];
    if (old && !editableKinds.includes(old.kind)) financeError(409, 'TRANSACTION_KIND_IMMUTABLE', 'Only regular movements can be edited');
    await this.apply(tx, workspaceId, [...reversing, ...postings]);
    if (old) await this.reverse(tx, old, reversing);
    return this.create(tx, workspaceId, {
      kind: input.kind, amountMinor: amount, currency: wallet.currency, occurredOn, category, categoryId, note,
      requestId: input.requestId, requestHash, replacesId,
    }, postings);
  }

  async adjustment(tx: Prisma.TransactionClient, workspaceId: string, walletId: string, delta: bigint, occurredOn: string, requestId: string, note: string) {
    if (!delta) return null;
    const requestHash = digest(JSON.stringify(['adjustment', walletId, delta.toString(), occurredOn, note]));
    const prior = await this.repeated(tx, workspaceId, requestId, requestHash);
    if (prior) return prior;
    const wallet = await this.wallet(tx, workspaceId, walletId);
    if (wallet.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'Restore the wallet first');
    const postings: Posting[] = [{ account: 'WALLET', walletId, amountMinor: delta }, { account: 'OPENING', amountMinor: -delta }];
    await this.apply(tx, workspaceId, postings);
    return this.create(tx, workspaceId, { kind: 'ADJUSTMENT', currency: wallet.currency, amountMinor: delta < 0n ? -delta : delta,
      occurredOn: postedDay(occurredOn), note, requestId, requestHash }, postings);
  }

  async payment(tx: Prisma.TransactionClient, workspaceId: string, debtId: string, input: DebtPaymentDto) {
    const note = input.note?.trim() || null;
    const requestHash = digest(JSON.stringify(['payment', debtId, input.walletId, input.principalMinor, input.interestMinor, input.occurredOn, note]));
    const prior = await this.repeated(tx, workspaceId, input.requestId, requestHash);
    if (prior) return prior;
    const debt = await this.debt(tx, workspaceId, debtId);
    const wallet = await this.wallet(tx, workspaceId, input.walletId);
    if (debt.archivedAt) financeError(409, 'DEBT_ARCHIVED', 'Restore the debt before recording a payment');
    if (wallet.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'An archived wallet cannot receive new entries');
    if (wallet.currency !== debt.currency) financeError(400, 'CURRENCY_MISMATCH', 'The wallet and debt require matching currencies');
    const principal = BigInt(input.principalMinor);
    const interest = BigInt(input.interestMinor);
    const total = positive(principal + interest);
    const occurredOn = postedDay(input.occurredOn);
    if (principal > debt.remainingMinor) financeError(409, 'DEBT_OVERPAYMENT', 'Principal payment exceeds remaining debt');
    const postings: Posting[] = [
      { account: 'WALLET', walletId: wallet.id, amountMinor: -total },
      { account: 'DEBT_PRINCIPAL', amountMinor: principal },
      { account: 'EXPENSE', amountMinor: interest },
    ];
    await this.apply(tx, workspaceId, postings);
    await tx.debt.update({
      where: { workspaceId_id_currency: { workspaceId, id: debtId, currency: debt.currency } },
      data: { remainingMinor: { decrement: principal } },
    });
    return this.create(tx, workspaceId, {
      kind: 'DEBT_PAYMENT', amountMinor: total, currency: debt.currency, occurredOn, note, category: 'Lãi vay',
      debtId, principalMinor: principal, interestMinor: interest, requestId: input.requestId, requestHash,
    }, postings);
  }

  async receivable(tx: Prisma.TransactionClient, workspaceId: string, assetId: string, walletId: string,
    principal: bigint, interest: bigint, disbursement: boolean, occurredOn: string, requestId: string, note: string) {
    const requestHash = digest(JSON.stringify(['receivable', assetId, walletId, principal.toString(), interest.toString(), disbursement, occurredOn, note]));
    const prior = await this.repeated(tx, workspaceId, requestId, requestHash);
    if (prior) return prior;
    const wallet = await this.wallet(tx, workspaceId, walletId);
    if (wallet.archivedAt) financeError(409, 'WALLET_ARCHIVED', 'Choose an active wallet');
    if (wallet.kind === 'CREDIT') financeError(400, 'LOAN_WALLET', 'Choose a non-credit wallet');
    const total = positive(principal + interest);
    const postings: Posting[] = [
      { account: 'WALLET', walletId, amountMinor: disbursement ? -total : total },
      { account: 'RECEIVABLE', amountMinor: disbursement ? principal : -principal },
      { account: 'INCOME', amountMinor: -interest },
    ];
    await this.apply(tx, workspaceId, postings);
    return this.create(tx, workspaceId, {
      kind: disbursement ? 'LOAN_DISBURSEMENT' : 'LOAN_COLLECTION', currency: wallet.currency,
      amountMinor: total, principalMinor: principal, interestMinor: interest, loanAssetId: assetId,
      occurredOn: postedDay(occurredOn), requestId, requestHash, note,
      category: disbursement ? 'Cho vay' : 'Thu hồi cho vay',
    }, postings);
  }

  async void(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const row = await tx.ledgerTransaction.findFirst({
      where: { workspaceId, id }, include: { entries: { where: { reversing: false } } },
    });
    if (!row) throw new NotFoundException();
    if (row.voidedAt) return;
    if (row.kind !== 'DEBT_PAYMENT' && row.kind !== 'ADJUSTMENT' && !editableKinds.includes(row.kind)) financeError(409, 'TRANSACTION_KIND_IMMUTABLE', 'This entry cannot be removed in the ledger');
    const reversing = row.entries.map(entry => ({ account: entry.account, walletId: entry.walletId, amountMinor: -entry.amountMinor }));
    if (row.debtId) {
      const debt = await this.debt(tx, workspaceId, row.debtId);
      if (debt.archivedAt) financeError(409, 'DEBT_ARCHIVED', 'Restore the debt before reversing its payment');
      await tx.debt.update({
        where: { workspaceId_id_currency: { workspaceId, id: debt.id, currency: debt.currency } },
        data: { remainingMinor: { increment: row.principalMinor ?? 0n } },
      });
    }
    await this.apply(tx, workspaceId, reversing);
    await this.reverse(tx, row, reversing);
  }

  async history(tx: Prisma.TransactionClient, workspaceId: string, filters: HistoryQuery) {
    if (filters.walletId) await this.wallet(tx, workspaceId, filters.walletId);
    if (filters.debtId) await this.debt(tx, workspaceId, filters.debtId);
    const from = filters.from ? parseDay(filters.from) : undefined;
    const to = filters.to ? parseDay(filters.to) : undefined;
    if (from && to && from > to) financeError(400, 'DATE_RANGE', 'Start date follows end date');
    const after = filters.after ? await tx.ledgerTransaction.findFirst({
      where: { workspaceId, id: filters.after }, select: { occurredOn: true, id: true },
    }) : undefined;
    if (filters.after && !after) throw new NotFoundException();
    const limit = filters.limit ?? 25;
    const search = filters.search?.trim();
    const rows = await tx.ledgerTransaction.findMany({
      where: {
        workspaceId, voidedAt: null, kind: filters.kind, debtId: filters.debtId,
        occurredOn: { gte: from, lte: to },
        entries: filters.walletId ? { some: { walletId: filters.walletId, reversing: false } } : undefined,
        AND: [
          ...(search ? [{ OR: [
            { note: { contains: search, mode: 'insensitive' as const } },
            { category: { contains: search, mode: 'insensitive' as const } },
          ] }] : []),
          ...(after ? [{ OR: [{ occurredOn: { lt: after.occurredOn } }, { occurredOn: after.occurredOn, id: { lt: after.id } }] }] : []),
        ],
      },
      orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }], take: limit + 1, include: receipt,
    });
    return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].id : null };
  }
}
