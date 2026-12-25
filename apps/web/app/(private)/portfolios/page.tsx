'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { financeApi, planningApi } from '@tichsan/api-client';
import type { AssetKind, CostMethod, Holding, Portfolio, PortfolioDetail, PortfolioTradeKind, Wallet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import {
  Amount, MoneyInput, Editor, FinanceScreen, FinanceTitle, Options, QueryStatus, assetKinds, dateLabel, money, toMinor, today,
  useFinanceChanges, useRequestId, valueOf,
} from '../finance-ui';
import { parseQuantity, priceInput, rateInput, rateLabel, readPrice, readRate } from '../planning-ui';

const costs: Record<CostMethod, string> = { AVERAGE: 'Bình quân gia quyền', FIFO: 'FIFO' };
const tradeKinds: Record<PortfolioTradeKind, string> = { BUY: 'Mua', SELL: 'Bán', DIVIDEND: 'Cổ tức', INTEREST: 'Lãi đầu tư' };
type Change = (message: string) => Promise<void>;
type Close = () => void;

function PortfolioEditor({ workspace, item, wallets, close, done }: {
  workspace: string; item?: Portfolio; wallets: Wallet[]; close: Close; done: Change;
}) {
  const api = planningApi(workspace);
  return <Editor title={item ? 'Sửa danh mục' : 'Tạo danh mục'} onClose={close} onSave={async data => {
    const name = valueOf(data, 'name');
    if (item) await api.updatePortfolio(item.id, { name, archived: data.get('archive') === 'on' });
    else await api.createPortfolio({ name, walletId: valueOf(data, 'wallet'), costMethod: valueOf(data, 'method') as CostMethod });
    await done(item ? 'Đã cập nhật danh mục.' : 'Đã tạo danh mục.');
  }}>
    <label>Tên danh mục<Input name="name" maxLength={100} defaultValue={item?.name} required /></label>
    {item ? <>
      <p className="muted">{item.wallet.name} · {costs[item.costMethod]}</p>
      <label className="check-field"><input type="checkbox" name="archive" defaultChecked={!!item.archivedAt} /> Lưu trữ danh mục</label>
    </> : <>
      <label>Ví tiền mặt đầu tư<select name="wallet" className="input" required><option value="">Chọn ví đầu tư</option>
        {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}</select>
        <small>Số dư của ví này chỉ gồm tiền mặt. Giá trị vị thế được cộng riêng.</small></label>
      {wallets.length === 0 && <Link className="inline-link" href="/wallets">Tạo ví đầu tư đang hoạt động</Link>}
      <label>Phương pháp giá vốn<select name="method" className="input"><Options labels={costs} /></select>
        <small>Áp dụng xuyên suốt cho các lệnh mua bán của danh mục.</small></label>
    </>}
  </Editor>;
}

function HoldingEditor({ workspace, portfolio, item, close, done }: {
  workspace: string; portfolio: PortfolioDetail; item?: Holding; close: Close; done: Change;
}) {
  const api = planningApi(workspace);
  return <Editor title={item ? 'Tỷ trọng mục tiêu · ' + item.ticker : 'Thêm mã tài sản'} onClose={close} onSave={async data => {
    const target = valueOf(data, 'target');
    const targetBps = target ? readRate(target) : null;
    if (item) await api.holdingTarget(portfolio.id, item.id, targetBps);
    else await api.createHolding(portfolio.id, {
      name: valueOf(data, 'name'), ticker: valueOf(data, 'ticker'), kind: valueOf(data, 'kind') as AssetKind, targetBps,
    });
    await done(item ? 'Đã cập nhật tỷ trọng.' : 'Đã thêm mã tài sản.');
  }}>
    {!item && <>
      <div className="form-grid"><label>Mã tài sản<Input name="ticker" maxLength={24} required /></label>
        <label>Loại tài sản<select className="input" name="kind" defaultValue="STOCK"><Options labels={assetKinds} /></select></label></div>
      <label>Tên tài sản<Input name="name" maxLength={100} required /></label>
    </>}
    <label>Tỷ trọng mục tiêu (%)<Input name="target" inputMode="decimal" maxLength={8} defaultValue={item?.targetBps != null ? rateInput(item.targetBps) : ''} /></label>
  </Editor>;
}

function TradeEditor({ workspace, portfolio, holding, close, done }: {
  workspace: string; portfolio: PortfolioDetail; holding?: Holding; close: Close; done: Change;
}) {
  const [kind, setKind] = useState<PortfolioTradeKind>('BUY');
  const requestId = useRequestId();
  const currency = portfolio.currency;
  return <Editor title="Ghi giao dịch đầu tư" onClose={close} onSave={async data => {
    const input = {
      holdingId: valueOf(data, 'holding'), kind, quantity: kind === 'BUY' || kind === 'SELL' ? parseQuantity(valueOf(data, 'quantity')) : '0',
      grossMinor: toMinor(valueOf(data, 'gross'), currency), feesMinor: toMinor(valueOf(data, 'fees'), currency),
      taxMinor: toMinor(valueOf(data, 'tax'), currency), occurredOn: valueOf(data, 'date'),
    };
    await planningApi(workspace).trade(portfolio.id, { ...input, requestId: requestId(input) });
    await done('Đã ghi giao dịch và cập nhật ví đầu tư.');
  }}>
    <div className="form-grid"><label>Loại giao dịch<select value={kind} className="input" onChange={event => setKind(event.target.value as PortfolioTradeKind)}>
      <Options labels={tradeKinds} /></select></label>
      <label>Mã tài sản<select name="holding" className="input" defaultValue={holding?.id ?? ''} required><option value="">Chọn mã tài sản</option>
        {portfolio.holdings.map(row => <option key={row.id} value={row.id}>{row.ticker}</option>)}</select></label></div>
    {(kind === 'BUY' || kind === 'SELL') && <label>Số lượng<Input name="quantity" inputMode="decimal" maxLength={22} required /></label>}
    <Amount title="Tổng tiền trước phí và thuế" name="gross" currency={currency} />
    <div className="form-grid"><Amount title="Phí" name="fees" initial="0" currency={currency} /><Amount title="Thuế" name="tax" initial="0" currency={currency} /></div>
    <label>Ngày giao dịch<Input type="date" name="date" defaultValue={today()} max={today()} required /></label>
  </Editor>;
}

function PriceEditor({ workspace, portfolio, holding, close, done }: {
  workspace: string; portfolio: PortfolioDetail; holding: Holding; close: Close; done: Change;
}) {
  const api = planningApi(workspace);
  const query = useQuery({
    queryKey: ['finance', workspace, 'quotes', portfolio.id, holding.id], queryFn: () => api.prices(portfolio.id, holding.id),
  });
  return <Editor title={'Định giá · ' + holding.ticker} onClose={close} confirm="Lưu giá" onSave={portfolio.archivedAt ? undefined : async data => {
    await api.price(portfolio.id, holding.id, { priceMinor: readPrice(valueOf(data, 'price'), portfolio.currency), valuedOn: valueOf(data, 'date') });
    await done('Đã lưu giá ghi nhận thủ công.');
  }}>
    {!portfolio.archivedAt && <>
      <label>Giá một đơn vị ({portfolio.currency})<MoneyInput currency={portfolio.currency} allowFraction name="price" inputMode="decimal" maxLength={32} required /></label>
      <label>Ngày định giá<Input type="date" name="date" defaultValue={today()} max={today()} required /></label>
    </>}
    <div><h4>Lịch sử giá thủ công</h4>
      <QueryStatus query={query}>{query.data?.length ? <ul className="valuation-history">{query.data.map(price => <li key={price.id}>
        <span>{dateLabel(price.valuedOn)}</span><strong>{priceInput(price.priceMinor, portfolio.currency)} {portfolio.currency}</strong>
      </li>)}</ul> : <p className="muted">Chưa có giá được ghi nhận.</p>}</QueryStatus>
    </div>
  </Editor>;
}

function TradeList({ workspace, portfolio }: { workspace: string; portfolio: PortfolioDetail }) {
  const [after, setAfter] = useState<number>();
  const query = useQuery({
    queryKey: ['finance', workspace, 'portfolioTrades', portfolio.id, after], queryFn: () => planningApi(workspace).trades(portfolio.id, after),
  });
  return <section className="panel finance-section"><h2>Lịch sử giao dịch đầu tư</h2><QueryStatus query={query}>
    {!query.data?.items.length ? <p className="finance-empty">Chưa có giao dịch đầu tư.</p> : <div className="planning-table-scroll"><table className="planning-table">
      <thead><tr><th scope="col">Ngày</th><th scope="col">Lệnh</th><th scope="col">Số lượng</th><th scope="col">Tiền ròng</th><th scope="col">Giá vốn xuất</th><th scope="col">Lãi/lỗ</th></tr></thead>
      <tbody>{query.data.items.map(row => <tr key={row.id}><td>{dateLabel(row.occurredOn)}</td><th scope="row">{tradeKinds[row.kind]} · {row.holding.ticker}</th>
        <td>{row.quantity}</td><td>{money(row.kind === 'BUY' ? '-' + row.netMinor : row.netMinor, portfolio.currency)}</td>
        <td>{row.kind === 'SELL' ? money(row.basisMinor, portfolio.currency) : '—'}</td>
        <td>{row.profitMinor !== null ? money(row.profitMinor, portfolio.currency) : '—'}</td></tr>)}</tbody>
    </table></div>}
    <div className="finance-actions finance-pagination">
      {after && <Button type="button" className="button-secondary" onClick={() => setAfter(undefined)}>Trang đầu</Button>}
      {query.data?.nextCursor && <Button type="button" className="button-secondary" onClick={() => setAfter(query.data?.nextCursor ?? undefined)}>Trang tiếp</Button>}
    </div>
  </QueryStatus></section>;
}

type EditorSelection = { type: 'holding' | 'target' | 'trade' | 'price'; item?: Holding };

function Details({ workspace, portfolio, done }: { workspace: string; portfolio: PortfolioDetail; done: Change }) {
  const [editing, setEditing] = useState<EditorSelection>();
  const props = { workspace, portfolio, done, close: () => setEditing(undefined) };
  const fmt = (value: string | null) => value === null ? 'Chưa đủ dữ liệu' : money(value, portfolio.currency);
  return <>
    <div className="summary-grid">
      <article className="summary-primary"><span>{portfolio.missingValuations ? 'Giá trị đã định giá và tiền mặt' : 'Giá trị danh mục'}</span>
        <strong>{fmt(portfolio.totalMinor)}</strong><p>Tiền mặt {fmt(portfolio.wallet.balanceMinor)} · Vị thế đã định giá {fmt(portfolio.marketMinor)}</p></article>
      <article className="panel summary-item"><span>Lãi/lỗ đã thực hiện</span><strong>{fmt(portfolio.realizedMinor)}</strong><small>Cổ tức và lãi ròng {fmt(portfolio.distributionMinor)}</small></article>
      <article className="panel summary-item"><span>Lãi/lỗ chưa thực hiện</span><strong>{fmt(portfolio.unrealizedMinor)}</strong><small>{costs[portfolio.costMethod]}</small></article>
    </div>
    {(portfolio.missingValuations > 0 || portfolio.staleValuations > 0) && <p className="finance-warning finance-notice">
      {portfolio.missingValuations > 0 && <>{portfolio.missingValuations} vị thế chưa có giá. </>}
      {portfolio.staleValuations > 0 && <>{portfolio.staleValuations} vị thế đang dùng giá quá 30 ngày.</>}
    </p>}
    <section className="panel finance-section">
      <div className="section-line"><h2>Vị thế và tỷ trọng</h2>{!portfolio.archivedAt && <div className="finance-actions">
        <Button type="button" className="button-secondary" onClick={() => setEditing({ type: 'holding' })}><Plus size={16} aria-hidden /> Thêm mã</Button>
        <Button type="button" className="button-green" disabled={!portfolio.holdings.length} onClick={() => setEditing({ type: 'trade' })}>Ghi giao dịch</Button>
      </div>}</div>
      {portfolio.holdings.length ? <div className="planning-table-scroll"><table className="planning-table">
        <thead><tr><th scope="col">Mã</th><th scope="col">Nắm giữ</th><th scope="col">Giá vốn còn lại</th><th scope="col">Giá trị</th><th scope="col">Tỷ trọng thực tế / mục tiêu</th><th scope="col">Điều chỉnh giả định</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{portfolio.holdings.map(item => <tr key={item.id}>
          <th scope="row">{item.ticker}<small>{item.name}</small></th><td>{item.quantity}</td><td>{fmt(item.basisMinor)}</td>
          <td>{fmt(item.marketMinor)}{item.price && <small>{dateLabel(item.price.valuedOn)}{item.priceStatus === 'STALE' ? ' · Giá cũ' : ''}</small>}</td>
          <td>{item.actualWeightBps === null ? '—' : rateLabel(item.actualWeightBps)} / {item.targetBps === null ? '—' : rateLabel(item.targetBps)}</td>
          <td>{item.rebalanceMinor === null ? '—' : (BigInt(item.rebalanceMinor) < 0n ? 'Giảm ' : 'Tăng ') + fmt(item.rebalanceMinor.replace(/^-/, ''))}</td>
          <td><div className="finance-actions">
            <button className="inline-link" type="button" onClick={() => setEditing({ type: 'price', item })}>{portfolio.archivedAt ? 'Xem giá' : 'Định giá'}</button>
            {!portfolio.archivedAt && <button className="inline-link" type="button" onClick={() => setEditing({ type: 'target', item })}>Tỷ trọng</button>}
          </div></td>
        </tr>)}</tbody>
      </table></div> : <p className="finance-empty">Thêm mã tài sản để ghi lệnh mua, bán và thu nhập đầu tư.</p>}
    </section>
    <section className="panel finance-section"><h2>Hiệu suất vị thế</h2>
      <div className="planning-metrics"><div><span>CAGR</span><strong>{portfolio.cagrBps === null ? 'Chưa đủ dữ liệu' : rateLabel(portfolio.cagrBps)}</strong></div>
        <div><span>XIRR</span><strong>{portfolio.xirrBps === null ? 'Chưa đủ dữ liệu' : rateLabel(portfolio.xirrBps)}</strong></div>
        {portfolio.valuedOn && <div><span>Mốc định giá</span><strong>{dateLabel(portfolio.valuedOn)}</strong></div>}</div>
      <details className="account-details"><summary>Cách tính và điều kiện áp dụng</summary><p className="muted">
        CAGR dùng một lệnh mua và giá trị tại mốc định giá. XIRR dùng dòng tiền mua, bán, cổ tức, lãi và giá trị còn lại của các vị thế, theo năm 365 ngày. Khi còn vị thế mở, giá định giá phải cùng ngày và bao phủ các giao dịch đã ghi. Hai chỉ số này bỏ qua tiền mặt chưa đầu tư.
      </p></details>
    </section>
    <TradeList key={portfolio.id} workspace={workspace} portfolio={portfolio} />
    {editing?.type === 'holding' && <HoldingEditor {...props} />}
    {editing?.type === 'target' && <HoldingEditor {...props} item={editing.item} />}
    {editing?.type === 'trade' && <TradeEditor {...props} holding={editing.item} />}
    {editing?.type === 'price' && editing.item && <PriceEditor {...props} holding={editing.item} />}
  </>;
}

function Portfolios({ workspace }: { workspace: string }) {
  const api = planningApi(workspace);
  const list = useQuery({ queryKey: ['finance', workspace, 'portfolios'], queryFn: api.portfolios });
  const wallets = useQuery({ queryKey: ['finance', workspace, 'wallets'], queryFn: financeApi(workspace).wallets });
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<Portfolio | 'new'>();
  const item = list.data?.find(row => row.id === selected) ?? list.data?.[0];
  const info = useQuery({ queryKey: ['finance', workspace, 'portfolio', item?.id], queryFn: () => api.portfolio(item!.id), enabled: !!item });
  const { notice, done } = useFinanceChanges(workspace);
  const available = wallets.data?.filter(wallet => !wallet.archivedAt && wallet.kind === 'INVESTMENT' && !list.data?.some(row => row.walletId === wallet.id)) ?? [];
  let content: ReactNode;
  if (!item) content = <p className="panel finance-empty">Tạo danh mục để ghi giá vốn, phần lãi/lỗ và theo dõi tỷ trọng.</p>;
  else content = <><div className="dashboard-controls"><label>Danh mục<select className="input" value={item.id} onChange={event => setSelected(event.target.value)}>
    {list.data?.map(row => <option key={row.id} value={row.id}>{row.name}{row.archivedAt ? ' · Đã lưu trữ' : ''}</option>)}
  </select></label><Button type="button" className="button-secondary" onClick={() => setEditing(item)}>Sửa danh mục</Button></div>
    <QueryStatus query={info}>{info.data && <Details key={item.id} workspace={workspace} portfolio={info.data} done={done} />}</QueryStatus></>;
  return <>
    <FinanceTitle title="Danh mục đầu tư" note="Theo dõi vị thế, giá vốn và kết quả từ các lệnh đã ghi.">
      <Button type="button" className="button-green" onClick={() => setEditing('new')}><Plus size={17} aria-hidden /> Tạo danh mục</Button>
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={list}>{content}</QueryStatus>
    {editing && <PortfolioEditor workspace={workspace} item={editing === 'new' ? undefined : editing} wallets={available} close={() => setEditing(undefined)} done={done} />}
  </>;
}

export default function PortfoliosPage() { return <FinanceScreen>{workspace => <Portfolios workspace={workspace} />}</FinanceScreen>; }
