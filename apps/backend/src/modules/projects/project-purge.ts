import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";

const OPEN_INTEGRITY_CASE_STATUSES = ["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED"] as const;

export interface ProjectPurgeHoldStatus {
  blocked: boolean;
  reasons: string[];
  openCaseCount: number;
  activeHoldCount: number;
  pendingAppealCount: number;
  disputedAttributionCount: number;
  mentorshipRelationshipCount: number;
  submittedReviewCount: number;
  recordedContributionCount: number;
  finalizedAllocationCount: number;
}

function hasActiveEvidenceHold(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  const hold = (snapshot as Record<string, unknown>).evidenceHold;
  return Boolean(hold && typeof hold === "object" && !Array.isArray(hold) && (hold as Record<string, unknown>).active === true);
}

function hasPendingAppeal(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  const appeals = (snapshot as Record<string, unknown>).appeals;
  if (!Array.isArray(appeals)) return false;
  return appeals.some(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      (entry as Record<string, unknown>).status === "PENDING",
  );
}

/**
 * Checks whether a project is protected from permanent erasure by either:
 * 1. An active integrity case, admin evidence preservation hold, pending appeal, or disputed attribution check; OR
 * 2. Collaborative academic records (mentorship relationships, submitted peer/mentor reviews,
 *    confirmed/disputed CRediT contribution records, or finalized/in-review allocations).
 *
 * Following academic repository standards (OSF / Zenodo), solo unpublished drafts may be purged
 * after Trash retention, whereas projects with recorded mentorship or academic contributions MUST be
 * archived rather than permanently erased.
 */
