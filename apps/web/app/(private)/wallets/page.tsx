'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Plus, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { financeApi } from '@tichsan/api-client';
import type { Currency, Wallet, WalletKind } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, CurrencyField, Editor, FinanceScreen, FinanceTitle, Options, QueryStatus, money, toMinor, today, useFinanceChanges, valueOf, walletKinds } from '../finance-ui';
import { WalletReconcile } from '../personal-ui';
import { useBillingAccess } from '../billing-ui';

function WalletEditor({ workspace, wallet, close, done }: { workspace: string; wallet?: Wallet; close: () => void; done: (message: string) => Promise<void> }) {
  const [currency, setCurrency] = useState<Currency>(wallet?.currency ?? 'VND');
  const [kind, setKind] = useState<WalletKind>('CASH');
  const api = financeApi(workspace);
  return <Editor title={wallet ? 'Sửa ví' : 'Thêm ví'} onClose={close} onSave={async data => {
    const name = valueOf(data, 'name');
    const terms = (wallet?.kind ?? kind) === 'CREDIT' ? { creditLimitMinor: valueOf(data, 'creditLimit') ? toMinor(valueOf(data, 'creditLimit'), currency) : null,
      statementDay: Number(valueOf(data, 'statementDay')) || null, dueDay: Number(valueOf(data, 'dueDay')) || null, creditMode: valueOf(data, 'creditMode') || null } : {};
    if (wallet) await api.updateWallet(wallet.id, { name, archived: data.get('archived') === 'on', ...terms });
    else {
      const amount = toMinor(valueOf(data, 'opening'), currency);
      await api.createWallet({ name, currency, kind, ...terms, openingMinor: kind === 'CREDIT' && amount !== '0' ? '-' + amount : amount, openedOn: valueOf(data, 'openedOn') });
    }
    await done(wallet ? 'Đã lưu thay đổi của ví.' : 'Đã tạo ví.');
  }}>
    <label>Tên ví<Input name="name" maxLength={100} defaultValue={wallet?.name} required /></label>
    {wallet ? <>
      <p className="muted">{walletKinds[wallet.kind]} · {wallet.currency}</p>
      <label className="check-field"><input type="checkbox" name="archived" defaultChecked={!!wallet.archivedAt} /> Lưu trữ ví</label>
    </> : <>
      <div className="form-grid">
        <label>Loại ví<select name="kind" className="input" value={kind} onChange={event => setKind(event.target.value as WalletKind)}><Options labels={walletKinds} /></select></label>
        <CurrencyField onChange={setCurrency} />
      </div>
      <Amount title={kind === 'CREDIT' ? 'Dư nợ đầu kỳ' : 'Số dư đầu kỳ'} name="opening" currency={currency} initial="0" />
      <label>Ngày ghi số dư đầu kỳ<Input name="openedOn" type="date" defaultValue={today()} max={today()} required /></label>
    </>}
    {(wallet?.kind ?? kind) === 'CREDIT' && <><Amount title="Hạn mức tín dụng" name="creditLimit" currency={currency} initial={wallet?.creditLimitMinor ?? undefined} required={false} />
      <label>Hình thức<select className="input" name="creditMode" defaultValue={wallet?.creditMode ?? 'CARD'}><option value="CARD">Thẻ tín dụng</option><option value="BNPL">Ví trả sau / BNPL</option></select></label>
      <div className="form-grid"><label>Ngày chốt sao kê<Input name="statementDay" type="number" min={1} max={31} defaultValue={wallet?.statementDay ?? undefined} /></label><label>Ngày đến hạn<Input name="dueDay" type="number" min={1} max={31} defaultValue={wallet?.dueDay ?? undefined} /></label></div></>}
  </Editor>;
}

function Wallets({ workspace }: { workspace: string }) {
  const query = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: financeApi(workspace).wallets });
  const [editing, setEditing] = useState<Wallet | 'new' | null>(null);
  const [reconcile, setReconcile] = useState<Wallet>();
  const { notice, done } = useFinanceChanges(workspace);
  const active = query.data?.filter(wallet => !wallet.archivedAt).length ?? 0;
  const access = useBillingAccess();
  const limit = access.data?.entitlement.features.find(rule => rule.feature === 'WALLETS')?.quota;
  return <>
    <FinanceTitle title="Ví và tài khoản" note={query.isSuccess ? active + (typeof limit === 'number' ? '/' + limit : '') + ' ví đang hoạt động' : undefined}>
      <Button className="button-green" type="button" onClick={() => setEditing('new')}><Plus size={17} aria-hidden /> Thêm ví</Button>
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={query}>
      {query.data?.length === 0 && <p className="panel finance-empty">Thêm ví đầu tiên để ghi số dư và bắt đầu theo dõi thu chi.</p>}
      <div className="finance-cards">{query.data?.map(wallet => <article className="panel finance-card" key={wallet.id}>
        <div className="finance-card-head"><span className="feature-icon"><WalletCards size={20} aria-hidden /></span><div><h2>{wallet.name}</h2><p className="muted">{walletKinds[wallet.kind]} · {wallet.currency}{wallet.archivedAt ? ' · Đã lưu trữ' : ''}</p></div></div>
        <div><p className="muted">{wallet.kind === 'CREDIT' ? 'Dư nợ thẻ' : 'Số dư'}</p><p className="finance-value">{money(wallet.kind === 'CREDIT' ? (-BigInt(wallet.balanceMinor)).toString() : wallet.balanceMinor, wallet.currency)}</p></div>
        <div className="finance-actions"><Button type="button" className="button-secondary" onClick={() => setEditing(wallet)}>Sửa ví</Button>{!wallet.archivedAt && <Button type="button" className="button-secondary" onClick={() => setReconcile(wallet)}>Đối soát số dư</Button>}<Link href={'/transactions?wallet=' + wallet.id} className="inline-link">Lịch sử <ArrowUpRight size={15} aria-hidden /></Link></div>
      </article>)}</div>
    </QueryStatus>
    {reconcile && <WalletReconcile workspace={workspace} wallet={reconcile} close={() => setReconcile(undefined)} done={done} />}
    {editing && <WalletEditor workspace={workspace} wallet={editing === 'new' ? undefined : editing} close={() => setEditing(null)} done={done} />}
  </>;
}

export default function WalletPage() { return <FinanceScreen>{workspace => <Wallets workspace={workspace} />}</FinanceScreen>; }
