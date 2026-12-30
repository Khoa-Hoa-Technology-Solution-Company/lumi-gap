import { Prisma } from "../../generated/prisma/client.js";
import type { ContributionCategoryKey, ContributionFilterPerson, CreditRole, ContributorOrcidReference, ResearchContributionRecord, ResearchContributionResult, ContributionStatement } from "@trend/shared-types";
import type { z } from "zod";
import { creditRoles } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { withWorkspace, type WorkspaceContext } from "./workspace-access.js";
import { effectiveMentorAccess } from "./mentor-access.service.js";
import { mentorChatMessage } from "./mentor-chat-query.js";
import type { researchContributionsQuerySchema } from "./dto/project-contributions.schema.js";
import { activityCategory, contributionAcknowledgement, meaningfulActivity, suggestedCreditRoles } from "./research-contribution.rules.js";
import { contributionEvidenceChanged } from "./contribution-evidence.js";
import { visibleMentorReviewAssignments } from "../reviews/mentor-review-access.js";
import { resolveOutputVersion } from "./research-output.service.js";

type Query = z.infer<typeof researchContributionsQuerySchema>;
type ResearchContext = WorkspaceContext & { readableAssignmentIds?: string[] };
export type ResearchProjectionRow = {
  sourceRecord?: ResearchContributionRecord["sourceRecord"];
  activityCount?: bigint;
  id: string; actorId: string; name: string; participantKind: "MEMBER" | "MENTOR";
  type: string; sourceType: string; sourceId: string; description: string; createdAt: Date;
  scopeKeys: string[]; versionId: string | null; version: number | null;
  linkKind: string | null;
  linkId: string | null; provenance: ResearchContributionRecord["provenance"]; status: string; roles: string[]; evidence: string;
};

