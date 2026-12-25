import { View } from 'react-native';
import { money } from '../../src/money';
import { useMobile } from '../../src/session-provider';
import { Body, Card, Heading, Screen, color, dateLabel } from '../../src/ui';

function Progress({ points }: { points: number }) {
  const percent = Math.max(0, Math.min(100, Math.round(points / 100)));
  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}
    style={{ height: 7, borderRadius: 4, backgroundColor: color.soft }}>
    <View style={{ height: 7, width: `${percent}%`, borderRadius: 4, backgroundColor: color.teal }} />
  </View>;
}

export default function Plans() {
  const { data, sync, syncing } = useMobile();
  const snapshot = data?.snapshot;
  return <Screen title="Tích sản và mục tiêu" refresh={() => void sync()} syncing={syncing}>
    {!snapshot && <Body muted>Kết nối mạng để tải kế hoạch và mục tiêu lần đầu.</Body>}
    {snapshot && <>
      <Heading>Kế hoạch tích sản</Heading>
      {!snapshot.plans.length && <Body muted>Chưa có kế hoạch tích sản.</Body>}
      {snapshot.plans.map(plan => <Card key={plan.id}>
        <Heading>{plan.name}</Heading>
        <Body>{money(plan.currentMinor, plan.currency)} / {money(plan.targetMinor, plan.currency)}</Body>
        <Progress points={plan.progressBps} />
        {plan.nextContributionOn && <Body muted>Góp tiếp vào {dateLabel(plan.nextContributionOn)}</Body>}
      </Card>)}
      <Heading>Mục tiêu tài chính</Heading>
      {!snapshot.goals.length && <Body muted>Chưa có mục tiêu tài chính.</Body>}
      {snapshot.goals.map(goal => <Card key={goal.id}>
        <Heading>{goal.name}</Heading>
        <Body>{money(goal.currentMinor, goal.currency)} / {money(goal.targetMinor, goal.currency)}</Body>
        <Progress points={goal.progressBps} /><Body muted>Hạn mục tiêu {dateLabel(goal.dueOn)}</Body>
      </Card>)}
    </>}
  </Screen>;
}
