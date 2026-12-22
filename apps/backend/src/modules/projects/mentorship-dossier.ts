import { AppError } from "../../common/exceptions/app-error.js";
import { visibleOrcidFeaturedWorks } from "../academic-profiles/orcid-featured-visibility.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { readResearchClassification } from "../taxonomy/research-classification.service.js";
import { canShareMentorshipProfile, parseMentorshipProfile, sharedMentoringNeeds } from "./mentorship-two-way.js";
import {
  mentorDefaultPermissions,
  type DossierAccessSummary,
  type DossierCompetencies,
  type DossierCompetencyItem,
  type DossierExpectations,
  type DossierFeaturedWork,
  type DossierProvenance,
  type DossierPublicLink,
  type DossierStudentProfile,
  type DossierTeamMemberSummary,
  type InvitationDossier,
  type InvitationDossierInput,
  type InvitationProjectDetails,
  type MentorAccessPolicy,
  type MentorPermission,
  type MentorPolicyInput,
  type MentorRole,
  type ProjectStatus,
} from "@trend/shared-types";
import { z } from "zod";
import { createHash } from "node:crypto";
import type { MentorInvitationContext } from "@trend/shared-types";
import { hasMeaningfulResearchText, MENTOR_SUPPORT_AREAS, resolveDiscoveryProfileStage } from "@trend/shared-types";
import { validateMentorPermissions } from "./mentor-access.service.js";
import type { WorkspaceDb } from "./workspace-access.js";

const trimmedString = (max: number) => z.string().trim().max(max);
const stringArray = (maxItems: number, maxLen: number) => z.array(trimmedString(maxLen).min(1)).max(maxItems);
const isStandardSupport = (value: string) => MENTOR_SUPPORT_AREAS.some(area => area.id === value);
const invitationSupportAreasSchema = z.array(trimmedString(80).min(1).refine(value => isStandardSupport(value) || hasMeaningfulResearchText(value), "Describe the requested support"))
  .max(9)
  .refine(items => new Set(items.map(item => item.toLowerCase())).size === items.length, "Support areas must be distinct")
  .refine(items => items.filter(item => !isStandardSupport(item)).length <= 1, "Add at most one other support area")
  .default([]);

export const dossierExpectationsSchema = z.object({
  supportAreas: stringArray(10, 80).default([]),
  expectedPeriod: trimmedString(120).optional(),
  meetingFrequency: trimmedString(120).optional(),
  expectedMilestone: trimmedString(200).optional(),
  preferredChannel: trimmedString(120).optional(),
  proposedNote: trimmedString(500).optional(),
}).strict();

export const invitationDossierInputSchema = z.object({
  presentation: z.literal("BRIEF").optional(),
  shareProjectDetails: z.boolean().optional(),
  discoveryProfileToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  sharedNeedScopeIds: z.array(z.string().regex(/^specific-[a-f0-9]{64}$/)).max(16).refine(ids => new Set(ids).size === ids.length).optional(),
  researchField: trimmedString(120).optional(),
  researchSummary: trimmedString(2000).optional(),
  additionalMessage: trimmedString(1000).optional(),
  sharingConfirmed: z.boolean().optional(),
  approvedObjective: trimmedString(500).optional(),
  keywords: stringArray(12, 50).optional(),
  shareRepresentativeProfile: z.boolean().optional(),
  shareRepresentativeLinks: z.boolean().optional(),
  shareRepresentativeWorks: z.boolean().optional(),
  shareTeamOverview: z.boolean().optional(),
  shareCompetencies: z.boolean().optional(),
  teamOverviewNote: trimmedString(400).optional(),
  researchMethods: stringArray(12, 80).optional(),
  researchTools: stringArray(12, 80).optional(),
  expectations: dossierExpectationsSchema.optional(),
}).strict();

/** New outbound invitations require an intentionally approved, useful research brief. */
export const officialInvitationDossierSchema = invitationDossierInputSchema.extend({
  researchSummary: z.string().trim().max(2000).refine(hasMeaningfulResearchText, "Describe the research question or direction; avoid empty text and placeholders"),
  sharingConfirmed: z.literal(true),
  expectations: dossierExpectationsSchema.extend({ supportAreas: invitationSupportAreasSchema }).optional(),
}).strict().superRefine((input, context) => {
  if (input.presentation !== "BRIEF") return;
  const allowed = new Set([
    "presentation",
    "shareProjectDetails",
    "discoveryProfileToken",
    "sharedNeedScopeIds",
    "researchSummary",
    "sharingConfirmed",
    "expectations",
    "shareRepresentativeProfile",
    "shareRepresentativeLinks",
    "shareRepresentativeWorks",
    "shareTeamOverview",
    "shareCompetencies",
    "teamOverviewNote",
  ]);
  if (Object.keys(input).some(key => !allowed.has(key)) || input.expectations && Object.keys(input.expectations).some(key => key !== "supportAreas")) {
    context.addIssue({ code: "custom", message: "A short invitation shares only the displayed project details, introduction, team profiles, and optional support areas" });
  }
});

const INTEGRITY_NOTICE =
  "Các kỹ năng, phương pháp, công cụ và kinh nghiệm do thành viên tự khai báo trừ khi được gắn nhãn xác minh đơn vị hoặc công bố công khai. Hệ thống không chấm điểm hay xếp hạng chất lượng nhóm.";

const BEFORE_ACCEPT_NOTICE =
  "Trước khi chấp nhận, Thầy/Cô chỉ xem được Hồ sơ mời hướng dẫn và tệp đính kèm của lời mời; không truy cập bản thảo, kế hoạch, dữ liệu hay trao đổi nội bộ của dự án.";

const AFTER_ACCEPT_NOTICE =
  "Nếu Thầy/Cô chấp nhận với vai trò đề xuất, quyền truy cập và tài nguyên đã chọn sẽ được kích hoạt (cả hai bên có thể điều chỉnh hoặc kết thúc bất kỳ lúc nào).";