/** One projection over existing immutable source records; no parallel contribution ledger. */
export function researchContributionSql(c: ResearchContext) {
  const mentorOnly = !c.role;
  return Prisma.sql`WITH scopes AS (
    SELECT 'DRAFT:'||d.id AS key,d.name AS title,'DRAFT'::text AS kind,d.id AS resource_id
    FROM draft_workspaces d WHERE d.project_id=${c.project.id}::uuid AND d.deleted_at IS NULL AND ${!mentorOnly}
    UNION ALL
    SELECT 'SUBMISSION:'||s.id,s.title,'SUBMISSION',s.id FROM submissions s WHERE s.project_id=${c.project.id}::uuid
      AND (${!mentorOnly} OR EXISTS (
        SELECT 1 FROM reviewer_assignments assigned WHERE assigned.submission_id=s.id AND assigned.id=ANY(${c.readableAssignmentIds ?? []}::uuid[])
      ) OR EXISTS (
        SELECT 1 FROM mentor_access a JOIN mentor_resource_shares share ON share.access_id=a.id
        JOIN mentor_relationships rel ON rel.id=a.relationship_id AND rel.status='ACTIVE'
        WHERE a.project_id=s.project_id AND a.mentor_user_id=${c.actorId}::uuid AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at>NOW()) AND 'SUBMISSIONS_VIEW'=ANY(a.permissions)
          AND share.project_id=s.project_id AND share.kind='SUBMISSION' AND share.resource_id=s.id AND share.revoked_at IS NULL
      )) AND (${mentorOnly} OR NOT EXISTS (
        SELECT 1 FROM submission_revisions rev JOIN manuscript_snapshots snap ON snap.id=rev.manuscript_snapshot_id
        JOIN draft_workspaces d ON d.id=snap.workspace_id AND d.project_id=s.project_id AND d.deleted_at IS NULL
        WHERE rev.submission_id=s.id
      ))
  ), raw_records AS (
    SELECT 'ACTIVITY:'||a.id AS id,a.actor_id AS actor_id,a.type,a.entity_kind::text AS source_type,a.entity_id::text AS source_id,
      ''::text AS description,a.created_at,
      ARRAY(SELECT scope.key FROM scopes scope WHERE
        (scope.kind='DRAFT' AND (a.entity_id=scope.resource_id::text AND a.entity_kind='MANUSCRIPT'
          OR EXISTS (SELECT 1 FROM manuscript_snapshots snap WHERE snap.workspace_id=scope.resource_id AND snap.project_id=a.project_id
            AND (snap.id::text=a.entity_id OR snap.id::text=a.metadata->>'snapshotId'))))
        OR EXISTS (SELECT 1 FROM project_workspace_revisions task_revision
          WHERE a.entity_kind='TASK' AND task_revision.project_id=a.project_id AND task_revision.entity_kind='TASK'
            AND task_revision.entity_id::text=a.entity_id AND task_revision.version=a.artifact_version
            AND (task_revision.snapshot->>'targetKind'='MANUSCRIPT' AND scope.kind='DRAFT' AND task_revision.snapshot->>'targetId'=scope.resource_id::text
              OR task_revision.snapshot->>'targetKind'='SUBMISSION' AND scope.kind='SUBMISSION' AND task_revision.snapshot->>'targetId'=scope.resource_id::text))) AS scope_keys,
      COALESCE(a.metadata->>'snapshotId',a.metadata->>'revisionId') AS version_id,a.artifact_version AS version,
      CASE WHEN a.entity_kind='EXTRACTION' THEN 'EVIDENCE' WHEN a.entity_kind='DECISION' THEN 'RESEARCH_DECISION' ELSE a.entity_kind END::text AS link_kind,a.entity_id::text AS link_id,
      'SYSTEM_RECORDED'::text AS provenance,'RECORDED'::text AS status,ARRAY[]::text[] AS roles,''::text AS evidence
    FROM project_activities a WHERE a.project_id=${c.project.id}::uuid AND a.actor_id IS NOT NULL AND ${!mentorOnly}
      AND a.type=ANY(${Object.values(meaningfulActivity).flat().filter(type => !["MENTOR_REVIEW_SUBMITTED", "MENTOR_FEEDBACK_RECORDED"].includes(type))}::text[])
      AND NOT (a.type='PAPER_IMPORTED' AND COALESCE(a.metadata->>'duplicate','false')='true')
      AND NOT (a.type='GAP_CREATED' AND COALESCE(a.metadata->>'origin','') IN ('AI','AI_ASSISTED') AND COALESCE(a.metadata->>'status','CANDIDATE') IN ('CANDIDATE','DRAFT','QUEUED'))
      AND NOT (a.entity_kind='TASK' AND EXISTS (
        SELECT 1 FROM project_tasks t WHERE t.id::text=a.entity_id AND t.project_id=a.project_id
          AND lower(t.target_kind)='submission' AND t.title LIKE 'Cần góp ý bản thảo%'
      ))
    UNION ALL
    SELECT 'SYNTHESIS:'||revision.id,revision.actor_id,
      CASE WHEN revision.snapshot->>'status'='ACCEPTED' THEN 'SYNTHESIS_REVIEWED' ELSE 'SYNTHESIS_WRITTEN' END,'SYNTHESIS',revision.id::text,
      COALESCE(NULLIF(revision.snapshot->>'rationale',''),revision.snapshot->>'commonFindings',''),revision.created_at,ARRAY[]::text[],NULL::text,revision.version,
      'SYNTHESIS',revision.id::text,'SYSTEM_RECORDED',revision.snapshot->>'status',ARRAY[]::text[],''
    FROM project_workspace_revisions revision WHERE revision.project_id=${c.project.id}::uuid AND revision.entity_kind='SYNTHESIS' AND ${!mentorOnly}
      AND (revision.snapshot->>'status'='ACCEPTED' OR revision.snapshot->>'status'='DRAFT' AND revision.snapshot->>'origin'='HUMAN')
      AND length(trim(COALESCE(revision.snapshot->>'commonFindings','')||COALESCE(revision.snapshot->>'contradictions','')||COALESCE(revision.snapshot->>'openQuestions','')))>=20
    UNION ALL
    SELECT 'REVIEW:'||review.id,review.reviewer_id,'MENTOR_REVIEW_SUBMITTED','HUMAN_REVIEW',review.id::text,
      COALESCE(review.overall_comment,review.key_concerns,'')::text,COALESCE(review.submitted_at,review.created_at),
      ARRAY(SELECT scope.key FROM scopes scope WHERE
        scope.kind='SUBMISSION' AND scope.resource_id=s.id OR scope.kind='DRAFT' AND scope.resource_id=snap.workspace_id),
      rev.id::text,rev.revision_number,'HUMAN_REVIEW',review.id::text,'SYSTEM_RECORDED','RECORDED',ARRAY[]::text[],''
    FROM human_reviews review JOIN submissions s ON s.id=review.submission_id
      JOIN submission_revisions rev ON rev.id=review.revision_id AND rev.submission_id=s.id
      JOIN reviewer_assignments assignment ON assignment.id=review.assignment_id
      JOIN review_requests request ON request.id=assignment.review_request_id AND request.origin='MENTOR_GUIDANCE'
      LEFT JOIN manuscript_snapshots snap ON snap.id=rev.manuscript_snapshot_id AND snap.project_id=s.project_id
    WHERE s.project_id=${c.project.id}::uuid AND review.status='SUBMITTED'
      AND (length(trim(COALESCE(review.overall_comment,'')))>=5 OR EXISTS (SELECT 1 FROM review_responses response WHERE response.review_id=review.id AND (length(trim(response.comment))>=5 OR response.assessment IS NOT NULL)))
      AND (${!mentorOnly} OR review.reviewer_id=${c.actorId}::uuid AND assignment.id=ANY(${c.readableAssignmentIds ?? []}::uuid[]) AND EXISTS (SELECT 1 FROM scopes scope WHERE scope.key='SUBMISSION:'||s.id))
    UNION ALL
    SELECT 'FEEDBACK:'||f.id,f.author_id,'MENTOR_FEEDBACK_RECORDED','MENTOR_FEEDBACK',f.id::text,
      f.body,f.created_at,ARRAY(SELECT scope.key FROM scopes scope JOIN mentor_resource_shares share ON share.id=f.share_id
        WHERE share.project_id=f.project_id AND (share.kind='MANUSCRIPT' AND scope.kind='DRAFT' OR share.kind='SUBMISSION' AND scope.kind='SUBMISSION') AND share.resource_id=scope.resource_id),
      NULL::text,f.version,NULL::text,NULL::text,'SYSTEM_RECORDED',f.status,f.credit_roles,''
    FROM mentor_feedback f WHERE f.project_id=${c.project.id}::uuid AND f.kind IN ('COMMENT','SUGGESTION','REVIEW','MESSAGE') AND length(trim(f.body))>=20
      AND NOT (${mentorChatMessage} AND cardinality(f.credit_roles)=0 AND f.status='PENDING' AND f.handled_by_id IS NULL AND COALESCE(trim(f.resulting_revision_ref),'')='')
      AND EXISTS (SELECT 1 FROM mentor_access access WHERE access.id=f.access_id AND access.mentor_user_id=f.author_id)
      AND (${!mentorOnly} OR f.author_id=${c.actorId}::uuid)
    UNION ALL
    SELECT 'DECLARED:'||p.id||':'||participant.user_id,participant.user_id,'CONTRIBUTION_DECLARED','CONTRIBUTION',p.id::text,
      p.description,p.work_date,ARRAY(SELECT scope.key FROM scopes scope WHERE EXISTS (
        SELECT 1 FROM jsonb_array_elements(p.evidence_refs) ref WHERE ref->>'id'=scope.resource_id::text AND
          (ref->>'kind'='MANUSCRIPT' AND scope.kind='DRAFT' OR ref->>'kind'='SUBMISSION' AND scope.kind='SUBMISSION')
        OR EXISTS (SELECT 1 FROM manuscript_snapshots snap WHERE ref->>'kind'='MANUSCRIPT_SNAPSHOT' AND snap.id::text=ref->>'id'
          AND snap.workspace_id=scope.resource_id AND snap.project_id=p.project_id AND scope.kind='DRAFT')
        OR EXISTS (SELECT 1 FROM submission_revisions revision JOIN submissions submission ON submission.id=revision.submission_id AND submission.project_id=p.project_id
          LEFT JOIN manuscript_snapshots snap ON snap.id=revision.manuscript_snapshot_id AND snap.project_id=p.project_id
          WHERE (ref->>'kind'='SUBMISSION_REVISION' AND ref->>'id'=revision.id::text
            OR ref->>'kind'='SUBMISSION' AND ref->>'id'=submission.id::text
            OR ref->>'kind'='HUMAN_REVIEW' AND EXISTS (SELECT 1 FROM human_reviews review WHERE review.revision_id=revision.id AND review.id::text=ref->>'id'))
            AND (scope.kind='DRAFT' AND scope.resource_id=snap.workspace_id OR scope.kind='SUBMISSION' AND scope.resource_id=submission.id))
        OR EXISTS (SELECT 1 FROM project_activities activity
          WHERE ref->>'kind'='PROJECT_ACTIVITY' AND activity.id::text=ref->>'id' AND activity.project_id=p.project_id AND (
            scope.kind='DRAFT' AND (activity.entity_kind='MANUSCRIPT' AND activity.entity_id=scope.resource_id::text
              OR EXISTS (SELECT 1 FROM manuscript_snapshots snap WHERE snap.project_id=p.project_id AND snap.workspace_id=scope.resource_id AND (snap.id::text=activity.entity_id OR snap.id::text=activity.metadata->>'snapshotId')))
            OR EXISTS (SELECT 1 FROM project_workspace_revisions revision WHERE revision.project_id=p.project_id AND revision.entity_kind='TASK' AND revision.entity_id::text=activity.entity_id AND revision.version=activity.artifact_version AND activity.entity_kind='TASK'
              AND (scope.kind='DRAFT' AND revision.snapshot->>'targetKind'='MANUSCRIPT' AND revision.snapshot->>'targetId'=scope.resource_id::text
                OR scope.kind='SUBMISSION' AND revision.snapshot->>'targetKind'='SUBMISSION' AND revision.snapshot->>'targetId'=scope.resource_id::text))))
        OR EXISTS (SELECT 1 FROM mentor_feedback feedback JOIN mentor_resource_shares share ON share.id=feedback.share_id AND share.project_id=p.project_id
          WHERE ref->>'kind'='MENTOR_FEEDBACK' AND feedback.id::text=ref->>'id' AND feedback.project_id=p.project_id AND share.resource_id=scope.resource_id
            AND (scope.kind='DRAFT' AND share.kind='MANUSCRIPT' OR scope.kind='SUBMISSION' AND share.kind='SUBMISSION'))
      )),NULL::text,p.version,'CONTRIBUTION',p.id::text,
      CASE WHEN p.source='LEGACY' THEN 'IMPORTED' ELSE 'USER_DECLARED' END,p.status,participant.roles,COALESCE(p.evidence,'')
    FROM project_contribution_proposals p JOIN contribution_participants participant ON participant.proposal_id=p.id
    WHERE p.project_id=${c.project.id}::uuid AND (p.status<>'DRAFT' OR p.proposed_by_id=${c.actorId}::uuid OR EXISTS (SELECT 1 FROM project_contribution_history h WHERE h.proposal_id=p.id AND h.action='SUBMITTED'))
      AND (${!mentorOnly} OR participant.user_id=${c.actorId}::uuid AND p.proposed_by_id=${c.actorId}::uuid)
  ), records AS (
    SELECT r.*,u.full_name AS name,CASE WHEN EXISTS(SELECT 1 FROM mentor_relationships relation WHERE relation.project_id=${c.project.id}::uuid
      AND relation.mentor_user_id=r.actor_id AND r.created_at>=relation.started_at AND (relation.ended_at IS NULL OR r.created_at<=relation.ended_at)) THEN 'MENTOR' ELSE 'MEMBER' END AS participant_kind
    FROM raw_records r JOIN users u ON u.id=r.actor_id
  )`;
}

