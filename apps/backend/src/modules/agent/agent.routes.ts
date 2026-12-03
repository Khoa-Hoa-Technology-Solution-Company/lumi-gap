import { Router } from "express";
import { requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { AiConnectionDraftSchema, AiPreferenceSchema } from "../user-ai/user-ai.schema.js";
import { agentController } from "./agent.controller.js";
import {
  AgentCreateMemorySchema, AgentIdParamsSchema, AgentListConversationsQuerySchema, AgentRuleSchema, AgentSendMessageSchema,
  AgentUpdateRuleSchema, AgentUpdateSettingsSchema, SaveAgentAiConnectionSchema,
} from "./agent.schema.js";

/** Each message can run several model and tool calls; keep one user from draining the agent's quota. */
const agentChatLimiter = createRateLimiter("agent-chat", {
  windowMs: 60_000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user!.sub,
  message: { success: false, error: { code: "TOO_MANY_REQUESTS", message: "You are sending messages too quickly. Please wait a moment." } },
});

const idParams = validate(AgentIdParamsSchema, "params");

/** Mounted at /agent: the signed-in user's own assistant data only. */
export const agentRouter: Router = Router();
agentRouter.use(requireAuth);
agentRouter.get("/conversations", validate(AgentListConversationsQuerySchema, "query"), agentController.listConversations);
agentRouter.delete("/conversations", agentController.clearConversations);
agentRouter.get("/conversations/:id", idParams, agentController.getConversation);
agentRouter.delete("/conversations/:id", idParams, agentController.deleteConversation);
agentRouter.post("/messages", agentChatLimiter, validate(AgentSendMessageSchema), agentController.sendMessage);
agentRouter.post("/actions/:id/confirm", idParams, agentController.confirmAction);
agentRouter.post("/actions/:id/reject", idParams, agentController.rejectAction);
agentRouter.get("/settings", agentController.getSettings);
agentRouter.patch("/settings", validate(AgentUpdateSettingsSchema), agentController.updateSettings);
agentRouter.delete("/settings/habits", agentController.resetHabits);
agentRouter.post("/rules", validate(AgentRuleSchema), agentController.createRule);
agentRouter.patch("/rules/:id", idParams, validate(AgentUpdateRuleSchema), agentController.updateRule);
agentRouter.delete("/rules/:id", idParams, agentController.deleteRule);
agentRouter.get("/memories", agentController.listMemories);
agentRouter.post("/memories", validate(AgentCreateMemorySchema), agentController.createMemory);
agentRouter.delete("/memories", agentController.clearMemories);
agentRouter.delete("/memories/:id", idParams, agentController.deleteMemory);

/** Mounted at /admin/agent-connections: the AI connection used only by the agent, admins only. */
export const agentAdminRouter: Router = Router();
agentAdminRouter.use(requireAuth, requireSystemRole("ADMIN"));
agentAdminRouter.get("/", agentController.adminList);
agentAdminRouter.post("/models", validate(AiConnectionDraftSchema), agentController.adminModels);
agentAdminRouter.post("/connections", validate(SaveAgentAiConnectionSchema), agentController.adminSave);
agentAdminRouter.put("/active", validate(AiPreferenceSchema), agentController.adminActivate);
agentAdminRouter.delete("/connections/:id", idParams, agentController.adminRemove);
