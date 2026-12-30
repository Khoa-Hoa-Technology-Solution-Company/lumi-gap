import { initializePaperScreening } from "../projects/screening-bootstrap.js";
import { withWorkspace } from "../projects/workspace-access.js";
import { recordGapPacket, invalidateSourceAssessments } from "../projects/gap-revision.js";
import { forumCitationOccurrences, forumCitationPaperIds, forumCitationPaperIdPattern, forumCitationToken } from "@trend/shared-types";
import { randomUUID } from "node:crypto";
import type { ForumPostType, ForumSort, UserRole, GapStructuredEvidenceItem } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { logger } from "../../infrastructure/logger.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { auditService } from "../audit/audit.service.js";
import { getActiveCommunityMembership, isCommunityModerator, joinInTx, narrowVisibility } from "../communities/community.service.js";
import { invalidatePersonalizationProfile } from "../personalization/personalization.cache.js";
import { refreshPostTopics, tryLoadTopicContext } from "../personalization/personalization-topics.service.js";
import { normalizeTerm } from "../taxonomy/taxonomy.normalize.js";
import { assertForumPostReadable, filterReportsByPostVisibility, forumPostVisibilitySql, forumPostVisibilityWhere, syncResearchThreadCount } from "./forum-visibility.js";
/** The one visibility rule for research-community posts lives in forum-visibility.ts (shared with modules that cannot import this service). */
export { forumPostVisibilityWhere };
import { resolveForumCategory } from "./forum-category.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { syncUserPoints } from "../auth/points.service.js";
import { closeSiblingReportsInTx } from "./forum-report-closure.js";
import {
  canExposeForumGap,
  canExposeForumProject,
  canShowAcademicIdentity,
  cleanForumText,
  countRawLinks,
  forumBodyHash,
  isAllowedForumUrl,
  isValidForumDoi,
  normalizeForumPostType,
  normalizeForumTags,
} from "./forum.rules.js";
import { structuredEvidenceItems } from "../gaps/structured-evidence.js";
import { findGapCorpusPaper } from "../gaps/gap-corpus.js";
import { forumDiscoveryTags, forumDiscoveryTerms, forumRelatedReason, type ForumDiscoveryReason } from "./forum-discovery.js";
import { env } from "../../config/env.js";
import { allocateForumSlug, FORUM_WRITE_TX_OPTIONS, withSlugRetry } from "./forum-slugs.js";
import { hideCommentInTx, hidePostInTx, latestDate, wasAutoHidden } from "./forum-hide.js";
import { forumModerationService, withoutReportsOnOwnContent } from "./forum-moderation.service.js";
import { assertForumPinCapacity } from "./forum-locks.js";
import { scheduleProjectAutoExtraction } from "../projects/project-auto-extraction.service.js";
export { forumPublicSlug } from "./forum-slugs.js";

type ReferenceInput = { paperId?: string; doi?: string; url?: string; title?: string; authors?: string[]; year?: number };
type ForumReactionName = "LIKE" | "INSIGHTFUL" | "CELEBRATE" | "CURIOUS" | "LOVE" | "LAUGH" | "SURPRISED" | "SAD" | "AGREE" | "DISAGREE";
type ReviewAsEvidenceInput = {
  referenceId: string;
  projectId?: string;
  screeningStatus?: "UNDECIDED" | "INCLUDED" | "EXCLUDED";
  exclusionReason?: string;
  exclusionNote?: string;
  relation?: "SUPPORTING" | "COUNTER" | "RELATED";
  evidenceType?: string;
  excerpt?: string;
  evidenceSelections?: Array<{ evidenceType: string; excerpt: string }>;
  explanation?: string;
  confirmRelation?: boolean;
};
type PostInput = {
  type?: ForumPostType; title: string; content: string; communityId?: string; researchCommunityId?: string; tags?: string[];
  linkedPaperId?: string; linkedResearchGapId?: string; linkedProjectId?: string; references?: ReferenceInput[];
};
type ReferenceRecord = { paperId: string | null; doi: string | null; url: string | null; title: string | null; authors: string[]; year: number | null; verified: boolean; position: number };
type ReportRecord = {
  id: string; legacyMongoId: string | null; reporterId: string; postId: string | null; commentId: string | null;
  communityId: string | null; reason: string; description: string | null; status: string; reviewedById: string | null; escalatedAt: Date | null;
  reviewedAt: Date | null; moderationNote: string | null; createdAt: Date; updatedAt: Date; version: number;
};

const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === "P2002";

function idWhere(value: string): { id: string } | { legacyMongoId: string } {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}

async function resolveUserId(value: string): Promise<string> {
  const row = await getPrisma().user.findUnique({ where: idWhere(value), select: { id: true } });
  if (!row) throw AppError.notFound("User not found");
  return row.id;
}
async function resolveCommunity(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed && (value.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))) throw AppError.badRequest("Invalid community identifier");
  const row = await getPrisma().community.findUnique({ where: parsed ? idWhere(value) : { slug: value }, select: { id: true, legacyMongoId: true, name: true, slug: true, visibility: true, status: true } });
  if (!row) throw AppError.notFound("Community not found");
  return row;
}
async function resolvePost(value: string) {
  const parsed = parseDatabaseId(value);
  const row = parsed
    ? await getPrisma().forumPost.findUnique({ where: idWhere(value) })
    : value.length <= 280 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(value)
      ? await getPrisma().forumPost.findUnique({ where: { publicSlug: value.toLowerCase() } })
        ?? await getPrisma().forumPost.findFirst({ where: { publicSlugAliases: { has: value.toLowerCase() } } })
      : null;
  if (!row) throw AppError.notFound("Forum post not found");
  return row;
}
async function resolveComment(value: string) {
  const row = await getPrisma().forumComment.findUnique({ where: idWhere(value) });
  if (!row) throw AppError.notFound("Comment not found");
  return row;
}
async function resolvePaper(value?: string): Promise<string | undefined> {
  if (!value) return undefined;
  const row = await getPrisma().paper.findUnique({ where: idWhere(value), select: { id: true, dataStatus: true } });
  if (!row) throw AppError.badRequest("A linked academic entity does not exist");
  if (row.dataStatus !== "active") throw AppError.forbidden("Only active paper metadata can be linked publicly");
  return row.id;
}
async function resolveGap(value?: string, requireShareable = false): Promise<string | undefined> {
  if (!value) return undefined;
  const row = await getPrisma().researchGap.findUnique({ where: idWhere(value), select: { id: true, forumShareable: true } });
  if (!row) throw AppError.badRequest("A linked academic entity does not exist");
  if (requireShareable && !canExposeForumGap(row.forumShareable)) throw AppError.forbidden("This research gap is not shareable in the public forum");
  return row.id;
}
async function resolveGapRow(value: string) {
  const row = await getPrisma().researchGap.findUnique({ where: idWhere(value) });
  if (!row) throw AppError.notFound("Research gap candidate not found");
  return row;
}
async function resolveProject(value?: string): Promise<string | undefined> {
  if (!value) return undefined;
  const row = await getPrisma().project.findUnique({ where: idWhere(value), select: { id: true, visibility: true, deletedAt: true } });
  if (!row || Boolean(row.deletedAt)) throw AppError.badRequest("A linked academic entity does not exist");
  if (!canExposeForumProject(row.visibility)) throw AppError.forbidden("Only a project with a public summary can be linked in the forum");
  return row.id;
}
async function resolveProjectRow(value: string) {
  const row = await getPrisma().project.findUnique({ where: idWhere(value) });
  if (!row || Boolean(row.deletedAt)) throw AppError.notFound("Project not found");
  return row;
}

async function assertCanPostToCommunity(communityId: string | undefined): Promise<string> {
  if (!communityId) throw AppError.badRequest("Select a forum category");
  const community = await resolveForumCategory(communityId);
  if (community.status !== "ACTIVE") throw AppError.conflict("Archived categories are read-only");
  return community.id;
}
/** Optional research-community scope: ACTIVE, non-category, and the author must not be banned. Non-members are joined inside the post transaction. */
async function assertCanPostToResearchCommunity(value: string | undefined, authorId: string): Promise<string | null> {
  if (!value) return null;
  const community = await resolveCommunity(value);
  const row = await getPrisma().community.findUniqueOrThrow({ where: { id: community.id }, select: { id: true, isForumCategory: true, status: true } });
  if (row.isForumCategory) throw AppError.badRequest("Choose a research community, not a forum category");
  if (row.status !== "ACTIVE") throw AppError.conflict("This community is unavailable or archived");
  const member = await getPrisma().communityMembership.findUnique({ where: { communityId_userId: { communityId: row.id, userId: authorId } }, select: { status: true } });
  if (member?.status === "banned") throw AppError.forbidden("You are banned from this community");
  return row.id;
}
/** Link-spam guard: an account younger than FORUM_AUTO_HIDE_MIN_ACCOUNT_AGE_HOURS may put only a few raw links in a body. Staff accounts are exempt. */
async function assertLinkLimitForNewAccount(authorId: string, body: string): Promise<void> {
  const max = env.FORUM_NEW_ACCOUNT_MAX_LINKS;
  if (countRawLinks(body) <= max) return;
  const author = await getPrisma().user.findUnique({ where: { id: authorId }, select: { createdAt: true, systemRole: true } });
  if (!author || author.systemRole !== "USER") return;
  if (author.createdAt.getTime() > Date.now() - env.FORUM_AUTO_HIDE_MIN_ACCOUNT_AGE_HOURS * 3_600_000) throw AppError.badRequest(`New accounts can include at most ${max} links`);
}
/** Starting a thread in a research community needs a verified email (admins excepted). Commenting does not. */
async function assertVerifiedForCommunityThread(authorId: string): Promise<void> {
  if (await isAdminUser(getPrisma(), authorId)) return;
  const author = await getPrisma().user.findUnique({ where: { id: authorId }, select: { emailVerifiedAt: true } });
  if (!author?.emailVerifiedAt) throw AppError.forbidden("Verify your email to start discussions in communities");
}
async function isAdminUser(db: Pick<Prisma.TransactionClient, "user">, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true, systemRole: true } });
  return user?.role === "admin" || user?.systemRole === "ADMIN";
}
async function assertCanViewCommunity(communityId: string | undefined, userId?: string, role?: UserRole): Promise<void> {
  if (!communityId) return;
  const community = await resolveCommunity(communityId);
  if (narrowVisibility(community.visibility) === "private" && role !== "admin" && (!userId || !(await getActiveCommunityMembership(community.id, userId)))) {
    throw AppError.forbidden("This community is private");
  }
}
async function visibleCommunityIds(_userId?: string, _role?: UserRole): Promise<string[]> {
  const prisma = getPrisma();
  return (await prisma.community.findMany({ where: { isForumCategory: true, visibility: "public", status: "ACTIVE" }, select: { id: true } })).map((row) => row.id);
}
async function canModerate(communityId: string | null | undefined, actorId: string, role: UserRole): Promise<boolean> {
  return role === "admin" || Boolean(communityId && await isCommunityModerator(communityId, actorId));
}
/** Category moderators and the owner/moderators of the post's research community can moderate it. */
async function canModerateScoped(post: { communityId: string | null; researchCommunityId: string | null }, actorId: string, role: UserRole): Promise<boolean> {
  return await canModerate(post.communityId, actorId, role) || Boolean(post.researchCommunityId && await isCommunityModerator(post.researchCommunityId, actorId));
}
/** Category access (public by construction) plus the research-community rule from the one visibility builder. */
async function assertCanViewPost(post: { id: string; communityId: string | null; researchCommunityId: string | null }, userId?: string, role?: UserRole): Promise<void> {
  await assertCanViewCommunity(post.communityId ?? undefined, userId, role);
  await assertForumPostReadable(post, { userId, role });
}
/** New comments and reactions: the research community must be ACTIVE (frozen when archived) and the user not banned from it. */
async function assertResearchCommunityWritable(post: { researchCommunityId: string | null }, userId: string, role?: UserRole): Promise<void> {
  if (!post.researchCommunityId) return;
  const community = await getPrisma().community.findUnique({ where: { id: post.researchCommunityId }, select: { status: true } });
  if (!community || community.status !== "ACTIVE") throw AppError.conflict("This community is archived, so its discussions are read-only");
  const membership = await getPrisma().communityMembership.findUnique({ where: { communityId_userId: { communityId: post.researchCommunityId, userId } }, select: { status: true } });
  if (membership?.status === "banned" && role !== "admin") throw AppError.forbidden("You are banned from this community");
}

/** Notifications after commit are best-effort: a failure is logged and never fails the saved change. */
async function notifySafely(input: Parameters<typeof notificationService.create>[0]): Promise<void> {
  try { await notificationService.create(input); }
  catch (err) { logger.warn({ err, type: input.type }, "Forum notification failed; the change is saved"); }
}
/** Tells the reporters whose report a moderation decision closed. */
async function notifyReportsReviewed(reporterIds: string[], postId: string): Promise<void> {
  await Promise.all(reporterIds.map((reporterId) => notifySafely({ userId: reporterId, ...notificationText("forum.report_reviewed"), type: "FORUM_MODERATION", targetKind: "forum_post", targetId: postId })));
}

async function projectAccess(projectId: string, actorId: string) {
  const [project, member] = await Promise.all([
    getPrisma().project.findUnique({ where: { id: projectId } }),
    getPrisma().projectMember.findUnique({ where: { projectId_userId: { projectId, userId: actorId } } }),
  ]);
  if (!project || project.status === "ARCHIVED") throw AppError.notFound("Project not found");
  const isMember = project.ownerId === actorId || member?.status === "ACTIVE";
  if (!isMember) throw AppError.forbidden("Project membership is required");
  return project;
}

async function assertCanReadGapForForum(gapInput: string, actorInput: string) {
  const [gap, actor] = await Promise.all([resolveGapRow(gapInput), resolveUserId(actorInput)]);
  if (gap.userId === actor) return { gap, actor };
  if (gap.projectId) {
    const member = await getPrisma().projectMember.findUnique({ where: { projectId_userId: { projectId: gap.projectId, userId: actor } } });
    const project = await getPrisma().project.findUnique({ where: { id: gap.projectId }, select: { ownerId: true, status: true } });
    if (project?.status !== "ARCHIVED" && (project?.ownerId === actor || member?.status === "ACTIVE")) return { gap, actor };
  }
  throw AppError.notFound("Research gap candidate not found");
}

async function resolveGapForWrite(value: string | undefined, actorId: string) {
  if (!value) return undefined;
  const { gap } = await assertCanReadGapForForum(value, actorId);
  if (!gap.forumShareable) throw AppError.badRequest("Select a shareable candidate research gap");
  return gap.id;
}

async function resolveForumCitationReviewContext(gapInput: string, referenceInput: string, projectInput: string | undefined, actorInput: string) {
  const { gap, actor } = await assertCanReadGapForForum(gapInput, actorInput);
  const referenceId = parseDatabaseId(referenceInput);
  if (!referenceId || referenceId.kind !== "uuid") throw AppError.badRequest("Invalid forum citation identifier");
  const prisma = getPrisma();
  const reference = await prisma.forumReference.findUnique({ where: { id: referenceId.value } });
  if (!reference) throw AppError.notFound("Forum citation not found");
  const comment = reference.commentId ? await prisma.forumComment.findUnique({ where: { id: reference.commentId } }) : null;
  const post = await prisma.forumPost.findUnique({ where: { id: reference.postId ?? comment?.postId ?? "" } });
  if (!post || !["active", "locked"].includes(post.status)) throw AppError.notFound("Forum citation not found");
  const link = await prisma.forumPostGap.findUnique({ where: { postId_gapId: { postId: post.id, gapId: gap.id } } });
  if (!link && post.linkedResearchGapId !== gap.id && post.researchGapId !== gap.id) throw AppError.badRequest("This citation is not part of a discussion linked to the selected candidate gap");
  if (!reference.paperId) throw AppError.badRequest("This forum citation must be matched to an existing LumiGap Paper before it can enter evidence review");
  const paper = await prisma.paper.findUnique({ where: { id: reference.paperId }, select: { id: true, legacyMongoId: true, title: true, dataStatus: true } });
  if (!paper || paper.dataStatus !== "active") throw AppError.badRequest("The cited paper is not available for evidence review");
  const requestedProject = projectInput ? await projectAccess((await resolveProjectRow(projectInput)).id, actor) : undefined;
  const projectId = gap.projectId ?? requestedProject?.id;
  if (!projectId) throw AppError.badRequest("Select a research project before reviewing this forum citation as evidence");
  if (gap.projectId && requestedProject && requestedProject.id !== gap.projectId) throw AppError.badRequest("Evidence for this candidate gap must use its owning project");
  await projectAccess(projectId, actor);
  const projectPaper = await prisma.projectPaper.findUnique({ where: { projectId_paperId: { projectId, paperId: paper.id } } });
  const corpusPaper = await findGapCorpusPaper(gap, paper.id);
  const extractedEvidence = (corpusPaper?.included ? structuredEvidenceItems(corpusPaper.evidence) : []) as GapStructuredEvidenceItem[];
  return { actor, gap, reference, comment, post, paper, projectId, projectPaper, corpusPaper, extractedEvidence };
}

