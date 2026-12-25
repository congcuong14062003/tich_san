-- CreateTable
CREATE TABLE "receipt_attachments" (
    "transaction_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "currency" "Currency" NOT NULL,
    "mime" VARCHAR(30) NOT NULL,
    "filename" VARCHAR(80) NOT NULL,
    "byte_length" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "content" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receipt_attachments_pkey" PRIMARY KEY ("transaction_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "receipt_attachments_workspace_id_transaction_id_currency_key" ON "receipt_attachments"("workspace_id", "transaction_id", "currency");

-- AddForeignKey
ALTER TABLE "receipt_attachments" ADD CONSTRAINT "receipt_attachments_workspace_id_transaction_id_currency_fkey" FOREIGN KEY ("workspace_id", "transaction_id", "currency") REFERENCES "transactions"("workspace_id", "id", "currency") ON DELETE CASCADE ON UPDATE CASCADE;

