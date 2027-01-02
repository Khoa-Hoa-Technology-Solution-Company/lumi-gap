import { normalizeAcademicExpertise, normalizeResearchTerm, normalizeTechnicalSkill, resolveDiscoveryProfileStage, TECHNICAL_SKILLS, type MentorRole, type ResearchSupportType } from "@trend/shared-types";
import { readResearchClassification } from "../taxonomy/research-classification.service.js";
import { explainMentorRelevance } from "./mentor-relevance.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { AcademicProfile, Project, User } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { mentorshipCooldownWindows, mentorshipPolicy } from "./mentorship-positions.js";
import { trustedPrimaryMailboxWhere } from "../identity/email-ownership.service.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { pageMeta, mentorshipPreview, mentorshipTeamCounts, type AcademicSearch } from "./project-mentorship.service.js";
import { loadMemberConsentSummaries, parseMentorshipProfile, sharedMentoringNeeds } from "./mentorship-two-way.js";
import { batchLoadLecturerPublications, type CandidatePublicationInput } from "./mentor-recommendation.engine.js";
import {
  classifyMentorAcademicRelevance,
  rankMentorAcademicCandidates,
  type LecturerAcademicEvidence,
  type MentorTaxonomyNode,
  type ProjectAcademicContext,
} from "./mentor-academic-relevance.js";

const termsArray = (terms: string[]) => {
  const unique = [...new Set(terms.map(s => s.trim().toLowerCase()).filter(Boolean))];
  return unique.length ? Prisma.sql`ARRAY[${Prisma.join(unique)}]::text[]` : Prisma.sql`ARRAY[]::text[]`;
};
const pattern = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;
const overlap = (profileTerms: string[], wanted: string[]) => profileTerms.filter(term => wanted.some(w => w.toLocaleLowerCase() === term.toLocaleLowerCase()));

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function readClassificationNodeIds(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const nodeIds = (value as Record<string, unknown>).nodeIds;
  return [...new Set(readStringArray(nodeIds))];
}

const TAXONOMY_TERM_ALIASES: Record<string, string> = {
  "software engineering": "Software",
  "kỹ thuật phần mềm": "Software",
  "business and management": "Business, Management and Accounting",
  "kinh doanh và quản trị": "Business, Management and Accounting",
  "cybersecurity": "Computer Networks and Communications",
  "an ninh mạng": "Computer Networks and Communications",
  "trí tuệ nhân tạo": "Artificial Intelligence",
  "giáo dục": "Education",
  "khoa học máy tính": "Computer Science",
  "hệ thống thông tin": "Information Systems",
};

function expandTaxonomyTerms(values: string[]): string[] {
  const expanded = new Set<string>();
  for (const value of values) {
    const clean = value.trim();
    if (!clean) continue;
    expanded.add(clean);
    const alias = TAXONOMY_TERM_ALIASES[normalizeResearchTerm(clean)];
    if (alias) expanded.add(alias);
  }
  return [...expanded];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(expandTaxonomyTerms(values).map(normalizeResearchTerm).filter(Boolean))];
}

async function loadActiveMentorTaxonomy(
  db: ReturnType<typeof getPrisma>,
  nodeIds: string[],
  terms: string[],
): Promise<Map<string, MentorTaxonomyNode>> {
  const normalizedTerms = uniqueStrings(terms);
  const or: Prisma.ResearchTopicWhereInput[] = [];
  if (nodeIds.length) or.push({ id: { in: [...new Set(nodeIds)] } });
  if (normalizedTerms.length) {
    or.push({ topicName: { in: normalizedTerms, mode: "insensitive" } });
    or.push({ labelVi: { in: normalizedTerms, mode: "insensitive" } });
    or.push({ aliases: { hasSome: normalizedTerms } });
  }
  if (!or.length) return new Map();

  const found = await db.researchTopic.findMany({
    where: { status: "active", OR: or },
    select: { id: true, level: true, topicName: true, labelVi: true, parentTopicId: true, aliases: true },
  });
  const nodes = new Map(found.map(node => [node.id, node]));
  for (let depth = 0; depth < 3; depth += 1) {
    const missingParents = [...new Set([...nodes.values()]
      .map(node => node.parentTopicId)
      .filter((id): id is string => Boolean(id) && !nodes.has(id!)))];
    if (!missingParents.length) break;
    const parents = await db.researchTopic.findMany({
      where: { id: { in: missingParents }, status: "active" },
      select: { id: true, level: true, topicName: true, labelVi: true, parentTopicId: true, aliases: true },
    });
    parents.forEach(node => nodes.set(node.id, node));
  }

  return new Map([...nodes.values()].map(node => [node.id, {
    id: node.id,
    level: node.level,
    name: node.topicName,
    labelVi: node.labelVi,
    parentId: node.parentTopicId,
    aliases: node.aliases,
  }]));
}

