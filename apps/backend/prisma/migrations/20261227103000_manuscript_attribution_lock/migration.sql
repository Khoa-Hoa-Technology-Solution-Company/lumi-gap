BEGIN;
ALTER TABLE "draft_workspaces"
  ADD COLUMN "attribution_lock_snapshot_id" UUID,
  ADD CONSTRAINT "draft_attribution_lock_snapshot_scope"
    FOREIGN KEY ("attribution_lock_snapshot_id", "project_id", "id")
    REFERENCES "manuscript_snapshots" ("id", "project_id", "workspace_id")
    ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Only adopt a declaration for the current draft. Never roll a newer draft back.
UPDATE "draft_workspaces" d
SET "attribution_lock_snapshot_id" = active.snapshot_id
FROM (
  SELECT DISTINCT ON (c.workspace_id) c.workspace_id, c.snapshot_id, s.source_version
  FROM "manuscript_attribution_checks" c
  JOIN "manuscript_snapshots" s ON s.id = c.snapshot_id
  WHERE c.status <> 'SUPERSEDED'
  ORDER BY c.workspace_id, c.created_at DESC, c.version DESC, c.id DESC
) active
WHERE d.id = active.workspace_id AND d.version = active.source_version
  AND d.writing_mode = 'LATEX' AND d.archived_at IS NULL AND d.deleted_at IS NULL;
COMMIT;
