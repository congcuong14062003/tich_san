import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { receipt } from '../finance/ledger';
import { currentDay, dateKey, financeError, parseDay } from '../finance/money';
import { Entitlements } from './entitlements';
import type { CsvQuery } from './dto';

const dayMs = 86400_000;

export function csvCell(raw: string) {
  let firstVisible = 0;
  while (firstVisible < raw.length && (raw.charCodeAt(firstVisible) <= 32 || /\s/u.test(raw[firstVisible]))) firstVisible++;
  const formula = /^[=+\-@＝＋－＠]/u.test(raw.slice(firstVisible)) || /^[\t\r\n]/u.test(raw);
  const safe = formula ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

@Injectable()
export class TransactionReport {
  constructor(private readonly rights: Entitlements) {}

  async export(tx: Prisma.TransactionClient, userId: string, workspaceId: string, query: CsvQuery) {
    await this.rights.require(tx, userId, 'TRANSACTION_REPORT');
    const today = currentDay();
    const from = query.from ? parseDay(query.from) : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const to = query.to ? parseDay(query.to) : today;
    if (from > to || to > today || to.getTime() - from.getTime() >= 366 * dayMs) {
      financeError(400, 'DATE_RANGE', 'Choose no more than 366 days ending by today');
    }
    const rows = await tx.ledgerTransaction.findMany({
      where: { workspaceId, voidedAt: null, occurredOn: { gte: from, lte: to } }, take: 10001,
      orderBy: [{ occurredOn: 'asc' }, { id: 'asc' }], include: receipt,
    });
    if (rows.length > 10000) financeError(400, 'REPORT_TOO_LARGE', 'Choose a shorter report period');
    const header = 'date,kind,currency,amount_minor,category,wallets,note';
    const output = rows.map(row => [
      dateKey(row.occurredOn), row.kind, row.currency, row.amountMinor.toString(), row.category ?? '',
      row.entries.map(entry => entry.wallet?.name ?? '').filter(Boolean).join(' / '), row.note ?? '',
    ].map(csvCell).join(','));
    return '\uFEFF' + [header, ...output].join('\r\n') + '\r\n';
  }
}
