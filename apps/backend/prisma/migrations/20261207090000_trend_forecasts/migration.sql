-- Statistical trend forecast: one row per worker run and its ranked topics.

CREATE TABLE "trend_forecast_runs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "scope_version" VARCHAR(32) NOT NULL,
  "decision_year" INTEGER NOT NULL,
  "horizon" INTEGER NOT NULL CHECK ("horizon" >= 1),
  "data_cutoff" DATE NOT NULL,
  "status" VARCHAR(16) NOT NULL,
  "options" JSONB NOT NULL DEFAULT '{}',
  "track_record" JSONB NOT NULL DEFAULT '{}',
  "model" JSONB NOT NULL DEFAULT '{}',
  "calibration" JSONB NOT NULL DEFAULT '{}',
  "topic_count" INTEGER NOT NULL DEFAULT 0 CHECK ("topic_count" >= 0),
  "error" TEXT,
  "triggered_by_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(6),
  CONSTRAINT "trend_forecast_runs_status_check" CHECK ("status" IN ('running', 'completed', 'failed'))
);
CREATE INDEX "trend_forecast_runs_status_decision_year_created_at_idx"
  ON "trend_forecast_runs"("status", "decision_year", "created_at" DESC);
CREATE INDEX "trend_forecast_runs_triggered_by_id_idx" ON "trend_forecast_runs"("triggered_by_id");

CREATE TABLE "trend_forecast_topics" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "run_id" UUID NOT NULL REFERENCES "trend_forecast_runs"("id") ON DELETE CASCADE,
  "rank" INTEGER NOT NULL CHECK ("rank" >= 1),
  "topic_id" VARCHAR(64) NOT NULL,
  "topic_name" VARCHAR(300) NOT NULL,
  "subfield_name" VARCHAR(300),
  "probability" DOUBLE PRECISION NOT NULL CHECK ("probability" >= 0 AND "probability" <= 1),
  "raw_probability" DOUBLE PRECISION NOT NULL CHECK ("raw_probability" >= 0 AND "raw_probability" <= 1),
  "outlook" VARCHAR(16) NOT NULL,
  "signals" JSONB NOT NULL DEFAULT '{}',
  "flagged" BOOLEAN NOT NULL DEFAULT false,
  "level_shift_z" DOUBLE PRECISION,
  "papers_last_year" INTEGER NOT NULL DEFAULT 0,
  "explanations" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "trend_forecast_topics_outlook_check" CHECK ("outlook" IN ('likely', 'possible', 'unlikely'))
);
CREATE UNIQUE INDEX "trend_forecast_topics_run_id_topic_id_key" ON "trend_forecast_topics"("run_id", "topic_id");
CREATE INDEX "trend_forecast_topics_run_id_rank_idx" ON "trend_forecast_topics"("run_id", "rank");
