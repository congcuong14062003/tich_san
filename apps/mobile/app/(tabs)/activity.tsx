import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import type { FinanceTransaction, MobileOperation, MovementInput, MovementKind, Wallet } from '@tichsan/types';
import { Pick } from '../../src/personal-ui';
import { ReceiptEditor } from '../../src/receipt-editor';
import { fromMinor, money, toMinor } from '../../src/money';
import { errorLabel, useMobile } from '../../src/session-provider';
import type { Queued } from '../../src/sync';
import { Action, Banner, Body, Card, Choice, Field, MoneyField, Heading, Screen, dateLabel, styles, today } from '../../src/ui';

const movementKinds = ['INCOME', 'EXPENSE', 'TRANSFER'] as const;
const names: Record<FinanceTransaction['kind'], string> = {
  ADJUSTMENT: 'Điều chỉnh đối soát', INCOME: 'Thu nhập', EXPENSE: 'Chi tiêu', TRANSFER: 'Chuyển tiền',
  OPENING: 'Số dư đầu kỳ', DEBT_PAYMENT: 'Trả nợ', INVESTMENT_BUY: 'Mua đầu tư',
  INVESTMENT_SELL: 'Bán đầu tư', INVESTMENT_INCOME: 'Thu từ đầu tư',
  LOAN_DISBURSEMENT: 'Cho vay', LOAN_COLLECTION: 'Thu hồi cho vay',
};
const editable = (row: FinanceTransaction): row is FinanceTransaction & { kind: MovementKind } =>
  movementKinds.some(kind => kind === row.kind);

type Draft = {
  kind: MovementKind; walletId: string; destination: string; amount: string; date: string;
  categoryId?: string; category: string; note: string; transactionId?: string; replaceRequest?: string;
};
const empty = (): Draft => ({
  kind: 'EXPENSE', walletId: '', destination: '', amount: '', date: today(), category: '', note: '',
});

function Summary({ row }: { row: FinanceTransaction }) {
  return <>
    <View style={styles.row}><Heading>{names[row.kind] ?? row.kind}</Heading><Body>{money(row.kind === 'ADJUSTMENT' ? row.entries.reduce((sum, entry) => sum + BigInt(entry.amountMinor), 0n).toString() : row.amountMinor, row.currency)}</Body></View>
    <Body muted>{dateLabel(row.occurredOn)} · {row.entries.map(entry => entry.wallet.name).join(' / ')}</Body>
    {(row.category || row.note) && <Body>{[row.category, row.note].filter(Boolean).join(' · ')}</Body>}
  </>;
}

const rejection: Record<string, string> = {
  FUNDS_INSUFFICIENT: 'Ví không đủ số dư.',
  WALLET_ARCHIVED: 'Ví đã lưu trữ.',
  CURRENCY_MISMATCH: 'Hai ví cần dùng cùng loại tiền.',
  DATE_INVALID: 'Ngày giao dịch không hợp lệ.',
};

