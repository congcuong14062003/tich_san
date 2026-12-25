'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { planningApi } from '@tichsan/api-client';
import type { ContributionFrequency, Currency, Plan, PlanDetails, SavingsKind } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, CurrencyField, dateLabel, Editor, FinanceScreen, FinanceTitle, money, Options, QueryStatus, toMinor, today, useFinanceChanges, valueOf } from '../finance-ui';
import { ContributionEditor, Progress, ProjectionTable, rateField, readRate, shiftedDay } from '../planning-ui';

const kinds: Record<SavingsKind, string> = { STOCK: 'Cổ phiếu', GOLD: 'Vàng', ETF: 'ETF', BANK: 'Tiết kiệm ngân hàng', REAL_ESTATE: 'Bất động sản', CUSTOM: 'Tự định nghĩa' };
const frequencies: Record<ContributionFrequency, string> = { WEEKLY: 'Hàng tuần', MONTHLY: 'Hàng tháng', QUARTERLY: 'Hàng quý', YEARLY: 'Hàng năm' };

function PlanEditor({ workspace, plan, close, done }: { workspace: string; plan?: Plan; close: () => void; done: (message: string) => Promise<void> }) {
  const [currency, setCurrency] = useState<Currency>(plan?.currency ?? 'VND');
  const api = planningApi(workspace);
  return <Editor title={plan ? 'Sửa kế hoạch' : 'Tạo kế hoạch tích sản'} onClose={close} onSave={async data => {
    const details: PlanDetails = {
      name: valueOf(data, 'name'), kind: valueOf(data, 'kind') as SavingsKind,
      frequency: valueOf(data, 'freq') as ContributionFrequency,
      periodicMinor: toMinor(valueOf(data, 'periodic'), currency), targetMinor: toMinor(valueOf(data, 'target'), currency),
      startsOn: valueOf(data, 'start'), endsOn: valueOf(data, 'end'),
      annualBps: readRate(valueOf(data, 'annual'), -9900), lowBps: readRate(valueOf(data, 'low'), -9900),
      highBps: readRate(valueOf(data, 'high'), -9900), inflationBps: readRate(valueOf(data, 'inflation')),
    };
    if (plan) await api.updatePlan(plan.id, { ...details, archived: data.get('archive') === 'on' });
    else await api.createPlan({ ...details, currency, initialMinor: toMinor(valueOf(data, 'initial'), currency) });
    await done(plan ? 'Đã cập nhật kế hoạch.' : 'Đã tạo kế hoạch.');
  }}>
    <label>Tên kế hoạch<Input name="name" maxLength={100} defaultValue={plan?.name} required /></label>
    <div className="form-grid">
      <label>Loại kế hoạch<select className="input" name="kind" defaultValue={plan?.kind ?? 'ETF'}><Options labels={kinds} /></select></label>
      <label>Tần suất<select className="input" name="freq" defaultValue={plan?.frequency ?? 'MONTHLY'}><Options labels={frequencies} /></select></label>
    </div>
    {!plan && <div className="form-grid"><CurrencyField onChange={setCurrency} /><Amount title="Vốn ban đầu" name="initial" currency={currency} initial="0" /></div>}
    <div className="form-grid"><Amount title="Đóng góp mỗi kỳ" name="periodic" currency={currency} initial={plan?.periodicMinor} />
      <Amount title="Mục tiêu tích sản" name="target" currency={currency} initial={plan?.targetMinor} /></div>
    <div className="form-grid"><label>Ngày bắt đầu<Input name="start" type="date" defaultValue={plan?.startsOn.slice(0, 10) ?? today()} required /></label>
      <label>Ngày kết thúc<Input name="end" type="date" defaultValue={plan?.endsOn.slice(0, 10) ?? shiftedDay(today(), 1)} required /></label></div>
    <div className="form-grid">{rateField('Lợi suất cơ sở (%/năm)', 'annual', plan?.annualBps ?? 600)}
      {rateField('Lạm phát (%/năm)', 'inflation', plan?.inflationBps ?? 300)}
      {rateField('Kịch bản thấp (%/năm)', 'low', plan?.lowBps ?? 0)}
      {rateField('Kịch bản cao (%/năm)', 'high', plan?.highBps ?? 900)}</div>
    {plan && <label className="check-field"><input name="archive" type="checkbox" defaultChecked={!!plan.archivedAt} /> Lưu trữ kế hoạch</label>}
  </Editor>;
}

