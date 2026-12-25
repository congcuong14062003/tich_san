import { useState } from 'react';
import { MobileApiError } from '@tichsan/api-client/mobile';
import { errorLabel, useMobile } from './session-provider';
import { Action, Banner, Card, Field, Screen } from './ui';

export function Login({ again = false }: { again?: boolean }) {
  const app = useMobile();
  const [email, setEmail] = useState(app.profile?.account.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [factor, setFactor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    setError('');
    try { await app.signIn({ email, password, code: code.trim() || undefined }); setPassword(''); setCode(''); }
    catch (failure) {
      if (failure instanceof MobileApiError && failure.code === 'MFA_REQUIRED') setFactor(true);
      setError(errorLabel(failure));
    } finally { setBusy(false); }
  }
  const fields = <Card>
    {!app.configured && <Banner>Cần cấu hình địa chỉ API cho bản cài này.</Banner>}
    <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" editable={!again} autoComplete="email" />
    <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
    {factor && <Field label="Mã xác thực hoặc mã khôi phục" value={code} onChangeText={setCode} autoCapitalize="none" autoComplete="one-time-code" />}
    {error && <Banner>{error}</Banner>}
    <Action title={busy ? 'Đang đăng nhập…' : 'Đăng nhập'} onPress={() => void submit()} disabled={busy || !app.configured || !email || !password || (factor && !code)} />
  </Card>;
  if (again) return fields;
  return <Screen title="TichSan" subtitle="Đăng nhập bằng tài khoản TichSan của bạn.">{fields}</Screen>;
}
