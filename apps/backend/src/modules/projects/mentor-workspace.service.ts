import { Prisma } from "../../generated/prisma/client.js";
import type { MentorWorkItem, MentorProjectSummary, MentorWorkspaceData, MentorWorkPrioritySource } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { assertVerifiedLecturer } from "./academic-relationship-access.js";
import type { MentorWorkspaceQuery } from "./dto/mentor-workspace.schema.js";
import { resolveMentorReviewContext, type ProjectedHumanReviewRecord } from "./mentor-work-projection.js";

type WorkRow = Omit<MentorWorkItem, "href" | "action" | "dueAt" | "updatedAt" | "sentAt" | "overdue" | "accessIssue" | "reviewContext"> & {
  accessIssue?: MentorWorkItem["accessIssue"] | null;
  blockedReason?: string | null;
  prioritySource: MentorWorkPrioritySource;
  reviewRequestStatus: string | null;
  dueAt: Date | null; updatedAt: Date; sentAt: Date; revisionId: string | null; assignmentId: string | null; resourceId: string | null;
};

/** Read projection over existing entities. An invitation or a notification is not a task. */
function workspaceSql(actorId: string) {
  return Prisma.sql`WITH scope AS (
    SELECT DISTINCT ON (p.id) p.id, p.title, p.research_field, p.research_stage, p.status, p.updated_at,
      p.legacy_mongo_id, p.owner_id, a.id AS access_id, a.permissions, r.id AS relationship_id,
      r.mentor_role, r.started_at
    FROM mentor_relationships r
    JOIN mentor_access a ON a.relationship_id=r.id AND a.project_id=r.project_id AND a.mentor_user_id=r.mentor_user_id
    JOIN mentorship_requests invitation ON invitation.id=r.source_request_id AND invitation.id=a.request_id AND invitation.status='ACCEPTED'
    JOIN projects p ON p.id=r.project_id
    WHERE r.mentor_user_id=${actorId}::uuid AND r.status='ACTIVE' AND a.revoked_at IS NULL
      AND (a.expires_at IS NULL OR a.expires_at>NOW()) AND p.deleted_at IS NULL
    ORDER BY p.id, a.created_at DESC
  ), reviews AS (
    SELECT request.*, assignment.id AS assignment_id, assignment.reviewer_id,
      revision.revision_number, revision.created_at AS revision_created_at, submission.title AS artifact_title, submission.submission_type
    FROM review_requests request
    JOIN reviewer_assignments assignment ON assignment.review_request_id=request.id AND assignment.reviewer_id=${actorId}::uuid
      AND assignment.artifact_revision_id=request.artifact_revision_id
    JOIN submission_revisions revision ON revision.id=request.artifact_revision_id AND revision.submission_id=request.submission_id
    JOIN submissions submission ON submission.id=request.submission_id AND submission.project_id=request.project_id
    JOIN scope s ON s.id=request.project_id
    WHERE request.origin='MENTOR_GUIDANCE' AND request.status IN ('REQUESTED','ACCEPTED','IN_REVIEW','RESUBMITTED','REVISION_REQUESTED','COMPLETED')
      AND assignment.status NOT IN ('declined','cancelled','expired','revoked')
      AND (request.status<>'REQUESTED' OR request.expires_at IS NULL OR request.expires_at>NOW())
      AND (assignment.mentor_access_id=s.access_id OR (assignment.mentor_access_id IS NULL AND 'SUBMISSIONS_VIEW'=ANY(s.permissions)
        AND EXISTS (SELECT 1 FROM mentor_resource_shares share WHERE share.access_id=s.access_id
          AND share.project_id=s.id AND share.kind='SUBMISSION' AND share.resource_id=request.submission_id AND share.revoked_at IS NULL)))
  ), work AS (
    SELECT 'TASK:'||t.id::text AS id, t.id::text AS "sourceId",
      CASE WHEN legacy.id IS NOT NULL THEN 'MANUSCRIPT_REVIEW' ELSE 'TASK' END AS kind,
      t.title, t.description, s.id::text AS "projectId", s.title AS "projectTitle", sender.full_name AS sender,
      CASE WHEN access.requires_sharing AND t.status<>'DONE' THEN 'BLOCKED' ELSE t.status END AS status,
      t.priority::text AS priority, 'USER'::text AS "prioritySource", t.due_at AS "dueAt", t.updated_at AS "updatedAt",
      (t.status IN ('TODO','IN_PROGRESS','BLOCKED') AND s.status NOT IN ('ARCHIVED','COMPLETED')) AS "needsAction",
      (t.status='BLOCKED' OR access.requires_sharing AND t.status<>'DONE') AS blocked,
      CASE WHEN t.status='BLOCKED' AND NOT access.requires_sharing THEN t.blocked_reason ELSE NULL::text END AS "blockedReason",
      legacy.revision_number AS version, NULL::text AS "revisionId", legacy.id::text AS "assignmentId",
      CASE WHEN resource.can_open THEN t.target_id::text ELSE NULL END AS "resourceId",
      CASE WHEN access.requires_sharing THEN 'MANUSCRIPT_NOT_SHARED' ELSE NULL::text END AS "accessIssue",
      ('MENTOR_CHAT'=ANY(s.permissions)) AS "canContactTeam",
      NULL::text AS "reviewRequestStatus",
      NULL::text AS "guidanceType",
      t.created_at AS "sentAt"
    FROM project_tasks t JOIN scope s ON s.id=t.project_id JOIN users sender ON sender.id=t.created_by_id
    LEFT JOIN LATERAL (SELECT assignment.id,revision.revision_number FROM reviewer_assignments assignment
      JOIN submissions submission ON submission.id=assignment.submission_id AND submission.project_id=s.id
      JOIN submission_revisions revision ON revision.id=assignment.artifact_revision_id AND revision.submission_id=submission.id
      WHERE assignment.submission_id=t.target_id AND lower(t.target_kind)='submission' AND t.title LIKE 'Cần góp ý bản thảo%'
        AND assignment.reviewer_id=${actorId}::uuid AND assignment.assigned_by_id=t.created_by_id
        AND assignment.review_request_id IS NULL AND assignment.anonymous_code LIKE 'mentor-%'
        AND assignment.status IN ('assigned','accepted') AND sender.is_active AND sender.account_status='ACTIVE' AND sender.email_verified_at IS NOT NULL
        AND (sender.id=s.owner_id OR (EXISTS (SELECT 1 FROM project_members member WHERE member.project_id=s.id AND member.user_id=sender.id AND member.status='ACTIVE')
          AND EXISTS (SELECT 1 FROM submission_authors author WHERE author.submission_id=submission.id AND author.user_id=sender.id)))
      ORDER BY assignment.created_at DESC LIMIT 1) legacy ON true
    CROSS JOIN LATERAL (SELECT legacy.id IS NOT NULL OR COALESCE(lower(t.target_kind)='submission' AND 'SUBMISSIONS_VIEW'=ANY(s.permissions) AND EXISTS (
      SELECT 1 FROM mentor_resource_shares share WHERE share.access_id=s.access_id AND share.project_id=s.id
        AND share.kind='SUBMISSION' AND share.resource_id=t.target_id AND share.revoked_at IS NULL),false) AS can_open) resource
    CROSS JOIN LATERAL (SELECT COALESCE(lower(t.target_kind)='submission' AND t.title LIKE 'Cần góp ý bản thảo%' AND NOT resource.can_open,false) AS requires_sharing) access
    WHERE t.assignee_id=${actorId}::uuid AND t.deleted_at IS NULL AND t.status IN ('TODO','IN_PROGRESS','BLOCKED','DONE')
      AND NOT (t.title LIKE 'Cần góp ý bản thảo%' AND EXISTS (
        SELECT 1 FROM reviews r WHERE lower(t.target_kind)='submission' AND t.target_id=r.submission_id))
    UNION ALL
    SELECT 'REVIEW:'||r.id::text, r.id::text,
      CASE WHEN r.submission_type='RESEARCH_PROPOSAL' THEN 'PROPOSAL_REVIEW' ELSE 'MANUSCRIPT_REVIEW' END,
      r.artifact_title, COALESCE(r.message,''), s.id::text, s.title, sender.full_name,
      CASE WHEN r.status='COMPLETED' THEN 'DONE' WHEN r.status='REVISION_REQUESTED' THEN 'WAITING'
        WHEN r.status='IN_REVIEW' THEN 'IN_PROGRESS' ELSE 'TODO' END,
      'HIGH', 'DEFAULT'::text, r.due_at, r.updated_at,
      (r.status IN ('REQUESTED','ACCEPTED','IN_REVIEW','RESUBMITTED') AND s.status NOT IN ('ARCHIVED','COMPLETED')),
      false, NULL::text, r.revision_number, r.artifact_revision_id::text, r.assignment_id::text, NULL::text, NULL::text, false,
      r.status::text,
      NULL::text,
      COALESCE(resubmission.created_at, GREATEST(r.created_at, r.revision_created_at))
    FROM reviews r JOIN scope s ON s.id=r.project_id JOIN users sender ON sender.id=r.requester_id
    LEFT JOIN notifications resubmission ON resubmission.event_key='REVISION_RESUBMITTED:'||r.id::text||':'||r.artifact_revision_id::text
      AND resubmission.user_id=r.reviewer_id
    UNION ALL
    SELECT 'QUESTION:'||d.id::text, d.id::text, 'MENTOR_QUESTION', d.title, d.body,
      s.id::text, s.title, sender.full_name,
      CASE WHEN d.status='RESOLVED' THEN 'DONE' WHEN reply.sender_id=${actorId}::uuid THEN 'WAITING' ELSE 'TODO' END,
      'MEDIUM', 'DEFAULT'::text, NULL::timestamptz, d.updated_at,
      (d.status='OPEN' AND COALESCE(reply.sender_id,d.author_id)<>${actorId}::uuid AND s.status NOT IN ('ARCHIVED','COMPLETED')),
      false, NULL::text, revision.version, d.target_id::text, NULL::text, NULL::text, NULL::text, false,
      NULL::text,
      NULL::text,
      d.created_at
    FROM project_discussions d JOIN scope s ON s.id=d.project_id AND s.relationship_id=d.mentor_relationship_id
    JOIN users sender ON sender.id=d.author_id
    JOIN plan_revisions revision ON revision.id=d.target_id AND revision.project_id=s.id
    LEFT JOIN LATERAL (SELECT m.sender_id FROM project_team_messages m
      WHERE m.project_id=d.project_id AND m.thread_id=d.id AND NOT m.is_deleted
      ORDER BY m.created_at DESC,m.id DESC LIMIT 1) reply ON true
    WHERE d.category='MENTOR_QUESTION' AND d.target_kind='PLAN_REVISION'
      AND EXISTS (SELECT 1 FROM plan_shares share WHERE share.project_id=s.id AND share.relationship_id=s.relationship_id
        AND share.revision_id=d.target_id AND share.revoked_at IS NULL)
    UNION ALL
    SELECT 'GUIDANCE:'||f.id::text, f.id::text, 'MENTOR_QUESTION', event.details->'guidance'->>'title', f.body,
      s.id::text, s.title, sender.full_name,
      CASE WHEN f.status IN ('RESOLVED','REJECTED','WITHDRAWN') THEN 'DONE'
        WHEN result.status='ACCEPTED' THEN 'DONE'
        WHEN result.status='REJECTED' THEN 'WAITING'
        WHEN result.status='PENDING' THEN 'TODO'
        WHEN COALESCE(reply.author_id,f.author_id)=${actorId}::uuid THEN 'WAITING' ELSE 'TODO' END,
      'MEDIUM', 'DEFAULT'::text, NULL::timestamptz, GREATEST(f.created_at,reply.created_at,f.handled_at,result.handled_at),
      (f.status NOT IN ('RESOLVED','REJECTED','WITHDRAWN') AND COALESCE(result.status='PENDING',COALESCE(reply.author_id,f.author_id)<>${actorId}::uuid) AND s.status NOT IN ('ARCHIVED','COMPLETED')),
      false, NULL::text, NULL::integer, NULL::text, NULL::text, NULL::text, NULL::text, true, NULL::text,
      event.details->'guidance'->>'type',
      f.created_at
    FROM mentor_feedback f JOIN scope s ON s.access_id=f.access_id AND s.id=f.project_id
    JOIN users sender ON sender.id=f.author_id
    JOIN mentor_access_events event ON event.access_id=f.access_id AND event.project_id=s.id AND event.type='FEEDBACK_CREATED'
      AND event.details->>'feedbackId'=f.id::text
    LEFT JOIN LATERAL (SELECT child.author_id,child.created_at FROM mentor_feedback child
      JOIN mentor_access_events child_event ON child_event.access_id=child.access_id AND child_event.project_id=child.project_id AND child_event.type='FEEDBACK_CREATED' AND child_event.details->>'feedbackId'=child.id::text
      WHERE child.access_id=f.access_id AND child.project_id=s.id AND (child.reply_to_id=f.id OR child_event.details->>'guidanceRootId'=f.id::text)
      ORDER BY child.created_at DESC,child.id DESC LIMIT 1) reply ON true
    LEFT JOIN LATERAL (SELECT child.status,child.handled_at FROM mentor_feedback child
      JOIN mentor_access_events child_event ON child_event.access_id=child.access_id AND child_event.project_id=child.project_id
        AND child_event.type='FEEDBACK_CREATED' AND child_event.details->>'feedbackId'=child.id::text AND child_event.details ? 'resultReport'
      WHERE child.access_id=f.access_id AND child.project_id=s.id AND child.reply_to_id=f.id
      ORDER BY child.created_at DESC,child.id DESC LIMIT 1) result ON true
    WHERE f.reply_to_id IS NULL AND 'MENTOR_CHAT'=ANY(s.permissions)
      AND event.details->'guidance'->>'type' IN ('QUESTION','CHECK_IN','SUGGESTION')
      AND (event.details->'guidance'->>'responseRequested'='true' OR event.details->'guidance'->>'type'='SUGGESTION')
      AND (f.share_id IS NULL OR EXISTS (SELECT 1 FROM mentor_resource_shares shared WHERE shared.id=f.share_id AND shared.access_id=s.access_id AND shared.project_id=s.id AND shared.revoked_at IS NULL
        AND (shared.kind='PAPER' AND (shared.access_mode='COMMENT' OR shared.access_mode IS NULL AND 'PAPERS_COMMENT'=ANY(s.permissions)) OR shared.kind<>'PAPER' AND CASE shared.kind WHEN 'PAPER' THEN 'PAPERS_VIEW' WHEN 'GAP' THEN 'GAPS_VIEW' WHEN 'TASK' THEN 'TASKS_VIEW' WHEN 'MILESTONE' THEN 'TASKS_VIEW' WHEN 'MANUSCRIPT' THEN 'MANUSCRIPTS_VIEW' WHEN 'SUBMISSION' THEN 'SUBMISSIONS_VIEW' WHEN 'CONTRIBUTION' THEN 'CONTRIBUTIONS_VIEW' WHEN 'OVERVIEW' THEN 'OVERVIEW_VIEW' END=ANY(s.permissions))))
  )`;
}

