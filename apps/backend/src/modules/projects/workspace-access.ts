import { notificationText } from "../notifications/notification-messages.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { isDeepStrictEqual } from "node:util";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { assertActiveProjectAccount, lockProjectAccounts } from "./project-transaction.js";
import { assertProjectActionAllowed } from "./project-workspace.rules.js";
import { canAccessProjectAsMentor } from "./academic-relationship-access.js";
import { notificationService } from "../notifications/notification.service.js";
import type { WorkspaceLink, WorkspacePerson } from "@trend/shared-types";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";

export type WorkspaceDb = Prisma.TransactionClient;
export function workspaceId(value: string) {
  const id = parseDatabaseId(value);
  if (!id) throw AppError.badRequest("Invalid identifier");
  return id.kind === "uuid" ? { id: id.value } : { legacyMongoId: id.value };
}
export async function withWorkspace<T>(projectId: string, actorId: string, options: { write?: boolean; owner?: boolean; transactional?: boolean; allowArchived?: boolean; allowCompleted?: boolean; mentor?: boolean; mentorScope?: "SHARED_RESOURCES"; accounts?: string[]; timeoutMs?: number }, run: (context: WorkspaceContext) => Promise<T>) {
  const db = getPrisma();
  const [project, actor] = await Promise.all([db.project.findUnique({ where: workspaceId(projectId) }), db.user.findUnique({ where: workspaceId(actorId) })]);
  if (!project || project.deletedAt || !actor) throw AppError.notFound("Project not found");

  // Fast lock-free read path: never acquire exclusive FOR UPDATE row locks on projects for read-only GETs,
  // so concurrent tab/widget requests execute in parallel under PostgreSQL MVCC instead of serializing.
  const isMutation = Boolean(options.write || options.owner || options.transactional || options.accounts?.length);
  if (!isMutation) {
    if (!actor.isActive || actor.accountStatus !== "ACTIVE") throw AppError.unauthorized();
    if (!actor.emailVerifiedAt) throw new AppError(403, "EMAIL_VERIFICATION_REQUIRED", "Verify your email before continuing");
    const tx = db as unknown as WorkspaceDb;
    let role: "OWNER" | "MEMBER" | null = project.ownerId === actor.id ? "OWNER" : null;
    if (!role) {
      const member = await db.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: actor.id } }, select: { status: true } });
      if (member?.status === "ACTIVE") role = "MEMBER";
    }
    if (!role && (!options.mentor || options.mentorScope !== "SHARED_RESOURCES" || !await canAccessProjectAsMentor(project.id, actor.id, tx))) {
      throw AppError.notFound("Mở không gian cố vấn để xem nội dung được chia sẻ");
    }
    return run({ tx, project, actorId: actor.id, role, inTransaction: false });
  }

  return db.$transaction(async tx => {
    await lockProjectAccounts(tx, [actor.id, ...(options.accounts ?? [])], project.id);
    await assertActiveProjectAccount(tx, actor.id);
    const [live, member] = await Promise.all([
      tx.project.findUniqueOrThrow({ where: { id: project.id } }),
      project.ownerId === actor.id
        ? Promise.resolve(null)
        : tx.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: actor.id } }, select: { status: true } }),
    ]);
    if (live.deletedAt) throw AppError.notFound("Project not found");
    const role = live.ownerId === actor.id ? "OWNER" as const : member?.status === "ACTIVE" ? "MEMBER" as const : null;
    if (role) {
      if (!options.allowArchived) {
        assertProjectActionAllowed(role, live.status, options.owner ? "EDIT_SETTINGS" : "CONTRIBUTE");
      }
    } else if (!options.mentor || options.mentorScope !== "SHARED_RESOURCES" || !await canAccessProjectAsMentor(live.id, actor.id, tx)) {
      throw AppError.notFound("Mở không gian cố vấn để xem nội dung được chia sẻ");
    }
    if (options.write && !options.allowArchived && live.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    if (options.write && !options.allowArchived && !options.allowCompleted && live.status === "COMPLETED") {
      throw AppError.conflict("Completed projects are read-only for active research work. Reopen the project to make changes.");
    }
    return run({ tx, project: live, actorId: actor.id, role, inTransaction: true });
  }, { maxWait: 10000, timeout: options.timeoutMs ?? 20000 });
}
export type WorkspaceContext = { tx: WorkspaceDb; project: NonNullable<Awaited<ReturnType<WorkspaceDb["project"]["findUnique"]>>>; actorId: string; role: "OWNER" | "MEMBER" | null; inTransaction?: boolean };
/**
 * Serializes opportunistic maintenance triggered from read paths behind a non-blocking
 * per-project advisory lock + project row lock so concurrent GET polls never race or
 * collide with write transactions (e.g. duplicate P2002 decisions/obligations).
 */
