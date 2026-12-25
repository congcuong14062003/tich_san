'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@tichsan/api-client';
import type { CalculationInput, CalculationKind, CalculationResult, Currency } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, CurrencyField, FinanceTitle, financeError, money, Options, toMinor, valueOf } from '../finance-ui';
import { ProjectionTable, rateField, readRate } from '../planning-ui';

const modes: Record<CalculationKind, string> = {
  COMPOUND: 'Lãi kép và góp định kỳ', TARGET: 'Thời gian đạt mục tiêu', PRESENT_VALUE: 'Giá trị hiện tại',
  INFLATION: 'Ảnh hưởng lạm phát', LOAN: 'Lịch trả nợ',
};

function Results({ result }: { result: CalculationResult }) {
  const fmt = (amount: string) => money(amount, result.currency);
  if ('presentMinor' in result) return <section className="panel finance-section" aria-live="polite">
    <h2>{result.kind === 'INFLATION' ? 'Sức mua theo giá hiện tại' : 'Giá trị hiện tại'}</h2><p className="finance-value">{fmt(result.presentMinor)}</p>
  </section>;
  if (result.kind === 'LOAN') return <section className="panel finance-section" aria-live="polite">
    <h2>Lịch trả nợ</h2><div className="planning-metrics">
      <div><span>Khoản trả tháng dự kiến</span><strong>{fmt(result.installmentMinor)}</strong></div>
      <div><span>Tổng tiền lãi</span><strong>{fmt(result.totalInterestMinor)}</strong></div>
      <div><span>Tổng phải trả</span><strong>{fmt(result.totalMinor)}</strong></div>
    </div><div className="planning-table-scroll"><table className="planning-table">
      <thead><tr><th scope="col">Tháng</th><th scope="col">Khoản trả</th><th scope="col">Gốc</th><th scope="col">Lãi</th><th scope="col">Còn lại</th></tr></thead>
      <tbody>{result.rows.map(row => <tr key={row.period}><th scope="row">{row.period}</th>
        <td>{fmt(row.paymentMinor)}</td><td>{fmt(row.principalMinor)}</td><td>{fmt(row.interestMinor)}</td><td>{fmt(row.remainingMinor)}</td></tr>)}</tbody>
    </table></div>
  </section>;
  return <section className="panel finance-section" aria-live="polite">
    <h2>Kết quả dự phóng</h2><div className="planning-metrics">
      <div><span>Giá trị cuối kỳ</span><strong>{fmt(result.futureMinor)}</strong></div>
      <div><span>Vốn đã góp</span><strong>{fmt(result.contributedMinor)}</strong></div>
      <div><span>Sức mua hiện tại</span><strong>{fmt(result.realMinor)}</strong></div>
    </div>
    {result.kind === 'TARGET' && <p className="message good">{result.reachedPeriod === null
      ? 'Chưa đạt mục tiêu trong thời gian mô phỏng.' : result.reachedPeriod === 0 ? 'Vốn hiện tại đã đạt mục tiêu.'
        : 'Đạt mục tiêu sau ' + result.reachedPeriod + ' tháng theo giả định đã nhập.'}</p>}
    <ProjectionTable rows={result.rows} currency={result.currency} label={period => period === 0 ? 'Ban đầu' : 'Tháng ' + period} />
  </section>;
}

export default function CalculatorsPage() {
  const [kind, setKind] = useState<CalculationKind>('COMPOUND');
  const [currency, setCurrency] = useState<Currency>('VND');
  const [months, setMonths] = useState('120');
  const [result, setResult] = useState<CalculationResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const request = useRef(0);
  const started = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function queue() {
    clearTimeout(timer.current);
    if (started.current) timer.current = setTimeout(() => {
      if (form.current?.checkValidity()) form.current.requestSubmit();
    }, 600);
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    clearTimeout(timer.current);
    const id = ++request.current;
    setPending(true);
    setError('');
    try {
      const compoundMode = kind === 'COMPOUND' || kind === 'TARGET';
      const input: CalculationInput = {
        kind, currency, amountMinor: toMinor(valueOf(formData, 'amount'), currency), months: Number(months),
        annualBps: kind === 'INFLATION' ? 0 : readRate(valueOf(formData, 'annual'), kind === 'LOAN' ? 0 : -9900),
        inflationBps: compoundMode || kind === 'INFLATION' ? readRate(valueOf(formData, 'inflation')) : undefined,
        monthlyMinor: compoundMode ? toMinor(valueOf(formData, 'monthly'), currency) : undefined,
        timing: compoundMode && formData.get('timing') === 'START' ? 'START' : 'END',
        targetMinor: kind === 'TARGET' ? toMinor(valueOf(formData, 'target'), currency) : undefined,
      };
      const data = await api.calculate(input);
      if (id === request.current) { setResult(data); started.current = true; }
    } catch (failure) {
      if (id === request.current) { setError(financeError(failure)); setResult(undefined); }
    } finally { if (id === request.current) setPending(false); }
  }

  const contributionMode = kind === 'COMPOUND' || kind === 'TARGET';
  return <>
    <FinanceTitle title="Công cụ tính tài chính" note="Kết quả mô phỏng dựa trên số tiền, thời gian và lãi suất bạn nhập." />
    <div className="dashboard-layout calculator-layout">
      <section className="panel finance-section"><h2>Giả định</h2>
        <form className="form" ref={form} onSubmit={calculate} onChange={queue}>
          <label>Công cụ<select className="input" value={kind} onChange={event => {
            request.current++; setPending(false); setResult(undefined); setError(''); setKind(event.target.value as CalculationKind);
          }}><Options labels={modes} /></select></label>
          <CurrencyField onChange={setCurrency} />
          <Amount key={kind} title={kind === 'LOAN' ? 'Số tiền vay' : kind === 'PRESENT_VALUE' || kind === 'INFLATION' ? 'Số tiền tương lai' : 'Vốn ban đầu'}
            name="amount" currency={currency} initial="0" />
          {contributionMode && <>
            <Amount title="Góp mỗi tháng" name="monthly" currency={currency} initial="0" />
            <label>Thời điểm góp<select name="timing" className="input" defaultValue="END">
              <option value="END">Cuối tháng</option><option value="START">Đầu tháng</option>
            </select></label>
          </>}
          {kind === 'TARGET' && <Amount title="Số tiền mục tiêu" name="target" currency={currency} />}
          {kind !== 'INFLATION' && rateField(kind === 'LOAN' ? 'Lãi suất danh nghĩa (%/năm)' : 'Lợi suất (%/năm)', 'annual', 600)}
          {(contributionMode || kind === 'INFLATION') && rateField('Lạm phát (%/năm)', 'inflation', 300)}
          <label>Số tháng<Input type="number" min={1} max={600} value={months} onChange={event => setMonths(event.target.value)} required /></label>
          <label>Điều chỉnh thời gian<input type="range" min="1" max="600" value={Number(months) || 1} onChange={event => setMonths(event.target.value)} /></label>
          {error && <p role="alert" className="message error">{error}</p>}
          <Button className="button-green" disabled={pending}>{pending ? 'Đang tính…' : 'Tính kết quả'}</Button>
        </form>
      </section>
      <div>{result ? <Results result={result} /> : <section className="panel finance-empty">
        <h2>Kết quả mô phỏng</h2><p className="muted">Nhập giả định và tính kết quả để xem bảng dự phóng.</p>
      </section>}</div>
    </div>
  </>;
}
