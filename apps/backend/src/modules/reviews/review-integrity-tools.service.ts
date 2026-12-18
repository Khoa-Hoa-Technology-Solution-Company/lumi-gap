import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  IntegrityCitationAudit,
  IntegrityExecutionStatus,
  IntegritySimilarityReportInput,
  IntegrityToolFinding,
  ManuscriptManifest,
  ReviewCitationSourceDetail,
  ReviewExternalSimilarityReport,
  ReviewIntegrityAiSuggestion,
  ReviewIntegrityEvidenceMap,
  ReviewIntegrityToolId,
  ReviewIntegrityToolSummary,
  ReviewIntegrityWorkspaceState,
  UserRole,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { withProjectAi } from "../user-ai/user-ai.runtime.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { assertMentorReviewAccess } from "./mentor-review-access.js";
import { mentorReviewScopeView, reviewDocumentView } from "../submissions/mentor-review-artifact.js";
import { analyzeSnapshotCitations, integrityDigest, type CitationMetadata } from "../workspaces/integrity-citations.js";
import { isValidDoiSyntax, lookupExternalDois } from "../workspaces/integrity-doi-lookup.js";
import { normalizeProjectDoi } from "../projects/project-paper-identity.js";
import { jsonSnapshot } from "../projects/workspace-access.js";
import { extractPdfPagesLocal, readStoredPdf } from "../knowledge/knowledge.source.js";
import { runPdfReferenceChecker, type ExtractedDocumentPage } from "./pdf-reference-checker.js";
import { presentComparison, runAiIntegrityAnalysis, type FeedbackContext } from "./review-ai-integrity.js";
import { buildScopedIntegrityEvidence, reviewService } from "./review.service.js";

/** Only the reviewer's submitted remarks on the latest readable earlier version.
 * No student replies, draft text, rubric scores, identities or old PDF are sent. */
export async function previousFeedbackContext(assignmentId: string, actorId: string, revision: { id: string; revisionNumber: number }): Promise<FeedbackContext | undefined> {
  const history = await reviewService.getPreviousFeedback(assignmentId, actorId);
  if (history.currentRevisionId !== revision.id) return;
  const previous = history.rounds
    .filter(round => round.revisionNumber && round.revisionNumber < revision.revisionNumber)
    .sort((a, b) => b.revisionNumber! - a.revisionNumber! || (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""))[0];
  if (!previous?.revisionNumber) return;
  const points = [...new Set([
    ...previous.revisionItems.map(item => item.description),
    previous.keyConcerns, previous.overallComment,
    ...previous.responses.filter(response => !response.notApplicable).map(response => response.comment),
  ].flatMap(text => text?.trim() ? [text.trim().slice(0, 500)] : []))];
  if (!points.length) return;
  return { reviewId: previous.id, revisionNumber: previous.revisionNumber, points: points.slice(0, 8), total: points.length };
}

export const runReviewIntegrityToolsSchema = z.object({
  tools: z.array(z.enum(["references", "ai_assistant"])).min(1).max(2).optional(),
  forceRerun: z.boolean().optional().default(false),
}).strict();

export const recordIntegritySuggestionDecisionSchema = z.object({
  suggestionId: z.string().trim().min(4).max(80),
  action: z.enum(["DISMISS", "RESTORE"]),
}).strict();

export const attachReviewSimilarityReportSchema = z.object({
  provider: z.enum(["Turnitin", "iThenticate", "Other"]),
  customProviderName: z.string().trim().max(120).optional(),
  reportId: z.string().trim().max(200).optional(),
  checkedAt: z.string().trim().min(4).max(40),
  similarityPercent: z.number().min(0).max(100).nullable().optional(),
  reportUrl: z
    .string()
    .trim()
    .url()
    .max(1000)
    .refine(value => {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
    }, "Only public HTTP(S) report URLs without credentials are allowed")
    .optional()
    .or(z.literal("")),
  attachmentReference: z.string().trim().max(400).optional(),
  scope: z.string().trim().max(400).optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict();

function idWhere(value: string): { id?: string; legacyMongoId?: string } {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid database identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}

/** Extract unique syntactically valid DOIs from plain text / PDF extracted text (never fabricates DOIs). */
export function extractDoisFromArtifactText(text: string | null | undefined, maxCount = 25): string[] {
  if (!text) return [];
  const matches = text.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g) ?? [];
  const cleaned = matches
    .map(raw => raw.replace(/[.,;)\]]+$/, ""))
    .map(normalizeProjectDoi)
    .filter(isValidDoiSyntax);
  return [...new Set(cleaned)].slice(0, maxCount);
}

/** Map a CitationAudit into per-source ReviewCitationSourceDetail items for mentor drill-down. */
export function citationAuditToSourceDetails(
  audit: IntegrityCitationAudit,
  checkedAt: string,
): ReviewCitationSourceDetail[] {
  const details: ReviewCitationSourceDetail[] = [];

  for (const entry of audit.entries) {
    let verificationStatus: ReviewCitationSourceDetail["verificationStatus"] = "UNVERIFIED";
    let reason: string | undefined;

    if (entry.evidence?.status === "RETRACTED") {
      verificationStatus = "RETRACTED";
      reason = "Retraction notice reported by metadata provider; verify citation context and purpose.";
    } else if (entry.evidence?.status === "CORRECTED") {
      verificationStatus = "CORRECTED";
      reason = "Published correction/erratum notice found; verify cited figures or claims.";
    } else if (entry.metadata === "VERIFIED") {
      verificationStatus = "VERIFIED";
    } else if (entry.metadata === "NEEDS_REVIEW") {
      verificationStatus = "MISMATCH";
      reason = "Bibliography metadata differs from provider metadata; compare title, authors, and year.";
    } else if (!entry.doi) {
      verificationStatus = "UNVERIFIED";
      reason = "No DOI recorded (valid for books, theses, or reports); manual verification supported.";
    } else {
      verificationStatus = "UNVERIFIED";
      reason = "DOI metadata not yet matched in project corpus or external providers.";
    }

    details.push({
      key: entry.key,
      title: entry.title || entry.evidence?.title,
      authors: entry.author || entry.evidence?.authors?.join(", "),
      year: entry.year || (entry.evidence?.year ? String(entry.evidence.year) : undefined),
      doi: entry.doi || entry.evidence?.doi,
      provider: entry.evidence?.provider,
      verificationStatus,
      ...(reason ? { reason } : {}),
      locator: entry.file ? `${entry.file} (${entry.key})` : entry.key,
      ...(entry.evidence?.statusNoticeDoi ? { statusNoticeDoi: entry.evidence.statusNoticeDoi } : {}),
      checkedAt: entry.evidence?.observedAt ?? checkedAt,
    });
  }

  for (const f of audit.findings) {
    if (f.code === "UNDEFINED_CITATION") {
      details.push({
        key: f.key ?? "unknown",
        verificationStatus: "MISSING_ENTRY",
        reason: f.message,
        ...(f.file ? { locator: f.key ? `${f.file} (${f.key})` : f.file } : f.key ? { locator: f.key } : {}),
        checkedAt,
      });
    }
  }

  return details.slice(0, 80);
}

