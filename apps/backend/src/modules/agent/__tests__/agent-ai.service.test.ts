import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  agentAiConnection: { findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: vi.fn() } }));
vi.mock("../../user-ai/user-ai.service.js", () => ({ discoverModels: vi.fn().mockResolvedValue([{ id: "model-a" }]) }));
vi.mock("../../user-ai/user-ai.crypto.js", () => ({ encryptAiKey: () => "encrypted", decryptAiKey: () => "key" }));
vi.mock("../agent-ai.runtime.js", () => ({ agentKeyScope: (id: string) => `agent:${id}`, invalidateAgentAi: vi.fn() }));

const { agentAiService } = await import("../agent-ai.service.js");
const ADMIN = "5b3c7a1e-2f44-4d0a-9a51-1c2d3e4f5a6b";
const input = { name: "Agent", provider: "openai-compatible" as const, baseUrl: "https://llm.example.com/v1", apiKey: "test-key", model: "model-a" };
const row = (data: Record<string, unknown>) => ({ provider: "openai-compatible", baseUrl: input.baseUrl, model: "model-a", encryptedKey: "encrypted", isActive: false, updatedAt: new Date(), ...data });

beforeEach(() => {
  Object.values(prisma.agentAiConnection).forEach((fn) => fn.mockReset());
  prisma.agentAiConnection.count.mockResolvedValue(0);
  prisma.agentAiConnection.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
});

describe("agent AI connection save", () => {
  it("activates the first connection so the agent uses it right away", async () => {
    prisma.agentAiConnection.findFirst.mockResolvedValue(null);
    const saved = await agentAiService.save(ADMIN, input);
    expect(prisma.agentAiConnection.create.mock.calls[0]?.[0].data).toMatchObject({ isActive: true, createdById: ADMIN });
    expect(saved.isActive).toBe(true);
  });

  it("keeps a new connection inactive when another one is already active", async () => {
    prisma.agentAiConnection.findFirst.mockResolvedValue({ id: "other" });
    const saved = await agentAiService.save(ADMIN, input);
    expect(prisma.agentAiConnection.create.mock.calls[0]?.[0].data).toMatchObject({ isActive: false });
    expect(saved.isActive).toBe(false);
  });

  it("falls back to inactive when another admin activated a connection at the same time", async () => {
    prisma.agentAiConnection.findFirst.mockResolvedValue(null);
    prisma.agentAiConnection.create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    const saved = await agentAiService.save(ADMIN, input);
    expect(prisma.agentAiConnection.create).toHaveBeenCalledTimes(2);
    expect(saved.isActive).toBe(false);
  });
});
