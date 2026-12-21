import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { capabilityService } from "../authorization/capability.service.js";
import { eligiblePeerReviewer, submissionReviewStatus } from "./academic-review.rules.js";
import { reviewCapacityIssue } from "./review.rules.js";
import { acceptedMentorReviewPolicy } from "./mentor-review-access.js";

export async function assertPeerReviewer(input: string) {
  const parsed = parseDatabaseId(input);
  if (!parsed) throw AppError.unauthorized();
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value } });
  if (!user || !user.isActive || user.accountStatus !== "ACTIVE") throw AppError.forbidden("An active reviewer account is required");
  const profile = await prisma.academicProfile.findUnique({ where: { userId: user.id } });
  if (profile?.academicRestrictionCaseId || !user.emailVerifiedAt || profile?.positionStatus !== "VERIFIED" || !eligiblePeerReviewer(profile?.academicRole, profile?.roleVerificationStatus)) {
    throw AppError.forbidden("Formal Academic Review requires a verified Lecturer position and an explicit assignment.");
  }
  let capabilities = await capabilityService.list(user.id);
  if (!capabilities.includes("STRUCTURED_REVIEW")) capabilities = await capabilityService.evaluate(user.id);
  if (!capabilities.includes("STRUCTURED_REVIEW")) throw AppError.forbidden("Peer-review capability is required");
  return { user, profile: profile! };
}

/** Locks must always be acquired reviewer first, then submission. */
export async function lockReviewerAndSubmission(tx: Prisma.TransactionClient, reviewerId: string, submissionId: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${reviewerId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submissionId}::uuid FOR UPDATE`;
}

export async function assertReviewerInTransaction(tx: Prisma.TransactionClient, reviewerId: string) {
  await tx.$queryRaw`SELECT user_id FROM academic_profiles WHERE user_id = ${reviewerId}::uuid FOR SHARE`;
  const [user, profile] = await Promise.all([
    tx.user.findUnique({ where: { id: reviewerId } }),
    tx.academicProfile.findUnique({ where: { userId: reviewerId } }),
  ]);
  if (profile?.academicRestrictionCaseId || !user?.isActive || user.accountStatus !== "ACTIVE" || (!user.emailVerifiedAt || profile?.positionStatus !== "VERIFIED" || !eligiblePeerReviewer(profile?.academicRole, profile?.roleVerificationStatus))) throw AppError.forbidden("An active, email-verified Lecturer with verified position is required");
  if (!(await mailboxPolicyForUser(reviewerId, tx)).primaryTrusted) throw new AppError(403, "EMAIL_REVERIFICATION_REQUIRED", "Confirm your login mailbox before using formal academic capabilities.", { statusUrl: "/settings/security" });
  return profile!;
}

/**
 * Counts active review assignments that currently require the reviewer's attention.
 * Excludes items waiting on the author/team (`REVISION_REQUESTED`), expired invitations,
 * terminal requests/submissions, and deleted/archived/completed projects.
 */
export async function countActiveReviewWorkload(
  db: Prisma.TransactionClient | ReturnType<typeof getPrisma>,
  reviewerId: string,
  excludeAssignmentId?: string,
): Promise<number> {
  const excludeSql = excludeAssignmentId
    ? Prisma.sql`AND a.id <> ${excludeAssignmentId}::uuid`
    : Prisma.empty;
  const [row] = await db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
    SELECT COUNT(*)::bigint AS count
    FROM reviewer_assignments a
    LEFT JOIN review_requests r ON r.id = a.review_request_id
    LEFT JOIN submissions s ON s.id = a.submission_id
    LEFT JOIN projects p ON p.id = s.project_id
    WHERE a.reviewer_id = ${reviewerId}::uuid
      AND a.status IN ('assigned', 'accepted')
      ${excludeSql}
      AND (
        a.review_request_id IS NULL
        OR (
          r.origin <> 'MENTOR_GUIDANCE'
          AND r.status IN ('REQUESTED', 'ACCEPTED', 'IN_REVIEW', 'SUBMITTED', 'RESUBMITTED')
          AND (r.status <> 'REQUESTED' OR r.expires_at IS NULL OR r.expires_at > NOW())
        )
      )
      AND (s.id IS NULL OR s.status NOT IN ('withdrawn', 'accepted', 'rejected'))
      AND (p.id IS NULL OR (p.deleted_at IS NULL AND p.status NOT IN ('ARCHIVED', 'COMPLETED')))
  `);
  return Number(row?.count ?? 0);
}

