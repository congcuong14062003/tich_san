ALTER TYPE "EntryKind" ADD VALUE 'LOAN_DISBURSEMENT';
ALTER TYPE "EntryKind" ADD VALUE 'LOAN_COLLECTION';
ALTER TYPE "LedgerAccount" ADD VALUE 'RECEIVABLE';

ALTER TABLE assets ADD COLUMN loan_started_on DATE, ADD COLUMN loan_due_on DATE;
ALTER TABLE transactions ADD COLUMN loan_asset_id UUID;
CREATE UNIQUE INDEX assets_workspace_id_id_currency_key ON assets(workspace_id, id, currency);
CREATE INDEX transactions_workspace_id_loan_asset_id_occurred_on_idx ON transactions(workspace_id, loan_asset_id, occurred_on);
ALTER TABLE transactions ADD CONSTRAINT transactions_workspace_id_loan_asset_id_currency_fkey
  FOREIGN KEY (workspace_id, loan_asset_id, currency) REFERENCES assets(workspace_id, id, currency) ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE assets ADD CONSTRAINT assets_loan_dates_check CHECK (
  loan_started_on IS NULL OR (kind = 'RECEIVABLE' AND included_wallet_id IS NULL AND cost_minor IS NOT NULL AND cost_minor > 0
    AND (loan_due_on IS NULL OR loan_due_on >= loan_started_on))
);
ALTER TABLE transactions DROP CONSTRAINT transaction_debt_breakdown;
ALTER TABLE transactions ADD CONSTRAINT transaction_debt_breakdown CHECK (
  (kind::text = 'DEBT_PAYMENT' AND debt_id IS NOT NULL AND loan_asset_id IS NULL
    AND principal_minor IS NOT NULL AND interest_minor IS NOT NULL
    AND principal_minor >= 0 AND interest_minor >= 0 AND principal_minor + interest_minor = amount_minor)
  OR (kind::text IN ('LOAN_DISBURSEMENT', 'LOAN_COLLECTION') AND debt_id IS NULL AND loan_asset_id IS NOT NULL
    AND principal_minor IS NOT NULL AND interest_minor IS NOT NULL
    AND principal_minor >= 0 AND interest_minor >= 0 AND principal_minor + interest_minor = amount_minor
    AND (kind::text <> 'LOAN_DISBURSEMENT' OR (principal_minor > 0 AND interest_minor = 0)))
  OR (kind::text NOT IN ('DEBT_PAYMENT', 'LOAN_DISBURSEMENT', 'LOAN_COLLECTION')
    AND debt_id IS NULL AND loan_asset_id IS NULL AND principal_minor IS NULL AND interest_minor IS NULL)
);
