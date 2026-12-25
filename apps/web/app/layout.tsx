import type { Metadata } from 'next';
import { Providers } from './providers';
import './styles.css';
import './auth.css';

export const metadata: Metadata = {
  title: { default: 'TichSan | Quản lý tài chính cá nhân', template: '%s | TichSan' },
  description: 'Không gian riêng để bắt đầu quản lý tài chính và chuẩn bị cho mục tiêu tích sản dài hạn.',
  openGraph: { title: 'TichSan', description: 'Quản lý tài chính cá nhân', locale: 'vi_VN', type: 'website' },
  icons: { icon: '/icon.png' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="vi"><body><a className="skip-link" href="#main">Đến nội dung chính</a><Providers>{children}</Providers></body></html>;
}
