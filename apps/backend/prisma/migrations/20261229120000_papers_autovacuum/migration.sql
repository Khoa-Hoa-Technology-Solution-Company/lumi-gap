-- Vacuum papers after about 2% of its rows changed instead of the default 20% (about 60,000 of 300,000 rows).
-- Counts can only be answered from an index for pages that were vacuumed since their last change; after an ingest or
-- embedding run they otherwise open every changed paper, which takes tens of seconds on a cold cache.
ALTER TABLE "papers" SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_insert_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.02
);
