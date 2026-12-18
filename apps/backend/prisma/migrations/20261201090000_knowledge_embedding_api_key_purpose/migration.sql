ALTER TABLE "platform_api_keys"
  DROP CONSTRAINT "platform_api_keys_purpose_check",
  ADD CONSTRAINT "platform_api_keys_purpose_check" CHECK (
    "purpose" IN ('ALL', 'GENERATE', 'EMBED')
    OR ("purpose" = 'KNOWLEDGE_EMBED' AND "provider" = 'GEMINI')
  );
