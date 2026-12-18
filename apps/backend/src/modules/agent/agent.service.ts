import type {
  AgentAction, AgentActionResolution, AgentActionStatus, AgentConversation, AgentConversationDetail, AgentMemory, AgentMessage,
  AgentMemoryKind, AgentMessageMetadata, AgentRule, AgentSendMessageResponse, AgentSettings,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { generateWithTools } from "../llm/gemini.client.js";
import { cachedGenerate } from "../llm/llm.run.js";
import { resolveAiUser } from "../user-ai/user-ai.service.js";
import { withAgentAi } from "./agent-ai.runtime.js";
import { enqueueMemoryExtraction, recallMemories, redactSensitive, saveMemory, toAgentMemory } from "./agent.memory.js";
import { buildAgentPrompt, buildAgentSystemPrompt, toPersona } from "./agent.prompt.js";
import { agentToolsFor, executeAgentTool, isAgentAdmin, runConfirmedAction, type AgentToolContext } from "./agent.tools.js";
import type { AgentSendMessageInput, AgentUpdateSettingsInput } from "./agent.schema.js";

const PROMPT_VERSION = "agent-chat-v4";
/** Messages of the conversation given to the model as history. */
const HISTORY_MESSAGES = 14;
/** Memory extraction runs every this many user messages in a conversation. */
const MEMORY_EVERY_TURNS = 3;
const MAX_RULES = 30;
const MAX_CONVERSATIONS_KEPT = 200;

type MessageRow = { id: string; conversationId: string; role: string; content: string; metadata: unknown; createdAt: Date };
type ActionRow = { id: string; toolName: string; summary: string; status: string; expiresAt: Date; result: unknown };
type ConversationRow = { id: string; title: string; lastMessageAt: Date; createdAt: Date };

function toConversation(row: ConversationRow): AgentConversation {
  return { id: row.id, title: row.title, lastMessageAt: row.lastMessageAt.toISOString(), createdAt: row.createdAt.toISOString() };
}

function toAction(row: ActionRow): AgentAction {
  const expired = row.status === "PENDING" && row.expiresAt.getTime() < Date.now();
  const result = (row.result ?? null) as { message?: string; path?: string } | null;
  return { id: row.id, toolName: row.toolName, summary: row.summary, status: (expired ? "EXPIRED" : row.status) as AgentActionStatus, expiresAt: row.expiresAt.toISOString(), resultMessage: result?.message ?? null, resultPath: result?.path ?? null };
}

function toMessage(row: MessageRow, actions: Map<string, ActionRow>): AgentMessage {
  const metadata = (row.metadata ?? null) as AgentMessageMetadata | null;
  return {
    id: row.id, conversationId: row.conversationId, role: row.role as AgentMessage["role"], content: row.content, metadata,
    actions: (metadata?.actionIds ?? []).map((id) => actions.get(id)).filter((action): action is ActionRow => Boolean(action)).map(toAction),
    createdAt: row.createdAt.toISOString(),
  };
}

async function actionsFor(rows: MessageRow[]): Promise<Map<string, ActionRow>> {
  const ids = rows.flatMap((row) => ((row.metadata ?? null) as AgentMessageMetadata | null)?.actionIds ?? []);
  if (!ids.length) return new Map();
  const actions = await getPrisma().agentAction.findMany({ where: { id: { in: ids } } });
  return new Map(actions.map((action) => [action.id, action]));
}

async function ownedConversation(userId: string, conversationId: string) {
  const conversation = await getPrisma().agentConversation.findFirst({ where: { id: conversationId, userId } });
  if (!conversation) throw AppError.notFound("Conversation not found");
  return conversation;
}

async function settingsRow(userId: string) {
  return getPrisma().agentSettings.upsert({ where: { userId }, create: { userId }, update: {} });
}

type Habits = { tools: Record<string, number>; topics: Record<string, number> };
function readHabits(raw: unknown): Habits {
  const value = (raw ?? {}) as Partial<Habits>;
  return { tools: { ...(value.tools ?? {}) }, topics: { ...(value.topics ?? {}) } };
}
/** Keeps the 20 largest counters so the JSON stays small. */
function top(record: Record<string, number>, limit = 20) {
  return Object.fromEntries(Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, limit));
}

async function recordHabits(userId: string, toolsUsed: string[], topics: string[]) {
  if (!toolsUsed.length && !topics.length) return;
  const row = await settingsRow(userId);
  const habits = readHabits(row.habits);
  for (const tool of toolsUsed) habits.tools[tool] = (habits.tools[tool] ?? 0) + 1;
  for (const topic of topics) {
    const key = topic.trim().toLowerCase().slice(0, 80);
    if (key) habits.topics[key] = (habits.topics[key] ?? 0) + 1;
  }
  await getPrisma().agentSettings.update({ where: { userId }, data: { habits: { tools: top(habits.tools), topics: top(habits.topics) } } });
}

