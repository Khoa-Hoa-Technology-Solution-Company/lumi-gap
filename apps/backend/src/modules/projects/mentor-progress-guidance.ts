import type {
  MentorGuidanceIntent,
  MentorResourceKind,
  MentorTaskResultReport,
  ProgressMetricsCounts,
  ProgressMetricsPreview,
  ProgressMetricsSnapshot,
  ProgressPeriodPreset,
  ProgressPeriodSpec,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import type { WorkspaceDb } from "./workspace-access.js";

export interface ProgressMetricsWindowInput {
  preset: ProgressPeriodPreset;
  from?: string;
  to?: string;
  accessId?: string;
}

const DAY_MS = 86_400_000;

type ResolvedProgressPeriod = ProgressPeriodSpec & { from: string; to: string };
type ResolvedProgressSnapshot = ProgressMetricsSnapshot & { period: ResolvedProgressPeriod };

async function findLastCheckInAt(tx: WorkspaceDb, projectId: string, accessId?: string): Promise<Date | null> {
  const accessClause = accessId ? Prisma.sql`AND f.access_id = ${accessId}::uuid` : Prisma.empty;
  const rows = await tx.$queryRaw<Array<{ created_at: Date }>>`
    SELECT f.created_at
    FROM mentor_feedback f
    JOIN mentor_access_events e
      ON e.access_id = f.access_id
      AND e.project_id = f.project_id
      AND e.type = 'FEEDBACK_CREATED'
      AND e.details->>'feedbackId' = f.id::text
    WHERE f.project_id = ${projectId}::uuid
      ${accessClause}
      AND f.reply_to_id IS NULL
      AND e.details->'guidance'->>'type' = 'CHECK_IN'
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT 1
  `;
  return rows[0]?.created_at ?? null;
}

export async function computeProjectProgressSnapshot(
  tx: WorkspaceDb,
  projectId: string,
  projectCreatedAt: Date,
  input: ProgressMetricsWindowInput,
): Promise<{ snapshot: ResolvedProgressSnapshot; lastCheckInAt: string | null }> {
  const now = new Date();
  const to = input.preset === "CUSTOM" && input.to ? new Date(input.to) : now;
  const lastCheckInDate = await findLastCheckInAt(tx, projectId, input.accessId);

  let from: Date;
  if (input.preset === "CUSTOM" && input.from) {
    from = new Date(input.from);
  } else if (input.preset === "7D") {
    from = new Date(to.getTime() - 7 * DAY_MS);
  } else if (input.preset === "14D") {
    from = new Date(to.getTime() - 14 * DAY_MS);
  } else if (input.preset === "30D") {
    from = new Date(to.getTime() - 30 * DAY_MS);
  } else {
    // SINCE_LAST: from the previous check-in if one exists, otherwise since project creation.
    from = lastCheckInDate ?? projectCreatedAt;
  }

  if (from.getTime() > to.getTime()) {
    from = new Date(to.getTime());
  }

  const [
    tasksCompletedPeriod,
    tasksCompletedCum,
    tasksInProgressPeriod,
    tasksInProgressCum,
    tasksBlockedPeriod,
    tasksBlockedCum,
    milestonesCompletedPeriod,
    milestonesCompletedCum,
    milestonesTotalPeriod,
    milestonesTotalCum,
    papersPeriodRows,
    papersCumRows,
    evidencePeriodRows,
    evidenceCumRows,
    gapsPeriod,
    gapsCum,
    manuscriptSnapshotsPeriod,
    manuscriptSnapshotsCum,
    draftsPeriod,
    draftsCum,
  ] = await Promise.all([
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "DONE", completedAt: { gte: from, lte: to } } }),
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "DONE" } }),
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "IN_PROGRESS", updatedAt: { gte: from, lte: to } } }),
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "IN_PROGRESS" } }),
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "BLOCKED", updatedAt: { gte: from, lte: to } } }),
    tx.projectTask.count({ where: { projectId, deletedAt: null, status: "BLOCKED" } }),
    tx.projectMilestone.count({ where: { projectId, status: "COMPLETE", updatedAt: { gte: from, lte: to } } }),
    tx.projectMilestone.count({ where: { projectId, status: "COMPLETE" } }),
    tx.projectMilestone.count({ where: { projectId, createdAt: { gte: from, lte: to } } }),
    tx.projectMilestone.count({ where: { projectId } }),
    tx.$queryRaw<Array<{ screened: bigint; included: bigint; added: bigint }>>`
      SELECT
        COUNT(*) FILTER (WHERE screening_status <> 'UNDECIDED' AND COALESCE(screened_at, updated_at) >= ${from} AND COALESCE(screened_at, updated_at) <= ${to}) AS screened,
        COUNT(*) FILTER (WHERE screening_status = 'INCLUDED' AND COALESCE(screened_at, updated_at) >= ${from} AND COALESCE(screened_at, updated_at) <= ${to}) AS included,
        COUNT(*) FILTER (WHERE created_at >= ${from} AND created_at <= ${to}) AS added
      FROM project_papers
      WHERE project_id = ${projectId}::uuid
    `,
    tx.$queryRaw<Array<{ screened: bigint; included: bigint; total: bigint }>>`
      SELECT
        COUNT(*) FILTER (WHERE screening_status <> 'UNDECIDED') AS screened,
        COUNT(*) FILTER (WHERE screening_status = 'INCLUDED') AS included,
        COUNT(*) AS total
      FROM project_papers
      WHERE project_id = ${projectId}::uuid
    `,
    tx.$queryRaw<Array<{ n: bigint }>>`
      SELECT
        (SELECT count(*) FROM project_evidence_items WHERE project_id = ${projectId}::uuid AND created_at >= ${from} AND created_at <= ${to}) +
        (SELECT count(*) FROM gap_evidence_records e JOIN research_gaps g ON g.id = e.gap_id WHERE g.project_id = ${projectId}::uuid AND e.evidence_item_id IS NULL AND e.created_at >= ${from} AND e.created_at <= ${to})
      AS n
    `,
    tx.$queryRaw<Array<{ n: bigint }>>`
      SELECT
        (SELECT count(*) FROM project_evidence_items WHERE project_id = ${projectId}::uuid) +
        (SELECT count(*) FROM gap_evidence_records e JOIN research_gaps g ON g.id = e.gap_id WHERE g.project_id = ${projectId}::uuid AND e.evidence_item_id IS NULL)
      AS n
    `,
    tx.researchGap.count({ where: { projectId, createdAt: { gte: from, lte: to } } }),
    tx.researchGap.count({ where: { projectId } }),
    tx.manuscriptSnapshot.count({ where: { projectId, createdAt: { gte: from, lte: to } } }),
    tx.manuscriptSnapshot.count({ where: { projectId } }),
    tx.draftWorkspace.count({ where: { projectId, writingMode: "LATEX", deletedAt: null, updatedAt: { gte: from, lte: to } } }),
    tx.draftWorkspace.count({ where: { projectId, writingMode: "LATEX", deletedAt: null } }),
  ]);

  const inPeriod: ProgressMetricsCounts = {
    tasksCompleted: tasksCompletedPeriod,
    tasksInProgress: tasksInProgressPeriod,
    tasksBlocked: tasksBlockedPeriod,
    milestonesCompleted: milestonesCompletedPeriod,
    milestonesTotal: milestonesTotalPeriod,
    papersScreened: Number(papersPeriodRows[0]?.screened ?? 0),
    papersIncluded: Number(papersPeriodRows[0]?.included ?? 0),
    papersTotal: Number(papersPeriodRows[0]?.added ?? 0),
    evidenceCount: Number(evidencePeriodRows[0]?.n ?? 0),
    gapsCount: gapsPeriod,
    manuscriptUpdates: manuscriptSnapshotsPeriod + draftsPeriod,
  };

  const cumulative: ProgressMetricsCounts = {
    tasksCompleted: tasksCompletedCum,
    tasksInProgress: tasksInProgressCum,
    tasksBlocked: tasksBlockedCum,
    milestonesCompleted: milestonesCompletedCum,
    milestonesTotal: milestonesTotalCum,
    papersScreened: Number(papersCumRows[0]?.screened ?? 0),
    papersIncluded: Number(papersCumRows[0]?.included ?? 0),
    papersTotal: Number(papersCumRows[0]?.total ?? 0),
    evidenceCount: Number(evidenceCumRows[0]?.n ?? 0),
    gapsCount: gapsCum,
    manuscriptUpdates: manuscriptSnapshotsCum + draftsCum,
  };

  const period: ResolvedProgressPeriod = {
    preset: input.preset,
    from: from.toISOString(),
    to: to.toISOString(),
    previousCheckInAt: lastCheckInDate?.toISOString() ?? null,
  };

  const computedAt = now.toISOString();
  return {
    snapshot: { period, inPeriod, cumulative, computedAt },
    lastCheckInAt: lastCheckInDate?.toISOString() ?? null,
  };
}

