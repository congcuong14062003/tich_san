'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { readProgress, saveProgress, tours, type TourProgress } from './guide-data';

export function GuideBanner() {
  const [progress, setProgress] = useState<TourProgress | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const sync = () => setProgress(readProgress());
    sync();
    window.addEventListener('tichsan-guide-change', sync);
    return () => window.removeEventListener('tichsan-guide-change', sync);
  }, []);
  const tour = tours.find(row => row.id === progress?.id);
  const targetPath = progress && tour ? tour.steps[progress.step][0] : null;
  useEffect(() => {
    if (!targetPath || pathname !== targetPath) { setRect(null); return; }
    let target: Element | null = null;
    let frame = 0;
    const measure = () => {
      if (!target?.isConnected) { setRect(null); return; }
      const box = target.getBoundingClientRect();
      const left = Math.max(0, box.left - 6), top = Math.max(0, box.top - 6);
      const width = Math.min(window.innerWidth, box.right + 6) - left;
      const height = Math.min(window.innerHeight, box.bottom + 6) - top;
      setRect(width > 0 && height > 0 ? { left, top, width, height } : null);
    };
    const find = () => {
      const main = document.querySelector('main#main');
      const found = main?.querySelector('[data-guide-target]') ?? main?.querySelector('.page-title') ?? main?.querySelector('h1') ?? null;
      if (found === target) return;
      if (target) resize.unobserve(target);
      target = found;
      if (target) { resize.observe(target); target.scrollIntoView({ block: 'center', behavior: 'instant' }); measure(); }
      else setRect(null);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    find();
    const observer = new MutationObserver(find);
    const main = document.querySelector('main#main');
    if (main) observer.observe(main, { childList: true, subtree: true });
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect(); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); };
  }, [pathname, targetPath, progress?.step]);
  useEffect(() => {
    if (!progress) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') saveProgress(null); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [progress]);
  if (!progress || !tour) return null;
  const step = tour.steps[progress.step];
  const last = progress.step === tour.steps.length - 1;
  function next() {
    if (!progress || !tour) return;
    if (last) { saveProgress(null); router.push('/guide'); return; }
    const index = progress.step + 1;
    saveProgress({ id: progress.id, step: index });
    router.push(tour.steps[index][0]);
  }
  return createPortal(<>
    {rect && <div className="guide-spotlight" aria-hidden style={rect} />}
    <section className="guide-tooltip" aria-label="Hướng dẫn đang mở" aria-live="polite">
    <div><p className="muted">{tour.title} · Bước {progress.step + 1}/{tour.steps.length}</p>
      <h2>{step[1]}</h2><p>{step[2]}</p>
      {pathname !== step[0] && <Link className="inline-link" href={step[0]}>Đến bước đang hướng dẫn</Link>}
    </div>
    <div className="guide-actions">
      {progress.step > 0 && <button className="button button-secondary" onClick={() => {
        saveProgress({ id: progress.id, step: progress.step - 1 }); router.push(tour.steps[progress.step - 1][0]);
      }}>Quay lại</button>}
      <button className="button button-green" onClick={next}>{last ? 'Hoàn tất' : 'Bước tiếp'}</button>
      <button className="button button-secondary" onClick={() => saveProgress(null)}>Dừng hướng dẫn</button>
    </div>
  </section></>, document.body);
}

export function GuideWelcome() {
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => { setDismissed(localStorage.getItem('tichsan-guide-welcome-dismissed') === 'true'); }, []);
  if (dismissed) return null;
  return <section className="guide-banner" aria-label="Làm quen TichSan">
    <div><h2>Mới dùng TichSan?</h2><p>Chọn hướng dẫn để biết từng chức năng dùng vào việc gì và mở đúng màn hình.</p></div>
    <div className="guide-actions"><Link className="button button-green" href="/guide">Xem hướng dẫn</Link>
      <button className="button button-secondary" onClick={() => { localStorage.setItem('tichsan-guide-welcome-dismissed', 'true'); setDismissed(true); }}>Ẩn</button></div>
  </section>;
}

export function GuidePage() {
  const router = useRouter();
  function start(tour: typeof tours[number]) {
    saveProgress({ id: tour.id, step: 0 });
    router.push(tour.steps[0][0]);
  }
  return <div className="guide-page">
    <div className="page-title"><div><h1>Hướng dẫn sử dụng</h1><p className="muted">Chọn việc bạn muốn làm. TichSan sẽ dẫn bạn qua từng màn hình.</p></div></div>
    <div className="guide-grid">{tours.map(tour => <article className="panel guide-card" key={tour.id}>
      <h2>{tour.title}</h2><p className="muted">{tour.description}</p>
      <details><summary>Các chức năng trong hướng dẫn</summary><ol>{tour.steps.map(([href, title, description]) =>
        <li key={href}><Link className="inline-link" href={href}>{title}</Link><p>{description}</p></li>)}</ol></details>
      <button className="button button-green" onClick={() => start(tour)}>Bắt đầu hướng dẫn</button>
    </article>)}</div>
  </div>;
}
