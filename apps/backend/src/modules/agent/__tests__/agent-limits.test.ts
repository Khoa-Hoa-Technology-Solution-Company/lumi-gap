import type { AddressInfo } from "node:net";
import express from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Business rules of the LumiGap Agent that had no test (Report 3):
 * BR-70 the agent never uses a user's personal AI connection,
 * BR-71 at most 15 agent messages per user per minute,
 * BR-73 at most 30 rules, 200 memories and 200 conversations per user.
 */
const prisma = vi.hoisted(() => ({
  agentAiConnection: { findFirst: vi.fn() },
  agentRule: { count: vi.fn(), create: vi.fn() },
  agentMemory: { upsert: vi.fn(), count: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  agentConversation: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  agentMessage: { findFirst: vi.fn() },
  $executeRaw: vi.fn(),
}));
const runtime = vi.hoisted(() => ({
  withAiRuntime: vi.fn(async (_runtime: unknown, operation: () => Promise<unknown>) => operation()),
  withPlatformAi: vi.fn(async (operation: () => Promise<unknown>) => operation()),
}));
const controller = vi.hoisted(() => new Proxy({}, { get: () => (_req: unknown, res: { json: (body: unknown) => void }) => res.json({ success: true }) }));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../../../infrastructure/queue.js", () => ({ aiJobsQueue: { add: vi.fn() } }));
vi.mock("../../../infrastructure/redis.js", () => ({ redis: { call: vi.fn() } }));
vi.mock("../../embeddings/embedding.factory.js", () => ({ getEmbeddingProvider: () => ({ embed: vi.fn().mockResolvedValue([0.1, 0.2]) }) }));
vi.mock("../../../infrastructure/database/postgres-paper-search.js", () => ({ vectorParameter: (value: unknown) => value }));
vi.mock("../../user-ai/user-ai.runtime.js", () => runtime);
vi.mock("../../user-ai/user-ai.crypto.js", () => ({ decryptAiKey: () => "decrypted-agent-key" }));
vi.mock("../../user-ai/user-ai.service.js", () => ({ resolveAiUser: async (id: string) => id }));
vi.mock("../agent.controller.js", () => ({ agentController: controller }));
// The tools, model client and LLM cache are not part of these rules; cut their import chain.
vi.mock("../agent.tools.js", () => ({ agentToolsFor: vi.fn(() => []), executeAgentTool: vi.fn(), isAgentAdmin: vi.fn(() => false), runConfirmedAction: vi.fn() }));
vi.mock("../../llm/gemini.client.js", () => ({ generateWithTools: vi.fn() }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerate: vi.fn(), cachedGenerateJSON: vi.fn() }));
vi.mock("../../../common/middleware/auth.js", () => ({
  requireAuth: (req: { user?: unknown; headers: Record<string, string | undefined> }, _res: unknown, next: () => void) => {
    req.user = { sub: req.headers["x-test-user"] ?? "user-a" };
    next();
  },
  requireSystemRole: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const { refreshAgentAi, withAgentAi } = await import("../agent-ai.runtime.js");
const { saveMemory } = await import("../agent.memory.js");
const { agentService } = await import("../agent.service.js");
const { agentRouter } = await import("../agent.routes.js");

const USER = "5b3c7a1e-2f44-4d0a-9a51-1c2d3e4f5a6b";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BR-70 agent AI connection", () => {
  it("runs on the active agent connection, never on a personal one", async () => {
    prisma.agentAiConnection.findFirst.mockResolvedValue({
      id: "c1", provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com", model: "gemini-2.5-flash", encryptedKey: "enc", updatedAt: new Date("2026-12-04T00:00:00Z"),
    });
    await refreshAgentAi(true);
    await expect(withAgentAi(async () => "answer")).resolves.toBe("answer");
    expect(prisma.agentAiConnection.findFirst).toHaveBeenCalledWith({ where: { isActive: true } });
    expect(runtime.withPlatformAi).not.toHaveBeenCalled();
    const used = runtime.withAiRuntime.mock.calls[0]![0] as { id: string; userId: string; apiKey: string };
    expect(used.id).toBe("c1");
    expect(used.userId).toBe("agent");
    expect(used.apiKey).toBe("decrypted-agent-key");
  });

  it("falls back to the platform AI when no agent connection is active", async () => {
    prisma.agentAiConnection.findFirst.mockResolvedValue(null);
    await refreshAgentAi(true);
    await withAgentAi(async () => "answer");
    expect(runtime.withPlatformAi).toHaveBeenCalledTimes(1);
    expect(runtime.withAiRuntime).not.toHaveBeenCalled();
  });
});

describe("BR-71 agent message rate limit", () => {
  it("accepts 15 messages per user per minute and refuses the 16th with HTTP 429", async () => {
    const app = express();
    app.use(express.json());
    app.use("/agent", agentRouter);
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    const send = (user: string) => fetch(`http://127.0.0.1:${port}/agent/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-user": user },
      body: JSON.stringify({ message: "hello", clientKey: crypto.randomUUID() }),
    });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 16; i += 1) statuses.push((await send("user-a")).status);
      expect(statuses.slice(0, 15).every((status) => status === 200)).toBe(true);
      const refused = await send("user-a");
      expect(statuses[15]).toBe(429);
      expect(refused.status).toBe(429);
      expect((await refused.json()).error.code).toBe("TOO_MANY_REQUESTS");
      // The limit is per user: another user is not affected.
      expect((await send("user-b")).status).toBe(200);
    } finally {
      server.close();
    }
  });
});

describe("BR-73 agent storage limits", () => {
  it("refuses a 31st rule with HTTP 400 and creates nothing", async () => {
    prisma.agentRule.count.mockResolvedValue(30);
    await expect(agentService.createRule(USER, { content: "Answer in Vietnamese" })).rejects.toMatchObject({ statusCode: 400, message: "You can add up to 30 rules" });
    expect(prisma.agentRule.create).not.toHaveBeenCalled();
  });

  it("accepts the 30th rule", async () => {
    prisma.agentRule.count.mockResolvedValue(29);
    prisma.agentRule.create.mockResolvedValue({ id: "r30", userId: USER, content: "Cite at most 5 papers", isEnabled: true, createdAt: new Date(), updatedAt: new Date() });
    await agentService.createRule(USER, { content: "Cite at most 5 papers" });
    expect(prisma.agentRule.create).toHaveBeenCalledTimes(1);
  });

  it("keeps 200 memories by removing the least important automatic ones", async () => {
    prisma.agentMemory.upsert.mockResolvedValue({ id: "m201", userId: USER, kind: "fact", content: "The user studies graph learning", source: "auto", importance: 3, lastUsedAt: null, createdAt: new Date(), updatedAt: new Date() });
    prisma.agentMemory.count.mockResolvedValue(202);
    prisma.agentMemory.findMany.mockResolvedValue([{ id: "old1" }, { id: "old2" }]);
    await saveMemory(USER, { kind: "fact", content: "The user studies graph learning", source: "auto" });
    expect(prisma.agentMemory.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: USER, source: "auto" }, take: 2,
      orderBy: [{ importance: "asc" }, { lastUsedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    }));
    expect(prisma.agentMemory.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["old1", "old2"] } } });
  });

  it("deletes no memory while the user has at most 200", async () => {
    prisma.agentMemory.upsert.mockResolvedValue({ id: "m200", userId: USER, kind: "fact", content: "The user studies graph learning", source: "auto", importance: 3, lastUsedAt: null, createdAt: new Date(), updatedAt: new Date() });
    prisma.agentMemory.count.mockResolvedValue(200);
    await saveMemory(USER, { kind: "fact", content: "The user studies graph learning", source: "auto" });
    expect(prisma.agentMemory.deleteMany).not.toHaveBeenCalled();
  });

  it("keeps the 200 most recent conversations when a new one starts", async () => {
    const stop = new Error("stop after the new conversation");
    prisma.agentMessage.findFirst.mockResolvedValueOnce(null).mockRejectedValueOnce(stop);
    prisma.agentConversation.create.mockResolvedValue({ id: "conv-new", userId: USER, title: "hello" });
    prisma.agentConversation.findMany.mockResolvedValue([{ id: "conv-old-1" }, { id: "conv-old-2" }]);
    await expect(agentService.sendMessage(USER, "user", { message: "hello", clientKey: "0c9f1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f" })).rejects.toBe(stop);
    expect(prisma.agentConversation.findMany).toHaveBeenCalledWith({ where: { userId: USER }, orderBy: { lastMessageAt: "desc" }, skip: 200, select: { id: true } });
    expect(prisma.agentConversation.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["conv-old-1", "conv-old-2"] } } });
  });
});
