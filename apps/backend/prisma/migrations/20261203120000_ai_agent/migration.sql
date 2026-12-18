BEGIN;
-- LumiGap Agent: in-app AI assistant with conversation history, per-user rules, embedded long-term memory and
-- write actions that wait for the user's confirmation.

-- Admin-managed AI connection used only by the agent. At most one is active.
CREATE TABLE "agent_ai_connections" (
  "id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "provider" VARCHAR(24) NOT NULL,
  "base_url" TEXT NOT NULL,
  "encrypted_key" TEXT,
  "model" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT false,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "agent_ai_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_ai_connections_provider_check" CHECK ("provider" IN ('gemini', 'openai-compatible')),
  CONSTRAINT "agent_ai_connections_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "agent_ai_connections_single_active_idx" ON "agent_ai_connections"("is_active") WHERE "is_active";

CREATE TABLE "agent_settings" (
  "user_id" UUID NOT NULL,
  "memory_enabled" BOOLEAN NOT NULL DEFAULT true,
  "custom_instructions" TEXT,
  "habits" JSONB NOT NULL DEFAULT '{}',
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "agent_settings_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "agent_settings_custom_instructions_length" CHECK ("custom_instructions" IS NULL OR char_length("custom_instructions") <= 2000),
  CONSTRAINT "agent_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE TABLE "agent_rules" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "content" VARCHAR(500) NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "agent_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_rules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "agent_rules_user_id_idx" ON "agent_rules"("user_id");

CREATE TABLE "agent_conversations" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "last_message_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_conversations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "agent_conversations_user_id_last_message_at_idx" ON "agent_conversations"("user_id", "last_message_at");

CREATE TABLE "agent_messages" (
  "id" UUID NOT NULL,
  "conversation_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "role" VARCHAR(16) NOT NULL,
  "content" TEXT NOT NULL,
  "client_key" UUID,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_messages_role_check" CHECK ("role" IN ('user', 'assistant')),
  CONSTRAINT "agent_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE CASCADE,
  CONSTRAINT "agent_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "agent_messages_conversation_id_role_client_key_key" ON "agent_messages"("conversation_id", "role", "client_key");
CREATE INDEX "agent_messages_conversation_id_created_at_idx" ON "agent_messages"("conversation_id", "created_at");

CREATE TABLE "agent_memories" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "content" VARCHAR(500) NOT NULL,
  "content_hash" VARCHAR(64) NOT NULL,
  "source" VARCHAR(16) NOT NULL,
  "importance" SMALLINT NOT NULL DEFAULT 3,
  "embedding" vector(768),
  "last_used_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "agent_memories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_memories_kind_check" CHECK ("kind" IN ('fact', 'preference', 'habit', 'goal')),
  CONSTRAINT "agent_memories_source_check" CHECK ("source" IN ('auto', 'explicit')),
  CONSTRAINT "agent_memories_importance_check" CHECK ("importance" BETWEEN 1 AND 5),
  CONSTRAINT "agent_memories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "agent_memories_user_id_content_hash_key" ON "agent_memories"("user_id", "content_hash");
CREATE INDEX "agent_memories_user_id_importance_idx" ON "agent_memories"("user_id", "importance");

CREATE TABLE "agent_actions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "conversation_id" UUID NOT NULL,
  "tool_name" VARCHAR(64) NOT NULL,
  "args" JSONB NOT NULL,
  "summary" VARCHAR(500) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  "result" JSONB,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),
  CONSTRAINT "agent_actions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "agent_actions_status_check" CHECK ("status" IN ('PENDING', 'CONFIRMED', 'REJECTED', 'FAILED', 'EXPIRED')),
  CONSTRAINT "agent_actions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "agent_actions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE CASCADE
);
CREATE INDEX "agent_actions_user_id_status_idx" ON "agent_actions"("user_id", "status");
CREATE INDEX "agent_actions_conversation_id_idx" ON "agent_actions"("conversation_id");
COMMIT;
