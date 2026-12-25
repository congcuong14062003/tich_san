'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { api, advancedApi } from '@tichsan/api-client';
import type { Workspace } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { FinanceTitle, QueryStatus, financeError } from '../finance-ui';

function Family({ space }: { space: Workspace }) {
  const query = useQuery({ queryKey: ['family-members', space.id], queryFn: () => advancedApi.members(space.id) });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'MEMBER' | 'VIEWER'>('VIEWER');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); await query.refetch(); } catch (failure) { setError(financeError(failure)); } finally { setBusy(false); }
  }
  return <section className="panel finance-section"><h2>{space.name}</h2><p>Chọn gia đình trong trang ví, giao dịch, tài sản hoặc mục tiêu để sử dụng dữ liệu chung.</p>
    <Link href="/wallets" className="inline-link">Mở ví và chọn gia đình</Link>
    {error && <p role="alert" className="message error">{error}</p>}
    <QueryStatus query={query}>{query.data?.members.map(member => <article className="workspace-card" key={member.userId}>
      <div><strong>{member.user.profile?.name ?? member.user.email}</strong><p>{member.user.email} · {member.role === 'OWNER' ? 'Chủ gia đình' : member.role === 'VIEWER' ? 'Chỉ xem' : 'Có thể ghi'}</p></div>
      {space.role === 'OWNER' && member.role !== 'OWNER' && <>
        <Button disabled={busy} onClick={() => void run(() => advancedApi.changeRole(space.id, member.userId, member.role === 'VIEWER' ? 'MEMBER' : 'VIEWER'))}>
          {member.role === 'VIEWER' ? 'Cho phép ghi' : 'Chuyển sang chỉ xem'}</Button>
        <Button disabled={busy} onClick={() => { if (window.confirm('Thu hồi quyền truy cập của thành viên này?')) void run(() => advancedApi.removeMember(space.id, member.userId)); }}>Xóa khỏi nhóm</Button>
      </>}
    </article>)}</QueryStatus>
    {space.role === 'OWNER' && <>
      <form onSubmit={event => { event.preventDefault(); void run(async () => {
        const invite = await advancedApi.invite(space.id, email, role); setToken(invite.token ?? ''); setEmail('');
      }); }} className="finance-section">
        <h3>Mời thành viên</h3>
        <label>Email<Input value={email} onChange={event => setEmail(event.target.value)} type="email" required /></label>
        <label>Quyền<select className="input" value={role} onChange={event => setRole(event.target.value as 'MEMBER' | 'VIEWER')}><option value="VIEWER">Chỉ xem</option><option value="MEMBER">Có thể ghi</option></select></label>
        <Button disabled={busy} className="button-green">Tạo mã mời</Button>
      </form>
      {token && <div className="message field-stack"><p>Gửi mã này cho đúng người được mời. Mã hết hạn sau 72 giờ.</p><Input readOnly value={token} aria-label="Mã mời" /><Button className="button-secondary" onClick={() => void navigator.clipboard.writeText(token).catch(() => setError('Hãy chọn và sao chép mã mời.'))}>Sao chép mã</Button></div>}
      {query.data?.invitations.map(invite => <p key={invite.id}>{invite.email} · {invite.role} · {new Date(invite.expiresAt).toLocaleString('vi-VN')} <Button disabled={busy} onClick={() => void run(() => advancedApi.revokeInvite(space.id, invite.id))}>Thu hồi lời mời</Button></p>)}
    </>}
  </section>;
}

export default function Page() {
  const client = useQueryClient();
  const spaces = useQuery({ queryKey: ['workspaces'], queryFn: api.workspaces });
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); await client.invalidateQueries({ queryKey: ['workspaces'] }); } catch (failure) { setError(financeError(failure)); } finally { setBusy(false); }
  }
  return <><FinanceTitle title="Tài chính gia đình" note="Các ví và tài sản được tạo trong gia đình thuộc không gian chung. Dữ liệu cá nhân nằm trong không gian cá nhân của mỗi người." />
    {error && <p role="alert" className="message error">{error}</p>}
    <QueryStatus query={spaces}>{spaces.data?.filter(space => space.kind === 'FAMILY').map(space => <Family key={space.id} space={space} />)}</QueryStatus>
    {!spaces.data?.some(space => space.kind === 'FAMILY' && space.role === 'OWNER') && <form className="panel finance-section" onSubmit={event => { event.preventDefault(); void run(() => advancedApi.createFamily(name)); }}>
      <h2>Tạo gia đình</h2><p>Gói Premium Gia đình cho phép tạo một gia đình với hạn mức mặc định 5 người, gồm chủ gia đình và lời mời đang chờ.</p>
      <label>Tên gia đình<Input value={name} onChange={event => setName(event.target.value)} required maxLength={100} /></label><Button disabled={busy} className="button-green">Tạo gia đình</Button>
    </form>}
    <form className="panel finance-section" onSubmit={event => { event.preventDefault(); void run(async () => { await advancedApi.accept(token.trim()); setToken(''); }); }}>
      <h2>Tham gia bằng mã mời</h2><label>Mã mời<Input value={token} onChange={event => setToken(event.target.value)} required /></label><Button disabled={busy} className="button-secondary">Tham gia gia đình</Button>
    </form>
  </>;
}
