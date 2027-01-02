import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import { resolveCanonicalAvatarMap, resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { mentorAllowsDirectAssignment, mentorGuidanceSection, type GuidanceTaskState, type MentorGuidanceSection } from "@trend/shared-types";
import { mentorDefaultPermissions, type AssignMentorTaskResult, type WorkspaceTaskPriority, type AcceptMentorTaskProposalResult, type MentorAssignedTask, type MentorAccessPage, type MentorAccessPolicy, type MentorFeedback, type MentorPermission, type MentorPolicyInput, type MentorPublicationStatusItem, type MentorRelatedTaskSummary, type MentorResourceInboxQuery, type MentorResourceKind, type MentorShareInput, type MentorAccessWorkspace, type ProgressMetricsPreview, type ProjectChatReference, type PublicationAttemptItem } from "@trend/shared-types";
import { notificationService } from "../notifications/notification.service.js";
import { dispatchMentorshipNotifications, mentorshipNotification } from "./mentorship-notifications.js";
import { terminateMentorRelationshipTx } from "./mentor-offboarding.js";
import { publishMemberRevoked } from "../workspaces/manuscript-events.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { lockProjectAccounts } from "./project-transaction.js";
import type { z } from "zod";
import { Prisma, type MentorshipRequest } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, jsonSnapshot, assertWorkspaceRetry, expectWorkspaceVersion, assertWorkspaceAssignee, workspaceEvent, workspaceNotify, workspaceRevision, workspacePeople, workspacePerson, type WorkspaceContext, type WorkspaceDb } from "./workspace-access.js";
import { bumpBoard, createWorkspaceTask, taskRevision } from "./project-task-write.js";
import type * as schemas from "./dto/mentor-access.schema.js";
import { readRequestMentoringTerms } from "./mentorship-two-way.js";
import { isVerifiedLecturer } from "./academic-relationship-access.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { syncApplicationRequest } from "./mentorship-application-context.js";
import { loadMentorSharedResourcesInbox } from "./mentor-shared-resources.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { mentorChatMessage, plainMentorFeedback } from "./mentor-chat-query.js";
import { mentorChatEventHub } from "./mentor-chat.events.js";
import { assertMentorChatReference } from "./mentor-chat-references.service.js";
import { buildProgressMetricsPreview, computeProjectProgressSnapshot, parseStoredGuidance, parseStoredResultReport, stripServerGuidanceFields } from "./mentor-progress-guidance.js";
import { notificationText } from "../notifications/notification-messages.js";
import { reconstructPublicationAttempts } from "./research-publication-outcome.service.js";

/**
 * Strictly projects only minimal, non-sensitive publication status fields for active mentors.
 * Never exposes internal portal URLs, external submission IDs, reviewer feedback, notes,
 * or unsubmitted/withdrawn internal drafts.
 */
export function projectMentorPublicationStatuses(
  attempts: ReadonlyArray<PublicationAttemptItem>,
  lookups?: {
    manuscriptTitleById?: ReadonlyMap<string, string>;
    personNameById?: ReadonlyMap<string, string>;
  },
): MentorPublicationStatusItem[] {
  return attempts
    .filter(item => item.status !== "NOT_SUBMITTED" && item.status !== "WITHDRAWN")
    .slice(0, 5)
    .map(item => {
      const manuscriptTitle =
        item.status === "PUBLISHED" && item.publishedTitle?.trim()
          ? item.publishedTitle.trim()
          : item.manuscriptId
            ? (lookups?.manuscriptTitleById?.get(item.manuscriptId) ?? null)
            : null;
      const correspondingAuthorName = item.correspondingAuthorId
        ? (lookups?.personNameById?.get(item.correspondingAuthorId) ?? null)
        : null;
      return {
        id: item.id,
        venueName: item.venueName,
        venueType: item.venueType ?? "OTHER",
        status: item.status,
        ...(manuscriptTitle ? { manuscriptTitle } : {}),
        ...(correspondingAuthorName ? { correspondingAuthorName } : {}),
        submittedAt: item.submittedAt ?? null,
        ...(item.status === "REVISION_REQUESTED" && item.revisionDeadline
          ? { revisionDeadline: item.revisionDeadline }
          : {}),
        ...((item.status === "ACCEPTED" || item.status === "PUBLISHED") && item.acceptedAt
          ? { acceptedAt: item.acceptedAt }
          : {}),
        ...(item.status === "PUBLISHED"
          ? {
              publishedAt: item.publishedAt ?? null,
              doi: item.doi ?? null,
              publicationUrl: item.publicationUrl ?? (item.doi ? `https://doi.org/${item.doi}` : null),
            }
          : {}),
      };
    });
}

// Only bibliographic fields may cross the grant boundary. Never return the Paper
// row (which contains private upload paths and analysis), or project notes.
async function paperMetadata(tx: WorkspaceDb, ids: string[]) {
  const [papers, authors] = await Promise.all([
    tx.paper.findMany({ where: { id: { in: ids } }, select: { id: true, publicationYear: true, doi: true, journalName: true, paperLink: true, dataStatus: true } }),
    tx.paperAuthor.findMany({ where: { paperId: { in: ids } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } }),
  ]);
  return new Map(papers.map(p => [p.id, { authors: authors.filter(a => a.paperId === p.id).map(a => a.displayName), publicationYear: p.publicationYear, doi: p.doi, source: p.journalName, originalUrl: p.paperLink ?? (p.doi ? `https://doi.org/${p.doi}` : null), paperHref: p.dataStatus === "active" ? `/papers/${encodeURIComponent(p.id)}` : null }]));
}

export const mentorViewPermission: Record<MentorResourceKind, MentorPermission> = { OVERVIEW: "OVERVIEW_VIEW", PAPER: "PAPERS_VIEW", GAP: "GAPS_VIEW", TASK: "TASKS_VIEW", MILESTONE: "TASKS_VIEW", MANUSCRIPT: "MANUSCRIPTS_VIEW", SUBMISSION: "SUBMISSIONS_VIEW", CONTRIBUTION: "CONTRIBUTIONS_VIEW" };
type Access = NonNullable<Awaited<ReturnType<WorkspaceDb["mentorAccess"]["findUnique"]>>>;
type Page = z.infer<typeof schemas.mentorAccessPageSchema>;
const paging = (page: number) => ({ skip: (page - 1) * 20, take: 20 });
const pageResult = <T>(items: T[], total: number, page: number) => ({ items, total, page, pageSize: 20, hasNext: page * 20 < total });
const writable = (c: WorkspaceContext) => { if (["ARCHIVED", "COMPLETED"].includes(c.project.status)) throw AppError.conflict("Dự án hiện chỉ được xem"); };
const manager = (c: WorkspaceContext) => { if (c.role !== "OWNER") throw AppError.forbidden("Chỉ chủ dự án được quản lý quyền cố vấn"); };
export async function mentorAccessEvent(tx: WorkspaceDb, access: Access, actorId: string, type: string, details: unknown = {}) {
  await tx.mentorAccessEvent.create({ data: { projectId: access.projectId, accessId: access.id, actorId, type, details: jsonSnapshot(details) } });
}
export async function effectiveMentorAccess(tx: WorkspaceDb, row: Access) {
  if (row.revokedAt || row.expiresAt && row.expiresAt <= new Date() || !row.relationshipId) return false;
  const [relationship, user, profile, invitation] = await Promise.all([
    tx.mentorRelationship.count({ where: { id: row.relationshipId, projectId: row.projectId, mentorUserId: row.mentorUserId, status: "ACTIVE" } }),
    tx.user.findUnique({ where: { id: row.mentorUserId }, select: { isActive: true, accountStatus: true, emailVerifiedAt: true } }),
    tx.academicProfile.findUnique({ where: { userId: row.mentorUserId }, select: { academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } }),
    tx.mentorshipRequest.count({ where: { id: row.requestId, projectId: row.projectId, mentorUserId: row.mentorUserId, status: "ACCEPTED" } }),
  ]);
  return Boolean(relationship && invitation) && isVerifiedLecturer(user, profile) && (await mailboxPolicyForUser(row.mentorUserId, tx)).primaryTrusted;
}
export async function mentorPolicyDto(tx: WorkspaceDb, row: Access, knownEffective?: boolean): Promise<MentorAccessPolicy> {
  return { id: row.id, requestId: row.requestId, relationshipId: row.relationshipId, version: row.version, preset: row.preset as MentorAccessPolicy["preset"], permissions: row.permissions as MentorPermission[], expiresAt: row.expiresAt?.toISOString() ?? null, revokedAt: row.revokedAt?.toISOString() ?? null, effective: knownEffective ?? await effectiveMentorAccess(tx, row) };
}
const policyDto = mentorPolicyDto;
export function validateMentorPermissions(permissions: readonly MentorPermission[]) {
  const set = new Set(permissions);
  if (set.has("TASKS_ASSIGN") && !set.has("MENTOR_CHAT")) throw AppError.badRequest("Direct assignment requires research guidance access.");
  for (const [prefix, view] of [["PAPERS_", "PAPERS_VIEW"], ["GAPS_", "GAPS_VIEW"], ["TASKS_", "TASKS_VIEW"], ["MANUSCRIPTS_", "MANUSCRIPTS_VIEW"]] as const) {
    if (permissions.some(p => p !== "TASKS_ASSIGN" && p.startsWith(prefix)) && !set.has(view)) throw AppError.badRequest("Quyền nhận xét hoặc đề xuất cần có quyền xem cùng mục");
  }
}
function validateExpiry(value: string | null) { if (value && new Date(value) <= new Date()) throw AppError.badRequest("Hạn truy cập phải nằm trong tương lai"); }
async function scopedAccess(c: WorkspaceContext, id: string, write = false) {
  const row = await c.tx.mentorAccess.findFirst({ where: { id, projectId: c.project.id } });
  if (!row || !c.role && (row.mentorUserId !== c.actorId || !await effectiveMentorAccess(c.tx, row))) throw AppError.notFound("Không có quyền truy cập cố vấn này");
  if (write) writable(c);
  return row;
}
async function notifyGuidance(c: WorkspaceContext, access: Access, feedbackId: string, eventId: string, section?: MentorGuidanceSection, recipientsOverride?: string[]) {
  // Notify the opposite party only; a second mentor is never a recipient.
  const members = c.role || recipientsOverride ? [] : await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
  const recipients = new Set(recipientsOverride ?? (c.role ? [access.mentorUserId] : [c.project.ownerId, ...members.map(member => member.userId)]));
  for (const userId of recipients) {
    if (userId === c.actorId) continue;
    const chat = section === "messages";
    const key = chat ? "mentor.chat_received" : section === "progress"
      ? (c.role ? "mentor.progress_submitted" : "mentor.progress_reviewed")
      : "mentor.guidance_updated";
    await notificationService.create({
      userId,
      type: chat ? "MENTOR_CHAT_MESSAGE" : "MENTOR_GUIDANCE_UPDATED",
      ...notificationText(key),
      targetKind: "project",
      targetId: c.project.id,
      eventKey: `MENTORSHIP_GUIDANCE:${eventId}:${userId}`,
      emailStatus: "SKIPPED",
      emailPayload: { accessId: access.id, feedbackId, ...(section ? { section } : {}), ...(chat ? { chatRecipient: userId === access.mentorUserId ? "mentor" : "team" } : {}) },
    }, c.tx);
  }
}
async function feedbackIntent(c: WorkspaceContext, accessId: string, feedbackId: string) {
  const event = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: feedbackId } }, select: { details: true } });
  return parseStoredGuidance((event?.details as { guidance?: unknown } | undefined)?.guidance);
}

async function requireReadableGuidanceShare(c: WorkspaceContext, access: Access, shareId: string | null) {
  if (!shareId) return;
  const share = await c.tx.mentorResourceShare.findFirst({ where: { id: shareId, accessId: access.id, projectId: c.project.id, revokedAt: null } });
  if (!share || !canReadMentorShare(access, share)) throw AppError.notFound("The resource is no longer shared with this mentor.");
}

async function guidanceSourceTitle(c: WorkspaceContext, access: Access, sourceId: string | null | undefined) {
  if (!sourceId) return null;
  const source = await c.tx.mentorFeedback.findFirst({ where: { id: sourceId, accessId: access.id, projectId: c.project.id, replyToId: null } });
  if (!source) throw AppError.notFound("The source guidance is unavailable in this mentor channel.");
  await requireReadableGuidanceShare(c, access, source.shareId);
  const intent = await feedbackIntent(c, access.id, source.id);
  if (!intent || intent.taskProposal) throw AppError.badRequest("Choose a research discussion or progress report as the source.");
  return intent.title;
}

function requireDirectAssignment(c: WorkspaceContext, access: Access) {
  if (c.role || access.mentorUserId !== c.actorId || !mentorAllowsDirectAssignment(access)) {
    throw AppError.forbidden("Direct assignment has not been granted for this mentorship.");
  }
}

async function createGuidedTask(c: WorkspaceContext, input: { title: string; description: string; assigneeId: string | null; dueAt: Date | null; priority: WorkspaceTaskPriority; milestoneId?: string | null }, feedbackId: string, clientKey: string, original: unknown) {
  const sort = await c.tx.projectTask.aggregate({ where: { projectId: c.project.id, deletedAt: null, status: "TODO" }, _max: { sortOrder: true } });
  return createWorkspaceTask(c, {
    ...input, clientKey, status: "TODO", sortOrder: (sort._max.sortOrder ?? 0) + 1000,
    targetKind: "MENTOR_FEEDBACK", targetId: feedbackId,
  }, original);
}

const resultTaskStates = ["ACCEPTED", "RESOLVED", "ASSIGNED"];

function guidedTaskPredicate({ taskState, assigneeId }: { taskState?: GuidanceTaskState; assigneeId?: string }) {
  if (!taskState && !assigneeId) return Prisma.empty;
  if (taskState === "AWAITING_TEAM") return assigneeId ? Prisma.sql`AND false` : Prisma.sql`AND f.status='PENDING'`;
  const assignee = assigneeId ? Prisma.sql`AND task.assignee_id=${assigneeId}::uuid` : Prisma.empty;
  const eligible = Prisma.sql`task.project_id=f.project_id AND task.target_kind='MENTOR_FEEDBACK' AND task.target_id=f.id AND task.deleted_at IS NULL
    AND (f.status<>'ASSIGNED' OR task.created_by_id=f.author_id AND task.client_key=f.client_key)`;
  const execution = taskState === "IN_PROGRESS" ? Prisma.sql`AND task.status<>'DONE'`
    : taskState === "DONE" ? Prisma.sql`AND task.status='DONE'`
      : taskState === "OVERDUE" ? Prisma.sql`AND task.status<>'DONE' AND task.due_at < (now() AT TIME ZONE 'UTC')::date`
        : Prisma.empty;
  const reviewState = taskState === "AWAITING_REVIEW" ? "PENDING" : taskState === "NEEDS_SUPPLEMENT" ? "REJECTED" : null;
  const review = reviewState ? Prisma.sql`AND (
    SELECT result.status FROM mentor_feedback result
    JOIN mentor_access_events e ON e.project_id=result.project_id AND e.access_id=result.access_id
      AND e.type='FEEDBACK_CREATED' AND e.details->>'feedbackId'=result.id::text AND e.details->'resultReport'->>'taskId'=task.id::text
    WHERE result.project_id=f.project_id AND result.access_id=f.access_id AND result.reply_to_id=f.id
    ORDER BY result.created_at DESC,result.id DESC LIMIT 1
  )=${reviewState}` : Prisma.empty;
  return Prisma.sql`AND f.status IN ('ACCEPTED','RESOLVED','ASSIGNED') AND EXISTS (
    SELECT 1 FROM project_tasks task WHERE ${eligible} ${assignee} ${execution} ${review}
  )`;
}

