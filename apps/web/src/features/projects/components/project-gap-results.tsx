import { useState } from "react";
import { ChevronRight, Loader2, Plus, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import type { ResearchGapItem } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { assessmentLabels } from "./research-gap-evaluation";
import { ResearchGapProposal } from "./research-gap-proposal";
import { GAP_SOURCE_FILTERS, type GapAssessmentFilter, type GapSourceFilter } from "./gap-list-filters";

/** One compact row per candidate; the claim, evidence and evaluation steps are in the drawer it opens. */
export function ProjectGapResults({
  gaps,
  onOpen,
  highlightAnalysisId,
}: {
  gaps: ResearchGapItem[];
  onOpen: (gap: ResearchGapItem) => void;
  /** Candidates of this analysis get a "new" badge when they are listed next to other candidates. */
  highlightAnalysisId?: string;
}) {
  const { t, language } = useI18n();
  if (!gaps.length) return null;
  const mixed = gaps.some((gap) => gap.analysisId !== highlightAnalysisId);

  return (
    <>
      {gaps.some((gap) => gap.origin !== "HUMAN" && !gap.suggestedResearchQuestion) && (
        <p className="research-help">
          {t("These earlier results are saved. Analyze again to get source-linked research questions.")}
        </p>
      )}
      <ul className="gap-rows">
        {gaps.map((gap) => (
          <li key={gap.id} className="gap-row">
            <div className="gap-row-main">
              <h4>
                <button type="button" onClick={() => onOpen(gap)}>{gap.title}</button>
              </h4>
              <p className="gap-row-question">{gap.suggestedResearchQuestion || gap.description}</p>
              <div className="gap-row-meta">
                {mixed && highlightAnalysisId && gap.analysisId === highlightAnalysisId && <span className="gap-new-badge">{t("New result")}</span>}
                {gap.analysisMode === "DRAFT" && <span>Nháp · kết quả sơ bộ</span>}
                <span>
                  {gap.origin === "AI_ASSISTED" && <Sparkles size={13} aria-hidden="true" />}
                  {gap.importedFrom ? (language === "vi" ? "Ý tưởng đã nhập · cần rà soát" : "Imported opportunity · needs review") : t(gap.origin === "HUMAN" ? "Human proposal" : "AI-suggested candidate")}
                </span>
                <span>{t("{{count}} supporting papers", { count: gap.supportingPapers.length })}</span>
                {(gap.observedLimitation || gap.rationale || gap.supportingPapers.length > 0) && (
                  <details className="gap-row-details">
                    <summary>{t("Why explore this?")}</summary>
                    <p>{gap.observedLimitation || gap.rationale}</p>
                    {gap.supportingPapers.length > 0 && (
                      <>
                        <strong>{gap.importedFrom ? (language === "vi" ? "Tài liệu tham chiếu từ ý tưởng gốc" : "Original opportunity references") : t("Supporting papers")}</strong>
                        <ul>
                          {gap.supportingPapers.map((paper) => (
                            <li key={paper.id}><Link to={`/papers/${encodeURIComponent(paper.id)}`}>{paper.title}</Link></li>
                          ))}
                        </ul>
                      </>
                    )}
                  </details>
                )}
              </div>
            </div>
            <span className="gap-status-pill" data-status={gap.assessmentStatus ?? "PROPOSED"}>
              {t(assessmentLabels[gap.assessmentStatus ?? "PROPOSED"])}
            </span>
            <ChevronRight className="gap-row-chevron" size={18} aria-hidden="true" />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Every candidate of the project in one list (all AI analyses, team proposals and imported ideas),
 * filtered by source and team assessment instead of being split into separate sections.
 */
export function ProjectGapList({
  projectId,
  gaps,
  total,
  page,
  totalPages,
  onPage,
  source,
  onSource,
  assessment,
  onAssessment,
  onOpen,
  highlightAnalysisId,
  loading,
  error,
  onRetry,
  readOnly,
  topic,
  onShowAll,
}: {
  projectId: string;
  gaps: ResearchGapItem[];
  total: number;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  source: GapSourceFilter;
  onSource: (source: GapSourceFilter) => void;
  assessment: GapAssessmentFilter;
  onAssessment: (assessment: GapAssessmentFilter) => void;
  onOpen: (gap: ResearchGapItem) => void;
  highlightAnalysisId?: string;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  readOnly: boolean;
  topic: string;
  /** Set when the list holds the candidates of one saved analysis: replaces the source filter with a way back to every candidate. */
  onShowAll?: () => void;
}) {
  const { t } = useI18n();
  const [proposing, setProposing] = useState(false);
  const filtered = source !== "all" || assessment !== "all";
  return (
    <section className="gap-list" data-no-i18n aria-labelledby="gap-list-title">
      <header className="gap-list-header">
        <div>
          <h3 id="gap-list-title">
            {t("Research gap candidates")}
            {total > 0 && !loading && !error && <span className="gap-list-count">{total}</span>}
          </h3>
          {total > 0 && <p className="research-help">{t("Open a gap to review its evidence and decide whether the team pursues it.")}</p>}
        </div>
        {!readOnly && !proposing && (
          <Button type="button" size="sm" variant="outline" onClick={() => setProposing(true)}>
            <Plus size={15} aria-hidden="true" />{t("Propose a gap")}
          </Button>
        )}
      </header>
      {proposing && <div className="gap-list-proposal"><ResearchGapProposal projectId={projectId} topic={topic} onClose={() => setProposing(false)} /></div>}
      {(total > 0 || filtered || onShowAll) && <div className="gap-list-filters">
        {onShowAll ? <Button type="button" size="sm" variant="ghost" onClick={onShowAll}>{t("All candidates")}</Button> : <div className="research-views" role="group" aria-label={t("Filter by source")}>
          {GAP_SOURCE_FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={source === key} aria-current={source === key ? "true" : undefined} onClick={() => onSource(key)}>
              {t(label)}
            </button>
          ))}
        </div>}
        <label className="gap-list-assessment">
          <span className="sr-only">{t("Filter by team assessment")}</span>
          <select value={assessment} onChange={event => onAssessment(event.target.value as GapAssessmentFilter)} aria-label={t("Filter by team assessment")}>
            <option value="all">{t("All assessments")}</option>
            {Object.entries(assessmentLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
      </div>}
      {loading ? (
        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground/50" aria-label={t("Loading")} /></div>
      ) : error ? (
        <div className="gap-discovery-results-error" role="alert">
          <h3>{t("Could not load research directions")}</h3>
          <p>{t("Your analysis is saved. Reload the results without starting another analysis.")}</p>
          <Button type="button" variant="outline" onClick={onRetry}>{t("Reload results")}</Button>
        </div>
      ) : gaps.length ? (
        <>
          <ProjectGapResults gaps={gaps} onOpen={onOpen} highlightAnalysisId={highlightAnalysisId} />
          {totalPages > 1 && (
            <div className="research-pagination">
              <Button variant="ghost" disabled={page === 1} onClick={() => onPage(page - 1)}>{t("Previous")}</Button>
              <span>{t("Page {{page}}", { page })}</span>
              <Button variant="ghost" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>{t("Next")}</Button>
            </div>
          )}
        </>
      ) : (
        <div className="research-empty">
          <h3>{t(filtered ? "No candidate matches these filters" : "No research gap candidates yet")}</h3>
          <p>{t(filtered ? "Change the filters to see other candidates." : "Choose papers above and run an analysis, or propose a gap the team has noticed.")}</p>
        </div>
      )}
    </section>
  );
}
