import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { money } from '../../src/money';
import { useMobile } from '../../src/session-provider';
import { Action, Banner, Body, Card, Metric, Screen, dateLabel, styles } from '../../src/ui';

export default function Overview() {
  const { data, online, sync, syncing, message } = useMobile();
  const router = useRouter();
  const snapshot = data?.snapshot;
  const ledgerPending = data?.queue.length ?? 0;
  const pending = ledgerPending + (data?.personalQueue?.length ?? 0);
  return <Screen title="Tổng quan" subtitle="Tài sản ròng và dòng tiền trong tháng" refresh={() => void sync()} syncing={syncing}>
    {!online && <Banner>Đang ngoại tuyến. Số liệu lấy từ lần đồng bộ gần nhất.</Banner>}
    {online && message && <Banner>{message}</Banner>}
    {snapshot
      ? <Body muted>Đồng bộ lúc {new Date(snapshot.syncedAt).toLocaleString('vi-VN')}</Body>
      : <Body muted>Kết nối mạng để tải dữ liệu tài khoản lần đầu.</Body>}
    {snapshot?.dashboard.groups.map(group => <Card key={group.currency} tone="green">
      <Metric label={'Tài sản ròng · ' + group.currency} value={money(group.netWorthMinor, group.currency)} dark />
      <View style={styles.row}>
        <Metric label="Tài sản" value={money(group.assetsMinor, group.currency)} dark />
        <Metric label="Nợ còn lại" value={money(group.debtsMinor, group.currency)} dark />
      </View>
    </Card>)}
    {snapshot && snapshot.dashboard.groups.length === 0 && <Card><Body>Chưa có dữ liệu tài chính. Bạn có thể tạo ví trên web.</Body></Card>}
    <Action title="Dòng tiền, ngân sách và 6 hũ" onPress={() => router.push('/finance')} />
    <Action title={'Đồng bộ và bản nháp' + (pending ? ' · ' + pending : '')} secondary onPress={() => router.push('/finance/sync')} />
    <Action title={ledgerPending ? 'Giao dịch · ' + ledgerPending + ' mục cần xử lý' : 'Ghi giao dịch'} onPress={() => router.push('/(tabs)/activity')} />
    {snapshot?.dashboard.groups.map(group => <Card key={group.currency}>
      <Body muted>{dateLabel(snapshot.dashboard.from)} — {dateLabel(snapshot.dashboard.to)}</Body>
      <View style={styles.row}>
        <Metric label="Thu nhập" value={money(group.incomeMinor, group.currency)} />
        <Metric label="Chi tiêu" value={money(group.expensesMinor, group.currency)} />
      </View>
      <Metric label="Dòng tiền ròng" value={money(group.netCashFlowMinor, group.currency)} />
    </Card>)}
  </Screen>;
}
