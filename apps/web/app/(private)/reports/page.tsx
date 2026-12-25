'use client';
import { useState } from 'react';
import { advancedApi } from '@tichsan/api-client';
import type { FinanceDashboard } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { FinanceScreen, FinanceTitle, financeError, today, money } from '../finance-ui';

function Report({ workspace }: { workspace: string }) {
  const [from, setFrom] = useState(today().slice(0, 7) + '-01');
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<FinanceDashboard>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(download = false) {
    setBusy(true); setError('');
    try {
      if (download) {
        const file = await advancedApi.reportCsv(workspace, from, to);
        const url = URL.createObjectURL(file); const link = document.createElement('a');
        link.href = url; link.download = 'tichsan-advanced.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else setReport(await advancedApi.report(workspace, from, to));
    } catch (failure) { setError(financeError(failure)); } finally { setBusy(false); }
  }
  return <><FinanceTitle title="Báo cáo nâng cao" note="Thu chi theo kỳ, nhóm chi tiêu và tài sản ròng hiện tại, theo từng tiền tệ." />
    <form className="panel finance-section" onSubmit={event => { event.preventDefault(); void run(); }}>
      <div className="form-grid"><label>Từ ngày<Input type="date" value={from} onChange={event => setFrom(event.target.value)} required max={today()} /></label>
        <label>Đến ngày<Input type="date" value={to} onChange={event => setTo(event.target.value)} required max={today()} /></label></div>
      {error && <p className="message error" role="alert">{error}</p>}
      <div className="finance-actions"><Button disabled={busy} className="button-green">Xem báo cáo</Button><Button disabled={busy} type="button" onClick={() => void run(true)}>Tải CSV</Button></div>
    </form>
    {report && <section className="panel finance-section"><h2>Thu chi {report.from} — {report.to}</h2>
      {report.groups.map(group => <article className="planning-metrics" key={group.currency}>
        <div><span>Thu nhập</span><strong>{money(group.incomeMinor, group.currency)}</strong></div>
        <div><span>Chi tiêu</span><strong>{money(group.expensesMinor, group.currency)}</strong></div>
        <div><span>Tài sản ròng hiện tại</span><strong>{money(group.netWorthMinor, group.currency)}</strong></div>
      </article>)}
      <h3>Dòng tiền theo thời gian</h3><div className="planning-table-scroll"><table className="planning-table"><thead><tr><th>Ngày/kỳ</th><th>Thu</th><th>Chi</th></tr></thead><tbody>
        {report.cashFlow.map(row => <tr key={row.currency + row.bucket}><td>{row.bucket}</td><td>{money(row.income, row.currency)}</td><td>{money(row.expenses, row.currency)}</td></tr>)}
      </tbody></table></div>
      <h3>Nhóm chi tiêu</h3>{report.expenseCategories.map(row => <p key={row.currency + row.category}>{row.category} · {money(row.amountMinor, row.currency)}</p>)}
    </section>}</>;
}
export default function Page() { return <FinanceScreen>{workspace => <Report workspace={workspace} />}</FinanceScreen>; }