function cleanList(items: readonly (string | null | undefined)[] | undefined, max = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items ?? []) {
    const trimmed = typeof item === "string" ? item.trim() : "";
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

function fieldPrivate(privacy: Record<string, unknown> | null | undefined, keys: string[], viewerIsSelf: boolean): boolean {
  if (viewerIsSelf || !privacy || typeof privacy !== "object") return false;
  return keys.some(k => privacy[k] === "PRIVATE");
}

function formatYearLabel(cohort?: string | null, startYear?: number | null): string | undefined {
  const cleanedCohort = cohort?.trim();
  if (cleanedCohort) return cleanedCohort;
  if (typeof startYear === "number" && startYear >= 1980 && startYear <= 2100) return `Khóa ${startYear}`;
  return undefined;
}

function truncateText(text: string | null | undefined, max = 320): string | undefined {
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

interface ProfileBundle {
  user: {
    id: string;
    legacyMongoId: string | null;
    fullName: string;
    avatarUrl: string | null;
    institution: string | null;
    researchInterests: string[];
  };
  profile: {
    id: string;
    userId: string;
    academicRole: string | null;
    positionTitle: string | null;
    headline: string | null;
    biography: string | null;
    affiliationStartYear: number | null;
    researchKeywords: string[];
    skills: string[];
    expertiseAreas: string[];
    profileVisibility: string;
    privacySettings: unknown;
    roleVerificationStatus: string;
    positionStatus: string;
    avatarStorageKey: string | null;
    avatarUpdatedAt: Date | null;
  } | null;
  affiliation: {
    institutionName: string;
    department: string | null;
    positionTitle: string | null;
    cohort: string | null;
    programId: string | null;
    verificationStatus: string;
  } | null;
  programName?: string;
  links: Array<{
    provider: string;
    label: string | null;
    profileUrl: string | null;
    verificationStatus: string;
    visibility: string;
  }>;
  works: Array<{
    id: string;
    kind: string;
    title: string | null;
    year: number | null;
    doi: string | null;
    source: string;
  }>;
}

async function loadProfileBundles(db: WorkspaceDb, userIds: string[]): Promise<Map<string, ProfileBundle>> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueIds.length) return new Map();

  const [users, profiles, affiliations, links] = await Promise.all([
    db.user.findMany({
      where: { id: { in: uniqueIds }, isActive: true, accountStatus: "ACTIVE" },
      select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true, institution: true, researchInterests: true },
    }),
    db.academicProfile.findMany({
      where: { userId: { in: uniqueIds } },
      select: {
        id: true,
        userId: true,
        academicRole: true,
        positionTitle: true,
        headline: true,
        biography: true,
        affiliationStartYear: true,
        researchKeywords: true,
        skills: true,
        expertiseAreas: true,
        profileVisibility: true,
        privacySettings: true,
        roleVerificationStatus: true,
        positionStatus: true,
        avatarStorageKey: true,
        avatarUpdatedAt: true,
      },
    }),
    db.affiliation.findMany({
      where: { userId: { in: uniqueIds }, isCurrent: true },
      orderBy: [{ isPrimary: "desc" }, { verificationStatus: "asc" }, { createdAt: "desc" }],
      select: {
        userId: true,
        institutionName: true,
        department: true,
        positionTitle: true,
        cohort: true,
        programId: true,
        verificationStatus: true,
      },
    }),
    db.academicIdentityLink.findMany({
      where: { userId: { in: uniqueIds }, visibility: { not: "PRIVATE" } },
      select: { userId: true, provider: true, label: true, profileUrl: true, verificationStatus: true, visibility: true },
    }),
  ]);

  const profileIds = profiles.map(p => p.id);
  const programIds = [...new Set(affiliations.map(a => a.programId).filter((v): v is string => Boolean(v)))];

  const [works, programs] = await Promise.all([
    profileIds.length
      ? db.academicFeaturedWork.findMany({
        where: { profileId: { in: profileIds } },
        orderBy: { position: "asc" },
        select: { id: true, profileId: true, kind: true, title: true, year: true, doi: true, source: true },
      })
      : Promise.resolve([]),
    programIds.length
      ? db.academicProgram.findMany({
        where: { id: { in: programIds } },
        select: { id: true, name: true },
      })
      : Promise.resolve([]),
  ]);

  const programMap = new Map(programs.map(p => [p.id, p.name]));
  const profileMap = new Map(profiles.map(p => [p.userId, p]));
  const affiliationMap = new Map<string, (typeof affiliations)[number]>();
  for (const a of affiliations) if (!affiliationMap.has(a.userId)) affiliationMap.set(a.userId, a);
  const linksMap = new Map<string, typeof links>();
  for (const l of links) {
    const bucket = linksMap.get(l.userId) ?? [];
    bucket.push(l);
    linksMap.set(l.userId, bucket);
  }
  const worksMap = new Map<string, typeof works>();
  for (const w of await visibleOrcidFeaturedWorks(db, works, profiles)) {
    const bucket = worksMap.get(w.profileId) ?? [];
    bucket.push(w);
    worksMap.set(w.profileId, bucket);
  }

  const result = new Map<string, ProfileBundle>();
  for (const user of users) {
    const profile = profileMap.get(user.id) ?? null;
    const affiliation = affiliationMap.get(user.id) ?? null;
    result.set(user.id, {
      user,
      profile,
      affiliation,
      programName: affiliation?.programId ? programMap.get(affiliation.programId) : undefined,
      links: linksMap.get(user.id) ?? [],
      works: profile ? (worksMap.get(profile.id) ?? []) : [],
    });
  }
  return result;
}

