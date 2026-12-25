'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { advancedApi, financeApi } from '@tichsan/api-client';
import type { Currency, FireResult } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { FinanceScreen, FinanceTitle, MoneyInput, money, financeError, today, toMinor } from '../finance-ui';

function Fire({ workspace }: { workspace: string }) {
  const [currency, setCurrency] = useState<Currency>('VND');
  const [assets, setAssets] = useState('0');
  const [result, setResult] = useState<FireResult>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dashboard = useQuery({ queryKey: ['finance', workspace, 'dashboard'], queryFn: () => financeApi(workspace).dashboard({ period: 'month' }) });
  const group = dashboard.data?.groups.find(item => item.currency === currency);
  const peak = result?.rows.reduce((largest, row) => BigInt(row.assetsMinor) > largest ? BigInt(row.assetsMinor) : largest, 0n) ?? 0n;
  return <>
    <FinanceTitle title="Tự do tài chính" note="Dự phóng theo sức mua hiện tại. Điều chỉnh các giả định cho hoàn cảnh của bạn." />
    <form className="panel finance-section" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError('');
      const data = new FormData(event.currentTarget);
      const value = (key: string) => String(data.get(key));
      try { setResult(await advancedApi.fire(workspace, {
        currency, age: Number(value('age')), retirementAge: Number(value('retirementAge')), assetsMinor: toMinor(assets, currency),
        monthlyIncomeMinor: toMinor(value('income'), currency), monthlyExpensesMinor: toMinor(value('expenses'), currency),
        annualBps: Math.round(Number(value('annual')) * 100), inflationBps: Math.round(Number(value('inflation')) * 100),
        withdrawalBps: Math.round(Number(value('withdrawal')) * 100),
      })); } catch (failure) { setError(financeError(failure)); } finally { setBusy(false); }
    }}>
      <div className="form-grid">
        <label>Tiền tệ<select className="input" value={currency} onChange={event => { setCurrency(event.target.value as Currency); setResult(undefined); }}>
          {['VND', 'USD', 'EUR', 'JPY'].map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Tuổi hiện tại<Input name="age" type="number" min={18} max={99} defaultValue={30} required /></label>
        <label>Tuổi nghỉ hưu<Input name="retirementAge" type="number" min={18} max={100} defaultValue={55} required /></label>
        <label>Tài sản đưa vào kế hoạch<MoneyInput currency={currency} value={assets} onValueChange={setAssets} required inputMode="decimal" /></label>
        <label>Thu nhập mỗi tháng<MoneyInput currency={currency} name="income" defaultValue="25000000" required inputMode="decimal" /></label>
        <label>Chi tiêu mỗi tháng<MoneyInput currency={currency} name="expenses" defaultValue="15000000" required inputMode="decimal" /></label>
        <label>Lợi suất danh nghĩa (%/năm)<Input name="annual" type="number" min={-90} max={30} step="0.01" defaultValue={7} required /></label>
        <label>Lạm phát (%/năm)<Input name="inflation" type="number" min={0} max={20} step="0.01" defaultValue={3} required /></label>
        <label>Tỷ lệ rút vốn (%/năm)<Input name="withdrawal" type="number" min={1} max={10} step="0.01" defaultValue={4} required /></label>
      </div>
      {group && <Button type="button" onClick={() => {
        const raw = BigInt(group.netWorthMinor) < 0n ? '0' : group.netWorthMinor;
        setAssets(currency === 'USD' || currency === 'EUR' ? (BigInt(raw) / 100n) + '.' + (BigInt(raw) % 100n).toString().padStart(2, '0') : raw);
      }}>Dùng tài sản ròng {money(group.netWorthMinor, currency)} từ API</Button>}
      {(group?.missingValuations || group?.staleValuations) ? <p className="message">Có tài sản cần cập nhật định giá. Hãy kiểm tra số vốn đưa vào kế hoạch.</p> : null}
      <p className="muted">Thu nhập và chi tiêu giữ nguyên sức mua, góp vào cuối tháng. Tài sản ròng gồm các tài sản đã ghi nhận. Bạn chọn phần vốn có thể dùng khi nghỉ hưu. Lợi suất và tỷ lệ rút vốn là giả định mô phỏng.</p>
      {error && <p role="alert" className="message error">{error}</p>}
      <Button disabled={busy} className="button-green">{busy ? 'Đang tính…' : 'Tính kế hoạch FIRE'}</Button>
    </form>
    {result && <section className="panel finance-section" aria-live="polite"><h2>Kết quả đến tuổi nghỉ hưu</h2>
      <div className="planning-metrics">
        {[['Mục tiêu FIRE', result.targetMinor], ['Lean FIRE · 75% chi tiêu', result.leanMinor], ['Fat FIRE · 150% chi tiêu', result.fatMinor],
          ['Vốn Coast FIRE cần hôm nay', result.coastMinor], ['Vốn dự phóng', result.projectedMinor], ['Tiết kiệm mỗi tháng', result.monthlySavingsMinor]].map(([label, value]) =>
          <div key={label}><span>{label}</span><strong>{money(value, result.currency)}</strong></div>)}
      </div>
      <p>{result.reachedAge === null ? 'Chưa đạt mục tiêu trong thời gian mô phỏng.' : 'Dự kiến đạt mục tiêu vào tuổi ' + result.reachedAge + '.'}</p>
      <p>Tiến độ theo vốn hiện tại {Number(result.progressBps) / 100}% · Tính ngày {today()}</p>
      {peak > 0n && <div className="planning-chart" aria-hidden="true">{result.rows.map(row => <span key={row.age}
        style={{ height: Number(BigInt(row.assetsMinor) * 10000n / peak) / 100 + '%' }} />)}</div>}
      <div className="planning-table-scroll"><table className="planning-table"><thead><tr><th>Tuổi</th><th>Tài sản theo sức mua hiện tại</th></tr></thead><tbody>
        {result.rows.map(row => <tr key={row.age}><td>{row.age}</td><td>{money(row.assetsMinor, result.currency)}</td></tr>)}
      </tbody></table></div>
    </section>}
  </>;
}
export default function Page() { return <FinanceScreen>{workspace => <Fire workspace={workspace} />}</FinanceScreen>; }
