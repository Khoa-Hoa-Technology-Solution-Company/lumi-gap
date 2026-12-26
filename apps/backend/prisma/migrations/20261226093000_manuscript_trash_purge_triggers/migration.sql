-- Allow permanent purge of trashed unsubmitted personal manuscripts (manual purge
-- or 30-day auto-purge) while keeping active manuscripts and any manuscript with
-- submissions strictly append-only at the database trigger layer.

CREATE OR REPLACE FUNCTION is_trashed_unsubmitted_manuscript(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM "draft_workspaces" dw
    WHERE dw.id = target_workspace_id
      AND dw.deleted_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM "submissions" s
        WHERE s.source_manuscript_id = dw.id
           OR s.review_source_manuscript_id = dw.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM "submission_revisions" sr
        JOIN "manuscript_snapshots" ms ON ms.id = sr.manuscript_snapshot_id
        WHERE ms.workspace_id = dw.id
      )
  );
$$;

CREATE OR REPLACE FUNCTION manuscript_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'manuscript_snapshots' AND (
      EXISTS (
        SELECT 1 FROM "projects" p
        WHERE p.id = OLD.project_id
          AND p.deleted_at IS NOT NULL
          AND p.purge_at IS NOT NULL
          AND p.purge_at <= now()
      )
      OR is_trashed_unsubmitted_manuscript(OLD.workspace_id)
    ) THEN
      RETURN OLD;
    ELSIF TG_TABLE_NAME = 'manuscript_snapshot_assets' AND EXISTS (
      SELECT 1 FROM "manuscript_snapshots" ms
      JOIN "projects" p ON p.id = ms.project_id
      WHERE ms.id = OLD.snapshot_id
        AND (
          (p.deleted_at IS NOT NULL AND p.purge_at IS NOT NULL AND p.purge_at <= now())
          OR is_trashed_unsubmitted_manuscript(ms.workspace_id)
        )
    ) THEN
      RETURN OLD;
    ELSIF TG_TABLE_NAME = 'manuscript_updates' AND EXISTS (
      SELECT 1 FROM "manuscript_files" mf
      JOIN "draft_workspaces" dw ON dw.id = mf.workspace_id
      JOIN "projects" p ON p.id = dw.project_id
      WHERE mf.id = OLD.file_id
        AND (
          (p.deleted_at IS NOT NULL AND p.purge_at IS NOT NULL AND p.purge_at <= now())
          OR is_trashed_unsubmitted_manuscript(dw.id)
        )
    ) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Manuscript history is append-only';
END $$;

CREATE OR REPLACE FUNCTION protect_completed_writing_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (
    EXISTS (
      SELECT 1 FROM "projects" p
      WHERE p.id = OLD.project_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    )
    OR is_trashed_unsubmitted_manuscript(OLD.workspace_id)
  ) THEN
    RETURN OLD;
  END IF;
  IF OLD.status = 'COMPLETED' THEN
    RAISE EXCEPTION 'Completed writing reports are immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION protect_manuscript_attribution_records() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM "projects" p
      WHERE p.id = OLD.project_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    END IF;
    IF TG_TABLE_NAME = 'manuscript_attribution_checks'
      AND is_trashed_unsubmitted_manuscript(OLD.workspace_id)
    THEN
      RETURN OLD;
    END IF;
    IF TG_TABLE_NAME = 'manuscript_attribution_decisions' AND EXISTS (
      SELECT 1 FROM "manuscript_attribution_checks" mac
      WHERE mac.id = OLD.check_id
        AND is_trashed_unsubmitted_manuscript(mac.workspace_id)
    ) THEN
      RETURN OLD;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'manuscript_attribution_decisions' THEN
    RAISE EXCEPTION 'Manuscript attribution history is append-only';
  END IF;
  IF (to_jsonb(OLD) - ARRAY['status', 'verified_at']) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status', 'verified_at']) THEN
    RAISE EXCEPTION 'Manuscript attribution snapshot payload is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION protect_manuscript_integrity_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME IN ('manuscript_integrity_records', 'manuscript_ai_acceptances') AND (
      EXISTS (
        SELECT 1 FROM "projects" p
        WHERE p.id = OLD.project_id
          AND p.deleted_at IS NOT NULL
          AND p.purge_at IS NOT NULL
          AND p.purge_at <= now()
      )
      OR is_trashed_unsubmitted_manuscript(OLD.workspace_id)
    ) THEN
      RETURN OLD;
    ELSIF TG_TABLE_NAME = 'manuscript_integrity_acknowledgements' AND EXISTS (
      SELECT 1 FROM "manuscript_integrity_records" mir
      JOIN "projects" p ON p.id = mir.project_id
      WHERE mir.id = OLD.record_id
        AND (
          (p.deleted_at IS NOT NULL AND p.purge_at IS NOT NULL AND p.purge_at <= now())
          OR is_trashed_unsubmitted_manuscript(mir.workspace_id)
        )
    ) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Integrity accountability records are append-only; use the privacy retention process';
END $$;
