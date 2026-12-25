'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Eye, EyeOff, Landmark, Plus, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, financeApi } from '@tichsan/api-client';
import type { Currency, DashboardPeriod, DashboardQuery } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { FinanceScreen, Options, QueryStatus, dateLabel, money, today, valueOf } from '../finance-ui';
import { PersonalInsights } from '../personal-ui';
import { TransactionList } from '../transaction-list';

const periods: Record<DashboardPeriod, string> = {
  day: 'Hôm nay', week: 'Tuần này', month: 'Tháng này', quarter: 'Quý này', year: 'Năm nay', custom: 'Tùy chỉnh',
};

function percent(value: string, max: bigint) {
  return max ? Number(BigInt(value) * 10000n / max) / 100 : 0;
}

function DashboardView({ workspace }: { workspace: string }) {
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  const [hidden, setHidden] = useState(() => typeof window !== 'undefined' && localStorage.getItem('tichsan-hide-balance') === 'true');
  const [selectedCurrency, setSelectedCurrency] = useState<Currency>();
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [filter, setFilter] = useState<DashboardQuery>({ period: 'month' });
  const query = useQuery({
    queryKey: ['finance', workspace, 'dashboard', filter],
    queryFn: () => financeApi(workspace).dashboard(filter),
  });
  const groups = query.data?.groups ?? [];
  const selected = groups.find(row => row.currency === selectedCurrency)
    ?? groups.find(row => row.currency === account.data?.settings.currency) ?? groups[0];
  const currency = selected?.currency;
  const flow = query.data?.cashFlow.filter(row => row.currency === currency) ?? [];
  const expenses = query.data?.expenseCategories.filter(row => row.currency === currency) ?? [];
  const maxFlow = flow.reduce((max, row) => [BigInt(row.income), BigInt(row.expenses), max].reduce((a, b) => a > b ? a : b), 0n);
  const amount = (value: string) => hidden ? '••••' : money(value, selected.currency);

  function changePeriod(value: DashboardPeriod) {
    setPeriod(value);
    if (value !== 'custom') setFilter({ period: value });
  }
  function customRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFilter({ period, from: valueOf(data, 'start'), to: valueOf(data, 'end') });
  }
  function privacy() {
    localStorage.setItem('tichsan-hide-balance', String(!hidden));
    setHidden(!hidden);
  }

  return <>
    <div className="page-title finance-title"><div><h1>Tổng quan tài chính</h1><p className="muted">Số dư, tài sản ròng và dòng tiền từ giao dịch của bạn.</p></div>
      <div className="finance-actions"><Button className="button-secondary" type="button" aria-pressed={hidden} onClick={privacy}>
        {hidden ? <Eye size={17} aria-hidden /> : <EyeOff size={17} aria-hidden />}{hidden ? 'Hiện số dư' : 'Ẩn số dư'}
      </Button><Link href="/transactions" className="button button-green"><Plus size={17} aria-hidden /> Ghi giao dịch</Link></div>
    </div>
    <form className="dashboard-controls" onSubmit={customRange}>
      <label>Khoảng thu chi<select className="input" value={period} onChange={event => changePeriod(event.target.value as DashboardPeriod)}><Options labels={periods} /></select></label>
      {period === 'custom' && <>
        <label>Từ ngày<Input type="date" name="start" defaultValue={query.data?.from ?? today()} max={today()} required /></label>
        <label>Đến ngày<Input type="date" name="end" defaultValue={query.data?.to ?? today()} max={today()} required /></label>
        <Button className="button-secondary">Áp dụng</Button>
      </>}
      {groups.length > 1 && <label>Tiền tệ<select className="input" value={currency ?? ''} onChange={event => setSelectedCurrency(event.target.value as Currency)}>
        {groups.map(group => <option key={group.currency}>{group.currency}</option>)}
      </select></label>}
    </form>
    <QueryStatus query={query}>
      {!selected && <section className="panel finance-empty"><h2>Bắt đầu bằng số dư của bạn</h2><p className="muted">Thêm ví để xem tổng tài sản, dư nợ và dòng tiền trên dashboard.</p>
        <Link href="/wallets" className="button button-green">Thêm ví <ArrowRight size={17} aria-hidden /></Link></section>}
      {selected && query.data && <>
        <section className="summary-grid" aria-label="Tài sản hiện tại" data-guide-target>
          <article className="summary-primary"><span>Tài sản ròng · {selected.currency}</span><strong>{amount(selected.netWorthMinor)}</strong><p>Tổng tài sản trừ tổng dư nợ</p></article>
          <article className="panel summary-item"><span><WalletCards size={19} aria-hidden /> Tổng tài sản</span><strong>{amount(selected.assetsMinor)}</strong><small>Ví {amount(selected.walletAssetsMinor)} · Tài sản riêng {amount(selected.otherAssetsMinor)}</small></article>
          <article className="panel summary-item"><span><Landmark size={19} aria-hidden /> Tổng dư nợ</span><strong>{amount(selected.debtsMinor)}</strong><small>Khoản vay và dư nợ thẻ</small></article>
        </section>
        {(selected.missingValuations > 0 || selected.staleValuations > 0) && <p className="finance-warning finance-notice">
          {selected.missingValuations > 0 && <>{selected.missingValuations} tài sản chưa có giá trị và chưa được cộng vào tổng. </>}
          {selected.staleValuations > 0 && <>{selected.staleValuations} tài sản đang dùng định giá quá 30 ngày. </>}
          <Link className="inline-link" href="/assets">Xem tài sản</Link>
        </p>}
        <section className="flow-grid" aria-label="Thu chi trong khoảng đã chọn">
          <article className="panel summary-item"><span><ArrowDownLeft size={18} aria-hidden /> Thu nhập</span><strong>{amount(selected.incomeMinor)}</strong></article>
          <article className="panel summary-item"><span><ArrowUpRight size={18} aria-hidden /> Chi tiêu</span><strong>{amount(selected.expensesMinor)}</strong></article>
          <article className="panel summary-item"><span>Dòng tiền ròng</span><strong>{amount(selected.netCashFlowMinor)}</strong></article>
        </section>
        <div className="dashboard-layout">
          <section className="panel finance-section">
            <div className="section-line"><div><h2>Thu và chi</h2><p className="muted">{dateLabel(query.data.from)} – {dateLabel(query.data.to)}</p></div></div>
            {hidden ? <p className="finance-empty muted">Biểu đồ đang ẩn.</p> : !maxFlow ? <p className="finance-empty">Chưa có thu chi trong khoảng này.</p> :
              <div className="cash-flow">
                {flow.map(row => {
                  const label = dateLabel(row.bucket, query.data?.grouping === 'month');
                  return <div className="cash-flow-row" key={row.bucket}>
                    <span>{label}</span><div className="flow-bars">
                      <div className="flow-bar income-bar" style={{ width: percent(row.income, maxFlow) + '%' }} />
                      <div className="flow-bar expense-bar" style={{ width: percent(row.expenses, maxFlow) + '%' }} />
                    </div><small>Thu {amount(row.income)} · Chi {amount(row.expenses)}</small>
                  </div>;
                })}
              </div>}
          </section>
          <section className="panel finance-section"><h2>Chi tiêu theo danh mục</h2>
            {hidden ? <p className="finance-empty muted">Chi tiêu đang ẩn.</p> : expenses.length === 0 ? <p className="finance-empty">Chưa có khoản chi trong khoảng này.</p> :
              <ol className="expense-list">{expenses.map(row => <li key={row.category}><div><span>{row.category}</span><strong>{amount(row.amountMinor)}</strong></div>
                <div className="flow-bars"><div className="flow-bar expense-bar" style={{ width: percent(row.amountMinor, BigInt(selected.expensesMinor)) + '%' }} /></div>
              </li>)}</ol>}
          </section>
        </div>
        <PersonalInsights workspace={workspace} />
        <section className="panel finance-section"><div className="section-line"><h2>Giao dịch gần đây</h2><Link href="/transactions" className="inline-link">Xem lịch sử <ArrowRight aria-hidden size={15} /></Link></div>
          {query.data.recent.length === 0 ? <p className="finance-empty">Chưa có giao dịch.</p> : <TransactionList items={query.data.recent} hidden={hidden} />}
        </section>
      </>}
    </QueryStatus>
  </>;
}

export default function DashboardPage() { return <FinanceScreen>{workspace => <DashboardView workspace={workspace} />}</FinanceScreen>; }