/**
 * Extract real pages strictly from the authorized revision artifact (PDF in storageUri or contentSnapshot).
 * Never reads unshared full manuscript content when the revision is an excerpt PDF.
 */
async function extractAuthorizedRevisionPages(revision: {
  storageUri: string | null;
  contentType: string;
  contentSnapshot: string | null;
}): Promise<{
  pages: ExtractedDocumentPage[];
  pageCount: number;
  isLikelyScanned: boolean;
  extractionError?: string;
}> {
  if (revision.storageUri) {
    try {
      const buf = await readStoredPdf(revision.storageUri);
      const extracted = await extractPdfPagesLocal(buf);
      return {
        pages: extracted.pages,
        pageCount: extracted.pageCount,
        isLikelyScanned: extracted.isLikelyScanned,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not read or extract PDF file";
      // Fallback to contentSnapshot ONLY if text snapshot exists on the exact same revision
      if (revision.contentSnapshot?.trim()) {
        return {
          pages: [{ pageNumber: 1, text: revision.contentSnapshot }],
          pageCount: 1,
          isLikelyScanned: false,
        };
      }
      return {
        pages: [],
        pageCount: 0,
        isLikelyScanned: false,
        extractionError: msg,
      };
    }
  }

  if (revision.contentSnapshot?.trim()) {
    return {
      pages: [{ pageNumber: 1, text: revision.contentSnapshot }],
      pageCount: 1,
      isLikelyScanned: false,
    };
  }

  return {
    pages: [],
    pageCount: 0,
    isLikelyScanned: false,
    extractionError: "Phiên bản bài nộp này không có tệp PDF hoặc văn bản lưu trữ để trích xuất.",
  };
}

async function resolveAuthorizedAssignment(assignmentInput: string, actorInput: string) {
  const prisma = getPrisma();
  const actor = await prisma.user.findFirst({
    where: idWhere(actorInput),
    select: { id: true, fullName: true, isActive: true },
  });
  if (!actor || !actor.isActive) throw AppError.unauthorized();

  const assignment = await prisma.reviewerAssignment.findFirst({
    where: idWhere(assignmentInput),
    select: {
      id: true,
      submissionId: true,
      reviewerId: true,
      reviewRequestId: true,
      mentorAccessId: true,
      artifactRevisionId: true,
      status: true,
      conflictChecks: true,
    },
  });
  if (!assignment || assignment.reviewerId !== actor.id) {
    throw AppError.forbidden("You are not authorized to access integrity tools for this review assignment.");
  }

  const [submission, request] = await Promise.all([
    prisma.submission.findUnique({
      where: { id: assignment.submissionId },
      select: {
        id: true,
        projectId: true,
        title: true,
        submissionType: true,
        methodology: true,
        sourceReportId: true,
      },
    }),
    assignment.reviewRequestId
      ? prisma.reviewRequest.findUnique({
          where: { id: assignment.reviewRequestId },
          select: { id: true, origin: true, status: true, artifactRevisionId: true },
        })
      : Promise.resolve(null),
  ]);
  if (!submission) throw AppError.notFound("Submission not found");
  if (!["accepted", "completed"].includes(assignment.status) ||
      (assignment.reviewRequestId && (!request || !["ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"].includes(request.status) ||
        request.artifactRevisionId !== assignment.artifactRevisionId))) {
    throw AppError.forbidden("This review assignment is not available.");
  }

  if (request?.origin === "MENTOR_GUIDANCE" || assignment.mentorAccessId) {
    await assertMentorReviewAccess(prisma, submission.projectId, actor.id, submission.id, assignment.id);
  }

  const revisionId = request?.artifactRevisionId ?? assignment.artifactRevisionId;
  if (!revisionId) throw AppError.conflict("No manuscript revision is pinned to this review assignment.");

  const [revision, project, authorCount] = await Promise.all([
    prisma.submissionRevision.findFirst({
      where: { id: revisionId, submissionId: submission.id },
      select: {
        id: true,
        revisionNumber: true,
        contentType: true,
        storageUri: true,
        contentSnapshot: true,
        checksumSha256: true,
        manuscriptSnapshotId: true,
        attributionCheckId: true,
        integrityReportId: true,
        reviewScope: true,
      },
    }),
    prisma.project.findUnique({
      where: { id: submission.projectId },
      select: {
        id: true,
        status: true,
        deletedAt: true,
        externalLookupPolicy: true,
        aiDataPolicy: true,
      },
    }),
    prisma.submissionAuthor.count({ where: { submissionId: submission.id } }),
  ]);

  if (!revision || !project || project.deletedAt) {
    throw AppError.notFound("Assigned revision or project is unavailable.");
  }

  const scopeView = mentorReviewScopeView(revision.reviewScope);
  const reviewScopeMode: "FULL" | "EXCERPT" =
    scopeView.mode === "EXCERPT" || scopeView.mode === "FOCUSED" ? "EXCERPT" : "FULL";
  const sharedSectionTitles = (scopeView.sections ?? []).map(s => s.title).filter(Boolean);

  return {
    prisma,
    actor,
    assignment,
    submission,
    request,
    revision,
    project,
    authorCount,
    reviewScopeMode,
    sharedSectionTitles,
  };
}

export async function getAssignmentIntegrityToolsState(params: {
  prisma: ReturnType<typeof getPrisma>;
  assignment: { id: string; reviewerId: string; mentorAccessId: string | null; status: string };
  request: { origin: string | null } | null;
  submission: { id: string; projectId: string };
  revision: {
    id: string;
    revisionNumber: number;
    contentType: string;
    checksumSha256?: string | null;
    manuscriptSnapshotId: string | null;
    attributionCheckId: string | null;
    reviewScope?: unknown;
  };
  project: { status: string; externalLookupPolicy?: string | null; aiDataPolicy?: string | null };
  integrityEvidence?: ReviewIntegrityEvidenceMap;
}): Promise<ReviewIntegrityWorkspaceState> {
  const { prisma, assignment, request, submission, revision, project } = params;
  const scopeView = mentorReviewScopeView(revision.reviewScope);
  const reviewScopeMode: "FULL" | "EXCERPT" =
    scopeView.mode === "EXCERPT" || scopeView.mode === "FOCUSED" ? "EXCERPT" : "FULL";
  const sharedSectionTitles = (scopeView.sections ?? []).map(s => s.title).filter(Boolean);
  const isReadOnlyProject = ["ARCHIVED", "COMPLETED"].includes(project.status);
  const canRunChecks = !isReadOnlyProject && assignment.status === "accepted";
  const canAttachSimilarity = canRunChecks;

  const [reviewEvents, snapshotRecords, aiPreReviews, outputCount] = await Promise.all([
    typeof prisma.researchEvidenceEvent?.findMany === "function"
      ? prisma.researchEvidenceEvent.findMany({
          where: {
            projectId: submission.projectId,
            resourceId: revision.id,
            resourceKind: {
              in: [
                "REVIEW_SIMILARITY_REPORT",
                "REVIEW_CITATION_CHECK",
                "REVIEW_AI_INTEGRITY_ANALYSIS",
                "REVIEW_AI_SUGGESTION_DECISION",
              ],
            },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, actorId: true, resourceKind: true, createdAt: true, metadata: true },
        })
      : Promise.resolve([]),
    revision.manuscriptSnapshotId && typeof prisma.manuscriptIntegrityRecord?.findMany === "function"
      ? prisma.manuscriptIntegrityRecord.findMany({
          where: {
            projectId: submission.projectId,
            snapshotId: revision.manuscriptSnapshotId,
            kind: {
              in: ["CITATION_AUDIT", "SIMILARITY_REPORT", "AI_DECLARATION", "ETHICS_DECLARATION", "RIGHTS_DECLARATION"],
            },
          },
          orderBy: [{ kind: "asc" }, { version: "desc" }],
          select: { id: true, kind: true, version: true, content: true, createdAt: true },
        })
      : Promise.resolve([]),
    typeof prisma.aiPreReview?.findMany === "function"
      ? prisma.aiPreReview.findMany({
          where: { submissionId: submission.id },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            status: true,
            citationIssues: true,
            unsupportedClaims: true,
            rawStructuredOutput: true,
            completedAt: true,
            createdAt: true,
            errorMessage: true,
          },
        })
      : Promise.resolve([]),
    typeof prisma.researchEvidenceEvent?.count === "function"
      ? prisma.researchEvidenceEvent.count({
          where: { projectId: submission.projectId, resourceKind: "RESEARCH_OUTPUT" },
        })
      : Promise.resolve(0),
  ]);

  const latestSnapByKind = new Map<string, (typeof snapshotRecords)[number]>();
  for (const r of snapshotRecords) {
    if (!latestSnapByKind.has(r.kind)) latestSnapByKind.set(r.kind, r);
  }

  const isEventCompatible = (meta: unknown): boolean => {
    if (!meta || typeof meta !== "object") return true;
    const m = meta as Record<string, unknown>;
    if (revision.checksumSha256 && typeof m.artifactChecksum === "string" && m.artifactChecksum !== revision.checksumSha256) {
      return false;
    }
    if (typeof m.reviewScopeMode === "string" && m.reviewScopeMode !== reviewScopeMode) {
      return false;
    }
    return true;
  };

  // 1. Similarity Report (never project a full-manuscript snapshot report % onto an EXCERPT)
  const mentorSimEvent = reviewEvents.find(
    e => e.resourceKind === "REVIEW_SIMILARITY_REPORT" && isEventCompatible(e.metadata),
  );
  const snapSimRecord = reviewScopeMode === "FULL" ? latestSnapByKind.get("SIMILARITY_REPORT") : undefined;
  let similarityReport: ReviewExternalSimilarityReport | null = null;
  if (mentorSimEvent?.metadata && typeof mentorSimEvent.metadata === "object") {
    const m = mentorSimEvent.metadata as Record<string, unknown>;
    similarityReport = {
      id: mentorSimEvent.id,
      provider: (m.provider as ReviewExternalSimilarityReport["provider"]) ?? "Turnitin",
      customProviderName: typeof m.customProviderName === "string" ? m.customProviderName : undefined,
      reportId: typeof m.reportId === "string" ? m.reportId : undefined,
      checkedAt: typeof m.checkedAt === "string" ? m.checkedAt : mentorSimEvent.createdAt.toISOString().slice(0, 10),
      similarityPercent: typeof m.similarityPercent === "number" ? m.similarityPercent : null,
      reportUrl: typeof m.reportUrl === "string" ? m.reportUrl : undefined,
      attachmentReference: typeof m.attachmentReference === "string" ? m.attachmentReference : undefined,
      scope: typeof m.scope === "string" ? m.scope : undefined,
      notes: typeof m.notes === "string" ? m.notes : undefined,
      provenance: (m.provenance as ReviewExternalSimilarityReport["provenance"]) ?? "MENTOR_UPLOADED",
      uploadedByName: typeof m.uploadedByName === "string" ? m.uploadedByName : undefined,
      revisionId: revision.id,
      matchesRevision: true,
      recordedAt: mentorSimEvent.createdAt.toISOString(),
    };
  } else if (snapSimRecord?.content && typeof snapSimRecord.content === "object") {
    const c = snapSimRecord.content as unknown as IntegritySimilarityReportInput;
    similarityReport = {
      id: snapSimRecord.id,
      provider: c.toolName,
      customProviderName: c.customToolName,
      reportId: c.reportId,
      checkedAt: c.checkedAt,
      similarityPercent: c.similarityPercent,
      reportUrl: c.reportUrl,
      attachmentReference: c.attachmentReference,
      scope: c.exclusionSettings,
      notes: c.notes,
      provenance: c.provenance === "HUMAN_VERIFIED" ? "MENTOR_UPLOADED" : c.provenance,
      revisionId: revision.id,
      matchesRevision: true,
      recordedAt: snapSimRecord.createdAt.toISOString(),
    };
  }

  // 2. Citation & Reference Checker
  const mentorCitationEvent = reviewEvents.find(e => e.resourceKind === "REVIEW_CITATION_CHECK");
  const snapCitationRecord = latestSnapByKind.get("CITATION_AUDIT");
  let citationSources: ReviewCitationSourceDetail[] = [];
  let refStatus: IntegrityExecutionStatus = "NOT_RUN";
  let refSummary = "Chưa kiểm tra tài liệu tham khảo cho phiên bản này";
  let refUpdatedAt: string | undefined;

  if (mentorCitationEvent?.metadata && typeof mentorCitationEvent.metadata === "object") {
    const m = mentorCitationEvent.metadata as Record<string, unknown>;
    const compatible = isEventCompatible(m);
    citationSources = compatible && Array.isArray(m.sources) ? (m.sources as ReviewCitationSourceDetail[]) : [];
    refStatus = compatible ? ((m.status as IntegrityExecutionStatus) ?? "COMPLETED") : "STALE";
    refSummary = !compatible
      ? "Kết quả đối chiếu thuộc phạm vi hoặc tệp cũ — cần rà soát lại phiên bản này."
      : typeof m.summary === "string"
        ? m.summary
        : `${citationSources.length} nguồn đã đối chiếu`;
    refUpdatedAt = mentorCitationEvent.createdAt.toISOString();
  } else if (snapCitationRecord?.content && typeof snapCitationRecord.content === "object") {
    const audit = snapCitationRecord.content as unknown as IntegrityCitationAudit;
    citationSources = citationAuditToSourceDetails(audit, snapCitationRecord.createdAt.toISOString());
    const verified = citationSources.filter(s => s.verificationStatus === "VERIFIED").length;
    const attention = citationSources.filter(s => ["MISMATCH", "RETRACTED", "MISSING_ENTRY"].includes(s.verificationStatus)).length;
    refStatus = "COMPLETED";
    refSummary =
      attention > 0
        ? `${verified}/${citationSources.length} đã đối chiếu · ${attention} cần xem xét`
        : `${verified}/${citationSources.length} tài liệu đã đối chiếu metadata`;
    refUpdatedAt = snapCitationRecord.createdAt.toISOString();
  }

  const refAttentionCount = citationSources.filter(s =>
    ["MISMATCH", "RETRACTED", "MISSING_ENTRY", "UNVERIFIED"].includes(s.verificationStatus),
  ).length;

  // 3. AI Integrity Assistant (prefer revision-pinned REVIEW_AI_INTEGRITY_ANALYSIS, fallback to revision-pinned AiPreReview)
  const mentorAiEvent = reviewEvents.find(e => {
    if (e.resourceKind !== "REVIEW_AI_INTEGRITY_ANALYSIS" || e.actorId !== assignment.reviewerId) return false;
    const meta = e.metadata as Record<string, unknown> | null;
    return !meta?.assignmentId || meta.assignmentId === assignment.id;
  });
  const pinnedAi = aiPreReviews.find(pr => {
    const raw = pr.rawStructuredOutput as Record<string, unknown> | null;
    return raw?.sourceRevisionId === revision.id;
  });

  let aiJobStatus: IntegrityExecutionStatus = "NOT_RUN";
  let aiSummary = "Chưa chạy AI hỗ trợ rà soát trên phiên bản này";
  let aiFindingCount = 0;
  let aiUpdatedAt: string | undefined;
  let aiUnavailableReason: string | undefined;
  let aiSuggestions: ReviewIntegrityAiSuggestion[] = [];
  let aiAnalyzedPages: number | null = null;
  let aiLimitations: string[] = [];
  let feedbackComparison: ReviewIntegrityWorkspaceState["feedbackComparison"];

  if (project.aiDataPolicy === "DISABLED") {
    aiJobStatus = "RESTRICTED";
    aiSummary = "Dự án đã tắt tính năng xử lý AI theo chính sách dữ liệu";
    aiUnavailableReason = "Project AI data policy disables AI analysis.";
  } else if (mentorAiEvent?.metadata && typeof mentorAiEvent.metadata === "object") {
    const m = mentorAiEvent.metadata as Record<string, unknown>;
    const compatible = isEventCompatible(m);
    aiJobStatus = compatible ? ((m.status as IntegrityExecutionStatus) ?? "COMPLETED") : "STALE";
    const findings = compatible && Array.isArray(m.findings) ? (m.findings as IntegrityToolFinding[]) : [];
    aiSuggestions = compatible && Array.isArray(m.suggestions) ? (m.suggestions as ReviewIntegrityAiSuggestion[]) : [];
    if (compatible && aiJobStatus === "COMPLETED") {
      if (Array.isArray(m.limitations)) aiLimitations = m.limitations.filter((s): s is string => typeof s === "string" && !!s.trim()).slice(0, 5);
      if (m.comparison && m.assignmentId === assignment.id && request?.origin === "MENTOR_GUIDANCE" && reviewScopeMode === "FULL") {
        const feedback = await previousFeedbackContext(assignment.id, assignment.reviewerId, revision);
        if (feedback) feedbackComparison = presentComparison(feedback, m.comparison);
      }
    }
    aiFindingCount = findings.length;
    if (compatible && typeof m.analyzedPages === "number" && Number.isFinite(m.analyzedPages) && m.analyzedPages > 0) {
      aiAnalyzedPages = m.analyzedPages;
    }
    aiSummary = !compatible
      ? "Kết quả AI thuộc phạm vi hoặc tệp cũ — cần rà soát lại phiên bản này."
      : typeof m.summary === "string"
        ? m.summary
        : aiJobStatus === "FAILED"
          ? "AI chưa thể hoàn thành rà soát — có thể thử lại."
          : aiFindingCount > 0
            ? `Đã phân tích${aiAnalyzedPages ? ` ${aiAnalyzedPages} trang` : ""} · ${aiFindingCount} vấn đề cần xem xét.`
            : "AI chưa phát hiện vấn đề cụ thể trong phần đã phân tích.";
    aiUpdatedAt = mentorAiEvent.createdAt.toISOString();
    if (aiJobStatus === "COMPLETED" && aiSuggestions.length) {
      const concerns = aiSuggestions.filter(s => s.category === "REAL_CONCERN").length;
      aiSummary = `${concerns} vấn đề có minh chứng · ${aiSuggestions.length - concerns} mục cần bổ sung thông tin.`;
    }
  } else if (pinnedAi) {
    aiUpdatedAt = pinnedAi.completedAt?.toISOString() ?? pinnedAi.createdAt.toISOString();
    if (pinnedAi.status === "QUEUED") {
      aiJobStatus = "QUEUED";
      aiSummary = "Đang chờ xử lý AI…";
    } else if (pinnedAi.status === "PROCESSING") {
      aiJobStatus = "RUNNING";
      aiSummary = "Đang phân tích bản thảo bằng AI…";
    } else if (pinnedAi.status === "FAILED") {
      aiJobStatus = "FAILED";
      aiSummary = pinnedAi.errorMessage ? `Thất bại: ${pinnedAi.errorMessage.slice(0, 100)}` : "Phân tích AI thất bại — có thể thử lại";
    } else if (pinnedAi.status === "COMPLETED") {
      aiJobStatus = "COMPLETED";
      const claims = Array.isArray(pinnedAi.unsupportedClaims) ? pinnedAi.unsupportedClaims.length : 0;
      const cites = Array.isArray(pinnedAi.citationIssues) ? pinnedAi.citationIssues.length : 0;
      aiFindingCount = claims + cites;
      aiSummary =
        aiFindingCount > 0
          ? `${aiFindingCount} phát hiện tham khảo cần xem xét`
          : "AI đã hoàn thành rà soát. Không phát hiện vấn đề cụ thể trong phạm vi phân tích.";
    }
  }

  // 4. Research Evidence — aligned 100% with scoped integrityEvidence so there is ZERO contradiction!
  const snapshotRecordCount =
    (revision.attributionCheckId ? 1 : 0) +
    (latestSnapByKind.has("AI_DECLARATION") ? 1 : 0) +
    (latestSnapByKind.has("ETHICS_DECLARATION") ? 1 : 0) +
    (latestSnapByKind.has("RIGHTS_DECLARATION") ? 1 : 0);

  const availableCriteriaCount = params.integrityEvidence
    ? Object.values(params.integrityEvidence).filter(p => p?.access === "AVAILABLE").length
    : 0;
  const restrictedCriteriaCount = params.integrityEvidence
    ? Object.values(params.integrityEvidence).filter(p => p?.access === "RESTRICTED").length
    : 0;

  let researchEvidenceStatus: IntegrityExecutionStatus = "COMPLETED";
  let researchEvidenceSummary: string;
  if (snapshotRecordCount > 0 || outputCount > 0) {
    researchEvidenceSummary = `Có hồ sơ tác giả và khai báo được chia sẻ (${availableCriteriaCount}/8 tiêu chí có thông tin hỗ trợ).`;
  } else if (availableCriteriaCount > 0) {
    researchEvidenceSummary =
      `${availableCriteriaCount}/8 tiêu chí có thông tin hỗ trợ từ bản nộp.` +
      (restrictedCriteriaCount > 0 ? ` ${restrictedCriteriaCount} mục nằm ngoài phạm vi chia sẻ.` : "");
  } else if (restrictedCriteriaCount > 0) {
    researchEvidenceStatus = "RESTRICTED";
    researchEvidenceSummary = `${restrictedCriteriaCount} mục nằm ngoài phạm vi chia sẻ.`;
  } else {
    researchEvidenceStatus = "NOT_RUN";
    researchEvidenceSummary = "Chưa có hồ sơ minh chứng bổ sung cho phiên bản này.";
  }

  const simProvenanceLabel = (p: ReviewExternalSimilarityReport["provenance"]) =>
    p === "PROVIDER_VERIFIED"
      ? "xác thực từ nhà cung cấp"
      : p === "MENTOR_UPLOADED"
        ? "do giảng viên cung cấp"
        : "do nhóm nghiên cứu cung cấp";

  const tools: ReviewIntegrityToolSummary[] = [
    {
      toolId: "similarity",
      status: similarityReport ? "COMPLETED" : "NOT_RUN",
      summary: similarityReport
        ? `${similarityReport.similarityPercent != null ? `Tương đồng ${similarityReport.similarityPercent}% — ` : ""}Báo cáo ${similarityReport.provider} (${simProvenanceLabel(similarityReport.provenance)})`
        : "Chưa có báo cáo được cung cấp.",
      findingCount: similarityReport && !similarityReport.matchesRevision ? 1 : 0,
      updatedAt: similarityReport?.recordedAt,
      canRun: canAttachSimilarity,
    },
    {
      toolId: "references",
      status: refStatus,
      summary: refSummary,
      findingCount: refAttentionCount,
      updatedAt: refUpdatedAt,
      canRun: canRunChecks,
      ...(project.externalLookupPolicy === "LOCAL_CORPUS_ONLY"
        ? { unavailableReason: "Dự án đang bật chế độ chỉ đối chiếu nội bộ (LOCAL_CORPUS_ONLY)." }
        : {}),
    },
    {
      toolId: "ai_assistant",
      status: aiJobStatus,
      summary: aiSummary,
      findingCount: aiFindingCount,
      updatedAt: aiUpdatedAt,
      canRun: canRunChecks && project.aiDataPolicy !== "DISABLED" && !["QUEUED", "RUNNING"].includes(aiJobStatus),
      ...(aiUnavailableReason ? { unavailableReason: aiUnavailableReason } : {}),
    },
    {
      toolId: "research_evidence",
      status: researchEvidenceStatus,
      summary: researchEvidenceSummary,
      findingCount: 0,
      canRun: false,
    },
  ];

  // Compute per-reviewer dismissed AI suggestion IDs (latest decision wins; never touches HumanReview.integrityChecks)
  const decisionBySuggestionId = new Map<string, "DISMISS" | "RESTORE">();
  for (const ev of reviewEvents) {
    if (ev.resourceKind !== "REVIEW_AI_SUGGESTION_DECISION") continue;
    if (ev.actorId && ev.actorId !== assignment.reviewerId) continue;
    const m = (ev.metadata ?? {}) as Record<string, unknown>;
    if (typeof m.assignmentId === "string" && m.assignmentId !== assignment.id) continue;
    if (typeof m.suggestionId !== "string") continue;
    if (decisionBySuggestionId.has(m.suggestionId)) continue; // ordered desc, so first seen is latest
    if (m.action === "DISMISS" || m.action === "RESTORE") {
      decisionBySuggestionId.set(m.suggestionId, m.action);
    }
  }
  const dismissedSuggestionIds = [...decisionBySuggestionId.entries()]
    .filter(([, action]) => action === "DISMISS")
    .map(([id]) => id);

  const citationAnalyzedPages =
    mentorCitationEvent?.metadata &&
    typeof mentorCitationEvent.metadata === "object" &&
    typeof (mentorCitationEvent.metadata as Record<string, unknown>).pageCount === "number" &&
    ((mentorCitationEvent.metadata as Record<string, unknown>).pageCount as number) > 0
      ? ((mentorCitationEvent.metadata as Record<string, unknown>).pageCount as number)
      : null;
  const analyzedPageCount = aiAnalyzedPages ?? citationAnalyzedPages;
  const evidenceFindingCount = params.integrityEvidence
    ? Object.values(params.integrityEvidence).reduce((sum, p) => sum + (p?.findings?.length ?? 0), 0)
    : aiFindingCount;
  const actualFindingCount = Math.max(evidenceFindingCount, aiFindingCount) + refAttentionCount;
  const missingEvidenceCount = params.integrityEvidence
    ? Object.values(params.integrityEvidence).filter(p => p && (p.access === "EMPTY" || p.access === "RESTRICTED")).length
    : 0;

  return {
    revisionId: revision.id,
    revisionNumber: revision.revisionNumber,
    reviewScopeMode,
    ...(sharedSectionTitles.length ? { sharedSectionTitles } : {}),
    analyzedPageCount,
    actualFindingCount,
    missingEvidenceCount,
    tools,
    citationSources,
    similarityReport,
    aiSuggestions,
    aiLimitations,
    feedbackComparison,
    dismissedSuggestionIds,
    aiJobStatus,
    ...(mentorAiEvent ? { aiJobId: mentorAiEvent.id } : pinnedAi ? { aiJobId: pinnedAi.id } : {}),
    canAttachSimilarity,
    canRunChecks,
  };
}

