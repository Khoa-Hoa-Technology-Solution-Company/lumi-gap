import { mentorReviewScopeView, reviewDocumentView } from "./mentor-review-artifact.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";
import type { MentorArtifactPreviewInput } from "@trend/shared-types";
import type { z } from "zod";
import type { mentorManuscriptContextSchema } from "./dto/mentor-manuscript.schema.js";
import { currentProjectIds, currentProjectMembership } from "../authorization/project-membership.js";
import crypto from "node:crypto";
import type { UserRole } from "@trend/shared-types";
import { scientificIntegrityChecks } from "@trend/shared-types";
import { decodeFeedbackItem, isSuggestionRevisionItem } from "../reviews/academic-review.rules.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { hasPermission } from "../../common/authorization/permissions.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { pdfStorageService } from "../../infrastructure/pdf-storage.service.js";
import { auditService } from "../audit/audit.service.js";
import { assertMentorReviewAccess, acceptedMentorReviewPolicy, readableReviewAssignments, visibleMentorReviewAssignments } from "../reviews/mentor-review-access.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { assertIntegrityForSubmission } from "../workspaces/manuscript-integrity.service.js";
import { assertPeerReviewer, lockReviewerAndSubmission, refreshSubmissionReviewStatus } from "../reviews/peer-review-access.js";
import { reviewService } from "../reviews/review.service.js";
import { reviewRequestService } from "../reviews/review-request.service.js";
import { createAssignedMentorReview } from "../reviews/mentor-review-request.js";
import { dispatchReviewNotifications } from "../reviews/review-notifications.js";
import { aiReviewerClient } from "../papers/ai-reviewer.client.js";
import { extractPdfPages, readStoredPdf } from "../knowledge/knowledge.source.js";
import { retrieve } from "../retrieval/retriever.js";
import { logger } from "../../infrastructure/logger.js";
import { buildManuscriptText, MAX_MANUSCRIPT_CHARS } from "./pre-review-input.js";
import { aiJobsQueue, hasLiveJob } from "../../infrastructure/queue.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { lockProjectAccounts } from "../projects/project-transaction.js";
import { mentorManuscriptService } from "./mentor-manuscript.service.js";
import { assertVerifiedAttributionForPublish } from "../workspaces/manuscript-attribution.service.js";
import type { MentorManuscriptSendInput } from "@trend/shared-types";

type UploadedPdf = { buffer: Buffer; originalname: string; size: number };
/** Job name on the ai-jobs queue that runs one AI pre-review. */
export const AI_PRE_REVIEW_JOB = "submission-pre-review";
export interface AiPreReviewJob { preReviewId: string }
export const aiPreReviewJobId = (preReviewId: string) => `ai-pre-review-${preReviewId}`;
const AI_PRE_REVIEW_FAILURE = "AI pre-review failed. Please try again later.";
const AI_PRE_REVIEW_CLOSED_STATUSES = ["completed", "accepted", "rejected", "withdrawn"];
type CreateSubmissionInput = {
  projectId: string;
  title: string;
  abstract?: string;
  submissionType?:
    | "RESEARCH_PROPOSAL"
    | "LITERATURE_REVIEW"
    | "RESEARCH_GAP"
    | "METHODOLOGY"
    | "THESIS_CHAPTER"
    | "THESIS_DRAFT"
    | "RESEARCH_PAPER"
    | "SOFTWARE_RESEARCH_PROJECT";
  researchField?: string;
  researchGoal?: string;
  researchQuestions?: string[];
  claimedResearchGap?: string;
  claimedContribution?: string;
  methodology?: string;
  scope?: string;
  keywords?: string[];
  expectedReviewWorkload?: string;
  authorIds?: string[];
  declaredConflictUserIds?: string[];
  mentorId?: string;
  manuscriptSnapshotId?: string;
  contentSnapshot?: string;
  message?: string;
};
type SubmissionRow = Awaited<ReturnType<typeof getSubmissionOrThrow>>;

function ids(values: string[] | undefined): string[] { return [...new Set(values ?? [])]; }
function idWhere(value: string): { id?: string; legacyMongoId?: string } { const parsed = parseDatabaseId(value); if (!parsed) throw AppError.badRequest("Invalid database identifier"); return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }; }
function isUniqueViolation(error: unknown): boolean { return ["P2002", "P2034"].includes((error as { code?: string }).code ?? ""); }

async function resolveUser(input: string) {
  const user = await getPrisma().user.findFirst({ where: idWhere(input) });
  if (!user || !user.isActive) throw AppError.unauthorized();
  return user;
}

async function resolveUsers(inputs: string[]) {
  if (!inputs.length) return [];
  const parsed = inputs.map((value) => idWhere(value));
  const users = await getPrisma().user.findMany({ where: { isActive: true, OR: parsed } });
  if (users.length !== new Set(inputs).size) throw AppError.badRequest("One or more authors or declared conflicts are invalid");
  return users;
}

async function getProjectForAccess(projectInput: string, userId: string, role: UserRole, prisma: Prisma.TransactionClient = getPrisma()) {
  const project = await prisma.project.findFirst({ where: idWhere(projectInput) });
  if (!project || Boolean(project.deletedAt)) throw AppError.notFound("Project not found");
  if (project.ownerId !== userId && !hasPermission(role, "review:assign")) {
    const member = await prisma.projectMember.findFirst({ where: { projectId: project.id, userId, status: "ACTIVE" } });
    if (!member) throw AppError.forbidden("Project membership is required");
  }
  return project;
}

async function getSubmissionOrThrow(submissionInput: string) {
  const submission = await getPrisma().submission.findFirst({ where: idWhere(submissionInput) });
  if (!submission) throw AppError.notFound("Submission not found");
  return submission;
}

async function canAccessFullSubmission(submission: SubmissionRow, userId: string, role: UserRole) {
  if (hasPermission(role, "review:assign")) return true;
  const prisma = getPrisma();
  // Authorship is retained as attribution; current membership controls full workspace access.
  const project = await prisma.project.findUnique({ where: { id: submission.projectId } });
  if (!project || Boolean(project.deletedAt)) return false;
  if (project.ownerId === userId) return true;
  if (await prisma.projectMember.findFirst({ where: { projectId: submission.projectId, userId, status: "ACTIVE" } })) return true;
  if (typeof prisma.mentorRelationship?.findFirst === "function") {
    const activeMentor = await prisma.mentorRelationship.findFirst({ where: { projectId: submission.projectId, mentorUserId: userId, status: "ACTIVE" } });
    if (activeMentor) return false;
  }
  return false;
}

async function assertSubmissionAccess(submission: SubmissionRow, userId: string, role: UserRole) {
  if (await canAccessFullSubmission(submission, userId, role)) return "full" as const;
  const assignment = (await readableReviewAssignments(getPrisma(), submission.id, userId))[0];
  if (assignment) {
    await assertPeerReviewer(userId); return "blind" as const;
  }
  throw AppError.forbidden("You do not have access to this submission");
}

async function canManageSubmission(submission: SubmissionRow, userId: string, role: UserRole, prisma: Prisma.TransactionClient = getPrisma()) {
  const state = await prisma.project.findUnique({ where: { id: submission.projectId }, select: { status: true, deletedAt: true } });
  if (!state || state.status === "ARCHIVED" || Boolean(state.deletedAt)) return false;
  if (hasPermission(role, "review:assign")) return true;
  if (!await currentProjectMembership(submission.projectId, userId, prisma)) return false;
  if (submission.createdById === userId) return true;
  const [author, project] = await Promise.all([
    prisma.submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId: submission.id, userId } } }),
    prisma.project.findUnique({ where: { id: submission.projectId } }),
  ]);
  return Boolean(author || project?.ownerId === userId);
}

async function accessibleReviewerRevisions(submissionId: string, userId: string) {
  const prisma = getPrisma();
  const assignments = await readableReviewAssignments(prisma, submissionId, userId);
  const guidanceByAssignment = new Map(assignments.map(item => [item.id, item.mentorGuidance]));
  const reviews = await prisma.humanReview.findMany({ where: { assignmentId: { in: [...guidanceByAssignment.keys()] }, status: "SUBMITTED" }, select: { revisionId: true, assignmentId: true } });
  const revisions = new Map<string, boolean>();
  for (const { revisionId, assignmentId } of [
    ...assignments.flatMap(item => item.artifactRevisionId ? [{ revisionId: item.artifactRevisionId, assignmentId: item.id }] : []),
    ...reviews,
  ]) revisions.set(revisionId, Boolean(revisions.get(revisionId) || guidanceByAssignment.get(assignmentId)));
  return revisions;
}

async function accessibleRevisionIds(submissionId: string, userId: string) {
  return [...(await accessibleReviewerRevisions(submissionId, userId)).keys()];
}

function sanitizeSharedIntegrityChecks(raw: unknown): Record<string, { status: string; note?: string }> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const allowedKeys = new Set<string>(scientificIntegrityChecks.map((item) => item.key));
  const out: Record<string, { status: string; note?: string }> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowedKeys.has(key) || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as { status?: unknown; note?: unknown };
    if (entry.status !== "CHECKED" && entry.status !== "CONCERN" && entry.status !== "INSUFFICIENT_EVIDENCE" && entry.status !== "NOT_APPLICABLE") continue;
    const note = (entry.status === "CONCERN" || entry.status === "INSUFFICIENT_EVIDENCE") && typeof entry.note === "string" && entry.note.trim() ? entry.note.trim() : undefined;
    out[key] = note ? { status: entry.status, note } : { status: entry.status };
  }
  return Object.keys(out).length > 0 ? out : null;
}

// Ordinary submissions and revisions share submission_revisions_size_check.
// Mentor feedback has a separate upload policy.
const SUBMISSION_PDF_MAX_BYTES = 10 * 1024 * 1024;
async function persistFile(file: UploadedPdf) {
  if (file.buffer.length > SUBMISSION_PDF_MAX_BYTES || file.size > SUBMISSION_PDF_MAX_BYTES) {
    throw new AppError(400, "PDF_TOO_LARGE", "Submission PDFs must be 10 MB or smaller.");
  }
  const checksumSha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
  const stored = await pdfStorageService.savePdf(file.buffer, file.originalname);
  return { checksumSha256, stored };
}