function projectStudentProfile(
  bundle: ProfileBundle | undefined,
  viewerId: string | undefined,
  options: { shareProfile?: boolean; shareLinks?: boolean; shareWorks?: boolean } = {},
): DossierStudentProfile | null {
  if (!bundle) return null;
  const { user, profile, affiliation, programName, links, works } = bundle;
  const viewerIsSelf = user.id === viewerId;
  const isPrivateProfile = !viewerIsSelf && profile?.profileVisibility === "PRIVATE";
  const allowFullProfile = options.shareProfile !== false && !isPrivateProfile;
  const privacy = (profile?.privacySettings && typeof profile.privacySettings === "object"
    ? (profile.privacySettings as Record<string, unknown>)
    : null);

  if (!allowFullProfile || !profile) return null;

  const hideAffiliation = fieldPrivate(privacy, ["affiliation", "institution"], viewerIsSelf);
  const hideBio = fieldPrivate(privacy, ["biography", "headline"], viewerIsSelf);
  const hideInterests = fieldPrivate(privacy, ["researchInterests", "interests"], viewerIsSelf);
  const hideSkills = fieldPrivate(privacy, ["skills"], viewerIsSelf);
  const hideExpertise = fieldPrivate(privacy, ["expertise", "expertiseAreas"], viewerIsSelf);
  const hideWorks = fieldPrivate(privacy, ["featuredWorks", "works"], viewerIsSelf) || options.shareWorks === false;
  const hideLinks = fieldPrivate(privacy, ["links", "identities", "externalIdentities"], viewerIsSelf) || options.shareLinks === false;

  const affiliationVerified = !hideAffiliation && Boolean(
    affiliation?.verificationStatus === "VERIFIED" || profile?.positionStatus === "VERIFIED",
  );

  const publicLinks: DossierPublicLink[] = hideLinks
    ? []
    : links
      .filter(l => typeof l.profileUrl === "string" && /^https?:\/\//i.test(l.profileUrl))
      .slice(0, 5)
      .map(l => ({
        provider: l.provider,
        label: l.label ?? undefined,
        profileUrl: l.profileUrl!,
        verified: l.verificationStatus === "PROVIDER_CONNECTED",
      }));

  const featuredWorks: DossierFeaturedWork[] = hideWorks
    ? []
    : works
      .filter(w => Boolean(w.title?.trim()))
      .slice(0, 5)
      .map(w => ({
        id: w.id,
        kind: w.kind,
        title: w.title!.trim(),
        year: w.year ?? undefined,
        doi: w.doi ?? undefined,
        provenance: w.doi || w.source === "CROSSREF" || w.source === "ORCID" ? "PUBLIC_WORK" : "SELF_DECLARED",
      }));

  const researchInterests = hideInterests
    ? []
    : cleanList([...(user.researchInterests ?? []), ...(profile?.researchKeywords ?? [])], 10);
  const skills = hideSkills ? [] : cleanList(profile?.skills, 12);
  const expertiseAreas = hideExpertise ? [] : cleanList(profile?.expertiseAreas, 10);

  const provenanceSet = new Set<DossierProvenance>();
  if (affiliationVerified) provenanceSet.add("VERIFIED_AFFILIATION");
  if (publicLinks.some(l => l.verified)) provenanceSet.add("VERIFIED_IDENTITY");
  if (featuredWorks.some(w => w.provenance === "PUBLIC_WORK")) provenanceSet.add("PUBLIC_WORK");
  if (skills.length || expertiseAreas.length || researchInterests.length || profile?.headline || profile?.biography) {
    provenanceSet.add("SELF_DECLARED");
  }

  const canLinkAcademicProfile = viewerIsSelf
    || profile?.profileVisibility === "PUBLIC"
    || profile?.profileVisibility === "MEMBERS_ONLY";

  return {
    _id: user.id,
    fullName: user.fullName || "Thành viên nhóm",
    avatarUrl: resolveCanonicalAvatarUrl(user, profile, { viewerId, authenticatedViewer: true }),
    profileUrl: canLinkAcademicProfile ? `/academics/${publicDatabaseId(user)}` : undefined,
    academicRole: profile?.academicRole ?? undefined,
    institutionName: hideAffiliation ? undefined : (affiliation?.institutionName || user.institution || undefined),
    department: hideAffiliation ? undefined : (affiliation?.department ?? undefined),
    programName: hideAffiliation ? undefined : programName,
    academicYearLabel: hideAffiliation ? undefined : formatYearLabel(affiliation?.cohort, profile?.affiliationStartYear),
    positionTitle: hideAffiliation ? undefined : (affiliation?.positionTitle || profile?.positionTitle || undefined),
    headline: hideBio ? undefined : truncateText(profile?.headline, 160),
    shortBio: hideBio ? undefined : truncateText(profile?.biography, 320),
    researchMethods: fieldPrivate(privacy, ["expertise", "methods", "methodologies"], viewerIsSelf) ? [] : cleanList(Array.isArray(privacy?.researchMethods) ? privacy.researchMethods.filter((v: unknown): v is string => typeof v === "string") : [], 8),
    researchInterests,
    skills,
    expertiseAreas,
    featuredWorks,
    publicLinks,
    affiliationVerified,
    verifiedLecturer: profile?.academicRole === "LECTURER" && profile?.roleVerificationStatus === "VERIFIED",
    provenance: [...provenanceSet],
  };
}

function projectTeamMemberSummary(
  bundle: ProfileBundle,
  projectRole: "OWNER" | "MEMBER",
  viewerId: string | undefined,
  roleNote?: string | null,
): DossierTeamMemberSummary | null {
  const viewerIsSelf = bundle.user.id === viewerId;
  // Require an explicit non-PRIVATE profile (or self) before surfacing a teammate in a team overview.
  if (!viewerIsSelf && (!bundle.profile || bundle.profile.profileVisibility === "PRIVATE")) return null;
  const projected = projectStudentProfile(bundle, viewerId, { shareProfile: true, shareLinks: true, shareWorks: true });
  if (!projected || projected.redacted) return null;
  return {
    _id: projected._id,
    fullName: projected.fullName,
    avatarUrl: projected.avatarUrl,
    profileUrl: projected.profileUrl,
    projectRole,
    roleNote: truncateText(roleNote, 120),
    academicRole: projected.academicRole,
    institutionName: projected.institutionName,
    department: projected.department,
    programName: projected.programName,
    academicYearLabel: projected.academicYearLabel,
    positionTitle: projected.positionTitle,
    headline: projected.headline,
    shortBio: projected.shortBio,
    researchMethods: projected.researchMethods,
    skills: projected.skills.slice(0, 8),
    researchInterests: projected.researchInterests.slice(0, 6),
    expertiseAreas: projected.expertiseAreas.slice(0, 6),
    featuredWorks: projected.featuredWorks.slice(0, 3),
    publicLinks: projected.publicLinks.slice(0, 3),
    affiliationVerified: projected.affiliationVerified,
    provenance: projected.affiliationVerified ? "VERIFIED_AFFILIATION" : "SELF_DECLARED",
  };
}

function buildSharedSkillSummary(
  representative: DossierStudentProfile | null,
  sharedMembers: DossierTeamMemberSummary[],
): string[] {
  const terms = [
    ...(representative && !representative.redacted ? [...representative.skills, ...representative.expertiseAreas] : []),
    ...sharedMembers.flatMap(m => [...m.skills, ...(m.expertiseAreas ?? [])]),
  ];
  return cleanList([...new Map(terms.map(term => [term.trim().normalize("NFC").toLocaleLowerCase(), term.trim()])).values()], 18);
}

function buildSharedRoleSummary(
  representative: DossierStudentProfile | null,
  sharedMembers: DossierTeamMemberSummary[],
): Array<{ role: "OWNER" | "MEMBER"; count: number }> {
  const ownerCount = (representative ? 1 : 0) + sharedMembers.filter(m => m.projectRole === "OWNER").length;
  const memberCount = sharedMembers.filter(m => m.projectRole === "MEMBER").length;
  const out: Array<{ role: "OWNER" | "MEMBER"; count: number }> = [];
  if (ownerCount > 0) out.push({ role: "OWNER", count: ownerCount });
  if (memberCount > 0) out.push({ role: "MEMBER", count: memberCount });
  return out;
}

function buildCompetencies(
  representative: DossierStudentProfile | null,
  sharedMembers: DossierTeamMemberSummary[],
  input: InvitationDossierInput | undefined,
): DossierCompetencies {
  if (input?.shareCompetencies === false) {
    return {
      researchMethods: [],
      technicalSkills: [],
      researchTools: [],
      experienceHighlights: [],
      teamStrengthsNote: undefined,
      integrityNotice: INTEGRITY_NOTICE,
    };
  }

  const methods = cleanList(input?.researchMethods, 10).map<DossierCompetencyItem>(name => ({
    name,
    category: "METHOD",
    provenance: "SELF_DECLARED",
  }));
  const tools = cleanList(input?.researchTools, 10).map<DossierCompetencyItem>(name => ({
    name,
    category: "TOOL",
    provenance: "SELF_DECLARED",
  }));
  const skillPool = cleanList([
    ...(representative && !representative.redacted ? [...representative.skills, ...representative.expertiseAreas] : []),
    ...sharedMembers.flatMap(m => m.skills),
  ], 16);
  const technicalSkills = skillPool.map<DossierCompetencyItem>(name => ({
    name,
    category: "SKILL",
    provenance: "SELF_DECLARED",
  }));
  const experienceHighlights = representative && !representative.redacted && input?.shareRepresentativeWorks !== false
    ? representative.featuredWorks.slice(0, 5)
    : [];

  return {
    researchMethods: methods,
    technicalSkills,
    researchTools: tools,
    experienceHighlights,
    teamStrengthsNote: truncateText(input?.teamOverviewNote, 400),
    integrityNotice: INTEGRITY_NOTICE,
  };
}

function buildAccessSummary(
  mentorRole: MentorRole,
  inputAccess?: MentorPolicyInput,
  livePolicy?: MentorAccessPolicy,
  expiresAtIso?: string | null,
  shareTitles?: string[],
): DossierAccessSummary {
  const preset = livePolicy?.preset ?? inputAccess?.preset ?? "ADVISOR";
  const permissions: MentorPermission[] = livePolicy?.permissions
    ?? inputAccess?.permissions
    ?? [...mentorDefaultPermissions];
  if (!livePolicy && inputAccess?.permissions) validateMentorPermissions(inputAccess.permissions);

  const effectiveExpiresAt = livePolicy?.expiresAt ?? inputAccess?.expiresAt ?? null;
  const shares = shareTitles?.length
    ? shareTitles
    : (inputAccess?.shares ?? []).map(s => s.title?.trim() || `${s.kind} được chọn chia sẻ`);

  return {
    mentorRole,
    preset,
    permissionCount: permissions.length,
    permissions,
    sharedResourceSummary: shares.length
      ? shares.slice(0, 8)
      : ["Chưa mở khóa tài nguyên nội bộ trước khi chấp nhận; các quyền và tài nguyên đã chọn chỉ kích hoạt sau khi Thầy/Cô đồng ý."],
    expiresAt: effectiveExpiresAt,
    responseDeadline: expiresAtIso ?? "Không tự động hết hạn; nhóm có thể thu hồi lời mời",
    beforeAcceptNotice: BEFORE_ACCEPT_NOTICE,
    afterAcceptNotice: AFTER_ACCEPT_NOTICE,
  };
}

async function loadTeamBundles(db: WorkspaceDb, projectId: string, representativeUserId: string) {
  const members = await db.projectMember.findMany({
    where: { projectId, status: "ACTIVE" },
    select: { userId: true, role: true, mentorshipProfileShared: true, mentorshipConsentUpdatedAt: true, mentorshipRoleNote: true },
  });
  const teamIds = [...new Set([representativeUserId, ...members.map(m => m.userId)])];
  const bundles = await loadProfileBundles(db, teamIds);
  const roleMap = new Map<string, "OWNER" | "MEMBER">();
  const consentMap = new Map<string, boolean>();
  const roleNoteMap = new Map<string, string | null>();
  for (const m of members) {
    consentMap.set(m.userId, canShareMentorshipProfile(m, bundles.get(m.userId)?.profile?.profileVisibility));
    roleNoteMap.set(m.userId, m.mentorshipRoleNote ?? null);
    if (m.userId === representativeUserId) continue;
    const role = m.role === "OWNER" ? "OWNER" : "MEMBER";
    roleMap.set(m.userId, role);
  }
  return { members, bundles, roleMap, consentMap, roleNoteMap, teamMemberCount: teamIds.length };
}

export interface DossierProjectSource {
  id: string;
  title: string;
  ownerId: string;
  status: string;
  researchField: string | null;
  researchAreas: string[];
  mentorshipSummary: string | null;
  publicSummary: string | null;
  mentorshipExpertise: string[];
  mentorshipResearchAreas: string[];
  mentorshipNeeds: string | null;
  description?: string | null;
  researchStage?: string | null;
  researchKeywords?: string[];
  researchClassification?: unknown;
  mentorshipClassification?: unknown;
  mentorshipProfile?: unknown;
  mentorshipSupportTypes?: string[];
}

export async function buildMentorInvitationContext(db: WorkspaceDb, project: DossierProjectSource, senderId: string): Promise<MentorInvitationContext> {
  const [sender, members] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: senderId }, select: { fullName: true } }),
    db.projectMember.count({ where: { projectId: project.id, status: "ACTIVE", userId: { not: project.ownerId } } }),
  ]);
  const fields = { title: project.title, researchField: project.mentorshipResearchAreas[0] || undefined, researchAreas: cleanList(project.mentorshipResearchAreas), senderDisplayName: sender.fullName, memberCount: members + 1 };
  const selectedTopics = [project.mentorshipClassification].flatMap(value => {
    const classification = readResearchClassification(value);
    return classification?.nodes.filter(node => classification.nodeIds?.includes(node.id)).map(node => node.name) ?? [];
  });
  const profile = parseMentorshipProfile(project.mentorshipProfile);
  const needs = sharedMentoringNeeds(project, profile);
  const details: InvitationProjectDetails = {
    ...(profile.discoveryTitle ? { discoveryTitle: profile.discoveryTitle } : {}),
    ...needs,
    topics: cleanList(selectedTopics, selectedTopics.length).filter(topic => topic !== fields.researchField && !fields.researchAreas.includes(topic)),
    researchStage: resolveDiscoveryProfileStage(project.researchStage, profile.guidedResearchStage),
  };
  return {
    ...fields,
    token: createHash("sha256").update(JSON.stringify(fields)).digest("hex"),
    details,
    detailsToken: createHash("sha256").update(JSON.stringify({ ...fields, details, summary: project.mentorshipSummary, status: project.status })).digest("hex"),
  };
}

