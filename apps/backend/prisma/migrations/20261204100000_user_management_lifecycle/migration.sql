-- Additive migration for Admin User Management lifecycle:
-- 1) account_invitations table for passwordless activation invitations & 2-step admin promotion workflow
-- 2) partial unique index for single active ADMIN_EMAIL_CHANGE verification token per user
-- 3) composite indexes for logical session queries (refresh_tokens) and per-user audit timelines (audit_logs)
-- 4) non-destructive backfill of missing primary user_emails rows to keep User.email and UserEmail consistent

CREATE TABLE IF NOT EXISTS "account_invitations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "email" VARCHAR(320) NOT NULL,
  "intended_role" VARCHAR(24) NOT NULL DEFAULT 'USER',
  "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  "delivery_status" VARCHAR(24) NOT NULL DEFAULT 'NOT_SENT',
  "token_hash" TEXT,
  "reason" VARCHAR(500),
  "invited_by_id" UUID NOT NULL,
  "last_sent_at" TIMESTAMPTZ(6),
  "last_delivery_error" VARCHAR(400),
  "expires_at" TIMESTAMPTZ(6),
  "consumed_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "revoked_by_id" UUID,
  "revoke_reason" VARCHAR(500),
  "confirmed_at" TIMESTAMPTZ(6),
  "confirmed_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "account_invitations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_invitations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "account_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "account_invitations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "account_invitations_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "account_invitations_token_hash_key"
  ON "account_invitations" ("token_hash")
  WHERE "token_hash" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "account_invitations_user_id_created_at_idx"
  ON "account_invitations" ("user_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "account_invitations_status_intended_role_idx"
  ON "account_invitations" ("status", "intended_role");

CREATE INDEX IF NOT EXISTS "account_invitations_email_idx"
  ON "account_invitations" ("email");

-- Enforce at most one open invitation (pending activation or awaiting admin confirmation) per user.
CREATE UNIQUE INDEX IF NOT EXISTS "account_invitations_one_open_per_user_idx"
  ON "account_invitations" ("user_id")
  WHERE "status" IN ('PENDING', 'AWAITING_ADMIN_CONFIRMATION');

-- Enforce at most one active admin-initiated email change token per user.
CREATE UNIQUE INDEX IF NOT EXISTS "email_verification_tokens_one_active_admin_email_change_idx"
  ON "email_verification_tokens" ("user_id")
  WHERE "purpose" = 'ADMIN_EMAIL_CHANGE'
    AND "consumed_at" IS NULL
    AND "invalidated_at" IS NULL;

-- Optimize logical session grouping and active session counts per user.
CREATE INDEX IF NOT EXISTS "refresh_tokens_user_id_family_id_created_at_idx"
  ON "refresh_tokens" ("user_id", "family_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "refresh_tokens_user_id_revoked_at_expires_at_idx"
  ON "refresh_tokens" ("user_id", "revoked_at", "expires_at");

-- Optimize per-user audit log timeline queries.
CREATE INDEX IF NOT EXISTS "audit_logs_target_record_id_created_at_idx"
  ON "audit_logs" ("target_record_id", "created_at" DESC);

-- Non-destructive backfill: ensure every existing user has a matching primary user_emails row
-- without altering roles, account statuses, or email verification timestamps.
INSERT INTO "user_emails" ("id", "user_id", "normalized_email", "is_primary", "purpose", "verified_at", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  u."id",
  LOWER(TRIM(u."email")),
  TRUE,
  'ACCOUNT',
  u."email_verified_at",
  u."created_at",
  NOW()
FROM "users" u
WHERE NOT EXISTS (
  SELECT 1
  FROM "user_emails" ue
  WHERE ue."user_id" = u."id" AND ue."is_primary" = TRUE
)
AND NOT EXISTS (
  SELECT 1
  FROM "user_emails" ue_conflict
  WHERE ue_conflict."normalized_email" = LOWER(TRIM(u."email"))
)
ON CONFLICT ("normalized_email") DO NOTHING;
