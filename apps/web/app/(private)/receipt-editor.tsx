'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financeApi } from '@tichsan/api-client';
import { Button, Input } from '@tichsan/ui';
import { Editor, financeError } from './finance-ui';
export function ReceiptEditor({ workspace, transaction, close }: { workspace: string; transaction: string; close: () => void }) {
  const api = financeApi(workspace);
  const metadata = useQuery({ queryKey: ['finance', workspace, 'receipt', transaction], queryFn: () => api.receiptMeta(transaction) });
  const [preview, setPreview] = useState(''), [error, setError] = useState(''), [pending, setPending] = useState(false);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  return <Editor title="Ảnh hóa đơn" onClose={close} confirm="Lưu ảnh hóa đơn" onSave={async data => {
    const file = data.get('file');
    if (!(file instanceof File) || !file.size) throw new Error('Chọn ảnh PNG, JPEG hoặc WebP.');
    if (file.size > 1024 * 1024) throw new Error('Ảnh tối đa 1 MiB.');
    await api.uploadReceipt(transaction, file); await metadata.refetch();
  }}>
    <p className="muted">Ảnh gắn với giao dịch, tối đa 1 MiB. Chỉ thành viên có quyền trong không gian này được tải ảnh.</p>
    <label>Chọn ảnh<Input name="file" type="file" accept="image/png,image/jpeg,image/webp" /></label>
    {metadata.data && <><p>{metadata.data.filename} · {(metadata.data.byteLength / 1024).toFixed(1)} KiB</p><div className="finance-actions">
      <Button type="button" disabled={pending} onClick={async () => { setPending(true); setError(''); try { const blob = await api.receipt(transaction); setPreview(URL.createObjectURL(blob)); } catch (failure) { setError(financeError(failure)); } finally { setPending(false); } }}>Xem ảnh đã lưu</Button>
      <Button type="button" className="button-danger" disabled={pending} onClick={async () => { setPending(true); setError(''); try { await api.deleteReceipt(transaction); setPreview(''); await metadata.refetch(); } catch (failure) { setError(financeError(failure)); } finally { setPending(false); } }}>Xóa ảnh hóa đơn</Button>
    </div></>}
    {preview && <a href={preview} download={metadata.data?.filename ?? 'receipt.png'} className="inline-link">Tải ảnh hóa đơn</a>}
    {preview && <img src={preview} alt="Ảnh hóa đơn của giao dịch" style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain' }} />}
    {error && <p className="message error" role="alert">{error}</p>}
  </Editor>;
}