async function briefDossier(
  db: WorkspaceDb,
  project: DossierProjectSource,
  context: MentorInvitationContext,
  representativeUserId: string,
  mentorUserId: string,
  viewerId: string,
  input: InvitationDossierInput,
  message: string,
  mentorRole: MentorRole,
  access?: MentorPolicyInput,
  expiresAt?: string,
): Promise<InvitationDossier> {
  const selectedScope = new Set(input.sharedNeedScopeIds ?? []);
  const attachProfile = input.discoveryProfileToken !== undefined;
  if (attachProfile) {
    // Drafts and older clients may request only an overview. Never expand those implicitly.
    const support = new Set(input.expectations?.supportAreas ?? []);
    const approved = context.details?.supportTypes ?? [];
    if (!input.shareProjectDetails || !context.details || input.discoveryProfileToken !== context.detailsToken
      || selectedScope.size !== (context.details.sharedNeeds?.length ?? 0)
      || support.size !== approved.length || approved.some(type => !support.has(type))) {
      throw AppError.conflict("The shared mentor profile changed. Review the invitation again.");
    }
  }
  if (selectedScope.size && (!input.shareProjectDetails || [...selectedScope].some(id => !context.details?.sharedNeeds?.some(need => need.scopeId === id)))) {
    throw AppError.conflict("The selected shared research needs changed. Review the invitation again.");
  }
  const sharedNeeds = context.details?.sharedNeeds?.filter(need => selectedScope.has(need.scopeId));
  const wantsRep = input.shareRepresentativeProfile === true;
  const wantsTeam = input.shareTeamOverview === true;
  const teamOverviewNote = truncateText(input.teamOverviewNote, 400);
  const projectBrief: InvitationDossier["project"] = {
    id: project.id,
    title: context.title,
    abstract: (input.researchSummary ?? "").trim(),
    abstractApproved: Boolean(input.researchSummary?.trim()),
    ...(input.shareProjectDetails && context.researchField ? { researchField: context.researchField } : {}),
    researchAreas: input.shareProjectDetails ? context.researchAreas : [],
    keywords: [],
    stage: project.status as ProjectStatus,
    teamMemberCount: context.memberCount,
    ...(input.shareProjectDetails && context.details ? { details: {
      ...(context.details.discoveryTitle ? { discoveryTitle: context.details.discoveryTitle } : {}),
      ...(context.details.description ? { description: context.details.description } : {}),
      ...(context.details.keywords?.length ? { keywords: context.details.keywords } : {}),
      ...(context.details.topics?.length ? { topics: context.details.topics } : {}),
      ...(context.details.researchApproach ? { researchApproach: context.details.researchApproach } : {}),
      ...(context.details.researchStage ? { researchStage: context.details.researchStage } : {}),
      ...(attachProfile && context.details.mentoringNeeds ? { mentoringNeeds: context.details.mentoringNeeds } : {}),
      ...(attachProfile && context.details.sharedCollaboration ? { sharedCollaboration: context.details.sharedCollaboration } : {}),
      ...(attachProfile && context.details.ongoingSupport ? { ongoingSupport: true } : {}),
      ...(attachProfile && context.details.supportUndecided ? { supportUndecided: true } : {}),
      ...(sharedNeeds?.length ? { sharedNeeds } : {}),
      ...(context.details.supportTypes?.some(type => input.expectations?.supportAreas.includes(type))
        ? { supportTypes: context.details.supportTypes.filter(type => input.expectations?.supportAreas.includes(type)) }
        : {}),
    } } : {}),
  };
  if (!wantsRep && !wantsTeam) {
    return {
      version: 1,
      presentation: "BRIEF",
      senderDisplayName: context.senderDisplayName,
      generatedAt: new Date().toISOString(),
      project: projectBrief,
      team: {
        teamMemberCount: context.memberCount,
        ...(teamOverviewNote ? { teamOverviewNote } : {}),
        representative: null,
        sharedMembersCount: 0,
        sharedMembers: [],
        privacyRedactedCount: Math.max(0, context.memberCount - 1),
      },
      competencies: buildCompetencies(null, [], { shareCompetencies: false }),
      whyThisLecturer: { message: message.trim() },
      expectations: { supportAreas: cleanList(input.expectations?.supportAreas) },
      accessPreview: buildAccessSummary(mentorRole, access, undefined, expiresAt),
    };
  }

  const [{ bundles, roleMap, consentMap, roleNoteMap }, mentorBundles] = await Promise.all([
    loadTeamBundles(db, project.id, representativeUserId),
    loadProfileBundles(db, [mentorUserId]),
  ]);
  const mentorBundle = mentorBundles.get(mentorUserId);

  const representative = wantsRep && consentMap.get(representativeUserId)
    ? projectStudentProfile(bundles.get(representativeUserId), viewerId, {
      shareProfile: true,
      shareLinks: input.shareRepresentativeLinks !== false,
      shareWorks: input.shareRepresentativeWorks !== false,
    })
    : null;

  const sharedMembers: DossierTeamMemberSummary[] = [];
  let privacyRedactedCount = 0;
  if (wantsTeam) {
    for (const [userId, role] of roleMap) {
      if (!consentMap.get(userId)) {
        privacyRedactedCount += 1;
        continue;
      }
      const b = bundles.get(userId);
      const summary = b ? projectTeamMemberSummary(b, role, viewerId, roleNoteMap.get(userId)) : null;
      if (summary) {
        sharedMembers.push(summary);
      } else {
        privacyRedactedCount += 1;
      }
    }
  } else {
    privacyRedactedCount = Math.max(0, context.memberCount - 1);
  }

  const sharedSkillSummary = buildSharedSkillSummary(representative, sharedMembers);
  const sharedRoleSummary = buildSharedRoleSummary(representative, sharedMembers);
  const competencies = buildCompetencies(representative, sharedMembers, {
    ...input,
    shareCompetencies: input.shareCompetencies !== false,
  });

  return {
    version: 1,
    presentation: "BRIEF",
    senderDisplayName: context.senderDisplayName,
    generatedAt: new Date().toISOString(),
    project: projectBrief,
    team: {
      teamMemberCount: context.memberCount,
      ...(teamOverviewNote ? { teamOverviewNote } : {}),
      representative,
      sharedMembersCount: sharedMembers.length,
      sharedMembers,
      privacyRedactedCount,
      sharedSkillSummary,
      sharedRoleSummary,
    },
    competencies,
    whyThisLecturer: {
      message: message.trim(),
      lecturerName: mentorBundle?.user.fullName ?? undefined,
      lecturerInstitution: mentorBundle?.affiliation?.institutionName || mentorBundle?.user.institution || undefined,
    },
    expectations: { supportAreas: cleanList(input.expectations?.supportAreas) },
    accessPreview: buildAccessSummary(mentorRole, access, undefined, expiresAt),
  };
}

