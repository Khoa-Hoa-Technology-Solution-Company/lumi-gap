import type { MentorshipHistoryStatus } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";

type Relationship = { id: string; projectId: string; status: string };

export async function mentorshipHistoryStatuses(tx: Prisma.TransactionClient, relationships: Relationship[]) {
  const ended = relationships.filter(row => row.status !== "ACTIVE");
  const events = ended.length ? await tx.researchEvidenceEvent.findMany({
    where: { projectId: { in: [...new Set(ended.map(row => row.projectId))] },
      resourceId: { in: ended.map(row => row.id) }, eventType: "MENTORSHIP_CLOSEOUT_RECORDED",
      resourceKind: "MENTOR_RELATIONSHIP" },
    select: { projectId: true, resourceId: true, metadata: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }) : [];
  const outcomes = new Map(events.map(event => [event.projectId + ":" + event.resourceId,
    (event.metadata as { completionKind?: unknown } | null)?.completionKind]));
  return new Map(relationships.map(row => {
    const outcome = outcomes.get(row.projectId + ":" + row.id);
    const status: MentorshipHistoryStatus = row.status === "ACTIVE" ? "ACTIVE"
      : outcome === "COMPLETED" || outcome === "ENDED_EARLY" ? outcome : "ENDED";
    return [row.id, status];
  }));
}
