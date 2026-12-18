import type { MentorCapacity, MentorPositions } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";

export const mentorshipPolicy = {
  maxActiveMentors: 2,
  maxPendingRequests: 2,
  maxPendingPerRole: null,
  expiryDays: 7,
  maxShortlistCandidates: 4,
  withdrawalCooldownMinutes: 5,
} as const;

export function mentorshipCooldownWindows(now: Date, declineHours: number) {
  const declineMs = declineHours * 3_600_000;
  const withdrawMs = Math.min(mentorshipPolicy.withdrawalCooldownMinutes * 60_000, declineMs);
  return {
    declineMs,
    withdrawMs,
    declineSince: new Date(now.getTime() - declineMs),
    withdrawSince: new Date(now.getTime() - withdrawMs),
  };
}

export async function mentorPositions(projectId: string, db: Prisma.TransactionClient = getPrisma()): Promise<MentorPositions> {
  const now = new Date();
  const [active, pending] = await Promise.all([
    db.mentorRelationship.findMany({ where: { projectId, status: "ACTIVE" } }),
    db.mentorshipRequest.findMany({ where: { projectId, status: "PENDING", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { mentorRole: true } }),
  ]);
  const positions = {} as MentorPositions;
  for (const role of ["PRIMARY", "SECONDARY"] as const) {
    const relationship = active.find(r => r.mentorRole === role);
    const count = pending.filter(r => r.mentorRole === role).length;
    positions[role] = { role, status: relationship ? "ASSIGNED" : count ? "INVITING" : "VACANT", pendingRequests: count, relationshipId: relationship?.id };
  }
  positions.UNASSIGNED = { role: "UNASSIGNED", status: active.length >= mentorshipPolicy.maxActiveMentors ? "ASSIGNED" : "VACANT", pendingRequests: pending.filter(r => r.mentorRole === "UNASSIGNED").length };
  return positions;
}

// Caller must hold the project's row lock for every mutation.
// Unified capacity policy: activeMentors + pendingOutgoingInvitations <= maxActiveMentors (2).
// Incoming lecturer proposals (LECTURER_TO_PROJECT), SUPERSEDED revisions, and expired invitations do not reserve slots.
export async function mentorCapacity(projectId: string, db: Prisma.TransactionClient = getPrisma()): Promise<MentorCapacity> {
  const now = new Date();
  const [active, pendingOutgoing] = await Promise.all([
    db.mentorRelationship.count({ where: { projectId, status: "ACTIVE" } }),
    db.mentorshipRequest.count({
      where: {
        projectId,
        direction: "PROJECT_TO_LECTURER",
        status: "PENDING",
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    }),
  ]);
  const used = active + pendingOutgoing;
  return {
    active,
    pendingOutgoing,
    used,
    maximum: mentorshipPolicy.maxActiveMentors,
    remaining: Math.max(0, mentorshipPolicy.maxActiveMentors - used),
    overCapacity: used > mentorshipPolicy.maxActiveMentors,
  };
}

/**
 * Enforces activeMentors + pendingOutgoingInvitations < 2 for actions that allocate a new slot:
 * - sending an outgoing invitation (PROJECT_TO_LECTURER)
 * - accepting an incoming lecturer proposal (LECTURER_TO_PROJECT)
 * - owner counter-proposing an incoming proposal into an outgoing invitation
 */
export async function assertInvitationSlotCapacity(db: Prisma.TransactionClient, projectId: string) {
  const capacity = await mentorCapacity(projectId, db);
  if (capacity.remaining <= 0) {
    throw AppError.conflict(
      capacity.active >= mentorshipPolicy.maxActiveMentors
        ? "Dự án đã có đủ 2 giảng viên đang hướng dẫn. Hãy kết thúc một quan hệ hướng dẫn trước khi mời thêm."
        : "Dự án đã dùng hết 2 suất hướng dẫn (gồm cố vấn đang hướng dẫn và lời mời đang chờ phản hồi). Hãy thu hồi lời mời đang chờ hoặc kết thúc hướng dẫn hiện tại trước khi mời thêm.",
    );
  }
  return capacity;
}

/**
 * Enforces activeMentors < 2 for actions that do not increase active + pendingOutgoing:
 * - lecturer accepting an already-pending outgoing invitation (converts its reserved pending slot to active)
 * - incoming lecturer proposal/application submission (does not reserve a slot until Owner accepts)
 */
export async function assertActiveMentorCapacity(db: Prisma.TransactionClient, projectId: string) {
  const capacity = await mentorCapacity(projectId, db);
  if (capacity.active >= mentorshipPolicy.maxActiveMentors) {
    throw AppError.conflict("Dự án đã có đủ 2 giảng viên đang hướng dẫn. Bạn không thể tiếp nhận thêm người hướng dẫn mới.");
  }
  return capacity;
}

export const assertMentorCapacity = assertInvitationSlotCapacity;
