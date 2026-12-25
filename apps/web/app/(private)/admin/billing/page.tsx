'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api, billingAdminApi } from '@tichsan/api-client';
import { BillingManagement } from './management';
import type { AdminBillingPlan, AdminPayment, PaymentState, DataSet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { formatDate } from '@tichsan/utils';
import { paymentNames } from '../../billing-ui';
import { Amount, Editor, FinanceTitle, Options, QueryStatus, money, toMinor, today, valueOf } from '../../finance-ui';

function PlanEditor({ plan, close, done }: { plan: AdminBillingPlan; close: () => void; done: (message: string) => Promise<void> }) {
  return <Editor title={'Sửa ' + plan.name} onClose={close} onSave={async data => {
    await billingAdminApi.updatePlan(plan.code, { amountMinor: toMinor(valueOf(data, 'price'), plan.currency), listed: data.get('listed') === 'on' });
    await done('Đã cập nhật gói. Các đơn đã tạo giữ nguyên giá đã chốt.');
  }}>
    <Amount title="Giá bán" name="price" currency={plan.currency} initial={plan.amountMinor} />
    <label className="check-field"><input name="listed" type="checkbox" defaultChecked={plan.listed} /> Hiển thị và cho đăng ký gói</label>
  </Editor>;
}

function RefundEditor({ order, close, done }: { order: AdminPayment; close: () => void; done: (message: string) => Promise<void> }) {
  return <Editor title={'Ghi nhận hoàn tiền #' + order.orderCode} onClose={close} confirm="Xác nhận đã hoàn tiền" danger onSave={async data => {
    await billingAdminApi.refund(order.id, valueOf(data, 'reference'));
    await done('Đã ghi nhận hoàn tiền và thu hồi quyền từ đơn này.');
  }}>
    <p className="muted">Chỉ dùng sau khi khoản hoàn toàn phần {money(order.amountMinor, order.currency)} đã chuyển thành công bên ngoài TichSan. Lưu sẽ thu hồi kỳ Premium từ đơn này.</p>
    <label>Mã giao dịch hoàn tiền<Input name="reference" minLength={4} maxLength={100} required /></label>
  </Editor>;
}

function BillingAdminView({ editingAllowed, refundAllowed }: { editingAllowed: boolean; refundAllowed: boolean }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [before, setBefore] = useState<number>();
  const [state, setState] = useState<PaymentState>();
  const [dataSet, setDataSet] = useState<DataSet>('ALL');
  const [orderSearch, setOrderSearch] = useState('');
  const [editor, setEditor] = useState<AdminBillingPlan>();
  const [refund, setRefund] = useState<AdminPayment>();
  const [notice, setNotice] = useState('');
  const client = useQueryClient();
  const revenue = useQuery({ queryKey: ['billing', 'admin', 'stats', month, dataSet], queryFn: () => billingAdminApi.stats(month, dataSet) });
  const plans = useQuery({ queryKey: ['billing', 'admin', 'plans'], queryFn: billingAdminApi.plans });
  const orders = useQuery({ queryKey: ['billing', 'admin', 'orders', before, state, orderSearch, dataSet], queryFn: () => billingAdminApi.orders(before, state, { search: orderSearch || undefined, dataSet }) });
  const audit = useQuery({ queryKey: ['billing', 'admin', 'activity'], queryFn: billingAdminApi.activity });

  async function done(message: string) {
    await client.invalidateQueries({ queryKey: ['billing'] });
    setNotice(message);
  }

  return <>
    <FinanceTitle title="Quản trị thanh toán" note="Theo dõi doanh thu, cấu hình gói và xem lịch sử đối soát." />
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <div className="dashboard-controls"><label>Phạm vi dữ liệu<select className="input" value={dataSet} onChange={event => { setDataSet(event.target.value as DataSet); setBefore(undefined); }}><option value="ALL">Toàn bộ</option><option value="LIVE">Loại dữ liệu mẫu</option><option value="DEMO">Chỉ dữ liệu mẫu</option></select></label><label>Tháng báo cáo<Input type="month" value={month} onChange={event => setMonth(event.target.value || today().slice(0, 7))} /></label></div>
    {!!revenue.data?.demoPayments && dataSet !== 'LIVE' && <p className="message finance-notice" role="note">Phạm vi đang có đơn thanh toán mẫu staging. Chọn “Loại dữ liệu mẫu” khi xem doanh thu thực.</p>}
    <QueryStatus query={revenue}>{revenue.data && <div className="summary-grid">
      <article className="summary-primary"><span>Doanh thu sau hoàn</span><strong>{money(revenue.data.netMinor, revenue.data.currency)}</strong>
        <p>{revenue.data.paymentCount} khoản thanh toán · {revenue.data.refundCount} khoản hoàn</p></article>
      <article className="panel summary-item"><span>Tổng đã thu</span><strong>{money(revenue.data.grossMinor, revenue.data.currency)}</strong><small>Hoàn tiền {money(revenue.data.returnedMinor, revenue.data.currency)}</small></article>
      <article className="panel summary-item"><span>Tài khoản Premium đang hoạt động</span><strong>{revenue.data.premium}</strong><small>{revenue.data.users} tài khoản trong hệ thống</small></article>
    </div>}</QueryStatus>
    <section className="panel finance-section"><h2>Cấu hình gói</h2>
      <QueryStatus query={plans}><div className="planning-table-scroll"><table className="planning-table">
        <thead><tr><th scope="col">Gói</th><th scope="col">Giá</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{plans.data?.map(plan => <tr key={plan.code}><th scope="row">{plan.name}</th>
          <td>{money(plan.amountMinor, plan.currency)}{plan.durationMonths > 0 ? ' / ' + plan.durationMonths + ' tháng' : ''}</td>
          <td>{plan.listed ? 'Đang hiển thị' : 'Đã ẩn'}</td>
          <td>{editingAllowed && plan.purchasable && <button className="inline-link" type="button" onClick={() => setEditor(plan)}>Sửa giá và hiển thị</button>}</td>
        </tr>)}</tbody>
      </table></div></QueryStatus>
    </section>
    <BillingManagement key={dataSet} dataSet={dataSet} plans={plans.data ?? []} editingAllowed={editingAllowed} done={done} />
    <section className="panel finance-section"><div className="section-line"><h2>Đơn thanh toán</h2>
      <label>Trạng thái<select className="input" value={state ?? ''} onChange={event => { setBefore(undefined); setState((event.target.value || undefined) as PaymentState | undefined); }}>
        <option value="">Tất cả</option><Options labels={paymentNames} /></select></label>
    </div>
      <form className="finance-filter" onSubmit={event => { event.preventDefault(); setOrderSearch(valueOf(new FormData(event.currentTarget), 'search')); setBefore(undefined); }}><label>Tìm thanh toán<Input name="search" maxLength={100} placeholder="Email, tên hoặc mã đơn" /></label><Button type="submit">Tìm đơn</Button></form>
      <QueryStatus query={orders}>
        {!orders.data?.items.length ? <p className="finance-empty">Chưa có đơn theo bộ lọc.</p> :
          <div className="planning-table-scroll"><table className="planning-table"><thead>
            <tr><th scope="col">Đơn</th><th scope="col">Tài khoản</th><th scope="col">Gói</th><th scope="col">Số tiền</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr>
          </thead><tbody>{orders.data.items.map(order => <tr key={order.id}>
            <th scope="row">#{order.orderCode}<small>{formatDate(order.paidAt ?? order.createdAt)}</small></th>
            <td title={order.userId ?? undefined}>{order.user?.email ?? order.userId?.slice(0, 8) ?? 'Đã xóa'}{order.isDemo && <small>Dữ liệu mẫu</small>}</td>
            <td>{order.planName}</td><td>{money(order.amountMinor, order.currency)}</td>
            <td>{paymentNames[order.state]}{order.refundReference && <small>{order.refundReference}</small>}</td>
            <td>{refundAllowed && order.state === 'PAID' && <button type="button" className="inline-link" onClick={() => setRefund(order)}>Ghi nhận hoàn tiền</button>}</td>
          </tr>)}</tbody></table></div>}
        <div className="finance-actions finance-pagination">
          {before && <Button type="button" className="button-secondary" onClick={() => setBefore(undefined)}>Trang đầu</Button>}
          {orders.data?.nextCursor && <Button type="button" className="button-secondary" onClick={() => setBefore(orders.data?.nextCursor ?? undefined)}>Trang tiếp</Button>}
        </div>
      </QueryStatus>
    </section>
    <section className="panel finance-section"><h2>Nhật ký thanh toán</h2><QueryStatus query={audit}>
      {!audit.data?.length ? <p className="finance-empty">Chưa có hoạt động thanh toán.</p> :
        <ul className="billing-activity">{audit.data.map(item => <li key={item.id}>
          <span>{item.action.startsWith('billing.plan.updated.') ? 'Cập nhật gói · ' + item.action.split('.').at(-1)
            : item.action === 'billing.refund.recorded' ? 'Ghi nhận hoàn tiền'
            : item.action === 'billing.subscription.granted' ? 'Cấp quyền gói thủ công'
            : item.action === 'billing.subscription.revoked' ? 'Thu hồi kỳ đăng ký'
            : item.action === 'billing.payment.confirmed' ? 'Xác nhận thanh toán' : item.action}</span>
          <small>{formatDate(item.createdAt)}{item.actorId ? ' · ' + item.actorId.slice(0, 8) : ''}</small>
        </li>)}</ul>}
    </QueryStatus></section>
    {editor && <PlanEditor plan={editor} close={() => setEditor(undefined)} done={done} />}
    {refund && <RefundEditor order={refund} close={() => setRefund(undefined)} done={done} />}
  </>;
}

export default function BillingAdminPage() {
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  const permissions = account.data?.permissions ?? [];
  return <QueryStatus query={account}>
    {permissions.includes('BILLING_READ') ?
      account.data?.mfaEnabled
        ? <BillingAdminView editingAllowed={permissions.includes('BILLING_WRITE')} refundAllowed={permissions.includes('BILLING_REFUND')} />
        : <div className="panel finance-empty">Bật xác thực hai lớp để truy cập trang quản trị. <Link className="inline-link" href="/account#bao-mat">Cài đặt bảo mật</Link></div>
      : <div className="panel finance-empty">Tài khoản thiếu quyền quản trị thanh toán.</div>}
  </QueryStatus>;
}