export async function buildProgressMetricsPreview(
  tx: WorkspaceDb,
  projectId: string,
  projectCreatedAt: Date,
  input: ProgressMetricsWindowInput,
  options: { canReadShare?: (share: { kind: string; accessMode?: string | null }) => boolean } = {},
): Promise<ProgressMetricsPreview> {
  const { snapshot, lastCheckInAt } = await computeProjectProgressSnapshot(tx, projectId, projectCreatedAt, input);
  const [rawShares, recentTasks] = await Promise.all([
    input.accessId
      ? tx.mentorResourceShare.findMany({
          where: { projectId, accessId: input.accessId, revokedAt: null },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 30,
          select: { id: true, kind: true, resourceId: true, title: true, accessMode: true },
        })
      : Promise.resolve([]),
    tx.projectTask.findMany({
      where: {
        projectId,
        deletedAt: null,
        OR: [
          { status: "DONE", completedAt: { gte: new Date(snapshot.period.from), lte: new Date(snapshot.period.to) } },
          { status: "BLOCKED" },
        ],
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 8,
      select: { id: true, title: true, status: true, completedAt: true, blockedReason: true },
    }),
  ]);
  const shares = options.canReadShare ? rawShares.filter(s => options.canReadShare!(s)) : rawShares;

  return {
    period: snapshot.period,
    inPeriod: snapshot.inPeriod,
    cumulative: snapshot.cumulative,
    computedAt: snapshot.computedAt,
    lastCheckInAt,
    shareableEvidence: shares.map(s => ({
      shareId: s.id,
      kind: s.kind as MentorResourceKind,
      resourceId: s.resourceId,
      title: s.title,
    })),
    recentTasks: recentTasks.map(task => ({
      id: task.id,
      title: task.title,
      status: task.status as "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE",
      completedAt: task.completedAt?.toISOString() ?? null,
      ...(task.blockedReason ? { blockedReason: task.blockedReason } : {}),
    })),
  };
}

/**
 * Strips server-computed immutable snapshot metadata (metrics, provenance, sourceReportTitle)
 * so idempotent clientKey retries match the client's original guidance payload accurately.
 */
export function stripServerGuidanceFields(guidance: unknown): unknown {
  if (!guidance || typeof guidance !== "object") return guidance ?? null;
  const g = guidance as Record<string, unknown>;
  const out: Record<string, unknown> = { ...g };
  if (out.checkIn && typeof out.checkIn === "object") {
    const checkIn = { ...(out.checkIn as Record<string, unknown>) };
    delete checkIn.metrics;
    delete checkIn.provenance;
    if (checkIn.period && typeof checkIn.period === "object") {
      const p = checkIn.period as Record<string, unknown>;
      checkIn.period = p.preset === "CUSTOM"
        ? { preset: "CUSTOM", ...(p.from !== undefined ? { from: p.from } : {}), ...(p.to !== undefined ? { to: p.to } : {}) }
        : { preset: p.preset };
    }
    out.checkIn = checkIn;
  }
  if (out.taskProposal && typeof out.taskProposal === "object") {
    const tp = { ...(out.taskProposal as Record<string, unknown>) };
    delete tp.sourceReportTitle;
    out.taskProposal = tp;
  }
  return out;
}

/**
 * Safely hydrates a stored guidance payload from FEEDBACK_CREATED event details,
 * preserving server-computed checkIn.metrics, checkIn.provenance, and taskProposal.sourceReportTitle.
 */
export function parseStoredGuidance(raw: unknown): MentorGuidanceIntent | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  if (g.type !== "QUESTION" && g.type !== "SUGGESTION" && g.type !== "CHECK_IN") return null;
  if (typeof g.title !== "string" || typeof g.responseRequested !== "boolean") return null;
  return raw as MentorGuidanceIntent;
}

export function parseStoredResultReport(raw: unknown): MentorTaskResultReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.taskId !== "string" || typeof r.taskTitle !== "string" || typeof r.summary !== "string") return null;
  return raw as MentorTaskResultReport;
}
