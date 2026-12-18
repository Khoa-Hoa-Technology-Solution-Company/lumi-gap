import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvidenceSchema, editEvidenceSchema } from "../dto/project-research.schema.js";
import { evidenceCaptureKind, evidenceScope, evidenceScopeOrigin } from "../evidence-presentation.js";
import { projectTypedEvidenceContent } from "../project-evidence.service.js";
import { RAG_INDEX_VERSION, sourceFingerprint } from "../../knowledge/knowledge.text.js";

const mockState = vi.hoisted(() => ({
  tx: null as Record<string, unknown> | null,
  events: [] as Array<{ type: string; kind: string; id: string }>,
  revisions: [] as Array<unknown>,
}));

vi.mock("../workspace-access.js", () => ({
  withWorkspace: vi.fn(async (projectId: string, actorId: string, _opts: unknown, fn: (ctx: unknown) => Promise<unknown>) =>
    fn({
      tx: mockState.tx,
      project: { id: projectId },
      actorId,
      canWrite: true,
    }),
  ),
  workspaceRevision: vi.fn(async (_ctx: unknown, _kind: string, row: unknown) => {
    mockState.revisions.push(row);
  }),
  workspaceEvent: vi.fn(async (_ctx: unknown, type: string, kind: string, id: string) => {
    mockState.events.push({ type, kind, id });
  }),
  expectWorkspaceVersion: vi.fn(),
  assertWorkspaceRetry: vi.fn(),
  jsonSnapshot: (v: unknown) => v,
}));

vi.mock("../evidence-eligibility.js", () => ({
  evidenceEligibility: vi.fn(async (_tx: unknown, _pid: string, ids?: string[]) =>
    new Map((ids ?? []).map(id => [id, { eligible: true, screeningStatus: "INCLUDED", eligibilityReason: null }])),
  ),
}));

vi.mock("../project-matrix.service.js", () => ({
  matrixCriteriaValues: vi.fn(async (_ctx: unknown, incoming?: Record<string, string>) => incoming ?? {}),
}));

vi.mock("../gap-revision.js", () => ({
  invalidateSourceAssessments: vi.fn(async () => undefined),
}));

import { projectEvidenceService } from "../project-evidence.service.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = "22222222-2222-4222-8222-222222222222";
const PAPER_ID = "33333333-3333-4333-8333-333333333333";
const CLIENT_KEY = "44444444-4444-4444-8444-444444444444";
const CHUNK_ID = "55555555-5555-4555-8555-555555555555";

