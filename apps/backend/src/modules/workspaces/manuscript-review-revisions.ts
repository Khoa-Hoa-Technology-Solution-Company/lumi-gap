import type { Prisma } from "../../generated/prisma/client.js";

export async function findManuscriptReviewRevisions(
  tx: Prisma.TransactionClient,
  projectId: string,
  manuscriptId: string,
  snapshotIds: string[],
  includeExcerpts = true,
) {
  // An excerpt intentionally has no full snapshot reference. Its parent
  // submission records the original manuscript without granting source access.
  const excerptThreads = includeExcerpts ? await tx.submission.findMany({
    where: { projectId, reviewSourceManuscriptId: manuscriptId },
    select: { id: true },
  }) : [];
  const excerptSubmissionIds = excerptThreads.map(thread => thread.id);

  return tx.submissionRevision.findMany({
    where: {
      OR: [
        { manuscriptSnapshotId: { in: snapshotIds } },
        { manuscriptSnapshotId: null, submissionId: { in: excerptSubmissionIds } },
      ],
    },
    select: { id: true, submissionId: true, manuscriptSnapshotId: true },
  });
}
