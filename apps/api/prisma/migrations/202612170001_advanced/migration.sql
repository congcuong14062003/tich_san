-- AlterEnum

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.



-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "family_owner_id" UUID;

-- CreateTable
CREATE TABLE "family_invitations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" "WorkspaceRole" NOT NULL,
    "token_digest" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_requests" (
    "user_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "month" CHAR(7) NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "answer" TEXT,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("user_id","request_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "family_invitations_token_digest_key" ON "family_invitations"("token_digest");

-- CreateIndex
CREATE INDEX "family_invitations_workspace_id_expires_at_idx" ON "family_invitations"("workspace_id", "expires_at");

-- CreateIndex
CREATE INDEX "ai_requests_user_id_month_idx" ON "ai_requests"("user_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_family_owner_id_key" ON "workspaces"("family_owner_id");

-- AddForeignKey
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_family_owner_id_fkey" FOREIGN KEY ("family_owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invitations" ADD CONSTRAINT "family_invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE workspaces ADD CONSTRAINT family_workspace_has_owner CHECK ((kind = 'FAMILY') = (family_owner_id IS NOT NULL));
ALTER TABLE family_invitations ADD CONSTRAINT invitation_member_role CHECK (role <> 'OWNER');
ALTER TABLE ai_requests ADD CONSTRAINT valid_ai_request_state CHECK (state IN ('PENDING', 'COMPLETE', 'FAILED'));

INSERT INTO plan_entitlements (plan_code, feature, enabled, quota)
SELECT code, feature::"BillingFeature", code <> 'FREE' AND (feature <> 'FAMILY_MEMBERS' OR code = 'PREMIUM_FAMILY'),
  CASE WHEN feature = 'AI_MONTHLY' THEN 30 WHEN feature = 'FAMILY_MEMBERS' THEN 5 ELSE NULL END
FROM subscription_plans CROSS JOIN (VALUES ('FIRE'), ('AI_MONTHLY'), ('FAMILY_MEMBERS'), ('ADVANCED_REPORTS')) AS features(feature);

UPDATE subscription_plans SET purchasable = true, listed = true, updated_at = NOW() WHERE code = 'PREMIUM_FAMILY';