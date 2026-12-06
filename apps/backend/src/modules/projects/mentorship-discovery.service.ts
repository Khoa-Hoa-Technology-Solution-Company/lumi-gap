import { normalizeAcademicExpertise, normalizeTechnicalSkill, resolveDiscoveryProfileStage, TECHNICAL_SKILLS, type MentorRole, type ResearchSupportType } from "@trend/shared-types";
import { readResearchClassification } from "../taxonomy/research-classification.service.js";
import { explainMentorRelevance } from "./mentor-relevance.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { AcademicProfile, Project, User } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { env } from "../../config/env.js";
import { mentorshipCooldownWindows, mentorshipPolicy } from "./mentorship-positions.js";
import { trustedPrimaryMailboxWhere } from "../identity/email-ownership.service.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { pageMeta, mentorshipPreview, mentorshipTeamCounts, type AcademicSearch } from "./project-mentorship.service.js";
import { coveredResearchNeedIds, loadMemberConsentSummaries, parseMentorshipProfile, projectSharedResearchNeeds, readRequestMentoringTerms } from "./mentorship-two-way.js";
import { matchableResearchNeeds, buildAuthorizedNeedsContext } from "./research-needs-analysis.service.js";
import { batchLoadLecturerPublications, evaluateCandidateRecommendation, type CandidatePublicationInput } from "./mentor-recommendation.engine.js";

const termsArray = (terms: string[]) => {
  const unique = [...new Set(terms.map(s => s.trim().toLowerCase()).filter(Boolean))];
  return unique.length ? Prisma.sql`ARRAY[${Prisma.join(unique)}]::text[]` : Prisma.sql`ARRAY[]::text[]`;
};
const pattern = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;
const overlap = (profileTerms: string[], wanted: string[]) => profileTerms.filter(term => wanted.some(w => w.toLocaleLowerCase() === term.toLocaleLowerCase()));

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function readSupportMeta(raw: unknown) {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const types = readStringArray(obj.types) as ResearchSupportType[];
  const preferredTopics = readStringArray(obj.preferredTopics);
  const preferredTopicIds = readStringArray(obj.preferredTopicIds);
  const preferredRoles: ("PRIMARY" | "SECONDARY")[] = [];
  const expectedFrequency = typeof obj.expectedFrequency === "string" && obj.expectedFrequency.trim() ? obj.expectedFrequency.trim() : undefined;
  const expectedDuration = typeof obj.expectedDuration === "string" && obj.expectedDuration.trim() ? obj.expectedDuration.trim() : undefined;
  const communicationMode = typeof obj.communicationMode === "string" && obj.communicationMode.trim() ? obj.communicationMode.trim() : undefined;
  const maxActiveProjects = typeof obj.maxActiveProjects === "number" && Number.isInteger(obj.maxActiveProjects) && obj.maxActiveProjects > 0
    ? obj.maxActiveProjects
    : null;
  return { types, preferredTopics, preferredTopicIds, preferredRoles, expectedFrequency, expectedDuration, communicationMode, maxActiveProjects };
}

export const HYBRID_RERANK_POOL_LIMIT = 120;

