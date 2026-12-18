import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  project: { findUnique: vi.fn() },
  projectPaper: { findMany: vi.fn() },
  paper: { findMany: vi.fn() },
  paperDocument: { findMany: vi.fn() },
  projectActivity: { findMany: vi.fn() },
  projectEvidenceItem: { findMany: vi.fn() },
}));
const mocks = vi.hoisted(() => ({
  eligibility: vi.fn(),
  requestIndex: vi.fn(),
  suggestions: vi.fn(),
  create: vi.fn(),
  workspaceEvent: vi.fn(),
  queueAdd: vi.fn(),
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));
vi.mock("../../../infrastructure/queue.js", () => ({ paperAnalysisQueue: { add: mocks.queueAdd } }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("../../knowledge/knowledge.service.js", () => ({ knowledgeService: { requestIndex: mocks.requestIndex } }));
vi.mock("../evidence-eligibility.js", () => ({ evidenceEligibility: mocks.eligibility }));
vi.mock("../project-evidence.service.js", () => ({ projectEvidenceService: { suggestions: mocks.suggestions, create: mocks.create } }));
vi.mock("../workspace-access.js", () => ({
  withWorkspace: async (_p: string, actorId: string, _o: unknown, run: (c: unknown) => unknown) => run({ actorId }),
  workspaceEvent: mocks.workspaceEvent,
}));

import { RAG_INDEX_VERSION, sourceFingerprint } from "../../knowledge/knowledge.text.js";
import { AppError } from "../../../common/exceptions/app-error.js";
import {
  analysisHashOf,
  autoExtractionStatus,
  autoExtractMarker,
  continueProjectAutoExtraction,
  runProjectAutoExtraction,
  scheduleProjectAutoExtraction,
} from "../project-auto-extraction.service.js";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const ADDER = "33333333-3333-4333-8333-333333333333";
const analysis = { methods: "Survey", findings: ["Students use ChatGPT"] };

function paper(id: string, overrides: Record<string, unknown> = {}) {
  return { id, title: `Paper ${id}`, abstractText: "An abstract", pdfPath: null, openAccessUrl: null, uploadedAt: null, dataStatus: "active", aiAnalysis: analysis, ...overrides };
}
function readyDocument(row: ReturnType<typeof paper>) {
  return { paperId: row.id, status: "ready", indexVersion: RAG_INDEX_VERSION, sourceHash: sourceFingerprint(row), updatedAt: new Date() };
}
function suggestion(paperId: string, claim: string, extra: Record<string, unknown> = {}) {
  return { paperId, provenance: "PAPER_ANALYSIS_UNREVIEWED", content: { claim, quotation: "", locator: "", context: "", methodology: "", population: "", results: "", limitations: "", themes: [] }, ...extra };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue({ id: PROJECT, ownerId: OWNER, deletedAt: null, status: "ACTIVE" });
  db.projectActivity.findMany.mockResolvedValue([]);
  db.projectEvidenceItem.findMany.mockResolvedValue([]);
  mocks.create.mockResolvedValue({});
  mocks.workspaceEvent.mockResolvedValue({});
});

describe("automatic extraction", () => {
  it("saves the AI suggestions of an analysed paper and requests the analysis of the others", async () => {
    const analysed = paper("a"), waiting = paper("b", { aiAnalysis: null });
    mocks.eligibility.mockResolvedValue(new Map([["a", { eligible: true }], ["b", { eligible: true }], ["c", { eligible: false }]]));
    db.projectPaper.findMany.mockResolvedValue([{ paperId: "a", addedById: ADDER }, { paperId: "b", addedById: ADDER }]);
    db.paper.findMany.mockResolvedValue([analysed, waiting]);
    db.paperDocument.findMany.mockResolvedValue([readyDocument(analysed)]);
    const hash = analysisHashOf(analysis);
    mocks.suggestions.mockResolvedValue([
      suggestion("a", "Survey", { analysisHash: hash, evidenceKind: "METHOD" }),
      suggestion("a", "Students use ChatGPT", { analysisHash: hash, evidenceKind: "FINDING" }),
    ]);

    const result = await runProjectAutoExtraction({ projectId: PROJECT });

    expect(result).toEqual({ created: 2, pending: 1 });
    expect(mocks.requestIndex).toHaveBeenCalledWith("b", false, ADDER);
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[0]![1]).toBe(ADDER);
    expect(mocks.create.mock.calls[0]![2]).toMatchObject({ paperId: "a", origin: "AI_SUGGESTED", analysisHash: hash, evidenceKind: "METHOD", claim: "Survey" });
    expect(mocks.create.mock.calls[0]![2].clientKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(mocks.workspaceEvent).toHaveBeenCalledWith(expect.anything(), "EVIDENCE_AUTO_EXTRACTED", "PAPER", "a", { analysisHash: hash, created: 2 }, autoExtractMarker("a", analysis));
  });

  it("does not repeat a paper already extracted, nor claims a member already saved", async () => {
    const done = paper("a"), partial = paper("b", { aiAnalysis: { findings: ["Other"] } });
    mocks.eligibility.mockResolvedValue(new Map([["a", { eligible: true }], ["b", { eligible: true }]]));
    db.projectPaper.findMany.mockResolvedValue([{ paperId: "a", addedById: ADDER }, { paperId: "b", addedById: ADDER }]);
    db.paper.findMany.mockResolvedValue([done, partial]);
    db.paperDocument.findMany.mockResolvedValue([readyDocument(done), readyDocument(partial)]);
    db.projectActivity.findMany.mockResolvedValue([{ idempotencyKey: autoExtractMarker("a", analysis) }]);
    db.projectEvidenceItem.findMany.mockResolvedValue([{ claim: "  already   SAVED " }]);
    mocks.suggestions.mockResolvedValue([suggestion("b", "Already saved"), suggestion("b", "New finding")]);

    const result = await runProjectAutoExtraction({ projectId: PROJECT });

    expect(mocks.suggestions).toHaveBeenCalledTimes(1);
    expect(mocks.suggestions).toHaveBeenCalledWith(PROJECT, ADDER, "b");
    expect(result.created).toBe(1);
    expect(mocks.create.mock.calls[0]![2]).toMatchObject({ claim: "New finding" });
  });

  it("falls back to the owner when the member who added the paper lost access", async () => {
    const row = paper("a");
    mocks.eligibility.mockResolvedValue(new Map([["a", { eligible: true }]]));
    db.projectPaper.findMany.mockResolvedValue([{ paperId: "a", addedById: ADDER }]);
    db.paper.findMany.mockResolvedValue([row]);
    db.paperDocument.findMany.mockResolvedValue([readyDocument(row)]);
    mocks.suggestions.mockImplementation(async (_p: string, actor: string) => {
      if (actor === ADDER) throw AppError.notFound("Project not found");
      return [suggestion("a", "A finding")];
    });

    const result = await runProjectAutoExtraction({ projectId: PROJECT });

    expect(result.created).toBe(1);
    expect(mocks.create.mock.calls[0]![1]).toBe(OWNER);
  });

  it("keeps the extraction without its anchor when the quotation does not match the chunk", async () => {
    const row = paper("a");
    mocks.eligibility.mockResolvedValue(new Map([["a", { eligible: true }]]));
    db.projectPaper.findMany.mockResolvedValue([{ paperId: "a", addedById: ADDER }]);
    db.paper.findMany.mockResolvedValue([row]);
    db.paperDocument.findMany.mockResolvedValue([readyDocument(row)]);
    mocks.suggestions.mockResolvedValue([suggestion("a", "A finding", { sourceChunkId: "chunk-1" })]);
    mocks.create.mockRejectedValueOnce(AppError.badRequest("The quotation must match the selected source chunk")).mockResolvedValueOnce({});

    await runProjectAutoExtraction({ projectId: PROJECT });

    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1]![2]).not.toHaveProperty("sourceChunkId");
  });

  it("skips deleted and archived projects", async () => {
    db.project.findUnique.mockResolvedValue({ id: PROJECT, ownerId: OWNER, deletedAt: null, status: "ARCHIVED" });
    expect(await runProjectAutoExtraction({ projectId: PROJECT })).toEqual({ created: 0, pending: 0 });
    expect(mocks.eligibility).not.toHaveBeenCalled();
  });
});

