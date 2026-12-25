import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Currency } from '@prisma/client';
import { Entitlements } from '../billing/entitlements';
import { digest } from '../crypto';
import { Ledger } from '../finance/ledger';
import { currentDay, dateKey, financeError, positive, postedDay, valuationState } from '../finance/money';
import { annualized, boundedAggregate, quotedValue, roundedShare, quantityOf, unitsOf, xirr } from './calculation';
import type { HoldingDto, PortfolioDto, PortfolioUpdateDto, PriceDto, TargetDto, TradeDto } from './dto';

const priceInclude = { prices: { orderBy: { valuedOn: 'desc' as const }, take: 1 } };
const holdingWhere = (workspaceId: string, portfolioId: string, id: string, currency: Currency) =>
  ({ workspaceId_portfolioId_id_currency: { workspaceId, portfolioId, id, currency } });

function market(holding: Prisma.PortfolioHoldingGetPayload<{ include: typeof priceInclude }>) {
  const price = holding.prices[0] ?? null;
  const marketMinor = holding.units === 0n ? 0n : price ? quotedValue(holding.units, price.priceMinor) : null;
  return { price: price ? { ...price, priceMinor: price.priceMinor.toFixed() } : null,
    marketMinor, priceStatus: holding.units === 0n ? 'CLOSED' : valuationState(price?.valuedOn),
    unrealizedMinor: marketMinor === null ? null : marketMinor - holding.basisMinor };
}

function targetValue(total: bigint, weight: bigint) { return roundedShare(total, weight, 10000n); }

@Injectable()
export class Portfolios {
  constructor(private readonly ledger: Ledger, private readonly rights: Entitlements) {}

  private async portfolio(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const portfolio = await tx.portfolio.findFirst({
      where: { workspaceId, id }, include: { wallet: { select: { id: true, name: true, balanceMinor: true, archivedAt: true } } },
    });
    if (!portfolio) throw new NotFoundException();
    return portfolio;
  }

  private async holding(tx: Prisma.TransactionClient, where: ReturnType<typeof holdingWhere>) {
    const holding = await tx.portfolioHolding.findUnique({ where });
    if (!holding) throw new NotFoundException();
    return holding;
  }

  private async limit(tx: Prisma.TransactionClient, workspaceId: string) {
    const active = await tx.portfolio.count({ where: { workspaceId, archivedAt: null } });
    await this.rights.checkCapacity(tx, workspaceId, 'PORTFOLIOS', active, 'PORTFOLIO_LIMIT');
  }

