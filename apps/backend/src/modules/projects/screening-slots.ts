import type { ScreeningRound, ScreeningAssignment } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { type WorkspaceContext } from "./workspace-access.js";
import { screeningPeople } from "./screening-assignments.js";

export const CLAIM_HOURS = 24; // Standard queue lease window (24h).
export const CLAIM_GRACE_HOURS = 12; // Grace window after dueAt before auto-release back to queue (total 36h).
export const MAX_ACTIVE_QUEUE_CLAIMS = 5; // Max simultaneous unfinished timed queue claims per reviewer per project.
export const MAX_CLAIM_EXTENSIONS = 1; // Max +24h extensions per active timed lease/assignment.

type LeaseAuditRow = { roundId: string | null; actorId: string; type: string; details: unknown };

/**
 * Counts how many LEASE_EXTENDED audits occurred since the reviewer's most recent
 * claim/assignment/release/expiry boundary for each round.
 */
export function countLeaseExtensionsFromAudits(
  audits: LeaseAuditRow[],
  roundId: string,
  reviewerId: string
): number {
  let count = 0;
  for (const audit of audits) {
    if (audit.roundId !== roundId) continue;
    if (audit.type === "LEASE_EXTENDED" && audit.actorId === reviewerId) {
      count++;
      continue;
    }
    const details = (audit.details ?? null) as Record<string, unknown> | null;
    if (audit.type === "ROUND_RELEASED" && audit.actorId === reviewerId) break;
    if ((audit.type === "ROUND_CLAIMED" || audit.type === "NEXT_ROUND_CLAIMED") && audit.actorId === reviewerId && details?.alreadyHeld !== true) {
      break;
    }
    if (audit.type === "CLAIM_EXPIRED" && details?.reviewerId === reviewerId) {
      break;
    }
    if (audit.type === "ASSIGNED" && Array.isArray(details?.reviewerIds) && details.reviewerIds.includes(reviewerId)) {
      break;
    }
  }
  return count;
}

