-- Additive hardening for email verification token lifecycle and idempotent welcome email delivery.
-- Safe for existing rows: backfills email & purpose from user_emails and reconciles any duplicate
-- active verification tokens before applying the partial unique index.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "welcome_email_sent_at" TIMESTAMPTZ(6);

-- Mark already-verified legacy accounts as having completed initial activation so
-- future verification retries or logins never emit unexpected welcome emails.
UPDATE "users"
SET "welcome_email_sent_at" = COALESCE("welcome_email_sent_at", "email_verified_at")
WHERE "email_verified_at" IS NOT NULL AND "welcome_email_sent_at" IS NULL;

ALTER TABLE "email_verification_tokens"
  ADD COLUMN IF NOT EXISTS "email" VARCHAR(320),
  ADD COLUMN IF NOT EXISTS "purpose" VARCHAR(40) NOT NULL DEFAULT 'PRIMARY_EMAIL_VERIFICATION',
  ADD COLUMN IF NOT EXISTS "delivery_state" VARCHAR(24) NOT NULL DEFAULT 'SENT',
  ADD COLUMN IF NOT EXISTS "invalidated_at" TIMESTAMPTZ(6);

-- Backfill immutable email snapshot and purpose from user_emails for existing rows.
UPDATE "email_verification_tokens" AS evt
SET
  "email" = ue."normalized_email",
  "purpose" = CASE WHEN ue."is_primary" THEN 'PRIMARY_EMAIL_VERIFICATION' ELSE 'SECONDARY_EMAIL_VERIFICATION' END
FROM "user_emails" AS ue
WHERE evt."user_email_id" = ue."id"
  AND evt."email" IS NULL;

-- Reconcile any duplicate active (unconsumed, un-invalidated) tokens per (user_email_id, purpose)
-- by keeping only the most recently created token active and invalidating older duplicates.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "user_email_id", "purpose"
      ORDER BY "created_at" DESC, "id" DESC
    ) AS rn
  FROM "email_verification_tokens"
  WHERE "user_email_id" IS NOT NULL
    AND "consumed_at" IS NULL
    AND "invalidated_at" IS NULL
)
UPDATE "email_verification_tokens" AS evt
SET "invalidated_at" = NOW()
FROM ranked
WHERE evt."id" = ranked."id"
  AND ranked.rn > 1;

CREATE INDEX IF NOT EXISTS "email_verification_tokens_email_purpose_state_idx"
  ON "email_verification_tokens" ("user_email_id", "purpose", "consumed_at", "invalidated_at");

CREATE UNIQUE INDEX IF NOT EXISTS "email_verification_tokens_one_active_per_email_purpose_idx"
  ON "email_verification_tokens" ("user_email_id", "purpose")
  WHERE "user_email_id" IS NOT NULL
    AND "consumed_at" IS NULL
    AND "invalidated_at" IS NULL;
