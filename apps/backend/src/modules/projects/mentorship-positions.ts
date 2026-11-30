import type { MentorPositions } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";

export const mentorshipPolicy = { maxActiveMentors: 2, maxPendingRequests: null, maxPendingPerRole: null, expiryDays: null } as const;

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

// Caller must hold the project's row lock for every mutation. Pending requests do not reserve capacity.
export async function mentorCapacity(projectId: string, db: Prisma.TransactionClient = getPrisma()) {
  const active = await db.mentorRelationship.count({ where: { projectId, status: "ACTIVE" } });
  return { active, maximum: mentorshipPolicy.maxActiveMentors, remaining: Math.max(0, mentorshipPolicy.maxActiveMentors - active) };
}
export async function assertMentorCapacity(db: Prisma.TransactionClient, projectId: string) {
  const capacity = await mentorCapacity(projectId, db);
  if (!capacity.remaining) throw AppError.conflict("Dự án đã có đủ hai người hướng dẫn. Các lời mời đang chờ vẫn được giữ; bạn có thể phản hồi khi dự án còn chỗ.");
  return capacity;
}
