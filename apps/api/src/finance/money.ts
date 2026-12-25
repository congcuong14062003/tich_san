import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Currency } from '@prisma/client';
import type { DashboardQuery } from './dto';

const maxBalance = 9_000_000_000_000_000_000n;
const dayMs = 86400000;

export function financeError(status: 400 | 409, code: string, message: string): never {
  const ErrorType = status === 400 ? BadRequestException : ConflictException;
  throw new ErrorType({ code, message });
}

export function dateKey(date: Date) { return date.toISOString().slice(0, 10); }

export function currentDay(now = new Date()) {
  return new Date(dateKey(new Date(now.getTime() + 7 * 3600_000)) + 'T00:00:00Z');
}

export function parseDay(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || dateKey(date) !== value) financeError(400, 'DATE_INVALID', 'Invalid calendar date');
  return date;
}

export function postedDay(value?: string) {
  const today = currentDay();
  if (!value) return today;
  const date = parseDay(value);
  if (date > today) financeError(400, 'DATE_IN_FUTURE', 'Future postings are unavailable');
  return date;
}

export function dateRange(query: DashboardQuery) {
  const today = currentDay();
  const period = query.period ?? 'month';
  let from = new Date(today);
  let to = today;
  if (period === 'custom') {
    if (!query.from || !query.to) financeError(400, 'DATE_RANGE', 'A custom range requires both dates');
    from = parseDay(query.from);
    to = parseDay(query.to);
    if (from > to || to > today || to.getTime() - from.getTime() >= 366 * dayMs) {
      financeError(400, 'DATE_RANGE', 'Choose up to 366 calendar days ending by today');
    }
  }
  if (period === 'week') from.setUTCDate(from.getUTCDate() - (from.getUTCDay() + 6) % 7);
  if (period === 'month') from.setUTCDate(1);
  if (period === 'quarter') from.setUTCMonth(from.getUTCMonth() - from.getUTCMonth() % 3, 1);
  if (period === 'year') from.setUTCMonth(0, 1);
  const group = to.getTime() - from.getTime() >= 62 * dayMs ? 'month' : 'day';
  return { from, to, group };
}

export function assertWalletBalance(value: bigint, credit: boolean) {
  if (value > maxBalance || value < -maxBalance) financeError(409, 'BALANCE_LIMIT', 'Wallet balance exceeds supported limits');
  if (credit && value > 0n) financeError(409, 'CREDIT_OVERPAYMENT', 'Payment exceeds the credit balance');
  if (!credit && value < 0n) financeError(409, 'FUNDS_INSUFFICIENT', 'Wallet balance would be negative');
}

export function positive(value: bigint) {
  if (value <= 0n) financeError(400, 'AMOUNT_POSITIVE', 'Amount must be positive');
  return value;
}

export function jsonMoney<T>(value: T) {
  return JSON.parse(JSON.stringify(value, (_, field) => typeof field === 'bigint' ? field.toString() : field)) as unknown;
}

export function valuationState(valuedOn?: Date, today = currentDay()) {
  if (!valuedOn) return 'MISSING';
  return today.getTime() - valuedOn.getTime() > 30 * dayMs ? 'STALE' : 'CURRENT';
}

export function blankSummary(currency: Currency) {
  return {
    currency, walletAssetsMinor: 0n, otherAssetsMinor: 0n, assetsMinor: 0n, debtsMinor: 0n, netWorthMinor: 0n,
    incomeMinor: 0n, expensesMinor: 0n, netCashFlowMinor: 0n, missingValuations: 0, staleValuations: 0,
  };
}
