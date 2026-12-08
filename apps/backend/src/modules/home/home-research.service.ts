import type { AcademicRole, HomeAttentionItem, HomeCommunityTopic, HomeRecommendedPaper, HomeResearchOverview, HomeResearchWorkspace } from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import type { AuthClaims } from "../../common/middleware/auth.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { capabilityService } from "../authorization/capability.service.js";
import { forumService } from "../forum/forum.service.js";
import { logger } from "../../infrastructure/logger.js";

// Read models only: source workflow objects remain the single source of truth.
function projectScope(userId: string) {
  return Prisma.sql`WITH accessible_projects AS (
    SELECT p.* FROM projects p WHERE p.archived_at IS NULL AND p.status NOT IN ('ARCHIVED', 'COMPLETED')
      AND (p.owner_id = ${userId}::uuid OR EXISTS (
        SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = ${userId}::uuid AND m.status = 'ACTIVE'
      ))
  )`;
}

export async function researchWorkspace(userId: string, academicRole?: AcademicRole) {
  const prisma = getPrisma();
  const capabilities = await capabilityService.list(userId);
  const scope = projectScope(userId);
  type WorkspaceRow = Omit<HomeResearchWorkspace, "stage" | "href" | "updatedAt"> & { updatedAt: Date; revisionId: string | null };
  type AttentionRow = Omit<HomeAttentionItem, "occurredAt"> & { occurredAt: Date };
  const [projects, tasks] = await Promise.all([
    prisma.$queryRaw<WorkspaceRow[]>(Prisma.sql`${scope}, summaries AS (
      SELECT p.id::text, p.title, p.research_field AS "researchField", p.owner_id = ${userId}::uuid AS "isOwner",
        GREATEST(p.updated_at, COALESCE((SELECT MAX(a.created_at) FROM project_activities a WHERE a.project_id = p.id), p.updated_at),
          COALESCE((SELECT MAX(pp.updated_at) FROM project_papers pp WHERE pp.project_id = p.id), p.updated_at)) AS "updatedAt",
        (SELECT COUNT(*)::int FROM project_papers pp WHERE pp.project_id = p.id) AS "paperCount",
        (SELECT COUNT(*)::int FROM project_papers pp WHERE pp.project_id = p.id AND pp.screening_status <> 'UNDECIDED') AS "screenedCount",
        (SELECT COUNT(*)::int FROM project_papers pp WHERE pp.project_id = p.id AND pp.screening_status = 'UNDECIDED') AS "awaitingScreening",
        (SELECT COUNT(*)::int FROM project_papers pp WHERE pp.project_id = p.id AND pp.screening_status = 'INCLUDED') AS "includedCount",
        (SELECT COUNT(*)::int FROM gap_evidence_records e JOIN research_gaps g ON g.id = e.gap_id
          WHERE g.project_id = p.id AND g.status = 'active') AS "evidenceCount",
        (SELECT COUNT(DISTINCT pp.paper_id)::int FROM project_papers pp WHERE pp.project_id = p.id AND pp.screening_status = 'INCLUDED'
          AND EXISTS (SELECT 1 FROM gap_evidence_records e JOIN research_gaps g ON g.id = e.gap_id
            WHERE g.project_id = p.id AND g.status = 'active' AND e.paper_id = pp.paper_id)) AS "papersWithEvidence",
        (SELECT COUNT(*)::int FROM research_gaps g WHERE g.project_id = p.id AND g.status = 'active' AND g.validation_status = 'CANDIDATE') AS "candidateGapCount",
        (SELECT r.id::text FROM review_requests r WHERE r.project_id = p.id AND r.requester_id = ${userId}::uuid
          AND r.status = 'REVISION_REQUESTED' ORDER BY r.updated_at DESC LIMIT 1) AS "revisionId"
      FROM accessible_projects p
    ) SELECT * FROM summaries ORDER BY
      ("revisionId" IS NOT NULL OR "awaitingScreening" > 0 OR "includedCount" > "papersWithEvidence") DESC,
      "updatedAt" DESC, "isOwner" DESC, id LIMIT 3`),
    prisma.$queryRaw<AttentionRow[]>(Prisma.sql`${scope}, tasks AS (
      SELECT 'screening-' || p.id AS id, 'screening' AS type, p.title, NULL::text AS description,
        COUNT(pp.id)::int AS count, '/projects/' || COALESCE(p.legacy_mongo_id, p.id::text) || '?tab=papers&screening=UNDECIDED' AS href,
        MAX(pp.updated_at) AS "occurredAt", 40 AS priority, p.id::text AS "projectId", NULL::text AS "relationshipId"
      FROM accessible_projects p JOIN project_papers pp ON pp.project_id = p.id AND pp.screening_status = 'UNDECIDED'
      GROUP BY p.id, p.title, p.legacy_mongo_id
      UNION ALL
      SELECT 'evidence-' || p.id, 'evidence', p.title, NULL, COUNT(pp.id)::int,
        '/projects/' || COALESCE(p.legacy_mongo_id, p.id::text) || '?tab=papers&screening=INCLUDED', MAX(pp.updated_at), 35, p.id::text, NULL
      FROM accessible_projects p JOIN project_papers pp ON pp.project_id = p.id AND pp.screening_status = 'INCLUDED'
      WHERE NOT EXISTS (SELECT 1 FROM gap_evidence_records e JOIN research_gaps g ON g.id = e.gap_id
        WHERE g.project_id = p.id AND g.status = 'active' AND e.paper_id = pp.paper_id)
      GROUP BY p.id, p.title, p.legacy_mongo_id
      UNION ALL
      SELECT 'revision-' || r.id, 'revision', s.title, p.title, NULL,
        '/review-requests/' || r.id, r.updated_at, 90, p.id::text, NULL
      FROM review_requests r JOIN accessible_projects p ON p.id = r.project_id JOIN submissions s ON s.id = r.submission_id
      WHERE r.requester_id = ${userId}::uuid AND r.status = 'REVISION_REQUESTED'
      UNION ALL
      SELECT 'review-' || a.id, 'review', s.title, NULL, NULL,
        CASE WHEN a.review_request_id IS NULL THEN '/reviews/' || COALESCE(a.legacy_mongo_id, a.id::text)
          ELSE '/review-requests/' || a.review_request_id END, a.updated_at,
        CASE WHEN a.due_at < NOW() THEN 100 ELSE ${academicRole === "LECTURER" ? 85 : 65} END, p.id::text, NULL
      FROM reviewer_assignments a JOIN submissions s ON s.id = a.submission_id JOIN projects p ON p.id = s.project_id
      LEFT JOIN review_requests r ON r.id = a.review_request_id
      WHERE a.reviewer_id = ${userId}::uuid AND a.status IN ('assigned', 'accepted', 'in_progress')
        AND p.archived_at IS NULL AND p.status NOT IN ('ARCHIVED', 'COMPLETED')
        AND ${capabilities.includes("STRUCTURED_REVIEW")}
        AND (a.review_request_id IS NULL OR r.status IN ('REQUESTED', 'ACCEPTED', 'IN_REVIEW', 'RESUBMITTED'))
      UNION ALL
      SELECT 'invitation-' || i.id, 'invitation', p.title, i.message, NULL, '/projects#project-invitations-title', i.created_at, 60, p.id::text, NULL
      FROM project_invitations i JOIN projects p ON p.id = i.project_id
      WHERE i.status = 'PENDING' AND i.expires_at > NOW() AND p.archived_at IS NULL AND p.status NOT IN ('ARCHIVED', 'COMPLETED')
        AND i.email IN (SELECT normalized_email FROM user_emails WHERE user_id = ${userId}::uuid AND verified_at IS NOT NULL)
      UNION ALL
      SELECT 'mentor-' || m.id, 'mentorship', p.title, m.message, NULL, '/academic-support', m.created_at,
        ${academicRole === "LECTURER" ? 80 : 60}, p.id::text, m.id::text
      FROM mentorship_requests m JOIN projects p ON p.id = m.project_id
      WHERE m.status = 'PENDING' AND (m.expires_at IS NULL OR m.expires_at > NOW())
        AND ((m.direction='PROJECT_TO_LECTURER' AND m.mentor_user_id = ${userId}::uuid AND ${capabilities.includes("MENTOR_PROJECT")})
          OR (m.direction='LECTURER_TO_PROJECT' AND p.owner_id=${userId}::uuid))
        AND p.archived_at IS NULL AND p.status NOT IN ('ARCHIVED', 'COMPLETED')
      UNION ALL
      SELECT 'contribution-' || c.id, 'contribution', p.title, NULL, NULL,
        '/projects/' || COALESCE(p.legacy_mongo_id, p.id::text) || '?tab=contributions', c.created_at, 55, p.id::text, NULL
      FROM project_contribution_proposals c JOIN accessible_projects p ON p.id = c.project_id
      WHERE c.status = 'PENDING_CONFIRMATION' AND c.proposed_by_id <> ${userId}::uuid
        AND ((c.confirmation_required_from = 'OWNER' AND p.owner_id = ${userId}::uuid)
          OR (c.confirmation_required_from = 'CONTRIBUTOR' AND c.contributor_id = ${userId}::uuid))
    ) SELECT * FROM tasks ORDER BY priority DESC, "occurredAt" DESC, id LIMIT 8`),
  ]);
  return {
    continueResearch: projects.map(({ revisionId, ...row }): HomeResearchWorkspace => {
      const stage = revisionId ? "revision" : row.awaitingScreening ? "screening" : row.includedCount > row.papersWithEvidence ? "evidence" : row.candidateGapCount ? "gaps" : "collection";
      return { ...row, updatedAt: row.updatedAt.toISOString(), stage,
        href: revisionId ? `/review-requests/${revisionId}` : `/projects/${row.id}?tab=${stage === "gaps" ? "gaps" : "papers"}${stage === "screening" ? "&screening=UNDECIDED" : stage === "evidence" ? "&screening=INCLUDED" : ""}` };
    }),
    attention: tasks.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })),
  };
}

