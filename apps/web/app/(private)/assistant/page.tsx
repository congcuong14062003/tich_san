'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, advancedApi } from '@tichsan/api-client';
import { Button, Input } from '@tichsan/ui';
import { FinanceTitle, QueryStatus, financeError } from '../finance-ui';

export default function Page() {
  const spaces = useQuery({ queryKey: ['workspaces'], queryFn: api.workspaces });
  const status = useQuery({ queryKey: ['assistant-status'], queryFn: advancedApi.aiStatus });
  const personal = spaces.data?.find(space => space.kind === 'PERSONAL');
  const [question, setQuestion] = useState('');
  const [consent, setConsent] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<{ question: string; id: string }>();
  return <><FinanceTitle title="Trợ lý AI" note="Giải thích tình hình tài chính cá nhân từ số liệu tổng hợp của tháng hiện tại." />
    <QueryStatus query={status}>{status.data && <p className="message">{status.data.available ? 'Đã dùng ' + status.data.used + '/' + status.data.quota + ' lượt trong tháng ' + status.data.month : 'Trợ lý AI chưa được kết nối trong môi trường này.'}</p>}</QueryStatus>
    <form className="panel finance-section" onSubmit={async event => {
      event.preventDefault(); if (!personal) return; setBusy(true); setError('');
      const current = request?.question === question ? request : { question, id: crypto.randomUUID() };
      setRequest(current);
      try { setAnswer((await advancedApi.ask(personal.id, question, consent, current.id)).answer); await status.refetch(); }
      catch (failure) { setError(financeError(failure)); } finally { setBusy(false); }
    }}>
      <label>Câu hỏi<Input value={question} onChange={event => setQuestion(event.target.value)} maxLength={1000} required placeholder="Giải thích dòng tiền tháng này giúp tôi" /></label>
      <label className="check-field"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Tôi đồng ý gửi câu hỏi và tổng thu chi, tài sản, dư nợ theo tiền tệ tới nhà cung cấp OpenAI để phân tích.</label>
      <p className="muted">Trợ lý đọc số liệu tổng hợp và đưa ra giải thích. Các phép tính mục tiêu được thực hiện trong công cụ tính. Mỗi lần gửi mới tiêu thụ một lượt, kể cả khi kết nối nhà cung cấp bị gián đoạn sau khi gửi.</p>
      {error && <p role="alert" className="message error">{error}</p>}
      <div className="finance-actions"><Button className="button-green" disabled={busy || !consent || !status.data?.available || !personal}>{busy ? 'Đang phân tích…' : 'Gửi câu hỏi'}</Button>
    <Button type="button" disabled={busy || !request} onClick={() => { setRequest(undefined); setAnswer(''); setError(''); }}>Bắt đầu lượt mới</Button></div>
    </form>
    {answer && <section className="panel finance-section" aria-live="polite"><h2>Phân tích</h2><p style={{ whiteSpace: 'pre-wrap' }}>{answer}</p></section>}
  </>;
}
