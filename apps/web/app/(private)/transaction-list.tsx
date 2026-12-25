'use client';

import type { FinanceTransaction } from '@tichsan/types';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ReceiptText } from 'lucide-react';
import { dateLabel, entryKinds, money } from './finance-ui';

function amountFor(row: FinanceTransaction) {
  if (row.kind === 'EXPENSE' || row.kind === 'DEBT_PAYMENT' || row.kind === 'INVESTMENT_BUY' || row.kind === 'LOAN_DISBURSEMENT') return '-' + row.amountMinor;
  if (row.kind === 'OPENING' || row.kind === 'ADJUSTMENT') return row.entries[0]?.amountMinor ?? row.amountMinor;
  return row.amountMinor;
}

export function TransactionList({ items, actions, hidden = false }: {
  items: FinanceTransaction[]; actions?: (row: FinanceTransaction) => React.ReactNode; hidden?: boolean;
}) {
  return <ul className="transaction-list">
    {items.map(row => {
      const received = ['INCOME', 'INVESTMENT_SELL', 'INVESTMENT_INCOME', 'LOAN_COLLECTION'].includes(row.kind);
      const Icon = received ? ArrowDownLeft : row.kind === 'TRANSFER' ? ArrowLeftRight : row.kind === 'OPENING' ? ReceiptText : ArrowUpRight;
      const wallets = row.kind === 'TRANSFER'
        ? [row.entries.find(entry => BigInt(entry.amountMinor) < 0n)?.wallet.name, row.entries.find(entry => BigInt(entry.amountMinor) > 0n)?.wallet.name].filter(Boolean).join(' → ')
        : row.entries[0]?.wallet.name;
      return <li key={row.id}>
        <span className={'transaction-icon ' + row.kind.toLowerCase()}><Icon size={17} aria-hidden /></span>
        <div className="transaction-details">
          <strong>{entryKinds[row.kind]}{row.debt ? ' · ' + row.debt.name : row.category && row.kind !== 'TRANSFER' ? ' · ' + row.category : ''}</strong>
          <p className="muted">{[dateLabel(row.occurredOn), wallets, row.note].filter(Boolean).join(' · ')}</p>
          {(row.kind === 'DEBT_PAYMENT' || row.kind === 'LOAN_COLLECTION') && !hidden && <p className="muted">Gốc {money(row.principalMinor ?? '0', row.currency)} · Lãi {money(row.interestMinor ?? '0', row.currency)}</p>}
        </div>
        <div className="transaction-amount">
          <strong>{hidden ? '••••' : (received ? '+' : '') + money(amountFor(row), row.currency)}</strong>
          {actions && <div className="transaction-actions">{actions(row)}</div>}
        </div>
      </li>;
    })}
  </ul>;
}
