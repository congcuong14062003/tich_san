-- AlterEnum
ALTER TYPE "EntryKind" ADD VALUE 'ADJUSTMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BillingFeature" ADD VALUE 'BUDGETS';
ALTER TYPE "BillingFeature" ADD VALUE 'QUICK_TEMPLATES';
ALTER TYPE "BillingFeature" ADD VALUE 'SMART_COMMANDS_DAILY';
ALTER TYPE "BillingFeature" ADD VALUE 'AUTO_RECURRING';

-- AlterTable
ALTER TABLE "wallets" ADD COLUMN     "credit_limit_minor" BIGINT,
ADD COLUMN     "credit_mode" VARCHAR(8),
ADD COLUMN     "due_day" INTEGER,
ADD COLUMN     "statement_day" INTEGER;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "category_id" UUID;

-- CreateTable
CREATE TABLE "flow_categories" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "income_kind" VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
    "essential" BOOLEAN NOT NULL DEFAULT false,
    "jar" VARCHAR(8) NOT NULL DEFAULT 'NEC',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "flow_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budgets" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "category_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "currency" "Currency" NOT NULL,
    "limit_minor" BIGINT NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "wallet_id" UUID NOT NULL,
    "destination_wallet_id" UUID,
    "category_id" UUID,
    "currency" "Currency" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "frequency" VARCHAR(8) NOT NULL,
    "starts_on" DATE NOT NULL,
    "next_on" DATE NOT NULL,
    "auto_execute" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "remaining_runs" INTEGER,
    "final_amount_minor" BIGINT,
    "last_error" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_runs" (
    "id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "occurred_on" DATE NOT NULL,
    "transaction_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routine_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quick_templates" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "wallet_id" UUID NOT NULL,
    "category_id" UUID,
    "currency" "Currency" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "business_cost_bps" INTEGER,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quick_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flow_preferences" (
    "workspace_id" UUID NOT NULL,
    "financial_day" INTEGER NOT NULL DEFAULT 1,
    "default_wallet_id" UUID,
    "jars" JSONB NOT NULL DEFAULT '[5500,1000,1000,1000,1000,500]',
    "read_alerts" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "flow_preferences_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "finance_actions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "result" JSONB NOT NULL,
    "undone_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_checkins" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "occurred_on" DATE NOT NULL,

    CONSTRAINT "finance_checkins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "flow_categories_workspace_id_id_key" ON "flow_categories"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "flow_categories_workspace_id_kind_name_key" ON "flow_categories"("workspace_id", "kind", "name");

-- CreateIndex
CREATE INDEX "budgets_workspace_id_month_archived_idx" ON "budgets"("workspace_id", "month", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "budgets_workspace_id_id_key" ON "budgets"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "routines_active_auto_execute_next_on_idx" ON "routines"("active", "auto_execute", "next_on");

-- CreateIndex
CREATE UNIQUE INDEX "routines_workspace_id_id_key" ON "routines"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "routine_runs_routine_id_occurred_on_key" ON "routine_runs"("routine_id", "occurred_on");

-- CreateIndex
CREATE UNIQUE INDEX "quick_templates_workspace_id_id_key" ON "quick_templates"("workspace_id", "id");

-- CreateIndex
CREATE INDEX "finance_actions_workspace_id_created_at_idx" ON "finance_actions"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "finance_actions_workspace_id_request_id_key" ON "finance_actions"("workspace_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "finance_checkins_workspace_id_occurred_on_key" ON "finance_checkins"("workspace_id", "occurred_on");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_workspace_id_category_id_fkey" FOREIGN KEY ("workspace_id", "category_id") REFERENCES "flow_categories"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_categories" ADD CONSTRAINT "flow_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_workspace_id_category_id_fkey" FOREIGN KEY ("workspace_id", "category_id") REFERENCES "flow_categories"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_workspace_id_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routines" ADD CONSTRAINT "routines_workspace_id_destination_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "destination_wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routine_runs" ADD CONSTRAINT "routine_runs_routine_id_fkey" FOREIGN KEY ("routine_id") REFERENCES "routines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quick_templates" ADD CONSTRAINT "quick_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quick_templates" ADD CONSTRAINT "quick_templates_workspace_id_wallet_id_currency_fkey" FOREIGN KEY ("workspace_id", "wallet_id", "currency") REFERENCES "wallets"("workspace_id", "id", "currency") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_preferences" ADD CONSTRAINT "flow_preferences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_actions" ADD CONSTRAINT "finance_actions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checkins" ADD CONSTRAINT "finance_checkins_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

