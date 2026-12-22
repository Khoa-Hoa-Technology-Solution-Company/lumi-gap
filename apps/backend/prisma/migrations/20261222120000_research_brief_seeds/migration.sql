-- Starting papers of a research brief are chosen on OpenAlex by the ai-jobs worker
-- (docs/superpowers/specs/2026-12-22-brief-seed-papers-from-openalex-design.md §5.1).
-- idle: a brief created before this change; it keeps its papers until the user asks for new ones.
ALTER TABLE "research_briefs"
  ADD COLUMN "seeds_status" VARCHAR(16) NOT NULL DEFAULT 'idle',
  ADD COLUMN "seed_source" JSONB,
  ADD COLUMN "seeds_requested_at" TIMESTAMPTZ(6);

ALTER TABLE "research_briefs"
  ADD CONSTRAINT "research_briefs_seeds_status_check"
  CHECK ("seeds_status" IN ('idle', 'queued', 'running', 'ready', 'failed'));
