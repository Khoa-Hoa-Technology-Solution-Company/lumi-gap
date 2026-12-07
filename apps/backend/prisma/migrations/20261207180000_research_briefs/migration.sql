-- Research briefs: the context a user carries from a trend forecast to a research project
-- (docs/superpowers/specs/2026-12-07-trend-to-project-journey-design.md §3.1).

CREATE TABLE "research_briefs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  "source_kind" VARCHAR(24) NOT NULL,
  "forecast_run_id" UUID REFERENCES "trend_forecast_runs"("id") ON DELETE SET NULL,
  "topic_id" VARCHAR(64) NOT NULL,
  "topic_name" VARCHAR(300) NOT NULL,
  "subfield_name" VARCHAR(300),
  "direction_kind" VARCHAR(24),
  "language" VARCHAR(8) NOT NULL DEFAULT 'vi',
  "source_snapshot" JSONB NOT NULL DEFAULT '{}',
  "seed_paper_ids" UUID[] NOT NULL DEFAULT '{}',
  "questions" JSONB NOT NULL DEFAULT '[]',
  "selected_question" JSONB,
  "coverage" JSONB,
  "gap_analysis_id" UUID REFERENCES "gap_analyses"("id") ON DELETE SET NULL,
  "project_id" UUID REFERENCES "projects"("id") ON DELETE SET NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "research_briefs_status_check" CHECK ("status" IN ('DRAFT', 'CONVERTED', 'ARCHIVED')),
  CONSTRAINT "research_briefs_source_kind_check" CHECK ("source_kind" IN ('FORECAST_DIRECTION', 'FORECAST_TOPIC', 'TOPIC_TREND')),
  CONSTRAINT "research_briefs_direction_kind_check" CHECK ("direction_kind" IS NULL OR "direction_kind" IN ('field-validation', 'reproducibility', 'transfer')),
  CONSTRAINT "research_briefs_seed_paper_ids_check" CHECK (cardinality("seed_paper_ids") <= 10)
);
CREATE INDEX "research_briefs_owner_id_status_updated_at_idx" ON "research_briefs"("owner_id", "status", "updated_at" DESC);
CREATE INDEX "research_briefs_forecast_run_id_idx" ON "research_briefs"("forecast_run_id");
CREATE INDEX "research_briefs_gap_analysis_id_idx" ON "research_briefs"("gap_analysis_id");
CREATE INDEX "research_briefs_project_id_idx" ON "research_briefs"("project_id");
-- One open draft per user, topic and lens: opening the same direction again returns it.
CREATE UNIQUE INDEX "research_briefs_owner_topic_direction_draft_key"
  ON "research_briefs"("owner_id", "topic_id", COALESCE("direction_kind", ''))
  WHERE "status" = 'DRAFT';

ALTER TABLE "gap_analyses" ADD COLUMN "brief_id" UUID REFERENCES "research_briefs"("id") ON DELETE SET NULL;
CREATE INDEX "gap_analyses_brief_id_idx" ON "gap_analyses"("brief_id");
