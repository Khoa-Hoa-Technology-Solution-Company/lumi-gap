import { useI18n } from "@/i18n";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { WorkspaceLoading, canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, ScreeningPager, ScreeningStatus, screeningProgressLabel } from "./screening-common";
import { LegacyScreeningRepair } from "./screening-legacy-repair";
import { ScreeningSettingsForm } from "./screening-management";
import { ScreeningAnalytics } from "./screening-analytics";
import "../screening.css";

/** Protocol and oversight only. Personal reviews use the shared paper reading workspace. */
export function ScreeningWorkspace({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1), [showAnalytics, setShowAnalytics] = useState(false);
  const data = useResearchResource(projectId, ["screening-oversight", page], () => screeningApi.board(projectId, { page, pageSize: 20 }), true, () => !readOnly, 15000);
  const board = data.data;
  const returnPaperId = params.get("returnPaper");
  const returnView = params.get("returnView") || "queue";
  const focusCriteria = params.get("focus") === "criteria" || Boolean(returnPaperId);
  const returnToReadingPaper = async () => {
    if (!returnPaperId) return;
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    next.set("view", returnView);
    next.set("paper", returnPaperId);
    next.delete("returnPaper");
    next.delete("returnView");
    next.delete("focus");
    setParams(next);
  };
  const openPaper = async (paperId: string) => {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params); next.set("view", "library"); next.set("source", paperId); next.delete("paper"); setParams(next);
  };
  return <section className="screening-workspace" data-no-i18n>
    <header className="research-heading">
      <div><h2>{t("Review workflow")}</h2><p>{t("Review criteria, progress, and cases that need attention.")}</p></div>
      {returnPaperId && (
        <Button type="button" size="sm" variant="outline" onClick={() => void returnToReadingPaper()}>
          {t("Back to the paper")}
        </Button>
      )}
    </header>
    {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
    {data.isLoading ? <WorkspaceLoading /> : board && <>
      <section aria-label={t("Current rules")} className="space-y-2 mb-6">
        <h3 className="font-semibold">{board.settings.reviewMode === "INDEPENDENT" ? t("Two independent reviews per stage") : board.settings.reviewMode === "SIMPLE" ? t("Single-reviewer workflow") : t("Legacy collaborative workflow")}</h3>
        {board.settings.reviewMode === "SIMPLE" ? (
          <>
            <p>{t("New rounds use one reviewer. Reviewers can open papers and vote without claiming a slot first.")}</p>
            <p>{t("Single-reviewer results appear in the library, evidence matrix, and PRISMA summary. They are excluded from independent agreement and Cohen’s kappa.")}</p>
          </>
        ) : (
          <>
            <p>{t("Claiming reserves a review slot. Once both slots are claimed, the paper leaves the queue and remains in the library.")}</p>
            <p>{t("Reviews can be completed after the 24-hour target. Votes stay hidden until both reviewers submit them.")}</p>
            <p>{t("Matching votes resolve the stage automatically. If reviewers disagree, they can discuss and revise their votes with a recorded history or agree to close the review without consensus.")}</p>
          </>
        )}
        <p>{t("In a two-stage systematic review, papers that pass abstract screening still need full-text review.")}</p>
      </section>
      <div className="screening-progress" aria-label={t("Project review progress")}>
        <label>{t("At least one vote submitted: {{count}}/{{total}}", { count: board.progress.reviewed, total: board.progress.total })}<progress value={board.progress.reviewed} max={Math.max(1, board.progress.total)} /></label>
        <label>{t("Current stage finalized: {{count}}/{{total}}", { count: board.progress.finalized, total: board.progress.total })}<progress value={board.progress.finalized} max={Math.max(1, board.progress.total)} /></label>
      </div>
      {board.progress.legacy > 0 && <p role="status">{t("Papers with historical results to check: {{count}}. These results do not count as new reviews.", { count: board.progress.legacy })}</p>}
      {board.canManage && !readOnly && (
        <details className="screening-settings" open={Boolean(board.teamGuidance?.mismatchKind) || focusCriteria}>
          <summary>{t("Settings for new rounds · v{{version}}", { version: board.settings.version })}{board.teamGuidance?.mismatchKind && <> · {t("Confirm settings for the current team size")}</>}</summary>
          <ScreeningSettingsForm
            projectId={projectId}
            settings={board.settings}
            teamGuidance={board.teamGuidance}
            adjudicatorOptions={board.adjudicatorOptions}
            defaultOpenCriteria={focusCriteria}
            onReturnToPaper={returnPaperId ? () => void returnToReadingPaper() : undefined}
          />
        </details>
      )}
      <details className="mt-4" onToggle={e => setShowAnalytics(e.currentTarget.open)}><summary>{t("Agreement statistics")}</summary>{showAnalytics && <ScreeningAnalytics projectId={projectId} />}</details>
      <section className="mt-6" aria-label={t("Review stages")}>
        <h3 className="font-semibold mb-3">{t("Track papers")}</h3>
        {!board.items.length && <p>{t("No papers in this project yet.")}</p>}
        {board.items.map(p => <article key={p.paperId} className="screening-paper flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1"><strong>{p.title}</strong>
            {p.round ? <><p>{p.round.phase === "FULL_TEXT" ? t("Toàn văn") : t("Title and abstract")} · {screeningProgressLabel(p.round)}</p><ScreeningStatus status={p.round.status} round={p.round} />{p.round.finalizerAssigned && <p>{t("Người phân xử:")} {p.round.finalizer.name}</p>}</> : <p>{p.legacyProvenance ? t("Historical classification without a current review") : t("Not started")}</p>}
            {p.round?.legacyOutcome && <p>{t("Historical result under the rules of an earlier round.")}</p>}
            {p.round?.legacyNeedsAudit && <LegacyScreeningRepair projectId={projectId} paperId={p.paperId} phase={board.settings.stages?.[0] ?? "TITLE_ABSTRACT"} canManage={board.canManage && !readOnly} />}
          </div>
          <Button size="sm" variant="outline" onClick={() => void openPaper(p.paperId)}>{t("Open paper in library")}</Button>
        </article>)}
        <ScreeningPager page={page} total={board.total} hasNext={board.hasNext} onPage={setPage} />
      </section>
    </>}
  </section>;
}
