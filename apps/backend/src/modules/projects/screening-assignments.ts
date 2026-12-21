import type { WorkspaceContext } from "./workspace-access.js";
import { occupiedScreeningSlot } from "./screening-slots.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";

export async function notifyAssignedReviewers(
  c: WorkspaceContext,
  round: { id: string; paperId: string; number: number },
  reviewerIds: string[],
  clientKey: string,
) {
  const recipients = [...new Set(reviewerIds)].filter(id => id !== c.actorId);
  if (!recipients.length) return;
  for (const userId of recipients) {
    await notificationService.create({
      userId, type: "SCREENING_REVIEW_ASSIGNED",
      ...notificationText("screening.review_assigned"),
      targetKind: "project", targetId: c.project.id, paperId: round.paperId,
      // The workspace outbox dispatches only committed assignments. A later
      // reassignment of the same slot has its own command key.
      eventKey: `WORKSPACE:SCREENING_REVIEW_ASSIGNED:${round.id}:${clientKey}:${userId}`,
      emailPayload: { screeningRoundId: round.id }, emailStatus: "SKIPPED",
    }, c.tx);
  }
}

export async function notifyReviewSubmitted(
  c: WorkspaceContext,
  round: { id: string; paperId: string; number: number },
  reviewId: string,
  submitted: number,
  required: number,
) {
  const userId = c.project.ownerId;
  if (userId === c.actorId) return;
  const paper = await c.tx.paper.findUniqueOrThrow({ where: { id: round.paperId }, select: { title: true } });
  const title = paper.title.slice(0, 180);
  // Only report progress. The round may still be blind, even for the owner.
  await notificationService.create({
    userId, type: "SCREENING_REVIEW_SUBMITTED",
    ...notificationText("screening.review_submitted", { round: round.number, submitted, required, title }),
    targetKind: "project", targetId: c.project.id, paperId: round.paperId,
    eventKey: `WORKSPACE:SCREENING_REVIEW_SUBMITTED:${reviewId}:${userId}`,
    emailPayload: { screeningRoundId: round.id }, emailStatus: "SKIPPED",
  }, c.tx);
}

export async function screeningPeople(c: WorkspaceContext) {
  const members = await c.tx.projectMember.findMany({
    where: {
      projectId: c.project.id,
      status: "ACTIVE",
      role: { notIn: ["MENTOR", "ADVISOR"] },
    },
    select: { userId: true },
  });
  const rows = await c.tx.user.findMany({
    where: {
      id: { in: [c.project.ownerId, ...members.map(m => m.userId)] },
      isActive: true,
      accountStatus: "ACTIVE",
      emailVerifiedAt: { not: null },
    },
    select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true },
  });
  const avatars = await resolveCanonicalAvatarMap(rows, { viewerId: c.actorId, authenticatedViewer: true, db: c.tx });
  return rows.map(p => {
    const avatarUrl = avatars.get(p.id);
    return {
      id: p.id,
      name: p.fullName || "Thành viên",
      ...(p.email ? { email: p.email } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(p.id === c.actorId ? { isSelf: true } : {}),
    };
  });
}

export async function effectiveAssignments(c: WorkspaceContext, roundId: string) {
  const [rows, people] = await Promise.all([c.tx.screeningAssignment.findMany({ where: { roundId, projectId: c.project.id, active: true }, orderBy: { reviewerId: "asc" } }), screeningPeople(c)]);
  const active = new Set(people.map(p => p.id));
  const now = new Date();
  // Submitted independent work survives membership changes; unfinished assignments expire after grace period or departure.
  return rows.filter(a => a.submittedAt || (active.has(a.reviewerId) && occupiedScreeningSlot(a, now)));
}
