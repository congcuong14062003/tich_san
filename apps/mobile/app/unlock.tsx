import { useState } from 'react';
import { Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Login } from '../src/login';
import { errorLabel, useMobile } from '../src/session-provider';
import { Action, Banner, Body, Card, Screen, color } from '../src/ui';

export default function Unlock() {
  const app = useMobile();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const unlock = async () => {
    setBusy(true); setError('');
    try { await app.unlock(); } catch (failure) { setError(errorLabel(failure)); } finally { setBusy(false); }
  };
  const reset = () => Alert.alert('Xóa dữ liệu trên thiết bị?', 'Các thay đổi chưa đồng bộ trên máy này sẽ bị xóa.', [
    { text: 'Quay lại', style: 'cancel' }, { text: 'Xóa dữ liệu', style: 'destructive', onPress: () => void app.reset().catch(failure => setError(errorLabel(failure))) },
  ]);

  return <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }}>
    {app.phase === 'guest' ? <Login /> : <Screen title={app.phase === 'loading' ? 'TichSan' : 'Mở khóa TichSan'}>
      {app.phase === 'loading' ? <Body muted>Đang tải dữ liệu trên thiết bị…</Body> : <Card>
        {(error || app.message) && <Banner>{error || app.message}</Banner>}
        <Action title={busy ? 'Đang mở khóa…' : 'Mở khóa bằng sinh trắc học'} disabled={busy} onPress={() => void unlock()} />
        <Action title="Xóa dữ liệu cục bộ" secondary disabled={busy} onPress={reset} />
      </Card>}
    </Screen>}
  </SafeAreaView>;
}
