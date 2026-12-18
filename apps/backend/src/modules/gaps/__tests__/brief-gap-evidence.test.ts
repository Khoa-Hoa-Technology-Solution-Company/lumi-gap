import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "44444444-4444-4444-8444-444444444444";
const ANALYSIS = "88888888-8888-4888-8888-888888888888";
const P1 = "66666666-6666-4666-8666-666666666666";
const P2 = "77777777-7777-4777-8777-777777777777";

const prisma = vi.hoisted(() => ({
  gapAnalysis: { findFirst: vi.fn() },
  gapAnalysisPaper: { findMany: vi.fn() },
  researchGap: { findMany: vi.fn() },
  researchGapPaper: { findMany: vi.fn() },
  researchBrief: { findFirst: vi.fn() },
  projectPaper: { count: vi.fn() },
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));

import { briefGapEvidencePaperIds, projectBriefGapAnalysis } from "../brief-gap-evidence.js";

describe("brief gap evidence", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("returns nothing without an analysis id or when the analysis is not the owner's ready run", async () => {
    expect(await briefGapEvidencePaperIds(OWNER, null)).toEqual([]);
    prisma.gapAnalysis.findFirst.mockResolvedValue(null);
    expect(await briefGapEvidencePaperIds(OWNER, ANALYSIS)).toEqual([]);
    expect(prisma.gapAnalysis.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ANALYSIS, userId: OWNER, status: "ready" } }));
  });

  it("uses the approved (selected) papers in order", async () => {
    prisma.gapAnalysis.findFirst.mockResolvedValue({ id: ANALYSIS });
    prisma.gapAnalysisPaper.findMany.mockResolvedValue([{ paperId: P2 }, { paperId: P1 }]);
    expect(await briefGapEvidencePaperIds(OWNER, ANALYSIS)).toEqual([P2, P1]);
    expect(prisma.researchGapPaper.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the gaps' evidence papers, without duplicates, when nothing was selected", async () => {
    prisma.gapAnalysis.findFirst.mockResolvedValue({ id: ANALYSIS });
    prisma.gapAnalysisPaper.findMany.mockResolvedValue([]);
    prisma.researchGap.findMany.mockResolvedValue([{ id: "g1" }, { id: "g2" }]);
    prisma.researchGapPaper.findMany.mockResolvedValue([{ paperId: P1 }, { paperId: P2 }, { paperId: P1 }]);
    expect(await briefGapEvidencePaperIds(OWNER, ANALYSIS)).toEqual([P1, P2]);
  });

  it("shows the brief's analysis only to the brief owner of the project", async () => {
    prisma.researchBrief.findFirst.mockResolvedValue(null);
    expect(await projectBriefGapAnalysis(PROJECT, OWNER)).toBeNull();
    expect(prisma.researchBrief.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: PROJECT, ownerId: OWNER, gapAnalysisId: { not: null } } }));
  });

  it("summarises the analysis, its gaps and how many evidence papers are included", async () => {
    const created = new Date("2026-12-08T00:00:00Z");
    prisma.researchBrief.findFirst.mockResolvedValue({ id: "brief-1", gapAnalysisId: ANALYSIS });
    prisma.gapAnalysis.findFirst.mockResolvedValue({ id: ANALYSIS, legacyMongoId: null, topic: "Graph learning", researchQuestion: "Why?", status: "ready", createdAt: created });
    prisma.researchGap.findMany.mockResolvedValue([{ id: "g1", legacyMongoId: null, title: "Gap one" }]);
    prisma.gapAnalysisPaper.findMany.mockResolvedValue([{ paperId: P1 }, { paperId: P2 }]);
    prisma.projectPaper.count.mockResolvedValue(1);
    expect(await projectBriefGapAnalysis(PROJECT, OWNER)).toEqual({
      briefId: "brief-1", analysisId: ANALYSIS, topic: "Graph learning", researchQuestion: "Why?", status: "ready", createdAt: created.toISOString(),
      includedPaperCount: 1, evidencePaperCount: 2, gaps: [{ id: "g1", title: "Gap one" }],
    });
    expect(prisma.projectPaper.count).toHaveBeenCalledWith({ where: { projectId: PROJECT, paperId: { in: [P1, P2] }, screeningStatus: "INCLUDED" } });
  });
});