function Projection({ workspace, item, close }: { workspace: string; item: Plan; close: () => void }) {
  const api = planningApi(workspace);
  const query = useQuery({ queryKey: ['finance', workspace, 'projection', item.id], queryFn: () => api.projection(item.id) });
  const data = query.data;
  return <Editor title={'Dự phóng · ' + item.name} onClose={close}>
    <p className="muted">Mô phỏng theo lợi suất và lạm phát đã nhập. Khoản đóng góp được giả định vào cuối kỳ.</p>
    <QueryStatus query={query}>{data && <>
      <div className="planning-metrics">
        <div><span>Kịch bản thấp</span><strong>{money(data.lowMinor, data.currency)}</strong></div>
        <div><span>Cơ sở</span><strong>{money(data.baseMinor, data.currency)}</strong></div>
        <div><span>Kịch bản cao</span><strong>{money(data.highMinor, data.currency)}</strong></div>
      </div>
      <p className="muted">Kỳ cuối {dateLabel(data.lastContributionOn)}. Sức mua theo kịch bản cơ sở {money(data.realMinor, data.currency)}.</p>
      <ProjectionTable rows={data.rows} currency={data.currency} label={period => dateLabel(data.rows.find(row => row.period === period)!.through)} />
    </>}</QueryStatus>
  </Editor>;
}

function Savings({ workspace }: { workspace: string }) {
  const api = planningApi(workspace);
  const query = useQuery({ queryKey: ['finance', workspace, 'savings'], queryFn: api.plans });
  const [editor, setEditor] = useState<Plan | 'new'>();
  const [contribution, setContribution] = useState<Plan>();
  const [projection, setProjection] = useState<Plan>();
  const { notice, done } = useFinanceChanges(workspace);
  return <>
    <FinanceTitle title="Kế hoạch tích sản" note="Theo dõi tiến độ thực tế và mô phỏng ba kịch bản.">
      <Button type="button" className="button-green" onClick={() => setEditor('new')}><Plus size={17} aria-hidden /> Tạo kế hoạch</Button>
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={query}>
      {!query.data?.length && <p className="panel finance-empty">Chưa có kế hoạch tích sản. Tạo kế hoạch đầu tiên để theo dõi các kỳ đóng góp.</p>}
      <div className="finance-cards">{query.data?.map(plan => <article className="panel finance-card" key={plan.id}>
        <div className="finance-card-head"><span className="feature-icon"><TrendingUp size={20} aria-hidden /></span><div>
          <h2>{plan.name}</h2><p className="muted">{kinds[plan.kind]} · {frequencies[plan.frequency]}{plan.archivedAt ? ' · Đã lưu trữ' : ''}</p>
        </div></div>
        <div><p className="finance-value">{money(plan.currentMinor, plan.currency)}</p><p className="muted">Mục tiêu {money(plan.targetMinor, plan.currency)}</p></div>
        <Progress bps={plan.progressBps} label="Tiến độ tích sản" />
        <p className="muted">Kế hoạch đến hôm nay {money(plan.expectedMinor, plan.currency)} · Chênh lệch {money(plan.differenceMinor, plan.currency)}</p>
        {plan.nextContributionOn && <p className="muted">Kỳ tiếp theo {dateLabel(plan.nextContributionOn)}</p>}
        <div className="finance-actions">
          <Button type="button" className="button-secondary" onClick={() => setContribution(plan)}>{plan.archivedAt ? 'Lịch sử đóng góp' : 'Ghi đóng góp'}</Button>
          <Button type="button" className="button-secondary" onClick={() => setProjection(plan)}>Dự phóng</Button>
          <button className="inline-link" type="button" onClick={() => setEditor(plan)}>Sửa kế hoạch</button>
        </div>
      </article>)}</div>
    </QueryStatus>
    {editor && <PlanEditor workspace={workspace} plan={editor === 'new' ? undefined : editor} close={() => setEditor(undefined)} done={done} />}
    {projection && <Projection workspace={workspace} item={projection} close={() => setProjection(undefined)} />}
    {contribution && <ContributionEditor title={'Đóng góp · ' + contribution.name} currency={contribution.currency} active={!contribution.archivedAt}
      queryKey={['finance', workspace, 'planContributions', contribution.id]} load={() => api.planHistory(contribution.id)}
      close={() => setContribution(undefined)} save={async input => {
        await api.contributePlan(contribution.id, input); await done('Đã ghi đóng góp vào kế hoạch.');
      }} />}
  </>;
}

export default function SavingsPage() { return <FinanceScreen>{workspace => <Savings workspace={workspace} />}</FinanceScreen>; }
