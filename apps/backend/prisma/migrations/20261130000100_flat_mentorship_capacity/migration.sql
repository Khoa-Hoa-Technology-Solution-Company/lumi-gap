BEGIN;
-- Historical role metadata and consent snapshots remain untouched.
ALTER TABLE mentorship_applications DROP CONSTRAINT IF EXISTS mentorship_applications_mentor_role_check;
ALTER TABLE mentorship_applications ADD CONSTRAINT mentorship_applications_mentor_role_check CHECK (mentor_role IN ('UNASSIGNED','PRIMARY','SECONDARY'));
ALTER TABLE mentorship_applications ALTER COLUMN mentor_role SET DEFAULT 'UNASSIGNED';
CREATE OR REPLACE FUNCTION check_mentor_assignment_position() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.project_id<>OLD.project_id OR NEW.mentor_user_id<>OLD.mentor_user_id OR NEW.source_request_id<>OLD.source_request_id) THEN
  RAISE EXCEPTION 'Mentorship consent identity is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status='ACTIVE' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.mentor_role IS DISTINCT FROM NEW.mentor_role) THEN
  PERFORM id FROM projects WHERE id=NEW.project_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM mentorship_requests q WHERE q.id=NEW.source_request_id AND q.project_id=NEW.project_id
    AND q.mentor_user_id=NEW.mentor_user_id AND q.status='ACCEPTED'
    AND (TG_OP='UPDATE' OR NEW.mentor_role='UNASSIGNED' OR q.mentor_role=NEW.mentor_role)) THEN
   RAISE EXCEPTION 'Active assignment requires matching accepted consent' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM mentor_relationships WHERE project_id=NEW.project_id AND status='ACTIVE' AND id<>NEW.id)>=2 THEN
   RAISE EXCEPTION 'At most two active mentors' USING ERRCODE='23514';
  END IF;
  IF NEW.mentor_role<>'UNASSIGNED' AND EXISTS(SELECT 1 FROM mentorship_requests WHERE project_id=NEW.project_id AND mentor_role=NEW.mentor_role AND status='PENDING') THEN
   RAISE EXCEPTION 'Review historical competing invitations before assigning this role' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_mentor_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid;
BEGIN
 SELECT project_id INTO pid FROM mentor_invitation_plans WHERE id=NEW.plan_id;
 PERFORM id FROM projects WHERE id=pid FOR UPDATE;
 IF TG_OP='UPDATE' AND (OLD.plan_id<>NEW.plan_id OR OLD.mentor_user_id<>NEW.mentor_user_id OR
   (OLD.status='INVITED' AND (NEW.mentor_role<>OLD.mentor_role OR NEW.status NOT IN (OLD.status,'REMOVED') OR NEW.priority<>OLD.priority))) THEN
  RAISE EXCEPTION 'Sent candidate identity and role are immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status<>'REMOVED' AND (SELECT count(*) FROM mentor_candidates WHERE plan_id=NEW.plan_id AND status<>'REMOVED' AND id<>NEW.id)>=4 THEN
  RAISE EXCEPTION 'At most four distinct candidates per plan' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
COMMIT;
