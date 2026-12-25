'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { billingApi, financeApi, personalApi } from '@tichsan/api-client';
import type { EntryKind, FinanceTransaction, HistoryQuery, MovementKind, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, Editor, FinanceScreen, FinanceTitle, Options, QueryStatus, entryKinds, financeError, toMinor, today, useFinanceChanges, useRequestId, valueOf } from '../finance-ui';
import { useBillingAccess } from '../billing-ui';
import { ReceiptEditor } from '../receipt-editor';
import { TransactionList } from '../transaction-list';

const incomeCategories = ['Lương', 'Thưởng', 'Thu nhập thụ động', 'Quà tặng', 'Khác'];
const expenseCategories = ['Ăn uống', 'Nhà ở', 'Điện nước', 'Đi lại', 'Gia đình', 'Sức khỏe', 'Giải trí', 'Học tập', 'Đầu tư', 'Khác'];

function MovementEditor({ workspace, row, wallets, close, done }: {
  workspace: string; row?: FinanceTransaction; wallets: Wallet[]; close: () => void; done: (message: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<MovementKind>(row?.kind === 'EXPENSE' || row?.kind === 'TRANSFER' ? row.kind : 'INCOME');
  const source = row?.kind === 'TRANSFER' ? row.entries.find(entry => BigInt(entry.amountMinor) < 0n)?.walletId : row?.entries[0]?.walletId;
  const target = row?.kind === 'TRANSFER' ? row.entries.find(entry => BigInt(entry.amountMinor) > 0n)?.walletId : undefined;
  const [walletId, setWalletId] = useState(wallets.some(wallet => wallet.id === source) ? source! : wallets[0]?.id ?? '');
  const currency = wallets.find(wallet => wallet.id === walletId)?.currency ?? 'VND';
  const matching = wallets.filter(wallet => wallet.id !== walletId && wallet.currency === currency);
  const requestId = useRequestId();
  const categories = useQuery({ queryKey: ['finance', workspace, 'categories'], queryFn: personalApi(workspace).categories });

  return <Editor title={row ? 'Sửa giao dịch' : 'Thêm giao dịch'} onClose={close} onSave={async data => {
    const movement = {
      kind, walletId, destinationWalletId: kind === 'TRANSFER' ? valueOf(data, 'destination') || undefined : undefined,
      amountMinor: toMinor(valueOf(data, 'amount'), currency), occurredOn: valueOf(data, 'date'),
      category: kind === 'TRANSFER' ? undefined : valueOf(data, 'category') || undefined,
      categoryId: kind === 'TRANSFER' ? undefined : categories.data?.find(row => row.kind === kind && row.name === valueOf(data, 'category'))?.id, note: valueOf(data, 'note') || undefined,
    };
    await financeApi(workspace).post({ ...movement, requestId: requestId(movement) }, row?.id);
    await done(row ? 'Đã cập nhật giao dịch.' : 'Đã ghi giao dịch.');
  }}>
    <div className="form-grid">
      <label>Loại giao dịch<select className="input" value={kind} onChange={event => setKind(event.target.value as MovementKind)}><Options labels={entryKinds} omit={['ADJUSTMENT', 'OPENING', 'DEBT_PAYMENT', 'INVESTMENT_BUY', 'INVESTMENT_SELL', 'INVESTMENT_INCOME', 'LOAN_DISBURSEMENT', 'LOAN_COLLECTION']} /></select></label>
      <label>{kind === 'TRANSFER' ? 'Ví chuyển đi' : 'Ví'}<select className="input" value={walletId} onChange={event => setWalletId(event.target.value)} required>
        {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}
      </select></label>
    </div>
    {kind === 'TRANSFER' && <label>Ví nhận<select key={walletId} name="destination" className="input" defaultValue={target && matching.some(wallet => wallet.id === target) ? target : ''} required>
      <option value="">Chọn ví cùng tiền tệ</option>{matching.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
    </select>{matching.length === 0 && <small>Cần thêm một ví hoạt động cùng tiền tệ để chuyển.</small>}</label>}
    <div className="form-grid"><Amount key={currency} title="Số tiền" name="amount" currency={currency} initial={currency === row?.currency ? row.amountMinor : undefined} />
      <label>Ngày giao dịch<Input type="date" name="date" defaultValue={row?.occurredOn.slice(0, 10) ?? today()} max={today()} required /></label>
    </div>
    {kind !== 'TRANSFER' && <label>Danh mục<Input key={kind} name="category" list="category-options" autoComplete="off" maxLength={80} defaultValue={row?.kind === kind ? row.category ?? '' : ''} placeholder="Chọn hoặc nhập danh mục" />
      <datalist id="category-options">{[...new Set([...(kind === 'INCOME' ? incomeCategories : expenseCategories), ...(categories.data?.filter(row => row.kind === kind && !row.archived).map(row => row.name) ?? [])])].map(category => <option key={category} value={category} />)}</datalist></label>}
    <label>Ghi chú<Input name="note" defaultValue={row?.note ?? ''} maxLength={500} /></label>
  </Editor>;
}

function Transactions({ workspace, targetWallet, targetDebt }: { workspace: string; targetWallet?: string; targetDebt?: string }) {
  const api = financeApi(workspace);
  const wallets = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: api.wallets });
  const debts = useQuery({ queryKey: ['finance', workspace, 'debts'], queryFn: api.debts, enabled: !!targetDebt });
  const [filters, setFilters] = useState<HistoryQuery>({ walletId: targetWallet, debtId: targetDebt });
  const [cursor, setCursor] = useState<string>();
  const [editing, setEditing] = useState<FinanceTransaction | 'new' | null>(null);
  const [removing, setRemoving] = useState<FinanceTransaction | null>(null);
  const [receipt, setReceipt] = useState<string>();
  const [reportError, setReportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const { notice, done } = useFinanceChanges(workspace);
  const billing = useBillingAccess();
  const canExport = billing.data?.entitlement.features.some(rule => rule.feature === 'TRANSACTION_REPORT' && rule.enabled);
  const history = useQuery({ queryKey: ['finance', workspace, 'history', filters, cursor], queryFn: () => api.history({ ...filters, after: cursor }) });
  const active = wallets.data?.filter(wallet => !wallet.archivedAt) ?? [];

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setCursor(undefined);
    setFilters({
      kind: (valueOf(data, 'kind') || undefined) as EntryKind | undefined, walletId: valueOf(data, 'wallet') || undefined,
      from: valueOf(data, 'from') || undefined, to: valueOf(data, 'to') || undefined, search: valueOf(data, 'search') || undefined, debtId: targetDebt,
    });
  }

  async function exportReport() {
    setReportError('');
    setExporting(true);
    try {
      const report = await billingApi.report(workspace, filters.from, filters.to);
      const url = URL.createObjectURL(report);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tichsan-transactions.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setReportError(financeError(error)); }
    finally { setExporting(false); }
  }

  return <>
    <FinanceTitle title={targetDebt ? 'Lịch sử trả nợ' : 'Giao dịch'} note={targetDebt ? debts.data?.find(debt => debt.id === targetDebt)?.name : undefined}>
      {targetDebt ? <Link href="/debts" className="button button-secondary">Về khoản nợ</Link> :
        <Button type="button" className="button-green" onClick={() => setEditing('new')} disabled={!active.length}><Plus size={17} aria-hidden /> Thêm giao dịch</Button>}
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    {reportError && <p className="message error finance-notice" role="alert">{reportError}</p>}
    {wallets.isSuccess && !active.length && <p className="panel finance-empty">Chưa có ví hoạt động. <Link href="/wallets" className="inline-link">Quản lý ví</Link></p>}
    <section className="panel finance-section">
      <form onSubmit={filter} className="finance-filter">
        <label>Tìm kiếm<Input name="search" maxLength={100} placeholder="Danh mục hoặc ghi chú" /></label>
        <label>Loại<select className="input" name="kind"><option value="">Tất cả</option><Options labels={entryKinds} /></select></label>
        <label>Ví<select className="input" name="wallet" defaultValue={targetWallet ?? ''} key={(wallets.data?.length ?? 0) + ':' + (targetWallet ?? '')}>
          <option value="">Tất cả các ví</option>{wallets.data?.map(wallet => <option value={wallet.id} key={wallet.id}>{wallet.name}</option>)}
        </select></label>
        <label>Từ ngày<Input name="from" type="date" /></label><label>Đến ngày<Input name="to" type="date" /></label>
        <Button className="button-secondary"><Search size={16} aria-hidden /> Lọc</Button>
      </form>
      {!targetDebt && billing.isSuccess && <div className="finance-actions billing-export">{canExport ?
        <Button type="button" className="button-secondary" disabled={exporting} onClick={exportReport}><Download size={16} aria-hidden /> Xuất CSV theo ngày</Button> :
        <Link href="/billing" className="inline-link">Xuất báo cáo CSV với Premium</Link>}</div>}
      <QueryStatus query={history}>
        {history.data?.items.length === 0 && <p className="finance-empty">Chưa có giao dịch phù hợp.</p>}
        {history.data && <TransactionList items={history.data.items} actions={row => <><button type="button" className="inline-link" onClick={() => setReceipt(row.id)}>Ảnh hóa đơn</button>{row.kind === 'OPENING' || row.kind === 'ADJUSTMENT' || row.kind.startsWith('INVESTMENT_') || row.kind.startsWith('LOAN_') ? null : <>
          {row.kind !== 'DEBT_PAYMENT' && <button type="button" className="inline-link" onClick={() => setEditing(row)} disabled={!active.length}>Sửa</button>}
          <button type="button" className="inline-link" onClick={() => setRemoving(row)}>Hủy</button>
        </>}</>} />}
        <div className="finance-actions finance-pagination">
          {cursor && <Button type="button" className="button-secondary" onClick={() => setCursor(undefined)}>Trang đầu</Button>}
          {history.data?.nextCursor && <Button type="button" className="button-secondary" onClick={() => setCursor(history.data?.nextCursor ?? undefined)}>Trang tiếp</Button>}
        </div>
      </QueryStatus>
    </section>
    {receipt && <ReceiptEditor workspace={workspace} transaction={receipt} close={() => setReceipt(undefined)} />}
    {editing && <MovementEditor workspace={workspace} wallets={active} row={editing === 'new' ? undefined : editing} close={() => setEditing(null)} done={done} />}
    {removing && <Editor title="Hủy giao dịch?" confirm="Hủy giao dịch" danger onClose={() => setRemoving(null)} onSave={async () => {
      await api.void(removing.id); await done('Đã hủy và đảo các bút toán liên quan.');
    }}><p className="muted">Số dư ví và dư nợ liên quan sẽ được cập nhật. Bút toán gốc được lưu cùng bút toán đảo để đối soát.</p></Editor>}
  </>;
}

function TransactionRoute() {
  const params = useSearchParams();
  const wallet = params.get('wallet') ?? undefined;
  const debt = params.get('debt') ?? undefined;
  return <FinanceScreen>{workspace => <Transactions key={workspace + ':' + wallet + ':' + debt} workspace={workspace} targetWallet={wallet} targetDebt={debt} />}</FinanceScreen>;
}

export default function TransactionsPage() {
  return <Suspense fallback={<div className="skeleton" role="status">Đang tải giao dịch…</div>}><TransactionRoute /></Suspense>;
}