async function prepareReferences(references: ReferenceInput[] = [], body?: string, previousBody?: string): Promise<ReferenceRecord[]> {
  if (body !== undefined) {
    const ids = forumCitationPaperIds(cleanForumText(body));
    if (ids.some((id) => !forumCitationPaperIdPattern.test(id))) throw AppError.badRequest("Invalid inline citation paper identifier");
    // A structured citation always resolves a real Paper. Order and metadata
    // supplied by clients are never trusted. Legacy attached sources still work.
    if (ids.length || previousBody && forumCitationPaperIds(previousBody).length) references = ids.map((paperId) => ({ paperId }));
  }
  if (references.length > 30) throw AppError.badRequest("Too many references");
  for (const reference of references) {
    if (reference.doi && !isValidForumDoi(reference.doi) || reference.url && !isAllowedForumUrl(reference.url)) throw AppError.badRequest("Invalid citation DOI or URL");
    if (!reference.paperId && (!reference.doi || !cleanForumText(reference.title ?? ""))) throw AppError.badRequest("A DOI citation requires confirmed title metadata");
  }
  const prepared = await Promise.all(references.map(async (reference, position) => {
    if (!reference.paperId) return {
      paperId: null, doi: reference.doi?.toLocaleLowerCase() ?? null, url: reference.url ?? null,
      title: reference.title ? cleanForumText(reference.title) : null,
      authors: (reference.authors ?? []).map(cleanForumText).filter(Boolean), year: reference.year ?? null,
      verified: false, position,
    };
    const paper = await getPrisma().paper.findUnique({ where: idWhere(reference.paperId), select: { id: true, title: true, doi: true, publicationYear: true, dataStatus: true } });
    if (!paper || paper.dataStatus !== "active") throw AppError.badRequest("A referenced paper is not publicly available");
    // Paper metadata has no per-user visibility in the current model: only
    // active metadata is public. Draft/rejected/deleted sources are never exposed,
    // even to uploaders; private documents/full text are not part of references.
    const authors = await getPrisma().paperAuthor.findMany({ where: { paperId: paper.id }, orderBy: { position: "asc" }, select: { displayName: true }, take: 30 });
    return { paperId: paper.id, doi: paper.doi ?? reference.doi?.toLocaleLowerCase() ?? null, url: reference.url ?? null, title: paper.title, authors: authors.map((author) => cleanForumText(author.displayName)), year: paper.publicationYear, verified: true, position };
  }));
  const seen = new Set<string>();
  return prepared.filter((reference) => { const key = reference.paperId ?? reference.doi ?? ""; if (seen.has(key)) return false; seen.add(key); return true; }).map((reference, position) => ({ ...reference, position }));
}

async function assertReferencePapersAvailable(tx: Prisma.TransactionClient, references: ReferenceRecord[]) {
  const paperIds = [...new Set(references.flatMap((reference) => reference.paperId ? [reference.paperId] : []))].sort();
  if (!paperIds.length) return;
  await tx.$queryRaw`SELECT id FROM papers WHERE id = ANY(${paperIds}::uuid[]) ORDER BY id FOR SHARE`;
  if (await tx.paper.count({ where: { id: { in: paperIds }, dataStatus: "active" } }) !== paperIds.length) throw AppError.badRequest("A referenced paper is no longer publicly available");
}

function presentCitationBody(body: string, paperIds: Map<string, string>) {
  let result = body;
  for (const occurrence of forumCitationOccurrences(body).reverse()) {
    const publicId = paperIds.get(occurrence.paperId);
    if (publicId) result = result.slice(0, occurrence.from) + forumCitationToken(publicId) + result.slice(occurrence.to);
  }
  return result;
}

async function academicAuthors(userIds: string[], viewerId?: string, transaction?: Prisma.TransactionClient) {
  if (!userIds.length) return new Map<string, Record<string, unknown>>();
  const ids = [...new Set(userIds)];
  const prisma = transaction ?? getPrisma();
  const [users, profiles, affiliations] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true, academicProfileType: true, institution: true, role: true } }),
    prisma.academicProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, publicHandle: true, affiliationStatus: true, academicRole: true, roleVerificationStatus: true, academicTitle: true, profileVisibility: true, primaryPosition: true, positionTitle: true, positionStatus: true, avatarStorageKey: true, avatarUpdatedAt: true } }),
    prisma.affiliation.findMany({ where: { userId: { in: ids }, isPrimary: true, isCurrent: true }, select: { userId: true, institutionId: true, institutionName: true, programId: true, verificationStatus: true } }),
  ]);
  const profileByUser = new Map(profiles.map((profile) => [profile.userId, profile]));
  const affiliationByUser = new Map(affiliations.map((item) => [item.userId, item]));
  const [institutions, programs] = await Promise.all([
    prisma.institution.findMany({ where: { id: { in: affiliations.map(item => item.institutionId) } }, select: { id: true, hostInstitution: true } }),
    prisma.academicProgram.findMany({ where: { id: { in: affiliations.flatMap(item => item.programId ? [item.programId] : []) } }, select: { id: true, name: true } }),
  ]);
  const hostIds = new Set(institutions.filter(item => item.hostInstitution).map(item => item.id));
  const programNames = new Map(programs.map(item => [item.id, item.name]));
  return new Map(users.map((user) => {
    const id = publicDatabaseId(user); const profile = profileByUser.get(user.id);
    const affiliation = affiliationByUser.get(user.id);
    const showAcademicIdentity = canShowAcademicIdentity(profile?.profileVisibility, Boolean(viewerId), viewerId === user.id || viewerId === id);
    const avatarUrl = resolveCanonicalAvatarUrl(user, profile, {
      viewerId,
      authenticatedViewer: Boolean(viewerId),
    });
    return [user.id, {
      _id: id, id, fullName: user.fullName, avatarUrl,
      publicHandle: showAcademicIdentity ? profile?.publicHandle : undefined,
      academicProfileType: showAcademicIdentity ? user.academicProfileType : undefined,
      institution: showAcademicIdentity ? affiliation?.institutionName ?? user.institution : undefined,
      academicRole: showAcademicIdentity ? profile?.academicRole : undefined,
      programMajor: showAcademicIdentity && profile?.academicRole === "STUDENT" && affiliation?.programId ? programNames.get(affiliation.programId) : undefined,
      role: user.role,
      affiliationVerified: showAcademicIdentity && affiliation?.verificationStatus === "VERIFIED",
      fptAffiliationVerified: showAcademicIdentity && affiliation?.verificationStatus === "VERIFIED" && hostIds.has(affiliation.institutionId),
      academicTitle: showAcademicIdentity ? profile?.academicTitle : undefined,
      primaryPosition: showAcademicIdentity ? profile?.primaryPosition : undefined,
      positionTitle: showAcademicIdentity ? profile?.positionTitle : undefined,
      positionVerified: showAcademicIdentity && profile?.positionStatus === "VERIFIED" && (profile?.academicRole !== "LECTURER" || profile.roleVerificationStatus === "VERIFIED"),
    }];
  }));
}

const FORUM_VIEW_COOLDOWN_MS = 8 * 60 * 60 * 1000;
const FORUM_DAY_MS = 24 * 60 * 60 * 1000;
const utcDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

async function recordForumView(postId: string, viewerKey: string) {
  const now = new Date();
  const before = new Date(now.getTime() - FORUM_VIEW_COOLDOWN_MS);
  const prisma = getPrisma();
  const incrementCounts = async (tx: Prisma.TransactionClient) => {
    await tx.forumPost.update({ where: { id: postId }, data: { viewCount: { increment: 1 } } });
    const day = utcDay(now);
    await tx.forumPostDailyView.upsert({ where: { postId_day: { postId, day } }, create: { postId, day, count: 1 }, update: { count: { increment: 1 } } });
  };
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.forumPostView.updateMany({ where: { postId, viewerKey, viewedAt: { lte: before } }, data: { viewedAt: now } });
    if (result.count) await incrementCounts(tx);
    return result.count;
  });
  if (updated) return true;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.forumPostView.create({ data: { postId, viewerKey, viewedAt: now } });
      await incrementCounts(tx);
    });
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}

type ForumPostMetric = {
  replyCount: number;
  helpfulCount: number;
  viewCount: number;
  lastActivityAt: Date;
  participants: string[];
  likeCount: number;
  reactionCount: number;
  participantCount: number;
  linkCount: number;
  readingTimeMinutes: number;
};

type ForumReactionMetric = {
  counts: Record<ForumReactionName, number>;
  viewerReactions: ForumReactionName[];
  reactors: Partial<Record<ForumReactionName, Array<{ id: string; fullName: string; avatarUrl?: string }>>>;
};

const EMPTY_REACTION_COUNTS = (): Record<ForumReactionName, number> => ({ LIKE: 0, INSIGHTFUL: 0, CELEBRATE: 0, CURIOUS: 0, LOVE: 0, LAUGH: 0, SURPRISED: 0, SAD: 0, AGREE: 0, DISAGREE: 0 });

async function forumReactionMetrics(targetType: "post" | "comment", targetIds: string[], viewerId?: string, transaction?: Prisma.TransactionClient) {
  if (!targetIds.length) return new Map<string, ForumReactionMetric>();
  const prisma = transaction ?? getPrisma();
  const rows = await prisma.forumReaction.findMany({
    where: { targetType, targetId: { in: targetIds } },
    select: { targetId: true, userId: true, reaction: true },
    orderBy: { createdAt: "desc" },
  });
  const authors = await academicAuthors([...new Set(rows.map((row) => row.userId))], viewerId, transaction);
  const result = new Map<string, ForumReactionMetric>();
  for (const row of rows) {
    if (!(row.reaction in EMPTY_REACTION_COUNTS())) continue;
    const reaction = row.reaction as ForumReactionName;
    const metric = result.get(row.targetId) ?? { counts: EMPTY_REACTION_COUNTS(), viewerReactions: [], reactors: {} };
    metric.counts[reaction] += 1;
    if (viewerId && row.userId === viewerId && !metric.viewerReactions.includes(reaction)) metric.viewerReactions.push(reaction);
    const users = metric.reactors[reaction] ?? [];
    const author = authors.get(row.userId);
    if (author && users.length < 5 && typeof author.id === "string" && typeof author.fullName === "string" && !users.some((user) => user.id === author.id)) users.push({ id: author.id, fullName: author.fullName, avatarUrl: typeof author.avatarUrl === "string" ? author.avatarUrl : undefined });
    metric.reactors[reaction] = users;
    result.set(row.targetId, metric);
  }
  return result;
}

/**
 * The "Helpful" count shown on posts and responses: LIKE reactions from members other than the author. The old
 * Helpful votes became LIKE reactions (migration 20261002000300); `react` keeps `voteScore` equal to this count.
 */
function likeScore(row: { voteScore: number }): number {
  return Math.max(0, row.voteScore);
}

async function forumPostMetrics(posts: Array<Awaited<ReturnType<typeof resolvePost>>>) {
  if (!posts.length) return new Map<string, ForumPostMetric>();
  const prisma = getPrisma();
  const postIds = posts.map((post) => post.id);
  const [replyStats, recentParticipants, readingStats] = await Promise.all([
    prisma.forumComment.groupBy({ by: ["postId"], where: { postId: { in: postIds }, status: "active", visibilityStatus: "ACTIVE" }, _count: { _all: true }, _max: { createdAt: true, editedAt: true } }),
    prisma.$queryRaw<Array<{ postId: string; authorId: string }>>`
      SELECT "postId", "authorId" FROM (
        SELECT comment.post_id AS "postId", comment.author_id AS "authorId",
          ROW_NUMBER() OVER (PARTITION BY comment.post_id ORDER BY MAX(comment.created_at) DESC, comment.author_id) AS rank
        FROM forum_comments AS comment JOIN forum_posts AS post ON post.id = comment.post_id
        WHERE comment.post_id = ANY(${postIds}::uuid[]) AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'
          AND comment.author_id <> post.author_id
        GROUP BY comment.post_id, comment.author_id
      ) AS ranked WHERE rank <= 4 ORDER BY "postId", rank`,
    prisma.$queryRaw<Array<{ postId: string; words: number; likes: number; reactions: number; participants: number; links: number }>>`
      SELECT post.id AS "postId",
        (cardinality(regexp_split_to_array(trim(post.body), '\\s+')) +
          COALESCE((SELECT SUM(cardinality(regexp_split_to_array(trim(comment.body), '\\s+')))
            FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'), 0))::integer AS words,
        (SELECT COUNT(*) FROM forum_reactions reaction WHERE reaction.reaction = 'LIKE' AND
          ((reaction.target_type = 'post' AND reaction.target_id = post.id) OR
           (reaction.target_type = 'comment' AND reaction.target_id IN
             (SELECT comment.id FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'))))::integer AS likes,
        (SELECT COUNT(*) FROM forum_reactions reaction WHERE
          ((reaction.target_type = 'post' AND reaction.target_id = post.id AND post.status IN ('active', 'locked') AND post.visibility_status = 'ACTIVE') OR
           (reaction.target_type = 'comment' AND reaction.target_id IN
             (SELECT comment.id FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'))))::integer AS reactions,
        (SELECT COUNT(DISTINCT participant.author_id) FROM (
          SELECT post.author_id UNION ALL
          SELECT comment.author_id FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'
        ) participant)::integer AS participants,
        (SELECT COUNT(DISTINCT linked.url) FROM (
          SELECT COALESCE(reference.url, 'https://doi.org/' || reference.doi, 'paper:' || reference.paper_id::text) AS url
          FROM forum_references reference WHERE
            (reference.post_id = post.id AND post.status IN ('active', 'locked') AND post.visibility_status = 'ACTIVE') OR reference.comment_id IN
              (SELECT comment.id FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE')
          UNION ALL
          SELECT (regexp_matches(post.body, 'https?://[^[:space:]<>()"]+', 'g'))[1] WHERE post.status IN ('active', 'locked') AND post.visibility_status = 'ACTIVE'
          UNION ALL
          SELECT (regexp_matches(comment.body, 'https?://[^[:space:]<>()"]+', 'g'))[1]
          FROM forum_comments comment WHERE comment.post_id = post.id AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'
        ) linked)::integer AS links
      FROM forum_posts post WHERE post.id = ANY(${postIds}::uuid[])`,
  ]);
  const participantsByPost = new Map<string, string[]>();
  for (const participant of recentParticipants) {
    const list = participantsByPost.get(participant.postId) ?? [];
    list.push(participant.authorId);
    participantsByPost.set(participant.postId, list);
  }
  const replyByPost = new Map(replyStats.map((stat) => [stat.postId, stat]));
  const readingByPost = new Map(readingStats.map((row) => [row.postId, row]));
  return new Map(posts.map((post) => {
    const reply = replyByPost.get(post.id);
    const participants = [...new Set([post.authorId, ...(participantsByPost.get(post.id) ?? [])])].slice(0, 5);
    const lastActivityAt = latestDate(post.createdAt, post.editedAt, reply?._max.createdAt, reply?._max.editedAt)!;
    return [post.id, {
      replyCount: reply?._count._all ?? 0,
      helpfulCount: likeScore(post),
      viewCount: post.viewCount,
      lastActivityAt,
      participants,
      likeCount: readingByPost.get(post.id)?.likes ?? 0,
      reactionCount: readingByPost.get(post.id)?.reactions ?? 0,
      participantCount: readingByPost.get(post.id)?.participants ?? participants.length,
      linkCount: readingByPost.get(post.id)?.links ?? 0,
      readingTimeMinutes: Math.max(1, Math.ceil((readingByPost.get(post.id)?.words ?? 0) / 220)),
    } satisfies ForumPostMetric];
  }));
}

async function publicIdsFor(model: "paper" | "gap" | "project" | "comment", ids: Array<string | null | undefined>) {
  const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!uniqueIds.length) return new Map<string, string>();
  const prisma = getPrisma();
  const rows = model === "paper" ? await prisma.paper.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, legacyMongoId: true } })
    : model === "gap" ? await prisma.researchGap.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, legacyMongoId: true } })
      : model === "project" ? await prisma.project.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, legacyMongoId: true } })
        : await prisma.forumComment.findMany({ where: { id: { in: uniqueIds } }, select: { id: true, legacyMongoId: true } });
  return new Map(rows.map((row) => [row.id, publicDatabaseId(row)]));
}

async function forumResearchContexts(posts: Array<Awaited<ReturnType<typeof resolvePost>>>) {
  const prisma = getPrisma();
  const paperIds = [...new Set(posts.flatMap((post) => post.linkedPaperId ? [post.linkedPaperId] : []))];
  const gapIds = [...new Set(posts.flatMap((post) => [post.researchGapId, post.linkedResearchGapId].filter((id): id is string => Boolean(id))))];
  const projectIds = [...new Set(posts.flatMap((post) => post.linkedProjectId ? [post.linkedProjectId] : []))];
  const [papers, gaps, projects] = await Promise.all([
    paperIds.length ? prisma.paper.findMany({ where: { id: { in: paperIds }, dataStatus: "active" }, select: { id: true, legacyMongoId: true, title: true, doi: true, publicationYear: true } }) : [],
    gapIds.length ? prisma.researchGap.findMany({ where: { id: { in: gapIds }, forumShareable: true, status: "active" }, select: { id: true, legacyMongoId: true, title: true, topic: true, validationStatus: true, status: true } }) : [],
    projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds }, visibility: { in: ["PUBLIC", "PUBLIC_SUMMARY"] }, archivedAt: null, deletedAt: null }, select: { id: true, legacyMongoId: true, title: true } }) : [],
  ]);
  return {
    papers: new Map(papers.map((paper) => [paper.id, { id: publicDatabaseId(paper), title: paper.title, doi: paper.doi ?? undefined, publicationYear: paper.publicationYear }])),
    gaps: new Map(gaps.map((gap) => [gap.id, { id: publicDatabaseId(gap), title: gap.title, topic: gap.topic, validationStatus: gap.validationStatus, status: gap.status }])),
    projects: new Map(projects.map((project) => [project.id, { id: publicDatabaseId(project), title: project.title }])),
  };
}

