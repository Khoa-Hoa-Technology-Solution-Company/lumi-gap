import { notificationText } from "../notifications/notification-messages.js";
import { mailboxPolicyForUser, mailboxPolicyForUsers } from "../identity/email-ownership.service.js";
import { resolveCanonicalAvatarMap, resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { readResearchClassification, resolveResearchClassification } from "../taxonomy/research-classification.service.js";
import { mentorshipTopicSuggestions } from "./mentorship-topic-suggestions.service.js";
import { safeEvidenceLink, lecturerMatchEvidence } from "./lecturer-match-evidence.js";
import { mentorshipApplicationsService } from "./mentorship-applications.service.js";
import { assertApplicationInvitation, applicationEvent, syncApplicationRequest } from "./mentorship-application-context.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { isDeepStrictEqual } from "node:util";
import { isMentorDiscoveryBrief, researchContextText, hasMeaningfulResearchText, normalizeAcademicExpertise, resolveDiscoveryProfileStage, resolveMentorResearchStage, type MentorRecruitmentProfile, type NeedScopeConfirmation, type ResearchSupportType } from "@trend/shared-types";
import { canConfirmSharedMentorScope } from "./project-mentorship.rules.js";
import {
  matchableResearchNeeds,
  buildAuthorizedNeedsContext,
  discoveryNeedsSchema, mergeConfirmedResearchNeeds, researchNeedsAnalysisService,
  type analyzeResearchNeedsInputSchema,
  type saveResearchNeedsInputSchema,
} from "./research-needs-analysis.service.js";
import {
  batchLoadLecturerPublications,
  computeMentorPreparationContextHash,
  evaluateCandidateRecommendation,
  generateValidatedMentorExplanation,
  tryEmbedQueryText,
} from "./mentor-recommendation.engine.js";
import { createHash, randomUUID } from "node:crypto";
import { mentorAssessmentService } from "./mentor-assessment.service.js";
import { invitationVersionIds, invitationMessagePage, invitationConversationPreviews } from "./mentorship-conversation.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { MentorshipRequest, MentorRelationship, Project, User, AcademicProfile } from "../../generated/prisma/client.js";
import {
  assertAcademicRelationshipManager, assertVerifiedLecturer, assertAcceptingNewMentorships,
  assertMentorHasCapacity, countLiveActiveMentoredProjects, readMaxActiveProjects, canManageAcademicRelationships, isVerifiedLecturer
} from "./academic-relationship-access.js";
import { dispatchMentorshipNotifications, mentorshipNotification, type MentorshipEvent } from "./mentorship-notifications.js";
import { mentorshipDiscoveryService } from "./mentorship-discovery.service.js";
import { mentorshipResearchContext, type ContextQuery } from "./mentorship-context.service.js";
import {
  mentorPositions,
  mentorCapacity,
  assertActiveMentorCapacity,
  assertInvitationSlotCapacity,
  mentorshipCooldownWindows,
  mentorshipPolicy,
} from "./mentorship-positions.js";
import { invitationFiles, attachmentFields, invitationAttachmentDto } from "./mentorship-content.service.js";
import type {
  AcademicSupportSearch as AcademicSearch,
  InvitationDossierInput,
  MentorRole,
  MentorSuggestionScope,
  MentorSuggestionStatus,
  MentorshipEmailDelivery,
  MentorshipEmailDeliveryStatus,
  MentorshipRequestStatus,
} from "@trend/shared-types";
import { initializeMentorAccess, mentorAccessEvent, mentorPolicyDto, validateMentorPermissions } from "./mentor-access.service.js";
import { buildMentorOffboardingImpact, terminateMentorRelationshipTx } from "./mentor-offboarding.js";
import { publishMemberRevoked } from "../workspaces/manuscript-events.js";
import type { MentorPolicyInput } from "@trend/shared-types";
import { prepareMentorCandidate } from "./mentor-plan.service.js";
import { buildDossierDefaults, buildInvitationDossier, buildMentorInvitationContext, projectRequestDossiers, officialInvitationDossierSchema } from "./mentorship-dossier.js";
import {
  buildCurrentAccessSummary,
  buildInitialAgreement,
  buildMentorshipTimeline,
  computeMentorshipProvenance,
} from "./mentorship-history-detail.js";
import {
  buildResearchTeamDossier,
  canonicalSpecificConfirmations,
  coveredResearchNeedIds,
  projectSharedResearchNeeds,
  sharedMentoringNeeds,
  clarificationMessageSchema,
  counterProposalSchema,
  formalMentorshipProposalSchema,
  getMyMemberConsent,
  loadMemberConsentSummary,
  memberMentorshipConsentSchema,
  mentorRecruitmentProfileInputSchema,
  normalizeProspectiveAccessForSave,
  parseMentorshipProfile,
  parseTermsSnapshot,
  readRequestMentoringTerms,
} from "./mentorship-two-way.js";
export type { AcademicSupportSearch as AcademicSearch } from "@trend/shared-types";

type Db = Prisma.TransactionClient;
const emptyActions = { accept: false, decline: false, cancel: false, end: false, openProject: false };
const policy = () => mentorshipPolicy;
type RequestInput = { applicationId?: string; expectedApplicationVersion?: number; mentorUserId?: string; message: string; idempotencyKey?: string; mentorRole?: MentorRole; attachmentIds?: string[]; access?: MentorPolicyInput; expectedPreviewToken?: string; candidateId?: string; expectedPlanVersion?: number; dossier?: InvitationDossierInput };
export function pageMeta(total: number, input: AcademicSearch = {}) {
  const page = Math.max(1, input.page ?? 1), pageSize = Math.min(30, Math.max(1, input.pageSize ?? 10));
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}
function whereId(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}
async function actor(input: string, db: Db = getPrisma()) {
  const user = await db.user.findUnique({ where: whereId(input) });
  if (!user?.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt) throw AppError.forbidden("An active verified email account is required");
  return user;
}
async function project(input: string, db: Db = getPrisma()) {
  const row = await db.project.findUnique({ where: whereId(input) });
  if (!row || Boolean(row.deletedAt)) throw AppError.notFound("Project not found");
  return row;
}
export function mentorshipPreview(row: Project, teamMemberCount?: number) {
  const { guidedResearchStage, supportUndecided, ongoingSupport } = parseMentorshipProfile(row.mentorshipProfile);
  const researchStage = resolveMentorResearchStage(row.researchStage) ?? guidedResearchStage;
  return {
    ...(researchStage ? { guidedResearchStage: researchStage } : {}),
    ...(supportUndecided ? { supportUndecided } : {}),
    ...(ongoingSupport ? { ongoingSupport } : {}),
    ...(readResearchClassification(row.mentorshipClassification) ? { researchClassification: readResearchClassification(row.mentorshipClassification) } : {}), id: publicDatabaseId(row), title: row.title, summary: row.mentorshipSummary ?? "", researchField: row.mentorshipResearchAreas[0],
    ...(teamMemberCount !== undefined ? { teamMemberCount } : {}),
    ...(row.mentorshipSupportTypes.length ? { supportTypes: row.mentorshipSupportTypes as import("@trend/shared-types").ResearchSupportType[] } : {}), researchAreas: row.mentorshipResearchAreas, mentoringNeeds: row.mentorshipNeeds, methodologies: row.mentorshipMethodologies,
    stage: row.status, expertise: row.mentorshipExpertise, discovery: row.mentorshipDiscovery
  };
}
function sharedProfileExtras(project: Project) {
  const profile = parseMentorshipProfile(project.mentorshipProfile);
  return { discoveryTitle: profile.discoveryTitle, ...sharedMentoringNeeds(project, profile) };
}
function approvedProposalProfile(project: Project, memberCount?: number) {
  const preview = mentorshipPreview(project, memberCount);
  const profile = parseMentorshipProfile(project.mentorshipProfile);
  const stage = resolveDiscoveryProfileStage(project.researchStage, profile.guidedResearchStage);
  return {
    id: preview.id, title: preview.title, summary: researchContextText(preview.summary),
    ...sharedProfileExtras(project),
    ...(stage ? { guidedResearchStage: stage } : {}),
    researchAreas: preview.researchAreas, researchField: preview.researchField,
    teamMemberCount: memberCount, stage: preview.stage, expertise: [],
  };
}

function previewToken(row: Project) {
  // Hash only the approved brief. Unrelated private project edits do not invalidate consent.
  const { discoveryTitle, guidedResearchStage, supportUndecided, ongoingSupport, sharedCollaboration, researchSupportNeeds } = parseMentorshipProfile(row.mentorshipProfile);
  const researchStage = resolveMentorResearchStage(row.researchStage) ?? guidedResearchStage;
  const guided = researchStage || supportUndecided || ongoingSupport ? [researchStage, supportUndecided, ongoingSupport] : [];
  return createHash("sha256").update(JSON.stringify([row.title, row.mentorshipSummary ?? "", row.status,
  row.mentorshipResearchAreas, row.mentorshipExpertise, row.mentorshipNeeds, row.mentorshipMethodologies, row.mentorshipClassification, row.mentorshipSupportTypes, ...guided,
  ...(discoveryTitle ? [discoveryTitle] : []), ...(sharedCollaboration ? [sharedCollaboration] : []),
  ...projectSharedResearchNeeds(researchSupportNeeds).map(need => need.scopeId)])).digest("hex");
}
/** Share only aggregate team size; never expose the membership list before consent. */
export async function mentorshipTeamCounts(projects: Pick<Project, "id" | "ownerId">[], db: Db = getPrisma()) {
  if (!projects.length) return new Map<string, number>();
  const rows = await db.projectMember.groupBy({
    by: ["projectId"],
    where: { status: "ACTIVE", OR: projects.map(p => ({ projectId: p.id, userId: { not: p.ownerId } })) },
    _count: { _all: true }
  });
  const counts = new Map(projects.map(p => [p.id, 1]));
  for (const row of rows) counts.set(row.projectId, row._count._all + 1);
  return counts;
}
function mentorshipPerson(u: Pick<User, "id" | "legacyMongoId" | "fullName" | "avatarUrl" | "institution" | "isActive" | "emailVerifiedAt" | "accountStatus"> | undefined,
  ap: Pick<AcademicProfile, "academicRole" | "roleVerificationStatus" | "positionStatus" | "profileVisibility" | "positionTitle"> & Partial<Pick<AcademicProfile, "avatarStorageKey" | "avatarUpdatedAt">> | null | undefined, id: string, viewerId?: string) {
  const visible = id === viewerId || ap?.profileVisibility !== "PRIVATE";
  return {
    _id: u ? publicDatabaseId(u) : id, fullName: u?.fullName, avatarUrl: u ? resolveCanonicalAvatarUrl(u, ap ? { avatarStorageKey: ap.avatarStorageKey ?? null, avatarUpdatedAt: ap.avatarUpdatedAt ?? null, profileVisibility: ap.profileVisibility } : null, { viewerId, authenticatedViewer: true }) : undefined,
    academicRole: visible ? ap?.academicRole ?? undefined : undefined, institutionName: visible ? u?.institution ?? undefined : undefined,
    positionTitle: visible ? ap?.positionTitle ?? undefined : undefined, verifiedLecturer: isVerifiedLecturer(u ?? null, ap ?? null)
  };
}
async function locks(tx: Db, projectId: string, userIds: string[]) {
  for (const id of [...new Set(userIds)].sort()) await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
}
async function assertTeam(p: Project, userId: string, db: Db = getPrisma()) {
  const member = await db.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId } } });
  if (p.ownerId !== userId && member?.status !== "ACTIVE") throw AppError.forbidden("Only the active project team can find or suggest mentors");
}
function assertOpenProject(p: Project) {
  if (["ARCHIVED", "COMPLETED"].includes(p.status)) throw AppError.conflict("This project no longer accepts new mentorships");
}
async function record(tx: Db, p: Project, actorId: string | null, type: string, recordId: string, metadata: Prisma.InputJsonObject = {}) {
  const activity = await tx.projectActivity.create({ data: { projectId: p.id, actorId, type, entityKind: "mentorship", entityId: recordId, metadata } });
  const relationshipEvent = ["MENTORSHIP_ENDED", "MENTOR_JOINED_PROJECT"].includes(type), activityEvent = ["MENTOR_GUIDANCE", "MENTOR_DISCOVERY_UPDATED"].includes(type);
  // Guidance content belongs to the scoped project activity, not the global admin audit feed.
  const details = type === "MENTOR_GUIDANCE" ? { projectId: p.id, attribution: metadata.attribution ?? "TEAM" } : { projectId: p.id, ...metadata };
  await tx.auditLog.create({ data: { userId: actorId, actionName: type, targetTableName: activityEvent ? "project_activities" : relationshipEvent ? "mentor_relationships" : type.startsWith("MENTORSHIP_SUGGEST") ? "mentor_suggestions" : "mentorship_requests", targetRecordId: activityEvent ? activity.id : recordId, details } });
}
async function expireInProject(tx: Db, p: Project) {
  const rows = await tx.mentorshipRequest.findMany({ where: { projectId: p.id, status: "PENDING", expiresAt: { lte: new Date() } } });
  for (const row of rows) {
    const expiredAt = new Date(Math.max(Date.now(), row.createdAt.getTime()));
    const expired = await tx.mentorshipRequest.update({ where: { id: row.id }, data: { status: "EXPIRED", respondedAt: expiredAt, closeReason: "REQUEST_EXPIRED" } });
    if (row.candidateId) {
      await tx.mentorCandidate.updateMany({ where: { id: row.candidateId, status: "INVITED" }, data: { status: "REMOVED" } });
    }
    await syncApplicationRequest(tx, expired, p.ownerId);
    await record(tx, p, null, "MENTORSHIP_EXPIRED", row.id);
    await mentorshipNotification(tx, {
      event: "MENTORSHIP_EXPIRED", recordId: row.id, projectId: p.id, projectTitle: p.title,
      actorId: row.requestedBy, recipients: [p.ownerId, row.mentorUserId]
    });
  }
}
async function present(requests: MentorshipRequest[], relationships: MentorRelationship[], actorId: string, db: Db = getPrisma()) {
  const ids = [...new Set([...requests.flatMap(r => [r.mentorUserId, r.requestedBy]), ...relationships.map(r => r.mentorUserId), actorId])];
  const requestIds = requests.map(r => r.id);
  const [users, profiles, projects, linked, messageCounts] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true, institution: true, isActive: true, emailVerifiedAt: true, accountStatus: true } }),
    db.academicProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true, profileVisibility: true, positionTitle: true, supportAvailability: true, avatarStorageKey: true, avatarUpdatedAt: true } }),
    db.project.findMany({ where: { id: { in: [...new Set([...requests, ...relationships].map(r => r.projectId))] } } }),
    db.mentorRelationship.findMany({
      where: { sourceRequestId: { in: requestIds } },
      select: { id: true, sourceRequestId: true, status: true, mentorRole: true, startedAt: true, endedAt: true, endReason: true },
    }),
    requestIds.length
      ? db.mentorshipRequestMessage.groupBy({ by: ["requestId"], where: { requestId: { in: requestIds } }, _count: { _all: true } })
      : Promise.resolve([]),
  ]);
  const mailbox = await mailboxPolicyForUsers(ids, db);
  const userMap = new Map(users.map(u => [u.id, u])), profileMap = new Map(profiles.map(p => [p.userId, p])), projectMap = new Map(projects.map(p => [p.id, p]));
  const linkedBySourceRequestId = new Map(linked.map(rel => [rel.sourceRequestId, rel]));
  const messageCountMap = new Map(messageCounts.map(row => [row.requestId, row._count._all]));
  const conversationPreviews = await invitationConversationPreviews(db, requests.map(request => request.id), actorId);
  const acceptedSources = relationships.length ? await db.mentorshipRequest.findMany({ where: { id: { in: relationships.map(r => r.sourceRequestId) }, status: "ACCEPTED" } }) : [];
  const sourceById = new Map(acceptedSources.map(source => [source.id, source]));
  const teamCounts = await mentorshipTeamCounts(projects, db);
  const capacities = new Map(await Promise.all(projects.map(async p => [p.id, await mentorCapacity(p.id, db)] as const)));
  const senderOutgoingKeys = requests
    .filter(r => r.direction === "PROJECT_TO_LECTURER" && projectMap.get(r.projectId)?.ownerId === actorId)
    .flatMap(r => [
      `MENTORSHIP_REQUEST_RECEIVED:${r.id}:${r.mentorUserId}`,
      `MENTORSHIP_TERMS_CHANGED:${r.id}:${r.mentorUserId}`,
    ]);
  const emailNotifs = senderOutgoingKeys.length
    ? await db.notification.findMany({
      where: { eventKey: { in: senderOutgoingKeys } },
      select: { eventKey: true, emailStatus: true, emailSentAt: true },
    })
    : [];
  const emailNotifByEventKey = new Map(emailNotifs.map(row => [row.eventKey, row]));
  const resolveEmailDelivery = (r: MentorshipRequest): MentorshipEmailDelivery => {
    const notif =
      emailNotifByEventKey.get(`MENTORSHIP_REQUEST_RECEIVED:${r.id}:${r.mentorUserId}`)
      ?? emailNotifByEventKey.get(`MENTORSHIP_TERMS_CHANGED:${r.id}:${r.mentorUserId}`);
    if (notif?.emailStatus === "SENT") {
      return { status: "SENT", ...(notif.emailSentAt ? { sentAt: notif.emailSentAt.toISOString() } : {}) };
    }
    if (env.EMAIL_DELIVERY_MODE !== "smtp") {
      return { status: "DISABLED" };
    }
    const raw = notif?.emailStatus;
    if (raw && ["PENDING", "SENDING", "FAILED", "UNCERTAIN", "SKIPPED"].includes(raw)) {
      return { status: raw as MentorshipEmailDeliveryStatus };
    }
    return { status: "SKIPPED" };
  };
  const accessRows = await db.mentorAccess.findMany({ where: { requestId: { in: [...requestIds, ...relationships.map(r => r.sourceRequestId)] } } });
  const accessRowByRequestId = new Map(accessRows.map(row => [row.requestId, row]));
  const accessPolicies = new Map(await Promise.all(accessRows.map(async row => [row.requestId, await mentorPolicyDto(db, row)] as const)));
  const accessIds = accessRows.map(row => row.id);
  const shareRows = accessIds.length
    ? await db.mentorResourceShare.findMany({ where: { accessId: { in: accessIds }, revokedAt: null }, select: { accessId: true, title: true } })
    : [];
  const shareTitlesByAccessId = new Map<string, string[]>();
  for (const s of shareRows) {
    const bucket = shareTitlesByAccessId.get(s.accessId) ?? [];
    if (s.title?.trim()) bucket.push(s.title.trim());
    shareTitlesByAccessId.set(s.accessId, bucket);
  }
  const projectPreviewMap = new Map(projects.map(p => [p.id, mentorshipPreview(p, teamCounts.get(p.id))] as const));
  const dossiers = await projectRequestDossiers(db, requests, actorId, accessPolicies, shareTitlesByAccessId, projectPreviewMap);
  const fileLinks = await db.mentorshipRequestAttachment.findMany({ where: { requestId: { in: requests.filter(r => r.requestedBy === actorId || r.mentorUserId === actorId || projectMap.get(r.projectId)?.ownerId === actorId).map(r => r.id) } } });
  const files = await db.mentorshipAttachment.findMany({ where: { id: { in: fileLinks.map(link => link.attachmentId) } }, select: attachmentFields });
  const person = (id: string) => mentorshipPerson(userMap.get(id), profileMap.get(id), id, actorId);
  return {
    requests: requests.map(r => {
      const p = projectMap.get(r.projectId)!, manager = p.ownerId === actorId, mentor = r.mentorUserId === actorId;
      const principal = manager || mentor;
      const pending = r.status === "PENDING" && (!r.expiresAt || r.expiresAt > new Date());
      const sender = r.direction === "PROJECT_TO_LECTURER" ? manager : mentor, receiver = r.direction === "PROJECT_TO_LECTURER" ? mentor : manager;
      const mentorProfileRow = profileMap.get(r.mentorUserId);
      const eligible = isVerifiedLecturer(userMap.get(r.mentorUserId) ?? null, mentorProfileRow ?? null) && Boolean(mailbox.get(r.mentorUserId)?.primaryTrusted);
      const lecturerAccepting = (mentorProfileRow?.supportAvailability as { enabled?: boolean } | null)?.enabled === true;
      const role = r.mentorRole as MentorRole;
      const snapshot = r.invitationSnapshot as { project?: ReturnType<typeof mentorshipPreview>; sender?: ReturnType<typeof mentorshipPerson>; previewToken?: string; infoRequest?: { message: string; requestedAt: string; requestedByName?: string } } | null;
      const accessPolicy = accessPolicies.get(r.id);
      const accessRow = accessRowByRequestId.get(r.id);
      const terms = readRequestMentoringTerms(r);
      const projectOpen = !["ARCHIVED", "COMPLETED"].includes(p.status);
      const ownerMatches = r.direction === "PROJECT_TO_LECTURER"
        ? r.requestedBy === p.ownerId
        : (!accessRow || accessRow.configuredById === p.ownerId);
      const accessValid = !accessPolicy?.revokedAt && (!accessPolicy?.expiresAt || new Date(accessPolicy.expiresAt) > new Date());
      const projectCapacity = capacities.get(p.id)!;
      // Accepting an outgoing invitation converts its reserved pending slot to active (requires active < 2).
      // Accepting an incoming lecturer proposal allocates a new slot (requires active + pendingOutgoing < 2).
      const roleAvailable = r.direction === "PROJECT_TO_LECTURER"
        ? projectCapacity.active < mentorshipPolicy.maxActiveMentors
        : projectCapacity.remaining > 0;
      const lecturerStillAvailableForProposal = r.direction !== "LECTURER_TO_PROJECT" || !terms || lecturerAccepting;

      let acceptBlockedReason: string | undefined;
      if (pending && receiver) {
        if (!projectOpen) acceptBlockedReason = "PROJECT_CLOSED";
        else if (!eligible) acceptBlockedReason = "LECTURER_UNVERIFIED";
        else if (!lecturerStillAvailableForProposal) acceptBlockedReason = "LECTURER_NOT_ACCEPTING";
        else if (!ownerMatches) acceptBlockedReason = "OWNER_CHANGED";
        else if (!accessValid) acceptBlockedReason = "ACCESS_REVOKED_OR_EXPIRED";
        else if (!roleAvailable) acceptBlockedReason = "PROJECT_CAPACITY_REACHED";
      }

      const canAccept = pending && receiver && !acceptBlockedReason;
      const canCounterPropose = pending && receiver && eligible && projectOpen && (r.direction !== "LECTURER_TO_PROJECT" || lecturerAccepting);
      const canClarify = pending && principal;
      const linkedRel = linkedBySourceRequestId.get(r.id);
      const currentRelationship = linkedRel
        ? {
          id: linkedRel.id,
          status: linkedRel.status as MentorRelationship["status"],
          mentorRole: linkedRel.mentorRole as MentorRole,
          startedAt: linkedRel.startedAt.toISOString(),
          ...(linkedRel.endedAt ? { endedAt: linkedRel.endedAt.toISOString() } : {}),
          ...(principal && linkedRel.endReason ? { endReason: linkedRel.endReason } : {}),
          accessEffective: Boolean(accessPolicy?.effective && linkedRel.status === "ACTIVE"),
          accessExpiresAt: accessPolicy?.expiresAt ?? null,
          accessRevokedAt: accessPolicy?.revokedAt ?? null,
        }
        : undefined;
      const provenance = computeMentorshipProvenance(r, terms, "UNAVAILABLE");

      return {
        kind: "REQUEST" as const, id: r.id, projectId: publicDatabaseId(p), project: snapshot?.project ?? mentorshipPreview(p, teamCounts.get(p.id)), mentorUser: person(r.mentorUserId), requestedBy: snapshot?.sender ?? person(r.requestedBy),
        viewer: sender ? "SENDER" as const : receiver ? "RECIPIENT" as const : "TEAM" as const,
        mentorRole: role, legacyPreview: !snapshot, reviewRequired: false, previewToken: snapshot?.previewToken ?? previewToken(p),
        proposalVersion: r.proposalVersion,
        ...(r.previousRequestId ? { previousRequestId: r.previousRequestId } : {}),
        ...(terms ? { terms } : {}),
        ...(principal ? { clarificationCount: conversationPreviews.get(r.id)?.total ?? messageCountMap.get(r.id) ?? 0, latestClarificationMessage: conversationPreviews.get(r.id)?.latest } : {}),
        ...(acceptBlockedReason ? { acceptBlockedReason } : {}),
        accessPolicy, attachments: fileLinks.filter(l => l.requestId === r.id).flatMap(l => files.filter(f => f.id === l.attachmentId).map(invitationAttachmentDto)),
        dossier: dossiers.get(r.id),
        infoRequest: principal || r.requestedBy === actorId ? snapshot?.infoRequest : undefined,
        direction: r.direction as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT", status: r.status as MentorshipRequestStatus, message: r.message ?? undefined,
        responseNote: principal || r.requestedBy === actorId ? r.responseNote ?? undefined : undefined,
        closeReason: r.closeReason ?? undefined,
        relationshipId: linkedRel?.id,
        ...(currentRelationship ? { currentRelationship } : {}),
        provenance,
        ...(manager && r.direction === "PROJECT_TO_LECTURER" ? { emailDelivery: resolveEmailDelivery(r) } : {}),
        expiresAt: r.expiresAt?.toISOString(), respondedAt: r.respondedAt?.toISOString(), createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
        actions: {
          ...emptyActions, cancel: pending && sender, decline: pending && receiver,
          openProject: Boolean(linkedRel && linkedRel.status === "ACTIVE") && (manager || mentor && eligible && Boolean(accessPolicy?.effective)),
          ...(pending && receiver ? { requestInfo: true } : {}),
          ...(canCounterPropose ? { counterPropose: true } : {}),
          ...(canClarify ? { clarify: true } : {}),
          accept: canAccept,
        },
      };
    }),
    relationships: relationships.map(r => {
      const p = projectMap.get(r.projectId)!, principal = p.ownerId === actorId || r.mentorUserId === actorId;
      const active = r.status === "ACTIVE", mentorEligible = isVerifiedLecturer(userMap.get(r.mentorUserId) ?? null, profileMap.get(r.mentorUserId) ?? null) && Boolean(mailbox.get(r.mentorUserId)?.primaryTrusted);
      return {
        kind: "RELATIONSHIP" as const, id: r.id, mentorRole: r.mentorRole as MentorRole, accessPolicy: accessPolicies.get(r.sourceRequestId), sourceRequestId: r.sourceRequestId, projectId: publicDatabaseId(p),
        ...(p.legacyMongoId && r.mentorUserId === actorId ? { workspaceProjectId: p.id } : {}),
        project: mentorshipPreview(p, teamCounts.get(p.id)), mentorUser: person(r.mentorUserId), status: r.status,
        startedAt: r.startedAt.toISOString(), endedAt: r.endedAt?.toISOString(), endedById: r.endedById ?? undefined,
        endReason: principal ? r.endReason ?? undefined : undefined,
        initialAgreement: sourceById.has(r.sourceRequestId) ? buildInitialAgreement(sourceById.get(r.sourceRequestId)!, readRequestMentoringTerms(sourceById.get(r.sourceRequestId))) : undefined,
        createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), actions: { ...emptyActions, end: active && principal, openProject: active && (p.ownerId === actorId || mentorEligible && Boolean(accessPolicies.get(r.sourceRequestId)?.effective)) }
      };
    }),
  };
}
async function collection(a: Awaited<ReturnType<typeof actor>>, query: AcademicSearch, p?: Project) {
  const db = getPrisma();
  const owned = p ? [] : await db.project.findMany({ where: { ownerId: a.id, deletedAt: null }, select: { id: true } });
  const member = p ? await db.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: a.id } } }) : null;
  const team = p && (p.ownerId === a.id || member?.status === "ACTIVE");
  const where = p ? { projectId: p.id, ...(team ? {} : { mentorUserId: a.id }) } : { OR: [{ mentorUserId: a.id }, { projectId: { in: owned.map(p => p.id) } }] };
  const incomingWhere = { status: "PENDING", OR: [{ direction: "PROJECT_TO_LECTURER", mentorUserId: a.id }, { direction: "LECTURER_TO_PROJECT", projectId: { in: p?.ownerId === a.id ? [p.id] : owned.map(p => p.id) } }] };
  const outgoingWhere = { status: "PENDING", OR: [{ direction: "LECTURER_TO_PROJECT", mentorUserId: a.id }, { direction: "PROJECT_TO_LECTURER", requestedBy: a.id }] };

  const isHistory = query.view === "history";
  const historyCategory = isHistory ? (query.historyCategory ?? "all") : undefined;
  const trimmedQ = query.q?.trim();

  // Parameterized server-side search across authorized visible fields (project title/topics, sender name, lecturer name)
  let searchProjectIds: string[] | null = null;
  let searchUserIds: string[] | null = null;
  if (isHistory && trimmedQ) {
    const [matchedProjects, matchedUsers] = await Promise.all([
      db.project.findMany({
        where: {
          deletedAt: null,
          OR: [
            { title: { contains: trimmedQ, mode: "insensitive" } },
            { researchField: { contains: trimmedQ, mode: "insensitive" } },
            { mentorshipSummary: { contains: trimmedQ, mode: "insensitive" } },
          ],
        },
        select: { id: true, researchAreas: true, mentorshipResearchAreas: true, mentorshipExpertise: true },
        take: 200,
      }),
      db.user.findMany({
        where: { fullName: { contains: trimmedQ, mode: "insensitive" } },
        select: { id: true },
        take: 200,
      }),
    ]);
    // Also check array fields (researchAreas / mentorshipResearchAreas / mentorshipExpertise) within the actor's candidate projects
    const candidateProjectRows = await db.mentorshipRequest.findMany({
      where: { AND: [where, { status: { not: "PENDING" } }] },
      select: { projectId: true },
      distinct: ["projectId"],
      take: 200,
    });
    const candidateProjects = candidateProjectRows.length
      ? await db.project.findMany({
        where: { id: { in: candidateProjectRows.map(r => r.projectId) }, deletedAt: null },
        select: { id: true, researchAreas: true, mentorshipResearchAreas: true, mentorshipExpertise: true },
      })
      : [];
    const lowerQ = trimmedQ.toLocaleLowerCase();
    const topicMatchIds = candidateProjects
      .filter(proj =>
        [...proj.researchAreas, ...proj.mentorshipResearchAreas, ...proj.mentorshipExpertise]
          .some(tag => tag.toLocaleLowerCase().includes(lowerQ)),
      )
      .map(proj => proj.id);

    searchProjectIds = [...new Set([...matchedProjects.map(proj => proj.id), ...topicMatchIds])];
    searchUserIds = matchedUsers.map(u => u.id);
  }

  const historyRequestFilters: Prisma.MentorshipRequestWhereInput[] = [];
  const historyRelationshipFilters: Prisma.MentorRelationshipWhereInput[] = [];

  if (isHistory) {
    if (query.historyOutcome) {
      const statuses = query.historyOutcome === "CANCELLED" ? ["CANCELLED", "CANCELED_BY_PROJECT"] : [query.historyOutcome];
      historyRequestFilters.push({ status: { in: statuses } });
      if (query.historyOutcome !== "ACCEPTED") {
        historyRelationshipFilters.push({ id: { in: [] } });
      }
    }
    if (query.historyDirection) {
      historyRequestFilters.push({ direction: query.historyDirection });
      const matchingDirReqIds = await db.mentorshipRequest.findMany({
        where: { AND: [where, { status: "ACCEPTED" }, { direction: query.historyDirection }] },
        select: { id: true },
        take: 500,
      });
      historyRelationshipFilters.push({ sourceRequestId: { in: matchingDirReqIds.map(r => r.id) } });
    }
    if (trimmedQ) {
      const pIds = searchProjectIds ?? [];
      const uIds = searchUserIds ?? [];
      historyRequestFilters.push({
        OR: [
          ...(pIds.length ? [{ projectId: { in: pIds } }] : []),
          ...(uIds.length ? [{ requestedBy: { in: uIds } }, { mentorUserId: { in: uIds } }] : []),
          ...(!pIds.length && !uIds.length ? [{ id: { in: [] } }] : []),
        ],
      });
      // For relationships, also include relationships whose sourceRequestId matches a matched sender
      const senderMatchedReqIds = uIds.length
        ? (await db.mentorshipRequest.findMany({ where: { AND: [where, { requestedBy: { in: uIds } }] }, select: { id: true }, take: 500 })).map(r => r.id)
        : [];
      historyRelationshipFilters.push({
        OR: [
          ...(pIds.length ? [{ projectId: { in: pIds } }] : []),
          ...(uIds.length ? [{ mentorUserId: { in: uIds } }] : []),
          ...(senderMatchedReqIds.length ? [{ sourceRequestId: { in: senderMatchedReqIds } }] : []),
          ...(!pIds.length && !uIds.length && !senderMatchedReqIds.length ? [{ id: { in: [] } }] : []),
        ],
      });
    }
  }

  const baseHistoryRequestWhere: Prisma.MentorshipRequestWhereInput = { AND: [where, { status: { not: "PENDING" } }] };
  const baseHistoryRelationshipWhere: Prisma.MentorRelationshipWhereInput = { ...where, status: "ENDED" };

  const requestWhere: Prisma.MentorshipRequestWhereInput = {
    AND: [
      where,
      ...(query.view === "incoming"
        ? [incomingWhere]
        : query.view === "outgoing"
          ? [outgoingWhere]
          : query.view === "active"
            ? [{ id: { in: [] } }]
            : isHistory
              ? historyCategory === "relationships"
                ? [{ id: { in: [] } }]
                : [{ status: { not: "PENDING" } }, ...historyRequestFilters]
              : []),
    ],
  };
  const relationshipWhere: Prisma.MentorRelationshipWhereInput = {
    AND: [
      where,
      ...(query.view === "active"
        ? [{ status: "ACTIVE" }]
        : isHistory
          ? historyCategory === "requests"
            ? [{ id: { in: [] } }]
            : [{ status: "ENDED" }, ...historyRelationshipFilters]
          : query.view === "incoming" || query.view === "outgoing"
            ? [{ id: { in: [] } }]
            : []),
    ],
  };
  // Access must not depend on which tab/page the caller selected.
  if (p && !team && !await db.mentorshipRequest.count({ where }) && !await db.mentorRelationship.count({ where })) throw AppError.forbidden();
  const [totalRequests, totalRelationships, pending, incoming, outgoing, outgoingPendingRows, active, allHistoryRequestsCount, allHistoryRelationshipsCount] = await Promise.all([
    db.mentorshipRequest.count({ where: requestWhere }),
    db.mentorRelationship.count({ where: relationshipWhere }),
    db.mentorshipRequest.count({ where: { ...where, status: "PENDING" } }),
    db.mentorshipRequest.count({ where: { AND: [where, { status: "PENDING" }, { OR: [{ direction: "PROJECT_TO_LECTURER", mentorUserId: a.id }, { direction: "LECTURER_TO_PROJECT", projectId: { in: p?.ownerId === a.id ? [p.id] : owned.map(p => p.id) } }] }] } }),
    db.mentorshipRequest.count({ where: { AND: [where, { status: "PENDING" }, outgoingWhere] } }),
    db.mentorshipRequest.findMany({ where: { AND: [where, { status: "PENDING" }, outgoingWhere] }, select: { id: true, mentorUserId: true }, take: 100 }),
    db.mentorRelationship.count({ where: { ...where, status: "ACTIVE" } }),
    isHistory ? db.mentorshipRequest.count({ where: baseHistoryRequestWhere }) : Promise.resolve(0),
    isHistory ? db.mentorRelationship.count({ where: baseHistoryRelationshipWhere }) : Promise.resolve(0),
  ]);
  const outgoingPreviews = outgoingPendingRows.length
    ? await invitationConversationPreviews(db, outgoingPendingRows.map(r => r.id), a.id)
    : new Map();
  let outgoingNeedsReply = 0;
  for (const row of outgoingPendingRows) {
    const preview = outgoingPreviews.get(row.id);
    if (!preview?.latest) continue;
    const viewerIsLecturer = row.mentorUserId === a.id;
    const latestFromOther = viewerIsLecturer
      ? preview.latest.authorRole === "OWNER"
      : preview.latest.authorRole === "LECTURER";
    if (latestFromOther) outgoingNeedsReply += 1;
  }
  const meta = pageMeta(totalRequests, query), relationshipMeta = pageMeta(totalRelationships, query);
  const [requests, relationships] = await Promise.all([
    db.mentorshipRequest.findMany({
      where: requestWhere,
      orderBy: isHistory
        ? [{ respondedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }]
        : [{ status: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      take: meta.pageSize,
      skip: (meta.page - 1) * meta.pageSize,
    }),
    db.mentorRelationship.findMany({
      where: relationshipWhere,
      orderBy: isHistory
        ? [{ endedAt: { sort: "desc", nulls: "last" } }, { startedAt: "desc" }, { id: "asc" }]
        : [{ status: "asc" }, { startedAt: "desc" }, { id: "asc" }],
      take: relationshipMeta.pageSize,
      skip: (relationshipMeta.page - 1) * relationshipMeta.pageSize,
    }),
  ]);
  // Support paginates invitation history, but current supervisors must stay visible.
  const pinnedActive = p && meta.page > 1 && (!query.view || query.view === "all")
    ? await db.mentorRelationship.findMany({ where: { ...where, status: "ACTIVE" }, orderBy: { startedAt: "asc" } }) : [];
  const visibleRelationships = [...new Map([...pinnedActive, ...relationships].map(row => [row.id, row])).values()];
  const [projectPositions, projectCapacity] = p
    ? await Promise.all([mentorPositions(p.id), mentorCapacity(p.id)])
    : [undefined, undefined];
  return {
    ...await present(requests, visibleRelationships, a.id),
    counts: {
      pending,
      ...(projectCapacity ? { pendingOutgoing: projectCapacity.pendingOutgoing } : {}),
      incoming,
      outgoing,
      outgoingNeedsReply,
      active,
    },
    ...(isHistory ? { historyCounts: { all: allHistoryRequestsCount, requests: allHistoryRequestsCount, relationships: allHistoryRelationshipsCount } } : {}),
    policy: policy(),
    capacity: projectCapacity,
    positions: projectPositions,
    requestMeta: meta,
    relationshipMeta,
  };
}

export const projectMentorshipService = {
  async expireRequests() {
    const due = await getPrisma().mentorshipRequest.findMany({ where: { status: "PENDING", expiresAt: { lte: new Date() } }, select: { projectId: true }, distinct: ["projectId"], take: 50 });
    for (const row of due) await getPrisma().$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${row.projectId}::uuid FOR UPDATE`;
      const p = await tx.project.findUnique({ where: { id: row.projectId } });
      if (p) await expireInProject(tx, p);
    });
    await dispatchMentorshipNotifications();
  },
  async list(projectInput: string, actorInput: string, query: AcademicSearch = {}) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await this.expireRequests(); return collection(a, query, p);
  },
  async requestDetail(projectInput: string, requestId: string, actorInput: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const db = getPrisma();
    const row = await db.mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    if (row.mentorUserId !== a.id) await assertTeam(p, a.id);
    const presented = (await present([row], [], a.id, db)).requests[0]!;
    const isPrincipal = p.ownerId === a.id || row.mentorUserId === a.id;

    const versionIds = await invitationVersionIds(db, row, p.ownerId);
    const chain = await db.mentorshipRequest.findMany({ where: { id: { in: versionIds } }, orderBy: [{ proposalVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
    const orderedChain = [...chain].reverse();
    const chainIds = chain.map(item => item.id);

    const [
      messages,
      accessForChain,
      linkedRelationship,
      mentorUserRow,
      mentorProfileRow,
      roleActivities,
    ] = await Promise.all([
      isPrincipal
        ? db.mentorshipRequestMessage.findMany({
          where: { requestId: { in: chainIds }, projectId: p.id, authorId: { in: [p.ownerId, row.mentorUserId] } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 30,
        })
        : Promise.resolve([]),
      db.mentorAccess.findMany({
        where: { requestId: { in: chainIds } },
        select: { id: true, requestId: true, preset: true, permissions: true },
      }),
      row.status === "ACCEPTED"
        ? db.mentorRelationship.findFirst({
          where: { projectId: p.id, sourceRequestId: row.id },
          orderBy: { startedAt: "desc" },
        })
        : Promise.resolve(null),
      db.user.findUnique({ where: { id: row.mentorUserId }, select: { isActive: true, accountStatus: true, emailVerifiedAt: true } }),
      db.academicProfile.findUnique({ where: { userId: row.mentorUserId }, select: { academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } }),
      row.status === "ACCEPTED"
        ? db.projectActivity.findMany({
          where: { projectId: p.id, type: "MENTOR_ROLES_APPLIED" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 30,
          select: { id: true, actorId: true, metadata: true, createdAt: true },
        })
        : Promise.resolve([]),
    ]);

    const currentAccessRow = accessForChain.find(acc => acc.requestId === row.id);
    const [accessEvents, sharedResourceRows, assignedReviewCount] = await Promise.all([
      currentAccessRow
        ? db.mentorAccessEvent.findMany({
          where: { accessId: currentAccessRow.id },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 50,
          select: { id: true, type: true, actorId: true, details: true, createdAt: true },
        })
        : Promise.resolve([]),
      isPrincipal && currentAccessRow && presented.accessPolicy?.effective
        ? db.mentorResourceShare.findMany({
          where: { accessId: currentAccessRow.id, revokedAt: null },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 25,
          select: { title: true },
        })
        : Promise.resolve([]),
      isPrincipal && currentAccessRow && presented.accessPolicy?.effective
        ? db.reviewerAssignment.count({
          where: { mentorAccessId: currentAccessRow.id, status: { in: ["assigned", "accepted"] } },
        })
        : Promise.resolve(0),
    ]);

    const actorIdsToLoad = [
      p.ownerId,
      row.mentorUserId,
      ...chain.map(c => c.requestedBy),
      ...(linkedRelationship?.endedById ? [linkedRelationship.endedById] : []),
      ...roleActivities.flatMap(act => (act.actorId ? [act.actorId] : [])),
      ...accessEvents.map(ev => ev.actorId),
    ];
    const peopleRows = await db.user.findMany({
      where: { id: { in: [...new Set(actorIdsToLoad)] } },
      select: { id: true, legacyMongoId: true, fullName: true },
    });
    const nameMap = new Map(peopleRows.map(u => [u.id, u.fullName]));
    const accessMap = new Map(accessForChain.map(acc => [acc.requestId, acc]));

    const currentRelationship = linkedRelationship
      ? {
        id: linkedRelationship.id,
        status: linkedRelationship.status as MentorRelationship["status"],
        mentorRole: linkedRelationship.mentorRole as MentorRole,
        startedAt: linkedRelationship.startedAt.toISOString(),
        ...(linkedRelationship.endedAt ? { endedAt: linkedRelationship.endedAt.toISOString() } : {}),
        ...(isPrincipal && linkedRelationship.endReason ? { endReason: linkedRelationship.endReason } : {}),
        accessEffective: Boolean(presented.accessPolicy?.effective && linkedRelationship.status === "ACTIVE"),
        accessExpiresAt: presented.accessPolicy?.expiresAt ?? null,
        accessRevokedAt: presented.accessPolicy?.revokedAt ?? null,
      }
      : undefined;

    const initialAccessEvent =
      accessEvents.find(ev => ev.type === "ACCESS_ACCEPTED") ??
      accessEvents.find(ev => ev.type === "ACCESS_PROPOSED");
    const terms = readRequestMentoringTerms(row);
    const initialAgreement = buildInitialAgreement(row, terms, initialAccessEvent);
    const initialAccessSource = initialAgreement?.initialAccess
      ? initialAccessEvent?.type === "ACCESS_ACCEPTED"
        ? "ACCEPTED_REVISION"
        : "ORIGINAL_REQUEST_RECORD"
      : "UNAVAILABLE";
    const provenance = computeMentorshipProvenance(row, terms, initialAccessSource);
    const mentorEligible = isVerifiedLecturer(mentorUserRow, mentorProfileRow) && (await mailboxPolicyForUser(row.mentorUserId, db)).primaryTrusted;
    const currentAccess = buildCurrentAccessSummary({
      requestStatus: row.status as MentorshipRequestStatus,
      relationship: linkedRelationship,
      accessPolicy: presented.accessPolicy,
      mentorEligible,
      isPrincipal,
      sharedResourceTitles: sharedResourceRows.map(s => s.title.trim()).filter(Boolean),
      assignedReviewCount,
    });

    const messageStats = isPrincipal ? await db.mentorshipRequestMessage.aggregate({
      where: { requestId: { in: chainIds }, projectId: p.id, authorId: { in: [p.ownerId, row.mentorUserId] } },
      _count: { _all: true }, _min: { createdAt: true },
    }) : null;
    const messageTotal = messageStats?._count._all ?? 0;
    const timeline = buildMentorshipTimeline({
      chain: orderedChain.map(entry => ({
        ...entry,
        changeSummary: parseTermsSnapshot(entry.termsSnapshot)?.changeSummary,
      })),
      relationship: linkedRelationship,
      roleActivities,
      accessEvents,
      clarificationSummary:
        isPrincipal && messageStats?._min.createdAt
          ? { count: messageTotal, firstAt: messageStats._min.createdAt.toISOString() }
          : undefined,
      nameMap,
      ownerId: p.ownerId,
      isPrincipal,
    });

    const communication = isPrincipal
      ? {
        messageCount: messageTotal,
        canView: true,
        canSend: Boolean(presented.actions.clarify),
        ...(row.status !== "PENDING" ? { readOnlyReason: "TERMINAL_REQUEST" as const } : {}),
      }
      : {
        messageCount: 0,
        canView: false,
        canSend: false,
        readOnlyReason: "UNAUTHORIZED" as const,
      };

    if (!isPrincipal) {
      return {
        ...presented,
        ...(currentRelationship ? { currentRelationship } : {}),
        ...(initialAgreement ? { initialAgreement } : {}),
        provenance,
        currentAccess,
        timeline,
        communication,
      };
    }

    const publicAuthorIds = new Map(peopleRows.map(user => [user.id, publicDatabaseId(user)]));
    const clarificationMessages = [...messages].reverse().map(msg => ({
      id: msg.id,
      requestId: msg.requestId,
      authorId: publicAuthorIds.get(msg.authorId) ?? msg.authorId,
      authorName: nameMap.get(msg.authorId) ?? "Participant",
      authorRole: (msg.authorId === row.mentorUserId ? "LECTURER" : "OWNER") as "OWNER" | "LECTURER",
      body: msg.body,
      createdAt: msg.createdAt.toISOString(),
    }));
    const revisionHistory = orderedChain.map(entry => {
      const entryTerms = parseTermsSnapshot(entry.termsSnapshot);
      const entryAccess = accessMap.get(entry.id);
      return {
        id: entry.id,
        proposalVersion: entry.proposalVersion,
        direction: entry.direction as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT",
        mentorRole: entry.mentorRole as MentorRole,
        status: entry.status as MentorshipRequestStatus,
        requestedByName: nameMap.get(entry.requestedBy),
        ...(entryTerms?.changeSummary ? { changeSummary: entryTerms.changeSummary } : {}),
        ...(entryTerms?.supportAreas?.length ? { supportAreas: entryTerms.supportAreas } : {}),
        ...(entryTerms?.availability ? { availability: entryTerms.availability } : {}),
        ...(entryAccess ? { accessPreset: entryAccess.preset as import("@trend/shared-types").MentorPreset, accessPermissionCount: entryAccess.permissions.length } : {}),
        createdAt: entry.createdAt.toISOString(),
      };
    });
    return {
      ...presented,
      ...(currentRelationship ? { currentRelationship } : {}),
      ...(initialAgreement ? { initialAgreement } : {}),
      provenance,
      currentAccess,
      timeline,
      communication,
      clarificationCount: messageTotal,
      clarificationMessages,
      revisionHistory,
    };
  },
  async mine(actorInput: string, query: AcademicSearch = {}) { const a = await actor(actorInput); await this.expireRequests(); return collection(a, query); },
  async preferences(
    actorInput: string,
    input?: {
      acceptingMentorships?: boolean;
      emailEnabled?: boolean;
      locale?: "en" | "vi";
      maxActiveProjects?: number | null;
      externalGroupCount?: number | null;
      supportTypes?: ResearchSupportType[];
      preferredTopics?: string[];
      preferredRoles?: ("PRIMARY" | "SECONDARY")[];
      expectedFrequency?: string;
      expectedDuration?: string;
      communicationMode?: string;
      note?: string;
    },
  ) {
    const a = await actor(actorInput), db = getPrisma();
    const profile = input ? await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${a.id}::uuid FOR UPDATE`;
      await actor(a.id, tx);
      if (input.acceptingMentorships) await assertVerifiedLecturer(tx, a.id);
      const live = await tx.academicProfile.findUnique({ where: { userId: a.id } });
      if (!live) throw AppError.notFound("Academic profile not found");
      const availability = (live.supportAvailability && typeof live.supportAvailability === "object" && !Array.isArray(live.supportAvailability)
        ? live.supportAvailability
        : {}) as Record<string, unknown>;
      const nextAvailability: Record<string, unknown> = { ...availability };
      let availabilityChanged = false;
      if (input.acceptingMentorships !== undefined) { nextAvailability.enabled = input.acceptingMentorships; availabilityChanged = true; }
      if (input.maxActiveProjects !== undefined) { nextAvailability.maxActiveProjects = input.maxActiveProjects; availabilityChanged = true; }
      if (input.externalGroupCount !== undefined) { nextAvailability.externalGroupCount = input.externalGroupCount; availabilityChanged = true; }
      if (input.supportTypes !== undefined) { nextAvailability.types = [...new Set(input.supportTypes)]; availabilityChanged = true; }
      if (input.preferredTopics !== undefined) { nextAvailability.preferredTopics = [...new Set(input.preferredTopics.map(t => t.trim()).filter(Boolean))].slice(0, 12); availabilityChanged = true; }
      if (input.expectedFrequency !== undefined) { nextAvailability.expectedFrequency = input.expectedFrequency.trim() || undefined; availabilityChanged = true; }
      if (input.expectedDuration !== undefined) { nextAvailability.expectedDuration = input.expectedDuration.trim() || undefined; availabilityChanged = true; }
      if (input.communicationMode !== undefined) { nextAvailability.communicationMode = input.communicationMode.trim() || undefined; availabilityChanged = true; }
      if (input.note !== undefined) { nextAvailability.note = input.note.trim() || undefined; availabilityChanged = true; }
      if (availabilityChanged) {
        nextAvailability.updatedAt = new Date().toISOString();
      }
      // Note: lowering maxActiveProjects never removes existing active mentored projects.
      return tx.academicProfile.update({
        where: { userId: a.id }, data: {
          ...(availabilityChanged ? { supportAvailability: nextAvailability as Prisma.InputJsonObject } : {}),
          ...(input.emailEnabled !== undefined ? { mentorshipEmailEnabled: input.emailEnabled } : {}),
          ...(input.locale ? { notificationLocale: input.locale } : {}),
        },
      });
    }) : await db.academicProfile.findUnique({ where: { userId: a.id } });
    const canEnable = isVerifiedLecturer(a, profile) && (await mailboxPolicyForUser(a.id, db)).primaryTrusted;
    const support = (profile?.supportAvailability && typeof profile.supportAvailability === "object" && !Array.isArray(profile.supportAvailability)
      ? profile.supportAvailability
      : {}) as {
        enabled?: boolean; maxActiveProjects?: number | null; externalGroupCount?: number | null; updatedAt?: string;
        types?: ResearchSupportType[]; preferredTopics?: string[]; preferredRoles?: ("PRIMARY" | "SECONDARY")[];
        expectedFrequency?: string; expectedDuration?: string; communicationMode?: string; note?: string;
      };
    const privacy = (profile?.privacySettings && typeof profile.privacySettings === "object" && !Array.isArray(profile.privacySettings)
      ? profile.privacySettings
      : {}) as Record<string, unknown>;
    const normalizedExpertise = normalizeAcademicExpertise({
      expertiseAreas: profile?.expertiseAreas ?? [],
      researchSpecializations: profile?.researchSpecializations ?? [],
      skills: profile?.skills ?? [],
      researchMethods: Array.isArray(privacy.researchMethods) ? privacy.researchMethods.filter((v): v is string => typeof v === "string") : [],
    });
    const activeRelationships = await db.mentorRelationship.findMany({
      where: { mentorUserId: a.id, status: "ACTIVE" },
      select: { projectId: true },
    });
    const activeRelProjectIds = [...new Set(activeRelationships.map(r => r.projectId))];
    const liveActiveProjects = activeRelProjectIds.length
      ? await db.project.findMany({
        where: { id: { in: activeRelProjectIds }, deletedAt: null },
        select: { id: true },
      })
      : [];
    const activeProjectCount = liveActiveProjects.length;
    const maxActiveProjects = typeof support.maxActiveProjects === "number" && Number.isInteger(support.maxActiveProjects) && support.maxActiveProjects > 0
      ? support.maxActiveProjects
      : null;
    const externalGroupCount = typeof support.externalGroupCount === "number" && Number.isInteger(support.externalGroupCount) && support.externalGroupCount >= 0
      ? support.externalGroupCount
      : null;
    const remainingSlots = maxActiveProjects !== null ? Math.max(0, maxActiveProjects - activeProjectCount) : null;
    const capacityReached = maxActiveProjects !== null && activeProjectCount >= maxActiveProjects;
    const acceptingMentorships = canEnable && support.enabled === true;
    const effectiveAcceptingMentorships = acceptingMentorships && !capacityReached;
    return {
      acceptingMentorships,
      effectiveAcceptingMentorships,
      capacityReached,
      canEnable, emailEnabled: profile?.mentorshipEmailEnabled ?? true, locale: profile?.notificationLocale ?? "en",
      maxActiveProjects,
      externalGroupCount,
      activeProjectCount,
      remainingSlots,
      capacityUpdatedAt: typeof support.updatedAt === "string" ? support.updatedAt : undefined,
      supportTypes: Array.isArray(support.types) ? support.types : [],
      preferredTopics: Array.isArray(support.preferredTopics) ? support.preferredTopics : [],
      preferredRoles: [],
      ...(typeof support.expectedFrequency === "string" && support.expectedFrequency ? { expectedFrequency: support.expectedFrequency } : {}),
      ...(typeof support.expectedDuration === "string" && support.expectedDuration ? { expectedDuration: support.expectedDuration } : {}),
      ...(typeof support.communicationMode === "string" && support.communicationMode ? { communicationMode: support.communicationMode } : {}),
      ...(typeof support.note === "string" && support.note ? { note: support.note } : {}),
      researchMethods: normalizedExpertise.researchMethods,
      emailDelivery: {
        status: env.EMAIL_DELIVERY_MODE !== "smtp" ? "NOT_CONFIGURED" as const
          : /\.(?:test|invalid|localhost)$/i.test(a.email.split("@")[1] ?? "") ? "TEST_ADDRESS" as const : "READY" as const,
        recipient: a.email,
      },
    };
  },
  async availableMentors(actorInput: string, query: AcademicSearch = {}) {
    const owner = await actor(actorInput);
    return mentorshipDiscoveryService.mentors(null, owner, query);
  },
  async mentors(projectInput: string, actorInput: string, query: AcademicSearch = {}) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertTeam(p, a.id); assertOpenProject(p);
    const owner = await getPrisma().user.findUniqueOrThrow({ where: { id: p.ownerId } });
    return mentorshipDiscoveryService.mentors(p, owner, query);
  },
  async mentorEvidence(projectInput: string, actorInput: string, mentorInput: string, locale: "vi" | "en" = "vi") {
    const [p, a, mentor] = await Promise.all([project(projectInput), actor(actorInput), actor(mentorInput)]);
    await assertTeam(p, a.id); assertOpenProject(p);
    const db = getPrisma();
    const profile = await assertAcceptingNewMentorships(db, mentor.id);
    if (!["PUBLIC", "MEMBERS_ONLY"].includes(profile.profileVisibility) || !profile.showInResearcherSearch) throw AppError.notFound("Mentor profile is not available for discovery");

    const baseTopics = [...new Set([...(readResearchClassification(p.researchClassification)?.nodes.map(node => node.name) ?? []), p.researchField ?? "", ...p.researchAreas, ...p.mentorshipResearchAreas, ...p.mentorshipExpertise].filter(Boolean))];
    const [legacyEvidence, plan, pubMap, activeRels, pendingReq, projectActiveRel, completedCount, projectMentors] = await Promise.all([
      lecturerMatchEvidence(mentor.id, a.id, { topics: baseTopics, methodologies: p.mentorshipMethodologies, needs: p.mentorshipNeeds }, { areas: [], methodologies: [], capabilities: [] }, true),
      db.researchPlan.findUnique({ where: { projectId: p.id }, select: { approach: true, problem: true, objectives: true, questions: true, scope: true, methodology: true, searchStrategy: true } }),
      batchLoadLecturerPublications([mentor.id], { includeEmbeddings: true, maxPapersPerLecturer: 12 }),
      db.mentorRelationship.findMany({ where: { mentorUserId: mentor.id, status: "ACTIVE" }, select: { projectId: true } }),
      db.mentorshipRequest.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { direction: true } }),
      db.mentorRelationship.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "ACTIVE" }, select: { id: true } }),
      db.mentorRelationship.count({ where: { mentorUserId: mentor.id, status: "ENDED" } }),
      db.mentorRelationship.findMany({ where: { projectId: p.id, status: "ACTIVE" }, select: { mentorUserId: true, sourceRequestId: true } }),
    ]);
    const activeRequests = projectMentors.length ? await db.mentorshipRequest.findMany({ where: { id: { in: projectMentors.map(relation => relation.sourceRequestId) } }, select: { id: true, termsSnapshot: true, acceptedScope: true } }) : [];
    const currentNeeds = parseMentorshipProfile(p.mentorshipProfile).researchSupportNeeds;
    const confirmationsFor = (requestId: string) => coveredResearchNeedIds(
      readRequestMentoringTerms(activeRequests.find(request => request.id === requestId)), currentNeeds,
    );
    const coveredNeedIdsByActiveMentors = [...new Set(projectMentors.flatMap(relation => confirmationsFor(relation.sourceRequestId)))];
    const confirmedNeedIds = projectMentors.filter(relation => relation.mentorUserId === mentor.id).flatMap(relation => confirmationsFor(relation.sourceRequestId));

    const otherActiveProjectIds = [...new Set(activeRels.map(r => r.projectId))];
    const liveActiveProjectCount = otherActiveProjectIds.length
      ? await db.project.count({ where: { id: { in: otherActiveProjectIds }, deletedAt: null } })
      : 0;

    const privacy = (profile.privacySettings && typeof profile.privacySettings === "object" && !Array.isArray(profile.privacySettings)
      ? profile.privacySettings
      : {}) as Record<string, unknown>;
    const expertiseVisible = !privacy.expertise || ["PUBLIC", "REGISTERED_USERS"].includes(String(privacy.expertise));
    const interestsVisible = !privacy.researchInterests || ["PUBLIC", "REGISTERED_USERS"].includes(String(privacy.researchInterests));
    const supportObj = (profile.supportAvailability && typeof profile.supportAvailability === "object" && !Array.isArray(profile.supportAvailability)
      ? profile.supportAvailability
      : {}) as Record<string, unknown>;
    const supportTypes = Array.isArray(supportObj.types) ? supportObj.types.filter((s): s is ResearchSupportType => typeof s === "string") : [];
    const preferredTopics = Array.isArray(supportObj.preferredTopics) ? supportObj.preferredTopics.filter((s): s is string => typeof s === "string") : [];
    const preferredTopicIds = Array.isArray(supportObj.preferredTopicIds) ? supportObj.preferredTopicIds.filter((s): s is string => typeof s === "string") : [];
    const maxActiveProjects = typeof supportObj.maxActiveProjects === "number" && Number.isInteger(supportObj.maxActiveProjects) && supportObj.maxActiveProjects > 0
      ? supportObj.maxActiveProjects
      : null;
    const researchMethods = expertiseVisible && Array.isArray(privacy.researchMethods)
      ? privacy.researchMethods.filter((s): s is string => typeof s === "string")
      : [];

    const ctx = buildAuthorizedNeedsContext(p, plan, locale);
    const effectiveNeeds = matchableResearchNeeds(ctx, locale);
    const candidatePubs = pubMap.get(mentor.id) ?? [];
    const projectQueryEmbedding = candidatePubs.some(pub => Boolean(pub.embedding?.length))
      ? await tryEmbedQueryText(ctx.combinedText.slice(0, 1200))
      : null;

    const scored = evaluateCandidateRecommendation(
      {
        projectId: p.id,
        publicProjectId: publicDatabaseId(p),
        stage: ctx.stage,
        classification: readResearchClassification(p.researchClassification),
        wantedTerms: baseTopics,
        wantedMethods: p.mentorshipMethodologies,
        wantedSupportTypes: (p.mentorshipSupportTypes ?? []) as ResearchSupportType[],
        needs: effectiveNeeds,
        coveredNeedIdsByActiveMentors,
        hasSufficientContext: ctx.contextSummary.completeness !== "SPARSE",
        locale,
      },
      {
        lecturerId: mentor.id,
        publicId: publicDatabaseId(mentor),
        fullName: mentor.fullName,
        institutionName: mentor.institution ?? undefined,
        positionTitle: profile.positionTitle ?? undefined,
        verifiedLecturer: true,
        profileVisible: legacyEvidence.profileVisible,
        acceptingNew: supportObj.enabled === true,
        activeProjectCount: liveActiveProjectCount,
        maxActiveProjects,
        completedMentorshipCount: completedCount,
        ...(projectActiveRel ? { mentorshipStatus: "ACTIVE" as const } : pendingReq ? { mentorshipStatus: "PENDING" as const, pendingRequestDirection: pendingReq.direction as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT" } : {}),
        classification: expertiseVisible ? readResearchClassification(profile.researchClassification) : undefined,
        expertiseAreas: expertiseVisible ? profile.expertiseAreas : [],
        researchSpecializations: expertiseVisible ? profile.researchSpecializations : [],
        skills: expertiseVisible ? profile.skills : [],
        researchMethods,
        researchKeywords: expertiseVisible ? profile.researchKeywords : [],
        researchInterests: interestsVisible ? mentor.researchInterests : [],
        supportTypes,
        preferredTopics,
        preferredTopicIds,
        publications: candidatePubs,
        confirmedNeedIds,
      },
      { projectQueryEmbedding },
    );

    const enrichedPublications = scored.publicationEvidence.length > 0
      ? scored.publicationEvidence.map(pub => ({
        paperId: pub.paperId,
        title: pub.title,
        year: pub.year,
        authors: pub.authors,
        venue: pub.venue,
        doi: pub.doi,
        source: pub.source,
        href: pub.href,
        matchedTerms: pub.matchedTerms,
        relatedNeedIds: pub.relatedNeedIds,
        evidenceScope: pub.evidenceScope,
        evidenceExcerpt: pub.evidenceExcerpt,
        explanation: pub.explanation,
        attribution: pub.attributionStatus,
      }))
      : legacyEvidence.publications;

    const sourceGapIds = Array.isArray(plan?.questions) ? plan.questions.flatMap(question => question && typeof question === "object" && !Array.isArray(question) && typeof question.sourceGapId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(question.sourceGapId) ? [question.sourceGapId] : []).slice(0, 8) : [];
    const [researchGaps, librarySources] = await Promise.all([
      sourceGapIds.length ? db.researchGap.findMany({ where: { id: { in: sourceGapIds }, projectId: p.id, status: "active" }, select: { id: true, title: true, description: true, assessmentStatus: true, validationStatus: true, version: true }, take: 8, orderBy: { id: "asc" } }) : [],
      db.projectPaper.findMany({ where: { projectId: p.id, screeningStatus: "INCLUDED" }, select: { paperId: true }, take: 8, orderBy: { paperId: "asc" } }),
    ]);
    const projectLiterature = librarySources.length ? await db.paper.findMany({ where: { id: { in: librarySources.map(item => item.paperId) }, dataStatus: "active" }, select: { id: true, title: true, publicationYear: true }, orderBy: { id: "asc" } }) : [];
    const authorizedProfile = {
      expertiseAreas: expertiseVisible ? profile.expertiseAreas : [],
      researchSpecializations: expertiseVisible ? profile.researchSpecializations : [],
      researchInterests: interestsVisible ? mentor.researchInterests : [],
      skills: expertiseVisible ? profile.skills : [], researchMethods,
      researchKeywords: expertiseVisible ? profile.researchKeywords : [], supportTypes,
      expectedFrequency: typeof supportObj.expectedFrequency === "string" ? supportObj.expectedFrequency : undefined,
      expectedDuration: typeof supportObj.expectedDuration === "string" ? supportObj.expectedDuration : undefined,
      communicationMode: typeof supportObj.communicationMode === "string" ? supportObj.communicationMode : undefined,
    };
    const assessmentContext = {
      mentor: {
        name: mentor.fullName, position: profile.positionTitle ?? undefined, institution: mentor.institution ?? undefined,
        supportTypes, conditions: [supportObj.expectedFrequency, supportObj.expectedDuration, supportObj.communicationMode].filter((value): value is string => typeof value === "string")
      },
      researchGaps: researchGaps.map(gap => ({ ...gap, title: gap.title.slice(0, 200), description: gap.description.slice(0, 500) })),
      literature: projectLiterature.map(paper => ({ paperId: paper.id, title: paper.title.slice(0, 240), year: paper.publicationYear ?? undefined, scope: "TITLE" as const })),
      researchQuestions: [...(ctx.profile.researchQuestions ?? []), ...(Array.isArray(ctx.plan?.questions) ? ctx.plan.questions.flatMap(question => typeof question === "string" ? [question] : question && typeof question === "object" && !Array.isArray(question) && typeof question.text === "string" ? [question.text] : []) : [])].slice(0, 8),
      scope: ctx.plan?.scope || undefined,
      title: ctx.project.title, stage: ctx.stage, researchContext: ctx.combinedText,
      problem: ctx.plan?.problem || ctx.profile.researchProblem,
      objectives: ctx.plan?.objectives.length ? ctx.plan.objectives : ctx.profile.researchObjectives,
      methodology: ctx.plan?.methodology || p.mentorshipMethodologies.map(researchContextText).filter(Boolean).join("; "),
      needs: effectiveNeeds.filter(need => scored.recommendation.needs.some(n => n.needId === need.id)).map(need => ({
        id: need.id, description: researchContextText(need.description), status: need.status, source: need.source,
        relatedTerms: need.relatedTerms, uncertainty: need.uncertainty,
      })),
    };
    return {
      ...legacyEvidence,
      profile: authorizedProfile,
      method: "HYBRID_EVIDENCE_V2" as const,
      assessmentContext,
      assessmentContextHash: computeMentorPreparationContextHash(scored, { actorId: a.id, locale, projectContext: assessmentContext }),
      publications: [...enrichedPublications, ...candidatePubs.filter(pub => !enrichedPublications.some(item => item.paperId && item.paperId === pub.paperId || item.title === pub.title)).map(pub => ({
        paperId: pub.paperId, title: pub.title, year: pub.year ?? undefined, authors: pub.authors, venue: pub.venue ?? undefined,
        source: pub.source, href: safeEvidenceLink(pub.href ?? (pub.doi ? `https://doi.org/${pub.doi}` : undefined)),
        matchedTerms: [], relatedNeedIds: [], evidenceScope: "METADATA" as const, attribution: pub.attributionStatus,
      }))].slice(0, 12),
      recommendation: scored.recommendation,
      evidenceItems: scored.evidenceItems,
      publicationEvidence: scored.publicationEvidence,
      missingReasons: scored.recommendation.uncertainties,
      canGenerateAiExplanation: p.aiDataPolicy !== "DISABLED",
      ...(p.aiDataPolicy === "DISABLED"
        ? { aiExplanationDisabledReason: locale === "vi" ? "Chính sách AI của dự án đang tắt xử lý AI." : "Project AI policy disables AI processing." }
        : {}),
    };
  },
  async getResearchNeeds(projectInput: string, actorInput: string, locale: "vi" | "en" = "vi") {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertTeam(p, a.id);
    return researchNeedsAnalysisService.getCurrentNeeds(p.id, a.id, locale);
  },
  async analyzeResearchNeeds(projectInput: string, actorInput: string, input: import("zod").infer<typeof analyzeResearchNeedsInputSchema>) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertTeam(p, a.id);
    assertOpenProject(p);
    return researchNeedsAnalysisService.analyze(p, a.id, input);
  },
  async saveResearchNeeds(projectInput: string, actorInput: string, input: import("zod").infer<typeof saveResearchNeedsInputSchema>) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    return researchNeedsAnalysisService.saveConfirmedNeeds(p.id, a.id, input);
  },
  async savedMentorAssessment(projectInput: string, actorInput: string, mentorInput: string, locale: "vi" | "en" = "vi") {
    const [p, a, m] = await Promise.all([project(projectInput), actor(actorInput), actor(mentorInput)]);
    const detail = await this.mentorEvidence(p.id, a.id, m.id, locale);
    const result = await mentorAssessmentService.read({ projectId: p.id, actorId: a.id, mentorId: m.id, locale, contextHash: detail.assessmentContextHash, allowed: detail.canGenerateAiExplanation });
    const latest = await this.mentorEvidence(p.id, a.id, m.id, locale);
    if (!latest.canGenerateAiExplanation || latest.assessmentContextHash !== detail.assessmentContextHash) return { status: "STALE" as const, cost: result.cost, contextHash: latest.assessmentContextHash };
    return result;
  },
  async analyzeMentorAssessment(projectInput: string, actorInput: string, mentorInput: string, input: { locale?: "vi" | "en"; requestKey: string; regenerate?: boolean; contextHash?: string }) {
    const [p, a, m] = await Promise.all([project(projectInput), actor(actorInput), actor(mentorInput)]);
    const locale = input.locale ?? "vi";
    const recheck = async () => {
      const detail = await this.mentorEvidence(p.id, a.id, m.id, locale);
      return { projectId: p.id, actorId: a.id, mentorId: m.id, locale, contextHash: detail.assessmentContextHash, allowed: detail.canGenerateAiExplanation };
    };
    const context = await recheck();
    if (input.contextHash && input.contextHash !== context.contextHash) throw AppError.conflict("Research context changed. Reload before analyzing.");
    return mentorAssessmentService.analyze(context, input, generationKey => this.explainMentorRecommendation(p.id, a.id, m.id, locale, generationKey), recheck);
  },
  async explainMentorRecommendation(projectInput: string, actorInput: string, mentorInput: string, locale: "vi" | "en" = "vi", generationKey?: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const evidence = await this.mentorEvidence(p.id, a.id, mentorInput, locale);
    if (!evidence.recommendation) {
      throw AppError.notFound("Mentor recommendation context unavailable");
    }
    const analysis = await generateValidatedMentorExplanation(
      {
        lecturerId: evidence.recommendation.lecturerId,
        internalScore: 0,
        dimensionScores: { topicTaxonomy: 0, publicationEvidence: 0, declaredSupport: 0, methodology: 0, researchStage: 0, semantic: null },
        recommendation: evidence.recommendation,
        evidenceItems: evidence.evidenceItems ?? [],
        publicationEvidence: evidence.publicationEvidence ?? [],
      },
      { actorId: a.id, aiPolicyAllowed: evidence.canGenerateAiExplanation !== false, locale, projectContext: evidence.assessmentContext, generationKey },
    );
    // Recheck access and material source changes after the external call, including cached responses.
    const current = await this.mentorEvidence(p.id, a.id, mentorInput, locale);
    if (current.assessmentContextHash !== evidence.assessmentContextHash || current.canGenerateAiExplanation === false) {
      return {
        ...analysis, source: "DETERMINISTIC_TEMPLATE" as const, summary: "", needNotes: [], evidenceNotes: [], discussionQuestions: [], provisionalScope: undefined, researchProfile: undefined, invitationDraft: undefined,
        contextHash: current.assessmentContextHash, fallbackReason: locale === "vi" ? "Căn cứ đã thay đổi. Hãy tải lại trước khi phân tích." : "Evidence changed. Reload before analyzing."
      };
    }
    return analysis;
  },
  async suggestions(projectInput: string, actorInput: string, query: AcademicSearch & { scope?: MentorSuggestionScope } = {}) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertTeam(p, a.id);
    const db = getPrisma();
    const scope: MentorSuggestionScope = query.scope ?? "pending";
    const where: Prisma.MentorSuggestionWhereInput = {
      projectId: p.id,
      ...(scope === "pending"
        ? { status: "PENDING" }
        : scope === "mine"
          ? { suggestedBy: a.id }
          : scope === "history"
            ? { status: { not: "PENDING" } }
            : {}),
    };
    const [total, pendingCount, totalCount, mineCount, minePendingCount] = await Promise.all([
      db.mentorSuggestion.count({ where }),
      db.mentorSuggestion.count({ where: { projectId: p.id, status: "PENDING" } }),
      db.mentorSuggestion.count({ where: { projectId: p.id } }),
      db.mentorSuggestion.count({ where: { projectId: p.id, suggestedBy: a.id } }),
      db.mentorSuggestion.count({ where: { projectId: p.id, suggestedBy: a.id, status: "PENDING" } }),
    ]);
    const meta = pageMeta(total, query);
    const rows = await db.mentorSuggestion.findMany({
      where,
      orderBy: scope === "all"
        ? [{ status: "desc" }, { createdAt: "desc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "asc" }],
      take: meta.pageSize,
      skip: (meta.page - 1) * meta.pageSize,
    });
    if (!rows.length) {
      return { items: [], meta, counts: { pending: pendingCount, total: totalCount, mine: mineCount, minePending: minePendingCount } };
    }
    const userIds = [...new Set(rows.flatMap(r => [r.mentorUserId, r.suggestedBy, ...(r.resolvedBy ? [r.resolvedBy] : [])]))];
    const mentorIds = [...new Set(rows.map(r => r.mentorUserId))];
    const requestIds = [...new Set(rows.map(r => r.requestId).filter((id): id is string => Boolean(id)))];
    const [users, profiles, activePlan, pendingRequests, activeRelationships, linkedRequests, dismissActivities, liveMentorActiveCounts] = await Promise.all([
      db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true, institution: true, isActive: true, emailVerifiedAt: true, accountStatus: true } }),
      db.academicProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true, profileVisibility: true, positionTitle: true, expertiseAreas: true, privacySettings: true, supportAvailability: true, avatarStorageKey: true, avatarUpdatedAt: true } }),
      db.mentorInvitationPlan.findFirst({ where: { projectId: p.id, status: "ACTIVE" } }),
      db.mentorshipRequest.findMany({ where: { projectId: p.id, mentorUserId: { in: mentorIds }, status: "PENDING" }, select: { id: true, mentorUserId: true } }),
      db.mentorRelationship.findMany({ where: { projectId: p.id, mentorUserId: { in: mentorIds }, status: "ACTIVE" }, select: { sourceRequestId: true, mentorUserId: true } }),
      requestIds.length ? db.mentorshipRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, status: true } }) : Promise.resolve([]),
      db.projectActivity.findMany({ where: { projectId: p.id, type: "MENTORSHIP_SUGGESTION_DISMISSED", entityId: { in: rows.filter(r => r.status === "DISMISSED").map(r => r.id) } }, orderBy: { createdAt: "desc" } }),
      mentorIds.length
        ? db.$queryRaw<Array<{ mentor_user_id: string; cnt: number }>>(Prisma.sql`
            SELECT mr.mentor_user_id::text, COUNT(DISTINCT mr.project_id)::int AS cnt
            FROM mentor_relationships mr
            JOIN projects pr ON pr.id = mr.project_id AND pr.deleted_at IS NULL
            WHERE mr.mentor_user_id = ANY(${mentorIds}::uuid[]) AND mr.status = 'ACTIVE'
            GROUP BY mr.mentor_user_id
          `)
        : Promise.resolve([]),
    ]);
    const activePlanCandidates = activePlan
      ? await db.mentorCandidate.findMany({ where: { planId: activePlan.id, status: { not: "REMOVED" } } })
      : [];
    const mailbox = await mailboxPolicyForUsers(users.map(user => user.id), db);
    const userMap = new Map(users.map(u => [u.id, u]));
    const profileMap = new Map(profiles.map(ap => [ap.userId, ap]));
    const planCandidates = new Map(activePlanCandidates.map(c => [c.mentorUserId, c]));
    const pendingReqSet = new Set(pendingRequests.map(r => r.mentorUserId));
    const activeRelSet = new Set(activeRelationships.map(r => r.mentorUserId));
    const liveActiveCountMap = new Map(liveMentorActiveCounts.map(item => [item.mentor_user_id, item.cnt]));
    const linkedReqMap = new Map(linkedRequests.map(r => [r.id, r.status as MentorshipRequestStatus]));
    const dismissReasonMap = new Map<string, string>();
    for (const act of dismissActivities) {
      if (act.entityId && !dismissReasonMap.has(act.entityId)) {
        const metaObj = act.metadata as { reason?: unknown } | null;
        if (typeof metaObj?.reason === "string" && metaObj.reason.trim()) dismissReasonMap.set(act.entityId, metaObj.reason.trim());
      }
    }
    const person = (id: string) => mentorshipPerson(userMap.get(id), profileMap.get(id), id, a.id);
    return {
      items: rows.map(r => {
        const mentorProfile = profileMap.get(r.mentorUserId);
        const mentorUserRow = userMap.get(r.mentorUserId);
        const privacy = (mentorProfile?.privacySettings as Record<string, unknown> | null) ?? null;
        const expertiseVisible = !privacy || ["PUBLIC", "REGISTERED_USERS", undefined].includes(privacy.expertise as string | undefined);
        const planCandidate = planCandidates.get(r.mentorUserId);
        const maxActiveProjects = readMaxActiveProjects(mentorProfile?.supportAvailability);
        const mentorActiveCount = liveActiveCountMap.get(r.mentorUserId) ?? 0;
        const capacityReached = maxActiveProjects !== null && mentorActiveCount >= maxActiveProjects;
        const verifiedAvailable = Boolean(mailbox.get(r.mentorUserId)?.primaryTrusted)
          && isVerifiedLecturer(mentorUserRow ?? null, mentorProfile ?? null)
          && (mentorProfile?.supportAvailability as { enabled?: boolean } | null)?.enabled === true
          && !capacityReached;
        return {
          id: r.id,
          projectId: publicDatabaseId(p),
          mentorUser: person(r.mentorUserId),
          suggestedBy: person(r.suggestedBy),
          message: r.message,
          status: r.status as MentorSuggestionStatus,
          createdAt: r.createdAt.toISOString(),
          ...(expertiseVisible && mentorProfile?.expertiseAreas?.length ? { expertiseAreas: mentorProfile.expertiseAreas } : {}),
          acceptingMentorships: verifiedAvailable,
          ...(r.resolvedAt ? { resolvedAt: r.resolvedAt.toISOString() } : {}),
          ...(r.resolvedBy ? { resolvedBy: person(r.resolvedBy) } : {}),
          ...(r.requestId || pendingReqSet.has(r.mentorUserId) || activeRelSet.has(r.mentorUserId) ? { requestId: pendingRequests.find(item => item.mentorUserId === r.mentorUserId)?.id ?? activeRelationships.find(item => item.mentorUserId === r.mentorUserId)?.sourceRequestId ?? r.requestId ?? undefined, requestStatus: pendingReqSet.has(r.mentorUserId) ? "PENDING" as const : activeRelSet.has(r.mentorUserId) ? "ACCEPTED" as const : linkedReqMap.get(r.requestId!) } : {}),
          ...(planCandidate ? { inRecruitmentPlan: true, plannedRole: planCandidate.mentorRole as MentorRole } : { inRecruitmentPlan: false }),
          hasPendingRequest: pendingReqSet.has(r.mentorUserId),
          hasActiveRelationship: activeRelSet.has(r.mentorUserId),
          ...(dismissReasonMap.has(r.id) ? { dismissReason: dismissReasonMap.get(r.id) } : {}),
        };
      }),
      meta,
      counts: { pending: pendingCount, total: totalCount, mine: mineCount, minePending: minePendingCount },
    };
  },
  async suggest(projectInput: string, actorInput: string, input: { mentorUserId: string; message: string }) {
    const [p, a, mentor] = await Promise.all([project(projectInput), actor(actorInput), actor(input.mentorUserId)]);
    const result = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, mentor.id, p.ownerId]); const live = await project(p.id, tx); await actor(a.id, tx); await assertTeam(live, a.id, tx); assertOpenProject(live);
      if (live.ownerId === a.id) throw AppError.badRequest("The owner can invite a mentor directly");
      const mentorProfile = await assertAcceptingNewMentorships(tx, mentor.id);
      await assertMentorHasCapacity(tx, mentor.id, { excludeProjectId: p.id, supportAvailability: mentorProfile.supportAvailability });
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: mentor.id } } });
      if (mentor.id === live.ownerId || member?.status === "ACTIVE") throw AppError.conflict("Project members cannot also become the project's academic mentor");
      if (await tx.mentorSuggestion.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING" } }) || await tx.mentorshipRequest.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING" } }) || await tx.mentorRelationship.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "ACTIVE" } })) throw AppError.conflict("A suggestion, pending request or active mentorship already exists");
      if (!input.message.trim() || input.message.trim().length > 1000) throw AppError.badRequest("Explain the suggestion in 1–1000 characters");
      if (await tx.mentorSuggestion.count({ where: { projectId: p.id, status: "PENDING" } }) >= 30) throw AppError.conflict("Review existing mentor suggestions first");
      const row = await tx.mentorSuggestion.create({ data: { projectId: p.id, mentorUserId: mentor.id, suggestedBy: a.id, message: input.message.trim() } });
      await record(tx, live, a.id, "MENTORSHIP_SUGGESTED", row.id);
      await mentorshipNotification(tx, {
        event: "MENTORSHIP_SUGGESTED",
        recordId: row.id,
        projectId: p.id,
        projectTitle: live.title,
        actorId: a.id,
        recipients: [live.ownerId],
        text: notificationText("mentorship.suggested_detail", { actor: a.fullName, mentor: mentor.fullName, project: live.title }),
      });
      return { id: row.id };
    });
    await dispatchMentorshipNotifications(); return result;
  },
  async dismissSuggestion(projectInput: string, suggestionId: string, actorInput: string, reason?: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const trimmedReason = reason?.trim();
    const result = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id]); const live = await assertAcademicRelationshipManager(p.id, a.id, tx); assertOpenProject(live);
      const row = await tx.mentorSuggestion.findFirst({ where: { id: suggestionId, projectId: p.id } });
      if (!row) throw AppError.notFound("Mentor suggestion not found");
      if (row.status === "DISMISSED") return { id: row.id, notify: false };
      if (row.status !== "PENDING") throw AppError.conflict("This suggestion has already been handled");
      const mentorUser = await tx.user.findUnique({ where: { id: row.mentorUserId }, select: { fullName: true } });
      await tx.mentorSuggestion.update({ where: { id: row.id }, data: { status: "DISMISSED", resolvedBy: a.id, resolvedAt: new Date() } });
      await record(tx, live, a.id, "MENTORSHIP_SUGGESTION_DISMISSED", row.id, trimmedReason ? { reason: trimmedReason } : {});
      if (row.suggestedBy !== a.id) {
        const mentorName = mentorUser?.fullName ?? "giảng viên";
        await mentorshipNotification(tx, {
          event: "MENTORSHIP_SUGGESTION_DISMISSED",
          recordId: row.id,
          projectId: p.id,
          projectTitle: live.title,
          actorId: a.id,
          recipients: [row.suggestedBy],
          text: trimmedReason
            ? notificationText("mentorship.suggestion_dismissed_with_note", { mentor: mentorName, project: live.title, note: trimmedReason })
            : notificationText("mentorship.suggestion_dismissed_detail", { mentor: mentorName, project: live.title }),
        });
      }
      return { id: row.id, notify: row.suggestedBy !== a.id };
    });
    if (result.notify) await dispatchMentorshipNotifications();
    return { id: result.id };
  },
  async discovery(actorInput: string, query: AcademicSearch = {}) {
    const a = await actor(actorInput), profile = await assertAcceptingNewMentorships(getPrisma(), a.id);
    return mentorshipDiscoveryService.opportunities(a, profile, query);
  },
  async opportunityDossier(projectInput: string, actorInput: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const db = getPrisma();
    const lecturerProfile = await assertVerifiedLecturer(db, a.id);
    const [existingReq, existingRel, activeMember] = await Promise.all([
      db.mentorshipRequest.findFirst({ where: { projectId: p.id, mentorUserId: a.id, status: "PENDING" }, select: { id: true } }),
      db.mentorRelationship.findFirst({ where: { projectId: p.id, mentorUserId: a.id, status: "ACTIVE" }, select: { id: true } }),
      db.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: a.id } }, select: { status: true } }),
    ]);
    if (p.ownerId === a.id || activeMember?.status === "ACTIVE") {
      throw AppError.forbidden("Project members cannot view lecturer discovery dossiers as external mentors");
    }
    const hasRelationshipContext = Boolean(existingReq || existingRel);
    if (!hasRelationshipContext) {
      if (p.mentorshipDiscovery !== "SEEKING_MENTOR" || ["ARCHIVED", "COMPLETED"].includes(p.status)) {
        throw AppError.notFound("Research team dossier is not open for mentor discovery");
      }
      await actor(p.ownerId, db);
    }
    const dossier = await buildResearchTeamDossier(db, p, previewToken(p), { viewerUserId: a.id });
    if (dossier.viewerState?.canPropose) {
      const max = readMaxActiveProjects(lecturerProfile.supportAvailability);
      const count = max === null ? 0 : await countLiveActiveMentoredProjects(db, a.id, p.id);
      const accepting = (lecturerProfile.supportAvailability as { enabled?: boolean } | null)?.enabled === true;
      if (!accepting || (max !== null && count >= max)) {
        dossier.viewerState = { canPropose: false, blockedReason: !accepting ? "MENTOR_NOT_ACCEPTING" : "MENTOR_CAPACITY_REACHED" };
      }
    }
    return dossier;
  },
  async previewTeamDossier(projectInput: string, actorInput: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const db = getPrisma();
    await assertTeam(p, a.id, db);
    if (p.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    return buildResearchTeamDossier(db, p, previewToken(p), { isOwnerPreview: true });
  },
  async myProfileConsent(projectInput: string, actorInput: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    return getMyMemberConsent(getPrisma(), p, a.id);
  },
  async updateMyProfileConsent(projectInput: string, actorInput: string, rawInput: unknown) {
    const input = memberMentorshipConsentSchema.parse(rawInput);
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    return getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id]);
      const live = await project(p.id, tx);
      await assertTeam(live, a.id, tx);
      assertOpenProject(live);
      const now = new Date();
      await tx.projectMember.upsert({
        where: { projectId_userId: { projectId: live.id, userId: a.id } },
        create: {
          projectId: live.id,
          userId: a.id,
          role: live.ownerId === a.id ? "OWNER" : "MEMBER",
          status: "ACTIVE",
          mentorshipProfileShared: input.shared,
          mentorshipRoleNote: input.roleNote?.trim() || null,
          mentorshipConsentUpdatedAt: now,
        },
        update: {
          mentorshipProfileShared: input.shared,
          ...(input.roleNote !== undefined ? { mentorshipRoleNote: input.roleNote.trim() || null } : {}),
          mentorshipConsentUpdatedAt: now,
        },
      });
      await record(tx, live, a.id, "MENTOR_DISCOVERY_UPDATED", live.id, { memberConsentChanged: true, shared: input.shared });
      return getMyMemberConsent(tx, live, a.id);
    });
  },
  async topicSuggestions(projectInput: string, actorInput: string, input: { authorized: true; expectedVersion: number } | { jobId: string }) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertAcademicRelationshipManager(p.id, a.id);
    if ("jobId" in input) return mentorshipTopicSuggestions.status(p.id, a.id, input.jobId);
    if (input.authorized !== true) throw AppError.forbidden("Authorize sharing the approved research brief first");
    if (input.expectedVersion !== p.version) throw AppError.conflict("Save and review the latest approved introduction first");
    const result = await mentorshipTopicSuggestions.start(p.id, a.id, input.expectedVersion);
    await record(getPrisma(), p, a.id, "MENTOR_CLASSIFICATION_REQUESTED", p.id, { provider: "OPENALEX", approvedVersion: p.version });
    return result;
  },
  async settings(
    projectInput: string,
    actorInput: string,
    input?: {
      researchNeeds?: import("zod").infer<typeof discoveryNeedsSchema>;
      supportTypes?: ResearchSupportType[];
      researchClassification?: import("@trend/shared-types").ResearchClassificationInput;
      discovery: "CLOSED" | "SEEKING_MENTOR";
      summary: string;
      expertise: string[];
      researchAreas?: string[];
      mentoringNeeds?: string;
      methodologies?: string[];
      mentorshipProfile?: MentorRecruitmentProfile;
      expectedVersion?: number;
    },
  ) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    await assertAcademicRelationshipManager(p.id, a.id);
    const db = getPrisma();
    const ap = await db.academicProfile.findUnique({ where: { userId: a.id } });
    const invitationSender = mentorshipPerson(a, ap, a.id);
    if (!input) {
      const parsedProfile = parseMentorshipProfile(p.mentorshipProfile);
      const [teamCounts, invitationContext, dossierDefaults, memberConsentSummary, sharedFilesRaw] = await Promise.all([
        mentorshipTeamCounts([p], db),
        buildMentorInvitationContext(db, p, a.id),
        buildDossierDefaults(db, p),
        loadMemberConsentSummary(db, p),
        parsedProfile.sharedAttachmentIds?.length
          ? db.mentorshipAttachment.findMany({ where: { id: { in: parsedProfile.sharedAttachmentIds }, projectId: p.id, uploadedById: p.ownerId }, select: attachmentFields })
          : Promise.resolve([]),
      ]);
      return {
        ...mentorshipPreview(p, teamCounts.get(p.id)),
        researchClassification: readResearchClassification(p.researchClassification),
        sharedResearchClassification: readResearchClassification(p.mentorshipClassification) ?? null,
        projectResearchStage: p.researchStage ?? undefined,
        projectResearchField: p.researchField ?? undefined,
        projectResearchAreas: p.researchAreas,
        previewToken: previewToken(p),
        version: p.version,
        invitationSender,
        invitationContext,
        dossierDefaults,
        mentorshipProfile: parsedProfile,
        sharedAttachments: sharedFilesRaw.map(invitationAttachmentDto),
        memberConsentSummary,
        invitationDefaults: { researchField: invitationContext.researchField, summary: researchContextText(p.mentorshipSummary).slice(0, 2000), keywords: invitationContext.details?.topics ?? [] },
      };
    }
    return db.$transaction(async tx => {
      await locks(tx, p.id, [a.id]); const live = await assertAcademicRelationshipManager(p.id, a.id, tx); assertOpenProject(live);
      if (input.expectedVersion !== undefined && input.expectedVersion !== live.version) throw AppError.conflict("Project settings changed. Refresh before saving again");
      if (input.discovery === "SEEKING_MENTOR" && !isMentorDiscoveryBrief(input.summary)) throw AppError.badRequest("Add a safe summary before opening discovery");
      const classification = input.researchClassification ? await resolveResearchClassification(input.researchClassification, tx) : undefined;
      let nextMentorshipProfile: Prisma.InputJsonValue | undefined;
      if (input.researchNeeds && input.expectedVersion === undefined) throw AppError.badRequest("A project version is required to update research needs");
      if (input.mentorshipProfile !== undefined || input.researchNeeds) {
        const parsedInput = mentorRecruitmentProfileInputSchema.parse(input.mentorshipProfile ?? {});
        const existingProfile = parseMentorshipProfile(live.mentorshipProfile);
        if (parsedInput.sharedAttachmentIds?.length) {
          await invitationFiles(tx, live.id, a.id, parsedInput.sharedAttachmentIds);
        }
        const prospectiveAccess = parsedInput.prospectiveAccess === undefined
          ? existingProfile.prospectiveAccess ?? null
          : parsedInput.prospectiveAccess === null
            ? null
            : normalizeProspectiveAccessForSave(parsedInput.prospectiveAccess, a.id);
        const mergedProfile: MentorRecruitmentProfile = {
          ...existingProfile,
          ...parsedInput,
          ...(prospectiveAccess ? { prospectiveAccess } : { prospectiveAccess: null }),
        };
        if (!prospectiveAccess) delete mergedProfile.prospectiveAccess;
        const nextProfile = input.researchNeeds
          ? mergeConfirmedResearchNeeds(mergedProfile, discoveryNeedsSchema.parse(input.researchNeeds)).mergedProfile
          : mergedProfile;
        nextMentorshipProfile = JSON.parse(JSON.stringify(nextProfile)) as Prisma.InputJsonValue;
      }
      const updated = await tx.project.update({
        where: { id: p.id },
        data: {
          ...(classification ? { mentorshipClassification: classification as never } : {}),
          ...(nextMentorshipProfile !== undefined ? { mentorshipProfile: nextMentorshipProfile } : {}),
          mentorshipSupportTypes: input.supportTypes,
          mentorshipMethodologies: input.methodologies,
          mentorshipDiscovery: input.discovery,
          mentorshipSummary: input.summary,
          mentorshipExpertise: input.expertise,
          mentorshipResearchAreas: input.researchAreas,
          mentorshipNeeds: input.mentoringNeeds,
          version: { increment: 1 },
        },
      });
      await record(tx, live, a.id, "MENTOR_DISCOVERY_UPDATED", p.id, {
        discovery: input.discovery,
        ...(input.researchNeeds ? { researchNeedsUpdated: true, confirmedCount: input.researchNeeds.needs.filter(need => need.status === "CONFIRMED").length } : {}),
      });
      const parsedUpdatedProfile = parseMentorshipProfile(updated.mentorshipProfile);
      const sharedFilesRaw = parsedUpdatedProfile.sharedAttachmentIds?.length
        ? await tx.mentorshipAttachment.findMany({ where: { id: { in: parsedUpdatedProfile.sharedAttachmentIds }, projectId: updated.id, uploadedById: updated.ownerId }, select: attachmentFields })
        : [];
      return {
        ...mentorshipPreview(updated, (await mentorshipTeamCounts([updated], tx)).get(updated.id)),
        researchClassification: readResearchClassification(updated.researchClassification),
        sharedResearchClassification: readResearchClassification(updated.mentorshipClassification) ?? null,
        projectResearchStage: updated.researchStage ?? undefined,
        projectResearchField: updated.researchField ?? undefined,
        projectResearchAreas: updated.researchAreas,
        previewToken: previewToken(updated),
        version: updated.version,
        invitationSender,
        invitationContext: await buildMentorInvitationContext(tx, updated, a.id),
        dossierDefaults: await buildDossierDefaults(tx, updated),
        mentorshipProfile: parsedUpdatedProfile,
        sharedAttachments: sharedFilesRaw.map(invitationAttachmentDto),
        memberConsentSummary: await loadMemberConsentSummary(tx, updated),
      };
    });
  },
  async previewDossier(projectInput: string, actorInput: string, input: { mentorUserId: string; message?: string; mentorRole?: MentorRole; access?: MentorPolicyInput; dossier?: InvitationDossierInput }) {
    const [p, a, mentor] = await Promise.all([project(projectInput), actor(actorInput), actor(input.mentorUserId)]);
    await assertAcademicRelationshipManager(p.id, a.id);
    assertOpenProject(p);
    return buildInvitationDossier(getPrisma(), {
      project: p,
      representativeUserId: a.id,
      mentorUserId: mentor.id,
      viewerId: mentor.id,
      message: input.message ?? "",
      mentorRole: "UNASSIGNED",
      access: input.access,
      dossier: input.dossier,
    });
  },
  async request(p: string, a: string, input: RequestInput & { mentorUserId: string }) { return this.create(p, a, input, "PROJECT_TO_LECTURER"); },
  async offer(p: string, a: string, input: RequestInput) { return mentorshipApplicationsService.legacyOffer(p, a, { ...input, mentorRole: input.mentorRole === "UNASSIGNED" ? undefined : input.mentorRole }); },
  /** Flow A — Lecturer submits a formal version-bound proposal against Owner's approved prospective access policy. */
  async propose(projectInput: string, actorInput: string, rawInput: unknown) {
    if (rawInput && typeof rawInput === "object" && "access" in (rawInput as Record<string, unknown>)) {
      throw AppError.forbidden("Lecturers cannot grant or self-configure project access permissions");
    }
    const input = formalMentorshipProposalSchema.parse(rawInput);
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, p.ownerId]);
      const live = await project(p.id, tx);
      await actor(a.id, tx);
      await actor(live.ownerId, tx);

      const previous = await tx.mentorshipRequest.findUnique({
        where: { requestedBy_idempotencyKey: { requestedBy: a.id, idempotencyKey: input.idempotencyKey } },
      });
      if (previous) {
        const prevTerms = parseTermsSnapshot(previous.termsSnapshot);
        if (
          previous.projectId !== p.id ||
          previous.mentorUserId !== a.id ||
          previous.direction !== "LECTURER_TO_PROJECT" ||
          (previous.mentorRole !== "UNASSIGNED" && previous.mentorRole !== input.mentorRole) ||
          previous.message !== input.message.trim() ||
          prevTerms?.prospectivePolicyHash !== input.expectedPolicyHash ||
          !isDeepStrictEqual(prevTerms?.supportAreas ?? [], input.supportAreas) ||
          !isDeepStrictEqual(prevTerms?.availability ?? {}, input.availability ?? {}) ||
          !isDeepStrictEqual(prevTerms?.needConfirmations ?? [], canonicalSpecificConfirmations(input.needConfirmations ?? [], prevTerms?.sharedNeeds ?? []))
        ) {
          throw AppError.conflict("Idempotency key was already used for a different proposal");
        }
        return previous;
      }

      assertOpenProject(live);
      if (live.mentorshipDiscovery !== "SEEKING_MENTOR" || !isMentorDiscoveryBrief(live.mentorshipSummary ?? "")) {
        throw AppError.conflict("This project is not currently open to mentorship proposals");
      }
      const profile = await assertAcceptingNewMentorships(tx, a.id);
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: a.id } } });
      if (live.ownerId === a.id || member?.status === "ACTIVE") {
        throw AppError.forbidden("Project members cannot propose themselves as academic mentor");
      }

      // Check lecturer's own active capacity limit before sending a formal proposal
      const rawCap = (profile.supportAvailability as { maxActiveProjects?: unknown } | null)?.maxActiveProjects;
      if (typeof rawCap === "number" && Number.isInteger(rawCap) && rawCap > 0) {
        const activeMentorRels = await tx.mentorRelationship.findMany({ where: { mentorUserId: a.id, status: "ACTIVE" }, select: { projectId: true } });
        const otherProjectIds = [...new Set(activeMentorRels.map(r => r.projectId).filter(pid => pid !== p.id))];
        const distinctOther = otherProjectIds.length ? await tx.project.count({ where: { id: { in: otherProjectIds }, deletedAt: null } }) : 0;
        if (distinctOther >= rawCap) {
          throw AppError.conflict("Mentorship capacity limit reached. Adjust your mentoring capacity settings before sending a new proposal.");
        }
      }

      // Bind explicit lecturer consent to the exact discovery version and owner-approved prospective access policy
      if (input.expectedDiscoveryVersion !== live.version) {
        throw AppError.conflict("The research team dossier changed. Refresh and review the latest terms before proposing.");
      }
      const parsedProfile = parseMentorshipProfile(live.mentorshipProfile);
      const sharedNeeds = projectSharedResearchNeeds(parsedProfile.researchSupportNeeds);
      const requestedScope = input.needConfirmations ?? [];
      if (!canConfirmSharedMentorScope({ actorId: a.id, mentorUserId: a.id, action: "ACCEPTED", sharedSupportAreas: live.mentorshipSupportTypes,
        sharedNeedScopeIds: sharedNeeds.map(need => need.scopeId), confirmations: requestedScope })) {
        throw AppError.badRequest("The proposal includes a need outside the shared discovery profile");
      }
      const prospectiveAccess = parsedProfile.prospectiveAccess;
      if (!prospectiveAccess) {
        throw AppError.conflict("The project owner has not configured a prospective access policy for direct mentorship proposals yet.");
      }
      if (prospectiveAccess.expiresAt && new Date(prospectiveAccess.expiresAt) <= new Date()) {
        throw AppError.conflict("The project's prospective access policy has expired. Wait for the owner to update it.");
      }
      if (prospectiveAccess.policyHash !== input.expectedPolicyHash) {
        throw AppError.conflict("The prospective access policy changed. Review the updated permissions before confirming.");
      }

      await expireInProject(tx, live);
      const now = new Date();
      // Incoming lecturer proposals do not reserve slots; only require active < 2 (Owner checks remaining slots on accept).
      await assertActiveMentorCapacity(tx, p.id);

      // Cross-direction duplicate & active relationship guard
      const existingPending = await tx.mentorshipRequest.findFirst({
        where: { projectId: p.id, mentorUserId: a.id, status: "PENDING" },
        select: { id: true, direction: true },
      });
      if (existingPending) {
        throw AppError.conflict(
          existingPending.direction === "PROJECT_TO_LECTURER"
            ? "This research team has already invited you. Open the existing invitation to respond."
            : "You already have a pending mentorship proposal for this project.",
        );
      }
      if (await tx.mentorRelationship.findFirst({ where: { projectId: p.id, mentorUserId: a.id, status: "ACTIVE" } })) {
        throw AppError.conflict("An active mentorship relationship already exists with this project");
      }
      const proposeCooldown = mentorshipCooldownWindows(now, env.ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS);
      if (await tx.mentorshipRequest.findFirst({
        where: {
          projectId: p.id,
          mentorUserId: a.id,
          direction: "LECTURER_TO_PROJECT",
          OR: [
            { status: "DECLINED", respondedAt: { gt: proposeCooldown.declineSince } },
            { status: { in: ["CANCELLED", "CANCELED_BY_PROJECT"] }, respondedAt: { gt: proposeCooldown.withdrawSince } },
          ],
        },
      })) {
        throw AppError.conflict("Wait before sending another mentorship proposal to this project");
      }
      if (await tx.mentorshipRequest.count({ where: { requestedBy: a.id, createdAt: { gt: new Date(now.getTime() - 3600000) } } }) >= env.ACADEMIC_RELATIONSHIP_REQUEST_LIMIT) {
        throw AppError.conflict("Mentorship request limit reached; try later");
      }

      const teamCounts = await mentorshipTeamCounts([live], tx);
      const snapshot = JSON.parse(JSON.stringify({
        project: approvedProposalProfile(live, teamCounts.get(live.id)),
        sender: mentorshipPerson(a, profile, a.id),
        previewToken: previewToken(live),
      })) as Prisma.InputJsonValue;

      const termsSnapshot = JSON.parse(JSON.stringify({
        proposalKind: "FORMAL_PROPOSAL",
        supportAreas: input.supportAreas,
        sharedSupportAreas: live.mentorshipSupportTypes,
        ...(sharedNeeds.length ? { sharedNeeds } : {}),
        ...(requestedScope.length ? { needConfirmations: canonicalSpecificConfirmations(requestedScope, sharedNeeds) } : {}),
        ...(input.availability ? { availability: input.availability } : {}),
        prospectivePolicyHash: prospectiveAccess.policyHash,
        prospectivePolicyVersion: live.version,
        consentConfirmedAt: now.toISOString(),
        consentActorId: a.id,
      })) as Prisma.InputJsonValue;

      const created = await tx.mentorshipRequest.create({
        data: {
          projectId: p.id,
          mentorUserId: a.id,
          requestedBy: a.id,
          direction: "LECTURER_TO_PROJECT",
          mentorRole: "UNASSIGNED",
          message: input.message.trim(),
          idempotencyKey: input.idempotencyKey,
          proposalVersion: 1,
          invitationSnapshot: snapshot,
          termsSnapshot,
          createdAt: now,
          expiresAt: null,
        },
      });

      // Initialize pending MentorAccess strictly from Owner's approved prospective policy (NEVER lecturer input).
      await initializeMentorAccess(tx, created, live.ownerId, {
        preset: prospectiveAccess.preset,
        permissions: prospectiveAccess.permissions,
        expiresAt: prospectiveAccess.expiresAt,
      });

      await record(tx, live, a.id, "MENTORSHIP_OFFER_RECEIVED", created.id, {
        proposalVersion: 1,
        mentorRole: "UNASSIGNED",
        prospectivePolicyHash: prospectiveAccess.policyHash ?? null,
      });
      await mentorshipNotification(tx, {
        event: "MENTORSHIP_OFFER_RECEIVED",
        recordId: created.id,
        projectId: p.id,
        projectTitle: live.title,
        actorId: a.id,
        recipients: [live.ownerId],
      });
      return created;
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications();
    return (await present([row], [], a.id)).requests[0]!;
  },
  /** Versioned Counter-Proposal: supersedes the old request and creates v+1 directed to the other party for fresh consent. */
  async counterPropose(projectInput: string, requestId: string, actorInput: string, rawInput: unknown) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    const input = counterProposalSchema.parse(rawInput);

    const created = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, row.mentorUserId, row.requestedBy, p.ownerId]);
      await actor(a.id, tx);
      const liveProject = await project(p.id, tx);
      const live = await tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.id } });

      // Idempotent retry check
      const previousRetry = await tx.mentorshipRequest.findUnique({
        where: { requestedBy_idempotencyKey: { requestedBy: a.id, idempotencyKey: input.idempotencyKey } },
      });
      if (previousRetry) {
        if (previousRetry.previousRequestId !== live.id || previousRetry.projectId !== p.id) {
          throw AppError.conflict("Idempotency key was already used for a different counter-proposal");
        }
        return previousRetry;
      }

      const manager = liveProject.ownerId === a.id, mentor = live.mentorUserId === a.id;
      const receiver = live.direction === "PROJECT_TO_LECTURER" ? mentor : manager;
      if (!receiver) throw AppError.forbidden("Only the current recipient can propose term changes");
      if (mentor && input.access) {
        throw AppError.forbidden("Lecturers cannot directly modify or grant project access permissions");
      }

      const now = new Date();
      if (live.status !== "PENDING" || (live.expiresAt && live.expiresAt <= now)) {
        throw AppError.conflict("This request is no longer pending and cannot be revised");
      }
      if (live.proposalVersion !== input.expectedProposalVersion) {
        throw AppError.conflict("This proposal version has been superseded. Reload the latest version before continuing.");
      }

      assertOpenProject(liveProject);
      await assertVerifiedLecturer(tx, live.mentorUserId);
      if (live.direction === "LECTURER_TO_PROJECT" || mentor) {
        await assertAcceptingNewMentorships(tx, live.mentorUserId);
      }
      await assertMentorHasCapacity(tx, live.mentorUserId, { excludeProjectId: p.id });

      const prevAccess = await tx.mentorAccess.findUnique({ where: { requestId: live.id } });
      let nextPolicy: MentorPolicyInput;
      if (manager && input.access) {
        validateMentorPermissions(input.access.permissions);
        if (input.access.expiresAt && new Date(input.access.expiresAt) <= now) {
          throw AppError.badRequest("Hạn truy cập đề xuất phải nằm trong tương lai");
        }
        nextPolicy = { preset: input.access.preset, permissions: input.access.permissions, expiresAt: input.access.expiresAt };
      } else if (prevAccess && !prevAccess.revokedAt) {
        nextPolicy = {
          preset: prevAccess.preset as import("@trend/shared-types").MentorPreset,
          permissions: prevAccess.permissions as import("@trend/shared-types").MentorPermission[],
          expiresAt: prevAccess.expiresAt ? prevAccess.expiresAt.toISOString() : null,
        };
      } else {
        throw AppError.conflict("An owner-approved access policy is required before proposing changes");
      }

      // 1. Supersede the old version and revoke its draft access so it can never be accepted
      await tx.mentorshipRequest.update({
        where: { id: live.id },
        data: { status: "SUPERSEDED", respondedAt: now, closeReason: "TERMS_COUNTER_PROPOSED" },
      });
      if (prevAccess && !prevAccess.revokedAt) {
        await tx.mentorAccess.update({ where: { id: prevAccess.id }, data: { revokedAt: now, version: { increment: 1 } } });
        await mentorAccessEvent(tx, prevAccess, a.id, "ACCESS_SUPERSEDED", { supersededByActorId: a.id, previousProposalVersion: live.proposalVersion });
      }

      await expireInProject(tx, liveProject);
      const nextDirection = live.direction === "LECTURER_TO_PROJECT" ? "PROJECT_TO_LECTURER" : "LECTURER_TO_PROJECT";
      // 2. Enforce unified capacity: switching to outgoing invitation allocates a slot (active + pendingOutgoing < 2);
      // switching to incoming proposal only requires active < 2.
      if (nextDirection === "PROJECT_TO_LECTURER") {
        await assertInvitationSlotCapacity(tx, p.id);
      } else {
        await assertActiveMentorCapacity(tx, p.id);
      }
      const nextExpiresAt = nextDirection === "PROJECT_TO_LECTURER"
        ? (live.expiresAt ?? new Date(now.getTime() + mentorshipPolicy.expiryDays * 86_400_000))
        : live.expiresAt;
      const nextVersion = live.proposalVersion + 1;
      const actorProfile = await tx.academicProfile.findUnique({ where: { userId: a.id } });
      const teamCounts = await mentorshipTeamCounts([liveProject], tx);
      const previousSnapshot = live.invitationSnapshot as { project?: unknown } | null;
      const snapshot = JSON.parse(JSON.stringify({
        project: previousSnapshot?.project ?? approvedProposalProfile(liveProject, teamCounts.get(liveProject.id)),
        sender: mentorshipPerson(a, actorProfile, a.id),
        previewToken: previewToken(liveProject),
      })) as Prisma.InputJsonValue;

      const termsSnapshot = JSON.parse(JSON.stringify({
        proposalKind: "COUNTER_PROPOSAL",
        supportAreas: input.supportAreas,
        ...(input.availability ? { availability: input.availability } : {}),
        changeSummary: input.changeSummary.trim(),
        ...(input.requestedAccessNote?.trim() ? { requestedAccessNote: input.requestedAccessNote.trim() } : {}),
        consentConfirmedAt: now.toISOString(),
        consentActorId: a.id,
      })) as Prisma.InputJsonValue;

      const nextRow = await tx.mentorshipRequest.create({
        data: {
          projectId: p.id,
          mentorUserId: live.mentorUserId,
          requestedBy: a.id,
          direction: nextDirection,
          mentorRole: "UNASSIGNED",
          message: input.message.trim(),
          idempotencyKey: input.idempotencyKey,
          proposalVersion: nextVersion,
          previousRequestId: live.id,
          applicationId: live.applicationId,
          invitationSnapshot: snapshot,
          termsSnapshot,
          createdAt: now,
          expiresAt: nextExpiresAt,
        },
      });

      await initializeMentorAccess(tx, nextRow, liveProject.ownerId, nextPolicy);
      await record(tx, liveProject, a.id, "MENTORSHIP_TERMS_CHANGED", nextRow.id, {
        previousRequestId: live.id,
        proposalVersion: nextVersion,
        mentorRole: "UNASSIGNED",
        changeSummary: input.changeSummary.trim(),
      });
      await mentorshipNotification(tx, {
        event: "MENTORSHIP_TERMS_CHANGED",
        recordId: nextRow.id,
        projectId: p.id,
        projectTitle: liveProject.title,
        actorId: a.id,
        recipients: [manager ? live.mentorUserId : liveProject.ownerId],
        expiresAt: nextExpiresAt,
      });
      return nextRow;
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications();
    return this.requestDetail(p.id, created.id, a.id);
  },
  async messagePage(projectInput: string, requestId: string, actorInput: string, input: { before?: string; limit?: number } = {}) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const db = getPrisma();
    const row = await db.mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    if (p.ownerId !== a.id && row.mentorUserId !== a.id) throw AppError.forbidden("Private clarification messages are only accessible to the project owner and candidate mentor");
    return invitationMessagePage(db, row, p.ownerId, { ...input, viewerId: a.id });
  },
  async listMessages(projectInput: string, requestId: string, actorInput: string) {
    return (await this.messagePage(projectInput, requestId, actorInput)).items;
  },
  async sendMessage(projectInput: string, requestId: string, actorInput: string, rawInput: unknown) {
    const input = clarificationMessageSchema.parse(rawInput);
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    const created = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, row.mentorUserId, p.ownerId]);
      const actorUser = await actor(a.id, tx);
      const liveProject = await project(p.id, tx);
      const live = await tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.id } });
      const isOwner = liveProject.ownerId === a.id, isMentor = live.mentorUserId === a.id;
      if (!isOwner && !isMentor) {
        throw AppError.forbidden("Private clarification messages are only accessible to the project owner and candidate mentor");
      }
      const now = new Date();
      if (live.status !== "PENDING" || (live.expiresAt && live.expiresAt <= now)) {
        throw AppError.conflict("Clarification messages can only be sent while this request is pending");
      }
      const existing = await tx.mentorshipRequestMessage.findUnique({
        where: { requestId_authorId_clientKey: { requestId: live.id, authorId: a.id, clientKey: input.clientKey } },
      });
      if (existing) {
        if (existing.body !== input.body) throw AppError.conflict("Idempotency key was already used for a different message");
        return { msg: existing, authorId: publicDatabaseId(actorUser), authorName: actorUser.fullName, authorRole: (isMentor ? "LECTURER" : "OWNER") as "OWNER" | "LECTURER" };
      }
      if (await tx.mentorshipRequestMessage.count({ where: { requestId: live.id } }) >= 100) {
        throw AppError.conflict("Clarification message limit reached for this request");
      }
      const msg = await tx.mentorshipRequestMessage.create({
        data: { requestId: live.id, projectId: p.id, authorId: a.id, body: input.body, clientKey: input.clientKey },
      });
      await record(tx, liveProject, a.id, "MENTORSHIP_INFO_REQUESTED", live.id, { messageId: msg.id });
      await mentorshipNotification(tx, {
        event: "MENTORSHIP_INFO_REQUESTED",
        recordId: live.id,
        projectId: p.id,
        projectTitle: liveProject.title,
        actorId: a.id,
        recipients: [isMentor ? liveProject.ownerId : live.mentorUserId],
        eventSuffix: msg.id,
      });
      return { msg, authorId: publicDatabaseId(actorUser), authorName: actorUser.fullName, authorRole: (isMentor ? "LECTURER" : "OWNER") as "OWNER" | "LECTURER" };
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications();
    return {
      id: created.msg.id,
      requestId: created.msg.requestId,
      authorId: created.authorId,
      authorName: created.authorName,
      authorRole: created.authorRole,
      body: created.msg.body,
      createdAt: created.msg.createdAt.toISOString(),
    };
  },
  async create(projectInput: string, actorInput: string, input: RequestInput, direction: string) {
    if (direction !== "PROJECT_TO_LECTURER") throw AppError.conflict("Lecturers express interest through the applicant pool");
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const mentor = direction === "PROJECT_TO_LECTURER" ? await actor(input.mentorUserId!) : a;
    const mentorRole = "UNASSIGNED", attachmentIds = input.attachmentIds ?? [];
    if (!["UNASSIGNED", "PRIMARY", "SECONDARY"].includes(mentorRole)) throw AppError.badRequest("Invalid mentor role");
    const row = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, mentor.id, p.ownerId]); const live = await project(p.id, tx); await actor(a.id, tx);
      if (input.idempotencyKey) {
        const previous = await tx.mentorshipRequest.findUnique({ where: { requestedBy_idempotencyKey: { requestedBy: a.id, idempotencyKey: input.idempotencyKey } } });
        if (previous) {
          const linked = await tx.mentorshipRequestAttachment.findMany({ where: { requestId: previous.id } });
          if (previous.projectId !== p.id || previous.mentorUserId !== mentor.id || previous.direction !== direction || previous.applicationId !== (input.applicationId ?? null) || (input.candidateId && previous.candidateId !== input.candidateId) || (previous.mentorRole !== mentorRole && previous.mentorRole !== input.mentorRole) || previous.message !== input.message.trim() || JSON.stringify(linked.map(l => l.attachmentId).sort()) !== JSON.stringify([...attachmentIds].sort())) throw AppError.conflict("Idempotency key was already used for a different request");
          const oldAccess = await tx.mentorAccess.findUnique({ where: { requestId: previous.id } });
          const proposal = oldAccess ? await tx.mentorAccessEvent.findFirst({ where: { accessId: oldAccess.id, type: "ACCESS_PROPOSED" }, orderBy: { createdAt: "asc" } }) : null;
          if (!isDeepStrictEqual((proposal?.details as { initialInput?: unknown } | undefined)?.initialInput ?? null, input.access ?? null)) throw AppError.conflict("Quyền trong lời mời đã khác yêu cầu gốc");
          if (direction === "PROJECT_TO_LECTURER") await assertAcademicRelationshipManager(p.id, a.id, tx);
          const prevDossierConfig = (previous.invitationSnapshot as { dossierConfig?: unknown } | null)?.dossierConfig ?? {};
          if (!isDeepStrictEqual(prevDossierConfig, input.dossier ?? {})) throw AppError.conflict("Hồ sơ lời mời đã khác yêu cầu gốc");
          return previous;
        }
      }
      if (direction === "PROJECT_TO_LECTURER") await assertAcademicRelationshipManager(p.id, a.id, tx);
      else {
        if (input.access || input.dossier) throw AppError.forbidden("Chỉ chủ dự án được cấu hình quyền mời cố vấn");
        // Recheck the discovery eligibility when an offer is sent from a stale preview or directly by ID.
        await actor(live.ownerId, tx);
        if (live.mentorshipDiscovery !== "SEEKING_MENTOR") throw AppError.forbidden("This project is not seeking mentorship offers");
      }
      assertOpenProject(live);
      const mentorProfile = await assertAcceptingNewMentorships(tx, mentor.id);
      await assertMentorHasCapacity(tx, mentor.id, { excludeProjectId: p.id, supportAvailability: mentorProfile.supportAvailability });
      const briefContext = input.dossier?.presentation === "BRIEF" ? await buildMentorInvitationContext(tx, live, a.id) : undefined;
      const approvedPreviewToken = briefContext
        ? (input.dossier?.shareProjectDetails ? briefContext.detailsToken : briefContext.token)
        : previewToken(live);
      if ((briefContext || input.expectedPreviewToken) && input.expectedPreviewToken !== approvedPreviewToken) throw AppError.conflict("The shared project introduction changed. Review it before sending again.");
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: mentor.id } } });
      if (live.ownerId === mentor.id || member?.status === "ACTIVE") throw AppError.conflict("Project members cannot also become the project's academic mentor");
      if ((!input.message?.trim() && !attachmentIds.length) || input.message.trim().length > 1000) throw AppError.badRequest("Add a message or an attachment to your invitation");
      await expireInProject(tx, live); const now = new Date();
      await assertInvitationSlotCapacity(tx, p.id);
      if (direction === "PROJECT_TO_LECTURER" && input.dossier?.researchSummary !== undefined) {
        const parsed = officialInvitationDossierSchema.safeParse(input.dossier);
        if (!parsed.success || !hasMeaningfulResearchText(input.message)) throw AppError.badRequest("Review the research summary, invitation reason, support needs and sharing consent");
      }
      if (direction === "PROJECT_TO_LECTURER" && input.dossier?.researchSummary === undefined && ((live.mentorshipSummary?.trim().length ?? 0) < 30 || (live.mentorshipSummary?.trim().split(/\s+/).length ?? 0) < 5)) throw AppError.badRequest("Bổ sung tóm tắt nghiên cứu được phép chia sẻ (ít nhất 30 ký tự, 5 từ) trước khi gửi");
      const application = input.applicationId ? await assertApplicationInvitation(tx, input.applicationId, p.id, mentor.id, input.expectedApplicationVersion) : null;
      const candidate = direction === "PROJECT_TO_LECTURER" && input.candidateId ? await prepareMentorCandidate(tx, p.id, live.ownerId, mentor.id, mentorRole, input.candidateId, input.expectedPlanVersion) : null;
      await invitationFiles(tx, p.id, a.id, attachmentIds);
      const existingPairPending = await tx.mentorshipRequest.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING" }, select: { id: true, direction: true } });
      if (existingPairPending) {
        throw AppError.conflict(
          existingPairPending.direction === "LECTURER_TO_PROJECT"
            ? "Giảng viên này đã gửi đề nghị hướng dẫn nhóm của bạn. Xem đề nghị hiện tại để tiếp tục."
            : "A pending request or active mentorship already exists",
        );
      }
      if (await tx.mentorRelationship.findFirst({ where: { projectId: p.id, mentorUserId: mentor.id, status: "ACTIVE" } })) throw AppError.conflict("A pending request or active mentorship already exists");
      const createCooldown = mentorshipCooldownWindows(now, env.ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS);
      if (await tx.mentorshipRequest.findFirst({
        where: {
          projectId: p.id,
          mentorUserId: mentor.id,
          direction,
          OR: [
            { status: "DECLINED", respondedAt: { gt: createCooldown.declineSince } },
            { status: { in: ["CANCELLED", "CANCELED_BY_PROJECT"] }, respondedAt: { gt: createCooldown.withdrawSince } },
          ],
        },
      })) throw AppError.conflict("Wait before sending another mentorship request to this pair");
      if (await tx.mentorshipRequest.count({ where: { requestedBy: a.id, createdAt: { gt: new Date(now.getTime() - 3600000) } } }) >= env.ACADEMIC_RELATIONSHIP_REQUEST_LIMIT) throw AppError.conflict("Mentorship request limit reached; try later");
      const senderProfile = await tx.academicProfile.findUnique({ where: { userId: a.id } });
      const expiresAtDate = direction === "PROJECT_TO_LECTURER"
        ? new Date(now.getTime() + mentorshipPolicy.expiryDays * 86_400_000)
        : null;
      const builtDossier = direction === "PROJECT_TO_LECTURER"
        ? await buildInvitationDossier(tx, {
          project: live,
          representativeUserId: a.id,
          mentorUserId: mentor.id,
          viewerId: mentor.id,
          message: input.message.trim(),
          mentorRole,
          access: input.access,
          dossier: input.dossier,
          briefContext,
          expiresAt: expiresAtDate?.toISOString(),
        })
        : undefined;
      const snapshot = JSON.parse(JSON.stringify({
        project: briefContext && builtDossier ? { id: publicDatabaseId(live), title: briefContext.title, summary: builtDossier.project.abstract, researchField: builtDossier.project.researchField, researchAreas: builtDossier.project.researchAreas, teamMemberCount: briefContext.memberCount, expertise: [], mentoringNeeds: "", stage: live.status } : { ...mentorshipPreview(live, (await mentorshipTeamCounts([live], tx)).get(live.id)), ...(input.dossier?.researchSummary !== undefined ? { summary: input.dossier.researchSummary.trim(), researchField: builtDossier?.project.researchField, researchAreas: builtDossier?.project.researchAreas ?? [] } : {}) },
        sender: briefContext
          ? {
            _id: publicDatabaseId(a),
            fullName: briefContext.senderDisplayName,
            ...(builtDossier?.team.representative && !builtDossier.team.representative.redacted && builtDossier.team.representative.avatarUrl
              ? { avatarUrl: builtDossier.team.representative.avatarUrl }
              : {}),
          }
          : mentorshipPerson(a, senderProfile, a.id),
        previewToken: approvedPreviewToken,
        ...(builtDossier ? { dossierConfig: input.dossier ?? {}, dossier: builtDossier } : {}),
      })) as Prisma.InputJsonValue;
      const request = await tx.mentorshipRequest.create({ data: { projectId: p.id, mentorUserId: mentor.id, requestedBy: a.id, direction, mentorRole, message: input.message.trim(), idempotencyKey: input.idempotencyKey, candidateId: candidate?.id, applicationId: application?.id, invitationSnapshot: snapshot, createdAt: now, expiresAt: expiresAtDate } });
      if (application) {
        const invited = await tx.mentorshipApplication.update({ where: { id: application.id }, data: { status: "INVITED", version: { increment: 1 } } });
        await applicationEvent(tx, invited, a.id, "INVITED", { requestId: request.id });
      }
      if (candidate) {
        await tx.mentorCandidate.update({ where: { id: candidate.id }, data: { status: "INVITED" } });
        await tx.mentorInvitationPlan.update({ where: { id: candidate.planId }, data: { version: { increment: 1 } } });
      }
      await initializeMentorAccess(tx, request, live.ownerId, input.access);
      if (attachmentIds.length) await tx.mentorshipRequestAttachment.createMany({ data: attachmentIds.map(attachmentId => ({ requestId: request.id, attachmentId })) });
      if (direction === "PROJECT_TO_LECTURER") {
        const pendingSuggestions = await tx.mentorSuggestion.findMany({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING" }, select: { id: true, suggestedBy: true } });
        if (pendingSuggestions.length) {
          await tx.mentorSuggestion.updateMany({ where: { projectId: p.id, mentorUserId: mentor.id, status: "PENDING" }, data: { status: "INVITED", requestId: request.id, resolvedBy: a.id, resolvedAt: now } });
          for (const s of pendingSuggestions) {
            if (s.suggestedBy !== a.id) {
              await mentorshipNotification(tx, {
                event: "MENTORSHIP_SUGGESTION_INVITED",
                recordId: s.id,
                projectId: p.id,
                projectTitle: live.title,
                actorId: a.id,
                recipients: [s.suggestedBy],
                text: notificationText("mentorship.suggestion_invited_detail", { mentor: mentor.fullName, project: live.title }),
              });
            }
          }
        }
      }
      const event = direction === "PROJECT_TO_LECTURER" ? "MENTORSHIP_REQUEST_RECEIVED" : "MENTORSHIP_OFFER_RECEIVED";
      await record(tx, live, a.id, event, request.id);
      await mentorshipNotification(tx, {
        event,
        recordId: request.id,
        projectId: p.id,
        projectTitle: live.title,
        actorId: a.id,
        recipients: [direction === "PROJECT_TO_LECTURER" ? mentor.id : live.ownerId],
        expiresAt: expiresAtDate,
      }); return request;
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications(); return (await present([row], [], a.id)).requests[0];
  },
  async respond(projectInput: string, requestId: string, actorInput: string, action: "ACCEPTED" | "DECLINED" | "CANCELLED", note?: string, expectedAccessVersion?: number, expectedPreviewToken?: string, expectedProposalVersion?: number, needConfirmations?: NeedScopeConfirmation[]) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    const updated = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, row.mentorUserId, row.requestedBy, p.ownerId]); await actor(a.id, tx);
      const liveProject = await project(p.id, tx), live = await tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.id } });
      const manager = liveProject.ownerId === a.id, mentor = live.mentorUserId === a.id;
      const sender = live.direction === "PROJECT_TO_LECTURER" ? manager : mentor, receiver = live.direction === "PROJECT_TO_LECTURER" ? mentor : manager;
      if (!(action === "CANCELLED" ? sender : receiver)) throw AppError.forbidden("Only the appropriate relationship party can respond");
      const snapshot = live.invitationSnapshot as {
        project?: { supportTypes?: string[] };
        dossier?: { expectations?: { supportAreas?: string[] }; project?: { details?: import("@trend/shared-types").InvitationProjectDetails } };
      } | null;
      const sharedNeeds = snapshot?.dossier?.project?.details?.sharedNeeds ?? [];
      const counterAreas = parseTermsSnapshot(live.termsSnapshot);
      const sharedSupportAreas = [snapshot?.project?.supportTypes, snapshot?.dossier?.expectations?.supportAreas,
        counterAreas?.proposalKind === "COUNTER_PROPOSAL" ? counterAreas.supportAreas : undefined]
        .flatMap(areas => Array.isArray(areas) ? areas.filter((area): area is string => typeof area === "string") : []);
      if (needConfirmations?.length) {
        if (!canConfirmSharedMentorScope({ actorId: a.id, mentorUserId: live.mentorUserId, action, sharedSupportAreas,
          sharedNeedScopeIds: sharedNeeds.map(need => need.scopeId), confirmations: needConfirmations })) {
          throw AppError.forbidden("Only the invited lecturer can confirm scope shared in this invitation");
        }
      }
      const status = action === "CANCELLED" && manager ? "CANCELED_BY_PROJECT" : action;
      if (live.status === status) return live;
      if (live.status === "SUPERSEDED") throw AppError.conflict("This proposal version has been superseded by a newer revision. Review the latest version instead.");
      if (live.status !== "PENDING" || live.expiresAt && live.expiresAt <= new Date()) throw AppError.conflict("This request has changed or expired");
      if (action === "ACCEPTED") {
        if (expectedProposalVersion !== undefined && live.proposalVersion !== expectedProposalVersion) {
          throw AppError.conflict("The proposal terms version changed. Refresh and review the latest version before accepting.");
        }
        if (expectedPreviewToken && expectedPreviewToken !== ((live.invitationSnapshot as { previewToken?: string } | null)?.previewToken ?? previewToken(liveProject))) throw AppError.conflict("The shared project introduction changed. Review it before accepting.");
        const access = await tx.mentorAccess.findUnique({ where: { requestId: live.id } });
        if (access?.revokedAt || access?.expiresAt && access.expiresAt <= new Date()) throw AppError.conflict("Quyền truy cập đề xuất đã hết hạn hoặc bị thu hồi");
        if (access && (expectedAccessVersion !== undefined ? expectedAccessVersion !== access.version : access.version > 1)) throw AppError.conflict("Quyền đề xuất đã thay đổi. Xem lại lời mời trước khi chấp nhận");
        assertOpenProject(liveProject); await assertVerifiedLecturer(tx, live.mentorUserId);
        const terms = parseTermsSnapshot(live.termsSnapshot);
        if (live.direction === "PROJECT_TO_LECTURER") {
          await actor(live.requestedBy, tx);
          if (live.requestedBy !== liveProject.ownerId) throw AppError.conflict("The requester no longer manages this project");
        } else {
          // Formal lecturer-origin proposal: verify lecturer is still accepting new mentorships and policy was approved by current owner
          if (terms) await assertAcceptingNewMentorships(tx, live.mentorUserId);
          if (access && access.configuredById !== liveProject.ownerId) {
            throw AppError.conflict("Project ownership changed after this proposal's access policy was configured. Propose updated terms to re-confirm.");
          }
        }
        const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: live.mentorUserId } } });
        if (liveProject.ownerId === live.mentorUserId || member?.status === "ACTIVE") throw AppError.conflict("Project members cannot also become the project's academic mentor");
        if (await tx.mentorRelationship.count({ where: { projectId: p.id, mentorUserId: live.mentorUserId, status: "ACTIVE" } })) throw AppError.conflict("Giảng viên đã là người hướng dẫn của dự án.");
        // Release any overdue pending invitations before checking project capacity.
        await expireInProject(tx, liveProject);
        // Accepting an already-pending outgoing invitation converts its reserved pending slot into an active mentor slot.
        // Accepting an incoming lecturer proposal adds a new slot and must respect active + pendingOutgoing < 2.
        if (live.direction === "PROJECT_TO_LECTURER") {
          await assertActiveMentorCapacity(tx, p.id);
        } else {
          await assertInvitationSlotCapacity(tx, p.id);
        }
        // Concurrency-safe mentor capacity check (serialized via FOR NO KEY UPDATE on mentor user row):
        // Enforced only when the mentor explicitly configured a positive maxActiveProjects limit.
        await assertMentorHasCapacity(tx, live.mentorUserId, {
          excludeProjectId: p.id,
          message: "Mentorship capacity limit reached. Adjust your mentoring capacity settings or complete an existing mentorship before accepting another project.",
        });
      }
      const now = new Date(Math.max(Date.now(), live.createdAt.getTime()));
      let acceptedScope: Prisma.InputJsonValue | undefined;
      if (action === "ACCEPTED" && live.direction === "PROJECT_TO_LECTURER" && (needConfirmations?.length || sharedNeeds.length || sharedSupportAreas.length)) {
        acceptedScope = JSON.parse(JSON.stringify({
          proposalKind: "INVITATION", supportAreas: [], consentConfirmedAt: now.toISOString(), consentActorId: a.id,
          ...(sharedNeeds.length ? { sharedNeeds } : {}),
          ...(sharedSupportAreas.length ? { sharedSupportAreas } : {}),
          ...(needConfirmations?.length ? { needConfirmations: canonicalSpecificConfirmations(needConfirmations, sharedNeeds) } : {}),
        })) as Prisma.InputJsonValue;
      }
      const responded = await tx.mentorshipRequest.update({
        where: { id: live.id },
        data: {
          status,
          responseNote: note?.trim(),
          respondedAt: now,
          ...(acceptedScope ? { acceptedScope } : {}),
        },
      });
      await syncApplicationRequest(tx, responded, a.id);
      if ((action === "DECLINED" || action === "CANCELLED") && live.candidateId) {
        await tx.mentorCandidate.updateMany({ where: { id: live.candidateId, status: "INVITED" }, data: { status: "REMOVED" } });
      }
      if (action === "ACCEPTED") {
        // Expired competitors keep their own outcome even between worker sweeps.
        await expireInProject(tx, liveProject);
        await tx.mentorSuggestion.updateMany({ where: { projectId: p.id, mentorUserId: live.mentorUserId, status: "PENDING" }, data: { status: "DISMISSED", resolvedBy: a.id, resolvedAt: now } });
        const relationship = await tx.mentorRelationship.create({ data: { projectId: p.id, mentorUserId: live.mentorUserId, mentorRole: "UNASSIGNED", sourceRequestId: live.id, startedAt: now } });
        const access = await tx.mentorAccess.findUnique({ where: { requestId: live.id } }) ?? await initializeMentorAccess(tx, live, liveProject.ownerId);
        await tx.mentorAccess.update({ where: { id: access.id }, data: { relationshipId: relationship.id, version: { increment: 1 } } });
        await mentorAccessEvent(tx, access, a.id, "ACCESS_ACCEPTED", { relationshipId: relationship.id, acceptedPolicyVersion: access.version, preset: access.preset, permissions: access.permissions, expiresAt: access.expiresAt });
        await record(tx, liveProject, a.id, "MENTOR_JOINED_PROJECT", relationship.id);

      }
      let cancellationEmailStatus: "PENDING" | "SKIPPED" | undefined;
      if (action === "CANCELLED") {
        const recipientId = live.direction === "PROJECT_TO_LECTURER" ? live.mentorUserId : liveProject.ownerId;
        const originalKeys = [
          `MENTORSHIP_REQUEST_RECEIVED:${live.id}:${recipientId}`,
          `MENTORSHIP_TERMS_CHANGED:${live.id}:${recipientId}`,
          `MENTORSHIP_OFFER_RECEIVED:${live.id}:${recipientId}`,
        ];
        // Cancel any unsent PENDING original invitation emails atomically so the worker never sends an obsolete invite.
        await tx.notification.updateMany({
          where: { eventKey: { in: originalKeys }, emailStatus: "PENDING" },
          data: { emailStatus: "SKIPPED" },
        });
        // Send a short withdrawal email only when an original invitation email was already sent or possibly sent (SENT/SENDING/UNCERTAIN).
        const originalEmails = await tx.notification.findMany({
          where: { eventKey: { in: originalKeys } },
          select: { emailStatus: true },
        });
        cancellationEmailStatus = originalEmails.some(row => Boolean(row.emailStatus && ["SENT", "SENDING", "UNCERTAIN"].includes(row.emailStatus)))
          ? "PENDING"
          : "SKIPPED";
      }
      const event: MentorshipEvent = action === "CANCELLED" ? "MENTORSHIP_CANCELLED" : live.direction === "PROJECT_TO_LECTURER" ? (action === "ACCEPTED" ? "MENTORSHIP_REQUEST_ACCEPTED" : "MENTORSHIP_REQUEST_DECLINED") : (action === "ACCEPTED" ? "MENTORSHIP_OFFER_ACCEPTED" : "MENTORSHIP_OFFER_DECLINED");
      await record(tx, liveProject, a.id, event, live.id);
      const acceptedTeam = action === "ACCEPTED" ? (await tx.projectMember.findMany({ where: { projectId: p.id, status: "ACTIVE" }, select: { userId: true } })).map(member => member.userId) : [];
      await mentorshipNotification(tx, {
        event,
        recordId: live.id,
        projectId: p.id,
        projectTitle: liveProject.title,
        actorId: a.id,
        recipients: [...(mentor ? [liveProject.ownerId, live.requestedBy] : [live.mentorUserId]), ...acceptedTeam],
        ...(cancellationEmailStatus ? { emailStatus: cancellationEmailStatus } : {}),
      });
      return tx.mentorshipRequest.findUniqueOrThrow({ where: { id: live.id } });
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications(); return (await present([updated], [], a.id)).requests[0];
  },
  async accept(p: string, r: string, a: string, note?: string, expectedAccessVersion?: number, expectedPreviewToken?: string, expectedProposalVersion?: number, needConfirmations?: NeedScopeConfirmation[]) { return this.respond(p, r, a, "ACCEPTED", note, expectedAccessVersion, expectedPreviewToken, expectedProposalVersion, needConfirmations); },
  async decline(p: string, r: string, a: string, note?: string) { return this.respond(p, r, a, "DECLINED", note); },
  async cancel(p: string, r: string, a: string, note?: string) { return this.respond(p, r, a, "CANCELLED", note); },
  async requestInfo(projectInput: string, requestId: string, actorInput: string, note: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const trimmed = note.trim();
    if (trimmed.length < 5 || trimmed.length > 1000) throw AppError.badRequest("Please describe what information should be clarified (5–1000 characters)");
    const row = await getPrisma().mentorshipRequest.findFirst({ where: { id: requestId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentorship request not found");
    const msgId = randomUUID();
    await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, row.mentorUserId, row.requestedBy, p.ownerId]);
      await actor(a.id, tx);
      const liveProject = await project(p.id, tx);
      const live = await tx.mentorshipRequest.findUniqueOrThrow({ where: { id: row.id } });
      const manager = liveProject.ownerId === a.id, mentor = live.mentorUserId === a.id;
      const receiver = live.direction === "PROJECT_TO_LECTURER" ? mentor : manager;
      if (!receiver) throw AppError.forbidden("Only the recipient can request clarification");
      const now = new Date();
      if (live.status !== "PENDING" || (live.expiresAt && live.expiresAt <= now)) {
        throw AppError.conflict("This request has changed or expired");
      }
      // Persist in mentorship_request_messages so immutable invitation_snapshot trigger stays intact.
      await tx.mentorshipRequestMessage.create({
        data: { requestId: live.id, projectId: p.id, authorId: a.id, body: trimmed, clientKey: msgId },
      });
      await record(tx, liveProject, a.id, "MENTORSHIP_INFO_REQUESTED", live.id, { note: trimmed });
      await mentorshipNotification(tx, {
        event: "MENTORSHIP_INFO_REQUESTED",
        recordId: live.id,
        projectId: p.id,
        projectTitle: liveProject.title,
        actorId: a.id,
        recipients: mentor ? [liveProject.ownerId, live.requestedBy] : [live.mentorUserId],
        eventSuffix: msgId,
      });
    }, { maxWait: 10_000, timeout: 15_000 });
    await dispatchMentorshipNotifications();
    return this.requestDetail(p.id, row.id, a.id);
  },
  async endImpact(projectInput: string, relationshipId: string, actorInput: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().mentorRelationship.findFirst({ where: { id: relationshipId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentor relationship not found");
    return getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id]);
      await actor(a.id, tx);
      const liveProject = await project(p.id, tx);
      const live = await tx.mentorRelationship.findUniqueOrThrow({ where: { id: row.id } });
      if (a.id !== live.mentorUserId && a.id !== liveProject.ownerId) throw AppError.forbidden();
      return buildMentorOffboardingImpact(tx, liveProject.id, live.id, live.mentorUserId);
    });
  },
  async end(projectInput: string, relationshipId: string, actorInput: string, reason?: string) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    const row = await getPrisma().mentorRelationship.findFirst({ where: { id: relationshipId, projectId: p.id } });
    if (!row) throw AppError.notFound("Mentor relationship not found");
    const outcome = await getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id, row.mentorUserId, p.ownerId]);
      await actor(a.id, tx);
      const liveProject = await project(p.id, tx);
      const live = await tx.mentorRelationship.findUniqueOrThrow({ where: { id: row.id } });
      if (a.id !== live.mentorUserId && a.id !== liveProject.ownerId) throw AppError.forbidden();
      const access = await tx.mentorAccess.findUnique({ where: { relationshipId: live.id } });
      return terminateMentorRelationshipTx({
        tx,
        project: liveProject,
        relationship: live,
        access,
        actorId: a.id,
        reason,
      });
    });
    if (!outcome.alreadyEnded) {
      publishMemberRevoked({ projectId: p.id, userId: outcome.relationship.mentorUserId });
    }
    await dispatchMentorshipNotifications();
    const presented = (await present([], [outcome.relationship], a.id)).relationships[0];
    return {
      ...presented,
      offboardingSummary: {
        alreadyEnded: outcome.alreadyEnded,
        cancelledReviewRequestCount: outcome.cancelledReviewRequestCount,
        unassignedTaskCount: outcome.unassignedTaskCount,
        revokedShareCount: outcome.revokedShareCount,
        withdrawnAgreementCount: outcome.withdrawnAgreementCount,
      },
    };
  },
  async workspace(projectInput: string, actorInput: string, note?: string, query: ContextQuery = {}) {
    const [p, a] = await Promise.all([project(projectInput), actor(actorInput)]);
    return getPrisma().$transaction(async tx => {
      await locks(tx, p.id, [a.id]); await actor(a.id, tx);
      const live = await project(p.id, tx), member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: a.id } } });
      const team = live.ownerId === a.id || member?.status === "ACTIVE";
      if (!team) throw AppError.forbidden("Mở không gian cố vấn giới hạn để xem tài nguyên được chia sẻ");
      if (note) {
        if (["ARCHIVED", "COMPLETED"].includes(live.status)) throw AppError.conflict("This project is read-only");
        if (note.trim().length > 2000) throw AppError.badRequest("Guidance is limited to 2000 characters");
        await record(tx, live, a.id, "MENTOR_GUIDANCE", p.id, { note: note.trim(), attribution: team ? "TEAM" : "MENTOR" });
      }
      const guidance = await tx.projectActivity.findMany({ where: { projectId: p.id, type: "MENTOR_GUIDANCE" }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 50 });
      const authors = await tx.user.findMany({ where: { id: { in: guidance.flatMap(i => i.actorId ? [i.actorId] : []) } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } });
      const authorAvatars = await resolveCanonicalAvatarMap(authors, { viewerId: a.id, authenticatedViewer: true, db: tx });
      return {
        project: { ...mentorshipPreview(live), ...(team ? sharedProfileExtras(live) : {}) }, canManage: canManageAcademicRelationships(a.id, live), accessRole: team ? "TEAM" : "MENTOR",
        canProvideFeedback: !["ARCHIVED", "COMPLETED"].includes(live.status),
        guidance: guidance.map(i => {
          const author = authors.find(u => u.id === i.actorId), meta = i.metadata as { note?: string; attribution?: string };
          return {
            id: i.id, author: author ? { _id: publicDatabaseId(author), fullName: author.fullName, avatarUrl: authorAvatars.get(author.id) } : undefined,
            attribution: meta.attribution ?? "TEAM", note: meta.note ?? "", createdAt: i.createdAt.toISOString()
          };
        }),
        context: await mentorshipResearchContext(tx, live, query),
      };
    });
  },
};