  list(tx: Prisma.TransactionClient, workspaceId: string) {
    return tx.portfolio.findMany({
      where: { workspaceId },
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'desc' }],
      include: { wallet: { select: { name: true, balanceMinor: true } } },
    });
  }

  async create(tx: Prisma.TransactionClient, workspaceId: string, input: PortfolioDto) {
    const wallet = await this.ledger.wallet(tx, workspaceId, input.walletId);
    if (wallet.kind !== 'INVESTMENT' || wallet.archivedAt) financeError(409, 'INVESTMENT_WALLET', 'Select an active investment wallet');
    if (await tx.portfolio.findUnique({
      where: { workspaceId_walletId_currency: { workspaceId, walletId: wallet.id, currency: wallet.currency } },
    })) financeError(409, 'PORTFOLIO_WALLET_RESERVED', 'The wallet already backs a portfolio');
    if (await tx.asset.count({ where: { workspaceId, includedWalletId: wallet.id, archivedAt: null } })) {
      financeError(409, 'PORTFOLIO_WALLET_HAS_ASSETS', 'Resolve assets already included in this wallet balance first');
    }
    await this.limit(tx, workspaceId);
    return tx.portfolio.create({
      data: { workspaceId, walletId: wallet.id, currency: wallet.currency, name: input.name, costMethod: input.costMethod },
    });
  }

  async update(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: PortfolioUpdateDto) {
    const portfolio = await this.portfolio(tx, workspaceId, id);
    if (input.archived && await tx.portfolioHolding.count({ where: { workspaceId, portfolioId: id, units: { gt: 0n } } })) {
      financeError(409, 'PORTFOLIO_HAS_POSITIONS', 'Close active positions before archiving the portfolio');
    }
    if (!input.archived && portfolio.archivedAt) {
      if (portfolio.wallet.archivedAt) financeError(409, 'INVESTMENT_WALLET', 'Restore the investment wallet first');
      await this.limit(tx, workspaceId);
    }
    return tx.portfolio.update({
      where: { workspaceId_id_currency: { workspaceId, id, currency: portfolio.currency } },
      data: { name: input.name, archivedAt: input.archived ? portfolio.archivedAt ?? new Date() : null },
    });
  }

  private async targetLimit(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, targetBps: number | null | undefined, except?: string) {
    if (!targetBps) return;
    const total = await tx.portfolioHolding.aggregate({
      where: { workspaceId, portfolioId, id: except ? { not: except } : undefined }, _sum: { targetBps: true },
    });
    if ((total._sum.targetBps ?? 0) + targetBps > 10000) financeError(409, 'TARGET_WEIGHTS', 'Target allocations cannot exceed 100%');
  }

  async createHolding(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, input: HoldingDto) {
    const portfolio = await this.portfolio(tx, workspaceId, portfolioId);
    if (portfolio.archivedAt) financeError(409, 'PORTFOLIO_ARCHIVED', 'Restore the portfolio first');
    const ticker = input.ticker.toUpperCase();
    if (await tx.portfolioHolding.findUnique({ where: { workspaceId_portfolioId_ticker: { workspaceId, portfolioId, ticker } } })) {
      financeError(409, 'HOLDING_EXISTS', 'This ticker already exists in the portfolio');
    }
    await this.targetLimit(tx, workspaceId, portfolioId, input.targetBps);
    return tx.portfolioHolding.create({
      data: { workspaceId, portfolioId, ticker, kind: input.kind, name: input.name, targetBps: input.targetBps ?? null, currency: portfolio.currency },
    });
  }

  async target(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, id: string, input: TargetDto) {
    const portfolio = await this.portfolio(tx, workspaceId, portfolioId);
    const where = holdingWhere(workspaceId, portfolioId, id, portfolio.currency);
    await this.holding(tx, where);
    if (portfolio.archivedAt) financeError(409, 'PORTFOLIO_ARCHIVED', 'Restore the portfolio first');
    await this.targetLimit(tx, workspaceId, portfolioId, input.targetBps, id);
    return tx.portfolioHolding.update({ where, data: { targetBps: input.targetBps ?? null } });
  }

  private async fifo(tx: Prisma.TransactionClient, holding: Prisma.PortfolioHoldingGetPayload<object>, units: bigint) {
    const lots = await tx.portfolioLot.findMany({
      where: { workspaceId: holding.workspaceId, portfolioId: holding.portfolioId, holdingId: holding.id, units: { gt: 0n } },
      orderBy: { tradeNo: 'asc' },
    });
    let unallocated = units;
    let cost = 0n;
    for (const lot of lots) {
      const taken = lot.units < unallocated ? lot.units : unallocated;
      const basisMinor = roundedShare(lot.basisMinor, taken, lot.units);
      await tx.portfolioLot.update({
        where: { workspaceId_portfolioId_holdingId_tradeNo: { workspaceId: lot.workspaceId, portfolioId: lot.portfolioId, holdingId: lot.holdingId, tradeNo: lot.tradeNo } },
        data: { units: lot.units - taken, basisMinor: lot.basisMinor - basisMinor },
      });
      cost += basisMinor;
      unallocated -= taken;
      if (!unallocated) break;
    }
    if (unallocated) throw new Error('Open FIFO lots do not match the holding quantity');
    return cost;
  }

  async trade(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, input: TradeDto) {
    const portfolio = await this.portfolio(tx, workspaceId, portfolioId);
    const where = holdingWhere(workspaceId, portfolioId, input.holdingId, portfolio.currency);
    const holding = await this.holding(tx, where);
    const occurredOn = postedDay(input.occurredOn);
    const units = unitsOf(input.quantity);
    const grossMinor = positive(BigInt(input.grossMinor));
    const feesMinor = BigInt(input.feesMinor);
    const taxMinor = BigInt(input.taxMinor);
    const requestHash = digest(JSON.stringify([portfolioId, holding.id, input.kind, units.toString(), input.grossMinor, input.feesMinor, input.taxMinor, input.occurredOn]));
    const prior = await tx.portfolioTrade.findUnique({ where: { workspaceId_requestId: { workspaceId, requestId: input.requestId } } });
    if (prior) {
      const { requestHash: previousHash, ...trade } = prior;
      if (previousHash !== requestHash) financeError(409, 'REQUEST_ALREADY_USED', 'A trade key was used with a different request');
      return trade;
    }
    if (portfolio.archivedAt) financeError(409, 'PORTFOLIO_ARCHIVED', 'Restore the portfolio first');
    if (holding.lastTradeOn && occurredOn < holding.lastTradeOn) financeError(409, 'TRADE_ORDER', 'Trade date cannot precede the last entry for this holding');

    const buy = input.kind === 'BUY';
    const sell = input.kind === 'SELL';
    if (buy || sell) positive(units);
    else if (units) financeError(400, 'TRADE_QUANTITY', 'Income does not change position quantity');
    if (sell && units > holding.units) financeError(409, 'OVERSELL', 'Sale exceeds the quantity held');
    const netMinor = buy ? grossMinor + feesMinor + taxMinor : positive(grossMinor - feesMinor - taxMinor);
    const nextUnits = boundedAggregate(buy ? holding.units + units : sell ? holding.units - units : holding.units);
    const tradeNo = portfolio.tradeCount + 1;
    const basisMinor = buy ? netMinor : sell
      ? portfolio.costMethod === 'FIFO' ? await this.fifo(tx, holding, units) : roundedShare(holding.basisMinor, units, holding.units)
      : 0n;
    const profitMinor = sell ? netMinor - basisMinor : null;
    const distributionMinor = !buy && !sell ? netMinor : 0n;
    const wallet = await this.ledger.wallet(tx, workspaceId, portfolio.walletId);
    const entry = await this.ledger.investment(tx, wallet,
      buy ? 'INVESTMENT_BUY' : sell ? 'INVESTMENT_SELL' : 'INVESTMENT_INCOME', buy ? -netMinor : netMinor, occurredOn, holding.ticker);
    if (buy && portfolio.costMethod === 'FIFO') await tx.portfolioLot.create({
      data: { workspaceId, portfolioId, holdingId: holding.id, currency: portfolio.currency, tradeNo, units, basisMinor },
    });
    await tx.portfolio.update({
      where: { workspaceId_id_currency: { workspaceId, id: portfolioId, currency: portfolio.currency } }, data: { tradeCount: tradeNo },
    });
    await tx.portfolioHolding.update({ where, data: {
      units: nextUnits, basisMinor: boundedAggregate(holding.basisMinor + (buy ? basisMinor : -basisMinor)),
      realizedMinor: boundedAggregate(holding.realizedMinor + (profitMinor ?? 0n)),
      distributionMinor: boundedAggregate(holding.distributionMinor + distributionMinor), lastTradeOn: occurredOn,
    } });
    return tx.portfolioTrade.create({ omit: { requestHash: true }, data: {
      workspaceId, portfolioId, holdingId: holding.id, currency: portfolio.currency, ledgerId: entry.id, kind: input.kind, tradeNo,
      occurredOn, units, grossMinor, feesMinor, taxMinor, netMinor, basisMinor, profitMinor, requestId: input.requestId, requestHash,
    } });
  }

  async trades(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, after?: number) {
    await this.portfolio(tx, workspaceId, portfolioId);
    const rows = await tx.portfolioTrade.findMany({
      where: { workspaceId, portfolioId, tradeNo: after ? { lt: after } : undefined }, orderBy: { tradeNo: 'desc' }, take: 26,
      omit: { requestHash: true }, include: { holding: { select: { ticker: true } } },
    });
    return { items: rows.slice(0, 25).map(row => ({ ...row, quantity: quantityOf(row.units) })), nextCursor: rows.length > 25 ? rows[24].tradeNo : null };
  }

  async price(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, id: string, input: PriceDto) {
    const portfolio = await this.portfolio(tx, workspaceId, portfolioId);
    await this.holding(tx, holdingWhere(workspaceId, portfolioId, id, portfolio.currency));
    if (portfolio.archivedAt) financeError(409, 'PORTFOLIO_ARCHIVED', 'Restore the portfolio first');
    const valuedOn = postedDay(input.valuedOn);
    const priceMinor = new Prisma.Decimal(input.priceMinor);
    const result = await tx.portfolioPrice.upsert({
      where: { workspaceId_portfolioId_holdingId_valuedOn: { workspaceId, portfolioId, holdingId: id, valuedOn } },
      create: { workspaceId, portfolioId, holdingId: id, currency: portfolio.currency, valuedOn, priceMinor }, update: { priceMinor },
    });
    return { ...result, priceMinor: result.priceMinor.toFixed() };
  }

  async priceHistory(tx: Prisma.TransactionClient, workspaceId: string, portfolioId: string, id: string) {
    const portfolio = await this.portfolio(tx, workspaceId, portfolioId);
    await this.holding(tx, holdingWhere(workspaceId, portfolioId, id, portfolio.currency));
    const rows = await tx.portfolioPrice.findMany({ where: { workspaceId, portfolioId, holdingId: id }, orderBy: { valuedOn: 'desc' }, take: 100 });
    return rows.map(row => ({ ...row, priceMinor: row.priceMinor.toFixed() }));
  }

  async dashboardPositions(tx: Prisma.TransactionClient, workspaceId: string) {
    const rows = await tx.portfolioHolding.findMany({
      where: { workspaceId, units: { gt: 0n }, portfolio: { archivedAt: null } }, include: priceInclude,
    });
    return rows.map(row => ({ currency: row.currency, ...market(row) }));
  }

  async detail(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const portfolio = await this.portfolio(tx, workspaceId, id);
    const holdings = await tx.portfolioHolding.findMany({ where: { workspaceId, portfolioId: id }, include: priceInclude, orderBy: { ticker: 'asc' } });
    const positions = holdings.map(({ prices, ...row }) => ({ ...row, quantity: quantityOf(row.units), ...market({ ...row, prices }) }));
    const open = positions.filter(position => position.units > 0n);
    const marketMinor = positions.reduce((sum, position) => sum + (position.marketMinor ?? 0n), 0n);
    const totalMinor = marketMinor + portfolio.wallet.balanceMinor;
    const missingValuations = open.filter(position => position.marketMinor === null).length;
    const staleValuations = open.filter(position => position.priceStatus === 'STALE').length;
    const trades = portfolio.tradeCount <= 499 ? await tx.portfolioTrade.findMany({
      where: { workspaceId, portfolioId: id }, orderBy: { tradeNo: 'asc' },
      select: { kind: true, netMinor: true, occurredOn: true },
    }) : [];
    const quoteDays = new Set(open.flatMap(position => position.price ? [dateKey(position.price.valuedOn)] : []));
    const valuationDay = !missingValuations && quoteDays.size === 1 ? open[0].price!.valuedOn : null;
    const lastTrade = trades.reduce<Date | null>((latest, trade) => !latest || trade.occurredOn > latest ? trade.occurredOn : latest, null);
    const validTerminal = valuationDay && valuationDay <= currentDay() && (!lastTrade || valuationDay >= lastTrade);
    const flows = trades.map(trade => ({ day: trade.occurredOn, amount: trade.kind === 'BUY' ? -trade.netMinor : trade.netMinor }));
    if (validTerminal) flows.push({ day: valuationDay, amount: marketMinor });
    const validPerformance = trades.length && (open.length === 0 || validTerminal);
    const cagrBps = validTerminal && trades.length === 1 && trades[0].kind === 'BUY'
      ? annualized(trades[0].netMinor, marketMinor, (valuationDay.getTime() - trades[0].occurredOn.getTime()) / 86_400_000) : null;
    return {
      ...portfolio, marketMinor, totalMinor, missingValuations, staleValuations,
      realizedMinor: positions.reduce((sum, position) => sum + position.realizedMinor, 0n),
      unrealizedMinor: missingValuations ? null : positions.reduce((sum, position) => sum + (position.unrealizedMinor ?? 0n), 0n),
      distributionMinor: positions.reduce((sum, position) => sum + position.distributionMinor, 0n),
      cagrBps, xirrBps: validPerformance ? xirr(flows) : null, valuedOn: valuationDay ? dateKey(valuationDay) : null,
      holdings: positions.map(position => ({
        ...position,
        actualWeightBps: !missingValuations && totalMinor > 0n ? Number(roundedShare(10000n, position.marketMinor ?? 0n, totalMinor)) : null,
        rebalanceMinor: !missingValuations && position.targetBps !== null
          ? targetValue(totalMinor, BigInt(position.targetBps)) - (position.marketMinor ?? 0n) : null,
      })),
    };
  }
}
