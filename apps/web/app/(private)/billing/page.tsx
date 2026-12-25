'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, CreditCard, RotateCw } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { billingApi } from '@tichsan/api-client';
import type { BillingPlan, PaymentOrder } from '@tichsan/types';
import { Button } from '@tichsan/ui';
import { formatDate } from '@tichsan/utils';
import { featureNames, paymentNames, planNames, useBillingAccess } from '../billing-ui';
import { Editor, FinanceTitle, QueryStatus, financeError, money, useRequestId } from '../finance-ui';

type Close = () => void;

function Checkout({ plan, close, updated }: { plan: BillingPlan; close: Close; updated: (message: string) => Promise<void> }) {
  const key = useRequestId();
  return <Editor title={'Đăng ký ' + plan.name} confirm="Mở trang payOS" onClose={close} onSave={async () => {
    const order = await billingApi.checkout(plan.code, key(plan.code));
    await updated(order.checkoutUrl ? 'Đã tạo yêu cầu thanh toán.' : paymentNames[order.state]);
    if (order.checkoutUrl) window.location.assign(order.checkoutUrl);
  }}>
    <p className="finance-value">{money(plan.amountMinor, plan.currency)}</p>
    <p className="muted">Một lần thanh toán cho {plan.durationMonths} tháng. Quyền Premium có hiệu lực sau khi giao dịch được xác minh và kỳ sử dụng bắt đầu.</p>
  </Editor>;
}

function Receipt({ item, close }: { item: PaymentOrder; close: Close }) {
  return <Editor title={'Thanh toán #' + item.orderCode} onClose={close}>
    <dl className="billing-dl">
      <div><dt>Gói</dt><dd>{item.planName}</dd></div>
      <div><dt>Số tiền</dt><dd>{money(item.amountMinor, item.currency)}</dd></div>
      <div><dt>Trạng thái</dt><dd>{paymentNames[item.state]}</dd></div>
      <div><dt>Thời điểm tạo</dt><dd>{formatDate(item.createdAt)}</dd></div>
      {item.paidAt && <div><dt>Thời điểm thanh toán</dt><dd>{formatDate(item.paidAt)}</dd></div>}
      {item.refundedAt && <div><dt>Ghi nhận hoàn tiền</dt><dd>{formatDate(item.refundedAt)}</dd></div>}
    </dl>
  </Editor>;
}

function ReturnStatus({ returned }: { returned: string }) {
  const client = useQueryClient();
  const attempted = useRef('');
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  useEffect(() => {
    if (attempted.current === returned) return;
    attempted.current = returned;
    void billingApi.restore(returned).then(async order => {
      await client.invalidateQueries({ queryKey: ['billing'] });
      setMessage({ ok: true, text: 'Kết quả đối soát #' + order.orderCode + ' · ' + paymentNames[order.state] });
    }).catch(error => setMessage({ ok: false, text: financeError(error) }));
  }, [client, returned]);
  return message ? <p className={'message finance-notice ' + (message.ok ? 'good' : 'error')} role={message.ok ? 'status' : 'alert'}>{message.text}</p>
    : <p className="skeleton finance-notice" role="status">Đang đối soát đơn thanh toán...</p>;
}