async function presentPosts(posts: Array<Awaited<ReturnType<typeof resolvePost>>>, viewerInput?: string, viewerRole?: UserRole) {
  if (!posts.length) return [];
  const prisma = getPrisma(); const postIds = posts.map((post) => post.id);
  const viewerId = viewerInput ? await resolveUserId(viewerInput) : undefined;
  const [communities, references, postPapers, researchContexts, commentIds, viewerVotes, follows, metrics, reactions] = await Promise.all([
    prisma.community.findMany({ where: { id: { in: posts.flatMap((post) => [post.communityId, post.researchCommunityId].filter((id): id is string => Boolean(id))) } }, select: { id: true, legacyMongoId: true, name: true, slug: true, status: true, isForumCategory: true, visibility: true } }),
    prisma.forumReference.findMany({ where: { postId: { in: postIds } }, orderBy: { position: "asc" } }),
    prisma.forumPostPaper.findMany({ where: { postId: { in: postIds } }, orderBy: { position: "asc" } }),
    forumResearchContexts(posts), publicIdsFor("comment", posts.map((post) => post.acceptedCommentId)),
    viewerId ? prisma.forumVote.findMany({ where: { userId: viewerId, postId: { in: postIds } } }) : [],
    viewerId ? prisma.forumThreadFollow.findMany({ where: { userId: viewerId, postId: { in: postIds } } }) : [],
    forumPostMetrics(posts),
    forumReactionMetrics("post", postIds, viewerId),
  ]);
  const participantIds = [...new Set(posts.flatMap((post) => metrics.get(post.id)?.participants ?? [post.authorId]))];
  const participantAuthors = await academicAuthors(participantIds, viewerId);
  const authors = participantAuthors;
  const communityById = new Map(communities.map((community) => { const id = publicDatabaseId(community); return [community.id, { _id: id, id, name: community.name, slug: community.slug }]; }));
  const researchCommunityById = new Map(communities.filter((community) => !community.isForumCategory).map((community) => { const id = publicDatabaseId(community); return [community.id, { id, name: community.name, slug: community.slug }]; }));
  const referencesByPost = new Map<string, typeof references>();
  for (const reference of references) { const list = referencesByPost.get(reference.postId!) ?? []; list.push(reference); referencesByPost.set(reference.postId!, list); }
  const safePaperRows = await prisma.paper.findMany({
    where: { id: { in: [...new Set([...postPapers.map((row) => row.paperId), ...references.flatMap((reference) => reference.paperId ? [reference.paperId] : [])])] }, dataStatus: "active" },
    select: { id: true, legacyMongoId: true, journalName: true },
  });
  const safePaperIds = new Map(safePaperRows.map((paper) => [paper.id, publicDatabaseId(paper)]));
  const papersByPost = new Map<string, string[]>();
  for (const row of postPapers) { const safeId = safePaperIds.get(row.paperId); if (!safeId) continue; const list = papersByPost.get(row.postId) ?? []; list.push(safeId); papersByPost.set(row.postId, list); }
  const voteByPost = new Map(viewerVotes.flatMap((vote) => vote.postId ? [[vote.postId, vote.value]] : []));
  const followed = new Set(follows.filter((follow) => ["WATCHING", "TRACKING"].includes(follow.notificationLevel)).map((follow) => follow.postId));
  const notificationLevels = new Map(follows.map((follow) => [follow.postId, follow.notificationLevel]));
  const pageCommunityIds = [...new Set(posts.flatMap((post) => [post.communityId, post.researchCommunityId].filter((id): id is string => Boolean(id))))];
  const viewerMemberships = viewerId ? await prisma.communityMembership.findMany({ where: { userId: viewerId, communityId: { in: pageCommunityIds } }, select: { communityId: true, status: true, role: true } }) : [];
  const activeMemberCommunities = new Set(viewerMemberships.filter((membership) => membership.status === "active").map((membership) => membership.communityId));
  const bannedCommunities = new Set(viewerMemberships.filter((membership) => membership.status === "banned").map((membership) => membership.communityId));
  const activeCommunities = new Set(communities.filter((community) => community.status === "ACTIVE").map((community) => community.id));
  const categoryIds = new Set(communities.filter((community) => community.isForumCategory).map((community) => community.id));
  const moderatedCommunityIds = viewerId && viewerRole !== "admin" ? new Set(viewerMemberships.filter((membership) => membership.status === "active" && ["owner", "moderator"].includes(membership.role)).map((membership) => membership.communityId)) : new Set<string>();
  return posts.map((post) => {
    const id = publicDatabaseId(post); const linkedPaper = post.linkedPaperId ? researchContexts.papers.get(post.linkedPaperId) : undefined;
    const linkedGap = (post.linkedResearchGapId ? researchContexts.gaps.get(post.linkedResearchGapId) : undefined)
      ?? (post.researchGapId ? researchContexts.gaps.get(post.researchGapId) : undefined);
    const linkedProject = post.linkedProjectId ? researchContexts.projects.get(post.linkedProjectId) : undefined;
    const metric = metrics.get(post.id)!;
    const reactionMetric = reactions.get(post.id) ?? { counts: EMPTY_REACTION_COUNTS(), viewerReactions: [], reactors: {} };
    const participantSummaries = metric.participants.map((participantId) => {
      const author = participantAuthors.get(participantId);
      if (!author) return undefined;
      return { id: author.id, fullName: author.fullName, avatarUrl: author.avatarUrl, academicProfileType: author.academicProfileType };
    }).filter(Boolean);
    return { ...post, _id: id, id, content: presentCitationBody(post.body, safePaperIds), authorId: authors.get(post.authorId) ?? post.authorId,
      communityId: post.communityId ? communityById.get(post.communityId) ?? post.communityId : undefined,
      category: post.communityId && categoryIds.has(post.communityId) ? communityById.get(post.communityId) : undefined,
      researchCommunity: post.researchCommunityId ? researchCommunityById.get(post.researchCommunityId) : undefined,
      researchGapId: linkedGap?.id,
      paperIds: papersByPost.get(post.id) ?? (linkedPaper ? [linkedPaper.id] : []), linkedPaperId: linkedPaper?.id,
      linkedResearchGapId: linkedGap?.id, linkedProjectId: linkedProject?.id,
      linkedPaper, linkedResearchGap: linkedGap, linkedProject,
      acceptedCommentId: post.acceptedCommentId ? commentIds.get(post.acceptedCommentId) ?? post.acceptedCommentId : undefined,
      viewerVote: (voteByPost.get(post.id) ?? 0) as -1 | 0 | 1, isFollowing: followed.has(post.id),
      notificationLevel: notificationLevels.get(post.id) ?? "NORMAL",
      likeCount: metric.likeCount, reactionCount: metric.reactionCount, participantCount: metric.participantCount, linkCount: metric.linkCount, readingTimeMinutes: metric.readingTimeMinutes,
      commentCount: metric.replyCount, replyCount: metric.replyCount, helpfulCount: metric.helpfulCount, viewCount: metric.viewCount,
      reactionCounts: reactionMetric.counts, viewerReactions: reactionMetric.viewerReactions, reactionUsers: reactionMetric.reactors,
      lastActivityAt: metric.lastActivityAt, participants: participantSummaries,
      canModerate: viewerRole === "admin" || Boolean(post.communityId && moderatedCommunityIds.has(post.communityId)) || Boolean(post.researchCommunityId && moderatedCommunityIds.has(post.researchCommunityId)),
      canReply: Boolean(viewerId && post.status === "active" && (!post.researchCommunityId || (activeCommunities.has(post.researchCommunityId) && !bannedCommunities.has(post.researchCommunityId))) && (!post.communityId || activeCommunities.has(post.communityId) && (categoryIds.has(post.communityId) || activeMemberCommunities.has(post.communityId)))),
      references: (referencesByPost.get(post.id) ?? []).map(({ postId: _postId, commentId: _commentId, position: _position, ...reference }) => ({ ...reference, id: publicDatabaseId(reference), paperId: reference.paperId ? safePaperIds.get(reference.paperId) : undefined, venue: safePaperRows.find((paper) => paper.id === reference.paperId)?.journalName ?? undefined })) };
  });
}

const topicListSelect = {
  id: true, legacyMongoId: true, publicSlug: true, authorId: true, communityId: true, researchCommunityId: true,
  title: true, type: true, tags: true, status: true, isPinned: true, acceptedCommentId: true,
  voteScore: true, commentCount: true, viewCount: true, lastActivityAt: true, createdAt: true,
} as const satisfies Prisma.ForumPostSelect;
type TopicListRow = Prisma.ForumPostGetPayload<{ select: typeof topicListSelect }>;

/** Bounded row DTOs. Full bodies, citations and reading statistics belong to the topic endpoint. */
async function presentTopicRows(posts: TopicListRow[], viewerInput?: string) {
  if (!posts.length) return [];
  const prisma = getPrisma();
  const ids = posts.map((post) => post.id);
  const viewerId = viewerInput ? await resolveUserId(viewerInput) : undefined;
  const [categories, participants, follows, excerpts, acceptedIds] = await Promise.all([
    prisma.community.findMany({ where: { id: { in: posts.flatMap((post) => [post.communityId, post.researchCommunityId].filter((id): id is string => Boolean(id))) } }, select: { id: true, legacyMongoId: true, name: true, slug: true, visibility: true } }),
    prisma.$queryRaw<Array<{ postId: string; authorId: string; participantCount: number }>>`
      WITH participants AS (
        SELECT post.id AS post_id, post.author_id, post.created_at AS activity
        FROM forum_posts post WHERE post.id = ANY(${ids}::uuid[])
        UNION ALL
        SELECT comment.post_id, comment.author_id, comment.created_at FROM forum_comments comment
        WHERE comment.post_id = ANY(${ids}::uuid[]) AND comment.status = 'active' AND comment.visibility_status = 'ACTIVE'
      ), distinct_authors AS (
        SELECT post_id, author_id, MAX(activity) AS activity FROM participants GROUP BY post_id, author_id
      ), ranked AS (
        SELECT post_id, author_id, COUNT(*) OVER (PARTITION BY post_id)::integer AS total,
          ROW_NUMBER() OVER (PARTITION BY post_id ORDER BY activity DESC, author_id) AS rank FROM distinct_authors
      ) SELECT post_id AS "postId", author_id AS "authorId", total AS "participantCount" FROM ranked WHERE rank <= 4 ORDER BY post_id, rank`,
    viewerId ? prisma.forumThreadFollow.findMany({ where: { userId: viewerId, postId: { in: ids } }, select: { postId: true, notificationLevel: true } }) : [],
    // `|| ''` decompresses the value before LEFT(): on PostgreSQL 16.12, LEFT() on a compressed (TOAST) text can stop mid-character and fail with "invalid byte sequence for encoding UTF8".
    prisma.$queryRaw<Array<{ id: string; excerpt: string }>>`SELECT id, LEFT(body || '', 240) AS excerpt FROM forum_posts WHERE id = ANY(${ids}::uuid[])`,
    publicIdsFor("comment", posts.map((post) => post.acceptedCommentId)),
  ]);
  const authors = await academicAuthors([...posts.map((post) => post.authorId), ...participants.map((row) => row.authorId)], viewerId);
  const categoryMap = new Map(categories.map((row) => [row.id, { id: publicDatabaseId(row), name: row.name, slug: row.slug }]));
  const scopeMap = new Map(categories.map((row) => [row.id, { id: publicDatabaseId(row), name: row.name, slug: row.slug, visibility: narrowVisibility(row.visibility) }]));
  const followMap = new Map(follows.map((row) => [row.postId, row.notificationLevel]));
  const excerptMap = new Map(excerpts.map((row) => [row.id, row.excerpt]));
  const participantMap = new Map<string, typeof participants>();
  for (const row of participants) { const list = participantMap.get(row.postId) ?? []; list.push(row); participantMap.set(row.postId, list); }
  return posts.map((post) => {
    const people = participantMap.get(post.id) ?? [];
    const level = followMap.get(post.id) ?? "NORMAL";
    const category = post.communityId ? categoryMap.get(post.communityId) : undefined;
    return {
      id: publicDatabaseId(post), publicSlug: post.publicSlug, title: post.title, type: post.type,
      tags: post.tags, status: post.status, isPinned: post.isPinned, createdAt: post.createdAt,
      content: excerptMap.get(post.id), authorId: authors.get(post.authorId), category, communityId: category,
      researchCommunity: post.researchCommunityId ? scopeMap.get(post.researchCommunityId) : undefined,
      acceptedCommentId: post.acceptedCommentId ? acceptedIds.get(post.acceptedCommentId) : undefined,
      voteScore: post.voteScore, replyCount: post.commentCount, commentCount: post.commentCount,
      viewCount: post.viewCount, helpfulCount: likeScore(post), lastActivityAt: post.lastActivityAt,
      participantCount: people[0]?.participantCount ?? 1, participants: people.map((row) => authors.get(row.authorId)).filter(Boolean),
      isFollowing: level === "WATCHING" || level === "TRACKING", notificationLevel: level,
    };
  });
}

async function presentComments(comments: Array<Awaited<ReturnType<typeof resolveComment>>>, viewerInput?: string, acceptedCommentId?: string | null, transaction?: Prisma.TransactionClient) {
  if (!comments.length) return [];
  const prisma = transaction ?? getPrisma();
  const viewerId = viewerInput ? await resolveUserId(viewerInput) : undefined;
  const ids = comments.map((comment) => comment.id);
  const parents = await prisma.forumComment.findMany({ where: { id: { in: comments.flatMap((comment) => comment.parentCommentId ? [comment.parentCommentId] : []) }, postId: { in: [...new Set(comments.map((comment) => comment.postId))] } }, select: { id: true, legacyMongoId: true, postId: true, postNumber: true, authorId: true, status: true } });
  const [authors, references, viewerVotes, reactions] = await Promise.all([
    academicAuthors([...comments.map((comment) => comment.authorId), ...parents.filter((parent) => parent.status === "active").map((parent) => parent.authorId)], viewerId, transaction),
    prisma.forumReference.findMany({ where: { commentId: { in: comments.filter((comment) => comment.status === "active").map((comment) => comment.id) } }, orderBy: { position: "asc" } }),
    viewerId ? prisma.forumVote.findMany({ where: { userId: viewerId, commentId: { in: ids } } }) : [],
    forumReactionMetrics("comment", ids, viewerId, transaction),
  ]);
  const safePaperRows = await prisma.paper.findMany({
    where: { id: { in: [...new Set(references.flatMap((reference) => reference.paperId ? [reference.paperId] : []))] }, dataStatus: "active" },
    select: { id: true, legacyMongoId: true, journalName: true },
  });
  const safePaperIds = new Map(safePaperRows.map((paper) => [paper.id, publicDatabaseId(paper)]));
  const parentsById = new Map(parents.map((parent) => [parent.id, parent]));
  const refsByComment = new Map<string, typeof references>();
  for (const reference of references) { const list = refsByComment.get(reference.commentId!) ?? []; list.push(reference); refsByComment.set(reference.commentId!, list); }
  const voteByComment = new Map(viewerVotes.flatMap((vote) => vote.commentId ? [[vote.commentId, vote.value]] : []));
  return comments.map((comment) => {
    const id = publicDatabaseId(comment);
    const parent = comment.parentCommentId ? parentsById.get(comment.parentCommentId) : undefined;
    const body = comment.status === "active" ? comment.body : "This response was removed by its author.";
    const reactionMetric = reactions.get(comment.id) ?? { counts: EMPTY_REACTION_COUNTS(), viewerReactions: [], reactors: {} };
    return { ...comment, body, _id: id, id, content: presentCitationBody(body, safePaperIds),
      authorId: authors.get(comment.authorId) ?? comment.authorId,
      parentCommentId: parent ? publicDatabaseId(parent) : undefined,
      parentComment: parent && parent.postId === comment.postId ? { id: publicDatabaseId(parent), postNumber: parent.postNumber, status: parent.status, author: parent.status === "active" ? authors.get(parent.authorId) : undefined } : undefined,
      viewerVote: (voteByComment.get(comment.id) ?? 0) as -1 | 0 | 1,
      helpfulCount: likeScore(comment),
      reactionCounts: reactionMetric.counts, viewerReactions: reactionMetric.viewerReactions, reactionUsers: reactionMetric.reactors,
      isAccepted: comment.status === "active" && acceptedCommentId === comment.id,
      references: (refsByComment.get(comment.id) ?? []).map(({ postId: _postId, commentId: _commentId, position: _position, ...reference }) => ({ ...reference, id: publicDatabaseId(reference), paperId: reference.paperId ? safePaperIds.get(reference.paperId) : undefined, venue: safePaperRows.find((paper) => paper.id === reference.paperId)?.journalName ?? undefined })),
    };
  });
}

async function presentReports(reports: ReportRecord[]) {
  if (!reports.length) return [];
  const prisma = getPrisma();
  const comments = await prisma.forumComment.findMany({ where: { id: { in: reports.flatMap((report) => report.commentId ? [report.commentId] : []) } }, select: { id: true, legacyMongoId: true, postId: true, body: true, status: true } });
  const postIds = [...new Set([...reports.flatMap((report) => report.postId ? [report.postId] : []), ...comments.map((comment) => comment.postId)])];
  const [users, communities, posts] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(reports.map((report) => report.reporterId))] } }, select: { id: true, legacyMongoId: true, fullName: true } }),
    prisma.community.findMany({ where: { id: { in: reports.flatMap((report) => report.communityId ? [report.communityId] : []) } }, select: { id: true, legacyMongoId: true, name: true, slug: true } }),
    prisma.forumPost.findMany({ where: { id: { in: postIds } }, select: { id: true, legacyMongoId: true, title: true, body: true, status: true } }),
  ]);
  const userById = new Map(users.map((user) => [user.id, { id: publicDatabaseId(user), fullName: user.fullName }]));
  const communityById = new Map(communities.map((community) => [community.id, { id: publicDatabaseId(community), name: community.name, slug: community.slug }]));
  const postById = new Map(posts.map((post) => [post.id, post]));
  const commentById = new Map(comments.map((comment) => [comment.id, comment]));
  return reports.map((report) => {
    const comment = report.commentId ? commentById.get(report.commentId) : undefined;
    const post = report.postId ? postById.get(report.postId) : comment ? postById.get(comment.postId) : undefined;
    const target = report.commentId ? comment : post;
    return {
      id: publicDatabaseId(report), targetType: report.commentId ? "comment" as const : "post" as const,
      targetId: target ? publicDatabaseId(target) : "", postId: post ? publicDatabaseId(post) : "", reason: report.reason, description: report.description ?? undefined,
      status: report.status, version: report.version, requiresAdminReview: report.status === "escalated" || Boolean(report.escalatedAt) || report.reason === "COPYRIGHT_CONCERN", reporter: userById.get(report.reporterId) ?? { id: "", fullName: "Unknown member" },
      community: report.communityId ? communityById.get(report.communityId) : undefined,
      target: { title: post?.title, excerpt: (report.commentId ? comment?.body : post?.body)?.slice(0, 320) ?? "", status: target?.status ?? "deleted" },
      moderationNote: report.moderationNote ?? undefined, createdAt: report.createdAt, reviewedAt: report.reviewedAt ?? undefined,
    };
  });
}