const RECOMMENDATION_COUNT = 3;
/** Newest papers checked one by one before the whole corpus is searched; common interests are found here at once. */
const RECOMMENDATION_WINDOW = 2000;
/** Terms this short must be a whole word, so "AI" is not found in "aid" (nor, like every term, inside "training"). */
const WHOLE_WORD_MAX_CHARS = 3;

/** Literal, case-insensitive match from the start of a word: "neural network" also finds "Neural Networks". */
export function recommendationTermPattern(term: string): string {
  const literal = term.replace(/[^\p{L}\p{N}\s]/gu, "\\$&");
  return `(?<!\\w)${literal}${term.length <= WHOLE_WORD_MAX_CHARS ? "(?!\\w)" : ""}`;
}

type RecommendationRow = { id: string; title: string; year: number; venue: string | null; term: string | null; authors: string[] };

/**
 * The newest papers carrying any of the terms (title, topic or keyword), or simply the newest papers without terms.
 * "recent" looks only at the newest RECOMMENDATION_WINDOW papers. That window is a prefix of the full order, so when
 * it yields enough papers they are the same ones "corpus" would return.
 */
function recommendationSql(userId: string, terms: string[], scope: "recent" | "corpus", excludeIds: string[], limit: number): Prisma.Sql {
  const order = Prisma.sql`p.publication_year DESC, p.citation_count DESC, p.created_at DESC, p.id`;
  const available = Prisma.sql`p.data_status = 'active' AND p.id <> ALL(${excludeIds}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = ${userId}::uuid AND b.paper_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM project_papers pp JOIN accessible_projects ap ON ap.id = pp.project_id WHERE pp.paper_id = p.id)`;
  const topicText = (alias: string) => Prisma.raw(`CONCAT_WS(' ', ${alias}.topic_name, ${alias}.field_name, ${alias}.subfield_name)`);
  const carriesTerm = Prisma.sql`(p.title ~* t.pattern
        OR EXISTS (SELECT 1 FROM paper_topics pt WHERE pt.paper_id = p.id AND ${topicText("pt")} ~* t.pattern)
        OR EXISTS (SELECT 1 FROM paper_keywords pk WHERE pk.paper_id = p.id AND pk.keyword_name ~* t.pattern))`;
  const matches = !terms.length
    ? Prisma.sql`SELECT p.id FROM papers p WHERE ${available} ORDER BY ${order} LIMIT ${limit}`
    : scope === "recent"
      ? Prisma.sql`SELECT p.id FROM (
          SELECT p.id, p.title, p.publication_year, p.citation_count, p.created_at FROM papers p
          WHERE ${available} ORDER BY ${order} LIMIT ${RECOMMENDATION_WINDOW}
        ) p WHERE EXISTS (SELECT 1 FROM terms t WHERE ${carriesTerm}) ORDER BY ${order} LIMIT ${limit}`
      // Names first, papers second: a term is compared with each distinct topic/keyword once, not once per paper.
      // Titles go through the full-text index (last word as a prefix) and are then checked literally.
      : Prisma.sql`SELECT p.id FROM (
          SELECT c.id FROM terms t JOIN papers c ON c.search_document @@ t.words WHERE c.title ~* t.pattern
          UNION
          SELECT pt.paper_id FROM (SELECT DISTINCT topic_name, field_name, subfield_name FROM paper_topics) n
            JOIN paper_topics pt ON pt.topic_name = n.topic_name
              AND pt.field_name IS NOT DISTINCT FROM n.field_name AND pt.subfield_name IS NOT DISTINCT FROM n.subfield_name
            WHERE EXISTS (SELECT 1 FROM terms t WHERE ${topicText("n")} ~* t.pattern)
          UNION
          SELECT pk.paper_id FROM (SELECT DISTINCT keyword_name FROM paper_keywords) n
            JOIN paper_keywords pk ON pk.keyword_name = n.keyword_name
            WHERE EXISTS (SELECT 1 FROM terms t WHERE n.keyword_name ~* t.pattern)
        ) m JOIN papers p ON p.id = m.id WHERE ${available} ORDER BY ${order} LIMIT ${limit}`;
  return Prisma.sql`${projectScope(userId)}, terms AS MATERIALIZED (
      SELECT term, pattern, CASE WHEN numnode(plainto_tsquery('simple', term)) > 0
        THEN (plainto_tsquery('simple', term)::text || CASE WHEN LENGTH(term) > ${WHOLE_WORD_MAX_CHARS} THEN ':*' ELSE '' END)::tsquery END AS words
      FROM UNNEST(${terms}::text[], ${terms.map(recommendationTermPattern)}::text[]) AS u(term, pattern)
    ), matches AS MATERIALIZED (${matches})
    SELECT p.id::text, p.title, p.publication_year AS year, p.journal_name AS venue,
      (SELECT t.term FROM terms t WHERE ${carriesTerm} ORDER BY (p.title ~* t.pattern) DESC, LENGTH(t.term) DESC, t.term LIMIT 1) AS term,
      ARRAY(SELECT a.display_name FROM paper_authors a WHERE a.paper_id = p.id ORDER BY a.position LIMIT 3) AS authors
    FROM matches m JOIN papers p ON p.id = m.id ORDER BY ${order}`;
}

