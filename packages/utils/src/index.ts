export { editMoneyInput, formatMoneyInput, normalizeMoneyInput, moneyInputCaret, moneyEditEnd } from '@tichsan/utils/money-input';

export function formatDate(value: string) {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function expressionMinor(raw: string): string | null {
  const normalized = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ|₫/g, 'd').replace(/\s/g, '');
  if (!/[a-z+-]/.test(normalized)) return null;
  if (!/^[0-9.,a-z+-]+$/.test(normalized)) throw new Error('Biểu thức tiền không hợp lệ.');
  const parts = normalized.match(/[+-]?[^+-]+/g) ?? [];
  if (parts.join('') !== normalized) throw new Error('Nhập đầy đủ biểu thức tiền.');
  let total = 0n;
  for (const part of parts) {
    const match = part.match(/^([+-]?)([0-9]+)(?:[.,]([0-9]{1,8}))?(k|nghin|tr|trieu|ty|vnd|d)?$/);
    if (!match) throw new Error('Dùng số tiền k, tr và phép + hoặc -.');
    const multiple = ({k:1000n,nghin:1000n,tr:1000000n,trieu:1000000n,ty:1000000000n} as Record<string,bigint>)[match[4] ?? ''] ?? 1n;
    const scale = 10n ** BigInt(match[3]?.length ?? 0), value = BigInt(match[2] + (match[3] ?? '')) * multiple;
    if (value % scale) throw new Error('Số tiền VND cần là số nguyên.');
    total += (match[1] === '-' ? -1n : 1n) * value / scale;
  }
  if (total < 0n || total > 999999999999999n) throw new Error('Số tiền nằm ngoài giới hạn.');
  return total.toString();
}
