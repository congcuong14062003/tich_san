import { createHash } from 'node:crypto';
import { financeError, parseDay } from '../finance/money';
export const jars = ['NEC', 'LTSS', 'EDUC', 'PLAY', 'FFA', 'GIVE'] as const;
export function stableId(value: string) {
  const h = createHash('sha256').update(value).digest('hex');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
}
export const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
export function moneyExpression(text: string, allowZero = false) {
  const raw = normalize(text).replace(/\s+/g, '').replace(/₫/g, 'vnd');
  if (!/^[0-9.,a-z+-]+$/.test(raw)) financeError(400, 'MONEY_EXPRESSION', 'Use amounts joined with + or -');
  const parts = raw.match(/[+-]?[^+-]+/g) ?? [];
  if (parts.join('') !== raw) financeError(400, 'MONEY_EXPRESSION', 'Complete the amount expression');
  let total = 0n;
  for (const part of parts) {
    const match = part.match(/^([+-]?)([0-9]+)(?:[.,]([0-9]{1,8}))?(k|nghin|tr|trieu|ty|vnd|d)?$/);
    if (!match) financeError(400, 'MONEY_EXPRESSION', 'Amount is not recognized');
    const scale = 10n ** BigInt(match![3]?.length ?? 0);
    const multiplier = ({ k: 1000n, nghin: 1000n, tr: 1000000n, trieu: 1000000n, ty: 1000000000n } as Record<string, bigint>)[match![4] ?? ''] ?? 1n;
    const units = BigInt(match![2] + (match![3] ?? '')) * multiplier;
    if (units % scale !== 0n) financeError(400, 'MONEY_EXPRESSION', 'VND amounts must be whole units');
    total += (match![1] === '-' ? -1n : 1n) * units / scale;
  }
  if (!parts.length || (allowZero ? total < 0n : total <= 0n) || total > 999999999999999n) financeError(400, 'MONEY_EXPRESSION', 'Choose a positive amount within limits');
  return total;
}
export function cycle(month: string, financialDay = 1) {
  const [year, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(year, m - 1, financialDay));
  const end = new Date(Date.UTC(year, m, financialDay) - 86400000);
  return { from, end };
}
export function currentCycle(today: Date, financialDay = 1) {
  const reference = new Date(today);
  if (reference.getUTCDate() < financialDay) reference.setUTCMonth(reference.getUTCMonth() - 1, 1);
  return reference.toISOString().slice(0, 7);
}
export function nextOccurrence(day: Date, frequency: string, anchor: Date) {
  const result = new Date(day);
  if (frequency === 'DAILY' || frequency === 'WEEKLY') result.setUTCDate(result.getUTCDate() + (frequency === 'DAILY' ? 1 : 7));
  else {
    result.setUTCMonth(result.getUTCMonth() + (frequency === 'YEARLY' ? 12 : 1), 1);
    const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(anchor.getUTCDate(), last));
  }
  return result;
}
export interface CommandDraft {
  intent: 'INCOME' | 'EXPENSE' | 'RECONCILE' | 'SPLIT' | 'INSTALLMENT' | 'INVESTMENT' | 'BUSINESS';
  amountMinor: string; description: string; walletId?: string; categoryId?: string; costBps?: number; people?: number; months?: number; quantity?: string; ticker?: string; assetKind?: 'STOCK' | 'GOLD' | 'CRYPTO';
}
export function parseCommand(text: string): CommandDraft {
  const normalized = normalize(text);
  const balance = /so du|can bang/.test(normalized);
  let amount: bigint;
  const sms = normalized.match(/(?:gd|giao dich|tai khoan|tk|bien dong)[^\n]*?([+-])\s*([0-9][0-9.,]*)\s*(?:vnd|d|dong)/);
  if (sms) amount = moneyExpression(sms[2].replace(/[.,]/g, ''));
  else {
    const matches = [...normalized.matchAll(/(?<![0-9.,])([0-9]+(?:[.,][0-9]+)*)\s*(ty|trieu|tr|nghin|k|vnd|dong|d)\b/g)];
    if (!matches.length) financeError(400, 'COMMAND_AMBIGUOUS', 'Include an amount with k, tr or VND');
    if (matches.length > 1) financeError(400, 'COMMAND_AMBIGUOUS', 'Use one total amount per command');
    const found = matches[0];
    const unit = found[2] === 'dong' ? 'vnd' : found[2];
    const numeric = ['vnd', 'd'].includes(unit) && /^[0-9]{1,3}([.,][0-9]{3})+$/.test(found[1]) ? found[1].replace(/[.,]/g, '') : found[1];
    amount = moneyExpression(numeric + unit, balance);
  }
  const base = { amountMinor: amount!.toString(), description: text.trim().slice(0, 180) };
  if (/so du|can bang/.test(normalized)) return { ...base, intent: 'RECONCILE' };
  const split = normalized.match(/chia\s+([0-9]{1,3})\s*(?:nguoi)?/);
  if (split) {
    const people = Number(split[1]);
    if (people < 2 || people > 100) financeError(400, 'COMMAND_AMBIGUOUS', 'Choose 2 to 100 people');
    return { ...base, intent: 'SPLIT', people };
  }
  const installment = normalized.match(/tra gop\s+([0-9]{1,2})\s*thang/);
  if (installment) {
    const months = Number(installment[1]);
    if (!months || months > 60) financeError(400, 'COMMAND_AMBIGUOUS', 'Choose 1 to 60 months');
    return { ...base, intent: 'INSTALLMENT', months };
  }
  if (/^mua\b/.test(normalized)) {
    const crypto = normalized.match(/mua\s+([0-9]+(?:[.,][0-9]+)?)\s+(btc|eth|sol|usdt)\b/);
    const gold = normalized.match(/mua\s+([0-9]+(?:[.,][0-9]+)?)\s*(?:chi|luong)?\s*vang\s*([a-z0-9]+)?/);
    const stock = normalized.match(/mua\s+([0-9]+(?:[.,][0-9]+)?)\s*(?:co phieu|co|cp)\s+([a-z0-9]+)/);
    const match = crypto ?? gold ?? stock;
    if (match) return { ...base, intent: 'INVESTMENT', quantity: match[1].replace(',', '.'), ticker: (match[2] ?? 'GOLD').toUpperCase(),
      assetKind: crypto ? 'CRYPTO' : gold ? 'GOLD' : 'STOCK' };
  }
  const cost = normalized.match(/(?:gia von|chi phi|von)\s*([0-9]{1,3}(?:[.,][0-9]{1,2})?)\s*%/);
  if (/doanh thu|kinh doanh|ban hang/.test(normalized) && cost) {
    const costBps = Math.round(Number(cost[1].replace(',', '.')) * 100);
    if (costBps > 10000) financeError(400, 'COMMAND_AMBIGUOUS', 'Cost ratio must be at most 100%');
    return { ...base, intent: 'BUSINESS', costBps };
  }
  const income = sms ? sms[1] === '+' : /luong|thu nhap|doanh thu|co tuc|tien lai|cho thue|thu\s+[0-9]/.test(normalized);
  return { ...base, intent: income ? 'INCOME' : 'EXPENSE' };
}
export function validDate(value: string) { return parseDay(value); }

