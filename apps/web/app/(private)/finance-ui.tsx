'use client';

import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { forwardRef, useEffect, useRef, useState, type FormEvent, type ReactNode, type InputHTMLAttributes } from 'react';
import { api, ApiError } from '@tichsan/api-client';
import type { AssetKind, Currency, DebtKind, EntryKind, WalletKind } from '@tichsan/types';
import { Button, Input } from '@tichsan/ui';
import { expressionMinor, editMoneyInput, formatMoneyInput, normalizeMoneyInput, moneyInputCaret } from '@tichsan/utils';
import { errorText } from '../messages';

export const walletKinds: Record<WalletKind, string> = {
  CASH: 'Tiền mặt', BANK: 'Ngân hàng', E_WALLET: 'Ví điện tử', SAVINGS: 'Tiết kiệm',
  INVESTMENT: 'Tài khoản đầu tư', CRYPTO: 'Ví tiền mã hóa', CREDIT: 'Thẻ tín dụng', OTHER: 'Loại khác',
};
export const assetKinds: Record<AssetKind, string> = {
  CASH: 'Tiền mặt', DEPOSIT: 'Tiền gửi', STOCK: 'Cổ phiếu', BOND: 'Trái phiếu', ETF: 'ETF', FUND: 'Chứng chỉ quỹ',
  GOLD: 'Vàng', SILVER: 'Bạc', CRYPTO: 'Tiền mã hóa', REAL_ESTATE: 'Bất động sản', FX: 'Ngoại tệ',
  BUSINESS: 'Tài sản kinh doanh', RECEIVABLE: 'Khoản phải thu', OTHER: 'Loại khác',
};
export const debtKinds: Record<DebtKind, string> = {
  BANK: 'Vay ngân hàng', MORTGAGE: 'Vay mua nhà', AUTO: 'Vay mua xe', PERSONAL: 'Vay cá nhân', OTHER: 'Khoản khác',
};
export const entryKinds: Record<EntryKind, string> = {
  ADJUSTMENT: 'Điều chỉnh đối soát', INCOME: 'Thu nhập', EXPENSE: 'Chi tiêu', TRANSFER: 'Chuyển tiền', OPENING: 'Số dư đầu kỳ', DEBT_PAYMENT: 'Trả nợ',
  INVESTMENT_BUY: 'Mua đầu tư', INVESTMENT_SELL: 'Bán đầu tư', INVESTMENT_INCOME: 'Thu nhập đầu tư',
  LOAN_DISBURSEMENT: 'Cho vay', LOAN_COLLECTION: 'Thu hồi cho vay',
};
const messages: Record<string, string> = {
  BUDGET_LIMIT: 'Gói Free có tối đa 3 ngân sách đang hoạt động mỗi kỳ.',
  TEMPLATE_LIMIT: 'Gói Free có tối đa 3 mẫu ghi nhanh đang hoạt động.',
  BUDGET_EXISTS: 'Danh mục này đã có ngân sách trong kỳ và loại tiền đang chọn.',
  BUDGET_SCOPE: 'Chọn hai ngân sách danh mục cùng kỳ và cùng tiền tệ.',
  BUDGET_FUNDS: 'Ngân sách nguồn không còn đủ hạn mức chưa dùng để chuyển.',
  CATEGORY_EXISTS: 'Đã có danh mục trùng tên và loại.',
  CATEGORY_KIND: 'Loại thu/chi của danh mục không thể thay đổi.',
  CATEGORY_ARCHIVED: 'Mở lại danh mục đã ẩn trước khi dùng.',
  MONEY_EXPRESSION: 'Nhập số tiền hợp lệ như 45k, 1,5tr hoặc 30k + 15k.',
  COMMAND_AMBIGUOUS: 'Chưa hiểu rõ câu lệnh. Hãy ghi rõ số tiền k/tr/VND và thao tác.',
  COMMAND_CURRENCY: 'Câu lệnh hỗ trợ VND; dùng biểu mẫu thường cho ngoại tệ.',
  SMART_QUOTA: 'Đã dùng hết lượt nhập thông minh trong ngày của gói Free.',
  CREDIT_LIMIT: 'Thao tác vượt hạn mức tín dụng hoặc hạn mức thấp hơn dư nợ hiện tại.',
  CREDIT_TERMS: 'Thông tin sao kê và hạn mức chỉ dùng cho ví tín dụng.',
  INSTALLMENT_WALLETS: 'Chọn thẻ tín dụng và một ví trả góp cùng tiền tệ.',
  JAR_TOTAL: 'Tổng tỷ lệ 6 hũ cần bằng 100%.',
  HAS_EXPENSE: 'Hôm nay đã có khoản chi được ghi nhận.',
  ROUTINE_DUE: 'Kỳ này đã được ghi, chưa đến hạn hoặc lịch đã tạm dừng.',
  ROUTINE_ANCHOR: 'Ngày gốc của lịch đã có cần được giữ nguyên. Tạo lịch mới để đổi.',
  RECEIVABLE_AMOUNT: 'Kiểm tra tiền tệ, ngày và số phải thu còn lại.',
  RECEIVABLE_MANAGED: 'Khoản phải thu này được cập nhật qua nghiệp vụ cho vay / thu hồi, không sửa giá trị hoặc liên kết lại vào ví.',
  LOAN_WALLET: 'Chọn ví đang hoạt động, không dùng ví tín dụng để cho vay hoặc thu hồi.',
  LOAN_INPUT: 'Nhập người vay và ngày hẹn trả không sớm hơn ngày cho vay.',
  UNDO_WINDOW: 'Thao tác này chỉ hoàn tác được trong 5 phút và chưa có nghiệp vụ phụ thuộc.',
  UNDO_DEPENDENCY: 'Giao dịch đã được sửa, trả góp hoặc thu hồi nên không thể hoàn tác gộp.',
  GRANT_INPUT: 'Chọn gói Premium và nhập lý do ít nhất 4 ký tự.',
  DATE_INVALID: 'Ngày không hợp lệ.',
  DATE_IN_FUTURE: 'Ngày ghi nhận phải là hôm nay hoặc trước đó.',
  DATE_RANGE: 'Chọn khoảng ngày hợp lệ, tối đa 366 ngày tính đến hôm nay.',
  BALANCE_LIMIT: 'Số dư vượt giới hạn hệ thống.',
  CREDIT_OVERPAYMENT: 'Số tiền trả vượt dư nợ thẻ.',
  FUNDS_INSUFFICIENT: 'Số dư ví không đủ cho thao tác này.',
  WALLET_ARCHIVED: 'Mở lại ví đã lưu trữ trước khi thực hiện.',
  WALLET_LIMIT: 'Bạn có thể dùng tối đa 3 ví đang hoạt động.',
  WALLET_HAS_VALUE: 'Đưa số dư về 0 và xử lý các tài sản liên kết trước khi lưu trữ ví.',
  TRANSFER_TARGET: 'Chọn hai ví khác nhau để chuyển tiền.',
  CURRENCY_MISMATCH: 'Các tài khoản được chọn phải cùng đơn vị tiền tệ.',
  INVALID_ASSET_WALLET: 'Chọn ví tiết kiệm, đầu tư hoặc tiền mã hóa.',
  AMOUNT_POSITIVE: 'Nhập số tiền lớn hơn 0.',
  DEBT_OVERPAYMENT: 'Số tiền gốc vượt số dư nợ còn lại.',
  DEBT_ARCHIVED: 'Mở lại khoản nợ trước khi thực hiện.',
  DEBT_HAS_VALUE: 'Khoản nợ cần được tất toán trước khi lưu trữ.',
  TRANSACTION_KIND_IMMUTABLE: 'Bút toán này không thể sửa hoặc hủy bằng thao tác đã chọn.',
  REQUEST_ALREADY_USED: 'Yêu cầu này đã dùng cho một nội dung khác. Hãy thử lại.',
  ASSET_ARCHIVED: 'Mở lại tài sản để ghi nhận định giá.',
  INVESTMENT_WALLET: 'Chọn ví đầu tư đang hoạt động.',
  PORTFOLIO_WALLET_RESERVED: 'Ví này đã dành riêng cho tiền mặt trong danh mục.',
  PORTFOLIO_WALLET_HAS_ASSETS: 'Ví đang bao gồm tài sản theo dõi thủ công. Hãy đối soát trước khi liên kết.',
  PORTFOLIO_LIMIT: 'Bạn có thể dùng một danh mục đang hoạt động.',
  PORTFOLIO_HAS_POSITIONS: 'Tất toán các vị thế trước khi lưu trữ danh mục.',
  PORTFOLIO_ARCHIVED: 'Mở lại danh mục trước khi cập nhật.',
  HOLDING_EXISTS: 'Mã tài sản này đã có trong danh mục.',
  TARGET_WEIGHTS: 'Tổng tỷ trọng mục tiêu không được vượt 100%.',
  TRADE_ORDER: 'Ngày ghi nhận không thể sớm hơn giao dịch gần nhất của mã này.',
  TRADE_QUANTITY: 'Thu nhập từ cổ tức và lãi không làm thay đổi số lượng nắm giữ.',
  OVERSELL: 'Số lượng bán vượt số lượng đang nắm giữ.',
  PLAN_DATES: 'Khoảng thời gian phải có ít nhất một kỳ đóng góp và không quá 50 năm.',
  SCENARIO_ORDER: 'Lợi suất cơ sở phải nằm giữa hai kịch bản còn lại.',
  CONTRIBUTION_DATE: 'Ngày đóng góp phải nằm trong thời hạn của kế hoạch.',
  TRACKER_ARCHIVED: 'Mở lại kế hoạch hoặc mục tiêu trước khi ghi đóng góp.',
  GOAL_LIMIT: 'Bạn có thể dùng tối đa hai mục tiêu đang hoạt động.',
  GOAL_DUE: 'Ngày mục tiêu mới phải từ hôm nay trở đi.',
  INVALID_CALC_RATE: 'Lãi suất khoản vay phải từ 0% trở lên.',
  CALC_TARGET_REQUIRED: 'Nhập số tiền mục tiêu lớn hơn không.',
  PREMIUM_REQUIRED: 'Gói hiện tại chưa có quyền sử dụng tính năng này.',
  READ_ONLY: 'Bạn đang có quyền chỉ xem trong gia đình.',
  FAMILY_LIMIT: 'Gia đình đã đủ số thành viên và lời mời đang chờ.',
  AI_QUOTA: 'Bạn đã dùng hết số lượt AI trong tháng.',
  AI_UNAVAILABLE: 'Trợ lý AI chưa được cấu hình ở môi trường này.',
  CHECKOUT_UNAVAILABLE: 'Kênh thanh toán chưa được cấu hình cho môi trường này.',
  PLAN_UNAVAILABLE: 'Gói này hiện chưa mở đăng ký.',
  PROVIDER_UNAVAILABLE: 'Chưa kết nối được với payOS. Vui lòng thử lại.',
  PROVIDER_UNVERIFIED: 'Chưa xác minh được phản hồi từ payOS.',
  PROVIDER_MISMATCH: 'Thông tin thanh toán chưa khớp. Vui lòng kiểm tra lại giao dịch.',
  BILLING_FORBIDDEN: 'Tài khoản thiếu quyền quản trị thanh toán.',
  ADMIN_MFA_REQUIRED: 'Hãy bật xác thực hai lớp trước khi truy cập quản trị thanh toán.',
  REFUND_STATE: 'Chỉ đơn đã xác minh thanh toán mới có thể được ghi nhận hoàn tiền.',
  REFUND_REFERENCE_USED: 'Mã giao dịch hoàn tiền đã được dùng.',
  REPORT_TOO_LARGE: 'Báo cáo vượt giới hạn 10.000 giao dịch. Hãy chọn khoảng ngày ngắn hơn.',
};