export async function assertReviewAdmission(tx: Prisma.TransactionClient, submissionId: string, reviewerId: string, options: { excludeAssignmentId?: string; requireAvailable?: boolean; mentorGuidance?: boolean } = {}) {
  await assertReviewerInTransaction(tx, reviewerId);
  const submission = await tx.submission.findUniqueOrThrow({ where: { id: submissionId } });
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${submission.projectId}::uuid FOR UPDATE`;
  const [author, declared, conflict, project, member, pastPeriod, pastOrActiveMentor, duplicate, profile, workload] = await Promise.all([
    tx.submissionAuthor.findUnique({ where: { submissionId_userId: { submissionId, userId: reviewerId } } }),
    tx.submissionDeclaredConflict.findUnique({ where: { submissionId_userId: { submissionId, userId: reviewerId } } }),
    tx.reviewConflict.findUnique({ where: { submissionId_reviewerId: { submissionId, reviewerId } } }),
    tx.project.findUniqueOrThrow({ where: { id: submission.projectId } }),
    tx.projectMember.findFirst({ where: { projectId: submission.projectId, userId: reviewerId, status: { in: ["ACTIVE", "REMOVED", "LEFT"] } } }),
    tx.projectMembershipPeriod.findFirst({ where: { projectId: submission.projectId, userId: reviewerId }, select: { id: true } }),
    tx.mentorRelationship.findFirst({ where: { projectId: submission.projectId, mentorUserId: reviewerId, status: { in: ["ACTIVE", "ENDED"] } }, select: { status: true } }),
    tx.reviewerAssignment.findFirst({ where: { submissionId, reviewerId, status: { in: ["assigned", "accepted"] }, ...(options.excludeAssignmentId ? { id: { not: options.excludeAssignmentId } } : {}) } }),
    tx.academicProfile.findUnique({ where: { userId: reviewerId } }),
    options.mentorGuidance ? Promise.resolve(0) : countActiveReviewWorkload(tx, reviewerId, options.excludeAssignmentId),
  ]);
  if (["ARCHIVED", "COMPLETED"].includes(project.status) || Boolean(project.deletedAt) || ["withdrawn", "accepted", "rejected"].includes(submission.status)) throw AppError.conflict("This research no longer accepts reviews");
  if (!options.mentorGuidance && pastOrActiveMentor?.status === "ACTIVE") throw AppError.conflict("Use the assigned mentor guidance workflow for an active project mentor");
  if (!options.mentorGuidance && pastOrActiveMentor?.status === "ENDED") throw AppError.conflict("Former project mentors have a conflict of interest and cannot serve as independent peer reviewers");
  if (submission.createdById === reviewerId || author || declared || project.ownerId === reviewerId || member || pastPeriod || (conflict && ["DECLARED", "SYSTEM_DETECTED", "BLOCKED"].includes(conflict.status))) {
    throw AppError.conflict("Authors, current or former project contributors and reviewers with a declared conflict cannot review this research");
  }
  if (duplicate) throw AppError.conflict("This reviewer already has an active assignment for this research");
  if (options.mentorGuidance) await acceptedMentorReviewPolicy(tx, submission.projectId, reviewerId);
  if (profile?.positionStatus !== "VERIFIED" || !eligiblePeerReviewer(profile?.academicRole, profile?.roleVerificationStatus)) throw AppError.forbidden("Lecturer position verification is required");
  if (!options.mentorGuidance) {
    const availability = profile?.reviewAvailability as { enabled?: boolean; maximumActiveReviews?: number; temporarilyUnavailableUntil?: string } | null;
    const issue = reviewCapacityIssue({ availableForReview: options.requireAvailable ? availability?.enabled === true : true,
      maximumActiveReviews: availability?.maximumActiveReviews ?? 3, activeReviewCount: workload,
      temporarilyUnavailableUntil: availability?.temporarilyUnavailableUntil, acceptedFields: [], acceptedTopics: [], acceptedSubmissionTypes: [], autoRecommendationEnabled: true });
    if (issue) throw AppError.conflict(issue);
  }
  return submission;
}

export async function refreshSubmissionReviewStatus(tx: Prisma.TransactionClient, submissionId: string) {
  const submission = await tx.submission.findUniqueOrThrow({ where: { id: submissionId } });
  if (["withdrawn", "rejected", "accepted"].includes(submission.status)) return;
  const assignments = await tx.reviewerAssignment.findMany({ where: { submissionId } });
  const requests = await tx.reviewRequest.findMany({ where: { submissionId } });
  const statuses = new Map(requests.map((request) => [request.id, request.status]));
  let status = submissionReviewStatus(assignments.map((assignment) => ({ ...assignment, requestStatus: assignment.reviewRequestId ? statuses.get(assignment.reviewRequestId) : null })));
  if (status === "completed" && !await tx.humanReview.findFirst({ where: { submissionId, revisionId: submission.currentRevisionId ?? "", status: "SUBMITTED" } })) status = "revised";
  await tx.submission.update({ where: { id: submissionId }, data: { status } });
}

export async function defaultPeerReviewTemplate(tx: Prisma.TransactionClient, submissionType: string | null) {
  const templates = await tx.reviewTemplate.findMany({ where: { source: "SYSTEM", status: "PUBLISHED", active: true, activeVersionId: { not: null } }, orderBy: { createdAt: "asc" } });
  const template = templates.find((item) => item.name.startsWith("LumiGap Scientific Manuscript Review Rubric") && (item.artifactType === submissionType || item.submissionType === submissionType))
    ?? templates.find((item) => item.artifactType === submissionType || item.submissionType === submissionType)
    ?? templates.find((item) => !item.artifactType && !item.submissionType)
    ?? ([null, "THESIS_DRAFT", "SOFTWARE_RESEARCH_PROJECT"].includes(submissionType) ? templates.find((item) => item.submissionType === "RESEARCH_PAPER") : undefined);
  const version = template?.activeVersionId ? await tx.reviewTemplateVersion.findUnique({ where: { id: template.activeVersionId } }) : null;
  if (!version || version.status !== "PUBLISHED") throw AppError.conflict("Publish a suitable system review template before assigning reviewers");
  return version;
}
