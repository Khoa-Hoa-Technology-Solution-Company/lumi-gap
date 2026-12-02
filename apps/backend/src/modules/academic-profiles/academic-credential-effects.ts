import type { Prisma, VerificationEvidence } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { closeAcceptedApplication, syncApplicationRequest } from "../projects/mentorship-application-context.js";
import { refreshSubmissionReviewStatus } from "../reviews/peer-review-access.js";
import { mentorshipNotification } from "../projects/mentorship-notifications.js";
import { notificationService } from "../notifications/notification.service.js";
import { createReviewNotification, reviewTeamRecipients } from "../reviews/review-notifications.js";

/** An old approved request must never revoke an unrelated current position. Caller holds user lock. */
export async function assertCurrentLecturerCredential(tx: Prisma.TransactionClient, request: VerificationEvidence) {
  const profile = await tx.academicProfile.findUniqueOrThrow({ where: { userId: request.userId } });
  const affiliation = await tx.affiliation.findFirst({ where: { userId: request.userId, isPrimary: true, isCurrent: true } });
  const meta = request.metadata as Prisma.JsonObject;
  const verifiedAt = profile.roleVerifiedAt ?? profile.verifiedAt;
  const institutionId = request.institutionId ?? (typeof meta.institutionId === "string" ? meta.institutionId : null);
  if (request.status !== "VERIFIED" || request.invalidatedAt || request.supersededAt || profile.positionStatus !== "VERIFIED" || profile.roleVerificationStatus !== "VERIFIED" || profile.academicRole !== "LECTURER"
    || !verifiedAt || verifiedAt.getTime() !== request.reviewedAt?.getTime()
    || profile.positionTitle !== (meta.positionTitle ?? meta.targetValue) || (institutionId && affiliation?.institutionId !== institutionId) || !meta.institutionName || affiliation?.institutionName !== meta.institutionName) {
    throw AppError.conflict("This historical verification does not represent the current Lecturer position. Refresh the claim before taking action.");
  }
  return profile;
}

