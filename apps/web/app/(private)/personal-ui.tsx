'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { api as accountApi, financeApi, personalApi } from '@tichsan/api-client';
import type { Asset, Budget, CommandDraft, Currency, FlowAction, FlowCategory, FlowOverview, QuickTemplate, Routine, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, Editor, FinanceScreen, FinanceTitle, QueryStatus, financeError, money, toBasisPoints, toMinor, today, useRequestId, valueOf } from './finance-ui';
import { useBillingAccess } from './billing-ui';
import { ReceivableCollectionEditor } from './lending';

import { useFinanceTools } from './webmcp';

export const jarNames: Record<string, string> = { NEC: 'Thiết yếu', LTSS: 'Tiết kiệm dài hạn', EDUC: 'Học tập', PLAY: 'Hưởng thụ', FFA: 'Tự do tài chính', GIVE: 'Cho đi' };
const frequencyNames = { DAILY: 'Hàng ngày', WEEKLY: 'Hàng tuần', MONTHLY: 'Hàng tháng', YEARLY: 'Hàng năm' };
const intentNames = { BUSINESS: 'Doanh thu và giá vốn', INCOME: 'Thu nhập', EXPENSE: 'Chi tiêu', SPLIT: 'Chia tiền / khoản ứng hộ', RECONCILE: 'Đối soát số dư', INSTALLMENT: 'Mua trả góp', INVESTMENT: 'Mua đầu tư' };
type Done = (message: string) => Promise<void>;
function WalletSelect({ wallets, value, onChange, title = 'Ví', name = 'wallet' }: { wallets: Wallet[]; value: string; onChange: (id: string) => void; title?: string; name?: string }) {
  return <label>{title}<select className="input" name={name} value={value} onChange={event => onChange(event.target.value)} required><option value="" disabled>Chọn ví</option>
    {wallets.filter(wallet => !wallet.archivedAt).map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}</select></label>;
}
function CategorySelect({ categories, kind, initial, name = 'category' }: { categories: FlowCategory[]; kind: string; initial?: string | null; name?: string }) {
  return <label>Danh mục<select className="input" name={name} key={kind + ':' + initial} defaultValue={initial ?? ''}><option value="">Chưa phân loại</option>
    {categories.filter(row => !row.archived && row.kind === kind).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>;
}
function CategoryEditor({ workspace, row, close, done }: { workspace: string; row?: FlowCategory; close: () => void; done: Done }) {
  const [kind, setKind] = useState<'INCOME' | 'EXPENSE'>(row?.kind ?? 'EXPENSE');
  return <Editor title={row ? 'Sửa danh mục' : 'Thêm danh mục'} onClose={close} onSave={async data => {
    await personalApi(workspace).saveCategory({ name: valueOf(data, 'name'), kind, incomeKind: valueOf(data, 'incomeKind') as FlowCategory['incomeKind'],
      essential: data.get('essential') === 'on', jar: valueOf(data, 'jar'), archived: data.get('archived') === 'on' }, row?.id);
    await done('Đã lưu danh mục.');
  }}>
    <label>Tên danh mục<Input name="name" defaultValue={row?.name} maxLength={80} required /></label>
    <label>Loại<select className="input" value={kind} disabled={!!row} onChange={event => setKind(event.target.value as typeof kind)}><option value="EXPENSE">Chi tiêu</option><option value="INCOME">Thu nhập</option></select></label>
    <label>Nguồn thu<select name="incomeKind" className="input" defaultValue={row?.incomeKind ?? 'ACTIVE'}><option value="ACTIVE">Chủ động</option><option value="PASSIVE">Thụ động</option><option value="BUSINESS">Kinh doanh</option></select></label>
    <label>Hũ phân bổ<select name="jar" className="input" defaultValue={row?.jar ?? 'NEC'}>{Object.entries(jarNames).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
    <label className="check-field"><input name="essential" type="checkbox" defaultChecked={row?.essential} /> Chi tiêu thiết yếu</label>
    {row && <label className="check-field"><input name="archived" type="checkbox" defaultChecked={row.archived} /> Ẩn danh mục</label>}
  </Editor>;
}
function BudgetEditor({ workspace, row, month, currency, categories, close, done }: {
  workspace: string; row?: Budget; month: string; currency: Currency; categories: FlowCategory[]; close: () => void; done: Done;
}) {
  return <Editor title={row ? 'Sửa ngân sách' : 'Thêm ngân sách'} onClose={close} onSave={async data => {
    await personalApi(workspace).saveBudget({ name: valueOf(data, 'name'), month: valueOf(data, 'month'), currency,
      categoryId: valueOf(data, 'category') || null, limitMinor: toMinor(valueOf(data, 'amount'), currency), archived: data.get('archived') === 'on' }, row?.id);
    await done('Đã lưu ngân sách.');
  }}><label>Tên ngân sách<Input name="name" defaultValue={row?.name} maxLength={100} required /></label>
    <label>Tháng bắt đầu kỳ<Input name="month" type="month" defaultValue={row?.month ?? month} required /></label>
    <CategorySelect categories={categories} kind="EXPENSE" initial={row?.categoryId} />
    <p className="muted">Để “Chưa phân loại” để tạo ngân sách tổng kỳ. Ngân sách danh mục được theo dõi riêng, không cộng trùng với tổng kỳ.</p>
    <Amount title="Hạn mức" name="amount" currency={currency} initial={row?.limitMinor} />
    {row && <label className="check-field"><input name="archived" type="checkbox" defaultChecked={row.archived} /> Lưu trữ ngân sách</label>}
  </Editor>;
}
function TemplateEditor({ workspace, row, wallets, categories, close, done }: {
  workspace: string; row?: QuickTemplate; wallets: Wallet[]; categories: FlowCategory[]; close: () => void; done: Done;
}) {
  const [walletId, setWalletId] = useState(row?.walletId ?? wallets[0]?.id ?? ''), [kind, setKind] = useState<'INCOME' | 'EXPENSE'>(row?.kind ?? 'EXPENSE');
  const currency = wallets.find(row => row.id === walletId)?.currency ?? 'VND';
  return <Editor title={row ? 'Sửa mẫu ghi nhanh' : 'Thêm mẫu ghi nhanh'} onClose={close} onSave={async data => {
    await personalApi(workspace).saveTemplate({ name: valueOf(data, 'name'), kind, walletId, categoryId: valueOf(data, 'category') || null,
      amountMinor: toMinor(valueOf(data, 'amount'), currency), archived: data.get('archived') === 'on',
      businessCostBps: kind === 'INCOME' ? toBasisPoints(valueOf(data, 'cost')) : null }, row?.id);
    await done('Đã lưu mẫu ghi nhanh.');
  }}><label>Tên mẫu<Input name="name" defaultValue={row?.name} required maxLength={100} /></label>
    <WalletSelect wallets={wallets} value={walletId} onChange={setWalletId} />
    <label>Loại<select className="input" value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="EXPENSE">Chi tiêu</option><option value="INCOME">Thu nhập</option></select></label>
    <CategorySelect categories={categories} kind={kind} initial={row?.categoryId} />
    <Amount title="Số tiền" name="amount" currency={currency} initial={row?.amountMinor} />
    {kind === 'INCOME' && <label>Tỷ lệ giá vốn / chi phí (%)<Input name="cost" type="number" min={0} max={100} step="0.01" defaultValue={row?.businessCostBps ? row.businessCostBps / 100 : ''} /><small>Ghi thu và giá vốn trong cùng một lần lưu.</small></label>}
    {row && <label className="check-field"><input name="archived" type="checkbox" defaultChecked={row.archived} /> Lưu trữ mẫu</label>}
  </Editor>;
}
function RoutineEditor({ workspace, row, wallets, categories, automaticAllowed, close, done }: {
  workspace: string; row?: Routine; wallets: Wallet[]; categories: FlowCategory[]; automaticAllowed: boolean; close: () => void; done: Done;
}) {
  const [walletId, setWalletId] = useState(row?.walletId ?? wallets[0]?.id ?? ''), [kind, setKind] = useState<Routine['kind']>(row?.kind ?? 'EXPENSE');
  const currency = wallets.find(row => row.id === walletId)?.currency ?? 'VND';
  return <Editor title={row ? 'Sửa lịch định kỳ' : 'Thêm lịch định kỳ'} onClose={close} onSave={async data => {
    await personalApi(workspace).saveRoutine({ name: valueOf(data, 'name'), kind, walletId, destinationWalletId: kind === 'TRANSFER' ? valueOf(data, 'destination') || null : null,
      categoryId: kind === 'TRANSFER' ? null : valueOf(data, 'category') || null, amountMinor: toMinor(valueOf(data, 'amount'), currency),
      frequency: valueOf(data, 'frequency') as Routine['frequency'], startsOn: row?.startsOn.slice(0, 10) ?? valueOf(data, 'starts'),
      autoExecute: data.get('auto') === 'on', active: row ? data.get('active') === 'on' : true }, row?.id);
    await done('Đã lưu lịch định kỳ.');
  }}><label>Tên lịch<Input name="name" defaultValue={row?.name} required maxLength={100} /></label>
    <label>Loại<select className="input" value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="EXPENSE">Chi tiêu</option><option value="INCOME">Thu nhập</option><option value="TRANSFER">Chuyển tiền</option></select></label>
    <WalletSelect wallets={wallets} value={walletId} onChange={setWalletId} />
    {kind === 'TRANSFER' ? <label>Ví nhận<select name="destination" className="input" defaultValue={row?.destinationWalletId ?? ''} required><option value="">Chọn ví</option>{wallets.filter(row => row.id !== walletId && row.currency === currency && !row.archivedAt).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      : <CategorySelect categories={categories} kind={kind} initial={row?.categoryId} />}
    <Amount title="Số tiền mỗi kỳ" name="amount" currency={currency} initial={row?.amountMinor} />
    <label>Tần suất<select name="frequency" className="input" defaultValue={row?.frequency ?? 'MONTHLY'}>{Object.entries(frequencyNames).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
    <label>Ngày gốc / kỳ đầu<Input name="starts" type="date" defaultValue={row?.startsOn.slice(0, 10) ?? today()} disabled={!!row} required={!row} /></label>
    <label className="check-field"><input name="auto" type="checkbox" defaultChecked={row?.autoExecute} disabled={!automaticAllowed} /> Tự động ghi khi đến hạn · Premium</label>
    <p className="muted">Tác vụ kiểm tra mỗi phút, tối đa 20 kỳ/lượt. Kỳ lỗi số dư được giữ lại để xử lý. Giao dịch thủ công chỉ ghi khi anh bấm xác nhận.</p>
    {row && <label className="check-field"><input name="active" type="checkbox" defaultChecked={row.active} /> Lịch đang hoạt động</label>}
  </Editor>;
}
function PreferencesEditor({ workspace, overview, wallets, close, done }: { workspace: string; overview: FlowOverview; wallets: Wallet[]; close: () => void; done: Done }) {
  return <Editor title="Chu kỳ tài chính và 6 hũ" onClose={close} onSave={async data => {
    await personalApi(workspace).preferences({ financialDay: Number(valueOf(data, 'financialDay')), defaultWalletId: valueOf(data, 'defaultWallet') || null,
      jars: Object.keys(jarNames).map(key => toBasisPoints(valueOf(data, key)) ?? 0) });
    await done('Đã lưu chu kỳ và tỷ lệ 6 hũ.');
  }}>
    <label>Ngày bắt đầu tháng tài chính<Input name="financialDay" type="number" min={1} max={28} defaultValue={overview.prefs.financialDay} required /></label>
    <label>Ví mặc định<select className="input" name="defaultWallet" defaultValue={overview.prefs.defaultWalletId ?? ''}><option value="">Chọn khi nhập</option>{wallets.filter(row => !row.archivedAt).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <p className="muted">Tổng tỷ lệ 6 hũ cần bằng 100%. Phân bổ là kế hoạch, không tự chuyển tiền giữa ví.</p>
    <div className="form-grid">{Object.entries(jarNames).map(([key, name], index) => <label key={key}>{name} (%)<Input name={key} type="number" min={0} max={100} step="0.01" defaultValue={overview.prefs.jars[index] / 100} required /></label>)}</div>
  </Editor>;
}
export function SmartEntry({ workspace, wallets, categories, onAction, defaultWalletId }: { workspace: string; wallets: Wallet[]; categories: FlowCategory[]; defaultWalletId?: string | null; onAction: (action: FlowAction) => Promise<void> }) {
  const [text, setText] = useState(''), [draft, setDraft] = useState<CommandDraft>(), [error, setError] = useState(''), [pending, setPending] = useState(false);
  const [walletId, setWalletId] = useState(defaultWalletId ?? wallets.find(row => !row.archivedAt)?.id ?? '');
  const requestId = useRequestId();
  useEffect(() => {
    const candidates = wallets.filter(row => !row.archivedAt && row.currency === 'VND' && (draft?.intent !== 'INSTALLMENT' || row.kind === 'CREDIT'));
    if (!candidates.some(row => row.id === walletId)) setWalletId(candidates.find(row => row.id === defaultWalletId)?.id ?? candidates[0]?.id ?? '');
  }, [wallets, walletId, draft?.intent, defaultWalletId]);
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ workspace: string; text: string }>).detail;
      if (detail.workspace !== workspace) return;
      setText(detail.text); setError('');
      void personalApi(workspace).preview(detail.text).then(value => { setDraft(value); if (value.walletId) setWalletId(value.walletId); }).catch(failure => setError(financeError(failure)));
    };
    window.addEventListener('tichsan:command-review', listener);
    return () => window.removeEventListener('tichsan:command-review', listener);
  }, [workspace]);
  async function preview() {
    setPending(true); setError('');
    try { const value = await personalApi(workspace).preview(text); setDraft(value); if (value.walletId) setWalletId(value.walletId); } catch (failure) { setError(financeError(failure)); } finally { setPending(false); }
  }
  return <section className="panel finance-section field-stack" aria-label="Nhập lệnh thông minh"><div className="form-intro"><h2>Nhập nhanh bằng câu lệnh hoặc SMS</h2>
    <p className="muted">Thử “ăn trưa 45k”, “lương về 25tr”, “ăn lẩu 1200k chia 4 người”, “số dư còn 350k”, “mua 2 chỉ vàng SJC 17tr”. Luôn xem lại trước khi ghi.</p></div>
    <label>Nội dung<textarea className="input" value={text} maxLength={2000} disabled={pending} onChange={event => { setText(event.target.value); setDraft(undefined); }} /></label>
    <Button type="button" disabled={pending || text.trim().length < 3} onClick={() => void preview()}>Phân tích để xem trước</Button>
    {error && <p className="message error" role="alert">{error}</p>}
    {draft && <form className="form personal-preview" onSubmit={async event => {
      event.preventDefault(); setPending(true); setError('');
      try {
        const data = new FormData(event.currentTarget), payload = { text, walletId, categoryId: valueOf(data, 'category') || null,
          repaymentWalletId: valueOf(data, 'repayment') || undefined, occurredOn: today() };
        const result = await personalApi(workspace).command({ ...payload, requestId: requestId(payload) });
        await onAction(result); setText(''); setDraft(undefined);
      } catch (failure) { setError(financeError(failure)); } finally { setPending(false); }
    }}>
      <strong>{intentNames[draft.intent]} · Tổng tiền {money(draft.amountMinor, 'VND')}</strong>
      {draft.people && <p>Chia {draft.people} người; phần ứng hộ được theo dõi thành khoản phải thu.</p>}
      {draft.months && <p>Ghi nhận toàn bộ khoản mua vào thẻ và lập {draft.months} kỳ trả gốc. Chưa tính lãi/phí; xem công cụ tính khoản vay để mô phỏng.</p>}
      {draft.ticker && <p>{draft.quantity} · {draft.ticker}. Giá thị trường cần được cập nhật tại danh mục; hệ thống không lấy giá mẫu làm giá thị trường.</p>}
      <WalletSelect wallets={wallets.filter(row => row.currency === 'VND' && !row.archivedAt && (draft.intent !== 'INSTALLMENT' || row.kind === 'CREDIT'))} value={walletId} onChange={setWalletId} />
      {['INCOME', 'EXPENSE', 'SPLIT', 'INSTALLMENT', 'BUSINESS'].includes(draft.intent) && <CategorySelect categories={categories} kind={draft.intent === 'INCOME' || draft.intent === 'BUSINESS' ? 'INCOME' : 'EXPENSE'} initial={draft.categoryId} />}
      {draft.intent === 'INSTALLMENT' && <label>Ví trả góp<select name="repayment" className="input" required><option value="">Chọn ví trả góp</option>{wallets.filter(row => row.kind !== 'CREDIT' && row.currency === 'VND' && !row.archivedAt).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
      <Button className="button-green" disabled={pending}>Xác nhận ghi nhận</Button>
    </form>}
  </section>;
}
export function PersonalInsights({ workspace }: { workspace: string }) {
  const query = useQuery({ queryKey: ['finance', workspace, 'personal', 'overview', 'VND'], queryFn: () => personalApi(workspace).overview('VND') });
  if (!query.data) return null;
  const row = query.data;
  return <section className="panel finance-section"><div className="section-line"><h2>Dòng tiền và an toàn chi tiêu · VND</h2><Link className="inline-link" href="/cashflow">Xem chi tiết</Link></div>
    <div className="summary-grid"><article><span>Được tiêu dự kiến</span><strong>{money(row.trueBalanceMinor, 'VND')}</strong></article>
      <article><span>An toàn mỗi ngày</span><strong>{money(row.dailySafeMinor, 'VND')}</strong></article>
      <article><span>Chuỗi ghi chép</span><strong>{row.streak} ngày</strong></article></div>
    {row.alerts.filter(row => !row.read).slice(0, 3).map(row => <p key={row.id} className="message">{row.text}</p>)}
  </section>;
}
export function PersonalWorkspace({ workspace, section = 'cashflow' }: { workspace: string; section?: 'cashflow' | 'budgets' | 'categories' | 'recurring' | 'quick-entry' | 'jars' }) {
  useFinanceTools(workspace, section === 'cashflow' || section === 'quick-entry');
  const api = personalApi(workspace), client = useQueryClient();
  const [currency, setCurrency] = useState<Currency>('VND'), [month, setMonth] = useState('');
  const overview = useQuery({ queryKey: ['finance', workspace, 'personal', 'overview', currency, month], queryFn: () => api.overview(currency, month || undefined) });
  const categories = useQuery({ queryKey: ['finance', workspace, 'categories'], queryFn: api.categories });
  const wallets = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: financeApi(workspace).wallets });
  const templates = useQuery({ queryKey: ['finance', workspace, 'templates'], queryFn: api.templates });
  const routines = useQuery({ queryKey: ['finance', workspace, 'routines'], queryFn: api.routines });
  const assets = useQuery({ queryKey: ['finance', workspace, 'assets'], queryFn: financeApi(workspace).assets });
  const billing = useBillingAccess();
  const [editor, setEditor] = useState<ReactNode>(), [notice, setNotice] = useState(''), [error, setError] = useState(''), [lastAction, setLastAction] = useState<FlowAction>(), [pending, setPending] = useState(false);
  const retryIntent = useRef<{ key: string; id: string } | null>(null);
  async function done(message: string) { await client.invalidateQueries({ queryKey: ['finance', workspace] }); await client.invalidateQueries({ queryKey: ['billing', 'access'] }); setNotice(message); setError(''); }
  async function perform(callback: () => Promise<unknown>, message = 'Đã lưu.') {
    setPending(true); setError('');
    try { await callback(); await done(message); } catch (failure) { setError(financeError(failure)); } finally { setPending(false); }
  }
  async function onAction(action: FlowAction) { setLastAction(action); await done('Đã ghi nhận và cập nhật số dư.'); }
  const close = () => setEditor(undefined), rows = categories.data ?? [], accounts = wallets.data?.filter(row => !row.archivedAt) ?? [];
  const title = { cashflow: 'Dòng tiền thông minh', budgets: 'Ngân sách', categories: 'Danh mục thu chi', recurring: 'Giao dịch định kỳ', 'quick-entry': 'Ghi nhanh', jars: 'Phương pháp 6 hũ' }[section];
  return <>
    <FinanceTitle title={title} note="Dữ liệu dùng chung với ví, giao dịch, dashboard và API mobile.">
      {overview.data && <Button type="button" onClick={() => setEditor(<PreferencesEditor workspace={workspace} overview={overview.data!} wallets={accounts} close={close} done={done} />)}>Chu kỳ và 6 hũ</Button>}
    </FinanceTitle>
    <nav className="finance-actions personal-nav" aria-label="Quản lý dòng tiền">{(['cashflow', 'budgets', 'categories', 'recurring', 'quick-entry', 'jars'] as const).map(key => <Link key={key} href={'/' + key} aria-current={section === key ? 'page' : undefined} className="button button-secondary">{{ cashflow: 'Tổng hợp', budgets: 'Ngân sách', categories: 'Danh mục', recurring: 'Định kỳ', 'quick-entry': 'Ghi nhanh', jars: '6 hũ' }[key]}</Link>)}</nav>
    <div className="dashboard-controls"><label>Tiền tệ<select className="input" value={currency} onChange={event => setCurrency(event.target.value as Currency)}>{['VND', 'USD', 'EUR', 'JPY'].map(code => <option key={code}>{code}</option>)}</select></label>
      <label>Tháng bắt đầu kỳ<Input type="month" value={month || overview.data?.month || today().slice(0, 7)} onChange={event => setMonth(event.target.value)} /></label></div>
    {notice && <p className="message good" role="status">{notice}{lastAction?.canUndo && !lastAction.undone && <button type="button" className="inline-link" disabled={pending} onClick={() => void perform(async () => { await api.undo(lastAction.actionId); setLastAction(undefined); }, 'Đã hoàn tác.')}> Hoàn tác</button>}</p>}
    {error && <p className="message error" role="alert">{error}</p>}
    <QueryStatus query={overview}>{overview.data && (() => { const row = overview.data; return <>
      {(section === 'cashflow' || section === 'quick-entry') && <>
        <div className="summary-grid"><article className="summary-primary"><span>Thực được tiêu dự kiến</span><strong>{money(row.trueBalanceMinor, currency)}</strong><p>Thanh khoản trừ nghĩa vụ trong kỳ</p></article>
          <article className="panel summary-item"><span>An toàn mỗi ngày</span><strong>{money(row.dailySafeMinor, currency)}</strong><small>{row.burnRateDays === null ? 'Chưa có đủ chi tiêu 7 ngày' : 'Ước tính còn ' + row.burnRateDays + ' ngày theo tốc độ 7 ngày'}</small></article>
          <article className="panel summary-item"><span>Tự do tài chính từ thu nhập thụ động</span><strong>{row.freedomBps === null ? 'Chưa có chi thiết yếu' : (row.freedomBps / 100).toFixed(1) + '%'}</strong><small>{row.runwayMonths === null ? 'Đánh dấu danh mục thiết yếu để tính runway' : row.runwayMonths.toFixed(1) + ' tháng thanh khoản / chi thiết yếu'}</small></article></div>
        <p className="muted">Kỳ {row.from} → {row.to}. Nghĩa vụ và số được tiêu là ước tính bảo thủ, gồm dư nợ thẻ hiện tại; cần đối chiếu sao kê và các khoản chưa ghi.</p>
        <div className="finance-actions"><span>Chuỗi ghi chép: {row.streak} ngày</span><Button type="button" disabled={pending || row.checkedInToday} onClick={() => void perform(api.checkin, 'Đã ghi nhận hôm nay không chi tiêu.')}>Hôm nay không tiêu gì</Button><Link href="/calculators" className="inline-link">Mô phỏng khoản vay / trả góp</Link></div>
        <SmartEntry workspace={workspace} wallets={accounts} categories={rows} defaultWalletId={row.prefs.defaultWalletId} onAction={onAction} />
      </>}
      {(section === 'cashflow' || section === 'quick-entry') && <section className="panel finance-section"><div className="section-line"><h2>Mẫu ghi một chạm</h2><Button type="button" onClick={() => setEditor(<TemplateEditor workspace={workspace} wallets={accounts} categories={rows} close={close} done={done} />)} disabled={!accounts.length}>Thêm mẫu ghi nhanh</Button></div>
        <QueryStatus query={templates}>{!templates.data?.length ? <p>Chưa có mẫu. Tạo mẫu cho cà phê, gửi xe hoặc gói thu và giá vốn.</p> : <div className="personal-templates">{templates.data.filter(row => !row.archived).map(template => <article key={template.id} className="personal-template"><Button type="button" disabled={pending} onClick={() => void perform(async () => {
          if (retryIntent.current?.key !== template.id) retryIntent.current = { key: template.id, id: crypto.randomUUID() };
          const result = await api.runTemplate(template.id, { requestId: retryIntent.current.id, occurredOn: today() }); retryIntent.current = null; await onAction(result);
        }, 'Đã ghi mẫu nhanh.')}><span>{template.name}</span> {money(template.amountMinor, template.currency)}</Button><button type="button" className="inline-link" onClick={() => setEditor(<TemplateEditor workspace={workspace} row={template} wallets={accounts} categories={rows} close={close} done={done} />)}>Sửa mẫu</button></article>)}</div>}</QueryStatus>
      </section>}
      {section === 'categories' && <section className="panel finance-section"><div className="section-line"><h2>Danh mục thu / chi</h2><Button type="button" onClick={() => setEditor(<CategoryEditor workspace={workspace} close={close} done={done} />)}>Thêm danh mục</Button></div>
        <QueryStatus query={categories}><div className="planning-table-scroll"><table className="planning-table"><thead><tr><th>Danh mục</th><th>Loại</th><th>Phân loại</th><th>Hũ</th><th>Thao tác</th></tr></thead><tbody>{rows.map(category => <tr key={category.id}><th scope="row">{category.name}{category.archived && <small>Đã ẩn</small>}</th><td>{category.kind === 'INCOME' ? 'Thu' : 'Chi'}</td><td>{category.kind === 'INCOME' ? { ACTIVE: 'Chủ động', PASSIVE: 'Thụ động', BUSINESS: 'Kinh doanh' }[category.incomeKind] : category.essential ? 'Thiết yếu' : 'Linh hoạt'}</td><td>{jarNames[category.jar]}</td><td><button type="button" className="inline-link" onClick={() => setEditor(<CategoryEditor workspace={workspace} row={category} close={close} done={done} />)}>Sửa danh mục</button></td></tr>)}</tbody></table></div></QueryStatus></section>}
      {(section === 'budgets' || section === 'cashflow') && <section className="panel finance-section"><div className="section-line"><h2>Ngân sách theo kỳ</h2><Button type="button" onClick={() => setEditor(<BudgetEditor workspace={workspace} month={row.month} currency={currency} categories={rows} close={close} done={done} />)}>Thêm ngân sách</Button></div>
        {!row.budgets.length ? <p>Chưa có ngân sách trong kỳ.</p> : <div className="planning-table-scroll"><table className="planning-table"><thead><tr><th>Ngân sách</th><th>Đã dùng / hạn mức</th><th>Còn lại</th><th>Thao tác</th></tr></thead><tbody>{row.budgets.map(budget => <tr key={budget.id}><th scope="row">{budget.name}</th><td>{money(budget.spentMinor, currency)} / {money(budget.limitMinor, currency)}<progress max={10000} value={Math.min(10000, budget.usedBps)} aria-label={'Mức dùng ' + budget.name} /></td><td>{money(budget.remainingMinor, currency)}</td><td><button type="button" className="inline-link" onClick={() => setEditor(<BudgetEditor workspace={workspace} row={budget} month={row.month} currency={currency} categories={rows} close={close} done={done} />)}>Sửa ngân sách</button></td></tr>)}</tbody></table></div>}
        {row.suggestions.map(suggestion => <p key={suggestion.destinationId}>Gợi ý bù {money(suggestion.amountMinor, currency)} từ {row.budgets.find(row => row.id === suggestion.sourceId)?.name} sang {row.budgets.find(row => row.id === suggestion.destinationId)?.name}. <button className="inline-link" type="button" disabled={pending} onClick={() => setEditor(<Editor title="Cân đối ngân sách" onClose={close} onSave={async () => { await api.rebalance({ ...suggestion, requestId: crypto.randomUUID() }); await done('Đã cân đối ngân sách, tổng hạn mức giữ nguyên.'); }}><p>Xác nhận chuyển hạn mức {money(suggestion.amountMinor, currency)} theo gợi ý?</p></Editor>)}>Cân đối</button></p>)}
      </section>}
      {section === 'recurring' && <section className="panel finance-section"><div className="section-line"><h2>Lịch thu chi và trả góp</h2><Button type="button" disabled={!accounts.length} onClick={() => setEditor(<RoutineEditor workspace={workspace} wallets={accounts} categories={rows} automaticAllowed={!!billing.data?.entitlement.features.some(row => row.feature === 'AUTO_RECURRING' && row.enabled)} close={close} done={done} />)}>Thêm lịch định kỳ</Button></div>
        <QueryStatus query={routines}>{routines.data?.length ? <div className="planning-table-scroll"><table className="planning-table"><thead><tr><th>Lịch</th><th>Số tiền</th><th>Kỳ tiếp theo</th><th>Thao tác</th></tr></thead><tbody>{routines.data.map(routine => <tr key={routine.id}><th scope="row">{routine.name}<small>{frequencyNames[routine.frequency]} · {routine.autoExecute ? 'Tự động' : 'Thủ công'} · {routine.active ? 'Hoạt động' : 'Tạm dừng'}{routine.lastError && ' · ' + routine.lastError}</small></th><td>{money(routine.amountMinor, routine.currency)}{routine.remainingRuns !== null && <small>Còn {routine.remainingRuns} kỳ, kỳ cuối {money(routine.finalAmountMinor ?? routine.amountMinor, routine.currency)}</small>}</td><td>{routine.nextOn.slice(0, 10)}</td><td><button className="inline-link" type="button" onClick={() => setEditor(<RoutineEditor workspace={workspace} row={routine} wallets={accounts} categories={rows} automaticAllowed={!!billing.data?.entitlement.features.some(row => row.feature === 'AUTO_RECURRING' && row.enabled)} close={close} done={done} />)}>Sửa lịch</button>{routine.active && routine.nextOn.slice(0, 10) <= today() && <button className="inline-link" type="button" disabled={pending} onClick={() => setEditor(<Editor title="Ghi nhận kỳ đến hạn" onClose={close} onSave={async () => { await api.runRoutine(routine.id, { requestId: crypto.randomUUID(), occurredOn: routine.nextOn.slice(0, 10) }); await done('Đã ghi nhận một kỳ, cập nhật số dư và ngày tiếp theo.'); }}><p>{routine.name} · {money(routine.remainingRuns === 1 ? routine.finalAmountMinor ?? routine.amountMinor : routine.amountMinor, routine.currency)} · {routine.nextOn.slice(0, 10)}</p></Editor>)}>Ghi nhận kỳ này</button>}</td></tr>)}</tbody></table></div> : <p>Chưa có lịch định kỳ.</p>}</QueryStatus></section>}
      {(section === 'jars' || section === 'cashflow') && <section className="panel finance-section"><h2>Phân bổ thu nhập theo 6 hũ</h2><div className="personal-jars">{row.jars.map(jar => <article key={jar.jar} className="panel"><span>{jarNames[jar.jar]} · {jar.weightBps / 100}%</span><strong>{money(jar.allocatedMinor, currency)}</strong><small>Chi đã phân loại: {money(jar.spentMinor, currency)}</small></article>)}</div></section>}
      {section === 'cashflow' && <section className="panel finance-section"><div className="section-line"><h2>Cảnh báo và nhắc việc</h2><Button type="button" disabled={pending || !row.alerts.some(row => !row.read)} onClick={() => void perform(() => api.readAlerts([...new Set([...row.prefs.readAlerts, ...row.alerts.map(row => row.id)])].slice(-100)), 'Đã đánh dấu cảnh báo.')}>Đánh dấu đã đọc</Button></div>
        {row.alerts.length ? row.alerts.map(alert => <p key={alert.id} className={'message ' + (alert.level === 'CRITICAL' ? 'error' : '')}>{alert.read ? 'Đã đọc · ' : ''}{alert.text}</p>) : <p>Chưa có cảnh báo từ dữ liệu hiện tại.</p>}</section>}
    </>; })()}</QueryStatus>
    {section === 'cashflow' && <Receivables workspace={workspace} assets={assets.data ?? []} wallets={accounts} done={done} setEditor={setEditor} close={close} />}
    {editor}
  </>;
}
function Receivables({ workspace, assets, wallets, done, setEditor, close }: { workspace: string; assets: Asset[]; wallets: Wallet[]; done: Done; setEditor: (node: ReactNode) => void; close: () => void }) {
  const rows = assets.filter(asset => asset.kind === 'RECEIVABLE' && !asset.archivedAt && asset.latest && BigInt(asset.latest.valueMinor) > 0n);
  return !rows.length ? null : <section className="panel finance-section"><h2>Khoản ứng hộ / phải thu</h2>{rows.map(asset => <div className="section-line" key={asset.id}><span>{asset.name} · {money(asset.latest!.valueMinor, asset.currency)}</span>
    <Button type="button" onClick={() => setEditor(<ReceivableCollectionEditor workspace={workspace} wallets={wallets}
      receivable={{ id: asset.id, name: asset.name, currency: asset.currency, remainingMinor: asset.latest!.valueMinor }} close={close} done={done} />)}>Ghi nhận thu hồi</Button></div>)}</section>;
}
export function PersonalPage({ section }: { section?: Parameters<typeof PersonalWorkspace>[0]['section'] }) {
  return <FinanceScreen>{workspace => <PersonalWorkspace workspace={workspace} section={section} />}</FinanceScreen>;
}

