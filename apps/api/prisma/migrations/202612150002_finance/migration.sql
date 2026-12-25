-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('VND', 'USD', 'EUR', 'JPY');

-- CreateEnum
CREATE TYPE "WalletKind" AS ENUM ('CASH', 'BANK', 'E_WALLET', 'SAVINGS', 'INVESTMENT', 'CRYPTO', 'CREDIT', 'OTHER');

-- CreateEnum
CREATE TYPE "EntryKind" AS ENUM ('OPENING', 'INCOME', 'EXPENSE', 'TRANSFER', 'DEBT_PAYMENT');

-- CreateEnum
CREATE TYPE "LedgerAccount" AS ENUM ('WALLET', 'OPENING', 'INCOME', 'EXPENSE', 'DEBT_PRINCIPAL');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('CASH', 'DEPOSIT', 'STOCK', 'BOND', 'ETF', 'FUND', 'GOLD', 'SILVER', 'CRYPTO', 'REAL_ESTATE', 'FX', 'BUSINESS', 'RECEIVABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "DebtKind" AS ENUM ('BANK', 'MORTGAGE', 'AUTO', 'PERSONAL', 'OTHER');

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "WalletKind" NOT NULL,
    "currency" "Currency" NOT NULL,
    "balance_minor" BIGINT NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "kind" "EntryKind" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL,
    "occurred_on" DATE NOT NULL,
    "category" VARCHAR(80),
    "note" VARCHAR(500),
    "request_id" UUID,
    "request_hash" CHAR(64),
    "replaces_id" UUID,
    "debt_id" UUID,
    "principal_minor" BIGINT,
    "interest_minor" BIGINT,
    "voided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_entries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "wallet_id" UUID,
    "account" "LedgerAccount" NOT NULL,
    "currency" "Currency" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "reversing" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "ticker" VARCHAR(32),
    "kind" "AssetKind" NOT NULL,
    "currency" "Currency" NOT NULL,
    "cost_minor" BIGINT,
    "included_wallet_id" UUID,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_prices" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "value_minor" BIGINT NOT NULL,
    "valued_on" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debts" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "DebtKind" NOT NULL,
    "currency" "Currency" NOT NULL,
    "principal_minor" BIGINT NOT NULL,
    "remaining_minor" BIGINT NOT NULL,
    "annual_rate_bps" INTEGER,
    "due_on" DATE,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "debts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wallets_workspace_id_archived_at_idx" ON "wallets"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_workspace_id_id_currency_key" ON "wallets"("workspace_id", "id", "currency");

-- CreateIndex
CREATE INDEX "transactions_workspace_id_occurred_on_id_idx" ON "transactions"("workspace_id", "occurred_on", "id");

-- CreateIndex
CREATE INDEX "transactions_workspace_id_debt_id_idx" ON "transactions"("workspace_id", "debt_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_workspace_id_id_currency_key" ON "transactions"("workspace_id", "id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_workspace_id_request_id_key" ON "transactions"("workspace_id", "request_id");

-- CreateIndex
CREATE INDEX "transaction_entries_workspace_id_transaction_id_reversing_idx" ON "transaction_entries"("workspace_id", "transaction_id", "reversing");

-- CreateIndex
CREATE INDEX "transaction_entries_workspace_id_wallet_id_idx" ON "transaction_entries"("workspace_id", "wallet_id");

-- CreateIndex
CREATE INDEX "assets_workspace_id_archived_at_idx" ON "assets"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "assets_workspace_id_included_wallet_id_idx" ON "assets"("workspace_id", "included_wallet_id");

-- CreateIndex
CREATE UNIQUE INDEX "assets_workspace_id_id_key" ON "assets"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_prices_workspace_id_asset_id_valued_on_key" ON "asset_prices"("workspace_id", "asset_id", "valued_on");

-- CreateIndex
CREATE INDEX "debts_workspace_id_archived_at_idx" ON "debts"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "debts_workspace_id_id_currency_key" ON "debts"("workspace_id", "id", "currency");

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_workspace_id_debt_id_currency_fkey" FOREIGN KEY ("workspace_id", "debt_id", "currency") REFERENCES "debts"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_workspace_id_transaction_id_currency_fkey" FOREIGN KEY ("workspace_id", "transaction_id", "currency") REFERENCES "transactions"("workspace_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_entries" ADD CONSTRAINT "transaction_entries_workspace_id_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_workspace_id_included_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "included_wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_prices" ADD CONSTRAINT "asset_prices_workspace_id_asset_id_fkey" FOREIGN KEY ("workspace_id", "asset_id") REFERENCES "assets"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debts" ADD CONSTRAINT "debts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Validate same-tenant references after all personal-workspace cascades complete.
ALTER TABLE "transactions" ALTER CONSTRAINT "transactions_workspace_id_debt_id_currency_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "transaction_entries" ALTER CONSTRAINT "transaction_entries_workspace_id_wallet_id_currency_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "assets" ALTER CONSTRAINT "assets_workspace_id_included_wallet_id_currency_fkey" DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "wallets" ADD CONSTRAINT "wallet_balance_sign"
  CHECK (("kind" = 'CREDIT' AND "balance_minor" <= 0) OR ("kind" <> 'CREDIT' AND "balance_minor" >= 0)),
  ADD CONSTRAINT "archived_wallet_zero_balance" CHECK ("archived_at" IS NULL OR "balance_minor" = 0);
ALTER TABLE "transactions" ADD CONSTRAINT "positive_transaction_amount" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "transaction_request_pair" CHECK (("request_id" IS NULL) = ("request_hash" IS NULL)),
  ADD CONSTRAINT "transaction_debt_breakdown" CHECK (
    ("kind" = 'DEBT_PAYMENT' AND "debt_id" IS NOT NULL AND "principal_minor" IS NOT NULL AND "interest_minor" IS NOT NULL
      AND "principal_minor" >= 0 AND "interest_minor" >= 0 AND "principal_minor" + "interest_minor" = "amount_minor")
    OR
    ("kind" <> 'DEBT_PAYMENT' AND "debt_id" IS NULL AND "principal_minor" IS NULL AND "interest_minor" IS NULL)
  );
ALTER TABLE "transaction_entries" ADD CONSTRAINT "nonzero_posting" CHECK ("amount_minor" <> 0),
  ADD CONSTRAINT "posting_wallet_account" CHECK (("account" = 'WALLET') = ("wallet_id" IS NOT NULL));
ALTER TABLE "assets" ADD CONSTRAINT "nonnegative_cost" CHECK ("cost_minor" >= 0);
ALTER TABLE "asset_prices" ADD CONSTRAINT "nonnegative_valuation" CHECK ("value_minor" >= 0);
ALTER TABLE "debts" ADD CONSTRAINT "debt_principal_bounds"
  CHECK ("principal_minor" > 0 AND "remaining_minor" BETWEEN 0 AND "principal_minor"),
  ADD CONSTRAINT "archived_debt_paid" CHECK ("archived_at" IS NULL OR "remaining_minor" = 0),
  ADD CONSTRAINT "nonnegative_interest_rate" CHECK ("annual_rate_bps" >= 0);

CREATE INDEX "transactions_active_flow_idx" ON "transactions" ("workspace_id", "occurred_on", "kind")
WHERE "voided_at" IS NULL;