/** `actorId` is null for system actions (auto-hide); they are presented as "System". */
async function presentModerationActions(actions: Array<{ id: string; actorId: string | null; communityId: string | null; postId: string | null; commentId: string | null; reportId: string | null; action: string; reason: string | null; createdAt: Date }>) {
  if (!actions.length) return [];
  const prisma = getPrisma();
  const [actors, communities, posts, comments, reports] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(actions.flatMap((action) => action.actorId ? [action.actorId] : []))] } }, select: { id: true, legacyMongoId: true, fullName: true } }),
    prisma.community.findMany({ where: { id: { in: actions.flatMap((action) => action.communityId ? [action.communityId] : []) } }, select: { id: true, legacyMongoId: true, name: true, slug: true } }),
    prisma.forumPost.findMany({ where: { id: { in: actions.flatMap((action) => action.postId ? [action.postId] : []) } }, select: { id: true, legacyMongoId: true } }),
    prisma.forumComment.findMany({ where: { id: { in: actions.flatMap((action) => action.commentId ? [action.commentId] : []) } }, select: { id: true, legacyMongoId: true } }),
    prisma.contentReport.findMany({ where: { id: { in: actions.flatMap((action) => action.reportId ? [action.reportId] : []) } }, select: { id: true, legacyMongoId: true } }),
  ]);
  const publicMap = (rows: Array<{ id: string; legacyMongoId: string | null }>) => new Map(rows.map((row) => [row.id, publicDatabaseId(row)]));
  const actorById = new Map(actors.map((actor) => [actor.id, { id: publicDatabaseId(actor), fullName: actor.fullName }]));
  const communityById = new Map(communities.map((community) => [community.id, { id: publicDatabaseId(community), name: community.name, slug: community.slug }]));
  const postIds = publicMap(posts); const commentIds = publicMap(comments); const reportIds = publicMap(reports);
  return actions.map((action) => ({
    id: action.id, action: action.action, reason: action.reason ?? undefined,
    actor: action.actorId ? actorById.get(action.actorId) ?? { id: "", fullName: "Unknown administrator" } : { id: "", fullName: "System", system: true },
    community: action.communityId ? communityById.get(action.communityId) : undefined,
    targetType: action.commentId ? "comment" as const : action.postId ? "post" as const : "report" as const,
    targetId: action.commentId ? commentIds.get(action.commentId) ?? "" : action.postId ? postIds.get(action.postId) ?? "" : action.reportId ? reportIds.get(action.reportId) ?? "" : "",
    createdAt: action.createdAt,
  }));
}


function discussionActivity(posts: Array<{ id: string; authorId: string; commentCount: number; voteScore: number; lastActivityAt: Date; createdAt: Date }>, comments: Array<{ id: string; postId: string; authorId: string; updatedAt: Date; editedAt: Date | null; createdAt: Date }>, references: Array<{ postId: string | null; commentId: string | null }>, commentPostById: Map<string, string>, follows: number) {
  const postIds = new Set(posts.map((post) => post.id));
  const participants = new Set<string>(posts.map((post) => post.authorId));
  for (const comment of comments) participants.add(comment.authorId);
  let citationCount = 0;
  for (const reference of references) {
    if (reference.postId && postIds.has(reference.postId)) citationCount += 1;
    else if (reference.commentId && commentPostById.has(reference.commentId)) citationCount += 1;
  }
  const lastActivityAt = latestDate(...posts.map((post) => post.lastActivityAt), ...comments.flatMap((comment) => [comment.createdAt, comment.editedAt]));
  return {
    threadCount: posts.length,
    responseCount: posts.reduce((sum, post) => sum + post.commentCount, 0),
    citationCount,
    participantCount: participants.size,
    helpfulCount: posts.reduce((sum, post) => sum + Math.max(0, post.voteScore), 0),
    followCount: follows,
    lastActivityAt: lastActivityAt?.toISOString(),
  };
}

async function notifyGapDiscussionCreated(post: { id: string; title: string; authorId: string; linkedResearchGapId: string | null; researchCommunityId: string | null }) {
  if (!post.linkedResearchGapId) return;
  const gap = await getPrisma().researchGap.findUnique({ where: { id: post.linkedResearchGapId }, select: { userId: true, title: true } });
  if (!gap || gap.userId === post.authorId) return;
  // A post in a private research community must not be announced to someone who cannot open it.
  if (!(await assertForumPostReadable(post, { userId: gap.userId }).then(() => true, () => false))) return;
  await notificationService.create({
    userId: gap.userId,
    ...notificationText("forum.gap_discussion_created", { gap: gap.title }),
    type: "GAP_DISCUSSION_CREATED",
    targetKind: "forum_post",
    targetId: post.id,
  });
}

async function assertRevisionVisibility(post: Awaited<ReturnType<typeof resolvePost>>, actorId?: string, actorRole?: UserRole) {
  if (post.status === "deleted" || post.status === "hidden") {
    const actor = actorId ? await resolveUserId(actorId) : undefined;
    const canModeratePost = actor && actorRole ? await canModerateScoped(post, actor, actorRole) : false;
    if (!canModeratePost && actor !== post.authorId) throw AppError.notFound("Forum edit history not found");
  }
  await assertCanViewPost(post, actorId, actorRole);
}

async function presentRevisionAuthors(userIds: string[], viewerId?: string) {
  const authors = await academicAuthors(userIds, viewerId);
  return new Map([...authors.entries()].map(([id, author]) => [id, {
    id: String(author.id ?? id),
    fullName: String(author.fullName ?? "Unknown researcher"),
    avatarUrl: typeof author.avatarUrl === "string" ? author.avatarUrl : undefined,
  }]));
}

async function listPostRevisions(postInput: string, actorId?: string, actorRole?: UserRole) {
  const post = await resolvePost(postInput);
  await assertRevisionVisibility(post, actorId, actorRole);
  const rows = await getPrisma().forumPostRevision.findMany({ where: { postId: post.id }, orderBy: [{ revision: "desc" }, { createdAt: "desc" }] });
  const authors = await presentRevisionAuthors(rows.map((row) => row.editedById), actorId);
  return rows.map((row) => ({
    id: publicDatabaseId(row),
    revision: row.revision,
    title: row.title,
    content: row.body,
    tags: row.tags,
    editedBy: authors.get(row.editedById) ?? { id: row.editedById, fullName: "Unknown researcher" },
    createdAt: row.createdAt,
  }));
}

async function listCommentRevisions(commentInput: string, actorId?: string, actorRole?: UserRole) {
  const comment = await resolveComment(commentInput);
  const post = await getPrisma().forumPost.findUnique({ where: { id: comment.postId } });
  if (!post) throw AppError.notFound("Forum edit history not found");
  // Removing the opening post leaves visible replies readable. Their history
  // follows the reply's permissions; the removed opening body stays protected.
  if (post.status !== "deleted") await assertRevisionVisibility(post, actorId, actorRole);
  else await assertCanViewPost(post, actorId, actorRole);
  if (comment.status !== "active") {
    const actor = actorId ? await resolveUserId(actorId) : undefined;
    const moderator = actor && actorRole ? await canModerateScoped(post, actor, actorRole) : false;
    if (actor !== comment.authorId && !moderator) throw AppError.notFound("Forum edit history not found");
  }
  const rows = await getPrisma().forumCommentRevision.findMany({ where: { commentId: comment.id }, orderBy: [{ revision: "desc" }, { createdAt: "desc" }] });
  const authors = await presentRevisionAuthors(rows.map((row) => row.editedById), actorId);
  return rows.map((row) => ({
    id: publicDatabaseId(row),
    revision: row.revision,
    content: row.body,
    editedBy: authors.get(row.editedById) ?? { id: row.editedById, fullName: "Unknown researcher" },
    createdAt: row.createdAt,
  }));
}



