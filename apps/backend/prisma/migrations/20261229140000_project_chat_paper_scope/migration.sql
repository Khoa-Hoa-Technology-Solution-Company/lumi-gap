-- Persist per-member private AI conversations scoped to an individual paper
-- without mixing them into the project-wide AI assistant chat history.
ALTER TABLE "project_chat_messages"
  ADD COLUMN IF NOT EXISTS "paper_id" UUID,
  ADD COLUMN IF NOT EXISTS "selected_passage" JSONB;

DO $$
BEGIN
  ALTER TABLE "project_chat_messages"
    ADD CONSTRAINT "project_chat_messages_paper_id_fkey"
    FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "project_chat_messages_project_id_user_id_paper_id_created_at_idx"
  ON "project_chat_messages"("project_id", "user_id", "paper_id", "created_at");
