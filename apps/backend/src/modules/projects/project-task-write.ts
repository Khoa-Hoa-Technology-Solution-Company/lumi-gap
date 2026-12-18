import { isDeepStrictEqual } from "node:util";
import type { Prisma, ProjectTask } from "../../generated/prisma/client.js";
import { workspaceEvent, workspaceNotify, workspacePeople, workspacePerson, workspaceRevision, type WorkspaceContext } from "./workspace-access.js";

export const bumpBoard = (context: WorkspaceContext) => context.tx.project.update({ where: { id: context.project.id }, data: { taskBoardVersion: { increment: 1 } } });

export async function taskChangeEvents(context: WorkspaceContext, row: ProjectTask, previous: ProjectTask | null, sourceFeedbackId?: string) {
  await workspaceEvent(context, !previous ? "TASK_CREATED" : previous.status !== row.status ? "TASK_STATUS_CHANGED" : "TASK_UPDATED", "TASK", row.id, { version: row.version, status: row.status, previousStatus: previous?.status ?? null, ...(sourceFeedbackId ? { sourceFeedbackId } : {}) });
  if (row.status === "DONE" && previous?.status !== "DONE") await workspaceEvent(context, "TASK_COMPLETED", "TASK", row.id, { version: row.version, parentTaskId: row.parentTaskId, assigneeId: row.assigneeId });
  if (previous && (row.targetKind !== previous.targetKind || row.targetId !== previous.targetId) && row.targetId) await workspaceEvent(context, "TASK_ARTIFACT_LINKED", "TASK", row.id, { version: row.version });
  if (row.assigneeId !== previous?.assigneeId) {
    if (row.assigneeId) await workspaceNotify(context, [row.assigneeId], "ASSIGNMENT", row.id, row.version);
    if (previous?.assigneeId) await workspaceNotify(context, [previous.assigneeId], "REASSIGNMENT", row.id, row.version);
  }
  if (previous && row.status !== previous.status && (row.status === "BLOCKED" || previous.status === "BLOCKED")) await workspaceNotify(context, [row.assigneeId, row.createdById].filter((id): id is string => Boolean(id)), row.status === "BLOCKED" ? "TASK_BLOCKED" : "TASK_UNBLOCKED", row.id, row.version);
  if (previous && row.assigneeId && row.assigneeId === previous.assigneeId) {
    const deadlineChanged = row.dueAt?.toISOString() !== previous.dueAt?.toISOString();
    const requirementsChanged = row.targetKind === "MENTOR_FEEDBACK" && (row.title !== previous.title || row.description !== previous.description);
    if (requirementsChanged || deadlineChanged) await workspaceNotify(context, [row.assigneeId], requirementsChanged ? "MENTOR_TASK_REQUIREMENTS" : "TASK_DEADLINE", row.id, row.version);
  }
}
export async function taskRevision(context: WorkspaceContext, row: ProjectTask, previous: ProjectTask | null, creationInput?: unknown, updateInput?: unknown) {
  const fields = ["title", "description", "status", "priority", "blockedReason", "assigneeId", "dueAt", "milestoneId", "parentTaskId", "checklist", "targetKind", "targetId", "sortOrder", "deletedAt"] as const;
  const people = await workspacePeople(context.tx, [row.assigneeId, previous?.assigneeId].filter((id): id is string => Boolean(id)));
  const display = (field: typeof fields[number], value: unknown) => field === "assigneeId" ? value ? workspacePerson(people, String(value)).name : null : value instanceof Date ? value.toISOString() : value;
  const changes = previous ? fields.filter(field => !isDeepStrictEqual(previous[field], row[field])).map(field => ({ field, before: display(field, previous[field]), after: display(field, row[field]) })) : [];
  await workspaceRevision(context, "TASK", { ...row, changes, ...(updateInput ? { updateInput } : {}) }, creationInput);
}
export async function createWorkspaceTask(context: WorkspaceContext, fields: Omit<Prisma.ProjectTaskUncheckedCreateInput, "projectId" | "createdById">, creationInput: unknown) {
  const row = await context.tx.projectTask.create({ data: { ...fields, projectId: context.project.id, createdById: context.actorId } });
  await taskRevision(context, row, null, creationInput);
  await bumpBoard(context);
  await taskChangeEvents(context, row, null, row.targetKind === "MENTOR_FEEDBACK" ? row.targetId ?? undefined : undefined);
  return row;
}
