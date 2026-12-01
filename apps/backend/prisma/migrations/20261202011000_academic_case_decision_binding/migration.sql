-- Appeal rights remain bound to the adverse decision after responses or resolution.
ALTER TABLE academic_profile_reports ADD COLUMN adverse_decision varchar(32), ADD COLUMN decision_version integer;
