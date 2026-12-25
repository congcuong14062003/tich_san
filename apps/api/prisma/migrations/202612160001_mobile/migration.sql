-- CreateEnum
CREATE TYPE "SessionChannel" AS ENUM ('WEB', 'MOBILE');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "channel" "SessionChannel" NOT NULL DEFAULT 'WEB';

-- AlterTable
ALTER TABLE "used_refresh_tokens" ADD COLUMN     "request_id" UUID;

-- CreateTable
CREATE TABLE "mobile_mutations" (
    "workspace_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "transaction_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mobile_mutations_pkey" PRIMARY KEY ("workspace_id","request_id")
);

-- CreateTable
CREATE TABLE "mobile_push_devices" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mobile_push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_deliveries" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "event_key" VARCHAR(80) NOT NULL,
    "ticket_id" VARCHAR(80),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mobile_push_devices_session_id_key" ON "mobile_push_devices"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_push_devices_token_key" ON "mobile_push_devices"("token");

-- CreateIndex
CREATE INDEX "push_deliveries_finished_at_available_at_idx" ON "push_deliveries"("finished_at", "available_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_deliveries_device_id_event_key_key" ON "push_deliveries"("device_id", "event_key");

-- CreateIndex
CREATE INDEX "transactions_workspace_id_replaces_id_idx" ON "transactions"("workspace_id", "replaces_id");

-- AddForeignKey
ALTER TABLE "mobile_mutations" ADD CONSTRAINT "mobile_mutations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_push_devices" ADD CONSTRAINT "mobile_push_devices_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_deliveries" ADD CONSTRAINT "push_deliveries_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "mobile_push_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
