import { z } from "zod";
import type { MentorRole, MentorRoleProposal, MentorRolesWorkspace } from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { canAccessProjectAsMentor } from "./academic-relationship-access.js";

const role = z.enum(["UNASSIGNED", "PRIMARY", "SECONDARY"]);
export const proposeMentorRolesSchema = z.object({ clientKey: z.string().uuid(), assignments: z.array(z.object({ relationshipId: z.string().uuid(), role }).strict()).min(1).max(2).refine(items => new Set(items.map(a => a.relationshipId)).size === items.length) }).strict();
export const respondMentorRolesSchema = z.object({ action: z.enum(["ACCEPT", "DECLINE", "CANCEL"]) }).strict();
type Db = Prisma.TransactionClient;
type Assignment = { relationshipId: string; mentorId: string; fullName: string; from: MentorRole; to: MentorRole };
type ProposalData = { ownerId: string; assignments: Assignment[] };
function key(value: string) { const parsed = parseDatabaseId(value); if (!parsed) throw AppError.badRequest("Invalid identifier"); return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }; }
async function context(projectId: string, actorId: string, tx: Db, write = false) {
  const [p, actor] = await Promise.all([tx.project.findUnique({ where: key(projectId) }), tx.user.findUnique({ where: key(actorId) })]);
  if (!p || p.deletedAt) throw AppError.notFound("Project not found");
  if (!actor?.isActive || actor.accountStatus !== "ACTIVE" || !actor.emailVerifiedAt) throw AppError.forbidden();
  if (write) {
    await tx.$queryRaw`SELECT id FROM users WHERE id IN (${Prisma.join([...new Set([actor.id, p.ownerId])].sort().map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM projects WHERE id=${p.id}::uuid FOR UPDATE`;
  }
  const live = await tx.project.findUniqueOrThrow({ where: { id: p.id } });
  const currentActor = await tx.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (!currentActor.isActive || currentActor.accountStatus !== "ACTIVE" || !currentActor.emailVerifiedAt) throw AppError.forbidden();
  if (live.deletedAt) throw AppError.notFound("Project not found");
  if (write && ["ARCHIVED", "COMPLETED"].includes(live.status)) throw AppError.conflict("Project is read-only");
  const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: actor.id } } });
  if (live.ownerId !== actor.id && member?.status !== "ACTIVE" && !await canAccessProjectAsMentor(p.id, actor.id, tx)) throw AppError.forbidden();
  return { p: live, actor };
}
async function rows(tx: Db, projectId: string, _actorId: string, ownerId: string, _readOnly = false): Promise<MentorRolesWorkspace> {
  const active = await tx.mentorRelationship.findMany({ where: { projectId, status: "ACTIVE" }, orderBy: [{ startedAt: "asc" }, { id: "asc" }] });
  const users = await tx.user.findMany({ where: { id: { in: active.map(r => r.mentorUserId) } }, select: { id: true, legacyMongoId: true, fullName: true } });
  const proposals = await tx.projectActivity.findMany({ where: { projectId, type: "MENTOR_ROLES_PROPOSED" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 });
  const responses = await tx.projectActivity.findMany({ where: { projectId, entityKind: "MENTOR_ROLES", entityId: { in: proposals.map(p => p.id) }, type: { not: "MENTOR_ROLES_PROPOSED" } } });
  return { canPropose: false, mentors: active.map(r => { const u = users.find(u => u.id === r.mentorUserId)!; return { relationshipId: r.id, mentorId: publicDatabaseId(u), fullName: u.fullName, role: r.mentorRole as MentorRole }; }), proposals: proposals.map(p => {
    const data = p.metadata as unknown as ProposalData, events = responses.filter(r => r.entityId === p.id);
    const confirmedBy = events.filter(e => e.type === "MENTOR_ROLE_CONFIRMED").flatMap(e => e.actorId ? [e.actorId] : []);
    const status: MentorRoleProposal["status"] = events.some(e => e.type === "MENTOR_ROLES_APPLIED") ? "CONFIRMED" : events.some(e => e.type === "MENTOR_ROLES_DECLINED") ? "DECLINED" : events.some(e => e.type === "MENTOR_ROLES_CANCELLED") ? "CANCELLED" : "SUPERSEDED";
    return { id: p.id, assignments: data.assignments, createdAt: p.createdAt.toISOString(), status, confirmedBy, canConfirm: false, canCancel: false };
  }) };
}
export const mentorRolesService = {
  async read(projectId: string, actorId: string) { return getPrisma().$transaction(async tx => { const { p, actor } = await context(projectId, actorId, tx); return rows(tx, p.id, actor.id, p.ownerId, ["ARCHIVED", "COMPLETED"].includes(p.status)); }); },
  async propose(projectId: string, actorId: string, _input: z.infer<typeof proposeMentorRolesSchema>) {
    return getPrisma().$transaction(async tx => {
      const { p, actor } = await context(projectId, actorId, tx, true);
      if (p.ownerId !== actor.id) throw AppError.forbidden();
      throw AppError.conflict("Người hướng dẫn có vị thế ngang nhau. Chức năng phân vai đã ngừng sử dụng.");
    });
  },
  async respond(projectId: string, actorId: string, proposalId: string, _action: "ACCEPT" | "DECLINE" | "CANCEL") {
    return getPrisma().$transaction(async tx => {
      const { p, actor } = await context(projectId, actorId, tx, true);
      const workspace = await rows(tx, p.id, actor.id, p.ownerId);
      if (!workspace.proposals.some(proposal => proposal.id === proposalId)) throw AppError.notFound("Role proposal not found");
      throw AppError.conflict("Đề xuất phân vai cũ đã kết thúc. Quan hệ hướng dẫn hiện tại được giữ nguyên.");
    });
  },
};