async function enrichSubmissionList(rows: SubmissionRow[]) {
  if (!rows.length) return [];
  const prisma = getPrisma();
  const canEnrich =
    typeof prisma.submissionRevision?.findMany === "function" &&
    typeof prisma.reviewRequest?.findMany === "function" &&
    typeof prisma.reviewerAssignment?.findMany === "function" &&
    typeof prisma.humanReview?.findMany === "function" &&
    typeof prisma.reviewRevisionItem?.findMany === "function";
  if (!canEnrich) return rows.map(submissionDto);

  const submissionIds = rows.map((row) => row.id);
  const currentRevIds = rows.flatMap((row) => (row.currentRevisionId ? [row.currentRevisionId] : []));
  const now = new Date();

  const [revisions, requests, assignments, reviews] = await Promise.all([
    currentRevIds.length
      ? prisma.submissionRevision.findMany({
          where: { id: { in: currentRevIds } },
          select: { id: true, submissionId: true, originalFileName: true, contentType: true, storageUri: true, reviewScope: true },
        })
      : Promise.resolve([]),
    prisma.reviewRequest.findMany({
      where: { submissionId: { in: submissionIds } },
      orderBy: { createdAt: "desc" },
      select: { id: true, submissionId: true, status: true, origin: true, artifactRevisionId: true, expiresAt: true, createdAt: true },
    }),
    prisma.reviewerAssignment.findMany({
      where: { submissionId: { in: submissionIds } },
      select: { id: true, submissionId: true, reviewRequestId: true, reviewerId: true, status: true },
    }),
    prisma.humanReview.findMany({
      where: { submissionId: { in: submissionIds }, status: "SUBMITTED" },
      orderBy: [{ submittedAt: "desc" }, { roundNumber: "desc" }],
      select: { id: true, submissionId: true, assignmentId: true, revisionId: true, roundNumber: true, overallAssessment: true, submittedAt: true },
    }),
  ]);

  const reviewerIds = [...new Set(assignments.map((a) => a.reviewerId))];
  const reviewIds = reviews.map((r) => r.id);
  const [reviewerUsers, openItems] = await Promise.all([
    reviewerIds.length
      ? prisma.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, fullName: true } })
      : Promise.resolve([]),
    reviewIds.length
      ? prisma.reviewRevisionItem.findMany({
          where: { reviewId: { in: reviewIds }, status: { in: ["OPEN", "REOPENED"] } },
          select: { id: true, reviewId: true, priority: true, criterionKey: true },
        })
      : Promise.resolve([]),
  ]);

  const revById = new Map(revisions.map((r) => [r.id, r]));
  const userMap = new Map(reviewerUsers.map((u) => [u.id, u.fullName]));
  const assignmentByReq = new Map(assignments.flatMap((a) => (a.reviewRequestId ? [[a.reviewRequestId, a] as const] : [])));
  const itemsByReview = new Map<string, typeof openItems>();
  for (const item of openItems) {
    const list = itemsByReview.get(item.reviewId) ?? [];
    list.push(item);
    itemsByReview.set(item.reviewId, list);
  }

  return rows.map((row) => {
    const base = submissionDto(row);
    const currentRev = row.currentRevisionId ? revById.get(row.currentRevisionId) : undefined;
    const subRequests = requests
      .filter((r) => r.submissionId === row.id)
      .map((r) => ({
        ...r,
        effectiveStatus: r.status === "REQUESTED" && r.expiresAt && r.expiresAt <= now ? "EXPIRED" : r.status,
      }));
    const subReviews = reviews.filter((r) => r.submissionId === row.id);

    // Deduplicate latest request per reviewer so superseded cancelled requests don't skew counts
    const latestByReviewer = new Map<string, (typeof subRequests)[number] & { reviewerName?: string }>();
    for (const req of subRequests) {
      const assignment = assignmentByReq.get(req.id);
      const reviewerKey = assignment?.reviewerId ?? req.id;
      if (!latestByReviewer.has(reviewerKey)) {
        latestByReviewer.set(reviewerKey, {
          ...req,
          reviewerName: assignment ? userMap.get(assignment.reviewerId) : undefined,
        });
      }
    }
    const activeThreads = [...latestByReviewer.values()];
    const activeReviewerNames = activeThreads
      .filter((t) => !["DECLINED", "CANCELLED", "EXPIRED"].includes(t.effectiveStatus))
      .map((t) => t.reviewerName)
      .filter((n): n is string => Boolean(n));

    const revisionRequestedCount = activeThreads.filter((t) => t.effectiveStatus === "REVISION_REQUESTED").length;
    const waitingCount = activeThreads.filter((t) => ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(t.effectiveStatus)).length;
    const resubmittedCount = activeThreads.filter((t) => t.effectiveStatus === "RESUBMITTED").length;
    const inReviewCount = activeThreads.filter((t) => t.effectiveStatus === "IN_REVIEW").length;
    const completedThreads = activeThreads.filter((t) => t.effectiveStatus === "COMPLETED");
    const unavailableThreads = activeThreads.filter((t) => ["DECLINED", "CANCELLED", "EXPIRED"].includes(t.effectiveStatus));

    // Count open mandatory & optional items on reviews belonging to active REVISION_REQUESTED requests
    const revisionReqAssignments = new Set(
      activeThreads
        .filter((t) => t.effectiveStatus === "REVISION_REQUESTED")
        .map((t) => assignmentByReq.get(t.id)?.id)
        .filter((id): id is string => Boolean(id)),
    );
    let openMandatoryRevisionCount = 0;
    let openSuggestionCount = 0;
    for (const rev of subReviews) {
      if (revisionReqAssignments.size > 0 && !revisionReqAssignments.has(rev.assignmentId)) continue;
      for (const item of itemsByReview.get(rev.id) ?? []) {
        if (isSuggestionRevisionItem(item)) openSuggestionCount += 1;
        else openMandatoryRevisionCount += 1;
      }
    }

    const latestReview = subReviews[0];
    const hasCompletedInternalApproval =
      mentorReviewScopeView(currentRev?.reviewScope).mode !== "EXCERPT" &&
      completedThreads.length > 0 &&
      revisionRequestedCount === 0 &&
      waitingCount === 0 &&
      subReviews.some((r) => ["STRONG", "READY_TO_ADVANCE"].includes((r.overallAssessment ?? "").toUpperCase()));

    let derivedState: string = "UNSENT";
    if (revisionRequestedCount > 0) {
      derivedState = "REVISION_REQUESTED";
    } else if (resubmittedCount > 0) {
      derivedState = "RESUBMITTED";
    } else if (inReviewCount > 0) {
      derivedState = "IN_PROGRESS";
    } else if (waitingCount > 0) {
      derivedState = "PENDING";
    } else if (completedThreads.length > 0) {
      derivedState = hasCompletedInternalApproval ? "INTERNAL_APPROVED" : "COMPLETED";
    } else if (subReviews.length > 0) {
      derivedState = "FEEDBACK_SUBMITTED";
    } else if (unavailableThreads.length > 0) {
      derivedState = unavailableThreads[0]!.effectiveStatus;
    } else {
      derivedState = "UNSENT";
    }

    return {
      ...base,
      latestFileName: currentRev?.originalFileName ?? null,
      latestContentType: currentRev?.contentType ?? null,
      reviewScope: mentorReviewScopeView(currentRev?.reviewScope),
      hasPdf: Boolean(currentRev?.storageUri),
      reviewSummary: {
        state: derivedState,
        hasReviewRequest: subRequests.length > 0,
        activeReviewerNames,
        openMandatoryRevisionCount,
        openSuggestionCount,
        totalReviewRequestCount: subRequests.length,
        latestReviewRound: latestReview?.roundNumber ?? null,
        latestAssessment: latestReview?.overallAssessment ?? null,
        hasFeedback: subReviews.length > 0,
        hasCompletedInternalApproval,
        hasMultipleMentors: activeThreads.filter((t) => !["DECLINED", "CANCELLED", "EXPIRED"].includes(t.effectiveStatus)).length > 1,
        waitingCount,
        revisionRequestedCount,
      },
    };
  });
}

function submissionDto(row: SubmissionRow) { return { ...row, reviewSourceManuscriptId: undefined, reviewScopeKey: undefined, _id: publicDatabaseId(row), id: publicDatabaseId(row), projectId: row.projectId, createdBy: row.createdById, abstract: row.abstractText, currentRevisionId: row.currentRevisionId ?? undefined }; }
function revisionDto(row: { id: string; legacyMongoId: string | null; submissionId: string; revisionNumber: number; uploadedById: string; responseToReview: string | null; checksumSha256: string | null; sizeBytes: number; originalFileName: string | null; storageUri?: string | null; contentSnapshot?: string | null; contentType?: string; reviewScope?: unknown; createdAt: Date; updatedAt: Date }) { return { ...row, _id: publicDatabaseId(row), id: publicDatabaseId(row), storageUri: undefined, reviewScope: mentorReviewScopeView(row.reviewScope), uploadedBy: row.uploadedById, responseToReview: row.responseToReview ?? undefined }; }
// Keep the immutable input revision alongside the existing structured output, including while queued.
function preReviewSource(raw: unknown): { sourceRevisionId?: string; sourceRevisionNumber?: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  return typeof value.sourceRevisionId === "string" && typeof value.sourceRevisionNumber === "number"
    ? { sourceRevisionId: value.sourceRevisionId, sourceRevisionNumber: value.sourceRevisionNumber } : {};
}
function aiReviewDto(row: { id: string; legacyMongoId: string | null; [key: string]: unknown }) { return { ...row, ...preReviewSource(row.rawStructuredOutput), id: publicDatabaseId(row) }; }

async function hydrateSubmission(submission: SubmissionRow) {
  const prisma = getPrisma();
  const [authors, creator] = await Promise.all([
    prisma.submissionAuthor.findMany({ where: { submissionId: submission.id }, orderBy: { position: "asc" } }),
    prisma.user.findUnique({ where: { id: submission.createdById }, select: { id: true, legacyMongoId: true, fullName: true, email: true } }),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: authors.map((row) => row.userId) } }, select: { id: true, legacyMongoId: true, fullName: true, email: true, institution: true, avatarUrl: true } });
  const avatarById = await resolveCanonicalAvatarMap(users, { authenticatedViewer: true, db: prisma });
  const byId = new Map(users.map((user) => [user.id, { ...user, avatarUrl: avatarById.get(user.id) ?? null, id: publicDatabaseId(user) }]));
  return { ...submissionDto(submission), authorIds: authors.flatMap((author) => { const user = byId.get(author.userId); return user ? [user] : []; }), createdBy: creator ? { ...creator, id: publicDatabaseId(creator) } : undefined };
}