export function presentResearchRecord(row: ResearchProjectionRow, projectId: string): ResearchContributionRecord {
  const allowed = ["TASK", "PAPER", "GAP", "EVIDENCE", "MANUSCRIPT", "MANUSCRIPT_SNAPSHOT", "PLAN_REVISION", "SUBMISSION", "SUBMISSION_REVISION", "HUMAN_REVIEW", "SYNTHESIS", "RESEARCH_DECISION"];
  const link = row.linkKind && row.linkId && /^[0-9a-f-]{36}$/i.test(row.linkId) && allowed.includes(row.linkKind)
    ? { kind: row.linkKind, id: row.linkId } as ResearchContributionRecord["link"] : null;
  const sourceRecord = row.type === "CONTRIBUTION_DECLARED" ? row.sourceRecord : row.id.startsWith("ACTIVITY:") ? { kind: "PROJECT_ACTIVITY" as const, id: row.id.slice(9) } : ["HUMAN_REVIEW", "SYNTHESIS", "MENTOR_FEEDBACK"].includes(row.sourceType) ? { kind: row.sourceType as "HUMAN_REVIEW" | "SYNTHESIS" | "MENTOR_FEEDBACK", id: row.sourceId } : undefined;
  return { sourceRecord, activityCount: row.activityCount ? Number(row.activityCount) : 1, id: row.id, projectId, actor: { id: row.actorId, name: row.name }, participantKind: row.participantKind,
    type: row.type, category: activityCategory(row.type), description: row.description, createdAt: row.createdAt.toISOString(),
    provenance: row.provenance, sourceType: row.sourceType ?? "PROJECT_ACTIVITY", sourceId: row.sourceId ?? row.id,
    manuscriptKeys: row.scopeKeys, manuscriptVersionId: row.versionId, artifactVersion: row.version, link,
    suggestedRoles: row.type === "CONTRIBUTION_DECLARED" ? [] : suggestedCreditRoles(row.type), declaredRoles: row.roles.filter(role => (creditRoles as readonly string[]).includes(role)) as CreditRole[], status: row.status, evidence: row.evidence };
}
export const researchRecordSelect = Prisma.sql`id,actor_id AS "actorId",name,participant_kind AS "participantKind",type,source_type AS "sourceType",source_id AS "sourceId",description,created_at AS "createdAt",scope_keys AS "scopeKeys",version_id AS "versionId",version,link_kind AS "linkKind",link_id AS "linkId",provenance,status,roles,evidence,(SELECT h.snapshot->'creationInput'->'sourceRecord' FROM project_contribution_history h WHERE source_type='CONTRIBUTION' AND h.proposal_id::text=source_id AND h.action='CREATED' LIMIT 1) AS "sourceRecord"`;

/**
 * The contribution projection UNIONs 5 sources with correlated scope subplans,
 * causing PostgreSQL's planner to estimate >1M cost and trigger LLVM JIT
 * compilation of ~350 functions (~3–6s CPU per request) for a ~30ms query.
 * Disabling JIT locally for the projection query cuts latency by ~50x while
 * resetting automatically when the transaction ends.
 */
