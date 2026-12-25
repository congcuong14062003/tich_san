-- CreateEnum
CREATE TYPE "CostMethod" AS ENUM ('AVERAGE', 'FIFO');

-- CreateEnum
CREATE TYPE "PortfolioTradeKind" AS ENUM ('BUY', 'SELL', 'DIVIDEND', 'INTEREST');

-- CreateEnum
CREATE TYPE "ContributionFrequency" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SavingsKind" AS ENUM ('STOCK', 'GOLD', 'ETF', 'BANK', 'REAL_ESTATE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "GoalKind" AS ENUM ('HOME', 'CAR', 'WEDDING', 'TRAVEL', 'EMERGENCY', 'EDUCATION', 'RETIREMENT', 'WEALTH', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EntryKind" ADD VALUE 'INVESTMENT_BUY';
ALTER TYPE "EntryKind" ADD VALUE 'INVESTMENT_SELL';
ALTER TYPE "EntryKind" ADD VALUE 'INVESTMENT_INCOME';

-- AlterEnum
ALTER TYPE "LedgerAccount" ADD VALUE 'INVESTMENT';

-- CreateTable
CREATE TABLE "portfolios" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "currency" "Currency" NOT NULL,
    "cost_method" "CostMethod" NOT NULL,
    "trade_count" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_holdings" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "portfolio_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "ticker" VARCHAR(24) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "target_bps" INTEGER,
    "units" BIGINT NOT NULL DEFAULT 0,
    "basis_minor" BIGINT NOT NULL DEFAULT 0,
    "realized_minor" BIGINT NOT NULL DEFAULT 0,
    "distribution_minor" BIGINT NOT NULL DEFAULT 0,
    "last_trade_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_holdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_transactions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "portfolio_id" UUID NOT NULL,
    "holding_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "ledger_id" UUID NOT NULL,
    "kind" "PortfolioTradeKind" NOT NULL,
    "trade_no" INTEGER NOT NULL,
    "occurred_on" DATE NOT NULL,
    "units" BIGINT NOT NULL,
    "gross_minor" BIGINT NOT NULL,
    "fees_minor" BIGINT NOT NULL,
    "tax_minor" BIGINT NOT NULL,
    "net_minor" BIGINT NOT NULL,
    "basis_minor" BIGINT NOT NULL,
    "profit_minor" BIGINT,
    "request_id" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portfolio_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_lots" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "portfolio_id" UUID NOT NULL,
    "holding_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "trade_no" INTEGER NOT NULL,
    "units" BIGINT NOT NULL,
    "basis_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_prices" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "portfolio_id" UUID NOT NULL,
    "holding_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "price_minor" DECIMAL(24,8) NOT NULL,
    "valued_on" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "savings_plans" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "SavingsKind" NOT NULL,
    "currency" "Currency" NOT NULL,
    "initial_minor" BIGINT NOT NULL,
    "periodic_minor" BIGINT NOT NULL,
    "target_minor" BIGINT NOT NULL,
    "frequency" "ContributionFrequency" NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "annual_bps" INTEGER NOT NULL,
    "low_bps" INTEGER NOT NULL,
    "high_bps" INTEGER NOT NULL,
    "inflation_bps" INTEGER NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "savings_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_contributions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "occurred_on" DATE NOT NULL,
    "note" VARCHAR(180),
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_goals" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "GoalKind" NOT NULL,
    "currency" "Currency" NOT NULL,
    "initial_minor" BIGINT NOT NULL,
    "target_minor" BIGINT NOT NULL,
    "monthly_minor" BIGINT NOT NULL,
    "due_on" DATE NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "financial_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_contributions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "occurred_on" DATE NOT NULL,
    "note" VARCHAR(180),
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "portfolios_workspace_id_archived_at_idx" ON "portfolios"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "portfolios_workspace_id_id_currency_key" ON "portfolios"("workspace_id", "id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "portfolios_workspace_id_wallet_id_currency_key" ON "portfolios"("workspace_id", "wallet_id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_holdings_workspace_id_portfolio_id_id_currency_key" ON "portfolio_holdings"("workspace_id", "portfolio_id", "id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_holdings_workspace_id_portfolio_id_ticker_key" ON "portfolio_holdings"("workspace_id", "portfolio_id", "ticker");

-- CreateIndex
CREATE INDEX "portfolio_transactions_workspace_id_portfolio_id_holding_id_idx" ON "portfolio_transactions"("workspace_id", "portfolio_id", "holding_id", "trade_no");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_transactions_workspace_id_ledger_id_currency_key" ON "portfolio_transactions"("workspace_id", "ledger_id", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_transactions_workspace_id_portfolio_id_trade_no_key" ON "portfolio_transactions"("workspace_id", "portfolio_id", "trade_no");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_transactions_workspace_id_request_id_key" ON "portfolio_transactions"("workspace_id", "request_id");

-- CreateIndex
CREATE INDEX "portfolio_lots_workspace_id_portfolio_id_holding_id_units_t_idx" ON "portfolio_lots"("workspace_id", "portfolio_id", "holding_id", "units", "trade_no");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_lots_workspace_id_portfolio_id_holding_id_trade_n_key" ON "portfolio_lots"("workspace_id", "portfolio_id", "holding_id", "trade_no");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_prices_workspace_id_portfolio_id_holding_id_value_key" ON "portfolio_prices"("workspace_id", "portfolio_id", "holding_id", "valued_on");

-- CreateIndex
CREATE INDEX "savings_plans_workspace_id_archived_at_idx" ON "savings_plans"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "savings_plans_workspace_id_id_key" ON "savings_plans"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "plan_contributions_workspace_id_plan_id_occurred_on_id_idx" ON "plan_contributions"("workspace_id", "plan_id", "occurred_on", "id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_contributions_workspace_id_request_id_key" ON "plan_contributions"("workspace_id", "request_id");

-- CreateIndex
CREATE INDEX "financial_goals_workspace_id_archived_at_idx" ON "financial_goals"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "financial_goals_workspace_id_id_key" ON "financial_goals"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "goal_contributions_workspace_id_goal_id_occurred_on_id_idx" ON "goal_contributions"("workspace_id", "goal_id", "occurred_on", "id");

-- CreateIndex
CREATE UNIQUE INDEX "goal_contributions_workspace_id_request_id_key" ON "goal_contributions"("workspace_id", "request_id");

-- AddForeignKey
ALTER TABLE "portfolios" ADD CONSTRAINT "portfolios_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolios" ADD CONSTRAINT "portfolios_workspace_id_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_workspace_id_portfolio_id_currency_fkey" FOREIGN KEY ("workspace_id", "portfolio_id", "currency") REFERENCES "portfolios"("workspace_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_transactions" ADD CONSTRAINT "portfolio_transactions_workspace_id_portfolio_id_holding_i_fkey" FOREIGN KEY ("workspace_id", "portfolio_id", "holding_id", "currency") REFERENCES "portfolio_holdings"("workspace_id", "portfolio_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_transactions" ADD CONSTRAINT "portfolio_transactions_workspace_id_ledger_id_currency_fkey" FOREIGN KEY ("workspace_id", "ledger_id", "currency") REFERENCES "transactions"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_lots" ADD CONSTRAINT "portfolio_lots_workspace_id_portfolio_id_holding_id_curren_fkey" FOREIGN KEY ("workspace_id", "portfolio_id", "holding_id", "currency") REFERENCES "portfolio_holdings"("workspace_id", "portfolio_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_prices" ADD CONSTRAINT "portfolio_prices_workspace_id_portfolio_id_holding_id_curr_fkey" FOREIGN KEY ("workspace_id", "portfolio_id", "holding_id", "currency") REFERENCES "portfolio_holdings"("workspace_id", "portfolio_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "savings_plans" ADD CONSTRAINT "savings_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_contributions" ADD CONSTRAINT "plan_contributions_workspace_id_plan_id_fkey" FOREIGN KEY ("workspace_id", "plan_id") REFERENCES "savings_plans"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_goals" ADD CONSTRAINT "financial_goals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_workspace_id_goal_id_fkey" FOREIGN KEY ("workspace_id", "goal_id") REFERENCES "financial_goals"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "portfolios" ALTER CONSTRAINT "portfolios_workspace_id_wallet_id_currency_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "portfolio_transactions" ALTER CONSTRAINT "portfolio_transactions_workspace_id_ledger_id_currency_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "holding_amounts"
  CHECK ("units" >= 0 AND "basis_minor" >= 0 AND ("units" > 0 OR "basis_minor" = 0) AND "distribution_minor" >= 0),
  ADD CONSTRAINT "holding_target_weight" CHECK ("target_bps" BETWEEN 0 AND 10000);
ALTER TABLE "portfolio_transactions" ADD CONSTRAINT "trade_amounts" CHECK (
  "gross_minor" > 0 AND "net_minor" > 0 AND "fees_minor" >= 0 AND "tax_minor" >= 0 AND "basis_minor" >= 0 AND (
    ("kind" = 'BUY' AND "units" > 0 AND "net_minor" = "gross_minor" + "fees_minor" + "tax_minor" AND "basis_minor" = "net_minor" AND "profit_minor" IS NULL)
    OR ("kind" = 'SELL' AND "units" > 0 AND "net_minor" = "gross_minor" - "fees_minor" - "tax_minor"
        AND "profit_minor" IS NOT NULL AND "profit_minor" = "net_minor" - "basis_minor")
    OR ("kind" IN ('DIVIDEND', 'INTEREST') AND "units" = 0 AND "net_minor" = "gross_minor" - "fees_minor" - "tax_minor"
        AND "basis_minor" = 0 AND "profit_minor" IS NULL)
  )
);
ALTER TABLE "portfolio_lots" ADD CONSTRAINT "lot_amounts" CHECK ("units" >= 0 AND "basis_minor" >= 0 AND ("units" > 0 OR "basis_minor" = 0));
ALTER TABLE "portfolio_prices" ADD CONSTRAINT "positive_or_zero_quote" CHECK ("price_minor" >= 0);
ALTER TABLE "savings_plans" ADD CONSTRAINT "savings_plan_bindings" CHECK (
  "initial_minor" >= 0 AND "periodic_minor" >= 0 AND "target_minor" > 0 AND "ends_on" > "starts_on"
  AND "annual_bps" BETWEEN "low_bps" AND "high_bps" AND "inflation_bps" >= 0
);
ALTER TABLE "financial_goals" ADD CONSTRAINT "goal_amounts" CHECK ("initial_minor" >= 0 AND "monthly_minor" >= 0 AND "target_minor" > 0);
ALTER TABLE "plan_contributions" ADD CONSTRAINT "positive_plan_contribution" CHECK ("amount_minor" > 0);
ALTER TABLE "goal_contributions" ADD CONSTRAINT "positive_goal_contribution" CHECK ("amount_minor" > 0);