/** Papers matching the user's interests first, then their project fields, then the newest ones; newest first in each group. */
export async function recommendedPapers(userId: string, interests: string[]): Promise<HomeRecommendedPaper[]> {
  const prisma = getPrisma();
  const fields = await prisma.$queryRaw<Array<{ field: string }>>(Prisma.sql`${projectScope(userId)}
    SELECT DISTINCT research_field AS field FROM accessible_projects WHERE research_field IS NOT NULL ORDER BY field LIMIT 4`);
  const clean = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 1))];
  const interestTerms = clean(interests).slice(0, 12);
  const known = new Set(interestTerms.map((term) => term.toLowerCase()));
  const projectTerms = clean(fields.map((row) => row.field)).filter((term) => !known.has(term.toLowerCase()));

  // Existing scholarly metadata, literal matching, bounded results; no new AI engine.
  const result: HomeRecommendedPaper[] = [];
  for (const { reason, terms } of [
    { reason: "interest" as const, terms: interestTerms },
    { reason: "project" as const, terms: projectTerms },
    { reason: "recent" as const, terms: [] },
  ]) {
    const missing = RECOMMENDATION_COUNT - result.length;
    if (missing === 0) break;
    if (reason !== "recent" && !terms.length) continue;
    const chosen = result.map((paper) => paper.id);
    let rows = await prisma.$queryRaw<RecommendationRow[]>(recommendationSql(userId, terms, "recent", chosen, missing));
    if (terms.length && rows.length < missing) {
      rows = await prisma.$queryRaw<RecommendationRow[]>(recommendationSql(userId, terms, "corpus", chosen, missing));
    }
    result.push(...rows.map(({ term, venue, ...row }) => ({ ...row, venue: venue ?? undefined, reason, reasonLabel: term ?? undefined })));
  }
  return result;
}

