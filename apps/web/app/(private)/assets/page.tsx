'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Gem, Plus } from 'lucide-react';
import { useState } from 'react';
import { financeApi } from '@tichsan/api-client';
import type { Asset, AssetKind, AssetValuation, Currency, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, CurrencyField, Editor, FinanceScreen, FinanceTitle, Options, QueryStatus, assetKinds, dateLabel, money, toMinor, today, useFinanceChanges, valueOf } from '../finance-ui';

function AssetEditor({ workspace, asset, wallets, close, done }: {
  workspace: string; asset?: Asset; wallets: Wallet[]; close: () => void; done: (message: string) => Promise<void>;
}) {
  const api = financeApi(workspace);
  const [currency, setCurrency] = useState<Currency>(asset?.currency ?? 'VND');
  const compatible = wallets.filter(wallet => wallet.currency === currency
    && ['INVESTMENT', 'CRYPTO', 'SAVINGS'].includes(wallet.kind) && (!wallet.archivedAt || wallet.id === asset?.includedWalletId));
  return <Editor title={asset ? 'Sửa tài sản' : 'Thêm tài sản'} onClose={close} onSave={async data => {
    const cost = valueOf(data, 'cost');
    const details = {
      name: valueOf(data, 'name'), kind: valueOf(data, 'kind') as AssetKind,
      ticker: valueOf(data, 'ticker') || null, costMinor: cost ? toMinor(cost, currency) : null,
      includedWalletId: valueOf(data, 'linked') || null,
    };
    if (asset) await api.updateAsset(asset.id, { ...details, archived: data.get('archived') === 'on' });
    else await api.createAsset({ ...details, currency });
    await done(asset ? 'Đã lưu thay đổi của tài sản.' : 'Đã tạo tài sản. Thêm định giá để đưa tài sản theo dõi riêng vào tổng quan.');
  }}>
    <label>Tên tài sản<Input name="name" defaultValue={asset?.name} maxLength={100} required /></label>
    <div className="form-grid">
      <label>Loại tài sản<select name="kind" className="input" defaultValue={asset?.kind ?? 'GOLD'}><Options labels={assetKinds} /></select></label>
      <label>Mã tài sản<Input name="ticker" defaultValue={asset?.ticker ?? ''} maxLength={32} /></label>
    </div>
    {!asset && <CurrencyField onChange={setCurrency} />}
    <Amount key={currency} title="Tổng giá vốn" name="cost" currency={currency} initial={asset?.costMinor ?? undefined} required={false} />
    <label>Giá trị đã có trong ví<select key={currency} name="linked" className="input" defaultValue={asset?.includedWalletId ?? ''}>
      <option value="">Theo dõi riêng ngoài số dư ví</option>{compatible.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
    </select><small>Chọn ví nếu số dư ví đã bao gồm giá trị tài sản này.</small></label>
    {asset && <label className="check-field"><input type="checkbox" name="archived" defaultChecked={!!asset.archivedAt} /> Lưu trữ tài sản</label>}
  </Editor>;
}

function Valuations({ workspace, asset, close, done }: { workspace: string; asset: Asset; close: () => void; done: (message: string) => Promise<void> }) {
  const api = financeApi(workspace);
  const history = useQuery({ queryKey: ['finance', workspace, 'valuation', asset.id], queryFn: () => api.valuations(asset.id) });
  if (asset.archivedAt) return <Editor title={'Định giá · ' + asset.name} onClose={close}>
    <p className="muted">Mở lại tài sản để ghi thêm định giá.</p><ValuationHistory history={history} asset={asset} />
  </Editor>;
  return <Editor title={'Định giá · ' + asset.name} confirm="Lưu định giá" onClose={close} onSave={async data => {
    await api.valueAsset(asset.id, { valueMinor: toMinor(valueOf(data, 'value'), asset.currency), valuedOn: valueOf(data, 'date') });
    await done('Đã lưu định giá thủ công.');
  }}>
    <Amount title="Tổng giá trị" name="value" currency={asset.currency} />
    <label>Ngày định giá<Input name="date" type="date" defaultValue={today()} max={today()} required /></label>
    <p className="muted">Định giá lại cùng ngày sẽ cập nhật giá trị của ngày đó.</p>
    <ValuationHistory history={history} asset={asset} />
  </Editor>;
}

function ValuationHistory({ history, asset }: { history: UseQueryResult<AssetValuation[]>; asset: Asset }) {
  return <div><h4>Lịch sử định giá</h4><QueryStatus query={history}>
    {!history.data?.length ? <p className="muted">Chưa có định giá.</p> : <ul className="valuation-history">
      {history.data.map(row => <li key={row.id}><span>{dateLabel(row.valuedOn)}</span><strong>{money(row.valueMinor, asset.currency)}</strong></li>)}
    </ul>}
  </QueryStatus></div>;
}

function Assets({ workspace }: { workspace: string }) {
  const api = financeApi(workspace);
  const assets = useQuery({ queryKey: ['finance', workspace, 'assets'], queryFn: api.assets });
  const wallets = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: api.wallets });
  const [editing, setEditing] = useState<Asset | 'new' | null>(null);
  const [valuation, setValuation] = useState<Asset | null>(null);
  const { notice, done } = useFinanceChanges(workspace);
  return <>
    <FinanceTitle title="Tài sản" note="Theo dõi giá vốn, giá trị hiện tại và lịch sử định giá thủ công.">
      <Button type="button" className="button-green" onClick={() => setEditing('new')}><Plus size={17} aria-hidden /> Thêm tài sản</Button>
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={assets}>
      {assets.data?.length === 0 && <p className="panel finance-empty">Chưa có tài sản. Thêm tài sản rồi ghi giá trị bạn đã xác minh.</p>}
      <div className="finance-cards">{assets.data?.map(asset => <article className="panel finance-card" key={asset.id}>
        <div className="finance-card-head"><span className="feature-icon"><Gem size={20} aria-hidden /></span><div><h2>{asset.name}</h2><p className="muted">{assetKinds[asset.kind]}{asset.ticker ? ' · ' + asset.ticker : ''}{asset.archivedAt ? ' · Đã lưu trữ' : ''}</p></div></div>
        <div>
          <p className="muted">{asset.latest ? 'Giá trị cập nhật ' + dateLabel(asset.latest.valuedOn) : 'Giá trị hiện tại'}</p>
          <p className="finance-value">{asset.latest ? money(asset.latest.valueMinor, asset.currency) : 'Chưa định giá'}</p>
          {asset.valuationStatus === 'STALE' && <p className="finance-warning">Định giá đã quá 30 ngày</p>}
          {asset.includedWallet && <p className="muted">Đã nằm trong số dư ví {asset.includedWallet.name}</p>}
          {asset.gainMinor !== null && <p className="muted">{BigInt(asset.gainMinor) < 0n ? 'Lỗ' : BigInt(asset.gainMinor) > 0n ? 'Lãi' : 'Hòa vốn'} · {money(asset.gainMinor, asset.currency)}</p>}
        </div>
        {asset.loanManaged ? <a className="inline-link" href={asset.loanStartedOn ? '/debts' : '/cashflow'}>Quản lý khoản phải thu và thu hồi</a> : <div className="finance-actions"><Button className="button-secondary" type="button" onClick={() => setEditing(asset)}>Sửa tài sản</Button>
          <Button type="button" className="button-secondary" onClick={() => setValuation(asset)}>{asset.archivedAt ? 'Lịch sử định giá' : 'Định giá'}</Button></div>}
      </article>)}</div>
    </QueryStatus>
    {editing && <QueryStatus query={wallets}><AssetEditor workspace={workspace} asset={editing === 'new' ? undefined : editing} wallets={wallets.data ?? []} close={() => setEditing(null)} done={done} /></QueryStatus>}
    {valuation && <Valuations workspace={workspace} asset={valuation} close={() => setValuation(null)} done={done} />}
  </>;
}

export default function AssetsPage() { return <FinanceScreen>{workspace => <Assets workspace={workspace} />}</FinanceScreen>; }