/** Uses the existing lifecycle states. Keeps reviews, contributions and snapshots as history. */
export async function closeAcademicEngagements(tx: Prisma.TransactionClient, userId: string, actorId: string) {
  const now = new Date();
  const neutralReason = "Formal academic access is no longer available. The project owner can choose a replacement mentor.";
  const [relationships, invitations, assignments] = await Promise.all([
    tx.mentorRelationship.findMany({ where: { mentorUserId: userId, status: "ACTIVE" } }),
    tx.mentorshipRequest.findMany({ where: { mentorUserId: userId, status: { in: ["PENDING", "AWAITING_INFO"] } } }),
    tx.reviewerAssignment.findMany({ where: { reviewerId: userId, status: { in: ["assigned", "accepted"] } } }),
  ]);
  const reviewRequests = assignments.length ? await tx.reviewRequest.findMany({ where: { id: { in: assignments.flatMap(a => a.reviewRequestId ? [a.reviewRequestId] : []) } } }) : [];
  const reviewSubmissions = assignments.length ? await tx.submission.findMany({ where: { id: { in: assignments.map(a => a.submissionId) } }, select: { id: true, projectId: true } }) : [];
  const projectIds = [...new Set([...relationships.map(r => r.projectId), ...invitations.map(r => r.projectId), ...reviewSubmissions.map(r => r.projectId)])].sort();
  for (const id of projectIds) await tx.$queryRaw`SELECT id FROM projects WHERE id=${id}::uuid FOR UPDATE`;
  for (const relationship of relationships) {
    await tx.mentorRelationship.update({ where: { id: relationship.id }, data: { status: "ENDED", endedAt: new Date(Math.max(now.getTime(), relationship.startedAt.getTime())), endedById: actorId, endReason: neutralReason } });
    const source = await tx.mentorshipRequest.findUniqueOrThrow({ where: { id: relationship.sourceRequestId } });
    await closeAcceptedApplication(tx, source, actorId, relationship.id);
  }
  for (const invitation of invitations) {
    const updated = await tx.mentorshipRequest.update({ where: { id: invitation.id }, data: { status: "CANCELLED", respondedAt: now, closeReason: "MENTOR_INELIGIBLE", responseNote: neutralReason } });
    await syncApplicationRequest(tx, updated, actorId);
  }
  const access = await tx.mentorAccess.findMany({ where: { mentorUserId: userId, revokedAt: null } });
  for (const row of access) {
    await tx.mentorAccess.update({ where: { id: row.id }, data: { revokedAt: now, version: { increment: 1 } } });
    await tx.mentorAccessEvent.create({ data: { projectId: row.projectId, accessId: row.id, actorId, type: "ACCESS_REVOKED", details: { reason: "ACADEMIC_ELIGIBILITY_UNAVAILABLE" } } });
  }
  await tx.externalReviewInvitation.updateMany({ where: { invitedUserId: userId, status: "PENDING" }, data: { status: "CANCELLED", respondedAt: now } });
  await tx.reviewerAssignment.updateMany({ where: { id: { in: assignments.map(a => a.id) } }, data: { status: "cancelled" } });
  // Submitted reviews and completed requests retain their historical state.
  await tx.reviewRequest.updateMany({ where: { id: { in: reviewRequests.filter(r => !["COMPLETED", "CANCELLED", "DECLINED", "EXPIRED"].includes(r.status)).map(r => r.id) } }, data: { status: "CANCELLED", respondedAt: now } });
  for (const id of [...new Set(assignments.map(a => a.submissionId))].sort()) {
    await tx.$queryRaw`SELECT id FROM submissions WHERE id=${id}::uuid FOR UPDATE`;
    await refreshSubmissionReviewStatus(tx, id);
  }
  for (const projectId of projectIds) {
    const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
    const members = await tx.projectMember.findMany({ where: { projectId, status: "ACTIVE" }, select: { userId: true } });
    const mentorshipChanged = relationships.some(r => r.projectId === projectId) || invitations.some(r => r.projectId === projectId);
    if (mentorshipChanged) await mentorshipNotification(tx, { event: relationships.some(r => r.projectId === projectId) ? "MENTORSHIP_ENDED" : "MENTORSHIP_CANCELLED", recordId: projectId, eventSuffix: `eligibility:${userId}:${now.getTime()}`, projectId, projectTitle: project.title, actorId, recipients: [...new Set([project.ownerId, ...members.map(m => m.userId)])], customMessage: { en: neutralReason, vi: "Quyền hướng dẫn chính thức hiện không còn khả dụng. Chủ dự án có thể chọn người thay thế; lịch sử nghiên cứu được giữ nguyên." } });
    for (const request of reviewRequests.filter(r => r.projectId === projectId)) {
      for (const recipient of await reviewTeamRecipients(projectId, request.submissionId, tx)) {
        const preference = await tx.academicProfile.findUnique({ where: { userId: recipient }, select: { notificationLocale: true } });
        const vi = preference?.notificationLocale === "vi";
        await createReviewNotification({ userId: recipient, title: vi ? "Yêu cầu phản biện đã đóng" : "Review request closed", message: vi ? "Quyền phản biện chính thức hiện không còn khả dụng. Nhóm có thể mời người thay thế; bản thảo và lịch sử phản biện được giữ nguyên." : "Formal review is no longer available. Invite a replacement reviewer; the manuscript and review history are preserved.", type: "REVIEW_REQUEST_CANCELLED", eventKey: `REVIEW_REQUEST_CANCELLED:eligibility:${request.id}:${recipient}`, targetKind: "review_request", targetId: request.id }, tx);
      }
    }
    if (!mentorshipChanged && !reviewRequests.some(r => r.projectId === projectId)) await notificationService.create({ userId: project.ownerId, title: "Review assignment closed", message: "Formal review is no longer available. Invite a replacement reviewer; manuscript history is preserved.", type: "REVIEW_REQUEST_CANCELLED", targetKind: "project", targetId: projectId, eventKey: `REVIEW_REQUEST_CANCELLED:legacy:${projectId}:${userId}:${now.getTime()}` }, tx);
  }
}
