BEGIN;
-- Preserve existing reusable drafts under the empty recipient key.
ALTER TABLE mentorship_drafts ADD COLUMN recipient_key VARCHAR(36) NOT NULL DEFAULT '';
ALTER TABLE mentorship_drafts DROP CONSTRAINT mentorship_drafts_project_id_user_id_direction_key;
ALTER TABLE mentorship_drafts ADD CONSTRAINT mentorship_drafts_recipient_key UNIQUE(project_id, user_id, direction, recipient_key);
COMMIT;
