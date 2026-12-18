BEGIN;
-- Notifications carry a catalog key and its params so the text is rendered in the reader's language.
-- Rows written before this migration keep NULL here and show their stored title and message.
ALTER TABLE notifications ADD COLUMN message_key VARCHAR(80);
ALTER TABLE notifications ADD COLUMN message_params JSONB;
-- The app language of each device, used to render push notifications. NULL means English.
ALTER TABLE device_tokens ADD COLUMN locale VARCHAR(8);
ALTER TABLE device_tokens ADD CONSTRAINT device_tokens_locale_check CHECK (locale IS NULL OR locale IN ('en', 'vi'));
COMMIT;