async function withProjectionNoJit<T>(
  c: ResearchContext,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (c.inTransaction) {
    await c.tx.$executeRaw`SET LOCAL jit = off`;
    return run(c.tx);
  }
  return getPrisma().$transaction(
    async tx => {
      await tx.$executeRaw`SET LOCAL jit = off`;
      return run(tx);
    },
    { maxWait: 5000, timeout: 15000 },
  );
}

export async function researchContributionArtifact(projectId: string, actorId: string, kind: string, id: string) {
  return withResearchContributions(projectId, actorId, async c => {
    if (kind === "RESEARCH_OUTPUT_VERSION") {
      const { item, version } = await resolveOutputVersion(c, id);
      return { href: `/projects/${encodeURIComponent(projectId)}?tab=outcomes&output=${item.id}&outputVersion=${id}`, title: `${item.title} · ${version.versionLabel}` };
    }
    const base = researchContributionSql(c);
    return withProjectionNoJit(c, async tx => {
      if (kind === "PROJECT_ACTIVITY" || kind === "MENTOR_FEEDBACK") {
        const rows = await tx.$queryRaw<ResearchProjectionRow[]>`${base} SELECT ${researchRecordSelect} FROM records WHERE id=${kind === "PROJECT_ACTIVITY" ? `ACTIVITY:${id}` : `FEEDBACK:${id}`} LIMIT 1`;
        const row = rows[0];
        if (!row) throw AppError.notFound("Research evidence unavailable");
        return { title: row.type, content: [row.description, row.version ? `Version ${row.version}` : "", row.createdAt.toISOString()].filter(Boolean).join("\n") };
      }
      if (kind === "SYNTHESIS" || kind === "RESEARCH_DECISION") {
        if (!c.role || !(await tx.$queryRaw<{id:string}[]>`${base} SELECT id FROM records WHERE link_kind=${kind} AND link_id=${id}`).length) throw AppError.notFound("Research evidence unavailable");
        if (kind === "SYNTHESIS") return { href: `/projects/${c.project.id}?tab=gaps&research=synthesis` };
        const decision=await tx.projectDecision.findFirstOrThrow({where:{id,projectId:c.project.id}});
        const revisions=await tx.projectWorkspaceRevision.findMany({where:{projectId:c.project.id,entityKind:"DECISION",entityId:id},orderBy:{version:"asc"},select:{version:true,snapshot:true}});
        return {title:decision.decision,content:revisions.map(revision=>{
          const value=revision.snapshot as {decision?:string;context?:string;alternatives?:string;rationale?:string};
          return [`v${revision.version}`,value.decision,value.context,value.alternatives,value.rationale].filter(Boolean).join("\n");
        }).join("\n\n") || [decision.context,decision.alternatives,decision.rationale].filter(Boolean).join("\n")};
      }
      if (kind === "HUMAN_REVIEW") {
        if (!(await tx.$queryRaw<{ id: string }[]>`${base} SELECT id FROM records WHERE source_type='HUMAN_REVIEW' AND source_id=${id}`).length) throw AppError.notFound("Review evidence unavailable");
        const review = await tx.humanReview.findUniqueOrThrow({ where: { id } });
        const assignment = await tx.reviewerAssignment.findUniqueOrThrow({ where: { id: review.assignmentId } });
        return { href: c.role && assignment.reviewRequestId ? `/review-requests/${assignment.reviewRequestId}` : `/reviews/${assignment.id}` };
      }
      let submissionId = id;
      if (kind === "SUBMISSION_REVISION") {
        const rev = await tx.submissionRevision.findUnique({ where: { id } });
        if (!rev) throw AppError.notFound("Revision evidence unavailable");
        submissionId = rev.submissionId;
      }
      if (!(await tx.$queryRaw<{ id: string }[]>`${base} SELECT key AS id FROM scopes WHERE key=${`SUBMISSION:${submissionId}`}`).length) {
        if (!c.role || !await tx.submission.count({ where: { id: submissionId, projectId: c.project.id } })) throw AppError.notFound("Submission evidence unavailable");
      }
      return { href: `/submissions/${submissionId}` };
    });
  });
}

export async function withResearchContributions<T>(projectId: string, actorId: string, run: (c: ResearchContext) => Promise<T>, write = false) {
  return withWorkspace(projectId, actorId, { write, allowCompleted: true, mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
    if (!c.role) {
      const policies = await c.tx.mentorAccess.findMany({ where: { projectId: c.project.id, mentorUserId: c.actorId, permissions: { has: "CONTRIBUTIONS_VIEW" } } });
      if (!(await Promise.all(policies.map(policy => effectiveMentorAccess(c.tx, policy)))).some(Boolean)) throw AppError.notFound("Contribution access is unavailable");
    }
    let readableAssignmentIds: string[] = [];
    if (!c.role) {
      const submissions = await c.tx.submission.findMany({ where: { projectId: c.project.id }, select: { id: true } });
      const assignments = await c.tx.reviewerAssignment.findMany({ where: { reviewerId: c.actorId, submissionId: { in: submissions.map(s=>s.id) }, status: { in: ["accepted","completed"] } } });
      readableAssignmentIds = (await visibleMentorReviewAssignments(c.tx,assignments)).map(a=>a.id);
    }
    return run({ ...c,readableAssignmentIds });
  });
}

async function visibleContributorOrcids(
  tx: Prisma.TransactionClient,
  userIds: string[],
  viewerId: string,
): Promise<Map<string, ContributorOrcidReference>> {
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) return new Map();
  const links = await tx.academicIdentityLink.findMany({
    where: {
      userId: { in: uniqueIds },
      provider: "ORCID",
      verificationStatus: "PROVIDER_CONNECTED",
    },
    select: { userId: true, identifier: true, profileUrl: true, visibility: true },
  });
  const map = new Map<string, ContributorOrcidReference>();
  for (const link of links) {
    if (!link.identifier) continue;
    const canSee =
      link.userId === viewerId ||
      link.visibility === "PUBLIC" ||
      link.visibility === "REGISTERED_USERS";
    if (!canSee) continue;
    const isSandbox = Boolean(link.profileUrl?.startsWith("https://sandbox.orcid.org/"));
    map.set(link.userId, {
      identifier: link.identifier,
      profileUrl:
        link.profileUrl ??
        `${isSandbox ? "https://sandbox.orcid.org" : "https://orcid.org"}/${link.identifier}`,
      authenticated: true,
      environment: isSandbox ? "SANDBOX" : "PRODUCTION",
    });
  }
  return map;
}

