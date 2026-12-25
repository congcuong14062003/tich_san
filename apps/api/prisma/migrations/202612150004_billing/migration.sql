-- CreateEnum
CREATE TYPE "BillingPlanCode" AS ENUM ('FREE', 'PREMIUM_MONTHLY', 'PREMIUM_YEARLY', 'PREMIUM_FAMILY');

-- CreateEnum
CREATE TYPE "BillingFeature" AS ENUM ('WALLETS', 'PORTFOLIOS', 'GOALS', 'TRANSACTION_REPORT');

-- CreateEnum
CREATE TYPE "PaymentProviderCode" AS ENUM ('PAYOS');

-- CreateEnum
CREATE TYPE "PaymentState" AS ENUM ('PENDING', 'PAID', 'CANCELLED', 'EXPIRED', 'REFUNDED');

-- CreateTable
CREATE TABLE "subscription_plans" (
    "code" "BillingPlanCode" NOT NULL,
    "name" VARCHAR(70) NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'VND',
    "duration_months" INTEGER NOT NULL,
    "purchasable" BOOLEAN NOT NULL DEFAULT false,
    "listed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "plan_entitlements" (
    "plan_code" "BillingPlanCode" NOT NULL,
    "feature" "BillingFeature" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "quota" INTEGER,

    CONSTRAINT "plan_entitlements_pkey" PRIMARY KEY ("plan_code","feature")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "plan_code" "BillingPlanCode" NOT NULL,
    "plan_name" VARCHAR(70) NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL,
    "provider" "PaymentProviderCode" NOT NULL DEFAULT 'PAYOS',
    "order_code" SERIAL NOT NULL,
    "request_key" UUID NOT NULL,
    "state" "PaymentState" NOT NULL DEFAULT 'PENDING',
    "provider_link_id" VARCHAR(80),
    "checkout_url" VARCHAR(300),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "refund_reference" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "provider" "PaymentProviderCode" NOT NULL,
    "event_key" CHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_code" "BillingPlanCode" NOT NULL,
    "payment_id" UUID NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_order_code_key" ON "payments"("order_code");

-- CreateIndex
CREATE UNIQUE INDEX "payments_refund_reference_key" ON "payments"("refund_reference");

-- CreateIndex
CREATE INDEX "payments_user_id_order_code_idx" ON "payments"("user_id", "order_code");

-- CreateIndex
CREATE INDEX "payments_state_order_code_idx" ON "payments"("state", "order_code");

-- CreateIndex
CREATE INDEX "payments_paid_at_idx" ON "payments"("paid_at");

-- CreateIndex
CREATE INDEX "payments_refunded_at_idx" ON "payments"("refunded_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_user_id_request_key_key" ON "payments"("user_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_provider_link_id_key" ON "payments"("provider", "provider_link_id");

-- CreateIndex
CREATE INDEX "payment_events_payment_id_idx" ON "payment_events"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_provider_event_key_key" ON "payment_events"("provider", "event_key");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_payment_id_key" ON "subscriptions"("payment_id");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_revoked_at_ends_at_idx" ON "subscriptions"("user_id", "revoked_at", "ends_at");

-- AddForeignKey
ALTER TABLE "plan_entitlements" ADD CONSTRAINT "plan_entitlements_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "subscription_plans"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "subscription_plans"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_code_fkey" FOREIGN KEY ("plan_code") REFERENCES "subscription_plans"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "subscription_plans" ADD CONSTRAINT "plan_price_interval" CHECK (
  ("code" = 'FREE' AND "amount_minor" = 0 AND "duration_months" = 0 AND NOT "purchasable")
  OR ("code" <> 'FREE' AND "amount_minor" BETWEEN 1 AND 999999999 AND "duration_months" IN (1, 12) AND "currency" = 'VND')
);
ALTER TABLE "plan_entitlements" ADD CONSTRAINT "nonnegative_quota" CHECK ("quota" IS NULL OR "quota" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payment_pricing" CHECK ("amount_minor" > 0 AND "currency" = 'VND' AND "duration_months" IN (1, 12));
ALTER TABLE "payments" ADD CONSTRAINT "payment_final_dates" CHECK (
  (("state" IN ('PAID', 'REFUNDED')) = ("paid_at" IS NOT NULL)) AND
  (("state" = 'REFUNDED') = ("refunded_at" IS NOT NULL AND "refund_reference" IS NOT NULL))
);
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscription_period" CHECK ("starts_at" < "ends_at");
CREATE UNIQUE INDEX "payments_subscription_owner_key" ON "payments" ("id", "user_id", "plan_code");
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscription_same_owner_as_payment"
  FOREIGN KEY ("payment_id", "user_id", "plan_code") REFERENCES "payments" ("id", "user_id", "plan_code")
  DEFERRABLE INITIALLY DEFERRED;

INSERT INTO "subscription_plans" ("code","name","amount_minor","currency","duration_months","purchasable","listed","updated_at") VALUES
  ('FREE', 'Free', 0, 'VND', 0, false, true, CURRENT_TIMESTAMP),
  ('PREMIUM_MONTHLY', 'Premium tháng', 49000, 'VND', 1, true, true, CURRENT_TIMESTAMP),
  ('PREMIUM_YEARLY', 'Premium năm', 399000, 'VND', 12, true, true, CURRENT_TIMESTAMP),
  ('PREMIUM_FAMILY', 'Premium Gia đình', 599000, 'VND', 12, false, false, CURRENT_TIMESTAMP);

INSERT INTO "plan_entitlements" ("plan_code", "feature", "enabled", "quota") VALUES
  ('FREE', 'WALLETS', true, 3), ('FREE', 'PORTFOLIOS', true, 1), ('FREE', 'GOALS', true, 2), ('FREE', 'TRANSACTION_REPORT', false, NULL),
  ('PREMIUM_MONTHLY', 'WALLETS', true, NULL), ('PREMIUM_MONTHLY', 'PORTFOLIOS', true, NULL), ('PREMIUM_MONTHLY', 'GOALS', true, NULL), ('PREMIUM_MONTHLY', 'TRANSACTION_REPORT', true, NULL),
  ('PREMIUM_YEARLY', 'WALLETS', true, NULL), ('PREMIUM_YEARLY', 'PORTFOLIOS', true, NULL), ('PREMIUM_YEARLY', 'GOALS', true, NULL), ('PREMIUM_YEARLY', 'TRANSACTION_REPORT', true, NULL),
  ('PREMIUM_FAMILY', 'WALLETS', true, NULL), ('PREMIUM_FAMILY', 'PORTFOLIOS', true, NULL), ('PREMIUM_FAMILY', 'GOALS', true, NULL), ('PREMIUM_FAMILY', 'TRANSACTION_REPORT', true, NULL);

INSERT INTO "permissions" ("key") VALUES ('BILLING_READ'), ('BILLING_WRITE'), ('BILLING_REFUND');
INSERT INTO "role_permissions" ("role_key", "permission_key") VALUES
  ('ADMIN', 'BILLING_READ'), ('ADMIN', 'BILLING_WRITE'),
  ('SUPER_ADMIN', 'BILLING_READ'), ('SUPER_ADMIN', 'BILLING_WRITE'), ('SUPER_ADMIN', 'BILLING_REFUND');
