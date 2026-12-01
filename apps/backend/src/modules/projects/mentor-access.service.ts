import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import { mentorDefaultPermissions, type AcceptMentorTaskProposalResult, type MentorAssignedTask, type MentorAccessPage, type MentorAccessPolicy, type MentorFeedback, type MentorPermission, type MentorPolicyInput, type MentorRelatedTaskSummary, type MentorResourceInboxQuery, type MentorResourceKind, type MentorShareInput, type MentorAccessWorkspace, type ProgressMetricsPreview } from "@trend/shared-types";
import { notificationService } from "../notifications/notification.service.js";
import { dispatchMentorshipNotifications } from "./mentorship-notifications.js";
import type { z } from "zod";
import { Prisma, type MentorshipRequest } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, jsonSnapshot, expectWorkspaceVersion, assertWorkspaceAssignee, workspaceEvent, workspaceNotify, workspaceRevision, workspacePeople, workspacePerson, type WorkspaceContext, type WorkspaceDb } from "./workspace-access.js";
import type * as schemas from "./dto/mentor-access.schema.js";
import { parseTermsSnapshot } from "./mentorship-two-way.js";
import { isVerifiedLecturer } from "./academic-relationship-access.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { closeAcceptedApplication, syncApplicationRequest } from "./mentorship-application-context.js";
import { loadMentorSharedResourcesInbox } from "./mentor-shared-resources.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { isDeepStrictEqual } from "node:util";
import { buildProgressMetricsPreview, computeProjectProgressSnapshot, parseStoredGuidance, parseStoredResultReport, stripServerGuidanceFields } from "./mentor-progress-guidance.js";

// Only bibliographic fields may cross the grant boundary. Never return the Paper
// row (which contains private upload paths and analysis), or project notes.
async function paperMetadata(tx: WorkspaceDb, ids: string[]) {
  const [papers, authors] = await Promise.all([
    tx.paper.findMany({ where: { id: { in: ids } }, select: { id: true, publicationYear: true, doi: true, journalName: true, paperLink: true } }),
    tx.paperAuthor.findMany({ where: { paperId: { in: ids } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } }),
  ]);
  return new Map(papers.map(p => [p.id, { authors: authors.filter(a => a.paperId === p.id).map(a => a.displayName), publicationYear: p.publicationYear, doi: p.doi, source: p.journalName, originalUrl: p.paperLink ?? (p.doi ? `https://doi.org/${p.doi}` : null) }]));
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
  for (const [prefix, view] of [["PAPERS_", "PAPERS_VIEW"], ["GAPS_", "GAPS_VIEW"], ["TASKS_", "TASKS_VIEW"], ["MANUSCRIPTS_", "MANUSCRIPTS_VIEW"]] as const) {
    if (permissions.some(p => p.startsWith(prefix)) && !set.has(view)) throw AppError.badRequest("Quyền nhận xét hoặc đề xuất cần có quyền xem cùng mục");
  }
}
function validateExpiry(value: string | null) { if (value && new Date(value) <= new Date()) throw AppError.badRequest("Hạn truy cập phải nằm trong tương lai"); }
async function scopedAccess(c: WorkspaceContext, id: string, write = false) {
  const row = await c.tx.mentorAccess.findFirst({ where: { id, projectId: c.project.id } });
  if (!row || !c.role && (row.mentorUserId !== c.actorId || !await effectiveMentorAccess(c.tx, row))) throw AppError.notFound("Không có quyền truy cập cố vấn này");
  if (write) writable(c);
  return row;
}
async function notifyGuidance(c: WorkspaceContext, access: Access, feedbackId: string, eventId: string) {
  // Notify the opposite party only; a second mentor is never a recipient.
  const members = c.role ? [] : await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
  const recipients = new Set(c.role ? [access.mentorUserId] : [c.project.ownerId, ...members.map(member => member.userId)]);
  for (const userId of recipients) {
    if (userId === c.actorId) continue;
    const profile = await c.tx.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } });
    const vi = profile?.notificationLocale === "vi";
    await notificationService.create({ userId, type: "MENTOR_GUIDANCE_UPDATED", title: vi ? "Cập nhật hướng dẫn nghiên cứu" : "Research guidance update", message: vi ? "Có trao đổi hoặc kết quả xử lý mới. Mở chủ đề để xem." : "A conversation or its resolution has been updated. Open the topic to view it.", targetKind: "project", targetId: c.project.id, eventKey: `MENTORSHIP_GUIDANCE:${eventId}:${userId}`, emailStatus: "SKIPPED", emailPayload: { accessId: access.id, feedbackId } }, c.tx);
  }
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

