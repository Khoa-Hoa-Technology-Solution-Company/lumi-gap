import type { MentorAccess, MentorRelationship, Prisma, Project } from "../../generated/prisma/client.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { refreshSubmissionReviewStatus } from "../reviews/peer-review-access.js";
import { closeAcceptedApplication } from "./mentorship-application-context.js";
import { mentorshipNotification } from "./mentorship-notifications.js";

export type MentorOffboardingDb = Prisma.TransactionClient;

export interface MentorOffboardingSummary {
  relationship: MentorRelationship;
  access: MentorAccess | null;
  alreadyEnded: boolean;
  cancelledReviewRequestCount: number;
  unassignedTaskCount: number;
  revokedShareCount: number;
  withdrawnAgreementCount: number;
}

export interface MentorOffboardingImpact {
  relationshipId: string;
  mentorUserId: string;
  pendingReviewRequests: number;
  unrespondedProgressReports: number;
  pendingTaskProposals: number;
  openAssignedTasks: number;
  activeSharesCount: number;
  permissionsToRevoke: string[];
}

/**
 * Compute real database impact summary before ending a mentorship relationship.
 * Never returns fabricated counts; callers still re-verify live state inside the termination transaction.
 */
export async function buildMentorOffboardingImpact(
  tx: MentorOffboardingDb,
  projectId: string,
  relationshipId: string,
  mentorUserId: string,
): Promise<MentorOffboardingImpact> {
  const access = await tx.mentorAccess.findUnique({ where: { relationshipId } });
  const submissions = await tx.submission.findMany({
    where: { projectId },
    select: { id: true },
  });
  const submissionIds = submissions.map(s => s.id);

  const [
    pendingAssignments,
    unrespondedProgressReports,
    pendingProposals,
    openAssignedTasks,
    activeResourceShares,
    activePlanShares,
  ] = await Promise.all([
    submissionIds.length
      ? tx.reviewerAssignment.count({
          where: {
            submissionId: { in: submissionIds },
            reviewerId: mentorUserId,
            status: { in: ["assigned", "accepted"] },
            OR: [
              ...(access ? [{ mentorAccessId: access.id }] : []),
              { anonymousCode: { startsWith: "mentor-" } },
            ],
          },
        })
      : Promise.resolve(0),
    access
      ? tx.mentorFeedback.count({
          where: {
            projectId,
            accessId: access.id,
            kind: "CHECK_IN",
            replyToId: null,
            status: "PENDING",
          },
        })
      : Promise.resolve(0),
    access
      ? tx.mentorFeedback.count({
          where: {
            projectId,
            accessId: access.id,
            authorId: mentorUserId,
            status: "PENDING",
            kind: { in: ["SUGGESTION", "REVISION_ITEM"] },
          },
        })
      : Promise.resolve(0),
    tx.projectTask.count({
      where: {
        projectId,
        assigneeId: mentorUserId,
        deletedAt: null,
        status: { not: "DONE" },
      },
    }),
    access
      ? tx.mentorResourceShare.count({
          where: { projectId, accessId: access.id, revokedAt: null },
        })
      : Promise.resolve(0),
    tx.planShare.count({
      where: { projectId, relationshipId, revokedAt: null },
    }),
  ]);

  return {
    relationshipId,
    mentorUserId,
    pendingReviewRequests: pendingAssignments,
    unrespondedProgressReports,
    pendingTaskProposals: pendingProposals,
    openAssignedTasks,
    activeSharesCount: activeResourceShares + activePlanShares,
    permissionsToRevoke: access && !access.revokedAt ? [...access.permissions] : [],
  };
}

/**
 * Canonical transactional termination of a mentorship relationship.
 * Shared by BOTH `projectMentorshipService.end()` and `mentorAccessService.revoke()` so
 * ending a relationship produces identical, idempotent, audited side effects regardless of entry route.
 *
 * Caller MUST hold deterministic locks on `users` (`[actorId, mentorUserId, ownerId]`) and `projects`.
 */
