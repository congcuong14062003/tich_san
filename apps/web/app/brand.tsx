import { TrendingUp } from 'lucide-react';
import Link from 'next/link';

export function Brand() {
  return <Link href="/" className="brand" aria-label="TichSan, trang chủ"><span className="brand-mark"><TrendingUp size={22} aria-hidden /></span><span>Tich<span className="brand-san">San</span></span></Link>;
}