export async function buildDossierDefaults(db: WorkspaceDb, project: DossierProjectSource) {
  const { bundles, roleMap, consentMap, roleNoteMap, teamMemberCount } = await loadTeamBundles(db, project.id, project.ownerId);
  // Use the recipient's visibility rules for the profiles offered in the composer.
  const representative = consentMap.get(project.ownerId) ? projectStudentProfile(bundles.get(project.ownerId), undefined) : null;
  const shareableMembers: DossierTeamMemberSummary[] = [];
  for (const [userId, role] of roleMap) {
    if (!consentMap.get(userId)) continue;
    const b = bundles.get(userId);
    const summary = b ? projectTeamMemberSummary(b, role, undefined, roleNoteMap.get(userId)) : null;
    if (summary) shareableMembers.push(summary);
  }
  const competencies = buildCompetencies(representative, shareableMembers, undefined);
  const keywords = cleanList([
    ...(project.mentorshipResearchAreas ?? []),
    ...(project.mentorshipExpertise ?? []),
    ...(project.researchAreas ?? []),
  ], 10);
  return {
    representative,
    shareableMemberCount: shareableMembers.length,
    shareableMembers,
    keywords,
    competencies,
    defaultExpectations: {
      supportAreas: MENTOR_SUPPORT_AREAS.filter(area => project.mentorshipSupportTypes?.includes(area.id)).map(area => area.id),
      proposedNote: project.mentorshipNeeds?.trim() || undefined,
    } satisfies DossierExpectations,
    teamMemberCount,
  };
}