export const reviewIntegrityToolsService = {
  async getState(assignmentId: string, actorId: string) {
    const ctx = await resolveAuthorizedAssignment(assignmentId, actorId);
    const integrityEvidence = await buildScopedIntegrityEvidence({
      prisma: ctx.prisma,
      assignment: ctx.assignment,
      request: ctx.request,
      submission: ctx.submission,
      revision: ctx.revision,
      authorCount: ctx.authorCount,
    });
    const integrityTools = await getAssignmentIntegrityToolsState({ ...ctx, integrityEvidence });
    return { integrityTools, integrityEvidence };
  },

  async runChecks(
    assignmentId: string,
    actorId: string,
    _actorRole: UserRole,
    rawInput: unknown,
    options: { fetchImpl?: typeof fetch } = {},
  ) {
    const input = runReviewIntegrityToolsSchema.parse(rawInput ?? {});
    const ctx = await resolveAuthorizedAssignment(assignmentId, actorId);
    if (ctx.assignment.status !== "accepted") {
      throw AppError.conflict("This review assignment is read-only.");
    }
    if (["ARCHIVED", "COMPLETED"].includes(ctx.project.status)) {
      throw AppError.conflict("Archived or completed projects are read-only.");
    }

    const requestedTools = new Set<ReviewIntegrityToolId>(input.tools ?? ["references", "ai_assistant"]);
    const currentState = await getAssignmentIntegrityToolsState(ctx);
    if (!currentState.canRunChecks) throw AppError.forbidden("This review is read-only.");
    const toolErrors: Partial<Record<ReviewIntegrityToolId, string>> = {};

    // Extract actual authorized document pages ONCE and share across Reference Checker & AI Assistant
    let extractedDoc: Awaited<ReturnType<typeof extractAuthorizedRevisionPages>> | null = null;
    const ensureExtracted = async () => {
      if (!extractedDoc) {
        const view = reviewDocumentView(ctx.revision, ctx.request?.origin === "MENTOR_GUIDANCE" || !!ctx.assignment.mentorAccessId);
        extractedDoc = await extractAuthorizedRevisionPages({ ...ctx.revision, ...view });
      }
      return extractedDoc;
    };

    // 1. TOOL 1 — Citation & Reference Checker (runs independently; preserves other tools on failure)
    if (requestedTools.has("references")) {
      const refTool = currentState.tools.find(t => t.toolId === "references");
      const shouldRunRef = input.forceRerun || !refTool || refTool.status !== "COMPLETED";
      if (shouldRunRef) {
        try {
          const checkedAt = new Date().toISOString();
          let sources: ReviewCitationSourceDetail[] = [];
          let status: IntegrityExecutionStatus = "COMPLETED";
          let summary = "";
          let extractionState = "EXTRACTED_WITH_REFERENCES";
          let pageCount = 0;
          let totalChars = 0;
          let limitations: string[] = [];

          if (ctx.revision.manuscriptSnapshotId && ctx.reviewScopeMode === "FULL") {
            const snap = await ctx.prisma.manuscriptSnapshot.findFirst({
              where: { id: ctx.revision.manuscriptSnapshotId, projectId: ctx.submission.projectId },
              select: { manifest: true },
            });
            if (snap?.manifest) {
              const manifest = snap.manifest as unknown as ManuscriptManifest;
              const baseAudit = analyzeSnapshotCitations(manifest, []);
              const dois = baseAudit.entries.map(e => e.doi).filter((d): d is string => Boolean(d));
              const ext = await lookupExternalDois(dois, {
                externalLookupPolicy: ctx.project.externalLookupPolicy,
                fetchImpl: options.fetchImpl,
              });
              const extMeta = ext.outcomes.map(o => o.metadata).filter((m): m is CitationMetadata => Boolean(m));
              const enriched = analyzeSnapshotCitations(manifest, extMeta);
              sources = citationAuditToSourceDetails(enriched, checkedAt);
              const verified = sources.filter(s => s.verificationStatus === "VERIFIED").length;
              const attention = sources.filter(s => ["MISMATCH", "RETRACTED", "MISSING_ENTRY"].includes(s.verificationStatus)).length;
              status = !ext.providerAvailable && dois.length > 0 ? (verified > 0 ? "PARTIAL" : "UNAVAILABLE") : "COMPLETED";
              summary =
                sources.length === 0
                  ? "Không phát hiện mục tài liệu tham khảo nào trong bản chụp LaTeX"
                  : attention > 0
                    ? `${verified}/${sources.length} đã đối chiếu · ${attention} cần xem xét`
                    : `${verified}/${sources.length} tài liệu đã đối chiếu metadata`;
            }
          } else {
            // Real PDF / Excerpt PDF / Markdown extraction + full 5-step Reference Checker (DOI + Title/Author/Year)
            const doc = await ensureExtracted();
            if (doc.extractionError) {
              status = "FAILED";
              extractionState = "EXTRACTION_FAILED";
              summary = `Không thể đọc văn bản tài liệu: ${doc.extractionError}`;
              limitations = ["Không trích xuất được nội dung từ tệp lưu trữ; chưa kiểm tra được tài liệu tham khảo."];
              toolErrors.references = summary;
            } else {
              const refResult = await runPdfReferenceChecker({
                pages: doc.pages,
                pageCount: doc.pageCount,
                isLikelyScanned: doc.isLikelyScanned,
                reviewScopeMode: ctx.reviewScopeMode,
                sharedSectionTitles: ctx.sharedSectionTitles,
                externalLookupPolicy: ctx.project.externalLookupPolicy,
                fetchImpl: options.fetchImpl,
              });
              status = refResult.status;
              extractionState = refResult.extractionState;
              pageCount = refResult.pageCount;
              totalChars = refResult.totalChars;
              summary = refResult.summary;
              limitations = refResult.limitations;
              sources = refResult.sources;
            }
          }

          await ctx.prisma.researchEvidenceEvent.create({
            data: {
              projectId: ctx.submission.projectId,
              actorId: ctx.actor.id,
              eventType: "REVIEW_CITATION_CHECK_COMPLETED",
              resourceKind: "REVIEW_CITATION_CHECK",
              resourceId: ctx.revision.id,
              checksumSha256: integrityDigest({ revisionId: ctx.revision.id, sources, checkedAt }),
              visibility: "PROJECT_TEAM",
              metadata: jsonSnapshot({
                assignmentId: ctx.assignment.id,
                revisionId: ctx.revision.id,
                artifactChecksum: ctx.revision.checksumSha256 ?? null,
                reviewScopeMode: ctx.reviewScopeMode,
                status,
                extractionState,
                pageCount,
                totalChars,
                summary,
                limitations,
                sources,
                checkedAt,
              }),
            },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Citation verification failed";
          toolErrors.references = msg;
        }
      }
    }

    // 2. TOOL 2 — AI Integrity Assistant (runs directly on authorized extracted pages via modules/llm)
    if (requestedTools.has("ai_assistant")) {
      const aiTool = currentState.tools.find(t => t.toolId === "ai_assistant");
      const shouldRunAi =
        ctx.project.aiDataPolicy !== "DISABLED" &&
        (input.forceRerun || !aiTool || ["NOT_RUN", "FAILED", "STALE"].includes(aiTool.status));

      if (shouldRunAi && !["QUEUED", "RUNNING"].includes(currentState.aiJobStatus)) {
        try {
          const doc = await ensureExtracted();
          const aiResult = doc.extractionError
            ? {
                status: "FAILED" as const,
                summary: `AI không thể phân tích do không trích xuất được văn bản: ${doc.extractionError}`,
                findings: [],
                suggestions: [],
                limitations: ["Cần tài liệu có lớp văn bản để chạy AI hỗ trợ rà soát."],
                analyzedPages: 0,
                analyzedChars: 0,
                checkedAt: new Date().toISOString(),
                errorMessage: doc.extractionError,
              }
            : doc.isLikelyScanned
              ? {
                  status: "FAILED" as const,
                  summary: "PDF dạng ảnh/scan không có lớp văn bản — AI chưa thể phân tích khi chưa có OCR.",
                  findings: [],
                  suggestions: [],
                  limitations: ["Tài liệu PDF scan cần OCR trước khi chạy AI rà soát."],
                  analyzedPages: doc.pageCount,
                  analyzedChars: 0,
                  checkedAt: new Date().toISOString(),
                  errorMessage: "PDF không có lớp văn bản (scan/ảnh).",
                }
              : await withProjectAi(ctx.submission.projectId, ctx.actor.id, async () => runAiIntegrityAnalysis({
                  revisionId: ctx.revision.id,
                  title: ctx.submission.title,
                  pages: doc.pages,
                  reviewScopeMode: ctx.reviewScopeMode,
                  sharedSectionTitles: ctx.sharedSectionTitles,
                  forceRerun: input.forceRerun,
                  feedback: ctx.request?.origin === "MENTOR_GUIDANCE" && ctx.reviewScopeMode === "FULL" && ctx.revision.revisionNumber > 1
                    ? await previousFeedbackContext(ctx.assignment.id, ctx.actor.id, ctx.revision) : undefined,
                }));

          if (aiResult.status === "FAILED" && aiResult.errorMessage) {
            toolErrors.ai_assistant = aiResult.errorMessage;
          }

          await ctx.prisma.researchEvidenceEvent.create({
            data: {
              projectId: ctx.submission.projectId,
              actorId: ctx.actor.id,
              eventType:
                aiResult.status === "COMPLETED"
                  ? "REVIEW_AI_INTEGRITY_COMPLETED"
                  : "REVIEW_AI_INTEGRITY_FAILED",
              resourceKind: "REVIEW_AI_INTEGRITY_ANALYSIS",
              resourceId: ctx.revision.id,
              checksumSha256: integrityDigest({
                revisionId: ctx.revision.id,
                status: aiResult.status,
                findings: aiResult.findings,
                checkedAt: aiResult.checkedAt,
              }),
              visibility: "PROJECT_TEAM",
              metadata: jsonSnapshot({
                assignmentId: ctx.assignment.id,
                revisionId: ctx.revision.id,
                artifactChecksum: ctx.revision.checksumSha256 ?? null,
                reviewScopeMode: ctx.reviewScopeMode,
                ...aiResult,
              }),
            },
          });
        } catch (err) {
          toolErrors.ai_assistant = err instanceof AppError && err.statusCode === 403
            ? "Bạn không còn quyền chạy AI cho bản thảo này."
            : "Chưa thể hoàn thành rà soát AI. Vui lòng thử lại.";
        }
      }
    }

    const integrityEvidence = await buildScopedIntegrityEvidence({
      prisma: ctx.prisma,
      assignment: ctx.assignment,
      request: ctx.request,
      submission: ctx.submission,
      revision: ctx.revision,
      authorCount: ctx.authorCount,
    });
    const integrityTools = await getAssignmentIntegrityToolsState({ ...ctx, integrityEvidence });

    return { integrityTools, integrityEvidence, toolErrors };
  },

  async attachSimilarityReport(assignmentId: string, actorId: string, rawInput: unknown) {
    const input = attachReviewSimilarityReportSchema.parse(rawInput);
    const ctx = await resolveAuthorizedAssignment(assignmentId, actorId);
    if (ctx.assignment.status !== "accepted") {
      throw AppError.conflict("This review assignment is read-only.");
    }
    if (["ARCHIVED", "COMPLETED"].includes(ctx.project.status)) {
      throw AppError.conflict("Archived or completed projects are read-only.");
    }

    const payload = {
      id: randomUUID(),
      assignmentId: ctx.assignment.id,
      revisionId: ctx.revision.id,
      artifactChecksum: ctx.revision.checksumSha256 ?? null,
      reviewScopeMode: ctx.reviewScopeMode,
      provider: input.provider,
      ...(input.customProviderName ? { customProviderName: input.customProviderName } : {}),
      ...(input.reportId ? { reportId: input.reportId } : {}),
      checkedAt: input.checkedAt,
      similarityPercent: input.similarityPercent ?? null,
      ...(input.reportUrl ? { reportUrl: input.reportUrl } : {}),
      ...(input.attachmentReference ? { attachmentReference: input.attachmentReference } : {}),
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      provenance: "MENTOR_UPLOADED" as const,
      uploadedById: ctx.actor.id,
      uploadedByName: ctx.actor.fullName,
    };

    await ctx.prisma.researchEvidenceEvent.create({
      data: {
        projectId: ctx.submission.projectId,
        actorId: ctx.actor.id,
        eventType: "REVIEW_SIMILARITY_REPORT_ATTACHED",
        resourceKind: "REVIEW_SIMILARITY_REPORT",
        resourceId: ctx.revision.id,
        checksumSha256: integrityDigest(payload),
        visibility: "PROJECT_TEAM",
        metadata: jsonSnapshot(payload),
      },
    });

    const integrityEvidence = await buildScopedIntegrityEvidence({
      prisma: ctx.prisma,
      assignment: ctx.assignment,
      request: ctx.request,
      submission: ctx.submission,
      revision: ctx.revision,
      authorCount: ctx.authorCount,
    });
    const integrityTools = await getAssignmentIntegrityToolsState({ ...ctx, integrityEvidence });

    return { similarityReport: integrityTools.similarityReport, integrityTools, integrityEvidence };
  },

  /**
   * Persist mentor dismissal/restoration of an AI suggestion pinned to this assignment + revision.
   * Strictly independent of HumanReview.integrityChecks (dismissing a suggestion NEVER marks CHECKED).
   */
  async recordSuggestionDecision(assignmentId: string, actorId: string, rawInput: unknown) {
    const input = recordIntegritySuggestionDecisionSchema.parse(rawInput);
    const ctx = await resolveAuthorizedAssignment(assignmentId, actorId);
    if (ctx.assignment.status !== "accepted") {
      throw AppError.conflict("This review assignment is read-only.");
    }
    if (["ARCHIVED", "COMPLETED"].includes(ctx.project.status)) {
      throw AppError.conflict("Archived or completed projects are read-only.");
    }

    const payload = {
      assignmentId: ctx.assignment.id,
      revisionId: ctx.revision.id,
      suggestionId: input.suggestionId,
      action: input.action,
      decidedAt: new Date().toISOString(),
    };

    await ctx.prisma.researchEvidenceEvent.create({
      data: {
        projectId: ctx.submission.projectId,
        actorId: ctx.actor.id,
        eventType:
          input.action === "DISMISS"
            ? "REVIEW_AI_SUGGESTION_DISMISSED"
            : "REVIEW_AI_SUGGESTION_RESTORED",
        resourceKind: "REVIEW_AI_SUGGESTION_DECISION",
        resourceId: ctx.revision.id,
        checksumSha256: integrityDigest(payload),
        visibility: "PROJECT_TEAM",
        metadata: jsonSnapshot(payload),
      },
    });

    const integrityEvidence = await buildScopedIntegrityEvidence({
      prisma: ctx.prisma,
      assignment: ctx.assignment,
      request: ctx.request,
      submission: ctx.submission,
      revision: ctx.revision,
      authorCount: ctx.authorCount,
    });
    const integrityTools = await getAssignmentIntegrityToolsState({ ...ctx, integrityEvidence });

    return { dismissedSuggestionIds: integrityTools.dismissedSuggestionIds ?? [], integrityTools };
  },
};
