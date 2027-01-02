import type { AssignedScreeningReview, WorkspacePage } from "@trend/shared-types";
import { CLAIM_GRACE_HOURS } from "./screening-slots.js";
import { withWorkspace } from "./workspace-access.js";

type AssignedReviewRow = Omit<AssignedScreeningReview, "dueAt"> & {
  dueAt: Date | null;
  total: number;
};

export function listAssignedScreeningReviews(projectId: string, actorId: string, page: number): Promise<WorkspacePage<AssignedScreeningReview>> {
  return withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
    const pageSize = 5;
    if (["ARCHIVED", "COMPLETED"].includes(project.status)) {
      return { items: [], total: 0, page, pageSize, hasNext: false };
    }
    const leaseCutoff = new Date(Date.now() - CLAIM_GRACE_HOURS * 3600_000);
    // Only an explicit assignment in the current ownership cycle belongs on the board.
    // Older bulk audits also list retained reviewers. Those rows do not start a new cycle.
    const rows = await tx.$queryRaw<AssignedReviewRow[]>`
      SELECT a.id, a.round_id AS "roundId", r.paper_id AS "paperId",
        paper.title, reviewer.full_name AS "assigneeName", a.due_at AS "dueAt",
        COUNT(*) OVER ()::int AS total
      FROM screening_assignments a
      JOIN screening_rounds r ON r.id = a.round_id AND r.project_id = a.project_id
      JOIN project_papers link ON link.project_id = a.project_id AND link.paper_id = r.paper_id
      JOIN papers paper ON paper.id = r.paper_id
      JOIN users reviewer ON reviewer.id = a.reviewer_id
      JOIN LATERAL (
        SELECT audit.type, audit.details->>'mode' AS mode
        FROM screening_audit audit
        WHERE audit.project_id = a.project_id AND audit.round_id = r.id
          AND (
            (audit.type IN ('ROUND_CLAIMED', 'NEXT_ROUND_CLAIMED') AND audit.actor_id = a.reviewer_id
              AND audit.details->>'alreadyHeld' IS DISTINCT FROM 'true')
            OR (audit.type = 'ASSIGNED' AND (
              audit.details->'explicitReviewerIds' ? a.reviewer_id::text
              OR (audit.details->'reviewerIds' ? a.reviewer_id::text AND (
                audit.details->>'mode' = 'ADD'
                OR ((audit.details->>'mode' = 'AUTO' OR NOT (audit.details ? 'explicitReviewerIds'))
                  AND NOT COALESCE(audit.details->'previousAssignments' @>
                    jsonb_build_array(jsonb_build_object('reviewerId', a.reviewer_id::text)), false))
              ))
            ))
          )
        ORDER BY audit.created_at DESC, audit.id DESC
        LIMIT 1
      ) source ON source.type = 'ASSIGNED' AND source.mode IN ('ADD', 'MANUAL')
      WHERE a.project_id = ${project.id}::uuid
        AND a.active AND a.submitted_at IS NULL
        AND (a.due_at IS NULL OR a.due_at > ${leaseCutoff})
        AND r.active AND NOT r.legacy_needs_audit AND r.status IN ('NOT_REVIEWED', 'IN_REVIEW')
        AND reviewer.is_active AND reviewer.account_status = 'ACTIVE'
        AND (a.reviewer_id = ${project.ownerId}::uuid OR EXISTS (
          SELECT 1 FROM project_members member
          WHERE member.project_id = a.project_id AND member.user_id = a.reviewer_id AND member.status = 'ACTIVE'
        ))
      ORDER BY a.due_at ASC NULLS LAST, paper.title, a.id
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    `;
    const total = rows[0]?.total ?? 0;
    return {
      items: rows.map(({ total: _total, dueAt, ...row }) => ({ ...row, dueAt: dueAt?.toISOString() ?? null })),
      total,
      page,
      pageSize,
      hasNext: total > page * pageSize,
    };
  });
}
