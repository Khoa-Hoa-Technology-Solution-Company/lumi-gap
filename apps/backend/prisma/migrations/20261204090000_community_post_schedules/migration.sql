BEGIN;
-- Scheduled AI community posts: admin-defined slots at which the community-summary worker writes a news digest
-- (LumiGap papers and gaps, RSS feeds) with an AI illustration and publishes it to the forum.

CREATE TABLE "community_post_schedules" (
  "id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "category_id" UUID NOT NULL,
  "research_community_id" UUID,
  "author_id" UUID NOT NULL,
  "times" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "days_of_week" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  "topics" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "use_lumigap" BOOLEAN NOT NULL DEFAULT true,
  "rss_feeds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "generate_image" BOOLEAN NOT NULL DEFAULT true,
  "language" VARCHAR(8) NOT NULL DEFAULT 'vi',
  "instructions" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "next_run_at" TIMESTAMPTZ(6),
  "last_run_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "community_post_schedules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "community_post_schedules_language_check" CHECK ("language" IN ('vi', 'en')),
  CONSTRAINT "community_post_schedules_instructions_length" CHECK ("instructions" IS NULL OR char_length("instructions") <= 1000),
  CONSTRAINT "community_post_schedules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "communities"("id") ON DELETE CASCADE,
  CONSTRAINT "community_post_schedules_research_community_id_fkey" FOREIGN KEY ("research_community_id") REFERENCES "communities"("id") ON DELETE CASCADE,
  CONSTRAINT "community_post_schedules_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "community_post_schedules_enabled_next_run_at_idx" ON "community_post_schedules"("enabled", "next_run_at");

CREATE TABLE "community_post_images" (
  "id" UUID NOT NULL,
  "mime_type" VARCHAR(32) NOT NULL,
  "data" BYTEA NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "community_post_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "community_post_images_mime_type_check" CHECK ("mime_type" IN ('image/png', 'image/jpeg', 'image/webp'))
);

CREATE TABLE "community_post_runs" (
  "id" UUID NOT NULL,
  "schedule_id" UUID NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
  "trigger" VARCHAR(16) NOT NULL DEFAULT 'SCHEDULE',
  "post_id" UUID,
  "title" VARCHAR(240),
  "image_id" UUID,
  "source_keys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "message" TEXT,
  "started_at" TIMESTAMPTZ(6),
  "finished_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "community_post_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "community_post_runs_status_check" CHECK ("status" IN ('QUEUED', 'RUNNING', 'PUBLISHED', 'SKIPPED', 'FAILED')),
  CONSTRAINT "community_post_runs_trigger_check" CHECK ("trigger" IN ('SCHEDULE', 'MANUAL')),
  CONSTRAINT "community_post_runs_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "community_post_schedules"("id") ON DELETE CASCADE,
  CONSTRAINT "community_post_runs_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "forum_posts"("id") ON DELETE SET NULL,
  CONSTRAINT "community_post_runs_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "community_post_images"("id") ON DELETE SET NULL
);
CREATE INDEX "community_post_runs_schedule_id_created_at_idx" ON "community_post_runs"("schedule_id", "created_at");

COMMIT;
