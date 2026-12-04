import type { Request, Response } from "express";
import { agentService } from "./agent.service.js";
import { agentAiService } from "./agent-ai.service.js";

const userId = (req: Request) => req.user!.sub;
const param = (req: Request) => String(req.params.id);
const ok = (res: Response, data?: unknown) => res.json(data === undefined ? { success: true } : { success: true, data });

/** Thin HTTP handlers for /agent (every signed-in user) and /admin/agent-connections (admins). */
export const agentController = {
  listConversations: async (req: Request, res: Response) => ok(res, await agentService.listConversations(userId(req), Number(req.query.limit ?? 30))),
  getConversation: async (req: Request, res: Response) => ok(res, await agentService.getConversation(userId(req), param(req))),
  deleteConversation: async (req: Request, res: Response) => { await agentService.deleteConversation(userId(req), param(req)); ok(res); },
  clearConversations: async (req: Request, res: Response) => { await agentService.clearConversations(userId(req)); ok(res); },
  sendMessage: async (req: Request, res: Response) => ok(res, await agentService.sendMessage(userId(req), req.user!.role, req.body)),
  confirmAction: async (req: Request, res: Response) => ok(res, await agentService.resolveAction(userId(req), req.user!.role, param(req), "confirm")),
  rejectAction: async (req: Request, res: Response) => ok(res, await agentService.resolveAction(userId(req), req.user!.role, param(req), "reject")),

  getSettings: async (req: Request, res: Response) => ok(res, await agentService.getSettings(userId(req))),
  updateSettings: async (req: Request, res: Response) => ok(res, await agentService.updateSettings(userId(req), req.body)),
  resetHabits: async (req: Request, res: Response) => { await agentService.resetHabits(userId(req)); ok(res); },
  createRule: async (req: Request, res: Response) => ok(res, await agentService.createRule(userId(req), req.body)),
  updateRule: async (req: Request, res: Response) => ok(res, await agentService.updateRule(userId(req), param(req), req.body)),
  deleteRule: async (req: Request, res: Response) => { await agentService.deleteRule(userId(req), param(req)); ok(res); },
  listMemories: async (req: Request, res: Response) => ok(res, await agentService.listMemories(userId(req))),
  createMemory: async (req: Request, res: Response) => ok(res, await agentService.createMemory(userId(req), req.body)),
  deleteMemory: async (req: Request, res: Response) => { await agentService.deleteMemory(userId(req), param(req)); ok(res); },
  clearMemories: async (req: Request, res: Response) => { await agentService.clearMemories(userId(req)); ok(res); },

  adminList: async (_req: Request, res: Response) => ok(res, await agentAiService.list()),
  adminModels: async (req: Request, res: Response) => ok(res, await agentAiService.models(req.body)),
  adminSave: async (req: Request, res: Response) => ok(res, await agentAiService.save(userId(req), req.body)),
  adminActivate: async (req: Request, res: Response) => ok(res, await agentAiService.activate(userId(req), req.body.connectionId)),
  adminRemove: async (req: Request, res: Response) => { await agentAiService.remove(userId(req), param(req)); ok(res); },
};