export function mentorWorkHref(row: Pick<WorkRow, "kind" | "sourceId" | "projectId" | "status" | "assignmentId"> & { id?: string; resourceId?: string | null; accessIssue?: MentorWorkItem["accessIssue"] | null; canContactTeam?: boolean }) {
  if (row.accessIssue && row.canContactTeam) return `/projects/${row.projectId}?tab=chat&channel=mentors`;
  if (row.kind === "MANUSCRIPT_REVIEW" && row.resourceId) return `/reviews/mentor-entry/${row.resourceId}`;
  if (row.kind === "MENTOR_QUESTION" && row.id?.startsWith("GUIDANCE:")) return `/projects/${row.projectId}?tab=chat&guidance=1&feedback=${row.sourceId}`;
  if (row.kind === "MENTOR_QUESTION") return `/projects/${row.projectId}/plan-review?discussion=${row.sourceId}`;
  if (row.kind !== "TASK") return row.assignmentId && row.status === "IN_PROGRESS"
    ? `/reviews/${row.assignmentId}` : `/review-requests/${row.sourceId}`;
  return row.resourceId ? `/projects/${row.projectId}?view=resources&resourceId=${row.resourceId}` : `/projects/${row.projectId}?tab=tasks&workItem=TASK:${row.sourceId}`;
}