describe("Quick Capture schema, field semantics, and presentation helpers", () => {
  it("accepts minimal Quick Capture payload without requiring methodology, dataset, results, limitations, or RQ", () => {
    const parsed = createEvidenceSchema.parse({
      paperId: PAPER_ID,
      origin: "HUMAN",
      clientKey: CLIENT_KEY,
      claim: "Dual-encoder retrieval combined with BM25 reranking.",
      evidenceKind: "METHOD",
      draft: true,
    });
    expect(parsed.claim).toBe("Dual-encoder retrieval combined with BM25 reranking.");
    expect(parsed.methodology).toBe("");
    expect(parsed.limitations).toBe("");
    expect(parsed.quotation).toBe("");
    expect(parsed.themes).toEqual([]);
    expect(parsed.evidenceKind).toBe("METHOD");

    const edited = editEvidenceSchema.parse({
      expectedVersion: 1,
      claim: "Updated concise note on limitation",
      evidenceKind: "LIMITATION",
    });
    expect(edited.limitations).toBe("");
    expect(edited.evidenceKind).toBe("LIMITATION");
  });

  it("projects typed Quick Capture captures to structured columns cleanly without overwriting explicit fields or legacy records", () => {
    const blank = { claim: "", quotation: "", locator: "", context: "", methodology: "", population: "", results: "", limitations: "", themes: [] };

    const method = projectTypedEvidenceContent({ ...blank, claim: "Uses 5-fold cross-validation" }, "METHOD");
    expect(method.methodology).toBe("Uses 5-fold cross-validation");
    expect(method.results).toBe("");

    const limitation = projectTypedEvidenceContent({ ...blank, claim: "Small single-university sample (n=24)" }, "LIMITATION");
    expect(limitation.limitations).toBe("Small single-university sample (n=24)");
    expect(limitation.methodology).toBe("");

    const dataset = projectTypedEvidenceContent({ ...blank, claim: "10,000 English biomedical abstracts" }, "DATASET");
    expect(dataset.population).toBe("10,000 English biomedical abstracts");

    const concept = projectTypedEvidenceContent({ ...blank, claim: "Defines epistemic calibration" }, "CONCEPT");
    expect(concept.context).toBe("Defines epistemic calibration");

    // Never overwrites explicit user-provided structured values
    const explicit = projectTypedEvidenceContent({ ...blank, claim: "Short summary", methodology: "Detailed RCT protocol" }, "METHOD");
    expect(explicit.methodology).toBe("Detailed RCT protocol");

    // Legacy record without evidenceKind remains completely untouched
    const legacy = projectTypedEvidenceContent({ ...blank, claim: "Legacy claim" }, undefined);
    expect(legacy.methodology).toBe("");
    expect(legacy.limitations).toBe("");
  });

  it("distinguishes system-detected source scope from manually declared scope and extracts capture kind safely", () => {
    expect(evidenceScope({ sourceKind: "PDF", pageNumber: 4 })).toBe("FULL_TEXT");
    expect(evidenceScopeOrigin({ sourceKind: "PDF", pageNumber: 4 })).toBe("SYSTEM");

    expect(evidenceScope({ declaredSourceScope: "FULL_TEXT" })).toBe("FULL_TEXT");
    expect(evidenceScopeOrigin({ declaredSourceScope: "FULL_TEXT" })).toBe("DECLARED");

    expect(evidenceScope({})).toBe("UNSPECIFIED");
    expect(evidenceScopeOrigin({})).toBeUndefined();

    expect(evidenceCaptureKind({ evidenceKind: "LIMITATION" })).toBe("LIMITATION");
    expect(evidenceCaptureKind({ evidenceKind: "UNKNOWN_TAG" })).toBeUndefined();
  });
});