export const mentorshipDiscoveryService = {
  async mentors(project: Project | null, owner: User, query: AcademicSearch) {
    const configured = project ? [...project.mentorshipResearchAreas, ...project.mentorshipExpertise, ...project.mentorshipMethodologies] : [];
    const db = getPrisma(), meta = pageMeta(0, query);
    const plan = project
      ? await db.researchPlan.findUnique({
          where: { projectId: project.id },
          select: { approach: true, problem: true, objectives: true, questions: true, scope: true, methodology: true, searchStrategy: true },
        })
      : null;
    const projectKeywords = project?.researchKeywords?.length
      ? project.researchKeywords
      : (plan?.searchStrategy?.split(/[,;\n]/) ?? []);
    const wanted = [...new Set((configured.length ? configured : [project?.researchField ?? query.area ?? "", ...(project?.researchAreas ?? []), ...projectKeywords]).map(term => term.trim()).filter(term => term.length > 0 && term.length <= 120))];
    const wantedMethods = [...new Set((project?.mentorshipMethodologies ?? []).map(m => m.trim()).filter(Boolean))];
    const classification = readResearchClassification(project?.mentorshipClassification) ?? readResearchClassification(project?.researchClassification);
    const wantedNodeIds = (level: string) => classification?.nodes.filter(node => node.level === level).map(node => node.id) ?? [];
    const skillKey = Prisma.sql`CASE ${Prisma.join(TECHNICAL_SKILLS.map(skill => Prisma.sql`WHEN LOWER(TRIM(t))=ANY(${termsArray([skill.id, skill.label, ...skill.aliases])}) THEN ${skill.id}`), " ")} ELSE LOWER(TRIM(t)) END`;
    const wantedSkills = [...(classification?.skillIds ?? []), ...wanted.map(normalizeTechnicalSkill)];
    const cooldown = mentorshipCooldownWindows(new Date(), env.ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS);
    const exactEmail = query.q && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query.q.trim()) ? query.q.trim().toLowerCase() : null;
    const projectExclusions = project ? Prisma.sql`
        AND NOT EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=${project.id}::uuid AND pm.user_id=u.id AND pm.status='ACTIVE')` : Prisma.sql``;
    const cooldownUntilExpr = project
      ? Prisma.sql`(
          SELECT MAX(
            CASE
              WHEN r_cd.status = 'DECLINED' THEN r_cd.responded_at + (${cooldown.declineMs} * interval '1 millisecond')
              ELSE r_cd.responded_at + (${cooldown.withdrawMs} * interval '1 millisecond')
            END
          )
          FROM mentorship_requests r_cd
          WHERE r_cd.project_id=${project.id}::uuid
            AND r_cd.mentor_user_id=u.id
            AND r_cd.direction='PROJECT_TO_LECTURER'
            AND (
              (r_cd.status='DECLINED' AND r_cd.responded_at>${cooldown.declineSince})
              OR (r_cd.status IN ('CANCELLED','CANCELED_BY_PROJECT') AND r_cd.responded_at>${cooldown.withdrawSince})
            )
        )`
      : Prisma.sql`NULL::timestamptz`;
    const hasProjectRelationExpr = project
      ? Prisma.sql`(
          EXISTS(SELECT 1 FROM mentor_relationships mr_cur WHERE mr_cur.project_id=${project.id}::uuid AND mr_cur.mentor_user_id=u.id AND mr_cur.status='ACTIVE')
          OR EXISTS(SELECT 1 FROM mentorship_requests r_cur WHERE r_cur.project_id=${project.id}::uuid AND r_cur.mentor_user_id=u.id AND r_cur.status='PENDING' AND (r_cur.expires_at IS NULL OR r_cur.expires_at>NOW()))
        )`
      : Prisma.sql`FALSE`;
    const emailFilter = exactEmail ? Prisma.sql`AND (LOWER(u.email)=${exactEmail} OR EXISTS(SELECT 1 FROM user_emails ue WHERE ue.user_id=u.id AND ue.normalized_email=${exactEmail} AND ue.verified_at IS NOT NULL))` : Prisma.sql``;
    // Only visible fields participate in filtering/matching (plus exact verified email lookup without exposing emails in results).
    const candidates = Prisma.sql`SELECT u.id, COALESCE(u.legacy_mongo_id,u.id::text) AS public_id, u.full_name, u.avatar_url, u.institution,
      p.avatar_storage_key, p.avatar_updated_at, p.profile_visibility,
      p.position_title,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_classification ELSE '{}'::jsonb END AS classification,
      p.support_availability AS support,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.expertise_areas ELSE ARRAY[]::text[] END AS areas,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_specializations ELSE ARRAY[]::text[] END AS specializations,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.skills ELSE ARRAY[]::text[] END AS skills,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.privacy_settings->'researchMethods')='array' THEN p.privacy_settings->'researchMethods' ELSE '[]'::jsonb END)) ELSE ARRAY[]::text[] END AS methods,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_keywords || ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.support_availability->'preferredTopics')='array' THEN p.support_availability->'preferredTopics' ELSE '[]'::jsonb END)) ELSE ARRAY[]::text[] END AS keywords,
      CASE WHEN COALESCE(p.privacy_settings->>'researchInterests','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN u.research_interests ELSE ARRAY[]::text[] END AS interests,
      (
        SELECT COUNT(DISTINCT mr_live.project_id)::int
        FROM mentor_relationships mr_live
        JOIN projects pr_live ON pr_live.id = mr_live.project_id AND pr_live.deleted_at IS NULL
        WHERE mr_live.mentor_user_id = u.id AND mr_live.status = 'ACTIVE'
      ) AS active_project_count,
      CASE
        WHEN jsonb_typeof(p.support_availability->'maxActiveProjects') = 'number'
          AND (p.support_availability->>'maxActiveProjects') ~ '^[1-9][0-9]*$'
        THEN (p.support_availability->>'maxActiveProjects')::int
        ELSE NULL
      END AS max_active_projects,
      ${hasProjectRelationExpr} AS has_project_relation,
      ${cooldownUntilExpr} AS cooldown_until
      FROM users u JOIN academic_profiles p ON p.user_id=u.id
      WHERE u.is_active AND u.account_status='ACTIVE' AND u.email_verified_at IS NOT NULL
        AND p.academic_restriction_case_id IS NULL AND p.academic_role='LECTURER' AND p.role_verification_status='VERIFIED' AND p.position_status='VERIFIED'
        AND ${trustedPrimaryMailboxWhere()}
        AND p.profile_visibility IN ('PUBLIC','MEMBERS_ONLY') AND p.show_in_researcher_search
        AND p.support_availability->'enabled'='true'::jsonb AND u.id<>${owner.id}::uuid
        ${emailFilter}
        ${projectExclusions}`;
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
    const hasExplicitSearch = Boolean(query.q?.trim());
    if (query.availability === "accepting") {
      conditions.push(
        hasExplicitSearch
          ? Prisma.sql`(max_active_projects IS NULL OR active_project_count < max_active_projects) AND NOT has_project_relation`
          : Prisma.sql`(max_active_projects IS NULL OR active_project_count < max_active_projects) AND NOT has_project_relation AND cooldown_until IS NULL`,
      );
    }
    if (query.q && !exactEmail) conditions.push(Prisma.sql`(full_name ILIKE ${pattern(query.q)} OR institution ILIKE ${pattern(query.q)} OR position_title ILIKE ${pattern(query.q)} OR EXISTS(SELECT 1 FROM unnest(areas||interests||specializations||skills||methods||keywords) t WHERE t ILIKE ${pattern(query.q)}) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'name' ILIKE ${pattern(query.q)}))`);
    if (query.institution) conditions.push(Prisma.sql`institution ILIKE ${pattern(query.institution)}`);
    if (query.position) conditions.push(Prisma.sql`position_title ILIKE ${pattern(query.position)}`);
    if (query.area) conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(areas) t WHERE LOWER(t)=LOWER(${query.area})) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'=${"field"} AND (LOWER(node->>'name')=LOWER(${query.area}) OR node->>'id'=${query.area})))`);
    if (query.specialization) conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(specializations) t WHERE LOWER(t)=LOWER(${query.specialization})) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'=${"subfield"} AND (LOWER(node->>'name')=LOWER(${query.specialization}) OR node->>'id'=${query.specialization})))`);
    if (query.technology) conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(skills||methods) t WHERE ${skillKey}=${normalizeTechnicalSkill(query.technology)}) OR COALESCE(classification->'skillIds','[]'::jsonb) ? ${normalizeTechnicalSkill(query.technology)})`);
    if (query.interest) conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(interests) t WHERE LOWER(t)=LOWER(${query.interest})) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'=${"topic"} AND (LOWER(node->>'name')=LOWER(${query.interest}) OR node->>'id'=${query.interest})))`);
    const filtered = Prisma.sql`WITH visible AS (${candidates}) SELECT * FROM visible WHERE ${Prisma.join(conditions, " AND ")}`;
    type Row = {
      id: string;
      public_id: string;
      full_name: string;
      avatar_url: string | null;
      avatar_storage_key: string | null;
      avatar_updated_at: Date | null;
      profile_visibility: string | null;
      institution: string | null;
      position_title: string | null;
      areas: string[];
      interests: string[];
      specializations: string[];
      skills: string[];
      methods: string[];
      keywords: string[];
      classification: unknown;
      support: unknown;
      active_project_count: number;
      max_active_projects: number | null;
      has_project_relation: boolean;
      cooldown_until: Date | null;
    };

    const orderByClause = Prisma.sql`ORDER BY
      CASE WHEN (max_active_projects IS NULL OR active_project_count < max_active_projects) AND NOT has_project_relation AND cooldown_until IS NULL THEN 0 ELSE 1 END ASC,
      LEAST(3, (SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='topic' AND node->>'id'=ANY(${termsArray(wantedNodeIds("topic"))}))) DESC,
      LEAST(3, ((SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='subfield' AND node->>'id'=ANY(${termsArray(wantedNodeIds("subfield"))})) + (SELECT COUNT(DISTINCT LOWER(t)) FROM unnest(specializations) t WHERE LOWER(t)=ANY(${termsArray(wanted)})))) DESC,
      LEAST(3, ((SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='field' AND node->>'id'=ANY(${termsArray(wantedNodeIds("field"))})) + (SELECT COUNT(DISTINCT LOWER(t)) FROM unnest(areas) t WHERE LOWER(t)=ANY(${termsArray(wanted)})))) DESC,
      LEAST(3, (SELECT COUNT(DISTINCT LOWER(m)) FROM unnest(methods) m WHERE LOWER(m)=ANY(${termsArray(wantedMethods)}))) DESC,
      LEAST(3, (SELECT COUNT(DISTINCT skill) FROM (SELECT ${skillKey} AS skill FROM unnest(skills) t UNION SELECT jsonb_array_elements_text(COALESCE(classification->'skillIds','[]'::jsonb))) matched WHERE skill=ANY(${termsArray(wantedSkills)}))) DESC,
      LEAST(3, ((SELECT COUNT(DISTINCT LOWER(t)) FROM unnest(interests||keywords) t WHERE LOWER(t)=ANY(${termsArray(wanted)})) + (SELECT COUNT(DISTINCT keyword_id) FROM jsonb_array_elements_text(COALESCE(classification->'keywordIds','[]'::jsonb)) keyword_id WHERE keyword_id=ANY(${termsArray(classification?.keywordIds ?? [])})))) DESC,
      LEAST(3, (SELECT COUNT(DISTINCT supervised) FROM jsonb_array_elements_text(COALESCE(support->'preferredTopicIds','[]'::jsonb)) supervised WHERE supervised=ANY(${termsArray(wantedNodeIds("topic"))}))) DESC,
      LEAST(3, (SELECT COUNT(DISTINCT LOWER(support_type)) FROM jsonb_array_elements_text(COALESCE(support->'types','[]'::jsonb)) support_type WHERE LOWER(support_type)=ANY(${termsArray((project?.mentorshipSupportTypes ?? []).map(type => type.toLowerCase()))}))) DESC,
      LOWER(full_name) ASC, id ASC`;

    const offset = (meta.page - 1) * meta.pageSize;
    const pageEnd = offset + meta.pageSize;
    const needHeadPool = Boolean(project && offset < HYBRID_RERANK_POOL_LIMIT);
    const needTailSlice = !project || pageEnd > HYBRID_RERANK_POOL_LIMIT;
    const tailOffset = project ? Math.max(offset, HYBRID_RERANK_POOL_LIMIT) : offset;
    const tailLimit = project
      ? (offset >= HYBRID_RERANK_POOL_LIMIT ? meta.pageSize : Math.max(0, pageEnd - HYBRID_RERANK_POOL_LIMIT))
      : meta.pageSize;

    // Fixed bounded top-120 rerank window + deterministic SQL tail pagination inside one RepeatableRead snapshot.
    const { totalCount, headRows, tailRows } = await db.$transaction(async tx => {
      const countRows = await tx.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT COUNT(*) AS total FROM (${filtered}) result`);
      const total = Number(countRows[0]?.total ?? 0);
      if (total === 0 || offset >= total) {
        return { totalCount: total, headRows: [] as Row[], tailRows: [] as Row[] };
      }
      const fetchedHead = needHeadPool
        ? await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${filtered}) result ${orderByClause} LIMIT ${HYBRID_RERANK_POOL_LIMIT} OFFSET 0`)
        : [];
      const fetchedTail = needTailSlice && tailLimit > 0 && tailOffset < total
        ? await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${filtered}) result ${orderByClause} LIMIT ${tailLimit} OFFSET ${tailOffset}`)
        : [];
      return { totalCount: total, headRows: fetchedHead, tailRows: fetchedTail };
    }, { isolationLevel: "RepeatableRead" });

    const allRows = [...headRows, ...tailRows];
    const candidateIds = allRows.map(r => r.id);
    const [pending, active, completedCountsRows, publicationsByLecturer] = candidateIds.length
      ? await Promise.all([
          project
            ? db.mentorshipRequest.findMany({ where: { projectId: project.id, mentorUserId: { in: candidateIds }, status: "PENDING", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true, mentorUserId: true, direction: true } })
            : Promise.resolve([]),
          project
            ? db.mentorRelationship.findMany({ where: { projectId: project.id, status: "ACTIVE" }, select: { mentorUserId: true, sourceRequestId: true } })
            : Promise.resolve([]),
          db.$queryRaw<Array<{ mentor_user_id: string; cnt: number }>>(Prisma.sql`
            SELECT mr.mentor_user_id::text, COUNT(*)::int AS cnt
            FROM mentor_relationships mr
            WHERE mr.mentor_user_id = ANY(${candidateIds}::uuid[]) AND mr.status = 'ENDED'
            GROUP BY mr.mentor_user_id
          `),
          project
            ? batchLoadLecturerPublications(candidateIds, { maxPapersPerLecturer: 10 })
            : Promise.resolve(new Map<string, CandidatePublicationInput[]>()),
        ])
      : [[], [], [], new Map<string, CandidatePublicationInput[]>()];

    const completedCountByLecturer = new Map(completedCountsRows.map(r => [r.mentor_user_id, r.cnt]));

    // Rank search results using stored evidence and local analysis of the project.
    let projectRecCtx: ReturnType<typeof buildAuthorizedNeedsContext> | null = null;
    let projectNeeds: import("@trend/shared-types").ResearchSupportNeed[] = [];
    let coveredNeedIdsByActiveMentors: string[] = [];

    if (project && candidateIds.length > 0) {
      projectRecCtx = buildAuthorizedNeedsContext(project, plan, "vi");
      const savedNeeds = projectRecCtx.profile.researchSupportNeeds ?? [];
      projectNeeds = matchableResearchNeeds(projectRecCtx, "vi");

      // Detect needs already confirmed by active mentors for optional complementary recommendations
      if (active.length > 0) {
        const activeReqRows = await db.mentorshipRequest.findMany({
          where: { id: { in: active.map(a => a.sourceRequestId) } },
          select: { termsSnapshot: true, acceptedScope: true },
        });
        coveredNeedIdsByActiveMentors = [...new Set(activeReqRows.flatMap(row =>
          coveredResearchNeedIds(readRequestMentoringTerms(row), savedNeeds)))];
      }

    }

    const enrichRow = (r: Row) => {
      const supportMeta = readSupportMeta(r.support);
      const pendingMatch = pending.find(p => p.mentorUserId === r.id);
      const activeMatch = active.some(a => a.mentorUserId === r.id);
      const activeProjectCount = Number(r.active_project_count ?? 0);
      const maxActiveProjects = r.max_active_projects ?? supportMeta.maxActiveProjects;
      const remainingSlots = maxActiveProjects !== null ? Math.max(0, maxActiveProjects - activeProjectCount) : null;
      const capacityReached = maxActiveProjects !== null && activeProjectCount >= maxActiveProjects;
      const cooldownUntilDate = r.cooldown_until ? new Date(r.cooldown_until) : null;
      const inCooldown = Boolean(cooldownUntilDate && cooldownUntilDate.getTime() > Date.now() && !activeMatch && !pendingMatch);
      const cooldownUntil = inCooldown && cooldownUntilDate ? cooldownUntilDate.toISOString() : undefined;
      const candidateClassification = readResearchClassification(r.classification);

      const scored = project && projectRecCtx
        ? evaluateCandidateRecommendation(
            {
              projectId: project.id,
              publicProjectId: publicDatabaseId(project),
              stage: projectRecCtx.stage,
              classification,
              wantedTerms: wanted,
              wantedMethods,
              wantedSupportTypes: (project.mentorshipSupportTypes ?? []) as ResearchSupportType[],
              needs: projectNeeds,
              coveredNeedIdsByActiveMentors,
              hasSufficientContext: projectRecCtx.contextSummary.completeness !== "SPARSE",
              locale: "vi",
            },
            {
              lecturerId: r.id,
              publicId: r.public_id,
              fullName: r.full_name,
              institutionName: r.institution ?? undefined,
              positionTitle: r.position_title ?? undefined,
              verifiedLecturer: true,
              profileVisible: true,
              acceptingNew: true,
              activeProjectCount,
              maxActiveProjects,
              completedMentorshipCount: completedCountByLecturer.get(r.id) ?? 0,
              inCooldown,
              ...(activeMatch ? { mentorshipStatus: "ACTIVE" as const } : pendingMatch ? { mentorshipStatus: "PENDING" as const, pendingRequestDirection: pendingMatch.direction as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT" } : {}),
              classification: candidateClassification,
              expertiseAreas: r.areas,
              researchSpecializations: r.specializations,
              skills: r.skills,
              researchMethods: r.methods,
              researchKeywords: r.keywords,
              researchInterests: r.interests,
              supportTypes: supportMeta.types,
              preferredTopics: supportMeta.preferredTopics,
              preferredTopicIds: supportMeta.preferredTopicIds,
              preferredRoles: supportMeta.preferredRoles,
              publications: publicationsByLecturer.get(r.id) ?? [],
            },
          )
        : null;

      return {
        scored,
        dto: {
          _id: r.public_id, fullName: r.full_name, avatarUrl: resolveCanonicalAvatarUrl({ id: r.id, legacyMongoId: r.public_id !== r.id ? r.public_id : null, avatarUrl: r.avatar_url }, { avatarStorageKey: r.avatar_storage_key, avatarUpdatedAt: r.avatar_updated_at, profileVisibility: r.profile_visibility }, { viewerId: owner.id, authenticatedViewer: true }), institutionName: r.institution ?? undefined,
          positionTitle: r.position_title ?? undefined, academicRole: "LECTURER", verifiedLecturer: true, acceptingMentorships: true as const,
          capacityReached,
          ...(inCooldown ? { inCooldown: true, cooldownUntil } : {}),
          remainingSlots,
          maxActiveProjects,
          activeProjectCount,
          isDemo: /(?:\(demo\)|\bdemo\b)/i.test(`${r.full_name} ${r.institution ?? ""}`),
          ...(activeMatch
            ? { mentorshipStatus: "ACTIVE" as const }
            : pendingMatch
              ? {
                  mentorshipStatus: "PENDING" as const,
                  pendingRequestId: pendingMatch.id,
                  pendingRequestDirection: pendingMatch.direction as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT",
                }
              : {}),
          expertiseAreas: r.areas, researchInterests: r.interests, researchSpecializations: r.specializations, skills: r.skills, researchMethods: r.methods, researchKeywords: r.keywords,
          ...(supportMeta.types.length ? { supportTypes: supportMeta.types } : {}),
          ...(supportMeta.preferredRoles.length ? { preferredRoles: supportMeta.preferredRoles } : {}),
          ...(supportMeta.expectedFrequency ? { expectedFrequency: supportMeta.expectedFrequency } : {}),
          ...(supportMeta.expectedDuration ? { expectedDuration: supportMeta.expectedDuration } : {}),
          ...(supportMeta.communicationMode ? { communicationMode: supportMeta.communicationMode } : {}),
          matchedTerms: [...new Set(overlap([...r.areas, ...r.interests, ...r.specializations, ...r.skills, ...r.methods, ...r.keywords], wanted))],
          matchExplanation: explainMentorRelevance({ classification, terms: wanted, supportTypes: project?.mentorshipSupportTypes ?? [] }, { classification: candidateClassification, areas: r.areas, specializations: r.specializations, skills: r.skills, interests: r.interests, keywords: r.keywords, supportTypes: supportMeta.types, preferredTopics: supportMeta.preferredTopics, preferredTopicIds: supportMeta.preferredTopicIds }),
          ...(scored ? {
            recommendation: scored.recommendation,
            // Search evidence is derived from visible academic profiles and publications.
            // Do not expand this to application declarations or private mentoring history.
            recommendationEvidence: scored.evidenceItems.filter(item => item.relatedNeedIds.length > 0 && [
              "PROFILE_DECLARATION", "MENTORING_PREFERENCE", "PUBLICATION_TITLE", "PUBLICATION_ABSTRACT",
              "PUBLICATION_TOPIC", "PUBLICATION_FULLTEXT_EXCERPT",
            ].includes(item.source)),
          } : {}),
          ...(scored && scored.publicationEvidence.length > 0
            ? {
                representativePublications: scored.publicationEvidence.slice(0, 2).map(pub => ({
                  title: pub.title,
                  source: pub.source,
                  ...(pub.year !== undefined ? { year: pub.year } : {}),
                  ...(pub.venue ? { venue: pub.venue } : {}),
                  ...(pub.href ? { href: pub.href } : {}),
                  relatedNeedIds: pub.relatedNeedIds,
                  evidenceScope: pub.evidenceScope,
                  attributionStatus: pub.attributionStatus,
                })),
              }
            : {}),
          sameInstitution: Boolean(owner.institution && r.institution?.toLowerCase() === owner.institution.toLowerCase()),
        },
      };
    };

    const headEnriched = headRows.map(enrichRow);
    const tailEnriched = tailRows.map(enrichRow);

    const tierRank = (t?: string) => (t === "RECOMMENDED" ? 0 : t === "EXPLORE" ? 1 : 2);
    if (project && headEnriched.length > 1) {
      headEnriched.sort((a, b) => {
        const invA = a.scored?.recommendation.eligibility.canInvite ? 0 : 1;
        const invB = b.scored?.recommendation.eligibility.canInvite ? 0 : 1;
        if (invA !== invB) return invA - invB;
        const trA = tierRank(a.scored?.recommendation.tier);
        const trB = tierRank(b.scored?.recommendation.tier);
        if (trA !== trB) return trA - trB;
        const scoreDiff = (b.scored?.internalScore ?? 0) - (a.scored?.internalScore ?? 0);
        if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
        // Preserve the stable SQL order for ties, including declared supervision topics.
        return 0;
      });
    }

    const headSlice = project && needHeadPool
      ? headEnriched.slice(offset, Math.min(pageEnd, HYBRID_RERANK_POOL_LIMIT))
      : [];
    const sliced = project ? [...headSlice, ...tailEnriched] : tailEnriched;

    return {
      items: sliced.map(entry => entry.dto),
      meta: pageMeta(totalCount, query),
    };
  },
  async opportunities(lecturer: User, profile: AcademicProfile, query: AcademicSearch) {
    const db = getPrisma(), meta = pageMeta(0, query);
    const supportMeta = readSupportMeta(profile.supportAvailability);
    const privacy = profile.privacySettings && typeof profile.privacySettings === "object" && !Array.isArray(profile.privacySettings)
      ? (profile.privacySettings as Record<string, unknown>)
      : {};
    const normalized = normalizeAcademicExpertise({
      expertiseAreas: profile.expertiseAreas,
      researchSpecializations: profile.researchSpecializations,
      researchInterests: lecturer.researchInterests,
      skills: profile.skills,
      researchMethods: readStringArray(privacy.researchMethods),
      researchKeywords: profile.researchKeywords,
    });
    const classification = readResearchClassification(profile.researchClassification);
    const lecturerNodeIds = (level: string) => classification?.nodes.filter(node => node.level === level).map(node => node.id) ?? [];
    const lecturerTopics = [...new Set([...lecturerNodeIds("topic"), ...supportMeta.preferredTopicIds])];
    const lecturerSubfields = lecturerNodeIds("subfield");
    const lecturerFields = lecturerNodeIds("field");
    const lecturerKeywords = classification?.keywordIds ?? [];
    const lecturerSkills = [...new Set([...(classification?.skillIds ?? []), ...normalized.skills.map(normalizeTechnicalSkill)])];
    const lecturerMethods = normalized.researchMethods;
    const lecturerSupportTypes = supportMeta.types.map(t => t.toLowerCase());
    const wantedTerms = [...new Set([...normalized.researchAreas, ...supportMeta.preferredTopics, ...profile.expertiseAreas, ...profile.researchSpecializations, ...profile.researchKeywords, ...lecturer.researchInterests])];
    const oppCooldown = mentorshipCooldownWindows(new Date(), env.ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS);
    const conditions = [
      Prisma.sql`p.deleted_at IS NULL AND p.mentorship_discovery='SEEKING_MENTOR' AND p.status NOT IN ('ARCHIVED','COMPLETED') AND p.owner_id<>${lecturer.id}::uuid`,
      Prisma.sql`(SELECT COUNT(*) FROM mentor_relationships m WHERE m.project_id=p.id AND m.status='ACTIVE')<${mentorshipPolicy.maxActiveMentors}`,
      Prisma.sql`NOT EXISTS(SELECT 1 FROM mentorship_applications app WHERE app.project_id=p.id AND app.lecturer_id=${lecturer.id}::uuid AND app.status IN ('APPLIED','SHORTLISTED','INVITED','ACCEPTED'))`,
      Prisma.sql`NOT EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=${lecturer.id}::uuid AND pm.status='ACTIVE')`,
      Prisma.sql`NOT EXISTS(SELECT 1 FROM mentor_relationships mr WHERE mr.project_id=p.id AND mr.mentor_user_id=${lecturer.id}::uuid AND mr.status='ACTIVE')`,
      Prisma.sql`EXISTS(SELECT 1 FROM users owner WHERE owner.id=p.owner_id AND owner.is_active AND owner.account_status='ACTIVE' AND owner.email_verified_at IS NOT NULL)`,
      Prisma.sql`NOT EXISTS(SELECT 1 FROM mentorship_requests r WHERE r.project_id=p.id AND r.mentor_user_id=${lecturer.id}::uuid AND r.status='PENDING' AND (r.expires_at IS NULL OR r.expires_at>NOW()))`,
      Prisma.sql`NOT EXISTS(SELECT 1 FROM mentorship_requests r WHERE r.project_id=p.id AND r.mentor_user_id=${lecturer.id}::uuid AND r.direction='LECTURER_TO_PROJECT' AND ((r.status='DECLINED' AND r.responded_at>${oppCooldown.declineSince}) OR (r.status IN ('CANCELLED','CANCELED_BY_PROJECT') AND r.responded_at>${oppCooldown.withdrawSince})))`,
    ];
    if (query.q) {
      conditions.push(Prisma.sql`(p.title ILIKE ${pattern(query.q)} OR p.mentorship_profile->>'discoveryTitle' ILIKE ${pattern(query.q)} OR p.mentorship_summary ILIKE ${pattern(query.q)} OR p.mentorship_needs ILIKE ${pattern(query.q)} OR EXISTS(SELECT 1 FROM unnest(p.mentorship_research_areas||p.mentorship_expertise||p.mentorship_methodologies) t WHERE t ILIKE ${pattern(query.q)}) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(p.mentorship_classification->'nodes','[]'::jsonb)) node WHERE node->>'name' ILIKE ${pattern(query.q)}))`);
    }
    if (query.area) {
      conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(p.mentorship_research_areas) t WHERE LOWER(t)=LOWER(${query.area})) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(p.mentorship_classification->'nodes','[]'::jsonb)) node WHERE node->>'level' IN ('field','subfield','topic') AND (LOWER(node->>'name')=LOWER(${query.area}) OR node->>'id'=${query.area})))`);
    }
    if (query.technology) {
      conditions.push(Prisma.sql`(EXISTS(SELECT 1 FROM unnest(p.mentorship_expertise||p.mentorship_methodologies) t WHERE LOWER(t)=LOWER(${query.technology})) OR COALESCE(p.mentorship_classification->'skillIds','[]'::jsonb) ? ${normalizeTechnicalSkill(query.technology)})`);
    }
    const from = Prisma.sql`FROM projects p WHERE ${Prisma.join(conditions, " AND ")}`;
    // Deterministic multi-signal structured relevance ranking BEFORE pagination with anti-stuffing caps (LEAST(..., 3)) and deterministic tie-breaker (p.updated_at DESC, p.id ASC).
    const [count, ids] = await db.$transaction([
      db.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT COUNT(*) AS total ${from}`),
      db.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT p.id ${from} ORDER BY
        LEAST(3, (SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(p.mentorship_classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='topic' AND node->>'id'=ANY(${termsArray(lecturerTopics)}))) DESC,
        LEAST(3, (SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(p.mentorship_classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='subfield' AND node->>'id'=ANY(${termsArray(lecturerSubfields)}))) DESC,
        LEAST(3, (SELECT COUNT(DISTINCT node->>'id') FROM jsonb_array_elements(COALESCE(p.mentorship_classification->'nodes','[]'::jsonb)) node WHERE node->>'level'='field' AND node->>'id'=ANY(${termsArray(lecturerFields)}))) DESC,
        LEAST(3, (SELECT COUNT(DISTINCT LOWER(st)) FROM unnest(p.mentorship_support_types) st WHERE LOWER(st)=ANY(${termsArray(lecturerSupportTypes)}))) DESC,
        LEAST(3, (SELECT COUNT(DISTINCT LOWER(m)) FROM unnest(p.mentorship_methodologies) m WHERE LOWER(m)=ANY(${termsArray(lecturerMethods)}))) DESC,
        LEAST(3, (SELECT COUNT(DISTINCT sk) FROM jsonb_array_elements_text(COALESCE(p.mentorship_classification->'skillIds','[]'::jsonb)) sk WHERE sk=ANY(${termsArray(lecturerSkills)}))) DESC,
        LEAST(3, ((SELECT COUNT(DISTINCT LOWER(t)) FROM unnest(p.mentorship_expertise||p.mentorship_research_areas) t WHERE LOWER(t)=ANY(${termsArray(wantedTerms)})) + (SELECT COUNT(DISTINCT kw) FROM jsonb_array_elements_text(COALESCE(p.mentorship_classification->'keywordIds','[]'::jsonb)) kw WHERE kw=ANY(${termsArray(lecturerKeywords)})))) DESC,
        p.updated_at DESC, p.id ASC LIMIT ${meta.pageSize} OFFSET ${(meta.page - 1) * meta.pageSize}`),
    ], { isolationLevel: "RepeatableRead" });
    const idList = ids.map(r => r.id);
    if (!idList.length) return { items: [], meta: pageMeta(Number(count[0]?.total ?? 0), query) };
    const [projects, activeRels] = await Promise.all([
      db.project.findMany({ where: { id: { in: idList }, deletedAt: null, mentorshipDiscovery: "SEEKING_MENTOR", status: { notIn: ["ARCHIVED", "COMPLETED"] } } }),
      db.mentorRelationship.findMany({ where: { projectId: { in: idList }, status: "ACTIVE" }, select: { projectId: true, mentorRole: true } }),
    ]);
    const byId = new Map(projects.map(p => [p.id, p]));
    const teamCounts = await mentorshipTeamCounts(projects);
    const consentSummaries = await loadMemberConsentSummaries(db, projects);
    const items = ids.flatMap(r => {
      const p = byId.get(r.id);
      if (!p) return [];
      const profileData = parseMentorshipProfile(p.mentorshipProfile);
      const pActive = activeRels.filter(rel => rel.projectId === p.id);
      const availableRoles: MentorRole[] = pActive.length < mentorshipPolicy.maxActiveMentors ? ["UNASSIGNED"] : [];
      const hasProspectivePolicy = Boolean(
        profileData.prospectiveAccess && (!profileData.prospectiveAccess.expiresAt || new Date(profileData.prospectiveAccess.expiresAt) > new Date()),
      );
      const matches = explainMentorRelevance({ classification, terms: wantedTerms, supportTypes: lecturerSupportTypes }, {
        classification: readResearchClassification(p.mentorshipClassification), areas: p.mentorshipResearchAreas,
        specializations: p.mentorshipExpertise, skills: [], interests: [], keywords: [],
        supportTypes: p.mentorshipSupportTypes.map(type => type.toLowerCase()),
      });
      const relatedTopics = [...new Set([...matches.topics, ...matches.subfields, ...matches.fields])].slice(0, 3);
      const { guidedResearchStage: _stage, ...preview } = mentorshipPreview(p, teamCounts.get(p.id));
      const guidedResearchStage = resolveDiscoveryProfileStage(p.researchStage, profileData.guidedResearchStage);
      const sharedNeeds = projectSharedResearchNeeds(profileData.researchSupportNeeds);
      return [{
        ...preview,
        ...(guidedResearchStage ? { guidedResearchStage } : {}),
        ...(profileData.discoveryTitle ? { discoveryTitle: profileData.discoveryTitle } : {}),
        ...(sharedNeeds.length ? { sharedNeeds } : {}),
        expertise: [],
        methodologies: [],
        ...(preview.researchClassification ? {
          researchClassification: { ...preview.researchClassification, skillIds: [], keywordIds: [], keywords: [] },
        } : {}),
        ...(relatedTopics.length ? { relatedTopics } : {}),
        teamMemberCount: consentSummaries.get(p.id)?.totalMembers ?? teamCounts.get(p.id),
        sharedProfileCount: consentSummaries.get(p.id)?.consentedCount ?? 0,
        availableRoles,
        ...(hasProspectivePolicy ? { hasProspectiveAccessPolicy: true } : {}),
      }];
    });
    return { items, meta: pageMeta(Number(count[0]?.total ?? 0), query) };
  },
};
