import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import type { ScreeningPhase } from "@trend/shared-types";
import type { WorkspaceContext } from "./workspace-access.js";

const FINALIZED_ROUND_STATUSES = new Set(["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"]);

export async function projectQuestionOptions(context: WorkspaceContext) {
  const plan = await context.tx.researchPlan.findUnique({ where: { projectId: context.project.id }, select: { questions: true } });
  return Array.isArray(plan?.questions) ? plan.questions.flatMap(question => {
    if (!question || typeof question !== "object" || Array.isArray(question)) return [];
    return typeof question.id === "string" && typeof question.text === "string" ? [{ id: question.id, text: question.text }] : [];
  }) : [];
}

/** Resolve question identities on the server and seal the text used in this review version. */
export async function assessmentContext(context: WorkspaceContext, input: { scope?: ScreeningPhase; fullTextReference?: string; researchQuestionIds?: string[] }, phase: ScreeningPhase, collaborative: boolean) {
  const scope = input.scope ?? phase;
  if (!collaborative && scope !== phase) throw AppError.badRequest("Phạm vi đánh giá phải đúng giai đoạn của quy trình");
  const fullTextReference = scope === "FULL_TEXT" ? input.fullTextReference?.trim() : null;
  if (scope === "FULL_TEXT" && (!fullTextReference || fullTextReference.length < 10)) throw AppError.badRequest("Ghi nguồn toàn văn đã đọc hoặc mô tả cách nhóm kiểm tra toàn văn trước khi gửi");
  const options = await projectQuestionOptions(context), ids = input.researchQuestionIds ?? [];
  if (ids.some(id => !options.some(question => question.id === id))) throw AppError.conflict("Câu hỏi nghiên cứu đã thay đổi hoặc không thuộc dự án. Kiểm tra lại trước khi lưu");
  return { scope, fullTextReference, researchQuestions: options.filter(question => ids.includes(question.id)) };
}

function parseReviewQuestions(raw: unknown): Array<{ id: string; text: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const rec = item as Record<string, unknown>;
    return typeof rec.id === "string" && typeof rec.text === "string" ? [{ id: rec.id, text: rec.text }] : [];
  });
}

function isRoundBlinded(round: { status: string; unblindedAt: Date | null; settings: unknown }): boolean {
  if (round.unblindedAt || FINALIZED_ROUND_STATUSES.has(round.status)) return false;
  const settings = round.settings && typeof round.settings === "object" && !Array.isArray(round.settings)
    ? (round.settings as Record<string, unknown>)
    : null;
  if (!settings) return false;
  return settings.reviewMode === "INDEPENDENT" || settings.blindReview === true;
}

type RoundHeader = {
  id: string;
  paperId: string;
  status: string;
  unblindedAt: Date | null;
  settings: unknown;
};

/**
 * Collect canonical ResearchPlan questions linked to each paper via blind-safe screening reviews
 * and (optionally) project evidence extractions. Never leaks unrevealed peer ballots in blind rounds.
 */