function exactTaxonomyNodeIds(
  terms: string[],
  nodes: ReadonlyMap<string, MentorTaxonomyNode>,
  allowedLevels?: string[],
): string[] {
  const byTerm = new Map<string, Set<string>>();
  for (const node of nodes.values()) {
    if (allowedLevels && !allowedLevels.includes(node.level)) continue;
    for (const value of [node.name, ...(node.labelVi ? [node.labelVi] : []), ...(node.aliases ?? [])]) {
      const term = normalizeResearchTerm(value);
      if (!term) continue;
      const matches = byTerm.get(term) ?? new Set<string>();
      matches.add(node.id);
      byTerm.set(term, matches);
    }
  }
  const matches = new Set<string>();
  for (const term of expandTaxonomyTerms(terms)) {
    const ids = byTerm.get(normalizeResearchTerm(term));
    if (ids?.size === 1) matches.add([...ids][0]!);
  }
  return [...matches];
}

function ancestorNodeIdsAtLevel(nodeIds: string[], targetLevel: string, nodes: ReadonlyMap<string, MentorTaxonomyNode>): string[] {
  const result = new Set<string>();
  for (const id of nodeIds) {
    let current = nodes.get(id);
    for (let depth = 0; current?.parentId && depth < 3; depth += 1) {
      current = nodes.get(current.parentId);
      if (current?.level === targetLevel) result.add(current.id);
    }
  }
  return [...result];
}

export function projectAcademicContext(
  project: Pick<
    Project,
    | "researchClassification"
    | "mentorshipClassification"
    | "researchField"
    | "researchAreas"
    | "mentorshipResearchAreas"
    | "researchKeywords"
  >,
  nodes: ReadonlyMap<string, MentorTaxonomyNode>,
): ProjectAcademicContext {
  const selected = [...new Set([...readClassificationNodeIds(project.researchClassification), ...readClassificationNodeIds(project.mentorshipClassification)])];
  const selectedNodes = selected.map(id => nodes.get(id)).filter((node): node is MentorTaxonomyNode => Boolean(node));
  const main = exactTaxonomyNodeIds(project.researchField ? [project.researchField] : [], nodes, ["field", "subfield"]);
  const sharedAreas = project.mentorshipResearchAreas ?? [];
  const related = exactTaxonomyNodeIds([...(project.researchAreas ?? []), ...sharedAreas], nodes, ["field", "subfield"]);
  const keywordTopics = exactTaxonomyNodeIds([...(project.researchKeywords ?? []), ...sharedAreas], nodes, ["topic"]);
  const specificTopicIds = new Set([
    ...selectedNodes.filter(node => node.level === "topic").map(node => node.id),
    ...keywordTopics,
  ]);
  const subfieldIds = new Set([
    ...selectedNodes.filter(node => node.level === "subfield").map(node => node.id),
    ...main.filter(id => nodes.get(id)?.level === "subfield"),
    ...related.filter(id => nodes.get(id)?.level === "subfield"),
  ]);
  for (const topicId of specificTopicIds) {
    const parentId = nodes.get(topicId)?.parentId;
    if (parentId && nodes.get(parentId)?.level === "subfield") subfieldIds.add(parentId);
  }

  const selectedFields = selectedNodes.filter(node => node.level === "field").map(node => node.id);
  const selectedAncestorFields = ancestorNodeIdsAtLevel(selectedNodes.filter(node => node.level !== "field").map(node => node.id), "field", nodes);
  const primaryFieldIds = new Set([
    ...main.filter(id => nodes.get(id)?.level === "field"),
    ...ancestorNodeIdsAtLevel(main, "field", nodes),
  ]);
  if (!primaryFieldIds.size && selectedFields.length === 1) primaryFieldIds.add(selectedFields[0]!);
  if (!primaryFieldIds.size && !related.some(id => nodes.get(id)?.level === "field") && selectedAncestorFields.length === 1) {
    primaryFieldIds.add(selectedAncestorFields[0]!);
  }
  const relatedFieldIds = new Set([
    ...related.filter(id => nodes.get(id)?.level === "field"),
    ...ancestorNodeIdsAtLevel(related, "field", nodes),
    ...ancestorNodeIdsAtLevel([...subfieldIds], "field", nodes),
    ...selectedFields.filter(id => !primaryFieldIds.has(id)),
    ...selectedAncestorFields.filter(id => !primaryFieldIds.has(id)),
  ]);
  for (const id of primaryFieldIds) relatedFieldIds.delete(id);

  const primarySubfieldIds = [...new Set(main.filter(id => nodes.get(id)?.level === "subfield"))];

  return {
    specificTopicIds: [...specificTopicIds],
    subfieldIds: [...subfieldIds],
    primarySubfieldIds,
    primaryFieldIds: [...primaryFieldIds],
    relatedFieldIds: [...relatedFieldIds],
  };
}

