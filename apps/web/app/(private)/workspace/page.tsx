'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, LockKeyhole, Settings2, ShieldCheck, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { api } from '@tichsan/api-client';
import { errorText } from '../../messages';

export default function WorkspacePage() {
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  const spaces = useQuery({ queryKey: ['workspaces'], queryFn: api.workspaces });
  return <>
    <div className="workspace-hero"><div><p className="eyebrow"><span /> TichSan</p><h1>Chào {account.data?.profile.name}</h1><p>Quản lý hồ sơ và quyền truy cập vào không gian tài chính của bạn.</p><Link href="/dashboard" className="button button-green workspace-dashboard">Xem tổng quan tài chính <ArrowRight size={17} aria-hidden /></Link></div><ShieldCheck size={95} strokeWidth={1.1} aria-hidden /></div>
    <section aria-labelledby="workspace-list" className="workspace-list">
      <h2 id="workspace-list">Không gian làm việc</h2>
      {spaces.isPending && <div className="skeleton" role="status">Đang tải không gian…</div>}
      {spaces.isError && <p className="message error" role="alert">{errorText(spaces.error)} <button type="button" className="inline-link" onClick={() => void spaces.refetch()}>Thử lại</button></p>}
      {spaces.data?.length === 0 && <p className="muted">Tài khoản chưa có không gian làm việc nào.</p>}
      {spaces.data?.map(space => <article className="panel workspace-card" key={space.id}><span className="feature-icon"><WalletCards size={21} aria-hidden /></span><div><h3>{space.name}</h3><p className="muted">{space.role === 'OWNER' ? 'Chủ sở hữu' : 'Thành viên'}</p></div>{space.kind === 'PERSONAL' && <span className="workspace-tag"><LockKeyhole size={14} aria-hidden /> Riêng tư</span>}</article>)}
    </section>
    <section className="panel workspace-card"><span className="feature-icon"><Settings2 size={21} aria-hidden /></span><div><h2>Bảo mật tài khoản</h2><p className="muted"><CheckCircle2 size={15} aria-hidden /> Email đã xác minh{account.data?.mfaEnabled ? ' · Đã bật xác thực hai lớp' : ''}</p></div><Link href="/account#bao-mat" className="inline-link">Cài đặt <ArrowRight size={15} aria-hidden /></Link></section>
  </>;
}
