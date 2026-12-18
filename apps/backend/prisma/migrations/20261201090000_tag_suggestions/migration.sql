-- Suggested tags: candidates found by the tagging worker, reviewed by an admin. Nothing here affects search.
CREATE TABLE "tag_suggestions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "target_key" VARCHAR(80) NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "research_topic_id" UUID REFERENCES "research_topics"("id") ON DELETE CASCADE,
  "keyword_id" UUID REFERENCES "keywords"("id") ON DELETE CASCADE,
  "name" VARCHAR(200) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "paper_count" INTEGER NOT NULL DEFAULT 0,
  "uncovered_count" INTEGER NOT NULL DEFAULT 0,
  "recent_count" INTEGER NOT NULL DEFAULT 0,
  "prior_count" INTEGER NOT NULL DEFAULT 0,
  "growth_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "overlap_tag_id" UUID REFERENCES "tags"("id") ON DELETE SET NULL,
  "overlap_share" DOUBLE PRECISION,
  "created_tag_id" UUID REFERENCES "tags"("id") ON DELETE SET NULL,
  "decided_by_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "decided_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tag_suggestions_kind_check" CHECK ("kind" IN ('topic', 'subfield', 'keyword')),
  CONSTRAINT "tag_suggestions_status_check" CHECK ("status" IN ('pending', 'accepted', 'dismissed')),
  CONSTRAINT "tag_suggestions_target_check" CHECK (
    ("kind" IN ('topic', 'subfield') AND "research_topic_id" IS NOT NULL AND "keyword_id" IS NULL)
    OR ("kind" = 'keyword' AND "keyword_id" IS NOT NULL AND "research_topic_id" IS NULL)
  )
);
CREATE UNIQUE INDEX "tag_suggestions_target_key_key" ON "tag_suggestions"("target_key");
CREATE INDEX "tag_suggestions_status_score_idx" ON "tag_suggestions"("status", "score" DESC);
CREATE INDEX "tag_suggestions_research_topic_id_idx" ON "tag_suggestions"("research_topic_id");
CREATE INDEX "tag_suggestions_keyword_id_idx" ON "tag_suggestions"("keyword_id");
CREATE INDEX "tag_suggestions_overlap_tag_id_idx" ON "tag_suggestions"("overlap_tag_id");
CREATE INDEX "tag_suggestions_created_tag_id_idx" ON "tag_suggestions"("created_tag_id");