const AI_PRE_REVIEW_STALE_QUEUED_MS = 2 * 60_000;
const AI_PRE_REVIEW_MAX_QUEUED_WAIT_MS = 10 * 60_000;
const AI_PRE_REVIEW_STALE_PROCESSING_MS = 10 * 60_000;
const AI_PRE_REVIEW_EXTRACT_TIMEOUT_MS = 30_000;

async function reconcileStaleAiPreReviews(submissionId: string): Promise<void> {
  const prisma = getPrisma();
  if (typeof prisma.aiPreReview?.findMany !== "function") return;
  const active = await prisma.aiPreReview.findMany({
    where: { submissionId, status: { in: ["QUEUED", "PROCESSING"] } },
    select: { id: true, status: true, updatedAt: true },
  });
  if (!active.length) return;
  const now = Date.now();
  for (const row of active) {
    const ageMs = now - new Date(row.updatedAt).getTime();
    const threshold = row.status === "QUEUED" ? AI_PRE_REVIEW_STALE_QUEUED_MS : AI_PRE_REVIEW_STALE_PROCESSING_MS;
    if (ageMs < threshold) continue;
    let jobLive = false;
    try {
      jobLive = await hasLiveJob(aiJobsQueue, aiPreReviewJobId(row.id));
    } catch {
      jobLive = false;
    }
    // Fail immediately when the job is no longer live in Redis, or when a QUEUED job has waited
    // beyond MAX_QUEUED_WAIT_MS with no worker picking it up (e.g., worker offline).
    if (!jobLive || (row.status === "QUEUED" && ageMs >= AI_PRE_REVIEW_MAX_QUEUED_WAIT_MS)) {
      const reason =
        row.status === "QUEUED"
          ? "Tác vụ phân tích AI vượt thời gian chờ xử lý hoặc dịch vụ xử lý nền tạm thời không phản hồi. Bạn có thể thử chạy lại."
          : "Tác vụ phân tích AI bị gián đoạn trong quá trình xử lý. Bạn có thể thử chạy lại.";
      await prisma.aiPreReview.updateMany({
        where: { id: row.id, status: { in: ["QUEUED", "PROCESSING"] } },
        data: { status: "FAILED", errorMessage: reason },
      });
    }
  }
}

/** Manuscript of the target revision, or undefined when it cannot be read: a pre-review without a manuscript is still useful, and throwing would only make BullMQ retry for nothing. */
async function loadManuscriptText(submission: { id: string; currentRevisionId: string | null }): Promise<{ text?: string; truncated: boolean }> {
  try {
    const revision = submission.currentRevisionId
      ? await getPrisma().submissionRevision.findUnique({ where: { id: submission.currentRevisionId } })
      : await getPrisma().submissionRevision.findFirst({ where: { submissionId: submission.id }, orderBy: { revisionNumber: "desc" } });
    if (!revision) return { truncated: false };
    if (["MARKDOWN", "LATEX"].includes(revision.contentType) && revision.contentSnapshot) {
      const truncated = revision.contentSnapshot.length > MAX_MANUSCRIPT_CHARS;
      return { text: revision.contentSnapshot.slice(0, MAX_MANUSCRIPT_CHARS), truncated };
    }
    if (!revision.storageUri) return { truncated: false };
    const extracted = await Promise.race([
      extractPdfPages(await readStoredPdf(revision.storageUri)),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("PDF text extraction timed out")), AI_PRE_REVIEW_EXTRACT_TIMEOUT_MS),
      ),
    ]);
    const rawLen = extracted.pages.reduce((sum, p) => sum + p.text.length, 0);
    const built = buildManuscriptText(extracted.pages);
    return { text: built || undefined, truncated: rawLen > MAX_MANUSCRIPT_CHARS };
  } catch (err) {
    logger.warn({ err, submissionId: submission.id }, "pre-review manuscript unavailable");
    return { truncated: false };
  }
}

async function loadRelatedEvidence(submission: { title: string; abstractText: string | null }) {
  try {
    const papers = await retrieve({ queryText: [submission.title, submission.abstractText].filter(Boolean).join("\n"), topK: 8, fullText: true });
    return papers.map((paper) => ({ id: paper.id, title: paper.title, excerpt: paper.abstractText?.slice(0, 800) }));
  } catch (err) {
    logger.warn({ err, title: submission.title }, "pre-review related evidence unavailable");
    return [];
  }
}

async function preReviewUnavailableReason(submission: SubmissionRow | null, requesterId: string, prisma: Prisma.TransactionClient = getPrisma()) {
  if (!submission || AI_PRE_REVIEW_CLOSED_STATUSES.includes(submission.status)) return "The submission was closed before the pre-review completed.";
  const [project, requester] = await Promise.all([
    prisma.project.findUnique({ where: { id: submission.projectId } }),
    prisma.user.findUnique({ where: { id: requesterId } }),
  ]);
  if (!project || project.status === "ARCHIVED") return "The project was archived before the pre-review completed.";
  if (!requester?.isActive || requester.accountStatus !== "ACTIVE") return "The requester no longer has access to this submission.";
  if (requester.systemRole === "ADMIN") return null;
  if (!await currentProjectMembership(submission.projectId, requesterId, prisma) || !await prisma.submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId: submission.id, userId: requesterId } } })) return "The requester no longer has access to this submission.";
  return null;
}


async function syncRevisionWithMentorWorkflow(
  tx: Prisma.TransactionClient,
  submission: { id: string; projectId: string; title: string },
  newRevision: { id: string; revisionNumber: number },
  actorId: string
) {
  // Canonical requests advance only when the author explicitly submits responses.
  if (await tx.reviewRequest.findFirst({where:{submissionId:submission.id,origin:"MENTOR_GUIDANCE"}})) return;
  // Complete student's legacy revision task
  await tx.projectTask.updateMany({
    where: {
      projectId: submission.projectId,
      targetKind: "submission",
      targetId: submission.id,
      assigneeId: actorId,
      status: { not: "DONE" },
    },
    data: {
      status: "DONE",
      completedAt: new Date(),
      completedById: actorId,
    },
  });

  // Check if there was an assigned mentor with an active mentorship relationship
  if (typeof tx.mentorRelationship?.findFirst !== "function") return;

  const prevAssignment = await tx.reviewerAssignment.findFirst({
    where: {
      submissionId: submission.id,
      reviewRequestId: null,
      anonymousCode: { startsWith: "mentor-" },
    },
    orderBy: { createdAt: "desc" },
  });
  if (prevAssignment) {
    const mentorId = prevAssignment.reviewerId;
    const activeRel = await tx.mentorRelationship.findFirst({
      where: { projectId: submission.projectId, mentorUserId: mentorId, status: "ACTIVE" },
    });
    if (!activeRel) return;

    await tx.submission.update({
      where: { id: submission.id },
      data: { status: "WAITING_FEEDBACK" },
    });
    await tx.reviewerAssignment.create({
      data: {
        submissionId: submission.id,
        reviewerId: mentorId,
        assignedById: actorId,
        anonymousCode: `mentor-${submission.id}-${mentorId}-v${newRevision.revisionNumber}`,
        status: "assigned",
        artifactRevisionId: newRevision.id,
      },
    });
    await tx.projectTask.create({
      data: {
        projectId: submission.projectId,
        title: `Cần góp ý bản thảo (v${newRevision.revisionNumber}): ${submission.title}`,
        description: `Sinh viên đã gửi phiên bản v${newRevision.revisionNumber} cho bản thảo "${submission.title}" cần bạn góp ý.`,
        status: "TODO",
        priority: "HIGH",
        assigneeId: mentorId,
        createdById: actorId,
        targetKind: "submission",
        targetId: submission.id,
        clientKey: crypto.randomUUID(),
      },
    });
    try {
      await tx.notification.create({
        data: {
          userId: mentorId,
          type: "SUBMISSION_REVISED",
          title: `Bản thảo đã được cập nhật (v${newRevision.revisionNumber})`,
          message: `Sinh viên đã nộp phiên bản mới cho bản thảo "${submission.title}".`,
        },
      });
    } catch {
      // Non-fatal
    }
  }
}

