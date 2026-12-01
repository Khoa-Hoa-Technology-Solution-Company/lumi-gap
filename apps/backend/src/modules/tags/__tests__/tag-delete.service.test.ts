import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tagFind: vi.fn(), tagDelete: vi.fn(),
  paperTagGroupBy: vi.fn(), ruleCount: vi.fn(),
  campaignCount: vi.fn(), watchCount: vi.fn(), watchDelete: vi.fn(),
  runCount: vi.fn(), runDelete: vi.fn(),
  suggestionCount: vi.fn(), suggestionUpdate: vi.fn(),
  audit: vi.fn(), invalidate: vi.fn(),
}));

vi.mock("../../../infrastructure/logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: m.audit } }));
vi.mock("../../taxonomy/query-tag-resolver.js", () => ({ invalidateTaxonomyDictionary: m.invalidate }));
vi.mock("../../../infrastructure/database/prisma.js", () => {
  const client = {
    tag: { findUnique: m.tagFind, delete: m.tagDelete },
    paperTag: { groupBy: m.paperTagGroupBy },
    tagRule: { count: m.ruleCount },
    openAlexIngestCampaign: { count: m.campaignCount },
    topicWatch: { count: m.watchCount, deleteMany: m.watchDelete },
    topicBackfillRun: { count: m.runCount, deleteMany: m.runDelete },
    tagSuggestion: { count: m.suggestionCount, updateMany: m.suggestionUpdate },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(client),
  };
  return { getPrisma: () => client };
});

import { tagDeleteService } from "../tag-delete.service.js";

const TAG = "00000000-0000-4000-8000-0000000000aa";
const ADMIN = "00000000-0000-4000-8000-0000000000cc";
const tag = (status = "archived") => ({ id: TAG, name: "Federated Learning", slug: "federated-learning", status });

beforeEach(() => {
  vi.resetAllMocks();
  m.tagFind.mockResolvedValue(tag());
  m.paperTagGroupBy.mockResolvedValue([
    { source: "rule", _count: { _all: 40 } },
    { source: "manual", _count: { _all: 2 } },
    { source: "blocked", _count: { _all: 1 } },
  ]);
  m.ruleCount.mockResolvedValue(3);
  m.campaignCount.mockResolvedValue(0);
  m.watchCount.mockResolvedValue(0);
  m.runCount.mockResolvedValue(0);
  m.suggestionCount.mockResolvedValue(1);
  m.watchDelete.mockResolvedValue({ count: 1 });
  m.runDelete.mockResolvedValue({ count: 2 });
  m.suggestionUpdate.mockResolvedValue({ count: 1 });
});

describe("tagDeleteService.impact", () => {
  it("counts what would go and allows an archived tag with nothing live", async () => {
    const impact = await tagDeleteService.impact(TAG);
    expect(impact).toMatchObject({
      papers: { rule: 40, embedding: 0, manual: 2, blocked: 1 },
      rules: 3,
      suggestions: 1,
      blockers: [],
      canDelete: true,
    });
  });

  it("blocks an active tag, a live campaign and a live import", async () => {
    m.tagFind.mockResolvedValue(tag("active"));
    // live count first, total second, for campaigns and runs alike
    m.campaignCount.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    m.runCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    const impact = await tagDeleteService.impact(TAG);
    expect(impact.blockers).toEqual(["NOT_ARCHIVED", "LIVE_CAMPAIGN", "LIVE_BACKFILL"]);
    expect(impact.canDelete).toBe(false);
  });
});

describe("tagDeleteService.deletePermanently", () => {
  it("requires the exact tag name", async () => {
    await expect(tagDeleteService.deletePermanently(ADMIN, TAG, "federated learning")).rejects.toMatchObject({ statusCode: 400 });
    expect(m.tagDelete).not.toHaveBeenCalled();
  });

  it("refuses a tag that is not archived", async () => {
    m.tagFind.mockResolvedValue(tag("active"));
    await expect(tagDeleteService.deletePermanently(ADMIN, TAG, "Federated Learning")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.tagDelete).not.toHaveBeenCalled();
  });

  it("removes watches and import runs, reopens absorbed suggestions, deletes the tag and audits it", async () => {
    const result = await tagDeleteService.deletePermanently(ADMIN, TAG, " Federated Learning ");

    expect(m.watchDelete).toHaveBeenCalledWith({ where: { targetKind: "tag", targetId: TAG } });
    expect(m.runDelete).toHaveBeenCalledWith({ where: { targetKind: "tag", targetId: TAG } });
    expect(m.suggestionUpdate).toHaveBeenCalledWith({
      where: { createdTagId: TAG, status: "accepted" },
      data: { status: "pending", createdTagId: null, decidedById: null, decidedAt: null },
    });
    expect(m.tagDelete).toHaveBeenCalledWith({ where: { id: TAG } });
    expect(m.invalidate).toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledWith("tag.deleted", expect.objectContaining({ userId: ADMIN, targetRecordId: TAG }));
    expect(result).toEqual({
      id: TAG, name: "Federated Learning", removedPaperTags: 43, removedWatches: 1, removedBackfillRuns: 2, reopenedSuggestions: 1,
    });
  });

  it("stops when an import started between the preview and the delete", async () => {
    // impact: live runs 0, total 0; transaction re-check: live runs 1
    m.runCount.mockResolvedValueOnce(0).mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await expect(tagDeleteService.deletePermanently(ADMIN, TAG, "Federated Learning")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.tagDelete).not.toHaveBeenCalled();
    expect(m.watchDelete).not.toHaveBeenCalled();
  });
});
