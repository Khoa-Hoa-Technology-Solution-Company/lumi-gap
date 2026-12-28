CREATE TABLE "manuscript_attribution_drafts" (
    "workspace_id" UUID PRIMARY KEY REFERENCES "draft_workspaces"("id") ON DELETE CASCADE,
    "owner_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
