import { notificationText } from "../notifications/notification-messages.js";
import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";
import { readResearchClassification, resolveResearchClassification } from "../taxonomy/research-classification.service.js";
import { initializePaperScreening } from "./screening-bootstrap.js";
import { autoUpgradeSoloScreeningOnMemberJoin } from "./screening-context.js";
import { projectPaperWithDoi } from "./project-paper-identity.js";
import { revokeProjectScreeningAssignments } from "./project-screening.service.js";
import type {
  AddProjectMemberRequest,
  CreateProjectRequest,
  InviteProjectMemberRequest,
  ProjectInvitationContext,
  ProjectInvitationPreview,
  ProjectRole,
  ProjectSoftDeleteResponse,
  TrashedProjectItem,
  UpdateProjectPaperRequest,
  UpdateProjectRequest,
} from "@trend/shared-types";
import { PROJECT_TRASH_RETENTION_DAYS, normalizeResearchTerm } from "@trend/shared-types";
import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { createOpaqueToken, hashOpaqueToken } from "../auth/token.service.js";
import { assertResearchWorkflowAccess } from "../authorization/research-access.service.js";
import { projectActivityService } from "./project-activity.service.js";
import type { ProjectAiFeature } from "./project-scope.js";
import {
  assertProjectActionAllowed,
  assertTrashedProjectActionAllowed,
  canReadProjectSummary,
  computeTrashPurgeDate,
  invitationBelongsToUser,
  trashDaysRemaining,
} from "./project-workspace.rules.js";
import { dispatchProjectInvitation, queueProjectInvitation } from "./project-invitation-delivery.js";
import { lockProjectAccounts, authorizeProjectTransaction, assertActiveProjectAccount } from "./project-transaction.js";
import { batchPublicProjectResearch, isPublicResearchProject, projectParticipation, publicParticipationEvent, readPublicProjectSettings, writePublicProjectSettings } from "./public-research-project.js";
import { workspaceNotify, type WorkspaceContext } from "./workspace-access.js";
import { getProjectPurgeHoldStatus, purgeProjectRecord } from "./project-purge.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { manuscriptEvents, publishMemberRevoked } from "../workspaces/manuscript-events.js";

const ACTIVE = "ACTIVE";
const INVITATION_DAYS = 7;
const RESEND_COOLDOWN_MS = 60_000;

function whereId(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid database identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}

async function resolveUser(value: string) {
  const row = await getPrisma().user.findUnique({ where: whereId(value) });
  if (!row) throw AppError.notFound("User not found");
  return row;
}

async function resolvePaper(value: string, allowProjectDraft = false) {
  const row = await getPrisma().paper.findUnique({ where: whereId(value) });
  if (!row || (row.dataStatus !== "active" && !(allowProjectDraft && row.dataStatus === "draft"))) throw AppError.notFound("Paper not found");
  return row;
}

async function resolveProject(value: string, includeTrashed = false) {
  const row = await getPrisma().project.findUnique({ where: whereId(value) });
  if (!row || (!includeTrashed && row.deletedAt)) throw AppError.notFound("Project not found");
  return row;
}

function normalizeRole(role: string): ProjectRole {
  return role.toUpperCase() === "OWNER" ? "OWNER" : "MEMBER";
}

function normalizeProjectKeywords(items: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items ?? []) {
    const cleaned = raw.trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeProjectAreas(researchAreas: readonly string[] | undefined, researchField: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw?: string | null) => {
    const cleaned = raw?.trim().replace(/\s+/g, " ");
    if (!cleaned) return;
    const key = normalizeResearchTerm(cleaned);
    if (cleaned.length > 120) throw AppError.badRequest("Keep research areas under 120 characters");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };
  if (researchField?.trim()) push(researchField);
  for (const area of researchAreas ?? []) push(area);
  if (out.length > 3) throw AppError.badRequest("Choose up to 3 research areas");
  if ((researchAreas !== undefined || researchField !== undefined) && out.length === 0) throw AppError.badRequest("Select a primary research area");
  return out;
}

async function access(projectId: string, actorIdInput: string) {
  const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(actorIdInput)]);
  await assertResearchWorkflowAccess(actor.id);
  const membership = await getPrisma().projectMember.findUnique({
    where: { projectId_userId: { projectId: row.id, userId: actor.id } },
  });
  const isOwner = row.ownerId === actor.id;
  const isMember = isOwner || membership?.status.toUpperCase() === ACTIVE;
  return { row, actor, membership, isOwner, isMember, role: isOwner ? "OWNER" as const : isMember ? "MEMBER" as const : undefined };
}

function assertMember(rights: Awaited<ReturnType<typeof access>>) {
  if (!rights.isMember) throw AppError.forbidden("Active project membership is required");
}

function assertMutable(rights: Awaited<ReturnType<typeof access>>) {
  assertProjectActionAllowed(rights.role, rights.row.status, "CONTRIBUTE");
}

function userSummary(user: { id: string; legacyMongoId: string | null; fullName: string | null; email?: string | null; avatarUrl: string | null }, includeEmail = false) {
  return {
    _id: publicDatabaseId(user),
    fullName: user.fullName ?? undefined,
    ...(includeEmail && user.email ? { email: user.email } : {}),
    avatarUrl: user.avatarUrl ?? undefined,
  };
}

async function invitationByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw AppError.notFound("Invitation not found");
  const invitation = await getPrisma().projectInvitation.findFirst({ where: { tokenHash: hashOpaqueToken(token) } });
  if (!invitation) throw AppError.notFound("Invitation not found");
  return invitation;
}

async function verifiedEmailsForUser(userId: string, db: Prisma.TransactionClient = getPrisma()): Promise<string[]> {
  return [...(await mailboxPolicyForUser(userId, db)).emails];
}

async function invitationPreview(invitation: Awaited<ReturnType<typeof invitationByToken>>, viewerId?: string): Promise<ProjectInvitationPreview> {
  const prisma = getPrisma();
  const [project, inviter, viewer] = await Promise.all([
    prisma.project.findUnique({ where: { id: invitation.projectId } }),
    prisma.user.findUnique({ where: { id: invitation.invitedById }, select: { fullName: true, email: true } }),
    viewerId ? resolveUser(viewerId) : Promise.resolve(null),
  ]);
  if (!project || project.deletedAt) throw AppError.notFound("Project not found");
  const now = new Date();
  const effectiveStatus = invitation.status === "PENDING" && invitation.expiresAt <= now ? "EXPIRED" : invitation.status;
  if (effectiveStatus === "EXPIRED" && invitation.status === "PENDING") {
    await prisma.projectInvitation.updateMany({ where: { id: invitation.id, status: "PENDING", tokenHash: invitation.tokenHash, expiresAt: { lte: now } }, data: { status: "EXPIRED", respondedAt: now } });
  }
  const alreadyMember = viewer
    ? Boolean(await prisma.projectMember.findFirst({ where: { projectId: project.id, userId: viewer.id, status: ACTIVE } }))
    : false;
  const viewerEmails = viewer ? await verifiedEmailsForUser(viewer.id) : [];
  const matches = viewer ? invitationBelongsToUser(invitation, { id: viewer.id, verifiedEmails: viewerEmails }) : false;
  const needsVerification = Boolean(viewer?.isActive && viewer.accountStatus === ACTIVE && !matches
    && (!invitation.invitedUserId || invitation.invitedUserId === viewer.id)
    && viewer.email.trim().toLowerCase() === invitation.email.trim().toLowerCase());
  // A bearer link proves possession, not intended identity. No private description or email fallback.
  return {
    id: invitation.id,
    projectId: matches ? publicDatabaseId(project) : "",
    projectTitle: matches ? project.title : "",
    invitedEmail: matches ? invitation.email : "",
    currentUserEmail: viewer?.email,
    inviterName: matches ? inviter?.fullName || "A LumiGap member" : "",
    role: "MEMBER",
    message: matches ? invitation.message ?? undefined : undefined,
    status: effectiveStatus as ProjectInvitationPreview["status"],
    expiresAt: invitation.expiresAt.toISOString(), createdAt: invitation.createdAt.toISOString(),
    authenticated: Boolean(viewer), emailMatches: matches, alreadyMember: matches && alreadyMember,
    identityState: !viewer ? "ANONYMOUS" : matches ? "MATCHED" : needsVerification ? "EMAIL_VERIFICATION_REQUIRED" : "OTHER_ACCOUNT",
    verificationEmail: needsVerification ? viewer!.email : undefined,
  };
}

