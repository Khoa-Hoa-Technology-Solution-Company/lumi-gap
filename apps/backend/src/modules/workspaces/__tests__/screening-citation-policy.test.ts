import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ManuscriptManifest } from "@trend/shared-types";
import { citationKey, sourceState, sourceText } from "../manuscript-source.js";
import { evaluateProjectPaperCitationPolicy } from "../manuscript-citation-policy.js";
import { analyzeSnapshotCitations, integrityDigest } from "../integrity-citations.js";

const mockState = vi.hoisted(() => ({
  tx: null as Record<string, unknown> | null,
  ledgerCalls: [] as Array<Record<string, unknown>>,
}));

vi.mock("../../projects/workspace-access.js", () => ({
  withWorkspace: vi.fn(async (projectId: string, actorId: string, _opts: unknown, fn: (ctx: unknown) => Promise<unknown>) =>
    fn({
      tx: mockState.tx,
      project: { id: projectId },
      actorId,
      canWrite: true,
    }),
  ),
  jsonSnapshot: (v: unknown) => v,
  workspacePeople: vi.fn(async () => new Map()),
  workspacePerson: vi.fn(),
  workspaceEvent: vi.fn(async () => undefined),
  workspaceRevision: vi.fn(async () => 1),
  assertWorkspaceLink: vi.fn(),
}));

vi.mock("../../audit/research-ledger.service.js", () => ({
  assertCanExportProjectSource: vi.fn(),
  researchLedgerService: {
    record: vi.fn(async (input: Record<string, unknown>) => {
      mockState.ledgerCalls.push(input);
    }),
  },
}));

vi.mock("../../projects/project-transaction.js", () => ({
  lockProjectAccounts: vi.fn(),
  assertActiveProjectAccount: vi.fn(),
}));

import { manuscriptService } from "../manuscript.service.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MANUSCRIPT_ID = "22222222-2222-4222-8222-222222222222";
const ACTOR_ID = "33333333-3333-4333-8333-333333333333";
const PAPER_APPROVED = "44444444-4444-4444-8444-444444444441";
const PAPER_AWAITING_FT = "44444444-4444-4444-8444-444444444442";
const PAPER_CONFLICT = "44444444-4444-4444-8444-444444444443";
const PAPER_UNDECIDED = "44444444-4444-4444-8444-444444444444";
const PAPER_EXCLUDED = "44444444-4444-4444-8444-444444444445";
const PAPER_BACKGROUND = "44444444-4444-4444-8444-444444444446";
const PAPER_LEGACY = "44444444-4444-4444-8444-444444444447";

const TWO_STAGE_SETTINGS = {
  reviewMode: "INDEPENDENT",
  screeningMode: "TWO_STAGE",
  workflowVersion: 12,
  stages: ["TITLE_ABSTRACT", "FULL_TEXT"],
};

type MockRound = {
  id: string;
  paperId: string;
  phase: "TITLE_ABSTRACT" | "FULL_TEXT";
  status: string;
  number: number;
  active: boolean;
  settings: unknown;
  legacyNeedsAudit: boolean;
};

type MockAudit = {
  roundId: string;
  type: string;
  details: Record<string, unknown>;
};

function buildPolicyTx(params: {
  papers: Array<{ paperId: string; screeningStatus: string }>;
  settingsCount?: number;
  rounds?: MockRound[];
  audits?: MockAudit[];
}) {
  const rounds = params.rounds ?? [];
  const audits = params.audits ?? [];
  const settingsCount = params.settingsCount ?? 1;

  return {
    projectPaper: {
      findMany: vi.fn(async ({ where }: { where?: { paperId?: { in?: string[] } } } = {}) => {
        const ids = where?.paperId?.in;
        return ids ? params.papers.filter(p => ids.includes(p.paperId)) : params.papers;
      }),
    },
    screeningSettings: {
      count: vi.fn(async () => settingsCount),
    },
    screeningRound: {
      findMany: vi.fn(async ({ where }: { where?: { active?: boolean; paperId?: { in?: string[] } } } = {}) => {
        return rounds
          .filter(r => {
            if (where?.paperId?.in && !where.paperId.in.includes(r.paperId)) return false;
            if (where?.active !== undefined && r.active !== where.active) return false;
            return true;
          })
          .sort((a, b) => b.number - a.number);
      }),
    },
    screeningAudit: {
      findMany: vi.fn(async ({ where }: { where?: { roundId?: { in?: string[] }; type?: string } } = {}) => {
        return audits.filter(a => {
          if (where?.type && a.type !== where.type) return false;
          if (where?.roundId?.in && !where.roundId.in.includes(a.roundId)) return false;
          return true;
        });
      }),
    },
  };
}