const scoped = <T>(project: string, actor: string, write: boolean, run: (c: WorkspaceContext) => Promise<T>) => withWorkspace(project, actor, { write, mentor: true, mentorScope: "SHARED_RESOURCES" }, run);
export const mentorAccessService = {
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
      const data = { title: paper.title.slice(0,240), content: [paper.abstractText, paper.doi].filter(Boolean).join("\n\n").slice(0,50000) || paper.title.slice(0,50000), accessMode: input.accessMode };
      const sourceFile = current ? null : await c.tx.projectPaperFile.findFirst({ where: { projectId: c.project.id, paperId: input.resourceId }, orderBy: [{createdAt:"desc"},{id:"desc"}], select:{id:true} });
      const share = current ? await c.tx.mentorResourceShare.update({ where: { id: current.id }, data: { accessMode: input.accessMode } }) : await c.tx.mentorResourceShare.create({ data: { projectId: c.project.id, accessId: id, kind: "PAPER", resourceId: input.resourceId, sectionKey: "", sharedById: c.actorId, sourceFileId: sourceFile?.id ?? null, message: input.message || null, ...data } });
      await c.tx.mentorAccess.update({ where: { id }, data: { version: { increment: 1 } } });
      await mentorAccessEvent(c.tx, row, c.actorId, current ? "PERMISSION_CHANGED" : "RESOURCE_SHARED", { shareId: share.id, kind: "PAPER", resourceId: input.resourceId, previous: current?.accessMode ?? null, next: input.accessMode });
      const preference = await c.tx.academicProfile.findUnique({ where: { userId: row.mentorUserId }, select: { notificationLocale: true } });
      await notificationService.create({ userId: row.mentorUserId, type: "MENTOR_RESOURCE_SHARED", title: preference?.notificationLocale === "vi" ? "Tài liệu được chia sẻ" : "Shared resources", message: preference?.notificationLocale === "vi" ? "Nhóm đã chia sẻ hoặc cập nhật quyền một bài báo." : "Your team shared a paper or updated its access.", targetKind: "project", targetId: c.project.id, paperId: input.resourceId, eventKey: "MENTORSHIP_RESOURCE:" + share.id + ":" + (row.version + 1), emailStatus: "SKIPPED" }, c.tx);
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
      return pageResult(rows.map(row => ({ id: row.id, title: row.title, description: row.description, status: row.status as MentorAssignedTask["status"], dueAt: row.dueAt?.toISOString() ?? null, blockedReason: row.blockedReason,
        submissionId: permissions.has("SUBMISSIONS_VIEW") && row.targetKind?.toLowerCase() === "submission" ? row.targetId : null })), total, page);
    });
  },
  async workspace(project: string, actor: string, page = 1, activeOnly = false, accessId?: string): Promise<MentorAccessWorkspace> {
    return scoped(project, actor, false, async c => {
      const activeRelations = activeOnly ? await c.tx.mentorRelationship.findMany({where:{projectId:c.project.id,status:"ACTIVE"},select:{id:true}}) : null;
      const where = { projectId: c.project.id, ...(activeRelations ? {relationshipId:{in:activeRelations.map(r=>r.id)},revokedAt:null} : {}), ...(c.role ? {} : { mentorUserId: c.actorId, relationshipId: { not: null }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }) };
      const [rows, total] = await Promise.all([c.tx.mentorAccess.findMany({ where, ...paging(page), orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), c.tx.mentorAccess.count({ where })]);
      if (accessId && !rows.some(row => row.id === accessId)) { const pinned = await c.tx.mentorAccess.findFirst({ where: { ...where, id: accessId } }); if (pinned) rows.unshift(pinned); }
      const policies: MentorAccessWorkspace["policies"] = [];
      const assignmentGrants = await c.tx.reviewerAssignment.findMany({ where: { mentorAccessId: { in: rows.map(r => r.id) }, status: { in: ["assigned", "accepted", "completed"] } } });
      const requests = await c.tx.reviewRequest.findMany({ where: { id: { in: assignmentGrants.flatMap(a => a.reviewRequestId ? [a.reviewRequestId] : []) }, projectId: c.project.id, origin: "MENTOR_GUIDANCE", status: { in: ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"] } }, orderBy: { createdAt: "desc" } });
      const submissionIds = requests.map(r => r.submissionId);
      const [submitted, revisions] = await Promise.all([c.tx.submission.findMany({ where: { id: { in: submissionIds }, projectId: c.project.id }, select: { id: true, title: true } }), c.tx.submissionRevision.findMany({ where: { id: { in: requests.map(r => r.artifactRevisionId) }, submissionId: { in: submissionIds } }, select: { id: true, revisionNumber: true } })]);
      for (const row of rows) {
        const effective = await effectiveMentorAccess(c.tx, row);
        if (!c.role && !effective) continue;
        const [person, request, shares] = await Promise.all([c.tx.user.findUniqueOrThrow({ where: { id: row.mentorUserId }, select: { fullName: true, institution: true, avatarUrl: true } }), c.tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.requestId }, select: { status: true, termsSnapshot: true } }), c.tx.mentorResourceShare.findMany({ where: { accessId: row.id, revokedAt: null, ...(!c.role ? { OR: [{ kind: { in: (Object.keys(mentorViewPermission) as MentorResourceKind[]).filter(k => row.permissions.includes(mentorViewPermission[k])) } }, { kind: "PAPER", accessMode: { in: ["VIEW", "COMMENT"] } }] } : {}) }, orderBy: { createdAt: "desc" }, select: { id: true, sharedById: true, kind: true, resourceId: true, sectionKey: true, title: true, message: true, accessMode: true, createdAt: true, revokedAt: true } })]);
        const invitationState = request.status === "DECLINED" ? "REJECTED" : ["CANCELLED", "CANCELED_BY_PROJECT", "CLOSED_CAPACITY_REACHED"].includes(request.status) ? "CANCELLED" : request.status as "PENDING" | "ACCEPTED" | "EXPIRED";
        const reviewResources = effective ? requests.flatMap(r => {
          const grant = assignmentGrants.find(a => a.mentorAccessId === row.id && a.reviewerId === row.mentorUserId && a.reviewRequestId === r.id && a.artifactRevisionId === r.artifactRevisionId);
          const s = submitted.find(s => s.id === r.submissionId), v = revisions.find(v => v.id === r.artifactRevisionId);
          return grant && s && v && !(r.status === "REQUESTED" && r.expiresAt && r.expiresAt <= new Date()) ? [{ id: r.id, submissionId: s.id, title: s.title, revisionId: v.id, revisionNumber: v.revisionNumber, status: r.status, createdAt: r.createdAt.toISOString() }] : [];
        }) : [];
        const role = row.relationshipId ? await c.tx.mentorRelationship.findUnique({ where: { id: row.relationshipId }, select: { mentorRole: true, startedAt: true } }) : null;
        const confirmedSupportNeeds = request.status === "ACCEPTED" ? [...new Set((parseTermsSnapshot(request.termsSnapshot)?.needConfirmations ?? []).filter(need => need.response === "CAN_SUPPORT").map(need => need.needTitle))] : [];
        policies.push({ ...(confirmedSupportNeeds.length ? { confirmedSupportNeeds } : {}), mentorRole: role?.mentorRole, startedAt: role?.startedAt.toISOString(), mentorInstitution: person.institution, mentorAvatarUrl: person.avatarUrl, reviewResources, policy: await policyDto(c.tx, row, effective), mentorId: row.mentorUserId, mentorName: person.fullName, invitationState, shares: shares.map(({sharedById, ...s}) => ({ ...s, canUnshare: c.role === "OWNER" || Boolean(c.role) && sharedById === c.actorId, kind: s.kind as MentorResourceKind, accessMode: s.accessMode as "VIEW" | "COMMENT" | null, canComment: !["ARCHIVED", "COMPLETED"].includes(c.project.status) && canCommentMentorShare(row, s), createdAt: s.createdAt.toISOString(), revokedAt: s.revokedAt?.toISOString() ?? null })) });
      }
      // Basic collaboration context for accepted mentors; never expose the private plan, description, or private profile fields.
      const members = await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
      const teamUserIds = [...new Set([c.project.ownerId, ...members.map(m => m.userId)])];
      const [people, teamProfiles, teamAffiliations] = await Promise.all([
        c.tx.user.findMany({
          where: { id: { in: teamUserIds }, isActive: true, accountStatus: "ACTIVE" },
          select: { id: true, fullName: true, avatarUrl: true, institution: true },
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
          return {
            id: p.id,
            name: p.fullName,
            role: p.id === c.project.ownerId ? "OWNER" : "MEMBER",
            avatarUrl: p.avatarUrl ?? null,
            academicRole: ap?.academicRole ?? null,
            institutionName: profileAccessible ? (aff?.institutionName ?? p.institution ?? null) : null,
            department: profileAccessible ? (aff?.department ?? ap?.affiliationDepartment ?? null) : null,
            programName: null,
            headline: profileAccessible ? (ap?.headline ?? null) : null,
            researchInterests: allowInterests ? (ap?.researchKeywords ?? []).slice(0, 6) : [],
            skills: profileAccessible ? (ap?.skills ?? []).slice(0, 6) : [],
            publicHandle: profileAccessible ? (ap?.publicHandle ?? null) : null,
            profileAccessible,
          };
        }),
      };
      return { viewerId: c.actorId, projectId: c.project.id, title: c.project.title, basics, canManage: c.role === "OWNER", readOnly: ["ARCHIVED", "COMPLETED"].includes(c.project.status), ...pageResult([], total, page), policies };
    });
  },
  async paperPdf(project: string, actor: string, id: string, shareId: string) {
    return scoped(project, actor, false, async c => { const policy=await scopedAccess(c,id); const share=await c.tx.mentorResourceShare.findFirst({where:{id:shareId,accessId:id,projectId:c.project.id,revokedAt:null,kind:"PAPER"}}); if(!share?.sourceFileId||!c.role&&!canReadMentorShare(policy,share)) throw AppError.notFound("PDF chưa được chia sẻ hoặc đã thu hồi"); const file=await c.tx.projectPaperFile.findFirst({where:{id:share.sourceFileId,projectId:c.project.id,paperId:share.resourceId},select:{content:true}}); if(!file) throw AppError.notFound("PDF không còn khả dụng"); return file; });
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
    return scoped(project, actor, false, async c => {
      manager(c); const row = await scopedAccess(c, id); expectWorkspaceVersion(row.version, input.expectedVersion);
      if (row.revokedAt) throw AppError.conflict("Quyền đã được thu hồi");
      const now = new Date();
      const updated = await c.tx.mentorAccess.update({ where: { id }, data: { revokedAt: now, version: { increment: 1 } } });
      if (row.relationshipId) await c.tx.mentorRelationship.updateMany({ where: { id: row.relationshipId, status: "ACTIVE" }, data: { status: "ENDED", endedAt: now, endedById: c.actorId, endReason: input.reason } });
      else await c.tx.mentorshipRequest.updateMany({ where: { id: row.requestId, status: "PENDING" }, data: { status: "CANCELED_BY_PROJECT", respondedAt: now, responseNote: input.reason } });
      const request = await c.tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.requestId } });
      if (row.relationshipId) await closeAcceptedApplication(c.tx, request, c.actorId, row.relationshipId);
      else await syncApplicationRequest(c.tx, request, c.actorId);
      await mentorAccessEvent(c.tx, row, c.actorId, "ACCESS_REVOKED", { reason: input.reason }); return policyDto(c.tx, updated);
    });
  },
  async share(project: string, actor: string, id: string, input: (MentorShareInput & { expectedVersion: number }) | z.infer<typeof schemas.mentorPaperShareSchema>) {
    if ("accessMode" in input) return this.sharePaper(project, actor, id, input);
    return scoped(project, actor, true, async c => { manager(c); writable(c); const row = await scopedAccess(c, id); expectWorkspaceVersion(row.version, input.expectedVersion); await configurable(c, row); const { expectedVersion: _, ...data } = input; const share = await publishMentorShare(c.tx, row, c.actorId, data); await c.tx.mentorAccess.update({ where: { id }, data: { version: { increment: 1 } } }); return share; });
  },
  async unshare(project: string, actor: string, id: string, shareId: string, input: z.infer<typeof schemas.mentorAccessActionSchema>) {
    return scoped(project, actor, false, async c => {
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
      if (query.accessId) {
        const accessRow = await c.tx.mentorAccess.findFirst({ where: { id: query.accessId, projectId: c.project.id } });
        if (!accessRow) throw AppError.notFound("Không tìm thấy quyền cố vấn");
      }
      const proj = await c.tx.project.findUniqueOrThrow({ where: { id: c.project.id }, select: { createdAt: true } });
      return buildProgressMetricsPreview(c.tx, c.project.id, proj.createdAt, query);
    });
  },
  async feedback(project: string, actor: string, id: string, page = 1, shareId?: string, options: { guidanceOnly?: string; threadId?: string } = {}) {
    return scoped(project, actor, false, async c => {
      const row = await scopedAccess(c, id), shares = await c.tx.mentorResourceShare.findMany({ where: { accessId: id, revokedAt: null } });
      const readable = shares.filter(s => canReadMentorShare(row, s)).map(s => s.id);
      if (shareId && !c.role && !readable.includes(shareId)) throw AppError.notFound("Nội dung chưa được chia sẻ hoặc đã thu hồi");
      if (shareId && c.role && !await c.tx.mentorResourceShare.count({ where: { id: shareId, accessId: id, projectId: c.project.id } })) throw AppError.notFound("Nội dung không thuộc dự án");
      const where = { accessId: id, projectId: c.project.id, ...(shareId ? { shareId } : {}), ...(!c.role ? { OR: [...(row.permissions.includes("MENTOR_CHAT") ? [{ shareId: null }] : []), { shareId: { in: readable } }] } : {}) };
      let topicIds: string[] | undefined, topicTotal: number | undefined;
      let threadShare: string | null | undefined;
      if (options.threadId) {
        const root = await c.tx.mentorFeedback.findFirst({ where: { ...where, id: options.threadId, replyToId: null } });
        if (!root) throw AppError.notFound("Guidance thread is unavailable.");
        threadShare = root.shareId;
      }
      if (options.guidanceOnly === "true" || options.threadId) {
        const visible = c.role ? Prisma.sql`true` : Prisma.sql`(f.share_id IN (${Prisma.join((readable.length ? readable : ["00000000-0000-0000-0000-000000000000"]).map(value => Prisma.sql`${value}::uuid`))} ) OR (f.share_id IS NULL AND ${row.permissions.includes("MENTOR_CHAT")}))`;
        const topicPredicate = options.threadId ? Prisma.sql`(f.id=${options.threadId}::uuid OR f.reply_to_id=${options.threadId}::uuid OR EXISTS (SELECT 1 FROM mentor_access_events child_event WHERE child_event.access_id=f.access_id AND child_event.project_id=f.project_id AND child_event.type='FEEDBACK_CREATED' AND child_event.details->>'feedbackId'=f.id::text AND child_event.details->>'guidanceRootId'=${options.threadId}))` : Prisma.sql`f.reply_to_id IS NULL AND EXISTS (SELECT 1 FROM mentor_access_events e WHERE e.access_id=f.access_id AND e.project_id=f.project_id AND e.type='FEEDBACK_CREATED' AND e.details->>'feedbackId'=f.id::text AND e.details->'guidance'->>'type' IN ('QUESTION','SUGGESTION','CHECK_IN'))`;
        const topicWhere = Prisma.sql`f.project_id=${c.project.id}::uuid AND f.access_id=${id}::uuid AND ${visible} AND ${topicPredicate}`;
        const rootOrder = options.threadId ? Prisma.sql`CASE WHEN f.id=${options.threadId}::uuid THEN 0 ELSE 1 END,` : Prisma.empty;
        const [ids, counts] = await Promise.all([
          c.tx.$queryRaw<{ id: string }[]>`SELECT f.id::text FROM mentor_feedback f WHERE ${topicWhere} ORDER BY ${rootOrder} f.created_at DESC,f.id DESC LIMIT 20 OFFSET ${(page-1)*20}`,
          c.tx.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM mentor_feedback f WHERE ${topicWhere}`,
        ]);
        topicIds = ids.map(item => item.id); topicTotal = Number(counts[0]!.count);
      }
      const scopedWhere = { AND: [where, ...(topicIds ? [{ id: { in: topicIds } }] : []), ...(options.threadId ? [{ shareId: threadShare }] : [])] };
      const [rows, total] = await Promise.all([c.tx.mentorFeedback.findMany({ where: scopedWhere, ...(topicIds ? {} : paging(page)), orderBy: [...(options.threadId ? [{ replyToId: { sort: "asc" as const, nulls: "first" as const } }] : []), { createdAt: "desc" }, { id: "desc" }] }), topicTotal !== undefined ? Promise.resolve(topicTotal) : c.tx.mentorFeedback.count({ where: scopedWhere })]);

      // When viewing a CHECK_IN thread, also hydrate task proposals created from this progress report in the same accessId.
      const linkedProposalEvents = options.threadId && page === 1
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
      const rootIdsForResults = [...new Set(allHydratedRows.filter(r => r.replyToId === null).map(r => r.id))];
      const resultReportEvents = rootIdsForResults.length
        ? await c.tx.$queryRaw<Array<{ feedback_id: string; root_id: string; report: unknown; author_id: string; created_at: Date }>>`
            SELECT f.id::text AS feedback_id, e.details->>'guidanceRootId' AS root_id, e.details->'resultReport' AS report, f.author_id::text AS author_id, f.created_at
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
      // - Mentors see ONLY authorized minimal progress for tasks whose proposal in THIS accessId was explicitly ACCEPTED or RESOLVED.
      const taskVisibleRowIds = c.role
        ? allRowIds
        : allHydratedRows.filter(r => r.status === "ACCEPTED" || r.status === "RESOLVED").map(r => r.id);
      const relatedRaw = taskVisibleRowIds.length
        ? await c.tx.projectTask.findMany({
            where: { projectId: c.project.id, targetKind: "MENTOR_FEEDBACK", targetId: { in: taskVisibleRowIds }, deletedAt: null },
            select: { id: true, title: true, status: true, targetId: true, dueAt: true, completedAt: true, assigneeId: true },
          })
        : [];

      const personIds = [
        ...new Set([
          ...allHydratedRows.flatMap(r => [r.authorId, ...(r.handledById ? [r.handledById] : [])]),
          ...relatedRaw.flatMap(t => t.assigneeId ? [t.assigneeId] : []),
          ...resultReportEvents.map(e => e.author_id),
        ]),
      ];
      const people = personIds.length ? await c.tx.user.findMany({ where: { id: { in: personIds } }, select: { id: true, fullName: true } }) : [];
      const names = new Map(people.map(p => [p.id, p.fullName]));

      const intentEvents = allRowIds.length
        ? await c.tx.mentorAccessEvent.findMany({
            where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", OR: allRowIds.map(rowId => ({ details: { path: ["feedbackId"], equals: rowId } })) },
            select: { details: true },
          })
        : [];
      const guidance = new Map<string, NonNullable<ReturnType<typeof parseStoredGuidance>>>();
      const replyResultReports = new Map<string, NonNullable<ReturnType<typeof parseStoredResultReport>>>();
      for (const event of intentEvents) {
        const details = event.details as { feedbackId?: string; guidance?: unknown; resultReport?: unknown };
        if (!details.feedbackId) continue;
        const parsedGuidance = parseStoredGuidance(details.guidance);
        if (parsedGuidance) guidance.set(details.feedbackId, parsedGuidance);
        const parsedResult = parseStoredResultReport(details.resultReport);
        if (parsedResult) replyResultReports.set(details.feedbackId, parsedResult);
      }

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
        const canSee = Boolean(c.role) || feedbackRow.status === "ACCEPTED" || feedbackRow.status === "RESOLVED";
        if (!canSee) return undefined;
        const matched = relatedRaw.filter(t => t.targetId === feedbackRow.id).map(t => ({
          id: t.id,
          title: t.title,
          status: t.status,
          dueAt: t.dueAt?.toISOString() ?? null,
          completedAt: t.completedAt?.toISOString() ?? null,
          assigneeName: t.assigneeId ? names.get(t.assigneeId) ?? null : null,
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
            return [{ id: e.feedback_id, authorId: e.author_id, authorName: names.get(e.author_id) ?? "Thành viên", createdAt: e.created_at.toISOString(), report }];
          });
        return entries.length ? { resultReports: entries } : {};
      };

      const toDto = (r: typeof allHydratedRows[number], includeLinkedProposals = false): MentorFeedback => {
        const rel = relatedMapFor(r);
        const linked = includeLinkedProposals && options.threadId === r.id && linkedProposalRows.length
          ? linkedProposalRows.map(lp => toDto(lp, false))
          : undefined;
        return {
          ...r,
          kind: r.kind as MentorFeedback["kind"],
          status: r.status as MentorFeedback["status"],
          creditRoles: r.creditRoles as MentorFeedback["creditRoles"],
          ...recommendedPaper(r.id),
          ...(guidance.has(r.id) ? { guidance: guidance.get(r.id) } : {}),
          ...(replyResultReports.has(r.id) ? { resultReport: replyResultReports.get(r.id) } : {}),
          ...(rel !== undefined ? { relatedTasks: rel } : {}),
          ...resultReportsFor(r.id),
          ...(linked ? { linkedProposals: linked } : {}),
          authorName: names.get(r.authorId) ?? "Thành viên",
          handledByName: r.handledById ? names.get(r.handledById) : undefined,
          mentor: r.authorId === row.mentorUserId,
          createdAt: r.createdAt.toISOString(),
          handledAt: r.handledAt?.toISOString() ?? null,
        };
      };

      return pageResult(rows.map(r => toDto(r, true)), total, page);
    });
  },
  async comment(project: string, actor: string, id: string, input: z.infer<typeof schemas.mentorFeedbackSchema>) {
    const result = await scoped(project, actor, true, async c => {
      const row = await scopedAccess(c, id, true);
      const { guidance, ...messageInput } = input;
      if (guidance?.recommendedPaperId) {
        requirePermission(c, row, "PAPERS_SUGGEST");
        const parsed = parseDatabaseId(guidance.recommendedPaperId);
        const paper = parsed && await c.tx.paper.findFirst({ where: { ...(parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }), dataStatus: "active" }, select: { id: true } });
        if (!paper) throw AppError.notFound("The recommended paper is not publicly available.");
      }
      let sourceReportTitle: string | null = null;
      if (guidance?.taskProposal) {
        if (c.role) throw AppError.forbidden("Chỉ cố vấn mới được đề xuất công việc cho nhóm");
        if (guidance.taskProposal.sourceFeedbackId) {
          const sourceFb = await c.tx.mentorFeedback.findFirst({ where: { id: guidance.taskProposal.sourceFeedbackId, accessId: id, projectId: c.project.id, replyToId: null } });
          if (!sourceFb) throw AppError.notFound("Báo cáo tiến độ nguồn không tồn tại trong kênh cố vấn này");
          const sourceEvt = await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: sourceFb.id } } });
          const parsedSource = parseStoredGuidance((sourceEvt?.details as { guidance?: unknown } | undefined)?.guidance);
          sourceReportTitle = parsedSource?.title ?? null;
        }
      }
      const parent = input.replyToId ? await c.tx.mentorFeedback.findFirst({ where: { id: input.replyToId, accessId: id, projectId: c.project.id, shareId: input.shareId } }) : null;
      if (input.replyToId && !parent) throw AppError.badRequest("The parent feedback does not belong to this conversation.");
      const parentEvent = parent ? await c.tx.mentorAccessEvent.findFirst({ where: { projectId: c.project.id, accessId: id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: parent.id } } }) : null;
      const parentDetails = parentEvent?.details as { guidance?: unknown; guidanceRootId?: string } | undefined;
      const guidanceRootId = parentDetails?.guidance ? parent!.id : parentDetails?.guidanceRootId;
      const guidanceRoot = guidanceRootId ? await c.tx.mentorFeedback.findFirst({ where: { id: guidanceRootId, accessId: id, projectId: c.project.id, shareId: input.shareId, replyToId: null } }) : null;
      const guidanceContext = Boolean(guidance || guidanceRoot);
      if (guidanceContext && !row.permissions.includes("MENTOR_CHAT")) throw AppError.forbidden("Research guidance is not enabled for this mentor.");
      if (guidanceRoot && ["RESOLVED", "REJECTED"].includes(guidanceRoot.status)) throw AppError.conflict("This guidance thread is closed. Start a new question.");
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
      } else { if (input.kind !== "MESSAGE") throw AppError.badRequest("Chọn tài nguyên cho nhận xét hoặc đề xuất"); requirePermission(c, row, "MENTOR_CHAT"); }
      if (input.replyToId) { const parent = await c.tx.mentorFeedback.findFirst({ where: { id: input.replyToId, accessId: id, shareId: input.shareId } }); if (!parent) throw AppError.badRequest("Phản hồi gốc không thuộc cuộc trao đổi này"); }

      // Validate any share-backed evidenceRefs in a CHECK_IN belong strictly to THIS accessId and are readable.
      if (guidance?.type === "CHECK_IN" && guidance.checkIn?.evidenceRefs?.length) {
        const shareRefIds = guidance.checkIn.evidenceRefs.flatMap(ref => ref.shareId ? [ref.shareId] : []);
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
        if (!isDeepStrictEqual(stripServerGuidanceFields((event?.details as { guidance?: unknown } | undefined)?.guidance ?? null), stripServerGuidanceFields(guidance ?? null))) {
          throw AppError.conflict("This request key was used for different guidance.");
        }
        if (previous.body !== input.body || previous.kind !== input.kind || previous.shareId !== input.shareId || previous.replyToId !== input.replyToId || JSON.stringify(previous.creditRoles) !== JSON.stringify(input.creditRoles)) {
          throw AppError.conflict("Mã gửi đã được dùng cho nội dung khác");
        }
        return { id: previous.id };
      }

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

      const feedback = await c.tx.mentorFeedback.create({ data: { projectId: c.project.id, accessId: id, authorId: c.actorId, ...messageInput } });
      const paperShare = input.shareId ? await c.tx.mentorResourceShare.findFirst({ where: { id: input.shareId, projectId: c.project.id, accessId: id, kind: "PAPER" } }) : null;
      if (guidanceContext) await notifyGuidance(c, row, guidanceRoot?.id ?? feedback.id, feedback.id);
      if (paperShare && !guidanceContext) {
        const members = c.role ? [] : await c.tx.projectMember.findMany({ where: { projectId: c.project.id, status: "ACTIVE" }, select: { userId: true } });
        const recipients = [...new Set(c.role ? [row.mentorUserId] : [c.project.ownerId, ...members.map(m => m.userId)])].filter(userId => userId !== c.actorId);
        for (const userId of recipients) {
          const preference = await c.tx.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } });
          await notificationService.create({ userId, type: c.role ? "MENTOR_PAPER_REPLY" : "MENTOR_PAPER_COMMENT", title: preference?.notificationLocale === "vi" ? "Góp ý cho bài báo" : "Paper feedback", message: preference?.notificationLocale === "vi" ? "Có trao đổi mới tại bài báo được chia sẻ." : "A shared paper has a new comment.", targetKind: "project", targetId: c.project.id, paperId: paperShare.resourceId, eventKey: `MENTORSHIP_PAPER_COMMENT:${feedback.id}:${userId}`, emailStatus: "SKIPPED" }, c.tx);
        }
      }
      await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_CREATED", { feedbackId: feedback.id, shareId: input.shareId, kind: input.kind, creditRoles: input.creditRoles, ...(storedGuidance ? { guidance: storedGuidance } : {}), ...(guidanceRoot ? { guidanceRootId: guidanceRoot.id } : {}) });
      return { id: feedback.id };
    });
    await dispatchMentorshipNotifications();
    return result;
  },
  async acceptTaskProposal(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.acceptTaskProposalSchema>): Promise<AcceptMentorTaskProposalResult> {
    const result = await withWorkspace(project, actor, { write: true, accounts: input.assigneeId ? [input.assigneeId] : [] }, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ thành viên nhóm dự án được tiếp nhận đề xuất công việc");
      writable(c);
      const row = await scopedAccess(c, id, true);
      const feedback = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id, projectId: c.project.id, replyToId: null } });
      if (!feedback) throw AppError.notFound("Không tìm thấy đề xuất công việc");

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
          ? await c.tx.projectTask.findFirst({ where: { id: details.taskId, projectId: c.project.id }, select: { id: true, version: true, title: true } })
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
        const sort = await c.tx.projectTask.aggregate({ where: { projectId: c.project.id, deletedAt: null, status: "TODO" }, _max: { sortOrder: true } });
        const created = await c.tx.projectTask.create({
          data: {
            projectId: c.project.id,
            title: input.title!.trim(),
            description: input.description,
            status: "TODO",
            priority: input.priority,
            sortOrder: (sort._max.sortOrder ?? 0) + 1000,
            blockedReason: "",
            assigneeId: input.assigneeId ?? null,
            createdById: c.actorId,
            milestoneId: input.milestoneId ?? null,
            dueAt: input.dueAt ? new Date(input.dueAt) : null,
            targetKind: "MENTOR_FEEDBACK",
            targetId: feedbackId,
            clientKey: input.clientKey,
          },
        });
        await c.tx.project.update({ where: { id: c.project.id }, data: { taskBoardVersion: { increment: 1 } } });
        await workspaceRevision(c, "TASK", { ...created, changes: [] }, { title: created.title, source: "MENTOR_PROPOSAL", feedbackId });
        await workspaceEvent(c, "TASK_CREATED", "TASK", created.id, { version: created.version, status: created.status, sourceFeedbackId: feedbackId });
        if (created.assigneeId) await workspaceNotify(c, [created.assigneeId], "ASSIGNMENT", created.id, created.version);
        task = { id: created.id, version: created.version, title: created.title };
      } else {
        const existing = await c.tx.projectTask.findFirst({ where: { id: input.existingTaskId!, projectId: c.project.id, deletedAt: null } });
        if (!existing) throw AppError.notFound("Không tìm thấy công việc để liên kết");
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
        await notifyGuidance(c, row, feedbackId, `${feedbackId}:${updatedFeedback.version}`);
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
      if (root.status === "REJECTED") throw AppError.conflict("Đề xuất đã bị từ chối nên không thể gửi kết quả");
      const task = await c.tx.projectTask.findFirst({ where: { id: input.taskId, projectId: c.project.id, deletedAt: null } });
      if (!task || task.targetKind !== "MENTOR_FEEDBACK" || task.targetId !== feedbackId) {
        throw AppError.badRequest("Công việc không liên kết với đề xuất cố vấn này");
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
        if (!prevReport || prevReport.taskId !== input.taskId || prevReport.summary !== input.summary || (prevReport.evidenceShareId ?? null) !== (input.evidenceShareId ?? null)) {
          throw AppError.conflict("Mã gửi đã được dùng cho báo cáo kết quả khác");
        }
        return { id: previous.id };
      }

      const reportedAt = new Date().toISOString();
      const resultReport = {
        taskId: task.id,
        taskTitle: task.title,
        taskStatus: task.status as "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE",
        summary: input.summary,
        evidenceShareId: input.evidenceShareId ?? null,
        evidenceTitle,
        reportedAt,
      };
      const body = `[Kết quả công việc: ${task.title}]\n${input.summary}${evidenceTitle ? `\nMinh chứng đã chia sẻ: ${evidenceTitle}` : ""}`;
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
      await notifyGuidance(c, row, root.id, reply.id);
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
  async handle(project: string, actor: string, id: string, feedbackId: string, input: z.infer<typeof schemas.mentorFeedbackStatusSchema>) {
    const result = await scoped(project, actor, true, async c => {
      if (!c.role) throw AppError.forbidden("Chỉ nhóm dự án được xử lý phản hồi"); const row = await scopedAccess(c, id, true);
      const feedback = await c.tx.mentorFeedback.findFirst({ where: { id: feedbackId, accessId: id } }); if (!feedback) throw AppError.notFound("Không tìm thấy phản hồi"); expectWorkspaceVersion(feedback.version, input.expectedVersion);
      if (["REJECTED", "RESOLVED"].includes(feedback.status) || feedback.status === "ACCEPTED" && input.status !== "RESOLVED") throw AppError.conflict("Phản hồi đã được xử lý. Phản hồi được chấp nhận chỉ có thể chuyển sang đã giải quyết");
      await c.tx.mentorFeedback.update({ where: { id: feedbackId }, data: { status: input.status, response: input.response, ...(input.resultingRevisionRef !== undefined ? { resultingRevisionRef: input.resultingRevisionRef || null } : {}), handledById: c.actorId, handledAt: new Date(), version: { increment: 1 } } });
      await mentorAccessEvent(c.tx, row, c.actorId, "FEEDBACK_HANDLED", { feedbackId, previousStatus: feedback.status, ...input });
      const intent = await c.tx.mentorAccessEvent.findFirst({ where: { accessId: id, projectId: c.project.id, type: "FEEDBACK_CREATED", details: { path: ["feedbackId"], equals: feedbackId } } });
      if ((intent?.details as { guidance?: unknown } | undefined)?.guidance && await effectiveMentorAccess(c.tx, row)) await notifyGuidance(c, row, feedbackId, `${feedbackId}:${feedback.version + 1}`);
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
