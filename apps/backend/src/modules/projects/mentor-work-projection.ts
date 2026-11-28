import type { MentorReviewWorkContext } from "@trend/shared-types";

export interface ProjectedHumanReviewRecord {
  id: string;
  assignmentId: string;
  revisionId: string;
  roundNumber: number;
  status: string;
  submittedAt: Date | null;
  updatedAt: Date;
}

export interface ResolveReviewContextInput {
  requestId: string;
  assignmentId: string;
  revisionId: string;
  version: number;
  requestStatus: string;
  reviewsForAssignment: ProjectedHumanReviewRecord[];
  revisionVersionById: ReadonlyMap<string, number>;
  unresolvedRevisionCountByReviewId?: ReadonlyMap<string, number>;
}

/**
 * Pure, authoritative resolver for a lecturer's review work item.
 *
 * Strictly separates:
 * - Current revision & round (including active DRAFT vs SUBMITTED status and timestamps)
 * - Previous round's submitted feedback (with its own verified revision, round number, timestamp, and link)
 *
 * Guarantees a previous round's `submittedAt` is NEVER attached as the current round's submission timestamp.
 */
export function resolveMentorReviewContext(input: ResolveReviewContextInput): {
  roundNumber: number;
  submittedAt?: string;
  reviewContext: MentorReviewWorkContext;
} {
  const ordered = [...input.reviewsForAssignment].sort(
    (a, b) => b.roundNumber - a.roundNumber || b.updatedAt.getTime() - a.updatedAt.getTime(),
  );

  const sameRevisionReviews = ordered.filter(review => review.revisionId === input.revisionId);
  const highestRound = ordered[0]?.roundNumber ?? 0;

  let currentReviewRecord: ProjectedHumanReviewRecord | undefined;

  if (input.requestStatus === "COMPLETED" || input.requestStatus === "REVISION_REQUESTED") {
    currentReviewRecord =
      sameRevisionReviews.find(review => review.status === "SUBMITTED") ??
      sameRevisionReviews[0];
  } else {
    // Active / pending round: prefer an active DRAFT on the current revision.
    // Do NOT treat an earlier SUBMITTED review on the same revision as the new active draft unless no other round applies.
    const activeDraft = sameRevisionReviews.find(review => review.status !== "SUBMITTED");
    if (activeDraft) {
      currentReviewRecord = activeDraft;
    } else if (input.requestStatus === "IN_REVIEW") {
      currentReviewRecord = sameRevisionReviews[0];
    }
  }

  const resolvedRoundNumber = currentReviewRecord
    ? currentReviewRecord.roundNumber
    : highestRound + 1;

  // Previous submitted feedback: most recent SUBMITTED review strictly earlier than the current review/round.
  const previousSubmittedRecord = ordered.find(
    review =>
      review.status === "SUBMITTED" &&
      review.submittedAt !== null &&
      review.id !== currentReviewRecord?.id &&
      review.roundNumber < resolvedRoundNumber,
  );

  const currentReview = currentReviewRecord
    ? {
        reviewId: currentReviewRecord.id,
        revisionId: currentReviewRecord.revisionId,
        roundNumber: currentReviewRecord.roundNumber,
        status: currentReviewRecord.status,
        updatedAt: currentReviewRecord.updatedAt.toISOString(),
        ...(currentReviewRecord.status === "SUBMITTED" && currentReviewRecord.submittedAt
          ? { submittedAt: currentReviewRecord.submittedAt.toISOString() }
          : {}),
      }
    : undefined;

  const previousFeedback = previousSubmittedRecord && previousSubmittedRecord.submittedAt
    ? {
        reviewId: previousSubmittedRecord.id,
        revisionId: previousSubmittedRecord.revisionId,
        roundNumber: previousSubmittedRecord.roundNumber,
        ...(input.revisionVersionById.has(previousSubmittedRecord.revisionId)
          ? { version: input.revisionVersionById.get(previousSubmittedRecord.revisionId) }
          : {}),
        submittedAt: previousSubmittedRecord.submittedAt.toISOString(),
        href: `/review-requests/${encodeURIComponent(input.requestId)}?detailTab=feedback&reviewId=${encodeURIComponent(previousSubmittedRecord.id)}`,
      }
    : undefined;

  const unresolvedCount =
    previousSubmittedRecord &&
    ["RESUBMITTED", "IN_REVIEW", "ACCEPTED"].includes(input.requestStatus) &&
    input.unresolvedRevisionCountByReviewId
      ? input.unresolvedRevisionCountByReviewId.get(previousSubmittedRecord.id)
      : undefined;

  // Top-level submittedAt ONLY reflects the CURRENT review when it is actually submitted.
  const currentSubmittedAt = currentReview?.status === "SUBMITTED" ? currentReview.submittedAt : undefined;

  const reviewContext: MentorReviewWorkContext = {
    assignmentId: input.assignmentId,
    revisionId: input.revisionId,
    version: input.version,
    roundNumber: resolvedRoundNumber,
    requestStatus: input.requestStatus,
    ...(currentReview ? { currentReview } : {}),
    ...(previousFeedback ? { previousFeedback } : {}),
    ...(unresolvedCount && unresolvedCount > 0 ? { unresolvedRevisionCount: unresolvedCount } : {}),
  };

  return {
    roundNumber: resolvedRoundNumber,
    ...(currentSubmittedAt ? { submittedAt: currentSubmittedAt } : {}),
    reviewContext,
  };
}
