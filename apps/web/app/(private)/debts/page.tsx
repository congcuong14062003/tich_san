'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Landmark, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { financeApi } from '@tichsan/api-client';
import type { Currency, Debt, DebtKind, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Lending } from '../lending';
import { Amount, CurrencyField, Editor, FinanceScreen, FinanceTitle, Options, QueryStatus, dateLabel, debtKinds, money, toBasisPoints, toMinor, today, useFinanceChanges, useRequestId, valueOf } from '../finance-ui';

function DebtEditor({ workspace, debt, close, done }: { workspace: string; debt?: Debt; close: () => void; done: (message: string) => Promise<void> }) {
  const api = financeApi(workspace);
  const [currency, setCurrency] = useState<Currency>(debt?.currency ?? 'VND');
  return <Editor title={debt ? 'Sửa khoản nợ' : 'Thêm khoản nợ'} onClose={close} onSave={async data => {
    const details = {
      name: valueOf(data, 'name'), kind: valueOf(data, 'kind') as DebtKind,
      annualRateBps: toBasisPoints(valueOf(data, 'rate')), dueOn: valueOf(data, 'dueOn') || null,
    };
    if (debt) await api.updateDebt(debt.id, { ...details, archived: data.get('archived') === 'on' });
    else await api.createDebt({ ...details, currency, principalMinor: toMinor(valueOf(data, 'principal'), currency) });
    await done(debt ? 'Đã cập nhật khoản nợ.' : 'Đã ghi nhận khoản nợ.');
  }}>
    <label>Tên khoản nợ<Input name="name" defaultValue={debt?.name} maxLength={100} required /></label>
    <label>Loại khoản nợ<select name="kind" className="input" defaultValue={debt?.kind ?? 'BANK'}><Options labels={debtKinds} /></select></label>
    {debt ? <label className="check-field"><input type="checkbox" name="archived" defaultChecked={!!debt.archivedAt} /> Lưu trữ khoản nợ</label> : <>
      <CurrencyField onChange={setCurrency} /><Amount title="Dư nợ gốc ban đầu" name="principal" currency={currency} />
    </>}
    <div className="form-grid">
      <label>Lãi suất năm (%)<Input name="rate" inputMode="decimal" maxLength={8} defaultValue={debt?.annualRateBps != null ? String(debt.annualRateBps / 100) : undefined} /></label>
      <label>Ngày đến hạn<Input name="dueOn" type="date" defaultValue={debt?.dueOn?.slice(0, 10)} /></label>
    </div>
  </Editor>;
}

function PaymentEditor({ workspace, debt, wallets, close, done }: {
  workspace: string; debt: Debt; wallets: Wallet[]; close: () => void; done: (message: string) => Promise<void>;
}) {
  const requestId = useRequestId();
  const compatible = wallets.filter(wallet => !wallet.archivedAt && wallet.currency === debt.currency);
  return <Editor title={'Ghi khoản trả · ' + debt.name} onClose={close} confirm="Ghi thanh toán" onSave={async data => {
    const payment = {
      walletId: valueOf(data, 'wallet'), principalMinor: toMinor(valueOf(data, 'principal'), debt.currency),
      interestMinor: toMinor(valueOf(data, 'interest'), debt.currency), occurredOn: valueOf(data, 'date'), note: valueOf(data, 'note') || undefined,
    };
    await financeApi(workspace).pay(debt.id, { ...payment, requestId: requestId(payment) });
    await done('Đã ghi thanh toán và cập nhật số dư ví.');
  }}>
    <label>Ví thanh toán<select name="wallet" className="input" required><option value="">Chọn ví cùng tiền tệ</option>
      {compatible.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
    </select>{!compatible.length && <small>Hãy tạo ví hoạt động cùng tiền tệ để ghi thanh toán.</small>}</label>
    <p className="muted">Dư nợ gốc còn lại {money(debt.remainingMinor, debt.currency)}.</p>
    <div className="form-grid"><Amount name="principal" title="Tiền gốc" currency={debt.currency} initial="0" />
      <Amount name="interest" title="Tiền lãi" currency={debt.currency} initial="0" /></div>
    <label>Ngày thanh toán<Input name="date" type="date" defaultValue={today()} max={today()} required /></label>
    <label>Ghi chú<Input name="note" maxLength={500} /></label>
  </Editor>;
}

function Debts({ workspace }: { workspace: string }) {
  const api = financeApi(workspace);
  const query = useQuery({ queryKey: ['finance', workspace, 'debts'], queryFn: api.debts });
  const wallets = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: api.wallets });
  const [editing, setEditing] = useState<Debt | 'new' | null>(null);
  const [paying, setPaying] = useState<Debt | null>(null);
  const { notice, done } = useFinanceChanges(workspace);
  return <>
    <FinanceTitle title="Vay và cho vay" note="Theo dõi các khoản đang nợ, tiền cho vay và lịch sử trả / thu hồi.">
      <Button type="button" className="button-green" onClick={() => setEditing('new')}><Plus size={17} aria-hidden /> Thêm khoản nợ</Button>
    </FinanceTitle>
    <p className="muted finance-notice">Dư nợ thẻ tín dụng được theo dõi trong <Link href="/wallets" className="inline-link">Ví và tài khoản</Link>.</p>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={wallets}><Lending workspace={workspace} wallets={wallets.data ?? []} /></QueryStatus>
    <h2>Các khoản đang nợ</h2>
    <QueryStatus query={query}>
      {query.data?.length === 0 && <p className="panel finance-empty">Chưa có khoản nợ nào được ghi nhận.</p>}
      <div className="finance-cards">{query.data?.map(debt => <article className="panel finance-card" key={debt.id}>
        <div className="finance-card-head"><span className="feature-icon"><Landmark size={20} aria-hidden /></span><div><h2>{debt.name}</h2><p className="muted">{debtKinds[debt.kind]}{debt.archivedAt ? ' · Đã lưu trữ' : ''}</p></div></div>
        <div><p className="muted">Dư nợ gốc</p><p className="finance-value">{money(debt.remainingMinor, debt.currency)}</p>
          <p className="muted">Đã trả gốc {money((BigInt(debt.principalMinor) - BigInt(debt.remainingMinor)).toString(), debt.currency)}</p>
          {debt.dueOn && <p className={debt.dueOn.slice(0, 10) < today() && debt.remainingMinor !== '0' ? 'finance-warning' : 'muted'}>Đến hạn {dateLabel(debt.dueOn)}</p>}
          {debt.annualRateBps != null && <p className="muted">Lãi suất {(debt.annualRateBps / 100).toLocaleString('vi-VN')}%/năm</p>}
        </div>
        <div className="finance-actions">
          {!debt.archivedAt && <Button className="button-secondary" type="button" onClick={() => setPaying(debt)}>Ghi khoản trả</Button>}
          <Button className="button-secondary" type="button" onClick={() => setEditing(debt)}>Sửa khoản nợ</Button>
          <Link href={'/transactions?debt=' + debt.id} className="inline-link">Lịch sử <ArrowUpRight size={15} aria-hidden /></Link>
        </div>
      </article>)}</div>
    </QueryStatus>
    {editing && <DebtEditor workspace={workspace} debt={editing === 'new' ? undefined : editing} close={() => setEditing(null)} done={done} />}
    {paying && <QueryStatus query={wallets}><PaymentEditor workspace={workspace} debt={paying} wallets={wallets.data ?? []} close={() => setPaying(null)} done={done} /></QueryStatus>}
  </>;
}

export default function DebtsPage() { return <FinanceScreen>{workspace => <Debts workspace={workspace} />}</FinanceScreen>; }