async function hydratePublicProject(projectId: string) {
  return getPrisma().$transaction(async tx => {
    const row = await tx.project.findUnique({
      where: whereId(projectId),
      select: { id: true, legacyMongoId: true, ownerId: true, title: true, publicSummary: true, researchField: true,
        researchAreas: true, status: true, visibility: true, createdAt: true, deletedAt: true },
    });
    if (!row || !isPublicResearchProject(row)) throw AppError.notFound("Project not found");
    const publicResearch = (await batchPublicProjectResearch(tx, [row])).get(row.id);
    return {
      _id: publicDatabaseId(row), title: row.title, description: row.publicSummary ?? undefined,
      publicSummary: row.publicSummary ?? undefined, publicResearch,
      researchField: row.researchAreas[0] ?? row.researchField ?? undefined, researchAreas: row.researchAreas,
      status: row.status, visibility: row.visibility, isPublicSummary: true as const,
      ownerId: "", owner: undefined, accessRole: undefined,
      members: [], papers: [], pendingInvitations: [], recentActivity: [], memberCount: 0, paperCount: 0,
      createdAt: row.createdAt.toISOString(), updatedAt: row.createdAt.toISOString(), archivedAt: undefined,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function hydrate(row: Awaited<ReturnType<typeof resolveProject>>, viewerId?: string) {
  const prisma = getPrisma();
  const isOwnerViewer = viewerId === row.ownerId;
  const [plan, memberLinks, paperLinks, owner, recentActivity, projectGaps, pendingInvitations] = await Promise.all([
    prisma.researchPlan.findUnique({ where: { projectId: row.id } }),
    prisma.projectMember.findMany({ where: { projectId: row.id, status: ACTIVE }, orderBy: { joinedAt: "asc" } }),
    prisma.projectPaper.findMany({ where: { projectId: row.id }, orderBy: { createdAt: "asc" } }),
    prisma.user.findUnique({ where: { id: row.ownerId }, select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true } }),
    projectActivityService.list(row.id, 8),
    typeof prisma.researchGap?.findMany === "function"
      ? prisma.researchGap.findMany({ where: { projectId: row.id }, select: { id: true } })
      : Promise.resolve([]),
    isOwnerViewer
      ? prisma.projectInvitation.findMany({ where: { projectId: row.id, status: "PENDING", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20 })
      : Promise.resolve([]),
  ]);
  const accessRole: ProjectRole | undefined = isOwnerViewer
    ? "OWNER"
    : memberLinks.some((member) => member.userId === viewerId) ? "MEMBER" : undefined;
  const memberUserIds = memberLinks.map((member) => member.userId);
  const paperIds = paperLinks.map((link) => link.paperId);
  const addedByIds = paperLinks.flatMap((link) => link.addedById ? [link.addedById] : []);
  const screenedByIds = paperLinks.flatMap((link) => link.screenedById ? [link.screenedById] : []);
  const invitedUserIds = pendingInvitations.flatMap((invite) => invite.invitedUserId ? [invite.invitedUserId] : []);
  const allNeededUserIds = [...new Set([...memberUserIds, ...addedByIds, ...screenedByIds, ...invitedUserIds])];
  const gapIds = projectGaps.map((gap) => gap.id);
  const [users, papers, analyzedPapers, authors, evidence] = await Promise.all([
    allNeededUserIds.length
      ? prisma.user.findMany({ where: { id: { in: allNeededUserIds } }, select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true } })
      : [],
    paperIds.length
      ? prisma.paper.findMany({ where: { id: { in: paperIds } }, select: { id: true, legacyMongoId: true, title: true, publicationYear: true, citationCount: true, abstractText: true, doi: true, journalName: true } })
      : [],
    paperIds.length
      ? prisma.paper.findMany({ where: { id: { in: paperIds }, aiAnalysis: { not: Prisma.JsonNull } }, select: { id: true } })
      : [],
    paperIds.length
      ? prisma.paperAuthor.findMany({ where: { paperId: { in: paperIds } }, orderBy: { position: "asc" } })
      : [],
    gapIds.length && paperIds.length
      ? prisma.gapEvidenceRecord.groupBy({ by: ["paperId"], where: { gapId: { in: gapIds }, paperId: { in: paperIds } }, _count: { _all: true } })
      : [],
  ]);
  const analyzedPaperIdSet = new Set(analyzedPapers.map((p) => p.id));
  const evidenceCount = new Map<string, number>();
  for (const item of evidence) evidenceCount.set(item.paperId, item._count._all);
  const userById = new Map(users.map((user) => [user.id, user]));
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  const authorsByPaper = new Map<string, Array<{ displayName: string }>>();
  for (const author of authors) {
    const list = authorsByPaper.get(author.paperId) ?? [];
    list.push({ displayName: author.displayName });
    authorsByPaper.set(author.paperId, list);
  }
  const allAvatarUsers = [...(owner ? [owner] : []), ...users];
  const avatarById = await resolveCanonicalAvatarMap(allAvatarUsers, { viewerId, db: prisma });
  const withAvatar = <T extends { id: string; avatarUrl: string | null }>(u: T): T => ({ ...u, avatarUrl: avatarById.get(u.id) ?? null });
  const resolvedOwner = owner ? withAvatar(owner) : null;
  for (const user of users) userById.set(user.id, withAvatar(user));
  const invitedById = userById;

  return {
    _id: publicDatabaseId(row),
    title: row.title,
    description: row.description ?? undefined,
    researchField: row.researchField ?? undefined,
    researchClassification: readResearchClassification(row.researchClassification), researchAreas: row.researchAreas, keywords: row.researchKeywords, researchApproach: (plan?.approach ?? "UNDECIDED") as import("@trend/shared-types").ResearchApproach,
    publicSummary: row.publicSummary ?? undefined,
    ...(plan?.problem?.trim() ? { publicReadme: plan.problem } : {}),
    ...(isOwnerViewer && typeof prisma.researchEvidenceEvent?.findFirst === "function" ? { publicSettings: await readPublicProjectSettings(prisma, row.id) } : {}),
    ...(viewerId && typeof prisma.researchEvidenceEvent?.findMany === "function" ? { myPublicParticipation: (await projectParticipation(prisma, [row.id], viewerId)).get(row.id + ":" + viewerId) !== false } : {}),
    mentorshipDiscovery: row.mentorshipDiscovery,
    version: row.version,
    screeningMode: row.screeningMode as "EXPLORATORY" | "INDEPENDENT",
    screeningBlinded: row.screeningBlinded,
    screeningCriteria: { inclusion: row.inclusionCriteria, exclusion: row.exclusionCriteria },
    status: row.status,
    visibility: row.visibility,
    exportPolicy: (row.exportPolicy as import("@trend/shared-types").ProjectExportPolicy),
    manuscriptCreationPolicy: (row.manuscriptCreationPolicy as import("@trend/shared-types").ProjectManuscriptCreationPolicy),
    aiDataPolicy: (row.aiDataPolicy as import("@trend/shared-types").ProjectAiDataPolicy),
    externalLookupPolicy: (row.externalLookupPolicy as import("@trend/shared-types").ProjectExternalLookupPolicy),
    ownerId: resolvedOwner ? publicDatabaseId(resolvedOwner) : row.ownerId,
    owner: resolvedOwner ? userSummary(resolvedOwner, accessRole === "OWNER") : undefined,
    accessRole,
    isPublicSummary: false as const,
    memberCount: memberLinks.length,
    paperCount: paperLinks.length,
    members: memberLinks.map((member) => {
      const memberUser = userById.get(member.userId);
      return {
        targetKind: "User" as const,
        targetId: memberUser ? userSummary(memberUser, accessRole === "OWNER" || member.userId === viewerId) : member.userId,
        role: normalizeRole(member.role),
        status: ACTIVE,
        joinedAt: member.joinedAt.toISOString(),
      };
    }),
    papers: paperLinks.flatMap((link) => {
      const paper = paperById.get(link.paperId);
      if (!paper) return [];
      const addedBy = link.addedById ? userById.get(link.addedById) : undefined;
      return [{
        id: link.id,
        targetKind: "Paper" as const,
        targetId: { ...paper, _id: publicDatabaseId(paper), hasAiAnalysis: analyzedPaperIdSet.has(paper.id), authors: authorsByPaper.get(paper.id) ?? [] },
        screeningStatus: link.screeningStatus,
        readingStatus: link.readingStatus,
        inclusionReason: link.inclusionReason ?? undefined,
        exclusionReason: link.exclusionReason ?? undefined,
        exclusionNote: link.exclusionNote ?? undefined,
        screenedBy: link.screenedById && userById.get(link.screenedById) ? userSummary(userById.get(link.screenedById)!) : undefined,
        screenedAt: link.screenedAt?.toISOString(),
        notes: link.notes ?? undefined,
        evidenceCount: evidenceCount.get(link.paperId) ?? 0,
        addedBy: addedBy ? userSummary(addedBy) : undefined,
        addedAt: link.createdAt.toISOString(),
        updatedAt: link.updatedAt.toISOString(),
      }];
    }),
    pendingInvitations: pendingInvitations.map((invite) => ({
      id: invite.id,
      projectId: publicDatabaseId(row),
      invitedUser: invite.invitedUserId && invitedById.get(invite.invitedUserId) ? userSummary(invitedById.get(invite.invitedUserId)!, true) : undefined,
      lastSentAt: invite.lastSentAt.toISOString(), resendAvailableAt: new Date(invite.lastSentAt.getTime() + RESEND_COOLDOWN_MS).toISOString(),
      email: invite.email,
      message: invite.message ?? undefined,
      status: invite.status,
      expiresAt: invite.expiresAt.toISOString(),
      createdAt: invite.createdAt.toISOString(),
    })),
    recentActivity,
    archivedAt: row.archivedAt?.toISOString(),
    deletedAt: row.deletedAt?.toISOString(),
    purgeAt: row.purgeAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class ProjectService {
  /**
   * `afterCreate` runs inside the creation transaction, only when a new project row is created (never on an
   * idempotent replay), so callers such as research briefs can attach papers, plan questions and tasks atomically.
   */
  async createProject(data: CreateProjectRequest, ownerIdInput: string, afterCreate?: (tx: Prisma.TransactionClient, project: { id: string }, ownerId: string) => Promise<void>) {
    if (data.status && !["PLANNING", "ACTIVE", "ON_HOLD"].includes(data.status)) throw AppError.badRequest("A new project cannot be completed or archived before it is created");
    const owner = await resolveUser(ownerIdInput);
    const keywords = normalizeProjectKeywords(data.keywords);
    const researchAreas = normalizeProjectAreas(data.researchAreas, data.researchField);
    const normalized = {
      title: data.title.trim(), description: data.description?.trim() || null,
      researchAreas,
      approach: data.researchApproach ?? "UNDECIDED", status: data.status ?? "PLANNING",
      visibility: "PRIVATE",
      ...(keywords.length ? { keywords } : {}),
    };
    const classification = data.researchClassification ? await resolveResearchClassification(data.researchClassification) : undefined;
    const requestHash = createHash("sha256").update(JSON.stringify({ ...normalized, ...(data.researchClassification ? { classification: data.researchClassification } : {}) })).digest("hex");
    // Recover retries made before private-only creation without changing existing projects.
    const legacyPublicRequestHash = createHash("sha256").update(JSON.stringify({ ...normalized, visibility: "PUBLIC" })).digest("hex");
    const row = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [owner.id]);
      await assertActiveProjectAccount(tx, owner.id, true);
      if (data.idempotencyKey) {
        const existing = await tx.project.findUnique({ where: { createdById_creationKey: { createdById: owner.id, creationKey: data.idempotencyKey } } });
        if (existing) {
          if (existing.creationRequestHash !== requestHash && existing.creationRequestHash !== legacyPublicRequestHash) throw AppError.conflict("This creation key was already used with different project details");
          await authorizeProjectTransaction(tx, existing.id, owner.id);
          return existing;
        }
      }
      const created = await tx.project.create({ data: {
        title: normalized.title, description: normalized.description,
        ...(classification ? { researchClassification: classification as never } : {}),
        researchAreas: normalized.researchAreas,
        researchField: normalized.researchAreas[0] ?? null,
        researchKeywords: keywords,
        status: normalized.status, visibility: normalized.visibility, mentorshipDiscovery: "CLOSED", researchStage: "DISCOVERY",
        ownerId: owner.id, createdById: owner.id, creationKey: data.idempotencyKey, creationRequestHash: requestHash,
      } });
      // Keep research keywords separate from the literature search strategy in ResearchPlan.
      await tx.researchPlan.create({ data: { projectId: created.id, approach: normalized.approach, problem: normalized.description ?? "", searchStrategy: "", updatedById: owner.id } });
      await tx.projectMember.create({ data: { projectId: created.id, userId: owner.id, role: "OWNER", status: ACTIVE } });
      await tx.projectActivity.create({ data: { projectId: created.id, actorId: owner.id, type: "PROJECT_CREATED", metadata: {} } });
      if (afterCreate) await afterCreate(tx, created, owner.id);
      return created;
    });
    return hydrate(row, owner.id);
  }

  async getProjectsByUser(userIdInput: string) {
    return (await this.getProjectsPageByUser(userIdInput, { pageSize: 100 })).items;
  }

  async getProjectsPageByUser(userIdInput: string, input: { page?: number; pageSize?: number } = {}) {
    const actor = await resolveUser(userIdInput);
    await assertResearchWorkflowAccess(actor.id);
    const db = getPrisma();
    const memberships = await db.projectMember.findMany({ where: { userId: actor.id, status: ACTIVE }, select: { projectId: true } });
    const page = Math.max(1, input.page ?? 1), pageSize = Math.min(100, Math.max(1, input.pageSize ?? 100));
    const where = { deletedAt: null, OR: [{ ownerId: actor.id }, { id: { in: memberships.map(m => m.projectId) } }] };
    const [rows, total] = await Promise.all([
      db.project.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
      db.project.count({ where }),
    ]);
    const ids = rows.map(p => p.id);
    const [members, owners, plans, projectPapers] = await Promise.all([
      db.projectMember.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, status: ACTIVE }, _count: true }),
      db.user.findMany({ where: { id: { in: [...new Set(rows.map(p => p.ownerId))] } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } }),
      db.researchPlan.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, approach: true } }),
      db.projectPaper.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, paperId: true } }),
    ]);
    const memberCounts = new Map(members.map(m => [m.projectId, m._count]));
    const ownerAvatars = await resolveCanonicalAvatarMap(owners, { viewerId: actor.id, db });
    const ownerMap = new Map(owners.map(u => [u.id, { ...u, avatarUrl: ownerAvatars.get(u.id) ?? null }]));
    const approaches = new Map(plans.map(plan => [plan.projectId, plan.approach]));
    const projectPapersMap = new Map<string, Array<{ targetId: string }>>();
    for (const link of projectPapers) {
      const list = projectPapersMap.get(link.projectId) ?? [];
      list.push({ targetId: link.paperId });
      projectPapersMap.set(link.projectId, list);
    }
    const items = rows.map(row => ({
      _id: publicDatabaseId(row), title: row.title, description: row.description ?? undefined,
      researchField: row.researchField ?? undefined, researchAreas: row.researchAreas, keywords: row.researchKeywords,
      researchApproach: approaches.get(row.id) ?? "UNDECIDED", visibility: row.visibility,
      status: row.status, ownerId: ownerMap.has(row.ownerId) ? publicDatabaseId(ownerMap.get(row.ownerId)!) : row.ownerId,
      owner: ownerMap.has(row.ownerId) ? userSummary(ownerMap.get(row.ownerId)!) : undefined,
      accessRole: row.ownerId === actor.id ? "OWNER" : "MEMBER", members: [], papers: (projectPapersMap.get(row.id) ?? []) as unknown as import("@trend/shared-types").IProjectPaper[],
      memberCount: memberCounts.get(row.id) ?? 0, paperCount: projectPapersMap.get(row.id)?.length ?? 0,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), archivedAt: row.archivedAt?.toISOString(),
    }));
    return { items, meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize), hasNext: page * pageSize < total } };
  }

  async getProjectById(projectId: string, userIdInput: string) {
    const rights = await access(projectId, userIdInput);
    if (rights.isMember) return hydrate(rights.row, rights.actor.id);
    if (canReadProjectSummary(rights.row.visibility, rights.isMember)) return hydratePublicProject(projectId);
    throw AppError.notFound("Project not found");
  }

  async getPublicProjectById(projectId: string) {
    return hydratePublicProject(projectId);
  }

  async setPublicParticipation(projectId: string, userId: string, allowed: boolean) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const project = await tx.project.findUnique({ where: { id: row.id } });
      const account = await tx.user.findUnique({ where: { id: actor.id }, select: { accountStatus: true, isActive: true } });
      if (!project || project.deletedAt || !account?.isActive || account.accountStatus !== "ACTIVE") {
        throw AppError.notFound("Project not found");
      }
      const [member, period, mentor, previous] = await Promise.all([
        tx.projectMember.findFirst({ where: { projectId: row.id, userId: actor.id, status: { in: ["ACTIVE", "LEFT", "REMOVED"] } } }),
        tx.projectMembershipPeriod.findFirst({ where: { projectId: row.id, userId: actor.id } }),
        tx.mentorRelationship.findFirst({ where: { projectId: row.id, mentorUserId: actor.id, OR: [{ status: "ACTIVE" }, { endedAt: { not: null } }] } }),
        tx.researchEvidenceEvent.findFirst({ where: { projectId: row.id, actorId: actor.id, eventType: publicParticipationEvent }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      ]);
      if (project.ownerId !== actor.id && !member && !period && !mentor && !previous) throw AppError.notFound("Project not found");
      if (allowed && !isPublicResearchProject(project)) throw AppError.conflict("Public sharing requires a published project page");
      if ((previous?.metadata as { allowed?: boolean } | null)?.allowed === allowed) return;
      await tx.researchEvidenceEvent.create({ data: { projectId: row.id, actorId: actor.id, eventType: publicParticipationEvent,
        resourceKind: "PUBLIC_PRESENTATION", resourceId: actor.id, metadata: { allowed },
        createdAt: new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1)) } });
    });
  }

  async getProjectPaperIdsForUser(projectId: string, userId: string, feature?: ProjectAiFeature) {
    const rights = await access(projectId, userId);
    assertMember(rights);
    if (feature) assertMutable(rights);
    const links = await getPrisma().projectPaper.findMany({ where: { projectId: rights.row.id, ...(feature === "report" || feature === "gap analysis" ? { screeningStatus: "INCLUDED" } : feature === "project chat" ? { screeningStatus: { not: "EXCLUDED" } } : {}) }, orderBy: { createdAt: "asc" } });
    if (feature && !links.length) throw AppError.badRequest(feature === "project chat" ? "Add a non-excluded paper before using project chat" : `Include at least one screened paper before using ${feature}`);
    const papers = await getPrisma().paper.findMany({ where: { id: { in: links.map((link) => link.paperId) } }, select: { id: true, legacyMongoId: true } });
    const byId = new Map(papers.map((paper) => [paper.id, publicDatabaseId(paper)]));
    return links.map((link) => byId.get(link.paperId) ?? link.paperId);
  }

  async updateProject(projectId: string, data: UpdateProjectRequest, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const updated = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const withdrawingPublicPage = data.visibility === "PRIVATE" &&
        Object.keys(data).every(key => key === "visibility" || key === "expectedVersion");
      const { project, role } = await authorizeProjectTransaction(tx, row.id, actor.id, withdrawingPublicPage ? undefined : "EDIT_SETTINGS");
      if (role !== "OWNER") throw AppError.forbidden("Only the project owner can perform this action");
      if (data.status === "ARCHIVED") throw AppError.badRequest("Use the archive action to archive a project");
      if (data.expectedVersion !== undefined && project.version !== data.expectedVersion) throw AppError.conflict("Project settings changed. Refresh before saving again");
      const publicVisibility = ["PUBLIC", "PUBLIC_SUMMARY"].includes(data.visibility ?? project.visibility);
      if (publicVisibility && (data.visibility !== undefined || data.publicSummary !== undefined) && !(data.publicSummary ?? project.publicSummary)?.trim()) {
        throw AppError.badRequest("Write a public description before publishing");
      }
      const areas = data.researchAreas !== undefined || data.researchField !== undefined
        ? normalizeProjectAreas(data.researchAreas ?? project.researchAreas.slice(1), data.researchField)
        : undefined;
      const keywords = data.keywords !== undefined ? normalizeProjectKeywords(data.keywords) : undefined;
      if (data.status && data.status !== project.status && (
        ["COMPLETED", "ARCHIVED"].includes(data.status) || ["COMPLETED", "ON_HOLD"].includes(project.status)
      )) throw AppError.conflict("Use the project lifecycle actions to complete, archive, or reopen this project");
      const changesPlan = data.researchApproach !== undefined || data.inclusionCriteria !== undefined || data.exclusionCriteria !== undefined;
      const next = await tx.project.update({ where: { id: row.id }, data: {
        ...(data.researchClassification ? { researchClassification: await resolveResearchClassification(data.researchClassification, tx) as never } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(areas !== undefined ? { researchAreas: areas, researchField: areas[0] ?? null } : {}),
        ...(keywords !== undefined ? { researchKeywords: keywords } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.visibility !== undefined ? { visibility: data.visibility } : {}),
        ...(data.publicSummary !== undefined ? { publicSummary: data.publicSummary || null } : {}),
        ...(data.inclusionCriteria !== undefined ? { inclusionCriteria: data.inclusionCriteria } : {}),
        ...(data.exclusionCriteria !== undefined ? { exclusionCriteria: data.exclusionCriteria } : {}),
        ...(data.exportPolicy !== undefined ? { exportPolicy: data.exportPolicy } : {}),
        ...(data.manuscriptCreationPolicy !== undefined ? { manuscriptCreationPolicy: data.manuscriptCreationPolicy } : {}),
        ...(data.aiDataPolicy !== undefined ? { aiDataPolicy: data.aiDataPolicy } : {}),
        ...(data.externalLookupPolicy !== undefined ? { externalLookupPolicy: data.externalLookupPolicy } : {}),
        version: { increment: 1 },
      } });
      if (data.publicSettings) await writePublicProjectSettings(tx, row.id, actor.id, data.publicSettings);
      if (changesPlan) {
        const draft = await tx.researchPlan.update({ where: { projectId: row.id }, data: { ...(data.researchApproach !== undefined ? { approach: data.researchApproach } : {}), updatedById: actor.id, version: { increment: 1 } } });
        await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "PLAN_UPDATED", entityKind: "PLAN_DRAFT", entityId: draft.id, metadata: { version: draft.version, source: "PROJECT_SETTINGS" } } });
      }
      await tx.projectActivity.create({ data: { projectId: next.id, actorId: actor.id, type: data.status === "ON_HOLD" && project.status !== "ON_HOLD" ? "PROJECT_PAUSED" : "PROJECT_UPDATED", metadata: { fields: Object.keys(data).filter(key => key !== "expectedVersion"), previousStatus: project.status, status: next.status } } });
      if (data.visibility !== undefined && next.visibility !== project.visibility) {
        await researchLedgerService.record({ tx, projectId: next.id, actorId: actor.id, eventType: "PROJECT_VISIBILITY_CHANGED", resourceKind: "PROJECT", resourceId: next.id, previousVersionRef: project.visibility, currentVersionRef: next.visibility, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { from: project.visibility, to: next.visibility } });
      }
      if (
        (data.exportPolicy !== undefined && next.exportPolicy !== project.exportPolicy) ||
        (data.manuscriptCreationPolicy !== undefined && next.manuscriptCreationPolicy !== project.manuscriptCreationPolicy) ||
        (data.aiDataPolicy !== undefined && next.aiDataPolicy !== project.aiDataPolicy) ||
        (data.externalLookupPolicy !== undefined && next.externalLookupPolicy !== project.externalLookupPolicy)
      ) {
        await researchLedgerService.record({ tx, projectId: next.id, actorId: actor.id, eventType: "PROJECT_SECURITY_POLICY_CHANGED", resourceKind: "PROJECT", resourceId: next.id, artifactVersion: next.version, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { exportPolicy: next.exportPolicy, manuscriptCreationPolicy: next.manuscriptCreationPolicy, aiDataPolicy: next.aiDataPolicy, externalLookupPolicy: next.externalLookupPolicy, previousExportPolicy: project.exportPolicy, previousManuscriptCreationPolicy: project.manuscriptCreationPolicy, previousAiDataPolicy: project.aiDataPolicy, previousExternalLookupPolicy: project.externalLookupPolicy } });
      }
      return next;
    });
    return hydrate(updated, actor.id);
  }

  async archiveProject(projectId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const updated = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "ARCHIVE");
      const now = new Date();
      const next = await tx.project.update({ where: { id: row.id }, data: { status: "ARCHIVED", archivedAt: now, mentorshipDiscovery: "CLOSED", version: { increment: 1 } } });
      await tx.projectInvitation.updateMany({ where: { projectId: row.id, status: "PENDING" }, data: { status: "CANCELLED", respondedAt: now } });
      await tx.mentorshipRequest.updateMany({ where: { projectId: row.id, status: "PENDING" }, data: { status: "CANCELED_BY_PROJECT", respondedAt: now } });
      const activeMentors = await tx.mentorRelationship.findMany({
        where: { projectId: row.id, status: "ACTIVE" },
        select: { mentorUserId: true },
      });
      for (const mentorUserId of [...new Set(activeMentors.map(r => r.mentorUserId))]) {
        if (mentorUserId === actor.id) continue;
        await notificationService.create(
          {
            userId: mentorUserId,
            type: "PROJECT_COMPLETED",
            ...notificationText("mentorship.project_closed_slot_released", { project: project.title, status: "ARCHIVED" }),
            targetKind: "project",
            targetId: row.id,
            eventKey: `MENTOR_PROJ_ARCHIVED:${row.id}:${now.toISOString()}:${mentorUserId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "PROJECT_ARCHIVED", metadata: { previousStatus: project.status } } });
      return next;
    });
    return hydrate(updated, actor.id);
  }

  async listTrashedProjects(userIdInput: string): Promise<TrashedProjectItem[]> {
    const actor = await resolveUser(userIdInput);
    await assertResearchWorkflowAccess(actor.id);
    const db = getPrisma();
    const rows = await db.project.findMany({
      where: { ownerId: actor.id, deletedAt: { not: null } },
      orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
    });
    const ids = rows.map(row => row.id);
    if (!ids.length) return [];
    const [members, papers] = await Promise.all([
      db.projectMember.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, status: ACTIVE }, _count: true }),
      db.projectPaper.groupBy({ by: ["projectId"], where: { projectId: { in: ids } }, _count: true }),
    ]);
    const memberCounts = new Map(members.map(item => [item.projectId, item._count]));
    const paperCounts = new Map(papers.map(item => [item.projectId, item._count]));
    const holds = await Promise.all(ids.map(id => getProjectPurgeHoldStatus(db as unknown as Prisma.TransactionClient, id)));
    const holdByProject = new Map(ids.map((id, idx) => [id, holds[idx]!]));
    const now = new Date();
    return rows.map(row => {
      const deletedAt = row.deletedAt ?? row.updatedAt;
      const purgeAt = row.purgeAt ?? computeTrashPurgeDate(deletedAt);
      const expired = purgeAt.getTime() <= now.getTime();
      const hold = holdByProject.get(row.id);
      return {
        _id: publicDatabaseId(row),
        title: row.title,
        description: row.description ?? undefined,
        researchField: row.researchField ?? undefined,
        status: row.status as TrashedProjectItem["status"],
        visibility: row.visibility as TrashedProjectItem["visibility"],
        memberCount: memberCounts.get(row.id) ?? 1,
        paperCount: paperCounts.get(row.id) ?? 0,
        deletedAt: deletedAt.toISOString(),
        purgeAt: purgeAt.toISOString(),
        daysRemaining: trashDaysRemaining(purgeAt, now),
        expired,
        purgeProtected: hold?.blocked ?? false,
        purgeProtectionReasons: hold?.blocked ? hold.reasons : [],
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async restoreProject(projectId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId, true), resolveUser(userId)]);
    const updated = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const live = await tx.project.findUnique({ where: { id: row.id } });
      if (!live) throw AppError.notFound("Project not found");
      if (live.deletedAt) {
        await assertActiveProjectAccount(tx, actor.id, false);
        const now = new Date();
        const purgeAt = live.purgeAt ?? computeTrashPurgeDate(live.deletedAt);
        const expired = purgeAt.getTime() <= now.getTime();
        const hold = expired && live.ownerId === actor.id ? await getProjectPurgeHoldStatus(tx, row.id) : null;
        if (!hold?.blocked) {
          assertTrashedProjectActionAllowed(
            live.ownerId === actor.id ? "OWNER" : undefined,
            { deletedAt: live.deletedAt, purgeAt: live.purgeAt },
            "RESTORE",
            now,
          );
        }
        const next = await tx.project.update({
          where: { id: row.id },
          data: { deletedAt: null, deletedById: null, purgeAt: null, version: { increment: 1 } },
        });
        await tx.projectActivity.create({
          data: {
            projectId: row.id,
            actorId: actor.id,
            type: "PROJECT_RESTORED",
            metadata: { restoredFromTrash: true, preservedStatus: live.status },
          },
        });
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            actionName: "PROJECT_RESTORED_FROM_TRASH",
            targetTableName: "projects",
            targetRecordId: row.id,
            details: { preservedStatus: live.status, previousDeletedAt: live.deletedAt.toISOString() },
          },
        });
        return next;
      }
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "RESTORE");
      if (project.status !== "ARCHIVED") throw AppError.conflict("This project is not archived");
      const event = await tx.projectActivity.findFirst({ where: { projectId: row.id, type: "PROJECT_ARCHIVED" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      const metadata = event?.metadata as { previousStatus?: string } | undefined;
      const legacyCloseout = await tx.researchEvidenceEvent.findFirst({ where: {
        projectId: row.id, eventType: "RESEARCH_COMPLETION_RECORDED", metadata: { path: ["projectStatusAfter"], equals: "ARCHIVED" },
      }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      const recentLegacyCloseout = legacyCloseout && (!event || legacyCloseout.createdAt > event.createdAt);
      const previousStatus = recentLegacyCloseout
        ? ((legacyCloseout.metadata as { outcome?: string })?.outcome === "PAUSED" ? "ON_HOLD" : "COMPLETED")
        : metadata?.previousStatus;
      const status = previousStatus && ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED"].includes(previousStatus) ? previousStatus : "PLANNING";
      const next = await tx.project.update({ where: { id: row.id }, data: { status, archivedAt: null, version: { increment: 1 } } });
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "PROJECT_RESTORED", metadata: { restoredFromArchive: true } } });
      return next;
    });
    return hydrate(updated, actor.id);
  }

  async deleteProject(projectId: string, userId: string): Promise<ProjectSoftDeleteResponse> {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const db = getPrisma();
    const [activeMembers, activeMentors] = await Promise.all([
      db.projectMember.findMany({
        where: { projectId: row.id, status: ACTIVE },
        select: { userId: true },
      }),
      db.mentorRelationship?.findMany
        ? db.mentorRelationship.findMany({
            where: { projectId: row.id, status: "ACTIVE" },
            select: { mentorUserId: true },
          })
        : Promise.resolve([]),
    ]);
    const notifiedCollaborators = [...new Set([
      ...activeMembers.map(member => member.userId),
      ...activeMentors.map(mentor => mentor.mentorUserId),
    ])].filter(id => id !== actor.id);
    const response = await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "DELETE");
      const now = new Date();
      const purgeAt = computeTrashPurgeDate(now);
      await tx.project.update({
        where: { id: row.id },
        data: { deletedAt: now, deletedById: actor.id, purgeAt, mentorshipDiscovery: "CLOSED", version: { increment: 1 } },
      });
      await tx.projectInvitation.updateMany({ where: { projectId: row.id, status: "PENDING" }, data: { status: "CANCELLED", respondedAt: now } });
      await tx.projectActivity.create({
        data: {
          projectId: row.id,
          actorId: actor.id,
          type: "PROJECT_SOFT_DELETED",
          metadata: { purgeAt: purgeAt.toISOString(), retentionDays: PROJECT_TRASH_RETENTION_DAYS },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          actionName: "PROJECT_SOFT_DELETED",
          targetTableName: "projects",
          targetRecordId: row.id,
          details: { purgeAt: purgeAt.toISOString(), retentionDays: PROJECT_TRASH_RETENTION_DAYS, previousStatus: project.status },
        },
      });
      if (tx.notification && notifiedCollaborators.length > 0) {
        for (const recipientId of notifiedCollaborators) {
          await notificationService.create(
            {
              userId: recipientId,
              ...notificationText("projects.moved_to_trash", { project: project.title, days: PROJECT_TRASH_RETENTION_DAYS }),
              type: "PROJECT_MOVED_TO_TRASH",
              targetKind: "project",
              targetId: row.id,
              eventKey: `PROJECT_MOVED_TO_TRASH:${row.id}:${recipientId}:${now.getTime()}`,
            },
            tx,
          );
        }
      }
      return {
        deleted: true,
        softDeleted: true,
        deletedAt: now.toISOString(),
        purgeAt: purgeAt.toISOString(),
        retentionDays: PROJECT_TRASH_RETENTION_DAYS,
      };
    });
    const revokedUsers = new Set([...activeMembers.map(member => member.userId), ...activeMentors.map(mentor => mentor.mentorUserId), actor.id]);
    for (const memberId of revokedUsers) {
      manuscriptEvents.emit("member-revoked", { projectId: row.id, userId: memberId });
    }
    return response;
  }

  async permanentDeleteProject(projectId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId, true), resolveUser(userId)]);
    await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const live = await tx.project.findUnique({ where: { id: row.id } });
      if (!live) throw AppError.notFound("Project not found");
      if (!live.deletedAt) {
        throw AppError.conflict(`Move this project to Trash first. Deleted projects are retained for ${PROJECT_TRASH_RETENTION_DAYS} days before permanent removal`);
      }
      await assertActiveProjectAccount(tx, actor.id, false);
      const now = new Date();
      assertTrashedProjectActionAllowed(
        live.ownerId === actor.id ? "OWNER" : undefined,
        { deletedAt: live.deletedAt, purgeAt: live.purgeAt },
        "PERMANENT_DELETE",
        now,
      );
      const hold = await getProjectPurgeHoldStatus(tx, row.id);
      if (hold.blocked) {
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            actionName: "PROJECT_PURGE_BLOCKED_BY_HOLD",
            targetTableName: "projects",
            targetRecordId: row.id,
            details: {
              trigger: "OWNER_MANUAL_AFTER_RETENTION",
              reasons: hold.reasons,
              openCaseCount: hold.openCaseCount,
              activeHoldCount: hold.activeHoldCount,
              pendingAppealCount: hold.pendingAppealCount,
              disputedAttributionCount: hold.disputedAttributionCount,
              mentorshipRelationshipCount: hold.mentorshipRelationshipCount,
              submittedReviewCount: hold.submittedReviewCount,
              recordedContributionCount: hold.recordedContributionCount,
              finalizedAllocationCount: hold.finalizedAllocationCount,
            },
          },
        });
        throw AppError.conflict(
          `Project cannot be permanently deleted while protected by academic record or evidence preservation hold (${hold.reasons.join(", ")}). Restore and archive the project instead to preserve contributions.`,
        );
      }
      await purgeProjectRecord(tx, row.id, actor.id, {
        trigger: "OWNER_MANUAL_AFTER_RETENTION",
        deletedAt: live.deletedAt.toISOString(),
        purgeAt: (live.purgeAt ?? computeTrashPurgeDate(live.deletedAt)).toISOString(),
      });
    });
    return { deleted: true, permanentlyDeleted: true };
  }

  async purgeExpiredTrashedProjects(limit = 20) {
    const db = getPrisma();
    const now = new Date();
    const expired = await db.project.findMany({
      where: { deletedAt: { not: null }, purgeAt: { lte: now } },
      select: { id: true, ownerId: true },
      orderBy: [{ purgeAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    let purged = 0;
    for (const item of expired) {
      const done = await db.$transaction(async tx => {
        await lockProjectAccounts(tx, [item.ownerId], item.id);
        const live = await tx.project.findUnique({ where: { id: item.id } });
        if (!live?.deletedAt || !live.purgeAt || live.purgeAt.getTime() > Date.now()) return false;
        const hold = await getProjectPurgeHoldStatus(tx, live.id);
        if (hold.blocked) {
          await tx.auditLog.create({
            data: {
              userId: null,
              actionName: "PROJECT_AUTO_PURGE_SKIPPED_BY_HOLD",
              targetTableName: "projects",
              targetRecordId: live.id,
              details: {
                trigger: "RETENTION_WORKER_AUTO_PURGE",
                reasons: hold.reasons,
                openCaseCount: hold.openCaseCount,
                activeHoldCount: hold.activeHoldCount,
                pendingAppealCount: hold.pendingAppealCount,
                disputedAttributionCount: hold.disputedAttributionCount,
              },
            },
          });
          return false;
        }
        await purgeProjectRecord(tx, live.id, live.ownerId, {
          trigger: "RETENTION_WORKER_AUTO_PURGE",
          deletedAt: live.deletedAt.toISOString(),
          purgeAt: live.purgeAt.toISOString(),
        });
        return true;
      });
      if (done) purged += 1;
    }
    return purged;
  }

  async addPaperToProject(projectId: string, paperId: string, userId: string, proposalReason = "") {
    const [rights, paper] = await Promise.all([access(projectId, userId), resolvePaper(paperId)]);
    assertMutable(rights);
    try {
      await getPrisma().$transaction(async (tx) => {
        await lockProjectAccounts(tx, [rights.actor.id], rights.row.id);
        const liveAccess = await authorizeProjectTransaction(tx, rights.row.id, rights.actor.id, "CONTRIBUTE");
        if (paper.doi && await projectPaperWithDoi(tx, rights.row.id, paper.doi)) throw AppError.conflict("Bài báo có DOI này đã được thêm vào dự án");
        await tx.projectPaper.create({ data: { projectId: rights.row.id, paperId: paper.id, addedById: rights.actor.id, proposalReason } });
        await initializePaperScreening({ tx, project: liveAccess.project, actorId: rights.actor.id, role: liveAccess.project.ownerId === rights.actor.id ? "OWNER" : "MEMBER" }, paper.id);
        await tx.projectActivity.create({ data: { projectId: rights.row.id, actorId: rights.actor.id, type: "PAPER_ADDED", entityKind: "PAPER", entityId: publicDatabaseId(paper), metadata: { title: paper.title, proposalReason } } });
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw AppError.conflict("Paper already exists in this project");
      throw error;
    }
    return hydrate(rights.row, rights.actor.id);
  }

  async updateProjectPaper(projectId: string, paperId: string, data: UpdateProjectPaperRequest, userId: string) {
    const [rights, paper] = await Promise.all([access(projectId, userId), resolvePaper(paperId, true)]);
    assertMutable(rights);
    const link = await getPrisma().projectPaper.findUnique({ where: { projectId_paperId: { projectId: rights.row.id, paperId: paper.id } } });
    if (!link) throw AppError.notFound("Project paper not found");
    return getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [rights.actor.id], rights.row.id);
      await authorizeProjectTransaction(tx, rights.row.id, rights.actor.id, "CONTRIBUTE");
      const live = await tx.projectPaper.findUnique({ where: { id: link.id } });
      if (!live) throw AppError.notFound("Project paper not found");
      const editsDecision = [data.screeningStatus, data.inclusionReason, data.exclusionReason, data.exclusionNote].some(value => value !== undefined);
      if (editsDecision && rights.row.ownerId !== rights.actor.id) throw AppError.forbidden("Thành viên cần gửi phiếu trong Sàng lọc độc lập");
      if (editsDecision) throw AppError.conflict("Kết quả cần được chốt trong Đánh giá bài báo sau khi reviewer gửi phiếu; lịch sử cũ vẫn được giữ");
      if (live.updatedAt.toISOString() !== (data.expectedUpdatedAt ?? link.updatedAt.toISOString())) throw AppError.conflict("This paper changed. Reload before saving your decision or notes");
      const next = await tx.projectPaper.update({ where: { id: link.id }, data: {
        updatedAt: new Date(Math.max(Date.now(), live.updatedAt.getTime() + 1)),
        ...(data.readingStatus !== undefined ? { readingStatus: data.readingStatus } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      } });
      if (data.readingStatus && data.readingStatus !== link.readingStatus) await tx.projectActivity.create({ data: { projectId: rights.row.id, actorId: rights.actor.id, type: "PAPER_READING_STATUS_CHANGED", entityKind: "PAPER", entityId: publicDatabaseId(paper), metadata: { title: paper.title, from: link.readingStatus, to: data.readingStatus } } });
      return next;
    });
  }

  async removePaperFromProject(projectId: string, paperId: string, userId: string) {
    const [rights, paper] = await Promise.all([access(projectId, userId), resolvePaper(paperId, true)]);
    assertMutable(rights);
    const removed = await getPrisma().$transaction(async (tx) => {
      await lockProjectAccounts(tx, [rights.actor.id], rights.row.id);
      await authorizeProjectTransaction(tx, rights.row.id, rights.actor.id, "CONTRIBUTE");
      if (await tx.screeningRound.count({ where: { projectId: rights.row.id, paperId: paper.id } }) || await tx.screeningLegacyRecord.count({ where: { projectId: rights.row.id, paperId: paper.id } })) throw AppError.conflict("Bài báo có lịch sử sàng lọc cần được lưu. Hãy loại bài bằng quy trình sàng lọc");
      const referenced = await tx.gapEvidenceRecord.findFirst({ where: { paperId: paper.id, gapId: { in: (await tx.researchGap.findMany({ where: { projectId: rights.row.id }, select: { id: true } })).map(gap => gap.id) } }, select: { id: true } });
      if (referenced) throw AppError.conflict("This paper supports recorded gap evidence. Keep the source in the project to preserve its provenance");
      if (await tx.projectEvidenceItem.count({ where: { projectId: rights.row.id, paperId: paper.id } }) || await tx.projectPaperFile.count({ where: { projectId: rights.row.id, paperId: paper.id } }) || await tx.projectScreeningDecision.count({ where: { projectId: rights.row.id, paperId: paper.id } })) throw AppError.conflict("This source has evidence, private files or screening history. Keep it in the project and use screening to exclude it");
      const result = await tx.projectPaper.deleteMany({ where: { projectId: rights.row.id, paperId: paper.id } });
      if (result.count) await tx.projectActivity.create({ data: { projectId: rights.row.id, actorId: rights.actor.id, type: "PAPER_REMOVED", entityKind: "PAPER", entityId: publicDatabaseId(paper), metadata: { title: paper.title } } });
      return result;
    });
    if (!removed.count) throw AppError.notFound("Project paper not found");
    return hydrate(rights.row, rights.actor.id);
  }

  async inviteMember(projectId: string, input: InviteProjectMemberRequest, userId: string) {
    if (Boolean(input.userId) === Boolean(input.email)) throw AppError.badRequest("Select one user or enter one email address");
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const emailInput = input.email?.trim().toLowerCase();
    const db = getPrisma();
    const linked = emailInput ? await db.userEmail.findUnique({ where: { normalizedEmail: emailInput } }) : null;
    if (input.userId === actor.id || linked?.userId === actor.id || (emailInput && emailInput === actor.email.toLowerCase())) {
      throw AppError.conflict("You cannot invite yourself to a project");
    }
    const invited = input.userId ? await resolveUser(input.userId)
      : linked?.verifiedAt ? await db.user.findUnique({ where: { id: linked.userId } })
      : emailInput ? await db.user.findFirst({ where: { email: { equals: emailInput, mode: "insensitive" }, emailVerifiedAt: { not: null } } }) : null;
    if (!emailInput && !invited?.email) throw AppError.badRequest("A valid invitation email is required");
    const result = await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id, ...(invited ? [invited.id] : [])], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      if (project.status === "COMPLETED") throw AppError.conflict("Completed projects cannot invite new members. Reopen the project first.");
      const recipient = invited ? await tx.user.findUnique({ where: { id: invited.id } }) : null;
      if (invited && (!recipient?.isActive || recipient.accountStatus !== "ACTIVE")) throw AppError.conflict("The selected account is unavailable");
      // Deliver to the current mailbox, but bind the invitation/in-app notification only
      // after ownership is proven. Acceptance still requires verifiedEmailsForUser().
      const email = emailInput ?? recipient!.email.trim().toLowerCase();
      const recipientId = recipient && (await verifiedEmailsForUser(recipient.id, tx)).includes(email) ? recipient.id : undefined;
      if (invited?.id === actor.id || email === actor.email.toLowerCase()) throw AppError.conflict("You cannot invite yourself to a project");
      if (invited?.id === project.ownerId) throw AppError.conflict("This account already owns the project");
      if (invited && await tx.projectMember.findFirst({ where: { projectId: row.id, userId: invited.id, status: ACTIVE } })) throw AppError.conflict("This user is already a project member");
      if (invited && await tx.mentorRelationship.findFirst({ where: { projectId: row.id, mentorUserId: invited.id, status: "ACTIVE" } })) throw AppError.conflict("An active mentor cannot simultaneously be invited as a project member");
      const now = new Date();
      await tx.projectInvitation.updateMany({ where: { projectId: row.id, status: "PENDING", expiresAt: { lte: now } }, data: { status: "EXPIRED", respondedAt: now } });
      const pending = await tx.projectInvitation.findFirst({ where: { projectId: row.id, status: "PENDING", OR: [{ email: { equals: email, mode: "insensitive" } }, ...(invited ? [{ invitedUserId: invited.id }] : [])] } });
      if (pending) throw new AppError(409, "PROJECT_INVITATION_ALREADY_PENDING", "A pending invitation already exists for this person. Use Resend instead", { invitationId: pending.id });
      const token = createOpaqueToken();
      const invite = await tx.projectInvitation.create({ data: {
        projectId: row.id, invitedUserId: recipientId, email, message: input.message,
        invitedById: actor.id, tokenHash: hashOpaqueToken(token),
        expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86400000), lastSentAt: now,
      } });
      const notification = await queueProjectInvitation(tx, invite, token, recipient ? { userId: recipient.id, emailVerified: Boolean(recipientId) } : undefined);
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "MEMBER_INVITED", entityKind: "INVITATION", entityId: invite.id, metadata: { email } } });
      return { invitation: { id: invite.id, status: invite.status, expiresAt: invite.expiresAt.toISOString() }, notificationId: notification.id };
    });
    void dispatchProjectInvitation(result.notificationId);
    return result.invitation;
  }

  async resendInvitation(projectId: string, invitationId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const db = getPrisma();
    const original = await db.projectInvitation.findUnique({ where: { id: invitationId } });
    if (!original || original.projectId !== row.id) throw AppError.notFound("Invitation not found");
    const linked = original.invitedUserId ? null : await db.userEmail.findUnique({ where: { normalizedEmail: original.email.trim().toLowerCase() } });
    const candidate = original.invitedUserId || linked?.userId
      ? await db.user.findUnique({ where: { id: original.invitedUserId ?? linked!.userId } })
      : await db.user.findFirst({ where: { email: { equals: original.email, mode: "insensitive" } } });
    const result = await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id, ...(candidate ? [candidate.id] : [])], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      if (project.status === "COMPLETED") throw AppError.conflict("Completed projects cannot invite new members. Reopen the project first.");
      const invite = await tx.projectInvitation.findUnique({ where: { id: invitationId } });
      if (!invite || invite.projectId !== row.id) throw AppError.notFound("Invitation not found");
      if (invite.email !== original.email || invite.invitedUserId !== original.invitedUserId) throw AppError.conflict("This invitation changed. Reload before resending");
      if (!["PENDING", "EXPIRED"].includes(invite.status)) throw AppError.conflict("This invitation cannot be resent");
      const recipient = candidate ? await tx.user.findUnique({ where: { id: candidate.id } }) : null;
      if (candidate && (!recipient?.isActive || recipient.accountStatus !== "ACTIVE")) throw AppError.conflict("The selected account is unavailable");
      const mailboxVerified = Boolean(recipient && (await verifiedEmailsForUser(recipient.id, tx)).includes(invite.email.trim().toLowerCase()));
      const recipientId = invite.invitedUserId ?? (mailboxVerified ? recipient!.id : null);
      const now = new Date(), availableAt = new Date(invite.lastSentAt.getTime() + RESEND_COOLDOWN_MS);
      if (now < availableAt) throw AppError.tooMany("Wait before resending this invitation", { retryAt: availableAt.toISOString() });
      if (recipientId && await tx.projectMember.findFirst({ where: { projectId: row.id, userId: recipientId, status: ACTIVE } })) throw AppError.conflict("This person is already a member");
      const otherPending = await tx.projectInvitation.findFirst({ where: { projectId: row.id, id: { not: invite.id }, status: "PENDING", OR: [{ email: { equals: invite.email, mode: "insensitive" } }, ...(recipientId ? [{ invitedUserId: recipientId }] : [])] } });
      if (otherPending) throw AppError.conflict("A newer invitation already exists for this person");
      const token = createOpaqueToken();
      const updated = await tx.projectInvitation.update({ where: { id: invite.id }, data: { status: "PENDING", invitedUserId: recipientId, tokenHash: hashOpaqueToken(token), lastSentAt: now, expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86400000), respondedAt: null, invitedById: actor.id } });
      const notification = await queueProjectInvitation(tx, updated, token, recipient ? { userId: recipient.id, emailVerified: mailboxVerified } : undefined);
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "INVITATION_RESENT", entityKind: "INVITATION", entityId: invite.id, metadata: {} } });
      return { invitation: { id: updated.id, expiresAt: updated.expiresAt.toISOString(), resendAvailableAt: new Date(now.getTime() + RESEND_COOLDOWN_MS).toISOString() }, notificationId: notification.id };
    });
    void dispatchProjectInvitation(result.notificationId);
    return result.invitation;
  }

  async team(projectId: string, userId: string, input: { page?: number; invitationPage?: number; pageSize?: number } = {}) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const page = Math.max(1, input.page ?? 1), invitationPage = Math.max(1, input.invitationPage ?? 1), pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20));
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const rights = await authorizeProjectTransaction(tx, row.id, actor.id);
      const owner = rights.role === "OWNER", now = new Date();
      const memberWhere = { projectId: row.id, status: ACTIVE };
      const inviteWhere = { projectId: row.id, status: "PENDING", expiresAt: { gt: now } };
      const [members, memberCount, invites, invitationCount] = await Promise.all([
        tx.projectMember.findMany({ where: memberWhere, orderBy: [{ role: "desc" }, { joinedAt: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
        tx.projectMember.count({ where: memberWhere }),
        owner ? tx.projectInvitation.findMany({ where: inviteWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (invitationPage - 1) * pageSize, take: pageSize }) : [],
        owner ? tx.projectInvitation.count({ where: inviteWhere }) : 0,
      ]);
      const users = await tx.user.findMany({ where: { id: { in: [...new Set([...members.map(m => m.userId), ...invites.flatMap(i => i.invitedUserId ? [i.invitedUserId] : [])])] } }, select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true } });
      const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: actor.id, db: tx });
      const people = new Map(users.map(u => [u.id, { ...u, avatarUrl: avatarById.get(u.id) ?? null }]));
      return {
        members: members.map(m => ({ targetKind: "User" as const, targetId: people.has(m.userId) ? userSummary(people.get(m.userId)!, owner || m.userId === actor.id) : m.userId, role: m.userId === rights.project.ownerId ? "OWNER" as const : "MEMBER" as const, status: "ACTIVE" as const, joinedAt: m.joinedAt.toISOString() })),
        invitations: invites.map(i => ({ id: i.id, projectId: publicDatabaseId(row), email: i.email, invitedUser: i.invitedUserId && people.has(i.invitedUserId) ? userSummary(people.get(i.invitedUserId)!, true) : undefined, status: "PENDING" as const, message: i.message ?? undefined, expiresAt: i.expiresAt.toISOString(), createdAt: i.createdAt.toISOString(), lastSentAt: i.lastSentAt.toISOString(), resendAvailableAt: new Date(i.lastSentAt.getTime() + RESEND_COOLDOWN_MS).toISOString() })),
        memberMeta: { page, pageSize, total: memberCount, totalPages: Math.ceil(memberCount / pageSize) },
        invitationMeta: { page: invitationPage, pageSize, total: invitationCount, totalPages: Math.ceil(invitationCount / pageSize) },
      };
    });
  }

  async listMyInvitations(userIdInput: string) {
    return (await this.getMyInvitationPage(userIdInput)).items;
  }

  async getMyInvitationPage(userIdInput: string, input: { page?: number; pageSize?: number } = {}) {
    const actor = await resolveUser(userIdInput);
    await assertResearchWorkflowAccess(actor.id);
    const verifiedEmails = await verifiedEmailsForUser(actor.id), now = new Date();
    const page = Math.max(1, input.page ?? 1), pageSize = Math.min(100, Math.max(1, input.pageSize ?? 100));
    const invitations = await getPrisma().projectInvitation.findMany({ where: { status: "PENDING", expiresAt: { gt: now }, email: { in: verifiedEmails }, OR: [{ invitedUserId: null }, { invitedUserId: actor.id }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize + 1 });
    const hasNext = invitations.length > pageSize;
    if (hasNext) invitations.pop();
    const [projects, inviters] = await Promise.all([
      getPrisma().project.findMany({ where: { id: { in: invitations.map(i => i.projectId) }, status: { notIn: ["ARCHIVED", "COMPLETED"] }, deletedAt: null }, select: { id: true, legacyMongoId: true, title: true } }),
      getPrisma().user.findMany({ where: { id: { in: invitations.map(i => i.invitedById) } }, select: { id: true, fullName: true } }),
    ]);
    const byId = new Map(projects.map(p => [p.id, p])), inviterMap = new Map(inviters.map(u => [u.id, u]));
    const items = invitations.flatMap(i => { const p = byId.get(i.projectId); return p ? [{ id: i.id, projectId: publicDatabaseId(p), projectTitle: p.title, invitedEmail: i.email, inviterName: inviterMap.get(i.invitedById)?.fullName || undefined, role: "MEMBER" as const, status: "PENDING" as const, message: i.message ?? undefined, expiresAt: i.expiresAt.toISOString(), createdAt: i.createdAt.toISOString() }] : []; });
    return { items, meta: { page, pageSize, hasNext } };
  }

  async getMyInvitationStatusForProject(projectIdInput: string, userIdInput: string): Promise<ProjectInvitationContext> {
    const actor = await resolveUser(userIdInput);
    await assertResearchWorkflowAccess(actor.id);
    const parsed = parseDatabaseId(projectIdInput);
    if (!parsed) {
      return { projectId: projectIdInput, status: "NOT_FOUND", isActiveMember: false };
    }
    const db = getPrisma();
    const project = await db.project.findFirst({
      where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
      select: { id: true, legacyMongoId: true, title: true, ownerId: true, deletedAt: true, status: true },
    });
    if (!project) {
      return { projectId: projectIdInput, status: "NOT_FOUND", isActiveMember: false };
    }
    const publicId = publicDatabaseId(project);
    const verifiedEmails = await verifiedEmailsForUser(actor.id);
    const [member, candidateInvites] = await Promise.all([
      db.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: actor.id } } }),
      db.projectInvitation.findMany({
        where: {
          projectId: project.id,
          OR: [
            { invitedUserId: actor.id },
            ...(verifiedEmails.length ? [{ email: { in: verifiedEmails } }] : []),
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 10,
      }),
    ]);
    const latestInvite = candidateInvites.find(invite =>
      invitationBelongsToUser(invite, { id: actor.id, verifiedEmails }),
    );
    const isOwner = project.ownerId === actor.id;
    // Never disclose project title or existence to users who were never invited and are not members.
    if (!isOwner && !member && !latestInvite) {
      return { projectId: publicId, status: "NOT_FOUND", isActiveMember: false };
    }
    const inviter = latestInvite
      ? await db.user.findUnique({ where: { id: latestInvite.invitedById }, select: { fullName: true } })
      : null;
    const inviterName = inviter?.fullName || undefined;
    if (project.deletedAt) {
      return {
        projectId: publicId,
        projectTitle: project.title,
        status: "PROJECT_DELETED",
        isActiveMember: false,
        inviterName,
      };
    }
    const isActiveMember = isOwner || member?.status === ACTIVE;
    if (isActiveMember) {
      return {
        projectId: publicId,
        projectTitle: project.title,
        status: "ACCEPTED",
        isActiveMember: true,
        respondedAt: latestInvite?.respondedAt?.toISOString() ?? member?.joinedAt?.toISOString(),
        inviterName,
      };
    }
    const now = new Date();
    if (latestInvite) {
      if (latestInvite.status === "PENDING") {
        if (latestInvite.expiresAt <= now) {
          return {
            projectId: publicId,
            projectTitle: project.title,
            status: "EXPIRED",
            isActiveMember: false,
            expiresAt: latestInvite.expiresAt.toISOString(),
            inviterName,
          };
        }
        return {
          projectId: publicId,
          projectTitle: project.title,
          status: "PENDING",
          isActiveMember: false,
          expiresAt: latestInvite.expiresAt.toISOString(),
          inviterName,
        };
      }
      if (latestInvite.status === "ACCEPTED") {
        return {
          projectId: publicId,
          projectTitle: project.title,
          status: "MEMBER_REMOVED",
          isActiveMember: false,
          respondedAt: latestInvite.respondedAt?.toISOString(),
          inviterName,
        };
      }
      if (latestInvite.status === "DECLINED") {
        return {
          projectId: publicId,
          projectTitle: project.title,
          status: "DECLINED",
          isActiveMember: false,
          respondedAt: latestInvite.respondedAt?.toISOString(),
          inviterName,
        };
      }
      if (latestInvite.status === "CANCELLED") {
        return {
          projectId: publicId,
          projectTitle: project.title,
          status: "CANCELLED",
          isActiveMember: false,
          respondedAt: latestInvite.respondedAt?.toISOString(),
          inviterName,
        };
      }
      return {
        projectId: publicId,
        projectTitle: project.title,
        status: "EXPIRED",
        isActiveMember: false,
        expiresAt: latestInvite.expiresAt.toISOString(),
        inviterName,
      };
    }
    if (member) {
      return {
        projectId: publicId,
        projectTitle: project.title,
        status: "MEMBER_REMOVED",
        isActiveMember: false,
      };
    }
    return { projectId: publicId, status: "NOT_FOUND", isActiveMember: false };
  }

  async getInvitationByToken(token: string, viewerId?: string) {
    return invitationPreview(await invitationByToken(token), viewerId);
  }

  async respondToInvitationByToken(token: string, userId: string, decision: "ACCEPTED" | "DECLINED") {
    const invite = await invitationByToken(token);
    return this.respondToInvitation(invite.projectId, invite.id, userId, decision, hashOpaqueToken(token));
  }

  async respondToInvitation(projectId: string, invitationId: string, userId: string, decision: "ACCEPTED" | "DECLINED", expectedTokenHash?: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const result = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      await assertActiveProjectAccount(tx, actor.id);
      const project = await tx.project.findUniqueOrThrow({ where: { id: row.id } });
      if (project.deletedAt) throw AppError.notFound("Project not found");
      const invite = await tx.projectInvitation.findUnique({ where: { id: invitationId } });
      if (!invite || invite.projectId !== row.id || expectedTokenHash && invite.tokenHash !== expectedTokenHash) throw AppError.notFound("Invitation not found");
      if (!invitationBelongsToUser(invite, { id: actor.id, verifiedEmails: await verifiedEmailsForUser(actor.id, tx) })) throw AppError.forbidden("This invitation belongs to another verified account");
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: row.id, userId: actor.id } } });
      const alreadyMember = member?.status === ACTIVE;
      if (invite.status === decision && (decision === "DECLINED" || alreadyMember)) return { status: decision, alreadyMember, projectId: publicDatabaseId(project) };
      if (invite.status !== "PENDING") throw AppError.conflict("This invitation is no longer pending");
      const now = new Date();
      if (invite.expiresAt <= now) {
        await tx.projectInvitation.update({ where: { id: invite.id }, data: { status: "EXPIRED", respondedAt: now } });
        return { expired: true as const };
      }
      if (["ARCHIVED", "COMPLETED"].includes(project.status) && decision === "ACCEPTED") {
        throw AppError.conflict(project.status === "COMPLETED" ? "Completed projects cannot accept new members" : "Archived projects cannot accept new members");
      }
      if (decision === "ACCEPTED" && !alreadyMember) {
        const activeMentor = await tx.mentorRelationship.findFirst({ where: { projectId: row.id, mentorUserId: actor.id, status: "ACTIVE" } });
        if (activeMentor) throw AppError.conflict("Active mentors cannot simultaneously join as project members");
      }
      await tx.projectInvitation.update({ where: { id: invite.id }, data: { status: decision, respondedAt: now, invitedUserId: actor.id } });
      if (decision === "ACCEPTED" && !alreadyMember) await tx.projectMember.upsert({
        where: { projectId_userId: { projectId: row.id, userId: actor.id } },
        create: { projectId: row.id, userId: actor.id, role: project.ownerId === actor.id ? "OWNER" : "MEMBER" },
        update: { status: ACTIVE, role: project.ownerId === actor.id ? "OWNER" : "MEMBER", joinedAt: now, mentorshipProfileShared: false, mentorshipRoleNote: null, mentorshipConsentUpdatedAt: null },
      });
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: decision === "ACCEPTED" ? "MEMBER_JOINED" : "INVITATION_DECLINED", entityKind: "INVITATION", entityId: invite.id, metadata: {} } });
      if (decision === "ACCEPTED" && !alreadyMember) {
        await researchLedgerService.record({ tx, projectId: row.id, actorId: actor.id, eventType: "MEMBER_JOINED", resourceKind: "PROJECT_MEMBER", resourceId: actor.id, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { invitationId: invite.id } });
        await autoUpgradeSoloScreeningOnMemberJoin(tx, row.id, actor.id);
      }
      return { status: decision, alreadyMember, projectId: publicDatabaseId(project) };
    });
    if ("expired" in result) throw AppError.conflict("This invitation has expired");
    return result;
  }

  async cancelInvitation(projectId: string, invitationId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      const changed = await tx.projectInvitation.updateMany({ where: { id: invitationId, projectId: row.id, status: "PENDING" }, data: { status: "CANCELLED", respondedAt: new Date() } });
      if (!changed.count) throw AppError.notFound("Pending invitation not found");
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "INVITATION_CANCELLED", entityKind: "INVITATION", entityId: invitationId, metadata: {} } });
    });
  }

  /** Compatibility route: consent is required before anyone becomes a member. */
  async addMemberToProject(projectId: string, memberData: Pick<AddProjectMemberRequest, "targetId">, userId: string) {
    const target = memberData.targetId.trim();
    return this.inviteMember(projectId, target.includes("@") ? { email: target } : { userId: target }, userId);
  }

  async memberOffboardingImpact(projectId: string, targetId: string, userId: string) {
    const [row, actor, target] = await Promise.all([resolveProject(projectId), resolveUser(userId), resolveUser(targetId)]);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      if (project.ownerId === target.id) throw AppError.conflict("Transfer ownership before removing the owner");
      const active = await tx.projectMember.findFirst({ where: { projectId: row.id, userId: target.id, status: ACTIVE } });
      if (!active) throw AppError.notFound("Active project member not found");
      return computeMemberOffboardingImpact(tx, row.id, target.id);
    });
  }

  async leaveImpact(projectId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      await authorizeProjectTransaction(tx, row.id, actor.id, "LEAVE");
      return computeMemberOffboardingImpact(tx, row.id, actor.id);
    });
  }

  async memberHistory(projectId: string, userId: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const rights = await authorizeProjectTransaction(tx, row.id, actor.id);
      const owner = rights.role === "OWNER";
      const formerMembers = await tx.projectMember.findMany({
        where: { projectId: row.id, status: { in: ["REMOVED", "LEFT"] } },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      });
      if (!formerMembers.length) return { items: [] };
      const userIds = formerMembers.map(m => m.userId);
      const [users, periods] = await Promise.all([
        tx.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, legacyMongoId: true, fullName: true, email: true, avatarUrl: true },
        }),
        tx.projectMembershipPeriod.findMany({
          where: { projectId: row.id, userId: { in: userIds } },
          orderBy: [{ joinedAt: "asc" }],
        }),
      ]);
      const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: actor.id, db: tx });
      const people = new Map(users.map(u => [u.id, { ...u, avatarUrl: avatarById.get(u.id) ?? null }]));
      return {
        items: formerMembers.map(m => {
          const person = people.get(m.userId);
          const userPeriods = periods
            .filter(p => p.userId === m.userId)
            .map(p => ({ joinedAt: p.joinedAt.toISOString(), leftAt: p.leftAt?.toISOString() ?? null }));
          const lastLeftAt = userPeriods.map(p => p.leftAt).filter(Boolean).pop() ?? m.updatedAt.toISOString();
          return {
            userId: person ? publicDatabaseId(person) : m.userId,
            fullName: person?.fullName ?? "Former member",
            email: owner || m.userId === actor.id ? person?.email ?? "" : undefined,
            avatarUrl: person?.avatarUrl ?? null,
            status: m.status as "REMOVED" | "LEFT",
            joinedAt: m.joinedAt.toISOString(),
            endedAt: lastLeftAt,
            periods: userPeriods,
          };
        }),
      };
    });
  }

  async removeMemberFromProject(projectId: string, targetId: string, userId: string, reason?: string) {
    const [row, actor, target] = await Promise.all([resolveProject(projectId), resolveUser(userId), resolveUser(targetId)]);
    const outcome = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id, target.id], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      if (project.ownerId === target.id) throw AppError.conflict("Transfer ownership before removing the owner");
      const existing = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: row.id, userId: target.id } } });
      if (!existing) throw AppError.notFound("Active project member not found");
      if (existing.status === "REMOVED") {
        return { project, alreadyEnded: true, unassignedTaskCount: 0, revokedScreeningCount: 0 };
      }
      if (existing.status !== ACTIVE) throw AppError.notFound("Active project member not found");
      const summary = await finalizeMemberDepartureTx({
        tx,
        project,
        target,
        actorId: actor.id,
        actorRole: "OWNER",
        exitStatus: "REMOVED",
        reason,
      });
      return { project, alreadyEnded: false, ...summary };
    });
    if (!outcome.alreadyEnded) {
      publishMemberRevoked({ projectId: row.id, userId: target.id });
    }
    const hydrated = await hydrate(outcome.project, actor.id);
    return {
      ...hydrated,
      offboardingSummary: {
        alreadyEnded: outcome.alreadyEnded,
        unassignedTaskCount: outcome.unassignedTaskCount,
        revokedScreeningCount: outcome.revokedScreeningCount,
      },
    };
  }

  async leaveProject(projectId: string, userId: string, reason?: string) {
    const [row, actor] = await Promise.all([resolveProject(projectId), resolveUser(userId)]);
    const outcome = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id], row.id);
      const existing = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: row.id, userId: actor.id } } });
      if (existing?.status === "LEFT") {
        return { alreadyEnded: true, unassignedTaskCount: 0, revokedScreeningCount: 0 };
      }
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "LEAVE");
      const summary = await finalizeMemberDepartureTx({
        tx,
        project,
        target: actor,
        actorId: actor.id,
        actorRole: "MEMBER",
        exitStatus: "LEFT",
        reason,
      });
      return { alreadyEnded: false, ...summary };
    });
    if (!outcome.alreadyEnded) {
      publishMemberRevoked({ projectId: row.id, userId: actor.id });
    }
    return {
      left: true,
      offboardingSummary: outcome,
    };
  }

  async transferOwnership(projectId: string, targetUserId: string, userId: string) {
    const [row, actor, target] = await Promise.all([resolveProject(projectId), resolveUser(userId), resolveUser(targetUserId)]);
    const updated = await getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actor.id, target.id], row.id);
      const { project } = await authorizeProjectTransaction(tx, row.id, actor.id, "MANAGE_MEMBERS");
      await assertActiveProjectAccount(tx, target.id);
      if (actor.id === target.id) throw AppError.conflict("This account already owns the project");
      const targetMember = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: row.id, userId: target.id } } });
      if (targetMember?.status !== ACTIVE) throw AppError.conflict("Ownership can only be transferred to an active member");
      // Demote before promotion to respect the unique active-owner constraint.
      await tx.projectMember.update({ where: { projectId_userId: { projectId: row.id, userId: actor.id } }, data: { role: "MEMBER" } });
      await tx.projectMember.update({ where: { id: targetMember.id }, data: { role: "OWNER" } });
      const next = await tx.project.update({ where: { id: row.id }, data: { ownerId: target.id, version: { increment: 1 } } });
      await tx.projectActivity.create({ data: { projectId: row.id, actorId: actor.id, type: "OWNERSHIP_TRANSFERRED", entityKind: "USER", entityId: publicDatabaseId(target), metadata: {} } });
      await researchLedgerService.record({ tx, projectId: row.id, actorId: actor.id, eventType: "OWNERSHIP_TRANSFERRED", resourceKind: "PROJECT", resourceId: row.id, previousVersionRef: actor.id, currentVersionRef: target.id, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { fromOwnerId: actor.id, toOwnerId: target.id } });
      return next;
    });
    return hydrate(updated, actor.id);
  }

  async listActivity(projectId: string, userId: string, limit: number) {
    const rights = await access(projectId, userId);
    assertMember(rights);
    return projectActivityService.list(rights.row.id, limit);
  }
}

async function computeMemberOffboardingImpact(tx: Prisma.TransactionClient, projectId: string, targetUserId: string) {
  const [
    unfinishedTasks,
    activeScreeningAssignments,
    finalizerRounds,
    participantLinks,
    attributionChecks,
    openDisputes,
  ] = await Promise.all([
    tx.projectTask.count({
      where: { projectId, assigneeId: targetUserId, deletedAt: null, status: { not: "DONE" } },
    }),
    tx.screeningAssignment.count({
      where: { projectId, reviewerId: targetUserId, active: true, submittedAt: null },
    }),
    tx.screeningRound.count({
      where: {
        projectId,
        active: true,
        finalizerId: targetUserId,
        status: { notIn: ["INCLUDED", "EXCLUDED", "BACKGROUND"] },
      },
    }),
    tx.contributionParticipant.findMany({
      where: { userId: targetUserId },
      select: { proposalId: true },
    }),
    tx.manuscriptAttributionCheck.findMany({
      where: { projectId, status: { in: ["PENDING_CONFIRMATION", "DISPUTED", "NEEDS_CLARIFICATION"] } },
      select: { id: true, proposedAuthors: true, acknowledgements: true, omittedContributors: true },
    }),
    tx.researchIntegrityCase.count({
      where: {
        projectId,
        status: { in: ["REPORTED", "UNDER_REVIEW", "CONTAINED", "ESCALATED"] },
        OR: [{ reporterId: targetUserId }, { respondentUserId: targetUserId }],
      },
    }),
  ]);

  let pendingContributionAcknowledgements = 0;
  if (participantLinks.length > 0) {
    pendingContributionAcknowledgements = await tx.projectContributionProposal.count({
      where: {
        projectId,
        id: { in: participantLinks.map(p => p.proposalId) },
        status: { in: ["PENDING", "SUBMITTED", "NEEDS_CHANGES", "DISPUTED"] },
      },
    });
  }

  const manuscriptAttributions = attributionChecks.filter(check => {
    const entries = [
      ...(Array.isArray(check.proposedAuthors) ? check.proposedAuthors : []),
      ...(Array.isArray(check.acknowledgements) ? check.acknowledgements : []),
      ...(Array.isArray(check.omittedContributors) ? check.omittedContributors : []),
    ];
    return entries.some(entry => typeof entry === "object" && entry !== null && (entry as { userId?: string }).userId === targetUserId);
  }).length;

  return {
    unfinishedTasks,
    activeScreeningAssignments: activeScreeningAssignments + finalizerRounds,
    pendingContributionAcknowledgements,
    manuscriptAttributions,
    openDisputes,
  };
}

async function finalizeMemberDepartureTx(params: {
  tx: Prisma.TransactionClient;
  project: { id: string; legacyMongoId: string | null; title: string; ownerId: string; status: string };
  target: { id: string; legacyMongoId: string | null; email: string; fullName: string };
  actorId: string;
  actorRole: "OWNER" | "MEMBER";
  exitStatus: "REMOVED" | "LEFT";
  reason?: string;
}) {
  const { tx, project, target, actorId, actorRole, exitStatus } = params;
  const now = new Date();
  const cleanReason = params.reason?.trim() ? params.reason.trim().slice(0, 1000) : null;

  await tx.projectMember.updateMany({
    where: { projectId: project.id, userId: target.id, status: ACTIVE },
    data: {
      status: exitStatus,
      role: "MEMBER",
      mentorshipProfileShared: false,
      mentorshipRoleNote: null,
      mentorshipConsentUpdatedAt: null,
    },
  });

  // Notify owner about open mentor-assigned tasks BEFORE unassigning open tasks.
  await notifyOwnerAboutOpenMentorTasks({ tx, project: project as WorkspaceContext["project"], actorId, role: actorRole }, target.id);

  // Unassign unfinished tasks while strictly preserving DONE tasks, completedById, createdById, and progress status.
  const openTasks = await tx.projectTask.findMany({
    where: { projectId: project.id, assigneeId: target.id, deletedAt: null, status: { not: "DONE" } },
    select: { id: true },
  });
  if (openTasks.length > 0) {
    await tx.projectTask.updateMany({
      where: { id: { in: openTasks.map(t => t.id) } },
      data: { assigneeId: null, version: { increment: 1 } },
    });
  }

  // Revoke unfinished screening assignments, adjudicator roles, settings entries, and reconcile obligations.
  const revokedScreeningCount = await revokeProjectScreeningAssignments(tx, project.id, target.id, actorId);

  // Cancel pending invitations matching either invitedUserId OR any email owned by the departing user.
  const userEmails = await tx.userEmail.findMany({ where: { userId: target.id }, select: { normalizedEmail: true } });
  const emailsToCancel = [...new Set([target.email.trim().toLowerCase(), ...userEmails.map(e => e.normalizedEmail)])];
  await tx.projectInvitation.updateMany({
    where: {
      projectId: project.id,
      status: "PENDING",
      OR: [{ invitedUserId: target.id }, { email: { in: emailsToCancel } }],
    },
    data: { status: "CANCELLED", respondedAt: now },
  });

  const eventType = exitStatus === "REMOVED" ? "MEMBER_REMOVED" : "MEMBER_LEFT";
  const auditMetadata = {
    affectedUserId: target.id,
    exitStatus,
    unassignedTaskCount: openTasks.length,
    unassignedTaskIds: openTasks.slice(0, 50).map(t => t.id),
    revokedScreeningCount,
    historicalContributionsPreserved: true,
    ...(cleanReason ? { reason: cleanReason } : {}),
  };

  await tx.projectActivity.create({
    data: {
      projectId: project.id,
      actorId,
      type: eventType,
      entityKind: "USER",
      entityId: publicDatabaseId(target),
      metadata: auditMetadata,
    },
  });
  await researchLedgerService.record({
    tx,
    projectId: project.id,
    actorId,
    eventType,
    resourceKind: "PROJECT_MEMBER",
    resourceId: target.id,
    reason: cleanReason,
    visibility: "PROJECT_TEAM",
    retentionClass: "SECURITY_AUDIT",
    metadata: auditMetadata,
  });

  // Neutral, non-leaky in-app notifications via existing notification outbox.
  if (exitStatus === "REMOVED") {
    await notificationService.create(
      {
        userId: target.id,
        ...notificationText("projects.member_removed", { project: project.title }),
        type: "PROJECT_MEMBER_REMOVED",
        targetKind: "project",
        targetId: project.id,
        eventKey: `PROJECT_MEMBER_REMOVED:${project.id}:${target.id}:${now.getTime()}`,
      },
      tx,
    );
  } else if (project.ownerId !== target.id) {
    await notificationService.create(
      {
        userId: project.ownerId,
        ...(openTasks.length > 0
          ? notificationText("projects.member_left_with_tasks", { project: project.title, member: target.fullName, count: openTasks.length })
          : notificationText("projects.member_left", { project: project.title, member: target.fullName })),
        type: "PROJECT_MEMBER_LEFT",
        targetKind: "project",
        targetId: project.id,
        eventKey: `PROJECT_MEMBER_LEFT:${project.id}:${target.id}:${now.getTime()}`,
      },
      tx,
    );
  }

  return {
    unassignedTaskCount: openTasks.length,
    revokedScreeningCount,
  };
}

async function notifyOwnerAboutOpenMentorTasks(context: WorkspaceContext, formerMemberId: string) {
  const tasks = await context.tx.$queryRaw<{ id: string; version: number }[]>`
    SELECT task.id::text, task.version FROM project_tasks task
    JOIN mentor_feedback source ON source.project_id=task.project_id AND source.id=task.target_id
      AND source.author_id=task.created_by_id AND source.client_key=task.client_key AND source.status='ASSIGNED'
    WHERE task.project_id=${context.project.id}::uuid AND task.assignee_id=${formerMemberId}::uuid
      AND task.target_kind='MENTOR_FEEDBACK' AND task.deleted_at IS NULL AND task.status<>'DONE'
    ORDER BY task.updated_at DESC,task.id DESC LIMIT 1
  `;
  const task = tasks[0];
  if (task) await workspaceNotify({ ...context, actorId: formerMemberId }, [context.project.ownerId], "MENTOR_TASK_REASSIGN_NEEDED", task.id, task.version);
}

export const projectService = new ProjectService();
