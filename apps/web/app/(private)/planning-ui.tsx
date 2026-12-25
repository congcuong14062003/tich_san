'use client';

import { useQuery } from '@tanstack/react-query';
import type { Contribution, ContributionInput, Currency, ProjectionRow } from '@tichsan/types';
import { normalizeMoneyInput } from '@tichsan/utils';
import { Input } from '@tichsan/ui';
import { Amount, dateLabel, Editor, InputError, money, QueryStatus, toMinor, today, useRequestId, valueOf } from './finance-ui';

export function rateLabel(bps: string | number) {
  const value = BigInt(bps);
  const abs = value < 0n ? -value : value;
  return (value < 0n ? '−' : '') + (abs / 100n).toLocaleString('vi-VN') + ',' + (abs % 100n).toString().padStart(2, '0') + '%';
}

export function rateInput(value: number) { return (value / 100).toFixed(2); }

export function readRate(raw: string, min = 0, max = 10000) {
  const match = raw.match(/^(-?)(\d{1,4})(?:[.,](\d{1,2}))?$/);
  if (!match) throw new InputError('Nhập tỷ lệ phần trăm với tối đa hai chữ số thập phân.');
  const bps = (Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'))) * (match[1] ? -1 : 1);
  if (bps < min || bps > max) throw new InputError('Tỷ lệ phải nằm trong khoảng ' + rateLabel(min) + ' đến ' + rateLabel(max) + '.');
  return bps;
}

export function rateField(label: string, name: string, initial: number) {
  return <label>{label}<Input name={name} defaultValue={rateInput(initial)} inputMode="decimal" maxLength={8} required /></label>;
}

export function parseQuantity(raw: string) {
  const value = raw.replace(',', '.');
  if (!/^(0|[1-9]\d{0,11})(?:\.\d{1,8})?$/.test(value)) throw new InputError('Nhập số lượng với tối đa tám chữ số thập phân.');
  return value;
}

export function priceInput(minor: string, currency: Currency) {
  if (currency !== 'USD' && currency !== 'EUR') return minor;
  const [whole, fraction = ''] = minor.split('.');
  const digits = whole.padStart(3, '0');
  const precision = (digits.slice(-2) + fraction).replace(/0+$/, '');
  return precision ? digits.slice(0, -2) + '.' + precision : digits.slice(0, -2);
}

export function readPrice(raw: string, currency: Currency) {
  raw = normalizeMoneyInput(raw);
  const match = raw.match(/^(0|[1-9]\d{0,11})(?:[.,](\d{1,10}))?$/);
  if (!match) throw new InputError('Nhập giá đơn vị bằng số thập phân.');
  const fraction = match[2] ?? '';
  const shift = currency === 'USD' || currency === 'EUR' ? 2 : 0;
  const whole = BigInt(match[1] + fraction.padEnd(shift, '0').slice(0, shift)).toString();
  const tail = fraction.slice(shift).replace(/0+$/, '');
  return parseQuantity(tail ? whole + '.' + tail : whole);
}

export function shiftedDay(day: string, years: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

export function Progress({ bps, label }: { bps: number; label: string }) {
  return <div className="plan-progress"><div><span>{label}</span><strong>{rateLabel(bps)}</strong></div>
    <progress value={bps} max={10000} aria-label={label} /></div>;
}

export function ContributionEditor({ title, currency, active, queryKey, load, save, close }: {
  title: string; currency: Currency; active: boolean; queryKey: string[];
  load: () => Promise<Contribution[]>; save: (input: ContributionInput) => Promise<void>; close: () => void;
}) {
  const query = useQuery({ queryKey, queryFn: load });
  const requestId = useRequestId();
  const submit = active ? async (data: FormData) => {
    const input = { amountMinor: toMinor(valueOf(data, 'amount'), currency), occurredOn: valueOf(data, 'date'), note: valueOf(data, 'note') || undefined };
    await save({ ...input, requestId: requestId(input) });
  } : undefined;
  return <Editor title={title} onClose={close} onSave={submit} confirm="Ghi đóng góp">
    {active && <><Amount title="Số tiền đóng góp" name="amount" currency={currency} />
      <label>Ngày đóng góp<Input name="date" type="date" defaultValue={today()} max={today()} required /></label>
      <label>Ghi chú<Input name="note" maxLength={180} /></label>
      <p className="muted">Khoản này cập nhật tiến độ theo dõi. Số dư ví giữ nguyên.</p></>}
    <div><h4>Đóng góp gần đây</h4><QueryStatus query={query}>
      {query.data?.length ? <ul className="valuation-history">{query.data.map(item => <li key={item.id}>
        <span>{dateLabel(item.occurredOn)}{item.note ? ' · ' + item.note : ''}</span><strong>{money(item.amountMinor, currency)}</strong>
      </li>)}</ul> : <p className="muted">Chưa có đóng góp.</p>}
    </QueryStatus></div>
  </Editor>;
}

export function ProjectionTable({ rows, currency, label }: { rows: ProjectionRow[]; currency: Currency; label: (period: number) => string }) {
  const peak = rows.reduce((max, row) => BigInt(row.futureMinor) > max ? BigInt(row.futureMinor) : max, 0n);
  return <>
    {!!peak && <div className="planning-chart" aria-hidden="true">{rows.map(row => <span key={row.period}
      style={{ height: Number(BigInt(row.futureMinor) * 10000n / peak) / 100 + '%' }} />)}</div>}
    <div className="planning-table-scroll"><table className="planning-table"><thead><tr>
      <th scope="col">Mốc</th><th scope="col">Vốn đã góp</th><th scope="col">Giá trị dự phóng</th><th scope="col">Sức mua hiện tại</th>
    </tr></thead><tbody>{rows.map(row => <tr key={row.period}><th scope="row">{label(row.period)}</th>
      <td>{money(row.contributedMinor, currency)}</td><td>{money(row.futureMinor, currency)}</td><td>{money(row.realMinor, currency)}</td>
    </tr>)}</tbody></table></div>
  </>;
}
