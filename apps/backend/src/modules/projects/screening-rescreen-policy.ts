import type {
  ScreeningPhase,
  ScreeningRescreenProposal,
  ScreeningRescreenReasonCategory,
  ScreeningRescreenRestrictionReason,
} from "@trend/shared-types";
import type { ScreeningRound } from "../../generated/prisma/client.js";
import { batchProjectManuscriptUsage } from "../workspaces/manuscript-citation-usage.js";
import type { WorkspaceContext } from "./workspace-access.js";

/** Reviewers may directly re-open a recently finalized round within 48h if never re-screened and not used downstream. */
export const REVIEWER_SELF_RESCREEN_WINDOW_HOURS = 48;

export const RESCREEN_PROPOSAL_CREATED_AUDIT = "RESCREEN_PROPOSAL_CREATED";
export const RESCREEN_PROPOSAL_APPROVED_AUDIT = "RESCREEN_PROPOSAL_APPROVED";
export const RESCREEN_PROPOSAL_DECLINED_AUDIT = "RESCREEN_PROPOSAL_DECLINED";

export interface RescreenRestrictionInputs {
  roundNumber: number;
  priorRescreenCount: number;
  downstreamUsed: boolean;
  finalizedAt: Date | null;
  now?: Date;
}

export interface RescreenGovernanceDecision {
  restrictionReasons: ScreeningRescreenRestrictionReason[];
  canDirectRescreen: boolean;
  canProposeRescreen: boolean;
}

export function evaluateRescreenRestrictions(
  input: RescreenRestrictionInputs
): ScreeningRescreenRestrictionReason[] {
  const now = input.now ?? new Date();
  const reasons: ScreeningRescreenRestrictionReason[] = [];
  if (input.roundNumber > 1 || input.priorRescreenCount > 0) {
    reasons.push("ALREADY_RESCREENED");
  }
  if (input.downstreamUsed) {
    reasons.push("USED_DOWNSTREAM");
  }
  if (
    input.finalizedAt &&
    now.getTime() - input.finalizedAt.getTime() > REVIEWER_SELF_RESCREEN_WINDOW_HOURS * 3600000
  ) {
    reasons.push("WINDOW_EXPIRED");
  }
  return reasons;
}

export function describeRescreenRestrictions(reasons: ScreeningRescreenRestrictionReason[]): string {
  const parts: string[] = [];
  if (reasons.includes("ALREADY_RESCREENED")) {
    parts.push("bài đã từng mở đánh giá lại trước đó");
  }
  if (reasons.includes("USED_DOWNSTREAM")) {
    parts.push("bài đã được sử dụng trong trích xuất minh chứng, tổng hợp hoặc bản thảo");
  }
  if (reasons.includes("WINDOW_EXPIRED")) {
    parts.push(`đã quá ${REVIEWER_SELF_RESCREEN_WINDOW_HOURS} giờ kể từ khi chốt kết quả`);
  }
  return parts.join("; ");
}

/**
 * Checks whether a paper is already referenced by downstream project artifacts:
 * evidence items, research gap evidence links, analysis sets, accepted syntheses, or manuscript citations.
 */
export async function isPaperUsedDownstream(
  c: WorkspaceContext,
  paperId: string
): Promise<boolean> {
  if (typeof c.tx.projectEvidenceItem?.count === "function") {
    const evidenceCount = await c.tx.projectEvidenceItem.count({
      where: { projectId: c.project.id, paperId },
    });
    if (evidenceCount > 0) return true;
  }

  if (
    typeof c.tx.researchGap?.findMany === "function" &&
    typeof c.tx.gapEvidenceRecord?.count === "function"
  ) {
    const gaps = await c.tx.researchGap.findMany({
      where: { projectId: c.project.id },
      select: { id: true },
      take: 200,
    });
    if (gaps.length > 0) {
      const gapLinkCount = await c.tx.gapEvidenceRecord.count({
        where: { paperId, gapId: { in: gaps.map(g => g.id) } },
      });
      if (gapLinkCount > 0) return true;
    }
  }

  if (typeof c.tx.projectWorkspaceRevision?.findMany === "function") {
    const revisions = await c.tx.projectWorkspaceRevision.findMany({
      where: {
        projectId: c.project.id,
        entityKind: { in: ["ANALYSIS_SET", "SYNTHESIS"] },
      },
      select: { entityKind: true, snapshot: true },
      take: 150,
    });
    for (const rev of revisions) {
      const snap = rev.snapshot as {
        status?: string;
        sources?: Array<{ id?: string; paperId?: string }>;
      } | null;
      if (rev.entityKind === "SYNTHESIS" && snap?.status !== "ACCEPTED") continue;
      for (const src of snap?.sources ?? []) {
        const pid = src.paperId ?? src.id;
        if (pid === paperId) return true;
      }
    }
  }

  if (typeof c.tx.paper?.findUnique === "function") {
    const paper = await c.tx.paper.findUnique({
      where: { id: paperId },
      select: { id: true, publicationYear: true },
    });
    if (paper) {
      const authors =
        typeof c.tx.paperAuthor?.findMany === "function"
          ? await c.tx.paperAuthor.findMany({
              where: { paperId },
              orderBy: { position: "asc" },
              select: { displayName: true },
            })
          : [];
      const manuscriptUsage = await batchProjectManuscriptUsage(c, [
        { id: paper.id, publicationYear: paper.publicationYear, authors: authors.map(a => a.displayName) },
      ]).catch(() => new Map());
      const usage = manuscriptUsage.get(paperId);
      if (usage && (usage.manuscriptCitationCount > 0 || usage.bibliographyManuscriptCount > 0)) {
        return true;
      }
    }
  }

  return false;
}

