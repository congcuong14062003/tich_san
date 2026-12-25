'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BookOpen, Calculator, ChartPie, CreditCard, Gem, Landmark, LayoutGrid, LogOut, Moon, Settings2, ShieldCheck, Sun, Target, TrendingUp, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@tichsan/api-client';
import { Button } from '@tichsan/ui';
import { PersonalHeader } from './personal-ui';
import { GuideBanner, GuideWelcome } from './guide-ui';
import { saveProgress } from './guide-data';
import { Brand } from '../brand';
import { errorText } from '../messages';

export function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const account = useQuery({ queryKey: ['account'], queryFn: api.account });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (account.error instanceof ApiError && account.error.status === 401) router.replace('/auth/login');
  }, [account.error, router]);

  function toggleTheme() {
    const next = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    localStorage.setItem('tichsan-theme', next ? 'dark' : 'light');
    setDark(next);
  }

  async function logout() {
    setPending(true);
    setError('');
    try { await api.logout(); saveProgress(null); queryClient.clear(); router.replace('/auth/login'); }
    catch (failure) { setError(errorText(failure)); }
    finally { setPending(false); }
  }

  return <div className="app-shell">
    <aside className="sidebar"><Brand />
      <nav aria-label="Không gian làm việc">
        {[
          { href: '/dashboard', label: 'Tổng quan', icon: LayoutGrid },
          { href: '/guide', label: 'Hướng dẫn sử dụng', icon: BookOpen },
          { href: '/wallets', label: 'Ví và tài khoản', icon: WalletCards },
          { href: '/transactions', label: 'Giao dịch', icon: ArrowLeftRight },
          { href: '/cashflow', label: 'Dòng tiền thông minh', icon: TrendingUp },
          { href: '/budgets', label: 'Ngân sách', icon: Calculator },
          { href: '/recurring', label: 'Giao dịch định kỳ', icon: ArrowLeftRight },
          { href: '/assets', label: 'Tài sản', icon: Gem },
          { href: '/debts', label: 'Vay và cho vay', icon: Landmark },
          { href: '/portfolios', label: 'Danh mục đầu tư', icon: ChartPie },
          { href: '/savings', label: 'Kế hoạch tích sản', icon: TrendingUp },
          { href: '/goals', label: 'Mục tiêu tài chính', icon: Target },
          { href: '/calculators', label: 'Công cụ tính', icon: Calculator },
          { href: '/fire', label: 'Tự do tài chính', icon: TrendingUp },
          { href: '/family', label: 'Gia đình', icon: WalletCards },
          { href: '/reports', label: 'Báo cáo nâng cao', icon: ChartPie },
          { href: '/assistant', label: 'Trợ lý AI', icon: Calculator },
          { href: '/billing', label: 'Gói và thanh toán', icon: CreditCard },
          ...(account.data?.permissions.includes('BILLING_READ') ? [{ href: '/admin/billing', label: 'Quản trị thanh toán', icon: ShieldCheck }] : []),
          { href: '/account', label: 'Tài khoản', icon: Settings2 },
        ].map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href || (pathname === '/workspace' && href === '/dashboard') ? 'page' : undefined}><Icon size={18} aria-hidden /><span>{label}</span></Link>)}
      </nav>
      <Button type="button" className="logout" disabled={pending} onClick={logout}><LogOut size={17} aria-hidden /> {pending ? 'Đang đăng xuất…' : 'Đăng xuất'}</Button>
    </aside>
    <div className="app-content">
      <header className="app-header">
        <span>Không gian của bạn</span><div>{account.isSuccess && <PersonalHeader />}<button type="button" className="theme-toggle" onClick={toggleTheme} aria-label="Đổi giao diện sáng hoặc tối">{dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}</button><span className="avatar" aria-hidden>{account.data?.profile.name.slice(0, 1).toLocaleUpperCase('vi') || 'T'}</span></div>
      </header>
      <main id="main" className="app-main">
        {account.isSuccess && <GuideBanner />}
        {account.isSuccess && (pathname === '/dashboard' || pathname === '/workspace') && <GuideWelcome />}
        {account.data?.isDemo && <p className="message finance-notice" role="note">Tài khoản mẫu staging · Số dư, giao dịch và giá tham chiếu trong không gian này là dữ liệu thử.</p>}
        {error && <p className="message error" role="alert">{error}</p>}
        {account.isPending && <div role="status" className="skeleton">Đang tải tài khoản…</div>}
        {account.isError && <div className="message error" role="alert">{errorText(account.error)} <button type="button" className="inline-link" onClick={() => void account.refetch()}>Thử lại</button></div>}
        {account.isSuccess && children}
      </main>
    </div>
  </div>;
}
