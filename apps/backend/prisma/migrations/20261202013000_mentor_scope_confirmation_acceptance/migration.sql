BEGIN;

-- The invited lecturer can append scope responses during acceptance. The API checks
-- actor identity and exact shared scope IDs; all original proposal terms stay immutable.
CREATE OR REPLACE FUNCTION guard_mentor_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  terms_confirmation_allowed BOOLEAN := false;
BEGIN
  PERFORM id FROM projects WHERE id = NEW.project_id FOR UPDATE;
  IF TG_OP = 'UPDATE' AND NEW.terms_snapshot IS DISTINCT FROM OLD.terms_snapshot THEN
    IF OLD.status = 'PENDING' AND NEW.status = 'ACCEPTED'
      AND OLD.direction = 'PROJECT_TO_LECTURER'
      AND jsonb_typeof(NEW.terms_snapshot) = 'object'
      AND NOT COALESCE(OLD.terms_snapshot ? 'needConfirmations', false)
      AND jsonb_typeof(NEW.terms_snapshot->'needConfirmations') = 'array'
    THEN
      IF jsonb_array_length(NEW.terms_snapshot->'needConfirmations') BETWEEN 1 AND 16
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(NEW.terms_snapshot->'needConfirmations') c
          WHERE jsonb_typeof(c) IS DISTINCT FROM 'object'
            OR jsonb_typeof(c->'needId') IS DISTINCT FROM 'string'
            OR char_length(btrim(c->>'needId')) NOT BETWEEN 1 AND 200
            OR jsonb_typeof(c->'needTitle') IS DISTINCT FROM 'string'
            OR char_length(btrim(c->>'needTitle')) NOT BETWEEN 1 AND 160
            OR COALESCE(c->>'response', '') NOT IN ('CAN_SUPPORT', 'NEEDS_DISCUSSION', 'OUTSIDE_SCOPE')
        )
        AND (SELECT count(DISTINCT c->>'needId') FROM jsonb_array_elements(NEW.terms_snapshot->'needConfirmations') c)
          = jsonb_array_length(NEW.terms_snapshot->'needConfirmations')
      THEN
        IF OLD.terms_snapshot IS NULL OR OLD.terms_snapshot = 'null'::jsonb THEN
          terms_confirmation_allowed :=
            NEW.terms_snapshot->>'proposalKind' = 'INVITATION'
            AND NEW.terms_snapshot->'supportAreas' = '[]'::jsonb
            AND NEW.terms_snapshot->>'consentActorId' = NEW.mentor_user_id::text
            AND (NEW.terms_snapshot->>'consentConfirmedAt')::timestamptz = NEW.responded_at
            AND NEW.terms_snapshot - ARRAY['proposalKind', 'supportAreas', 'consentActorId', 'consentConfirmedAt', 'needConfirmations'] = '{}'::jsonb;
        ELSE
          terms_confirmation_allowed := NEW.terms_snapshot - 'needConfirmations' = OLD.terms_snapshot;
        END IF;
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.project_id <> OLD.project_id OR NEW.mentor_user_id <> OLD.mentor_user_id OR
    NEW.mentor_role <> OLD.mentor_role OR NEW.requested_by <> OLD.requested_by OR
    NEW.direction <> OLD.direction OR NEW.message IS DISTINCT FROM OLD.message OR
    NEW.invitation_snapshot IS DISTINCT FROM OLD.invitation_snapshot OR
    (NEW.terms_snapshot IS DISTINCT FROM OLD.terms_snapshot AND NOT COALESCE(terms_confirmation_allowed, false)) OR
    NEW.proposal_version <> OLD.proposal_version OR NEW.previous_request_id IS DISTINCT FROM OLD.previous_request_id OR
    NEW.candidate_id IS DISTINCT FROM OLD.candidate_id OR NEW.reservation_enforced <> OLD.reservation_enforced
  ) THEN
    RAISE EXCEPTION 'Sent invitation content and role are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'PENDING' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NEW.candidate_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM mentor_candidates c JOIN mentor_invitation_plans p ON p.id = c.plan_id
      WHERE c.id = NEW.candidate_id AND p.project_id = NEW.project_id AND p.status = 'ACTIVE'
        AND c.mentor_user_id = NEW.mentor_user_id AND (NEW.mentor_role = 'UNASSIGNED' OR c.mentor_role = NEW.mentor_role) AND c.status = 'PLANNED'
    ) THEN
      RAISE EXCEPTION 'Candidate must match this project and lecturer' USING ERRCODE = '23514';
    END IF;
    IF NEW.mentor_role <> 'UNASSIGNED' AND (
      NOT NEW.reservation_enforced OR
      EXISTS (SELECT 1 FROM mentorship_requests WHERE project_id = NEW.project_id AND mentor_role = NEW.mentor_role AND status = 'PENDING' AND id <> NEW.id) OR
      EXISTS (SELECT 1 FROM mentor_relationships WHERE project_id = NEW.project_id AND mentor_role = NEW.mentor_role AND status = 'ACTIVE')
    ) THEN
      RAISE EXCEPTION 'Mentor role is already reserved or assigned' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

COMMIT;
