BEGIN;
-- Conversation replies may be short; the existing VARCHAR(2000) maximum stays unchanged.
ALTER TABLE mentorship_request_messages DROP CONSTRAINT mentorship_request_messages_body_check;
ALTER TABLE mentorship_request_messages ADD CONSTRAINT mentorship_request_messages_body_check
  CHECK (char_length(btrim(body)) >= 1);
COMMIT;
