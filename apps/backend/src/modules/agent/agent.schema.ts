import { z } from "zod";
import { AiConnectionDraftSchema } from "../user-ai/user-ai.schema.js";

export const SaveAgentAiConnectionSchema = AiConnectionDraftSchema.extend({
  name: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(200),
});
export type SaveAgentAiConnectionInput = z.infer<typeof SaveAgentAiConnectionSchema>;

export const AgentSendMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Write a message").max(4000),
  clientKey: z.string().uuid(),
  currentPath: z.string().trim().max(300).regex(/^\/[^\s]*$/, "Must be an in-app path").optional(),
}).strict();
export type AgentSendMessageInput = z.infer<typeof AgentSendMessageSchema>;

export const AgentIdParamsSchema = z.object({ id: z.string().uuid() });

export const AgentListConversationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const AgentUpdateSettingsSchema = z.object({
  memoryEnabled: z.boolean().optional(),
  persona: z.enum(["assistant", "peer", "expert"]).optional(),
  customInstructions: z.string().trim().max(2000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Nothing to update");
export type AgentUpdateSettingsInput = z.infer<typeof AgentUpdateSettingsSchema>;

export const AgentRuleSchema = z.object({
  content: z.string().trim().min(3).max(500),
  isEnabled: z.boolean().optional(),
}).strict();
export const AgentUpdateRuleSchema = AgentRuleSchema.partial().strict().refine((value) => Object.keys(value).length > 0, "Nothing to update");

export const AgentMemoryKindSchema = z.enum(["fact", "preference", "habit", "goal"]);
export const AgentCreateMemorySchema = z.object({
  kind: AgentMemoryKindSchema.default("fact"),
  content: z.string().trim().min(3).max(500),
}).strict();