export async function researchContributionPeople(projectId: string, actorId: string): Promise<ContributionFilterPerson[]> {
  return withResearchContributions(projectId, actorId, async c => {
    if (!c.role) {
      const viewer = await c.tx.user.findUniqueOrThrow({ where: { id: c.actorId }, select: { id: true, fullName: true } });
      return [{ id: viewer.id, name: viewer.fullName, formerMember: false }];
    }
    return c.tx.$queryRaw<ContributionFilterPerson[]>`
      WITH roster AS (
        SELECT ${c.project.ownerId}::uuid AS user_id, false AS former_member
        UNION ALL
        SELECT user_id, status <> 'ACTIVE'
        FROM project_members
        WHERE project_id = ${c.project.id}::uuid AND status IN ('ACTIVE', 'LEFT', 'REMOVED')
        UNION ALL
        SELECT period.user_id, period.left_at IS NOT NULL
        FROM project_membership_periods period
        WHERE period.project_id = ${c.project.id}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM project_members m
            WHERE m.project_id = period.project_id AND m.user_id = period.user_id
              AND m.status IN ('ACTIVE', 'LEFT', 'REMOVED')
          )
        UNION ALL
        SELECT mentor_user_id, false
        FROM mentor_relationships
        WHERE project_id = ${c.project.id}::uuid
      )
      SELECT u.id, u.full_name AS name, bool_and(roster.former_member) AS "formerMember"
      FROM roster JOIN users u ON u.id = roster.user_id
      GROUP BY u.id, u.full_name
      ORDER BY lower(u.full_name), u.id
    `;
  });
}

