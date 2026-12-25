'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Target, Wallet, TrendingUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '@tichsan/api-client';
import { Button, Input } from '@tichsan/ui';
import { Brand } from '../brand';
import { errorText } from '../messages';

const content = {
  login: ['Chào mừng trở lại', 'Đăng nhập để mở không gian cá nhân của bạn.', 'Đăng nhập'],
  register: ['Tạo tài khoản', 'Bắt đầu với không gian riêng trên TichSan.', 'Tạo tài khoản'],
  forgot: ['Quên mật khẩu', 'Nhập email để nhận liên kết đặt lại mật khẩu.', 'Gửi liên kết'],
  reset: ['Đặt lại mật khẩu', 'Chọn mật khẩu mới cho tài khoản của bạn.', 'Đổi mật khẩu'],
  verify: ['Xác minh email', 'Xác minh địa chỉ email để bắt đầu sử dụng TichSan.', 'Xác minh email'],
  resend: ['Gửi lại email xác minh', 'Nhập email bạn đã dùng để đăng ký.', 'Gửi lại email'],
} as const;

export type Mode = keyof typeof content;

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const queries = useQueryClient();
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [mfa, setMfa] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleChallenge, setGoogleChallenge] = useState<{ needsPassword: boolean; needsMfa: boolean } | null>(null);
  const [googleNotice, setGoogleNotice] = useState('');
  const [heading, description, action] = content[mode];
  const tokenMode = mode === 'verify' || mode === 'reset';

  useEffect(() => {
    if (mode !== 'login' && mode !== 'register') return;
    let active = true;
    void fetch('/api/v1/auth/google/status', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then(data => { if (active) setGoogleEnabled(data?.enabled === true); }).catch(() => {});
    const status = new URLSearchParams(window.location.search).get('google');
    if (status === 'confirm') {
      void fetch('/api/v1/auth/google/challenge', { cache: 'no-store' }).then(r => {
        if (!r.ok) throw new Error('Expired');
        return r.json();
      }).then(data => { if (active) setGoogleChallenge(data); })
        .catch(() => { if (active) setGoogleNotice('Phiên xác nhận đã hết hạn. Vui lòng đăng nhập Google lại.'); });
    } else if (status === 'verify') setGoogleNotice('Kiểm tra email để xác minh địa chỉ trước khi tiếp tục với Google.');
    else if (status === 'failed') setGoogleNotice('Không thể đăng nhập Google. Vui lòng thử lại.');
    return () => { active = false; };
  }, [mode]);

  async function completeGoogle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true); setError('');
    try {
      const response = await fetch('/api/v1/auth/google/complete', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: String(data.get('password') || '') || undefined, code: String(data.get('code') || '') || undefined }),
      });
      if (!response.ok) throw new Error('Xác nhận không thành công. Kiểm tra mật khẩu hoặc mã xác thực.');
      queries.clear(); router.replace('/workspace');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Vui lòng thử lại.'); }
    finally { setPending(false); }
  }

  useEffect(() => {
    if (!tokenMode) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    setToken(hash.get('token') ?? '');
    if (hash.has('token')) window.history.replaceState(null, '', window.location.pathname);
  }, [tokenMode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '');
    const password = String(data.get('password') ?? '');
    try {
      switch (mode) {
        case 'login': {
          const code = String(data.get('code') ?? '').trim() || undefined;
          await api.login({ email, password, code });
          queries.clear();
          router.replace('/workspace');
          return;
        }
        case 'register':
          await api.register({ name: String(data.get('name') ?? ''), email, password });
          setSuccess('Kiểm tra hộp thư để xác minh tài khoản. Nếu chưa thấy email, bạn có thể gửi lại.');
          break;
        case 'forgot':
          await api.forgot(email);
          setSuccess('Nếu email thuộc một tài khoản đã xác minh, bạn sẽ nhận được liên kết đặt lại mật khẩu.');
          break;
        case 'resend':
          await api.resend(email);
          setSuccess('Nếu tài khoản cần xác minh, liên kết mới sẽ được gửi vào hộp thư.');
          break;
        case 'reset':
          await api.reset(token ?? '', password);
          setSuccess('Mật khẩu đã được đổi. Hãy đăng nhập lại.');
          break;
        case 'verify':
          await api.verify(token ?? '');
          setSuccess('Email đã được xác minh. Bạn có thể đăng nhập.');
          break;
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.body.code === 'MFA_REQUIRED') setMfa(true);
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return <div className="auth-page">
    <aside className="auth-aside">
      <Brand />
      <div className="auth-aside-copy">
        <p className="eyebrow"><span /> Tài chính trong tầm tay</p>
        <p className="aside-title">An tâm hôm nay.<br /><span>Vững vàng mai sau.</span></p>
        <p className="auth-aside-description">Hiểu dòng tiền, xây thói quen tích lũy và tiến gần hơn đến những điều bạn mong muốn.</p>
        <div className="auth-illustration" aria-hidden="true">
          <div className="auth-illustration-heading"><span><TrendingUp size={17} /> Hành trình tích sản</span><span className="auth-live-dot" /></div>
          <div className="auth-chart"><svg viewBox="0 0 400 120" fill="none"><path d="M0 110H400M0 60H400M0 10H400" stroke="currentColor" strokeOpacity=".12" strokeDasharray="4 6" /><path d="M4 106C42 106 44 78 82 85S137 105 172 64S223 83 265 44S319 62 360 19L394 7" stroke="#9ce5b7" strokeWidth="3" strokeLinecap="round" /><circle cx="394" cy="7" r="5" fill="#c9f5d6" /></svg></div>
          <div className="auth-journey"><span><Wallet size={17} /> Quản lý thu chi</span><span><Target size={17} /> Chạm mục tiêu</span></div>
        </div>
      </div>
      <p className="auth-note"><LockKeyhole size={16} aria-hidden /> Tài khoản và dữ liệu do bạn kiểm soát.</p>
    </aside>
    <main id="main" className="auth-main">
      <div className="auth-mobile-brand"><Brand /></div>
      <Link className="back-link" href={mode === 'login' || mode === 'register' ? '/' : '/auth/login'}><ArrowLeft size={17} aria-hidden /> {mode === 'login' || mode === 'register' ? 'Trang chủ' : 'Về đăng nhập'}</Link>
      <div className="auth-panel">
        <div className="auth-welcome-icon"><ShieldCheck size={24} strokeWidth={1.7} aria-hidden /></div>
        <p className="auth-overline">KHÔNG GIAN CỦA BẠN</p>
        <h1>{googleChallenge ? 'Xác nhận đăng nhập' : heading}</h1><p className="muted">{description}</p>
        {googleNotice && <p className="message" role="status">{googleNotice}</p>}
        {googleEnabled && !googleChallenge && !success && (mode === 'login' || mode === 'register') &&
          <div className="auth-google-section"><a className="button auth-google-button" href="/api/v1/auth/google">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.96-3.38.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.59A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.4 13.92A6 6 0 0 1 6.08 12c0-.67.11-1.32.32-1.92V7.49H3.06A10 10 0 0 0 2 12c0 1.61.39 3.14 1.06 4.51l3.34-2.59Z"/><path fill="#EA4335" d="M12 5.96c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.49l3.34 2.59C7.19 7.72 9.4 5.96 12 5.96Z"/></svg>
            Tiếp tục với Google</a><div className="auth-divider"><span>hoặc dùng email</span></div></div>}
        {googleChallenge ? <form className="form" onSubmit={completeGoogle}>
          <p>Xác nhận để tiếp tục vào tài khoản TichSan hiện có.</p>
          {googleChallenge.needsPassword && <label>Mật khẩu TichSan<Input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required /></label>}
          {googleChallenge.needsMfa && <label>Mã xác thực hoặc mã khôi phục<Input name="code" autoComplete="one-time-code" maxLength={24} required /></label>}
          {error && <p className="message error" role="alert">{error}</p>}
          <Button className="button-green" disabled={pending}>Xác nhận đăng nhập</Button>
          <Link className="inline-link" href="/auth/login">Hủy</Link>
        </form> : success ? <div className="success-state" role="status"><CheckCircle2 aria-hidden /><p>{success}</p><Link className="button button-green" href={mode === 'register' ? '/auth/resend' : '/auth/login'}>{mode === 'register' ? 'Gửi lại email xác minh' : 'Đến đăng nhập'} <ArrowRight size={17} aria-hidden /></Link></div> :
          <form className="form" onSubmit={submit}>
            {mode === 'register' && <label>Họ và tên<Input name="name" autoComplete="name" maxLength={100} placeholder="Tên hiển thị" required /></label>}
            {!tokenMode && <label>Email<span className="auth-input-wrap"><Mail size={18} aria-hidden /><Input type="email" name="email" autoComplete="email" placeholder="ban@example.com" maxLength={254} required /></span></label>}
            {['login', 'register', 'reset'].includes(mode) && <label><span className="auth-label-row"><span>Mật khẩu</span>{mode === 'login' && <Link className="inline-link" href="/auth/forgot">Quên mật khẩu?</Link>}</span><span className="auth-input-wrap"><LockKeyhole size={18} aria-hidden /><Input aria-label="Mật khẩu" name="password" type={showPassword ? 'text' : 'password'} placeholder={mode === 'login' ? 'Nhập mật khẩu của bạn' : 'Tối thiểu 12 ký tự'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={12} maxLength={128} required /><button className="auth-password-toggle" type="button" aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}</button></span>{mode !== 'login' && <small>Tối thiểu 12 ký tự.</small>}</label>}
            {mfa && <label>Mã xác thực hoặc mã khôi phục<Input name="code" autoComplete="one-time-code" maxLength={24} required /></label>}
            {error && <p role="alert" className="message error">{error}</p>}
            {tokenMode && token === '' && <p role="alert" className="message error">Mở liên kết trong email để tiếp tục.</p>}
            <Button className="button-green" disabled={pending || (tokenMode && !token)}>{pending ? 'Đang xử lý…' : action} <ArrowRight size={17} aria-hidden /></Button>
          </form>
        }
        {mode === 'login' && !googleChallenge && <div className="auth-bottom"><p>Chưa có tài khoản? <Link className="inline-link" href="/auth/register">Đăng ký miễn phí <ArrowRight size={14} aria-hidden /></Link></p><Link className="auth-resend" href="/auth/resend">Gửi lại email xác minh</Link></div>}
        {mode === 'register' && !success && <p className="auth-bottom">Đã có tài khoản? <Link className="inline-link" href="/auth/login">Đăng nhập</Link></p>}
      </div>
      <p className="auth-security-note"><LockKeyhole size={13} aria-hidden /> Không gian riêng cho tài chính của bạn</p>
    </main>
  </div>;
}