describe("projectEvidenceService item-level AI suggestions and Quick Capture persistence", () => {
  const basePaper = {
    id: PAPER_ID,
    title: "Hybrid Retrieval Study",
    doi: "10.1000/hybrid",
    publicationYear: 2025,
    abstractText: "We evaluate a dual-encoder retriever on 500 clinical queries. Sample size is limited to one hospital.",
    pdfPath: "papers/hybrid.pdf",
    openAccessUrl: null,
    uploadedAt: null,
    aiAnalysis: {
      summary: "Evaluates hybrid retrieval.",
      methods: "Dual-encoder with BM25 reranking",
      dataset: "500 clinical queries",
      findings: ["Hybrid retrieval improved recall@10 by 12%."],
      limitations: ["Evaluated on a single hospital corpus."],
      futureWork: ["Test across multilingual clinical datasets."],
      keyTerms: ["retrieval", "clinical"],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.events = [];
    mockState.revisions = [];
  });

  it("emits focused item-level AI suggestions across methods, dataset, findings, limitations, and futureWork with real verified quotes only", async () => {
    const fingerprint = sourceFingerprint(basePaper);
    mockState.tx = {
      projectPaper: { findUnique: vi.fn(async () => ({ projectId: PROJECT_ID, paperId: PAPER_ID, screeningStatus: "INCLUDED" })) },
      literatureCorpus: { findMany: vi.fn(async () => []) },
      corpusPaper: { findMany: vi.fn(async () => []) },
      paper: { findUniqueOrThrow: vi.fn(async () => basePaper) },
      paperDocument: {
        findUnique: vi.fn(async () => ({
          paperId: PAPER_ID,
          status: "ready",
          indexVersion: RAG_INDEX_VERSION,
          sourceHash: fingerprint,
          sourceKind: "pdf",
          contentHash: "doc-hash-1",
        })),
      },
      knowledgeRelation: {
        findMany: vi.fn(async () => [
          {
            id: "rel-1",
            kind: "USES_METHOD",
            quote: "We combine a dual-encoder retriever with BM25 reranking.",
            chunk: { id: CHUNK_ID, pageNumber: 3 },
          },
          {
            id: "rel-2",
            kind: "HAS_LIMITATION",
            quote: "Our evaluation is limited to a single hospital corpus.",
            chunk: { id: CHUNK_ID, pageNumber: 8 },
          },
        ]),
      },
    };

    const items = await projectEvidenceService.suggestions(PROJECT_ID, ACTOR_ID, PAPER_ID);
    const kinds = items.map(item => item.evidenceKind);
    expect(kinds).toEqual(["METHOD", "DATASET", "FINDING", "LIMITATION", "FUTURE_WORK"]);

    const methodItem = items.find(i => i.evidenceKind === "METHOD")!;
    expect(methodItem.sourceChunkId).toBe(CHUNK_ID);
    expect(methodItem.content.quotation).toBe("We combine a dual-encoder retriever with BM25 reranking.");
    expect(methodItem.content.locator).toBe("PDF p. 3");
    expect(methodItem.content.methodology).toBe("Dual-encoder with BM25 reranking");

    // Finding with no matching KnowledgeRelation does NOT invent a fake quote or page number, nor duplicate claim into results
    const findingItem = items.find(i => i.evidenceKind === "FINDING")!;
    expect(findingItem.content.quotation).toBe("");
    expect(findingItem.content.locator).toBe("");
    expect(findingItem.content.results).toBe("");

    const limItem = items.find(i => i.evidenceKind === "LIMITATION")!;
    expect(limItem.content.limitations).toBe("Evaluated on a single hospital corpus.");
    expect(limItem.content.locator).toBe("PDF p. 8");
  });

  it("persists a Quick Capture limitation with projected limitations column, evidenceKind in sourceSnapshot, and emits a single EVIDENCE_EXTRACTED event", async () => {
    const createdRows: Array<Record<string, unknown>> = [];
    mockState.tx = {
      projectEvidenceItem: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: "ev-created-1", version: 1, ...data };
          createdRows.push(row);
          return row;
        }),
      },
      projectPaper: { findUnique: vi.fn(async () => ({ projectId: PROJECT_ID, paperId: PAPER_ID, screeningStatus: "INCLUDED", screenedAt: null })) },
      paper: { findUniqueOrThrow: vi.fn(async () => basePaper) },
    };

    const parsed = createEvidenceSchema.parse({
      paperId: PAPER_ID,
      origin: "HUMAN",
      clientKey: CLIENT_KEY,
      claim: "Sample size is limited to one hospital.",
      quotation: "Sample size is limited to one hospital.",
      locator: "Abstract",
      evidenceKind: "LIMITATION",
      draft: true,
    });

    await projectEvidenceService.create(PROJECT_ID, ACTOR_ID, parsed);

    expect(createdRows).toHaveLength(1);
    expect(createdRows[0]).toMatchObject({
      claim: "Sample size is limited to one hospital.",
      limitations: "Sample size is limited to one hospital.",
      quotation: "Sample size is limited to one hospital.",
      sourceSnapshot: expect.objectContaining({
        evidenceKind: "LIMITATION",
        draft: true,
        sourceKind: "ABSTRACT",
        quoteCheckedAgainstIndexedSource: true,
      }),
    });
    expect(mockState.events).toEqual([{ type: "EVIDENCE_EXTRACTED", kind: "EXTRACTION", id: "ev-created-1" }]);
  });
});
