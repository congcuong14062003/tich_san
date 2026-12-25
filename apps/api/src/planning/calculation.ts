import { Prisma } from '@prisma/client';
import { dateKey, financeError } from '../finance/money';

const Decimal = Prisma.Decimal.clone({ precision: 48, rounding: Prisma.Decimal.ROUND_HALF_UP });
const unitScale = 100_000_000n;
const dayMs = 86_400_000;

export const decimalPattern = /^(0|[1-9]\d{0,11})(?:\.\d{1,8})?$/;

export function unitsOf(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * unitScale + BigInt(fraction.padEnd(8, '0'));
}

export function quantityOf(units: bigint) {
  const left = units / unitScale;
  const right = (units % unitScale).toString().padStart(8, '0').replace(/0+$/, '');
  return right ? left + '.' + right : left.toString();
}

export function roundedShare(basis: bigint, part: bigint, whole: bigint) {
  return (basis * part + whole / 2n) / whole;
}

export function quotedValue(units: bigint, unitMinor: Prisma.Decimal | string) {
  return roundedShare(unitsOf(typeof unitMinor === 'string' ? unitMinor : unitMinor.toFixed(8)), units, unitScale * unitScale);
}

function rate(bps: number) { return new Decimal(bps).div(10000); }
function exact(value: bigint) { return new Decimal(value.toString()); }
function minor(value: Prisma.Decimal) { return BigInt(value.toFixed(0)); }
function bps(value: Prisma.Decimal) { return value.times(10000).toFixed(0); }

export type Timing = 'START' | 'END';
export interface ProjectionInput {
  initialMinor: bigint; periodicMinor: bigint; periods: number; perYear: number;
  annualBps: number; inflationBps: number; timing?: Timing;
}

export function compound(input: ProjectionInput, stopAt?: bigint) {
  const growth = rate(input.annualBps).plus(1).pow(new Decimal(1).div(input.perYear));
  const priceChange = rate(input.inflationBps).plus(1).pow(new Decimal(1).div(input.perYear));
  const deposit = exact(input.periodicMinor);
  let accumulated = exact(input.initialMinor);
  let inflation = new Decimal(1);
  let contributed = input.initialMinor;
  const rows = [{ period: 0, contributedMinor: contributed, futureMinor: input.initialMinor, realMinor: input.initialMinor, growthMinor: 0n }];
  let reachedPeriod = stopAt !== undefined && input.initialMinor >= stopAt ? 0 : null;
  for (let period = 1; period <= input.periods; period++) {
    accumulated = input.timing === 'START' ? accumulated.plus(deposit).times(growth) : accumulated.times(growth).plus(deposit);
    inflation = inflation.times(priceChange);
    contributed += input.periodicMinor;
    const total = minor(accumulated);
    if (stopAt !== undefined && reachedPeriod === null && total >= stopAt) reachedPeriod = period;
    if (period % input.perYear === 0 || period === input.periods) {
      rows.push({ period, contributedMinor: contributed, futureMinor: total, realMinor: minor(accumulated.div(inflation)), growthMinor: total - contributed });
    }
  }
  return { rows, reachedPeriod, ...rows[rows.length - 1] };
}

export function presentValue(amount: bigint, annualBps: number, months: number) {
  return minor(exact(amount).div(rate(annualBps).plus(1).pow(new Decimal(months).div(12))));
}

export function annualized(start: bigint, end: bigint, days: number) {
  if (start <= 0n || end < 0n || days <= 0) return null;
  return bps(exact(end).div(exact(start)).pow(new Decimal(365).div(days)).minus(1));
}

export function xirr(flows: { day: Date; amount: bigint }[]) {
  const grouped = new Map<number, bigint>();
  for (const flow of flows) grouped.set(flow.day.getTime(), (grouped.get(flow.day.getTime()) ?? 0n) + flow.amount);
  const rows = [...grouped.entries()].filter(([, amount]) => amount !== 0n).sort(([a], [b]) => a - b);
  if (rows.length < 2 || rows.length > 500 || rows[0][1] >= 0n || rows[rows.length - 1][1] <= 0n) return null;
  // One sign change avoids presenting an arbitrary root for non-conventional cash flows.
  if (rows.some(([, amount], index) => index > 0 && amount < 0n && rows[index - 1][1] > 0n)) return null;
  const start = rows[0][0];
  const values = rows.map(([day, amount]) => ({ elapsed: new Decimal(day - start).div(365 * dayMs), amount: exact(amount) }));
  const npv = (factor: Prisma.Decimal) => values.reduce((sum, row) => sum.plus(row.amount.div(factor.pow(row.elapsed))), new Decimal(0));
  let low = new Decimal('0.0001');
  let high = new Decimal(101);
  if (npv(low).isNegative() || npv(high).isPositive()) return null;
  for (let iteration = 0; iteration < 44; iteration++) {
    const mid = low.plus(high).div(2);
    if (npv(mid).isPositive()) low = mid;
    else high = mid;
  }
  return bps(low.plus(high).div(2).minus(1));
}

export function timeWeighted(periods: { start: bigint; end: bigint }[]) {
  if (periods.length === 0 || periods.some(period => period.start <= 0n || period.end < 0n)) return null;
  return bps(periods.reduce((factor, row) => factor.times(exact(row.end).div(exact(row.start))), new Decimal(1)).minus(1));
}

export function loanSchedule(principal: bigint, annualBps: number, months: number) {
  const monthlyRate = rate(annualBps).div(12);
  const nominalPayment = monthlyRate.isZero()
    ? exact(principal).div(months)
    : exact(principal).times(monthlyRate).div(new Decimal(1).minus(monthlyRate.plus(1).pow(-months)));
  const installmentMinor = minor(nominalPayment);
  let remaining = principal;
  let totalInterestMinor = 0n;
  const rows = [];
  for (let period = 1; period <= months && remaining > 0n; period++) {
    const interestMinor = minor(exact(remaining).times(monthlyRate));
    const principalMinor = period === months || installmentMinor - interestMinor >= remaining
      ? remaining : installmentMinor > interestMinor ? installmentMinor - interestMinor : 1n;
    remaining -= principalMinor;
    totalInterestMinor += interestMinor;
    rows.push({ period, paymentMinor: interestMinor + principalMinor, interestMinor, principalMinor, remainingMinor: remaining });
  }
  return { installmentMinor, totalInterestMinor, totalMinor: principal + totalInterestMinor, rows };
}

export function addMonths(anchor: Date, months: number) {
  const date = new Date(anchor);
  date.setUTCMonth(date.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(anchor.getUTCDate(), last));
  return date;
}

export function schedule(startsOn: Date, endsOn: Date, frequency: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY') {
  if (startsOn >= endsOn || endsOn > addMonths(startsOn, 600)) financeError(400, 'PLAN_DATES', 'A savings plan must end after it starts and may span up to 50 years');
  const months = { WEEKLY: 0, MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }[frequency];
  const perYear = months ? 12 / months : 52;
  const at = (period: number) => months ? addMonths(startsOn, months * period) : new Date(startsOn.getTime() + 7 * dayMs * period);
  const dates: string[] = [dateKey(startsOn)];
  for (let period = 1; at(period) <= endsOn; period++) dates.push(dateKey(at(period)));
  return { dates, periods: dates.length - 1, perYear };
}

export function boundedAggregate(value: bigint) {
  if (value > 9_000_000_000_000_000_000n || value < -9_000_000_000_000_000_000n) {
    financeError(409, 'BALANCE_LIMIT', 'Amount or position exceeds storage limits');
  }
  return value;
}
