import { describe, expect, it, vi } from "vitest";
import { closeSiblingReportsInTx, siblingReportsWhere } from "../forum-report-closure.js";

const post = "11111111-1111-4111-8111-111111111111";
const comment = "22222222-2222-4222-8222-222222222222";
const decided = "33333333-3333-4333-8333-333333333333";

describe("reports answered by one content decision", () => {
  it("matches a thread's own reports only, never the reports on its responses", () => {
    expect(siblingReportsWhere({ postId: post, commentId: null }, false)).toMatchObject({ postId: post, commentId: null });
  });

  it("matches a response's reports by the response id", () => {
    const where = siblingReportsWhere({ postId: post, commentId: comment }, false);
    expect(where).toMatchObject({ commentId: comment });
    expect(where).not.toHaveProperty("postId");
  });

  it("leaves reports that wait for Admin to an Admin", () => {
    expect(siblingReportsWhere({ postId: post, commentId: null }, false)).toMatchObject({
      status: { in: ["open", "claimed", "under_review"] },
      escalatedAt: null,
      reason: { not: "COPYRIGHT_CONCERN" },
    });
    const admin = siblingReportsWhere({ postId: post, commentId: null }, true);
    expect(admin).toMatchObject({ status: { in: ["open", "claimed", "under_review", "escalated"] } });
    expect(admin).not.toHaveProperty("escalatedAt");
    expect(admin).not.toHaveProperty("reason");
  });

  it("leaves out the report being decided", () => {
    expect(siblingReportsWhere({ postId: post, commentId: null }, false, decided)).toMatchObject({ id: { not: decided } });
    expect(siblingReportsWhere({ postId: post, commentId: null }, false)).not.toHaveProperty("id");
  });

  it("closes them in one statement and returns each reporter once", async () => {
    const updateManyAndReturn = vi.fn().mockResolvedValue([{ reporterId: "a" }, { reporterId: "b" }, { reporterId: "a" }]);
    const now = new Date("2026-12-02T00:00:00Z");
    const reporters = await closeSiblingReportsInTx({ contentReport: { updateManyAndReturn } } as never, { postId: post, commentId: null }, { actorId: "actor", isAdmin: false, note: "Confirmed", exceptReportId: decided, now });
    expect(reporters).toEqual(["a", "b"]);
    expect(updateManyAndReturn).toHaveBeenCalledTimes(1);
    expect(updateManyAndReturn.mock.calls[0]![0]).toMatchObject({
      where: { postId: post, commentId: null, id: { not: decided } },
      data: { status: "resolved", reviewedById: "actor", reviewedAt: now, resolvedAt: now, resolutionNote: "Confirmed", version: { increment: 1 } },
    });
  });

  it("returns no reporter when nothing was open", async () => {
    const updateManyAndReturn = vi.fn().mockResolvedValue([]);
    await expect(closeSiblingReportsInTx({ contentReport: { updateManyAndReturn } } as never, { postId: post, commentId: comment }, { actorId: "actor", isAdmin: true, now: new Date() })).resolves.toEqual([]);
  });
});
