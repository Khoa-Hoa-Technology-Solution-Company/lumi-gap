import type { ManuscriptCitationPolicy, ScreeningSettings } from "@trend/shared-types";
import type { WorkspaceDb } from "../projects/workspace-access.js";
import { evidenceEligibility } from "../projects/evidence-eligibility.js";
import { publishedScreeningRounds } from "../projects/screening-effective.js";
import { automaticFullTextStage } from "../projects/screening.calculator.js";

export interface PaperCitationPolicyEvaluation {
  paperId: string;
  effectiveScreeningStatus: string;
  eligible: boolean;
  citationPolicy: ManuscriptCitationPolicy;
  eligibilityReason: string | null;
  awaitingFullText: boolean;
  legacyNeedsAudit: boolean;
  rescreening: boolean;
}

const CONFLICT_STATUSES = new Set([
  "NEEDS_RESOLUTION",
  "CONSENSUS_REQUIRED",
  "CONSENSUS_IN_PROGRESS",
  "ADJUDICATING",
  "CONFLICT",
]);

/**
 * Canonical screening-aware citation policy evaluator.
 * Reuses `evidenceEligibility` and `publishedScreeningRounds` rather than raw `screeningStatus`.
 */
export async function evaluateProjectPaperCitationPolicy(
  tx: WorkspaceDb,
  projectId: string,
  paperIds?: string[],
): Promise<Map<string, PaperCitationPolicyEvaluation>> {
  const hasRounds = typeof tx.screeningRound?.findMany === "function";
  const [links, publishedRounds, activeRounds, eligibilityMap] = await Promise.all([
    tx.projectPaper.findMany({
      where: { projectId, ...(paperIds ? { paperId: { in: paperIds } } : {}) },
      select: { paperId: true, screeningStatus: true },
    }),
    hasRounds ? publishedScreeningRounds(tx, projectId, paperIds) : Promise.resolve(new Map()),
    hasRounds
      ? tx.screeningRound.findMany({
          where: { projectId, active: true, ...(paperIds ? { paperId: { in: paperIds } } : {}) },
          select: { id: true, paperId: true, status: true, phase: true, settings: true, legacyNeedsAudit: true },
        })
      : Promise.resolve([]),
    evidenceEligibility(tx, projectId, paperIds),
  ]);

  const activeByPaper = new Map(activeRounds.map(r => [r.paperId, r]));
  const result = new Map<string, PaperCitationPolicyEvaluation>();

  for (const link of links) {
    const published = publishedRounds.get(link.paperId);
    const active = activeByPaper.get(link.paperId);
    const elig = eligibilityMap.get(link.paperId);
    const settings = published?.settings as ScreeningSettings | undefined;
    const awaitingFullText = Boolean(
      published &&
        published.status === "INCLUDED" &&
        published.phase !== "FULL_TEXT" &&
        settings &&
        automaticFullTextStage(settings),
    );
    const legacyNeedsAudit = Boolean(published?.legacyNeedsAudit);
    const rescreening = Boolean(active && published && active.id !== published.id);
    const effectiveScreeningStatus = published?.status ?? link.screeningStatus;
    const eligible = Boolean(elig?.eligible);

    let citationPolicy: ManuscriptCitationPolicy;
    let eligibilityReason: string | null = elig?.eligibilityReason ?? null;

    if (eligible) {
      citationPolicy = "APPROVED";
      eligibilityReason = null;
    } else if (effectiveScreeningStatus === "BACKGROUND") {
      citationPolicy = "BACKGROUND_REFERENCE";
      eligibilityReason = "Tài liệu nền chỉ dùng để tham khảo bối cảnh, không tính là minh chứng chính của tập nghiên cứu.";
    } else if (effectiveScreeningStatus === "EXCLUDED") {
      citationPolicy = "EXCLUDED_EXCEPTION_REQUIRED";
      eligibilityReason =
        "Tài liệu đã bị loại khỏi tập nghiên cứu. Chỉ trích dẫn khi có mục đích tham khảo hợp lệ (ví dụ giải thích lý do loại bỏ theo PRISMA 2020).";
    } else {
      citationPolicy = "NEEDS_SCREENING";
      if (legacyNeedsAudit) {
        eligibilityReason = "Kết quả sàng lọc cũ cần được kiểm tra lại trước khi trích dẫn.";
      } else if (awaitingFullText || effectiveScreeningStatus === "WAITING_FULLTEXT") {
        eligibilityReason = "Tài liệu chưa hoàn tất sàng lọc toàn văn theo quy trình hiện hành.";
      } else if (CONFLICT_STATUSES.has(effectiveScreeningStatus)) {
        eligibilityReason = "Tài liệu đang có bất đồng hoặc đang phân xử — hãy hoàn tất đánh giá trước khi trích dẫn.";
      } else {
        eligibilityReason =
          eligibilityReason ?? "Tài liệu chưa được nhóm duyệt trong quy trình sàng lọc.";
      }
    }

    result.set(link.paperId, {
      paperId: link.paperId,
      effectiveScreeningStatus,
      eligible,
      citationPolicy,
      eligibilityReason,
      awaitingFullText,
      legacyNeedsAudit,
      rescreening,
    });
  }

  return result;
}
