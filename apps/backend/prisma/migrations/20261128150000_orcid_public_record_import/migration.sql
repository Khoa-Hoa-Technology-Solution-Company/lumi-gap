-- Additive ORCID Public Record import provenance and sync state tables.
-- Forward-only migration: never mutates or drops existing identity or profile data.

CREATE TABLE IF NOT EXISTS "orcid_sync_states" (
  "user_id" UUID NOT NULL,
  "identity_link_id" UUID,
  "orcid" VARCHAR(32),
  "environment" VARCHAR(16) NOT NULL DEFAULT 'PRODUCTION',
  "status" VARCHAR(24) NOT NULL DEFAULT 'NEVER_SYNCED',
  "last_synced_at" TIMESTAMPTZ(6),
  "last_attempted_at" TIMESTAMPTZ(6),
  "last_error_code" VARCHAR(64),
  "last_error_summary" VARCHAR(240),
  "imported_works_count" INTEGER NOT NULL DEFAULT 0,
  "imported_education_count" INTEGER NOT NULL DEFAULT 0,
  "imported_employment_count" INTEGER NOT NULL DEFAULT 0,
  "imported_keywords_count" INTEGER NOT NULL DEFAULT 0,
  "withdrawn_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "orcid_sync_states_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "orcid_sync_states_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "orcid_sync_states_identity_link_id_fkey"
    FOREIGN KEY ("identity_link_id") REFERENCES "academic_identity_links"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "orcid_sync_states_identity_link_id_idx"
  ON "orcid_sync_states"("identity_link_id");

CREATE TABLE IF NOT EXISTS "orcid_imported_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "identity_link_id" UUID,
  "orcid" VARCHAR(32) NOT NULL,
  "environment" VARCHAR(16) NOT NULL DEFAULT 'PRODUCTION',
  "record_type" VARCHAR(24) NOT NULL,
  "source_key" VARCHAR(180) NOT NULL,
  "put_code" VARCHAR(64),
  "title" VARCHAR(500),
  "subtitle" VARCHAR(500),
  "organization_name" VARCHAR(240),
  "department_name" VARCHAR(240),
  "role_title" VARCHAR(240),
  "publication_year" INTEGER,
  "start_year" INTEGER,
  "end_year" INTEGER,
  "work_type" VARCHAR(80),
  "is_preprint" BOOLEAN NOT NULL DEFAULT FALSE,
  "journal_title" VARCHAR(300),
  "doi" VARCHAR(200),
  "external_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "url" VARCHAR(500),
  "source_name" VARCHAR(240),
  "source_client_id" VARCHAR(120),
  "assertion_origin" VARCHAR(32) NOT NULL DEFAULT 'ORCID_RECORD_HOLDER',
  "reconciliation_status" VARCHAR(32) NOT NULL DEFAULT 'IMPORTED_FROM_ORCID',
  "matched_paper_id" UUID,
  "matched_openalex_id" VARCHAR(64),
  "reconciliation_note" VARCHAR(400),
  "visibility" VARCHAR(24) NOT NULL DEFAULT 'PRIVATE',
  "withdrawn_at" TIMESTAMPTZ(6),
  "removed_by_user_at" TIMESTAMPTZ(6),
  "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "imported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "orcid_imported_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "orcid_imported_records_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "orcid_imported_records_identity_link_id_fkey"
    FOREIGN KEY ("identity_link_id") REFERENCES "academic_identity_links"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "orcid_imported_records_matched_paper_id_fkey"
    FOREIGN KEY ("matched_paper_id") REFERENCES "papers"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "orcid_imported_records_user_id_environment_record_type_source_key_key"
  ON "orcid_imported_records"("user_id", "environment", "record_type", "source_key");

CREATE INDEX IF NOT EXISTS "orcid_imported_records_user_id_record_type_removed_by_user_at_idx"
  ON "orcid_imported_records"("user_id", "record_type", "removed_by_user_at");

CREATE INDEX IF NOT EXISTS "orcid_imported_records_user_id_visibility_withdrawn_at_removed_by_user_at_idx"
  ON "orcid_imported_records"("user_id", "visibility", "withdrawn_at", "removed_by_user_at");

CREATE INDEX IF NOT EXISTS "orcid_imported_records_matched_paper_id_idx"
  ON "orcid_imported_records"("matched_paper_id");

CREATE INDEX IF NOT EXISTS "orcid_imported_records_doi_idx"
  ON "orcid_imported_records"("doi");
