CREATE TABLE "mobile_personal_mutations" (
 "workspace_id" UUID NOT NULL,
 "request_id" UUID NOT NULL,
 "request_hash" CHAR(64) NOT NULL,
 "result" JSONB NOT NULL,
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "mobile_personal_mutations_pkey" PRIMARY KEY ("workspace_id","request_id"),
 CONSTRAINT "mobile_personal_mutations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
