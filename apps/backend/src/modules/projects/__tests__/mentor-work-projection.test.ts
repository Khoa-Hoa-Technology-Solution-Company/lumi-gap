import { describe, expect, it } from "vitest";
import { resolveMentorReviewContext, type ProjectedHumanReviewRecord } from "../mentor-work-projection.js";

describe("resolveMentorReviewContext", () => {
  const rev1Id = "11111111-1111-4111-8111-111111111111";
  const rev2Id = "22222222-2222-4222-8222-222222222222";
  const versions = new Map<string, number>([
    [rev1Id, 1],
    [rev2Id, 2],
  ]);

  it("never leaks Round 1 submittedAt onto Round 2 DRAFT and separates previousFeedback cleanly (LumiGap regression)", () => {
    const reviews: ProjectedHumanReviewRecord[] = [
      {
        id: "review-r1",
        assignmentId: "assign-1",
        revisionId: rev1Id,
        roundNumber: 1,
        status: "SUBMITTED",
        submittedAt: new Date("2026-11-25T10:20:51.686Z"),
        updatedAt: new Date("2026-11-25T10:20:51.742Z"),
      },
      {
        id: "review-r2",
        assignmentId: "assign-1",
        revisionId: rev2Id,
        roundNumber: 2,
        status: "DRAFT",
        submittedAt: null,
        updatedAt: new Date("2026-11-26T09:57:12.823Z"),
      },
    ];

    const resolved = resolveMentorReviewContext({
      requestId: "req-1",
      assignmentId: "assign-1",
      revisionId: rev2Id,
      version: 2,
      requestStatus: "IN_REVIEW",
      reviewsForAssignment: reviews,
      revisionVersionById: versions,
      unresolvedRevisionCountByReviewId: new Map([["review-r1", 2]]),
    });

    expect(resolved.roundNumber).toBe(2);
    expect(resolved.submittedAt).toBeUndefined();
    expect(resolved.reviewContext).toMatchObject({
      assignmentId: "assign-1",
      revisionId: rev2Id,
      version: 2,
      roundNumber: 2,
      requestStatus: "IN_REVIEW",
      currentReview: {
        reviewId: "review-r2",
        revisionId: rev2Id,
        roundNumber: 2,
        status: "DRAFT",
        updatedAt: "2026-11-26T09:57:12.823Z",
      },
      previousFeedback: {
        reviewId: "review-r1",
        revisionId: rev1Id,
        roundNumber: 1,
        version: 1,
        submittedAt: "2026-11-25T10:20:51.686Z",
        href: "/review-requests/req-1?detailTab=feedback&reviewId=review-r1",
      },
      unresolvedRevisionCount: 2,
    });
    expect(resolved.reviewContext.currentReview?.submittedAt).toBeUndefined();
  });

  it("handles a brand new REQUESTED or ACCEPTED review without fabricating current or previous timestamps", () => {
    const resolved = resolveMentorReviewContext({
      requestId: "req-new",
      assignmentId: "assign-new",
      revisionId: rev1Id,
      version: 1,
      requestStatus: "REQUESTED",
      reviewsForAssignment: [],
      revisionVersionById: versions,
    });

    expect(resolved.roundNumber).toBe(1);
    expect(resolved.submittedAt).toBeUndefined();
    expect(resolved.reviewContext.currentReview).toBeUndefined();
    expect(resolved.reviewContext.previousFeedback).toBeUndefined();
  });

  it("resolves a RESUBMITTED revision before draft creation as Round 2 with Round 1 as previousFeedback", () => {
    const reviews: ProjectedHumanReviewRecord[] = [
      {
        id: "review-r1",
        assignmentId: "assign-2",
        revisionId: rev1Id,
        roundNumber: 1,
        status: "SUBMITTED",
        submittedAt: new Date("2026-11-20T08:00:00.000Z"),
        updatedAt: new Date("2026-11-20T08:00:00.000Z"),
      },
    ];

    const resolved = resolveMentorReviewContext({
      requestId: "req-2",
      assignmentId: "assign-2",
      revisionId: rev2Id,
      version: 2,
      requestStatus: "RESUBMITTED",
      reviewsForAssignment: reviews,
      revisionVersionById: versions,
      unresolvedRevisionCountByReviewId: new Map([["review-r1", 3]]),
    });

    expect(resolved.roundNumber).toBe(2);
    expect(resolved.submittedAt).toBeUndefined();
    expect(resolved.reviewContext.currentReview).toBeUndefined();
    expect(resolved.reviewContext.previousFeedback).toMatchObject({
      reviewId: "review-r1",
      roundNumber: 1,
      version: 1,
      submittedAt: "2026-11-20T08:00:00.000Z",
    });
    expect(resolved.reviewContext.unresolvedRevisionCount).toBe(3);
  });

  it("exposes current submittedAt when the current round itself is SUBMITTED (REVISION_REQUESTED or COMPLETED)", () => {
    const reviews: ProjectedHumanReviewRecord[] = [
      {
        id: "review-r1",
        assignmentId: "assign-3",
        revisionId: rev1Id,
        roundNumber: 1,
        status: "SUBMITTED",
        submittedAt: new Date("2026-11-20T08:00:00.000Z"),
        updatedAt: new Date("2026-11-20T08:00:00.000Z"),
      },
      {
        id: "review-r2",
        assignmentId: "assign-3",
        revisionId: rev2Id,
        roundNumber: 2,
        status: "SUBMITTED",
        submittedAt: new Date("2026-11-27T14:30:00.000Z"),
        updatedAt: new Date("2026-11-27T14:30:00.000Z"),
      },
    ];

    const resolved = resolveMentorReviewContext({
      requestId: "req-3",
      assignmentId: "assign-3",
      revisionId: rev2Id,
      version: 2,
      requestStatus: "COMPLETED",
      reviewsForAssignment: reviews,
      revisionVersionById: versions,
    });

    expect(resolved.roundNumber).toBe(2);
    expect(resolved.submittedAt).toBe("2026-11-27T14:30:00.000Z");
    expect(resolved.reviewContext.currentReview?.status).toBe("SUBMITTED");
    expect(resolved.reviewContext.previousFeedback).toMatchObject({
      reviewId: "review-r1",
      roundNumber: 1,
      version: 1,
    });
    expect(resolved.reviewContext.unresolvedRevisionCount).toBeUndefined();
  });

  it("supports multiple review rounds referencing the same revision without conflating Round 1 and Round 2", () => {
    const reviews: ProjectedHumanReviewRecord[] = [
      {
        id: "review-r1-same",
        assignmentId: "assign-4",
        revisionId: rev1Id,
        roundNumber: 1,
        status: "SUBMITTED",
        submittedAt: new Date("2026-11-18T12:00:00.000Z"),
        updatedAt: new Date("2026-11-18T12:00:00.000Z"),
      },
      {
        id: "review-r2-same",
        assignmentId: "assign-4",
        revisionId: rev1Id,
        roundNumber: 2,
        status: "DRAFT",
        submittedAt: null,
        updatedAt: new Date("2026-11-22T09:00:00.000Z"),
      },
    ];

    const resolved = resolveMentorReviewContext({
      requestId: "req-4",
      assignmentId: "assign-4",
      revisionId: rev1Id,
      version: 1,
      requestStatus: "IN_REVIEW",
      reviewsForAssignment: reviews,
      revisionVersionById: versions,
    });

    expect(resolved.roundNumber).toBe(2);
    expect(resolved.submittedAt).toBeUndefined();
    expect(resolved.reviewContext.currentReview?.reviewId).toBe("review-r2-same");
    expect(resolved.reviewContext.previousFeedback?.reviewId).toBe("review-r1-same");
  });
});