export function scheduledAmount(routine: { nextOn: Date; startsOn: Date; frequency: string; remainingRuns: number | null; amountMinor: bigint; finalAmountMinor: bigint | null }, through: Date) {
  if (routine.nextOn > through || routine.remainingRuns === 0) return 0n;
  let count: number;
  if (routine.frequency === 'DAILY' || routine.frequency === 'WEEKLY') count = Math.floor((through.getTime() - routine.nextOn.getTime()) / (86400000 * (routine.frequency === 'DAILY' ? 1 : 7))) + 1;
  else {
    const months = (through.getUTCFullYear() - routine.nextOn.getUTCFullYear()) * 12 + through.getUTCMonth() - routine.nextOn.getUTCMonth();
    count = Math.floor(months / (routine.frequency === 'YEARLY' ? 12 : 1)) + 1;
    const last = new Date(routine.nextOn);
    last.setUTCMonth(last.getUTCMonth() + (count - 1) * (routine.frequency === 'YEARLY' ? 12 : 1), 1);
    const lastDay = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0)).getUTCDate();
    last.setUTCDate(Math.min(routine.startsOn.getUTCDate(), lastDay));
    if (last > through) count--;
  }
  count = Math.max(0, Math.min(count, routine.remainingRuns ?? count));
  const finalDifference = routine.remainingRuns !== null && count === routine.remainingRuns && routine.finalAmountMinor !== null ? routine.finalAmountMinor - routine.amountMinor : 0n;
  return routine.amountMinor * BigInt(count) + finalDifference;
}
