-- LumiGap Agent persona: how the agent talks to the user (balanced assistant, research peer, senior expert).
ALTER TABLE "agent_settings" ADD COLUMN "persona" VARCHAR(20) NOT NULL DEFAULT 'assistant';
ALTER TABLE "agent_settings" ADD CONSTRAINT "agent_settings_persona_check" CHECK ("persona" IN ('assistant', 'peer', 'expert'));
