-- Optional per-schedule image model for scheduled community posts (null = server default for the AI connection).
BEGIN;
ALTER TABLE "community_post_schedules" ADD COLUMN "image_model" TEXT;
ALTER TABLE "community_post_schedules" ADD CONSTRAINT "community_post_schedules_image_model_check" CHECK ("image_model" IS NULL OR char_length("image_model") <= 120);
COMMIT;