async function communityPreview(userId: string, role: AuthClaims["role"], interests: string[]): Promise<HomeCommunityTopic[]> {
  const memberships = await getPrisma().communityMembership.findMany({ where: { userId, status: "active" }, select: { communityId: true } });
  const [following, joined, recent] = await Promise.all([
    forumService.listPosts({ sort: "following" }, 1, 4, userId, role),
    memberships.length ? forumService.listPosts({ communityIds: memberships.map((m) => m.communityId) }, 1, 4, userId, role) : Promise.resolve({ data: [] }),
    forumService.listPosts({ sort: "latest" }, 1, 16, userId, role),
  ]);
  const seen = new Set<string>();
  const items: HomeCommunityTopic[] = [];
  const communityName = (p: (typeof recent.data)[number]) => typeof p.communityId === "object" && p.communityId ? p.communityId.name : undefined;
  const pool = [...following.data.map((p) => ({ p, reason: "following" as const })), ...joined.data.map((p) => ({ p, reason: "joined" as const })),
    ...recent.data.map((p) => ({ p, reason: interests.some((i) => `${p.title} ${communityName(p) ?? ""}`.toLowerCase().includes(i.toLowerCase())) ? "interest" as const : "recent" as const })).sort((a, b) => Number(b.reason === "interest") - Number(a.reason === "interest"))];
  for (const { p, reason } of pool) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    items.push({ id: p.id, title: p.title, href: `/forum/${p.publicSlug || p.id}`, community: communityName(p),
      replyCount: p.replyCount, occurredAt: (p.lastActivityAt || p.createdAt).toISOString(), reason });
    if (items.length === 3) break;
  }
  return items;
}