export function financeError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.body.code && messages[error.body.code]) return messages[error.body.code];
    if (error.status === 413) return 'Tệp hoặc yêu cầu vượt dung lượng cho phép. Ảnh hóa đơn tối đa 1 MiB.';
    if (error.status === 415) return 'Chọn ảnh PNG, JPEG hoặc WebP hợp lệ.';
    if (error.status === 404) return 'Không tìm thấy dữ liệu này trong không gian cá nhân.';
  }
  return error instanceof InputError ? error.message : errorText(error);
}

export function today() { return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); }

export function dateLabel(value: string, month = false) {
  const [y, m, d] = value.slice(0, 10).split('-');
  return month ? m + '/' + y : d + '/' + m + '/' + y;
}

export function valueOf(data: FormData, name: string) { return String(data.get(name) ?? '').trim(); }

export class InputError extends Error {}
const precision = (code: Currency) => code === 'USD' || code === 'EUR' ? 2 : 0;

function scaledInteger(raw: string, decimals: number) {
  const match = raw.match(/^(\d+)(?:[.,](\d{1,2}))?$/);
  if (!match || (match[2]?.length ?? 0) > decimals) return null;
  return BigInt(match[1] + (match[2] ?? '').padEnd(decimals, '0'));
}

export function toMinor(raw: string, currency: Currency) {
  raw = normalizeMoneyInput(raw);
  if (currency === 'VND') { try { const parsed = expressionMinor(raw); if (parsed !== null) return parsed; } catch (error) { throw new InputError(error instanceof Error ? error.message : 'Biểu thức không hợp lệ.'); } }
  const decimals = precision(currency);
  const minor = scaledInteger(raw, decimals);
  if (minor === null) {
    throw new InputError(decimals ? 'Nhập số tiền với tối đa 2 chữ số thập phân.' : 'Nhập số tiền nguyên hợp lệ, ví dụ 1.000.000.');
  }
  if (minor > 999999999999999n) throw new InputError('Số tiền vượt giới hạn cho một lần nhập.');
  return minor.toString();
}

