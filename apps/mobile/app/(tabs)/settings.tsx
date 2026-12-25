import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { errorLabel, useMobile } from '../../src/session-provider';
import { Action, Banner, Body, Card, Heading, Screen } from '../../src/ui';

export default function Settings() {
  const app = useMobile();
  const { profile, online, needsLogin, pushStatus } = app;
  const [push, setPush] = useState<{ available: boolean; registered: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const protectedByBiometric = profile?.mode === 'biometric';

  useEffect(() => {
    if (!online || needsLogin) return;
    let active = true;
    void pushStatus().then(value => { if (active) setPush(value); }).catch(() => {});
    return () => { active = false; };
  }, [online, needsLogin, pushStatus]);

  async function act(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(errorLabel(failure)); }
    finally { setBusy(false); }
  }

  function signOut() {
    const count = app.data?.queue.length ?? 0;
    Alert.alert('Đăng xuất khỏi thiết bị này?', count
      ? count + ' thay đổi chưa đồng bộ hoặc chưa xử lý sẽ bị xóa khỏi thiết bị.'
      : 'Dữ liệu TichSan đã tải xuống sẽ bị xóa khỏi thiết bị.', [
      { text: 'Quay lại', style: 'cancel' },
      { text: 'Đăng xuất', style: 'destructive', onPress: () => void act(app.reset) },
    ]);
  }

  return <Screen title="Cá nhân">
    <Card><Heading>Tài khoản TichSan</Heading><Body>{profile?.account.email}</Body></Card>
    {error && <Banner>{error}</Banner>}
    <Card>
      <Heading>Mở khóa bằng sinh trắc học</Heading>
      <Body muted>{protectedByBiometric ? 'Đang bật cho thiết bị này.' : 'Dùng Face ID hoặc vân tay để mở dữ liệu sau khi rời ứng dụng.'}</Body>
      <Action title={protectedByBiometric ? 'Tắt khóa sinh trắc học' : 'Bật khóa sinh trắc học'}
        disabled={busy} onPress={() => void act(() => app.biometrics(!protectedByBiometric))} />
    </Card>
    <Card>
      <Heading>Thông báo đẩy</Heading>
      <Body muted>{!online ? 'Kết nối mạng để thay đổi cài đặt.' : push?.registered
        ? 'Đang nhận thông báo thay đổi giao dịch từ thiết bị khác.'
        : push?.available ? 'Nhận thông báo khi giao dịch thay đổi trên thiết bị khác.' : 'Thông báo đẩy chưa khả dụng.'}</Body>
      <Action title={push?.registered ? 'Tắt thông báo' : 'Bật thông báo'} disabled={busy || !online || needsLogin || (!push?.available && !push?.registered)}
        onPress={() => void act(async () => { await app.notifications(!push?.registered); setPush(await app.pushStatus()); })} />
    </Card>
    <Action title="Đăng xuất" secondary disabled={busy} onPress={signOut} />
  </Screen>;
}