function lecturerAcademicEvidence(row: {
  classification: unknown;
  areas: string[];
  specializations: string[];
  interests: string[];
  keywords: string[];
},
nodes: ReadonlyMap<string, MentorTaxonomyNode>,
linkedPublicationTopicIds: string[]): LecturerAcademicEvidence {
  const explicitNodes = readClassificationNodeIds(row.classification)
    .map(id => nodes.get(id))
    .filter((node): node is MentorTaxonomyNode => Boolean(node));
  const declaredByTerms = exactTaxonomyNodeIds([...row.areas, ...row.specializations], nodes, ["field", "subfield"]);
  const declaredKeywordTopics = exactTaxonomyNodeIds([...row.interests, ...row.keywords], nodes, ["topic"]);
  const explicitAndDeclared = [...explicitNodes.map(node => node.id), ...declaredByTerms];
  // A visible, unambiguous keyword is also evidence for its parent field.
  // Never infer a specific subfield from a shared broad field.
  const declaredNodeIds = [...new Set([...explicitAndDeclared, ...declaredKeywordTopics])];
  return {
    declaredTopicIds: [...new Set([
      ...explicitNodes.filter(node => node.level === "topic").map(node => node.id),
      ...declaredByTerms.filter(id => nodes.get(id)?.level === "topic"),
      ...declaredKeywordTopics,
    ])],
    declaredSubfieldIds: [...new Set([
      ...explicitNodes.filter(node => node.level === "subfield").map(node => node.id),
      ...explicitAndDeclared.filter(id => nodes.get(id)?.level === "subfield"),
    ])],
    declaredFieldIds: [...new Set([
      ...explicitNodes.filter(node => node.level === "field").map(node => node.id),
      ...explicitAndDeclared.filter(id => nodes.get(id)?.level === "field"),
      ...ancestorNodeIdsAtLevel(declaredNodeIds, "field", nodes),
    ])],
    linkedPublicationTopicIds: [...new Set(linkedPublicationTopicIds)],
  };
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
  const note = typeof obj.note === "string" && obj.note.trim() ? obj.note.trim() : undefined;
  const maxActiveProjects = typeof obj.maxActiveProjects === "number" && Number.isInteger(obj.maxActiveProjects) && obj.maxActiveProjects > 0
    ? Math.min(obj.maxActiveProjects, 10)
    : null;
  return { enabled: obj.enabled === true, types, preferredTopics, preferredTopicIds, preferredRoles, expectedFrequency, expectedDuration, communicationMode, note, maxActiveProjects };
}

