import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { taskQuerySchema, taskBoardQuerySchema } from "./dto/project-workspace.schema.js";
import { Prisma, type ProjectTask } from "../../generated/prisma/client.js";
import type { MoveWorkspaceTask, SaveWorkspaceTask, TaskChecklistItem, WorkspaceTaskBoard, WorkspaceTaskMentorOrigin, WorkspaceTaskStatus, WorkspaceTask, WorkspacePerson, WorkspacePage, WorkspaceMilestone, WorkspaceComment, WorkspaceRevision, WorkspaceTaskDetail } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, workspacePeople, workspacePerson, assertWorkspaceAssignee, assertWorkspaceLink, assertWorkspaceRetry, expectWorkspaceVersion, workspaceEvent, workspaceNotify, workspaceRevision, type WorkspaceContext } from "./workspace-access.js";
import { bumpBoard, createWorkspaceTask, taskChangeEvents, taskRevision } from "./project-task-write.js";
import { authorizedPlanRevision } from "./project-plan.service.js";
import { effectiveMentorAccess } from "./mentor-access.service.js";
import { parseStoredGuidance, parseStoredResultReport } from "./mentor-progress-guidance.js";

type Page = { page: number; pageSize: number };
const pageOf = <T>(items: T[], total: number, query: Page): WorkspacePage<T> => ({ items, total, page: query.page, pageSize: query.pageSize, hasNext: query.page * query.pageSize < total });
const paging = (query: Page) => ({ take: query.pageSize, skip: (query.page - 1) * query.pageSize });
export function workspaceTaskDto(row: ProjectTask, people: Map<string, WorkspacePerson>): WorkspaceTask {
  return { deletedAt: row.deletedAt?.toISOString() ?? null, priority: row.priority, sortOrder: row.sortOrder, parentTaskId: row.parentTaskId, checklist: row.checklist as unknown as TaskChecklistItem[], completedBy: row.completedById ? workspacePerson(people, row.completedById) : null, subtaskCount: 0, completedSubtaskCount: 0, id: row.id, title: row.title, description: row.description, status: row.status as WorkspaceTask["status"], blockedReason: row.blockedReason, assignee: row.assigneeId ? workspacePerson(people, row.assigneeId) : null, creator: workspacePerson(people, row.createdById), milestoneId: row.milestoneId, dueAt: row.dueAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null, link: row.targetKind && row.targetId ? { kind: row.targetKind as NonNullable<WorkspaceTask["link"]>["kind"], id: row.targetId } : null, version: row.version, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
function milestoneDto(row: { id: string; title: string; description: string; dueAt: Date | null; status: string; version: number }): WorkspaceMilestone {
  return { id: row.id, title: row.title, description: row.description, dueAt: row.dueAt?.toISOString() ?? null, status: row.status as WorkspaceMilestone["status"], version: row.version };
}
async function requireTask(context: WorkspaceContext, id: string, includeDeleted = false) {
  const row = await context.tx.projectTask.findFirst({ where: { id, projectId: context.project.id, ...(!includeDeleted ? { deletedAt: null } : {}) } });
  if (!row) throw AppError.notFound("Task not found");
  return row;
}
async function isActiveProjectAssignee(context: WorkspaceContext, userId: string | null): Promise<boolean> {
  if (!userId) return true;
  if (userId === context.project.ownerId) return true;
  const member = await context.tx.projectMember.findUnique({
    where: { projectId_userId: { projectId: context.project.id, userId } },
    select: { status: true },
  });
  return member?.status === "ACTIVE";
}
async function commentsFor(context: WorkspaceContext, targetKind: string, targetId: string, query: Page): Promise<WorkspacePage<WorkspaceComment>> {
  const where = { projectId: context.project.id, targetKind, targetId };
  const [rows, total] = await Promise.all([context.tx.projectWorkspaceComment.findMany({ where, ...paging(query), orderBy: [{ createdAt: "asc" }, { id: "asc" }] }), context.tx.projectWorkspaceComment.count({ where })]);
  const people = await workspacePeople(context.tx, rows.map(row => row.authorId), context.actorId);
  return pageOf(rows.map(row => ({ id: row.id, body: row.body, author: workspacePerson(people, row.authorId), createdAt: row.createdAt.toISOString() })), total, query);
}
export async function workspaceHistory(context: WorkspaceContext, entityKind: string, entityId: string, query: Page): Promise<WorkspacePage<WorkspaceRevision>> {
  const where = { projectId: context.project.id, entityKind, entityId };
  const [rows, total] = await Promise.all([context.tx.projectWorkspaceRevision.findMany({ where, ...paging(query), orderBy: { version: "desc" } }), context.tx.projectWorkspaceRevision.count({ where })]);
  const people = await workspacePeople(context.tx, rows.map(row => row.actorId));
  return pageOf(rows.map(row => ({ id: row.id, version: row.version, snapshot: row.snapshot as Record<string, unknown>, actor: workspacePerson(people, row.actorId), createdAt: row.createdAt.toISOString() })), total, query);
}
type TaskQuery = Partial<z.infer<typeof taskQuerySchema>> & Page;
const taskStatuses: WorkspaceTaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
function taskWhere(context: WorkspaceContext, query: TaskQuery): Prisma.ProjectTaskWhereInput {
  return {
    projectId: context.project.id, deletedAt: null,
    ...(query.q ? { title: { contains: query.q, mode: "insensitive" } } : {}),
    ...(query.status ? { status: query.status } : {}), ...(query.priority ? { priority: query.priority } : {}),
    ...(query.milestoneId ? { milestoneId: query.milestoneId } : {}), ...(query.parentTaskId ? { parentTaskId: query.parentTaskId } : {}),
    ...(query.mine === "1" ? { assigneeId: context.actorId } : query.unassigned === "1" ? { assigneeId: null } : query.assigneeId ? { assigneeId: query.assigneeId } : {}),
    ...(query.overdue === "1" ? { AND: [{ status: { not: "DONE" } }, { dueAt: { lt: new Date(new Date().toISOString().slice(0, 10)) } }] } : {}),
    ...(query.mentorProposed === "1" ? { targetKind: "MENTOR_FEEDBACK" } : query.mentorProposed === "0" ? { OR: [{ targetKind: null }, { targetKind: { not: "MENTOR_FEEDBACK" } }] } : {}),
    ...(query.completedSince ? { completedAt: { gte: new Date(query.completedSince) } } : {}),
  };
}
export async function taskDtos(context: WorkspaceContext, rows: ProjectTask[]): Promise<WorkspaceTask[]> {
  const feedbackIds = [...new Set(rows.filter(row => row.targetKind === "MENTOR_FEEDBACK" && row.targetId).map(row => row.targetId!))];
  const [people, children, feedbackRows] = await Promise.all([
    workspacePeople(context.tx, rows.flatMap(row => [row.createdById, ...[row.assigneeId, row.completedById].filter((id): id is string => Boolean(id))])),
    context.tx.projectTask.groupBy({ by: ["parentTaskId", "status"], where: { projectId: context.project.id, deletedAt: null, parentTaskId: { in: rows.map(row => row.id) } }, _count: true }),
    feedbackIds.length
      ? context.tx.mentorFeedback.findMany({ where: { id: { in: feedbackIds }, projectId: context.project.id }, select: { id: true, accessId: true, authorId: true, status: true, body: true, assignmentShareId: true } })
      : Promise.resolve([]),
  ]);

  const originByTaskFeedback = new Map<string, WorkspaceTaskMentorOrigin>();
  if (feedbackRows.length) {
    const accessIds = [...new Set(feedbackRows.map(f => f.accessId))];
    const [accessRows, intentEvents, resultEvents, assignmentShares] = await Promise.all([
      context.tx.mentorAccess.findMany({ where: { id: { in: accessIds }, projectId: context.project.id } }),
      context.tx.mentorAccessEvent.findMany({
        where: { projectId: context.project.id, type: "FEEDBACK_CREATED", OR: feedbackRows.map(f => ({ details: { path: ["feedbackId"], equals: f.id } })) },
        select: { details: true },
      }),
      context.tx.$queryRaw<Array<{ details: Prisma.JsonValue; createdAt: Date; status: string; response: string }>>`
        SELECT DISTINCT ON (f.reply_to_id, e.details->'resultReport'->>'taskId')
          e.details, f.created_at AS "createdAt", f.status, f.response
        FROM mentor_feedback f
        JOIN mentor_access_events e ON e.access_id=f.access_id AND e.project_id=f.project_id
          AND e.type='FEEDBACK_CREATED' AND e.details->>'feedbackId'=f.id::text AND e.details ? 'resultReport'
        WHERE f.project_id=${context.project.id}::uuid
          AND f.reply_to_id IN (${Prisma.join(feedbackRows.map(row => Prisma.sql`${row.id}::uuid`))})
        ORDER BY f.reply_to_id, e.details->'resultReport'->>'taskId', f.created_at DESC, f.id DESC`,
      context.tx.mentorResourceShare.findMany({
        where: { projectId: context.project.id, revokedAt: null, id: { in: feedbackRows.flatMap(row => row.assignmentShareId ? [row.assignmentShareId] : []) } },
        select: { id: true, title: true },
      }),
    ]);
    const assignmentShareById = new Map(assignmentShares.map(share => [share.id, share]));
    const mentorIds = [...new Set(accessRows.map(a => a.mentorUserId))];
    const [mentorPeople, effectiveEntries] = await Promise.all([
      workspacePeople(context.tx, mentorIds),
      Promise.all(accessRows.map(async a => [a.id, await effectiveMentorAccess(context.tx, a)] as const)),
    ]);
    const accessMap = new Map(accessRows.map(a => [a.id, a]));
    const effectiveMap = new Map(effectiveEntries);
    const intentMap = new Map<string, NonNullable<ReturnType<typeof parseStoredGuidance>>>();
    for (const evt of intentEvents) {
      const details = evt.details as { feedbackId?: string; guidance?: unknown };
      const parsed = parseStoredGuidance(details.guidance);
      if (parsed && details.feedbackId) intentMap.set(details.feedbackId, parsed);
    }
    const latestResultByKey = new Map<string, { at: string; summary: string; note?: string; review: WorkspaceTaskMentorOrigin["latestResultReview"] }>();
    for (const evt of resultEvents) {
      const details = evt.details as { guidanceRootId?: string; resultReport?: unknown };
      const parsed = parseStoredResultReport(details.resultReport);
      if (!parsed || !details.guidanceRootId) continue;
      const key = `${details.guidanceRootId}:${parsed.taskId}`;
      if (!latestResultByKey.has(key)) {
        latestResultByKey.set(key, { at: parsed.reportedAt || evt.createdAt.toISOString(), summary: parsed.summary, note: evt.response || undefined, review: evt.status === "ACCEPTED" ? "CONFIRMED" : evt.status === "REJECTED" ? "NEEDS_SUPPLEMENT" : "PENDING" });
      }
    }
    for (const row of rows) {
      if (row.targetKind !== "MENTOR_FEEDBACK" || !row.targetId) continue;
      const fb = feedbackRows.find(f => f.id === row.targetId);
      if (!fb) continue;
      const accessRow = accessMap.get(fb.accessId);
      if (!accessRow) continue;
      const g = intentMap.get(fb.id);
      const latestResult = latestResultByKey.get(`${fb.id}:${row.id}`);
      originByTaskFeedback.set(row.id, {
        feedbackId: fb.id,
        accessId: fb.accessId,
        mentorId: accessRow.mentorUserId,
        mentorName: workspacePerson(mentorPeople, accessRow.mentorUserId).name,
        proposalStatus: fb.status as WorkspaceTaskMentorOrigin["proposalStatus"],
        canReportResult: fb.status === "ASSIGNED" ? row.assigneeId === context.actorId : undefined,
        originalOutcome: g?.taskProposal?.expectedOutcome,
        assignmentShare: fb.assignmentShareId ? assignmentShareById.get(fb.assignmentShareId) : undefined,
        proposalTitle: g?.taskProposal?.title ?? g?.title ?? fb.body.slice(0, 120),
        suggestedDueAt: g?.taskProposal?.suggestedDueAt ?? null,
        sourceReportId: g?.taskProposal?.sourceFeedbackId ?? null,
        sourceReportTitle: g?.taskProposal?.sourceReportTitle ?? null,
        latestResultAt: latestResult?.at ?? null,
        latestResultSummary: latestResult?.summary ?? null,
        latestResultReview: latestResult?.review,
        latestResultNote: latestResult?.note,
        mentorAccessEffective: Boolean(effectiveMap.get(fb.accessId)) && accessRow.permissions.includes("MENTOR_CHAT"),
      });
    }
  }

  return rows.map(row => ({
    ...workspaceTaskDto(row, people),
    subtaskCount: children.filter(child => child.parentTaskId === row.id).reduce((n, child) => n + child._count, 0),
    completedSubtaskCount: children.filter(child => child.parentTaskId === row.id && child.status === "DONE").reduce((n, child) => n + child._count, 0),
    ...(originByTaskFeedback.has(row.id) ? { mentorOrigin: originByTaskFeedback.get(row.id)! } : {}),
  }));
}
async function taskPage(context: WorkspaceContext, query: TaskQuery) {
  const where = taskWhere(context, query);
  const order: Prisma.ProjectTaskOrderByWithRelationInput[] =
    query.sort === "due" ? [{ dueAt: { sort: "asc", nulls: "last" } }]
      : query.sort === "priority" ? [{ priority: "desc" }]
        : query.sort === "title" ? [{ title: "asc" }]
          : query.sort === "updated" ? [{ updatedAt: "desc" }]
            : query.sort === "completed" ? [{ completedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }, { id: "desc" }]
              : query.sort === "completed_asc" ? [{ completedAt: { sort: "asc", nulls: "first" } }, { updatedAt: "asc" }, { id: "asc" }]
                : query.status === "DONE" && query.sort === "manual" ? [{ completedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }, { id: "desc" }]
                  : [{ sortOrder: "asc" }];
  const [rows, total] = await Promise.all([context.tx.projectTask.findMany({ where, ...paging(query), orderBy: [...order, { id: "asc" }] }), context.tx.projectTask.count({ where })]);
  return pageOf(await taskDtos(context, rows), total, query);
}
async function assertTaskProgress(context: WorkspaceContext, previous: ProjectTask | null, status: string, parentTaskId: string | null, blockedReason: string) {
  if (status === "BLOCKED" && !blockedReason.trim()) throw AppError.badRequest("Explain what is blocking this task");
  if (parentTaskId) {
    const parent = await requireTask(context, parentTaskId);
    if (parent.id === previous?.id || parent.parentTaskId) throw new AppError(400, "TASK_PARENT_INVALID", "Subtasks support exactly one level");
    if (previous && await context.tx.projectTask.count({ where: { parentTaskId: previous.id, deletedAt: null } })) throw new AppError(400, "TASK_PARENT_INVALID", "A parent task cannot become a subtask");
    if (parent.status === "DONE" && status !== "DONE") throw new AppError(409, "TASK_PARENT_DONE", "Reopen the parent before adding or reopening unfinished work");
  }
  if (status === "DONE" && previous && await context.tx.projectTask.count({ where: { projectId: context.project.id, parentTaskId: previous.id, deletedAt: null, status: { not: "DONE" } } })) throw new AppError(409, "TASK_SUBTASKS_OPEN", "Complete all subtasks before completing the parent");
}
export const projectTasksService = {
  async list(projectId: string, actorId: string, query: TaskQuery): Promise<WorkspacePage<WorkspaceTask>> {
    return withWorkspace(projectId, actorId, {}, context => taskPage(context, query));
  },
  async board(projectId: string, actorId: string, query: z.infer<typeof taskBoardQuerySchema>): Promise<WorkspaceTaskBoard> {
    return withWorkspace(projectId, actorId, {}, async context => {
      const pages = [query.todoPage, query.progressPage, query.blockedPage, query.donePage];
      const columns = await Promise.all(taskStatuses.map((status, index) => {
        // Bound the DONE column query to 5 items on the Kanban preview to avoid overfetching
        // while preserving the true total completed count.
        const pageSize = status === "DONE" ? Math.min(query.pageSize, 5) : query.pageSize;
        return taskPage(context, { ...query, status, page: pages[index]!, pageSize });
      }));
      return { boardVersion: context.project.taskBoardVersion, columns: Object.fromEntries(taskStatuses.map((status, i) => [status, columns[i]])) as WorkspaceTaskBoard["columns"] };
    });
  },
  async detail(projectId: string, actorId: string, id: string, query: Page): Promise<WorkspaceTaskDetail> {
    return withWorkspace(projectId, actorId, {}, async context => {
      const task = await requireTask(context, id, true);
      const [tasks, comments, history] = await Promise.all([taskDtos(context, [task]), commentsFor(context, "TASK", id, query), workspaceHistory(context, "TASK", id, query)]);
      const activeMentorAssignment = tasks[0]?.mentorOrigin?.proposalStatus === "ASSIGNED" && Boolean(tasks[0]?.mentorOrigin?.mentorAccessEffective);
      return { task: tasks[0]!, canDelete: !activeMentorAssignment && !task.deletedAt && context.project.status !== "ARCHIVED" && (context.role === "OWNER" || task.createdById === context.actorId), comments, history };
    });
  },
  async save(projectId: string, actorId: string, input: SaveWorkspaceTask & { clientKey?: string; expectedVersion?: number }, id?: string) {
    return withWorkspace(projectId, actorId, { write: true, accounts: input.assigneeId ? [input.assigneeId] : [] }, async context => {
      const previous = id ? await requireTask(context, id) : input.clientKey ? await context.tx.projectTask.findUnique({ where: { projectId_createdById_clientKey: { projectId: context.project.id, createdById: context.actorId, clientKey: input.clientKey } } }) : null;
      // Keep legacy create retry payloads byte-for-byte compatible when new optional fields are absent.
      const creationInput = { title: input.title, description: input.description, status: input.status, blockedReason: input.blockedReason, assigneeId: input.assigneeId, milestoneId: input.milestoneId, dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null, link: input.link, ...(input.priority !== undefined ? { priority: input.priority } : {}), ...(input.parentTaskId !== undefined ? { parentTaskId: input.parentTaskId } : {}), ...(input.checklist !== undefined ? { checklist: input.checklist } : {}) };
      if (!id && previous) {
        await assertWorkspaceRetry(context, "TASK", previous.id, creationInput);
        if (previous.deletedAt) throw AppError.conflict("This task was deleted. Use a new request key to create another task");
        return { id: previous.id, version: previous.version };
      }
      if (previous) {
        if (previous.version !== input.expectedVersion) {
          const retry = await context.tx.projectWorkspaceRevision.findFirst({ where: { entityKind: "TASK", entityId: previous.id, version: (input.expectedVersion ?? 0) + 1, actorId: context.actorId } });
          if (retry && isDeepStrictEqual((retry.snapshot as { updateInput?: unknown }).updateInput, creationInput)) return { id: previous.id, version: retry.version };
        }
        expectWorkspaceVersion(previous.version, input.expectedVersion!);
      }
      let resolvedAssigneeId = input.assigneeId;
      if (!previous || previous.assigneeId !== input.assigneeId) {
        await assertWorkspaceAssignee(context, input.assigneeId);
      } else if (previous.status === "DONE" && input.status !== "DONE" && resolvedAssigneeId) {
        // Reopening a historically completed task never keeps a departed member assigned to active work.
        if (!(await isActiveProjectAssignee(context, resolvedAssigneeId))) {
          resolvedAssigneeId = null;
        }
      }
      const currentMentorFeedback = previous?.targetKind === "MENTOR_FEEDBACK" && previous.targetId;
      const incomingMentorFeedback = input.link?.kind === "MENTOR_FEEDBACK" && input.link.id;
      if ((currentMentorFeedback || incomingMentorFeedback) && currentMentorFeedback !== incomingMentorFeedback) {
        const direct = await context.tx.mentorFeedback.findFirst({
          where: { projectId: context.project.id, id: { in: [currentMentorFeedback, incomingMentorFeedback].filter((value): value is string => typeof value === "string") }, status: { in: ["ASSIGNED", "WITHDRAWN"] } },
          select: { id: true },
        });
        if (direct) throw AppError.conflict("The original mentor assignment link cannot be changed.");
      }
      await assertWorkspaceLink(context, input.link);
      const parentTaskId = input.parentTaskId === undefined ? previous?.parentTaskId ?? null : input.parentTaskId;
      await assertTaskProgress(context, previous, input.status, parentTaskId, input.blockedReason);
      if (input.milestoneId && !await context.tx.projectMilestone.findFirst({ where: { id: input.milestoneId, projectId: context.project.id } })) throw AppError.badRequest("Milestone does not belong to this project");
      const end = !previous || previous.status !== input.status ? await context.tx.projectTask.aggregate({ where: { projectId: context.project.id, status: input.status, deletedAt: null }, _max: { sortOrder: true } }) : null;
      const fields = { title: input.title, description: input.description, status: input.status, blockedReason: input.status === "BLOCKED" ? input.blockedReason.trim() : "", assigneeId: resolvedAssigneeId, milestoneId: input.milestoneId, priority: input.priority ?? previous?.priority ?? "MEDIUM", parentTaskId, checklist: input.checklist ?? previous?.checklist ?? [], dueAt: input.dueAt ? new Date(input.dueAt.slice(0, 10)) : null, completedAt: input.status === "DONE" ? previous?.completedAt ?? new Date() : null, completedById: input.status === "DONE" ? previous?.status === "DONE" ? previous.completedById : context.actorId : null, targetKind: input.link?.kind ?? null, targetId: input.link?.id ?? null, sortOrder: end ? (end._max.sortOrder ?? -1) + 1 : previous!.sortOrder };
      const data = { ...fields, checklist: fields.checklist as Prisma.InputJsonValue };
      if (!previous) {
        const row = await createWorkspaceTask(context, { ...data, clientKey: input.clientKey! }, creationInput);
        return { id: row.id, version: row.version };
      }
      const row = await context.tx.projectTask.update({ where: { id: previous.id }, data: { ...data, version: { increment: 1 } } });
      await taskRevision(context, row, previous, undefined, creationInput);
      await bumpBoard(context);
      await taskChangeEvents(context, row, previous);
      return { id: row.id, version: row.version };
    });
  },
  async move(projectId: string, actorId: string, id: string, input: MoveWorkspaceTask) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const previous = await requireTask(context, id);
      const key = `TASK_MOVE:${context.actorId}:${input.clientKey}`;
      const retry = await context.tx.projectActivity.findFirst({ where: { projectId: context.project.id, idempotencyKey: key } });
      if (retry) {
        if (retry.entityId !== id || !isDeepStrictEqual(retry.metadata, input)) throw AppError.conflict("Request key already used");
        return { id, version: previous.version, boardVersion: context.project.taskBoardVersion };
      }
      expectWorkspaceVersion(previous.version, input.expectedVersion);
      if (context.project.taskBoardVersion !== input.expectedBoardVersion) throw new AppError(409, "TASK_BOARD_CHANGED", "The board changed. Refresh before moving this task");
      await assertTaskProgress(context, previous, input.status, previous.parentTaskId, input.blockedReason);
      const before = input.beforeId ? await requireTask(context, input.beforeId) : null;
      if (before && (before.id === id || before.status !== input.status)) throw AppError.badRequest("Invalid ordering target");
      const end = await context.tx.projectTask.aggregate({ where: { projectId: context.project.id, status: input.status, deletedAt: null }, _max: { sortOrder: true } });
      // Insert before the authoritative target. Gaps are harmless and preserve stable order.
      const sortOrder = before ? before.sortOrder : (end._max.sortOrder ?? -1) + 1;
      await context.tx.projectTask.updateMany({ where: { projectId: context.project.id, status: input.status, deletedAt: null, id: { not: id }, sortOrder: { gte: sortOrder } }, data: { sortOrder: { increment: 1 } } });
      const clearDepartedAssignee =
        previous.status === "DONE" &&
        input.status !== "DONE" &&
        Boolean(previous.assigneeId) &&
        !(await isActiveProjectAssignee(context, previous.assigneeId));
      const row = await context.tx.projectTask.update({
        where: { id },
        data: {
          status: input.status,
          sortOrder,
          blockedReason: input.status === "BLOCKED" ? input.blockedReason.trim() : "",
          ...(clearDepartedAssignee ? { assigneeId: null } : {}),
          completedAt: input.status === "DONE" ? previous.status === "DONE" ? previous.completedAt : new Date() : null,
          completedById: input.status === "DONE" ? previous.status === "DONE" ? previous.completedById : context.actorId : null,
          version: { increment: 1 },
        },
      });
      await taskRevision(context, row, previous);
      await taskChangeEvents(context, row, previous);
      await workspaceEvent(context, "TASK_REORDERED", "TASK", id, { ...input }, key);
      const project = await bumpBoard(context);
      return { id, version: row.version, boardVersion: project.taskBoardVersion };
    });
  },
  async remove(projectId: string, actorId: string, id: string, expectedVersion: number) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const previous = await requireTask(context, id);
      if (context.role !== "OWNER" && previous.createdById !== context.actorId) throw AppError.forbidden("Only the task creator or project owner can delete this task");
      if (previous.targetKind === "MENTOR_FEEDBACK" && previous.targetId) {
        const assignedFeedback = await context.tx.mentorFeedback.findFirst({
          where: { id: previous.targetId, projectId: context.project.id, status: "ASSIGNED" },
          select: { accessId: true },
        });
        if (assignedFeedback) {
          const accessRow = await context.tx.mentorAccess.findUnique({ where: { id: assignedFeedback.accessId } });
          if (accessRow && await effectiveMentorAccess(context.tx, accessRow)) {
            throw AppError.conflict("Discuss changes in the mentor assignment before removing it.");
          }
        }
      }
      expectWorkspaceVersion(previous.version, expectedVersion);
      if (await context.tx.projectTask.count({ where: { parentTaskId: id, deletedAt: null } })) throw new AppError(409, "TASK_HAS_SUBTASKS", "Delete or detach subtasks first");
      const row = await context.tx.projectTask.update({ where: { id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
      await taskRevision(context, row, previous);
      await workspaceEvent(context, "TASK_DELETED", "TASK", id);
      await bumpBoard(context);
      return { id };
    });
  },
  async milestones(projectId: string, actorId: string, query: Page): Promise<WorkspacePage<WorkspaceMilestone>> {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
      const where = { projectId: project.id };
      const [rows, total] = await Promise.all([tx.projectMilestone.findMany({ where, ...paging(query), orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }] }), tx.projectMilestone.count({ where })]);
      return pageOf(rows.map(milestoneDto), total, query);
    });
  },
  async saveMilestone(projectId: string, actorId: string, input: Omit<WorkspaceMilestone, "id" | "version"> & { expectedVersion?: number; clientKey?: string }, id?: string) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const creationInput = { title: input.title, description: input.description, dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null, status: input.status };
      const requestKey = !id && input.clientKey ? `MILESTONE_CREATE:${context.actorId}:${input.clientKey}` : undefined;
      if (requestKey) {
        const receipt = await context.tx.projectActivity.findFirst({ where: { projectId: context.project.id, idempotencyKey: requestKey } });
        if (receipt?.entityId) {
          await assertWorkspaceRetry(context, "MILESTONE", receipt.entityId, creationInput);
          const existing = await context.tx.projectMilestone.findFirst({ where: { id: receipt.entityId, projectId: context.project.id } });
          if (!existing) throw AppError.conflict("This milestone was removed");
          return milestoneDto(existing);
        }
      }
      const previous = id ? await context.tx.projectMilestone.findFirst({ where: { id, projectId: context.project.id } }) : null;
      if (id && !previous) throw AppError.notFound("Milestone not found");
      if (previous) expectWorkspaceVersion(previous.version, input.expectedVersion!);
      const fields = { title: input.title, description: input.description, dueAt: input.dueAt ? new Date(input.dueAt) : null, status: input.status };
      const row = previous ? await context.tx.projectMilestone.update({ where: { id }, data: { ...fields, version: { increment: 1 } } }) : await context.tx.projectMilestone.create({ data: { ...fields, projectId: context.project.id, createdById: context.actorId } });
      await workspaceRevision(context, "MILESTONE", row, previous ? undefined : creationInput);
      await workspaceEvent(context, previous ? "MILESTONE_UPDATED" : "MILESTONE_CREATED", "MILESTONE", row.id, {}, requestKey);
      if (previous && previous.dueAt?.toISOString() !== row.dueAt?.toISOString()) {
        const tasks = await context.tx.projectTask.findMany({ where: { projectId: context.project.id, milestoneId: row.id, deletedAt: null, status: { not: "DONE" }, assigneeId: { not: null } }, distinct: ["assigneeId"], select: { assigneeId: true } });
        await workspaceNotify(context, tasks.flatMap(task => task.assigneeId ? [task.assigneeId] : []), "MILESTONE", row.id, row.version);
      }
      return milestoneDto(row);
    });
  },
  async comments(projectId: string, actorId: string, targetKind: "TASK" | "PLAN_REVISION", targetId: string, query: Page) {
    return withWorkspace(projectId, actorId, { mentor: targetKind === "PLAN_REVISION" }, async context => {
      if (targetKind === "TASK") await requireTask(context, targetId, true); else await authorizedPlanRevision(context, targetId);
      return commentsFor(context, targetKind, targetId, query);
    });
  },
  async addComment(projectId: string, actorId: string, input: { targetKind: "TASK" | "PLAN_REVISION"; targetId: string; body: string; clientKey: string; mentions: string[] }) {
    return withWorkspace(projectId, actorId, { write: true, mentor: input.targetKind === "PLAN_REVISION", accounts: input.mentions }, async context => {
      if (input.targetKind === "TASK") await requireTask(context, input.targetId); else await authorizedPlanRevision(context, input.targetId);
      if (!context.role && input.mentions.length) throw AppError.forbidden("Mentors cannot address private project members through this endpoint");
      for (const id of input.mentions) await assertWorkspaceAssignee(context, id);
      const previous = await context.tx.projectWorkspaceComment.findUnique({ where: { projectId_authorId_clientKey: { projectId: context.project.id, authorId: context.actorId, clientKey: input.clientKey } } });
      if (previous) {
        if (previous.targetId !== input.targetId || previous.targetKind !== input.targetKind || previous.body !== input.body) throw AppError.conflict("This comment key was already used");
        return { id: previous.id };
      }
      const row = await context.tx.projectWorkspaceComment.create({ data: { projectId: context.project.id, authorId: context.actorId, targetKind: input.targetKind, targetId: input.targetId, body: input.body, clientKey: input.clientKey } });
      await workspaceEvent(context, context.role ? "WORKSPACE_COMMENT_ADDED" : "MENTOR_PLAN_FEEDBACK", input.targetKind, input.targetId, { commentId: row.id });
      await workspaceNotify(context, input.mentions, "MENTION", row.id, 1, input.targetKind === "TASK" ? input.targetId : undefined);
      if (!context.role) await workspaceNotify(context, [context.project.ownerId], "MENTOR_FEEDBACK", row.id, 1);
      return { id: row.id };
    });
  },
};