export const submissionService = {
  async mentorFeedbackContext(input: z.infer<typeof mentorManuscriptContextSchema>, actor: string, role: UserRole) {
    return mentorManuscriptService.context(input, actor, role, { user: resolveUser, project: getProjectForAccess, manage: canManageSubmission });
  },
  async previewMentorArtifact(input: MentorArtifactPreviewInput, actor: string, role: UserRole) {
    return mentorManuscriptService.preview(input, actor, role, { user: resolveUser, project: getProjectForAccess, manage: canManageSubmission });
  },
  async sendMentorFeedback(input: MentorManuscriptSendInput, file: UploadedPdf | undefined, actor: string, role: UserRole) {
    return mentorManuscriptService.send(input, file, actor, role, { user: resolveUser, project: getProjectForAccess, manage: canManageSubmission });
  },
  async create(input: CreateSubmissionInput, file: UploadedPdf | undefined, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const project = await getProjectForAccess(input.projectId, actor.id, actorRole);
    if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    const requestedAuthorInputs = ids([actorInput, ...(input.authorIds ?? [])]); const conflictInputs = ids(input.declaredConflictUserIds).filter((id) => !requestedAuthorInputs.includes(id));
    const users = await resolveUsers([...requestedAuthorInputs, ...conflictInputs]);
    const byPublicId = new Map<string, string>(); for (const user of users) { byPublicId.set(user.id, user.id); if (user.legacyMongoId) byPublicId.set(user.legacyMongoId, user.id); }
    const authorIds = requestedAuthorInputs.map((value) => byPublicId.get(value)!).filter(Boolean); const conflictIds = conflictInputs.map((value) => byPublicId.get(value)!).filter(Boolean);
    if (!file && !input.contentSnapshot && !input.manuscriptSnapshotId) throw AppError.badRequest("PDF file or manuscript snapshot is required");
    const mentor = input.mentorId ? await resolveUser(input.mentorId) : null;
    const persisted = file ? await persistFile(file) : null;
    let checksumSha256: string | null = persisted?.checksumSha256 ?? null;
    let stored = persisted?.stored ?? null;
    try {
      const result = await getPrisma().$transaction(async (tx) => {
        await lockProjectAccounts(tx, [actor.id, ...(mentor ? [mentor.id] : [])], project.id);
        const liveProject = await getProjectForAccess(project.id, actor.id, actorRole, tx);
        if (liveProject.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
        const projectProposals = await tx.projectContributionProposal.findMany({ where: { projectId: project.id }, select: { id: true, proposedById: true } });
        const [memberRows, periodRows, participantRows, mentorRows] = await Promise.all([
          tx.projectMember.findMany({ where: { projectId: project.id, userId: { in: authorIds } }, select: { userId: true } }),
          tx.projectMembershipPeriod.findMany({ where: { projectId: project.id, userId: { in: authorIds } }, select: { userId: true } }),
          projectProposals.length ? tx.contributionParticipant.findMany({ where: { userId: { in: authorIds }, proposalId: { in: projectProposals.map((p) => p.id) } }, select: { userId: true } }) : Promise.resolve([]),
          tx.mentorRelationship.findMany({ where: { projectId: project.id, mentorUserId: { in: authorIds } }, select: { mentorUserId: true } }),
        ]);
        const eligibleAuthors = new Set<string>([liveProject.ownerId, ...projectProposals.map((p) => p.proposedById), ...memberRows.map((r) => r.userId), ...periodRows.map((r) => r.userId), ...participantRows.map((r) => r.userId), ...mentorRows.map((r) => r.mentorUserId)]);
        if (authorIds.some((uid) => !eligibleAuthors.has(uid))) throw AppError.badRequest("Declared authors must be current or historical project contributors");
        const submission = await tx.submission.create({ data: { projectId: project.id, createdById: actor.id, title: input.title, abstractText: input.abstract, submissionType: input.submissionType, researchField: input.researchField, researchGoal: input.researchGoal, researchQuestions: ids(input.researchQuestions), claimedResearchGap: input.claimedResearchGap, claimedContribution: input.claimedContribution, methodology: input.methodology, scope: input.scope, keywords: ids(input.keywords), expectedReviewWorkload: input.expectedReviewWorkload, currentRevisionNumber: 1 } });
        await tx.submissionAuthor.createMany({ data: authorIds.map((userId, position) => ({ submissionId: submission.id, userId, position })) });
        if (conflictIds.length) await tx.submissionDeclaredConflict.createMany({ data: conflictIds.map((userId) => ({ submissionId: submission.id, userId })) });
        let snapshotContent = input.contentSnapshot ?? null;
        let snapshotContentType: "PDF" | "MARKDOWN" | "LATEX" = persisted ? "PDF" : "MARKDOWN";
        let resolvedSnapshotId: string | null = null;
        let anonymousPdfSize: number | undefined;
        let verifiedAttributionCheckId: string | null = null;
        let verifiedIntegrityReportId: string | null = null;
        if (input.manuscriptSnapshotId && typeof tx.manuscriptSnapshot?.findFirst === "function") {
          const msSnapshot = await tx.manuscriptSnapshot.findFirst({ where: { id: input.manuscriptSnapshotId, projectId: project.id } });
          if (!msSnapshot) throw AppError.notFound("Manuscript snapshot not found in this project");
          if (!mentor) {
            const verified = await assertVerifiedAttributionForPublish(tx, project.id, msSnapshot.workspaceId, msSnapshot.id, authorIds);
            verifiedAttributionCheckId = verified.checkId;
            if (verified.doubleBlind) {
              if (file) throw AppError.badRequest("Use the compiled snapshot PDF for anonymous submission.");
              const compiled = await tx.manuscriptCompilation.findFirst({
                where: { snapshotId: msSnapshot.id, status: "SUCCESS", pdfData: { not: null } },
                orderBy: { createdAt: "desc" }, select: { pdfData: true },
              });
              if (!compiled?.pdfData) throw AppError.conflict("Compile the anonymous PDF before submitting this version.");
              const bytes = Buffer.from(compiled.pdfData);
              stored = await pdfStorageService.savePdf(bytes, "manuscript.pdf");
              anonymousPdfSize = bytes.length;
              checksumSha256 = crypto.createHash("sha256").update(bytes).digest("hex");
              snapshotContent = null;
              snapshotContentType = "PDF";
            }
            if (typeof tx.manuscriptIntegrityRecord?.findFirst === "function") {
              const integrityReport = await assertIntegrityForSubmission(
                { tx, project: liveProject, actorId: actor.id, role: liveProject.ownerId === actor.id ? "OWNER" : "MEMBER" },
                msSnapshot.workspaceId,
                msSnapshot.id,
              );
              verifiedIntegrityReportId = integrityReport.id;
            }
          }
          resolvedSnapshotId = msSnapshot.id;
          if (anonymousPdfSize === undefined) {
            snapshotContentType = "LATEX";
            const manifest = msSnapshot.manifest as { files?: Array<{ path?: string; text?: string; content?: string }> } | null;
            const sourceFiles = (manifest?.files ?? []).map(file => ({ path: file.path, text: file.text ?? file.content }));
            snapshotContent = sourceFiles.filter(file => typeof file.text === "string" && file.text.trim()).map(file => `% File: ${file.path ?? "main.tex"}\n${file.text}`).join("\n\n");
            if (!snapshotContent) throw AppError.conflict("This manuscript snapshot has no readable source content");
            checksumSha256 = checksumSha256 ?? msSnapshot.checksum;
          }
        } else {
          if (!mentor && typeof tx.researchIntegrityCase?.count === "function") {
            const openAttributionDisputes = await tx.researchIntegrityCase.count({
              where: {
                projectId: project.id,
                kind: { in: ["CONTRIBUTION_DISPUTE", "ATTRIBUTION_DISPUTE"] },
                status: { in: ["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED"] },
              },
            });
            if (openAttributionDisputes > 0) {
              throw AppError.conflict("Official submission is blocked while an open contribution or attribution dispute exists on this project. Resolve the dispute before submitting.");
            }
          }
          if (!persisted && snapshotContent) {
            checksumSha256 = crypto.createHash("sha256").update(snapshotContent).digest("hex");
          }
        }
        const revision = await tx.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: actor.id, storageUri: stored?.uri ?? null, checksumSha256, sizeBytes: anonymousPdfSize ?? (file ? file.size : snapshotContent ? Buffer.byteLength(snapshotContent) : 0), originalFileName: anonymousPdfSize !== undefined ? "manuscript.pdf" : file ? file.originalname : resolvedSnapshotId ? `snapshot-${resolvedSnapshotId.slice(0, 8)}.tex` : null, ...(snapshotContent ? { contentSnapshot: snapshotContent } : {}), ...( !file ? { contentType: snapshotContentType } : {}), ...(resolvedSnapshotId ? { manuscriptSnapshotId: resolvedSnapshotId } : {}), ...(verifiedAttributionCheckId ? { attributionCheckId: verifiedAttributionCheckId } : {}), ...(verifiedIntegrityReportId ? { integrityReportId: verifiedIntegrityReportId } : {}), ...(input.message ? { responseToReview: input.message } : {}) } });
        let updated = await tx.submission.update({ where: { id: submission.id }, data: { currentRevisionId: revision.id } });
        // The original submission form has no template picker. Keep its default
        // rubric separate from the optional, feedback-only manuscript workflow.
        const review = mentor ? await createAssignedMentorReview(tx, {
          submissionId: submission.id, reviewerId: mentor.id, senderId: actor.id,
          revisionId: revision.id, message: input.message, legacyDefaultTemplate: true,
        }) : null;
        if (review) updated = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
        return { submission: updated, revision, review };
      });
      await auditService.log("submission.created", { userId: actor.id, targetTableName: "submissions", targetRecordId: result.submission.id, details: { projectId: project.id, revisionNumber: 1, checksumSha256 } });
      if (result.review) {
        await auditService.log("MENTOR_REVIEW_ACCESS_GRANTED", { userId: actor.id, targetTableName: "reviewer_assignments", targetRecordId: result.review.assignment.id, details: { requestId: result.review.request.id, revisionId: result.revision.id, mentorAccessId: result.review.assignment.mentorAccessId } });
        await dispatchReviewNotifications([result.review.notification]);
      }
      return { submission: submissionDto(result.submission), revision: revisionDto(result.revision) };
    } catch (error) { if (stored) await pdfStorageService.deletePdf(stored.uri).catch(() => undefined); throw error; }
  },

  async listMine(actorInput: string, actorRole: UserRole, projectInput?: string) {
    const actor = await resolveUser(actorInput); const prisma = getPrisma();
    if (projectInput) {
      const project = await getProjectForAccess(projectInput, actor.id, actorRole);
      const rows = await prisma.submission.findMany({ where: { projectId: project.id }, orderBy: { updatedAt: "desc" }, take: 100 });
      return enrichSubmissionList(rows);
    }
    const authorLinks = hasPermission(actorRole, "review:assign") ? [] : await prisma.submissionAuthor.findMany({ where: { userId: actor.id }, select: { submissionId: true } });
    const projects = hasPermission(actorRole, "review:assign") ? undefined : await currentProjectIds(actor.id);
    const rows = await prisma.submission.findMany({ where: projects ? { projectId: { in: projects }, OR: [{ createdById: actor.id }, { id: { in: authorLinks.map((row) => row.submissionId) } }] } : {}, orderBy: { updatedAt: "desc" }, take: 100 });
    return enrichSubmissionList(rows);
  },

  async listAiPreReviews(submissionInput: string, actorInput: string, actorRole: UserRole, revisionInput?: string) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput); const access = await assertSubmissionAccess(submission, actor.id, actorRole);
    await reconcileStaleAiPreReviews(submission.id);
    const allowed = access === "blind" ? await accessibleRevisionIds(submission.id, actor.id) : undefined;
    let targetRevisionId: string | undefined;
    if (revisionInput) {
      const targetRev = await getPrisma().submissionRevision.findFirst({ where: { ...idWhere(revisionInput), submissionId: submission.id }, select: { id: true } });
      if (!targetRev || (allowed && !allowed.includes(targetRev.id))) throw AppError.notFound("Submission revision not found");
      targetRevisionId = targetRev.id;
    }
    return (await getPrisma().aiPreReview.findMany({
      where: {
        submissionId: submission.id,
        ...(targetRevisionId
          ? { rawStructuredOutput: { path: ["sourceRevisionId"], equals: targetRevisionId } }
          : allowed
            ? { OR: allowed.map(revisionId => ({ rawStructuredOutput: { path: ["sourceRevisionId"], equals: revisionId } })) }
            : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    })).map(aiReviewDto);
  },

  /** Queue an advisory AI pre-review; the ai-jobs worker runs it (processAiPreReview). Returns the QUEUED record. */
  async runAiPreReview(submissionInput: string, actorInput: string, actorRole: UserRole, revisionInput?: string) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    if (!(await canAccessFullSubmission(submission, actor.id, actorRole))) throw AppError.forbidden();
    const isAuthor = Boolean(await getPrisma().submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId: submission.id, userId: actor.id } } }));
    if (!isAuthor && !hasPermission(actorRole, "review:assign")) throw AppError.forbidden("Only an author or review manager can request AI pre-review");
    if (AI_PRE_REVIEW_CLOSED_STATUSES.includes(submission.status)) throw AppError.conflict("This submission no longer accepts pre-review analysis");
    await reconcileStaleAiPreReviews(submission.id);
    // Lock the submission row so two clicks cannot both see "nothing running" and queue twice.
    const record = await getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [actor.id]);
      await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submission.id}::uuid FOR UPDATE`;
      const live = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${live.projectId}::uuid FOR SHARE`;
      const project = await tx.project.findUniqueOrThrow({ where: { id: live.projectId } });
      if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
      if (!hasPermission(actorRole, "review:assign")) {
        if (!await currentProjectMembership(live.projectId, actor.id, tx)) throw AppError.forbidden("Project membership is required");
        if (!await tx.submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId: live.id, userId: actor.id } } })) throw AppError.forbidden("Only an author or review manager can request AI pre-review");
      }
      if (AI_PRE_REVIEW_CLOSED_STATUSES.includes(live.status)) throw AppError.conflict("This submission no longer accepts pre-review analysis");
      if (await tx.aiPreReview.findFirst({ where: { submissionId: submission.id, status: { in: ["QUEUED", "PROCESSING"] } } })) throw AppError.conflict("An AI pre-review is already running");
      let sourceRevisionId = live.currentRevisionId;
      let sourceRevisionNumber = live.currentRevisionNumber;
      if (revisionInput) {
        const requestedRevision = await tx.submissionRevision.findFirst({
          where: { ...idWhere(revisionInput), submissionId: live.id },
          select: { id: true, revisionNumber: true },
        });
        if (!requestedRevision) throw AppError.notFound("Submission revision not found");
        sourceRevisionId = requestedRevision.id;
        sourceRevisionNumber = requestedRevision.revisionNumber;
      }
      return tx.aiPreReview.create({ data: { submissionId: submission.id, requestedById: actor.id, status: "QUEUED", ...(sourceRevisionId ? { rawStructuredOutput: { sourceRevisionId, sourceRevisionNumber } } : {}) } });
    });
    try {
      await aiJobsQueue.add(AI_PRE_REVIEW_JOB, { preReviewId: record.id } satisfies AiPreReviewJob, { jobId: aiPreReviewJobId(record.id), attempts: 3, backoff: { type: "exponential", delay: 5000 } });
    } catch (error) {
      await getPrisma().aiPreReview.update({ where: { id: record.id }, data: { status: "FAILED", errorMessage: AI_PRE_REVIEW_FAILURE } });
      throw error;
    }
    await auditService.log("submission.ai_pre_review.requested", { userId: actor.id, targetTableName: "ai_pre_reviews", targetRecordId: record.id, details: { submissionId: submission.id } });
    return aiReviewDto(record);
  },

  /** Worker side of an AI pre-review. Throws on transient errors so BullMQ retries; never changes a reviewed submission's status. */
  async processAiPreReview(job: AiPreReviewJob) {
    const claimed = await getPrisma().aiPreReview.updateMany({ where: { id: job.preReviewId, status: { in: ["QUEUED", "PROCESSING"] } }, data: { status: "PROCESSING" } });
    if (!claimed.count) return;
    const record = await getPrisma().aiPreReview.findUniqueOrThrow({ where: { id: job.preReviewId } });
    const submission = await getPrisma().submission.findUnique({ where: { id: record.submissionId } });
    const unavailable = await preReviewUnavailableReason(submission, record.requestedById);
    if (!submission || unavailable) {
      await getPrisma().aiPreReview.updateMany({ where: { id: record.id, status: "PROCESSING" }, data: { status: "CANCELLED", errorMessage: unavailable } });
      return;
    }
    const source = preReviewSource(record.rawStructuredOutput);
    const sourceRevision = await getPrisma().submissionRevision.findFirst({ where: { submissionId: submission.id, ...(source.sourceRevisionId ? { id: source.sourceRevisionId } : submission.currentRevisionId ? { id: submission.currentRevisionId } : {}) }, orderBy: { revisionNumber: "desc" } });
    if (source.sourceRevisionId && !sourceRevision) {
      await getPrisma().aiPreReview.update({ where: { id: record.id }, data: { status: "CANCELLED", errorMessage: "The source revision is no longer available." } });
      return;
    }
    const sourceContext = sourceRevision ? { sourceRevisionId: sourceRevision.id, sourceRevisionNumber: sourceRevision.revisionNumber } : {};
    const { text: manuscriptText, truncated: manuscriptTruncated } = await loadManuscriptText({ id: submission.id, currentRevisionId: sourceRevision?.id ?? null });
    const relatedEvidence = await loadRelatedEvidence(submission);
    // Extraction and evidence retrieval can outlive project membership or archival.
    const beforeProvider = await preReviewUnavailableReason(await getPrisma().submission.findUnique({ where: { id: submission.id } }), record.requestedById);
    if (beforeProvider) {
      await getPrisma().aiPreReview.updateMany({ where: { id: record.id, status: "PROCESSING" }, data: { status: "CANCELLED", errorMessage: beforeProvider } });
      return;
    }
    const sharedScope = mentorReviewScopeView(sourceRevision?.reviewScope);
    const result = await aiReviewerClient.preReview({ document_scope: sharedScope.mode, shared_original_pages: sharedScope.pages, feedback_focus: [...(sharedScope.sections?.map(section => section.title) ?? []), ...(sharedScope.locator ? [sharedScope.locator] : [])], title: submission.title, abstract: submission.abstractText ?? undefined, submission_type: submission.submissionType ?? undefined, research_goal: submission.researchGoal ?? undefined, research_questions: submission.researchQuestions, claimed_gap: submission.claimedResearchGap ?? undefined, claimed_contribution: submission.claimedContribution ?? undefined, methodology: submission.methodology ?? undefined, ...(manuscriptText ? { manuscript_text: manuscriptText } : {}), related_evidence: relatedEvidence });
    const analysis = result.analysis;
    const scopedLimitations = sharedScope.mode === "EXCERPT" ? [...(analysis.limitations ?? []), "Only the selected PDF pages were analyzed; findings do not certify the complete manuscript."] : analysis.limitations;
    const limitations = manuscriptTruncated
      ? [...(scopedLimitations ?? []), "Tài liệu vượt quá giới hạn ký tự đầu vào AI (60.000 ký tự), nên hệ thống chỉ phân tích phần đầu và phần cuối bản thảo."]
      : scopedLimitations;
    const completed = await getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [record.requestedById]);
      await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submission.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${submission.projectId}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM ai_pre_reviews WHERE id = ${record.id}::uuid FOR UPDATE`;
      const current = await tx.aiPreReview.findUnique({ where: { id: record.id } });
      if (current?.status !== "PROCESSING") return null;
      const afterProvider = await preReviewUnavailableReason(await tx.submission.findUnique({ where: { id: submission.id } }), record.requestedById, tx);
      if (afterProvider) {
        await tx.aiPreReview.update({ where: { id: record.id }, data: { status: "CANCELLED", errorMessage: afterProvider } });
        return null;
      }
      const updated = await tx.aiPreReview.update({ where: { id: record.id }, data: { provider: result.provider, model: result.model, status: "COMPLETED", summary: analysis.summary, goalAlignment: analysis.goal_alignment as never, rqCoverage: analysis.rq_coverage as never, unsupportedClaims: analysis.unsupported_claims as never, citationIssues: analysis.citation_issues, contributionComparison: analysis.contribution_comparison, reviewFocusAreas: analysis.review_focus_areas, limitations, rawStructuredOutput: { ...analysis, limitations, ...sourceContext, truncated: manuscriptTruncated } as never, errorMessage: null, completedAt: new Date() } });
      // Only a fresh submission moves forward; one already under review or revised keeps its status.
      await tx.submission.updateMany({ where: { id: submission.id, status: "submitted" }, data: { status: "ready_for_review" } });
      return updated;
    });
    if (!completed) return;
    await auditService.log("submission.ai_pre_review.completed", { userId: record.requestedById, targetTableName: "ai_pre_reviews", targetRecordId: completed.id, details: { submissionId: submission.id, provider: result.provider, model: result.model } });
  },

  /** Final failure of a pre-review job: a safe message for the user; the raw error stays in the worker log. */
  async failAiPreReview(preReviewId: string, message = AI_PRE_REVIEW_FAILURE) {
    await getPrisma().aiPreReview.updateMany({ where: { id: preReviewId, status: { in: ["QUEUED", "PROCESSING"] } }, data: { status: "FAILED", errorMessage: message.slice(0, 1000) } });
  },

  async get(submissionInput: string, actorInput: string, actorRole: UserRole, projectInput?: string) {
    const actor = await resolveUser(actorInput);
    const submission = await getSubmissionOrThrow(submissionInput);
    if (projectInput) {
      const project = await getProjectForAccess(projectInput, actor.id, actorRole);
      if (submission.projectId !== project.id) throw AppError.notFound("Submission not found in this project");
    }
    const access = await assertSubmissionAccess(submission, actor.id, actorRole);
    return access === "blind" ? this.getReviewerView(submissionInput, actorInput, actorRole) : hydrateSubmission(submission);
  },

  async history(submissionInput: string, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    const access = await assertSubmissionAccess(submission, actor.id, actorRole); const prisma = getPrisma();
    const allowed = access === "blind" ? await accessibleReviewerRevisions(submission.id, actor.id) : undefined;
    const reviews = await prisma.humanReview.findMany({ where: { submissionId: submission.id, status: "SUBMITTED", ...(access === "blind" ? { reviewerId: actor.id } : {}) }, orderBy: [{ submittedAt: "asc" }, { roundNumber: "asc" }] });
    const assignments = await prisma.reviewerAssignment.findMany({ where: { submissionId: submission.id } });
    const visibleAssignments = access === "blind" ? assignments.filter((item) => item.reviewerId === actor.id) : assignments;
    const requests = await prisma.reviewRequest.findMany({ where: { submissionId: submission.id, ...(access === "blind" ? { id: { in: visibleAssignments.flatMap((item) => item.reviewRequestId ? [item.reviewRequestId] : []) } } : {}) }, orderBy: { createdAt: "desc" } });
    const users = await prisma.user.findMany({ where: { id: { in: [...new Set([...reviews.map((item) => item.reviewerId), ...visibleAssignments.map((item) => item.reviewerId)])] } }, select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true, role: true } });
    const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: actor.id, authenticatedViewer: true, db: prisma });
    const userMap = new Map(users.map((item) => [item.id, item.fullName]));
    const versions = await prisma.submissionRevision.findMany({ where: { submissionId: submission.id, ...(allowed ? { id: { in: [...allowed.keys()] } } : {}) }, orderBy: { revisionNumber: "desc" } });
    const reviewIds = reviews.map(review => review.id);
    const templateVersionIds = [...new Set(reviews.flatMap((review) => (review.templateVersionId ? [review.templateVersionId] : [])))];
    const [responses, revisionItems, templateVersions, templateCriteria] = await Promise.all([
      prisma.reviewResponse.findMany({ where: { reviewId: { in: reviewIds } } }),
      prisma.reviewRevisionItem.findMany({ where: { reviewId: { in: reviewIds } }, orderBy: { position: "asc" } }),
      templateVersionIds.length && typeof prisma.reviewTemplateVersion?.findMany === "function"
        ? prisma.reviewTemplateVersion.findMany({
            where: { id: { in: templateVersionIds } },
            select: { id: true, reviewMode: true },
          })
        : Promise.resolve([]),
      templateVersionIds.length && typeof prisma.reviewCriterion?.findMany === "function"
        ? prisma.reviewCriterion.findMany({
            where: { versionId: { in: templateVersionIds } },
            select: { id: true, versionId: true, key: true, label: true, weight: true },
          })
        : Promise.resolve([]),
    ]);
    const criterionIds = templateCriteria.map((c) => c.id);
    const performanceLevels =
      criterionIds.length && typeof prisma.reviewCriterionLevel?.findMany === "function"
        ? await prisma.reviewCriterionLevel.findMany({
            where: { criterionId: { in: criterionIds } },
            select: { criterionId: true, score: true },
          })
        : [];
    const maxScoreByCriterionId = new Map<string, number>();
    for (const level of performanceLevels) {
      if (level.score == null) continue;
      const prev = maxScoreByCriterionId.get(level.criterionId);
      if (prev === undefined || level.score > prev) maxScoreByCriterionId.set(level.criterionId, level.score);
    }
    const reviewModeByVersionId = new Map(templateVersions.map((tv) => [tv.id, tv.reviewMode]));
    const criterionByVersionAndKey = new Map(
      templateCriteria.map((c) => [
        `${c.versionId}:${c.key}`,
        { title: c.label, weight: c.weight, maxScore: maxScoreByCriterionId.get(c.id) ?? null },
      ]),
    );
    const revisionResponses = await prisma.reviewRevisionResponse.findMany({ where: { revisionItemId: { in: revisionItems.map(item => item.id) }, ...(access === "blind" ? { status: { not: "DRAFT" } } : {}) }, orderBy: { createdAt: "asc" } });
    const reviewDetails = reviews.map(review => ({
      id: review.id,
      reviewerId: review.reviewerId,
      reviewerName: access === "blind" ? "Your review" : userMap.get(review.reviewerId) ?? "Reviewer",
      ...(access === "blind" ? {} : avatarById.get(review.reviewerId) ? { reviewerAvatarUrl: avatarById.get(review.reviewerId) } : {}),
      reviewerAcademicRole: review.reviewerAcademicRole,
      revisionId: review.revisionId,
      roundNumber: review.roundNumber,
      templateVersionId: review.templateVersionId,
      reviewMode: review.templateVersionId ? reviewModeByVersionId.get(review.templateVersionId) ?? null : null,
      weightedScore: review.weightedScore,
      overallAssessment: review.overallAssessment,
      keyStrengths: review.keyStrengths,
      keyConcerns: review.keyConcerns,
      overallComment: review.overallComment,
      integrityChecks: sanitizeSharedIntegrityChecks((review as { integrityChecks?: unknown }).integrityChecks),
      submittedAt: review.submittedAt,
      requestId: assignments.find(item => item.id === review.assignmentId)?.reviewRequestId,
      responses: responses
        .filter(response => response.reviewId === review.id)
        .map(response => {
          const cleanKey = response.criterionKey.replace(/^rubric:/, "");
          const meta = review.templateVersionId
            ? criterionByVersionAndKey.get(`${review.templateVersionId}:${cleanKey}`) ??
              criterionByVersionAndKey.get(`${review.templateVersionId}:${response.criterionKey}`)
            : undefined;
          return {
            ...response,
            criterionTitle: meta?.title ?? null,
            weight: meta?.weight ?? null,
            maxScore: meta?.maxScore ?? null,
          };
        }),
      requiredRevisions: revisionItems
        .filter(item => item.reviewId === review.id)
        .map(item => {
          const decoded = decodeFeedbackItem(item);
          return {
            ...item,
            priority: decoded.priority,
            criterionKey: decoded.criterionKey ?? null,
            responses: revisionResponses.filter(response => response.revisionItemId === item.id),
          };
        }),
    }));
    const [project, author] = await Promise.all([
      prisma.project.findUniqueOrThrow({ where: { id: submission.projectId } }),
      prisma.submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId: submission.id, userId: actor.id } } }),
    ]);
    const writable = access === "full" && project.status !== "ARCHIVED";
    const sourceId = submission.sourceManuscriptId ?? submission.reviewSourceManuscriptId;
    const source = writable && sourceId ? await prisma.draftWorkspace.findFirst({ where: { id: sourceId, projectId: project.id, writingMode: "LATEX", archivedAt: null, deletedAt: null }, select: { id: true } }) : null;
    const sourceManuscriptWritable = Boolean(source && (project.ownerId === actor.id || await prisma.projectMember.count({ where: { projectId: project.id, userId: actor.id, status: "ACTIVE" } })));
    const assignmentByRequest = new Map(visibleAssignments.flatMap((item) => item.reviewRequestId ? [[item.reviewRequestId, item] as const] : []));
    const revisionNumbers = new Map(versions.map((item) => [item.id, item.revisionNumber]));
    const mentorRequestIds = new Set(requests.filter(r=>r.origin === "MENTOR_GUIDANCE").map(r=>r.id));
    const mentorAssignmentRow = [...assignments].reverse().find(a => a.anonymousCode.startsWith("mentor-") || (a.reviewRequestId && mentorRequestIds.has(a.reviewRequestId)));
    const mentorUserObj = mentorAssignmentRow ? users.find((u) => u.id === mentorAssignmentRow.reviewerId) : undefined;
    const mentorAvatars = mentorUserObj ? await resolveCanonicalAvatarMap([mentorUserObj], { viewerId: actor.id, authenticatedViewer: true, db: prisma }) : new Map<string, string | undefined>();
    const assignedMentor = mentorUserObj ? { id: publicDatabaseId(mentorUserObj), fullName: mentorUserObj.fullName, email: mentorUserObj.email ?? "", avatarUrl: mentorAvatars.get(mentorUserObj.id) ?? null, role: mentorUserObj.role ?? "MENTOR" } : null;
    let canProvideFeedback = project.status !== "ARCHIVED" && assignments.some(a=>a.reviewerId === actor.id && ["assigned","accepted"].includes(a.status));
    if (canProvideFeedback) {
      try { await assertPeerReviewer(actor.id); await assertMentorReviewAccess(prisma, submission.projectId, actor.id, submission.id); }
      catch { canProvideFeedback = false; }
    }
    return {
      sourceManuscriptId: sourceManuscriptWritable ? sourceId : undefined,
      sourceManuscriptWritable, canManage: await canManageSubmission(submission, actor.id, actorRole),
      canProvideFeedback,
      assignedMentor,
      canRunAiPreReview: writable && !AI_PRE_REVIEW_CLOSED_STATUSES.includes(submission.status) && Boolean(author || hasPermission(actorRole, "review:assign")),
      canSendMentorFeedback: writable && !["accepted", "rejected", "withdrawn"].includes(submission.status) && project.ownerId === actor.id,
      canRequestReview: writable && !["accepted", "rejected", "withdrawn"].includes(submission.status) && Boolean(submission.currentRevisionId) && project.ownerId === actor.id && actor.accountStatus === "ACTIVE" && Boolean(actor.emailVerifiedAt),
      reviewRequests: requests.flatMap((request) => {
        const assignment = assignmentByRequest.get(request.id);
        const revisionNumber = revisionNumbers.get(request.artifactRevisionId);
        if (!assignment || revisionNumber === undefined) return [];
        return [{
          id: request.id,
          reviewerId: access === "blind" ? undefined : assignment.reviewerId,
          reviewerName: access === "blind" ? "Your review" : userMap.get(assignment.reviewerId) ?? "Reviewer",
          status: request.status === "REQUESTED" && request.expiresAt && request.expiresAt <= new Date() ? "EXPIRED" : request.status,
          revisionNumber,
          revisionId: request.artifactRevisionId,
          origin: request.origin,
          directMentorDelivery: request.origin === "MENTOR_GUIDANCE" && Boolean(assignment.mentorAccessId),
          respondedAt: request.respondedAt?.toISOString(),
          createdAt: request.createdAt.toISOString(),
          updatedAt: request.updatedAt.toISOString(),
          dueAt: request.dueAt,
          canView: request.requesterId === actor.id || assignment.reviewerId === actor.id,
        }];
      }),
      openForReview: submission.openForReview, currentRevisionId: access === "blind" ? versions[0]?.id : submission.currentRevisionId, currentRevisionNumber: access === "blind" ? versions[0]?.revisionNumber : submission.currentRevisionNumber,
      latestReviewedRevisionId: versions.find((item) => reviews.some((review) => review.revisionId === item.id))?.id ?? null,
      versions: versions.map((item) => ({
        id: item.id,
        revisionNumber: item.revisionNumber,
        ...reviewDocumentView(item, Boolean(allowed?.get(item.id))),
        reviewScope: mentorReviewScopeView(item.reviewScope),
        checksumSha256: item.checksumSha256,
        sizeBytes: item.sizeBytes,
        originalFileName: access === "blind" ? null : item.originalFileName ?? null,
        sourceRevisionId: item.sourceRevisionId,
        responseToReview: item.responseToReview,
        createdAt: item.createdAt,
        hasPdf: Boolean(item.storageUri),
        reviews: reviewDetails.filter((review) => review.revisionId === item.id),
      })),
      contributions: [...new Set(reviews.map((item) => item.reviewerId))].map((reviewerId) => ({ reviewerId, name: userMap.get(reviewerId) ?? "Reviewer", type: "REVIEW", status: assignments.some((item) => item.reviewerId === reviewerId && item.status === "accepted" && item.decision?.includes("revision")) ? "FOLLOWING_REVISION" : assignments.some((item) => item.reviewerId === reviewerId && ["assigned", "accepted"].includes(item.status)) ? "IN_REVIEW" : "COMPLETED", rounds: reviewDetails.filter((item) => item.reviewerId === reviewerId).map((item) => ({ reviewId: item.id, revisionId: item.revisionId, roundNumber: item.roundNumber, submittedAt: item.submittedAt, academicRole: item.reviewerAcademicRole })) })),
    };
  },

  async setOpenForReview(submissionInput: string, enabled: boolean, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    if (!await canManageSubmission(submission, actor.id, actorRole)) throw AppError.forbidden();
    await getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [actor.id]);
      await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submission.id}::uuid FOR UPDATE`;
      const live = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${live.projectId}::uuid FOR SHARE`;
      const project = await tx.project.findUniqueOrThrow({ where: { id: live.projectId } });
      if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
      if (!await canManageSubmission(live, actor.id, actorRole, tx)) throw AppError.forbidden();
      if (enabled && ["accepted", "rejected", "withdrawn"].includes(live.status)) throw AppError.conflict("This research no longer accepts reviews");
      await tx.submission.update({ where: { id: submission.id }, data: { openForReview: enabled } });
    });
    await auditService.log("submission.open_review.changed", { userId: actor.id, targetTableName: "submissions", targetRecordId: submission.id, details: { enabled } });
  },

  async createVersion(submissionInput: string, input: { content?: string; sourceRevisionId?: string; expectedRevisionNumber: number; summary: string }, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    if (!await canManageSubmission(submission, actor.id, actorRole)) throw AppError.forbidden();
    const revision = await getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [actor.id]);
      await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submission.id}::uuid FOR UPDATE`;
      const live = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${live.projectId}::uuid FOR SHARE`;
      const project = await tx.project.findUniqueOrThrow({ where: { id: live.projectId } });
      if (project.status === "ARCHIVED" || ["accepted", "rejected", "withdrawn"].includes(live.status)) throw AppError.conflict("Research is read-only");
      if (!await canManageSubmission(live, actor.id, actorRole, tx)) throw AppError.forbidden();
      if (live.currentRevisionNumber !== input.expectedRevisionNumber) throw AppError.conflict("A newer version exists. Refresh before saving.");
      const source = input.sourceRevisionId ? await tx.submissionRevision.findFirst({ where: { ...idWhere(input.sourceRevisionId), submissionId: submission.id } }) : null;
      if (input.sourceRevisionId && !source) throw AppError.notFound("Source revision not found");
      if (live.reviewScopeKey && (input.content !== undefined || !source)) throw AppError.badRequest("Use the scoped mentor submission flow for excerpt revisions.");
      const content = input.content ?? source?.contentSnapshot;
      if (!content && !source?.storageUri) throw AppError.badRequest("Provide Markdown content or an existing revision to restore");
      const created = await tx.submissionRevision.create({ data: { submissionId: live.id, revisionNumber: live.currentRevisionNumber + 1, uploadedById: actor.id, sourceRevisionId: source?.id ?? live.currentRevisionId, responseToReview: input.summary,
        contentSnapshot: content, contentType: input.content !== undefined ? "MARKDOWN" : source?.contentType ?? "MARKDOWN", storageUri: input.content !== undefined ? null : source?.storageUri, manuscriptSnapshotId: input.content !== undefined ? null : source?.manuscriptSnapshotId,
        reviewScope: source?.reviewScope ?? undefined,
        attributionCheckId: input.content !== undefined ? null : source?.attributionCheckId, integrityReportId: input.content !== undefined ? null : source?.integrityReportId,
        checksumSha256: content ? crypto.createHash("sha256").update(content).digest("hex") : source?.checksumSha256, sizeBytes: content ? Buffer.byteLength(content) : source?.sizeBytes ?? 0, originalFileName: input.content !== undefined ? null : source?.originalFileName,
      } });
      await tx.submission.update({ where: { id: live.id }, data: { currentRevisionId: created.id, currentRevisionNumber: created.revisionNumber, status: "revised" } });
      await refreshSubmissionReviewStatus(tx, live.id);
      if (typeof tx.projectTask?.updateMany === "function") await syncRevisionWithMentorWorkflow(tx, live, created, actor.id);
      return created;
    });
    await auditService.log("submission.version.created", { userId: actor.id, targetTableName: "submission_revisions", targetRecordId: revision.id, details: { submissionId: submission.id, sourceRevisionId: revision.sourceRevisionId } });
    return revisionDto(revision);
  },

  async addRevision(submissionInput: string, responseToReview: string | undefined, file: UploadedPdf, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    if (submission.reviewScopeKey) throw AppError.badRequest("Use the scoped mentor submission flow for excerpt revisions.");
    if (!(await canManageSubmission(submission, actor.id, actorRole))) throw AppError.forbidden();
    if (["accepted", "rejected", "withdrawn"].includes(submission.status)) throw AppError.conflict("This submission no longer accepts revisions");
    const { checksumSha256, stored } = await persistFile(file); const nextRevision = submission.currentRevisionNumber + 1;
    try {
      const result = await getPrisma().$transaction(async (tx) => {
        await lockProjectAccounts(tx, [actor.id]);
        await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submission.id}::uuid FOR UPDATE`;
        const live = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${live.projectId}::uuid FOR SHARE`;
        const project = await tx.project.findUniqueOrThrow({ where: { id: live.projectId } });
        if (project.status === "ARCHIVED" || ["accepted", "rejected", "withdrawn"].includes(live.status) || live.currentRevisionNumber !== submission.currentRevisionNumber) throw AppError.conflict("The research is read-only or its version changed; refresh before uploading");
        if (!await canManageSubmission(live, actor.id, actorRole, tx)) throw AppError.forbidden();
        const revision = await tx.submissionRevision.create({ data: { sourceRevisionId: submission.currentRevisionId, submissionId: submission.id, revisionNumber: nextRevision, uploadedById: actor.id, responseToReview, storageUri: stored.uri, checksumSha256, sizeBytes: file.size, originalFileName: file.originalname } });
        const changed = await tx.submission.updateMany({ where: { id: submission.id, currentRevisionNumber: submission.currentRevisionNumber }, data: { currentRevisionId: revision.id, currentRevisionNumber: { increment: 1 }, status: "revised" } });
        if (!changed.count) throw AppError.conflict("Another revision was uploaded at the same time; retry the request");
        await refreshSubmissionReviewStatus(tx, submission.id);
        if (typeof tx.projectTask?.updateMany === "function") await syncRevisionWithMentorWorkflow(tx, live, revision, actor.id);
        const updated = await tx.submission.findUniqueOrThrow({ where: { id: submission.id } });
        return { submission: updated, revision };
      }, { isolationLevel: "Serializable" });
      await auditService.log("submission.revision.created", { userId: actor.id, targetTableName: "submission_revisions", targetRecordId: result.revision.id, details: { submissionId: submission.id, revisionNumber: nextRevision, checksumSha256 } }); return { submission: submissionDto(result.submission), revision: revisionDto(result.revision) };
    } catch (error) { await pdfStorageService.deletePdf(stored.uri).catch(() => undefined); if (isUniqueViolation(error)) throw AppError.conflict("Another revision was uploaded at the same time; retry the request"); throw error; }
  },

  async listRevisions(submissionInput: string, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput);
    const submission = await getSubmissionOrThrow(submissionInput);
    const access = await assertSubmissionAccess(submission, actor.id, actorRole);
    const allowed = access === "blind" ? await accessibleReviewerRevisions(submission.id, actor.id) : undefined;
    const rows = await getPrisma().submissionRevision.findMany({ where: { submissionId: submission.id, ...(allowed ? { id: { in: [...allowed.keys()] } } : {}) }, orderBy: { revisionNumber: "desc" } });
    return rows.map(row => {
      const dto = revisionDto(row);
      if (!allowed) return dto;
      const { uploadedById: _uploadedById, uploadedBy: _uploadedBy, originalFileName: _originalFileName, ...safe } = dto;
      return { ...safe, ...reviewDocumentView(row, Boolean(allowed.get(row.id))) };
    });
  },

  async resolveDownload(submissionInput: string, revisionInput: string, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput), submission = await getSubmissionOrThrow(submissionInput);
    const access = await assertSubmissionAccess(submission, actor.id, actorRole);
    const allowed = access === "blind" ? await accessibleRevisionIds(submission.id, actor.id) : undefined;
    const revision = await getPrisma().submissionRevision.findFirst({ where: { ...idWhere(revisionInput), submissionId: submission.id, ...(allowed ? { AND: { id: { in: allowed } } } : {}) } });
    if (!revision) throw AppError.notFound("Submission revision not found");
    if (!revision.storageUri) throw AppError.badRequest("This artifact revision is displayed in LumiGap and has no PDF download");
    await researchLedgerService.record({ projectId: submission.projectId, actorId: actor.id, eventType: "SUBMISSION_REVISION_DOWNLOADED", resourceKind: "SUBMISSION_REVISION", resourceId: revision.id, checksumSha256: revision.checksumSha256 ?? null, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { submissionId: submission.id, revisionNumber: revision.revisionNumber, accessMode: access } });
    const filename = "submission-revision-" + revision.revisionNumber + ".pdf";
    if (access === "blind") {
      // A reviewer receives bytes, never a reusable storage capability. The
      // existing bounded reader validates remote PDF responses and public DNS.
      let content: Buffer;
      try { content = await readStoredPdf(revision.storageUri); }
      catch { throw AppError.notFound("Submission file is not available"); }
      // Storage can be slow: a revoked assignment must not authorize a response
      // using the permission check made before the storage request.
      const currentAccess = await assertSubmissionAccess(await getSubmissionOrThrow(submission.id), actor.id, actorRole);
      if (currentAccess === "blind" && !(await accessibleRevisionIds(submission.id, actor.id)).includes(revision.id)) throw AppError.notFound("Submission revision not found");
      return { kind: "buffer" as const, content, filename };
    }
    const signedUrl = await pdfStorageService.getSignedDownloadUrl(revision.storageUri);
    if (signedUrl) return { kind: "redirect" as const, url: signedUrl };
    const localPath = pdfStorageService.resolveLocalPath(revision.storageUri);
    if (!localPath) throw AppError.notFound("Submission file is not available");
    return { kind: "local" as const, path: localPath, filename };
  },

  async assignReviewer(_submissionInput: string, _input: { reviewerId: string; dueAt?: Date; enforceInstitutionConflict?: boolean }, _actorInput: string) {
    throw AppError.conflict("Use an Academic Review Request; new direct Admin assignments are disabled");
  },

  async listAssignments(submissionInput: string) { const submission = await getSubmissionOrThrow(submissionInput); const prisma = getPrisma(); const rows = await prisma.reviewerAssignment.findMany({ where: { submissionId: submission.id }, orderBy: { createdAt: "desc" } }); const users = await prisma.user.findMany({ where: { id: { in: rows.map((row) => row.reviewerId) } }, select: { id: true, legacyMongoId: true, fullName: true, email: true, institution: true, role: true } }); const map = new Map(users.map((user) => [user.id, { ...user, id: publicDatabaseId(user) }])); return rows.map((row) => ({ ...row, id: publicDatabaseId(row), reviewerId: map.get(row.reviewerId) })); },

  async listMyAssignments(reviewerInput: string) {
    const reviewer = await resolveUser(reviewerInput);
    const prisma = getPrisma();
    const rows = await visibleMentorReviewAssignments(
      prisma,
      await prisma.reviewerAssignment.findMany({ where: { reviewerId: reviewer.id, status: { not: "cancelled" } }, orderBy: { createdAt: "desc" } }),
    );
    const submissions = await prisma.submission.findMany({ where: { id: { in: rows.map(row => row.submissionId) } }, select: { id: true, legacyMongoId: true, title: true, submissionType: true, projectId: true, status: true } });
    const map = new Map(submissions.map(row => [row.id, { ...row, id: publicDatabaseId(row), _id: publicDatabaseId(row) }]));
    return rows.filter(row => map.has(row.submissionId)).map(row => ({ ...row, id: publicDatabaseId(row), submissionId: map.get(row.submissionId) }));
  },

  async updateAssignment(submissionInput: string, assignmentInput: string, input: { status: "accepted" | "declined" | "completed" | "cancelled"; reviewText?: string }, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput); const assignment = await getPrisma().reviewerAssignment.findFirst({ where: { ...idWhere(assignmentInput), submissionId: submission.id } }); if (!assignment) throw AppError.notFound("Reviewer assignment not found");
    if (assignment.reviewerId !== actor.id && !hasPermission(actorRole, "review:assign")) throw AppError.forbidden();
    if (input.status === "completed") throw AppError.conflict("Submit a structured review in the review workspace to complete this assignment");
    if (!assignment.reviewRequestId) throw AppError.conflict("Legacy assignment requires migration to a review request");
    if (input.status === "accepted") await reviewRequestService.accept(assignment.reviewRequestId, actorInput);
    else if (input.status === "declined") await reviewRequestService.decline(assignment.reviewRequestId, actorInput, input.reviewText);
    else {
      if (!hasPermission(actorRole, "review:assign")) throw AppError.forbidden();
      await getPrisma().$transaction(async (tx) => {
        await lockReviewerAndSubmission(tx, assignment.reviewerId, submission.id);
        const live = await tx.reviewRequest.findUniqueOrThrow({ where: { id: assignment.reviewRequestId! } });
        if (!["REQUESTED", "ACCEPTED"].includes(live.status)) throw AppError.conflict("This request can no longer be cancelled");
        await tx.reviewRequest.update({ where: { id: live.id }, data: { status: "CANCELLED" } });
        await tx.reviewerAssignment.update({ where: { id: assignment.id }, data: { status: "cancelled" } });
        await refreshSubmissionReviewStatus(tx, submission.id);
      });
    }
    await auditService.log("submission.review.updated", { userId: actor.id, targetTableName: "reviewer_assignments", targetRecordId: assignment.id, details: { submissionId: submission.id, status: input.status } });
    return getPrisma().reviewerAssignment.findUniqueOrThrow({ where: { id: assignment.id } });
  },



  async prepareMentorReview(submissionInput: string, actorInput: string) {
    return reviewRequestService.prepareMentorReview(submissionInput, actorInput);
  },

  /** Preserve legacy feedback as a canonical draft; only the complete template can be submitted. */
  async submitFeedback(submissionInput: string, input: {
    result: "FEEDBACK_GIVEN" | "REVISION_REQUESTED" | "READY_TO_ADVANCE"; overallComment: string;
    paragraphComments?: Array<{criterionKey?:string;comment:string;evidence?:string}>;
    rubricScores?: Array<{criterionKey:string;score?:number;assessment?:string;comment?:string}>;
    requestedInformation?:string;
  }, actorInput: string, _actorRole: UserRole) {
    await assertPeerReviewer(actorInput);
    const prepared = await reviewRequestService.prepareMentorReview(submissionInput, actorInput);
    const workspace = await reviewService.getReview(prepared.assignmentId, actorInput);
    // Legacy criteria do not correspond one-to-one to the published rubric. Keep
    // their exact values as attributed notes, never invent new rubric selections.
    const legacyNotes = [
      ...(input.paragraphComments ?? []).map(item=>`[Legacy paragraph feedback${item.criterionKey ? ": "+item.criterionKey : ""}] ${item.comment}${item.evidence ? "\nReference supplied by reviewer: "+item.evidence : ""}`),
      ...(input.rubricScores ?? []).map(item=>`[Legacy criterion: ${item.criterionKey}] ${item.score ?? item.assessment ?? "Unassessed"}${item.comment ? "\n"+item.comment : ""}`),
      ...(input.requestedInformation ? ["Requested clarification: "+input.requestedInformation] : []),
    ];
    if (workspace.review?.status === "DRAFT" && (workspace.responses.length || Object.keys(workspace.review.integrityChecks ?? {}).length)) throw AppError.conflict("Continue the existing structured draft in the review workspace",prepared);
    const saved = await reviewService.saveReview(prepared.assignmentId, actorInput, {
      expectedRevisionId:workspace.artifactRevision!.id,expectedRoundNumber:workspace.roundNumber,
      overallComment:[input.overallComment,...legacyNotes].join("\n\n"),
      overallAssessment:input.result === "READY_TO_ADVANCE" ? "STRONG" : input.result === "REVISION_REQUESTED" ? "MAJOR_REVISION" : undefined,
      integrityChecks:{},
      responses:[],
      requiredRevisions:workspace.requiredRevisions.map(item=>({priority:item.priority as "MINOR"|"MAJOR",description:item.description,criterionKey:item.criterionKey ?? undefined,locator:item.locator ?? undefined,quotation:item.quotation ?? undefined})),
    },false);
    return {success:true,...prepared,reviewId:saved.review.id,submitted:false,requiresCompletion:true,message:"Feedback saved as a draft. Complete the published rubric and integrity checklist in the review workspace before submitting."};
  },

  async listActiveMentors(projectInput: string, actorInput: string) {
    const actor = await resolveUser(actorInput);
    const project = await getProjectForAccess(projectInput, actor.id, "USER");
    const prisma = getPrisma();
    const relationships = await prisma.mentorRelationship.findMany({
      where: { projectId: project.id, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
    });
    let activeRelationships = relationships;
    if (relationships.length && typeof prisma.mentorAccess?.findMany === "function") {
      const validIds = new Set<string>();
      for (const rel of relationships) {
        try {
          await acceptedMentorReviewPolicy(prisma, project.id, rel.mentorUserId);
          validIds.add(rel.mentorUserId);
        } catch {
          // Exclude mentors whose access policy was revoked, expired, or unverified.
        }
      }
      activeRelationships = relationships.filter((r) => validIds.has(r.mentorUserId));
    }
    const users = await prisma.user.findMany({
      where: { id: { in: activeRelationships.map((r) => r.mentorUserId) } },
      select: { id: true, legacyMongoId: true, fullName: true, email: true, institution: true, avatarUrl: true },
    });
    const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: actor.id, authenticatedViewer: true, db: prisma });
    const userMap = new Map(users.map((u) => [u.id, u]));
    return activeRelationships.flatMap((rel) => {
      const u = userMap.get(rel.mentorUserId);
      if (!u) return [];
      return [{
        id: publicDatabaseId(u),
        canonicalId: u.id,
        fullName: u.fullName,
        email: u.email,
        institution: u.institution,
        avatarUrl: avatarById.get(u.id) ?? null,
        mentorRole: rel.mentorRole,
      }];
    });
  },

  async getReviewerView(submissionInput: string, actorInput: string, actorRole: UserRole) {
    const actor = await resolveUser(actorInput); const submission = await getSubmissionOrThrow(submissionInput);
    const access = await assertSubmissionAccess(submission, actor.id, actorRole);
    const allowed = access === "blind" ? await accessibleRevisionIds(submission.id, actor.id) : undefined;
    const revisions = await getPrisma().submissionRevision.findMany({ where: { submissionId: submission.id, ...(allowed ? { id: { in: allowed } } : {}) }, orderBy: { revisionNumber: "desc" }, select: { id: true, legacyMongoId: true, revisionNumber: true, contentType: true, responseToReview: true, checksumSha256: true, sizeBytes: true, createdAt: true } });
    return { id: publicDatabaseId(submission), _id: publicDatabaseId(submission), title: submission.title, abstract: submission.abstractText, status: submission.status, currentRevisionNumber: access === "blind" ? revisions[0]?.revisionNumber : submission.currentRevisionNumber, revisions: revisions.map((row) => ({ ...row, id: publicDatabaseId(row), _id: publicDatabaseId(row) })), doubleBlind: false };
  },
};