export async function evaluateRescreenGovernance(
  c: WorkspaceContext,
  row: Pick<ScreeningRound, "id" | "paperId" | "number" | "status" | "unblindedAt" | "createdAt"> & Partial<Pick<ScreeningRound, "phase">>,
  finalDecisionCreatedAt: Date | null,
  isOwner: boolean,
  isAssignedReviewer: boolean,
  now = new Date()
): Promise<RescreenGovernanceDecision> {
  if (!isOwner && !isAssignedReviewer) {
    return { restrictionReasons: [], canDirectRescreen: false, canProposeRescreen: false };
  }

  let priorRescreenCount = 0;
  const firstFullTextStage = row.number === 2 && row.phase === "FULL_TEXT";
  if ((row.number <= 1 || firstFullTextStage) && typeof c.tx.screeningRound?.findMany === "function") {
    const paperRounds = await c.tx.screeningRound.findMany({
      where: { projectId: c.project.id, paperId: row.paperId },
      select: { id: true },
    });
    if (paperRounds.length > 0 && typeof c.tx.screeningAudit?.count === "function") {
      priorRescreenCount = await c.tx.screeningAudit.count({
        where: {
          projectId: c.project.id,
          roundId: { in: paperRounds.map(r => r.id) },
          type: "RESCREENING_STARTED",
        },
      });
    }
  }

  let finalizedAt = finalDecisionCreatedAt;
  if (!finalizedAt && row.status === "CLOSED_UNRESOLVED" && typeof c.tx.screeningAudit?.findFirst === "function") {
    const closedAudit = await c.tx.screeningAudit.findFirst({
      where: { projectId: c.project.id, roundId: row.id, type: "ROUND_CLOSED_UNRESOLVED" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    finalizedAt = closedAudit?.createdAt ?? row.unblindedAt ?? row.createdAt;
  } else if (!finalizedAt) {
    finalizedAt = row.unblindedAt ?? row.createdAt;
  }

  const downstreamUsed = await isPaperUsedDownstream(c, row.paperId);
  const restrictionReasons = evaluateRescreenRestrictions({
    roundNumber: firstFullTextStage ? 1 : row.number,
    priorRescreenCount,
    downstreamUsed,
    finalizedAt,
    now,
  });

  if (isOwner) {
    return {
      restrictionReasons,
      canDirectRescreen: true,
      canProposeRescreen: false,
    };
  }

  const canDirectRescreen = restrictionReasons.length === 0;
  return {
    restrictionReasons,
    canDirectRescreen,
    canProposeRescreen: !canDirectRescreen,
  };
}

function parseProposalDetails(details: unknown): {
  proposalId: string;
  paperId: string;
  reasonCategory: ScreeningRescreenReasonCategory;
  reason: string;
  targetPhase?: ScreeningPhase;
  restrictionReasons: ScreeningRescreenRestrictionReason[];
} | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const d = details as Record<string, unknown>;
  if (typeof d.proposalId !== "string" || typeof d.reason !== "string") return null;
  const rawReasons = Array.isArray(d.restrictionReasons) ? d.restrictionReasons : [];
  const restrictionReasons = rawReasons.filter(
    (r): r is ScreeningRescreenRestrictionReason =>
      r === "ALREADY_RESCREENED" || r === "USED_DOWNSTREAM" || r === "WINDOW_EXPIRED"
  );
  const rawCat = typeof d.reasonCategory === "string" ? d.reasonCategory : "OTHER";
  const reasonCategory: ScreeningRescreenReasonCategory =
    rawCat === "NEW_INFORMATION" || rawCat === "PREVIOUS_DECISION_ERROR" || rawCat === "CRITERIA_CHANGED"
      ? rawCat
      : "OTHER";
  const targetPhase: ScreeningPhase | undefined =
    d.targetPhase === "TITLE_ABSTRACT" || d.targetPhase === "FULL_TEXT" ? d.targetPhase : undefined;
  return {
    proposalId: d.proposalId,
    paperId: typeof d.paperId === "string" ? d.paperId : "",
    reasonCategory,
    reason: d.reason,
    targetPhase,
    restrictionReasons,
  };
}

export async function loadPendingRescreenProposal(
  c: WorkspaceContext,
  roundId: string,
  paperId?: string
): Promise<ScreeningRescreenProposal | null> {
  if (typeof c.tx.screeningAudit?.findMany !== "function") return null;
  const audits = await c.tx.screeningAudit.findMany({
    where: {
      projectId: c.project.id,
      roundId,
      type: {
        in: [
          RESCREEN_PROPOSAL_CREATED_AUDIT,
          RESCREEN_PROPOSAL_APPROVED_AUDIT,
          RESCREEN_PROPOSAL_DECLINED_AUDIT,
        ],
      },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!audits.length) return null;

  const resolvedIds = new Set<string>();
  for (const a of audits) {
    if (a.type === RESCREEN_PROPOSAL_APPROVED_AUDIT || a.type === RESCREEN_PROPOSAL_DECLINED_AUDIT) {
      const d = a.details as Record<string, unknown> | null;
      if (typeof d?.proposalId === "string") resolvedIds.add(d.proposalId);
    }
  }

  for (const a of audits) {
    if (a.type !== RESCREEN_PROPOSAL_CREATED_AUDIT) continue;
    const parsed = parseProposalDetails(a.details);
    if (!parsed || resolvedIds.has(parsed.proposalId)) continue;
    const user =
      typeof c.tx.user?.findUnique === "function"
        ? await c.tx.user.findUnique({ where: { id: a.actorId }, select: { fullName: true } })
        : null;
    return {
      id: parsed.proposalId,
      roundId,
      paperId: parsed.paperId || paperId || "",
      targetPhase: parsed.targetPhase,
      reasonCategory: parsed.reasonCategory,
      reason: parsed.reason,
      restrictionReasons: parsed.restrictionReasons,
      proposedById: a.actorId,
      proposedByName: user?.fullName || "Thành viên",
      proposedAt: a.createdAt.toISOString(),
      status: "PENDING",
    };
  }

  return null;
}

export async function listPendingRescreenProposals(
  c: WorkspaceContext
): Promise<ScreeningRescreenProposal[]> {
  if (typeof c.tx.screeningRound?.findMany !== "function" || typeof c.tx.screeningAudit?.findMany !== "function") {
    return [];
  }
  const terminalRounds = await c.tx.screeningRound.findMany({
    where: {
      projectId: c.project.id,
      active: true,
      status: { in: ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "WAITING_FULLTEXT"] },
    },
    select: { id: true, paperId: true, number: true, phase: true },
  });
  if (!terminalRounds.length) return [];

  const roundIds = terminalRounds.map(r => r.id);
  const audits = await c.tx.screeningAudit.findMany({
    where: {
      projectId: c.project.id,
      roundId: { in: roundIds },
      type: {
        in: [
          RESCREEN_PROPOSAL_CREATED_AUDIT,
          RESCREEN_PROPOSAL_APPROVED_AUDIT,
          RESCREEN_PROPOSAL_DECLINED_AUDIT,
        ],
      },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!audits.length) return [];

  const resolvedIds = new Set<string>();
  for (const a of audits) {
    if (a.type === RESCREEN_PROPOSAL_APPROVED_AUDIT || a.type === RESCREEN_PROPOSAL_DECLINED_AUDIT) {
      const d = a.details as Record<string, unknown> | null;
      if (typeof d?.proposalId === "string") resolvedIds.add(d.proposalId);
    }
  }

  const roundMap = new Map(terminalRounds.map(r => [r.id, r]));
  const rawPending: Array<{
    audit: (typeof audits)[number];
    parsed: NonNullable<ReturnType<typeof parseProposalDetails>>;
    round: (typeof terminalRounds)[number];
  }> = [];
  const seenRoundIds = new Set<string>();

  for (const a of audits) {
    if (a.type !== RESCREEN_PROPOSAL_CREATED_AUDIT || !a.roundId) continue;
    if (seenRoundIds.has(a.roundId)) continue;
    const parsed = parseProposalDetails(a.details);
    const round = roundMap.get(a.roundId);
    if (!parsed || !round || resolvedIds.has(parsed.proposalId)) continue;
    if (c.role !== "OWNER" && a.actorId !== c.actorId) continue;
    seenRoundIds.add(a.roundId);
    rawPending.push({ audit: a, parsed, round });
  }

  if (!rawPending.length) return [];

  const [papers, users] = await Promise.all([
    c.tx.paper.findMany({
      where: { id: { in: [...new Set(rawPending.map(x => x.round.paperId))] } },
      select: { id: true, title: true },
    }),
    c.tx.user.findMany({
      where: { id: { in: [...new Set(rawPending.map(x => x.audit.actorId))] } },
      select: { id: true, fullName: true },
    }),
  ]);
  const paperMap = new Map(papers.map(p => [p.id, p.title]));
  const userMap = new Map(users.map(u => [u.id, u.fullName]));

  return rawPending.map(({ audit, parsed, round }) => ({
    id: parsed.proposalId,
    roundId: round.id,
    paperId: round.paperId,
    paperTitle: paperMap.get(round.paperId) || "Bài báo",
    roundNumber: round.number,
    phase: round.phase as ScreeningPhase,
    targetPhase: parsed.targetPhase,
    reasonCategory: parsed.reasonCategory,
    reason: parsed.reason,
    restrictionReasons: parsed.restrictionReasons,
    proposedById: audit.actorId,
    proposedByName: userMap.get(audit.actorId) || "Thành viên",
    proposedAt: audit.createdAt.toISOString(),
    status: "PENDING" as const,
  }));
}