export default function Activity() {
  const app = useMobile();
  const [receiptId, setReceiptId] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const data = app.data;
  const wallets = data?.snapshot?.wallets.filter(wallet => !wallet.archivedAt) ?? [];
  const source = wallets.find(wallet => wallet.id === draft?.walletId);
  const destinations = source ? wallets.filter(wallet => wallet.id !== source.id && wallet.currency === source.currency) : [];
  const queue = data?.queue ?? [];

  function change(fields: Partial<Draft>) {
    setDraft(previous => previous ? { ...previous, ...fields } : previous);
  }

  async function act(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(errorLabel(failure)); }
    finally { setBusy(false); }
  }

  function movementToDraft(movement: MovementInput, currency: Wallet['currency'], extra: Partial<Draft>) {
    setError('');
    setDraft({
      kind: movement.kind, walletId: movement.walletId, destination: movement.destinationWalletId ?? '',
      amount: fromMinor(movement.amountMinor, currency), date: movement.occurredOn.slice(0, 10),
      categoryId: movement.categoryId, category: movement.category ?? '', note: movement.note ?? '', ...extra,
    });
  }

  function edit(row: FinanceTransaction) {
    if (!editable(row)) return;
    const first = row.kind === 'INCOME' ? row.entries[0] : row.entries.find(entry => BigInt(entry.amountMinor) < 0n);
    if (!first) return;
    const destination = row.kind === 'TRANSFER' ? row.entries.find(entry => BigInt(entry.amountMinor) > 0n)?.walletId : undefined;
    movementToDraft({
      kind: row.kind, walletId: first.walletId, destinationWalletId: destination, amountMinor: row.amountMinor,
      occurredOn: row.occurredOn, categoryId: row.categoryId ?? undefined, category: row.category ?? undefined, note: row.note ?? undefined, requestId: '',
    }, row.currency, { transactionId: row.id });
  }

  function editRejected(row: Queued) {
    if (row.operation.action === 'DELETE') return;
    const operation = row.operation;
    const wallet = data?.snapshot?.wallets.find(item => item.id === operation.movement.walletId);
    if (!wallet) return;
    movementToDraft(operation.movement, wallet.currency, {
      replaceRequest: operation.requestId, transactionId: operation.action === 'UPDATE' ? operation.transactionId : undefined,
    });
  }

  async function save() {
    if (!draft || !source) return;
    const day = new Date(draft.date + 'T00:00:00.000Z');
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== draft.date) {
      throw new Error('Nhập ngày giao dịch theo định dạng YYYY-MM-DD.');
    }
    if (draft.kind === 'TRANSFER' && !destinations.some(wallet => wallet.id === draft.destination)) throw new Error('Chọn ví nhận.');
    const requestId = Crypto.randomUUID();
    const movement: MovementInput = {
      kind: draft.kind, walletId: source.id, amountMinor: toMinor(draft.amount, source.currency), occurredOn: draft.date,
      destinationWalletId: draft.kind === 'TRANSFER' ? draft.destination : undefined,
      note: draft.note.trim() || undefined,
      ...(draft.kind !== 'TRANSFER' && draft.categoryId ? { categoryId: draft.categoryId } : { category: draft.kind !== 'TRANSFER' ? draft.category.trim() || undefined : undefined }),
      requestId,
    };
    const operation: MobileOperation = draft.transactionId
      ? { action: 'UPDATE', transactionId: draft.transactionId, movement, requestId }
      : { action: 'CREATE', movement, requestId };
    await app.submit(operation, draft.replaceRequest);
    setDraft(undefined);
  }

  function askDelete(id: string) {
    Alert.alert('Xóa giao dịch?', 'Số dư sẽ được cập nhật khi máy chủ xác nhận.', [
      { text: 'Quay lại', style: 'cancel' },
      { text: 'Xóa giao dịch', style: 'destructive', onPress: () => void act(() =>
        app.submit({ action: 'DELETE', transactionId: id, requestId: Crypto.randomUUID() })) },
    ]);
  }

  function pendingItem(row: Queued) {
    const operation = row.operation;
    const issue = row.issue;
    const label = operation.action === 'CREATE' ? 'Thêm giao dịch' : operation.action === 'UPDATE' ? 'Sửa giao dịch' : 'Xóa giao dịch';
    const movement = operation.action !== 'DELETE' ? operation.movement : undefined;
    const wallet = data?.snapshot?.wallets.find(item => item.id === movement?.walletId);
    return <Card key={operation.requestId}>
      <Heading>{label}</Heading>
      {movement && <Body>{names[movement.kind]} · {wallet ? money(movement.amountMinor, wallet.currency) : movement.amountMinor}
        {movement.note ? ' · ' + movement.note : ''}</Body>}
      {!issue && <Body muted>{row.attempts ? 'Chờ gửi lại khi kết nối khả dụng' : 'Chờ máy chủ xác nhận'}</Body>}
      {issue?.type === 'CONFLICT' && <>
        <Banner>{issue.current ? 'Giao dịch đã được sửa trên thiết bị khác.' : 'Giao dịch gốc đã bị xóa hoặc không còn khả dụng.'}</Banner>
        {issue.current && <><Body muted>Bản hiện tại trên máy chủ</Body><Summary row={issue.current} />
          <Action title={operation.action === 'DELETE' ? 'Xóa bản hiện tại' : 'Áp dụng bản sửa của tôi'}
            disabled={busy} onPress={() => void act(() => app.resolve(operation.requestId, true))} /></>}
        <Action title="Giữ bản máy chủ" secondary disabled={busy} onPress={() => void act(() => app.resolve(operation.requestId, false))} />
      </>}
      {issue?.type === 'REJECTED' && <>
        <Banner>{rejection[issue.code ?? ''] ?? 'Máy chủ từ chối thay đổi. Kiểm tra thông tin trước khi gửi lại.'}</Banner>
        {movement && wallet && <Action title="Sửa bản nháp" secondary disabled={busy} onPress={() => editRejected(row)} />}
        <Action title="Bỏ thay đổi" secondary disabled={busy} onPress={() => void act(() => app.resolve(operation.requestId, false))} />
      </>}
    </Card>;
  }

  return <Screen title="Giao dịch" refresh={() => void app.sync()} syncing={app.syncing}>
    {!app.online && <Banner>Bạn có thể ghi giao dịch ngoại tuyến. Số dư cập nhật sau khi đồng bộ.</Banner>}
    {error && <Banner>{error}</Banner>}
    {receiptId && <ReceiptEditor transactionId={receiptId} close={() => setReceiptId(undefined)} />}
    {!draft && <Action title="Ghi giao dịch" disabled={wallets.length === 0 || busy} onPress={() => {
      setError(''); setDraft({ ...empty(), walletId: wallets[0]?.id ?? '' });
    }} />}
    {wallets.length === 0 && <Body muted>{data?.snapshot ? 'Tạo ví trên web rồi đồng bộ để ghi giao dịch.' : 'Kết nối mạng để tải ví lần đầu.'}</Body>}
    {draft && <Card>
      <Heading>{draft.transactionId ? 'Sửa giao dịch' : 'Ghi giao dịch'}</Heading>
      <View style={styles.choices}>{movementKinds.map(kind => <Choice key={kind} label={names[kind]} selected={draft.kind === kind}
        onPress={() => change({ kind, destination: '', categoryId: undefined, category: '' })} />)}</View>
      <Body muted>{draft.kind === 'TRANSFER' ? 'Ví gửi' : 'Ví'}</Body>
      <View style={styles.choices}>{wallets.map(wallet => <Choice key={wallet.id} label={wallet.name} selected={draft.walletId === wallet.id}
        onPress={() => change({ walletId: wallet.id, destination: '' })} />)}</View>
      {draft.kind === 'TRANSFER' && <>
        <Body muted>{destinations.length ? 'Ví nhận' : 'Cần một ví nhận dùng cùng loại tiền.'}</Body>
        <View style={styles.choices}>{destinations.map(wallet => <Choice key={wallet.id} label={wallet.name} selected={draft.destination === wallet.id}
          onPress={() => change({ destination: wallet.id })} />)}</View>
      </>}
      <MoneyField currency={source?.currency ?? 'VND'} label={source ? 'Số tiền (' + source.currency + ')' : 'Số tiền'} value={draft.amount} onChangeText={amount => change({ amount })} keyboardType="decimal-pad" />
      <Field label="Ngày (YYYY-MM-DD)" value={draft.date} onChangeText={date => change({ date })} maxLength={10} />
      {draft.kind !== 'TRANSFER' && <><Pick label="Danh mục" items={[{ id: '', name: 'Chưa phân loại / nhập tên' }, ...(data?.snapshot?.personal?.categories.filter(row => !row.archived && row.kind === draft.kind) ?? [])]} value={draft.categoryId ?? ''} onChange={categoryId => change({ categoryId: categoryId || undefined, category: '' })} />{!draft.categoryId && <Field label="Tên danh mục mới (tùy chọn)" value={draft.category} onChangeText={category => change({ category })} maxLength={80} />}</>}
      <Field label="Ghi chú" value={draft.note} onChangeText={note => change({ note })} maxLength={500} />
      <Action title="Lưu giao dịch" disabled={busy || !source || !draft.amount} onPress={() => void act(save)} />
      <Action title="Hủy" secondary disabled={busy} onPress={() => { setDraft(undefined); setError(''); }} />
    </Card>}
    {queue.length > 0 && <><Heading>Thay đổi trên thiết bị</Heading>{queue.map(pendingItem)}
      <Action title="Đồng bộ ngay" secondary disabled={!app.online || app.syncing} onPress={() => void app.sync()} />
    </>}
    <Heading>Giao dịch đã đồng bộ</Heading>
    {data?.snapshot?.history.items.length === 0 && <Body muted>Chưa có giao dịch.</Body>}
    {data?.snapshot?.history.items.map(row => {
      const queuedChange = queue.some(item => item.operation.action !== 'CREATE' && item.operation.transactionId === row.id);
      return <Card key={row.id}><Summary row={row} />
        <Action title="Ảnh hóa đơn" secondary disabled={busy} onPress={() => setReceiptId(row.id)} />
        {editable(row) && <View style={styles.choices}>
          <Action title="Sửa" secondary disabled={busy || queuedChange} onPress={() => edit(row)} />
          <Action title="Xóa" secondary disabled={busy || queuedChange} onPress={() => askDelete(row.id)} />
        </View>}
      </Card>;
    })}
    {data?.snapshot?.history.nextCursor && <Body muted>Mở lịch sử trên web để xem các giao dịch cũ hơn.</Body>}
  </Screen>;
}
