import { expressionMinor, normalizeMoneyInput } from '@tichsan/utils';
import type { Currency } from '@tichsan/types';

const symbols: Record<Currency, string> = { VND: '₫', USD: '$', EUR: '€', JPY: '¥' };
const decimalPlaces = (currency: Currency) => currency === 'USD' || currency === 'EUR' ? 2 : 0;

export function money(raw: string, currency: Currency) {
  const decimals = decimalPlaces(currency);
  const negative = raw.startsWith('-');
  const digits = (negative ? raw.slice(1) : raw).padStart(decimals + 1, '0');
  const whole = decimals ? digits.slice(0, -decimals) : digits;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = decimals ? ',' + digits.slice(-decimals) : '';
  return (negative ? '−' : '') + grouped + fraction + ' ' + symbols[currency];
}

export function toMinor(raw: string, currency: Currency) {
  raw = normalizeMoneyInput(raw);
  if (currency === 'VND') { const expression = expressionMinor(raw); if (expression !== null) { if (BigInt(expression) <= 0n) throw new Error('Số tiền phải lớn hơn 0.'); return expression; } }
  const decimals = decimalPlaces(currency);
  const match = raw.trim().match(/^(\d{1,15})(?:[.,](\d{1,2}))?$/);
  if (!match || (match[2]?.length ?? 0) > decimals) throw new Error('Nhập số tiền hợp lệ cho loại tiền của ví.');
  const minor = BigInt(match[1] + (match[2] ?? '').padEnd(decimals, '0'));
  if (minor <= 0n || minor > 999999999999999n) throw new Error('Số tiền phải lớn hơn 0 và trong giới hạn hỗ trợ.');
  return minor.toString();
}

export function fromMinor(raw: string, currency: Currency) {
  const decimals = decimalPlaces(currency);
  if (!decimals) return raw;
  const text = raw.padStart(decimals + 1, '0');
  return text.slice(0, -decimals) + ',' + text.slice(-decimals);
}
