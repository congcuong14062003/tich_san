'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Laptop, LockKeyhole, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@tichsan/api-client';
import type { Account, Confirmation } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { formatDate } from '@tichsan/utils';
import { errorText } from '../../messages';

function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function run(action: () => Promise<unknown>, message = '') {
    setPending(true);
    setError('');
    setNotice('');
    try { await action(); setNotice(message); }
    catch (failure) { setError(errorText(failure)); }
    finally { setPending(false); }
  }
  return { pending, run, error, notice };
}

function Status({ action }: { action: ReturnType<typeof useAction> }) {
  return <>
    {action.error && <p className="message error" role="alert">{action.error}</p>}
    {action.notice && <p className="message good" role="status">{action.notice}</p>}
  </>;
}

function Panel({ title, children, icon, id }: { title: string; children: ReactNode; icon: ReactNode; id?: string }) {
  return <section className="panel account-panel" id={id}><h2>{icon}{title}</h2>{children}</section>;
}

function confirmFields(data: FormData): Confirmation {
  return { password: String(data.get('password') ?? ''), code: String(data.get('code') ?? '').trim() || undefined };
}

function PasswordFields({ mfa, change }: { mfa?: boolean; change?: boolean }) {
  return <>
    <label>Mật khẩu hiện tại<Input type="password" name="password" minLength={12} maxLength={128} autoComplete="current-password" required /></label>
    {change && <label>Mật khẩu mới<Input type="password" name="newPassword" minLength={12} maxLength={128} autoComplete="new-password" required /><small>Tối thiểu 12 ký tự.</small></label>}
    {mfa && <label>Mã xác thực hoặc mã khôi phục<Input name="code" autoComplete="one-time-code" maxLength={24} required /></label>}
  </>;
}

function Profile({ account }: { account: Account }) {
  const action = useAction();
  const queries = useQueryClient();
  return <Panel title="Hồ sơ và tùy chọn" icon={<UserRound size={20} aria-hidden />}>
    <form className="form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void action.run(async () => {
        const saved = await api.update({
          name: String(data.get('name') ?? ''),
          locale: data.get('locale') as Account['settings']['locale'],
          currency: data.get('currency') as Account['settings']['currency'],
        });
        queries.setQueryData(['account'], saved);
      }, 'Đã lưu hồ sơ.');
    }}>
      <label>Tên hiển thị<Input name="name" defaultValue={account.profile.name} autoComplete="name" maxLength={100} required /></label>
      <label>Email<Input type="email" value={account.email} readOnly /></label>
      <div className="form-grid">
        <label>Ngôn ngữ ưu tiên<select className="input" name="locale" defaultValue={account.settings.locale}><option value="vi">Tiếng Việt</option><option value="en">English</option></select><small>Giao diện hiện tại dùng tiếng Việt.</small></label>
        <label>Tiền tệ ưu tiên<select className="input" name="currency" defaultValue={account.settings.currency}><option>VND</option><option>USD</option><option>EUR</option><option>JPY</option></select></label>
      </div>
      <Status action={action} /><Button className="button-green" disabled={action.pending}>{action.pending ? 'Đang lưu…' : 'Lưu hồ sơ'}</Button>
    </form>
  </Panel>;
}

function Security({ account }: { account: Account }) {
  const password = useAction();
  const factor = useAction();
  const [secret, setSecret] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const queries = useQueryClient();
  const router = useRouter();

  function changed() {
    void queries.invalidateQueries({ queryKey: ['account'] });
    void queries.invalidateQueries({ queryKey: ['sessions'] });
  }

  return <Panel title="Bảo mật" id="bao-mat" icon={<LockKeyhole size={20} aria-hidden />}>
    {account.hasPassword === false && <p className="message">Tài khoản đang dùng Google. Để đặt mật khẩu TichSan và sử dụng các cài đặt bảo mật bên dưới, hãy mở <a className="inline-link" href="/auth/forgot">Quên mật khẩu</a> và làm theo liên kết gửi qua email.</p>}
    <details className="account-details">
      <summary>Đổi mật khẩu</summary>
      <form className="form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void password.run(async () => {
          await api.changePassword({ ...confirmFields(data), newPassword: String(data.get('newPassword')) });
          queries.clear();
          router.replace('/auth/login');
        });
      }}>
        <p className="muted">Bạn sẽ cần đăng nhập lại trên các thiết bị sau khi đổi mật khẩu.</p>
        <PasswordFields mfa={account.mfaEnabled} change />
        <Status action={password} /><Button className="button-green" disabled={password.pending}>Đổi mật khẩu</Button>
      </form>
    </details>
    <details className="account-details" open={codes.length ? true : undefined}>
      <summary>Xác thực hai lớp <span className="muted">{account.mfaEnabled ? 'Đang bật' : 'Đang tắt'}</span></summary>
      {codes.length > 0 && <div className="message good"><p>Lưu các mã khôi phục ở nơi an toàn. Mỗi mã chỉ dùng được một lần.</p><ul className="recovery-codes">{codes.map(code => <li key={code}><code>{code}</code></li>)}</ul><Button type="button" className="button-secondary" onClick={() => setCodes([])}>Tôi đã lưu mã</Button></div>}
      {account.mfaEnabled ? <form className="form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void factor.run(async () => { await api.disableMfa(confirmFields(data)); setSecret(''); setCodes([]); changed(); }, 'Đã tắt xác thực hai lớp.');
      }}>
        <PasswordFields mfa /><Status action={factor} />
        <Button className="button-secondary" disabled={factor.pending}>Tắt xác thực hai lớp</Button>
      </form> : secret ? <form key="verify" className="form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void factor.run(async () => {
          const result = await api.enableMfa(String(data.get('code')));
          setCodes(result.recoveryCodes);
          setSecret('');
          changed();
        }, 'Đã bật xác thực hai lớp.');
      }}>
        <p className="muted">Thêm khóa bên dưới vào ứng dụng xác thực. Chọn mã theo thời gian (TOTP), 6 chữ số, chu kỳ 30 giây.</p>
        <label>Khóa thiết lập<Input value={secret} readOnly /></label>
        <label>Mã 6 chữ số<Input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required /></label>
        <Status action={factor} /><Button className="button-green" disabled={factor.pending}>Bật xác thực hai lớp</Button>
      </form> : <form key="setup" className="form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void factor.run(async () => { const setup = await api.setupMfa(String(data.get('password'))); setSecret(setup.secret); });
      }}>
        <p className="muted">Dùng ứng dụng xác thực để thêm một lớp bảo vệ khi đăng nhập.</p>
        <PasswordFields /><Status action={factor} />
        <Button className="button-green" disabled={factor.pending}>Thiết lập xác thực hai lớp</Button>
      </form>}
    </details>
  </Panel>;
}

