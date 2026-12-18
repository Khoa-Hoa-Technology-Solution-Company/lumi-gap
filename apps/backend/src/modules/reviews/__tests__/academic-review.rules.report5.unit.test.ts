import { describe, expect, it } from "vitest";
import { eligiblePeerReviewer, canCancelReviewRequest, canReviewerDeclineRequest, weightedRubricScore, isLowRubricScore, canViewReviewRequest, canResubmitReviewRequest, nextTemplateVersionNumber, reviewOutcome } from "../academic-review.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-033: eligiblePeerReviewer — Reviewer credentials", () => {
  // Require both the lecturer role and verified status. Project conflicts are checked separately.
  // Evaluate the academic profile before assignment.
  it("UT-159 [N] Verified lecturer", () => {
    expect(eligiblePeerReviewer("LECTURER", "VERIFIED")).toBe(true);
  });

  it("UT-160 [A] Pending lecturer", () => {
    expect(eligiblePeerReviewer("LECTURER", "PENDING")).toBe(false);
  });

  it("UT-161 [A] Verified student", () => {
    expect(eligiblePeerReviewer("STUDENT", "VERIFIED")).toBe(false);
  });

  it("UT-162 [B] Missing verification", () => {
    expect(eligiblePeerReviewer("LECTURER", null)).toBe(false);
  });
});

describe("Report 5 FN-034: canCancelReviewRequest — Review cancellation", () => {
  // Allow cancellation before acceptance or when an accepted review is overdue.
  // Compare the due time with midnight UTC on 1 December 2026.
  it("UT-163 [N] Pending request due tomorrow.", () => {
    expect(canCancelReviewRequest({
      status: "REQUESTED",
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
      dueAt: new Date("2026-12-02T00:00:00.000Z"),
    }, new Date("2026-12-01T00:00:00.000Z"))).toBe(true);
  });

  it("UT-164 [B] Accepted and due now.", () => {
    expect(canCancelReviewRequest({
      status: "ACCEPTED",
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
      dueAt: new Date("2026-12-01T00:00:00.000Z"),
    }, new Date("2026-12-01T00:00:00.000Z"))).toBe(false);
  });

  it("UT-165 [B] In review and one millisecond overdue.", () => {
    expect(canCancelReviewRequest({
      status: "IN_REVIEW",
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
      dueAt: new Date("2026-11-30T23:59:59.999Z"),
    }, new Date("2026-12-01T00:00:00.000Z"))).toBe(true);
  });

  it("UT-166 [A] Already completed.", () => {
    expect(canCancelReviewRequest({
      status: "COMPLETED",
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
      dueAt: new Date("2026-11-30T23:59:59.000Z"),
    }, new Date("2026-12-01T00:00:00.000Z"))).toBe(false);
  });
});

describe("Report 5 FN-035: canReviewerDeclineRequest — Reviewer withdrawal", () => {
  // Permit withdrawal after acceptance only before the first submission.
  // Use one reviewer and their number of submitted rounds.
  it("UT-167 [N] Pending invitation", () => {
    expect(canReviewerDeclineRequest("REQUESTED", 0)).toBe(true);
  });

  it("UT-168 [B] Accepted with zero submissions", () => {
    expect(canReviewerDeclineRequest("ACCEPTED", 0)).toBe(true);
  });

  it("UT-169 [B] First round submitted", () => {
    expect(canReviewerDeclineRequest("IN_REVIEW", 1)).toBe(false);
  });

  it("UT-170 [A] Completed review", () => {
    expect(canReviewerDeclineRequest("COMPLETED", 1)).toBe(false);
  });
});

describe("Report 5 FN-036: weightedRubricScore — Review scoring", () => {
  // Weight each score by its criterion and leave the score unset if the total weight is zero.
  // Use the listed scores and weights in matching order.
  it("UT-171 [N] Scores 2 and 4 with weights 1 and 3.", () => {
    expect(weightedRubricScore([{ score: 2, weight: 1 }, { score: 4, weight: 3 }])).toBe(3.5);
  });

  it("UT-172 [N] Scores 1 and 5 with equal weights.", () => {
    expect(weightedRubricScore([{ score: 1, weight: 1 }, { score: 5, weight: 1 }])).toBe(3);
  });

  it("UT-173 [B] No criteria.", () => {
    expect(weightedRubricScore([])).toBeUndefined();
  });

  it("UT-174 [B] A single score with zero weight.", () => {
    expect(weightedRubricScore([{ score: 4, weight: 0 }])).toBeUndefined();
  });
});

