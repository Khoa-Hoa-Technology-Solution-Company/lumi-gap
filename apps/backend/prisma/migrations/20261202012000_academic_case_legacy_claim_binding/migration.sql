-- Bind migrated current positions even when no historic request row exists.
-- Never exposed through the public report DTO or used to infer identity.
ALTER TABLE academic_profile_reports ADD COLUMN claim_fingerprint char(64);