function Devices() {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const action = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState('');
  return <Panel title="Thiết bị đang đăng nhập" icon={<Laptop size={20} aria-hidden />}>
    {sessions.isPending && <div className="skeleton" role="status">Đang tải thiết bị…</div>}
    {sessions.isError && <div className="message error" role="alert">{errorText(sessions.error)} <button className="inline-link" onClick={() => void sessions.refetch()}>Thử lại</button></div>}
    {sessions.data?.length === 0 && <p className="muted">Không có thiết bị đang hoạt động.</p>}
    {sessions.data?.map(session => <div className="device" key={session.id}>
      <div><strong>{session.current ? 'Thiết bị này' : 'Thiết bị khác'}</strong><p title={session.device} className="device-agent">{session.device}</p><small>{formatDate(session.createdAt)}</small></div>
      {!session.current && <Button type="button" className="button-secondary" onClick={() => { setSelected(session.id); dialog.current?.showModal(); }}>Đăng xuất</Button>}
    </div>)}
    <Status action={action} />
    <dialog ref={dialog} className="dialog" aria-labelledby="revoke-title"><form method="dialog" className="form">
      <h3 id="revoke-title">Đăng xuất thiết bị?</h3><p className="muted">Bạn sẽ cần đăng nhập lại trên thiết bị đó.</p>
      <div className="dialog-actions"><Button value="cancel">Hủy</Button><Button className="button-green" disabled={action.pending} onClick={() => void action.run(async () => { await api.revoke(selected); await sessions.refetch(); }, 'Đã đăng xuất thiết bị.')}>Đăng xuất</Button></div>
    </form></dialog>
  </Panel>;
}

function Data({ account }: { account: Account }) {
  const download = useAction();
  const remove = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const queries = useQueryClient();

  return <Panel title="Dữ liệu cá nhân" icon={<Download size={20} aria-hidden />}>
    <p className="muted">Tải hồ sơ, cài đặt, dữ liệu tài chính cá nhân và lịch sử tài khoản ở định dạng JSON.</p>
    <div className="data-actions">
      <Button type="button" className="button-secondary" disabled={download.pending} onClick={() => void download.run(async () => {
        const url = URL.createObjectURL(await api.export());
        const link = document.createElement('a');
        link.href = url;
        link.download = 'tichsan-personal-data.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'Đã tạo bản tải xuống.')}><Download size={16} aria-hidden /> Tải dữ liệu</Button>
      <Button type="button" className="button-danger" onClick={() => dialog.current?.showModal()}>Xóa tài khoản</Button>
    </div>
    <Status action={download} />
    <dialog ref={dialog} className="dialog" aria-labelledby="delete-title"><form className="form" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void remove.run(async () => {
        await api.delete(confirmFields(data));
        dialog.current?.close();
        queries.clear();
        router.replace('/');
      });
    }}>
      <h3 id="delete-title">Xóa tài khoản?</h3><p className="muted">Tài khoản, phiên đăng nhập và không gian cá nhân sẽ bị xóa vĩnh viễn.</p>
      <PasswordFields mfa={account.mfaEnabled} /><Status action={remove} />
      <div className="dialog-actions"><Button type="button" onClick={() => dialog.current?.close()}>Hủy</Button><Button className="button-danger" disabled={remove.pending}>Xóa tài khoản</Button></div>
    </form></dialog>
  </Panel>;
}

export default function AccountPage() {
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  if (!account.data) return null;
  return <><div className="page-title"><h1>Cài đặt tài khoản</h1><p className="muted">Quản lý thông tin cá nhân, thiết bị và quyền bảo mật.</p></div><div className="account-grid"><Profile account={account.data} /><Security account={account.data} /><Devices /><Data account={account.data} /></div></>;
}