export async function terminateMentorRelationshipTx(params: {
  tx: MentorOffboardingDb;
  project: Project;
  relationship: MentorRelationship;
  access: MentorAccess | null;
  actorId: string;
  reason?: string | null;
}): Promise<MentorOffboardingSummary> {
  const { tx, project, relationship, actorId } = params;
  const now = new Date();
  const cleanReason = params.reason?.trim() ? params.reason.trim().slice(0, 1000) : null;

  if (relationship.status === "ENDED" && (!params.access || params.access.revokedAt !== null)) {
    return {
      relationship,
      access: params.access,
      alreadyEnded: true,
      cancelledReviewRequestCount: 0,
      unassignedTaskCount: 0,
      revokedShareCount: 0,
      withdrawnAgreementCount: 0,
    };
  }

  const endedAt = new Date(Math.max(now.getTime(), relationship.startedAt.getTime()));
  const updatedRelationship =
    relationship.status === "ENDED"
      ? relationship
      : await tx.mentorRelationship.update({
          where: { id: relationship.id },
          data: {
            status: "ENDED",
            endedAt,
            endedById: actorId,
            endReason: cleanReason ?? relationship.endReason ?? undefined,
          },
        });

  const source = await tx.mentorshipRequest.findUnique({ where: { id: relationship.sourceRequestId } });
  if (source) {
    await closeAcceptedApplication(tx, source, actorId, relationship.id);
  }

  let updatedAccess = params.access;
  if (updatedAccess && !updatedAccess.revokedAt) {
    updatedAccess = await tx.mentorAccess.update({
      where: { id: updatedAccess.id },
      data: { revokedAt: now, version: { increment: 1 } },
    });
    await tx.mentorAccessEvent.create({
      data: {
        projectId: project.id,
        accessId: updatedAccess.id,
        actorId,
        type: "ACCESS_REVOKED",
        details: { reason: cleanReason ?? "Kết thúc cố vấn" },
      },
    });
  }

  // Revoke active shares coupled to this mentorship access / relationship (history stays readable for the team).
  const [resourceSharesRevoked, planSharesRevoked] = await Promise.all([
    updatedAccess
      ? tx.mentorResourceShare.updateMany({
          where: { projectId: project.id, accessId: updatedAccess.id, revokedAt: null },
          data: { revokedAt: now },
        })
      : Promise.resolve({ count: 0 }),
    tx.planShare.updateMany({
      where: { projectId: project.id, relationshipId: relationship.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  const revokedShareCount = resourceSharesRevoked.count + planSharesRevoked.count;

  // Withdraw unresolved PROPOSED mentor credit agreements so they cannot stay permanently stuck.
  const withdrawnAgreements = updatedAccess
    ? await tx.mentorAgreement.updateMany({
        where: { projectId: project.id, accessId: updatedAccess.id, status: "PROPOSED" },
        data: { status: "WITHDRAWN", respondedById: actorId, respondedAt: now },
      })
    : { count: 0 };

  // Close pending mentorship-coupled review assignments & requests ONLY.
  // Completed reviews, submitted HumanReviews, and independent peer-review grants are strictly preserved!
  const projectSubmissions = await tx.submission.findMany({
    where: { projectId: project.id },
    select: { id: true, sourceReportId: true },
  });
  const submissionIds = projectSubmissions.map(s => s.id);
  let cancelledReviewRequestCount = 0;

  if (submissionIds.length > 0) {
    const pendingMentorAssignments = await tx.reviewerAssignment.findMany({
      where: {
        submissionId: { in: submissionIds },
        reviewerId: relationship.mentorUserId,
        status: { in: ["assigned", "accepted"] },
        OR: [
          ...(updatedAccess ? [{ mentorAccessId: updatedAccess.id }] : []),
          { anonymousCode: { startsWith: "mentor-" } },
        ],
      },
    });

    if (pendingMentorAssignments.length > 0) {
      await tx.reviewerAssignment.updateMany({
        where: { id: { in: pendingMentorAssignments.map(a => a.id) } },
        data: { status: "cancelled" },
      });

      const requestIds = pendingMentorAssignments
        .map(a => a.reviewRequestId)
        .filter((id): id is string => Boolean(id));
      if (requestIds.length > 0) {
        const cancelledReqs = await tx.reviewRequest.updateMany({
          where: {
            id: { in: requestIds },
            origin: "MENTOR_GUIDANCE",
            status: { notIn: ["COMPLETED", "CANCELLED", "DECLINED", "EXPIRED"] },
          },
          data: { status: "CANCELLED", respondedAt: now },
        });
        cancelledReviewRequestCount = cancelledReqs.count;
      }

      const affectedSubmissionIds = [...new Set(pendingMentorAssignments.map(a => a.submissionId))].sort();
      for (const submissionId of affectedSubmissionIds) {
        await tx.$queryRaw`SELECT id FROM submissions WHERE id=${submissionId}::uuid FOR UPDATE`;
        await refreshSubmissionReviewStatus(tx, submissionId);
      }

      // Release Report.artifactStatus from REVIEWING if no active review requests remain on that report's submissions.
      const affectedReportIds = [
        ...new Set(
          projectSubmissions
            .filter(s => affectedSubmissionIds.includes(s.id) && s.sourceReportId)
            .map(s => s.sourceReportId!),
        ),
      ];
      for (const reportId of affectedReportIds) {
        const reportSubmissionIds = projectSubmissions.filter(s => s.sourceReportId === reportId).map(s => s.id);
        const stillOpen = await tx.reviewRequest.count({
          where: {
            submissionId: { in: reportSubmissionIds },
            status: { notIn: ["COMPLETED", "CANCELLED", "DECLINED", "EXPIRED"] },
          },
        });
        if (stillOpen === 0) {
          await tx.report.updateMany({
            where: { id: reportId, projectId: project.id, artifactStatus: "REVIEWING" },
            data: { artifactStatus: "DRAFT" },
          });
        }
      }
    }
  }

  // Clear mentor as active screening finalizer or pending adjudication invitee on this project.
  await tx.screeningRound.updateMany({
    where: {
      projectId: project.id,
      active: true,
      finalizerId: relationship.mentorUserId,
      status: { notIn: ["INCLUDED", "EXCLUDED", "BACKGROUND"] },
    },
    data: { finalizerId: null },
  });
  await tx.screeningAdjudicationInvitation.updateMany({
    where: {
      projectId: project.id,
      userId: relationship.mentorUserId,
      status: { in: ["SENT", "ACCEPTED", "ASSIGNED"] },
    },
    data: { status: "REVOKED", respondedAt: now },
  });

  // Unassign any unfinished ProjectTasks assigned directly to the departing mentor (preserve DONE tasks!).
  const unassignedTasks = await tx.projectTask.updateMany({
    where: {
      projectId: project.id,
      assigneeId: relationship.mentorUserId,
      deletedAt: null,
      status: { not: "DONE" },
    },
    data: { assigneeId: null, version: { increment: 1 } },
  });

  // Release any INVITED candidate slot in the project's active recruitment plan so shortlist capacity isn't leaked.
  const activePlan = await tx.mentorInvitationPlan.findFirst({
    where: { projectId: project.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (activePlan) {
    await tx.mentorCandidate.updateMany({
      where: {
        planId: activePlan.id,
        mentorUserId: relationship.mentorUserId,
        status: "INVITED",
      },
      data: { status: "REMOVED" },
    });
  }

  // Canonical Activity + AuditLog + Research Ledger entries.
  const metadata = {
    mentorUserId: relationship.mentorUserId,
    cancelledReviewRequestCount,
    unassignedTaskCount: unassignedTasks.count,
    revokedShareCount,
    withdrawnAgreementCount: withdrawnAgreements.count,
    historicalContributionsPreserved: true,
  };
  await Promise.all([
    tx.projectActivity.create({
      data: {
        projectId: project.id,
        actorId,
        type: "MENTORSHIP_ENDED",
        entityKind: "MENTOR_RELATIONSHIP",
        entityId: relationship.id,
        metadata,
      },
    }),
    tx.auditLog.create({
      data: {
        userId: actorId,
        actionName: "MENTORSHIP_ENDED",
        targetTableName: "mentor_relationships",
        targetRecordId: relationship.id,
        details: { projectId: project.id, ...metadata },
      },
    }),
    researchLedgerService.record({
      tx,
      projectId: project.id,
      actorId,
      eventType: "MENTORSHIP_ENDED",
      resourceKind: "MENTOR_RELATIONSHIP",
      resourceId: relationship.id,
      reason: cleanReason,
      visibility: "PROJECT_TEAM",
      retentionClass: "SECURITY_AUDIT",
      metadata,
    }),
  ]);

  // Idempotent notifications to owner, mentor, and active project members (deduplicated via recordId = relationship.id).
  const activeMembers = await tx.projectMember.findMany({
    where: { projectId: project.id, status: "ACTIVE" },
    select: { userId: true },
  });
  const recipients = [...new Set([project.ownerId, relationship.mentorUserId, ...activeMembers.map(m => m.userId)])];
  await mentorshipNotification(tx, {
    event: "MENTORSHIP_ENDED",
    recordId: relationship.id,
    projectId: project.id,
    projectTitle: project.title,
    actorId,
    recipients,
  });

  return {
    relationship: updatedRelationship,
    access: updatedAccess,
    alreadyEnded: false,
    cancelledReviewRequestCount,
    unassignedTaskCount: unassignedTasks.count,
    revokedShareCount,
    withdrawnAgreementCount: withdrawnAgreements.count,
  };
}