export const mentorshipDiscoveryService = {
  async mentors(project: Project | null, owner: User, query: AcademicSearch) {
    const configured = project ? [...project.mentorshipResearchAreas, ...project.mentorshipExpertise, ...project.mentorshipMethodologies] : [];
    const db = getPrisma(), meta = pageMeta(0, query);
    const projectKeywords = project?.researchKeywords ?? [];
    const wanted = [...new Set((configured.length ? configured : [project?.researchField ?? query.area ?? "", ...(project?.researchAreas ?? []), ...projectKeywords]).map(term => term.trim()).filter(term => term.length > 0 && term.length <= 120))];
    const wantedMethods = [...new Set((project?.mentorshipMethodologies ?? []).map(m => m.trim()).filter(Boolean))];
    const classification = readResearchClassification(project?.researchClassification);
    const sharedClassification = readResearchClassification(project?.mentorshipClassification);
    const wantedNodeIds = (level: string) => [...new Set([classification, sharedClassification].flatMap(value =>
      value?.nodes.filter(node => node.level === level).map(node => node.id) ?? [],
    ))];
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
      p.position_title, p.affiliation_department AS department, p.biography,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_classification ELSE '{}'::jsonb END AS classification,
      p.support_availability AS support,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.expertise_areas ELSE ARRAY[]::text[] END AS areas,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_specializations ELSE ARRAY[]::text[] END AS specializations,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.skills ELSE ARRAY[]::text[] END AS skills,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.privacy_settings->'researchMethods')='array' THEN p.privacy_settings->'researchMethods' ELSE '[]'::jsonb END)) ELSE ARRAY[]::text[] END AS methods,
      CASE WHEN COALESCE(p.privacy_settings->>'expertise','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN p.research_keywords ELSE ARRAY[]::text[] END AS keywords,
      CASE WHEN COALESCE(p.privacy_settings->>'researchInterests','PUBLIC') IN ('PUBLIC','REGISTERED_USERS') THEN u.research_interests ELSE ARRAY[]::text[] END AS interests,
      (
        SELECT COUNT(DISTINCT mr_live.project_id)::int
        FROM mentor_relationships mr_live
        JOIN projects pr_live ON pr_live.id = mr_live.project_id
          AND pr_live.deleted_at IS NULL
          AND pr_live.status NOT IN ('COMPLETED', 'ARCHIVED')
        WHERE mr_live.mentor_user_id = u.id AND mr_live.status = 'ACTIVE'
      ) AS active_project_count,
      CASE
        WHEN jsonb_typeof(p.support_availability->'maxActiveProjects') = 'number'
          AND (p.support_availability->>'maxActiveProjects') ~ '^[1-9][0-9]*$'
        THEN LEAST((p.support_availability->>'maxActiveProjects')::int, 10)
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
          ? Prisma.sql`active_project_count < COALESCE(max_active_projects, 10) AND NOT has_project_relation`
          : Prisma.sql`active_project_count < COALESCE(max_active_projects, 10) AND NOT has_project_relation AND cooldown_until IS NULL`,
      );
    }
    if (query.q && !exactEmail) conditions.push(Prisma.sql`(full_name ILIKE ${pattern(query.q)} OR institution ILIKE ${pattern(query.q)} OR position_title ILIKE ${pattern(query.q)} OR EXISTS(SELECT 1 FROM unnest(areas||interests||specializations||skills||methods||keywords) t WHERE t ILIKE ${pattern(query.q)}) OR EXISTS(
      SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(support->'preferredTopics') = 'array'
        THEN support->'preferredTopics' ELSE '[]'::jsonb END) topic WHERE topic ILIKE ${pattern(query.q)}
    ) OR EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(classification->'nodes','[]'::jsonb)) node WHERE node->>'name' ILIKE ${pattern(query.q)}))`);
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
      department: string | null;
      biography: string | null;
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

    const projectOrderByClause = Prisma.sql`ORDER BY
      CASE WHEN (max_active_projects IS NULL OR active_project_count < max_active_projects) AND NOT has_project_relation AND cooldown_until IS NULL THEN 0 ELSE 1 END ASC,
      LOWER(full_name) ASC, id ASC`;
    const generalOrderByClause = Prisma.sql`ORDER BY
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
    const { totalCount, rows } = await db.$transaction(async tx => {
      const countRows = await tx.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT COUNT(*) AS total FROM (${filtered}) result`);
      const total = Number(countRows[0]?.total ?? 0);
      if (total === 0) return { totalCount: total, rows: [] as Row[] };
      const orderBy = project ? projectOrderByClause : generalOrderByClause;
      const selected = project
        ? await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${filtered}) result ${orderBy}`)
        : offset < total
          ? await tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${filtered}) result ${orderBy} LIMIT ${meta.pageSize} OFFSET ${offset}`)
          : [];
      return { totalCount: total, rows: selected };
    }, { isolationLevel: "RepeatableRead" });

    const allRows = rows;
    const candidateIds = allRows.map(r => r.id);
    const [pending, active, plan] = candidateIds.length
      ? await Promise.all([
          project
            ? db.mentorshipRequest.findMany({ where: { projectId: project.id, mentorUserId: { in: candidateIds }, status: "PENDING", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true, mentorUserId: true, direction: true } })
            : Promise.resolve([]),
          project
            ? db.mentorRelationship.findMany({ where: { projectId: project.id, mentorUserId: { in: candidateIds }, status: "ACTIVE" }, select: { mentorUserId: true, sourceRequestId: true } })
            : Promise.resolve([]),
          project ? db.researchPlan.findUnique({ where: { projectId: project.id }, select: { searchStrategy: true } }) : null,
        ])
      : [[], [], null];

    // Team-only exact term hints. Neither the plan nor these hints contribute to academic relevance or invitation data.
    const internalTerms = new Set([...wanted, ...(plan?.searchStrategy?.split(/[,;\n]/) ?? [])]
      .map(normalizeResearchTerm).filter(term => term && term.length <= 120));
    let taxonomyNodes = new Map<string, MentorTaxonomyNode>();
    let projectContext: ProjectAcademicContext | null = null;
    let publicationsByLecturer = new Map<string, CandidatePublicationInput[]>();
    if (project && candidateIds.length) {
      const projectNodeIds = [...readClassificationNodeIds(project.researchClassification), ...readClassificationNodeIds(project.mentorshipClassification)];
      const candidateNodeIds = allRows.flatMap(row => readClassificationNodeIds(row.classification));
      const allTerms = [
        project.researchField ?? "",
        ...(project.researchAreas ?? []),
        ...(project.mentorshipResearchAreas ?? []),
        ...(project.researchKeywords ?? []),
        ...allRows.flatMap(row => [...row.areas, ...row.specializations, ...row.interests, ...row.keywords]),
      ];
      taxonomyNodes = await loadActiveMentorTaxonomy(db, [...projectNodeIds, ...candidateNodeIds], allTerms);
      projectContext = projectAcademicContext(project, taxonomyNodes);
      publicationsByLecturer = await batchLoadLecturerPublications(candidateIds, {
        matchTopicIds: projectContext.specificTopicIds,
        topicMatchesOnly: true,
      });
    }

    const pendingByMentor = new Map(pending.map(item => [item.mentorUserId, item]));
    const activeMentorIds = new Set(active.map(item => item.mentorUserId));
    const wantedSupportTypeSet = new Set(
      (project?.mentorshipSupportTypes ?? []).map(type => type.trim().toUpperCase()).filter(Boolean),
    );
    const wantedMethodSet = new Set(
      wantedMethods.map(normalizeResearchTerm).filter(Boolean),
    );
    const wantedSkillSet = new Set(
      [
        ...(classification?.skillIds ?? []),
        ...(sharedClassification?.skillIds ?? []),
        ...(project?.mentorshipExpertise ?? []),
      ]
        .map(normalizeTechnicalSkill)
        .filter(Boolean),
    );
    const enrichRow = (r: Row) => {
      const supportMeta = readSupportMeta(r.support);
      const pendingMatch = pendingByMentor.get(r.id);
      const activeMatch = activeMentorIds.has(r.id);
      const activeProjectCount = Number(r.active_project_count ?? 0);
      const configuredCap = r.max_active_projects ?? supportMeta.maxActiveProjects;
      const maxActiveProjects = configuredCap !== null ? Math.min(configuredCap, 10) : 10;
      const remainingSlots = Math.max(0, maxActiveProjects - activeProjectCount);
      const capacityReached = activeProjectCount >= maxActiveProjects;
      const cooldownUntilDate = r.cooldown_until ? new Date(r.cooldown_until) : null;
      const inCooldown = Boolean(cooldownUntilDate && cooldownUntilDate.getTime() > Date.now() && !activeMatch && !pendingMatch);
      const cooldownUntil = inCooldown && cooldownUntilDate ? cooldownUntilDate.toISOString() : undefined;
      const candidateClassification = readResearchClassification(r.classification);
      const matchedPublications = publicationsByLecturer.get(r.id) ?? [];
      const academicRelevance = projectContext
        ? classifyMentorAcademicRelevance(
            projectContext,
            lecturerAcademicEvidence(
              r,
              taxonomyNodes,
              matchedPublications
                .filter(publication => publication.attributionStatus === "LINKED_IDENTITY")
                .flatMap(publication => publication.topicIds ?? []),
            ),
            taxonomyNodes,
            supportMeta.enabled && !capacityReached && !activeMatch && !pendingMatch && !inCooldown,
          )
        : undefined;
      const matchedTerms = academicRelevance
        ? [...new Set([
            ...academicRelevance.matchedTopics.map(item => item.name),
            ...academicRelevance.matchedSubfields.map(item => item.name),
            ...academicRelevance.matchedFields.map(item => item.name),
            ...[...r.areas, ...r.specializations, ...r.skills, ...r.methods, ...r.keywords].filter(term => internalTerms.has(normalizeResearchTerm(term))),
          ])]
        : [...new Set(overlap([...r.areas, ...r.interests, ...r.specializations, ...r.skills, ...r.methods, ...r.keywords], wanted))];

      const matchedSupportTypeCount = wantedSupportTypeSet.size
        ? new Set(
            supportMeta.types
              .map(type => type.trim().toUpperCase())
              .filter(type => wantedSupportTypeSet.has(type)),
          ).size
        : 0;
      const candidateMethodSet = new Set(r.methods.map(normalizeResearchTerm).filter(Boolean));
      const candidateSkillSet = new Set(
        [
          ...r.skills,
          ...(candidateClassification?.skillIds ?? []),
        ]
          .map(normalizeTechnicalSkill)
          .filter(Boolean),
      );
      const matchedMethodSkillCount =
        (wantedMethodSet.size
          ? [...candidateMethodSet].filter(method => wantedMethodSet.has(method)).length
          : 0) +
        (wantedSkillSet.size
          ? [...candidateSkillSet].filter(skill => wantedSkillSet.has(skill)).length
          : 0);

      return {
        lecturerId: r.id,
        academicRelevance,
        matchedSupportTypeCount,
        matchedMethodSkillCount,
        remainingSlots,
        capacityVisible: maxActiveProjects !== null,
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
          ...(r.department?.trim() ? { department: r.department.trim() } : {}),
          ...(r.biography?.trim() ? { biography: r.biography.trim() } : {}),
          ...(supportMeta.note ? { mentoringNote: supportMeta.note } : {}),
          ...(supportMeta.preferredTopics.length ? { preferredSupervisionTopics: supportMeta.preferredTopics } : {}),
          ...(supportMeta.types.length ? { supportTypes: supportMeta.types } : {}),
          ...(supportMeta.preferredRoles.length ? { preferredRoles: supportMeta.preferredRoles } : {}),
          ...(supportMeta.expectedFrequency ? { expectedFrequency: supportMeta.expectedFrequency } : {}),
          ...(supportMeta.expectedDuration ? { expectedDuration: supportMeta.expectedDuration } : {}),
          ...(supportMeta.communicationMode ? { communicationMode: supportMeta.communicationMode } : {}),
          matchedTerms,
          ...(project && academicRelevance ? { academicRelevance } : {}),
          ...(!project ? { matchExplanation: explainMentorRelevance({ terms: wanted }, { classification: candidateClassification, areas: r.areas, specializations: r.specializations, skills: r.skills, interests: r.interests, keywords: r.keywords, supportTypes: supportMeta.types, preferredTopics: supportMeta.preferredTopics, preferredTopicIds: supportMeta.preferredTopicIds }) } : {}),
          sameInstitution: Boolean(owner.institution && r.institution?.toLowerCase() === owner.institution.toLowerCase()),
        },
      };
    };

    const enriched = allRows.map(enrichRow);
    const manualSearch = Boolean(
      query.q?.trim() || query.institution?.trim() || query.position?.trim() || query.area?.trim()
      || query.specialization?.trim() || query.technology?.trim() || query.interest?.trim()
      || query.availability === "all",
    );
    const automaticSuggestions = Boolean(project && !manualSearch);
    const suggested = automaticSuggestions
      ? rankMentorAcademicCandidates(project!.id, enriched.flatMap(entry =>
          entry.academicRelevance?.eligibleForSuggestion
            && entry.academicRelevance.relevanceClass !== "INSUFFICIENT_EVIDENCE"
            ? [{ ...entry, publicLecturerId: entry.dto._id, relevance: entry.academicRelevance }]
            : [],
        ))
      : [];
    // When no lecturer directly matches the project's taxonomy yet, fall back to
    // currently accepting eligible lecturers (ranked by support types / methods / skills)
    // so the discovery view never dead-ends on an empty list when mentors exist.
    const fallbackAvailable = automaticSuggestions && suggested.length === 0
      ? rankMentorAcademicCandidates(project!.id, enriched.flatMap(entry =>
          entry.academicRelevance?.eligibleForSuggestion
            ? [{ ...entry, publicLecturerId: entry.dto._id, relevance: entry.academicRelevance }]
            : [],
        ))
      : [];
    const automaticResults = suggested.length > 0 ? suggested : fallbackAvailable;
    const selected = automaticSuggestions
      ? automaticResults.slice(offset, offset + meta.pageSize)
      : enriched.slice(offset, offset + meta.pageSize);
    const responseCount = automaticSuggestions ? automaticResults.length : totalCount;

    // Load up to 5 hydrated public representative publications for the selected page only
    // so students can evaluate each mentor's actual research work in detail.
    const selectedIds = selected.map(entry => entry.lecturerId);
    const pagePublications = selectedIds.length
      ? await batchLoadLecturerPublications(selectedIds, {
          matchTopicIds: projectContext?.specificTopicIds,
          maxPapersPerLecturer: 5,
        })
      : new Map<string, CandidatePublicationInput[]>();
    const mapRepresentativePublications = (lecturerId: string) => {
      // `publicationsByLecturer` was loaded with `topicMatchesOnly: true` (lightweight ID stubs
      // without titles). Use those IDs only to prioritize matched works, never emit title-less stubs.
      const matchedIds = new Set(
        (publicationsByLecturer.get(lecturerId) ?? [])
          .map(pub => pub.paperId ?? pub.id)
          .filter((value): value is string => Boolean(value)),
      );
      const hydrated = (pagePublications.get(lecturerId) ?? [])
        .filter(pub => typeof pub.title === "string" && pub.title.trim().length > 0);
      if (!hydrated.length) return undefined;
      const prioritized = [
        ...hydrated.filter(pub => matchedIds.has(pub.paperId ?? pub.id)),
        ...hydrated.filter(pub => !matchedIds.has(pub.paperId ?? pub.id)),
      ];
      const seen = new Set<string>();
      const combined: CandidatePublicationInput[] = [];
      for (const pub of prioritized) {
        const key = pub.paperId ?? pub.id ?? pub.title.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(pub);
        if (combined.length >= 5) break;
      }
      if (!combined.length) return undefined;
      return combined.map(pub => ({
        title: pub.title.trim(),
        source: pub.source,
        ...(pub.year ? { year: pub.year } : {}),
        ...(pub.venue ? { venue: pub.venue } : {}),
        ...(pub.href ? { href: pub.href } : {}),
        relatedNeedIds: [],
        evidenceScope: pub.fullTextExcerpt ? ("FULLTEXT_EXCERPT" as const) : pub.abstractText ? ("ABSTRACT" as const) : ("METADATA" as const),
        attributionStatus: pub.attributionStatus,
      }));
    };

    return {
      items: selected.map(entry => {
        const representativePublications = mapRepresentativePublications(entry.lecturerId);
        return representativePublications
          ? { ...entry.dto, representativePublications }
          : entry.dto;
      }),
      meta: pageMeta(responseCount, query),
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
      const needs = sharedMentoringNeeds(p, profileData);
      return [{
        ...preview,
        ...(guidedResearchStage ? { guidedResearchStage } : {}),
        ...needs,
        ...(profileData.discoveryTitle ? { discoveryTitle: profileData.discoveryTitle } : {}),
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
