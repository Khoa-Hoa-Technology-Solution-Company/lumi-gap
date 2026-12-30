import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../config/env.js";
import { projectChatService as chat } from "../project-chat.service.js";

const db = vi.hoisted(() => ({
  project: { findFirst: vi.fn() },
  user: { findFirst: vi.fn(), findMany: vi.fn() },
  paper: { findUnique: vi.fn(), findMany: vi.fn() },
  projectChatMessage: { findFirst: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  projectChatCitation: { findMany: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));
vi.mock("../project-transaction.js", () => ({
  lockProjectAccounts: vi.fn().mockResolvedValue(undefined),
  authorizeProjectTransaction: vi.fn().mockResolvedValue(undefined),
}));

describe("project AI history cursor query", () => {
  const projectId = "11111111-1111-4111-8111-111111111111";
  const userId = "22222222-2222-4222-8222-222222222222";
  const cursorId = "33333333-3333-4333-8333-333333333333";
  const paperId = "44444444-4444-4444-8444-444444444444";
  const legacyCursor = "0123456789abcdef01234567";
  const createdAt = new Date("2026-10-24T12:00:00Z");
  const row = (id: string, role: "user" | "assistant") => ({
    id, role, projectId, userId, createdAt, legacyMongoId: null, content: role,
    creditCost: null, isPinned: false, pinnedAt: null, pinnedById: null,
  });
  const userLow = row("f0000000-0000-4000-8000-000000000001", "user");
  const userHigh = row("f0000000-0000-4000-8000-000000000002", "user");
  const assistantLow = row("00000000-0000-4000-8000-000000000001", "assistant");
  const assistantHigh = row("00000000-0000-4000-8000-000000000002", "assistant");
  beforeEach(() => {
    vi.resetAllMocks();
    db.project.findFirst.mockResolvedValue({ id: projectId, ownerId: userId, status: "ACTIVE" });
    db.user.findFirst.mockResolvedValue({ id: userId, isActive: true, accountStatus: "ACTIVE" });
    db.user.findMany.mockResolvedValue([{ id: userId, legacyMongoId: null, fullName: "Owner", email: "owner@example.org", avatarUrl: null }]);
    db.paper.findMany.mockResolvedValue([]);
    db.projectChatCitation.findMany.mockResolvedValue([]);
    db.projectChatCitation.deleteMany.mockResolvedValue({ count: 0 });
    db.projectChatMessage.findFirst.mockResolvedValue({ id: cursorId });
    db.projectChatMessage.findMany.mockResolvedValue([]);
    db.projectChatMessage.deleteMany.mockResolvedValue({ count: 0 });
    db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
  });
  it.each(["private", "team"] as const)("scopes the %s legacy cursor lookup and paginates using the full inverse tie order", async (scope) => {
    const where = { projectId, ...(scope === "private" ? { userId } : {}), scope, paperId: null };
    db.projectChatMessage.findMany.mockResolvedValue([assistantHigh, assistantLow, userHigh, userLow].map(message => ({ ...message, scope })));
    const result = await chat.listHistory(projectId, userId, 50, scope, legacyCursor);
    expect(db.projectChatMessage.findFirst).toHaveBeenCalledWith({ where: { legacyMongoId: legacyCursor, ...where }, select: { id: true } });
    expect(db.projectChatMessage.findMany).toHaveBeenCalledWith({
      where, take: 50, cursor: { id: cursorId }, skip: 1,
      orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "desc" }],
    });
    expect(result.map(message => message.id)).toEqual([userLow.id, userHigh.id, assistantLow.id, assistantHigh.id]);
  });
  it.each(["private", "team"] as const)("rejects an invisible %s cursor before reading any history", async (scope) => {
    db.projectChatMessage.findFirst.mockResolvedValue(null);
    await expect(chat.listHistory(projectId, userId, 50, scope, cursorId)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.projectChatMessage.findFirst).toHaveBeenCalledWith({
      where: { id: cursorId, projectId, ...(scope === "private" ? { userId } : {}), scope, paperId: null }, select: { id: true },
    });
    expect(db.projectChatMessage.findMany).not.toHaveBeenCalled();
    expect(db.projectChatCitation.findMany).not.toHaveBeenCalled();
  });
  it("keeps the initial private page free of cursor or skip restrictions", async () => {
    await expect(chat.listHistory(projectId, userId, 50)).resolves.toEqual([]);
    expect(db.projectChatMessage.findFirst).not.toHaveBeenCalled();
    expect(db.projectChatMessage.findMany).toHaveBeenCalledWith({
      where: { projectId, userId, scope: "private", paperId: null }, take: 50,
      orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "desc" }],
    });
  });
  it("loads private paper-scoped history with selectedPassage and rejects team scope for a paper", async () => {
    db.paper.findMany.mockResolvedValue([{ id: paperId, legacyMongoId: null, title: "Paper", publicationYear: 2025, journalName: null, doi: null, dataStatus: "active" }]);
    db.projectChatMessage.findMany.mockResolvedValue([
      { ...assistantLow, scope: "private", paperId },
      { ...userLow, scope: "private", paperId, selectedPassage: { quote: "Key excerpt", locator: "PDF p. 3", sourceScope: "FULL_TEXT" } },
    ]);
    const result = await chat.listHistory(projectId, userId, 50, "private", undefined, paperId);
    expect(db.projectChatMessage.findMany).toHaveBeenCalledWith({
      where: { projectId, userId, scope: "private", paperId }, take: 50,
      orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "desc" }],
    });
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: userLow.id,
      paperId,
      selectedPassage: { quote: "Key excerpt", locator: "PDF p. 3", sourceScope: "FULL_TEXT" },
    });
    await expect(chat.listHistory(projectId, userId, 50, "team", undefined, paperId)).rejects.toMatchObject({ statusCode: 400 });
  });
  it("clears only the current user's private messages for a specific paper", async () => {
    db.projectChatMessage.findMany.mockResolvedValue([{ id: userLow.id }, { id: assistantLow.id }]);
    db.projectChatMessage.deleteMany.mockResolvedValue({ count: 2 });
    const result = await chat.clearPaperHistory(projectId, userId, paperId);
    expect(result).toEqual({ deletedCount: 2 });
    expect(db.projectChatMessage.findMany).toHaveBeenCalledWith({
      where: { projectId, userId, scope: "private", paperId },
      select: { id: true },
    });
    expect(db.projectChatCitation.deleteMany).toHaveBeenCalledWith({
      where: { messageId: { in: [userLow.id, assistantLow.id] } },
    });
    expect(db.projectChatMessage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [userLow.id, assistantLow.id] } },
    });
  });
  it("rejects clearing paper history on archived or completed projects", async () => {
    db.project.findFirst.mockResolvedValue({ id: projectId, ownerId: userId, status: "ARCHIVED" });
    await expect(chat.clearPaperHistory(projectId, userId, paperId)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.projectChatMessage.deleteMany).not.toHaveBeenCalled();
  });
  it("keeps tied prompt and answer context in conversational order despite inverted UUIDs", async () => {
    const previousHistoryTurns = env.CHAT_HISTORY_TURNS;
    env.CHAT_HISTORY_TURNS = 1;
    db.projectChatMessage.findMany.mockResolvedValue([assistantLow, userHigh]);
    const internal = chat as unknown as {
      loadRecentHistory(projectId: string, userId: string, scope: "private", paperId?: string | null): Promise<Array<{ role: string; content: string }>>;
    };
    try {
      await expect(internal.loadRecentHistory(projectId, userId, "private")).resolves.toEqual([
        { role: "user", content: "user" }, { role: "assistant", content: "assistant" },
      ]);
      expect(db.projectChatMessage.findMany).toHaveBeenCalledWith({
        where: { projectId, userId, scope: "private", paperId: null }, take: 2,
        orderBy: [{ createdAt: "desc" }, { role: "asc" }, { id: "desc" }],
        select: { role: true, content: true },
      });
    } finally { env.CHAT_HISTORY_TURNS = previousHistoryTurns; }
  });
});
