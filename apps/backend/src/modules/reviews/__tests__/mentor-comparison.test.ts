import { describe, expect, it, vi } from "vitest";
import type { Prisma, ReviewerAssignment } from "../../../generated/prisma/client.js";
import { mentorComparisonHistory, previousMentorDelivery } from "../mentor-review-access.js";

const current = {
  id: "new", submissionId: "paper", reviewerId: "mentor", mentorAccessId: "grant", status: "accepted",
} as ReviewerAssignment;

function fixture(allowed: string[]) {
  const candidates = ["earlier", "hidden"].map(id => ({
    ...current, id, status: "completed", reviewRequestId: id, artifactRevisionId: "revision-" + id,
  }));
  const findAssignments = vi.fn().mockResolvedValue(candidates);
  const findRevision = vi.fn().mockResolvedValue([{ id: "revision-earlier", revisionNumber: 2 }]);
  const findReviews = vi.fn().mockResolvedValue([]);
  const tx = {
    reviewerAssignment: { findMany: findAssignments },
    $queryRaw: async () => allowed.map(id => ({ id })),
    submissionRevision: { findMany: findRevision },
    humanReview: { findMany: findReviews },
  } as unknown as Prisma.TransactionClient;
  return { tx, findAssignments, findRevision, findReviews };
}

describe("previousMentorDelivery", () => {
  it("selects the latest earlier snapshot only among readable completed assignments for this grant", async () => {
    const { tx, findAssignments, findRevision } = fixture(["earlier"]);
    expect(await previousMentorDelivery(tx, current, 3)).toEqual({ id: "revision-earlier", revisionNumber: 2 });
    expect(findAssignments).toHaveBeenCalledWith({ where: expect.objectContaining({
      submissionId: "paper", reviewerId: "mentor", mentorAccessId: "grant", status: "completed", id: { not: "new" },
    }), select: { id: true, artifactRevisionId: true } });
    expect(findRevision).toHaveBeenCalledWith({
      where: { submissionId: "paper", revisionNumber: { lt: 3 }, id: { in: ["revision-earlier"] } },
      orderBy: { revisionNumber: "desc" }, select: { id: true, revisionNumber: true },
    });
  });

  it("includes submitted earlier rounds, scoped to the same mentor and visible assignments", async () => {
    const { tx, findRevision, findReviews } = fixture(["earlier"]);
    findReviews.mockResolvedValue([
      { id: "first", revisionId: "rev-1" }, { id: "second", revisionId: "revision-earlier" },
      { id: "not-earlier", revisionId: "rev-3" },
    ]);
    const versions = [{ id: "revision-earlier", revisionNumber: 2 }, { id: "rev-1", revisionNumber: 1 }];
    findRevision.mockResolvedValue(versions);
    expect(await mentorComparisonHistory(tx, current, 3)).toEqual({ versions, reviewIds: ["first", "second"] });
    expect(findReviews).toHaveBeenCalledWith({
      where: { assignmentId: { in: ["earlier"] }, reviewerId: "mentor", submissionId: "paper", status: "SUBMITTED" },
      select: { id: true, revisionId: true },
    });
  });

  it("does not read any snapshot after access has ended", async () => {
    const { tx, findRevision, findReviews } = fixture([]);
    expect(await previousMentorDelivery(tx, current, 3)).toBeNull();
    expect(findRevision).not.toHaveBeenCalled();
    expect(findReviews).not.toHaveBeenCalled();
  });

  it("does not search other assignments for a first version or an unbound assignment", async () => {
    const { tx, findAssignments } = fixture([]);
    expect(await previousMentorDelivery(tx, current, 1)).toBeNull();
    expect(await previousMentorDelivery(tx, { ...current, mentorAccessId: null }, 3)).toBeNull();
    expect(await previousMentorDelivery(tx, { ...current, status: "assigned" }, 3)).toBeNull();
    expect(findAssignments).not.toHaveBeenCalled();
  });
});
