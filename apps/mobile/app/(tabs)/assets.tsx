import { money } from '../../src/money';
import { useMobile } from '../../src/session-provider';
import { Body, Card, Heading, Screen, dateLabel } from '../../src/ui';

export default function Assets() {
  const { data, sync, syncing } = useMobile();
  const snapshot = data?.snapshot;
  return <Screen title="Ví, tài sản và nợ" refresh={() => void sync()} syncing={syncing}>
    {!snapshot && <Body muted>Kết nối mạng để tải số dư lần đầu.</Body>}
    {snapshot && <>
      <Heading>Ví</Heading>
      {!snapshot.wallets.length && <Body muted>Chưa có ví. Bạn có thể tạo ví trên web.</Body>}
      {snapshot.wallets.map(wallet => <Card key={wallet.id}>
        <Heading>{wallet.name}</Heading><Body>{money(wallet.balanceMinor, wallet.currency)}</Body>
        {wallet.archivedAt && <Body muted>Đã lưu trữ</Body>}
      </Card>)}
      <Heading>Tài sản</Heading>
      {!snapshot.assets.length && <Body muted>Chưa có tài sản.</Body>}
      {snapshot.assets.map(asset => <Card key={asset.id}>
        <Heading>{asset.name}</Heading>
        <Body>{asset.latest ? money(asset.latest.valueMinor, asset.currency) : 'Chưa định giá'}</Body>
        {asset.includedWallet && <Body muted>Đã tính trong ví {asset.includedWallet.name}</Body>}
        {asset.valuationStatus === 'STALE' && <Body muted>Định giá cần cập nhật</Body>}
        {asset.archivedAt && <Body muted>Đã lưu trữ</Body>}
      </Card>)}
      <Heading>Khoản nợ</Heading>
      {!snapshot.debts.length && <Body muted>Chưa có khoản nợ.</Body>}
      {snapshot.debts.map(debt => <Card key={debt.id}>
        <Heading>{debt.name}</Heading><Body>Còn lại {money(debt.remainingMinor, debt.currency)}</Body>
        {debt.dueOn && <Body muted>Đến hạn {dateLabel(debt.dueOn)}</Body>}
        {debt.archivedAt && <Body muted>Đã lưu trữ</Body>}
      </Card>)}
    </>}
  </Screen>;
}