export async function countClaimExtensionsByRound(
  c: WorkspaceContext,
  roundIds: string[],
  reviewerIds: string[]
): Promise<Map<string, number>> {
  const uniqueRounds = [...new Set(roundIds)];
  const uniqueReviewers = [...new Set(reviewerIds)];
  const result = new Map<string, number>();
  if (!uniqueRounds.length || !uniqueReviewers.length) return result;
  const audits = await c.tx.screeningAudit.findMany({
    where: {
      projectId: c.project.id,
      roundId: { in: uniqueRounds },
      type: { in: ["LEASE_EXTENDED", "ROUND_CLAIMED", "NEXT_ROUND_CLAIMED", "ROUND_RELEASED", "CLAIM_EXPIRED", "ASSIGNED"] },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { roundId: true, actorId: true, type: true, details: true },
  });
  for (const roundId of uniqueRounds) {
    for (const reviewerId of uniqueReviewers) {
      result.set(`${roundId}:${reviewerId}`, countLeaseExtensionsFromAudits(audits, roundId, reviewerId));
    }
  }
  return result;
}

export async function countClaimExtensions(
  c: WorkspaceContext,
  roundId: string,
  reviewerId = c.actorId
): Promise<number> {
  const counts = await countClaimExtensionsByRound(c, [roundId], [reviewerId]);
  return counts.get(`${roundId}:${reviewerId}`) ?? 0;
}

export function claimGraceEndsAt(dueAt: Date | null | undefined): Date | null {
  return dueAt ? new Date(dueAt.getTime() + CLAIM_GRACE_HOURS * 3600000) : null;
}

export function isClaimGraceExpired(
  a: Pick<ScreeningAssignment, "submittedAt" | "dueAt" | "active">,
  now = new Date()
): boolean {
  if (!a.active || a.submittedAt || !a.dueAt) return false;
  return a.dueAt.getTime() + CLAIM_GRACE_HOURS * 3600000 <= now.getTime();
}

export function occupiedScreeningSlot(
  a: Pick<ScreeningAssignment, "submittedAt" | "dueAt" | "active">,
  now = new Date()
) {
  return a.active && !isClaimGraceExpired(a, now);
}

export function assertScreeningCapacity(round: Pick<ScreeningRound, "legacyNeedsAudit" | "settings">) {
  const s = round.settings as { reviewMode?: string; requiredReviewers?: number };
  if (round.legacyNeedsAudit || s.reviewMode !== "COLLABORATIVE" &&
      (s.reviewMode === "SIMPLE" ? s.requiredReviewers !== 1 : s.requiredReviewers !== 2)) {
    throw AppError.conflict("Cần rà soát dữ liệu cũ. Chủ dự án cần xác nhận mở vòng mới; các phiếu và quyết định cũ được giữ trong lịch sử");
  }
}

/**
 * Count active unfinished timed queue claims held by a reviewer in this project.
 * Indefinite manual assignments (dueAt === null) and submitted reviews do not count toward the queue claim cap.
 */
export async function countActiveTimedQueueClaims(
  c: WorkspaceContext,
  reviewerId = c.actorId,
  now = new Date(),
  excludeRoundId?: string
): Promise<number> {
  const activeTimed = await c.tx.screeningAssignment.findMany({
    where: {
      projectId: c.project.id,
      reviewerId,
      active: true,
      submittedAt: null,
      dueAt: { not: null },
      ...(excludeRoundId ? { roundId: { not: excludeRoundId } } : {}),
    },
    select: { id: true, roundId: true, active: true, submittedAt: true, dueAt: true },
  });
  const liveClaims = activeTimed.filter(a => occupiedScreeningSlot(a, now));
  if (!liveClaims.length) return 0;
  const openRounds = await c.tx.screeningRound.findMany({
    where: {
      projectId: c.project.id,
      id: { in: liveClaims.map(a => a.roundId) },
      active: true,
      legacyNeedsAudit: false,
      unblindedAt: null,
      status: { in: ["NOT_REVIEWED", "IN_REVIEW"] },
    },
    select: { id: true },
  });
  const openIds = new Set(openRounds.map(r => r.id));
  return liveClaims.filter(a => openIds.has(a.roundId)).length;
}

/**
 * Auto-releases unfinished timed queue slots whose 12-hour grace period after dueAt has elapsed.
 * Indefinite manual assignments (dueAt === null) and submitted reviews are never expired.
 * Safe and idempotent under concurrent calls via conditional updateMany.
 */
export async function expireScreeningClaims(c: WorkspaceContext, now = new Date()): Promise<number> {
  const graceCutoff = new Date(now.getTime() - CLAIM_GRACE_HOURS * 3600000);
  const candidates = await c.tx.screeningAssignment.findMany({
    where: {
      projectId: c.project.id,
      active: true,
      submittedAt: null,
      dueAt: { not: null, lte: graceCutoff },
    },
    select: { id: true, roundId: true, reviewerId: true, dueAt: true, revision: true },
  });
  if (!candidates.length) return 0;

  const rounds = await c.tx.screeningRound.findMany({
    where: {
      projectId: c.project.id,
      id: { in: [...new Set(candidates.map(a => a.roundId))] },
      active: true,
      unblindedAt: null,
      status: { in: ["NOT_REVIEWED", "IN_REVIEW"] },
    },
    select: { id: true, paperId: true, status: true },
  });
  if (!rounds.length) return 0;
  const roundMap = new Map(rounds.map(r => [r.id, r]));

  let releasedCount = 0;
  const touchedRoundIds = new Set<string>();
  for (const a of candidates) {
    const round = roundMap.get(a.roundId);
    if (!round || !a.dueAt) continue;
    // Keep dueAt intact so workspaceSummary.expiredClaims can display recently auto-released slots.
    const updated = await c.tx.screeningAssignment.updateMany({
      where: { id: a.id, active: true, submittedAt: null },
      data: { active: false },
    });
    if (updated.count === 0) continue;
    releasedCount++;
    touchedRoundIds.add(a.roundId);
    const graceEndsAt = claimGraceEndsAt(a.dueAt)!;
    await c.tx.screeningAudit.create({
      data: {
        projectId: c.project.id,
        roundId: a.roundId,
        actorId: c.actorId,
        type: "CLAIM_EXPIRED",
        details: {
          assignmentId: a.id,
          reviewerId: a.reviewerId,
          dueAt: a.dueAt.toISOString(),
          graceEndsAt: graceEndsAt.toISOString(),
          graceHours: CLAIM_GRACE_HOURS,
          revision: a.revision,
        },
      },
    });
    if (typeof notificationService?.create === "function") {
      await notificationService.create(
        {
          userId: a.reviewerId,
          type: "SCREENING_ACTION_REQUIRED",
          paperId: round.paperId,
          ...notificationText("screening.claim_expired", { hours: CLAIM_GRACE_HOURS }),
          targetKind: "project",
          targetId: c.project.id,
          eventKey: `SCREENING:CLAIM_EXPIRED:${a.id}:${a.dueAt.getTime()}`,
          emailStatus: "SKIPPED",
        },
        c.tx
      ).catch(() => undefined);
    }
  }

  for (const roundId of touchedRoundIds) {
    const round = roundMap.get(roundId);
    if (!round || round.status !== "IN_REVIEW") continue;
    const remaining = await c.tx.screeningAssignment.findMany({
      where: { projectId: c.project.id, roundId, active: true },
      select: { active: true, submittedAt: true, dueAt: true },
    });
    if (!remaining.some(a => occupiedScreeningSlot(a, now))) {
      await c.tx.screeningRound.updateMany({
        where: { id: roundId, active: true, status: "IN_REVIEW" },
        data: { status: "NOT_REVIEWED", version: { increment: 1 } },
      });
    }
  }

  return releasedCount;
}

export function invalidScreeningMetadata(paper: { title: string; journalName: string | null; paperKind: string | null }) {
  const normalize = (v: string) => v.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
  return !paper.title.trim() || Boolean(paper.journalName && normalize(paper.title) === normalize(paper.journalName)) || ["journal", "paratext"].includes(paper.paperKind ?? "");
}

export interface ProposerEligibilityResult {
  eligible: boolean;
  isProposer: boolean;
  proposerExcluded: boolean;
  proposerId: string | null;
  otherEligibleCount: number;
  smallTeam: boolean;
  hasException: boolean;
  exceptionDetails?: Record<string, unknown> | null;
  reason?: string;
}

/**
 * Proposer-aware reviewer eligibility rule:
 * - When a project has >= 2 other eligible reviewers besides the paper's original proposer,
 *   the proposer should NOT normally evaluate their own proposed paper (to reduce bias and distribute work).
 * - For small teams (< 2 other eligible reviewers, i.e. 1 or 2 members total), the proposer remains eligible to claim 1 slot.
 * - If an auditable exception was granted for that round, the proposer may claim even in >= 3 member teams.
 */
export async function checkProposerEligibility(
  c: WorkspaceContext,
  paperId: string,
  actorId: string,
  roundId?: string,
  preloadedPeople?: Array<{ id: string; name: string }>,
  preloadedProposerId?: string | null
): Promise<ProposerEligibilityResult> {
  const proposerId = preloadedProposerId !== undefined
    ? preloadedProposerId
    : (await c.tx.projectPaper.findUnique({
        where: { projectId_paperId: { projectId: c.project.id, paperId } },
        select: { addedById: true },
      }))?.addedById ?? null;

  const isProposer = Boolean(proposerId && proposerId === actorId);
  const people = preloadedPeople ?? (await screeningPeople(c));
  const otherEligibleCount = proposerId ? people.filter(p => p.id !== proposerId).length : people.length;
  const smallTeam = otherEligibleCount < 2;

  if (!isProposer) {
    return {
      eligible: true,
      isProposer: false,
      proposerExcluded: false,
      proposerId,
      otherEligibleCount,
      smallTeam,
      hasException: false,
    };
  }

  // Small teams (< 2 other eligible reviewers, i.e. team has 1 or 2 members total)
  if (smallTeam) {
    return {
      eligible: true,
      isProposer: true,
      proposerExcluded: false,
      proposerId,
      otherEligibleCount,
      smallTeam: true,
      hasException: false,
    };
  }

  // 3+ members: Check if an auditable exception was granted for this round
  let hasException = false;
  let exceptionDetails: Record<string, unknown> | null = null;
  if (roundId) {
    const audit = await c.tx.screeningAudit.findFirst({
      where: {
        projectId: c.project.id,
        roundId,
        type: "PROPOSER_EXCEPTION_GRANTED",
      },
      orderBy: { createdAt: "desc" },
    });
    if (audit) {
      const details = audit.details as Record<string, unknown>;
      if (!details?.proposerId || details.proposerId === proposerId) {
        hasException = true;
        exceptionDetails = details;
      }
    }
  }

  if (hasException) {
    return {
      eligible: true,
      isProposer: true,
      proposerExcluded: false,
      proposerId,
      otherEligibleCount,
      smallTeam: false,
      hasException: true,
      exceptionDetails,
    };
  }

  return {
    eligible: false,
    isProposer: true,
    proposerExcluded: true,
    proposerId,
    otherEligibleCount,
    smallTeam: false,
    hasException: false,
    reason: "Nhóm có từ 3 thành viên đủ điều kiện trở lên, bài bạn đề xuất cần được 2 thành viên khác đánh giá độc lập để đảm bảo tính khách quan.",
  };
}

/** One eligibility and priority calculation shared by queue, claim-next and My Work. */
export async function screeningQueue(c: WorkspaceContext, options: { includeAssignable?: boolean; roundId?: string } = {}) {
  if (["ARCHIVED", "COMPLETED"].includes(c.project.status)) return [];
  const manage = options.includeAssignable && c.role === "OWNER";
  const rounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, id: options.roundId, active: true,
    legacyNeedsAudit: false, unblindedAt: null, status: { in: ["NOT_REVIEWED", "IN_REVIEW"] } } });
  const [assignments, links, people, papers, audits] = await Promise.all([
    c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, roundId: { in: rounds.map(r => r.id) }, active: true } }),
    c.tx.projectPaper.findMany({ where: { projectId: c.project.id, paperId: { in: rounds.map(r => r.paperId) } }, select: { paperId: true, addedById: true } }),
    screeningPeople(c),
    c.tx.paper.findMany({ where: { id: { in: rounds.map(r => r.paperId) } }, select: { id: true, title: true, journalName: true, paperKind: true } }),
    c.tx.screeningAudit.findMany({ where: { projectId: c.project.id, roundId: { in: rounds.map(r => r.id) }, type: "PROPOSER_EXCEPTION_GRANTED" }, orderBy: { createdAt: "desc" }, select: { roundId: true, details: true } }),
  ]);
  const live = new Set(people.map(p => p.id)), now = new Date();
  const byRound = new Map<string, ScreeningAssignment[]>();
  for (const a of assignments) if (occupiedScreeningSlot(a, now) && (a.submittedAt || live.has(a.reviewerId))) {
    const rows = byRound.get(a.roundId) ?? []; rows.push(a); byRound.set(a.roundId, rows);
  }
  const byPaper = new Map(papers.map(p => [p.id, p]));
  const proposers = new Map(links.map(l => [l.paperId, l.addedById]));
  const exceptions = new Map(audits.reverse().map(a => [a.roundId, a.details as { proposerId?: string } | null]));

  return rounds.flatMap(r => {
    const s = r.settings as { reviewMode?: string; requiredReviewers: number }, occupied = byRound.get(r.id) ?? [];
    const paper = byPaper.get(r.paperId);
    if (!live.has(c.actorId) || !paper || invalidScreeningMetadata(paper) || s.reviewMode === "COLLABORATIVE" ||
        (s.reviewMode === "SIMPLE" ? s.requiredReviewers !== 1 : s.requiredReviewers !== 2) ||
        occupied.length >= s.requiredReviewers) return [];

    const proposerId = proposers.get(r.paperId);
    const otherEligibleCount = proposerId ? people.filter(p => p.id !== proposerId).length : people.length;
    const isProposer = Boolean(proposerId && proposerId === c.actorId);
    const exception = exceptions.get(r.id);
    const hasException = exceptions.has(r.id) && (!exception?.proposerId || exception.proposerId === proposerId);
    const eligible = (id: string) => !occupied.some(a => a.reviewerId === id)
      && (id !== proposerId || otherEligibleCount < 2 || hasException);
    // Managing a free slot does not grant the owner permission to claim it.
    const claimable = eligible(c.actorId);
    const assignableReviewerIds = manage ? people.map(p => p.id).filter(eligible) : undefined;
    if (!claimable && !assignableReviewerIds?.length) return [];

    return [{ roundId: r.id, paperId: r.paperId, claimable, assignableReviewerIds, completedCount: occupied.filter(a => a.submittedAt).length,
      occupiedCount: occupied.length, isOtherProposer: !isProposer, createdAt: r.createdAt }];
  }).sort((a, b) => b.completedCount - a.completedCount || b.occupiedCount - a.occupiedCount ||
    Number(b.isOtherProposer) - Number(a.isOtherProposer) || a.createdAt.getTime() - b.createdAt.getTime() || a.roundId.localeCompare(b.roundId));
}

