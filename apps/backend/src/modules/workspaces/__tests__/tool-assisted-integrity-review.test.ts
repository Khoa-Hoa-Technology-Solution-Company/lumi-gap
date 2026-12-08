import { describe, expect, it, vi } from "vitest";
import type { IntegrityReadiness, ManuscriptManifest } from "@trend/shared-types";
import { runToolAssistedIntegrityChecks } from "../integrity-tool-engine.js";
import { lookupExternalDois } from "../integrity-doi-lookup.js";
import { integrityCommandSchema } from "../dto/manuscript-integrity.schema.js";
import { validateScientificIntegrity } from "../../reviews/scientific-review.rules.js";
import { buildScopedIntegrityEvidence, sanitizeIntegrityChecks } from "../../reviews/review.service.js";
import { scientificIntegrityChecks } from "@trend/shared-types";

function makeManifest(texContent: string, bibContent: string): ManuscriptManifest {
  return {
    title: "Test Manuscript",
    documentType: "ARTICLE",
    mainFileId: "main-tex",
    files: [
      {
        id: "main-tex",
        path: "main.tex",
        kind: "TEXT",
        sequence: 1,
        checksum: "a".repeat(64),
        text: texContent,
      },
      {
        id: "refs-bib",
        path: "references.bib",
        kind: "TEXT",
        sequence: 1,
        checksum: "b".repeat(64),
        text: bibContent,
      },
    ],
  } as unknown as ManuscriptManifest;
}

function makeBaseView(overrides: Partial<IntegrityReadiness> = {}): IntegrityReadiness {
  return {
    schemaVersion: "LUMIGAP_INTEGRITY_V1",
    algorithmVersion: "READINESS_V1",
    projectId: "proj-1",
    manuscriptId: "ms-1",
    snapshotId: "snap-1",
    snapshotVersion: 5,
    snapshotChecksum: "c".repeat(64),
    viewerId: "user-1",
    evaluatedAt: new Date().toISOString(),
    evidenceDigest: "d".repeat(64),
    state: "NEEDS_REVIEW",
    maySubmit: true,
    currentSnapshot: true,
    policy: {
      requireAiAcknowledgement: false,
      requireRightsAcknowledgement: false,
      requireCitationAudit: false,
      requireCurrentSnapshot: false,
      reason: "default",
    },
    checks: [],
    evidenceVersions: { aiScope: "ai-digest", rightsScope: "rights-digest" },
    authorship: {
      checkId: "chk-1",
      version: 1,
      status: "CONFIRMED",
      readyForInternalSubmission: true,
      blockingReasons: [],
      proposedAuthors: [{ userId: "u1", name: "Author 1", order: 1, creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true }],
      detectedContributors: [],
      omittedContributors: [],
      acknowledgements: [],
      acknowledgementText: "",
      decisions: [],
      snapshotLabel: "v5",
      snapshotChecksum: "c".repeat(64),
    } as unknown as IntegrityReadiness["authorship"],
    citations: null,
    aiOperations: [],
    adoptedEvidence: [],
    legacyExternalAi: [],
    mentors: [],
    cases: [],
    records: {},
    history: [],
    permissions: { canManagePolicy: true, canDeclareRights: true, canWrite: true, canExport: true, canAcknowledge: true },
    notice: "advisory",
    ...overrides,
  };
}

function makeMockTx(overrides: Record<string, unknown> = {}) {
  return {
    researchEvidenceEvent: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    paper: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    submissionRevision: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    aiPreReview: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    ...overrides,
  } as unknown as Parameters<typeof runToolAssistedIntegrityChecks>[0]["tx"];
}