describe("Report 5 FN-037: isLowRubricScore — Feedback on low scores", () => {
  // Identify scores that need an explanation on standard and custom scales.
  // Use the stated scoring scale.
  it("UT-175 [B] 2 on a five-point scale.", () => {
    expect(isLowRubricScore(2, [1, 2, 3, 4, 5])).toBe(true);
  });

  it("UT-176 [B] 3 on a five-point scale.", () => {
    expect(isLowRubricScore(3, [1, 2, 3, 4, 5])).toBe(false);
  });

  it("UT-177 [N] 1 on a two-point scale.", () => {
    expect(isLowRubricScore(1, [1, 2])).toBe(true);
  });

  it("UT-178 [N] 8 on a 0 to 10 scale.", () => {
    expect(isLowRubricScore(8, [0, 5, 10])).toBe(false);
  });
});

describe("Report 5 FN-052: canViewReviewRequest — Review privacy", () => {
  // Restrict a review request to its requester and assigned reviewer.
  // A requested a review from B.
  it("UT-249 [N] Requester", () => {
    expect(canViewReviewRequest({ actorId: "A", requesterId: "A", reviewerId: "B" })).toBe(true);
  });

  it("UT-250 [N] Reviewer", () => {
    expect(canViewReviewRequest({ actorId: "B", requesterId: "A", reviewerId: "B" })).toBe(true);
  });

  it("UT-251 [A] Unrelated account", () => {
    expect(canViewReviewRequest({ actorId: "C", requesterId: "A", reviewerId: "B" })).toBe(false);
  });
});

describe("Report 5 FN-053: canResubmitReviewRequest — Resubmission", () => {
  // Allow resubmission only when revisions have been requested.
  // Check the last saved request status.
  it("UT-252 [N] REVISION_REQUESTED", () => {
    expect(canResubmitReviewRequest("REVISION_REQUESTED")).toBe(true);
  });

  it("UT-253 [A] PENDING", () => {
    // @ts-expect-error An unknown legacy state must never allow resubmission.
    expect(canResubmitReviewRequest("PENDING")).toBe(false);
  });

  it("UT-254 [A] ACCEPTED", () => {
    expect(canResubmitReviewRequest("ACCEPTED")).toBe(false);
  });

  it("UT-255 [A] DECLINED", () => {
    expect(canResubmitReviewRequest("DECLINED")).toBe(false);
  });

  it("UT-256 [A] CANCELLED", () => {
    expect(canResubmitReviewRequest("CANCELLED")).toBe(false);
  });
});

describe("Report 5 FN-054: nextTemplateVersionNumber — Rubric numbering", () => {
  // Use the largest version number even if the versions arrive out of order.
  // Each version belongs to the same rubric.
  it("UT-257 [B] Existing versions []", () => {
    expect(nextTemplateVersionNumber([])).toBe(1);
  });

  it("UT-258 [N] Existing versions [1]", () => {
    expect(nextTemplateVersionNumber([{ versionNumber: 1, status: "PUBLISHED" }])).toBe(2);
  });

  it("UT-259 [N] Existing versions [3,1,2]", () => {
    expect(nextTemplateVersionNumber([
      { versionNumber: 3, status: "PUBLISHED" },
      { versionNumber: 1, status: "PUBLISHED" },
      { versionNumber: 2, status: "PUBLISHED" },
    ])).toBe(4);
  });

  it("UT-260 [N] Existing versions [1,5]", () => {
    expect(nextTemplateVersionNumber([{ versionNumber: 1, status: "PUBLISHED" }, { versionNumber: 5, status: "PUBLISHED" }])).toBe(6);
  });
});

describe("Report 5 FN-060: reviewOutcome — Required revisions", () => {
  // Request changes when any required item is open or the reviewer calls for revision.
  // Check the state of the review request after submission.
  it("UT-287 [N] Strong assessment", () => {
    expect(reviewOutcome("STRONG", 0).requestStatus).toBe("COMPLETED");
  });

  it("UT-288 [B] One required change", () => {
    expect(reviewOutcome("STRONG", 1).requestStatus).toBe("REVISION_REQUESTED");
  });

  it("UT-289 [N] Minor changes", () => {
    expect(reviewOutcome("MINOR_REVISION", 0).requestStatus).toBe("REVISION_REQUESTED");
  });

  it("UT-290 [N] Major changes", () => {
    expect(reviewOutcome("MAJOR_REVISION", 0).requestStatus).toBe("REVISION_REQUESTED");
  });

  it("UT-291 [A] Not ready", () => {
    expect(reviewOutcome("NOT_READY", 0).requestStatus).toBe("REVISION_REQUESTED");
  });
});