export async function claimScreeningSlot(c: WorkspaceContext, round: ScreeningRound) {
  assertScreeningCapacity(round);
  await expireScreeningClaims(c);
  if (!round.active || round.unblindedAt || !["NOT_REVIEWED", "IN_REVIEW"].includes(round.status))
    throw AppError.conflict("Vòng không còn nhận reviewer thường. Dùng quy trình thảo luận hoặc phân xử khi cần");
  const paper = await c.tx.paper.findUniqueOrThrow({ where: { id: round.paperId }, select: { title: true, journalName: true, paperKind: true } });
  if (invalidScreeningMetadata(paper)) throw AppError.conflict("Kiểm tra thông tin bài báo trước khi nhận đánh giá");
  const s = round.settings as { reviewMode?: string; requiredReviewers: number };
  if (s.reviewMode === "COLLABORATIVE") throw AppError.conflict("Dự án đang dùng quy trình cộng tác lịch sử");
  const people = await screeningPeople(c);
  const peopleSet = new Set(people.map(p => p.id));
  if (!peopleSet.has(c.actorId)) throw AppError.forbidden("Bạn không đủ điều kiện nhận suất đánh giá trong dự án này");

  // Proposer-aware reviewer eligibility check
  const eligibility = await checkProposerEligibility(c, round.paperId, c.actorId, round.id, people);
  if (!eligibility.eligible) {
    throw AppError.forbidden(eligibility.reason || "Nhóm có từ 3 thành viên đủ điều kiện trở lên, bài bạn đề xuất cần được 2 thành viên khác đánh giá độc lập để đảm bảo tính khách quan.");
  }

  const rows = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, roundId: round.id, active: true } });
  const now = new Date();
  const occupied = rows.filter(a => occupiedScreeningSlot(a, now) && (a.submittedAt || peopleSet.has(a.reviewerId)));
  const own = occupied.find(a => a.reviewerId === c.actorId);
  if (own?.submittedAt) throw AppError.conflict("Bạn đã gửi phiếu cho vòng này");
  if (own) return { paperId: round.paperId, roundId: round.id, assignmentId: own.id, dueAt: own.dueAt?.toISOString() ?? null, alreadyHeld: true };
  if (occupied.length >= s.requiredReviewers) throw AppError.conflict("Đã đủ reviewer. Vui lòng chọn bài khác trong hàng đợi");
  const heldCount = await countActiveTimedQueueClaims(c, c.actorId, now, round.id);
  if (heldCount >= MAX_ACTIVE_QUEUE_CLAIMS) {
    throw AppError.conflict(`Bạn đang giữ tối đa ${MAX_ACTIVE_QUEUE_CLAIMS}/${MAX_ACTIVE_QUEUE_CLAIMS} bài trong hàng đợi. Hãy hoàn tất hoặc trả bớt bài trước khi nhận thêm.`);
  }
  // Eligibility reads exclude unavailable people. Persist their unfinished release
  // under the same project lock before the database capacity trigger checks the claim.
  for (const stale of rows.filter(a => !a.submittedAt && !peopleSet.has(a.reviewerId))) {
    await c.tx.screeningAssignment.update({ where: { id: stale.id }, data: { active: false } });
    await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: round.id, actorId: c.actorId,
      type: "ASSIGNMENT_REVOKED", details: { assignmentId: stale.id, reviewerId: stale.reviewerId, reason: "REVIEWER_UNAVAILABLE", revision: stale.revision } } });
  }
  const dueAt = new Date(now.getTime() + CLAIM_HOURS * 3600000);
  const a = await c.tx.screeningAssignment.upsert({ where: { roundId_reviewerId: { roundId: round.id, reviewerId: c.actorId } },
    create: { projectId: c.project.id, roundId: round.id, reviewerId: c.actorId, dueAt }, update: { active: true, dueAt } });
  await c.tx.screeningRound.update({ where: { id: round.id }, data: { status: "IN_REVIEW", version: { increment: 1 } } });
  return { paperId: round.paperId, roundId: round.id, assignmentId: a.id, dueAt: dueAt.toISOString(), alreadyHeld: false };
}
