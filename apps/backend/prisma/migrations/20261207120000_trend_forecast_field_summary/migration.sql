-- Field-level view of a trend forecast run: per-subfield statistics and the AI synthesis per language.
ALTER TABLE "trend_forecast_runs"
  ADD COLUMN "subfield_stats" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "field_summary" JSONB NOT NULL DEFAULT '{}';
