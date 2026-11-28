-- Automatic conference discovery: where each row came from, the CCF rank, and protection of admin edits.
ALTER TABLE "conferences"
  ADD COLUMN "ccf_rank" VARCHAR(2),
  ADD COLUMN "source" VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "external_id" VARCHAR(80),
  ADD COLUMN "admin_edited_at" TIMESTAMPTZ(6),
  ADD COLUMN "last_synced_at" TIMESTAMPTZ(6),
  ADD CONSTRAINT "conferences_ccf_rank_check" CHECK ("ccf_rank" IS NULL OR "ccf_rank" IN ('A', 'B', 'C')),
  ADD CONSTRAINT "conferences_source_check" CHECK ("source" IN ('MANUAL', 'STARTER', 'CCFDDL'));

CREATE UNIQUE INDEX "conferences_source_external_id_key" ON "conferences"("source", "external_id");

-- Rows imported from the estimated starter catalogue can be replaced by synced data.
UPDATE "conferences"
SET "source" = 'STARTER'
WHERE "source_note" LIKE 'Dates estimated from the previous edition%';