describe("Tool-Assisted Research Integrity Review — Acceptance Scenarios", () => {
  it("Scenario A & B: detects missing citation key without accusing plagiarism, and allows no-DOI sources for manual verification", async () => {
    const manifest = makeManifest(
      `\\documentclass{article}\\begin{document}See \\cite{missing2026} and \\cite{book2020}.\\bibliography{references}\\end{document}`,
      `@book{book2020, title={Foundations of Testing}, author={Jane Doe}, year={2020}}`,
    );
    const { run } = await runToolAssistedIntegrityChecks({
      tx: makeMockTx(),
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view: makeBaseView(),
      localMetadata: [],
      screeningContext: [],
      includeExternalLookups: false,
    });

    const missing = run.findings.find(f => f.code === "UNDEFINED_CITATION");
    expect(missing).toBeDefined();
    expect(missing?.criterionKey).toBe("sources");
    expect(missing?.severity).toBe("WARNING");

    const noDoi = run.findings.find(f => f.code === "NO_DOI_MANUAL_VERIFICATION");
    expect(noDoi).toBeDefined();
    expect(noDoi?.severity).toBe("INFO");
    expect(noDoi?.description).toContain("not flagged as fabricated");
  });

  it("Scenario C: handles unavailable external providers and LOCAL_CORPUS_ONLY policy honestly without marking valid or fake", async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error("network down"));
    const res = await lookupExternalDois(["10.1000/test-doi"], { fetchImpl: failingFetch as unknown as typeof fetch });
    expect(res.providerAvailable).toBe(false);
    expect(res.outcomes[0]?.status).toBe("UNAVAILABLE");

    const localOnly = await lookupExternalDois(["10.1000/test-doi"], {
      externalLookupPolicy: "LOCAL_CORPUS_ONLY",
      fetchImpl: failingFetch as unknown as typeof fetch,
    });
    expect(localOnly.providerAvailable).toBe(false);
    expect(localOnly.unavailableReason).toContain("LOCAL_CORPUS_ONLY");
  });

  it("Scenario D: flags retracted source with contextual warning instead of automatic misconduct conclusion", async () => {
    const manifest = makeManifest(
      `\\documentclass{article}\\begin{document}We analyze the retraction of \\cite{ret2021}.\\bibliography{references}\\end{document}`,
      `@article{ret2021, title={Retracted Study}, author={A. Author}, year={2021}, doi={10.1000/ret2021}}`,
    );
    const { run } = await runToolAssistedIntegrityChecks({
      tx: makeMockTx(),
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view: makeBaseView(),
      localMetadata: [
        {
          paperId: "paper-ret",
          title: "Retracted Study",
          year: 2021,
          doi: "10.1000/ret2021",
          provider: "crossref",
          observedAt: "2026-12-01T00:00:00Z",
          status: "RETRACTED",
          statusNoticeDoi: "10.1000/ret2021-notice",
        },
      ],
      screeningContext: [],
      includeExternalLookups: false,
    });

    const retFinding = run.findings.find(f => f.code === "RETRACTED_SOURCE_CITED");
    expect(retFinding).toBeDefined();
    expect(retFinding?.severity).toBe("WARNING");
    expect(retFinding?.description).toContain("discussing the retraction itself");
    expect(retFinding?.evidenceRef).toBe("10.1000/ret2021-notice");
  });

  it("Scenario E & F: surfaces revision-pinned AI advisory unsupported claim and abstract-only limitation", async () => {
    const manifest = makeManifest(
      `\\documentclass{article}\\begin{document}Improved by 45\\% \\cite{p1}.\\bibliography{references}\\end{document}`,
      `@article{p1, title={Study P1}, author={Smith}, year={2024}, doi={10.1000/p1}}`,
    );
    const tx = makeMockTx({
      paper: { findMany: vi.fn().mockResolvedValue([{ id: "paper-1", pdfPath: null }]) },
      submissionRevision: { findFirst: vi.fn().mockResolvedValue({ id: "rev-2", submissionId: "sub-1" }) },
      aiPreReview: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "pr-v2",
            unsupportedClaims: ["Claim of 45% improvement lacks supporting figure in provided evidence."],
            citationIssues: [],
            rawStructuredOutput: { sourceRevisionId: "rev-2" },
            completedAt: new Date("2026-12-02T00:00:00Z"),
          },
        ]),
      },
    });
    const { run } = await runToolAssistedIntegrityChecks({
      tx,
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view: makeBaseView(),
      localMetadata: [
        { paperId: "paper-1", title: "Study P1", year: 2024, doi: "10.1000/p1", provider: "crossref", observedAt: "2026-12-01T00:00:00Z", status: "UNKNOWN" },
      ],
      screeningContext: [],
      includeExternalLookups: false,
    });

    expect(run.findings.some(f => f.code === "ABSTRACT_ONLY_SOURCE_LIMITATION")).toBe(true);
    const aiClaim = run.findings.find(f => f.code === "AI_ADVISORY_UNSUPPORTED_CLAIM");
    expect(aiClaim).toBeDefined();
    expect(aiClaim?.evidenceRef).toBe("pr-v2");
    expect(aiClaim?.limitations).toContain("advisory only");
  });

  it("Scenario G & H: flags missing dataset/code provenance & post-snapshot updates, while allowing non-experimental studies", async () => {
    const manifest = makeManifest(`\\documentclass{article}\\begin{document}Body\\end{document}`, ``);
    // Non-experimental (H)
    const nonExp = await runToolAssistedIntegrityChecks({
      tx: makeMockTx(),
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view: makeBaseView(),
      localMetadata: [],
      screeningContext: [],
      includeExternalLookups: false,
    });
    expect(nonExp.run.findings.some(f => f.code === "NO_RESEARCH_OUTPUTS_REGISTERED" && f.severity === "INFO")).toBe(true);

    // Experimental with missing version provenance + post-snapshot update (G)
    const expTx = makeMockTx({
      researchEvidenceEvent: {
        findMany: vi.fn().mockImplementation(async ({ where }: { where: { resourceKind?: string } }) => {
          if (where.resourceKind === "RESEARCH_OUTPUT") {
            return [
              {
                id: "ev-1",
                resourceId: "out-1",
                artifactVersion: 1,
                checksumSha256: null,
                createdAt: new Date("2026-12-05T00:00:00Z"),
                metadata: { kind: "DATASET", title: "Benchmark v1" },
              },
            ];
          }
          return [];
        }),
      },
    });
    const exp = await runToolAssistedIntegrityChecks({
      tx: expTx,
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view: makeBaseView(),
      localMetadata: [],
      screeningContext: [],
      includeExternalLookups: false,
    });
    expect(exp.run.findings.some(f => f.code === "MISSING_OUTPUT_VERSION_PROVENANCE")).toBe(true);
    expect(exp.run.findings.some(f => f.code === "OUTPUT_MODIFIED_AFTER_SNAPSHOT")).toBe(true);
  });

  it("Scenario I, J & K: tracks external similarity provenance & version mismatch, and flags omitted contributors without auto-assigning authorship", async () => {
    const manifest = makeManifest(`\\documentclass{article}\\begin{document}Body\\end{document}`, ``);
    const view = makeBaseView({
      snapshotVersion: 5,
      authorship: {
        ...makeBaseView().authorship,
        omittedContributors: [{ userId: "mentor-1", name: "Dr. Mentor", creditRoles: ["SUPERVISION"] }] as never,
      },
      records: {
        SIMILARITY_REPORT: {
          id: "sim-1",
          kind: "SIMILARITY_REPORT",
          version: 1,
          createdById: "u1",
          createdAt: "2026-12-01T00:00:00Z",
          evidenceDigest: "e".repeat(64),
          checksum: "f".repeat(64),
          acknowledgedBy: [],
          content: {
            toolName: "Turnitin",
            similarityPercent: 8,
            checkedAt: "2026-11-28",
            snapshotVersionChecked: 3, // older snapshot v3 vs current v5!
            provenance: "USER_DECLARED",
          },
        },
      },
    });

    const { run } = await runToolAssistedIntegrityChecks({
      tx: makeMockTx(),
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest,
      view,
      localMetadata: [],
      screeningContext: [],
      includeExternalLookups: false,
    });

    expect(run.findings.some(f => f.code === "SIMILARITY_REPORT_VERSION_MISMATCH")).toBe(true);
    expect(run.findings.some(f => f.code === "SIMILARITY_REPORT_UNVERIFIED_PROVENANCE")).toBe(true);
    expect(run.findings.some(f => f.code === "OMITTED_CONTRIBUTORS_DETECTED")).toBe(true);
  });

  it("Scenario L: supports INSUFFICIENT_EVIDENCE in validation and sanitization while distinguishing it from CONCERN", () => {
    const allChecked = Object.fromEntries(
      scientificIntegrityChecks.map(c => [c.key, { status: "CHECKED" as const }]),
    );
    const withInsufficient = {
      ...allChecked,
      data: { status: "INSUFFICIENT_EVIDENCE" as const, note: "Dataset version and preprocessing script are missing." },
    };

    // Accepts INSUFFICIENT_EVIDENCE with >= 10 char note for MINOR_REVISION
    expect(() =>
      validateScientificIntegrity(
        { responses: [], overallAssessment: "MINOR_REVISION", integrityChecks: withInsufficient },
        [],
        "MENTOR_GUIDANCE",
        true,
      ),
    ).not.toThrow();

    // Blocks STRONG internal approval with distinct missing-evidence message
    expect(() =>
      validateScientificIntegrity(
        { responses: [], overallAssessment: "STRONG", integrityChecks: withInsufficient },
        [],
        "MENTOR_GUIDANCE",
        true,
      ),
    ).toThrow(/Unresolved integrity concerns or insufficient evidence prevent internal readiness approval/);

    // Preserves note for INSUFFICIENT_EVIDENCE, strips note for CHECKED
    const sanitized = sanitizeIntegrityChecks({
      data: { status: "INSUFFICIENT_EVIDENCE", note: "  Missing dataset hash  " },
      sources: { status: "CHECKED", note: "stale note" },
    });
    expect(sanitized?.data).toEqual({ status: "INSUFFICIENT_EVIDENCE", note: "Missing dataset hash" });
    expect(sanitized?.sources).toEqual({ status: "CHECKED" });
  });

  it("Scenario Q & R: enforces reviewer evidence privacy, pins AI pre-review to revision, and isolates partial checker failures", async () => {
    // Privacy & revision pinning in buildScopedIntegrityEvidence
    const mockPrisma = {
      mentorAccess: { findFirst: vi.fn().mockResolvedValue(null) },
      manuscriptIntegrityRecord: { findMany: vi.fn().mockResolvedValue([]) },
      manuscriptAttributionCheck: { findUnique: vi.fn().mockResolvedValue(null) },
      submissionDeclaredConflict: { count: vi.fn().mockResolvedValue(0) },
      aiPreReview: {
        findMany: vi.fn().mockResolvedValue([
          // Stale v1 AI pre-review should NOT leak onto rev-2!
          { id: "pr-v1", citationIssues: ["v1 stale issue"], unsupportedClaims: ["v1 claim"], rawStructuredOutput: { sourceRevisionId: "rev-1" } },
        ]),
      },
      researchEvidenceEvent: { findMany: vi.fn().mockResolvedValue([]) },
    };

    const evidence = await buildScopedIntegrityEvidence({
      prisma: mockPrisma as never,
      assignment: { id: "a1", reviewerId: "rev-user", mentorAccessId: null, conflictChecks: null },
      request: { origin: "PEER_REVIEW" },
      submission: { id: "sub-1", projectId: "proj-1", submissionType: "ARTICLE", methodology: "Empirical", sourceReportId: null },
      revision: { id: "rev-2", revisionNumber: 2, contentType: "LATEX", manuscriptSnapshotId: "snap-2", attributionCheckId: "chk-1", integrityReportId: null },
      authorCount: 2,
    });
    expect(evidence.authorship?.access).toBe("RESTRICTED");
    expect(evidence.borrowing?.advisoryNotes).toBeUndefined();

    // Partial failure isolation in runToolAssistedIntegrityChecks
    const brokenTx = makeMockTx({
      researchEvidenceEvent: { findMany: vi.fn().mockRejectedValue(new Error("DB timeout")) },
    });
    const { run } = await runToolAssistedIntegrityChecks({
      tx: brokenTx,
      projectId: "proj-1",
      manuscriptId: "ms-1",
      snapshotId: "snap-1",
      snapshotVersion: 5,
      snapshotChecksum: "c".repeat(64),
      snapshotCreatedAt: new Date("2026-12-01T00:00:00Z"),
      manifest: makeManifest(`\\documentclass{article}\\begin{document}Body\\end{document}`, ``),
      view: makeBaseView(),
      localMetadata: [],
      screeningContext: [],
      includeExternalLookups: false,
    });
    expect(run.executionStatus).toBe("PARTIAL");
    expect(run.coverage.failedChecks).toBeGreaterThan(0);
    expect(run.coverage.completedChecks).toBeGreaterThan(0);
  });

  it("Schema validation accepts ETHICS_DECLARATION, SIMILARITY_REPORT, and TOOL_CHECK_RUN commands", () => {
    const uuid = "11111111-1111-4111-8111-111111111111";
    expect(
      integrityCommandSchema.safeParse({ kind: "TOOL_CHECK_RUN", clientKey: uuid, includeExternalLookups: true }).success,
    ).toBe(true);
    expect(
      integrityCommandSchema.safeParse({
        kind: "ETHICS_DECLARATION",
        clientKey: uuid,
        expectedVersion: 0,
        content: {
          status: "NOT_APPLICABLE",
          involvesHumanSubjects: false,
          involvesAnimals: false,
          involvesSensitiveData: false,
          committeeName: "",
          approvalReference: "",
          approvedAt: "",
          approvalScope: "",
          consentAndPrivacySummary: "",
          supportingReferences: [],
          notes: "",
        },
      }).success,
    ).toBe(true);
    expect(
      integrityCommandSchema.safeParse({
        kind: "SIMILARITY_REPORT",
        clientKey: uuid,
        expectedVersion: 0,
        content: {
          toolName: "Turnitin",
          similarityPercent: 12.5,
          checkedAt: "2026-12-07",
          snapshotVersionChecked: 5,
          provenance: "USER_DECLARED",
        },
      }).success,
    ).toBe(true);
  });
});