export const mentorWorkspaceService = {
  async read(actorInput: string, query: MentorWorkspaceQuery): Promise<MentorWorkspaceData> {
    const id = parseDatabaseId(actorInput);
    if (!id) throw AppError.unauthorized();
    return getPrisma().$transaction(async tx => {
      const actor = await tx.user.findUnique({ where: id.kind === "uuid" ? { id: id.value } : { legacyMongoId: id.value }, select: { id: true } });
      if (!actor) throw AppError.unauthorized();
      await assertVerifiedLecturer(tx, actor.id);
      const base = workspaceSql(actor.id);
      const projectOptions = await tx.$queryRaw<{ id: string; title: string; status: string; legacyId: string | null }[]>`${base}
        SELECT id::text AS id,title,status,legacy_mongo_id AS "legacyId" FROM scope ORDER BY lower(title),id`;
      const selectedProject = query.projectId ? projectOptions.find(p => p.id === query.projectId || p.legacyId === query.projectId) : undefined;
      if (query.projectId && !selectedProject) throw AppError.notFound("This mentorship is unavailable or access has ended");
      // Read the current declaration, not notification read status. Restrict the
      // projection to accepted, unexpired mentorships and the mentor's own role.
      const person = Prisma.sql`jsonb_build_array(jsonb_build_object('userId', ${actor.id}::text))`;
      const pendingAttributions = await tx.$queryRaw<NonNullable<MentorWorkspaceData["pendingAttributions"]>>`${base}
        SELECT s.id::text AS "projectId", s.title AS "projectTitle", d.id::text AS "manuscriptId",
          d.name AS "manuscriptTitle", snap.id::text AS "snapshotId", snap.source_version AS "sourceVersion",
          CASE WHEN c.proposed_authors @> ${person} THEN 'AUTHOR'
               WHEN c.acknowledgements @> ${person} THEN 'ACKNOWLEDGED'
               ELSE 'CONTRIBUTOR' END AS role
        FROM scope s
        JOIN draft_workspaces d ON d.project_id=s.id AND d.writing_mode='LATEX'
          AND d.archived_at IS NULL AND d.deleted_at IS NULL
        JOIN manuscript_snapshots snap ON snap.id=d.attribution_lock_snapshot_id
          AND snap.project_id=s.id AND snap.workspace_id=d.id
        JOIN LATERAL (
          SELECT id, status, proposed_authors, acknowledgements, omitted_contributors, created_at
          FROM manuscript_attribution_checks
          WHERE snapshot_id=snap.id AND workspace_id=d.id AND project_id=s.id
          ORDER BY version DESC LIMIT 1
        ) c ON c.status IN ('PENDING_CONFIRMATION','DISPUTED')
        LEFT JOIN LATERAL (
          SELECT decision, note FROM manuscript_attribution_decisions
          WHERE check_id=c.id AND project_id=s.id AND user_id=${actor.id}::uuid
          ORDER BY created_at DESC, id DESC LIMIT 1
        ) mine ON true
        WHERE s.status NOT IN ('ARCHIVED','COMPLETED')
          ${selectedProject ? Prisma.sql`AND s.id=${selectedProject.id}::uuid` : Prisma.empty}
          AND (c.proposed_authors @> ${person} OR c.acknowledgements @> ${person} OR c.omitted_contributors @> ${person})
          AND (mine.decision IS NULL OR (mine.decision <> 'CONFIRM' AND mine.note LIKE '[Carried forward from decision %'))
          AND NOT EXISTS (SELECT 1 FROM submission_revisions sr WHERE sr.manuscript_snapshot_id=snap.id AND sr.attribution_check_id IS NOT NULL)
        ORDER BY c.created_at DESC, d.id`;
      const projectFilter = selectedProject ? Prisma.sql`AND "projectId"=${selectedProject.id}` : Prisma.empty;
      const filters = [Prisma.sql`true`];
      if (selectedProject) filters.push(Prisma.sql`"projectId"=${selectedProject.id}`);
      if (query.q) filters.push(Prisma.sql`(title ILIKE ${`%${query.q.replace(/[\\%_]/g, "\\$&")}%`} OR "projectTitle" ILIKE ${`%${query.q.replace(/[\\%_]/g, "\\$&")}%`} OR sender ILIKE ${`%${query.q.replace(/[\\%_]/g, "\\$&")}%`})`);
      if (query.kind === "REVIEW") filters.push(Prisma.sql`kind IN ('MANUSCRIPT_REVIEW','PROPOSAL_REVIEW')`);
      else if (query.kind) filters.push(Prisma.sql`kind=${query.kind}`);
      const facetWhere = Prisma.join([...filters], " AND ");
      if (query.status === "ACTIONABLE") filters.push(Prisma.sql`"needsAction"`);
      else if (query.status === "OVERDUE") filters.push(Prisma.sql`"needsAction" AND "dueAt"<NOW()`);
      else if (query.status !== "ALL") filters.push(Prisma.sql`status=${query.status}`);
      if (query.item) filters.push(Prisma.sql`id=${query.item}`);
      const where = Prisma.join(filters, " AND ");
      const rank = Prisma.sql`CASE WHEN "needsAction" AND "dueAt"<NOW() THEN 0 WHEN "needsAction" AND blocked THEN 1
        WHEN "needsAction" AND "dueAt"<=NOW()+INTERVAL '48 hours' THEN 2
        WHEN "needsAction" AND kind IN ('MANUSCRIPT_REVIEW','PROPOSAL_REVIEW') THEN 3 ELSE 4 END`;
      const priority = Prisma.sql`CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END`;
      const order = query.sort === "deadline" ? Prisma.sql`"dueAt" ASC NULLS LAST, ${rank}, ${priority}` : Prisma.sql`${rank}, ${priority}, "dueAt" ASC NULLS LAST`;
      const rows = await tx.$queryRaw<WorkRow[]>`${base} SELECT * FROM work WHERE ${where}
        ORDER BY ${order}, "updatedAt" DESC,id LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
      // Read the work projection once for all counters. Status/item narrow the
      // page only, search/kind narrow the facets, and metrics cover the project.
      const metrics = await tx.$queryRaw<{
        count: bigint; facets: NonNullable<MentorWorkspaceData["facets"]>;
        needsResponse: bigint; overdue: bigint; blocked: bigint; manuscripts: bigint; completed: bigint; waiting: bigint;
      }[]>`${base}
        SELECT COUNT(*) FILTER (WHERE ${where}) AS count,
          json_build_object(
            'ALL', COUNT(*) FILTER (WHERE matches),
            'ACTIONABLE', COUNT(*) FILTER (WHERE matches AND "needsAction"),
            'OVERDUE', COUNT(*) FILTER (WHERE matches AND "needsAction" AND "dueAt"<NOW()),
            'TODO', COUNT(*) FILTER (WHERE matches AND status='TODO'),
            'IN_PROGRESS', COUNT(*) FILTER (WHERE matches AND status='IN_PROGRESS'),
            'BLOCKED', COUNT(*) FILTER (WHERE matches AND status='BLOCKED'),
            'WAITING', COUNT(*) FILTER (WHERE matches AND status='WAITING'),
            'DONE', COUNT(*) FILTER (WHERE matches AND status='DONE')
          ) AS facets,
          COUNT(*) FILTER (WHERE "needsAction") AS "needsResponse",
          COUNT(*) FILTER (WHERE "needsAction" AND "dueAt"<NOW()) AS overdue,
          COUNT(*) FILTER (WHERE "needsAction" AND blocked) AS blocked,
          COUNT(*) FILTER (WHERE "needsAction" AND kind IN ('MANUSCRIPT_REVIEW','PROPOSAL_REVIEW')) AS manuscripts,
          COUNT(*) FILTER (WHERE status='DONE') AS completed,
          COUNT(*) FILTER (WHERE status='WAITING') AS waiting
        FROM (SELECT work.*, (${facetWhere}) AS matches FROM work WHERE true ${projectFilter}) scoped_work`;
      const recentRows = await tx.$queryRaw<WorkRow[]>`${base}
        SELECT * FROM work WHERE status IN ('DONE','WAITING') ${projectFilter}
        ORDER BY "updatedAt" DESC, id LIMIT 4`;
      const assignmentIds = [...new Set([...rows, ...recentRows].flatMap(row => (row.assignmentId ? [row.assignmentId] : [])))];
      const roundReviews: ProjectedHumanReviewRecord[] = assignmentIds.length
        ? await tx.humanReview.findMany({
            where: { assignmentId: { in: assignmentIds } },
            select: { id: true, assignmentId: true, revisionId: true, roundNumber: true, status: true, submittedAt: true, updatedAt: true },
            orderBy: [{ roundNumber: "desc" }, { updatedAt: "desc" }],
          })
        : [];
      const reviewsByAssignment = new Map<string, ProjectedHumanReviewRecord[]>();
      for (const review of roundReviews) {
        const list = reviewsByAssignment.get(review.assignmentId);
        if (list) list.push(review);
        else reviewsByAssignment.set(review.assignmentId, [review]);
      }
      const reviewRevisionIds = [...new Set(roundReviews.map(review => review.revisionId))];
      const revisionVersionRows = reviewRevisionIds.length
        ? await tx.submissionRevision.findMany({
            where: { id: { in: reviewRevisionIds } },
            select: { id: true, revisionNumber: true },
          })
        : [];
      const revisionVersionById = new Map<string, number>(revisionVersionRows.map(r => [r.id, r.revisionNumber]));
      const submittedReviewIds = roundReviews.filter(r => r.status === "SUBMITTED").map(r => r.id);
      const unresolvedRevisionRows = submittedReviewIds.length
        ? await tx.reviewRevisionItem.groupBy({
            by: ["reviewId"],
            where: { reviewId: { in: submittedReviewIds }, status: { notIn: ["VERIFIED", "RESOLVED"] } },
            _count: { _all: true },
          })
        : [];
      const unresolvedRevisionCountByReviewId = new Map<string, number>(
        unresolvedRevisionRows.map(entry => [entry.reviewId, entry._count._all]),
      );
      const invitationCounts = await tx.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM mentorship_requests invitation
        JOIN projects p ON p.id=invitation.project_id AND p.deleted_at IS NULL
        WHERE invitation.mentor_user_id=${actor.id}::uuid AND invitation.status='PENDING'
          AND (invitation.expires_at IS NULL OR invitation.expires_at>NOW())
          AND (
            invitation.direction='PROJECT_TO_LECTURER'
            OR (
              invitation.direction='LECTURER_TO_PROJECT'
              AND (
                SELECT m.author_id
                FROM mentorship_request_messages m
                WHERE m.project_id=invitation.project_id AND m.request_id=invitation.id
                ORDER BY m.created_at DESC, m.id DESC
                LIMIT 1
              ) = p.owner_id
            )
          )`;
      const escapedProjectSearch = query.projectSearch ? `%${query.projectSearch.replace(/[\\%_]/g, "\\$&")}%` : null;
      const projectSearchWhere = escapedProjectSearch
        ? Prisma.sql`AND (title ILIKE ${escapedProjectSearch} OR COALESCE("researchField",'') ILIKE ${escapedProjectSearch} OR "teamLead" ILIKE ${escapedProjectSearch})`
        : Prisma.empty;
      const projectFilterWhere = query.projectFilter === "ATTENTION"
        ? Prisma.sql`AND "pendingCount" > 0`
        : query.projectFilter === "NO_PENDING"
          ? Prisma.sql`AND "pendingCount" = 0`
          : Prisma.empty;
      const projectOrder = query.projectSort === "updated"
        ? Prisma.sql`"updatedAt" DESC, id ASC`
        : query.projectSort === "name"
          ? Prisma.sql`lower(title) ASC, id ASC`
          : Prisma.sql`CASE WHEN "pendingCount" > 0 THEN 0 ELSE 1 END ASC, CASE WHEN "overdueCount" > 0 THEN 0 ELSE 1 END ASC, "updatedAt" DESC, id ASC`;
      const projectDirectory = Prisma.sql`${base}, project_counts AS (
        SELECT "projectId",
          COUNT(*) FILTER (WHERE "needsAction") AS pending,
          COUNT(*) FILTER (WHERE "needsAction" AND "dueAt"<NOW()) AS overdue,
          COUNT(*) FILTER (WHERE status='WAITING') AS waiting,
          COUNT(*) FILTER (WHERE status='DONE') AS completed
        FROM work GROUP BY "projectId"
      ), project_directory AS (
        SELECT s.id::text AS id,s.title,s.research_field AS "researchField",s.research_stage AS "researchStage",s.status,owner.full_name AS "teamLead",s.updated_at AS "updatedAt",
          s.mentor_role AS "mentorRole", s.started_at AS "startedAt", ('MENTOR_CHAT'=ANY(s.permissions)) AS "canChat",
          (SELECT COUNT(*) FROM (
            SELECT s.owner_id AS id UNION SELECT pm.user_id FROM project_members pm WHERE pm.project_id=s.id AND pm.status='ACTIVE'
          ) team JOIN users member ON member.id=team.id AND member.is_active AND member.account_status='ACTIVE') AS "teamSize",
          COALESCE(counts.pending,0) AS "pendingCount", COALESCE(counts.overdue,0) AS "overdueCount",
          COALESCE(counts.waiting,0) AS "waitingCount", COALESCE(counts.completed,0) AS "completedCount",
          ((SELECT COUNT(*) FROM mentor_resource_shares sh WHERE sh.access_id=s.access_id AND sh.project_id=s.id AND sh.revoked_at IS NULL) +
           (SELECT COUNT(*) FROM plan_shares ps WHERE ps.project_id=s.id AND ps.relationship_id=s.relationship_id AND ps.revoked_at IS NULL)) AS "sharedCount"
        FROM scope s JOIN users owner ON owner.id=s.owner_id
        LEFT JOIN project_counts counts ON counts."projectId"=s.id::text
      )`;
      const projects = await tx.$queryRaw<(Omit<MentorProjectSummary, "updatedAt" | "startedAt" | "pendingCount" | "overdueCount" | "waitingCount" | "teamSize" | "sharedCount" | "completedCount"> & {
        updatedAt: Date; startedAt: Date; pendingCount: bigint; overdueCount: bigint; waitingCount: bigint; teamSize: bigint; sharedCount: bigint; completedCount: bigint; canChat: boolean;
      })[]>`${projectDirectory}
        SELECT * FROM project_directory WHERE true ${projectSearchWhere} ${projectFilterWhere}
        ORDER BY ${projectOrder} LIMIT 20 OFFSET ${(query.projectPage - 1) * 20}`;
      const projectFacetRows = await tx.$queryRaw<{ ALL: bigint; ATTENTION: bigint; NO_PENDING: bigint }[]>`${projectDirectory}
        SELECT
          COUNT(*) AS "ALL",
          COUNT(*) FILTER (WHERE "pendingCount" > 0) AS "ATTENTION",
          COUNT(*) FILTER (WHERE "pendingCount" = 0) AS "NO_PENDING"
        FROM project_directory WHERE true ${projectSearchWhere}`;
      const projectFacets = {
        ALL: Number(projectFacetRows[0]?.ALL ?? 0),
        ATTENTION: Number(projectFacetRows[0]?.ATTENTION ?? 0),
        NO_PENDING: Number(projectFacetRows[0]?.NO_PENDING ?? 0),
      };
      const projectTotal = projectFacets[query.projectFilter];
      const activeProjects = projectOptions.filter(project => !["ARCHIVED", "COMPLETED"].includes(project.status)).length;
      const overviewExtras = await tx.$queryRaw<{ sharedResources: bigint; totalStudents: bigint }[]>`${base}
        SELECT
          ((SELECT COUNT(*) FROM mentor_resource_shares sh JOIN scope s ON sh.access_id=s.access_id AND sh.project_id=s.id WHERE sh.revoked_at IS NULL) +
           (SELECT COUNT(*) FROM plan_shares ps JOIN scope s ON ps.project_id=s.id AND ps.relationship_id=s.relationship_id WHERE ps.revoked_at IS NULL)) AS "sharedResources",
          (SELECT COUNT(*) FROM (
            SELECT owner_id AS id FROM scope WHERE status NOT IN ('ARCHIVED','COMPLETED')
            UNION
            SELECT pm.user_id FROM scope s JOIN project_members pm ON pm.project_id=s.id AND pm.status='ACTIVE'
            WHERE s.status NOT IN ('ARCHIVED','COMPLETED')
          ) people JOIN users member ON member.id=people.id AND member.is_active AND member.account_status='ACTIVE') AS "totalStudents"`;
      const total = Number(metrics[0]?.count ?? 0);
      const now = new Date();
      const mapRow = (row: WorkRow): MentorWorkItem => {
        const resolvedReview =
          row.assignmentId && row.revisionId && row.reviewRequestStatus
            ? resolveMentorReviewContext({
                requestId: row.sourceId,
                assignmentId: row.assignmentId,
                revisionId: row.revisionId,
                version: row.version ?? 1,
                requestStatus: row.reviewRequestStatus,
                reviewsForAssignment: reviewsByAssignment.get(row.assignmentId) ?? [],
                revisionVersionById,
                unresolvedRevisionCountByReviewId,
              })
            : undefined;
        return {
          id: row.id,
          sourceId: row.sourceId,
          kind: row.kind,
          title: row.title,
          description: row.description,
          projectId: row.projectId,
          projectTitle: row.projectTitle,
          sender: row.sender,
          status: row.status,
          priority: row.priority,
          prioritySource: row.prioritySource,
          dueAt: row.dueAt?.toISOString() ?? null,
          updatedAt: row.updatedAt.toISOString(),
          sentAt: row.sentAt.toISOString(),
          needsAction: row.needsAction,
          overdue: row.needsAction && Boolean(row.dueAt && row.dueAt < now),
          blocked: row.blocked,
          ...(row.blockedReason ? { blockedReason: row.blockedReason } : {}),
          version: row.version,
          readOnly: ["ARCHIVED", "COMPLETED"].includes(projectOptions.find(project => project.id === row.projectId)?.status ?? ""),
          ...(resolvedReview
            ? {
                roundNumber: resolvedReview.roundNumber,
                ...(resolvedReview.submittedAt ? { submittedAt: resolvedReview.submittedAt } : {}),
                reviewContext: resolvedReview.reviewContext,
              }
            : {}),
          ...(row.accessIssue ? { accessIssue: row.accessIssue, canContactTeam: row.canContactTeam } : {}),
          ...(row.guidanceType ? { guidanceType: row.guidanceType } : {}),
          href: mentorWorkHref(row),
          action:
            row.accessIssue && row.canContactTeam
              ? ("RESPOND" as const)
              : !row.needsAction || row.kind === "TASK"
                ? ("VIEW" as const)
                : row.kind === "MENTOR_QUESTION"
                  ? ("RESPOND" as const)
                  : ("REVIEW" as const),
        };
      };
      return {
        pendingAttributions,
        items: rows.map(mapRow),
        facets: metrics[0]!.facets,
        recentActivity: recentRows.map(mapRow),
        meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
        projects: projects.map(p => ({
          ...p,
          teamSize: Number(p.teamSize),
          pendingCount: Number(p.pendingCount),
          overdueCount: Number(p.overdueCount),
          waitingCount: Number(p.waitingCount),
          completedCount: Number(p.completedCount),
          sharedCount: Number(p.sharedCount),
          updatedAt: p.updatedAt.toISOString(),
          startedAt: p.startedAt.toISOString(),
        })),
        projectFacets,
        projectMeta: { page: query.projectPage, pageSize: 20, total: projectTotal, totalPages: Math.ceil(projectTotal / 20) },
        projectOptions: projectOptions.map(p => ({ id: p.id, title: p.title })),
        summary: { projects: activeProjects, needsResponse: Number(metrics[0]?.needsResponse ?? 0),
          overdue: Number(metrics[0]?.overdue ?? 0), blocked: Number(metrics[0]?.blocked ?? 0), manuscripts: Number(metrics[0]?.manuscripts ?? 0), invitations: Number(invitationCounts[0]?.count ?? 0),
          completed: Number(metrics[0]?.completed ?? 0), waiting: Number(metrics[0]?.waiting ?? 0),
          sharedResources: Number(overviewExtras[0]?.sharedResources ?? 0), totalStudents: Number(overviewExtras[0]?.totalStudents ?? 0) },
        generatedAt: now.toISOString(),
      };
    }, { isolationLevel: "RepeatableRead", timeout: 20000 });
  },
};
