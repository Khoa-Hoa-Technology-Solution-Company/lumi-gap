-- What a pooled key serves: ALL (default, every call), GENERATE (LLM text/JSON only) or EMBED (embeddings only).
-- Lets an admin give extraction and embeddings their own keys so the two run side by side. OpenAlex keys stay ALL.
ALTER TABLE "platform_api_keys"
  ADD COLUMN "purpose" VARCHAR(16) NOT NULL DEFAULT 'ALL',
  ADD CONSTRAINT "platform_api_keys_purpose_check" CHECK ("purpose" IN ('ALL', 'GENERATE', 'EMBED'));