export function toBasisPoints(raw: string) {
  if (!raw) return null;
  const basisPoints = scaledInteger(raw, 2);
  if (basisPoints === null || basisPoints > 100000n) throw new InputError('Nhập lãi suất từ 0% đến 1.000%, tối đa 2 chữ số thập phân.');
  return Number(basisPoints);
}

export function decimalValue(minor: string, currency: Currency) {
  const size = precision(currency);
  const signed = minor.startsWith('-');
  const digits = minor.replace(/^-/, '').padStart(size + 1, '0');
  return (signed ? '-' : '') + (size ? digits.slice(0, -size) + '.' + digits.slice(-size) : digits);
}

export function money(minor: string, currency: Currency) {
  const [whole, fraction] = decimalValue(minor, currency).replace(/^-/, '').split('.');
  const parts = new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).formatToParts(BigInt(whole));
  return (minor.startsWith('-') ? '−' : '') + parts.map(part => part.type === 'fraction' ? fraction : part.value).join('');
}

export function CurrencyField({ initial = 'VND', onChange }: { initial?: Currency; onChange: (code: Currency) => void }) {
  return <label>Tiền tệ<select name="currency" className="input" defaultValue={initial} onChange={event => onChange(event.target.value as Currency)}>
    {(['VND', 'USD', 'EUR', 'JPY'] as const).map(code => <option key={code}>{code}</option>)}
  </select></label>;
}

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onInput' | 'onChange' | 'type'> & {
  currency: Currency; allowFraction?: boolean; value?: string; defaultValue?: string; onValueChange?: (value: string) => void;
};
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput({ currency, allowFraction, value, defaultValue = '', onValueChange, ...props }, ref) {
  const formatCurrency = allowFraction ? 'USD' : currency;
  const initialText = formatMoneyInput(defaultValue, formatCurrency);
  const displayed = value === undefined ? undefined : formatMoneyInput(value, formatCurrency);
  const previous = useRef(displayed ?? initialText);
  useEffect(() => { if (displayed !== undefined) previous.current = displayed; }, [displayed]);
  return <Input {...props} ref={ref} type="text" value={displayed} defaultValue={displayed === undefined ? initialText : undefined}
    onInput={event => {
      const field = event.currentTarget, raw = field.value, caret = field.selectionStart ?? raw.length;
      const formatted = editMoneyInput(previous.current, raw, formatCurrency);
      field.value = formatted; previous.current = formatted;
      const position = moneyInputCaret(raw, caret, formatted);
      field.setSelectionRange(position, position);
      onValueChange?.(formatted);
    }} />;
});