function BillingPageContent() {
  const params = useSearchParams();
  const returned = params.get('order');
  const showReturn = returned && /^[0-9a-f-]{36}$/i.test(returned);
  const [before, setBefore] = useState<number>();
  const [checkout, setCheckout] = useState<BillingPlan>();
  const [detail, setDetail] = useState<PaymentOrder>();
  const [confirm, setConfirm] = useState<{ item: PaymentOrder; cancel: boolean }>();
  const [notice, setNotice] = useState('');
  const client = useQueryClient();
  const access = useBillingAccess();
  const catalog = useQuery({ queryKey: ['billing', 'catalog'], queryFn: billingApi.plans });
  const orders = useQuery({ queryKey: ['billing', 'orders', before], queryFn: () => billingApi.orders(before) });
  const ent = access.data?.entitlement;
  const gateway = access.data?.checkoutAvailable === true;

  async function updated(text: string) {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['billing'] }),
      client.invalidateQueries({ queryKey: ['finance'] }),
    ]);
    setNotice(text);
  }

  return <>
    <FinanceTitle title="Gói và thanh toán" note="Xem quyền hiện tại, đăng ký gói và đối soát đơn thanh toán." />
    {showReturn && <ReturnStatus returned={returned} />}
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={access}>{ent && <section className="panel finance-section billing-current">
      <span className="feature-icon"><CreditCard size={20} aria-hidden /></span>
      <div><p className="muted">Gói hiện tại</p><h2>{ent.planName}</h2>
        {ent.validUntil && <p>Hiệu lực đến {formatDate(ent.validUntil)}</p>}
        {access.data?.terms.filter(term => term.paymentId !== access.data?.terms.find(row => row.endsAt === ent.validUntil)?.paymentId).map(term =>
          <p className="muted" key={term.paymentId}>Kỳ nối tiếp {planNames[term.planCode]} · {formatDate(term.startsAt)} – {formatDate(term.endsAt)}</p>)}
      </div>
    </section>}</QueryStatus>
    <QueryStatus query={catalog}>
      <section aria-label="Các gói hiện có" className="finance-cards billing-plans">{catalog.data?.plans.map(plan => <article key={plan.code} className={'panel finance-card ' + (plan.code === ent?.planCode ? 'billing-selected' : '')}>
        <h2>{plan.name}</h2>
        <div><p className="finance-value">{money(plan.amountMinor, plan.currency)}</p>{plan.durationMonths > 0 && <p className="muted">cho {plan.durationMonths} tháng</p>}</div>
        <ul className="billing-features">
          {plan.features.filter(feature => feature.enabled).map(feature => <li key={feature.feature}><Check size={15} aria-hidden />
            {featureNames[feature.feature]}{feature.feature !== 'TRANSACTION_REPORT' && (feature.quota === null ? ' · Không giới hạn' : ' · ' + feature.quota)}
          </li>)}
        </ul>
        {plan.purchasable && catalog.data?.checkoutAvailable && <div className="finance-actions">
          <Button type="button" className="button-green" onClick={() => setCheckout(plan)}>
            {ent?.planCode === plan.code ? 'Mua kỳ tiếp theo' : 'Chọn gói'} <ArrowUpRight size={15} aria-hidden />
          </Button>
        </div>}
      </article>)}</section>
      {catalog.data && !catalog.data.checkoutAvailable && <p className="finance-warning finance-notice">Kênh thanh toán payOS chưa được cấu hình cho môi trường này.</p>}
    </QueryStatus>
    <section className="panel finance-section"><h2>Lịch sử thanh toán</h2>
      <QueryStatus query={orders}>
        {!orders.data?.items.length ? <p className="finance-empty">Chưa có giao dịch thanh toán.</p> :
          <div className="planning-table-scroll"><table className="planning-table">
            <thead><tr><th scope="col">Đơn</th><th scope="col">Gói</th><th scope="col">Số tiền</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr></thead>
            <tbody>{orders.data.items.map(item => <tr key={item.id}>
              <th scope="row">#{item.orderCode}<small>{formatDate(item.createdAt)}</small></th><td>{item.planName}</td>
              <td>{money(item.amountMinor, item.currency)}</td><td>{paymentNames[item.state]}</td>
              <td><div className="finance-actions">
                <button type="button" className="inline-link" onClick={() => setDetail(item)}>Chi tiết</button>
                {item.checkoutUrl && <a className="inline-link" href={item.checkoutUrl}>Mở payOS</a>}
                {((item.state !== 'PAID' && item.state !== 'REFUNDED' && gateway) || item.state === 'PAID') &&
                  <button type="button" className="inline-link" onClick={() => setConfirm({ item, cancel: false })}><RotateCw size={14} aria-hidden /> Khôi phục</button>}
                {item.state === 'PENDING' && gateway && <button type="button" className="inline-link" onClick={() => setConfirm({ item, cancel: true })}>Hủy link</button>}
              </div></td></tr>)}</tbody>
          </table></div>}
        <div className="finance-actions finance-pagination">
          {before && <Button type="button" className="button-secondary" onClick={() => setBefore(undefined)}>Trang đầu</Button>}
          {orders.data?.nextCursor && <Button type="button" className="button-secondary" onClick={() => setBefore(orders.data?.nextCursor ?? undefined)}>Trang tiếp</Button>}
        </div>
      </QueryStatus>
    </section>
    {checkout && <Checkout plan={checkout} close={() => setCheckout(undefined)} updated={updated} />}
    {detail && <Receipt item={detail} close={() => setDetail(undefined)} />}
    {confirm && <Editor title={confirm.cancel ? 'Hủy link thanh toán?' : 'Đối soát giao dịch'} confirm={confirm.cancel ? 'Xác nhận hủy link' : 'Kiểm tra giao dịch'} danger={confirm.cancel}
      onClose={() => setConfirm(undefined)} onSave={async () => {
        const result = await (confirm.cancel ? billingApi.cancel(confirm.item.id) : billingApi.restore(confirm.item.id));
        await updated('Đơn #' + result.orderCode + ' · ' + paymentNames[result.state]);
      }}>
      <p className="muted">{confirm.cancel ? 'TichSan sẽ kiểm tra trạng thái thanh toán trước khi hủy link.' : 'TichSan sẽ kiểm tra đơn này và khôi phục quyền trong thời hạn đã thanh toán nếu đủ điều kiện.'}</p>
    </Editor>}
  </>;
}

export default function BillingPage() {
  return <Suspense fallback={<div className="skeleton" role="status">Đang tải thanh toán…</div>}><BillingPageContent /></Suspense>;
}