export async function withProjectMaintenanceLock(
  c: WorkspaceContext,
  run: (locked: WorkspaceContext) => Promise<void>,
): Promise<void> {
  if (c.inTransaction) {
    await run(c);
    return;
  }
  const db = getPrisma();
  await db.$transaction(async tx => {
    const [lockRow] = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtext(${`project-maintenance:${c.project.id}`})) AS locked
    `;
    if (!lockRow?.locked) return;
    await tx.$queryRaw`SELECT id FROM projects WHERE id = ${c.project.id}::uuid FOR UPDATE`;
    const live = await tx.project.findUnique({ where: { id: c.project.id } });
    if (!live || live.deletedAt) return;
    await run({ ...c, tx, project: live, inTransaction: true });
  }, { maxWait: 5000, timeout: 15000 });
}
export function jsonSnapshot(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
export async function workspacePeople(tx: WorkspaceDb, ids: string[], viewerId?: string): Promise<Map<string, WorkspacePerson>> {
  const uniqueIds = [...new Set(ids)];
  if (!uniqueIds.length) return new Map();
  const rows = await tx.user.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } });
  const avatars = await resolveCanonicalAvatarMap(rows, { viewerId, authenticatedViewer: true, db: tx });
  return new Map(rows.map(row => {
    const avatarUrl = avatars.get(row.id);
    return [row.id, { id: row.id, name: row.fullName || "Researcher", ...(avatarUrl ? { avatarUrl } : {}) }];
  }));
}
export function workspacePerson(people: Map<string, WorkspacePerson>, id: string): WorkspacePerson { return people.get(id) ?? { id, name: "Researcher" }; }
export async function workspaceEvent(context: WorkspaceContext, type: string, entityKind: string, entityId: string, metadata: Prisma.InputJsonValue = {}, requestKey?: string) {
  const version = metadata && typeof metadata === "object" && !Array.isArray(metadata) && "version" in metadata && typeof metadata.version === "number" ? metadata.version : undefined;
  return context.tx.projectActivity.create({ data: { projectId: context.project.id, actorId: context.actorId, type, entityKind, entityId, metadata, sourceModule: entityKind.slice(0, 32), artifactVersion: version, idempotencyKey: requestKey ?? (version ? `${type}:${entityId}:${version}` : undefined) } });
}
export async function workspaceRevision<T extends { id: string; version: number }>(context: WorkspaceContext, entityKind: string, row: T, creationInput?: unknown) {
  return context.tx.projectWorkspaceRevision.create({ data: { projectId: context.project.id, entityKind, entityId: row.id, version: row.version, actorId: context.actorId, snapshot: jsonSnapshot(creationInput ? { ...row, creationInput } : row) } });
}
/** Compare the original request, even if collaborators have since edited the resource. */
export async function assertWorkspaceRetry(context: WorkspaceContext, entityKind: string, entityId: string, input: unknown) {
  const original = await context.tx.projectWorkspaceRevision.findFirst({ where: { projectId: context.project.id, entityKind, entityId, version: 1 } });
  const snapshot = original?.snapshot as { creationInput?: unknown } | undefined;
  if (!snapshot?.creationInput || !isDeepStrictEqual(snapshot.creationInput, jsonSnapshot(input))) throw AppError.conflict("This request key was already used with different content");
}
export function expectWorkspaceVersion(actual: number, expected: number) { if (actual !== expected) throw AppError.conflict("This item changed. Reload before saving again"); }
export async function assertWorkspaceAssignee(context: WorkspaceContext, id: string | null) {
  if (!id) return;
  await assertActiveProjectAccount(context.tx, id);
  const membership = await context.tx.projectMember.findUnique({ where: { projectId_userId: { projectId: context.project.id, userId: id } } });
  if (context.project.ownerId !== id && membership?.status !== "ACTIVE") throw AppError.badRequest("Choose a current project member");
}
/** Links are references, never access grants. Every target is checked against this project. */
export async function assertWorkspaceLink(context: WorkspaceContext, link: WorkspaceLink | null) {
  if (!link) return;
  const { tx, project } = context;
  let valid = false;
  switch (link.kind) {
    case "TEAM_MESSAGE": valid = Boolean(await tx.projectTeamMessage.findFirst({ where: { id: link.id, projectId: project.id, threadId: null, isDeleted: false } })); break;
    case "PAPER": valid = Boolean(await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId: project.id, paperId: link.id } } })); break;
    case "SCREENING": valid = Boolean(await tx.projectPaper.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "GAP": valid = Boolean(await tx.researchGap.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "EVIDENCE": {
      if (await tx.projectEvidenceItem.findFirst({ where: { id: link.id, projectId: project.id } })) { valid = true; break; }
      const evidence = await tx.gapEvidenceRecord.findUnique({ where: { id: link.id } });
      valid = Boolean(evidence && await tx.researchGap.findFirst({ where: { id: evidence.gapId, projectId: project.id } })); break;
    }
    case "QUESTION": {
      const plan = await tx.researchPlan.findUnique({ where: { projectId: project.id } });
      valid = Array.isArray(plan?.questions) && plan.questions.some(question => question && typeof question === "object" && !Array.isArray(question) && question.id === link.id); break;
    }
    case "MANUSCRIPT": valid = Boolean(await tx.draftWorkspace.findFirst({ where: { id: link.id, projectId: project.id, deletedAt: null } })); break;
    case "MANUSCRIPT_SNAPSHOT": valid = Boolean(await tx.manuscriptSnapshot.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "MENTOR_FEEDBACK": valid = Boolean(await tx.projectDiscussion.findFirst({ where: { id: link.id, projectId: project.id, targetKind: { in: ["MANUSCRIPT_SNAPSHOT", "PLAN_REVISION"] }, mentorRelationshipId: { not: null } } }) || await tx.mentorFeedback.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "PLAN": valid = Boolean(await tx.researchPlan.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "REVIEW_REQUEST": valid = Boolean(await tx.reviewRequest.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "PLAN_REVISION": valid = Boolean(await tx.planRevision.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "REPORT": valid = Boolean(await tx.report.findFirst({ where: { id: link.id, projectId: project.id } })); break;
    case "TREND": valid = Boolean(await tx.projectTrendSnapshot.findFirst({ where: { id: link.id, projectId: project.id } })); break;
  }
  if (!valid) throw AppError.badRequest("The linked item does not belong to this project or is unavailable");
}
/** Minimal durable in-app/push intent. Private research text never enters a notification. */
export async function workspaceNotify(context: WorkspaceContext, recipients: string[], type: string, entityId: string, version: number, taskId?: string) {
  const allowed = await context.tx.projectMember.findMany({ where: { projectId: context.project.id, status: "ACTIVE", userId: { in: recipients } }, select: { userId: true } });
  const ids = new Set(allowed.map(row => row.userId));
  if (recipients.includes(context.project.ownerId)) ids.add(context.project.ownerId);
  ids.delete(context.actorId);
  const keys = {
    ASSIGNMENT: "workspace.assignment",
    REASSIGNMENT: "workspace.reassignment",
    MENTION: "workspace.mention",
    MENTOR_FEEDBACK: "workspace.mentor_feedback",
    TASK_BLOCKED: "workspace.task_blocked",
    TASK_UNBLOCKED: "workspace.task_unblocked",
    TASK_DEADLINE: "workspace.task_deadline",
    MENTOR_TASK_ASSIGNED: "workspace.mentor_task_assigned",
    MENTOR_TASK_WITHDRAWN: "workspace.mentor_task_withdrawn",
    MENTOR_TASK_REQUIREMENTS: "workspace.mentor_task_requirements",
    MENTOR_TASK_REASSIGN_NEEDED: "workspace.mentor_task_reassign_needed",
  } as const;
  const key = keys[type as keyof typeof keys] ?? "workspace.milestone";
  const taskLink = ["ASSIGNMENT", "REASSIGNMENT", "TASK_BLOCKED", "TASK_UNBLOCKED", "TASK_DEADLINE", "MENTOR_TASK_ASSIGNED", "MENTOR_TASK_WITHDRAWN", "MENTOR_TASK_REQUIREMENTS", "MENTOR_TASK_REASSIGN_NEEDED"].includes(type);
  const resolvedTaskId = taskLink ? entityId : taskId;
  for (const userId of ids) {
    await notificationService.create({
      userId, type: `PROJECT_WORKSPACE_${type}`,
      ...notificationText(key),
      targetKind: "project", targetId: context.project.id, eventKey: `WORKSPACE:${type}:${entityId}:${version}:${userId}`,
      ...(resolvedTaskId ? { emailPayload: { taskId: resolvedTaskId } } : {}), emailStatus: "SKIPPED",
    }, context.tx);
  }
}
