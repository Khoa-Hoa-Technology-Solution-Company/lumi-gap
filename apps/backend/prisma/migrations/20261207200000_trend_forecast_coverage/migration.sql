-- Literature coverage of each forecast research direction (spec 2026-12-07-trend-to-project-journey §4.2):
-- { "<lens>": LensCoverage } per forecast topic, filled by the trend-forecast worker or the coverage backfill.
ALTER TABLE "trend_forecast_topics" ADD COLUMN "coverage" JSONB NOT NULL DEFAULT '{}';