export const forumService = {
  async tagOptions(query?: string, actorId?: string, actorRole?: UserRole) {
    const visibility = await forumPostVisibilitySql({ userId: actorId, role: actorRole }, "post");
    return getPrisma().$queryRaw<Array<{ name: string; slug: string }>>`
      SELECT DISTINCT tag.name, tag.slug FROM forum_tags tag
      JOIN forum_post_tags link ON link.tag_id = tag.id
      JOIN forum_posts post ON post.id = link.post_id
      JOIN communities category ON category.id = post.community_id
      WHERE category.is_forum_category = true AND category.status = 'ACTIVE' AND category.visibility = 'public'
        AND post.visibility_status = 'ACTIVE' AND post.status IN ('active', 'locked') AND ${visibility}
        AND tag.name ILIKE ${`%${query?.trim() ?? ""}%`}
      ORDER BY tag.name, tag.slug LIMIT 50`;
  },
  async createPost(input: PostInput, userId: string) {
    const type = normalizeForumPostType(input.type);
    if (type === "PAPER_DISCUSSION" && !input.linkedPaperId) throw AppError.badRequest("Paper discussions require a linked LumiGap paper");
    if (type === "RESEARCH_GAP_DISCUSSION" && !input.linkedResearchGapId) throw AppError.badRequest("Research gap discussions require a shareable candidate gap");
    const [authorId, communityId, linkedPaperId, linkedResearchGapId, linkedProjectId, references] = await Promise.all([
      resolveUserId(userId), assertCanPostToCommunity(input.communityId), resolvePaper(input.linkedPaperId), resolveGapForWrite(input.linkedResearchGapId, userId), resolveProject(input.linkedProjectId), prepareReferences(input.references, input.content),
    ]);
    const researchCommunityId = await assertCanPostToResearchCommunity(input.researchCommunityId, authorId);
    await forumModerationService.assertForumRestriction(userId, "CREATE_THREAD", [communityId, researchCommunityId]);
    if (researchCommunityId) await assertVerifiedForCommunityThread(authorId);
    const tags = normalizeForumTags(input.tags ?? []);
    if (tags.length > 5) throw AppError.badRequest("Use up to 5 tags");
    const cleanTitle = cleanForumText(input.title);
    const cleanBody = cleanForumText(input.content);
    if (cleanTitle.length < 3 || cleanTitle.length > 240 || !cleanBody || cleanBody.length > 20000) throw AppError.badRequest("Title and discussion body are required");
    await assertLinkLimitForNewAccount(authorId, cleanBody);
    const topicContext = await tryLoadTopicContext();
    const bodyHash = forumBodyHash(cleanBody);
    const postId = randomUUID();
    let joinedViaPost: string | null = null;
    const post = await withSlugRetry(async (tx) => {
      joinedViaPost = null;
      // The same author posting the same text twice at once must not both pass the check below.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`forum:duplicate:${authorId}:${bodyHash}`}))`;
      const duplicate = await tx.forumPost.findFirst({ where: { authorId, bodyHash, status: { not: "deleted" }, createdAt: { gte: new Date(Date.now() - env.FORUM_DUPLICATE_WINDOW_MINUTES * 60_000) } }, select: { id: true } });
      if (duplicate) throw AppError.conflict("You already posted this discussion recently");
      await tx.$queryRaw`SELECT id FROM communities WHERE id = ${communityId}::uuid FOR UPDATE`;
      const category = await tx.community.findUnique({ where: { id: communityId } });
      if (!category?.isForumCategory || category.status !== "ACTIVE") throw AppError.conflict("This category is unavailable or archived");
      const publicSlug = await allocateForumSlug(tx, cleanTitle);
      await assertReferencePapersAvailable(tx, references);
      if (researchCommunityId) {
        // Re-check under the row lock (FOR UPDATE: joining rewrites member_count): the community may have been archived or the member banned meanwhile.
        await tx.$queryRaw`SELECT id FROM communities WHERE id = ${researchCommunityId}::uuid FOR UPDATE`;
        const scope = await tx.community.findUnique({ where: { id: researchCommunityId }, select: { status: true, isForumCategory: true } });
        if (!scope || scope.isForumCategory || scope.status !== "ACTIVE") throw AppError.conflict("This community is unavailable or archived");
        // Posting is joining: non-members become active members here. Admins are not auto-joined.
        if (!(await isAdminUser(tx, authorId))) {
          const joined = await joinInTx(tx, researchCommunityId, authorId);
          if (joined.previousStatus !== "active") joinedViaPost = joined.membership.id;
        }
      }
      const created = await tx.forumPost.create({ data: { id: postId, publicSlug, authorId, communityId, researchCommunityId, researchGapId: linkedResearchGapId, linkedPaperId, linkedResearchGapId, linkedProjectId, type, title: cleanTitle, body: cleanBody, bodyHash, tags: tags.map((tag) => tag.name) } });
      if (linkedPaperId) await tx.forumPostPaper.create({ data: { postId: created.id, paperId: linkedPaperId, position: 0 } });
      if (linkedResearchGapId) await tx.forumPostGap.create({ data: { postId: created.id, gapId: linkedResearchGapId } });
      if (linkedProjectId) await tx.forumPostProject.create({ data: { postId: created.id, projectId: linkedProjectId } });
      const canonicalTags: string[] = [];
      for (const tag of tags) {
        const row = await tx.forumTag.upsert({ where: { slug: tag.slug }, create: tag, update: {} });
        await tx.forumPostTag.create({ data: { postId: created.id, tagId: row.id } });
        canonicalTags.push(row.name);
      }
      if (canonicalTags.length) created.tags = (await tx.forumPost.update({ where: { id: created.id }, data: { tags: canonicalTags } })).tags;
      if (references.length) await tx.forumReference.createMany({ data: references.map((reference) => ({ ...reference, postId: created.id, createdById: authorId })) });
      await refreshPostTopics(tx, created.id, topicContext);
      if (communityId) await tx.community.update({ where: { id: communityId }, data: { threadCount: { increment: 1 } } });
      await syncResearchThreadCount(tx, researchCommunityId);
      return created;
    });
    await auditService.log("forum.post.created", { userId, targetTableName: "forum_posts", targetRecordId: post.id });
    // Posting joins the community, which adds its topics to the author's interest profile.
    if (joinedViaPost) await invalidatePersonalizationProfile(authorId);
    if (joinedViaPost) await auditService.log("community.joined", { userId, targetTableName: "community_memberships", targetRecordId: joinedViaPost, details: { communityId: researchCommunityId, status: "active", via: "post" } });
    if (linkedResearchGapId) {
      await auditService.log("GAP_DISCUSSION_CREATED", { userId, targetTableName: "forum_posts", targetRecordId: post.id, details: { gapId: linkedResearchGapId } });
      await auditService.log("THREAD_LINKED_TO_GAP", { userId, targetTableName: "forum_post_gaps", targetRecordId: post.id, details: { postId: post.id, gapId: linkedResearchGapId } });
      await notifyGapDiscussionCreated(post);
    }
    return (await presentPosts([post], userId))[0];
  },

  async listPosts(filter: { communityId?: string; researchCommunityId?: string; communityIds?: string[]; linkedResearchGapId?: string; linkedPaperId?: string; type?: string; tag?: string; topic?: string; query?: string; sort?: ForumSort; includeModerated?: boolean }, page: number, pageSize: number, actorId?: string, actorRole?: UserRole) {
    const prisma = getPrisma();
    // Admins see moderated posts everywhere; a community's owner/moderators see them inside that community.
    const scopeForModerators = filter.includeModerated && actorRole !== "admin" && filter.researchCommunityId && actorId ? await resolveCommunity(filter.researchCommunityId) : undefined;
    const showModerated = Boolean(filter.includeModerated && (actorRole === "admin" || (scopeForModerators && await isCommunityModerator(scopeForModerators.id, actorId!))));
    const where: Record<string, unknown> = { visibilityStatus: showModerated ? { in: ["ACTIVE", "HIDDEN", "REMOVED"] } : "ACTIVE", status: { in: showModerated ? ["active", "locked", "hidden", "deleted"] : ["active", "locked"] } };
    const conditions: Record<string, unknown>[] = [await forumPostVisibilityWhere({ userId: actorId, role: actorRole })];
    if (filter.researchCommunityId) {
      // Research communities are public; only proposals under review (or forum categories) are not readable.
      const scope = await resolveCommunity(filter.researchCommunityId);
      const full = await getPrisma().community.findUniqueOrThrow({ where: { id: scope.id }, select: { id: true, isForumCategory: true, status: true } });
      if (full.isForumCategory || ["PENDING_APPROVAL", "REJECTED"].includes(full.status)) throw AppError.notFound("Community not found");
      where.researchCommunityId = full.id;
    }
    if (filter.communityIds) conditions.push({ communityId: { in: filter.communityIds } });
    if (filter.linkedResearchGapId) where.linkedResearchGapId = await resolveGap(filter.linkedResearchGapId, true);
    if (filter.linkedPaperId) where.linkedPaperId = await resolvePaper(filter.linkedPaperId);
    if (filter.type) where.type = normalizeForumPostType(filter.type);
    if (filter.tag) {
      const tag = normalizeForumTags([filter.tag])[0];
      const row = tag ? await prisma.forumTag.findUnique({ where: { slug: tag.slug } }) : null;
      const links = row ? await prisma.forumPostTag.findMany({ where: { tagId: row.id }, select: { postId: true } }) : [];
      where.id = { in: links.map((item) => item.postId) };
    }
    const topicKey = filter.topic ? normalizeTerm(filter.topic) : "";
    if (topicKey) {
      const stored = [{ topicKeys: { has: topicKey } }, { derivedTopicKeys: { has: topicKey } }];
      if (filter.researchCommunityId) {
        // Inside one community every post shares its topics, so the joined community topics would match all of them.
        conditions.push({ OR: stored });
      } else {
        // Across communities: stored keys, or the topics of the post's research community (joined here, never stored).
        const communities = await prisma.community.findMany({ where: { isForumCategory: false, status: { in: ["ACTIVE", "ARCHIVED"] } }, select: { id: true, researchTopics: true } });
        const communityIds = communities.filter((row) => row.researchTopics.some((topic) => normalizeTerm(topic) === topicKey)).map((row) => row.id);
        conditions.push({ OR: [...stored, { researchCommunityId: { in: communityIds } }] });
      }
    }
    if (filter.communityId) {
      const community = await resolveForumCategory(filter.communityId);
      if (community.status !== "ACTIVE") throw AppError.notFound("Forum category not found");
      await assertCanViewCommunity(community.id, actorId, actorRole); where.communityId = community.id;
    } else conditions.push({ communityId: { in: await visibleCommunityIds(actorId, actorRole) } });
    // Maintained transactionally from active replies only; the opening post is not a reply.
    if (filter.sort === "unanswered") conditions.push({ commentCount: 0 });
    if (filter.sort === "following") {
      if (!actorId) conditions.push({ id: { in: [] } });
      else {
        const userId = await resolveUserId(actorId);
        const follows = await prisma.forumThreadFollow.findMany({ where: { userId, notificationLevel: { in: ["WATCHING", "TRACKING"] } }, select: { postId: true } });
        conditions.push({ id: { in: follows.map((follow) => follow.postId) } });
      }
    }
    const query = filter.query?.trim();
    if (query) {
      const [matchingCommunities, matchingPapers, matchingReferences, matchingTags] = await Promise.all([
        prisma.community.findMany({ where: { name: { contains: query, mode: "insensitive" } }, select: { id: true } }),
        prisma.paper.findMany({ where: { dataStatus: "active", OR: [{ title: { contains: query, mode: "insensitive" } }, { doi: { contains: query, mode: "insensitive" } }] }, select: { id: true } }),
        prisma.forumReference.findMany({ where: { postId: { not: null }, OR: [{ title: { contains: query, mode: "insensitive" } }, { doi: { contains: query, mode: "insensitive" } }] }, select: { postId: true } }),
        prisma.forumTag.findMany({ where: { OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: query.toLocaleLowerCase() } }] }, select: { id: true } }),
      ]);
      const tagLinks = matchingTags.length ? await prisma.forumPostTag.findMany({ where: { tagId: { in: matchingTags.map((tag) => tag.id) } }, select: { postId: true } }) : [];
      conditions.push({ OR: [
        { title: { contains: query, mode: "insensitive" } }, { body: { contains: query, mode: "insensitive" } },
        { communityId: { in: matchingCommunities.map((item) => item.id) } }, { linkedPaperId: { in: matchingPapers.map((item) => item.id) } },
        { id: { in: [...matchingReferences.flatMap((item) => item.postId ? [item.postId] : []), ...tagLinks.map((item) => item.postId)] } },
      ] });
    }
    if (conditions.length) where.AND = conditions;
    // Existing discovery ranking: LIKE reactions on the opening post (`voteScore`), visible replies, activity, then unique ID.
    // No research confidence, evidence, validation or author credentials participate.
    const orderBy = filter.sort === "popular"
      ? [{ isPinned: "desc" as const }, { voteScore: "desc" as const }, { commentCount: "desc" as const }, { lastActivityAt: "desc" as const }, { id: "desc" as const }]
      : [{ isPinned: "desc" as const }, { lastActivityAt: "desc" as const }, { id: "desc" as const }];
    const [data, total] = await Promise.all([
      prisma.forumPost.findMany({ where, orderBy, select: topicListSelect, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.forumPost.count({ where }),
    ]);
    return { data: await presentTopicRows(data, actorId), meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
  },

  /**
   * List-shaped presentation of posts picked elsewhere (the "For you" feed), in the order of `ids`. The caller has already
   * applied the visibility rule; posts that are not active or locked are dropped here as a second guard.
   */
  async listPostsByIds(ids: string[], actorId?: string) {
    if (!ids.length) return [];
    const rows = await getPrisma().forumPost.findMany({ where: { id: { in: ids }, visibilityStatus: "ACTIVE", status: { in: ["active", "locked"] } }, select: topicListSelect });
    const presented = await presentTopicRows(rows, actorId);
    const byId = new Map(rows.map((row, index) => [row.id, presented[index]!]));
    return ids.flatMap((id) => byId.has(id) ? [{ internalId: id, post: byId.get(id)! }] : []);
  },

  async gapDiscussionContext(gapInput: string, actorInput: string, actorRole: UserRole) {
    const { gap } = await assertCanReadGapForForum(gapInput, actorInput);
    const prisma = getPrisma();
    const visibleIds = await visibleCommunityIds(actorInput, actorRole);
    const gapLinks = await prisma.forumPostGap.findMany({ where: { gapId: gap.id }, select: { postId: true } });
    const gapPapers = await prisma.researchGapPaper.findMany({ where: { gapId: gap.id }, select: { paperId: true } });
    const gapPaperIds = [...new Set(gapPapers.map((item) => item.paperId))];
    const [postPaperLinks, referenceLinks] = gapPaperIds.length ? await Promise.all([
      prisma.forumPostPaper.findMany({ where: { paperId: { in: gapPaperIds } }, select: { postId: true } }),
      prisma.forumReference.findMany({ where: { paperId: { in: gapPaperIds } }, select: { postId: true, commentId: true } }),
    ]) : [[], []] as const;
    const referenceCommentIds = referenceLinks.flatMap((item) => item.commentId ? [item.commentId] : []);
    const referenceComments = referenceCommentIds.length ? await prisma.forumComment.findMany({ where: { id: { in: referenceCommentIds } }, select: { postId: true } }) : [];
    const sharedPostIds = [
      ...postPaperLinks.map((item) => item.postId),
      ...referenceLinks.flatMap((item) => item.postId ? [item.postId] : []),
      ...referenceComments.map((item) => item.postId),
    ];
    const terms = [...new Set(`${gap.title} ${gap.topic}`.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length >= 4).slice(0, 8))];
    const communityScope = { communityId: { in: visibleIds } };
    const postVisibility = await forumPostVisibilityWhere({ userId: actorInput, role: actorRole });
    const posts = await prisma.forumPost.findMany({
      where: {
        visibilityStatus: "ACTIVE",
        status: { in: ["active", "locked"] },
        AND: [communityScope, postVisibility],
        OR: [
          { id: { in: gapLinks.map((item) => item.postId) } },
          { linkedResearchGapId: gap.id },
          { researchGapId: gap.id },
          ...(sharedPostIds.length ? [{ id: { in: sharedPostIds } }] : []),
          ...terms.flatMap((term) => [{ title: { contains: term, mode: "insensitive" as const } }, { body: { contains: term, mode: "insensitive" as const } }, { tags: { has: term } }]),
        ],
      },
      orderBy: [{ lastActivityAt: "desc" }],
      take: 30,
    });
    const explicitPostIds = new Set([...gapLinks.map((item) => item.postId), ...posts.flatMap((post) => post.linkedResearchGapId === gap.id || post.researchGapId === gap.id ? [post.id] : [])]);
    const sharedPaperPostIds = new Set(sharedPostIds);
    const ranked = posts.sort((a, b) => {
      const aExplicit = explicitPostIds.has(a.id) ? 1 : 0; const bExplicit = explicitPostIds.has(b.id) ? 1 : 0;
      if (aExplicit !== bExplicit) return bExplicit - aExplicit;
      const aShared = sharedPaperPostIds.has(a.id) ? 1 : 0; const bShared = sharedPaperPostIds.has(b.id) ? 1 : 0;
      if (aShared !== bShared) return bShared - aShared;
      const aScore = Math.max(0, a.voteScore) + a.commentCount;
      const bScore = Math.max(0, b.voteScore) + b.commentCount;
      if (aScore !== bScore) return bScore - aScore;
      return b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
    }).slice(0, 12);
    const postIds = ranked.map((post) => post.id);
    const comments = postIds.length ? await prisma.forumComment.findMany({ where: { postId: { in: postIds }, status: "active", visibilityStatus: "ACTIVE" }, select: { id: true, postId: true, authorId: true, createdAt: true, updatedAt: true, editedAt: true } }) : [];
    const commentPostById = new Map(comments.map((comment) => [comment.id, comment.postId]));
    const references = postIds.length ? await prisma.forumReference.findMany({
      where: { OR: [{ postId: { in: postIds } }, { commentId: { in: comments.map((comment) => comment.id) } }] },
      orderBy: { createdAt: "desc" },
    }) : [];
    const follows = postIds.length ? await prisma.forumThreadFollow.count({ where: { postId: { in: postIds } } }) : 0;
    const paperRows = references.some((reference) => reference.paperId)
      ? await prisma.paper.findMany({ where: { id: { in: [...new Set(references.flatMap((reference) => reference.paperId ? [reference.paperId] : []))] }, dataStatus: "active" }, select: { id: true, legacyMongoId: true, title: true, doi: true, publicationYear: true } })
      : [];
    const paperById = new Map(paperRows.map((paper) => [paper.id, paper]));
    return {
      gap: { id: publicDatabaseId(gap), title: gap.title, topic: gap.topic, validationStatus: gap.validationStatus, status: gap.status },
      summary: discussionActivity(ranked, comments, references, commentPostById, follows),
      discussions: await presentPosts(ranked, actorInput, actorRole),
      citations: references.map((reference) => {
        const paper = reference.paperId ? paperById.get(reference.paperId) : undefined;
        return {
          id: publicDatabaseId(reference),
          postId: reference.postId ? publicDatabaseId(ranked.find((post) => post.id === reference.postId) ?? { id: reference.postId }) : undefined,
          commentId: reference.commentId ?? undefined,
          source: reference.postId ? "post" : "response",
          paperId: paper ? publicDatabaseId(paper) : undefined,
          title: paper?.title ?? reference.title ?? undefined,
          doi: paper?.doi ?? reference.doi ?? undefined,
          year: paper?.publicationYear ?? reference.year ?? undefined,
          verified: reference.verified,
        };
      }),
      boundary: "Forum activity is a discovery signal only. It never changes gap confidence, evidence confidence, validation status, or scholarly evidence records.",
    };
  },

  async forumCitationEvidenceOptions(gapInput: string, referenceInput: string, projectInput: string | undefined, actorInput: string) {
    const context = await resolveForumCitationReviewContext(gapInput, referenceInput, projectInput, actorInput);
    const { paper, projectId, projectPaper, corpusPaper, extractedEvidence } = context;
    if (!projectPaper) {
      return {
        status: "SCREENING_REQUIRED",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: undefined,
        extractedEvidence: [],
        message: "Include the paper in project screening before extracting structured evidence.",
      };
    }
    if (projectPaper.screeningStatus !== "INCLUDED") {
      return {
        status: "SCREENING_REQUIRED",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence: [],
        message: "Include the paper in project screening before extracting structured evidence.",
      };
    }
    if (!extractedEvidence.length) {
      return {
        status: "EVIDENCE_EXTRACTION_REQUIRED",
        projectId,
        corpusId: corpusPaper ? publicDatabaseId({ id: corpusPaper.corpusId }) : undefined,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence: [],
        message: "Extract evidence from this paper before linking it to the candidate gap.",
      };
    }
    return {
      status: "EVIDENCE_SELECTION_REQUIRED",
      projectId,
      corpusId: corpusPaper ? publicDatabaseId({ id: corpusPaper.corpusId }) : undefined,
      paper: { id: publicDatabaseId(paper), title: paper.title },
      projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
      extractedEvidence,
      message: "Select one or more structured extracted evidence items before linking them to the candidate gap.",
    };
  },

  async reviewCitationAsEvidence(gapInput: string, input: ReviewAsEvidenceInput, actorInput: string) {
    const context = await resolveForumCitationReviewContext(gapInput, input.referenceId, input.projectId, actorInput);
    const { gap, actor, reference, comment, post, paper, projectId } = context;
    let { projectPaper } = context;
    if (gap.userId !== actor && !gap.projectId) throw AppError.forbidden("Only the candidate gap owner can review evidence for a standalone gap");
    if (input.screeningStatus === "EXCLUDED" && !input.exclusionReason?.trim()) throw AppError.badRequest("An exclusion reason is required when excluding a paper");
    let paperWasAdded = false;
    const screenedProjectPaper = await withWorkspace(projectId, actor, { write: true }, async context => {
      const { tx, project: liveProject } = context;
      const existing = await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId, paperId: paper.id } } });
      const row = existing ?? await tx.projectPaper.create({ data: { projectId, paperId: paper.id, addedById: actor } });
      paperWasAdded = !existing;
      if (!existing) await initializePaperScreening(context, paper.id);
      const hasRound = await tx.screeningRound.count({ where: { projectId, paperId: paper.id } });
      if (!existing) await tx.projectActivity.create({ data: { projectId, actorId: actor, type: "PAPER_ADDED_FROM_FORUM", entityKind: "PAPER", entityId: publicDatabaseId(paper), metadata: { title: paper.title, forumPostId: publicDatabaseId(post), gapId: publicDatabaseId(gap) } } });
      if (!hasRound && input.screeningStatus && input.screeningStatus !== row.screeningStatus) {
        if (liveProject.screeningMode === "INDEPENDENT") throw AppError.conflict("Use the assigned independent screening workflow");
        await invalidateSourceAssessments(tx, projectId, actor, { paperId: paper.id });
        await tx.projectActivity.create({ data: { projectId, actorId: actor, type: "PAPER_SCREENED", entityKind: "PAPER", entityId: publicDatabaseId(paper), metadata: { paperId: paper.id, before: { status: row.screeningStatus }, after: { status: input.screeningStatus, reviewerId: actor, reason: input.exclusionReason ?? "" } } } });
        return tx.projectPaper.update({ where: { id: row.id }, data: {
          screeningStatus: input.screeningStatus,
          screenedById: actor,
          screenedAt: new Date(),
          ...(input.screeningStatus === "EXCLUDED" ? { exclusionReason: input.exclusionReason, exclusionNote: input.exclusionNote ?? null, inclusionReason: null } : {}),
          ...(input.screeningStatus === "INCLUDED" || input.screeningStatus === "UNDECIDED" ? { exclusionReason: null, exclusionNote: null } : {}),
        } });
      }
      return row;
    });
    projectPaper = screenedProjectPaper;
    await scheduleProjectAutoExtraction(projectId);
    await auditService.log("FORUM_CITATION_REVIEW_STARTED", { userId: actorInput, targetTableName: "forum_references", targetRecordId: reference.id, details: { gapId: publicDatabaseId(gap), postId: publicDatabaseId(post), paperId: publicDatabaseId(paper), projectId } });
    if (paperWasAdded) await auditService.log("PAPER_ADDED_FROM_FORUM", { userId: actorInput, targetTableName: "project_papers", targetRecordId: projectPaper.id, details: { projectId, paperId: publicDatabaseId(paper), referenceId: publicDatabaseId(reference) } });
    if (projectPaper.screeningStatus !== "INCLUDED") {
      return {
        status: paperWasAdded ? "PAPER_ADDED_TO_PROJECT" : "SCREENING_REQUIRED",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        message: "The forum citation is available in project literature. Include the paper before extracting structured gap evidence.",
      };
    }
    const corpusPaper = await findGapCorpusPaper(gap, paper.id);
    const extractedEvidence = (corpusPaper?.included ? structuredEvidenceItems(corpusPaper.evidence) : []) as GapStructuredEvidenceItem[];
    if (!extractedEvidence.length) {
      return {
        status: "EVIDENCE_EXTRACTION_REQUIRED",
        projectId,
        corpusId: corpusPaper ? publicDatabaseId({ id: corpusPaper.corpusId }) : undefined,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence: [],
        message: "Extract evidence from this paper before linking it to the candidate gap.",
      };
    }
    const selections = input.evidenceSelections ?? (input.evidenceType && input.excerpt ? [{ evidenceType: input.evidenceType, excerpt: input.excerpt }] : []);
    const selectedEvidence = selections.map((selection) => extractedEvidence.find((item) => item.evidenceType === selection.evidenceType && item.excerpt === selection.excerpt.trim())).filter((item): item is GapStructuredEvidenceItem => Boolean(item));
    if (!selectedEvidence.length || selectedEvidence.length !== selections.length) {
      return {
        status: "EVIDENCE_SELECTION_REQUIRED",
        projectId,
        corpusId: corpusPaper ? publicDatabaseId({ id: corpusPaper.corpusId }) : undefined,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence,
        message: "Select one or more structured extracted evidence items before linking them to the candidate gap.",
      };
    }
    if (!input.confirmRelation || !input.relation) {
      return {
        status: "RELATION_CONFIRMATION_REQUIRED",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence,
        message: "A researcher must confirm whether the selected extracted evidence is supporting, counter-evidence, or related context.",
      };
    }
    if (input.relation === "RELATED") {
      await auditService.log("FORUM_CITATION_REVIEWED_AS_RELATED", { userId: actorInput, targetTableName: "forum_references", targetRecordId: reference.id, details: { gapId: publicDatabaseId(gap), paperId: publicDatabaseId(paper) } });
      return {
        status: "RELATED_ONLY",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence: selectedEvidence,
        message: "The paper was recorded as related context only. No GapEvidence record was created.",
      };
    }
    if (!input.explanation || input.explanation.trim().length < 10) throw AppError.badRequest("Explain the structured evidence before linking it to the candidate gap");
    if (!corpusPaper) throw AppError.badRequest("The paper must have structured extracted evidence before it can be linked to the candidate gap");
    try {
      const evidence = await withWorkspace(projectId, actor, { write: true }, async ({ tx }) => {
        await tx.$queryRaw`SELECT id FROM research_gaps WHERE id=${gap.id}::uuid FOR UPDATE`;
        const liveSource = await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId, paperId: paper.id } } });
        const liveCorpus = await findGapCorpusPaper(gap, paper.id, tx);
        if (liveSource?.screeningStatus !== "INCLUDED" || !liveCorpus?.included || selectedEvidence.some(selected => !structuredEvidenceItems(liveCorpus.evidence).some(current => current.evidenceType === selected.evidenceType && current.excerpt === selected.excerpt))) throw AppError.conflict("The source or extraction changed. Review it again");
        await recordGapPacket(tx, gap.id, actor);
        const created = await Promise.all(selectedEvidence.map((selected) => tx.gapEvidenceRecord.create({ data: {
          gapId: gap.id,
          paperId: paper.id,
          addedById: actor,
          evidenceKind: input.relation!,
          evidenceType: selected.evidenceType,
          excerpt: selected.excerpt,
          sourceLocation: selected.sourceLocation,
          projectPaperId: projectPaper.id,
          corpusPaperId: corpusPaper.id,
          forumReferenceId: reference.id,
          forumPostId: post.id,
          forumCommentId: comment?.id,
          explanation: cleanForumText(input.explanation!),
        } })));
        await tx.researchGapPaper.upsert({
          where: { gapId_paperId_kind: { gapId: gap.id, paperId: paper.id, kind: input.relation === "SUPPORTING" ? "supporting" : "evidence" } },
          create: { gapId: gap.id, paperId: paper.id, kind: input.relation === "SUPPORTING" ? "supporting" : "evidence", position: 0 },
          update: {},
        });
        await tx.projectActivity.create({ data: { projectId, actorId: actor, type: "EVIDENCE_EXTRACTED_FROM_FORUM_SOURCE", entityKind: "GAP", entityId: publicDatabaseId(gap), metadata: { title: gap.title, evidenceKind: input.relation, paperId: publicDatabaseId(paper), forumReferenceId: publicDatabaseId(reference) } } });
        await tx.researchGap.update({ where: { id: gap.id }, data: { version: { increment: 1 }, validationStatus: "CANDIDATE", assessmentStatus: "PROPOSED", assessmentRationale: "" } });
        await recordGapPacket(tx, gap.id, actor);
        return created;
      });
      for (const item of evidence) {
        await auditService.log("EVIDENCE_EXTRACTED_FROM_FORUM_SOURCE", { userId: actorInput, targetTableName: "gap_evidence_records", targetRecordId: item.id, details: { gapId: publicDatabaseId(gap), paperId: publicDatabaseId(paper), relation: input.relation, evidenceType: item.evidenceType, forumReferenceId: publicDatabaseId(reference) } });
        await auditService.log("EVIDENCE_LINKED_TO_GAP", { userId: actorInput, targetTableName: "gap_evidence_records", targetRecordId: item.id, details: { gapId: publicDatabaseId(gap), paperId: publicDatabaseId(paper), relation: input.relation, evidenceType: item.evidenceType } });
      }
      return {
        status: "EVIDENCE_LINKED",
        projectId,
        paper: { id: publicDatabaseId(paper), title: paper.title },
        projectPaper: { id: projectPaper.id, screeningStatus: projectPaper.screeningStatus },
        extractedEvidence: selectedEvidence,
        evidence: evidence.map((item) => ({ id: publicDatabaseId(item), evidenceKind: item.evidenceKind, evidenceType: item.evidenceType, excerpt: item.excerpt, sourceLocation: item.sourceLocation })),
        message: "Selected structured evidence was linked after project screening and researcher confirmation.",
      };
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw AppError.conflict("This paper is already linked to the candidate gap with the same evidence relation");
      throw error;
    }
  },

  async getPost(postId: string, actorId?: string, actorRole?: UserRole, viewerKey?: string) {
    const post = await resolvePost(postId);
    if (post.status === "deleted" && !(await getPrisma().forumComment.count({ where: { postId: post.id, status: { in: ["active", "deleted"] } } }))) throw AppError.notFound("Forum post not found");
    await assertCanViewPost(post, actorId, actorRole);
    const viewerId = actorId ? await resolveUserId(actorId) : undefined;
    if ((post.status === "hidden" || post.visibilityStatus !== "ACTIVE") && (!actorId || viewerId !== post.authorId && !(await canModerateScoped(post, actorId, actorRole!)))) throw AppError.notFound("Forum post not found");
    const countView = Boolean(viewerKey && viewerId !== post.authorId && ["active", "locked"].includes(post.status) && post.visibilityStatus === "ACTIVE");
    if (countView) await recordForumView(post.id, viewerId ? `user:${viewerId}` : viewerKey!);
    const refreshedPost = countView ? await resolvePost(postId) : post;
    const presented = (await presentPosts([refreshedPost], actorId, actorRole))[0];
    return post.status === "deleted" ? { ...presented, title: "This discussion was removed by its author.", body: "", content: "", tags: [], references: [] } : presented;
  },

  async recentViews(locator: string, actorId?: string, actorRole?: UserRole) {
    const post = await resolvePost(locator);
    await assertCanViewPost(post, actorId, actorRole);
    if (!["active", "locked"].includes(post.status) || post.visibilityStatus !== "ACTIVE") throw AppError.notFound("Forum post not found");
    const today = utcDay(new Date());
    const start = new Date(Math.max(utcDay(post.viewsTrackedSince).getTime(), today.getTime() - 6 * FORUM_DAY_MS));
    const rows = await getPrisma().forumPostDailyView.findMany({ where: { postId: post.id, day: { gte: start, lte: today } }, orderBy: { day: "asc" } });
    const byDay = new Map(rows.map((row) => [row.day.toISOString().slice(0, 10), row.count]));
    const daily: Array<{ date: string; count: number }> = [];
    for (let day = start.getTime(); day <= today.getTime(); day += FORUM_DAY_MS) {
      const date = new Date(day).toISOString().slice(0, 10);
      daily.push({ date, count: byDay.get(date) ?? 0 });
    }
    return { daily, trackingStartedAt: post.viewsTrackedSince.toISOString(), cooldownHours: FORUM_VIEW_COOLDOWN_MS / (60 * 60 * 1000), timeZone: "UTC" };
  },

  async reactionPeople(scope: "topic" | "post" | "comment", locator: string, reaction: ForumReactionName | undefined, page = 1, pageSize = 20, actorId?: string, actorRole?: UserRole) {
    const prisma = getPrisma();
    const comment = scope === "comment" ? await resolveComment(locator) : undefined;
    const post = await resolvePost(comment?.postId ?? locator);
    await assertCanViewPost(post, actorId, actorRole);
    if (!["active", "locked"].includes(post.status) || post.visibilityStatus !== "ACTIVE" || comment && (comment.status !== "active" || comment.visibilityStatus !== "ACTIVE")) throw AppError.notFound("Reaction target not found");
    const visibleComments = scope === "topic" ? await prisma.forumComment.findMany({ where: { postId: post.id, status: "active", visibilityStatus: "ACTIVE" }, select: { id: true } }) : [];
    const target: Prisma.ForumReactionWhereInput = scope === "comment"
      ? { targetType: "comment", targetId: comment!.id }
      : scope === "post" ? { targetType: "post", targetId: post.id }
      : { OR: [{ targetType: "post", targetId: post.id }, { targetType: "comment", targetId: { in: visibleComments.map((row) => row.id) } }] };
    const eligible: Prisma.ForumReactionWhereInput = { ...target, reaction: { in: Object.keys(EMPTY_REACTION_COUNTS()) } };
    const [groups, rows] = await Promise.all([
      prisma.forumReaction.groupBy({ by: ["reaction"], where: eligible, _count: { _all: true } }),
      prisma.forumReaction.findMany({ where: { ...eligible, ...(reaction ? { reaction } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, userId: true, reaction: true } }),
    ]);
    const counts = EMPTY_REACTION_COUNTS();
    for (const group of groups) counts[group.reaction as ForumReactionName] = group._count._all;
    const total = reaction ? counts[reaction] : Object.values(counts).reduce((sum, count) => sum + count, 0);
    const viewerId = actorId ? await resolveUserId(actorId) : undefined;
    const authors = await academicAuthors(rows.map((row) => row.userId), viewerId);
    const data = rows.map((row) => {
      const author = authors.get(row.userId);
      return { id: row.id, reaction: row.reaction as ForumReactionName, user: { id: author?.id ?? row.userId, fullName: author?.fullName ?? "Former member", avatarUrl: author?.avatarUrl, publicHandle: author?.publicHandle } };
    });
    return { data, counts, meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
  },

  async postDiscovery(locator: string, actorId?: string, actorRole?: UserRole) {
    const source = await resolvePost(locator);
    await assertCanViewPost(source, actorId, actorRole);
    if (!["active", "locked"].includes(source.status)) throw AppError.notFound("Forum post not found");
    const prisma = getPrisma();
    const [visibleIds, sourceRows] = await Promise.all([
      visibleCommunityIds(actorId, actorRole), presentPosts([source], actorId, actorRole),
    ]);
    const safeSource = sourceRows[0]!;
    const visibility: Prisma.ForumPostWhereInput = { id: { not: source.id }, visibilityStatus: "ACTIVE", status: { in: ["active", "locked"] }, communityId: { in: visibleIds }, AND: [await forumPostVisibilityWhere({ userId: actorId, role: actorRole })] };
    const relatedConditions: Prisma.ForumPostWhereInput[] = forumDiscoveryTerms(source.title).map((term) => ({ title: { contains: term, mode: "insensitive" } }));
    const tags = forumDiscoveryTags(source.tags);
    // Use public context IDs only, never similarity to private project/gap metadata.
    if (safeSource.linkedPaper) relatedConditions.push({ linkedPaperId: source.linkedPaperId });
    if (safeSource.linkedResearchGap) relatedConditions.push({ OR: [{ linkedResearchGapId: source.linkedResearchGapId ?? source.researchGapId }, { researchGapId: source.linkedResearchGapId ?? source.researchGapId }] });
    // Tag casing is preserved in storage; query the source spellings, score normalized tags.
    if (tags.length) relatedConditions.push({ tags: { hasSome: source.tags.filter((tag) => tags.includes(tag.toLowerCase())) } });
    const orderBy: Prisma.ForumPostOrderByWithRelationInput[] = [{ lastActivityAt: "desc" }, { id: "asc" }];
    const [relatedRows, suggestedRows] = await Promise.all([
      relatedConditions.length ? prisma.forumPost.findMany({ where: { AND: [visibility, { OR: relatedConditions }] }, orderBy, take: 60 }) : [],
      prisma.forumPost.findMany({ where: { AND: [visibility, { communityId: source.communityId }] }, orderBy, take: 15 }),
    ]);
    const rows = [...new Map([...relatedRows, ...suggestedRows].map((post) => [post.id, post])).values()];
    const presented = await presentPosts(rows, actorId, actorRole);
    const ranked = presented.flatMap((post) => {
      const match = forumRelatedReason(safeSource, post);
      return match ? [{ post, ...match }] : [];
    }).sort((a, b) => b.score - a.score || b.post.lastActivityAt.getTime() - a.post.lastActivityAt.getTime() || a.post.id.localeCompare(b.post.id)).slice(0, 5);
    const relatedIds = new Set(ranked.map(({ post }) => post.id));
    const suggestedIds = new Set(suggestedRows.map((post) => publicDatabaseId(post)));
    const summarize = (post: typeof safeSource, reason: ForumDiscoveryReason) => ({
      id: post.id, publicSlug: post.publicSlug, title: post.title, type: post.type,
      community: post.communityId, replyCount: post.replyCount, viewCount: post.viewCount,
      lastActivityAt: post.lastActivityAt, createdAt: post.createdAt, reason,
    });
    return {
      related: ranked.map(({ post, reason }) => summarize(post, reason)),
      suggested: presented.filter((post) => suggestedIds.has(post.id) && !relatedIds.has(post.id)).slice(0, 5).map((post) => summarize(post, source.communityId ? "SAME_COMMUNITY" : "RECENT_DISCUSSION")),
    };
  },

  async updatePost(postId: string, input: Partial<PostInput>, userId: string) {
    const post = await resolvePost(postId); if (post.status === "deleted") throw AppError.notFound("Forum post not found");
    await forumModerationService.assertForumRestriction(userId, "POSTING", [post.communityId, post.researchCommunityId]);
    const actorId = await resolveUserId(userId);
    if (post.authorId !== actorId) throw AppError.forbidden("Only the author can edit this post");
    await assertResearchCommunityWritable(post, actorId);
    if (input.communityId !== undefined && (await resolveForumCategory(input.communityId)).id !== post.communityId) throw AppError.forbidden("Category moves require an administrator moderation action");
    if (post.status === "locked") throw AppError.conflict("A locked discussion cannot be edited");
    if (input.title !== undefined && cleanForumText(input.title).trim().length < 3 || input.content !== undefined && !cleanForumText(input.content).trim()) throw AppError.badRequest("Title and discussion body are required");
    const nextType = input.type ? normalizeForumPostType(input.type) : normalizeForumPostType(post.type);
    const nextPaperInput = input.linkedPaperId !== undefined ? input.linkedPaperId : post.linkedPaperId ?? undefined;
    const nextGapInput = input.linkedResearchGapId !== undefined ? input.linkedResearchGapId : post.linkedResearchGapId ?? undefined;
    if (nextType === "PAPER_DISCUSSION" && !nextPaperInput) throw AppError.badRequest("Paper discussions require a linked LumiGap paper");
    if (nextType === "RESEARCH_GAP_DISCUSSION" && !nextGapInput) throw AppError.badRequest("Research gap discussions require a shareable candidate gap");
    const [linkedPaperId, linkedResearchGapId, linkedProjectId, references] = await Promise.all([
      input.linkedPaperId !== undefined ? resolvePaper(input.linkedPaperId) : undefined,
      input.linkedResearchGapId !== undefined ? resolveGapForWrite(input.linkedResearchGapId, userId) : undefined,
      input.linkedProjectId !== undefined ? resolveProject(input.linkedProjectId) : undefined,
      input.references !== undefined || input.content !== undefined
        ? prepareReferences(input.references ?? (await getPrisma().forumReference.findMany({ where: { postId: post.id } })).map((reference) => ({ ...reference, paperId: reference.paperId ?? undefined, doi: reference.doi ?? undefined, url: reference.url ?? undefined, title: reference.title ?? undefined, year: reference.year ?? undefined })), input.content ?? post.body, post.body)
        : undefined,
    ]);
    // An edit follows the rules of a new discussion.
    if (input.tags !== undefined && input.tags.length > 5) throw AppError.badRequest("Use up to 5 tags");
    if (input.content !== undefined) await assertLinkLimitForNewAccount(actorId, cleanForumText(input.content));
    const tags = input.tags !== undefined ? normalizeForumTags(input.tags) : undefined;
    const topicContext = await tryLoadTopicContext();
    const updated = await getPrisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${post.id}::uuid FOR UPDATE`;
      const current = await tx.forumPost.findUniqueOrThrow({ where: { id: post.id } });
      if (current.status === "deleted") throw AppError.notFound("Forum post not found");
      if (current.status === "locked") throw AppError.conflict("A locked discussion cannot be edited");
      const revisionMax = await tx.forumPostRevision.aggregate({ where: { postId: post.id }, _max: { revision: true } });
      await tx.forumPostRevision.create({ data: {
        postId: post.id,
        revision: (revisionMax._max.revision ?? 0) + 1,
        title: current.title,
        body: current.body,
        tags: current.tags,
        editedById: actorId,
      } });
      if (references) await assertReferencePapersAvailable(tx, references);
      const result = await tx.forumPost.update({ where: { id: post.id }, data: {
        ...(input.type !== undefined ? { type: nextType, ...(nextType !== "QUESTION" ? { acceptedCommentId: null } : {}) } : {}), ...(input.title !== undefined ? { title: cleanForumText(input.title) } : {}), ...(input.content !== undefined ? { body: cleanForumText(input.content), bodyHash: forumBodyHash(input.content) } : {}),
        ...(tags !== undefined ? { tags: tags.map((tag) => tag.name) } : {}), ...(input.linkedPaperId !== undefined ? { linkedPaperId } : {}),
        ...(input.linkedResearchGapId !== undefined ? { linkedResearchGapId, researchGapId: linkedResearchGapId } : {}), ...(input.linkedProjectId !== undefined ? { linkedProjectId } : {}),
        editedAt: new Date(), lastActivityAt: new Date(),
      } });
      if (input.linkedPaperId !== undefined) { await tx.forumPostPaper.deleteMany({ where: { postId: post.id } }); if (linkedPaperId) await tx.forumPostPaper.create({ data: { postId: post.id, paperId: linkedPaperId, position: 0 } }); }
      if (input.linkedResearchGapId !== undefined) { await tx.forumPostGap.deleteMany({ where: { postId: post.id } }); if (linkedResearchGapId) await tx.forumPostGap.create({ data: { postId: post.id, gapId: linkedResearchGapId } }); }
      if (input.linkedProjectId !== undefined) { await tx.forumPostProject.deleteMany({ where: { postId: post.id } }); if (linkedProjectId) await tx.forumPostProject.create({ data: { postId: post.id, projectId: linkedProjectId } }); }
      if (tags !== undefined) {
        await tx.forumPostTag.deleteMany({ where: { postId: post.id } });
        const canonicalTags: string[] = [];
        for (const tag of tags) { const row = await tx.forumTag.upsert({ where: { slug: tag.slug }, create: tag, update: {} }); await tx.forumPostTag.create({ data: { postId: post.id, tagId: row.id } }); canonicalTags.push(row.name); }
        result.tags = (await tx.forumPost.update({ where: { id: post.id }, data: { tags: canonicalTags } })).tags;
      }
      if (references !== undefined) { await tx.forumReference.deleteMany({ where: { postId: post.id } }); if (references.length) await tx.forumReference.createMany({ data: references.map((reference) => ({ ...reference, postId: post.id, createdById: post.authorId })) }); }
      await refreshPostTopics(tx, post.id, topicContext);
      return result;
    }, FORUM_WRITE_TX_OPTIONS);
    return (await presentPosts([updated], userId))[0];
  },

  async listPostRevisions(postId: string, actorId?: string, actorRole?: UserRole) {
    return listPostRevisions(postId, actorId, actorRole);
  },

  async deletePost(postId: string, userId: string, role: UserRole) {
    const post = await resolvePost(postId); if (post.status === "deleted") throw AppError.notFound("Forum post not found");
    if (post.authorId !== await resolveUserId(userId) && role !== "admin") throw AppError.forbidden();
    await getPrisma().$transaction(async (tx) => {
      const changed = await tx.forumPost.updateMany({ where: { id: post.id, status: post.status, moderationVersion: post.moderationVersion }, data: { status: "deleted", isPinned: false, pinnedAt: null, moderationVersion: { increment: 1 } } });
      if (!changed.count) throw AppError.conflict("This discussion changed. Please try again");
      if (post.communityId && ["active", "locked"].includes(post.status) && post.visibilityStatus === "ACTIVE") await tx.community.updateMany({ where: { id: post.communityId, threadCount: { gt: 0 } }, data: { threadCount: { decrement: 1 } } });
      await syncResearchThreadCount(tx, post.researchCommunityId);
    });
  },
  async moderatePost(postId: string, action: "THREAD_PINNED" | "THREAD_UNPINNED" | "THREAD_LOCKED" | "THREAD_UNLOCKED" | "THREAD_HIDDEN" | "THREAD_RESTORED", reason: string | undefined, actorId: string, actorRole: UserRole) {
    const post = await resolvePost(postId); await forumModerationService.assertModerationScope("THREAD", post.id, actorId, actorRole);
    if (post.status === "deleted") throw AppError.conflict("Removed discussions cannot be moderated");
    if (action === "THREAD_LOCKED" && post.status !== "active") throw AppError.conflict("Only an active discussion can be locked");
    if (action === "THREAD_UNLOCKED" && post.status !== "locked") throw AppError.conflict("This discussion is not locked");
    if (action === "THREAD_HIDDEN" && !["active", "locked"].includes(post.status)) throw AppError.conflict("This discussion is already hidden");
    if (action === "THREAD_RESTORED" && post.status !== "hidden") throw AppError.conflict("Only a hidden discussion can be restored");
    if (["THREAD_PINNED", "THREAD_UNPINNED"].includes(action) && !["active", "locked"].includes(post.status)) throw AppError.conflict("Hidden discussions cannot be pinned");
    if (action === "THREAD_PINNED" && post.isPinned) throw AppError.conflict("Discussion is already pinned");
    if (action === "THREAD_UNPINNED" && !post.isPinned) throw AppError.conflict("Discussion is not pinned");
    const data = action === "THREAD_PINNED" ? { isPinned: true, pinnedAt: new Date() }
      : action === "THREAD_UNPINNED" ? { isPinned: false, pinnedAt: null }
        : action === "THREAD_LOCKED" ? { status: "locked", isLocked: true }
          : action === "THREAD_UNLOCKED" ? { status: "active", isLocked: false }
            : action === "THREAD_RESTORED" ? { status: post.isLocked ? "locked" : "active", visibilityStatus: "ACTIVE" }
              : {};
    const actor = await resolveUserId(actorId);
    const cleanReason = reason ? cleanForumText(reason) : undefined;
    const { updated, closedReporters } = await getPrisma().$transaction(async (tx) => {
      // Hiding or restoring decides the content, which answers every open report on it.
      const closeReports = () => closeSiblingReportsInTx(tx, { postId: post.id, commentId: null }, { actorId: actor, isAdmin: actorRole === "admin", note: cleanReason, now: new Date() });
      if (action === "THREAD_HIDDEN") { const hidden = await hidePostInTx(tx, post, { actorId: actor, action, reason: cleanReason }); return { updated: hidden, closedReporters: await closeReports() }; }
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${post.id}::uuid FOR UPDATE`;
      if (action === "THREAD_PINNED") await assertForumPinCapacity(tx, post.communityId, post.id);
      // A moderator who restores auto-hidden content exempts it from being auto-hidden again.
      const exempt = action === "THREAD_RESTORED" && await wasAutoHidden(tx, { postId: post.id });
      const changed = await tx.forumPost.updateMany({ where: { id: post.id, moderationVersion: post.moderationVersion, status: post.status, isPinned: post.isPinned }, data: { ...data, ...(exempt ? { autoHideExemptAt: new Date() } : {}), moderationVersion: { increment: 1 } } });
      if (!changed.count) throw AppError.conflict("This discussion changed. Please try again");
      const row = await tx.forumPost.findUniqueOrThrow({ where: { id: post.id } });
      if (post.communityId && action === "THREAD_RESTORED") await tx.community.update({ where: { id: post.communityId }, data: { threadCount: { increment: 1 } } });
      if (action === "THREAD_RESTORED") await syncResearchThreadCount(tx, post.researchCommunityId);
      await tx.forumModerationAction.create({ data: { actorId: actor, communityId: post.communityId, postId: post.id, action, reason: cleanReason, previousState: { status: post.status, visibilityStatus: post.visibilityStatus, isLocked: post.isLocked, isPinned: post.isPinned, pinnedAt: post.pinnedAt?.toISOString() ?? null, moderationVersion: post.moderationVersion } } });
      return { updated: row, closedReporters: action === "THREAD_RESTORED" ? await closeReports() : [] };
    });
    await auditService.log(action, { userId: actorId, targetTableName: "forum_posts", targetRecordId: post.id, details: { reason, communityId: post.communityId } });
    if (post.authorId !== actor) await notifySafely({ userId: post.authorId, ...notificationText("forum.post_updated_by_moderator", { title: post.title }), type: "FORUM_MODERATION", targetKind: "forum_post", targetId: post.id });
    await notifyReportsReviewed(closedReporters, post.id);
    return (await presentPosts([updated], actorId, actorRole))[0];
  },

  async addComment(postId: string, input: { content: string; parentCommentId?: string; references?: ReferenceInput[] }, userId: string, actorRole?: UserRole) {
    const post = await resolvePost(postId);
    const authorId = await resolveUserId(userId);
    await assertCanViewPost(post, userId, actorRole);
    await assertResearchCommunityWritable(post, authorId, actorRole);
    await forumModerationService.assertForumRestriction(userId, "REPLY", [post.communityId, post.researchCommunityId]);
    const parent = input.parentCommentId ? await resolveComment(input.parentCommentId) : undefined;
    const body = cleanForumText(input.content);
    if (!body || body.length > 10000) throw AppError.badRequest("Response content must contain 1 to 10000 characters");
    await assertLinkLimitForNewAccount(authorId, body);
    const references = await prepareReferences(input.references, body);
    const prisma = getPrisma();
    const result = await prisma.$transaction(async (tx) => {
      // Match comment moderation's lock order (response, then root).
      if (parent) {
        await tx.$queryRaw`SELECT id FROM forum_comments WHERE id = ${parent.id}::uuid FOR UPDATE`;
        const target = await tx.forumComment.findUnique({ where: { id: parent.id } });
        if (!target || target.postId !== post.id || target.status !== "active") throw AppError.badRequest("Reply target is unavailable or belongs to another discussion");
      }
      if (post.communityId) {
        await tx.$queryRaw`SELECT id FROM communities WHERE id = ${post.communityId}::uuid FOR SHARE`;
        const community = await tx.community.findUnique({ where: { id: post.communityId } });
        if (!community || community.status !== "ACTIVE") throw AppError.conflict("Archived categories are read-only");
        // Keep access rules on old group topics; categories need no membership.
        if (!community.isForumCategory) {
          await tx.$queryRaw`SELECT id FROM community_memberships WHERE community_id = ${post.communityId}::uuid AND user_id = ${authorId}::uuid FOR SHARE`;
          const membership = await tx.communityMembership.findUnique({ where: { communityId_userId: { communityId: post.communityId, userId: authorId } } });
          if (membership?.status !== "active") throw AppError.forbidden("This discussion is unavailable");
        }
      }
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${post.id}::uuid FOR UPDATE`;
      const root = await tx.forumPost.findUnique({ where: { id: post.id } });
      if (!root || ["deleted", "hidden"].includes(root.status)) throw AppError.notFound("Forum post not found");
      if (root.status !== "active") throw AppError.conflict("This discussion is locked. Your reply was not posted");
      // Paper references expose metadata only, never private files/full text.
      const paperIds = [...new Set(references.flatMap((reference) => reference.paperId ? [reference.paperId] : []))].sort();
      if (paperIds.length) {
        await tx.$queryRaw`SELECT id FROM papers WHERE id = ANY(${paperIds}::uuid[]) ORDER BY id FOR SHARE`;
        if (await tx.paper.count({ where: { id: { in: paperIds }, dataStatus: "active" } }) !== paperIds.length) throw AppError.badRequest("A referenced paper is no longer publicly available");
      }
      // Preserve the actual clicked response. The UI, not the relationship, is flat.
      // The root lock serializes allocation, including replies no longer visible.
      const lastNumber = await tx.forumComment.aggregate({ where: { postId: root.id }, _max: { postNumber: true } });
      const created = await tx.forumComment.create({ data: { postId: root.id, postNumber: (lastNumber._max.postNumber ?? 1) + 1, authorId, parentCommentId: parent?.id, body } });
      if (references.length) await tx.forumReference.createMany({ data: references.map((reference) => ({ ...reference, commentId: created.id, createdById: authorId })) });
      await tx.forumPost.update({ where: { id: root.id }, data: { commentCount: { increment: 1 }, lastActivityAt: created.createdAt } });
      const followers = await tx.forumThreadFollow.findMany({ where: { postId: root.id }, select: { userId: true, notificationLevel: true } });
      const recipients = new Map(followers.filter((follow) => follow.notificationLevel === "WATCHING").map((follow) => [follow.userId, "FORUM_RESPONSE_CREATED"]));
      if (!parent) recipients.set(root.authorId, "FORUM_RESPONSE_CREATED");
      if (parent) recipients.set(parent.authorId, "FORUM_REPLY_CREATED");
      if (references.length && root.linkedResearchGapId) {
        const gap = await tx.researchGap.findUnique({ where: { id: root.linkedResearchGapId }, select: { userId: true } });
        if (gap && !recipients.has(gap.userId)) recipients.set(gap.userId, "FORUM_CITATION_ADDED_TO_GAP_DISCUSSION");
      }
      recipients.delete(authorId);
      for (const preference of followers) if (preference.notificationLevel === "MUTED") recipients.delete(preference.userId);
      const notifications = await Promise.all([...recipients].map(([recipientId, type]) => notificationService.create({
        userId: recipientId,
        ...notificationText(type === "FORUM_REPLY_CREATED" ? "forum.reply_to_your_response" : type === "FORUM_CITATION_ADDED_TO_GAP_DISCUSSION" ? "forum.citation_in_gap_discussion" : "forum.discussion_activity", { title: root.title }),
        type, targetKind: "forum_post", targetId: root.id,
      }, tx)));
      // Build the response before commit so a presenter failure cannot be reported
      // as a failed submission after the reply was already persisted.
      const presented = (await presentComments([created], userId, root.acceptedCommentId, tx))[0];
      return { presented, notifications };
    }, { timeout: 15000 });
    // In-app notifications are committed atomically. Push delivery is best-effort,
    // uses the existing queue/job IDs, and cannot reject a successful submission.
    for (const notification of result.notifications) {
      void notificationService.dispatch(notification).catch((err: unknown) => logger.warn({ err, notificationId: notification.id }, "Forum push enqueue failed; in-app notification remains available"));
    }
    if (references.length) {
      void auditService.log("FORUM_CITATION_ADDED", {
        userId,
        targetTableName: "forum_posts",
        targetRecordId: post.id,
        details: { referenceCount: references.length, linkedResearchGapId: post.linkedResearchGapId },
      });
    }
    return result.presented;
  },

  async listComments(postId: string, page: number, pageSize: number, actorId?: string, actorRole?: UserRole) {
    const post = await resolvePost(postId); if (!["active", "locked", "deleted"].includes(post.status)) throw AppError.notFound("Forum post not found");
    if (post.status === "deleted" && !(await getPrisma().forumComment.count({ where: { postId: post.id, status: { in: ["active", "deleted"] } } }))) throw AppError.notFound("Forum post not found");
    await assertCanViewPost(post, actorId, actorRole);
    const where = { postId: post.id, OR: [{ status: "active", visibilityStatus: "ACTIVE" }, { status: "deleted" }] }; const [data, total] = await Promise.all([
      getPrisma().forumComment.findMany({ where, orderBy: { postNumber: "asc" }, skip: (page - 1) * pageSize, take: pageSize }), getPrisma().forumComment.count({ where }),
    ]);
    return { data: await presentComments(data, actorId, post.acceptedCommentId), meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
  },
  async updateComment(commentId: string, input: { content: string; references?: ReferenceInput[] }, userId: string) {
    const comment = await resolveComment(commentId); if (comment.status === "deleted") throw AppError.notFound("Comment not found");
    const post = await getPrisma().forumPost.findUniqueOrThrow({ where: { id: comment.postId } });
    await forumModerationService.assertForumRestriction(userId, "POSTING", [post.communityId, post.researchCommunityId]);
    const actorId = await resolveUserId(userId);
    if (comment.authorId !== actorId) throw AppError.forbidden("Only the author can edit this comment");
    await assertResearchCommunityWritable(post, actorId);
    if (post.status === "locked") throw AppError.conflict("Responses in a locked discussion cannot be edited");
    // An edit follows the rules of a new response.
    const body = cleanForumText(input.content);
    if (!body || body.length > 10000) throw AppError.badRequest("Response content must contain 1 to 10000 characters");
    await assertLinkLimitForNewAccount(actorId, body);
    const references = await prepareReferences(input.references ?? (await getPrisma().forumReference.findMany({ where: { commentId: comment.id } })).map((reference) => ({ ...reference, paperId: reference.paperId ?? undefined, doi: reference.doi ?? undefined, url: reference.url ?? undefined, title: reference.title ?? undefined, year: reference.year ?? undefined })), input.content, comment.body);
    const updated = await getPrisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM forum_comments WHERE id = ${comment.id}::uuid FOR UPDATE`;
      const current = await tx.forumComment.findUniqueOrThrow({ where: { id: comment.id } });
      if (current.status === "deleted") throw AppError.notFound("Comment not found");
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${comment.postId}::uuid FOR UPDATE`;
      const root = await tx.forumPost.findUniqueOrThrow({ where: { id: comment.postId } });
      if (root.status === "locked") throw AppError.conflict("Responses in a locked discussion cannot be edited");
      if (["hidden", "deleted"].includes(root.status)) throw AppError.notFound("Forum post not found");
      const revisionMax = await tx.forumCommentRevision.aggregate({ where: { commentId: comment.id }, _max: { revision: true } });
      await tx.forumCommentRevision.create({ data: {
        commentId: comment.id,
        revision: (revisionMax._max.revision ?? 0) + 1,
        body: current.body,
        editedById: actorId,
      } });
      await assertReferencePapersAvailable(tx, references);
      const result = await tx.forumComment.update({ where: { id: comment.id }, data: { body, editedAt: new Date() } });
      if (current.status === "active") await tx.forumPost.update({ where: { id: post.id }, data: { lastActivityAt: result.editedAt! } });
      if (references !== undefined) { await tx.forumReference.deleteMany({ where: { commentId: comment.id } }); if (references.length) await tx.forumReference.createMany({ data: references.map((reference) => ({ ...reference, commentId: comment.id, createdById: comment.authorId })) }); } return result; });
    return (await presentComments([updated], userId, post.acceptedCommentId))[0];
  },

  async listCommentRevisions(commentId: string, actorId?: string, actorRole?: UserRole) {
    return listCommentRevisions(commentId, actorId, actorRole);
  },
  async deleteComment(commentId: string, userId: string, role: UserRole) {
    const comment = await resolveComment(commentId); if (comment.status === "deleted") throw AppError.notFound("Comment not found"); if (comment.authorId !== await resolveUserId(userId) && role !== "admin") throw AppError.forbidden();
    await getPrisma().$transaction(async (tx) => {
      const changed = await tx.forumComment.updateMany({ where: { id: comment.id, status: comment.status }, data: { status: "deleted", moderationVersion: { increment: 1 } } });
      if (!changed.count) throw AppError.conflict("This response changed. Please try again");
      if (comment.status === "active") await tx.forumPost.updateMany({ where: { id: comment.postId, commentCount: { gt: 0 } }, data: { commentCount: { decrement: 1 } } });
      await tx.forumPost.updateMany({ where: { id: comment.postId, acceptedCommentId: comment.id }, data: { acceptedCommentId: null } });
      const [root, latestReply] = await Promise.all([
        tx.forumPost.findUniqueOrThrow({ where: { id: comment.postId }, select: { createdAt: true, editedAt: true } }),
        tx.forumComment.aggregate({ where: { postId: comment.postId, status: "active" }, _max: { createdAt: true, editedAt: true } }),
      ]);
      await tx.forumPost.update({ where: { id: comment.postId }, data: { lastActivityAt: latestDate(root.editedAt, root.createdAt, latestReply._max.createdAt, latestReply._max.editedAt)! } });
    });
  },
  async moderateComment(commentId: string, action: "RESPONSE_HIDDEN" | "RESPONSE_RESTORED", reason: string | undefined, actorId: string, actorRole: UserRole) {
    const comment = await resolveComment(commentId); const post = await getPrisma().forumPost.findUnique({ where: { id: comment.postId } }); if (!post) throw AppError.forbidden(); await forumModerationService.assertModerationScope("RESPONSE", comment.id, actorId, actorRole);
    if (comment.status === "deleted") throw AppError.conflict("Removed responses cannot be moderated");
    if (action === "RESPONSE_HIDDEN" && comment.status !== "active") throw AppError.conflict("This response is already hidden");
    if (action === "RESPONSE_RESTORED" && comment.status !== "hidden") throw AppError.conflict("Only a hidden response can be restored");
    const actor = await resolveUserId(actorId);
    const cleanReason = reason ? cleanForumText(reason) : undefined;
    const { updated, closedReporters } = await getPrisma().$transaction(async (tx) => {
      // Hiding or restoring decides the content, which answers every open report on it.
      const closeReports = () => closeSiblingReportsInTx(tx, { postId: post.id, commentId: comment.id }, { actorId: actor, isAdmin: actorRole === "admin", note: cleanReason, now: new Date() });
      if (action === "RESPONSE_HIDDEN") { const hidden = await hideCommentInTx(tx, comment, post, { actorId: actor, action, reason: cleanReason }); return { updated: hidden, closedReporters: await closeReports() }; }
      await tx.$queryRaw`SELECT id FROM forum_comments WHERE id = ${comment.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${post.id}::uuid FOR UPDATE`;
      const root = await tx.forumPost.findUniqueOrThrow({ where: { id: post.id } });
      if (root.communityId !== post.communityId) throw AppError.conflict("The discussion moved. Refresh and retry");
      // A moderator who restores auto-hidden content exempts it from being auto-hidden again.
      const exempt = await wasAutoHidden(tx, { postId: post.id, commentId: comment.id });
      const changed = await tx.forumComment.updateMany({ where: { id: comment.id, status: comment.status, moderationVersion: comment.moderationVersion }, data: { status: "active", visibilityStatus: "ACTIVE", ...(exempt ? { autoHideExemptAt: new Date() } : {}), moderationVersion: { increment: 1 } } });
      if (!changed.count) throw AppError.conflict("This response changed. Please try again");
      const row = await tx.forumComment.findUniqueOrThrow({ where: { id: comment.id } });
      await tx.forumPost.update({ where: { id: post.id }, data: { commentCount: { increment: 1 } } });
      const latestReply = await tx.forumComment.aggregate({ where: { postId: post.id, status: "active" }, _max: { createdAt: true, editedAt: true } });
      await tx.forumPost.update({ where: { id: post.id }, data: { lastActivityAt: latestDate(post.editedAt, post.createdAt, latestReply._max.createdAt, latestReply._max.editedAt)! } });
      await tx.forumModerationAction.create({ data: { actorId: actor, communityId: post.communityId, postId: post.id, commentId: comment.id, targetType: "RESPONSE", targetId: comment.id, action, reason: cleanReason, previousState: { status: comment.status, visibilityStatus: comment.visibilityStatus, moderationVersion: comment.moderationVersion, acceptedCommentId: root.acceptedCommentId } } });
      return { updated: row, closedReporters: await closeReports() };
    });
    await auditService.log(action, { userId: actorId, targetTableName: "forum_comments", targetRecordId: comment.id, details: { reason, communityId: post.communityId } });
    await notifyReportsReviewed(closedReporters, post.id);
    return (await presentComments([updated], actorId, action === "RESPONSE_HIDDEN" && post.acceptedCommentId === comment.id ? undefined : post.acceptedCommentId))[0];
  },
  async acceptAnswer(postId: string, commentId: string | undefined, userId: string, actorRole?: UserRole) {
    const post = await resolvePost(postId); const comment = commentId ? await resolveComment(commentId) : undefined;
    const actorId = await resolveUserId(userId);
    if (post.authorId !== actorId) throw AppError.forbidden("Only the question author can accept a response");
    await assertCanViewPost(post, userId, actorRole);
    const result = await getPrisma().$transaction(async (tx) => {
      // Use the same response → root lock order as reply/moderation operations.
      if (comment) await tx.$queryRaw`SELECT id FROM forum_comments WHERE id = ${comment.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${post.id}::uuid FOR UPDATE`;
      const root = await tx.forumPost.findUniqueOrThrow({ where: { id: post.id } });
      if (["hidden", "deleted"].includes(root.status)) throw AppError.notFound("Forum post not found");
      if (root.status !== "active") throw AppError.conflict("This discussion is locked. The accepted response was not changed");
      if (normalizeForumPostType(root.type) !== "QUESTION") throw AppError.badRequest("Only question threads can accept a response");
      const target = comment ? await tx.forumComment.findUnique({ where: { id: comment.id } }) : undefined;
      if (comment && (!target || target.postId !== root.id || target.status !== "active")) throw AppError.badRequest("The response does not belong to this question or is unavailable");
      const previousAccepted = root.acceptedCommentId && root.acceptedCommentId !== target?.id
        ? await tx.forumComment.findUnique({ where: { id: root.acceptedCommentId }, select: { authorId: true } })
        : null;
      const updated = await tx.forumPost.update({ where: { id: root.id }, data: { acceptedCommentId: target?.id ?? null } });
      const preference = target ? await tx.forumThreadFollow.findUnique({ where: { postId_userId: { postId: root.id, userId: target.authorId } } }) : null;
      const notification = target && preference?.notificationLevel !== "MUTED" && target.authorId !== root.authorId && root.acceptedCommentId !== target.id ? await notificationService.create({ userId: target.authorId, ...notificationText("forum.response_accepted", { title: root.title }), type: "FORUM_RESPONSE_ACCEPTED", targetKind: "forum_post", targetId: root.id }, tx) : undefined;
      const affectedAuthorIds = [...new Set([previousAccepted?.authorId, target?.authorId].filter((id): id is string => Boolean(id && id !== root.authorId)))];
      return { updated, notification, affectedAuthorIds };
    });
    if (result.notification) void notificationService.dispatch(result.notification).catch((err: unknown) => logger.warn({ err }, "Accepted-response push failed; in-app notification remains available"));
    for (const affectedUserId of result.affectedAuthorIds) {
      void syncUserPoints(affectedUserId).catch((err: unknown) => logger.warn({ err, userId: affectedUserId }, "Failed to sync ranking points after accepted answer update"));
    }
    return (await presentPosts([result.updated], userId))[0];
  },

  async react(subjectKind: "post" | "comment", subjectId: string, reaction: ForumReactionName, active: boolean, userId: string, actorRole: UserRole) {
    const prisma = getPrisma();
    const resolvedUserId = await resolveUserId(userId);
    const subject = subjectKind === "post" ? await resolvePost(subjectId) : await resolveComment(subjectId);
    const post = subjectKind === "post"
      ? subject as Awaited<ReturnType<typeof resolvePost>>
      : await prisma.forumPost.findUnique({ where: { id: (subject as Awaited<ReturnType<typeof resolveComment>>).postId } });
    if (!post || !["active", "locked"].includes(post.status) || (subjectKind === "comment" && subject.status !== "active")) throw AppError.notFound("Reaction target not found");
    await assertCanViewPost(post, userId, actorRole);
    await assertResearchCommunityWritable(post, resolvedUserId, actorRole);
    const metric = await prisma.$transaction(async (tx) => {
      // The subject row lock serializes reactions on the same content, so the stored LIKE count stays exact.
      if (subjectKind === "post") await tx.$queryRaw`SELECT id FROM forum_posts WHERE id = ${subject.id}::uuid FOR UPDATE`;
      else await tx.$queryRaw`SELECT id FROM forum_comments WHERE id = ${subject.id}::uuid FOR UPDATE`;
      const target = { targetType: subjectKind, targetId: subject.id, userId: resolvedUserId };
      if (active) {
        await tx.forumReaction.upsert({
          where: { targetType_targetId_userId: target },
          create: { ...target, reaction },
          update: { reaction, createdAt: new Date() },
        });
      } else {
        // A delayed removal of an old choice must not clear a newer reaction.
        await tx.forumReaction.deleteMany({ where: { ...target, reaction } });
      }
      // `voteScore` (and `score`) ranks the Popular feed and feeds the For you quality signal: LIKE reactions from
      // members other than the author, so nobody raises their own content.
      const likes = await tx.forumReaction.count({ where: { targetType: subjectKind, targetId: subject.id, reaction: "LIKE", userId: { not: subject.authorId } } });
      if (subjectKind === "post") await tx.forumPost.update({ where: { id: subject.id }, data: { voteScore: likes, score: likes } });
      else await tx.forumComment.update({ where: { id: subject.id }, data: { voteScore: likes, score: likes } });
      return (await forumReactionMetrics(subjectKind, [subject.id], resolvedUserId, tx)).get(subject.id) ?? { counts: EMPTY_REACTION_COUNTS(), viewerReactions: [], reactors: {} };
    });
    if (resolvedUserId !== subject.authorId) {
      void syncUserPoints(subject.authorId).catch((err: unknown) => logger.warn({ err, userId: subject.authorId }, "Failed to sync ranking points after forum reaction"));
    }
    return { subjectKind, subjectId: publicDatabaseId(subject), reaction, active, ...metric };
  },

  async follow(postInput: string, userInput: string, following: boolean, actorRole: UserRole = "user") {
    const [post, userId] = await Promise.all([resolvePost(postInput), resolveUserId(userInput)]);
    if (!["active", "locked"].includes(post.status)) throw AppError.notFound("Forum discussion not found");
    await assertCanViewPost(post, userInput, actorRole);
    if (following) await getPrisma().forumThreadFollow.upsert({ where: { postId_userId: { postId: post.id, userId } }, create: { postId: post.id, userId }, update: { notificationLevel: "WATCHING" } });
    else await getPrisma().forumThreadFollow.deleteMany({ where: { postId: post.id, userId } });
    return { following };
  },

  async setNotificationLevel(postInput: string, userInput: string, level: "WATCHING" | "TRACKING" | "NORMAL" | "MUTED", actorRole: UserRole = "user") {
    if (!["WATCHING", "TRACKING", "NORMAL", "MUTED"].includes(level)) throw AppError.badRequest("Invalid notification level");
    const [post, userId] = await Promise.all([resolvePost(postInput), resolveUserId(userInput)]);
    if (!["active", "locked"].includes(post.status)) throw AppError.notFound("Forum discussion not found");
    await assertCanViewPost(post, userInput, actorRole);
    await getPrisma().forumThreadFollow.upsert({ where: { postId_userId: { postId: post.id, userId } }, create: { postId: post.id, userId, notificationLevel: level }, update: { notificationLevel: level } });
    return { level, following: level === "WATCHING" || level === "TRACKING" };
  },

  async contextOptions(userInput: string, query?: string) {
    const userId = await resolveUserId(userInput); const prisma = getPrisma();
    const [memberships, ownedProjects] = await Promise.all([
      prisma.projectMember.findMany({ where: { userId, status: "ACTIVE" }, select: { projectId: true } }),
      prisma.project.findMany({ where: { ownerId: userId, status: { not: "ARCHIVED" }, deletedAt: null }, select: { id: true } }),
    ]);
    const accessibleProjectIds = [...new Set([...memberships.map((membership) => membership.projectId), ...ownedProjects.map((project) => project.id)])];
    const search = query?.trim();
    const savedBookmarkRows = await prisma.bookmark.findMany({ where: { userId, paperId: { not: null } }, select: { paperId: true }, orderBy: { createdAt: "desc" }, take: 50 });
    const savedPaperIds = savedBookmarkRows.flatMap((row) => row.paperId ? [row.paperId] : []);
    const matchingAuthors = search ? await prisma.paperAuthor.findMany({ where: { displayName: { contains: search, mode: "insensitive" } }, select: { paperId: true }, distinct: ["paperId"], take: 100 }) : [];
    const [papers, savedPapers, projects, gaps] = await Promise.all([
      prisma.paper.findMany({ where: { dataStatus: "active", ...(search ? { OR: [{ title: { contains: search, mode: "insensitive" } }, { doi: { contains: search, mode: "insensitive" } }, { id: { in: matchingAuthors.map((author) => author.paperId) } }] } : {}) }, select: { id: true, legacyMongoId: true, title: true, doi: true, journalName: true, publicationYear: true }, orderBy: { citationCount: "desc" }, take: 20 }),
      savedPaperIds.length ? prisma.paper.findMany({ where: { id: { in: savedPaperIds }, dataStatus: "active", ...(search ? { OR: [{ title: { contains: search, mode: "insensitive" } }, { doi: { contains: search, mode: "insensitive" } }, { id: { in: matchingAuthors.map((author) => author.paperId) } }] } : {}) }, select: { id: true, legacyMongoId: true, title: true, doi: true, publicationYear: true } }) : [],
      prisma.project.findMany({ where: { visibility: { in: ["PUBLIC", "PUBLIC_SUMMARY"] }, deletedAt: null, OR: [{ ownerId: userId }, { id: { in: accessibleProjectIds } }], ...(search ? { title: { contains: search, mode: "insensitive" } } : {}) }, select: { id: true, legacyMongoId: true, title: true, visibility: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
      prisma.researchGap.findMany({ where: { AND: [
        { OR: [{ userId }, { projectId: { in: accessibleProjectIds } }] },
        ...(search ? [{ OR: [{ title: { contains: search, mode: "insensitive" as const } }, { topic: { contains: search, mode: "insensitive" as const } }] }] : []),
      ] }, select: { id: true, legacyMongoId: true, title: true, topic: true, forumShareable: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
    ]);
    const authorRows = await prisma.paperAuthor.findMany({ where: { paperId: { in: papers.map((paper) => paper.id) } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } });
    return {
      papers: papers.map((paper) => ({ id: publicDatabaseId(paper), title: paper.title, doi: paper.doi ?? undefined, publicationYear: paper.publicationYear, venue: paper.journalName ?? undefined, authors: authorRows.filter((author) => author.paperId === paper.id).slice(0, 30).map((author) => author.displayName) })),
      savedPapers: savedPaperIds.flatMap((savedId) => {
        const paper = savedPapers.find((candidate) => candidate.id === savedId);
        return paper ? [{ id: publicDatabaseId(paper), title: paper.title, doi: paper.doi ?? undefined, publicationYear: paper.publicationYear }] : [];
      }),
      projects: projects.map((project) => ({ id: publicDatabaseId(project), title: project.title, visibility: project.visibility })),
      gaps: gaps.map((gap) => ({ id: publicDatabaseId(gap), title: gap.title, topic: gap.topic, forumShareable: gap.forumShareable })),
    };
  },

  async makeGapShareable(gapInput: string, userInput: string) {
    const userId = await resolveUserId(userInput);
    const gap = await getPrisma().researchGap.findUnique({ where: idWhere(gapInput) });
    if (!gap) throw AppError.notFound("Research gap not found");
    if (gap.userId !== userId) {
      const project = gap.projectId ? await getPrisma().project.findUnique({ where: { id: gap.projectId } }) : null;
      if (!project || project.ownerId !== userId) throw AppError.forbidden("Only the gap creator or project owner can share this gap in the forum");
    }
    await getPrisma().researchGap.update({ where: { id: gap.id }, data: { forumShareable: true } });
    await auditService.log("FORUM_GAP_SHARED", { userId, targetTableName: "research_gaps", targetRecordId: gap.id });
    return { forumShareable: true };
  },

  async report(targetType: "post" | "comment", targetId: string, input: { reason: string; description?: string }, userId: string) {
    const reason = input.reason === "PLAGIARISM_OR_COPYRIGHT" ? "COPYRIGHT_CONCERN" : input.reason;
    return forumModerationService.createReport({ targetType, targetId, reason, description: input.description }, userId);
  },
  async listReports(
    communityId: string | undefined,
    status: "open" | "claimed" | "under_review" | "escalated" | "reviewed" | "resolved" | "dismissed" | "all",
    actorId: string,
    actorRole: UserRole,
  ) {
    let resolvedCommunityId: string | undefined;
    if (communityId) {
      const community = await resolveCommunity(communityId); resolvedCommunityId = community.id;
      if (!(await canModerate(community.id, actorId, actorRole))) throw AppError.forbidden();
    } else if (actorRole !== "admin") throw AppError.forbidden("Administrator access is required for the global moderation queue");
    const reports = await getPrisma().contentReport.findMany({
      // A community scope is the forum category or the research community the reported post belongs to.
      where: { ...(resolvedCommunityId ? { OR: [{ communityId: resolvedCommunityId }, { researchCommunityId: resolvedCommunityId }] } : {}), ...(status === "all" ? {} : { status }) },
      orderBy: { createdAt: status === "open" ? "asc" : "desc" }, take: 200,
    });
    const visible = await filterReportsByPostVisibility(reports as ReportRecord[], { userId: actorId, role: actorRole });
    // A moderator never sees who reported their own content; such reports go to Admin.
    return presentReports(actorRole === "admin" ? visible : await withoutReportsOnOwnContent(visible, await resolveUserId(actorId)));
  },
  async listModerationActions(communityId: string | undefined, actorId: string, actorRole: UserRole) {
    let resolvedCommunityId: string | undefined;
    if (communityId) {
      const community = await resolveCommunity(communityId); resolvedCommunityId = community.id;
      if (!(await canModerate(community.id, actorId, actorRole))) throw AppError.forbidden();
    } else if (actorRole !== "admin") throw AppError.forbidden("Administrator access is required for the global moderation history");
    // Actions are stored with the forum category; a research community's history is the actions on its posts.
    const researchPostIds = resolvedCommunityId ? (await getPrisma().forumPost.findMany({ where: { researchCommunityId: resolvedCommunityId }, select: { id: true }, take: 2000 })).map((post) => post.id) : [];
    const actions = await getPrisma().forumModerationAction.findMany({ where: resolvedCommunityId ? { OR: [{ communityId: resolvedCommunityId }, ...(researchPostIds.length ? [{ postId: { in: researchPostIds } }] : [])] } : {}, orderBy: { createdAt: "desc" }, take: 200 });
    return presentModerationActions(actions);
  },
  async reviewReport(reportId: string, input: { status: "reviewed" | "resolved" | "dismissed"; moderationNote?: string }, actorId: string, actorRole: UserRole) {
    const report = await getPrisma().contentReport.findUnique({ where: idWhere(reportId) }); if (!report) throw AppError.notFound("Content report not found"); if (!(await canModerateScoped(report, actorId, actorRole))) throw AppError.forbidden();
    const actor = await resolveUserId(actorId); const action = input.status === "dismissed" ? "REPORT_DISMISSED" : "REPORT_RESOLVED";
    if ((report.status === "escalated" || report.escalatedAt || report.reason === "COPYRIGHT_CONCERN") && actorRole !== "admin") throw AppError.forbidden("Escalated reports require Admin review");
    if (actorRole !== "admin") {
      await forumModerationService.assertModerationScope(report.commentId ? "RESPONSE" : "THREAD", report.commentId ?? report.targetId ?? report.postId ?? "", actorId, actorRole);
      if (report.assignedToId !== actor || !report.claimExpiresAt || report.claimExpiresAt <= new Date()) throw AppError.conflict("Claim this report before taking action");
    }
    if (["resolved", "dismissed", "reviewed"].includes(report.status)) throw AppError.conflict("Report is already resolved");
    const updated = await getPrisma().$transaction(async (tx) => {
      const changed = await tx.contentReport.updateMany({ where: { id: report.id, version: report.version, status: report.status, ...(actorRole !== "admin" ? { assignedToId: actor, claimExpiresAt: { gt: new Date() } } : {}) }, data: { ...input, reviewedById: actor, reviewedAt: new Date(), resolvedAt: new Date(), version: { increment: 1 } } });
      if (!changed.count) throw AppError.conflict("Report changed. Refresh and retry");
      const row = await tx.contentReport.findUniqueOrThrow({ where: { id: report.id } });
      await tx.forumModerationAction.create({ data: { actorId: actor, communityId: report.communityId, reportId: report.id, action, reason: input.moderationNote } });
      return row;
    });
    await auditService.log(action, { userId: actorId, targetTableName: "forum_content_reports", targetRecordId: report.id, details: input });
    await notifySafely({ userId: report.reporterId, ...notificationText("forum.report_reviewed"), type: "FORUM_MODERATION", targetKind: report.postId ? "forum_post" : undefined, targetId: report.postId ?? undefined });
    return (await presentReports([updated as ReportRecord]))[0];
  },
};
