'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { billingAdminApi } from '@tichsan/api-client';
import type { AdminBillingPlan, AdminSubscription, AdminUser, BillingPlanCode, DataSet } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { formatDate } from '@tichsan/utils';
import { planNames } from '../../billing-ui';
import { Editor, QueryStatus, useRequestId, valueOf } from '../../finance-ui';

const subscriptionNames = { ACTIVE: 'Đang hiệu lực', SCHEDULED: 'Chờ đến kỳ', EXPIRED: 'Đã hết hạn', REVOKED: 'Đã thu hồi' };
function GrantEditor({ user, plans, close, done }: { user: AdminUser; plans: AdminBillingPlan[]; close: () => void; done: (message: string) => Promise<void> }) {
  const requestId = useRequestId();
  return <Editor title={'Cấp Premium · ' + user.email} onClose={close} confirm="Xác nhận cấp quyền" onSave={async data => {
    const payload = { userId: user.id, planCode: valueOf(data, 'plan') as BillingPlanCode,
      days: Number(valueOf(data, 'days')), reason: valueOf(data, 'reason') };
    await billingAdminApi.grant({ ...payload, requestId: requestId(payload) });
    await done('Đã cấp kỳ Premium thủ công. Kỳ mới nối tiếp quyền hiện có và không tạo doanh thu thanh toán.');
  }}>
    <p className="muted">Dùng cho hỗ trợ/khuyến mại. Nếu đang có gói, kỳ mới bắt đầu sau ngày hết hạn hiện tại.</p>
    <label>Gói<select className="input" name="plan">{plans.filter(plan => plan.purchasable).map(plan => <option key={plan.code} value={plan.code}>{plan.name}</option>)}</select></label>
    <label>Số ngày hiệu lực<Input name="days" type="number" min={1} max={366} defaultValue={30} required /></label>
    <label>Lý do cấp quyền<Input name="reason" minLength={4} maxLength={180} required /></label>
  </Editor>;
}
function RevokeEditor({ subscription, close, done }: { subscription: AdminSubscription; close: () => void; done: (message: string) => Promise<void> }) {
  return <Editor title={'Thu hồi · ' + subscription.user.email} onClose={close} danger confirm="Thu hồi quyền gói" onSave={async data => {
    await billingAdminApi.revoke(subscription.id, valueOf(data, 'reason'));
    await done('Đã thu hồi quyền từ kỳ đăng ký được chọn.');
  }}><p className="muted">Thao tác chỉ thu hồi quyền truy cập. Hoàn tiền cần được thực hiện và ghi nhận riêng.</p>
    <label>Lý do thu hồi<Input name="reason" minLength={4} maxLength={180} required /></label>
  </Editor>;
}
export function BillingManagement({ dataSet, plans, editingAllowed, done }: {
  dataSet: DataSet; plans: AdminBillingPlan[]; editingAllowed: boolean; done: (message: string) => Promise<void>;
}) {
  const [search, setSearch] = useState(''), [tier, setTier] = useState<'' | 'FREE' | 'PREMIUM'>('');
  const [peopleAfter, setPeopleAfter] = useState<string>(), [subscriptionAfter, setSubscriptionAfter] = useState<string>();
  const [status, setStatus] = useState<'' | AdminSubscription['status']>('');
  const [grant, setGrant] = useState<AdminUser>(), [revoke, setRevoke] = useState<AdminSubscription>();
  const users = useQuery({ queryKey: ['billing', 'admin', 'users', search, tier, peopleAfter, dataSet],
    queryFn: () => billingAdminApi.users({ search: search || undefined, tier: tier || undefined, after: peopleAfter, dataSet }) });
  const subscriptions = useQuery({ queryKey: ['billing', 'admin', 'subscriptions', search, status, subscriptionAfter, dataSet],
    queryFn: () => billingAdminApi.subscriptions({ search: search || undefined, status: status || undefined, after: subscriptionAfter, dataSet }) });
  return <>
    <section className="panel finance-section"><h2>Người dùng và quyền Premium</h2>
      <form className="finance-filter" onSubmit={event => { event.preventDefault(); setSearch(valueOf(new FormData(event.currentTarget), 'search')); setPeopleAfter(undefined); setSubscriptionAfter(undefined); }}>
        <label>Tìm người dùng<Input name="search" placeholder="Email hoặc tên" maxLength={100} /></label>
        <label>Nhóm người dùng<select className="input" value={tier} onChange={event => { setTier(event.target.value as typeof tier); setPeopleAfter(undefined); }}>
          <option value="">Tất cả</option><option value="FREE">Free hiện tại</option><option value="PREMIUM">Premium đang hiệu lực</option></select></label>
        <Button type="submit">Tìm kiếm</Button>
      </form>
      <QueryStatus query={users}>{users.data?.items.length ? <div className="planning-table-scroll"><table className="planning-table"><thead><tr>
        <th>Người dùng</th><th>Gói hiện tại</th><th>Hết hạn</th><th>Lịch sử</th><th>Thao tác</th></tr></thead><tbody>
        {users.data.items.map(user => <tr key={user.id}><th scope="row">{user.profile?.name ?? user.email}<small>{user.email}{user.isDemo ? ' · Dữ liệu mẫu' : ''}</small></th>
          <td>{planNames[user.planCode]}</td><td>{user.validUntil ? formatDate(user.validUntil) : 'Không giới hạn thời gian'}</td>
          <td>{user._count.paymentOrders} đơn · {user._count.subscriptions} kỳ</td>
          <td>{editingAllowed && <button type="button" className="inline-link" onClick={() => setGrant(user)}>Cấp Premium</button>}</td>
        </tr>)}</tbody></table></div> : <p className="finance-empty">Không có người dùng theo bộ lọc.</p>}</QueryStatus>
      <div className="finance-actions">{peopleAfter && <Button type="button" onClick={() => setPeopleAfter(undefined)}>Về đầu danh sách người dùng</Button>}
        {users.data?.nextCursor && <Button type="button" onClick={() => setPeopleAfter(users.data?.nextCursor ?? undefined)}>Thêm người dùng</Button>}</div>
    </section>
    <section className="panel finance-section"><div className="section-line"><h2>Đăng ký gói</h2>
      <label>Hiệu lực<select className="input" value={status} onChange={event => { setStatus(event.target.value as typeof status); setSubscriptionAfter(undefined); }}>
        <option value="">Tất cả kỳ đăng ký</option>{Object.entries(subscriptionNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label></div>
      <QueryStatus query={subscriptions}>{subscriptions.data?.items.length ? <div className="planning-table-scroll"><table className="planning-table"><thead><tr>
        <th>Người dùng</th><th>Gói / nguồn cấp</th><th>Thời gian</th><th>Hiệu lực</th><th>Thao tác</th></tr></thead><tbody>
        {subscriptions.data.items.map(item => <tr key={item.id}><th scope="row">{item.user.email}<small>{item.user.isDemo ? 'Dữ liệu mẫu' : item.user.profile?.name}</small></th>
          <td>{item.plan.name}<small>{item.source === 'ADMIN' ? 'Cấp thủ công · ' + item.grantReason : 'Đơn #' + item.payment?.orderCode}</small></td>
          <td>{formatDate(item.startsAt)}<small>đến {formatDate(item.endsAt)}</small></td>
          <td>{subscriptionNames[item.status]}{item.revokeReason && <small>{item.revokeReason}</small>}</td>
          <td>{editingAllowed && ['ACTIVE', 'SCHEDULED'].includes(item.status) && <button type="button" className="inline-link" onClick={() => setRevoke(item)}>Thu hồi</button>}</td>
        </tr>)}</tbody></table></div> : <p className="finance-empty">Chưa có kỳ đăng ký theo bộ lọc.</p>}</QueryStatus>
      <div className="finance-actions">{subscriptionAfter && <Button type="button" onClick={() => setSubscriptionAfter(undefined)}>Về đầu đăng ký gói</Button>}
        {subscriptions.data?.nextCursor && <Button type="button" onClick={() => setSubscriptionAfter(subscriptions.data?.nextCursor ?? undefined)}>Thêm kỳ đăng ký</Button>}</div>
    </section>
    {grant && <GrantEditor user={grant} plans={plans} close={() => setGrant(undefined)} done={done} />}
    {revoke && <RevokeEditor subscription={revoke} close={() => setRevoke(undefined)} done={done} />}
  </>;
}