export function PersonalHeader() {
  const spaces = useQuery({ queryKey: ['workspaces'], queryFn: accountApi.workspaces });
  const id = spaces.data?.find(row => row.kind === 'PERSONAL' && row.role === 'OWNER')?.id;
  const overview = useQuery({ queryKey: ['finance', id, 'personal', 'overview', 'VND'], queryFn: () => personalApi(id!).overview(), enabled: !!id, staleTime: 30000 });
  if (!overview.data) return null;
  return <Link className="inline-link" href="/cashflow">Chuỗi {overview.data.streak} ngày · {overview.data.alerts.filter(row => !row.read).length} nhắc việc</Link>;
}
export function WalletReconcile({ workspace, wallet, close, done }: { workspace: string; wallet: Wallet; close: () => void; done: Done }) {
  const requestId = useRequestId();
  return <Editor title={'Đối soát · ' + wallet.name} onClose={close} onSave={async data => {
    const amount = toMinor(valueOf(data, 'actual'), wallet.currency);
    const payload = { walletId: wallet.id, actualMinor: wallet.kind === 'CREDIT' && amount !== '0' ? '-' + amount : amount, occurredOn: today(), reason: valueOf(data, 'reason') };
    await personalApi(workspace).reconcile({ ...payload, requestId: requestId(payload) });
    await done('Đã đối soát số dư bằng bút toán điều chỉnh, thu chi tiêu dùng giữ nguyên.');
  }}>
    <p>Số đang ghi nhận: {money(wallet.balanceMinor, wallet.currency)}</p>
    <Amount title={wallet.kind === 'CREDIT' ? 'Dư nợ thực tế' : 'Số dư thực tế'} name="actual" currency={wallet.currency} initial={(BigInt(wallet.balanceMinor) < 0n ? -BigInt(wallet.balanceMinor) : BigInt(wallet.balanceMinor)).toString()} />
    <label>Lý do đối soát<Input name="reason" minLength={4} maxLength={180} required /></label>
  </Editor>;
}