export async function researchContributions(projectId: string, actorId: string, query: Query): Promise<ResearchContributionResult> {
  return withResearchContributions(projectId, actorId, async c => {
    const workView = query.view === "WORK";
    const includeProfiles = !workView || query.includeProfiles !== "false";
    const projection = researchContributionSql(c);
    const base = workView ? Prisma.sql`${projection}, work_items AS (
      SELECT records.*,
        CASE WHEN records.source_type='CONTRIBUTION'
          THEN GREATEST(records.created_at, COALESCE(p.updated_at, p.created_at, records.created_at))
          ELSE records.created_at END AS sort_at,
        COALESCE(
          p.title,
          task_revision.snapshot->>'title',
          task.title,
          paper.title,
          NULLIF(trim(evidence_item.claim), ''),
          evidence_paper.title,
          CASE
            WHEN manuscript_snap.id IS NOT NULL THEN COALESCE(NULLIF(trim(snap_workspace.name), '') || ' · ', '') || manuscript_snap.label
            ELSE NULL
          END,
          manuscript_ws.name,
          gap_item.title,
          submission_item.title,
          review_submission.title
        ) AS work_title,
        COALESCE(NULLIF(records.description,''), task_revision.snapshot->>'description', task.description, '') AS work_description,
        p.proposed_by_id AS declared_by,
        COALESCE(p.category, CASE
          WHEN records.type=ANY(${meaningfulActivity.PLAN}::text[]) THEN 'CONCEPTUALIZATION_METHODOLOGY'
          WHEN records.type=ANY(${[...meaningfulActivity.LITERATURE, ...meaningfulActivity.SCREENING, ...meaningfulActivity.EVIDENCE]}::text[]) THEN 'LITERATURE_DATA'
          WHEN records.type=ANY(${meaningfulActivity.MANUSCRIPT}::text[]) THEN 'WRITING_REVISION'
          ELSE 'EXECUTION_VALIDATION' END) AS work_category
      FROM records
      LEFT JOIN project_contribution_proposals p ON records.source_type='CONTRIBUTION' AND p.id::text=records.source_id AND p.project_id=${c.project.id}::uuid
      LEFT JOIN project_tasks task ON records.link_kind='TASK' AND task.id::text=records.link_id AND task.project_id=${c.project.id}::uuid
      LEFT JOIN project_workspace_revisions task_revision ON task_revision.project_id=task.project_id
        AND task_revision.entity_kind='TASK' AND task_revision.entity_id::text=records.link_id AND task_revision.version=records.version
      LEFT JOIN papers paper ON paper.id=CASE WHEN records.link_kind='PAPER' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN project_evidence_items evidence_item ON evidence_item.project_id=${c.project.id}::uuid
        AND evidence_item.id=CASE WHEN records.link_kind='EVIDENCE' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN papers evidence_paper ON evidence_paper.id=evidence_item.paper_id
      LEFT JOIN draft_workspaces manuscript_ws ON manuscript_ws.project_id=${c.project.id}::uuid
        AND manuscript_ws.id=CASE WHEN records.link_kind='MANUSCRIPT' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN manuscript_snapshots manuscript_snap ON manuscript_snap.project_id=${c.project.id}::uuid
        AND manuscript_snap.id=CASE WHEN records.link_kind='MANUSCRIPT_SNAPSHOT' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN draft_workspaces snap_workspace ON snap_workspace.id=manuscript_snap.workspace_id AND snap_workspace.project_id=${c.project.id}::uuid
      LEFT JOIN research_gaps gap_item ON gap_item.project_id=${c.project.id}::uuid
        AND gap_item.id=CASE WHEN records.link_kind='GAP' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN submissions submission_item ON submission_item.project_id=${c.project.id}::uuid
        AND submission_item.id=CASE WHEN records.link_kind='SUBMISSION' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN human_reviews review_item ON review_item.id=CASE WHEN records.link_kind='HUMAN_REVIEW' AND records.link_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN records.link_id::uuid END
      LEFT JOIN submissions review_submission ON review_submission.id=review_item.submission_id AND review_submission.project_id=${c.project.id}::uuid
      WHERE records.source_type<>'CONTRIBUTION' OR records.status<>'DRAFT' OR p.proposed_by_id=${c.actorId}::uuid
    )` : projection;
    const scopes = includeProfiles || query.scopeKey
      ? await withProjectionNoJit(c, tx => tx.$queryRaw<ResearchContributionResult["manuscripts"]>`${projection} SELECT key,title,kind FROM scopes ORDER BY lower(title),key`)
      : [];
    if (query.scopeKey && !scopes.some(scope => scope.key === query.scopeKey)) throw AppError.notFound("Manuscript contribution scope unavailable");
    const conditions = [Prisma.sql`true`];
    if (workView || query.grouped === "true") conditions.push(Prisma.sql`type <> 'TASK_CREATED'`);
    if (workView) {
      if (query.q) conditions.push(Prisma.sql`strpos(lower(concat_ws(' ',work_title,work_description,name)),lower(${query.q}))>0`);
      if (query.mine === "true") conditions.push(Prisma.sql`(actor_id=${c.actorId}::uuid OR declared_by=${c.actorId}::uuid)`);
      if (query.origin) conditions.push(query.origin === "DECLARED" ? Prisma.sql`source_type='CONTRIBUTION'` : Prisma.sql`source_type<>'CONTRIBUTION'`);
      if (query.state) conditions.push(query.state === "RECORDED" ? Prisma.sql`source_type<>'CONTRIBUTION'` : Prisma.sql`source_type='CONTRIBUTION' AND status=${query.state}`);
      if (query.workCategory) conditions.push(Prisma.sql`work_category=${query.workCategory}`);
      if (query.role) conditions.push(Prisma.sql`source_type='CONTRIBUTION' AND ${query.role}=ANY(roles)`);
    }
    if (query.memberId) conditions.push(Prisma.sql`actor_id=${query.memberId}::uuid`);
    if (query.participantKind) conditions.push(Prisma.sql`participant_kind=${query.participantKind}`);
    if (query.scopeKey) conditions.push(Prisma.sql`${query.scopeKey}=ANY(scope_keys)`);
    if (query.category) conditions.push(Prisma.sql`type=ANY(${meaningfulActivity[query.category]}::text[])`);
    if (query.artifactKind && query.artifactId) conditions.push(Prisma.sql`((link_kind=${query.artifactKind} AND link_id=${query.artifactId}) OR (source_type='CONTRIBUTION' AND EXISTS(SELECT 1 FROM project_contribution_proposals p WHERE p.project_id=${c.project.id}::uuid AND p.id::text=source_id AND p.evidence_refs @> ${JSON.stringify([{kind:query.artifactKind,id:query.artifactId}])}::jsonb)))`);
    const where = Prisma.join(conditions, " AND ");
    const scopeWhere = query.scopeKey ? Prisma.sql`${query.scopeKey}=ANY(scope_keys)` : Prisma.sql`true`;
    // Group source revisions before pagination. Activities remain independently
    // inspectable through /activity; this projection never multiplies credit.
    const grouped = workView || query.grouped === "true";
    const recordSource = workView ? Prisma.sql`work_items` : Prisma.sql`records`;
    const groupActor = workView ? Prisma.sql`CASE WHEN source_type='CONTRIBUTION' THEN NULL ELSE actor_id END` : Prisma.sql`actor_id`;
    const identity = (from: Prisma.Sql) => Prisma.sql`jsonb_build_object(
      'kind', CASE WHEN ${from}.id LIKE 'ACTIVITY:%' THEN 'PROJECT_ACTIVITY' ELSE ${from}.source_type END,
      'id', CASE WHEN ${from}.id LIKE 'ACTIVITY:%' THEN substring(${from}.id from 10) ELSE ${from}.source_id END)`;
    const orderColumn = workView ? Prisma.sql`sort_at` : Prisma.sql`created_at`;
    const baseRows = grouped ? Prisma.sql`${base}, scoped_records AS (
      SELECT *, CASE WHEN source_type='SYNTHESIS' THEN COALESCE((SELECT r.entity_id::text FROM project_workspace_revisions r WHERE r.id::text=source_id AND r.project_id=${c.project.id}::uuid),source_id)
        WHEN source_type='MANUSCRIPT_SNAPSHOT' THEN COALESCE((SELECT s.workspace_id::text FROM manuscript_snapshots s WHERE s.id::text=source_id AND s.project_id=${c.project.id}::uuid),source_id)
        ELSE source_id END AS artifact_group FROM ${recordSource} WHERE ${where}
        AND (${workView && (query.origin === "SYSTEM" || query.state === "RECORDED")} OR source_type='CONTRIBUTION' OR NOT EXISTS (
          SELECT 1 FROM ${recordSource} declaration JOIN project_contribution_history h ON h.proposal_id::text=declaration.source_id AND h.action='CREATED'
          WHERE declaration.source_type='CONTRIBUTION' AND declaration.actor_id=${recordSource}.actor_id
            AND h.snapshot->'creationInput'->'sourceRecord'=${identity(recordSource)}
        ))
    ), product_records AS (
      SELECT DISTINCT ON(${groupActor},source_type,artifact_group) *, count(*) OVER(PARTITION BY ${groupActor},source_type,artifact_group) AS "activityCount"
      FROM scoped_records ORDER BY ${groupActor},source_type,artifact_group,${orderColumn} DESC,id DESC
    )` : base;
    const source = grouped ? Prisma.sql`product_records` : Prisma.sql`records`;
    const rowWhere = grouped ? Prisma.sql`true` : where;
    const workColumns = workView ? Prisma.sql`, sort_at AS "sortAt", work_title AS title, work_description AS "workDescription", work_category AS "workCategory", (
      SELECT d.source_id FROM work_items d JOIN project_contribution_history h ON h.proposal_id::text=d.source_id AND h.action='CREATED'
      WHERE product_records.source_type<>'CONTRIBUTION' AND d.source_type='CONTRIBUTION' AND d.actor_id=product_records.actor_id
        AND h.snapshot->'creationInput'->'sourceRecord'=${identity(Prisma.sql`product_records`)}
      ORDER BY (d.declared_by=${c.actorId}::uuid) DESC, d.created_at DESC, d.id DESC LIMIT 1
    ) AS "linkedDeclarationId"` : Prisma.empty;
    type WorkProjectionRow = ResearchProjectionRow & {
      sortAt?: Date; title?: string; workDescription?: string; workCategory?: ContributionCategoryKey; linkedDeclarationId?: string;
    };
    const selectPage = Prisma.sql`
      SELECT ${researchRecordSelect}${grouped ? Prisma.sql`, "activityCount"` : Prisma.empty} ${workColumns}
      FROM ${source} WHERE ${rowWhere}
      ORDER BY ${orderColumn} DESC, id LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}
    `;
    type ProfileRow = { id: string; name: string; participantKind: "MENTOR" | "MEMBER"; recordCount: bigint; types: string[] };
    const [pageRows, profiles] = await withProjectionNoJit(c, async tx => {
      const page = await tx.$queryRaw<(({ id: null } | WorkProjectionRow) & { total: bigint })[]>`${baseRows}
        SELECT page.*, totals.total
        FROM (SELECT count(*) AS total FROM ${source} WHERE ${rowWhere}) totals
        LEFT JOIN LATERAL (${selectPage}) page ON true
        ORDER BY ${workView ? Prisma.sql`page."sortAt"` : Prisma.sql`page."createdAt"`} DESC, page.id
      `;
      const profs = includeProfiles
        ? await tx.$queryRaw<ProfileRow[]>`${grouped ? baseRows : base} SELECT actor_id AS id,name,participant_kind AS "participantKind",count(*) AS "recordCount",array_agg(DISTINCT type) AS types FROM ${source} WHERE ${grouped ? Prisma.sql`true` : scopeWhere} GROUP BY actor_id,name,participant_kind ORDER BY lower(name),actor_id`
        : [];
      return [page, profs] as const;
    });
    const rows = pageRows.filter(row => row.id !== null);
    const total = Number(pageRows[0]?.total ?? 0);
    if (includeProfiles && !query.scopeKey) {
      const roster = await c.tx.$queryRaw<{ id: string; name: string; participantKind: "MEMBER" | "MENTOR" }[]>`
        SELECT u.id,u.full_name AS name,'MEMBER'::text AS "participantKind" FROM users u WHERE ${Boolean(c.role)} AND
          (u.id=${c.project.ownerId}::uuid OR EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=${c.project.id}::uuid AND m.user_id=u.id AND m.status='ACTIVE'))
        UNION SELECT u.id,u.full_name,'MENTOR' FROM users u JOIN mentor_relationships r ON r.mentor_user_id=u.id
          WHERE r.project_id=${c.project.id}::uuid AND r.status='ACTIVE' AND (${Boolean(c.role)} OR u.id=${c.actorId}::uuid)`;
      for (const person of roster) if (!profiles.some(profile => profile.id===person.id && profile.participantKind===person.participantKind)) profiles.push({ ...person,recordCount:0n,types:[] });
      profiles.sort((a,b)=>a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    }
    const workIds = workView ? rows.filter(row => row.sourceType === "CONTRIBUTION").map(row => row.sourceId) : [];
    const [participants, reviews, orcids] = await Promise.all([
      workIds.length ? c.tx.$queryRaw<{ sourceId: string; id: string; name: string }[]>`
        SELECT p.id AS "sourceId", u.id, u.full_name AS name
        FROM project_contribution_proposals p
        JOIN contribution_participants cp ON cp.proposal_id = p.id
        JOIN users u ON u.id = cp.user_id
        WHERE p.project_id = ${c.project.id}::uuid AND p.id = ANY(${workIds}::uuid[])
          AND (${Boolean(c.role)} OR (p.proposed_by_id = ${c.actorId}::uuid AND cp.user_id = ${c.actorId}::uuid))
        ORDER BY lower(u.full_name), u.id
      ` : [],
      workIds.length ? c.tx.$queryRaw<{ sourceId: string; independent: boolean; participant: boolean }[]>`
        SELECT p.id::text AS "sourceId",
          bool_or(r.decision='ACCEPT' AND r.user_id<>p.proposed_by_id AND NOT EXISTS (SELECT 1 FROM contribution_participants cp WHERE cp.proposal_id=p.id AND cp.user_id=r.user_id)) AS independent,
          bool_or(r.decision='ACKNOWLEDGE' AND r.user_id<>p.proposed_by_id AND EXISTS (SELECT 1 FROM contribution_participants cp WHERE cp.proposal_id=p.id AND cp.user_id=r.user_id)) AS participant
        FROM project_contribution_proposals p JOIN contribution_reviews r ON r.proposal_id=p.id AND r.version=p.version
        WHERE p.project_id=${c.project.id}::uuid AND p.id=ANY(${workIds}::uuid[]) GROUP BY p.id` : [],
      workView ? new Map<string, ContributorOrcidReference>() : visibleContributorOrcids(c.tx, profiles.map(p => p.id), c.actorId),
    ]);
    const reviewByWork = new Map(reviews.map(review => [review.sourceId, review]));
    const items = rows.map(row => {
      const record = presentResearchRecord(row, c.project.id);
      if (!workView) return record;
      const review = reviewByWork.get(row.sourceId);
      return {
        ...record,
        title: row.title || undefined,
        description: row.workDescription ?? record.description,
        workCategory: row.workCategory,
        linkedDeclarationId: row.linkedDeclarationId || undefined,
        ...(row.sourceType === "CONTRIBUTION" ? {
          activityCount: 1,
          participants: participants.filter(person => person.sourceId === row.sourceId).map(({ id, name }) => ({ id, name })),
          independentlyAcknowledged: row.status === "ACCEPTED" && Boolean(review?.independent),
          participantAcknowledged: Boolean(review?.participant),
        } : {}),
      };
    });
    return { items, page: query.page, pageSize: query.pageSize, total, hasNext: query.page * query.pageSize < total,
      profiles: profiles.map(profile => ({ id: profile.id, name: profile.name, participantKind: profile.participantKind, recordCount: Number(profile.recordCount), suggestedRoles: [...new Set(profile.types.flatMap(suggestedCreditRoles))], ...(orcids.has(profile.id) ? { orcid: orcids.get(profile.id) } : {}) })),
      manuscripts: scopes, currentActorId: c.actorId, mentorScoped: !c.role };
  });
}

/** Export only agreed, explicitly manuscript-linked CRediT declarations. Never an author list. */
export async function manuscriptContributionStatement(projectId: string, actorId: string, scopeKey: string): Promise<ContributionStatement> {
  return withResearchContributions(projectId, actorId, async c => {
    if (!c.role) throw AppError.notFound("Only the research team can export the shared statement");
    const base = researchContributionSql(c);
    const rows = await withProjectionNoJit(c, async tx => {
      if (!(await tx.$queryRaw<{ key: string }[]>`${base} SELECT key FROM scopes WHERE key=${scopeKey}`).length) throw AppError.notFound("Manuscript scope unavailable");
      return tx.$queryRaw<ResearchProjectionRow[]>`${base} SELECT ${researchRecordSelect} FROM records WHERE source_type='CONTRIBUTION' AND ${scopeKey}=ANY(scope_keys)`;
    });
    const ids = [...new Set(rows.map(row => row.sourceId))];
    const [proposals, participants, reviews, history] = await Promise.all([
      c.tx.projectContributionProposal.findMany({ where: { projectId: c.project.id, id: { in: ids } } }),
      c.tx.contributionParticipant.findMany({ where: { proposalId: { in: ids } } }),
      c.tx.contributionReview.findMany({ where: { proposalId: { in: ids } } }),
      c.tx.projectContributionHistory.findMany({ where: { proposalId: { in: ids } } }),
    ]);
    const assurances: NonNullable<ContributionStatement["assurances"]> = [];
    const pendingIds = new Set<string>();
    const pendingReasons: string[] = [];
    // A private correction cannot disappear from another team member's final export.
    const [scopeKind, scopeId] = scopeKey.split(":");
    const disputes = await c.tx.researchIntegrityCase.findMany({ where: {
      projectId: c.project.id, kind: { in: ["CONTRIBUTION_DISPUTE", "ATTRIBUTION_DISPUTE"] }, status: { notIn: ["RESOLVED", "CLOSED"] },
      OR: [{ targetKind: "WORK_CONTRIBUTION", targetId: { in: ids } }, ...(scopeKind === "DRAFT" ? [{ targetKind: "MANUSCRIPT", targetId: scopeId }] : []), { targetKind: "PROJECT" }],
    }, select: { id: true } });
    for (const dispute of disputes) pendingIds.add(`CASE:${dispute.id}`);
    if (disputes.length) pendingReasons.push("UNRESOLVED_ATTRIBUTION_DISPUTE");
    const correcting = await c.tx.$queryRaw<{ id: string }[]>`SELECT DISTINCT p.id FROM project_contribution_proposals p JOIN project_contribution_history h ON h.proposal_id=p.id
      WHERE p.project_id=${c.project.id}::uuid AND p.status IN ('DRAFT','NEEDS_CHANGES','DISPUTED') AND h.action='SUBMITTED'
        AND h.snapshot->'evidenceRefs' @> ${JSON.stringify([{ kind: scopeKind === "DRAFT" ? "MANUSCRIPT" : "SUBMISSION", id: scopeId }])}::jsonb`;
    for (const row of correcting) pendingIds.add(row.id);
    if (correcting.length) pendingReasons.push("CORRECTION_REQUIRED");
    for (const proposal of proposals) {
      if (proposal.status === "REJECTED") continue;
      const ownHistory = history.filter(entry => entry.proposalId === proposal.id);
      const acknowledgement = contributionAcknowledgement(proposal.proposedById, proposal.version, participants.filter(person => person.proposalId === proposal.id), reviews.filter(review => review.proposalId === proposal.id), ownHistory);
      const submitted = ownHistory.some(entry => entry.version === proposal.version && entry.action === "SUBMITTED");
      const consentBeyondCreator = proposal.status === "SELF_RECORDED" || acknowledgement.independent || participants.some(person => person.proposalId === proposal.id && person.userId !== proposal.proposedById && reviews.some(review => review.proposalId === proposal.id && review.version === proposal.version && review.userId === person.userId && review.decision === "ACKNOWLEDGE"));
      const stale = submitted && await contributionEvidenceChanged(c.tx, c.project.id, proposal.id, proposal.version, proposal.evidenceRefs as unknown as import("@trend/shared-types").ContributionArtifactLink[]);
      if (!["SUBMITTED", "SELF_RECORDED", "ACCEPTED"].includes(proposal.status) || !submitted || !acknowledgement.acknowledged || !consentBeyondCreator || stale) {
        pendingIds.add(proposal.id);
        pendingReasons.push(stale ? "EVIDENCE_CHANGED" : ["DISPUTED", "NEEDS_CHANGES"].includes(proposal.status) ? proposal.status : proposal.status === "DRAFT" ? "DRAFT" : "ACKNOWLEDGEMENT_REQUIRED");
      } else {
        const named = participants.filter(person => person.proposalId === proposal.id);
        assurances.push({ id: proposal.id, version: proposal.version, level: acknowledgement.independent ? "INDEPENDENT_PEER" : named.length === 1 && named[0]?.userId === proposal.proposedById ? "SELF_RECORDED" : "PARTICIPANT_ACKNOWLEDGED" });
      }
    }
    const grouped = new Map<string, ContributionStatement["contributors"][number]>();
    for (const row of rows.filter(row => assurances.some(assurance => assurance.id === row.sourceId))) {
      const person = grouped.get(row.actorId) ?? { userId: row.actorId, name: row.name, roles: [] };
      person.roles = [...new Set([...person.roles, ...row.roles.filter(role => (creditRoles as readonly string[]).includes(role)) as CreditRole[]])];
      grouped.set(row.actorId, person);
    }
    const contributorList = [...grouped.values()].sort((a,b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
    const orcids = await visibleContributorOrcids(c.tx, contributorList.map(p => p.userId), c.actorId);
    const contributors = contributorList.map(person => ({
      ...person,
      ...(orcids.has(person.userId) ? { orcid: orcids.get(person.userId) } : {}),
    }));
    const ready = pendingIds.size === 0 && contributors.length > 0 && contributors.every(person => person.roles.length>0);
    const generatedAt = new Date().toISOString();
    const versions = [...new Map(rows.map(row => [row.sourceId, { id: row.sourceId, version: row.version, status: row.status }])).values()];
    const draftStatement = ["DRAFT — declared contributions; this is not a team authorship agreement.", `Generated: ${generatedAt}`, ...rows.filter(row => row.status !== "REJECTED").map(row => `${row.name}: ${row.roles.join(", ") || "No roles declared"} (${row.status}, v${row.version}).`), "Record versions:", ...versions.map(row => `${row.id} · v${row.version} · ${row.status}`)].join("\n");
    const assuranceText = assurances.map(item => `${item.id} (v${item.version}): ${item.level === "INDEPENDENT_PEER" ? "Independently confirmed reported work" : item.level === "SELF_RECORDED" ? "Self-recorded, no independent verification" : "Acknowledged by participants, no independent verification"}.`).join("\n");
    return { scopeKey, ready, generatedAt, draftStatement, assurances, pendingReasons: [...new Set(pendingReasons)], recordVersions: versions, consensusScope: "DECLARED_CONTRIBUTIONS_ONLY", pendingCount: pendingIds.size, contributors,
      statement: ready ? [contributors.map(person => `${person.name}${person.orcid ? ` (ORCID: ${person.orcid.profileUrl})` : ""}: ${person.roles.join(", ")}.`).join("\n"), "Assurance of declarations (does not determine authorship):", assuranceText].join("\n\n") : null, determinesAuthorship: false };
  });
}
