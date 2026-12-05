import type { Prisma } from "../../generated/prisma/client.js";
import { notificationText } from "../notifications/notification-messages.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { acceptedMentorReviewPolicy } from "./mentor-review-access.js";
import { assertReviewAdmission, defaultPeerReviewTemplate } from "./peer-review-access.js";
import { createReviewNotification } from "./review-notifications.js";

/** Called inside the sender's transaction, after project/account authorization. */
export async function createAssignedMentorReview(tx: Prisma.TransactionClient, input: {
  submissionId: string; reviewerId: string; senderId: string; revisionId: string; message?: string; formalReviewRequired?: boolean; legacyDefaultTemplate?: boolean;
}) {
  const submission = await assertReviewAdmission(tx, input.submissionId, input.reviewerId, { mentorGuidance: true });
  const policy = await acceptedMentorReviewPolicy(tx, submission.projectId, input.reviewerId);
  const revision = await tx.submissionRevision.findFirst({ where: { id: input.revisionId, submissionId: submission.id } });
  if (!revision) throw AppError.badRequest("Select a saved manuscript revision before requesting review");
  const template = input.formalReviewRequired || input.legacyDefaultTemplate ? await defaultPeerReviewTemplate(tx, submission.submissionType) : null;
  const request = await tx.reviewRequest.create({ data: {
    submissionId: submission.id, projectId: submission.projectId, requesterId: input.senderId,
    templateVersionId: template?.id ?? null, artifactRevisionId: revision.id, origin: "MENTOR_GUIDANCE",
    message: input.message?.trim() || null, status: "ACCEPTED", formalReviewRequired: input.formalReviewRequired,
  } });
  const assignment = await tx.reviewerAssignment.create({ data: {
    submissionId: submission.id, reviewRequestId: request.id, artifactRevisionId: revision.id,
    reviewerId: input.reviewerId, assignedById: input.senderId, mentorAccessId: policy.id,
    anonymousCode: `mentor-${request.id}`, status: "accepted",
  } });
  await tx.submission.update({ where: { id: submission.id }, data: { status: "under_review" } });
  const notification = await createReviewNotification({
    userId: input.reviewerId,
    type: "REVIEW_REQUESTED",
    ...notificationText("reviews.mentor_review_requested", { title: submission.title, revision: revision.revisionNumber }),
    targetKind: "review_request",
    targetId: request.id,
    eventKey: `MENTOR_REVIEW_REQUEST:${request.id}`,
    emailStatus: "PENDING",
    emailPayload: {
      event: "MENTOR_FEEDBACK_REQUESTED",
      requestId: request.id,
      revisionNumber: revision.revisionNumber,
      mentorGuidance: true,
    },
  }, tx);
  return { request, assignment, notification };
}
