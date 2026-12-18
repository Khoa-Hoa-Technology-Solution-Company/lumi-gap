import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** Report statuses a moderator can still act on. Escalated reports wait for an Admin. */
export const MODERATOR_OPEN_REPORT_STATUSES = ["open", "claimed", "under_review"] as const;
/** Every status of a report that is still live, escalated included. */
export const LIVE_REPORT_STATUSES = [...MODERATOR_OPEN_REPORT_STATUSES, "escalated"] as const;

export type ReportTarget = { postId: string; commentId: string | null };

/**
 * The live reports on one piece of content that an actor may close. A thread's reports are the ones without a
 * response id; a response's reports are matched by the response id. A moderator never closes a report that waits
 * for Admin review (escalated or copyright), an admin closes those too. `exceptReportId` leaves out the report the
 * actor is deciding on, which the caller updates itself.
 */
export function siblingReportsWhere(target: ReportTarget, isAdmin: boolean, exceptReportId?: string): Prisma.ContentReportWhereInput {
  return {
    ...(target.commentId ? { commentId: target.commentId } : { postId: target.postId, commentId: null }),
    ...(exceptReportId ? { id: { not: exceptReportId } } : {}),
    ...(isAdmin
      ? { status: { in: [...LIVE_REPORT_STATUSES] } }
      : { status: { in: [...MODERATOR_OPEN_REPORT_STATUSES] }, escalatedAt: null, reason: { not: "COPYRIGHT_CONCERN" } }),
  };
}

/**
 * One content decision answers every report on that content: once a moderator hides, restores, removes or keeps
 * hidden a thread or response, the other live reports on it are closed in the same transaction, so the queue never
 * offers a second, opposite decision on content that was just decided. The caller holds the content row lock, which
 * `createReport` and `applyAction` also take first, so no report can be filed or decided in between.
 * Returns the reporters whose report was closed, to notify after commit.
 */
export async function closeSiblingReportsInTx(
  tx: Tx,
  target: ReportTarget,
  input: { actorId: string; isAdmin: boolean; note?: string; exceptReportId?: string; now: Date },
): Promise<string[]> {
  const closed = await tx.contentReport.updateManyAndReturn({
    where: siblingReportsWhere(target, input.isAdmin, input.exceptReportId),
    data: { status: "resolved", reviewedById: input.actorId, reviewedAt: input.now, resolvedAt: input.now, resolutionNote: input.note, claimExpiresAt: null, version: { increment: 1 } },
    select: { reporterId: true },
  });
  return [...new Set(closed.map((report) => report.reporterId))];
}
