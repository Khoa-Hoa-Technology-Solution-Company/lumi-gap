BEGIN;

ALTER TABLE mentorship_requests ADD COLUMN accepted_scope jsonb;

CREATE FUNCTION guard_mentorship_accepted_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.accepted_scope IS NOT NULL THEN
      RAISE EXCEPTION 'Mentoring scope is recorded only on invitation acceptance' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.accepted_scope IS DISTINCT FROM OLD.accepted_scope AND (
    OLD.accepted_scope IS NOT NULL OR NEW.accepted_scope IS NULL OR
    OLD.status <> 'PENDING' OR NEW.status <> 'ACCEPTED' OR
    OLD.direction <> 'PROJECT_TO_LECTURER' OR jsonb_typeof(NEW.accepted_scope) <> 'object'
  ) THEN
    RAISE EXCEPTION 'Accepted mentoring scope is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER mentorship_accepted_scope_guard
  BEFORE INSERT OR UPDATE ON mentorship_requests
  FOR EACH ROW EXECUTE FUNCTION guard_mentorship_accepted_scope();

COMMIT;
