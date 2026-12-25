import Link from 'next/link';
import { ArrowRight, Check, Fingerprint, KeyRound, LockKeyhole, ShieldCheck, WalletCards } from 'lucide-react';
import { Brand } from './brand';

const features = [
  { icon: WalletCards, title: 'Không gian riêng', description: 'Tạo tài khoản để mở workspace cá nhân và thiết lập hồ sơ theo cách bạn muốn.' },
  { icon: Fingerprint, title: 'Bảo vệ tài khoản', description: 'Bật xác thực hai lớp và đăng xuất từ xa khỏi thiết bị bạn không còn sử dụng.' },
  { icon: KeyRound, title: 'Quyền kiểm soát dữ liệu', description: 'Tải bản sao dữ liệu cá nhân hoặc xóa tài khoản ngay trong phần cài đặt.' },
];

export default function Landing() {
  return <>
    <header className="topbar"><div className="wrap topbar-inner">
      <Brand />
      <div className="land-nav">
        <Link href="#quyen-kiem-soat" className="desktop-link">Quyền kiểm soát</Link>
        <Link href="/auth/login" className="text-link">Đăng nhập</Link>
        <Link href="/auth/register" className="button button-dark">Tạo tài khoản <ArrowRight size={16} aria-hidden /></Link>
      </div>
    </div></header>
    <main id="main">
      <section className="hero"><div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow"><span /> Quản lý tài chính cá nhân</p>
          <h1>Vững vàng hơn với <em>từng bước tích sản.</em></h1>
          <p className="lede">Bắt đầu với một không gian tài chính của riêng bạn. Thiết lập hồ sơ, bảo vệ tài khoản và giữ quyền kiểm soát dữ liệu ngay từ ngày đầu.</p>
          <div className="hero-actions">
            <Link href="/auth/register" className="button button-green">Bắt đầu miễn phí <ArrowRight size={19} aria-hidden /></Link>
            <Link href="#quyen-kiem-soat" className="text-link">Khám phá TichSan</Link>
          </div>
          <div className="hero-foot"><ShieldCheck size={17} aria-hidden /> Xác minh email và hỗ trợ xác thực hai lớp</div>
        </div>
        <div className="art" aria-hidden="true">
          <div className="art-top"><span><LockKeyhole size={16} /> TichSan</span><span className="art-status"><i /> Không gian cá nhân</span></div>
          <div className="radar"><div className="radar-ring ring-1" /><div className="radar-ring ring-2" /><div className="radar-ring ring-3" /><div className="radar-core"><ShieldCheck strokeWidth={1.45} /></div><div className="radar-dot dot-1" /><div className="radar-dot dot-2" /></div>
          <div className="art-card art-card-one"><span className="art-icon"><Fingerprint size={19} /></span><span><strong>Xác thực hai lớp</strong><small>Bảo mật đăng nhập</small></span><Check className="art-check" size={17} /></div>
          <div className="art-card art-card-two"><span className="art-icon"><WalletCards size={18} /></span><span><strong>Workspace riêng</strong><small>Quyền truy cập cá nhân</small></span></div>
        </div>
      </div></section>
      <section className="features wrap" id="quyen-kiem-soat">
        <div className="section-heading"><h2>Kiểm soát từ ngày đầu</h2><p>Những công cụ thiết yếu để bạn làm chủ tài khoản của mình.</p></div>
        <div className="features-grid">{features.map(({ icon: Icon, title, description }) =>
          <article key={title} className="feature"><div className="feature-icon"><Icon size={21} aria-hidden /></div><h3>{title}</h3><p>{description}</p></article>
        )}</div>
      </section>
    </main>
    <footer className="footer"><div className="wrap"><Brand /><span>Không gian tài chính cá nhân</span></div></footer>
  </>;
}