describe("automatic extraction scheduling", () => {
  it("queues one deduplicated run per project and never throws", async () => {
    mocks.queueAdd.mockRejectedValueOnce(new Error("redis down"));
    await expect(scheduleProjectAutoExtraction(PROJECT)).resolves.toBeUndefined();
    mocks.queueAdd.mockResolvedValueOnce({});
    await scheduleProjectAutoExtraction(PROJECT);
    expect(mocks.queueAdd).toHaveBeenLastCalledWith("project-auto-extract", { projectId: PROJECT, round: 0 }, expect.objectContaining({ deduplication: { id: `project-auto-extract:${PROJECT}` } }));
  });

  it("runs again while papers are still being analysed, a bounded number of times", async () => {
    mocks.queueAdd.mockResolvedValue({});
    await continueProjectAutoExtraction({ projectId: PROJECT, round: 2 }, { created: 0, pending: 1 });
    expect(mocks.queueAdd).toHaveBeenCalledWith("project-auto-extract", { projectId: PROJECT, round: 3 }, expect.objectContaining({ delay: expect.any(Number) }));
    mocks.queueAdd.mockClear();
    await continueProjectAutoExtraction({ projectId: PROJECT, round: 19 }, { created: 0, pending: 1 });
    await continueProjectAutoExtraction({ projectId: PROJECT, round: 0 }, { created: 3, pending: 0 });
    expect(mocks.queueAdd).not.toHaveBeenCalled();
  });
});

describe("automatic extraction status", () => {
  it("reports running, failed and unavailable papers", () => {
    const row = paper("a");
    const none = new Set<string | null>();
    expect(autoExtractionStatus(row, undefined, none)).toBe("RUNNING");
    expect(autoExtractionStatus(row, readyDocument(row), none)).toBe("RUNNING");
    expect(autoExtractionStatus(row, readyDocument(row), new Set([autoExtractMarker("a", analysis)]))).toBe("UNAVAILABLE");
    expect(autoExtractionStatus(row, { ...readyDocument(row), status: "failed" }, none)).toBe("FAILED");
    expect(autoExtractionStatus(paper("b", { abstractText: null }), undefined, none)).toBe("UNAVAILABLE");
    expect(autoExtractionStatus(paper("c", { dataStatus: "draft" }), undefined, none)).toBe("UNAVAILABLE");
  });
});