export async function getResearchHome(claims: AuthClaims): Promise<HomeResearchOverview> {
  const parsed = parseDatabaseId(claims.sub);
  if (!parsed) throw AppError.unauthorized();
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }, select: { id: true, fullName: true, researchInterests: true } });
  if (!user) throw AppError.unauthorized();
  const profile = await prisma.academicProfile.findUnique({ where: { userId: user.id }, select: { academicRole: true, researchKeywords: true, expertiseAreas: true } });
  const academicRole = ["STUDENT", "RESEARCHER", "LECTURER"].includes(profile?.academicRole ?? "") ? profile!.academicRole as AcademicRole : undefined;
  const interests = [...new Set([...user.researchInterests, ...(profile?.researchKeywords ?? []), ...(profile?.expertiseAreas ?? [])])];
  const [workspace, recommendations, communityActivity] = await Promise.allSettled([
    researchWorkspace(user.id, academicRole), recommendedPapers(user.id, interests), communityPreview(user.id, claims.role, interests),
  ]);
  function section<T>(result: PromiseSettledResult<T>, name: string) {
    if (result.status === "fulfilled") return { status: "ready" as const, data: result.value };
    logger.warn({ err: result.reason, section: name }, "Home section unavailable");
    return { status: "unavailable" as const, data: null };
  }
  return { currentUser: { id: user.id, name: user.fullName, academicRole }, workspace: section(workspace, "workspace"),
    recommendations: section(recommendations, "recommendations"), communityActivity: section(communityActivity, "community") };
}
