-- An OpenAI-compatible endpoint (a local model, OpenRouter, ...) in the platform key pool, used only for paper
-- extraction. It needs the endpoint and the model besides the key; Gemini and OpenAlex keys leave both null.
ALTER TABLE "platform_api_keys"
  ALTER COLUMN "provider" TYPE VARCHAR(32),
  ADD COLUMN "base_url" VARCHAR(500),
  ADD COLUMN "model" VARCHAR(200);

ALTER TABLE "platform_api_keys"
  DROP CONSTRAINT "platform_api_keys_provider_check",
  ADD CONSTRAINT "platform_api_keys_provider_check" CHECK ("provider" IN ('GEMINI', 'OPENALEX', 'OPENAI_COMPATIBLE')),
  ADD CONSTRAINT "platform_api_keys_endpoint_check" CHECK ("provider" <> 'OPENAI_COMPATIBLE' OR ("base_url" IS NOT NULL AND "model" IS NOT NULL));
