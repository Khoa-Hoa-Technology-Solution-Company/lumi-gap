import { describe, expect, it, vi } from "vitest";
import {
  attachReviewSimilarityReportSchema,
  citationAuditToSourceDetails,
  extractDoisFromArtifactText,
  getAssignmentIntegrityToolsState,
  previousFeedbackContext,
  runReviewIntegrityToolsSchema,
} from "../review-integrity-tools.service.js";
import type { IntegrityCitationAudit } from "@trend/shared-types";
import { reviewService } from "../review.service.js";

describe("Review Integrity Tools Service — Functional & Security Checks", () => {
  it("passes only submitted points from the most recent earlier version to the comparison", async () => {
    const prior = vi.spyOn(reviewService, "getPreviousFeedback").mockResolvedValue({
      currentRevisionId: "v3",
      rounds: [
        { id: "old", revisionNumber: 1, overallComment: "Obsolete note" },
        { id: "recent", revisionNumber: 2, reviewerName: "Private name", weightedScore: 5,
          revisionItems: [{ description: "State sample size", responses: [{ responseText: "Private reply" }] }],
          keyConcerns: "State sample size", overallComment: "Explain the design",
          responses: [{ comment: "Cite source" }, { comment: "Not applicable", notApplicable: true }] },
      ],
    } as never);
    try {
      expect(await previousFeedbackContext("a", "mentor", { id: "v3", revisionNumber: 3 })).toEqual({
        reviewId: "recent", revisionNumber: 2, total: 3, points: ["State sample size", "Explain the design", "Cite source"],
      });
      expect(await previousFeedbackContext("a", "mentor", { id: "another", revisionNumber: 3 })).toBeUndefined();
    } finally {
      prior.mockRestore();
    }
  });

  it("extracts syntactically valid DOIs from PDF/Markdown text without fabricating entries", () => {
    const text = "See https://doi.org/10.1136/bmj.n71. Also 10.1000/xyz-123, and invalid 10.12/bad.";
    const dois = extractDoisFromArtifactText(text);
    expect(dois).toEqual(["10.1136/bmj.n71", "10.1000/xyz-123"]);
    expect(extractDoisFromArtifactText("No references here")).toEqual([]);
  });

  it("maps CitationAudit entries & findings into per-source ReviewCitationSourceDetail items", () => {
    const audit: IntegrityCitationAudit = {
      algorithm: "LATEX_CITATIONS_V1",
      files: ["main.tex", "refs.bib"],
      citedKeys: ["ok2024", "ret2021", "book2020", "missing2025"],
      entries: [
        {
          key: "ok2024",
          file: "refs.bib",
          title: "Verified Study",
          author: "Alice",
          year: "2024",
          doi: "10.1000/ok",
          identity: "CONFIRMED",
          metadata: "VERIFIED",
          evidence: {
            paperId: "p1",
            title: "Verified Study",
            year: 2024,
            doi: "10.1000/ok",
            provider: "crossref",
            observedAt: "2026-12-01T00:00:00Z",
            status: "UNKNOWN",
          },
        },
        {
          key: "ret2021",
          file: "refs.bib",
          title: "Retracted Study",
          year: "2021",
          doi: "10.1000/ret",
          identity: "CONFIRMED",
          metadata: "VERIFIED",
          evidence: {
            paperId: "p2",
            title: "Retracted Study",
            year: 2021,
            doi: "10.1000/ret",
            provider: "crossref",
            observedAt: "2026-12-01T00:00:00Z",
            status: "RETRACTED",
            statusNoticeDoi: "10.1000/ret-notice",
          },
        },
        {
          key: "book2020",
          file: "refs.bib",
          title: "Textbook Without DOI",
          year: "2020",
          identity: "UNAVAILABLE",
          metadata: "UNAVAILABLE",
        },
      ],
      findings: [{ code: "UNDEFINED_CITATION", key: "missing2025", file: "main.tex", message: "Missing key" }],
      metadataDigest: "a".repeat(64),
      claimSupport: "NOT_REVIEWED",
    };

    const details = citationAuditToSourceDetails(audit, "2026-12-07T00:00:00Z");
    expect(details.find(d => d.key === "ok2024")?.verificationStatus).toBe("VERIFIED");
    expect(details.find(d => d.key === "ret2021")?.verificationStatus).toBe("RETRACTED");
    expect(details.find(d => d.key === "ret2021")?.statusNoticeDoi).toBe("10.1000/ret-notice");
    expect(details.find(d => d.key === "book2020")?.verificationStatus).toBe("UNVERIFIED");
    expect(details.find(d => d.key === "book2020")?.reason).toContain("No DOI");
    expect(details.find(d => d.key === "missing2025")?.verificationStatus).toBe("MISSING_ENTRY");
  });

  it("enforces revision pinning for AI pre-review, restricts AI on EXCERPT scope, and never fakes 0% similarity", async () => {
    const mockPrisma = {
      researchEvidenceEvent: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(2),
      },
      manuscriptIntegrityRecord: { findMany: vi.fn().mockResolvedValue([]) },
      aiPreReview: {
        findMany: vi.fn().mockResolvedValue([
          // Stale v1 pre-review must NOT bleed onto rev-2!
          {
            id: "ai-v1",
            status: "COMPLETED",
            citationIssues: ["Old v1 issue"],
            unsupportedClaims: ["Old v1 claim"],
            rawStructuredOutput: { sourceRevisionId: "rev-1" },
            completedAt: new Date("2026-12-01T00:00:00Z"),
            createdAt: new Date("2026-12-01T00:00:00Z"),
          },
        ]),
      },
    };

    // Full scope on rev-2: ignores stale rev-1 AI pre-review, shows honest empty similarity
    const fullState = await getAssignmentIntegrityToolsState({
      prisma: mockPrisma as never,
      assignment: { id: "a1", reviewerId: "u1", mentorAccessId: "m1", status: "accepted" },
      request: { origin: "MENTOR_GUIDANCE" },
      submission: { id: "sub-1", projectId: "proj-1" },
      revision: { id: "rev-2", revisionNumber: 2, contentType: "PDF", manuscriptSnapshotId: null, attributionCheckId: null, reviewScope: null },
      project: { status: "ACTIVE" },
    });
    expect(fullState.aiJobStatus).toBe("NOT_RUN");
    expect(fullState.similarityReport).toBeNull();
    expect(fullState.tools.find(t => t.toolId === "similarity")?.summary).toContain("Chưa có báo cáo");

    // Excerpt (EXCERPT / FOCUSED) scope is recognized, and project aiDataPolicy="DISABLED" restricts AI
    const excerptDisabledState = await getAssignmentIntegrityToolsState({
      prisma: mockPrisma as never,
      assignment: { id: "a1", reviewerId: "u1", mentorAccessId: "m1", status: "accepted" },
      request: { origin: "MENTOR_GUIDANCE" },
      submission: { id: "sub-1", projectId: "proj-1" },
      revision: {
        id: "rev-2",
        revisionNumber: 2,
        contentType: "PDF",
        manuscriptSnapshotId: null,
        attributionCheckId: null,
        reviewScope: { mode: "EXCERPT", pages: [2, 3] },
      },
      project: { status: "ACTIVE", aiDataPolicy: "DISABLED" },
    });
    expect(excerptDisabledState.reviewScopeMode).toBe("EXCERPT");
    expect(excerptDisabledState.aiJobStatus).toBe("RESTRICTED");
    expect(excerptDisabledState.tools.find(t => t.toolId === "ai_assistant")?.canRun).toBe(false);
  });

  it("validates external similarity report schema strictly (rejects unsafe URLs and out-of-range %)", () => {
    expect(
      attachReviewSimilarityReportSchema.safeParse({
        provider: "Turnitin",
        checkedAt: "2026-12-07",
        similarityPercent: 14.5,
        reportUrl: "https://turnitin.com/report/123",
      }).success,
    ).toBe(true);

    expect(
      attachReviewSimilarityReportSchema.safeParse({
        provider: "Turnitin",
        checkedAt: "2026-12-07",
        similarityPercent: 150,
      }).success,
    ).toBe(false);

    expect(
      attachReviewSimilarityReportSchema.safeParse({
        provider: "Turnitin",
        checkedAt: "2026-12-07",
        reportUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(runReviewIntegrityToolsSchema.safeParse({ tools: ["references", "ai_assistant"], forceRerun: false }).success).toBe(true);
  });

  it("returns revision-pinned AI suggestions, analyzed page count, shared section titles, and per-reviewer dismissed IDs", async () => {
    const mockPrisma = {
      researchEvidenceEvent: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dec-2",
            actorId: "u1",
            resourceKind: "REVIEW_AI_SUGGESTION_DECISION",
            createdAt: new Date("2026-12-07T08:05:00Z"),
            metadata: { assignmentId: "a1", revisionId: "rev-2", suggestionId: "sug-1", action: "DISMISS" },
          },
          {
            id: "dec-other",
            actorId: "u-other",
            resourceKind: "REVIEW_AI_SUGGESTION_DECISION",
            createdAt: new Date("2026-12-07T08:06:00Z"),
            metadata: { assignmentId: "a1", revisionId: "rev-2", suggestionId: "sug-2", action: "DISMISS" },
          },
          {
            id: "ai-ev-1",
            actorId: "u1",
            resourceKind: "REVIEW_AI_INTEGRITY_ANALYSIS",
            createdAt: new Date("2026-12-07T08:00:00Z"),
            metadata: {
              status: "COMPLETED",
              analyzedPages: 1,
              summary: "Đã phân tích 1 trang · 2 phát hiện cần giảng viên xem xét.",
              findings: [{ id: "f1" }, { id: "f2" }],
              suggestions: [
                {
                  id: "sug-1",
                  criterionKey: "data",
                  category: "REAL_CONCERN",
                  title: "Mâu thuẫn cỡ mẫu",
                  rationale: "Nêu 500 nhưng ghi 50 phản hồi",
                  suggestedStatus: "CONCERN",
                  suggestedExplanation: "Cần làm rõ cỡ mẫu khảo sát ở trang 1.",
                  createdAt: "2026-12-07T08:00:00Z",
                },
                {
                  id: "sug-2",
                  criterionKey: "sources",
                  category: "INSUFFICIENT_EVIDENCE",
                  title: "Thiếu nguồn cho số liệu thị trường",
                  rationale: "Con số chưa gắn trích dẫn",
                  suggestedStatus: "INSUFFICIENT_EVIDENCE",
                  suggestedExplanation: "Cần bổ sung nguồn trích dẫn cho số liệu ở trang 1.",
                  createdAt: "2026-12-07T08:00:00Z",
                },
              ],
            },
          },
        ]),
        count: vi.fn().mockResolvedValue(0),
      },
      manuscriptIntegrityRecord: { findMany: vi.fn().mockResolvedValue([]) },
      aiPreReview: { findMany: vi.fn().mockResolvedValue([]) },
    };

    const state = await getAssignmentIntegrityToolsState({
      prisma: mockPrisma as never,
      assignment: { id: "a1", reviewerId: "u1", mentorAccessId: "m1", status: "accepted" },
      request: { origin: "MENTOR_GUIDANCE" },
      submission: { id: "sub-1", projectId: "proj-1" },
      revision: {
        id: "rev-2",
        revisionNumber: 2,
        contentType: "PDF",
        manuscriptSnapshotId: null,
        attributionCheckId: null,
        reviewScope: { mode: "EXCERPT", sections: [{ title: "Conclusion and Future Work", filePath: "conclusion.tex" }] },
      },
      project: { status: "ACTIVE" },
      integrityEvidence: {
        data: { access: "AVAILABLE", facts: [], findings: [{ id: "f1" } as never] },
        ethics: { access: "EMPTY", facts: [] },
      },
    });

    expect(state.reviewScopeMode).toBe("EXCERPT");
    expect(state.sharedSectionTitles).toEqual(["Conclusion and Future Work"]);
    expect(state.analyzedPageCount).toBe(1);
    expect(state.actualFindingCount).toBe(2);
    expect(state.missingEvidenceCount).toBe(1);
    expect(state.aiSuggestions).toHaveLength(2);
    // Only reviewer u1's dismissal counts; u-other's dismissal is ignored
    expect(state.dismissedSuggestionIds).toEqual(["sug-1"]);
  });

  it("marks cached results STALE on checksum/scope mismatch and never projects a full-manuscript similarity report onto an EXCERPT", async () => {
    const mockPrisma = {
      researchEvidenceEvent: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "ai-old-hash",
            actorId: "u1",
            resourceKind: "REVIEW_AI_INTEGRITY_ANALYSIS",
            createdAt: new Date("2026-12-07T08:00:00Z"),
            metadata: {
              status: "COMPLETED",
              artifactChecksum: "old-checksum-abc",
              reviewScopeMode: "EXCERPT",
              findings: [{ id: "stale-f" }],
              suggestions: [{ id: "stale-s" }],
            },
          },
        ]),
        count: vi.fn().mockResolvedValue(0),
      },
      manuscriptIntegrityRecord: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "snap-sim-full",
            kind: "SIMILARITY_REPORT",
            version: 1,
            createdAt: new Date("2026-12-07T07:00:00Z"),
            content: {
              toolName: "Turnitin",
              similarityPercent: 22,
              checkedAt: "2026-12-07",
              provenance: "USER_DECLARED",
              snapshotVersionChecked: 18,
            },
          },
        ]),
      },
      aiPreReview: { findMany: vi.fn().mockResolvedValue([]) },
    };

    const state = await getAssignmentIntegrityToolsState({
      prisma: mockPrisma as never,
      assignment: { id: "a1", reviewerId: "u1", mentorAccessId: "m1", status: "accepted" },
      request: { origin: "MENTOR_GUIDANCE" },
      submission: { id: "sub-1", projectId: "proj-1" },
      revision: {
        id: "rev-2",
        revisionNumber: 2,
        contentType: "PDF",
        checksumSha256: "new-checksum-xyz",
        manuscriptSnapshotId: "snap-1",
        attributionCheckId: null,
        reviewScope: { mode: "EXCERPT", pages: [1] },
      },
      project: { status: "ACTIVE" },
    });

    // Checksum mismatch -> AI result is STALE (stale findings/suggestions NOT surfaced!)
    expect(state.aiJobStatus).toBe("STALE");
    expect(state.aiSuggestions).toEqual([]);
    // Full-manuscript Turnitin 22% MUST NOT be shown as excerpt similarity!
    expect(state.similarityReport).toBeNull();
  });
});
