import { Check, Lock } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { EvidenceProgressSummary } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { researchApi } from "../api/project-research.api";
import { useResearchResource } from "../hooks/use-project-research";
import { canLeaveWorkspace } from "./workspace-common";

/** Papers with verified extractions a cross-paper synthesis needs (same rule as the synthesis form). */
export const SYNTHESIS_MIN_PAPERS = 3;

type Target = { research: "evidence" | "limitations" | "synthesis"; evidenceStatus?: string; evidenceFilter?: string };

/**
 * Where the evidence step stands for the whole project: extraction coverage, source verification and the
 * optional limitation/synthesis work, each with the one action that moves it forward.
 */
export function EvidenceProgress({ projectId }: { projectId: string }) {
  const [params, setParams] = useSearchParams();
  const progress = useResearchResource(projectId, ["evidence-progress"], () => researchApi.evidenceWorkspace(projectId, { page: 1, pageSize: 1 }));
  const summary = progress.data?.summary;
  if (!summary) return null;

  const go = async (target: Target) => {
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    for (const key of ["extract", "evidence", "paper", "from", "layout", "evidenceStatus", "evidenceFilter"]) next.delete(key);
    next.set("research", target.research);
    if (target.evidenceStatus) next.set("evidenceStatus", target.evidenceStatus);
    if (target.evidenceFilter) next.set("evidenceFilter", target.evidenceFilter);
    setParams(next);
  };
  return <EvidenceProgressView summary={summary} onGo={target => void go(target)} />;
}

export function EvidenceProgressView({ summary, onGo }: { summary: EvidenceProgressSummary; onGo: (target: Target) => void }) {
  const { t } = useI18n();
  const extracted = summary.eligiblePapers > 0 && summary.papersWithExtraction >= summary.eligiblePapers;
  const verified = summary.extractions > 0 && summary.needsVerification === 0 && summary.verifiedExtractions > 0;
  const limitationsReady = summary.verifiedWithLimitations > 0;
  const synthesisReady = summary.papersWithVerified >= SYNTHESIS_MIN_PAPERS;
  return (
    <section className="evidence-progress" aria-label={t("Tiến độ bằng chứng")} data-no-i18n>
      <ol>
        <li data-done={extracted || undefined}>
          <span className="evidence-progress-dot" aria-hidden="true">{extracted ? <Check size={12} /> : 1}</span>
          <div>
            <strong>{t("Trích xuất")}</strong>
            <p>{t("Papers with extractions: {{count}}/{{total}}", { count: summary.papersWithExtraction, total: summary.eligiblePapers })}</p>
            {!extracted && summary.eligiblePapers > 0 && <Button type="button" size="sm" variant="outline" onClick={() => onGo({ research: "evidence", evidenceFilter: "NO_EVIDENCE" })}>{t("Bài chưa trích xuất")}</Button>}
          </div>
        </li>
        <li data-done={verified || undefined}>
          <span className="evidence-progress-dot" aria-hidden="true">{verified ? <Check size={12} /> : 2}</span>
          <div>
            <strong>{t("Kiểm chứng")}</strong>
            <p>
              {t("Extractions verified: {{count}}/{{total}}", { count: summary.verifiedExtractions, total: summary.extractions })}
              {summary.needsVerification > 0 && <> · {t("Awaiting verification: {{count}}", { count: summary.needsVerification })}</>}
            </p>
            {summary.needsVerification > 0 && <Button type="button" size="sm" variant="outline" onClick={() => onGo({ research: "evidence", evidenceStatus: "NEEDS_VERIFICATION" })}>{t("Xem cần kiểm chứng")}</Button>}
          </div>
        </li>
        <li data-optional>
          <span className="evidence-progress-dot" aria-hidden="true">3</span>
          <div>
            <strong>{t("Hạn chế & tổng hợp")}</strong>
            <p className="evidence-progress-gate">
              {limitationsReady ? <button type="button" onClick={() => onGo({ research: "limitations" })}>{t("Group limitations ({{count}} extractions)", { count: summary.verifiedWithLimitations })}</button>
                : <span><Lock size={12} aria-hidden="true" /> {t("Hạn chế: cần trích xuất đã kiểm chứng có ghi hạn chế")}</span>}
            </p>
            <p className="evidence-progress-gate">
              {synthesisReady ? <button type="button" onClick={() => onGo({ research: "synthesis" })}>{t("Write synthesis ({{count}} verified papers)", { count: summary.papersWithVerified })}</button>
                : <span><Lock size={12} aria-hidden="true" /> {t("Synthesis requires at least {{minimum}} papers with verified extractions ({{count}} so far)", { minimum: SYNTHESIS_MIN_PAPERS, count: summary.papersWithVerified })}</span>}
            </p>
          </div>
        </li>
      </ol>
      <p className="research-help">{t("Bước này không bắt buộc để chạy phân tích AI, nhưng nhóm cần trích xuất đã kiểm chứng để ủng hộ một khoảng trống.")}</p>
    </section>
  );
}
