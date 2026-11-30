BEGIN;
ALTER TABLE submissions ADD COLUMN review_source_manuscript_id uuid REFERENCES draft_workspaces(id), ADD COLUMN review_scope_key char(64);
CREATE UNIQUE INDEX submissions_review_scope_key_key ON submissions(review_scope_key);
ALTER TABLE submissions ADD CONSTRAINT submissions_excerpt_source_scope CHECK (review_scope_key IS NULL OR (source_manuscript_id IS NULL AND review_source_manuscript_id IS NOT NULL));
ALTER TABLE submission_revisions ADD COLUMN review_scope jsonb NOT NULL DEFAULT '{"mode":"FULL"}'::jsonb;
ALTER TABLE submission_revisions ADD CONSTRAINT submission_revisions_excerpt_boundary CHECK (review_scope->>'mode' <> 'EXCERPT' OR (content_type='PDF' AND manuscript_snapshot_id IS NULL AND content_snapshot IS NULL));
COMMIT;
