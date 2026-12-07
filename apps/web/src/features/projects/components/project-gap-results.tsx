import { useState } from "react";
import { ArrowUpRight, Compass, FileText, HelpCircle, Loader2, Plus, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import type { ResearchGapItem } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { assessmentLabels } from "./research-gap-evaluation";
import { ResearchGapProposal } from "./research-gap-proposal";
import { GAP_SOURCE_FILTERS, type GapAssessmentFilter, type GapSourceFilter } from "./gap-list-filters";

export function ProjectGapResults({
  gaps,
  onOpen,
  heading,
  highlightAnalysisId,
}: {
  projectId: string;
  gaps: ResearchGapItem[];
  onOpen: (gap: ResearchGapItem) => void;
  /** Replaces the AI-results heading, e.g. for candidates written by the team. */
  heading?: { title: string; description: string } | null;
  /** Candidates of this analysis get a "new" badge (the run that just finished). */
  highlightAnalysisId?: string;
}) {
  const { t, language } = useI18n();
  if (!gaps.length) return null;

  return (
    <section className="gap-discovery-candidates" data-no-i18n aria-label={heading?.title ?? t("Research directions")}>
      {heading !== null && <div className="gap-candidates-header">
        <div className="flex items-center gap-2">
          <Compass className="h-5 w-5 text-primary" />
          <h3>{heading?.title ?? t("Research directions")}</h3>
        </div>
        <p className="research-help">
          {heading?.description ?? t("Research directions to review, grounded in your selected papers.")}
        </p>
      </div>}

      {gaps.some((gap) => gap.origin !== "HUMAN" && !gap.suggestedResearchQuestion) && (
        <p className="gap-discovery-legacy">
          {t("These earlier results are saved. Analyze again to get source-linked research questions.")}
        </p>
      )}

      <div className="gap-discovery-directions">
        {gaps.map((gap) => (
          <article key={gap.id} className="gap-discovery-direction">
            <div className="gap-discovery-direction-meta">
              {highlightAnalysisId && gap.analysisId === highlightAnalysisId && <span className="gap-origin-badge gap-new-badge">{t("New")}</span>}
              {gap.analysisMode === "DRAFT" && <span className="gap-origin-badge">Nháp · kết quả sơ bộ</span>}
              <span className="gap-origin-badge">
                {gap.origin === "AI_ASSISTED" ? <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" /> : null}
                {gap.importedFrom ? (language === "vi" ? "Ý tưởng đã nhập · cần rà soát" : "Imported opportunity · needs review") : t(gap.origin === "HUMAN" ? "Human proposal" : "AI-suggested candidate")}
              </span>
              <span className="gap-status-pill" data-status={gap.assessmentStatus ?? "PROPOSED"}>
                {t(assessmentLabels[gap.assessmentStatus ?? "PROPOSED"])}
              </span>
            </div>

            <h4>
              <button type="button" onClick={() => onOpen(gap)}>
                <span>{gap.title}</span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </h4>

            {gap.suggestedResearchQuestion ? (
              <div className="gap-question-callout">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary mb-1">
                  <HelpCircle size={14} />
                  <span>{t("Suggested research question")}</span>
                </div>
                <p className="gap-discovery-question">{gap.suggestedResearchQuestion}</p>
              </div>
            ) : (
              <p className="gap-card-desc">{gap.description}</p>
            )}

            {(gap.observedLimitation || gap.rationale) && (
              <div className="gap-rationale-box">
                <Compass size={14} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <p className="gap-discovery-rationale">
                  <strong>{t("Why explore this?")}</strong> {gap.observedLimitation || gap.rationale}
                </p>
              </div>
            )}

            <div className="gap-discovery-direction-sources">
              <span className="gap-sources-label">
                <FileText size={14} aria-hidden="true" />
                {gap.importedFrom ? (language === "vi" ? "Tài liệu tham chiếu từ ý tưởng gốc" : "Original opportunity references") : t("{{count}} supporting papers", { count: gap.supportingPapers.length })}
              </span>
              {gap.supportingPapers.map((paper) => (
                <Link
                  key={paper.id}
                  title={paper.title}
                  to={`/papers/${encodeURIComponent(paper.id)}`}
                >
                  {paper.title}
                </Link>
              ))}
            </div>

            <div className="gap-card-action">
              <button className="gap-discovery-review" type="button" onClick={() => onOpen(gap)}>
                {t("Review evidence")} <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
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
}) {
  const { t } = useI18n();
  const [proposing, setProposing] = useState(false);
  const filtered = source !== "all" || assessment !== "all";
  return (
    <section className="gap-list" data-no-i18n aria-labelledby="gap-list-title">
      <header className="gap-list-header">
        <div>
          <h3 id="gap-list-title" className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-primary" aria-hidden="true" />
            {t("Research gap candidates")}
            {!loading && <span className="gap-list-count">{total}</span>}
          </h3>
          <p className="research-help">{t("Open a candidate to link evidence, record the team's assessment and derive a research question.")}</p>
        </div>
        {!readOnly && !proposing && (
          <Button type="button" size="sm" variant="outline" onClick={() => setProposing(true)}>
            <Plus size={15} aria-hidden="true" />{t("Propose a gap")}
          </Button>
        )}
      </header>
      {proposing && <div className="gap-list-proposal"><ResearchGapProposal projectId={projectId} topic={topic} onClose={() => setProposing(false)} /></div>}
      <div className="gap-list-filters">
        <div className="research-views" role="group" aria-label={t("Filter by source")}>
          {GAP_SOURCE_FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={source === key} aria-current={source === key ? "true" : undefined} onClick={() => onSource(key)}>
              {t(label)}
            </button>
          ))}
        </div>
        <label className="gap-list-assessment">
          <span className="sr-only">{t("Filter by team assessment")}</span>
          <select value={assessment} onChange={event => onAssessment(event.target.value as GapAssessmentFilter)} aria-label={t("Filter by team assessment")}>
            <option value="all">{t("All assessments")}</option>
            {Object.entries(assessmentLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
      </div>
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
          <ProjectGapResults projectId={projectId} gaps={gaps} onOpen={onOpen} heading={null} highlightAnalysisId={highlightAnalysisId} />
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