export async function buildInvitationDossier(
  db: WorkspaceDb,
  params: {
    project: DossierProjectSource;
    representativeUserId: string;
    mentorUserId: string;
    viewerId: string;
    message: string;
    mentorRole?: MentorRole;
    access?: MentorPolicyInput;
    dossier?: InvitationDossierInput;
    briefContext?: MentorInvitationContext;
    expiresAt?: string;
  },
): Promise<InvitationDossier> {
  const { project, representativeUserId, mentorUserId, viewerId, message, mentorRole = "UNASSIGNED", access, dossier } = params;
  if (dossier?.discoveryProfileToken && dossier.presentation !== "BRIEF") throw AppError.badRequest("A shared discovery profile requires a brief invitation.");
  if (dossier?.presentation === "BRIEF") {
    return briefDossier(
      db,
      project,
      params.briefContext ?? await buildMentorInvitationContext(db, project, representativeUserId),
      representativeUserId,
      mentorUserId,
      viewerId,
      dossier,
      message,
      mentorRole,
      access,
      params.expiresAt,
    );
  }
  const { bundles, roleMap, consentMap, roleNoteMap, teamMemberCount } = await loadTeamBundles(db, project.id, representativeUserId);
  const mentorBundles = await loadProfileBundles(db, [mentorUserId]);
  const mentorBundle = mentorBundles.get(mentorUserId);

  const representative = consentMap.get(representativeUserId) ? projectStudentProfile(bundles.get(representativeUserId), viewerId, {
    shareProfile: dossier?.shareRepresentativeProfile,
    shareLinks: dossier?.shareRepresentativeLinks,
    shareWorks: dossier?.shareRepresentativeWorks,
  }) : null;

  const sharedMembers: DossierTeamMemberSummary[] = [];
  let privacyRedactedCount = 0;
  if (dossier?.shareTeamOverview) {
    for (const [userId, role] of roleMap) {
      if (!consentMap.get(userId)) {
        privacyRedactedCount += 1;
        continue;
      }
      const b = bundles.get(userId);
      const summary = b ? projectTeamMemberSummary(b, role, viewerId, roleNoteMap.get(userId)) : null;
      if (summary) {
        sharedMembers.push(summary);
      } else {
        privacyRedactedCount += 1;
      }
    }
  } else {
    privacyRedactedCount = Math.max(0, teamMemberCount - 1);
  }

  const approvedAbstract = (dossier?.researchSummary ?? project.mentorshipSummary ?? project.publicSummary ?? "").trim();
  const researchAreas = cleanList([
    ...(project.mentorshipResearchAreas ?? []),
    ...(project.mentorshipExpertise ?? []),
  ], 10);
  const keywords = cleanList(
    dossier?.keywords?.length ? dossier.keywords : [...researchAreas, ...(project.mentorshipExpertise ?? [])],
    12,
  );

  const competencies = buildCompetencies(representative, sharedMembers, dossier);
  const sharedSkillSummary = buildSharedSkillSummary(representative, sharedMembers);
  const sharedRoleSummary = buildSharedRoleSummary(representative, sharedMembers);
  const expectations: DossierExpectations = {
    supportAreas: cleanList(dossier?.expectations?.supportAreas, 10),
    expectedPeriod: dossier?.expectations?.expectedPeriod?.trim() || undefined,
    meetingFrequency: dossier?.expectations?.meetingFrequency?.trim() || undefined,
    expectedMilestone: dossier?.expectations?.expectedMilestone?.trim() || undefined,
    preferredChannel: dossier?.expectations?.preferredChannel?.trim() || undefined,
    proposedNote: dossier?.expectations?.proposedNote?.trim() || project.mentorshipNeeds?.trim() || undefined,
  };

  return {
    version: 1,
    additionalMessage: dossier?.additionalMessage?.trim() || undefined,
    generatedAt: new Date().toISOString(),
    project: {
      id: project.id,
      title: project.title,
      abstract: approvedAbstract,
      abstractApproved: Boolean(approvedAbstract),
      researchField: dossier?.researchField?.trim() || project.mentorshipResearchAreas[0] || undefined,
      researchAreas,
      keywords,
      researchMethods: cleanList(dossier?.researchMethods, 10),
      stage: project.status as ProjectStatus,
      primaryObjective: truncateText(dossier?.approvedObjective, 500),
      teamMemberCount,
    },
    team: {
      teamMemberCount,
      representative,
      sharedMembersCount: sharedMembers.length,
      sharedMembers,
      teamOverviewNote: truncateText(dossier?.teamOverviewNote, 400),
      privacyRedactedCount,
      sharedSkillSummary,
      sharedRoleSummary,
    },
    competencies,
    whyThisLecturer: {
      message: message.trim(),
      lecturerName: mentorBundle?.user.fullName ?? undefined,
      lecturerInstitution: mentorBundle?.affiliation?.institutionName
        || mentorBundle?.user.institution
        || undefined,
    },
    expectations,
    accessPreview: buildAccessSummary(mentorRole, access, undefined, params.expiresAt),
  };
}