export function Amount({ title, name, currency, initial, required = true }: {
  title: string; name: string; currency: Currency; initial?: string; required?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <label>{title} ({currency})<MoneyInput currency={currency} aria-label={title + ' (' + currency + ')'} ref={input} name={name} defaultValue={initial === undefined ? '' : decimalValue(initial, currency).replace('.', ',')}
    inputMode={precision(currency) ? 'decimal' : 'text'} placeholder={currency === 'VND' ? 'Ví dụ 45k hoặc 30k + 15k' : precision(currency) ? '0,00' : '0'} maxLength={64} required={required} />
    {currency === 'VND' && <span className="amount-chips">{['45000', '450000', '4500000'].map(amount => <button type="button" key={amount} onClick={() => { if (input.current) { input.current.value = amount; input.current.dispatchEvent(new Event('input', { bubbles: true })); } }}>{money(amount, currency)}</button>)}</span>}</label>;
}

export function Options<T extends string>({ labels, omit = [] }: { labels: Record<T, string>; omit?: T[] }) {
  return <>{(Object.keys(labels) as T[]).filter(key => !omit.includes(key)).map(key => <option key={key} value={key}>{labels[key]}</option>)}</>;
}

export function QueryStatus({ query, children }: { query: UseQueryResult; children?: ReactNode }) {
  if (query.isPending) return <div className="skeleton" role="status">Đang tải dữ liệu…</div>;
  if (query.isError) return <p className="message error" role="alert">{financeError(query.error)} <button type="button" className="inline-link" onClick={() => void query.refetch()}>Thử lại</button></p>;
  return <>{children}</>;
}

export function FinanceScreen({ children }: { children: (id: string) => ReactNode }) {
  const spaces = useQuery({ queryKey: ['workspaces'], queryFn: api.workspaces });
  const [selected, setSelected] = useState('');
  const personal = spaces.data?.find(space => space.id === selected) ?? spaces.data?.find(space => space.kind === 'PERSONAL' && space.role === 'OWNER');
  return <QueryStatus query={spaces}>{spaces.data && spaces.data.length > 1 && <label className="panel finance-section">Không gian tài chính<select className="input" value={personal?.id ?? ''} onChange={event => setSelected(event.target.value)}>{spaces.data.map(space => <option value={space.id} key={space.id}>{space.name} · {space.kind === 'FAMILY' ? 'Gia đình' : 'Cá nhân'} · {space.role}</option>)}</select></label>}{personal ? <div key={personal.id}>{personal.role === 'VIEWER' && <p className="message">Bạn có quyền chỉ xem.</p>}{children(personal.id)}</div> : <p className="panel finance-empty">Tài khoản chưa có không gian tài chính cá nhân.</p>}</QueryStatus>;
}

export function FinanceTitle({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return <div className="page-title finance-title" data-guide-target><div><h1>{title}</h1>{note && <p className="muted">{note}</p>}</div>{children}</div>;
}

export function useFinanceChanges(id: string) {
  const client = useQueryClient();
  const [notice, setNotice] = useState('');
  async function done(message: string) {
    await client.invalidateQueries({ queryKey: ['finance', id] });
    setNotice(message);
  }
  return { notice, done };
}

export function useRequestId() {
  const previous = useRef<{ payload: string; id: string } | null>(null);
  return (input: unknown) => {
    const payload = JSON.stringify(input);
    if (previous.current?.payload !== payload) previous.current = { payload, id: crypto.randomUUID() };
    return previous.current.id;
  };
}

export function Editor({ title, onClose, onSave, children, confirm = 'Lưu', danger = false }: {
  title: string; onClose: () => void; onSave?: (data: FormData) => Promise<void>; children?: ReactNode; confirm?: string; danger?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave) return;
    setError('');
    setPending(true);
    try {
      await onSave(new FormData(event.currentTarget));
      close();
    } catch (failure) { setError(financeError(failure)); }
    finally { setPending(false); }
  }
  return <dialog ref={dialog} className="dialog finance-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!pending) close(); }}>
    <form className="form" onSubmit={submit}>
      <h3>{title}</h3>{children}
      {error && <p className="message error" role="alert">{error}</p>}
      <div className="dialog-actions"><Button type="button" disabled={pending} onClick={close}>Đóng</Button>{onSave && <Button className={danger ? 'button-danger' : 'button-green'} disabled={pending}>{pending ? 'Đang lưu…' : confirm}</Button>}</div>
    </form>
  </dialog>;
}
