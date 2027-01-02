import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { assertReviewerInTransaction } from "../reviews/peer-review-access.js";

type Db = Prisma.TransactionClient;
export function isVerifiedLecturer(user: { isActive: boolean; accountStatus: string; emailVerifiedAt: Date | null } | null,
  profile: { academicRole: string | null; roleVerificationStatus: string; positionStatus: string; academicRestrictionCaseId?: string | null } | null) {
  return Boolean(user?.isActive && user.accountStatus === "ACTIVE" && user.emailVerifiedAt && profile?.academicRole === "LECTURER"
    && !profile.academicRestrictionCaseId && profile.roleVerificationStatus === "VERIFIED" && profile.positionStatus === "VERIFIED");
}
export function canManageAcademicRelationships(actorId: string, project: { ownerId: string }) {
  return actorId === project.ownerId;
}
export async function assertAcademicRelationshipManager(projectId: string, actorId: string, db: Db = getPrisma()) {
  const actor = await db.user.findUnique({ where: { id: actorId } });
  if (!actor?.isActive || actor.accountStatus !== "ACTIVE" || !actor.emailVerifiedAt) throw AppError.forbidden("An active, email-verified project owner is required");
  const project = await db.project.findUnique({ where: { id: projectId } });
  if (!project || Boolean(project.deletedAt)) throw AppError.notFound("Project not found");
  if (!canManageAcademicRelationships(actorId, project)) throw AppError.forbidden("Only the project owner can manage academic relationships");
  if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
  return project;
}
export async function canAccessProjectAsMentor(projectId: string, actorId: string, db: Db = getPrisma()) {
  const [user, profile, policies, project] = await Promise.all([
    db.user.findUnique({ where: { id: actorId }, select: { isActive: true, accountStatus: true, emailVerifiedAt: true } }),
    db.academicProfile.findUnique({ where: { userId: actorId }, select: { academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } }),
    db.mentorAccess.findMany({ where: { projectId, mentorUserId: actorId, relationshipId: { not: null }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { relationshipId: true } }),
    db.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } }),
  ]);
  return Boolean(project) && isVerifiedLecturer(user, profile) && (await mailboxPolicyForUser(actorId, db)).primaryTrusted && Boolean(policies.length && await db.mentorRelationship.count({ where: { id: { in: policies.flatMap(p => p.relationshipId ? [p.relationshipId] : []) }, projectId, mentorUserId: actorId, status: "ACTIVE" } }));
}
export async function assertVerifiedLecturer(db: Db, userId: string) {
  return assertReviewerInTransaction(db, userId);
}
export const MAX_MENTOR_ACTIVE_PROJECTS = 10;
export const DEFAULT_MENTOR_MAX_ACTIVE_PROJECTS = 10;
export const CLOSED_MENTORED_PROJECT_STATUSES = ["COMPLETED", "ARCHIVED"] as const;

export function readMaxActiveProjects(supportAvailability: unknown): number | null {
  const rawCap = (supportAvailability as { maxActiveProjects?: unknown } | null)?.maxActiveProjects;
  return typeof rawCap === "number" && Number.isInteger(rawCap) && rawCap > 0
    ? Math.min(rawCap, MAX_MENTOR_ACTIVE_PROJECTS)
    : null;
}

export function effectiveMaxActiveProjects(supportAvailability: unknown): number {
  return readMaxActiveProjects(supportAvailability) ?? DEFAULT_MENTOR_MAX_ACTIVE_PROJECTS;
}

export async function countLiveActiveMentoredProjects(db: Db, mentorUserId: string, excludeProjectId?: string): Promise<number> {
  const activeMentorRels = await db.mentorRelationship.findMany({
    where: { mentorUserId, status: "ACTIVE" },
    select: { projectId: true },
  });
  const distinctProjectIds = [...new Set(activeMentorRels.map(r => r.projectId).filter(pid => pid !== excludeProjectId))];
  if (!distinctProjectIds.length) return 0;
  return db.project.count({
    where: {
      id: { in: distinctProjectIds },
      deletedAt: null,
      status: { notIn: [...CLOSED_MENTORED_PROJECT_STATUSES] },
    },
  });
}

export async function assertMentorHasCapacity(
  db: Db,
  mentorUserId: string,
  options: { excludeProjectId?: string; supportAvailability?: unknown; message?: string } = {},
) {
  const supportAvailability = options.supportAvailability !== undefined
    ? options.supportAvailability
    : (await db.academicProfile.findUnique({ where: { userId: mentorUserId }, select: { supportAvailability: true } }))?.supportAvailability;
  const maxActiveProjects = effectiveMaxActiveProjects(supportAvailability);
  const activeCount = await countLiveActiveMentoredProjects(db, mentorUserId, options.excludeProjectId);
  if (activeCount >= maxActiveProjects) {
    throw AppError.conflict(
      options.message ?? "This Lecturer has reached their mentoring capacity limit",
    );
  }
}

export async function assertAcceptingNewMentorships(db: Db, userId: string) {
  const profile = await assertVerifiedLecturer(db, userId);
  if ((profile.supportAvailability as { enabled?: boolean } | null)?.enabled !== true) throw AppError.conflict("This Lecturer is not open to mentoring");
  return profile;
}
