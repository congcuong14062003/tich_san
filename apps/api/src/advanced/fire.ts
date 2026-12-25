import { Prisma } from '@prisma/client';
import { financeError } from '../finance/money';
import type { FireDto } from './dto';

const Decimal = Prisma.Decimal.clone({ precision: 48, rounding: Prisma.Decimal.ROUND_HALF_UP });
const rounded = (value: Prisma.Decimal) => value.toFixed(0);

export function fireProjection(input: FireDto) {
  if (input.retirementAge < input.age) financeError(400, 'RETIREMENT_AGE', 'Retirement age must follow current age');
  const years = input.retirementAge - input.age;
  const realGrowth = new Decimal(1).plus(new Decimal(input.annualBps).div(10000))
    .div(new Decimal(1).plus(new Decimal(input.inflationBps).div(10000)));
  const monthlyGrowth = realGrowth.pow(new Decimal(1).div(12));
  const expenses = new Decimal(input.monthlyExpensesMinor);
  const savings = new Decimal(input.monthlyIncomeMinor).minus(expenses);
  const target = expenses.times(12).times(10000).div(input.withdrawalBps);
  let balance = new Decimal(input.assetsMinor);
  let reachedAge: number | null = balance.gte(target) ? input.age : null;
  const rows = [{ age: input.age, assetsMinor: rounded(balance) }];
  for (let month = 1; month <= years * 12; month++) {
    balance = Decimal.max(0, balance.times(monthlyGrowth).plus(savings));
    if (reachedAge === null && balance.gte(target)) reachedAge = input.age + Math.ceil(month / 12);
    if (month % 12 === 0) rows.push({ age: input.age + month / 12, assetsMinor: rounded(balance) });
  }
  return {
    currency: input.currency, targetMinor: rounded(target), leanMinor: rounded(target.times('0.75')),
    fatMinor: rounded(target.times('1.5')), coastMinor: rounded(target.div(realGrowth.pow(years))),
    monthlySavingsMinor: rounded(savings), projectedMinor: rounded(balance),
    progressBps: new Decimal(input.assetsMinor).div(target).times(10000).toFixed(0),
    reachedAge, rows,
  };
}