export function extractSnapshotDossierConfig(snapshot: unknown): {
  dossierInput?: InvitationDossierInput;
  frozenDossier?: InvitationDossier;
} {
  if (!snapshot || typeof snapshot !== "object") return {};
  const record = snapshot as Record<string, unknown>;
  return {
    dossierInput: record.dossierConfig && typeof record.dossierConfig === "object"
      ? (record.dossierConfig as InvitationDossierInput)
      : undefined,
    frozenDossier: record.dossier && typeof record.dossier === "object"
      ? (record.dossier as InvitationDossier)
      : undefined,
  };
}

/** Apply current field privacy to a frozen member without importing any current profile data. */
export function restrictFrozenMemberFields<T extends DossierStudentProfile | DossierTeamMemberSummary>(member: T, privacy?: Record<string, unknown> | null): T {
  const hidden = (keys: string[]) => fieldPrivate(privacy, keys, false);
  return {
    ...member,
    ...(hidden(["affiliation", "institution"]) ? { institutionName: undefined, department: undefined, programName: undefined, academicYearLabel: undefined, positionTitle: undefined, affiliationVerified: false } : {}),
    ...(hidden(["biography", "headline"]) ? { headline: undefined, shortBio: undefined } : {}),
    ...(hidden(["skills"]) ? { skills: [] } : {}),
    ...(hidden(["expertise", "expertiseAreas"]) ? { expertiseAreas: [] } : {}),
    ...(hidden(["expertise", "methods", "methodologies"]) ? { researchMethods: [] } : {}),
    ...(hidden(["researchInterests", "interests"]) ? { researchInterests: [] } : {}),
    ...(hidden(["featuredWorks", "works"]) ? { featuredWorks: [] } : {}),
    ...(hidden(["links", "identities", "externalIdentities"]) ? { publicLinks: [] } : {}),
  };
}