describe("evaluateProjectPaperCitationPolicy", () => {
  it("distinguishes approved, awaiting full-text, conflicted, undecided, background, excluded, legacy, and rescreening states", async () => {
    const tx = buildPolicyTx({
      settingsCount: 1,
      papers: [
        { paperId: PAPER_APPROVED, screeningStatus: "INCLUDED" },
        { paperId: PAPER_AWAITING_FT, screeningStatus: "INCLUDED" },
        { paperId: PAPER_CONFLICT, screeningStatus: "CONSENSUS_REQUIRED" },
        { paperId: PAPER_UNDECIDED, screeningStatus: "UNDECIDED" },
        { paperId: PAPER_EXCLUDED, screeningStatus: "EXCLUDED" },
        { paperId: PAPER_BACKGROUND, screeningStatus: "BACKGROUND" },
        { paperId: PAPER_LEGACY, screeningStatus: "INCLUDED" },
      ],
      rounds: [
        // Approved completed FULL_TEXT + active re-screening round #3 referencing published round #2
        { id: "r1", paperId: PAPER_APPROVED, phase: "FULL_TEXT", status: "INCLUDED", number: 2, active: false, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
        { id: "r1b", paperId: PAPER_APPROVED, phase: "FULL_TEXT", status: "IN_REVIEW", number: 3, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
        // Awaiting full-text: only TITLE_ABSTRACT INCLUDED under TWO_STAGE
        { id: "r2", paperId: PAPER_AWAITING_FT, phase: "TITLE_ABSTRACT", status: "INCLUDED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
        // Conflict round
        { id: "r3", paperId: PAPER_CONFLICT, phase: "TITLE_ABSTRACT", status: "CONSENSUS_REQUIRED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
        // Excluded published decision
        { id: "r4", paperId: PAPER_EXCLUDED, phase: "TITLE_ABSTRACT", status: "EXCLUDED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
        // Legacy round requiring audit
        { id: "r5", paperId: PAPER_LEGACY, phase: "FULL_TEXT", status: "INCLUDED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: true },
      ],
      audits: [
        { roundId: "r1b", type: "RESCREENING_STARTED", details: { publishedRoundId: "r1" } },
      ],
    });

    const map = await evaluateProjectPaperCitationPolicy(tx as never, PROJECT_ID);

    expect(map.get(PAPER_APPROVED)).toMatchObject({
      citationPolicy: "APPROVED",
      eligible: true,
      awaitingFullText: false,
      legacyNeedsAudit: false,
      rescreening: true,
    });
    expect(map.get(PAPER_AWAITING_FT)).toMatchObject({
      citationPolicy: "NEEDS_SCREENING",
      eligible: false,
      awaitingFullText: true,
    });
    expect(map.get(PAPER_CONFLICT)).toMatchObject({
      citationPolicy: "NEEDS_SCREENING",
      eligible: false,
    });
    expect(map.get(PAPER_UNDECIDED)).toMatchObject({
      citationPolicy: "NEEDS_SCREENING",
      eligible: false,
    });
    expect(map.get(PAPER_EXCLUDED)).toMatchObject({
      citationPolicy: "EXCLUDED_EXCEPTION_REQUIRED",
      eligible: false,
    });
    expect(map.get(PAPER_BACKGROUND)).toMatchObject({
      citationPolicy: "BACKGROUND_REFERENCE",
      eligible: false,
    });
    expect(map.get(PAPER_LEGACY)).toMatchObject({
      citationPolicy: "NEEDS_SCREENING",
      eligible: false,
      legacyNeedsAudit: true,
    });
  });
});

describe("manuscriptService.insertCitation policy enforcement & BibTeX preservation", () => {
  let bibRow: {
    id: string;
    workspaceId: string;
    path: string;
    kind: string;
    crdtState: Buffer;
    sizeBytes: number;
    sequence: number;
    version: number;
    deletedAt: null;
  };
  let paperLinks: Array<{ paperId: string; screeningStatus: string }>;
  let rounds: MockRound[];

  const papersById: Record<string, { id: string; title: string; publicationYear: number; doi: string | null; journalName: string | null; dataStatus: string }> = {
    [PAPER_APPROVED]: { id: PAPER_APPROVED, title: "Approved Study", publicationYear: 2025, doi: "10.1000/approved", journalName: "Nature", dataStatus: "active" },
    [PAPER_AWAITING_FT]: { id: PAPER_AWAITING_FT, title: "Awaiting Full Text Study", publicationYear: 2025, doi: "10.1000/ft", journalName: "Science", dataStatus: "active" },
    [PAPER_CONFLICT]: { id: PAPER_CONFLICT, title: "Conflicted Study", publicationYear: 2025, doi: "10.1000/conflict", journalName: "IEEE", dataStatus: "active" },
    [PAPER_EXCLUDED]: { id: PAPER_EXCLUDED, title: "Excluded Study", publicationYear: 2024, doi: "10.1000/excluded", journalName: "ACM", dataStatus: "active" },
    [PAPER_BACKGROUND]: { id: PAPER_BACKGROUND, title: "Background Survey", publicationYear: 2023, doi: "10.1000/bg", journalName: "Survey", dataStatus: "active" },
  };

  function initBib(initialText: string) {
    const state = Buffer.from(sourceState(initialText));
    bibRow = {
      id: "bib-file-1",
      workspaceId: MANUSCRIPT_ID,
      path: "references.bib",
      kind: "TEXT",
      crdtState: state,
      sizeBytes: Buffer.byteLength(initialText),
      sequence: 1,
      version: 1,
      deletedAt: null,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.ledgerCalls = [];
    paperLinks = [
      { paperId: PAPER_APPROVED, screeningStatus: "INCLUDED" },
      { paperId: PAPER_AWAITING_FT, screeningStatus: "INCLUDED" },
      { paperId: PAPER_CONFLICT, screeningStatus: "CONSENSUS_REQUIRED" },
      { paperId: PAPER_EXCLUDED, screeningStatus: "EXCLUDED" },
      { paperId: PAPER_BACKGROUND, screeningStatus: "BACKGROUND" },
    ];
    rounds = [
      { id: "r-app", paperId: PAPER_APPROVED, phase: "FULL_TEXT", status: "INCLUDED", number: 2, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
      { id: "r-ft", paperId: PAPER_AWAITING_FT, phase: "TITLE_ABSTRACT", status: "INCLUDED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
      { id: "r-conf", paperId: PAPER_CONFLICT, phase: "TITLE_ABSTRACT", status: "CONSENSUS_REQUIRED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
      { id: "r-excl", paperId: PAPER_EXCLUDED, phase: "TITLE_ABSTRACT", status: "EXCLUDED", number: 1, active: true, settings: TWO_STAGE_SETTINGS, legacyNeedsAudit: false },
    ];
    const expectedApprovedBaseKey = citationKey(papersById[PAPER_APPROVED]!, ["Jane Smith"]);
    initBib(`@article{${expectedApprovedBaseKey},\n  title = {Existing Manual Entry},\n  author = {Smith, Jane},\n  year = {2025}\n}\n`);

    const policyTx = buildPolicyTx({ papers: paperLinks, settingsCount: 1, rounds });
    mockState.tx = {
      ...policyTx,
      draftWorkspace: {
        findFirst: vi.fn(async () => ({ id: MANUSCRIPT_ID, projectId: PROJECT_ID, version: 3, archivedAt: null, deletedAt: null })),
        update: vi.fn(async () => ({ id: MANUSCRIPT_ID, version: 4 })),
      },
      projectPaper: {
        ...policyTx.projectPaper,
        findFirst: vi.fn(async ({ where }: { where: { paperId: string } }) => paperLinks.find(p => p.paperId === where.paperId) ?? null),
      },
      paper: {
        findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => papersById[where.id]),
      },
      paperAuthor: {
        findMany: vi.fn(async () => [{ displayName: "Jane Smith", position: 0 }]),
      },
      manuscriptFile: {
        findFirst: vi.fn(async () => bibRow),
        aggregate: vi.fn(async () => ({ _count: 1, _sum: { sizeBytes: bibRow.sizeBytes } })),
        update: vi.fn(async ({ data }: { data: { crdtState: Buffer; sizeBytes: number } }) => {
          bibRow = { ...bibRow, crdtState: Buffer.from(data.crdtState), sizeBytes: data.sizeBytes, sequence: bibRow.sequence + 1, version: bibRow.version + 1 };
          return bibRow;
        }),
      },
      manuscriptUpdate: {
        create: vi.fn(async () => ({ id: "upd-1" })),
      },
    };
  });

  it("inserts an approved paper, avoids collision with existing manual BibTeX entry, and does not duplicate on re-insert", async () => {
    const baseKey = citationKey(papersById[PAPER_APPROVED]!, ["Jane Smith"]);
    const first = await manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_APPROVED);
    expect(first.key).toBe(`${baseKey}_2`);
    expect(first.citationPolicy).toBe("APPROVED");

    const bibAfterFirst = sourceText(bibRow.crdtState);
    expect(bibAfterFirst).toContain("Existing Manual Entry");
    expect(bibAfterFirst).toContain(`% lumigap-paper:${PAPER_APPROVED}`);
    expect(bibAfterFirst).toContain(`@article{${baseKey}_2,`);

    const second = await manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_APPROVED);
    expect(second.key).toBe(`${baseKey}_2`);
    expect(sourceText(bibRow.crdtState)).toBe(bibAfterFirst);
  });

  it("cannot bypass screening policy via requireIncluded=false for awaiting full-text or conflicted papers", async () => {
    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_AWAITING_FT, { requireIncluded: false }),
    ).rejects.toMatchObject({ statusCode: 409 });

    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_CONFLICT, { requireIncluded: false }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("strictly blocks excluded and background papers so only team-approved papers can be cited", async () => {
    // 1. Excluded paper rejected even with exception fields or requireIncluded=false
    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_EXCLUDED, { requireIncluded: false }),
    ).rejects.toMatchObject({ statusCode: 409 });

    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_EXCLUDED, {
        citationPurpose: "EXCLUDED_REFERENCE",
        exceptionReason: "Explain PRISMA 2020 exclusion rationale in methods section.",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 2. AI path (requireIncluded: true) strictly refuses excluded paper
    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_EXCLUDED, {
        requireIncluded: true,
        citationPurpose: "EXCLUDED_REFERENCE",
        exceptionReason: "Explain PRISMA 2020 exclusion rationale in methods section.",
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // 3. Background paper (not team-approved) is also blocked from citation insertion
    await expect(
      manuscriptService.insertCitation(PROJECT_ID, ACTOR_ID, MANUSCRIPT_ID, PAPER_BACKGROUND),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("analyzeSnapshotCitations screening-aware integrity checks", () => {
  const manifest = (sources: Record<string, string>): ManuscriptManifest => ({
    title: "Study",
    documentType: "RESEARCH_PAPER",
    mainFileId: "main.tex",
    files: Object.entries(sources).map(([path, text]) => ({
      id: path,
      path,
      kind: "TEXT",
      sequence: 1,
      checksum: integrityDigest(text),
      sizeBytes: text.length,
      text,
    })),
  });

  it("detects post-citation exclusion, confirmed excluded reference, manual unapproved citation, and active rescreening without modifying content or alleging misconduct", () => {
    const bib = [
      `% lumigap-paper:${PAPER_EXCLUDED}`,
      `@article{exclUnconfirmed, title={Excluded Later}, author={Doe, J}, year={2024}, doi={10.1000/excl1}}`,
      `% lumigap-paper:${PAPER_BACKGROUND}`,
      `@article{exclConfirmed, title={PRISMA Excluded}, author={Lee, B}, year={2024}, doi={10.1000/excl2}}`,
      // Manual entry without % lumigap-paper marker, matched via DOI
      `@article{manualUnapproved, title={Manual Entry}, author={Kim, C}, year={2025}, doi={10.1000/unapproved}}`,
      `% lumigap-paper:${PAPER_APPROVED}`,
      `@article{rescreenedKey, title={Approved Rescreening}, author={Tan, D}, year={2025}, doi={10.1000/approved}}`,
    ].join("\n");

    const source = manifest({
      "main.tex": "\\begin{document}\\cite{exclUnconfirmed,exclConfirmed,manualUnapproved,rescreenedKey}\\bibliography{references}\\end{document}",
      "references.bib": bib,
    });

    const result = analyzeSnapshotCitations(source, [], [
      { paperId: PAPER_EXCLUDED, doi: "10.1000/excl1", citationPolicy: "EXCLUDED_EXCEPTION_REQUIRED", rescreening: false, excludedExceptionRecorded: false },
      { paperId: PAPER_BACKGROUND, doi: "10.1000/excl2", citationPolicy: "EXCLUDED_EXCEPTION_REQUIRED", rescreening: false, excludedExceptionRecorded: true },
      { paperId: PAPER_CONFLICT, doi: "10.1000/unapproved", citationPolicy: "NEEDS_SCREENING", rescreening: false, excludedExceptionRecorded: false },
      { paperId: PAPER_APPROVED, doi: "10.1000/approved", citationPolicy: "APPROVED", rescreening: true, excludedExceptionRecorded: false },
    ]);

    const findingsByKey = new Map(result.findings.filter(f => f.code.startsWith("SCREENING_")).map(f => [f.key, f.code]));
    expect(findingsByKey.get("exclUnconfirmed")).toBe("SCREENING_EXCLUDED_REVIEW_NEEDED");
    expect(findingsByKey.get("exclConfirmed")).toBe("SCREENING_EXCLUDED_REFERENCE");
    expect(findingsByKey.get("manualUnapproved")).toBe("SCREENING_NOT_APPROVED");
    expect(findingsByKey.get("rescreenedKey")).toBe("SCREENING_RESCREENING_ACTIVE");

    // Never alleges misconduct or deletes cited keys (citedKeys is sorted)
    expect(new Set(result.citedKeys)).toEqual(new Set(["exclUnconfirmed", "exclConfirmed", "manualUnapproved", "rescreenedKey"]));
    expect(JSON.stringify(result).toLowerCase()).not.toContain("fraud");
    expect(JSON.stringify(result).toLowerCase()).not.toContain("violation");
  });
});
