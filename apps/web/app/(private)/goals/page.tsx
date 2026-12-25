'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, Target } from 'lucide-react';
import { useState } from 'react';
import { planningApi } from '@tichsan/api-client';
import type { Currency, Goal, GoalDetails, GoalKind } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { Amount, CurrencyField, dateLabel, Editor, FinanceScreen, FinanceTitle, money, Options, QueryStatus, toMinor, today, useFinanceChanges, valueOf } from '../finance-ui';
import { ContributionEditor, Progress, shiftedDay } from '../planning-ui';
import { useBillingAccess } from '../billing-ui';

const kinds: Record<GoalKind, string> = {
  HOME: 'Mua nhà', CAR: 'Mua xe', WEDDING: 'Kết hôn', TRAVEL: 'Du lịch', EMERGENCY: 'Quỹ khẩn cấp',
  EDUCATION: 'Học tập', RETIREMENT: 'Nghỉ hưu', WEALTH: 'Tích lũy tài sản', OTHER: 'Mục tiêu khác',
};

function GoalEditor({ workspace, goal, close, done }: { workspace: string; goal?: Goal; close: () => void; done: (message: string) => Promise<void> }) {
  const [currency, setCurrency] = useState<Currency>(goal?.currency ?? 'VND');
  const api = planningApi(workspace);
  return <Editor title={goal ? 'Sửa mục tiêu' : 'Tạo mục tiêu tài chính'} onClose={close} onSave={async data => {
    const details: GoalDetails = {
      name: valueOf(data, 'name'), kind: valueOf(data, 'kind') as GoalKind,
      targetMinor: toMinor(valueOf(data, 'target'), currency), monthlyMinor: toMinor(valueOf(data, 'monthly'), currency),
      dueOn: valueOf(data, 'due'),
    };
    if (goal) await api.updateGoal(goal.id, { ...details, archived: data.get('archive') === 'on' });
    else await api.createGoal({ ...details, currency, initialMinor: toMinor(valueOf(data, 'initial'), currency) });
    await done(goal ? 'Đã cập nhật mục tiêu.' : 'Đã tạo mục tiêu tài chính.');
  }}>
    <label>Tên mục tiêu<Input name="name" maxLength={100} defaultValue={goal?.name} required /></label>
    <label>Loại mục tiêu<select className="input" name="kind" defaultValue={goal?.kind ?? 'EMERGENCY'}><Options labels={kinds} /></select></label>
    {!goal && <div className="form-grid"><CurrencyField onChange={setCurrency} /><Amount name="initial" title="Đã tích lũy ban đầu" currency={currency} initial="0" /></div>}
    <div className="form-grid"><Amount name="target" title="Số tiền cần đạt" currency={currency} initial={goal?.targetMinor} />
      <Amount name="monthly" title="Dự định góp mỗi tháng" currency={currency} initial={goal?.monthlyMinor ?? '0'} /></div>
    <label>Ngày mục tiêu<Input name="due" type="date" defaultValue={goal?.dueOn.slice(0, 10) ?? shiftedDay(today(), 1)} required /></label>
    {goal && <label className="check-field"><input type="checkbox" name="archive" defaultChecked={!!goal.archivedAt} /> Lưu trữ mục tiêu</label>}
  </Editor>;
}

function Goals({ workspace }: { workspace: string }) {
  const api = planningApi(workspace);
  const query = useQuery({ queryKey: ['finance', workspace, 'goals'], queryFn: api.goals });
  const [editor, setEditor] = useState<Goal | 'new'>();
  const [contribution, setContribution] = useState<Goal>();
  const { notice, done } = useFinanceChanges(workspace);
  const active = query.data?.filter(goal => !goal.archivedAt).length ?? 0;
  const access = useBillingAccess();
  const limit = access.data?.entitlement.features.find(rule => rule.feature === 'GOALS')?.quota;
  return <>
    <FinanceTitle title="Mục tiêu tài chính" note={query.isSuccess ? active + (typeof limit === 'number' ? '/' + limit : '') + ' mục tiêu đang theo dõi' : undefined}>
      <Button type="button" className="button-green" onClick={() => setEditor('new')}><Plus size={17} aria-hidden /> Tạo mục tiêu</Button>
    </FinanceTitle>
    {notice && <p className="message good finance-notice" role="status">{notice}</p>}
    <QueryStatus query={query}>
      {!query.data?.length && <p className="panel finance-empty">Chưa có mục tiêu. Hãy đặt số tiền cần đạt và ngày bạn muốn hoàn thành.</p>}
      <div className="finance-cards">{query.data?.map(goal => <article className="panel finance-card" key={goal.id}>
        <div className="finance-card-head"><span className="feature-icon"><Target size={20} aria-hidden /></span><div>
          <h2>{goal.name}</h2><p className="muted">{kinds[goal.kind]} · {dateLabel(goal.dueOn)}{goal.archivedAt ? ' · Đã lưu trữ' : ''}</p>
        </div></div>
        <div><p className="finance-value">{money(goal.currentMinor, goal.currency)}</p><p className="muted">Mục tiêu {money(goal.targetMinor, goal.currency)}</p></div>
        <Progress bps={goal.progressBps} label="Tiến độ mục tiêu" />
        <ul className="goal-milestones">{goal.milestones.map(milestone => <li className={milestone.reached ? 'milestone-reached' : ''} key={milestone.percent}>
          {milestone.percent}%{milestone.reached && ' · Đạt'}
        </li>)}</ul>
        {goal.remainingMinor === '0' ? <p className="message good">Đã hoàn thành mục tiêu.</p> : <div>
          <p>Còn thiếu {money(goal.remainingMinor, goal.currency)}</p>
          <p className="muted">{goal.monthlyRequiredMinor === null ? 'Đã đến hạn hoặc quá hạn' : 'Cần góp ' + money(goal.monthlyRequiredMinor, goal.currency) + '/tháng để kịp hạn'}</p>
          {goal.estimatedOn && <p className="muted">Dự kiến theo mức góp đã chọn {dateLabel(goal.estimatedOn)}</p>}
        </div>}
        <div className="finance-actions">
          <Button type="button" className="button-secondary" onClick={() => setContribution(goal)}>{goal.archivedAt ? 'Lịch sử đóng góp' : 'Ghi đóng góp'}</Button>
          <button type="button" className="inline-link" onClick={() => setEditor(goal)}>Sửa mục tiêu</button>
        </div>
      </article>)}</div>
    </QueryStatus>
    {editor && <GoalEditor workspace={workspace} goal={editor === 'new' ? undefined : editor} close={() => setEditor(undefined)} done={done} />}
    {contribution && <ContributionEditor title={'Đóng góp · ' + contribution.name} currency={contribution.currency} active={!contribution.archivedAt}
      queryKey={['finance', workspace, 'goalContributions', contribution.id]} load={() => api.goalHistory(contribution.id)}
      close={() => setContribution(undefined)} save={async input => {
        await api.contributeGoal(contribution.id, input); await done('Đã ghi đóng góp vào mục tiêu.');
      }} />}
  </>;
}

export default function GoalsPage() { return <FinanceScreen>{workspace => <Goals workspace={workspace} />}</FinanceScreen>; }
