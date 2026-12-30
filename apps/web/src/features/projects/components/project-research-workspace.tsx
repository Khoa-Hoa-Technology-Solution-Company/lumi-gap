import { type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { researchApi } from "../api/project-research.api";
import { useResearchResource } from "../hooks/use-project-research";
import { ExtractionLayoutSwitch, ResearchEvidence } from "./research-evidence";
import { EvidenceProgress } from "./evidence-progress";
import { ResearchSynthesis } from "./research-synthesis";
import { LiteratureMatrixView } from "./literature-matrix";
import { ResearchLimitations } from "./research-limitations";
import { NEW_QUESTION } from "./question-guide";
import { canLeaveWorkspace, projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";
import "../project-research.css";
import "../research-synthesis.css";

const RESEARCH_VIEWS = [
  ["evidence", "Trích xuất"],
  ["matrix", "Ma trận tài liệu"],
  ["limitations", "Hạn chế"],
  ["synthesis", "Tổng hợp"],
  ["gaps", "Tìm khoảng trống"],
  ["questions", "Câu hỏi nghiên cứu"],
] as const;
type ResearchView = (typeof RESEARCH_VIEWS)[number][0];

/**
 * The research workflow, in the order a team uses it: AI finds candidate gaps from the included papers, the team
 * adopts one as a research question, and the evidence views are there to dig deeper (extractions are automatic).
 */
const RESEARCH_STEPS: Array<{ key: string; label: string; views: readonly ResearchView[] }> = [
  { key: "gaps", label: "Tìm khoảng trống", views: ["gaps"] },
  { key: "questions", label: "Research questions", views: ["questions"] },
  { key: "evidence", label: "Evidence", views: ["evidence", "matrix", "limitations", "synthesis"] },
];
/** Sub-views of the evidence step. The matrix is a display of the extractions, so it lives under "Trích xuất". */
const EVIDENCE_SUBVIEWS: Array<{ key: ResearchView; label: string; also?: ResearchView[] }> = [
  { key: "evidence", label: "Trích xuất", also: ["matrix"] },
  { key: "limitations", label: "Limitations" },
  { key: "synthesis", label: "Tổng hợp" },
];

export function ProjectResearchWorkspace({ projectId, readOnly, children }: { projectId: string; readOnly: boolean; children: ReactNode }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const requestedView = params.get("research");
  const view = RESEARCH_VIEWS.find(([key]) => key === requestedView)?.[0] ?? "gaps";
  const step = RESEARCH_STEPS.find(item => item.views.includes(view)) ?? RESEARCH_STEPS[1]!;
  const go = async (target: ResearchView, layout?: "papers" | "questions" | "matrix") => {
    if (target === view || !(await canLeaveWorkspace())) return;

    const next = new URLSearchParams(params);
    for (const key of ["extract", "evidence", "paper", "from", "gap", "gapStatus", "layout", "evidenceStatus", "evidenceFilter"]) next.delete(key);
    if (target === "gaps") next.delete("research");
    else next.set("research", target);
    if (layout === "questions") next.set("layout", "questions");
    setParams(next);
  };
  return <div className="research-workflow project-research-steps" data-no-i18n>
    <nav className="research-steps-nav research-workspace-nav" aria-label={t("Các bước nghiên cứu của dự án")}>
      <ol>
        {RESEARCH_STEPS.map(item => {
          const current = item.views.includes(view);
          return <li key={item.key}>
            <button type="button" aria-current={current ? "step" : undefined} onClick={() => { if (!current) void go(item.views[0]!); }}>
              {t(item.label)}
            </button>
          </li>;
        })}
      </ol>
    </nav>
    {step.key === "evidence" && <>
      <EvidenceProgress projectId={projectId} />
      <nav className="research-views research-subviews" aria-label={t("Evidence views")}>
        {EVIDENCE_SUBVIEWS.map(item => {
          const current = item.key === view || Boolean(item.also?.includes(view));
          return <button key={item.key} type="button" aria-current={current ? "page" : undefined} onClick={() => { if (!current) void go(item.key); }}>
            {t(item.label)}
          </button>;
        })}
      </nav>
    </>}
    {view === "matrix" ? <LiteratureMatrixView projectId={projectId} readOnly={readOnly} toolbar={<ExtractionLayoutSwitch active="matrix" onPick={layout => void go("evidence", layout)} />} /> : view === "limitations" ? <ResearchLimitations projectId={projectId} readOnly={readOnly} /> : view === "evidence" ? <ResearchEvidence projectId={projectId} readOnly={readOnly} /> : view === "synthesis" ? <ResearchSynthesis projectId={projectId} readOnly={readOnly} /> : view === "questions" ? <ResearchQuestions projectId={projectId} /> : children}
  </div>;
}

function ResearchQuestions({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const view = useResearchResource(projectId, ["questions"], () => researchApi.questions(projectId));
  if (view.isLoading) return <WorkspaceLoading />;
  if (view.isError || !view.data) return <WorkspaceError error={view.error} retry={() => void view.refetch()} />;
  return <section><header className="research-heading"><div><h2>{t("Research questions")}</h2><p>{t("Research directions keep the gap and evidence revisions behind them.")}</p></div></header>
    {!view.data.length && <div className="research-empty"><h3>{t("No research question yet")}</h3><p>{t("Screen papers, look for gaps in at least 2 included papers, then open a gap and choose \"Support and add to research plan\".")}</p><Button variant="outline" asChild><Link to={`/projects/${projectId}?tab=gaps`}>{t("Review candidates")}</Link></Button> <Link className="research-source-link" to={projectSectionHref(projectId, "plan", { question: NEW_QUESTION })}>{t("Write the question yourself in the plan")}</Link></div>}
    <ol className="research-question-list">{view.data.map(item => <li key={item.id}><h3>{item.text}</h3>{item.sourceGapId && <Link className="research-source-link" to={`/projects/${projectId}?tab=gaps&gap=${encodeURIComponent(item.sourceGapId)}`}>{item.sourceGapTitle ?? t("Originating gap")} · v{item.sourceGapVersion}</Link>}<p className="research-help">{t("{{count}} pinned evidence revisions", { count: item.evidenceCount })}</p>{item.needsReview && <p role="status" className="research-notice">{t("The originating gap or evidence changed. Review this research direction again.")}</p>}</li>)}</ol>
  </section>;
}