async function pruneConversations(userId: string) {
  const old = await getPrisma().agentConversation.findMany({ where: { userId }, orderBy: { lastMessageAt: "desc" }, skip: MAX_CONVERSATIONS_KEPT, select: { id: true } });
  if (old.length) await getPrisma().agentConversation.deleteMany({ where: { id: { in: old.map((row) => row.id) } } });
}

export const agentService = {
  async listConversations(userInput: string, limit: number): Promise<AgentConversation[]> {
    const userId = await resolveAiUser(userInput);
    const rows = await getPrisma().agentConversation.findMany({ where: { userId }, orderBy: { lastMessageAt: "desc" }, take: limit });
    return rows.map(toConversation);
  },

  async getConversation(userInput: string, conversationId: string): Promise<AgentConversationDetail> {
    const userId = await resolveAiUser(userInput);
    const conversation = await ownedConversation(userId, conversationId);
    const rows = (await getPrisma().agentMessage.findMany({ where: { conversationId }, orderBy: { createdAt: "desc" }, take: 200 })).reverse();
    const actions = await actionsFor(rows);
    return { ...toConversation(conversation), messages: rows.map((row) => toMessage(row, actions)) };
  },

  async deleteConversation(userInput: string, conversationId: string) {
    const userId = await resolveAiUser(userInput);
    const result = await getPrisma().agentConversation.deleteMany({ where: { id: conversationId, userId } });
    if (!result.count) throw AppError.notFound("Conversation not found");
  },

  async clearConversations(userInput: string) {
    const userId = await resolveAiUser(userInput);
    await getPrisma().agentConversation.deleteMany({ where: { userId } });
  },

  async sendMessage(userInput: string, role: string, input: AgentSendMessageInput): Promise<AgentSendMessageResponse> {
    const userId = await resolveAiUser(userInput);
    const prisma = getPrisma();
    const text = input.message.trim();

    let conversation = input.conversationId ? await ownedConversation(userId, input.conversationId) : null;
    if (!conversation) {
      // A retry of a failed first message does not know its conversation yet: reuse the one that message created.
      const earlier = await prisma.agentMessage.findFirst({ where: { userId, role: "user", clientKey: input.clientKey }, select: { conversationId: true } });
      if (earlier) conversation = await ownedConversation(userId, earlier.conversationId);
    }
    if (!conversation) {
      const title = text.replace(/\s+/g, " ").slice(0, 80) || "New conversation";
      conversation = await prisma.agentConversation.create({ data: { userId, title } });
      await pruneConversations(userId);
    }
    const conversationId = conversation.id;

    // Idempotent retry: the same clientKey reuses the stored message, and returns the stored answer if there is one.
    let userMessage = await prisma.agentMessage.findFirst({ where: { conversationId, role: "user", clientKey: input.clientKey } });
    if (userMessage) {
      const answered = await prisma.agentMessage.findFirst({ where: { conversationId, role: "assistant", clientKey: input.clientKey } });
      if (answered) {
        const actions = await actionsFor([userMessage, answered]);
        return { conversation: toConversation(conversation), userMessage: toMessage(userMessage, actions), assistantMessage: toMessage(answered, actions) };
      }
    } else {
      userMessage = await prisma.agentMessage.create({ data: { conversationId, userId, role: "user", content: text, clientKey: input.clientKey } });
    }

    const [settings, rules, history] = await Promise.all([
      settingsRow(userId),
      prisma.agentRule.findMany({ where: { userId, isEnabled: true }, orderBy: { createdAt: "asc" }, take: MAX_RULES }),
      prisma.agentMessage.findMany({ where: { conversationId, createdAt: { lt: userMessage.createdAt } }, orderBy: { createdAt: "desc" }, take: HISTORY_MESSAGES }),
    ]);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    const memories = settings.memoryEnabled ? await recallMemories(userId, text) : [];

    const ctx: AgentToolContext = { userId, role, conversationId, memoryEnabled: settings.memoryEnabled, collected: { toolsUsed: [], actionIds: [], navigation: [], papers: [], topics: [] } };
    const admin = isAgentAdmin(role);
    const system = buildAgentSystemPrompt(toPersona(settings.persona), { admin });
    const prompt = buildAgentPrompt({
      userName: user?.fullName ?? null, role, currentPath: input.currentPath, now: new Date(),
      customInstructions: settings.customInstructions, rules: rules.map((rule) => rule.content), memories,
      habits: readHabits(settings.habits),
      history: history.reverse().map((message) => ({ role: message.role as "user" | "assistant", content: message.content })),
      message: redactSensitive(text),
    });

    let content: string;
    try {
      content = await withAgentAi(() => cachedGenerate<string>({
        task: "agent", promptVersion: PROMPT_VERSION, ttlSeconds: 3600,
        // One answer per user message: a retry of the same message reuses it instead of re-running tools.
        keyParts: { userId, conversationId, messageId: userMessage!.id },
        shouldCache: () => ctx.collected.actionIds.length === 0,
        generate: (model) => generateWithTools(prompt, agentToolsFor(role), (call) => executeAgentTool(call, ctx), { model, system, temperature: 0.4, maxOutputTokens: admin ? 3072 : 2048, maxTurns: 6 }),
      }));
      content = content.trim() || "I could not produce an answer this time. Please rephrase or try again.";
    } catch (error) {
      logger.warn({ err: error, conversationId }, "agent generation failed");
      // Leave the user message without an answer: a retry with the same clientKey runs the model again.
      if (error instanceof AppError) throw error;
      throw AppError.serviceUnavailable("LumiGap Agent is unavailable right now. Please try again in a moment.");
    }

    const metadata: AgentMessageMetadata = {
      toolsUsed: ctx.collected.toolsUsed, actionIds: ctx.collected.actionIds, navigation: ctx.collected.navigation.slice(0, 6),
      papers: ctx.collected.papers.slice(0, 10), memoriesUsed: memories.length,
    };
    const assistant = await prisma.$transaction(async (tx) => {
      const row = await tx.agentMessage.create({ data: { conversationId, userId, role: "assistant", content, clientKey: input.clientKey, metadata: metadata as never } });
      await tx.agentConversation.update({ where: { id: conversationId }, data: { lastMessageAt: row.createdAt } });
      return row;
    });

    void recordHabits(userId, ctx.collected.toolsUsed, ctx.collected.topics).catch((error) => logger.warn({ err: error }, "agent habit update failed (non-fatal)"));
    if (settings.memoryEnabled) {
      const turns = await prisma.agentMessage.count({ where: { conversationId, role: "user" } });
      if (turns % MEMORY_EVERY_TURNS === 1 || /\b(remember|nhớ|ghi nhớ|i am|i'm|tôi là|mình là|em là|my research|nghiên cứu của)\b/i.test(text)) {
        await enqueueMemoryExtraction(userId, conversationId, turns);
      }
    }

    const actions = await actionsFor([assistant]);
    const fresh = await prisma.agentConversation.findUniqueOrThrow({ where: { id: conversationId } });
    return { conversation: toConversation(fresh), userMessage: toMessage(userMessage, actions), assistantMessage: toMessage(assistant, actions) };
  },

  async resolveAction(userInput: string, role: string, actionId: string, decision: "confirm" | "reject"): Promise<AgentActionResolution> {
    const userId = await resolveAiUser(userInput);
    const prisma = getPrisma();
    const action = await prisma.agentAction.findFirst({ where: { id: actionId, userId } });
    if (!action) throw AppError.notFound("Action not found");
    if (action.status !== "PENDING") throw AppError.conflict("This action was already handled");
    if (action.expiresAt.getTime() < Date.now()) {
      const expired = await prisma.agentAction.update({ where: { id: action.id }, data: { status: "EXPIRED", resolvedAt: new Date() } });
      return { action: toAction(expired), message: null };
    }
    // Claim the action first so a double click cannot run it twice.
    const claimed = await prisma.agentAction.updateMany({ where: { id: action.id, status: "PENDING" }, data: { status: decision === "confirm" ? "CONFIRMED" : "REJECTED", resolvedAt: new Date() } });
    if (!claimed.count) throw AppError.conflict("This action was already handled");

    let content: string;
    let updated;
    if (decision === "reject") {
      updated = await prisma.agentAction.findUniqueOrThrow({ where: { id: action.id } });
      content = `Cancelled: ${action.summary}.`;
    } else {
      try {
        const result = await runConfirmedAction(action.toolName, action.args, userId, role);
        updated = await prisma.agentAction.update({ where: { id: action.id }, data: { result: result as never } });
        content = `Done: ${action.summary}. ${result.message}`;
      } catch (error) {
        const message = error instanceof AppError ? error.message : "The action could not be completed.";
        if (!(error instanceof AppError)) logger.warn({ err: error, tool: action.toolName }, "agent action failed");
        updated = await prisma.agentAction.update({ where: { id: action.id }, data: { status: "FAILED", result: { message } } });
        content = `Could not complete: ${action.summary}. ${message}`;
      }
    }
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.agentMessage.create({ data: { conversationId: action.conversationId, userId, role: "assistant", content, metadata: { toolsUsed: [], actionIds: [] } as never } });
      await tx.agentConversation.update({ where: { id: action.conversationId }, data: { lastMessageAt: created.createdAt } });
      return created;
    });
    return { action: toAction(updated), message: toMessage(row, new Map()) };
  },

  async getSettings(userInput: string): Promise<AgentSettings> {
    const userId = await resolveAiUser(userInput);
    const [row, rules, memoryCount] = await Promise.all([
      settingsRow(userId),
      getPrisma().agentRule.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      getPrisma().agentMemory.count({ where: { userId } }),
    ]);
    return { memoryEnabled: row.memoryEnabled, persona: toPersona(row.persona), customInstructions: row.customInstructions, habits: readHabits(row.habits), rules: rules.map(toRule), memoryCount };
  },

  async updateSettings(userInput: string, input: AgentUpdateSettingsInput): Promise<AgentSettings> {
    const userId = await resolveAiUser(userInput);
    await settingsRow(userId);
    await getPrisma().agentSettings.update({
      where: { userId },
      data: {
        ...(input.memoryEnabled !== undefined ? { memoryEnabled: input.memoryEnabled } : {}),
        ...(input.persona !== undefined ? { persona: input.persona } : {}),
        ...(input.customInstructions !== undefined ? { customInstructions: input.customInstructions ? redactSensitive(input.customInstructions) : null } : {}),
      },
    });
    return this.getSettings(userId);
  },

  async resetHabits(userInput: string) {
    const userId = await resolveAiUser(userInput);
    await settingsRow(userId);
    await getPrisma().agentSettings.update({ where: { userId }, data: { habits: {} } });
  },

  async createRule(userInput: string, input: { content: string; isEnabled?: boolean }): Promise<AgentRule> {
    const userId = await resolveAiUser(userInput);
    if (await getPrisma().agentRule.count({ where: { userId } }) >= MAX_RULES) throw AppError.badRequest(`You can add up to ${MAX_RULES} rules`);
    return toRule(await getPrisma().agentRule.create({ data: { userId, content: redactSensitive(input.content), isEnabled: input.isEnabled ?? true } }));
  },

  async updateRule(userInput: string, ruleId: string, input: { content?: string; isEnabled?: boolean }): Promise<AgentRule> {
    const userId = await resolveAiUser(userInput);
    const rule = await getPrisma().agentRule.findFirst({ where: { id: ruleId, userId } });
    if (!rule) throw AppError.notFound("Rule not found");
    return toRule(await getPrisma().agentRule.update({ where: { id: rule.id }, data: { ...(input.content !== undefined ? { content: redactSensitive(input.content) } : {}), ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}) } }));
  },

  async deleteRule(userInput: string, ruleId: string) {
    const userId = await resolveAiUser(userInput);
    const result = await getPrisma().agentRule.deleteMany({ where: { id: ruleId, userId } });
    if (!result.count) throw AppError.notFound("Rule not found");
  },

  async listMemories(userInput: string): Promise<AgentMemory[]> {
    const userId = await resolveAiUser(userInput);
    const rows = await getPrisma().agentMemory.findMany({ where: { userId }, orderBy: [{ importance: "desc" }, { updatedAt: "desc" }], take: 200 });
    return rows.map(toAgentMemory);
  },

  async createMemory(userInput: string, input: { kind: AgentMemoryKind; content: string }): Promise<AgentMemory> {
    const userId = await resolveAiUser(userInput);
    return saveMemory(userId, { ...input, source: "explicit" });
  },

  async deleteMemory(userInput: string, memoryId: string) {
    const userId = await resolveAiUser(userInput);
    const result = await getPrisma().agentMemory.deleteMany({ where: { id: memoryId, userId } });
    if (!result.count) throw AppError.notFound("Memory not found");
  },

  async clearMemories(userInput: string) {
    const userId = await resolveAiUser(userInput);
    await getPrisma().agentMemory.deleteMany({ where: { userId } });
  },
};

function toRule(row: { id: string; content: string; isEnabled: boolean; createdAt: Date }): AgentRule {
  return { id: row.id, content: row.content, isEnabled: row.isEnabled, createdAt: row.createdAt.toISOString() };
}