export async function projectRequestDossiers(
  db: WorkspaceDb,
  requests: Array<{
    id: string;
    projectId: string;
    requestedBy: string;
    mentorUserId: string;
    mentorRole: string | null;
    status?: string;
    message: string | null;
    expiresAt: Date | null;
    invitationSnapshot: unknown;
    createdAt: Date;
  }>,
  viewerId: string,
  policyMap: Map<string, MentorAccessPolicy>,
  shareTitlesByAccessId: Map<string, string[]>,
  projectPreviewMap: Map<string, {
    id: string;
    title: string;
    summary: string;
    researchField?: string;
    researchAreas: string[];
    expertise: string[];
    stage: string;
    mentoringNeeds: string;
    teamMemberCount?: number;
  }>,
): Promise<Map<string, InvitationDossier>> {
  const out = new Map<string, InvitationDossier>();
  const snapshotsWithTeam: Array<{ request: (typeof requests)[number]; frozenDossier: InvitationDossier }> = [];
  const nonLegacy = requests.filter(r => {
    const { frozenDossier } = extractSnapshotDossierConfig(r.invitationSnapshot);
    if (frozenDossier) {
      const hasFrozenTeam = Boolean(
        frozenDossier.team.representative
        || frozenDossier.team.sharedMembers.length > 0,
      );
      if (hasFrozenTeam) {
        snapshotsWithTeam.push({ request: r, frozenDossier });
      } else {
        // Legacy or minimal briefs remain strictly immutable; never enrich with current data.
        out.set(r.id, frozenDossier);
      }
      return false;
    }
    const snap = r.invitationSnapshot && typeof r.invitationSnapshot === "object"
      ? (r.invitationSnapshot as Record<string, unknown>)
      : null;
    return Boolean(snap?.project || snap?.dossier);
  });

  if (snapshotsWithTeam.length) {
    // Only check privacy/consent revocation for userIds already present in the approved snapshot.
    // Never backfill new members or mutate names/titles/summaries from current DB data.
    const briefProjectIds = [...new Set(snapshotsWithTeam.map(item => item.request.projectId))];
    const briefUserIds = [...new Set(snapshotsWithTeam.flatMap(({ frozenDossier }) => [
      ...(frozenDossier.team.representative?._id ? [frozenDossier.team.representative._id] : []),
      ...frozenDossier.team.sharedMembers.map(m => m._id),
    ]))];
    const [currentBundles, briefMemberships] = await Promise.all([
      loadProfileBundles(db, briefUserIds),
      db.projectMember.findMany({
        where: { projectId: { in: briefProjectIds }, userId: { in: briefUserIds }, status: "ACTIVE" },
        select: { projectId: true, userId: true, mentorshipProfileShared: true, mentorshipConsentUpdatedAt: true },
      }),
    ]);
    const activeUserIds = new Set(currentBundles.keys());
    const privacyByUser = new Map([...currentBundles].map(([id, b]) => [id, b.profile?.privacySettings as Record<string, unknown> | null]));
    const visibilityByUser = new Map([...currentBundles].flatMap(([id, b]) => b.profile ? [[id, b.profile.profileVisibility] as const] : []));
    const restrictMember = <T extends DossierStudentProfile | DossierTeamMemberSummary>(member: T): T => {
      const restricted = restrictFrozenMemberFields(member, privacyByUser.get(member._id));
      const current = currentBundles.get(member._id);
      return { ...restricted,
        featuredWorks: (restricted.featuredWorks ?? []).filter(work => current?.works.some(visible => visible.id === work.id)),
        publicLinks: (restricted.publicLinks ?? []).filter(link => current?.links.some(visible => visible.profileUrl === link.profileUrl)),
      };
    };
    const membershipByProjectUser = new Map(
      briefMemberships.map(m => [`${m.projectId}:${m.userId}`, m]),
    );

    for (const { request: r, frozenDossier } of snapshotsWithTeam) {
      // Intersect the approved snapshot with current access; never enrich historical content.
      const allowed = (id: string) => activeUserIds.has(id) && canShareMentorshipProfile(
        membershipByProjectUser.get(`${r.projectId}:${id}`), visibilityByUser.get(id),
      );
      const frozenRep = frozenDossier.team.representative;
      const rep = frozenRep && !frozenRep.redacted && allowed(frozenRep._id)
        ? restrictMember(frozenRep) : null;
      const nextSharedMembers = frozenDossier.team.sharedMembers
        .filter(member => allowed(member._id))
        .map(member => restrictMember(member));
      const removedCount = frozenDossier.team.sharedMembers.length - nextSharedMembers.length
        + (frozenRep && !frozenRep.redacted && !rep ? 1 : 0);
      const nextSharedSkills = buildSharedSkillSummary(rep, nextSharedMembers);
      const nextSharedRoles = buildSharedRoleSummary(rep, nextSharedMembers);
      out.set(r.id, {
        ...frozenDossier,
        team: {
          ...frozenDossier.team,
          representative: rep,
          sharedMembers: nextSharedMembers,
          sharedMembersCount: nextSharedMembers.length,
          privacyRedactedCount: frozenDossier.team.privacyRedactedCount + removedCount,
          sharedSkillSummary: nextSharedSkills,
          sharedRoleSummary: nextSharedRoles,
        },
        competencies: {
          ...frozenDossier.competencies,
          technicalSkills: nextSharedSkills.map<DossierCompetencyItem>(name => ({
            name,
            category: "SKILL",
            provenance: "SELF_DECLARED",
          })),
          experienceHighlights: rep && !rep.redacted ? frozenDossier.competencies.experienceHighlights.filter(w => rep.featuredWorks.some(visible => visible.id === w.id)) : [],
        },
      });
    }
  }
  if (!nonLegacy.length) return out;

  const projectIds = [...new Set(nonLegacy.map(r => r.projectId))];
  const allMembers = await db.projectMember.findMany({
    where: { projectId: { in: projectIds }, status: "ACTIVE" },
    select: { projectId: true, userId: true, role: true, mentorshipProfileShared: true, mentorshipRoleNote: true },
  });
  const membersByProject = new Map<string, Array<{ userId: string; role: string; mentorshipProfileShared: boolean; mentorshipRoleNote: string | null }>>();
  for (const m of allMembers) {
    const bucket = membersByProject.get(m.projectId) ?? [];
    bucket.push({ userId: m.userId, role: m.role, mentorshipProfileShared: Boolean(m.mentorshipProfileShared), mentorshipRoleNote: m.mentorshipRoleNote ?? null });
    membersByProject.set(m.projectId, bucket);
  }

  const userIds = [
    ...nonLegacy.map(r => r.requestedBy),
    ...nonLegacy.map(r => r.mentorUserId),
    ...allMembers.map(m => m.userId),
  ];
  const bundles = await loadProfileBundles(db, userIds);

  for (const r of nonLegacy) {
    const { dossierInput, frozenDossier } = extractSnapshotDossierConfig(r.invitationSnapshot);
    const preview = projectPreviewMap.get(r.projectId);
    const projectMembers = membersByProject.get(r.projectId) ?? [];
    const distinctTeamIds = new Set([r.requestedBy, ...projectMembers.map(m => m.userId)]);
    const teamMemberCount = frozenDossier?.project.teamMemberCount ?? preview?.teamMemberCount ?? distinctTeamIds.size;

    const representative = projectStudentProfile(bundles.get(r.requestedBy), viewerId, {
      shareProfile: dossierInput?.shareRepresentativeProfile,
      shareLinks: dossierInput?.shareRepresentativeLinks,
      shareWorks: dossierInput?.shareRepresentativeWorks,
    });

    const sharedMembers: DossierTeamMemberSummary[] = [];
    let privacyRedactedCount = 0;
    if (dossierInput?.shareTeamOverview) {
      for (const m of projectMembers) {
        if (m.userId === r.requestedBy) continue;
        if (!m.mentorshipProfileShared) {
          privacyRedactedCount += 1;
          continue;
        }
        const b = bundles.get(m.userId);
        const role = m.role === "OWNER" ? "OWNER" : "MEMBER";
        const summary = b ? projectTeamMemberSummary(b, role, viewerId, m.mentorshipRoleNote) : null;
        if (summary) {
          sharedMembers.push(summary);
        } else {
          privacyRedactedCount += 1;
        }
      }
    } else {
      privacyRedactedCount = Math.max(0, teamMemberCount - 1);
    }

    const competencies = buildCompetencies(representative, sharedMembers, dossierInput ?? {
      researchMethods: frozenDossier?.competencies.researchMethods.map(i => i.name),
      researchTools: frozenDossier?.competencies.researchTools.map(i => i.name),
      teamOverviewNote: frozenDossier?.competencies.teamStrengthsNote,
    });
    const sharedSkillSummary = buildSharedSkillSummary(representative, sharedMembers);
    const sharedRoleSummary = buildSharedRoleSummary(representative, sharedMembers);

    const mentorBundle = bundles.get(r.mentorUserId);
    const livePolicy = policyMap.get(r.id);
    const shareTitles = livePolicy ? shareTitlesByAccessId.get(livePolicy.id) : undefined;
    const mentorRole = r.mentorRole as MentorRole;

    const projectSection = frozenDossier?.project ?? {
      id: r.projectId,
      title: preview?.title ?? "Dự án nghiên cứu",
      abstract: preview?.summary ?? "",
      abstractApproved: Boolean(preview?.summary?.trim()),
      researchField: preview?.researchField,
      researchAreas: preview?.researchAreas ?? [],
      keywords: cleanList([...(preview?.researchAreas ?? []), ...(preview?.expertise ?? [])], 10),
      stage: (preview?.stage ?? "PLANNING") as ProjectStatus,
      teamMemberCount,
    };

    const expectations = frozenDossier?.expectations ?? {
      supportAreas: [],
      proposedNote: preview?.mentoringNeeds || undefined,
    };

    out.set(r.id, {
      version: 1,
      additionalMessage: frozenDossier?.additionalMessage,
      generatedAt: frozenDossier?.generatedAt ?? r.createdAt.toISOString(),
      project: { ...projectSection, teamMemberCount },
      team: {
        teamMemberCount,
        representative,
        sharedMembersCount: sharedMembers.length,
        sharedMembers,
        teamOverviewNote: frozenDossier?.team.teamOverviewNote ?? truncateText(dossierInput?.teamOverviewNote, 400),
        privacyRedactedCount,
        sharedSkillSummary,
        sharedRoleSummary,
      },
      competencies,
      whyThisLecturer: frozenDossier?.whyThisLecturer ?? {
        message: (r.message ?? "").trim(),
        lecturerName: mentorBundle?.user.fullName ?? undefined,
        lecturerInstitution: mentorBundle?.affiliation?.institutionName
          || mentorBundle?.user.institution
          || undefined,
      },
      expectations,
      accessPreview: buildAccessSummary(
        mentorRole,
        undefined,
        livePolicy,
        r.expiresAt?.toISOString() ?? null,
        shareTitles,
      ),
    });
  }

  return out;
}
