import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, CheckCircle2, FileText, History, Library, Search } from "lucide-react";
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

export function MyWorkView({ projectId, readOnly, onOpenPaper, onOpenEvidence, onSequenceChange, onSwitchView }: {
  projectId: string; readOnly: boolean; canManage?: boolean;
  onOpenPaper: (paperId: string, context?: { roundId: string; section: string }) => void;
  onOpenEvidence?: (paperId: string, status?: EvidenceIntentStatus) => void;
  onSequenceChange?: (sequence: Array<{ paperId: string; roundId?: string; section?: string }>) => void;
  onSwitchView: (view: string, extraParams?: Record<string, string>) => void;
  onAddPaper?: () => void;
}) {
  const summaryQuery = useResearchResource(projectId, ["screening-workspace-summary"], () => screeningApi.workspaceSummary(projectId), true, () => true, 30000);
  const summary = summaryQuery.data;
  const now = useScreeningClock(summary, summaryQuery.refetch);
  const command = useScreeningCommand(projectId);
  const id = useId();
  const [activeTab, setActiveTab] = useState<"TODO" | "REVIEWED" | "ACCEPTED">("TODO");
  const [statusFilter, setStatusFilter] = useState<ScreeningEvaluationStatus | "ALL">("ALL");
  const [taskFilter, setTaskFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [adjudication, setAdjudication] = useState<{ roundId: string; section: string } | null>(null);
  const handleClaimNext = async () => {
    try {
      let claimed: ScreeningClaimNextResult | undefined;
      const ok = await command.run({ action: "claim-next" }, async clientKey => {
        claimed = await screeningApi.claimNext(projectId, { clientKey });
        return claimed;
      });

      if (ok && claimed?.paperId && claimed.roundId) {
        toast.success("Đã nhận bài. Mục tiêu hoàn tất trong 24 giờ; quá hạn vẫn có thể tiếp tục.");
        onOpenPaper(claimed.paperId, { roundId: claimed.roundId, section: "review" });
      } else if (ok) {
        toast.info("Không có bài báo nào đủ điều kiện trong hàng đợi hiện tại.");
      } else {
        await summaryQuery.refetch();
        toast.error("Chưa thể nhận bài. Hàng đợi đã được cập nhật, bạn hãy thử lại.");
      }
    } catch {
      toast.error("Không thể nhận bài. Vui lòng thử lại.");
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
    { value: "ALL", label: "Tất cả", match: () => true },
    { value: "STATEMENT", label: "Gửi quan điểm", match: (t: MyWorkTask) => t.kind === "STATEMENT" },
    { value: "REVIEW", label: "Chưa gửi phiếu", match: (t: MyWorkTask) => t.kind === "REVIEW" },
    { value: "CLARIFICATION", label: "Làm rõ đánh giá", match: (t: MyWorkTask) => t.kind === "DISCUSSION" && isClarification(t) },
    { value: "DISCUSSION", label: "Bất đồng", match: (t: MyWorkTask) => (t.kind === "DISCUSSION" || t.kind === "CONSENSUS") && !isClarification(t) },
    { value: "INFORMATION", label: "Cần bổ sung tài liệu", match: (t: MyWorkTask) => t.kind === "FULLTEXT" || t.kind === "INFORMATION" },
    { value: "ADJUDICATION", label: "Nhiệm vụ phân xử", match: (t: MyWorkTask) => t.kind === "ADJUDICATION" || t.kind === "COORDINATION" },
  ].map(cat => ({
    ...cat,
    count: cat.value === "ALL" ? tasks.length : tasks.filter(cat.match).length,
  }));

  const activeTodoCategory = todoCategories.find(c => c.value === taskFilter) ?? todoCategories[0]!;
  const filteredTasks = tasks.filter(t => matches(t.title) && activeTodoCategory.match(t));
  const filteredEvaluations = evaluations.filter(([e]) => matches(e!.title) && (statusFilter === "ALL" || e!.groupStatus === statusFilter));
  const acceptedPapers = summary.acceptedPapers ?? [];
  const filteredAccepted = acceptedPapers.filter(p => matches(p.title));
  const acceptedSequence = filteredAccepted.map(p => ({ paperId: p.paperId, roundId: p.roundId, section: "reading" }));
  const evaluatedSequence = filteredEvaluations.map(([e]) => ({ paperId: e!.paperId, roundId: e!.roundId, section: "history" }));

  const tabs = [
    { value: "TODO", label: "Cần xử lý", count: tasks.length },
    { value: "REVIEWED", label: completedReviewsLabel, count: evaluations.length },
    { value: "ACCEPTED", label: "Bài được chấp nhận", count: acceptedPapers.length },
  ] as const;

  return <div className="space-y-5 min-w-0">
    <div role="tablist" aria-label="Việc của tôi" className="flex gap-3 overflow-x-auto border-b border-border sm:gap-5">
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
            <h3 className="text-sm font-semibold text-foreground">Bài được chấp nhận</h3>
            <span className="text-xs text-muted-foreground tabular-nums">({acceptedPapers.length} tài liệu của nhóm)</span>
          </div>
          <p>Các tài liệu đã được nhóm lựa chọn, có thể sử dụng để phân tích, tổng hợp nghiên cứu và tham khảo khi viết bài.</p>
        </div>
      ) : (
        <p>{activeTab === "TODO" ? `${tasks.length} việc đang chờ bạn xử lý` : "Chỉ gồm bài bạn đã gửi phiếu và nhóm đã có kết quả cuối cùng."}</p>
      )}
      <div className="screening-my-work-controls">
        {activeTab === "REVIEWED" && <select aria-label="Trạng thái kết quả nhóm" value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
          <option value="ALL">Tất cả kết quả</option>{Object.entries(evaluationStatusLabels).filter(([value]) => ["INCLUDED", "EXCLUDED", "BACKGROUND"].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
        <div className="screening-my-work-search"><Search size={15} aria-hidden="true" />
          <Input aria-label="Tìm bài báo" placeholder="Tìm theo tên bài báo…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-9 pl-9" />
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
            Mở trong Thư viện
          </Button>
        )}
      </div>
    </div>

    {activeTab === "TODO" && (taskFilter !== "ALL" || todoCategories.filter(c => c.value !== "ALL" && c.count > 0).length > 1) && (
      <div className="screening-my-work-filters" role="group" aria-label="Lọc việc cần xử lý">
        {todoCategories.filter(c => c.value === "ALL" || c.count > 0 || c.value === taskFilter).map(cat => (
          <button key={cat.value} type="button" aria-pressed={taskFilter === cat.value} onClick={() => setTaskFilter(cat.value)}>
            {cat.label}<span>{cat.count}</span>
          </button>
        ))}
      </div>
    )}

    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${activeTab}`} className="min-w-0">
      {activeTab === "TODO" ? <section aria-label="Cần tôi giải quyết" className="space-y-3">
        {summary.pendingRescreenProposals && summary.pendingRescreenProposals.length > 0 && (
          <div
            role="status"
            aria-label="Đề xuất đánh giá lại chờ duyệt"
            className="rounded-lg border border-amber-500/35 bg-amber-500/[0.06] p-3.5 space-y-2 text-xs"
          >
            <p className="font-semibold text-foreground">
              {summary.pendingRescreenProposals.length} đề xuất đánh giá lại đang chờ phê duyệt
            </p>
            <ul className="space-y-1.5">
              {summary.pendingRescreenProposals.map(proposal => (
                <li key={proposal.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-background/80 px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground truncate">{proposal.paperTitle || "Bài báo"}</p>
                    <p className="text-muted-foreground line-clamp-1">
                      {proposal.proposedByName}: {proposal.reason}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 text-xs"
                    onClick={() => onOpenPaper(proposal.paperId, { roundId: proposal.roundId, section: "review" })}
                  >
                    Xem & xử lý
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.expiredClaims && summary.expiredClaims.length > 0 && (
          <div role="status" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {summary.expiredClaims.length} suất đánh giá quá thời gian gia ân ({summary.claimGraceHours ?? 12} giờ) đã được tự động trả về hàng đợi để nhóm tiếp tục xử lý.
          </div>
        )}
        {filteredTasks.map(task => <ScreeningTaskCard key={task.roundId} projectId={projectId} summary={summary} task={task} now={now} readOnly={readOnly}
          onOpen={() => openTask(task)} />)}
        {filteredTasks.length === 0 && <div className="py-10 text-center">
          <FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{q || taskFilter !== "ALL" ? "Không tìm thấy bài phù hợp" : "Bạn không còn việc cần xử lý"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{q || taskFilter !== "ALL" ? "Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm." : `Bài có kết quả cuối cùng sẽ xuất hiện trong mục ${completedReviewsLabel}.`}</p>
        </div>}
        {!readOnly && !q && <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
          <div className="space-y-0.5">
            <p className="text-muted-foreground">
              {summary.claimLimitReached
                ? `Bạn đang giữ tối đa ${summary.activeTimedClaimCount ?? summary.activeClaimLimit}/${summary.activeClaimLimit} bài trong hàng đợi. Hoàn tất hoặc trả bớt bài để nhận thêm.`
                : summary.eligibleQueueCount > 0
                  ? `Có ${summary.eligibleQueueCount} bài báo đang chờ người đánh giá.`
                  : "Hiện chưa có suất đánh giá phù hợp."}
            </p>
            {typeof summary.activeClaimLimit === "number" && !summary.claimLimitReached && (
              <p className="text-xs text-muted-foreground">
                Đang giữ {summary.activeTimedClaimCount ?? 0}/{summary.activeClaimLimit} bài từ hàng đợi · Tự trả về hàng đợi sau {summary.claimGraceHours ?? 12} giờ quá hạn.
              </p>
            )}
          </div>
          {summary.eligibleQueueCount > 0 ? <Button size="sm" variant="outline" onClick={() => void handleClaimNext()} disabled={command.isPending || Boolean(summary.claimLimitReached)}>Nhận bài tiếp theo</Button> : <Button size="sm" variant="outline" onClick={() => onSwitchView("library")}>Mở Thư viện</Button>}
        </div>}
      </section> : activeTab === "ACCEPTED" ? <section aria-label="Các bài được chấp nhận" className="space-y-3">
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

          const primaryCtaLabel =
            evStatus === "COMPLETED"
              ? "Xem minh chứng"
              : evStatus === "AI_SUGGESTED" || evStatus === "IN_PROGRESS"
                ? readOnly ? "Xem minh chứng" : "Tiếp tục phân tích"
                : readOnly ? "Xem minh chứng" : "Phân tích bằng chứng";

          const openReading = () => {
            onSequenceChange?.(acceptedSequence);
            onOpenPaper(item.paperId, { roundId: item.roundId, section: "reading" });
          };
          const openHistory = () => {
            onSequenceChange?.(acceptedSequence);
            onOpenPaper(item.paperId, { roundId: item.roundId, section: "history" });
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
                <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={openHistory}>
                  <History size={13} aria-hidden="true" className="mr-1" />
                  Lịch sử đánh giá
                </Button>
                <Button size="sm" variant="outline" onClick={openReading}>
                  <BookOpen size={13} aria-hidden="true" className="mr-1.5" />
                  Xem bài báo
                </Button>
                {onOpenEvidence && (
                  <Button
                    size="sm"
                    variant={evStatus === "COMPLETED" ? "outline" : "default"}
                    onClick={() => onOpenEvidence(item.paperId, evStatus)}
                  >
                    {primaryCtaLabel}
                    <ArrowRight size={13} aria-hidden="true" className="ml-1.5" />
                  </Button>
                )}
              </>
            }
          >
            {own ? <EvaluationSummary item={own} paper={paper} /> : item.resolverName && <p className="text-xs text-muted-foreground">Người phân xử: {item.resolverName}</p>}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              <span>Nhóm chấp nhận ngày {new Date(item.acceptedAt).toLocaleDateString("vi-VN")}</span>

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
                    ? `Minh chứng: ${evVerified}/${evCount} đã kiểm chứng`
                    : evStatus === "AI_SUGGESTED"
                      ? `Minh chứng: ${evCount} gợi ý AI · Cần kiểm chứng`
                      : evStatus === "IN_PROGRESS"
                        ? `Minh chứng: ${evCount} bản nháp / chờ kiểm chứng`
                        : "Minh chứng: Chưa trích xuất"}
                </span>
              )}

              {usage && (usage.gapCount > 0 || usage.synthesisCount > 0 || usage.analysisSetCount > 0) && (
                <span className="text-muted-foreground">
                  {[
                    usage.gapCount > 0 ? `${usage.gapCount} Research Gap` : null,
                    usage.synthesisCount > 0 ? `${usage.synthesisCount} tổng hợp` : null,
                    usage.analysisSetCount > 0 ? `${usage.analysisSetCount} bộ phân tích` : null,
                  ].filter(Boolean).join(" · ")}
                </span>
              )}

              {citedBodyCount > 0 && citedBody[0] && (
                <Link
                  to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(citedBody[0].id)}`}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  title={citedBody.map(m => `${m.title} (\\cite{${m.citationKey}})`).join(", ")}
                >
                  Đã trích dẫn trong {citedBodyCount === 1 ? `bản thảo “${citedBody[0].title}”` : `${citedBodyCount} bản thảo`}
                </Link>
              )}

              {citedBodyCount === 0 && bibOnlyCount > 0 && bibOnly[0] && (
                <Link
                  to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(bibOnly[0].id)}`}
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
                  title="Tài liệu đã có trong tệp .bib nhưng chưa có lệnh trích dẫn trong nội dung .tex"
                >
                  Trong .bib ({bibOnly[0].title}) · Chưa trích dẫn trong nội dung
                </Link>
              )}
            </div>
          </WorkPaperCard>;
        })}
        {!filteredAccepted.length && <div className="py-10 text-center">
          <FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{q ? "Không tìm thấy bài phù hợp" : "Chưa có bài được chấp nhận"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{q ? "Thử tìm bằng từ khóa khác." : "Bài sẽ xuất hiện sau khi nhóm hoàn tất sàng lọc và chấp nhận tài liệu theo quy trình hiện hành."}</p>
        </div>}
      </section> : <section aria-label="Các bài đã đánh giá" className="space-y-3">
        {filteredEvaluations.map(([item, ...history]) => <EvaluationPaperCard key={item!.paperId} summary={summary} item={item!} onOpen={() => { onSequenceChange?.(evaluatedSequence); onOpenPaper(item!.paperId, { roundId: item!.roundId, section: "history" }); }}>
          {history.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Các vòng đã đánh giá trước ({history.length})</summary><div className="space-y-3 pt-3">{history.map(e => <div key={e.roundId} className="space-y-2"><EvaluationMetadata item={e} /><EvaluationSummary item={e} paper={workPaperFor(summary, e)} /><Button size="sm" variant="link" onClick={() => onOpenPaper(e.paperId, { roundId: e.roundId, section: "history" })}>Xem vòng này</Button></div>)}</div></details>}
        </EvaluationPaperCard>)}
        {filteredEvaluations.length === 0 && <div className="py-10 text-center"><FileText size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" /><h3 className="text-sm font-semibold">{evaluations.length ? "Không tìm thấy bài phù hợp" : "Chưa có bài đã đánh giá xong"}</h3><p className="mt-1 text-sm text-muted-foreground">{evaluations.length ? "Thử thay đổi bộ lọc hoặc từ khóa." : "Bài chỉ xuất hiện khi bạn đã gửi phiếu và nhóm có kết quả cuối cùng. Phiếu trước đó vẫn được giữ trong lịch sử bài báo."}</p></div>}
      </section>}
    </div>
    {adjudication && <ScreeningAdjudicationDialog projectId={projectId} roundId={adjudication.roundId} focusSection={adjudication.section} open onClose={() => { setAdjudication(null); void summaryQuery.refetch(); }} />}
  </div>;
}
