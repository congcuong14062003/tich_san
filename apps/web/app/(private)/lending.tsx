'use client';

import { useQuery } from '@tanstack/react-query';
import { personalApi } from '@tichsan/api-client';
import type { Currency, Loan, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { useState } from 'react';
import { Amount, Editor, QueryStatus, dateLabel, money, toMinor, today, useFinanceChanges, useRequestId, valueOf } from './finance-ui';

type Done = (message: string) => Promise<void>;
type Receivable = { id: string; name: string; currency: Currency; remainingMinor: string };

function LendingEditor({ workspace, wallets, close, done }: { workspace: string; wallets: Wallet[]; close: () => void; done: Done }) {
  const eligible = wallets.filter(wallet => !wallet.archivedAt && wallet.kind !== 'CREDIT');
  const [walletId, setWalletId] = useState(eligible[0]?.id ?? '');
  const wallet = eligible.find(row => row.id === walletId);
  const currency = wallet?.currency ?? 'VND';
  const requestId = useRequestId();
  return <Editor title="Cho vay tiền" confirm="Xác nhận cho vay" onClose={close} onSave={async data => {
    const input = { name: valueOf(data, 'name'), walletId, amountMinor: toMinor(valueOf(data, 'amount'), currency),
      occurredOn: valueOf(data, 'date'), dueOn: valueOf(data, 'due') || undefined, note: valueOf(data, 'note') || undefined };
    await personalApi(workspace).lend({ ...input, requestId: requestId(input) });
    await done('Đã trừ tiền ví và tạo khoản phải thu.');
  }}>
    <label>Người vay / tên khoản cho vay<Input name="name" maxLength={100} required /></label>
    <label>Ví xuất tiền<select className="input" value={walletId} onChange={event => setWalletId(event.target.value)} required>
      <option value="">Chọn ví xuất tiền</option>{eligible.map(row => <option key={row.id} value={row.id}>{row.name} · {money(row.balanceMinor, row.currency)}</option>)}
    </select></label>
    {!eligible.length && <p className="muted">Tạo ví đang hoạt động trước khi cho vay.</p>}
    <Amount key={currency} title="Số tiền cho vay" name="amount" currency={currency} />
    <div className="form-grid"><label>Ngày cho vay<Input type="date" name="date" defaultValue={today()} max={today()} required /></label>
      <label>Ngày hẹn trả<Input type="date" name="due" /></label></div>
    <label>Ghi chú<Input name="note" maxLength={500} /></label>
    <p className="muted">Tiền được trừ khỏi ví và chuyển thành khoản phải thu cùng giá trị. Cho vay không tính là chi tiêu.</p>
  </Editor>;
}

export function ReceivableCollectionEditor({ workspace, receivable, wallets, close, done }: {
  workspace: string; receivable: Receivable; wallets: Wallet[]; close: () => void; done: Done;
}) {
  const requestId = useRequestId();
  const eligible = wallets.filter(wallet => !wallet.archivedAt && wallet.kind !== 'CREDIT' && wallet.currency === receivable.currency);
  return <Editor title={'Thu hồi gốc/lãi · ' + receivable.name} confirm="Xác nhận thu hồi" onClose={close} onSave={async data => {
    const input = { walletId: valueOf(data, 'wallet'), amountMinor: toMinor(valueOf(data, 'principal'), receivable.currency),
      interestMinor: toMinor(valueOf(data, 'interest'), receivable.currency), occurredOn: valueOf(data, 'date'), note: valueOf(data, 'note') || undefined };
    await personalApi(workspace).collect(receivable.id, { ...input, requestId: requestId(input) });
    await done('Đã nhận tiền về ví, giảm gốc phải thu và ghi nhận tiền lãi.');
  }}>
    <p className="muted">Gốc còn phải thu: {money(receivable.remainingMinor, receivable.currency)}.</p>
    <label>Ví nhận tiền<select className="input" name="wallet" required><option value="">Chọn ví nhận tiền</option>
      {eligible.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
    </select></label>
    {!eligible.length && <p className="muted">Cần ví đang hoạt động cùng tiền tệ để thu hồi.</p>}
    <div className="form-grid"><Amount title="Tiền gốc thu hồi" name="principal" currency={receivable.currency} initial={receivable.remainingMinor} />
      <Amount title="Tiền lãi thực nhận" name="interest" currency={receivable.currency} initial="0" /></div>
    <label>Ngày nhận tiền<Input type="date" name="date" defaultValue={today()} max={today()} required /></label>
    <label>Ghi chú<Input name="note" maxLength={500} /></label>
    <p className="muted">Chỉ tiền lãi tính vào thu nhập. Nhập gốc bằng 0 nếu chỉ nhận lãi; lãi được ghi theo số thực nhận.</p>
  </Editor>;
}

export function Lending({ workspace, wallets }: { workspace: string; wallets: Wallet[] }) {
  const query = useQuery({ queryKey: ['finance', workspace, 'loans'], queryFn: personalApi(workspace).loans });
  const [creating, setCreating] = useState(false);
  const [collecting, setCollecting] = useState<Loan | null>(null);
  const { notice, done } = useFinanceChanges(workspace);
  return <section className="finance-section" aria-label="Cho vay và khoản phải thu">
    <div className="finance-title" data-guide-target><div><h2>Cho vay / khoản phải thu</h2><p className="muted">Theo dõi tiền đã cho vay, gốc còn lại và các lần thu hồi.</p></div>
      <Button type="button" className="button-green" onClick={() => setCreating(true)}>Cho vay tiền</Button></div>
    {notice && <p className="message good" role="status">{notice}</p>}
    <QueryStatus query={query}>
      {!query.data?.length && <p className="panel finance-empty">Chưa có khoản cho vay. Chọn ví xuất tiền để ghi nhận khoản đầu tiên.</p>}
      <div className="finance-cards">{query.data?.map(loan => <article className="panel finance-card" key={loan.id}>
        <h3>{loan.name}</h3><div><p className="muted">Gốc còn phải thu</p><p className="finance-value">{money(loan.remainingMinor, loan.currency)}</p>
          <p className="muted">Đã cho vay {money(loan.principalMinor, loan.currency)} · {dateLabel(loan.startedOn)}</p>
          <p className="muted">Đã thu gốc {money((BigInt(loan.principalMinor) - BigInt(loan.remainingMinor)).toString(), loan.currency)}</p>
          {loan.remainingMinor === '0' && <p>Đã thu đủ gốc</p>}
          {loan.dueOn && <p className={loan.dueOn.slice(0, 10) < today() && loan.remainingMinor !== '0' ? 'finance-warning' : 'muted'}>Hẹn trả {dateLabel(loan.dueOn)}</p>}</div>
        <Button type="button" className="button-secondary" onClick={() => setCollecting(loan)}>Thu hồi gốc/lãi</Button>
        <details><summary>Lịch sử cho vay và thu hồi</summary><p className="muted">Tối đa 100 lần ghi nhận gần nhất.</p>
          <ul className="valuation-history">{loan.transactions.map(row => <li key={row.id}><div><strong>{row.kind === 'LOAN_DISBURSEMENT' ? 'Cho vay' : 'Thu hồi'}</strong><p>{dateLabel(row.occurredOn)} · {row.walletName}</p>
            <p>Gốc {money(row.principalMinor, loan.currency)} · Lãi {money(row.interestMinor, loan.currency)}</p>{row.note && <p className="muted">{row.note}</p>}</div></li>)}</ul></details>
      </article>)}</div>
    </QueryStatus>
    {creating && <LendingEditor workspace={workspace} wallets={wallets} close={() => setCreating(false)} done={done} />}
    {collecting && <ReceivableCollectionEditor workspace={workspace} wallets={wallets} receivable={collecting} close={() => setCollecting(null)} done={done} />}
  </section>;
}