async function latestTaskResult(c: WorkspaceContext, accessId: string, feedbackId: string) {
  const [result] = await c.tx.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT f.id::text, f.status FROM mentor_feedback f
    JOIN mentor_access_events e ON e.access_id=f.access_id AND e.project_id=f.project_id
      AND e.type='FEEDBACK_CREATED' AND e.details->>'feedbackId'=f.id::text AND e.details ? 'resultReport'
    WHERE f.access_id=${accessId}::uuid AND f.project_id=${c.project.id}::uuid AND f.reply_to_id=${feedbackId}::uuid
    ORDER BY f.created_at DESC, f.id DESC LIMIT 1`;
  return result;
}
async function configurable(c: WorkspaceContext, row: Access) {
  if (row.revokedAt) throw AppError.conflict("Quyền đã bị thu hồi. Cần lời mời mới để cấp lại");
  const request = await c.tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.requestId } });
  if (!["PENDING", "ACCEPTED"].includes(request.status) || request.status === "PENDING" && request.expiresAt && request.expiresAt <= new Date()) throw AppError.conflict("Lời mời đã đóng hoặc hết hạn. Cần lời mời mới");
}
const requirePermission = (c: WorkspaceContext, row: Access, permission: MentorPermission) => { if (!c.role && !row.permissions.includes(permission)) throw AppError.forbidden("Chưa được cấp quyền cho thao tác này"); };
const shareDto = (row: Awaited<ReturnType<WorkspaceDb["mentorResourceShare"]["findMany"]>>[number]) => ({ id: row.id, kind: row.kind as MentorResourceKind, resourceId: row.resourceId, sectionKey: row.sectionKey, title: row.title, content: row.content, message: row.message, createdAt: row.createdAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null, hasPdf: Boolean(row.sourceFileId), accessMode: row.accessMode as "VIEW" | "COMMENT" | null });

export function canReadMentorShare(row: Pick<Access, "permissions">, share: { kind: string; accessMode?: string | null }) {
  return share.kind === "PAPER" && ["VIEW", "COMMENT"].includes(share.accessMode ?? "") || row.permissions.includes(mentorViewPermission[share.kind as MentorResourceKind]);
}
export function canCommentMentorShare(row: Pick<Access, "permissions">, share: { kind: string; accessMode?: string | null }) {
  return share.kind === "PAPER" && (share.accessMode ? share.accessMode === "COMMENT" : row.permissions.includes("PAPERS_COMMENT"));
}

async function assertResource(tx: WorkspaceDb, projectId: string, input: MentorShareInput) {
  const { kind, resourceId } = input;
  let found: unknown;
  if (kind === "OVERVIEW") found = resourceId === projectId;
  if (kind === "PAPER") found = await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId, paperId: resourceId } }, select: { id: true } });
  if (kind === "GAP") found = await tx.researchGap.findFirst({ where: { id: resourceId, projectId }, select: { id: true } });
  if (kind === "TASK") found = await tx.projectTask.findFirst({ where: { id: resourceId, projectId, deletedAt: null }, select: { id: true } });
  if (kind === "MILESTONE") found = await tx.projectMilestone.findFirst({ where: { id: resourceId, projectId }, select: { id: true } });
  if (kind === "MANUSCRIPT") found = await tx.draftWorkspace.findFirst({ where: { id: resourceId, projectId, deletedAt: null }, select: { id: true } });
  if (kind === "SUBMISSION") found = await tx.submission.findFirst({ where: { id: resourceId, projectId }, select: { id: true } });
  if (kind === "CONTRIBUTION") found = await tx.researchContribution.findFirst({ where: { id: resourceId, projectId }, select: { id: true } }) ?? await tx.projectContributionProposal.findFirst({ where: { id: resourceId, projectId }, select: { id: true } });
  if (!found) throw AppError.badRequest("Tài nguyên không thuộc dự án hoặc không còn khả dụng");
  if (kind === "MANUSCRIPT" && /(?:\\(?:documentclass|usepackage|input|include|includegraphics|write|openout)\b|\\begin\s*\{document\})/i.test(input.content)) throw AppError.badRequest("Chỉ chia sẻ nội dung hiển thị đã duyệt, không chia sẻ mã nguồn LaTeX");
}
export async function publishMentorShare(tx: WorkspaceDb, row: Access, actorId: string, input: MentorShareInput) {
  await assertResource(tx, row.projectId, input);
  const current = await tx.mentorResourceShare.findFirst({ where: { accessId: row.id, kind: input.kind, resourceId: input.resourceId, sectionKey: input.sectionKey, revokedAt: null } });
  if (!current && await tx.mentorResourceShare.count({ where: { accessId: row.id, revokedAt: null } }) >= 100) throw AppError.conflict("Tối đa 100 nội dung đang chia sẻ cho mỗi cố vấn. Ngừng chia sẻ mục cũ trước khi thêm");
  await tx.mentorResourceShare.updateMany({ where: { accessId: row.id, kind: input.kind, resourceId: input.resourceId, sectionKey: input.sectionKey, revokedAt: null }, data: { revokedAt: new Date() } });
  const share = await tx.mentorResourceShare.create({ data: { projectId: row.projectId, accessId: row.id, sharedById: actorId, ...input } });
  await mentorAccessEvent(tx, row, actorId, "RESOURCE_SHARED", { shareId: share.id, kind: input.kind, resourceId: input.resourceId, sectionKey: input.sectionKey });
  return shareDto(share);
}
export async function initializeMentorAccess(tx: WorkspaceDb, request: MentorshipRequest, ownerId: string, input?: MentorPolicyInput) {
  const settings = input ?? { preset: "ADVISOR", permissions: [...mentorDefaultPermissions], expiresAt: null };
  validateMentorPermissions(settings.permissions); validateExpiry(settings.expiresAt);
  const row = await tx.mentorAccess.create({ data: { projectId: request.projectId, requestId: request.id, mentorUserId: request.mentorUserId, configuredById: ownerId, preset: settings.preset, permissions: settings.permissions, expiresAt: settings.expiresAt ? new Date(settings.expiresAt) : null } });
  await mentorAccessEvent(tx, row, request.requestedBy, "ACCESS_PROPOSED", { preset: row.preset, permissions: row.permissions, expiresAt: row.expiresAt, initialInput: input ?? null });
  for (const share of settings.shares ?? []) await publishMentorShare(tx, row, ownerId, share);
  return row;
}

async function sameMentorMessageAccessIds(c: WorkspaceContext, row: Access): Promise<string[]> {
  // Continue chat history seamlessly across prior accepted mentorship sessions
  // of the exact same (projectId, mentorUserId). Never crosses into another mentor.
  const siblings = await c.tx.mentorAccess.findMany({
    where: {
      projectId: c.project.id,
      mentorUserId: row.mentorUserId,
      relationshipId: { not: null },
      ...(c.role ? {} : { permissions: { has: "MENTOR_CHAT" } }),
    },
    select: { id: true },
  });
  const ids = new Set<string>([row.id]);
  for (const sibling of siblings) ids.add(sibling.id);
  return [...ids];
}

const scoped = <T>(project: string, actor: string, write: boolean, run: (c: WorkspaceContext) => Promise<T>) => withWorkspace(project, actor, { write, mentor: true, mentorScope: "SHARED_RESOURCES" }, run);
async function withChatMessage<T>(project: string, actor: string, accessId: string, messageId: string, run: (c: WorkspaceContext, access: Access) => Promise<T>) {
  return scoped(project, actor, false, async c => {
    const row = await scopedAccess(c, accessId);
    if (!row.permissions.includes("MENTOR_CHAT") || c.role && !await effectiveMentorAccess(c.tx, row)) {
      throw AppError.notFound("Conversation unavailable.");
    }
    const messageAccessIds = await sameMentorMessageAccessIds(c, row);
    const [message] = await c.tx.$queryRaw<{ id: string }[]>`
      SELECT f.id FROM mentor_feedback f
      WHERE f.id = ${messageId}::uuid AND f.project_id = ${c.project.id}::uuid
        AND f.access_id IN (${Prisma.join(messageAccessIds.map(value => Prisma.sql`${value}::uuid`))})
        AND ${mentorChatMessage}
    `;
    if (!message) throw AppError.notFound("Message unavailable in this conversation.");
    return run(c, row);
  });
}
export const mentorAccessService = {
  async assertChatMessageReadable(project: string, actor: string, accessId: string, messageId: string) {
    await withChatMessage(project, actor, accessId, messageId, async () => true);
  },
  async assertCanOpenChatEvents(project: string, actor: string): Promise<{ canonicalProjectId: string; allowedMentorUserId: string | null }> {
    return scoped(project, actor, false, async c => {
      if (c.role) {
        return { canonicalProjectId: c.project.id, allowedMentorUserId: null };
      }
      const activeChatAccess = await c.tx.mentorAccess.findFirst({
        where: {
          projectId: c.project.id,
          mentorUserId: c.actorId,
          relationshipId: { not: null },
          revokedAt: null,
          permissions: { has: "MENTOR_CHAT" },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      });
      if (!activeChatAccess || !(await effectiveMentorAccess(c.tx, activeChatAccess))) {
        throw AppError.forbidden("Mentor chat unavailable.");
      }
      return { canonicalProjectId: c.project.id, allowedMentorUserId: c.actorId };
    });
  },
  async markChatRead(project: string, actor: string, accessId: string, messageId: string) {
    const readInfo = await withChatMessage(project, actor, accessId, messageId, async (c, row) => {
      // Persist against the message's own mentor_feedback.access_id so the composite FK
      // (message_id, access_id, project_id) holds when a re-invited mentor's latest
      // message lives on an earlier session of the same (project_id, mentor_user_id).
      await c.tx.$executeRaw`
        INSERT INTO mentor_chat_reads (access_id, project_id, user_id, message_id, message_created_at)
        SELECT access_id, project_id, ${c.actorId}::uuid, id, created_at
        FROM mentor_feedback
        WHERE id = ${messageId}::uuid AND project_id = ${c.project.id}::uuid
        ON CONFLICT (access_id, user_id) DO UPDATE SET
          message_id = EXCLUDED.message_id, message_created_at = EXCLUDED.message_created_at
        WHERE (mentor_chat_reads.message_created_at, mentor_chat_reads.message_id) <
          (EXCLUDED.message_created_at, EXCLUDED.message_id)
      `;
      return { messageId, projectId: c.project.id, mentorUserId: row.mentorUserId, accessId: row.id };
    });
    mentorChatEventHub.publish({
      type: "read.updated",
      projectId: readInfo.projectId,
      mentorUserId: readInfo.mentorUserId,
      accessId: readInfo.accessId,
      messageId: readInfo.messageId,
      occurredAt: new Date().toISOString(),
    });
    return { messageId: readInfo.messageId };
  },
  async sharePaper(project: string, actor: string, id: string, input: z.infer<typeof schemas.mentorPaperShareSchema>) {
    const result = await scoped(project, actor, true, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm được chia sẻ tài liệu");
      writable(c); const row = await scopedAccess(c, id);
      if (!await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Chọn cố vấn đã chấp nhận và đang hướng dẫn");
      await assertResource(c.tx, c.project.id, { kind: "PAPER", resourceId: input.resourceId, sectionKey: "", title: "Paper", content: "Paper" });
      const current = await c.tx.mentorResourceShare.findFirst({ where: { accessId: id, projectId: c.project.id, kind: "PAPER", resourceId: input.resourceId, sectionKey: "", revokedAt: null } });
      if (current?.accessMode === input.accessMode) return shareDto(current);
      if (current && c.role !== "OWNER" && current.sharedById !== c.actorId) throw AppError.forbidden("Chỉ người chia sẻ hoặc chủ dự án được thay đổi quyền");
      expectWorkspaceVersion(row.version, input.expectedVersion);
      const paper = await c.tx.paper.findUniqueOrThrow({ where: { id: input.resourceId }, select: { title: true, abstractText: true, doi: true } });
      if (!current && await c.tx.mentorResourceShare.count({ where: { accessId: id, revokedAt: null } }) >= 100) throw AppError.conflict("Tối đa 100 tài liệu đang chia sẻ cho mỗi cố vấn");
      const data = { title: paper.title.slice(0, 240), content: [paper.abstractText, paper.doi].filter(Boolean).join("\n\n").slice(0, 50000) || paper.title.slice(0, 50000), accessMode: input.accessMode };
      const sourceFile = current ? null : await c.tx.projectPaperFile.findFirst({ where: { projectId: c.project.id, paperId: input.resourceId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
      const share = current ? await c.tx.mentorResourceShare.update({ where: { id: current.id }, data: { accessMode: input.accessMode } }) : await c.tx.mentorResourceShare.create({ data: { projectId: c.project.id, accessId: id, kind: "PAPER", resourceId: input.resourceId, sectionKey: "", sharedById: c.actorId, sourceFileId: sourceFile?.id ?? null, message: input.message || null, ...data } });
      await c.tx.mentorAccess.update({ where: { id }, data: { version: { increment: 1 } } });
      await mentorAccessEvent(c.tx, row, c.actorId, current ? "PERMISSION_CHANGED" : "RESOURCE_SHARED", { shareId: share.id, kind: "PAPER", resourceId: input.resourceId, previous: current?.accessMode ?? null, next: input.accessMode });
      if (!current && row.permissions.includes("MENTOR_CHAT")) {
        const chatReference: ProjectChatReference = { kind: "PAPER", id: input.resourceId };
        const trimmedMessage = input.message?.trim() ?? "";
        const bodyOmitted = !trimmedMessage;
        const storedBody = bodyOmitted
          ? (paper.title.trim() || "Bài báo được chia sẻ").slice(0, 5000)
          : trimmedMessage.slice(0, 5000);
        const feedback = await c.tx.mentorFeedback.create({
          data: {
            projectId: c.project.id,
            accessId: id,
            authorId: c.actorId,
            shareId: null,
            replyToId: null,
            kind: "MESSAGE",
            body: storedBody,
            creditRoles: [],
            clientKey: randomUUID(),
          },
        });
        await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_CREATED", {
          feedbackId: feedback.id,
          shareId: null,
          kind: "MESSAGE",
          creditRoles: [],
          chatReference,
          ...(bodyOmitted ? { bodyOmitted: true } : {}),
        });
      }
      await notificationService.create({ userId: row.mentorUserId, type: "MENTOR_RESOURCE_SHARED", ...notificationText("mentor.resource_shared"), targetKind: "project", targetId: c.project.id, paperId: input.resourceId, eventKey: "MENTORSHIP_RESOURCE:" + share.id + ":" + (row.version + 1), emailStatus: "SKIPPED" }, c.tx);
      return shareDto(share);
    });
    await dispatchMentorshipNotifications(); return result;
  },
  async inbox(actor: string, page = 1, query: MentorResourceInboxQuery = {}) {
    return loadMentorSharedResourcesInbox(actor, page, query, {
      canReadMentorShare,
      canCommentMentorShare,
      paperMetadata,
    });
  },
  async paperShares(project: string, actor: string, paperId: string, page = 1) {
    return scoped(project, actor, false, async c => {
      if (!c.role) throw AppError.notFound("Chỉ nhóm dự án được xem trao đổi nội bộ");
      await assertResource(c.tx, c.project.id, { kind: "PAPER", resourceId: paperId, sectionKey: "", title: "Paper", content: "Paper" });
      const where = { projectId: c.project.id, kind: "PAPER", resourceId: paperId };
      const [shares, total] = await Promise.all([c.tx.mentorResourceShare.findMany({ where, ...paging(page), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), c.tx.mentorResourceShare.count({ where })]);
      const policies = await c.tx.mentorAccess.findMany({ where: { id: { in: shares.map(s => s.accessId) } }, select: { id: true, mentorUserId: true } });
      const people = await c.tx.user.findMany({ where: { id: { in: policies.map(p => p.mentorUserId) } }, select: { id: true, fullName: true } });
      return pageResult(shares.map(s => { const { content: _, ...resource } = shareDto(s); return { accessId: s.accessId, mentorName: people.find(p => p.id === policies.find(p => p.id === s.accessId)?.mentorUserId)?.fullName ?? "", resource }; }), total, page);
    });
  },
  async tasks(project: string, actor: string, page = 1): Promise<MentorAccessPage<MentorAssignedTask>> {
    return scoped(project, actor, false, async c => {
      const policies = await c.tx.mentorAccess.findMany({ where: { projectId: c.project.id, mentorUserId: c.actorId, revokedAt: null } });
      const permissions = new Set<string>();
      let hasEffectivePolicy = false;
      for (const policy of policies) if (await effectiveMentorAccess(c.tx, policy)) {
        hasEffectivePolicy = true;
        for (const permission of policy.permissions) permissions.add(permission);
      }
      // A live mentorship and direct assignment permit reading one's own task.
      // TASKS_VIEW still controls shared project resources, not this personal list.
      if (!hasEffectivePolicy) throw AppError.notFound("Không có quyền truy cập công việc cố vấn");
      const where = { projectId: c.project.id, assigneeId: c.actorId, deletedAt: null };
      const [rows, total] = await Promise.all([
        c.tx.projectTask.findMany({ where, ...paging(page), orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { id: true, title: true, description: true, status: true, dueAt: true, blockedReason: true, targetKind: true, targetId: true } }),
        c.tx.projectTask.count({ where }),
      ]);
      return pageResult(rows.map(row => ({
        id: row.id, title: row.title, description: row.description, status: row.status as MentorAssignedTask["status"], dueAt: row.dueAt?.toISOString() ?? null, blockedReason: row.blockedReason,
        submissionId: permissions.has("SUBMISSIONS_VIEW") && row.targetKind?.toLowerCase() === "submission" ? row.targetId : null
      })), total, page);
    });
  },
  async workspace(project: string, actor: string, page = 1, activeOnly = false, accessId?: string): Promise<MentorAccessWorkspace> {
    return scoped(project, actor, false, async c => {
      const activeRelations = activeOnly ? await c.tx.mentorRelationship.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { id: true } }) : null;
      const where = { projectId: c.project.id, ...(activeRelations ? { relationshipId: { in: activeRelations.map(r => r.id) }, revokedAt: null } : {}), ...(c.role ? {} : { mentorUserId: c.actorId, relationshipId: { not: null }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }) };
      const [rows, total] = await Promise.all([c.tx.mentorAccess.findMany({ where, ...paging(page), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), c.tx.mentorAccess.count({ where })]);
      if (accessId && !rows.some(row => row.id === accessId)) { const pinned = await c.tx.mentorAccess.findFirst({ where: { ...where, id: accessId } }); if (pinned) rows.unshift(pinned); }
      const policies: MentorAccessWorkspace["policies"] = [];
      const rowIds = rows.map(r => r.id);
      const mentorUserIds = [...new Set(rows.map(r => r.mentorUserId))];
      const requestIds = [...new Set(rows.map(r => r.requestId))];
      const relationshipIds = [...new Set(rows.flatMap(r => r.relationshipId ? [r.relationshipId] : []))];
      const [assignmentGrants, mentorUsers, mentorProfiles, mentorshipRequests, allActiveShares, relationships, chatSummaries, pendingWorkRows] = await Promise.all([
        rowIds.length
          ? c.tx.reviewerAssignment.findMany({ where: { mentorAccessId: { in: rowIds }, status: { in: ["assigned", "accepted", "completed"] } } })
          : Promise.resolve([]),
        mentorUserIds.length
          ? c.tx.user.findMany({ where: { id: { in: mentorUserIds } }, select: { id: true, legacyMongoId: true, fullName: true, institution: true, avatarUrl: true } })
          : Promise.resolve([]),
        mentorUserIds.length
          ? c.tx.academicProfile.findMany({ where: { userId: { in: mentorUserIds } }, select: { userId: true, publicHandle: true, avatarStorageKey: true, avatarUpdatedAt: true, profileVisibility: true } })
          : Promise.resolve([]),
        requestIds.length
          ? c.tx.mentorshipRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, status: true, termsSnapshot: true, acceptedScope: true } })
          : Promise.resolve([]),
        rowIds.length
          ? c.tx.mentorResourceShare.findMany({
              where: { accessId: { in: rowIds }, revokedAt: null },
              orderBy: { createdAt: "desc" },
              select: { id: true, accessId: true, sharedById: true, kind: true, resourceId: true, sectionKey: true, title: true, message: true, accessMode: true, createdAt: true, revokedAt: true },
            })
          : Promise.resolve([]),
        relationshipIds.length
          ? c.tx.mentorRelationship.findMany({ where: { id: { in: relationshipIds } }, select: { id: true, mentorRole: true, startedAt: true } })
          : Promise.resolve([]),
        mentorUserIds.length
          ? c.tx.$queryRaw<{
              mentorId: string;
              unreadCount: number;
              messageId: string | null;
              preview: string | null;
              authorName: string | null;
              own: boolean | null;
              createdAt: Date | string | null;
            }[]>`
              WITH mentors AS (
                SELECT unnest(ARRAY[${Prisma.join(mentorUserIds.map(id => Prisma.sql`${id}::uuid`))}]::uuid[]) AS mentor_user_id
              )
              SELECT
                m.mentor_user_id AS "mentorId",
                COALESCE(unread.unread_count, 0)::int AS "unreadCount",
                latest.id AS "messageId",
                latest.preview AS "preview",
                latest.author_name AS "authorName",
                latest.own AS "own",
                latest.created_at AS "createdAt"
              FROM mentors m
              LEFT JOIN LATERAL (
                SELECT r.message_id, r.message_created_at
                FROM mentor_chat_reads r
                JOIN mentor_access a ON a.id = r.access_id
                WHERE a.project_id = ${c.project.id}::uuid
                  AND a.mentor_user_id = m.mentor_user_id
                  AND a.relationship_id IS NOT NULL
                  ${c.role ? Prisma.empty : Prisma.sql`AND 'MENTOR_CHAT' = ANY(a.permissions)`}
                  AND r.user_id = ${c.actorId}::uuid
                ORDER BY r.message_created_at DESC, r.message_id DESC
                LIMIT 1
              ) cursor ON true
              LEFT JOIN LATERAL (
                SELECT count(*)::int AS unread_count
                FROM mentor_feedback f
                JOIN mentor_access a ON a.id = f.access_id
                WHERE f.project_id = ${c.project.id}::uuid
                  AND a.project_id = ${c.project.id}::uuid
                  AND a.mentor_user_id = m.mentor_user_id
                  AND a.relationship_id IS NOT NULL
                  ${c.role ? Prisma.empty : Prisma.sql`AND 'MENTOR_CHAT' = ANY(a.permissions)`}
                  AND f.author_id <> ${c.actorId}::uuid
                  AND (cursor.message_id IS NULL OR (f.created_at, f.id) > (cursor.message_created_at, cursor.message_id))
                  AND ${mentorChatMessage}
              ) unread ON true
              LEFT JOIN LATERAL (
                SELECT f.id, left(f.body, 140) AS preview, u.full_name AS author_name,
                  f.author_id = ${c.actorId}::uuid AS own, f.created_at
                FROM mentor_feedback f
                JOIN mentor_access a ON a.id = f.access_id
                JOIN users u ON u.id = f.author_id
                WHERE f.project_id = ${c.project.id}::uuid
                  AND a.project_id = ${c.project.id}::uuid
                  AND a.mentor_user_id = m.mentor_user_id
                  AND a.relationship_id IS NOT NULL
                  ${c.role ? Prisma.empty : Prisma.sql`AND 'MENTOR_CHAT' = ANY(a.permissions)`}
                  AND ${mentorChatMessage}
                ORDER BY f.created_at DESC, f.id DESC
                LIMIT 1
              ) latest ON true
            `
          : Promise.resolve([]),
        c.role && rowIds.length
          ? c.tx.$queryRaw<Array<{ accessId: string; cnt: number; sig: string | null }>>`
              SELECT
                f.access_id::text AS "accessId",
                COUNT(DISTINCT f.id)::int AS "cnt",
                STRING_AGG(
                  DISTINCT (f.id::text || ':' || f.status || ':' || f.version::text || ':' || COALESCE(latest_res.sig, '')),
                  ',' ORDER BY (f.id::text || ':' || f.status || ':' || f.version::text || ':' || COALESCE(latest_res.sig, ''))
                ) AS "sig"
              FROM mentor_feedback f
              JOIN mentor_access_events e
                ON e.project_id = f.project_id
                AND e.access_id = f.access_id
                AND e.type = 'FEEDBACK_CREATED'
                AND e.details->>'feedbackId' = f.id::text
                AND e.details->'guidance' ? 'taskProposal'
              LEFT JOIN LATERAL (
                SELECT result.status AS "status", (result.id::text || ':' || result.status) AS "sig"
                FROM mentor_feedback result
                JOIN mentor_access_events re
                  ON re.project_id = result.project_id
                  AND re.access_id = result.access_id
                  AND re.type = 'FEEDBACK_CREATED'
                  AND re.details->>'feedbackId' = result.id::text
                  AND re.details ? 'resultReport'
                WHERE result.project_id = f.project_id
                  AND result.access_id = f.access_id
                  AND result.reply_to_id = f.id
                ORDER BY result.created_at DESC, result.id DESC
                LIMIT 1
              ) latest_res ON true
              WHERE f.project_id = ${c.project.id}::uuid
                AND f.access_id = ANY(ARRAY[${Prisma.join(rowIds.map(id => Prisma.sql`${id}::uuid`))}]::uuid[])
                AND f.reply_to_id IS NULL
                AND f.status NOT IN ('RESOLVED', 'REJECTED', 'WITHDRAWN')
                AND (
                  f.status = 'PENDING'
                  OR (
                    f.status = 'ASSIGNED'
                    AND EXISTS (
                      SELECT 1 FROM project_tasks task
                      WHERE task.project_id = f.project_id
                        AND task.target_kind = 'MENTOR_FEEDBACK'
                        AND task.target_id = f.id
                        AND task.deleted_at IS NULL
                        AND task.status <> 'DONE'
                    )
                  )
                  OR (f.status IN ('ACCEPTED', 'ASSIGNED') AND latest_res.status = 'REJECTED')
                )
              GROUP BY f.access_id
            `
          : Promise.resolve([]),
      ]);
      const chatSummaryByMentor = new Map(chatSummaries.map(s => [s.mentorId, s]));
      const pendingWorkByAccess = new Map(pendingWorkRows.map(row => [row.accessId, { cnt: row.cnt, sig: row.sig }]));
      const mentorUserMap = new Map(mentorUsers.map(u => [u.id, u]));
      const mentorProfileMap = new Map(mentorProfiles.map(p => [p.userId, p]));
      const requestMap = new Map(mentorshipRequests.map(r => [r.id, r]));
      const relationshipMap = new Map(relationships.map(r => [r.id, r]));
      const sharesByAccessId = new Map<string, typeof allActiveShares>();
      for (const share of allActiveShares) {
        const list = sharesByAccessId.get(share.accessId) ?? [];
        list.push(share);
        sharesByAccessId.set(share.accessId, list);
      }
      const reviewRequestIds = assignmentGrants.flatMap(a => a.reviewRequestId ? [a.reviewRequestId] : []);
      const requests = reviewRequestIds.length
        ? await c.tx.reviewRequest.findMany({ where: { id: { in: reviewRequestIds }, projectId: c.project.id, origin: "MENTOR_GUIDANCE", status: { in: ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"] } }, orderBy: { createdAt: "desc" } })
        : [];
      const submissionIds = requests.map(r => r.submissionId);
      const [submitted, revisions] = submissionIds.length
        ? await Promise.all([
            c.tx.submission.findMany({ where: { id: { in: submissionIds }, projectId: c.project.id }, select: { id: true, title: true } }),
            c.tx.submissionRevision.findMany({ where: { id: { in: requests.map(r => r.artifactRevisionId) }, submissionId: { in: submissionIds } }, select: { id: true, revisionNumber: true } }),
          ])
        : [[], []];
      for (const row of rows) {
        const effective = await effectiveMentorAccess(c.tx, row);
        if (!c.role && !effective) continue;
        const person = mentorUserMap.get(row.mentorUserId);
        const request = requestMap.get(row.requestId);
        if (!person || !request) continue;
        const mentorProfile = mentorProfileMap.get(row.mentorUserId) ?? null;
        const mentorProfileAccessible = row.mentorUserId === c.actorId ||
          Boolean(mentorProfile && mentorProfile.profileVisibility !== "PRIVATE");
        const rawShares = sharesByAccessId.get(row.id) ?? [];
        const shares = c.role ? rawShares : rawShares.filter(s => canReadMentorShare(row, s));
        const mentorAvatarUrl = resolveCanonicalAvatarUrl(person, mentorProfile, { viewerId: c.actorId, authenticatedViewer: true }) ?? null;
        const invitationState = request.status === "DECLINED" ? "REJECTED" : ["CANCELLED", "CANCELED_BY_PROJECT", "CLOSED_CAPACITY_REACHED"].includes(request.status) ? "CANCELLED" : request.status as "PENDING" | "ACCEPTED" | "EXPIRED";
        const reviewResources = effective ? requests.flatMap(r => {
          const grant = assignmentGrants.find(a => a.mentorAccessId === row.id && a.reviewerId === row.mentorUserId && a.reviewRequestId === r.id && a.artifactRevisionId === r.artifactRevisionId);
          const s = submitted.find(s => s.id === r.submissionId), v = revisions.find(v => v.id === r.artifactRevisionId);
          return grant && s && v && !(r.status === "REQUESTED" && r.expiresAt && r.expiresAt <= new Date()) ? [{ id: r.id, submissionId: s.id, title: s.title, revisionId: v.id, revisionNumber: v.revisionNumber, status: r.status, createdAt: r.createdAt.toISOString() }] : [];
        }) : [];
        const role = row.relationshipId ? (relationshipMap.get(row.relationshipId) ?? null) : null;
        const terms = request.status === "ACCEPTED" ? readRequestMentoringTerms(request) : undefined;
        const confirmedSupportNeeds = [...new Set((terms?.needConfirmations ?? []).filter(need => need.response === "CAN_SUPPORT").map(need => need.needTitle))];
        const mentoringScope = terms ? {
          agreedSupportAreas: terms.supportAreas,
          sharedSupportAreas: terms.sharedSupportAreas,
          sharedNeeds: terms.sharedNeeds,
          needConfirmations: terms.needConfirmations,
        } : undefined;
        const canReadChat = row.permissions.includes("MENTOR_CHAT");
        const chatSummary = canReadChat ? chatSummaryByMentor.get(row.mentorUserId) : undefined;
        const latestMessage = chatSummary?.messageId && chatSummary.createdAt
          ? {
              id: chatSummary.messageId,
              preview: chatSummary.preview ?? "",
              authorName: chatSummary.authorName ?? "",
              own: chatSummary.own === true,
              createdAt: new Date(chatSummary.createdAt).toISOString(),
            }
          : null;
        const unreadCount = canReadChat && effective ? (chatSummary?.unreadCount ?? 0) : 0;
        const pendingWorkInfo = effective ? pendingWorkByAccess.get(row.id) : undefined;
        const pendingWorkCount = pendingWorkInfo?.cnt ?? 0;
        const pendingWorkSignature = pendingWorkCount > 0 ? (pendingWorkInfo?.sig ?? null) : null;
        policies.push({ ...(confirmedSupportNeeds.length ? { confirmedSupportNeeds } : {}), ...(mentoringScope ? { mentoringScope } : {}), mentorRole: role?.mentorRole, startedAt: role?.startedAt.toISOString(), mentorInstitution: mentorProfileAccessible ? person.institution : null, mentorAvatarUrl, mentorProfileAccessible, mentorPublicHandle: mentorProfileAccessible ? mentorProfile?.publicHandle ?? null : null, unreadCount, pendingWorkCount, pendingWorkSignature, latestMessage, reviewResources, policy: await policyDto(c.tx, row, effective), mentorId: row.mentorUserId, mentorName: person.fullName, invitationState, shares: shares.map(({ sharedById, accessId: _accessId, ...s }) => ({ ...s, canUnshare: c.role === "OWNER" || Boolean(c.role) && sharedById === c.actorId, kind: s.kind as MentorResourceKind, accessMode: s.accessMode as "VIEW" | "COMMENT" | null, canComment: !["ARCHIVED", "COMPLETED"].includes(c.project.status) && canCommentMentorShare(row, s), createdAt: s.createdAt.toISOString(), revokedAt: s.revokedAt?.toISOString() ?? null })) });
      }
      // Basic collaboration context for accepted mentors; never expose the private plan, description, or private profile fields.
      const members = await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
      const teamUserIds = [...new Set([c.project.ownerId, ...members.map(m => m.userId)])];
      const [people, teamProfiles, teamAffiliations] = await Promise.all([
        c.tx.user.findMany({
          where: { id: { in: teamUserIds }, isActive: true, accountStatus: "ACTIVE" },
          select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true, institution: true, emailVerifiedAt: true },
          orderBy: [{ fullName: "asc" }, { id: "asc" }],
        }),
        c.tx.academicProfile.findMany({
          where: { userId: { in: teamUserIds } },
          select: {
            userId: true,
            publicHandle: true,
            academicRole: true,
            affiliationDepartment: true,
            headline: true,
            skills: true,
            researchKeywords: true,
            profileVisibility: true,
            privacySettings: true,
            avatarStorageKey: true,
            avatarUpdatedAt: true,
          },
        }),
        c.tx.affiliation.findMany({
          where: { userId: { in: teamUserIds }, isPrimary: true },
          select: { userId: true, institutionName: true, department: true },
        }),
      ]);
      const profileByUser = new Map(teamProfiles.map(tp => [tp.userId, tp]));
      const affiliationByUser = new Map(teamAffiliations.map(ta => [ta.userId, ta]));
      const basics: NonNullable<MentorAccessWorkspace["basics"]> = {
        summary: c.project.mentorshipSummary || c.project.publicSummary || null,
        researchField: c.project.researchField,
        researchAreas: c.project.mentorshipResearchAreas?.length ? c.project.mentorshipResearchAreas : (c.project.researchAreas ?? []),
        researchStage: c.project.researchStage ?? null,
        status: c.project.status,
        team: people.map(p => {
          const ap = profileByUser.get(p.id);
          const aff = affiliationByUser.get(p.id);
          const profileAccessible = !ap || ap.profileVisibility !== "PRIVATE";
          const privacy = (ap?.privacySettings as Record<string, string> | null) ?? {};
          const allowInterests = profileAccessible && privacy.researchInterests !== "PRIVATE";
          const allowExpertise = profileAccessible && privacy.expertise !== "PRIVATE";
          return {
            id: p.id,
            name: p.fullName,
            role: p.id === c.project.ownerId ? "OWNER" : "MEMBER",
            avatarUrl: resolveCanonicalAvatarUrl(p, ap, { viewerId: c.actorId, authenticatedViewer: true }) ?? null,
            academicRole: ap?.academicRole ?? null,
            institutionName: profileAccessible ? (aff?.institutionName ?? p.institution ?? null) : null,
            department: profileAccessible ? (aff?.department ?? ap?.affiliationDepartment ?? null) : null,
            programName: null,
            headline: profileAccessible ? (ap?.headline ?? null) : null,
            researchInterests: allowInterests && allowExpertise ? (ap?.researchKeywords ?? []).slice(0, 6) : [],
            skills: allowExpertise ? (ap?.skills ?? []).slice(0, 6) : [],
            publicHandle: profileAccessible ? (ap?.publicHandle ?? null) : null,
            profileAccessible,
          };
        }),
      };
      const readOnly = ["ARCHIVED", "COMPLETED"].includes(c.project.status);
      const hasEffectiveAccess = Boolean(c.role) || policies.some(entry => entry.policy.effective);
      let publications: MentorPublicationStatusItem[] | undefined;
      if (hasEffectiveAccess) {
        const pubEvents = await c.tx.researchEvidenceEvent.findMany({
          where: { projectId: c.project.id, resourceKind: "PUBLICATION_ATTEMPT" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        if (pubEvents.length > 0) {
          const attempts = reconstructPublicationAttempts(c.project.id, pubEvents);
          const manuscriptIds = [...new Set(attempts.map(a => a.manuscriptId).filter((mid): mid is string => Boolean(mid)))];
          const manuscriptRows = manuscriptIds.length
            ? await c.tx.draftWorkspace.findMany({
                where: { projectId: c.project.id, id: { in: manuscriptIds } },
                select: { id: true, name: true },
              })
            : [];
          const manuscriptTitleById = new Map(manuscriptRows.map(m => [m.id, m.name]));
          const personNameById = new Map(people.map(p => [p.id, p.fullName]));
          const projected = projectMentorPublicationStatuses(attempts, { manuscriptTitleById, personNameById });
          if (projected.length > 0) publications = projected;
        }
      }
      const assignableMembers = !c.role && !readOnly && policies.some(entry => entry.policy.effective && mentorAllowsDirectAssignment(entry.policy))
        ? people.filter(person => person.emailVerifiedAt && person.id !== c.actorId).map(person => ({
          id: person.id, name: person.fullName, role: person.id === c.project.ownerId ? "OWNER" as const : "MEMBER" as const, avatarUrl: resolveCanonicalAvatarUrl(person, profileByUser.get(person.id), { viewerId: c.actorId, authenticatedViewer: true }) ?? null,
        })) : undefined;
      return { viewerId: c.actorId, projectId: c.project.id, title: c.project.title, basics, ...(publications ? { publications } : {}), assignableMembers, canManage: c.role === "OWNER", readOnly, ...pageResult([], total, page), policies };
    });
  },
  async paperPdf(project: string, actor: string, id: string, shareId: string) {
    return scoped(project, actor, false, async c => { const policy = await scopedAccess(c, id); const share = await c.tx.mentorResourceShare.findFirst({ where: { id: shareId, accessId: id, projectId: c.project.id, revokedAt: null, kind: "PAPER" } }); if (!share?.sourceFileId || !c.role && !canReadMentorShare(policy, share)) throw AppError.notFound("PDF chưa được chia sẻ hoặc đã thu hồi"); const file = await c.tx.projectPaperFile.findFirst({ where: { id: share.sourceFileId, projectId: c.project.id, paperId: share.resourceId }, select: { content: true } }); if (!file) throw AppError.notFound("PDF không còn khả dụng"); return file; });
  },
  async resource(project: string, actor: string, id: string, shareId: string) {
    return scoped(project, actor, false, async c => {
      const row = await scopedAccess(c, id);
      const share = await c.tx.mentorResourceShare.findFirst({ where: { id: shareId, accessId: id, projectId: c.project.id, ...(!c.role ? { revokedAt: null } : {}) } });
      if (!share) throw AppError.notFound("Nội dung chưa được chia sẻ hoặc đã thu hồi");
      if (!c.role && !canReadMentorShare(row, share)) throw AppError.forbidden("Nội dung chưa được chia sẻ");
      const metadata = share.kind === "PAPER" ? (await paperMetadata(c.tx, [share.resourceId])).get(share.resourceId) : null;
      return { ...shareDto(share), paper: metadata ?? null, canComment: !share.revokedAt && !["ARCHIVED", "COMPLETED"].includes(c.project.status) && (c.role ? await effectiveMentorAccess(c.tx, row) : canCommentMentorShare(row, share)) };
    });
  },
  async configure(project: string, actor: string, id: string, input: z.infer<typeof schemas.configureMentorAccessSchema>) {
    return scoped(project, actor, true, async c => {
      manager(c); writable(c); const row = await scopedAccess(c, id); expectWorkspaceVersion(row.version, input.expectedVersion);
      await configurable(c, row);
      validateMentorPermissions(input.permissions); validateExpiry(input.expiresAt);
      const updated = await c.tx.mentorAccess.update({ where: { id }, data: { preset: input.preset, permissions: input.permissions, expiresAt: input.expiresAt ? new Date(input.expiresAt) : null, configuredById: c.actorId, version: { increment: 1 } } });
      await mentorAccessEvent(c.tx, row, c.actorId, "PERMISSIONS_CHANGED", { before: { preset: row.preset, permissions: row.permissions, expiresAt: row.expiresAt }, after: { preset: updated.preset, permissions: updated.permissions, expiresAt: updated.expiresAt }, reason: input.reason });
      for (const share of input.shares ?? []) await publishMentorShare(c.tx, row, c.actorId, share);
      return policyDto(c.tx, updated);
    });
  },
  async revoke(project: string, actor: string, id: string, input: z.infer<typeof schemas.mentorAccessActionSchema>) {
    // Pre-read mentorUserId so we can acquire deterministic user locks `[actor, mentorUserId, owner]` inside the tx.
    const existingAccess = await getPrisma().mentorAccess.findUnique({ where: { id }, select: { mentorUserId: true } });
    // The owner can revoke access even when ordinary project edits are frozen.
    // Keep the transaction and account locks for both active and pending access.
    const result = await withWorkspace(
      project,
      actor,
      { write: true, owner: true, allowArchived: true, accounts: existingAccess ? [existingAccess.mentorUserId] : [] },
      async c => {
        manager(c);
        const row = await scopedAccess(c, id);
        if (!existingAccess) {
          await lockProjectAccounts(c.tx, [c.actorId, row.mentorUserId, c.project.ownerId], c.project.id);
        }
        // Idempotent retry when already revoked for an ended relationship
        if (row.revokedAt) {
          if (row.relationshipId) {
            const rel = await c.tx.mentorRelationship.findUnique({ where: { id: row.relationshipId } });
            if (rel?.status === "ENDED") {
              return {
                policy: await policyDto(c.tx, row, false),
                revokedMentorId: null as string | null,
                projectId: c.project.id,
                shouldDispatch: false,
                offboardingSummary: {
                  alreadyEnded: true,
                  cancelledReviewRequestCount: 0,
                  unassignedTaskCount: 0,
                  revokedShareCount: 0,
                  withdrawnAgreementCount: 0,
                },
              };
            }
          }
          throw AppError.conflict("Quyền đã được thu hồi");
        }
        expectWorkspaceVersion(row.version, input.expectedVersion);

        if (row.relationshipId) {
          const relationship = await c.tx.mentorRelationship.findUniqueOrThrow({ where: { id: row.relationshipId } });
          const outcome = await terminateMentorRelationshipTx({
            tx: c.tx,
            project: c.project,
            relationship,
            access: row,
            actorId: c.actorId,
            reason: input.reason,
          });
          return {
            policy: await policyDto(c.tx, outcome.access ?? row, false),
            revokedMentorId: outcome.alreadyEnded ? null : relationship.mentorUserId,
            projectId: c.project.id,
            shouldDispatch: !outcome.alreadyEnded,
            offboardingSummary: {
              alreadyEnded: outcome.alreadyEnded,
              cancelledReviewRequestCount: outcome.cancelledReviewRequestCount,
              unassignedTaskCount: outcome.unassignedTaskCount,
              revokedShareCount: outcome.revokedShareCount,
              withdrawnAgreementCount: outcome.withdrawnAgreementCount,
            },
          };
        }

        // Pending invitation policy revocation (no active relationship yet)
        const now = new Date();
        const updated = await c.tx.mentorAccess.update({ where: { id }, data: { revokedAt: now, version: { increment: 1 } } });
        await c.tx.mentorResourceShare.updateMany({ where: { projectId: c.project.id, accessId: id, revokedAt: null }, data: { revokedAt: now } });
        const cancelledReq = await c.tx.mentorshipRequest.updateMany({
          where: { id: row.requestId, status: { in: ["PENDING", "AWAITING_INFO"] } },
          data: { status: "CANCELED_BY_PROJECT", respondedAt: now, responseNote: input.reason },
        });
        const request = await c.tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.requestId } });
        await syncApplicationRequest(c.tx, request, c.actorId);
        // Cancel any unsent queued invitation emails for this cancelled request
        await c.tx.notification.updateMany({
          where: { targetKind: "mentorship_request", targetUuid: row.requestId, emailStatus: "PENDING" },
          data: { emailStatus: "SKIPPED" },
        });
        await mentorAccessEvent(c.tx, row, c.actorId, "ACCESS_REVOKED", { reason: input.reason });
        if (cancelledReq.count > 0) {
          await mentorshipNotification(c.tx, {
            event: "MENTORSHIP_CANCELLED",
            recordId: row.requestId,
            projectId: c.project.id,
            projectTitle: c.project.title,
            actorId: c.actorId,
            recipients: [row.mentorUserId],
          });
        }
        return {
          policy: await policyDto(c.tx, updated, false),
          revokedMentorId: row.mentorUserId,
          projectId: c.project.id,
          shouldDispatch: cancelledReq.count > 0,
          offboardingSummary: {
            alreadyEnded: false,
            cancelledReviewRequestCount: 0,
            unassignedTaskCount: 0,
            revokedShareCount: 0,
            withdrawnAgreementCount: 0,
          },
        };
      },
    );
    if (result.revokedMentorId) {
      publishMemberRevoked({ projectId: result.projectId, userId: result.revokedMentorId });
    }
    if (result.shouldDispatch) {
      await dispatchMentorshipNotifications();
    }
    return { ...result.policy, offboardingSummary: result.offboardingSummary };
  },
  async share(project: string, actor: string, id: string, input: (MentorShareInput & { expectedVersion: number }) | z.infer<typeof schemas.mentorPaperShareSchema>) {
    if ("accessMode" in input) return this.sharePaper(project, actor, id, input);
    return scoped(project, actor, true, async c => { manager(c); writable(c); const row = await scopedAccess(c, id); expectWorkspaceVersion(row.version, input.expectedVersion); await configurable(c, row); const { expectedVersion: _, ...data } = input; const share = await publishMentorShare(c.tx, row, c.actorId, data); await c.tx.mentorAccess.update({ where: { id }, data: { version: { increment: 1 } } }); return share; });
  },
  async unshare(project: string, actor: string, id: string, shareId: string, input: z.infer<typeof schemas.mentorAccessActionSchema>) {
    return withWorkspace(project, actor, { transactional: true, allowArchived: true, mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm được ngừng chia sẻ"); const row = await scopedAccess(c, id);
      const share = await c.tx.mentorResourceShare.findFirst({ where: { id: shareId, accessId: id, projectId: c.project.id } }); if (!share) throw AppError.notFound("Không tìm thấy bản chia sẻ");
      if (c.role !== "OWNER" && share.sharedById !== c.actorId) throw AppError.forbidden("Chỉ người chia sẻ hoặc chủ dự án được ngừng chia sẻ");
      if (share.revokedAt) return { id: shareId };
      expectWorkspaceVersion(row.version, input.expectedVersion);
      await c.tx.mentorResourceShare.update({ where: { id: shareId }, data: { revokedAt: share.revokedAt ?? new Date() } }); await c.tx.mentorAccess.update({ where: { id }, data: { version: { increment: 1 } } }); await mentorAccessEvent(c.tx, row, c.actorId, "RESOURCE_REVOKED", { shareId, reason: input.reason }); return { id: shareId };
    });
  },
  async catalog(project: string, actor: string, query: Page) {
    return withWorkspace(project, actor, { owner: true }, async c => {
      manager(c); const kind = query.kind ?? "PAPER", search = { contains: query.q, mode: "insensitive" as const }, common = { projectId: c.project.id };
      let items: { resourceId: string; title: string; content: string }[] = [], total = 0;
      if (kind === "OVERVIEW") { total = 1; if (query.page === 1) items = [{ resourceId: c.project.id, title: c.project.title, content: [c.project.mentorshipSummary, c.project.mentorshipNeeds].filter(Boolean).join("\n\n") }]; }
      if (kind === "PAPER") {
        const ids = (await c.tx.projectPaper.findMany({ where: common, select: { paperId: true } })).map(p => p.paperId), where = { id: { in: ids }, title: search };
        total = await c.tx.paper.count({ where }); items = (await c.tx.paper.findMany({ where, ...paging(query.page), orderBy: { title: "asc" }, select: { id: true, title: true, abstractText: true, doi: true } })).map(p => ({ resourceId: p.id, title: p.title, content: [p.abstractText, p.doi].filter(Boolean).join("\n\n") || p.title }));
      }
      if (kind === "GAP") { const where = { ...common, title: search, ...(query.resourceId ? { id: query.resourceId } : {}) }; total = await c.tx.researchGap.count({ where }); items = (await c.tx.researchGap.findMany({ where, ...paging(query.page), orderBy: { id: "asc" } })).map(p => ({ resourceId: p.id, title: p.title, content: [`v${p.version}`, p.description, p.suggestedResearchQuestion].filter(Boolean).join("\n\n") || p.title })); }
      if (kind === "TASK") { const where = { ...common, title: search, deletedAt: null }; total = await c.tx.projectTask.count({ where }); items = (await c.tx.projectTask.findMany({ where, ...paging(query.page), orderBy: { id: "asc" } })).map(p => ({ resourceId: p.id, title: p.title, content: [p.description, p.status].join("\n\n") })); }
      if (kind === "MILESTONE") { const where = { ...common, title: search }; total = await c.tx.projectMilestone.count({ where }); items = (await c.tx.projectMilestone.findMany({ where, ...paging(query.page), orderBy: { id: "asc" } })).map(p => ({ resourceId: p.id, title: p.title, content: [p.description, p.status].join("\n\n") })); }
      if (kind === "MANUSCRIPT") { const where = { ...common, name: search, deletedAt: null }; total = await c.tx.draftWorkspace.count({ where }); items = (await c.tx.draftWorkspace.findMany({ where, ...paging(query.page), orderBy: { id: "asc" }, select: { id: true, name: true } })).map(p => ({ resourceId: p.id, title: p.name, content: "" })); }
      if (kind === "SUBMISSION") { const where = { ...common, title: search }; total = await c.tx.submission.count({ where }); items = (await c.tx.submission.findMany({ where, ...paging(query.page), orderBy: { id: "asc" }, select: { id: true, title: true, status: true } })).map(p => ({ resourceId: p.id, title: p.title, content: p.status })); }
      if (kind === "CONTRIBUTION") {
        const proposals = await c.tx.projectContributionProposal.findMany({ where: { ...common, status: { not: "DRAFT" }, ...(query.q ? { title: search } : {}) }, ...paging(query.page), orderBy: { createdAt: "desc" } });
        const legacy = proposals.length < 20 ? await c.tx.researchContribution.findMany({ where: common, take: 20 - proposals.length, orderBy: { id: "asc" } }) : [];
        total = (await c.tx.projectContributionProposal.count({ where: { ...common, status: { not: "DRAFT" }, ...(query.q ? { title: search } : {}) } })) + (await c.tx.researchContribution.count({ where: common }));
        items = [
          ...proposals.map(p => ({ resourceId: p.id, title: p.title || "Đóng góp nghiên cứu", content: JSON.stringify({ title: p.title, category: p.category, description: p.description, status: p.status }) })),
          ...legacy.map(p => ({ resourceId: p.id, title: "Đóng góp nghiên cứu", content: JSON.stringify({ description: p.description, contributionType: p.contributionType }) })),
        ];
      }
      return pageResult(items.map(item => ({ ...item, kind, sectionKey: "" })), total, query.page);
    });
  },
  async progressMetrics(project: string, actor: string, query: z.infer<typeof schemas.progressMetricsQuerySchema>): Promise<ProgressMetricsPreview> {
    return withWorkspace(project, actor, {}, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm dự án được xem tổng hợp tiến độ");
      let accessRow: Access | null = null;
      if (query.accessId) {
        accessRow = await c.tx.mentorAccess.findFirst({ where: { id: query.accessId, projectId: c.project.id } });
        if (!accessRow || !await effectiveMentorAccess(c.tx, accessRow)) throw AppError.notFound("Không tìm thấy quyền cố vấn đang hiệu lực");
      }
      const proj = await c.tx.project.findUniqueOrThrow({ where: { id: c.project.id }, select: { createdAt: true } });
      return buildProgressMetricsPreview(
        c.tx,
        c.project.id,
        proj.createdAt,
        query,
        accessRow ? { canReadShare: share => canReadMentorShare(accessRow!, share) } : {},
      );
    });
  },
  async feedback(project: string, actor: string, id: string, page = 1, shareId?: string, options: { guidanceOnly?: string; threadId?: string; section?: MentorGuidanceSection; resourcesOnly?: string; taskState?: GuidanceTaskState; assigneeId?: string } = {}) {
    return scoped(project, actor, false, async c => {
      const row = await scopedAccess(c, id), shares = await c.tx.mentorResourceShare.findMany({ where: { accessId: id, revokedAt: null }, select: { id: true, kind: true, accessMode: true } });
      const readable = shares.filter(s => canReadMentorShare(row, s)).map(s => s.id);
      const mentorChat = row.permissions.includes("MENTOR_CHAT");
      if (!c.role && options.section && !mentorChat) throw AppError.forbidden("Research guidance is not enabled for this mentor.");
      if (shareId && !c.role && !readable.includes(shareId)) throw AppError.notFound("Nội dung chưa được chia sẻ hoặc đã thu hồi");
      if (shareId && c.role && !await c.tx.mentorResourceShare.count({ where: { id: shareId, accessId: id, projectId: c.project.id } })) throw AppError.notFound("Nội dung không thuộc dự án");
      const isMessageHistory = options.section === "messages" && !shareId && !options.threadId;
      const messageAccessIds = isMessageHistory ? await sameMentorMessageAccessIds(c, row) : [id];
      const where = { accessId: isMessageHistory ? { in: messageAccessIds } : id, projectId: c.project.id, ...(shareId ? { shareId } : {}), ...(!c.role ? { OR: [...(row.permissions.includes("MENTOR_CHAT") ? [{ shareId: null }] : []), { shareId: { in: readable } }] } : {}) };
      let topicIds: string[] | undefined, topicTotal: number | undefined;
      let threadShare: string | null | undefined;
      if (options.threadId) {
        const root = await c.tx.mentorFeedback.findFirst({ where: { ...where, id: options.threadId, replyToId: null } });
        if (!root) throw AppError.notFound("Guidance thread is unavailable.");
        if (!c.role && !mentorChat && await feedbackIntent(c, id, root.id)) throw AppError.notFound("Guidance thread is unavailable.");
        threadShare = root.shareId;
      }
      if (options.guidanceOnly === "true" || options.threadId || options.section || options.resourcesOnly === "true" || !c.role && !mentorChat) {
        const visible = c.role ? Prisma.sql`true` : Prisma.sql`(f.share_id IN (${Prisma.join((readable.length ? readable : ["00000000-0000-0000-0000-000000000000"]).map(value => Prisma.sql`${value}::uuid`))} ) OR (f.share_id IS NULL AND ${mentorChat}))`;
        const eventMatch = Prisma.sql`e.access_id=f.access_id AND e.project_id=f.project_id AND e.type='FEEDBACK_CREATED' AND e.details->>'feedbackId'=f.id::text`;
        const plainFeedback = plainMentorFeedback;
        const intent = Prisma.sql`e.details->'guidance'`;
        const sectionFilter = options.section === "progress" ? Prisma.sql`AND ${intent}->>'type'='CHECK_IN'`
          : options.section === "proposals" ? Prisma.sql`AND ${intent} ? 'taskProposal'`
            : options.section === "discussion" ? Prisma.sql`AND ${intent}->>'type' IN ('QUESTION','SUGGESTION') AND NOT (${intent} ? 'taskProposal')` : Prisma.empty;
        const topicPredicate = options.threadId
          ? Prisma.sql`(f.id=${options.threadId}::uuid OR f.reply_to_id=${options.threadId}::uuid OR EXISTS (SELECT 1 FROM mentor_access_events e WHERE ${eventMatch} AND e.details->>'guidanceRootId'=${options.threadId}))`
          : options.resourcesOnly === "true" || !c.role && !mentorChat
            ? Prisma.sql`f.share_id IS NOT NULL AND ${plainFeedback}`
            : options.section === "messages"
              ? mentorChatMessage
              : Prisma.sql`f.reply_to_id IS NULL AND EXISTS (SELECT 1 FROM mentor_access_events e WHERE ${eventMatch} AND ${intent}->>'type' IN ('QUESTION','SUGGESTION','CHECK_IN') ${sectionFilter})`;
        const shareFilter = shareId ? Prisma.sql`AND f.share_id=${shareId}::uuid` : Prisma.empty;
        const taskFilter = !options.threadId && options.section === "proposals" ? guidedTaskPredicate(options) : Prisma.empty;
        const accessFilter = isMessageHistory
          ? Prisma.sql`f.access_id IN (${Prisma.join(messageAccessIds.map(value => Prisma.sql`${value}::uuid`))})`
          : Prisma.sql`f.access_id=${id}::uuid`;
        const topicWhere = Prisma.sql`f.project_id=${c.project.id}::uuid AND ${accessFilter} AND ${visible} AND ${topicPredicate} ${shareFilter} ${taskFilter}`;
        const rootOrder = options.threadId ? Prisma.sql`CASE WHEN f.id=${options.threadId}::uuid THEN 0 ELSE 1 END,` : Prisma.empty;
        const [ids, counts] = await Promise.all([
          c.tx.$queryRaw<{ id: string }[]>`SELECT f.id::text FROM mentor_feedback f WHERE ${topicWhere} ORDER BY ${rootOrder} f.created_at DESC,f.id DESC LIMIT 20 OFFSET ${(page - 1) * 20}`,
          c.tx.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM mentor_feedback f WHERE ${topicWhere}`,
        ]);
        topicIds = ids.map(item => item.id); topicTotal = Number(counts[0]!.count);
      }
      const scopedWhere = { AND: [where, ...(topicIds ? [{ id: { in: topicIds } }] : []), ...(options.threadId ? [{ shareId: threadShare }] : [])] };
      const [rows, total] = await Promise.all([c.tx.mentorFeedback.findMany({ where: scopedWhere, ...(topicIds ? {} : paging(page)), orderBy: [...(options.threadId ? [{ replyToId: { sort: "asc" as const, nulls: "first" as const } }] : []), { createdAt: "desc" }, { id: "desc" }] }), topicTotal !== undefined ? Promise.resolve(topicTotal) : c.tx.mentorFeedback.count({ where: scopedWhere })]);

      // When viewing a CHECK_IN thread, also hydrate task proposals created from this progress report in the same accessId.
      const linkedProposalEvents = options.threadId && page === 1 && (c.role || mentorChat)
        ? await c.tx.$queryRaw<Array<{ feedback_id: string }>>`
            SELECT e.details->>'feedbackId' AS feedback_id
            FROM mentor_access_events e
            WHERE e.project_id = ${c.project.id}::uuid
              AND e.access_id = ${id}::uuid
              AND e.type = 'FEEDBACK_CREATED'
              AND e.details->'guidance'->'taskProposal'->>'sourceFeedbackId' = ${options.threadId}
            ORDER BY e.created_at ASC, e.id ASC
            LIMIT 50
          `
        : [];
      const linkedProposalIds = [...new Set(linkedProposalEvents.map(e => e.feedback_id).filter(Boolean))];
      const linkedProposalRows = linkedProposalIds.length
        ? await c.tx.mentorFeedback.findMany({ where: { AND: [where, { id: { in: linkedProposalIds }, replyToId: null }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
        : [];

      const allHydratedRows = [...rows, ...linkedProposalRows.filter(lp => !rows.some(r => r.id === lp.id))];
      const allRowIds = allHydratedRows.map(r => r.id);

      // Load result report replies for any root proposals in view (so proposals show their submitted results cleanly).
      const rootIdsForResults = options.section === "messages" ? [] : [...new Set(allHydratedRows.filter(r => r.replyToId === null).map(r => r.id))];
      const resultReportEvents = rootIdsForResults.length
        ? await c.tx.$queryRaw<Array<{ feedback_id: string; root_id: string; report: unknown; author_id: string; created_at: Date; status: string; response: string; handled_at: Date | null; reviewer_id: string | null }>>`
            SELECT f.id::text AS feedback_id, e.details->>'guidanceRootId' AS root_id, e.details->'resultReport' AS report, f.author_id::text AS author_id, f.created_at,
              f.status, f.response, f.handled_at, f.handled_by_id::text AS reviewer_id
            FROM mentor_feedback f
            JOIN mentor_access_events e
              ON e.access_id = f.access_id AND e.project_id = f.project_id
              AND e.type = 'FEEDBACK_CREATED' AND e.details->>'feedbackId' = f.id::text
            WHERE f.project_id = ${c.project.id}::uuid
              AND f.access_id = ${id}::uuid
              AND e.details ? 'resultReport'
              AND e.details->>'guidanceRootId' IN (${Prisma.join(rootIdsForResults)})
            ORDER BY f.created_at DESC, f.id DESC
            LIMIT 100
          `
        : [];

      // Determine which feedback IDs may expose relatedTasks:
      // - Team members see all tasks linked to feedback in this access.
      // - Mentors see minimal progress for accepted proposals and their direct assignments in this access.
      const skipTasksForPlainMessages = options.section === "messages" && !allHydratedRows.some(r => r.status === "ASSIGNED" || r.status === "ACCEPTED");
      const taskVisibleRowIds = skipTasksForPlainMessages
        ? []
        : c.role
          ? allRowIds
          : allHydratedRows.filter(r => resultTaskStates.includes(r.status)).map(r => r.id);
      const relatedRaw = taskVisibleRowIds.length
        ? await c.tx.projectTask.findMany({
          where: { projectId: c.project.id, targetKind: "MENTOR_FEEDBACK", targetId: { in: taskVisibleRowIds }, deletedAt: null },
          select: { id: true, title: true, status: true, targetId: true, dueAt: true, completedAt: true, assigneeId: true, version: true, createdById: true, clientKey: true },
        })
        : [];

      const personIds = [
        ...new Set([
          ...allHydratedRows.flatMap(r => [r.authorId, ...(r.handledById ? [r.handledById] : [])]),
          ...relatedRaw.flatMap(t => t.assigneeId ? [t.assigneeId] : []),
          ...resultReportEvents.flatMap(e => [e.author_id, ...(e.reviewer_id ? [e.reviewer_id] : [])]),
        ]),
      ];
      const people = personIds.length ? await c.tx.user.findMany({ where: { id: { in: personIds } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } }) : [];
      const names = new Map(people.map(p => [p.id, p.fullName]));
      const resolvedAvatars = await resolveCanonicalAvatarMap(people, { viewerId: c.actorId, authenticatedViewer: true, db: c.tx });
      const avatars = new Map(people.map(p => [p.id, resolvedAvatars.get(p.id) ?? null]));
      const [replyCounts, withdrawnEvents] = rootIdsForResults.length && options.section !== "messages" ? await Promise.all([
        c.tx.mentorFeedback.groupBy({ by: ["replyToId", "authorId"], where: { ...where, replyToId: { in: rootIdsForResults } }, _count: { _all: true } }),
        c.tx.mentorAccessEvent.findMany({ where: { projectId: c.project.id, accessId: id, type: "PROPOSAL_WITHDRAWN", OR: rootIdsForResults.map(feedbackId => ({ details: { path: ["feedbackId"], equals: feedbackId } })) }, select: { details: true } }),
      ]) : [[], []];
      const withdrawn = new Set(withdrawnEvents.map(event => (event.details as { feedbackId: string }).feedbackId));

      const intentEvents = allRowIds.length
        ? await c.tx.mentorAccessEvent.findMany({
          where: { projectId: c.project.id, accessId: isMessageHistory ? { in: messageAccessIds } : id, type: "FEEDBACK_CREATED", OR: allRowIds.map(rowId => ({ details: { path: ["feedbackId"], equals: rowId } })) },
          select: { details: true },
        })
        : [];
      const guidance = new Map<string, NonNullable<ReturnType<typeof parseStoredGuidance>>>();
      const replyResultReports = new Map<string, NonNullable<ReturnType<typeof parseStoredResultReport>>>();
      const chatReferences = new Map<string, { reference: ProjectChatReference; bodyOmitted: boolean }>();
      const visibleReport = (report: NonNullable<ReturnType<typeof parseStoredResultReport>>) =>
        !c.role && report.evidenceShareId && !readable.includes(report.evidenceShareId)
          ? { ...report, evidenceShareId: null, evidenceTitle: null } : report;
      const validRefKinds = new Set(["PAPER", "TASK", "MANUSCRIPT_SNAPSHOT", "SUBMISSION_REVISION"]);
      for (const event of intentEvents) {
        const details = event.details as { feedbackId?: string; guidance?: unknown; resultReport?: unknown; chatReference?: { kind?: string; id?: string }; bodyOmitted?: unknown };
        if (!details.feedbackId) continue;
        const parsedGuidance = parseStoredGuidance(details.guidance);
        if (parsedGuidance) guidance.set(details.feedbackId, parsedGuidance);
        const parsedResult = parseStoredResultReport(details.resultReport);
        if (parsedResult) replyResultReports.set(details.feedbackId, visibleReport(parsedResult));
        if (
          details.chatReference &&
          typeof details.chatReference.kind === "string" &&
          validRefKinds.has(details.chatReference.kind) &&
          typeof details.chatReference.id === "string"
        ) {
          chatReferences.set(details.feedbackId, {
            reference: { kind: details.chatReference.kind as ProjectChatReference["kind"], id: details.chatReference.id },
            bodyOmitted: details.bodyOmitted === true,
          });
        }
      }
      const sourceIds = c.role ? [] : [...new Set([...guidance.values()].flatMap(intent => intent.taskProposal?.sourceFeedbackId ? [intent.taskProposal.sourceFeedbackId] : []))];
      const visibleSources = sourceIds.length ? await c.tx.mentorFeedback.findMany({ where: { ...where, id: { in: sourceIds } }, select: { id: true } }) : [];
      const hiddenSourceIds = new Set(sourceIds.filter(sourceId => !visibleSources.some(source => source.id === sourceId)));

      const paperRefs = [...guidance.values()].flatMap(intent => intent.recommendedPaperId ? [parseDatabaseId(intent.recommendedPaperId)] : []).filter(ref => ref !== null);
      const papers = paperRefs.length ? await c.tx.paper.findMany({ where: { dataStatus: "active", OR: paperRefs.map(ref => ref.kind === "uuid" ? { id: ref.value } : { legacyMongoId: ref.value }) }, select: { id: true, legacyMongoId: true, title: true } }) : [];
      const projectPapers = c.role && papers.length ? await c.tx.projectPaper.findMany({ where: { projectId: c.project.id, paperId: { in: papers.map(p => p.id) } }, select: { paperId: true } }) : [];
      const recommendedPaper = (feedbackId: string) => {
        const ref = guidance.get(feedbackId)?.recommendedPaperId;
        if (!ref) return {};
        const paper = papers.find(p => p.id === ref || p.legacyMongoId === ref);
        return { recommendedPaper: paper ? { id: paper.id, title: paper.title, inProject: Boolean(c.role) && projectPapers.some(p => p.paperId === paper.id) } : null };
      };

      const relatedMapFor = (feedbackRow: typeof allHydratedRows[number]): MentorRelatedTaskSummary[] | undefined => {
        const canSee = Boolean(c.role) || resultTaskStates.includes(feedbackRow.status);
        if (!canSee) return undefined;
        const matched = relatedRaw.filter(t => t.targetId === feedbackRow.id &&
          (feedbackRow.status !== "ASSIGNED" || t.createdById === feedbackRow.authorId && t.clientKey === feedbackRow.clientKey)).map(t => ({
            id: t.id,
            title: t.title,
            status: t.status,
            dueAt: t.dueAt?.toISOString() ?? null,
            completedAt: t.completedAt?.toISOString() ?? null,
            assigneeName: t.assigneeId ? names.get(t.assigneeId) ?? null : null,
            assigneeId: t.assigneeId,
            version: t.version,
          }));
        if (!c.role && matched.length === 0) return undefined;
        return matched;
      };

      const resultReportsFor = (feedbackId: string) => {
        const entries = resultReportEvents
          .filter(e => e.root_id === feedbackId)
          .flatMap(e => {
            const report = parseStoredResultReport(e.report);
            if (!report) return [];
            const review = e.handled_at && e.reviewer_id && ["ACCEPTED", "REJECTED"].includes(e.status) ? {
              outcome: e.status === "ACCEPTED" ? "CONFIRMED" as const : "NEEDS_SUPPLEMENT" as const,
              note: e.response, authorName: names.get(e.reviewer_id) ?? "Cố vấn", createdAt: e.handled_at.toISOString(),
            } : undefined;
            return [{ id: e.feedback_id, authorId: e.author_id, authorName: names.get(e.author_id) ?? "Thành viên", createdAt: e.created_at.toISOString(), report: visibleReport(report), ...(review ? { review } : {}) }];
          });
        return entries.length ? { resultReports: entries } : {};
      };

      const assignmentShareIds = [...new Set(allHydratedRows.flatMap(item => item.assignmentShareId ? [item.assignmentShareId] : []))];
      const assignmentShares = assignmentShareIds.length
        ? new Map((await c.tx.mentorResourceShare.findMany({
            where: { accessId: id, projectId: c.project.id, revokedAt: null, id: { in: assignmentShareIds } },
            select: { id: true, title: true, kind: true, accessMode: true },
          })).filter(share => canReadMentorShare(row, share)).map(share => [share.id, { id: share.id, title: share.title }]))
        : new Map<string, { id: string; title: string }>();
      const toDto = (r: typeof allHydratedRows[number], includeLinkedProposals = false): MentorFeedback => {
        const rel = relatedMapFor(r);
        const intent = guidance.get(r.id);
        const report = replyResultReports.get(r.id);
        const directReplies = replyCounts.filter(reply => reply.replyToId === r.id);
        const canReadSource = c.role || !intent?.taskProposal?.sourceFeedbackId || !hiddenSourceIds.has(intent.taskProposal.sourceFeedbackId);
        const projectedIntent = intent && {
          ...intent,
          ...(intent.checkIn?.evidenceRefs && !c.role ? { checkIn: { ...intent.checkIn, evidenceRefs: intent.checkIn.evidenceRefs.filter(ref => ref.shareId && readable.includes(ref.shareId)) } } : {}),
          ...(!canReadSource && intent.taskProposal ? { taskProposal: { ...intent.taskProposal, sourceFeedbackId: null, sourceReportTitle: null } } : {}),
        };
        const linked = includeLinkedProposals && options.threadId === r.id && linkedProposalRows.length
          ? linkedProposalRows.map(lp => toDto(lp, false))
          : undefined;
        const { assignmentShareId, ...feedback } = r;
        const assignmentShare = assignmentShareId ? assignmentShares.get(assignmentShareId) : undefined;
        const chatRef = chatReferences.get(r.id);
        return {
          ...feedback,
          ...(assignmentShare ? { assignmentShare } : {}),
          ...(chatRef ? { chatReference: chatRef.reference, ...(chatRef.bodyOmitted ? { bodyOmitted: true } : {}) } : {}),
          ...(report ? { body: report.summary } : {}),
          kind: r.kind as MentorFeedback["kind"],
          status: r.status as MentorFeedback["status"],
          creditRoles: r.creditRoles as MentorFeedback["creditRoles"],
          ...recommendedPaper(r.id),
          ...(projectedIntent ? { guidance: projectedIntent } : {}),
          ...(report ? { resultReport: report } : {}),
          ...(intent ? {
            replyCount: directReplies.reduce((count, reply) => count + reply._count._all, 0),
            awaitingResponse: intent.responseRequested && r.status === "PENDING" && !directReplies.some(reply => (reply.authorId === row.mentorUserId) !== (r.authorId === row.mentorUserId)),
          } : {}),
          ...(withdrawn.has(r.id) ? { proposalWithdrawn: true } : {}),
          ...(rel !== undefined ? { relatedTasks: rel } : {}),
          ...(r.status === "ASSIGNED" ? { canReportResult: Boolean(c.role && rel?.some(task => task.assigneeId === c.actorId)) } : {}),
          ...resultReportsFor(r.id),
          ...(linked ? { linkedProposals: linked } : {}),
          authorName: names.get(r.authorId) ?? "Thành viên",
          ...(avatars.get(r.authorId) ? { authorAvatarUrl: avatars.get(r.authorId)! } : {}),
          handledByName: r.handledById ? names.get(r.handledById) : undefined,
          ...(r.handledById && avatars.get(r.handledById) ? { handledByAvatarUrl: avatars.get(r.handledById)! } : {}),
          mentor: r.authorId === row.mentorUserId,
          createdAt: r.createdAt.toISOString(),
          handledAt: r.handledAt?.toISOString() ?? null,
        };
      };

      return pageResult(rows.map(r => toDto(r, true)), total, page);
    });
  },
  async comment(project: string, actor: string, id: string, input: z.infer<typeof schemas.mentorFeedbackSchema>) {
    const allowCompletedChat = !input.shareId && input.kind === "MESSAGE" && !input.guidance;
    const result = await withWorkspace(project, actor, { write: true, allowCompleted: allowCompletedChat, mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      const row = await scopedAccess(c, id, false);
      if (c.project.status === "ARCHIVED") throw AppError.conflict("Dự án hiện chỉ được xem");
      const { guidance, reference, ...messageInput } = input;
      if (guidance?.type === "CHECK_IN" && !c.role) throw AppError.forbidden("Only project members can submit progress reports.");
      if (guidance?.recommendedPaperId) {
        requirePermission(c, row, "PAPERS_SUGGEST");
        const parsed = parseDatabaseId(guidance.recommendedPaperId);
        const paper = parsed && await c.tx.paper.findFirst({ where: { ...(parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }), dataStatus: "active" }, select: { id: true } });
        if (!paper) throw AppError.notFound("The recommended paper is not publicly available.");
      }
      if (guidance?.taskProposal && (c.role || input.replyToId)) throw AppError.forbidden("Only the mentor can create a team task request.");
      const sourceReportTitle = await guidanceSourceTitle(c, row, guidance?.taskProposal?.sourceFeedbackId);
      const isPlainChatReply = Boolean(input.replyToId && !input.shareId && input.kind === "MESSAGE");
      const replyAccessIds = isPlainChatReply ? await sameMentorMessageAccessIds(c, row) : [id];
      const parent = input.replyToId ? await c.tx.mentorFeedback.findFirst({ where: { id: input.replyToId, accessId: isPlainChatReply ? { in: replyAccessIds } : id, projectId: c.project.id, shareId: input.shareId } }) : null;
      if (input.replyToId && !parent) throw AppError.badRequest("The parent feedback does not belong to this conversation.");
      const parentEvent = parent ? await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: parent.accessId, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: parent.id } } }) : null;
      const parentDetails = parentEvent?.details as { guidance?: unknown; guidanceRootId?: string } | undefined;
      const guidanceRootId = parentDetails?.guidance ? parent!.id : parentDetails?.guidanceRootId;
      const guidanceRoot = guidanceRootId ? await c.tx.mentorFeedback.findFirst({ where: { id: guidanceRootId, accessId: id, projectId: c.project.id, shareId: input.shareId, replyToId: null } }) : null;
      const guidanceContext = Boolean(guidance || guidanceRoot);
      if (!allowCompletedChat || guidanceContext) writable(c);
      if (guidanceContext && !row.permissions.includes("MENTOR_CHAT")) throw AppError.forbidden("Research guidance is not enabled for this mentor.");
      if (guidanceRoot && ["RESOLVED", "REJECTED", "WITHDRAWN"].includes(guidanceRoot.status)) throw AppError.conflict("This guidance thread is closed. Start a new question.");
      if (!await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Quan hệ cố vấn chưa hoạt động hoặc đã hết quyền truy cập");
      if (input.shareId) {
        const share = await c.tx.mentorResourceShare.findFirst({ where: { id: input.shareId, projectId: c.project.id, accessId: id, revokedAt: null } }); if (!share) throw AppError.notFound("Nội dung chưa được chia sẻ");
        const kind = share.kind as MentorResourceKind; if (!c.role && !canReadMentorShare(row, share)) throw AppError.forbidden("Nội dung chưa được chia sẻ");
        const permission: MentorPermission | undefined = input.kind === "REVIEW" ? kind === "MANUSCRIPT" ? "MANUSCRIPTS_REVIEW" : undefined : kind === "PAPER" ? input.kind === "SUGGESTION" ? "PAPERS_SUGGEST" : "PAPERS_COMMENT" : kind === "GAP" ? input.kind === "SUGGESTION" ? "GAPS_RECOMMEND" : "GAPS_COMMENT" : kind === "MANUSCRIPT" ? input.kind === "SUGGESTION" ? "MANUSCRIPTS_SUGGEST" : "MANUSCRIPTS_COMMENT" : ["TASK", "MILESTONE"].includes(kind) && input.kind === "SUGGESTION" ? "TASKS_SUGGEST" : undefined;
        if (guidanceContext) { if (!canReadMentorShare(row, share)) throw AppError.forbidden("This resource is not accessible to the mentor."); if (kind === "PAPER" && !canCommentMentorShare(row, share)) throw AppError.forbidden("This paper is shared for viewing only."); }
        else {
          if (!permission || input.kind === "MESSAGE") throw AppError.badRequest("Loại phản hồi chưa phù hợp với tài nguyên");
          if (!c.role && share.accessMode && kind === "PAPER") { if (share.accessMode !== "COMMENT" || input.kind !== "COMMENT") throw AppError.forbidden("Bài báo này chỉ cho phép thao tác đã được nhóm chia sẻ"); }
          else requirePermission(c, row, permission);
        }
      } else {
        if (input.kind !== "MESSAGE") throw AppError.badRequest("Chọn tài nguyên cho nhận xét hoặc đề xuất");
        if (!row.permissions.includes("MENTOR_CHAT")) throw AppError.forbidden("Mentor messaging is not enabled for this channel.");
      }
      if (input.replyToId) { const parentRow = await c.tx.mentorFeedback.findFirst({ where: { id: input.replyToId, accessId: isPlainChatReply ? { in: replyAccessIds } : id, shareId: input.shareId } }); if (!parentRow) throw AppError.badRequest("Phản hồi gốc không thuộc cuộc trao đổi này"); }

      // Validate any share-backed evidenceRefs in a CHECK_IN belong strictly to THIS accessId and are readable.
      if (guidance?.type === "CHECK_IN" && guidance.checkIn?.evidenceRefs?.length) {
        const shareRefIds = guidance.checkIn.evidenceRefs.map(ref => ref.shareId ?? (ref.kind === "SHARE" ? ref.id : ""));
        if (shareRefIds.some(id => parseDatabaseId(id)?.kind !== "uuid")) throw AppError.badRequest("Choose evidence already shared with this mentor.");
        if (shareRefIds.length) {
          const validShares = await c.tx.mentorResourceShare.findMany({ where: { id: { in: shareRefIds }, accessId: id, projectId: c.project.id, revokedAt: null } });
          for (const shareRefId of shareRefIds) {
            const matched = validShares.find(s => s.id === shareRefId);
            if (!matched || !canReadMentorShare(row, matched)) throw AppError.forbidden("Tài liệu đính kèm chưa được chia sẻ hợp lệ với cố vấn này");
          }
        }
      }

      const previous = await c.tx.mentorFeedback.findUnique({ where: { accessId_authorId_clientKey: { accessId: id, authorId: c.actorId, clientKey: input.clientKey } } });
      if (previous) {
        const event = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: previous.id } } });
        const prevDetails = event?.details as { guidance?: unknown; chatReference?: ProjectChatReference; bodyOmitted?: boolean } | undefined;
        if (!isDeepStrictEqual(stripServerGuidanceFields(prevDetails?.guidance ?? null), stripServerGuidanceFields(guidance ?? null))) {
          throw AppError.conflict("This request key was used for different guidance.");
        }
        if (!isDeepStrictEqual(prevDetails?.chatReference ?? null, reference ?? null)) {
          throw AppError.conflict("Mã gửi đã được dùng cho nội dung khác");
        }
        const expectedBody = prevDetails?.bodyOmitted ? "" : previous.body;
        if (expectedBody !== input.body || previous.kind !== input.kind || previous.shareId !== input.shareId || previous.replyToId !== input.replyToId || JSON.stringify(previous.creditRoles) !== JSON.stringify(input.creditRoles)) {
          throw AppError.conflict("Mã gửi đã được dùng cho nội dung khác");
        }
        return { id: previous.id };
      }

      const resolvedReference = reference ? await assertMentorChatReference(c, row, reference) : null;
      const bodyOmitted = Boolean(resolvedReference && !messageInput.body);
      const storedBody = bodyOmitted ? (resolvedReference!.title.trim() || "Shared reference").slice(0, 5000) : messageInput.body;

      // Enrich CHECK_IN with server-verified immutable snapshot + provenance, and enrich taskProposal with sourceReportTitle.
      let storedGuidance: unknown = guidance;
      if (guidance?.type === "CHECK_IN" && guidance.checkIn?.period) {
        if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm dự án được gửi báo cáo tiến độ");
        const proj = await c.tx.project.findUniqueOrThrow({ where: { id: c.project.id }, select: { createdAt: true } });
        const { snapshot } = await computeProjectProgressSnapshot(c.tx, c.project.id, proj.createdAt, { ...guidance.checkIn.period, accessId: id });
        const [senderUser, mentorUser] = await Promise.all([
          c.tx.user.findUnique({ where: { id: c.actorId }, select: { fullName: true } }),
          c.tx.user.findUnique({ where: { id: row.mentorUserId }, select: { fullName: true } }),
        ]);
        const includeMetrics = guidance.checkIn.includedSections?.metrics !== false;
        storedGuidance = {
          ...guidance,
          checkIn: {
            ...guidance.checkIn,
            period: snapshot.period,
            ...(includeMetrics ? { metrics: snapshot } : {}),
            provenance: {
              computedAt: snapshot.computedAt,
              senderId: c.actorId,
              senderName: senderUser?.fullName || "Thành viên",
              recipientMentorId: row.mentorUserId,
              recipientMentorName: mentorUser?.fullName || "Cố vấn",
              accessId: id,
            },
          },
        };
      } else if (guidance?.type === "SUGGESTION" && guidance.taskProposal && sourceReportTitle) {
        storedGuidance = {
          ...guidance,
          taskProposal: { ...guidance.taskProposal, sourceReportTitle },
        };
      }

      const feedback = await c.tx.mentorFeedback.create({ data: { projectId: c.project.id, accessId: id, authorId: c.actorId, ...messageInput, body: storedBody } });
      const paperShare = input.shareId ? await c.tx.mentorResourceShare.findFirst({ where: { id: input.shareId, projectId: c.project.id, accessId: id, kind: "PAPER" } }) : null;
      if (guidanceContext) await notifyGuidance(c, row, guidanceRoot?.id ?? feedback.id, feedback.id, mentorGuidanceSection(guidance ?? (guidanceRoot ? await feedbackIntent(c, id, guidanceRoot.id) : undefined)));
      if (!guidanceContext && !input.shareId && input.kind === "MESSAGE") await notifyGuidance(c, row, feedback.id, feedback.id, "messages");
      if (paperShare && !guidanceContext) {
        const members = c.role ? [] : await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
        const recipients = [...new Set(c.role ? [row.mentorUserId] : [c.project.ownerId, ...members.map(m => m.userId)])].filter(userId => userId !== c.actorId);
        for (const userId of recipients) {
          await notificationService.create({ userId, type: c.role ? "MENTOR_PAPER_REPLY" : "MENTOR_PAPER_COMMENT", ...notificationText("mentor.paper_feedback"), targetKind: "project", targetId: c.project.id, paperId: paperShare.resourceId, eventKey: `MENTORSHIP_PAPER_COMMENT:${feedback.id}:${userId}`, emailStatus: "SKIPPED" }, c.tx);
        }
      }
      await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_CREATED", { feedbackId: feedback.id, shareId: input.shareId, kind: input.kind, creditRoles: input.creditRoles, ...(storedGuidance ? { guidance: storedGuidance } : {}), ...(guidanceRoot ? { guidanceRootId: guidanceRoot.id } : {}), ...(reference ? { chatReference: reference } : {}), ...(bodyOmitted ? { bodyOmitted: true } : {}) });
      const isDirectChatMessage = !guidanceContext && !input.shareId && input.kind === "MESSAGE";
      return {
        id: feedback.id,
        publishEvent: isDirectChatMessage
          ? { projectId: c.project.id, mentorUserId: row.mentorUserId, accessId: row.id, messageId: feedback.id }
          : null,
      };
    });
    if (result.publishEvent) {
      mentorChatEventHub.publish({
        type: "message.created",
        ...result.publishEvent,
        occurredAt: new Date().toISOString(),
      });
    }
    await dispatchMentorshipNotifications();
    return { id: result.id };
  },
  async assignTask(project: string, actor: string, id: string, input: z.infer<typeof schemas.assignMentorTaskSchema>): Promise<AssignMentorTaskResult> {
    const result = await withWorkspace(project, actor, { write: true, mentor: true, mentorScope: "SHARED_RESOURCES", accounts: [input.assigneeId] }, async c => {
      const access = await scopedAccess(c, id, true);
      requireDirectAssignment(c, access);
      const { clientKey, ...payload } = input;
      const request = { ...payload, dueAt: payload.dueAt ? new Date(payload.dueAt.slice(0, 10)).toISOString() : null, shareId: payload.shareId ?? null, sourceFeedbackId: payload.sourceFeedbackId ?? null };
      const previous = await c.tx.mentorFeedback.findUnique({ where: { accessId_authorId_clientKey: { accessId: id, authorId: c.actorId, clientKey } } });
      if (previous) {
        const task = await c.tx.projectTask.findFirst({ where: { projectId: c.project.id, targetKind: "MENTOR_FEEDBACK", targetId: previous.id, createdById: c.actorId, clientKey } });
        if (!task || !["ASSIGNED", "WITHDRAWN"].includes(previous.status)) throw AppError.conflict("This request key was already used.");
        await assertWorkspaceRetry(c, "TASK", task.id, request);
        return { feedbackId: previous.id, taskId: task.id };
      }

      if (await c.tx.projectTask.count({ where: { projectId: c.project.id, createdById: c.actorId, clientKey } })) {
        throw AppError.conflict("This request key was already used in the project.");
      }
      if (!await c.tx.user.count({ where: { id: request.assigneeId, isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: { not: null } } })) {
        throw AppError.badRequest("Choose an eligible project member.");
      }
      await assertWorkspaceAssignee(c, request.assigneeId);
      await requireReadableGuidanceShare(c, access, request.shareId);
      const sourceReportTitle = await guidanceSourceTitle(c, access, request.sourceFeedbackId);
      const feedback = await c.tx.mentorFeedback.create({
        data: {
          projectId: c.project.id, accessId: id, authorId: c.actorId, kind: "MESSAGE", body: request.expectedOutcome,
          status: "ASSIGNED", assignmentShareId: request.shareId, clientKey,
        }
      });
      const task = await createGuidedTask(c, {
        title: request.title, description: request.expectedOutcome, priority: request.priority,
        assigneeId: request.assigneeId, dueAt: request.dueAt ? new Date(request.dueAt) : null,
      }, feedback.id, clientKey, request);
      const guidance = {
        type: "SUGGESTION", title: request.title, responseRequested: false,
        taskProposal: { title: request.title, expectedOutcome: request.expectedOutcome, suggestedDueAt: request.dueAt, sourceFeedbackId: request.sourceFeedbackId, sourceReportTitle },
      };
      await mentorAccessEvent(c.tx, access, c.actorId, "FEEDBACK_CREATED", { feedbackId: feedback.id, assignmentShareId: request.shareId, kind: feedback.kind, guidance });
      await mentorAccessEvent(c.tx, access, c.actorId, "TASK_ASSIGNED", { feedbackId: feedback.id, taskId: task.id, assigneeId: task.assigneeId });
      if (task.assigneeId !== c.project.ownerId) await workspaceNotify(c, [c.project.ownerId], "MENTOR_TASK_ASSIGNED", task.id, task.version);
      return { feedbackId: feedback.id, taskId: task.id };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async withdrawTask(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.withdrawMentorTaskSchema>) {
    const result = await scoped(project, actor, true, async c => {
      const access = await scopedAccess(c, id, true);
      requireDirectAssignment(c, access);
      const feedback = await c.tx.mentorFeedback.findFirst({
        where: {
          id: feedbackId, accessId: id, projectId: c.project.id, authorId: c.actorId, status: { in: ["ASSIGNED", "WITHDRAWN"] }, replyToId: null,
        }
      });
      if (!feedback) throw AppError.notFound("The assignment is unavailable.");
      const task = await c.tx.projectTask.findFirst({
        where: {
          projectId: c.project.id, targetKind: "MENTOR_FEEDBACK", targetId: feedbackId, createdById: c.actorId, clientKey: feedback.clientKey,
        }
      });
      if (!task) throw AppError.notFound("The assignment is unavailable.");
      if (feedback.status === "WITHDRAWN" && task.deletedAt && task.version === input.expectedVersion + 1 && feedback.response === input.reason) return { id: task.id };
      if (task.deletedAt || feedback.status !== "ASSIGNED") throw AppError.conflict("The assignment was already withdrawn.");
      expectWorkspaceVersion(task.version, input.expectedVersion);
      if (task.status !== "TODO" || task.version !== 1 || await latestTaskResult(c, id, feedbackId) ||
        await c.tx.projectTask.count({ where: { parentTaskId: task.id, deletedAt: null } })) {
        throw AppError.conflict("Discuss changes with the team once work has been updated or started.");
      }
      const removed = await c.tx.projectTask.update({ where: { id: task.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
      await c.tx.mentorFeedback.update({ where: { id: feedbackId }, data: { status: "WITHDRAWN", version: { increment: 1 }, response: input.reason, handledAt: new Date(), handledById: c.actorId } });
      await taskRevision(c, removed, task);
      await bumpBoard(c);
      await workspaceEvent(c, "TASK_DELETED", "TASK", task.id, { version: removed.version, sourceFeedbackId: feedbackId });
      await mentorAccessEvent(c.tx, access, c.actorId, "TASK_ASSIGNMENT_WITHDRAWN", { feedbackId, taskId: task.id, reason: input.reason });
      await workspaceNotify(c, [...(task.assigneeId ? [task.assigneeId] : []), c.project.ownerId], "MENTOR_TASK_WITHDRAWN", task.id, removed.version);
      return { id: task.id };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async acceptTaskProposal(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.acceptTaskProposalSchema>): Promise<AcceptMentorTaskProposalResult> {
    const result = await withWorkspace(project, actor, { write: true, accounts: input.assigneeId ? [input.assigneeId] : [] }, async c => {
      if (c.role !== "OWNER") throw AppError.forbidden("Chỉ chủ dự án được tiếp nhận công việc chung thay mặt nhóm");
      writable(c);
      const row = await scopedAccess(c, id, true);
      const feedback = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id, projectId: c.project.id, replyToId: null } });
      if (!feedback) throw AppError.notFound("Không tìm thấy đề xuất công việc");
      if (!row.permissions.includes("MENTOR_CHAT") || !await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Research guidance is unavailable for this mentor.");
      const intent = await feedbackIntent(c, id, feedback.id);
      if (feedback.authorId !== row.mentorUserId || !intent?.taskProposal) throw AppError.badRequest("Choose a mentor task proposal.");
      await requireReadableGuidanceShare(c, row, feedback.shareId);
      const canonicalProposalTitle = intent.taskProposal.title.trim() || input.title?.trim() || "";
      const canonicalProposalDescription = intent.taskProposal.expectedOutcome.trim() || feedback.body.trim();

      const canonicalInput = {
        mode: input.mode,
        title: input.title ?? null,
        description: input.description,
        assigneeId: input.assigneeId ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null,
        priority: input.priority,
        milestoneId: input.milestoneId ?? null,
        existingTaskId: input.existingTaskId ?? null,
        response: input.response,
      };

      // Idempotent retry check before version check.
      const existingHandle = await c.tx.mentorAccessEvent.findFirst({
        where: {
          projectId: c.project.id,
          accessId: id,
          actorId: c.actorId,
          type: "FEEDBACK_HANDLED",
          AND: [
            { details: { path: ["feedbackId"], equals: feedbackId } },
            { details: { path: ["acceptClientKey"], equals: input.clientKey } },
          ],
        },
      });
      if (existingHandle) {
        const details = existingHandle.details as { acceptInput?: unknown; taskId?: string; mode?: "CREATE" | "LINK" };
        if (!isDeepStrictEqual(details.acceptInput, canonicalInput)) {
          throw AppError.conflict("Mã yêu cầu đã được sử dụng cho nội dung tiếp nhận khác");
        }
        const existingTask = details.taskId
          ? await c.tx.projectTask.findFirst({ where: { id: details.taskId, projectId: c.project.id, deletedAt: null, targetKind: "MENTOR_FEEDBACK", targetId: feedbackId }, select: { id: true, version: true, title: true } })
          : null;
        if (!existingTask) throw AppError.conflict("Công việc liên kết không còn khả dụng");
        return {
          feedbackId,
          feedbackVersion: feedback.version,
          status: "ACCEPTED" as const,
          taskId: existingTask.id,
          taskVersion: existingTask.version,
          taskTitle: existingTask.title,
          mode: details.mode ?? input.mode,
        };
      }

      expectWorkspaceVersion(feedback.version, input.expectedVersion);
      if (feedback.status !== "PENDING") {
        throw AppError.conflict("Đề xuất này đã được xử lý trước đó");
      }

      // Create or link the canonical ProjectTask inside the same transaction BEFORE marking proposal ACCEPTED.
      let task: { id: string; version: number; title: string };
      if (input.mode === "CREATE") {
        await assertWorkspaceAssignee(c, input.assigneeId ?? null);
        if (input.milestoneId) {
          const milestone = await c.tx.projectMilestone.findFirst({ where: { id: input.milestoneId, projectId: c.project.id }, select: { id: true } });
          if (!milestone) throw AppError.notFound("Không tìm thấy cột mốc trong dự án");
        }
        const created = await createGuidedTask(c, {
          title: canonicalProposalTitle, description: canonicalProposalDescription, priority: input.priority,
          assigneeId: input.assigneeId ?? null, milestoneId: input.milestoneId ?? null,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
        }, feedbackId, input.clientKey, { title: canonicalProposalTitle, source: "MENTOR_PROPOSAL", feedbackId });
        task = { id: created.id, version: created.version, title: created.title };
      } else {
        const existing = await c.tx.projectTask.findFirst({ where: { id: input.existingTaskId!, projectId: c.project.id, deletedAt: null } });
        if (!existing) throw AppError.notFound("Không tìm thấy công việc để liên kết");
        if (existing.targetKind && (existing.targetKind !== "MENTOR_FEEDBACK" || existing.targetId !== feedbackId)) {
          throw AppError.conflict("Choose a task without an existing research link.");
        }
        if (input.assigneeId !== undefined && input.assigneeId !== existing.assigneeId) {
          await assertWorkspaceAssignee(c, input.assigneeId);
        }
        const updated = await c.tx.projectTask.update({
          where: { id: existing.id },
          data: {
            targetKind: "MENTOR_FEEDBACK",
            targetId: feedbackId,
            ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
            ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}),
            version: { increment: 1 },
          },
        });
        await c.tx.project.update({ where: { id: c.project.id }, data: { taskBoardVersion: { increment: 1 } } });
        const people = await workspacePeople(c.tx, [updated.assigneeId, existing.assigneeId].filter((uid): uid is string => Boolean(uid)));
        const changes = [
          { field: "targetKind", before: existing.targetKind, after: updated.targetKind },
          { field: "targetId", before: existing.targetId, after: updated.targetId },
          ...(existing.assigneeId !== updated.assigneeId ? [{ field: "assigneeId", before: existing.assigneeId ? workspacePerson(people, existing.assigneeId).name : null, after: updated.assigneeId ? workspacePerson(people, updated.assigneeId).name : null }] : []),
        ];
        await workspaceRevision(c, "TASK", { ...updated, changes });
        await workspaceEvent(c, "TASK_ARTIFACT_LINKED", "TASK", updated.id, { version: updated.version, sourceFeedbackId: feedbackId });
        if (updated.assigneeId && updated.assigneeId !== existing.assigneeId) {
          await workspaceNotify(c, [updated.assigneeId], "ASSIGNMENT", updated.id, updated.version);
        }
        task = { id: updated.id, version: updated.version, title: updated.title };
      }

      const updatedFeedback = await c.tx.mentorFeedback.update({
        where: { id: feedbackId },
        data: { status: "ACCEPTED", response: input.response, handledById: c.actorId, handledAt: new Date(), version: { increment: 1 } },
      });
      await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_HANDLED", {
        feedbackId,
        previousStatus: feedback.status,
        status: "ACCEPTED",
        response: input.response,
        taskId: task.id,
        mode: input.mode,
        acceptClientKey: input.clientKey,
        acceptInput: canonicalInput,
      });
      if (await effectiveMentorAccess(c.tx, row)) {
        await notifyGuidance(c, row, feedbackId, `${feedbackId}:${updatedFeedback.version}`, "proposals");
      }
      await researchLedgerService.record({
        tx: c.tx,
        projectId: c.project.id,
        actorId: c.actorId,
        eventType: "MENTOR_FEEDBACK_HANDLED",
        resourceKind: "MENTOR_FEEDBACK",
        resourceId: feedbackId,
        currentVersionRef: task.id,
        visibility: "PROJECT_TEAM",
        retentionClass: "RESEARCH_EVIDENCE",
        metadata: { mentorUserId: row.mentorUserId, status: "ACCEPTED", taskId: task.id, mode: input.mode, creditRoles: [] },
      });
      return {
        feedbackId,
        feedbackVersion: updatedFeedback.version,
        status: "ACCEPTED" as const,
        taskId: task.id,
        taskVersion: task.version,
        taskTitle: task.title,
        mode: input.mode,
      };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async reportTaskResult(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.reportTaskResultSchema>) {
    const result = await scoped(project, actor, true, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm dự án được gửi kết quả công việc cho cố vấn");
      const row = await scopedAccess(c, id, true);
      if (!row.permissions.includes("MENTOR_CHAT")) throw AppError.forbidden("Research guidance is not enabled for this mentor.");
      if (!await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Quan hệ cố vấn chưa hoạt động hoặc đã hết quyền truy cập");
      const root = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id, projectId: c.project.id, replyToId: null } });
      if (!root) throw AppError.notFound("Không tìm thấy đề xuất cố vấn");
      if (!resultTaskStates.includes(root.status)) throw AppError.conflict("The proposal must be accepted before reporting a result.");
      await requireReadableGuidanceShare(c, row, root.shareId);
      const task = await c.tx.projectTask.findFirst({ where: { id: input.taskId, projectId: c.project.id, deletedAt: null } });
      if (!task || task.targetKind !== "MENTOR_FEEDBACK" || task.targetId !== feedbackId) {
        throw AppError.badRequest("Công việc không liên kết với đề xuất cố vấn này");
      }
      if (root.status === "ASSIGNED" && (task.createdById !== row.mentorUserId || task.clientKey !== root.clientKey || task.assigneeId !== c.actorId)) {
        throw AppError.forbidden("Only the current assignee can submit this result.");
      }
      let evidenceTitle: string | null = null;
      if (input.evidenceShareId) {
        const share = await c.tx.mentorResourceShare.findFirst({ where: { id: input.evidenceShareId, accessId: id, projectId: c.project.id, revokedAt: null } });
        if (!share || !canReadMentorShare(row, share)) throw AppError.forbidden("Tài liệu đính kèm chưa được chia sẻ hợp lệ với cố vấn này");
        evidenceTitle = share.title;
      }

      const previous = await c.tx.mentorFeedback.findUnique({ where: { accessId_authorId_clientKey: { accessId: id, authorId: c.actorId, clientKey: input.clientKey } } });
      if (previous) {
        const prevEvt = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: previous.id } } });
        const prevReport = parseStoredResultReport((prevEvt?.details as { resultReport?: unknown } | undefined)?.resultReport);
        if (!prevReport || prevReport.taskId !== input.taskId || prevReport.summary !== input.summary || (prevReport.evidenceShareId ?? null) !== (input.evidenceShareId ?? null) || (prevReport.limitations ?? "") !== (input.limitations ?? "")) {
          throw AppError.conflict("Mã gửi đã được dùng cho báo cáo kết quả khác");
        }
        return { id: previous.id };
      }
      const latest = await latestTaskResult(c, id, feedbackId);
      if (latest?.status === "ACCEPTED") throw AppError.conflict("The mentor already confirmed this result.");
      if (root.status === "ASSIGNED" && latest?.status === "PENDING") throw AppError.conflict("The latest result is already awaiting mentor feedback.");

      const reportedAt = new Date().toISOString();
      const resultReport = {
        taskId: task.id,
        taskTitle: task.title,
        taskStatus: task.status as "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE",
        summary: input.summary,
        evidenceShareId: input.evidenceShareId ?? null,
        evidenceTitle,
        ...(input.limitations ? { limitations: input.limitations } : {}),
        reportedAt,
      };
      const body = input.summary;
      const reply = await c.tx.mentorFeedback.create({
        data: {
          projectId: c.project.id,
          accessId: id,
          shareId: root.shareId,
          replyToId: root.id,
          authorId: c.actorId,
          kind: "MESSAGE",
          body,
          creditRoles: [],
          clientKey: input.clientKey,
        },
      });
      await notifyGuidance(c, row, root.id, reply.id, "proposals");
      await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_CREATED", {
        feedbackId: reply.id,
        shareId: root.shareId,
        kind: "MESSAGE",
        creditRoles: [],
        guidanceRootId: root.id,
        resultReport,
      });
      return { id: reply.id };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async reviewTaskResult(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.reviewMentorTaskResultSchema>) {
    const result = await scoped(project, actor, true, async c => {
      const access = await scopedAccess(c, id, true);
      if (c.role || access.mentorUserId !== c.actorId || !access.permissions.includes("MENTOR_CHAT")) {
        throw AppError.forbidden("Only the assigned mentor can review this result.");
      }
      const proposal = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id, projectId: c.project.id, replyToId: null, status: { in: resultTaskStates } } });
      if (!proposal) throw AppError.notFound("The accepted proposal is unavailable.");
      await requireReadableGuidanceShare(c, access, proposal.shareId);
      const previous = await c.tx.mentorAccessEvent.findFirst({
        where: { projectId: c.project.id, accessId: id, actorId: c.actorId, type: "RESULT_REVIEWED", details: { path: ["clientKey"], equals: input.clientKey } },
      });
      const change = { feedbackId, ...input };
      if (previous) {
        if (!isDeepStrictEqual(previous.details, change)) throw AppError.conflict("The retry key belongs to another review.");
        return { id: input.resultId };
      }
      const latest = await latestTaskResult(c, id, feedbackId);
      if (!latest || latest.id !== input.resultId || latest.status !== "PENDING") throw AppError.conflict("Only the latest unreviewed result can be reviewed.");
      const evidence = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: input.resultId } }, select: { details: true } });
      const report = parseStoredResultReport((evidence?.details as { resultReport?: unknown } | undefined)?.resultReport);
      const task = report && await c.tx.projectTask.findFirst({
        where: {
          id: report.taskId, projectId: c.project.id, deletedAt: null, targetKind: "MENTOR_FEEDBACK", targetId: feedbackId,
          ...(proposal.status === "ASSIGNED" ? { createdById: c.actorId, clientKey: proposal.clientKey } : {}),
        }
      });
      if (!task) {
        throw AppError.conflict("The project task is no longer linked.");
      }
      await c.tx.mentorFeedback.update({
        where: { id: latest.id }, data: {
          status: input.outcome === "CONFIRMED" ? "ACCEPTED" : "REJECTED", response: input.note,
          handledById: c.actorId, handledAt: new Date(), version: { increment: 1 },
        }
      });
      await mentorAccessEvent(c.tx, access, c.actorId, "RESULT_REVIEWED", change);
      const assignee = proposal.status === "ASSIGNED" ? task.assigneeId : null;
      const recipient = assignee && (assignee === c.project.ownerId || await c.tx.projectMember.count({
        where: { projectId: c.project.id, userId: assignee, status: "ACTIVE" },
      })) && await c.tx.user.count({ where: { id: assignee, isActive: true, accountStatus: "ACTIVE" } }) ? assignee : c.project.ownerId;
      await notifyGuidance(c, access, feedbackId, `${latest.id}:review`, "proposals", proposal.status === "ASSIGNED" ? [recipient] : undefined);
      return { id: latest.id };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async handle(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.mentorFeedbackStatusSchema>) {
    const result = await scoped(project, actor, true, async c => {
      const row = await scopedAccess(c, id, true);
      const withdraw = input.status === "WITHDRAWN";
      const feedback = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id, projectId: c.project.id } });
      if (!feedback) throw AppError.notFound("Không tìm thấy phản hồi");
      expectWorkspaceVersion(feedback.version, input.expectedVersion);
      const intent = await feedbackIntent(c, id, feedbackId);
      const isMentorCheckInReview =
        !c.role &&
        row.mentorUserId === c.actorId &&
        intent?.type === "CHECK_IN" &&
        input.status === "RESOLVED" &&
        row.permissions.includes("MENTOR_CHAT") &&
        await effectiveMentorAccess(c.tx, row);
      if (withdraw ? Boolean(c.role) || row.mentorUserId !== c.actorId : !c.role && !isMentorCheckInReview) {
        throw AppError.forbidden("This action is unavailable for your role.");
      }
      if (withdraw || intent?.taskProposal) {
        if (!intent?.taskProposal || feedback.authorId !== row.mentorUserId || !row.permissions.includes("MENTOR_CHAT") || !await effectiveMentorAccess(c.tx, row)) throw AppError.forbidden("The mentor proposal is unavailable.");
        if (!withdraw) throw AppError.forbidden("Công việc hướng dẫn từ giảng viên cần được nhóm tiếp nhận, không thể từ chối.");
        if (feedback.status !== "PENDING") throw AppError.conflict("Only a pending proposal may be withdrawn. Accept using the project task workflow.");
      } else if (input.response.length < 3) {
        throw AppError.badRequest("Describe how the feedback was handled.");
      }
      if (feedback.replyToId) {
        const creation = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: feedbackId } }, select: { details: true } });
        if (parseStoredResultReport((creation?.details as { resultReport?: unknown } | undefined)?.resultReport)) throw AppError.badRequest("Use the mentor result review workflow.");
      }
      if (["REJECTED", "RESOLVED"].includes(feedback.status) || feedback.status === "ACCEPTED" && input.status !== "RESOLVED") throw AppError.conflict("Phản hồi đã được xử lý. Phản hồi được chấp nhận chỉ có thể chuyển sang đã giải quyết");
      await c.tx.mentorFeedback.update({ where: { id: feedbackId }, data: { status: withdraw ? "REJECTED" : input.status, response: input.response, ...(input.resultingRevisionRef !== undefined ? { resultingRevisionRef: input.resultingRevisionRef || null } : {}), handledById: c.actorId, handledAt: new Date(), version: { increment: 1 } } });
      await mentorAccessEvent(c.tx, row, c.actorId, withdraw ? "PROPOSAL_WITHDRAWN" : "FEEDBACK_HANDLED", { feedbackId, previousStatus: feedback.status, ...input });
      if (intent && await effectiveMentorAccess(c.tx, row)) await notifyGuidance(c, row, feedbackId, `${feedbackId}:${feedback.version + 1}`, mentorGuidanceSection(intent));
      await researchLedgerService.record({ tx: c.tx, projectId: c.project.id, actorId: c.actorId, eventType: "MENTOR_FEEDBACK_HANDLED", resourceKind: "MENTOR_FEEDBACK", resourceId: feedbackId, currentVersionRef: input.resultingRevisionRef ?? null, visibility: "PROJECT_TEAM", retentionClass: "RESEARCH_EVIDENCE", metadata: { mentorUserId: row.mentorUserId, status: input.status, creditRoles: feedback.creditRoles } });
      return { id: feedbackId };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async history(project: string, actor: string, id: string, page = 1) {
    return scoped(project, actor, false, async c => {
      await scopedAccess(c, id); const where = { accessId: id };
      const [items, total] = await Promise.all([c.tx.mentorAccessEvent.findMany({ where, ...paging(page), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), c.tx.mentorAccessEvent.count({ where })]);
      const people = await c.tx.user.findMany({ where: { id: { in: [...new Set(items.map(e => e.actorId))] } }, select: { id: true, fullName: true } });
      const names = new Map(people.map(p => [p.id, p.fullName]));
      return pageResult(items.map(e => ({ id: e.id, actorId: e.actorId, actorName: names.get(e.actorId) ?? "Thành viên", type: e.type, createdAt: e.createdAt.toISOString(), details: c.role ? e.details : {} })), total, page);
    });
  },
  async agreements(project: string, actor: string, id: string, page = 1) {
    return scoped(project, actor, false, async c => { await scopedAccess(c, id); const where = { accessId: id }; const [items, total] = await Promise.all([c.tx.mentorAgreement.findMany({ where, ...paging(page), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), c.tx.mentorAgreement.count({ where })]); return pageResult(items.map(r => ({ ...r, createdAt: r.createdAt.toISOString(), respondedAt: r.respondedAt?.toISOString() ?? null })), total, page); });
  },
  async proposeAgreement(project: string, actor: string, id: string, input: z.infer<typeof schemas.mentorAgreementSchema>) {
    return scoped(project, actor, true, async c => {
      const row = await scopedAccess(c, id, true); if (c.role && c.role !== "OWNER") throw AppError.forbidden("Chỉ chủ dự án được đề xuất thỏa thuận của nhóm"); if (!await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Cần quan hệ cố vấn đang hoạt động");
      const previous = await c.tx.mentorAgreement.findUnique({ where: { accessId_proposedById_clientKey: { accessId: id, proposedById: c.actorId, clientKey: input.clientKey } } }); if (previous) { if (previous.acknowledgement !== input.acknowledgement || previous.note !== input.note || JSON.stringify(previous.creditRoles) !== JSON.stringify(input.creditRoles)) throw AppError.conflict("Mã thỏa thuận đã được dùng"); return { id: previous.id }; }
      const agreement = await c.tx.mentorAgreement.create({ data: { projectId: c.project.id, accessId: id, proposedById: c.actorId, ...input } }); await mentorAccessEvent(c.tx, row, c.actorId, "AGREEMENT_PROPOSED", { agreementId: agreement.id, ...input }); return { id: agreement.id };
    });
  },
  async respondAgreement(project: string, actor: string, id: string, agreementId: string, status: "ACCEPTED" | "REJECTED" | "WITHDRAWN") {
    return scoped(project, actor, true, async c => {
      const row = await scopedAccess(c, id, true); if (c.role && c.role !== "OWNER") throw AppError.forbidden("Chỉ chủ dự án được xác nhận thay nhóm"); if (!await effectiveMentorAccess(c.tx, row)) throw AppError.conflict("Cần quan hệ cố vấn đang hoạt động");
      const proposal = await c.tx.mentorAgreement.findFirst({ where: { id: agreementId, accessId: id } }); if (!proposal) throw AppError.notFound("Không tìm thấy thỏa thuận"); if (proposal.status !== "PROPOSED") throw AppError.conflict("Thỏa thuận đã được xử lý");
      if ((status === "WITHDRAWN") !== (proposal.proposedById === c.actorId)) throw AppError.forbidden("Chỉ bên còn lại được chấp nhận hoặc từ chối; người đề xuất được rút lại");
      await c.tx.mentorAgreement.update({ where: { id: agreementId }, data: { status, respondedById: c.actorId, respondedAt: new Date() } }); await mentorAccessEvent(c.tx, row, c.actorId, "AGREEMENT_RESPONDED", { agreementId, status }); return { id: agreementId };
    });
  },
};
