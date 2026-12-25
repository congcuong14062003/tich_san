import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Currency } from '@prisma/client';
import { Entitlements } from '../billing/entitlements';
import type { AssetDto, AssetUpdateDto, DebtDto, DebtUpdateDto, ValuationDto, WalletDto, WalletUpdateDto } from './dto';
import { Ledger } from './ledger';
import { assertWalletBalance, financeError, parseDay, positive, postedDay, valuationState } from './money';

const assetView = {
  valuations: { orderBy: { valuedOn: 'desc' as const }, take: 1 },
  includedWallet: { select: { id: true, name: true } },
  _count: { select: { loanTransactions: true } },
};

@Injectable()
export class FinanceResources {
  constructor(private readonly ledger: Ledger, private readonly rights: Entitlements) {}

  wallets(tx: Prisma.TransactionClient, workspaceId: string) {
    return tx.wallet.findMany({ where: { workspaceId }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }, { id: 'asc' }] });
  }

  private async walletLimit(tx: Prisma.TransactionClient, workspaceId: string) {
    const active = await tx.wallet.count({ where: { workspaceId, archivedAt: null } });
    await this.rights.checkCapacity(tx, workspaceId, 'WALLETS', active, 'WALLET_LIMIT');
  }

  private creditTerms(kind: string, input: WalletDto | WalletUpdateDto) {
    const { creditLimitMinor, statementDay, dueDay, creditMode } = input;
    if (kind !== 'CREDIT' && [creditLimitMinor, statementDay, dueDay, creditMode].some(value => value !== null && value !== undefined)) financeError(400, 'CREDIT_TERMS', 'Credit terms apply only to credit wallets');
    if (creditLimitMinor !== null && creditLimitMinor !== undefined) positive(BigInt(creditLimitMinor));
    return { ...(creditLimitMinor === undefined ? {} : { creditLimitMinor: creditLimitMinor === null ? null : BigInt(creditLimitMinor) }),
      ...(statementDay === undefined ? {} : { statementDay }), ...(dueDay === undefined ? {} : { dueDay }), ...(creditMode === undefined ? {} : { creditMode }) };
  }

  async createWallet(tx: Prisma.TransactionClient, workspaceId: string, input: WalletDto) {
    const opening = BigInt(input.openingMinor);
    assertWalletBalance(opening, input.kind === 'CREDIT');
    const openedOn = postedDay(input.openedOn);
    await this.walletLimit(tx, workspaceId);
    const terms = this.creditTerms(input.kind, input);
    if (terms.creditLimitMinor && -opening > terms.creditLimitMinor) financeError(409, 'CREDIT_LIMIT', 'Opening debt exceeds the credit limit');
    const wallet = await tx.wallet.create({ data: { workspaceId, name: input.name, kind: input.kind, currency: input.currency, ...terms } });
    await this.ledger.opening(tx, wallet, opening, openedOn);
    return { ...wallet, balanceMinor: opening };
  }

  async updateWallet(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: WalletUpdateDto) {
    const wallet = await this.ledger.wallet(tx, workspaceId, id);
    if (input.archived && !wallet.archivedAt) {
      const linked = await tx.asset.count({ where: { workspaceId, includedWalletId: id, archivedAt: null } });
      const portfolio = await tx.portfolio.findFirst({ where: { workspaceId, walletId: id, archivedAt: null }, select: { id: true } });
      if (wallet.balanceMinor !== 0n || linked || portfolio) financeError(409, 'WALLET_HAS_VALUE', 'Wallet balance or linked assets must be resolved before archiving');
    }
    if (!input.archived && wallet.archivedAt) await this.walletLimit(tx, workspaceId);
    if (input.creditLimitMinor && -wallet.balanceMinor > BigInt(input.creditLimitMinor)) financeError(409, 'CREDIT_LIMIT', 'The credit limit is below current debt');
    return tx.wallet.update({
      where: { workspaceId_id_currency: { workspaceId, id, currency: wallet.currency } },
      data: { name: input.name, archivedAt: input.archived ? wallet.archivedAt ?? new Date() : null, ...this.creditTerms(wallet.kind, input) },
    });
  }

  private async includedWallet(tx: Prisma.TransactionClient, workspaceId: string, currency: Currency, id?: string | null, archived = false) {
    if (!id) return null;
    const wallet = await this.ledger.wallet(tx, workspaceId, id);
    if (wallet.currency !== currency) financeError(400, 'CURRENCY_MISMATCH', 'The wallet and asset require matching currencies');
    if (wallet.archivedAt && !archived) financeError(409, 'WALLET_ARCHIVED', 'Restore the linked wallet first');
    if (!['INVESTMENT', 'CRYPTO', 'SAVINGS'].includes(wallet.kind)) financeError(400, 'INVALID_ASSET_WALLET', 'Select an investment, crypto, or savings wallet');
    if (await tx.portfolio.findUnique({ where: { workspaceId_walletId_currency: { workspaceId, walletId: id, currency } }, select: { id: true } })) {
      financeError(409, 'PORTFOLIO_WALLET_RESERVED', 'The wallet is dedicated to portfolio cash');
    }
    return wallet.id;
  }

  private assetView(asset: Prisma.AssetGetPayload<{ include: typeof assetView }>) {
    const { valuations, _count, ...rest } = asset;
    const latest = valuations[0] ?? null;
    const gainMinor = asset.kind !== 'RECEIVABLE' && latest && asset.costMinor !== null ? latest.valueMinor - asset.costMinor : null;
    return { ...rest, latest, loanManaged: !!asset.loanStartedOn || _count.loanTransactions > 0,
      valuationStatus: asset.kind === 'RECEIVABLE' && latest ? 'CURRENT' : valuationState(latest?.valuedOn), gainMinor };
  }

  async assets(tx: Prisma.TransactionClient, workspaceId: string) {
    const rows = await tx.asset.findMany({
      where: { workspaceId }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'desc' }], include: assetView,
    });
    return rows.map(row => this.assetView(row));
  }

  async createAsset(tx: Prisma.TransactionClient, workspaceId: string, input: AssetDto) {
    if (input.kind === 'RECEIVABLE' && input.includedWalletId) financeError(409, 'RECEIVABLE_MANAGED', 'Receivables must be tracked outside wallet balances');
    const includedWalletId = await this.includedWallet(tx, workspaceId, input.currency, input.includedWalletId);
    const data = {
      workspaceId, includedWalletId, currency: input.currency, name: input.name, kind: input.kind,
      ticker: input.ticker?.trim() || null, costMinor: input.costMinor != null ? BigInt(input.costMinor) : null,
    };
    return this.assetView(await tx.asset.create({ data, include: assetView }));
  }

  async updateAsset(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: AssetUpdateDto) {
    const asset = await this.asset(tx, workspaceId, id);
    await this.unmanagedReceivable(tx, workspaceId, asset);
    if (input.kind === 'RECEIVABLE' && input.includedWalletId) financeError(409, 'RECEIVABLE_MANAGED', 'Receivables must be tracked outside wallet balances');
    const includedWalletId = await this.includedWallet(tx, workspaceId, asset.currency, input.includedWalletId, input.archived);
    const data = {
      includedWalletId, name: input.name, kind: input.kind, ticker: input.ticker?.trim() || null,
      costMinor: input.costMinor != null ? BigInt(input.costMinor) : null,
      archivedAt: input.archived ? asset.archivedAt ?? new Date() : null,
    };
    return this.assetView(await tx.asset.update({ where: { workspaceId_id: { workspaceId, id } }, data, include: assetView }));
  }

  private async asset(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const asset = await tx.asset.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (!asset) throw new NotFoundException();
    return asset;
  }

  async valuations(tx: Prisma.TransactionClient, workspaceId: string, assetId: string) {
    await this.asset(tx, workspaceId, assetId);
    return tx.assetValuation.findMany({ where: { workspaceId, assetId }, orderBy: { valuedOn: 'desc' }, take: 100 });
  }

  private async unmanagedReceivable(tx: Prisma.TransactionClient, workspaceId: string, asset: { id: string; loanStartedOn: Date | null }) {
    if (asset.loanStartedOn || await tx.ledgerTransaction.count({ where: { workspaceId, loanAssetId: asset.id } }))
      financeError(409, 'RECEIVABLE_MANAGED', 'Use loan collections to change this receivable');
  }

  async valueAsset(tx: Prisma.TransactionClient, workspaceId: string, assetId: string, input: ValuationDto, receivableOperation = false) {
    const asset = await this.asset(tx, workspaceId, assetId);
    if (!receivableOperation) await this.unmanagedReceivable(tx, workspaceId, asset);
    if (asset.archivedAt) financeError(409, 'ASSET_ARCHIVED', 'Restore the asset before valuing it');
    const valuedOn = postedDay(input.valuedOn);
    const valueMinor = BigInt(input.valueMinor);
    return tx.assetValuation.upsert({
      where: { workspaceId_assetId_valuedOn: { workspaceId, assetId, valuedOn } },
      create: { workspaceId, assetId, valuedOn, valueMinor }, update: { valueMinor },
    });
  }

  debts(tx: Prisma.TransactionClient, workspaceId: string) {
    return tx.debt.findMany({
      where: { workspaceId }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { dueOn: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    });
  }

  createDebt(tx: Prisma.TransactionClient, workspaceId: string, input: DebtDto) {
    const principalMinor = positive(BigInt(input.principalMinor));
    return tx.debt.create({
      data: {
        workspaceId, name: input.name, kind: input.kind, currency: input.currency, principalMinor, remainingMinor: principalMinor,
        annualRateBps: input.annualRateBps ?? null, dueOn: input.dueOn ? parseDay(input.dueOn) : null,
      },
    });
  }

  async updateDebt(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: DebtUpdateDto) {
    const debt = await this.ledger.debt(tx, workspaceId, id);
    if (input.archived && debt.remainingMinor !== 0n) financeError(409, 'DEBT_HAS_VALUE', 'Pay off this debt before archiving');
    return tx.debt.update({
      where: { workspaceId_id_currency: { workspaceId, id, currency: debt.currency } },
      data: {
        name: input.name, kind: input.kind, annualRateBps: input.annualRateBps ?? null,
        dueOn: input.dueOn ? parseDay(input.dueOn) : null, archivedAt: input.archived ? debt.archivedAt ?? new Date() : null,
      },
    });
  }
}