export async function collectPaperLinkedResearchQuestions(
  tx: Prisma.TransactionClient,
  projectId: string,
  paperIds: string[],
  planQuestions: Array<{ id: string; text: string }>,
  options: {
    actorId?: string;
    includeEvidence?: boolean;
    onlyCurrentPlanQuestions?: boolean;
    rounds?: RoundHeader[];
    published?: Map<string, RoundHeader>;
  } = {},
): Promise<Map<string, Array<{ id: string; text: string }>>> {
  const result = new Map<string, Array<{ id: string; text: string }>>();
  if (!paperIds.length) return result;
  const paperIdSet = new Set(paperIds);

  const rounds: RoundHeader[] = [];
  const seenRoundIds = new Set<string>();
  const addRound = (round: RoundHeader | undefined) => {
    if (!round || !paperIdSet.has(round.paperId) || seenRoundIds.has(round.id)) return;
    seenRoundIds.add(round.id);
    rounds.push(round);
  };

  if (options.rounds || options.published) {
    for (const r of options.rounds ?? []) addRound(r);
    if (options.published) {
      for (const r of options.published.values()) addRound(r);
    }
  } else if (typeof tx.screeningRound?.findMany === "function") {
    const dbRounds = await tx.screeningRound.findMany({
      where: {
        projectId,
        paperId: { in: paperIds },
        OR: [{ active: true }, { status: { in: ["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"] } }],
      },
      orderBy: [{ number: "desc" }],
      select: { id: true, paperId: true, status: true, unblindedAt: true, settings: true, active: true },
    });
    const activeSeen = new Set<string>();
    const finalizedSeen = new Set<string>();
    for (const r of dbRounds) {
      if (r.active && !activeSeen.has(r.paperId)) {
        activeSeen.add(r.paperId);
        addRound(r);
      } else if (FINALIZED_ROUND_STATUSES.has(r.status) && !finalizedSeen.has(r.paperId)) {
        finalizedSeen.add(r.paperId);
        addRound(r);
      }
    }
  }

  const byPaper = new Map<string, Map<string, string>>();
  const recordQuestion = (paperId: string, id: string, text: string) => {
    let map = byPaper.get(paperId);
    if (!map) {
      map = new Map<string, string>();
      byPaper.set(paperId, map);
    }
    if (!map.has(id)) map.set(id, text);
  };

  const roundById = new Map(rounds.map(r => [r.id, r]));
  if (rounds.length && typeof tx.screeningAssignment?.findMany === "function" && typeof tx.screeningReview?.findMany === "function") {
    const assignments = await tx.screeningAssignment.findMany({
      where: { projectId, roundId: { in: rounds.map(r => r.id) }, active: true, submittedAt: { not: null } },
      select: { id: true, roundId: true, reviewerId: true, revision: true },
    });
    const visibleAssignments = assignments.filter(assignment => {
      const round = roundById.get(assignment.roundId);
      if (!round) return false;
      if (!isRoundBlinded(round)) return true;
      return Boolean(options.actorId && assignment.reviewerId === options.actorId);
    });
    if (visibleAssignments.length) {
      const assignmentMap = new Map(visibleAssignments.map(a => [a.id, a]));
      const reviews = await tx.screeningReview.findMany({
        where: { projectId, assignmentId: { in: visibleAssignments.map(a => a.id) } },
        select: { assignmentId: true, revision: true, researchQuestions: true },
      });
      for (const review of reviews) {
        const assignment = assignmentMap.get(review.assignmentId);
        if (!assignment || review.revision !== assignment.revision) continue;
        const round = roundById.get(assignment.roundId);
        if (!round) continue;
        for (const q of parseReviewQuestions(review.researchQuestions)) {
          recordQuestion(round.paperId, q.id, q.text);
        }
      }
    }
  }

  const planById = new Map(planQuestions.map(q => [q.id, q.text]));
  if (options.includeEvidence !== false && planQuestions.length && typeof tx.projectEvidenceItem?.findMany === "function") {
    const evidenceRows = await tx.projectEvidenceItem.findMany({
      where: { projectId, paperId: { in: paperIds }, reviewState: { not: "REJECTED" } },
      select: { paperId: true, sourceSnapshot: true },
    });
    for (const row of evidenceRows) {
      const snap = row.sourceSnapshot && typeof row.sourceSnapshot === "object" && !Array.isArray(row.sourceSnapshot)
        ? (row.sourceSnapshot as Record<string, unknown>)
        : null;
      const ids = Array.isArray(snap?.questionIds) ? snap.questionIds : [];
      for (const id of ids) {
        if (typeof id === "string" && planById.has(id)) {
          recordQuestion(row.paperId, id, planById.get(id)!);
        }
      }
    }
  }

  for (const paperId of paperIds) {
    const found = byPaper.get(paperId);
    if (!found || found.size === 0) continue;
    const ordered: Array<{ id: string; text: string }> = [];
    for (const q of planQuestions) {
      if (found.has(q.id)) ordered.push({ id: q.id, text: q.text });
    }
    if (!options.onlyCurrentPlanQuestions) {
      for (const [id, text] of found.entries()) {
        if (!planById.has(id)) ordered.push({ id, text });
      }
    }
    if (ordered.length) result.set(paperId, ordered);
  }

  return result;
}

export function meaningfulLegacyScreening(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Boolean(record.screenedAt || record.screenedById || record.inclusionReason || record.exclusionReason || record.exclusionNote || typeof record.status === "string" && record.status !== "UNDECIDED");
}
