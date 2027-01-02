import { useI18n } from "@/i18n";
import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, BookOpen, CheckCircle2, FileText, Library, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import type { ScreeningEvaluationStatus, ScreeningClaimNextResult } from "@trend/shared-types";
import { useResearchResource } from "../hooks/use-project-research";
import { screeningApi } from "../api/screening.api";
import { useScreeningCommand, ScreeningError } from "./screening-common";
import { WorkspaceLoading } from "./workspace-common";
import { ScreeningAdjudicationDialog } from "./screening-adjudication";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { evaluationStatusLabels, myWorkTasks, completedEvaluationGroups, workPaperFor, workPaperStatus, sectionForTask, completedReviewsLabel, type MyWorkTask } from "../my-work-model";
import { EvaluationMetadata, EvaluationSummary, EvaluationPaperCard, ScreeningTaskCard, WorkPaperCard } from "./screening-paper-card";
import { useScreeningClock } from "../hooks/use-screening-clock";
import type { EvidenceIntentStatus } from "../utils/literature-navigation";

export function MyWorkView({ projectId, readOnly, onOpenPaper, onOpenAnalysis, onSequenceChange, onSwitchView }: {
  projectId: string; readOnly: boolean; canManage?: boolean;
  onOpenPaper: (paperId: string, context?: { roundId: string; section: string }) => void;
  onOpenAnalysis?: (paperId: string) => void;
  onSequenceChange?: (sequence: Array<{ paperId: string; roundId?: string; section?: string }>) => void;
  onSwitchView: (view: string, extraParams?: Record<string, string>) => void;
  onAddPaper?: () => void;
}) {
  const { t, language } = useI18n();
  const summaryQuery = useResearchResource(projectId, ["screening-workspace-summary"], () => screeningApi.workspaceSummary(projectId), true, () => true, 15000);
  const summary = summaryQuery.data;
  const now = useScreeningClock(summary, summaryQuery.refetch);
  const command = useScreeningCommand(projectId);
  const id = useId();
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("workTab");
  const activeTab = requestedTab === "ACCEPTED" || requestedTab === "REVIEWED" ? requestedTab : "TODO";
  const setActiveTab = (tab: "TODO" | "REVIEWED" | "ACCEPTED") => {
    const next = new URLSearchParams(params);
    if (tab === "TODO") next.delete("workTab");
    else next.set("workTab", tab);
    setParams(next, { replace: true });
  };
  const [statusFilter, setStatusFilter] = useState<ScreeningEvaluationStatus | "ALL">("ALL");
  const [taskFilter, setTaskFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [adjudication, setAdjudication] = useState<{ roundId: string; section: string } | null>(null);
  // Claiming a paper opens its frozen review form. Only that form submits a ballot.
  const handleClaimNext = async () => {
    try {
      let claimed: ScreeningClaimNextResult | undefined;
      const ok = await command.run({ action: "claim-next" }, async clientKey => {
        claimed = await screeningApi.claimNext(projectId, { clientKey });
        return claimed;
      });

      if (ok && claimed?.paperId && claimed.roundId) {
        toast.success(t("Review claimed. You have 24 hours plus a 12-hour grace period before the paper returns to the queue."));
        onOpenPaper(claimed.paperId, { roundId: claimed.roundId, section: "review" });
      } else if (ok) {
        toast.info(t("No eligible papers in the current queue."));
      } else {
        await summaryQuery.refetch();
        toast.error(t("Could not claim the paper. The queue has refreshed. Try again."));
      }
    } catch {
      toast.error(t("Could not claim the paper. Try again."));
    }
  };

  if (summaryQuery.isLoading) return <WorkspaceLoading />;
  if (summaryQuery.isError) return <ScreeningError error={summaryQuery.error} retry={() => void summaryQuery.refetch()} />;
  if (!summary) return null;
  const tasks = myWorkTasks(summary, readOnly, now);
  const modalTasks = tasks.filter(t => !["STATEMENT", "ADJUDICATION", "COORDINATION"].includes(t.kind));
  const modalSequence = modalTasks.map(t => ({ paperId: t.paperId, roundId: t.roundId, section: sectionForTask(t) }));
  const openTask = (task: MyWorkTask) => {
    if (["STATEMENT", "ADJUDICATION", "COORDINATION"].includes(task.kind)) {
      setAdjudication({ roundId: task.roundId, section: sectionForTask(task) });
      return;
    }
    onSequenceChange?.(modalSequence);
    onOpenPaper(task.paperId, { roundId: task.roundId, section: sectionForTask(task) });
  };
  const evaluations = completedEvaluationGroups(summary);
  const q = searchQuery.trim().toLocaleLowerCase();
  const matches = (title: string) => !q || title.toLocaleLowerCase().includes(q);

  const isClarification = (task: MyWorkTask) => {
    const paper = workPaperFor(summary, task);
    return paper.classification === "NEEDS_CLARIFICATION" || paper.classification === "NEEDS_MORE_INFORMATION" || paper.status === "NEEDS_MORE_INFO" && !paper.caseStatus;
  };
  const todoCategories = [
    { value: "ALL", label: t("Tất cả"), match: () => true },
    { value: "STATEMENT", label: t("Gửi quan điểm"), match: (t: MyWorkTask) => t.kind === "STATEMENT" },
    { value: "REVIEW", label: t("Chưa gửi phiếu"), match: (t: MyWorkTask) => t.kind === "REVIEW" },
    { value: "CLARIFICATION", label: t("Làm rõ đánh giá"), match: (t: MyWorkTask) => t.kind === "DISCUSSION" && isClarification(t) },
    { value: "DISCUSSION", label: t("Bất đồng"), match: (t: MyWorkTask) => (t.kind === "DISCUSSION" || t.kind === "CONSENSUS") && !isClarification(t) },
    { value: "INFORMATION", label: t("Cần bổ sung tài liệu"), match: (t: MyWorkTask) => t.kind === "FULLTEXT" || t.kind === "INFORMATION" },
    { value: "ADJUDICATION", label: t("Nhiệm vụ phân xử"), match: (t: MyWorkTask) => t.kind === "ADJUDICATION" || t.kind === "COORDINATION" },
  ].map(cat => ({
    ...cat,
    count: cat.value === "ALL" ? tasks.length : tasks.filter(cat.match).length,
  }));

  const pendingProposals = summary.pendingRescreenProposals ?? [];
  const filteredProposals = pendingProposals.filter(
    p => matches(p.paperTitle || "") || matches(p.proposedByName) || matches(p.reason),
  );
  const todoTotal = tasks.length + pendingProposals.length;
  const activeTodoCategory = todoCategories.find(c => c.value === taskFilter) ?? todoCategories[0]!;
  const filteredTasks = tasks.filter(t => matches(t.title) && activeTodoCategory.match(t));
  const filteredEvaluations = evaluations.filter(([e]) => matches(e!.title) && (statusFilter === "ALL" || e!.groupStatus === statusFilter));
  const acceptedPapers = summary.acceptedPapers ?? [];
  const filteredAccepted = acceptedPapers.filter(p => matches(p.title));
  const acceptedSequence = filteredAccepted.map(p => ({ paperId: p.paperId, roundId: p.roundId, section: "reading" }));
  const evaluatedSequence = filteredEvaluations.map(([e]) => ({ paperId: e!.paperId, roundId: e!.roundId, section: e!.groupStatus === "WAITING_REVIEWER" ? "review" : "history" }));

  const tabs = [
    { value: "TODO", label: t("Cần xử lý"), count: todoTotal },
    { value: "REVIEWED", label: t(completedReviewsLabel), count: evaluations.length },
    { value: "ACCEPTED", label: t("Bài được chấp nhận"), count: acceptedPapers.length },
  ] as const;

  return <div className="space-y-5 min-w-0">
    <div role="tablist" aria-label={t("Việc của tôi")} className="flex gap-3 overflow-x-auto border-b border-border sm:gap-5">
      {tabs.map(tab => <button key={tab.value} type="button" role="tab" id={`${id}-${tab.value}`} aria-controls={`${id}-panel`} aria-selected={activeTab === tab.value} tabIndex={activeTab === tab.value ? 0 : -1}
        onClick={() => setActiveTab(tab.value)} onKeyDown={e => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const index = tabs.findIndex(t => t.value === tab.value);
          const next = tabs[e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length]!.value;
          setActiveTab(next); document.getElementById(`${id}-${next}`)?.focus();
        }} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap border-b-2 py-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-2 sm:px-1 sm:text-sm ${activeTab === tab.value ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
        {tab.label}<span className={`rounded-full px-1.5 py-0.5 text-xs tabular-nums font-semibold ${tab.value === "ACCEPTED" && tab.count > 0
            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
            : tab.value === "TODO" && tab.count > 0
              ? "bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
              : "bg-muted text-muted-foreground"
          }`}>{tab.count}</span>
      </button>)}
    </div>

    <div className="screening-my-work-toolbar">
      {activeTab === "ACCEPTED" ? (
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">{t("Bài được chấp nhận")}</h3>
            <span className="text-xs text-muted-foreground tabular-nums">{t("{{count}} team papers", { count: acceptedPapers.length })}</span>
          </div>
          <p>{t("Use these papers for analysis, synthesis, and writing.")}</p>
        </div>
      ) : (
        <p>{activeTab === "TODO" ? t("Tasks awaiting your review: {{count}}", { count: todoTotal }) : t("Includes your submitted votes awaiting a peer review or with a final decision.")}</p>
      )}
      <div className="screening-my-work-controls">
        {activeTab === "REVIEWED" && <select aria-label={t("Trạng thái kết quả nhóm")} value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
          <option value="ALL">{t("Tất cả trạng thái")}</option>{Object.entries(evaluationStatusLabels).filter(([value]) => ["WAITING_REVIEWER", "INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(value)).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>}
        <div className="screening-my-work-search"><Search size={15} aria-hidden="true" />
          <Input aria-label={t("Tìm bài báo")} placeholder={t("Tìm theo tên bài báo…")} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-9 pl-9" />
        </div>
        {activeTab === "ACCEPTED" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 shrink-0 gap-1.5"
            onClick={() => onSwitchView("library", { status: "INCLUDED" })}
          >
            <Library size={14} aria-hidden="true" />
            {t("Open in library")}
          </Button>
        )}
      </div>
    </div>

    {activeTab === "TODO" && (taskFilter !== "ALL" || todoCategories.filter(c => c.value !== "ALL" && c.count > 0).length > 1) && (
      <div className="screening-my-work-filters" role="group" aria-label={t("Lọc việc cần xử lý")}>
        {todoCategories.filter(c => c.value === "ALL" || c.count > 0 || c.value === taskFilter).map(cat => (
          <button key={cat.value} type="button" aria-pressed={taskFilter === cat.value} onClick={() => setTaskFilter(cat.value)}>
            {cat.label}<span>{cat.count}</span>
          </button>
        ))}
      </div>
    )}

    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${activeTab}`} className="min-w-0">
      {activeTab === "TODO" ? <section aria-label={t("Cần tôi giải quyết")} className="space-y-3">
        {taskFilter === "ALL" && filteredProposals.length > 0 && (
          <div
            role="region"
            aria-label={t("Pending rescreening proposals")}
            className="overflow-hidden rounded-lg border border-border border-l-[3px] border-l-amber-500 bg-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/25 px-4 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <RotateCcw size={13} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  {t("Rescreening proposals awaiting approval: {{count}}", { count: filteredProposals.length })}
                </span>
              </div>
              <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {t("Pending approval")}
              </span>
            </div>
            <ul className="divide-y divide-border/70">
              {filteredProposals.map(proposal => (
                <li
                  key={proposal.id}
                  className="flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-muted/25 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <button
                      type="button"
                      className="block max-w-full truncate text-left text-sm font-medium text-foreground transition-colors hover:text-primary"
                      onClick={() => onOpenPaper(proposal.paperId, { roundId: proposal.roundId, section: "review" })}
                    >
                      {proposal.paperTitle || t("Bài báo")}
                    </button>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground/80">{proposal.proposedByName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="min-w-0 truncate">{proposal.reason}</span>
                      {proposal.proposedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <time dateTime={proposal.proposedAt} className="shrink-0 tabular-nums text-[11px]">
                            {new Date(proposal.proposedAt).toLocaleString(language === "vi" ? "vi-VN" : "en-US", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </time>
                        </>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 shrink-0 gap-1.5 self-start px-3 text-xs sm:self-center"
                    onClick={() => onOpenPaper(proposal.paperId, { roundId: proposal.roundId, section: "review" })}
                  >
                    <span>{t("Review proposal")}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.expiredClaims && summary.expiredClaims.length > 0 && (
          <div role="status" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {t("Review slots returned to the queue after the {{hours}}-hour grace period: {{count}}", { hours: summary.claimGraceHours ?? 12, count: summary.expiredClaims.length })}
          </div>
        )}
        {filteredTasks.map(task => <ScreeningTaskCard key={task.roundId} projectId={projectId} summary={summary} task={task} now={now} readOnly={readOnly}
          onOpen={() => openTask(task)} />)}
        {filteredTasks.length === 0 && (taskFilter !== "ALL" || filteredProposals.length === 0) && <div className="py-10 text-center">
          <FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{q || taskFilter !== "ALL" ? t("Không tìm thấy bài phù hợp") : t("Bạn không còn việc cần xử lý")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{q || taskFilter !== "ALL" ? t("Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.") : t("Papers with a final result appear under {{section}}.", { section: t(completedReviewsLabel) })}</p>
        </div>}
        {!readOnly && !q && <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
          <div className="space-y-0.5">
            <p className="text-muted-foreground">
              {summary.claimLimitReached
                ? t("You have reached the review limit ({{count}}/{{limit}}). Finish or release a paper before claiming another.", { count: summary.activeTimedClaimCount ?? summary.activeClaimLimit ?? "—", limit: summary.activeClaimLimit ?? "—" })
                : summary.eligibleQueueCount > 0
                  ? t("Papers awaiting a reviewer: {{count}}", { count: summary.eligibleQueueCount })
                  : t("Hiện chưa có suất đánh giá phù hợp.")}
            </p>
            {typeof summary.activeClaimLimit === "number" && !summary.claimLimitReached && (
              <p className="text-xs text-muted-foreground">
                {t("Claimed {{count}}/{{limit}} papers. Overdue papers return to the queue after {{hours}} hours.", { count: summary.activeTimedClaimCount ?? 0, limit: summary.activeClaimLimit, hours: summary.claimGraceHours ?? 12 })}
              </p>
            )}
          </div>
          {summary.eligibleQueueCount > 0
            ? <Button size="sm" onClick={() => void handleClaimNext()} disabled={command.isPending || Boolean(summary.claimLimitReached)}>{t("Nhận bài tiếp theo")}</Button>
            : <Button size="sm" variant="outline" onClick={() => onSwitchView("library")}>{t("Mở Thư viện")}</Button>}
        </div>}
      </section> : activeTab === "ACCEPTED" ? <section aria-label={t("Các bài được chấp nhận")} className="space-y-3">
        {filteredAccepted.map(item => {
          const own = summary.myEvaluations?.find(e => e.roundId === item.roundId);
          const paper = workPaperFor(summary, {
            ...item,
            authors: item.authors,
            status: "INCLUDED",
            acceptedForAnalysis: true,
          });
          const ev = item.evidenceSummary;
          const evStatus: EvidenceIntentStatus = ev?.status ?? "NOT_STARTED";
          const evCount = ev?.extractionCount ?? 0;
          const evVerified = ev?.verifiedCount ?? 0;

          const openReading = () => {
            onSequenceChange?.(acceptedSequence);
            onOpenPaper(item.paperId, { roundId: item.roundId, section: "reading" });
          };

          const citedBody = (item.citedInManuscripts ?? []).filter(m => m.citedInTex !== false);
          const bibOnly = (item.citedInManuscripts ?? []).filter(m => m.citedInTex === false && m.inBib);
          const citedBodyCount = item.manuscriptCitationCount ?? citedBody.length;
          const bibOnlyCount = item.bibliographyManuscriptCount ?? bibOnly.length;
          const usage = item.usageSummary;

          return <WorkPaperCard
            key={item.paperId}
            paper={paper}
            status={workPaperStatus(paper, own)}
            onOpen={openReading}
            actions={
              <>
                <Button size="sm" variant="outline" onClick={openReading}>
                  <BookOpen size={13} aria-hidden="true" className="mr-1.5" />
                  {t("Xem bài báo")}
                </Button>
                {onOpenAnalysis && (
                  <Button
                    size="sm"
                    variant={evStatus === "COMPLETED" ? "outline" : "default"}
                    onClick={() => onOpenAnalysis(item.paperId)}
                  >
                    {t("projectLiterature.openDeepAnalysis")}
                    <ArrowRight size={13} aria-hidden="true" className="ml-1.5" />
                  </Button>
                )}
              </>
            }
          >
            {own ? <EvaluationSummary item={own} paper={paper} /> : item.resolverName && <p className="text-xs text-muted-foreground">{t("Người phân xử:")} {item.resolverName}</p>}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              <span>{t("Accepted by the team on {{date}}", { date: new Date(item.acceptedAt).toLocaleDateString(language) })}</span>

              {ev && (
                <span
                  className={`inline-flex items-center gap-1 font-medium ${evStatus === "COMPLETED"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : evStatus === "AI_SUGGESTED"
                        ? "text-amber-700 dark:text-amber-400"
                        : evStatus === "IN_PROGRESS"
                          ? "text-primary"
                          : "text-muted-foreground"
                    }`}
                  data-evidence-status={evStatus}
                >
                  {evStatus === "COMPLETED" && <CheckCircle2 size={12} aria-hidden="true" />}
                  {evStatus === "COMPLETED"
                    ? t("Verified evidence: {{verified}}/{{total}}", { verified: evVerified, total: evCount })
                    : evStatus === "AI_SUGGESTED"
                      ? t("AI suggestions to verify: {{count}}", { count: evCount })
                      : evStatus === "IN_PROGRESS"
                        ? t("Evidence drafts to verify: {{count}}", { count: evCount })
                        : t("No evidence extracted")}
                </span>
              )}

              {usage && (usage.gapCount > 0 || usage.synthesisCount > 0 || usage.analysisSetCount > 0) && (
                <span className="text-muted-foreground">
                  {[
                    usage.gapCount > 0 ? `${usage.gapCount} Research Gap` : null,
                    usage.synthesisCount > 0 ? t("Synthesis: {{count}}", { count: usage.synthesisCount }) : null,
                    usage.analysisSetCount > 0 ? t("Analysis sets: {{count}}", { count: usage.analysisSetCount }) : null,
                  ].filter(Boolean).join(" · ")}
                </span>
              )}

              {citedBodyCount > 0 && citedBody[0] && (
                <Link
                  to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(citedBody[0].id)}`}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  title={citedBody.map(m => `${m.title} (\\cite{${m.citationKey}})`).join(", ")}
                >
                  {citedBodyCount === 1 ? t("Cited in “{{title}}”", { title: citedBody[0].title }) : t("Manuscripts citing this paper: {{count}}", { count: citedBodyCount })}
                </Link>
              )}

              {citedBodyCount === 0 && bibOnlyCount > 0 && bibOnly[0] && (
                <Link
                  to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(bibOnly[0].id)}`}
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
                  title={t("This source is in the bibliography but is not cited in the manuscript text.")}
                >
                  {t("In the bibliography for “{{title}}” · No in-text citation", { title: bibOnly[0].title })}
                </Link>
              )}
            </div>
          </WorkPaperCard>;
        })}
        {!filteredAccepted.length && <div className="py-10 text-center">
          <FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{q ? t("Không tìm thấy bài phù hợp") : t("Chưa có bài được chấp nhận")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{q ? t("Thử tìm bằng từ khóa khác.") : t("Papers appear here when the team finishes screening and accepts them.")}</p>
        </div>}
      </section> : <section aria-label={t("Các bài đã đánh giá")} className="space-y-3">
        {filteredEvaluations.map(([item, ...history]) => <EvaluationPaperCard key={item!.paperId} summary={summary} item={item!} onOpen={() => { onSequenceChange?.(evaluatedSequence); onOpenPaper(item!.paperId, { roundId: item!.roundId, section: item!.groupStatus === "WAITING_REVIEWER" ? "review" : "history" }); }}>
          {history.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">{t("Earlier review rounds ({{count}})", { count: history.length })}</summary><div className="space-y-3 pt-3">{history.map(e => <div key={e.roundId} className="space-y-2"><EvaluationMetadata item={e} /><EvaluationSummary item={e} paper={workPaperFor(summary, e)} /><Button size="sm" variant="link" onClick={() => onOpenPaper(e.paperId, { roundId: e.roundId, section: "history" })}>{t("Xem vòng này")}</Button></div>)}</div></details>}
        </EvaluationPaperCard>)}
        {filteredEvaluations.length === 0 && <div className="py-10 text-center"><FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" /><h3 className="text-sm font-semibold">{evaluations.length ? t("Không tìm thấy bài phù hợp") : t("Chưa có bài đã đánh giá")}</h3><p className="mt-1 text-sm text-muted-foreground">{evaluations.length ? t("Thử thay đổi bộ lọc hoặc từ khóa.") : t("Papers appear here after you submit a vote, including those awaiting another reviewer.")}</p></div>}
      </section>}
    </div>
    {adjudication && <ScreeningAdjudicationDialog projectId={projectId} roundId={adjudication.roundId} focusSection={adjudication.section} open onClose={() => { setAdjudication(null); void summaryQuery.refetch(); }} />}
  </div>;
}
