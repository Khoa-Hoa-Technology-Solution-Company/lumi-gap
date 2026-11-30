BEGIN;
-- Retire the original named-role constraint as well as widening the schema default.
-- The replacement constraint installed above retains historical role values.
ALTER TABLE mentorship_applications DROP CONSTRAINT IF EXISTS mentorship_application_role;
COMMIT;
