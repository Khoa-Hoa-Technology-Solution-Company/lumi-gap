-- Add month precision columns to orcid_imported_records.
-- These are intentionally nullable: existing rows retain null (unknown), not a fabricated value.
ALTER TABLE "orcid_imported_records"
  ADD COLUMN IF NOT EXISTS "start_month" INTEGER,
  ADD COLUMN IF NOT EXISTS "end_month"   INTEGER;