export async function getProjectPurgeHoldStatus(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<ProjectPurgeHoldStatus> {
  const [
    cases,
    disputedAttributionCount,
    mentorshipRelationshipCount,
    recordedContributionCount,
    finalizedAllocationCount,
    submissions,
  ] = await Promise.all([
    tx.researchIntegrityCase?.findMany
      ? tx.researchIntegrityCase.findMany({
          where: { projectId },
          select: { id: true, status: true, preservedSnapshot: true },
        })
      : Promise.resolve([]),
    tx.manuscriptAttributionCheck?.count
      ? tx.manuscriptAttributionCheck.count({
          where: { projectId, status: "DISPUTED" },
        })
      : Promise.resolve(0),
    tx.mentorRelationship?.count
      ? tx.mentorRelationship.count({
          where: { projectId, status: { in: ["ACTIVE", "ENDED"] } },
        })
      : Promise.resolve(0),
    tx.projectContributionProposal?.count
      ? tx.projectContributionProposal.count({
          where: { projectId, status: { in: ["CONFIRMED", "APPROVED", "DISPUTED", "NEEDS_CLARIFICATION"] } },
        })
      : Promise.resolve(0),
    tx.allocationRevision?.count
      ? tx.allocationRevision.count({
          where: { projectId, status: { in: ["FINALIZED", "DISPUTED", "AWAITING_APPROVAL"] } },
        })
      : Promise.resolve(0),
    tx.submission?.findMany
      ? tx.submission.findMany({
          where: { projectId },
          select: { id: true },
        })
      : Promise.resolve([]),
  ]);

  const submissionIds = submissions.map(s => s.id);
  const submittedReviewCount =
    submissionIds.length > 0 && tx.humanReview?.count
      ? await tx.humanReview.count({
          where: { submissionId: { in: submissionIds }, status: "SUBMITTED" },
        })
      : 0;

  let openCaseCount = 0;
  let activeHoldCount = 0;
  let pendingAppealCount = 0;

  for (const item of cases) {
    if ((OPEN_INTEGRITY_CASE_STATUSES as readonly string[]).includes(item.status)) {
      openCaseCount += 1;
    }
    if (hasActiveEvidenceHold(item.preservedSnapshot)) {
      activeHoldCount += 1;
    }
    if (hasPendingAppeal(item.preservedSnapshot)) {
      pendingAppealCount += 1;
    }
  }

  const reasons: string[] = [];
  if (openCaseCount > 0) {
    reasons.push(`${openCaseCount} open research integrity case(s)`);
  }
  if (activeHoldCount > 0) {
    reasons.push(`${activeHoldCount} active evidence preservation hold(s)`);
  }
  if (pendingAppealCount > 0) {
    reasons.push(`${pendingAppealCount} pending integrity appeal(s)`);
  }
  if (disputedAttributionCount > 0) {
    reasons.push(`${disputedAttributionCount} unresolved manuscript attribution dispute(s)`);
  }
  if (mentorshipRelationshipCount > 0) {
    reasons.push(`${mentorshipRelationshipCount} recorded mentorship relationship(s)`);
  }
  if (submittedReviewCount > 0) {
    reasons.push(`${submittedReviewCount} submitted academic review(s)`);
  }
  if (recordedContributionCount > 0) {
    reasons.push(`${recordedContributionCount} recorded academic contribution(s)`);
  }
  if (finalizedAllocationCount > 0) {
    reasons.push(`${finalizedAllocationCount} finalized or pending CRediT allocation(s)`);
  }

  return {
    blocked: reasons.length > 0,
    reasons,
    openCaseCount,
    activeHoldCount,
    pendingAppealCount,
    disputedAttributionCount,
    mentorshipRelationshipCount,
    submittedReviewCount,
    recordedContributionCount,
    finalizedAllocationCount,
  };
}

/**
 * Permanently remove a project whose 30-day Trash retention window has elapsed.
 * Refuses to purge any project protected by an open integrity case, active evidence
 * preservation hold, pending appeal, or unresolved attribution dispute.
 */
export async function purgeProjectRecord(
  tx: Prisma.TransactionClient,
  projectId: string,
  actorId: string | null,
  details: Prisma.InputJsonObject = {},
) {
  const allowTestFixtureBypass =
    process.env.NODE_ENV === "test" && details.trigger === "TEST_FIXTURE_CLEANUP";
  if (!allowTestFixtureBypass) {
    const hold = await getProjectPurgeHoldStatus(tx, projectId);
    if (hold.blocked) {
      throw AppError.conflict(
        `Project permanent deletion is blocked by evidence preservation hold: ${hold.reasons.join(", ")}. Resolve all open cases and release admin holds before purging.`,
      );
    }
  }

  await tx.$executeRawUnsafe(`DELETE FROM "research_integrity_events" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "research_integrity_cases" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "research_evidence_events" WHERE "project_id" = $1::uuid`, projectId);

  // Submissions must precede manuscript_attribution_checks and manuscript_snapshots.
  await tx.$executeRawUnsafe(`DELETE FROM "submissions" WHERE "project_id" = $1::uuid`, projectId);

  await tx.$executeRawUnsafe(`DELETE FROM "manuscript_attribution_decisions" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "manuscript_attribution_checks" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "manuscript_writing_reports" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(
    `DELETE FROM "manuscript_compilations" WHERE "snapshot_id" IN (SELECT "id" FROM "manuscript_snapshots" WHERE "project_id" = $1::uuid)`,
    projectId,
  );
  await tx.$executeRawUnsafe(
    `DELETE FROM "manuscript_snapshot_assets" WHERE "snapshot_id" IN (SELECT "id" FROM "manuscript_snapshots" WHERE "project_id" = $1::uuid)`,
    projectId,
  );
  await tx.$executeRawUnsafe(`DELETE FROM "manuscript_snapshots" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(
    `DELETE FROM "manuscript_updates" WHERE "file_id" IN (SELECT mf."id" FROM "manuscript_files" mf JOIN "draft_workspaces" dw ON dw."id" = mf."workspace_id" WHERE dw."project_id" = $1::uuid)`,
    projectId,
  );
  await tx.$executeRawUnsafe(
    `DELETE FROM "draft_workspaces" SET "main_file_id" = NULL WHERE "project_id" = $1::uuid`
      .replace("DELETE FROM \"draft_workspaces\" SET", "UPDATE \"draft_workspaces\" SET"),
    projectId,
  );
  await tx.$executeRawUnsafe(
    `DELETE FROM "manuscript_files" WHERE "workspace_id" IN (SELECT "id" FROM "draft_workspaces" WHERE "project_id" = $1::uuid)`,
    projectId,
  );
  await tx.$executeRawUnsafe(`DELETE FROM "draft_workspaces" WHERE "project_id" = $1::uuid`, projectId);

  // Collaborative screening v2 + adjudication + obligations
  await tx.$executeRawUnsafe(`DELETE FROM "screening_adjudication_conflicts" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_adjudication_statements" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_adjudication_invitations" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_adjudication_cases" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(
    `DELETE FROM "screening_obligation_events" WHERE "obligation_id" IN (SELECT "id" FROM "screening_obligations" WHERE "project_id" = $1::uuid)`,
    projectId,
  );
  await tx.$executeRawUnsafe(`DELETE FROM "screening_obligations" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_ai_suggestions" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_legacy_records" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_audit" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_final_decisions" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_reviews" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_assignments" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_rounds" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "screening_settings" WHERE "project_id" = $1::uuid`, projectId);

  // Scoped mentor resource access & history
  await tx.$executeRawUnsafe(`DELETE FROM "mentor_access_events" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "mentor_agreements" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`UPDATE "mentor_feedback" SET "reply_to_id" = NULL WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "mentor_feedback" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "mentor_resource_shares" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "mentor_access" WHERE "project_id" = $1::uuid`, projectId);

  // Contribution allocations & workspace revisions (analysis sets)
  await tx.$executeRawUnsafe(`DELETE FROM "allocation_revisions" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "allocation_periods" WHERE "project_id" = $1::uuid`, projectId);
  await tx.$executeRawUnsafe(`DELETE FROM "project_workspace_revisions" WHERE "project_id" = $1::uuid`, projectId);

  await tx.auditLog.create({
    data: {
      userId: actorId,
      actionName: "PROJECT_PERMANENTLY_DELETED",
      targetTableName: "projects",
      targetRecordId: projectId,
      details,
    },
  });

  await tx.project.delete({ where: { id: projectId } });
}
