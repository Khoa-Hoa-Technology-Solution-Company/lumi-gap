import { useSearchParams } from "react-router-dom";
import { ScreeningStatusBadge } from "./screening-status-badge";
import { ScreeningDecisionChoices, screeningReviewOptions } from "./screening-decision-choices";
import { screeningChoiceTone, screeningStatusTone } from "../screening-status";
import { ScreeningTaskGuard } from "./screening-task-feedback";
import { RoundHistory, ReviewVersionHistory, ScreeningDecisionHistory, rescreenReasonLabels, rescreenReasonOptions, screeningOutcomeSummaryLabel, screeningStageLabel } from "./screening-round-history";
export { RoundHistory } from "./screening-round-history";
import { ScreeningConflictResolution, ScreeningDiscussionCountdown } from "./screening-conflict-resolution";
import { ScreeningPacketPreview } from "./screening-adjudication";
import { LibraryAssessment } from "./library-assessment";
import { LegacyScreeningRepair } from "./screening-legacy-repair";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Clock, Edit3, Eye, Info, ListChecks, RotateCcw, History, UserPlus, ShieldCheck, Lock, Settings2, Plus, StickyNote, Users } from "lucide-react";
import { toast } from "sonner";
import { hasMeaningfulResearchText, type ScreeningChoice, type ScreeningPaperRow, type ScreeningPhase, type ScreeningRescreenReasonCategory, type ScreeningRescreenRestrictionReason, type ScreeningRoundView, type ScreeningSettings, type WorkspacePerson } from "@trend/shared-types";
import { AssessmentContextFields, initialAssessmentContext, ReviewContextSummary } from "./assessment-context";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { researchApi } from "../api/project-research.api";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { useUnsavedWorkspace, canLeaveWorkspace } from "./workspace-common";
import { choiceLabels, screeningMetadataWarning, ScreeningError, ScreeningStatus, useScreeningCommand, isConflictedRound } from "./screening-common";
import { useAuthStore } from "@/stores/auth-store";
import { loadScreeningDraft, saveScreeningDraft, screeningDraftKey } from "../screening-draft";
import { PaperReadingPanel, type AssessmentReferencePayload } from "./paper-reading-panel";

export interface ScreeningFooterControl {
  canSubmit: boolean;
  disabledReason?: string;
  isPending: boolean;
  isEditing?: boolean;
  submitOnly: () => void;
  submitAndNext: () => void;
  cancelEdit?: () => void;
}

const SCREENING_PLACEHOLDER_RE = /^(?:nhập|thêm|mô tả ngắn|viết mô tả|ví dụ:|enter your|add your|describe your|placeholder|tbd\b|todo\b|chưa nhập)/i;
function filterMeaningfulItems(items?: string[] | null): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map(item => (typeof item === "string" ? item.trim() : ""))
    .filter(item => Boolean(item) && !SCREENING_PLACEHOLDER_RE.test(item) && hasMeaningfulResearchText(item));
}

export function ScreeningPaperDetail({
  projectId,
  paper,
  people,
  readOnly,
  collaborative = false,
  settings,
  relatedSection: _relatedSection,
  discussionRequested = false,
  onBack,
  hideTitleInLeft = false,
  hideBylineInLeft = false,
  mobilePane = "reading",
  expandedReading = false,
  onSwitchMobilePane,
  onSubmittedAdvance,
  onFooterControlChange,
  onHistoryTriggerChange,
  onOpenNotes,
  hideInlineSubmitFooter = false,
}: {
  onBack?: () => void;
  discussionRequested?: boolean;
  settings?: ScreeningSettings;
  collaborative?: boolean;
  projectId: string;
  paper: ScreeningPaperRow;
  people: WorkspacePerson[];
  readOnly: boolean;
  relatedSection?: ReactNode;
  hideTitleInLeft?: boolean;
  hideBylineInLeft?: boolean;
  mobilePane?: "reading" | "assessment";
  expandedReading?: boolean;
  onSwitchMobilePane?: (pane: "reading" | "assessment") => void;
  onSubmittedAdvance?: () => void;
  onFooterControlChange?: (control: ScreeningFooterControl | null) => void;
  onHistoryTriggerChange?: (meta: { count: number; open: () => void } | null) => void;
  onOpenNotes?: () => void;
  hideInlineSubmitFooter?: boolean;
}) {
  const overviewRef = useRef<HTMLDivElement>(null);
  const assessmentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (overviewRef.current) {
      if (typeof overviewRef.current.scrollTo === "function") {
        overviewRef.current.scrollTo({ top: 0, behavior: "instant" });
      } else {
        overviewRef.current.scrollTop = 0;
      }
    }
    if (assessmentRef.current) {
      if (typeof assessmentRef.current.scrollTo === "function") {
        assessmentRef.current.scrollTo({ top: 0, behavior: "instant" });
      } else {
        assessmentRef.current.scrollTop = 0;
      }
    }
  }, [paper.paperId, paper.round?.id]);

  const [roundPage, setRoundPage] = useState(1), [pastId, setPastId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [incomingReference, setIncomingReference] = useState<{ id: number; payload: AssessmentReferencePayload } | null>(null);

  const past = useResearchResource(projectId, ["screening-rounds", paper.paperId, roundPage], () => screeningApi.rounds(projectId, paper.paperId, roundPage));
  const current = paper.round;
  const round = pastId ? past.data?.items.find(r => r.id === pastId) : current;
  const metadataWarning = screeningMetadataWarning(paper);
  const useModalHistoryDialog = Boolean(onHistoryTriggerChange);

  const openDecisionHistory = () => {
    setHistoryOpen(true);
    if (!useModalHistoryDialog) {
      onSwitchMobilePane?.("reading");
      window.setTimeout(() => {
        overviewRef.current?.querySelector("#screening-decision-history")?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      }, 30);
    }
  };

  useEffect(() => {
    if (!onHistoryTriggerChange) return;
    onHistoryTriggerChange({
      count: past.data?.total ?? (round ? 1 : 0),
      open: () => setHistoryOpen(true),
    });
    return () => onHistoryTriggerChange(null);
  }, [onHistoryTriggerChange, past.data?.total, round]);

  const handleUseReference = (payload: AssessmentReferencePayload) => {
    setIncomingReference({ id: Date.now(), payload });
    onSwitchMobilePane?.("assessment");
    window.setTimeout(() => {
      assessmentRef.current?.querySelector<HTMLElement>('[data-screening-section="review"] textarea, [data-screening-section="review"] input.assessment-fulltext-input')?.focus();
    }, 60);
  };

  const blindActive = Boolean(round?.hiddenReviews && !round?.finalDecision);

  const standaloneContextFooter = !useModalHistoryDialog ? (
    <section className="paper-context-unified space-y-2.5 pt-3 border-t border-border/60" aria-label="Ngữ cảnh và lịch sử dự án">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-foreground">Ngữ cảnh &amp; lịch sử dự án</span>
        <span className="text-[11px] text-muted-foreground">
          Đề xuất bởi <strong className="text-foreground">{paper.proposer?.name ?? "Không có thông tin lịch sử"}</strong> · {new Date(paper.proposedAt).toLocaleDateString("vi-VN")}
        </span>
      </div>

      {blindActive ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Lý do đề xuất (thu gọn trong đánh giá mù để giảm thiên lệch)
          </summary>
          <div className="mt-1.5 pl-2 border-l border-border/70">
            <ProposalReason key={paper.paperId} projectId={projectId} paper={paper} readOnly={readOnly} />
          </div>
        </details>
      ) : (
        <ProposalReason key={paper.paperId} projectId={projectId} paper={paper} readOnly={readOnly} />
      )}

      {past.isError && <ScreeningError error={past.error} retry={() => void past.refetch()} />}
      {past.data?.legacy && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Phân loại lịch sử trước quy trình mới ({legacyLabel(String(past.data.legacy.status))})
          </summary>
          <div className="mt-1.5 pl-2.5 border-l border-border/70 space-y-1 text-muted-foreground">
            <p>Dữ liệu lịch sử, không suy diễn là đánh giá độc lập khi chưa có minh chứng.</p>
            {typeof past.data.legacy.inclusionReason === "string" && <p className="text-foreground">{past.data.legacy.inclusionReason}</p>}
            {typeof past.data.legacy.exclusionNote === "string" && <p className="text-foreground">{past.data.legacy.exclusionNote}</p>}
          </div>
        </details>
      )}
      {Boolean(past.data?.items.length) && (
        <ScreeningDecisionHistory
          rounds={past.data!.items}
          total={past.data!.total}
          page={roundPage}
          hasNext={past.data!.hasNext}
          selectedRoundId={pastId}
          open={historyOpen}
          onToggle={setHistoryOpen}
          onSelectRound={id => void canLeaveWorkspace().then(ok => { if (ok) setPastId(id); })}
          onPage={p => void canLeaveWorkspace().then(ok => { if (ok) { setPastId(null); setRoundPage(p); } })}
        />
      )}
    </section>
  ) : null;

  return (
    <>
      <section
        className="screening-detail paper-reading-layout"
        data-mobile-pane={mobilePane}
        data-expanded={expandedReading ? "true" : undefined}
        aria-label="Chi tiết sàng lọc"
      >
        <div ref={overviewRef} className="paper-reading-overview">
          {!hideTitleInLeft && (
            <div className="paper-reading-header-block">
              <h3 className="paper-reading-title">{paper.title}</h3>
            </div>
          )}
          {paper.notes?.trim() && (
            <section
              aria-label="Ghi chú tài liệu"
              className="mb-3 rounded-lg border border-amber-500/35 bg-amber-500/8 px-3.5 py-2.5 text-xs space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                  <StickyNote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Ghi chú tài liệu</span>
                </span>
                {!readOnly && onOpenNotes && (
                  <button
                    type="button"
                    onClick={onOpenNotes}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-amber-900/80 hover:text-amber-950 dark:text-amber-200/80 dark:hover:text-amber-100 underline-offset-2 hover:underline"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    <span>Chỉnh sửa</span>
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground/90">
                {paper.notes}
              </p>
            </section>
          )}
          {metadataWarning && <p className="screening-notice" role="status">{metadataWarning}</p>}
          <PaperReadingPanel
            projectId={projectId}
            paper={paper}
            round={round}
            readOnly={readOnly}
            onUseReference={handleUseReference}
            extraFooter={standaloneContextFooter}
            compactHeader={hideTitleInLeft}
            hideByline={hideBylineInLeft}
          />
        </div>

        <div ref={assessmentRef} className="paper-reading-assessment">
          {pastId && round && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/35 px-3 py-2 text-xs">
              <span>Đang xem <strong>Vòng {round.number}</strong> (lịch sử · chỉ đọc).</span>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setPastId(null)}>
                Quay lại vòng hiện tại
              </Button>
            </div>
          )}
          {round ? (
            <RoundContent
              onBack={onBack}
              key={round.id}
              discussionRequested={discussionRequested}
              projectId={projectId}
              initial={round}
              paper={paper}
              people={people}
              readOnly={readOnly || (!round.active && !round.canManage)}
              newRoundPhase={settings?.stages?.[0] ?? "TITLE_ABSTRACT"}
              projectSettings={settings}
              roundCount={past.data?.total ?? 1}
              onShowHistory={openDecisionHistory}
              onRescreened={() => { setPastId(null); void past.refetch(); }}
              incomingReference={incomingReference}
              onSubmittedAdvance={onSubmittedAdvance}
              onFooterControlChange={onFooterControlChange}
              hideInlineSubmitFooter={hideInlineSubmitFooter}
              hideInlineHistory={useModalHistoryDialog}
            />
          ) : collaborative && settings ? (
            <LibraryAssessment projectId={projectId} paperId={paper.paperId} round={null} settings={settings} readOnly={readOnly} />
          ) : (
            <BeginScreening key={paper.paperId} projectId={projectId} paper={paper} readOnly={readOnly} />
          )}
        </div>
      </section>

      {/* Single Access Point Dialog for History, Proposal Context & Audit Trail (when inside ReadingPaperModal) */}
      {useModalHistoryDialog && (
        <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
          <DialogContent className="max-w-2xl max-h-[85dvh] overflow-y-auto" data-no-i18n>
            <DialogHeader>
              <DialogTitle>Lịch sử &amp; Ngữ cảnh đánh giá</DialogTitle>
              <DialogDescription>
                Thông tin đề xuất, các vòng đánh giá và nhật ký sự kiện của tài liệu.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-5 text-sm">
              <section className="space-y-2 pb-4 border-b border-border/70">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <h4 className="font-semibold text-foreground">Ngữ cảnh đề xuất</h4>
                  <span className="text-muted-foreground">
                    Đề xuất bởi <strong className="text-foreground">{paper.proposer?.name ?? "Không rõ"}</strong> · {new Date(paper.proposedAt).toLocaleDateString("vi-VN")}
                  </span>
                </div>
                {blindActive ? (
                  <p className="text-xs text-muted-foreground">
                    Lý do đề xuất được bảo vệ trong vòng đánh giá mù để tránh ảnh hưởng tới đánh giá độc lập.
                  </p>
                ) : (
                  <ProposalReason key={paper.paperId} projectId={projectId} paper={paper} readOnly={readOnly} />
                )}
              </section>

              {past.data?.legacy && (
                <section className="space-y-1 pb-4 border-b border-border/70 text-xs">
                  <h4 className="font-semibold text-foreground">
                    Phân loại lịch sử trước quy trình mới ({legacyLabel(String(past.data.legacy.status))})
                  </h4>
                  <p className="text-muted-foreground">Dữ liệu lịch sử, không suy diễn là đánh giá độc lập khi chưa có minh chứng.</p>
                  {typeof past.data.legacy.inclusionReason === "string" && <p>{past.data.legacy.inclusionReason}</p>}
                  {typeof past.data.legacy.exclusionNote === "string" && <p>{past.data.legacy.exclusionNote}</p>}
                </section>
              )}

              {past.isError && <ScreeningError error={past.error} retry={() => void past.refetch()} />}

              {Boolean(past.data?.items.length) && (
                <section className="space-y-2 pb-4 border-b border-border/70">
                  <ScreeningDecisionHistory
                    rounds={past.data!.items}
                    total={past.data!.total}
                    page={roundPage}
                    hasNext={past.data!.hasNext}
                    selectedRoundId={pastId}
                    open
                    onToggle={() => { }}
                    onSelectRound={id => {
                      void canLeaveWorkspace().then(ok => {
                        if (ok) {
                          setPastId(id);
                          setHistoryOpen(false);
                        }
                      });
                    }}
                    onPage={p => void canLeaveWorkspace().then(ok => { if (ok) { setPastId(null); setRoundPage(p); } })}
                  />
                </section>
              )}

              {round && (
                <section className="space-y-2">
                  <h4 className="text-xs font-semibold text-foreground">Nhật ký vòng hiện tại</h4>
                  <RoundHistory projectId={projectId} round={round} people={people} readOnly={readOnly} />
                </section>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function BeginScreening({ projectId, paper, readOnly }: { projectId: string; paper: ScreeningPaperRow; readOnly: boolean }) {
  const command = useScreeningCommand(projectId), [confirmed, setConfirmed] = useState(false);
  return <div className="space-y-3"><p>Bắt đầu đánh giá và tự phân công reviewer theo quy trình của dự án.</p>{paper.legacyProvenance && <label className="screening-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Mở quy trình mới; giữ kết quả cũ trong lịch sử.</label>}<Button disabled={readOnly || command.isPending || paper.legacyProvenance && !confirmed} onClick={() => { const payload = { confirmRescreen: confirmed }; void command.run({ paperId: paper.paperId, ...payload }, clientKey => screeningApi.begin(projectId, paper.paperId, { ...payload, clientKey })); }}>Bắt đầu đánh giá độc lập</Button><ScreeningError error={command.error} /></div>;
}
function ConservativeAdvance({ projectId, round, readOnly }: { projectId: string; round: ScreeningRoundView; readOnly: boolean }) {
  const [reason, setReason] = useState(""), [version, setVersion] = useState(round.version), [confirmed, setConfirmed] = useState(false);
  const command = useScreeningCommand(projectId); useUnsavedWorkspace(Boolean(reason) || command.isPending);
  if (!round.canAdvanceConservatively && !reason) return null;
  const conservativeHint = reason.trim().length < 10
    ? `Nhập lý do tối thiểu 10 ký tự (còn thiếu ${10 - reason.trim().length} ký tự).`
    : !confirmed
      ? "Tick vào ô xác nhận bên trên để bật nút chuyển bước."
      : undefined;
  return <details><summary>Đọc toàn văn để làm rõ bất đồng</summary><form className="screening-form mt-3" onSubmit={async e => { e.preventDefault(); if (!round.canAdvanceConservatively || !confirmed || version !== round.version) return; const payload = { reason, confirmed: true, expectedVersion: version }; if (await command.run({ roundId: round.id, ...payload }, clientKey => screeningApi.advanceConservatively(projectId, round.id, { ...payload, clientKey }))) { setReason(""); setConfirmed(false); } }}><p>Quy trình cho phép chuyển bước vì chưa có người phân xử đủ điều kiện. Hai phiếu và bất đồng ở vòng tóm tắt vẫn được lưu; bài chưa được chọn cho phân tích.</p><label>Lý do cần đọc toàn văn<textarea value={reason} minLength={10} maxLength={2000} required onChange={e => { if (!reason) setVersion(round.version); setReason(e.target.value); setConfirmed(false); }} /></label><label className="screening-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Tôi hiểu bước này không xác nhận đã giải quyết bất đồng.</label>{version !== round.version && <Button type="button" variant="outline" onClick={() => { setVersion(round.version); setConfirmed(false); }}>Tôi đã kiểm tra vòng hiện tại</Button>}<div className="flex flex-wrap items-center gap-2"><Button disabled={readOnly || !round.canAdvanceConservatively || command.isPending || !confirmed || version !== round.version || reason.trim().length < 10}>Chuyển sang đọc toàn văn</Button>{conservativeHint && !readOnly && round.canAdvanceConservatively && <span className="text-xs text-muted-foreground">{conservativeHint}</span>}</div><ScreeningError error={command.error} /></form></details>;
}

function legacyLabel(status: string) { return status === "INCLUDED" ? "Phù hợp" : status === "EXCLUDED" ? "Không phù hợp" : status === "BACKGROUND" ? "Tài liệu tham khảo nền" : status === "MAYBE" ? "Đang xem xét" : "Chưa xem xét"; }

function RoundContent(props: Parameters<typeof RoundContentInner>[0]) {
  return <ScreeningTaskGuard projectId={props.projectId} roundId={props.initial.id}><RoundContentInner {...props} /></ScreeningTaskGuard>;
}
function RoundContentInner({
  projectId,
  initial,
  paper,
  people,
  readOnly: projectReadOnly,
  newRoundPhase,
  projectSettings,
  discussionRequested = false,
  onBack,
  roundCount = 1,
  onShowHistory,
  onRescreened,
  incomingReference,
  onSubmittedAdvance,
  onFooterControlChange,
  hideInlineSubmitFooter = false,
  hideInlineHistory = false,
}: {
  onBack?: () => void;
  discussionRequested?: boolean;
  projectId: string;
  initial: ScreeningRoundView;
  paper?: ScreeningPaperRow;
  people: WorkspacePerson[];
  readOnly: boolean;
  newRoundPhase: "TITLE_ABSTRACT" | "FULL_TEXT";
  projectSettings?: ScreeningSettings;
  roundCount?: number;
  onShowHistory?: () => void;
  onRescreened?: () => void;
  incomingReference?: { id: number; payload: AssessmentReferencePayload } | null;
  onSubmittedAdvance?: () => void;
  onFooterControlChange?: (control: ScreeningFooterControl | null) => void;
  hideInlineSubmitFooter?: boolean;
  hideInlineHistory?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const data = useResearchResource(projectId, ["screening-round", initial.id], () => screeningApi.detail(projectId, initial.id), true, r => Boolean(r?.active && !r.finalDecision));
  const round = data.data ?? initial;
  const readOnly = projectReadOnly || Boolean(round.legacyNeedsAudit);
  const claimCommand = useScreeningCommand(projectId);
  const queryClient = useQueryClient();
  const [hadReviewAccess, setHadReviewAccess] = useState(initial.canReview && !initial.legacyNeedsAudit);
  const [hadManagementAccess, setHadManagementAccess] = useState(initial.canManage || initial.canFinalize || Boolean(initial.canDefer));
  const [isEditingVote, setIsEditingVote] = useState(false);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  useEffect(() => {
    if (round.canReview && !round.legacyNeedsAudit) setHadReviewAccess(true);
    if (round.canManage || round.canFinalize || round.canDefer || round.canReopenOwn) setHadManagementAccess(true);
  }, [round.canReview, round.canManage, round.canFinalize, round.canDefer, round.canReopenOwn, round.legacyNeedsAudit]);

  const legacyNotice = round.legacyNeedsAudit && <LegacyScreeningRepair projectId={projectId} paperId={round.paperId} phase={newRoundPhase} canManage={!projectReadOnly && round.active && round.canManage} />;

  const conflicted = isConflictedRound(round);
  const canEditOwnVote = !readOnly && Boolean(round.active && !round.finalDecision && !conflicted && !round.unblindedAt && round.completed < 2 && !round.assignments.some(a => a.id !== round.myAssignmentId && a.completed) && round.myAssignmentId && round.myReview);
  const ownVoteInTeam = !round.hiddenReviews && !canEditOwnVote && Boolean(round.myReview && round.reviews.some(review => review.assignmentId === round.myAssignmentId));

  const isTeamScreening = round.settings?.workflowKind === "TEAM_SCREENING";
  const roundHeaderLabel = isTeamScreening
    ? (round.number > 1 ? `Đánh giá mức độ phù hợp (Lần ${round.number})` : "Đánh giá mức độ phù hợp")
    : `Vòng ${round.number} · ${round.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề và tóm tắt"}`;

  if (round.status === "CLOSED_UNRESOLVED") {
    return (
      <ClosedUnresolvedRound
        projectId={projectId}
        round={round}
        paper={paper}
        people={people}
        readOnly={readOnly}
        roundCount={roundCount}
        hideInlineHistory={hideInlineHistory}
        onShowHistory={onShowHistory}
        onRescreened={onRescreened}
      />
    );
  }

  if (round.status === "WAITING_FULLTEXT") return <section data-screening-section="review" className="space-y-4">
    <h4 className="font-semibold">Qua vòng tiêu đề / tóm tắt · Chờ toàn văn</h4>
    <p className="text-sm text-muted-foreground">Bài chưa được chấp nhận cuối. Đính kèm PDF trong phần tài liệu nguồn. Khi có toàn văn, mở vòng mới với hai phiếu độc lập.</p>
    {round.canResumeFullText && <ResumeFullText projectId={projectId} round={round} />}
    <div className="rescreen-result-actions">
      {onShowHistory && (
        <Button type="button" variant="ghost" size="sm" className="text-xs gap-1.5" onClick={onShowHistory}>
          <History size={13} aria-hidden="true" />
          Lịch sử đánh giá{roundCount > 1 ? ` (${roundCount})` : ""}
        </Button>
      )}
      <RescreenAction projectId={projectId} round={round} paper={paper} readOnly={readOnly} onSuccess={onRescreened} />
    </div>
    <PendingRescreenProposalCard projectId={projectId} round={round} readOnly={readOnly} onResolved={onRescreened} />
    <RoundHistory projectId={projectId} round={round} people={people} readOnly />
    {round.canManage && <OwnerActions projectId={projectId} round={round} people={people} readOnly={readOnly} />}
  </section>;

  if (round.settings.reviewMode === "COLLABORATIVE" && (!conflicted || Boolean(round.finalDecision))) {
    const includeCount = round.reviews.filter(r => r.decision === "INCLUDE").length;
    const excludeCount = round.reviews.filter(r => r.decision === "EXCLUDE").length;
    const unsureCount = round.reviews.filter(r => r.decision === "UNSURE").length;
    const isUnanimous = round.reviews.length > 1 && (includeCount === round.reviews.length || excludeCount === round.reviews.length);
    const hasDisagreement = round.reviews.length > 1 && !isUnanimous;

    return (
      <div className="space-y-3">
        {legacyNotice}
        {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
        <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-muted/40 border border-border/60">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <Users size={14} className="text-primary shrink-0" />
            <span>Đánh giá cộng tác</span>
          </div>
          <div className="text-muted-foreground">
            Người phụ trách chọn bài: <strong className="text-foreground">{round.finalizer.name}</strong>
          </div>
        </div>

        {(!round.finalDecision || !ownVoteInTeam) && <LibraryAssessment projectId={projectId} paperId={round.paperId} round={round} settings={round.settings} readOnly={readOnly} />}

        {hasDisagreement && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs">
            <AlertTriangle size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="flex-1">
              <strong>Có ý kiến khác nhau:</strong> {includeCount} Phù hợp · {excludeCount} Không phù hợp{unsureCount > 0 ? ` · ${unsureCount} Chưa chắc chắn` : ""}. Cần trao đổi để thống nhất trước khi chốt.
            </div>
          </div>
        )}
        {isUnanimous && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs">
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="flex-1">
              <strong>Đồng thuận nhóm ({round.reviews.length}/{round.reviews.length}):</strong> Tất cả thành viên đều chọn {includeCount > 0 ? "Phù hợp" : "Không phù hợp"}.
            </div>
          </div>
        )}

        {round.status === "NEEDS_RESOLUTION" && !hasDisagreement && (
          <p className="screening-notice text-xs">Cần xem xét thêm. Nhóm có thể đối chiếu tiêu chí, thảo luận và cập nhật ý kiến.</p>
        )}

        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Ý kiến các thành viên ({round.reviews.length})</span>
            <span>{round.completed}/{round.assigned} đã gửi</span>
          </div>

          {round.reviews.length ? (
            <ul className="space-y-2">
              {round.reviews.map(r => {
                const reviewerName = round.assignments.find(a => a.id === r.assignmentId)?.name ?? "Thành viên";
                const isMe = r.assignmentId === round.myAssignmentId;
                return (
                  <li
                    key={r.id}
                    className="p-3 rounded-lg border text-xs bg-[hsl(var(--content-bg))] space-y-1.5 transition-shadow"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <strong className="text-foreground text-xs font-semibold">
                          {reviewerName}{isMe ? " (Bạn)" : ""}
                        </strong>
                        <ScreeningStatusBadge tone={screeningChoiceTone(r.decision)}>{choiceLabels[r.decision]}</ScreeningStatusBadge>
                      </div>
                      <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <span>Phiên bản {r.revision}</span>
                        <span>·</span>
                        <span>{new Date(r.submittedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} {new Date(r.submittedAt).toLocaleDateString("vi-VN")}</span>
                      </div>
                    </div>

                    {r.exclusionReason && (
                      <p className="text-xs text-rose-700 dark:text-rose-400 bg-rose-50/60 dark:bg-rose-950/20 px-2 py-1 rounded border border-rose-200/50">
                        <strong>Lý do:</strong> {r.exclusionReason}
                      </p>
                    )}
                    {r.comment && (
                      <p className="text-xs text-muted-foreground italic bg-muted/30 px-2 py-1 rounded">
                        {r.comment}
                      </p>
                    )}
                    <ReviewContextSummary review={r} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground italic py-1">Chưa có ý kiến từ các thành viên khác.</p>
          )}
        </div>

        {round.finalDecision && (
          <div className="screening-tone screening-status-surface screening-notice screening-final-decision" data-tone={screeningStatusTone({ status: round.finalDecision.decision })} data-decision={round.finalDecision.decision}>
            <h4 className="screening-status-text">{round.finalDecision.decision === "INCLUDED" ? (round.extractionReady === false ? "Đã qua giai đoạn này · Cần đánh giá toàn văn" : "Đã chọn cho phân tích") : round.finalDecision.decision === "BACKGROUND" ? "Tài liệu tham khảo nền" : "Không chọn cho phân tích"}</h4>
            <p>{round.finalDecision.reason}</p>
            <small>{people.find(p => p.id === round.finalDecision?.resolverId)?.name ?? round.finalizer.name} · {new Date(round.finalDecision.createdAt).toLocaleString("vi-VN")}</small>
          </div>
        )}
        {!round.legacyNeedsAudit && <OwnerActions projectId={projectId} round={round} people={people} readOnly={readOnly} />}
        <RoundHistory projectId={projectId} round={round} people={people} readOnly={readOnly} />
      </div>
    );
  }

  if (conflicted && !round.finalDecision) {
    return (
      <div className="screening-resolution-round" data-screening-section="discussion">
        {legacyNotice}
        <div className="screening-resolution-round-heading">
          <h4>{roundHeaderLabel}</h4>
          <div className="screening-resolution-round-status flex flex-wrap items-center justify-end gap-1.5">
            {!round.consensus && <ScreeningDiscussionCountdown round={round} />}
            <ScreeningStatus status={round.status} round={round} />
          </div>
        </div>
        {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
        {round.roundRecovery && (
          <RoundRecoveryBanner
            projectId={projectId}
            round={round}
            paper={paper}
            readOnly={projectReadOnly}
            onRecovered={onRescreened}
          />
        )}
        <ScreeningConflictResolution
          onBack={onBack}
          discussionRequested={discussionRequested}
          projectId={projectId}
          round={round}
          paper={paper}
          people={people}
          readOnly={readOnly}
        />
        {round.canAdvanceConservatively && <ConservativeAdvance projectId={projectId} round={round} readOnly={readOnly} />}
        {!round.legacyNeedsAudit && (round.canManage || round.canFinalize) && (
          <details className="owner-actions-details">
            <summary className="cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground">
              <Settings2 className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />Tùy chọn quản lý vòng (Dành cho chủ dự án)
            </summary>
            <div className="mt-2 pt-2 border-t">
              <OwnerActions projectId={projectId} round={round} people={people} readOnly={readOnly} />
            </div>
          </details>
        )}
      </div>
    );
  }

  return (
    <>
      {legacyNotice}
      {round.rescreening && (
        <section role="status" aria-label="Thông tin đánh giá lại" className="rescreen-banner">
          <div className="rescreen-banner-head">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <RotateCcw size={14} className="text-primary shrink-0" aria-hidden="true" />
              <span>Đang đánh giá lại · Vòng {round.number}</span>
            </div>
            {round.publishedResult && (
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
                Kết quả trước đó (Vòng {round.publishedResult.number}): {screeningOutcomeSummaryLabel(round.publishedResult.status)}
              </span>
            )}
          </div>
          <div className="rescreen-banner-meta">
            <p className="text-xs text-muted-foreground">
              Kết quả vòng {round.publishedResult?.number ?? Math.max(1, round.number - 1)} vẫn có hiệu lực cho tập nghiên cứu cho đến khi cả hai reviewer hoàn tất vòng mới.
            </p>
            {round.rescreenContext && (
              <div className="pt-1 border-t border-border/60 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span>Mở lại bởi <strong className="text-foreground">{round.rescreenContext.openedByName}</strong></span>
                  <span>·</span>
                  <time dateTime={round.rescreenContext.openedAt}>{new Date(round.rescreenContext.openedAt).toLocaleString("vi-VN")}</time>
                  {round.rescreenContext.reasonCategory && (
                    <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                      {rescreenReasonLabels[round.rescreenContext.reasonCategory]}
                    </span>
                  )}
                </div>
                {round.rescreenContext.reason && (
                  <p className="text-xs text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {round.rescreenContext.reason}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      )}
      {(() => {
        const isSoloMode = round.settings.reviewMode === "SIMPLE" && round.settings.requiredReviewers === 1;
        const isSystematicMode = round.settings.workflowKind === "SYSTEMATIC_REVIEW" || round.settings.screeningMode === "TWO_STAGE";
        const deadlockedUnsubmitted = Boolean(
          round.roundRecovery?.kind === "UNSUBMITTED_MISMATCH" &&
          round.roundRecovery.eligibleReviewerCount < round.roundRecovery.requiredReviewers,
        );
        const myAssignment = round.assignments.find(a => a.id === round.myAssignmentId);
        const meaningfulObjectives = filterMeaningfulItems(round.settings.researchObjectives);
        const meaningfulRqs = filterMeaningfulItems(round.settings.researchQuestions);
        const meaningfulInclusion = filterMeaningfulItems(round.settings.inclusionCriteria);
        const meaningfulExclusion = filterMeaningfulItems(round.settings.exclusionCriteria);
        const hasScreeningCriteria = Boolean(meaningfulInclusion.length || meaningfulExclusion.length);
        const projectHasSavedCriteria = Boolean(
          filterMeaningfulItems(projectSettings?.inclusionCriteria).length ||
          filterMeaningfulItems(projectSettings?.exclusionCriteria).length,
        );
        const openSettingsView = () => {
          const next = new URLSearchParams(params);
          const returnView = params.get("view") ?? "queue";
          next.set("tab", "members");
          next.set("team", "screening");
          next.set("focus", "criteria");
          next.set("returnPaper", paper?.paperId ?? round.paperId);
          next.set("returnView", returnView);
          next.delete("view");
          next.delete("paper");
          next.delete("source");
          next.delete("round");
          next.delete("section");
          void canLeaveWorkspace().then(ok => { if (ok) setParams(next); });
        };

        const modeTitle = isSoloMode
          ? "Đánh giá cá nhân"
          : isSystematicMode
            ? `Tổng quan hệ thống · ${round.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề & Tóm tắt"}`
            : `Đánh giá độc lập${round.phase === "FULL_TEXT" ? " · Toàn văn" : ""}`;

        const shortStatus = isSoloMode
          ? round.finalDecision
            ? round.finalDecision.decision === "INCLUDED"
              ? "Đã lưu · Phù hợp"
              : "Đã lưu · Không phù hợp"
            : "Chưa đánh giá"
          : `${round.completed}/${round.settings.requiredReviewers} đã đánh giá`;

        const showReviewForm = !deadlockedUnsubmitted && ((!round.legacyNeedsAudit && round.canReview) || hadReviewAccess || isEditingVote);

        if (round.legacyNeedsAudit && !hadReviewAccess) {
          return (
            <div className="space-y-4">
              {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
              {!round.hiddenReviews && round.reviews.length > 0 && (
                <section className="space-y-2.5 border-t border-border/70 pt-3">
                  <h4 className="text-xs font-semibold text-muted-foreground">Phiếu đã ghi ở vòng cũ</h4>
                  <ul className="screening-team-reviews">
                    {round.reviews.map(r => (
                      <li key={r.id}>
                        <strong>
                          {round.assignments.find(a => a.id === r.assignmentId)?.name ?? "Thành viên"} ·{" "}
                          <ScreeningStatusBadge tone={screeningChoiceTone(r.decision)}>{choiceLabels[r.decision]}</ScreeningStatusBadge>
                        </strong>
                        {r.exclusionReason && <p>Lý do loại: {r.exclusionReason}</p>}
                        {r.comment && <p>{r.comment}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          );
        }

        return (
          <div className="space-y-5">
            {/* 1. Mode + Short Status (Zero 0/2 or blind noise in Solo mode) */}
            <header className="space-y-2 pb-4 border-b border-border/70" aria-label="Ngữ cảnh sàng lọc">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-foreground">{modeTitle}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-medium tabular-nums ${round.finalDecision?.decision === "INCLUDED"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : round.finalDecision?.decision === "EXCLUDED"
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-muted-foreground"
                      }`}
                  >
                    {shortStatus}
                  </span>
                  {!isSoloMode && round.status !== "IN_REVIEW" && round.status !== "NOT_REVIEWED" && (
                    <ScreeningStatus status={round.status} round={round} />
                  )}
                </div>
              </div>

              {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}

              {/* Team-only compact viewer status + claim button (NEVER rendered for Solo) */}
              {!isSoloMode && !deadlockedUnsubmitted && (
                <div className="space-y-2" data-screening-section="claim-slot">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-1">
                      {myAssignment
                        ? myAssignment.completed
                          ? round.finalDecision
                            ? "Vòng đánh giá đã hoàn tất"
                            : "Bạn đã gửi phiếu · Đang chờ reviewer còn lại"
                          : myAssignment.dueAt
                            ? myAssignment.overdue && myAssignment.graceEndsAt
                              ? <>
                                <span>Bạn đang đánh giá ·</span>
                                <span className="font-medium text-rose-700 dark:text-rose-400">Quá hạn</span>
                                <span>(tự trả về hàng đợi sau</span>
                                <time
                                  dateTime={myAssignment.graceEndsAt}
                                  className="inline-flex items-center rounded bg-rose-500/12 px-1.5 py-0.5 font-medium tabular-nums text-rose-800 dark:bg-rose-400/15 dark:text-rose-300"
                                >
                                  {new Date(myAssignment.graceEndsAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}
                                </time>
                                <span>)</span>
                              </>
                              : <>
                                <span>Bạn đang đánh giá · Hạn</span>
                                <time
                                  dateTime={myAssignment.dueAt}
                                  className="inline-flex items-center rounded bg-amber-500/12 px-1.5 py-0.5 font-medium tabular-nums text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
                                >
                                  {new Date(myAssignment.dueAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" })}
                                </time>
                                {myAssignment.canExtend === false && (
                                  <span>· Đã gia hạn {myAssignment.extensionCount ?? 1}/{myAssignment.maxExtensions ?? 1}</span>
                                )}
                              </>
                            : "Bạn đang đánh giá · Không giới hạn thời gian"
                        : round.finalDecision
                          ? "Vòng đánh giá đã hoàn tất"
                          : round.canClaim && !readOnly
                            ? `Còn ${round.settings.requiredReviewers - round.assigned} suất trống`
                            : round.claimBlockedReason
                              ? round.claimBlockedReason
                              : round.proposerExcluded
                                ? "Người đề xuất không tự đánh giá trong vòng mù"
                                : round.assigned >= round.settings.requiredReviewers
                                  ? `Bạn chưa giữ suất đánh giá · Đã đủ ${round.assigned}/${round.settings.requiredReviewers} reviewer`
                                  : readOnly
                                    ? "Chế độ chỉ xem"
                                    : "Bạn chưa giữ suất đánh giá."}
                    </span>
                    {!round.finalDecision && !readOnly && round.active && !round.unblindedAt && myAssignment && myAssignment.active && !myAssignment.completed && myAssignment.dueAt && myAssignment.canExtend !== false && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2.5 text-xs font-medium text-foreground"
                        disabled={claimCommand.isPending}
                        onClick={async () => {
                          const ok = await claimCommand.run(
                            { roundId: round.id, action: "extend" },
                            clientKey => screeningApi.extend(projectId, round.id, { clientKey }),
                          );
                          if (ok) {
                            toast.success("Đã gia hạn thêm 24 giờ.");
                            void queryClient.invalidateQueries({ queryKey: ["project-research"] });
                            void data.refetch();
                          }
                        }}
                      >
                        <Clock size={12} aria-hidden="true" />
                        {claimCommand.isPending ? "Đang gia hạn…" : "Gia hạn +24h"}
                      </Button>
                    )}
                    {!round.finalDecision && !readOnly && !round.myAssignmentId && round.canClaim && !round.roundRecovery && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={claimCommand.isPending}
                        onClick={async () => {
                          const ok = await claimCommand.run(
                            { roundId: round.id, action: "claim" },
                            clientKey => screeningApi.claim(projectId, round.id, { clientKey }),
                          );
                          if (ok) {
                            toast.success("Đã nhận lượt đánh giá.");
                            void queryClient.invalidateQueries({ queryKey: ["project-research"] });
                            void data.refetch();
                          }
                        }}
                      >
                        <UserPlus size={13} aria-hidden="true" />
                        {claimCommand.isPending ? "Đang nhận…" : "Nhận lượt đánh giá"}
                      </Button>
                    )}
                  </div>
                  <ScreeningError error={claimCommand.error} />
                  {round.assignments.length > 0 && (
                    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground" aria-label="Reviewer được phân công">
                      {round.assignments.map(a => (
                        <li key={a.id} className="inline-flex items-center gap-1.5">
                          <UserAvatar
                            src={a.avatarUrl ?? people.find(p => p.id === a.reviewerId)?.avatarUrl}
                            name={a.name}
                            className="h-5 w-5 shrink-0 rounded-full text-[10px]"
                          />
                          <span className="font-medium text-foreground">{a.name}{a.id === round.myAssignmentId ? " (Bạn)" : ""}</span>
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none ring-1 ring-inset ${
                              a.completed
                                ? "bg-emerald-500/12 text-emerald-700 ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25"
                                : a.overdue
                                  ? "bg-rose-500/12 text-rose-700 ring-rose-500/20 dark:bg-rose-400/15 dark:text-rose-300 dark:ring-rose-400/25"
                                  : "bg-amber-500/12 text-amber-800 ring-amber-500/20 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/25"
                            }`}
                            data-tone={a.completed ? "success" : a.overdue ? "warning" : "neutral"}
                          >
                            {a.completed ? "Đã gửi" : a.overdue ? "Quá hạn" : "Đang chờ"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Preserved accessibility context for team assignments & blind status */}
              {!isSoloMode && (
                <>
                  <section className="sr-only" aria-label="Phân công đánh giá của vòng">
                    <h5>Người đánh giá được phân công ({round.assigned})</h5>
                    <p>{people.length > 0 ? `Nhóm có ${people.length} thành viên đủ điều kiện đánh giá. ` : ""}Quy trình của vòng yêu cầu {round.settings.requiredReviewers} reviewer. {round.completed}/{round.settings.requiredReviewers} phiếu đã gửi.</p>
                    {round.myAssignmentId && <p>Bạn là reviewer được phân công cho vòng này.</p>}
                  </section>
                  {round.hiddenReviews && (
                    <p className="sr-only">Phiếu và nhận xét của người khác đang được ẩn cho đến khi đủ phiếu.</p>
                  )}
                </>
              )}
            </header>

            {/* Single Recovery Panel (when team-size / config mismatch exists) */}
            {round.roundRecovery && (
              <RoundRecoveryBanner
                projectId={projectId}
                round={round}
                paper={paper}
                readOnly={projectReadOnly}
                onRecovered={onRescreened}
              />
            )}

            {/* 2, 3, 4. Compact Criteria & Context Trigger + Pop-up Dialog (zero layout shift inside right pane) */}
            <section className="paper-criteria-snapshot space-y-2" data-screening-section="criteria" aria-label="Bối cảnh và tiêu chí sàng lọc của vòng">
              {(meaningfulObjectives.length > 0 || meaningfulRqs.length > 0 || meaningfulInclusion.length > 0 || meaningfulExclusion.length > 0) && (
                <>
                  <button
                    type="button"
                    onClick={() => setCriteriaOpen(true)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/50 hover:border-border-strong"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground min-w-0">
                      <ListChecks className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate">Tiêu chí &amp; câu hỏi nghiên cứu</span>
                    </span>
                    <span className="inline-flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      <span>
                        {[
                          meaningfulInclusion.length > 0 ? `${meaningfulInclusion.length} đưa vào` : null,
                          meaningfulExclusion.length > 0 ? `${meaningfulExclusion.length} loại` : null,
                          meaningfulRqs.length > 0 ? `${meaningfulRqs.length} câu hỏi` : null,
                          meaningfulObjectives.length > 0 ? `${meaningfulObjectives.length} mục tiêu` : null,
                        ].filter(Boolean).join(" · ")}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-primary">
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Xem
                      </span>
                    </span>
                  </button>

                  {/* Accessible screen-reader summary of frozen round criteria */}
                  <div className="sr-only">
                    {meaningfulObjectives.join(" ")} {meaningfulRqs.join(" ")} {meaningfulInclusion.join(" ")} {meaningfulExclusion.join(" ")}
                  </div>

                  <Dialog open={criteriaOpen} onOpenChange={setCriteriaOpen}>
                    <DialogContent className="max-w-lg max-h-[82dvh] flex flex-col gap-0 p-0 overflow-hidden" data-no-i18n>
                      <DialogHeader className="border-b border-border px-5 py-4">
                        <DialogTitle className="flex items-center gap-2 text-base">
                          <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
                          <span>Tiêu chí &amp; câu hỏi nghiên cứu</span>
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                          Tiêu chí áp dụng cho vòng đánh giá hiện tại (v{round.settings.version || 1}).
                        </DialogDescription>
                      </DialogHeader>

                      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                        {meaningfulInclusion.length > 0 && (
                          <div className="space-y-1.5" data-criteria-block="inclusion">
                            <h4 className="!m-0 text-xs font-semibold text-foreground flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
                              <span>Tiêu chí đưa vào ({meaningfulInclusion.length})</span>
                            </h4>
                            <ul className="space-y-1.5 pl-3 border-l-2 border-emerald-500/50 text-sm leading-relaxed text-foreground/90">
                              {meaningfulInclusion.map((item, idx) => <li key={`inc-${idx}`}>{item}</li>)}
                            </ul>
                          </div>
                        )}

                        {meaningfulExclusion.length > 0 && (
                          <div className="space-y-1.5" data-criteria-block="exclusion">
                            <h4 className="!m-0 text-xs font-semibold text-foreground flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-rose-600 shrink-0" />
                              <span>Tiêu chí loại ({meaningfulExclusion.length})</span>
                            </h4>
                            <ul className="space-y-1.5 pl-3 border-l-2 border-rose-500/50 text-sm leading-relaxed text-foreground/90">
                              {meaningfulExclusion.map((item, idx) => <li key={`exc-${idx}`}>{item}</li>)}
                            </ul>
                          </div>
                        )}

                        {meaningfulRqs.length > 0 && (
                          <div className="space-y-1.5" data-criteria-block="questions">
                            <h4 className="!m-0 text-xs font-semibold text-foreground">Câu hỏi nghiên cứu ({meaningfulRqs.length})</h4>
                            <ul className="space-y-1.5 pl-3 border-l-2 border-border text-sm leading-relaxed text-muted-foreground">
                              {meaningfulRqs.map((item, idx) => <li key={`rq-${idx}`}>{item}</li>)}
                            </ul>
                          </div>
                        )}

                        {meaningfulObjectives.length > 0 && (
                          <div className="space-y-1.5" data-criteria-block="objectives">
                            <h4 className="!m-0 text-xs font-semibold text-foreground">Mục tiêu nghiên cứu ({meaningfulObjectives.length})</h4>
                            <ul className="space-y-1.5 pl-3 border-l-2 border-border text-sm leading-relaxed text-muted-foreground">
                              {meaningfulObjectives.map((item, idx) => <li key={`obj-${idx}`}>{item}</li>)}
                            </ul>
                          </div>
                        )}
                      </div>

                      <DialogFooter className="border-t border-border bg-muted/20 px-5 py-3 flex items-center justify-between sm:justify-between gap-2">
                        {!readOnly && round.canManage ? (
                          <button
                            type="button"
                            className="text-xs font-medium text-primary hover:underline"
                            onClick={() => {
                              setCriteriaOpen(false);
                              openSettingsView();
                            }}
                          >
                            Chỉnh sửa tiêu chí
                          </button>
                        ) : <span />}
                        <Button type="button" size="sm" variant="outline" onClick={() => setCriteriaOpen(false)}>
                          Đóng
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </>
              )}

              {!hasScreeningCriteria && (
                <div
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-dashed border-border bg-background/70 px-3 py-2.5 text-xs text-muted-foreground"
                  data-screening-section="criteria-empty"
                >
                  <p className="min-w-0 flex-1 leading-relaxed">
                    {projectHasSavedCriteria
                      ? round.completed > 0
                        ? "Vòng này được mở trước khi nhóm thiết lập tiêu chí. Các vòng đã có phiếu luôn giữ nguyên tiêu chí ban đầu để đảm bảo liêm chính."
                        : "Dự án đã có tiêu chí mới hơn nhưng vòng cũ này chưa đồng bộ. Hãy lưu lại cấu hình (tick áp dụng cho bài chưa có phiếu) để cập nhật."
                      : isSystematicMode
                        ? "Tổng quan hệ thống yêu cầu thiết lập tiêu chí giao thức rõ ràng trước khi áp dụng cho vòng mới."
                        : "Chưa thiết lập tiêu chí đưa vào và tiêu chí loại. Bạn vẫn có thể đánh giá sơ bộ theo định hướng đề tài, nhưng độ nhất quán giữa các bài sẽ hạn chế."}
                  </p>
                  {!readOnly && (!projectHasSavedCriteria || round.completed === 0) && (
                    <button
                      type="button"
                      className="shrink-0 font-semibold text-primary hover:underline"
                      onClick={openSettingsView}
                    >
                      {projectHasSavedCriteria ? "Mở cấu hình tiêu chí" : "Thiết lập tiêu chí"}
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* 5. Hairline Divider */}
            {!deadlockedUnsubmitted && <hr className="border-border" />}

            {/* 6, 7, 8, 9, 10. Decision Form or Saved Result */}
            {!deadlockedUnsubmitted && (!ownVoteInTeam || isEditingVote) && (
              <div className="space-y-4" data-screening-section="review">
                {round.myReview && !isEditingVote ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ScreeningStatusBadge tone={screeningChoiceTone(round.myReview.decision)}>
                          {choiceLabels[round.myReview.decision]}
                        </ScreeningStatusBadge>
                        <span className="text-xs text-muted-foreground">
                          {isSoloMode ? "Đánh giá cá nhân" : `Phiên bản ${round.myReview.revision}`} · {new Date(round.myReview.submittedAt).toLocaleString("vi-VN")}
                        </span>
                      </div>
                      {canEditOwnVote && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 text-xs gap-1.5"
                          onClick={() => setIsEditingVote(true)}
                        >
                          <Edit3 size={12} aria-hidden="true" />
                          Đổi đánh giá của tôi
                        </Button>
                      )}
                    </div>
                    {round.myReview.exclusionReason && (
                      <p className="text-sm text-foreground">
                        <span className="font-medium text-rose-700 dark:text-rose-400">Lý do loại: </span>
                        {round.myReview.exclusionReason}
                      </p>
                    )}
                    {round.myReview.comment && (
                      <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">{round.myReview.comment}</p>
                    )}
                    <ReviewContextSummary review={round.myReview} />
                  </div>
                ) : showReviewForm ? (
                  <ReviewForm
                    projectId={projectId}
                    round={round}
                    readOnly={readOnly}
                    initialDecision={isEditingVote && round.myReview ? round.myReview.decision : undefined}
                    initialReason={isEditingVote && round.myReview ? (round.myReview.decision === "EXCLUDE" ? round.myReview.exclusionReason : round.myReview.comment) : undefined}
                    onCancel={isEditingVote ? () => setIsEditingVote(false) : undefined}
                    incomingReference={incomingReference}
                    onSubmittedAdvance={!isEditingVote ? onSubmittedAdvance : undefined}
                    onFooterControlChange={onFooterControlChange}
                    hideInlineSubmitFooter={hideInlineSubmitFooter}
                  />
                ) : !round.finalDecision && !readOnly && !round.myAssignmentId && round.canClaim ? (
                  <p className="text-xs text-muted-foreground">
                    Nhấn <strong>Nhận lượt đánh giá</strong> ở phía trên để mở phiếu đánh giá độc lập.
                  </p>
                ) : !round.finalDecision && !readOnly && !round.myAssignmentId && round.proposerExcluded ? (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-primary shrink-0" aria-hidden="true" />
                      <span>Quy tắc độc lập với người đề xuất</span>
                    </p>
                    <p className="leading-relaxed">
                      Bạn là người đề xuất bài báo này nên không tự nhận lượt sàng lọc độc lập trong vòng mù.
                    </p>
                  </div>
                ) : !round.finalDecision && !readOnly && !round.myAssignmentId && round.assigned >= round.settings.requiredReviewers ? (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground flex items-center gap-1.5">
                      <Lock size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                      <span>Đã đủ {round.assigned}/{round.settings.requiredReviewers} reviewer</span>
                    </p>
                    <p className="leading-relaxed">
                      Bạn chưa giữ suất đánh giá. Phiếu chi tiết sẽ hiển thị khi tất cả reviewer hoàn tất.
                    </p>
                  </div>
                ) : !round.finalDecision ? (
                  <p className="text-xs text-muted-foreground">
                    {readOnly ? "Chế độ chỉ xem." : "Chưa giữ suất đánh giá."}
                  </p>
                ) : null}
              </div>
            )}

            {/* Team Reviews (ONLY for non-solo unblinded rounds) */}
            {!isSoloMode && !round.hiddenReviews && round.reviews.length > 0 && (
              <section className="pt-4 border-t border-border/70 space-y-2.5">
                <h4 className="text-sm font-semibold text-foreground">Phiếu nhóm</h4>
                <ul className="screening-team-reviews">
                  {round.reviews.map(r => {
                    const reviewerAssignment = round.assignments.find(a => a.id === r.assignmentId);
                    const reviewerName = reviewerAssignment?.name ?? "Thành viên";
                    const reviewerAvatar = reviewerAssignment?.avatarUrl ?? people.find(p => p.id === r.reviewerId)?.avatarUrl;
                    return (
                      <li key={r.id} aria-label={r.assignmentId === round.myAssignmentId ? "Phiếu của bạn" : undefined}>
                        <strong className="inline-flex flex-wrap items-center gap-1.5">
                          <UserAvatar src={reviewerAvatar} name={reviewerName} className="h-5 w-5 shrink-0 rounded-full text-[10px]" />
                          <span>
                            {reviewerName}
                            {r.assignmentId === round.myAssignmentId && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(Bạn)</span>}
                            {" · "}
                            {choiceLabels[r.decision]}
                          </span>
                        </strong>
                        {r.exclusionReason && <p>{r.exclusionReason}</p>}
                        {r.comment && <p>{r.comment}</p>}
                        <ReviewContextSummary review={r} />
                        <small>Phiên bản {r.revision} · {new Date(r.submittedAt).toLocaleString("vi-VN")}</small>
                        {round.consensus && <ReviewVersionHistory round={round} assignmentId={r.assignmentId} beforeRevision={r.revision} />}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Finalized Result Summary & Reopen/Rescreen */}
            {round.finalDecision && (
              <section className="pt-4 border-t border-border/70 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-foreground">
                    Kết quả:{" "}
                    {round.resolutionType === "CONSENSUS_NOT_REACHED"
                      ? "Không đạt đồng thuận"
                      : round.finalDecision.decision === "INCLUDED" && round.extractionReady === false
                        ? "Qua vòng · Chờ toàn văn"
                        : round.finalDecision.decision === "INCLUDED"
                          ? "Phù hợp"
                          : legacyLabel(round.finalDecision.decision)}
                  </h4>
                  {(round.canReopenUnresolved || round.canProposeRescreen) && !round.canReviewRescreenProposal && !readOnly && (
                    <RescreenAction projectId={projectId} round={round} paper={paper} readOnly={readOnly} onSuccess={onRescreened} />
                  )}
                </div>
                <PendingRescreenProposalCard projectId={projectId} round={round} readOnly={readOnly} onResolved={onRescreened} />
                <p className="text-xs text-muted-foreground">
                  {isSoloMode
                    ? "Đánh giá cá nhân (1 reviewer)"
                    : round.resolutionType === "CONSENSUS_NOT_REACHED"
                      ? "Hai reviewer xác nhận không đạt đồng thuận"
                      : round.finalDecision.source === "CONSENSUS"
                        ? "Đồng thuận độc lập (2 reviewer)"
                        : `Ghi nhận bởi ${people.find(p => p.id === round.finalDecision?.resolverId)?.name ?? "Thành viên"}`}
                  {" · "}
                  {new Date(round.finalDecision.createdAt).toLocaleString("vi-VN")}
                </p>
                {round.finalDecision.exclusionReason && (
                  <p className="text-xs text-foreground">
                    <span className="font-medium text-rose-700 dark:text-rose-400">Tiêu chí loại: </span>
                    {round.finalDecision.exclusionReason}
                  </p>
                )}
                {round.finalDecision.reason && !isSoloMode && (
                  <p className="text-xs text-foreground/90">{round.finalDecision.reason}</p>
                )}
                {!hideInlineHistory && onShowHistory && (
                  <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs gap-1.5" onClick={onShowHistory}>
                    <History size={13} aria-hidden="true" />
                    Lịch sử đánh giá{roundCount > 1 ? ` (${roundCount})` : ""}
                  </Button>
                )}
              </section>
            )}

            {round.resolution && (
              <div className="screening-notice">
                <h4>Cần đọc thêm / bổ sung thông tin</h4>
                <p>{round.resolution.reason}</p>
              </div>
            )}
            <ConservativeAdvance projectId={projectId} round={round} readOnly={readOnly} />
            {round.provisionalAdvance && (
              <p role="status" className="text-xs text-muted-foreground">
                Chuyển đọc toàn văn để làm rõ thông tin. Bất đồng ở vòng tóm tắt vẫn được lưu.
              </p>
            )}
            {round.independenceCompromised && (
              <p className="text-xs text-muted-foreground">
                Vòng đã công bố sớm hoặc mở lại sau công bố; không dùng cho thống kê đồng thuận độc lập và Kappa.
              </p>
            )}
            {!round.legacyNeedsAudit && (round.canManage || round.canFinalize || round.canDefer || hadManagementAccess) && (
              <OwnerActions projectId={projectId} round={round} people={people} readOnly={readOnly} />
            )}
            {!hideInlineHistory && <RoundHistory projectId={projectId} round={round} people={people} readOnly={readOnly} />}
          </div>
        );
      })()}
    </>
  );
}

function ClosedUnresolvedRound({ projectId, round, paper, people, readOnly, roundCount = 1, hideInlineHistory = false, onShowHistory, onRescreened }: { projectId: string; round: ScreeningRoundView; paper?: ScreeningPaperRow; people: WorkspacePerson[]; readOnly: boolean; roundCount?: number; hideInlineHistory?: boolean; onShowHistory?: () => void; onRescreened?: () => void }) {
  const isSystematicMode = round.settings?.workflowKind === "SYSTEMATIC_REVIEW" || round.settings?.screeningMode === "TWO_STAGE";
  const modeTitle = isSystematicMode
    ? `Tổng quan hệ thống · ${round.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề & Tóm tắt"}`
    : `Đánh giá độc lập${round.phase === "FULL_TEXT" ? " · Toàn văn" : ""}`;
  const roundHeaderLabel = round.number > 1 ? `${modeTitle} · Vòng ${round.number}` : modeTitle;

  const closureDetails = round.closureDetails;
  const reasonLabel = closureDetails?.reason === "DEADLINE_EXPIRED"
    ? "Hết thời hạn thảo luận (48 giờ)"
    : closureDetails?.reason === "NO_CONSENSUS"
      ? "Không đạt đồng thuận sau thảo luận"
      : closureDetails?.reason === "NO_RESPONSE"
        ? "Không có phản hồi từ người đánh giá"
        : closureDetails?.reason === "INSUFFICIENT_INFORMATION"
          ? "Không đủ thông tin để kết luận"
          : "Không đạt đồng thuận";

  const closedByName = closureDetails?.actorType === "REVIEWERS" ? "Hai reviewer" : closureDetails?.actorType === "SYSTEM"
    ? "Hệ thống (lịch sử)"
    : people.find(p => p.id === closureDetails?.actorId)?.name ?? "Chủ đề tài";


  return (
    <div className="space-y-4" data-screening-section="closed-unresolved">
      <header className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/70">
        <span className="text-[13px] font-semibold text-foreground">{roundHeaderLabel}</span>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium tabular-nums text-muted-foreground">
            {round.completed}/{round.settings.requiredReviewers} đã đánh giá
          </span>
          <ScreeningStatus status={round.status} round={round} />
        </div>
      </header>

      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
          <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="text-[13px]">Kết quả: Không đạt đồng thuận</span>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          {closureDetails?.actorType === "REVIEWERS"
            ? "Hai reviewer đã xác nhận không đạt kết luận chung. Bài không được đưa vào tập nghiên cứu được chọn theo chính sách của nhóm. "
            : "Vòng lịch sử đã đóng không đạt đồng thuận. Xem nhật ký để kiểm tra cách kết thúc; chưa có bản ghi xác nhận của cả hai reviewer theo quy trình mới. "}
          Kết quả này <strong>không</strong> đồng nghĩa với việc bài báo bị loại vì không đạt tiêu chí khoa học.
        </p>
        <div className="pt-2 border-t border-amber-500/20 text-[11px] text-muted-foreground space-y-1">
          <div><strong>Lý do đóng:</strong> {reasonLabel}</div>
          {closureDetails?.note && <div><strong>Ghi chú:</strong> {closureDetails.note}</div>}
          {closureDetails?.closedAt && (
            <div>
              <strong>Thời gian đóng:</strong> {new Date(closureDetails.closedAt).toLocaleString("vi-VN")} · <strong>Thực hiện:</strong> {closedByName}
            </div>
          )}
        </div>
      </div>

      {/* Two independent ballots preserved */}
      <div className="space-y-2">
        <h5 className="text-xs font-semibold text-muted-foreground">Hai phiếu đánh giá độc lập ban đầu (bảo lưu)</h5>
        <div className="space-y-2">
          {round.reviews.map(current => ({ ...current, ...round.reviewHistory?.find(h => h.assignmentId === current.assignmentId && h.revision === 1) })).map(r => {
            const reviewerAssignment = round.assignments.find(a => a.id === r.assignmentId);
            const reviewerName = reviewerAssignment?.name ?? "Reviewer";
            const reviewerAvatar = reviewerAssignment?.avatarUrl ?? people.find(p => p.id === r.reviewerId)?.avatarUrl;
            const isOwn = r.assignmentId === round.myAssignmentId;
            return (
              <div key={r.id} className="p-3 rounded-lg border text-xs bg-[hsl(var(--content-bg))] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <UserAvatar src={reviewerAvatar} name={reviewerName} className="h-6 w-6 shrink-0 rounded-full text-[10px]" />
                    <strong className="truncate text-foreground">
                      {reviewerName}
                      {isOwn && <span className="ml-1 font-normal text-muted-foreground">(Bạn)</span>}
                    </strong>
                  </div>
                  <ScreeningStatusBadge className="shrink-0" tone={screeningChoiceTone(r.decision)}>{choiceLabels[r.decision]}</ScreeningStatusBadge>
                </div>
                {r.exclusionReason && <p className="text-rose-700 dark:text-rose-400"><strong>Lý do loại:</strong> {r.exclusionReason}</p>}
                {r.comment && <p className="text-muted-foreground italic">{r.comment}</p>}
                <ReviewContextSummary review={r} />
                <div className="text-[11px] text-muted-foreground">Phiên bản {r.revision} · {new Date(r.submittedAt).toLocaleString("vi-VN")}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Discussion history (only inline when outside ReadingPaperModal where the footer Lịch sử button lives) */}
      {!hideInlineHistory && (
        <div className="pt-2">
          <h5 className="text-xs font-semibold text-muted-foreground mb-2">Lịch sử trao đổi và sự kiện</h5>
          <RoundHistory projectId={projectId} round={round} people={people} readOnly={true} />
        </div>
      )}

      <div className="rescreen-result-actions">
        {onShowHistory && !hideInlineHistory && (
          <Button type="button" variant="ghost" size="sm" className="text-xs gap-1.5" onClick={onShowHistory}>
            <History size={13} aria-hidden="true" />
            Lịch sử đánh giá{roundCount > 1 ? ` (${roundCount})` : ""}
          </Button>
        )}
        <RescreenAction projectId={projectId} round={round} paper={paper} readOnly={readOnly} onSuccess={onRescreened} />
      </div>
      <PendingRescreenProposalCard projectId={projectId} round={round} readOnly={readOnly} onResolved={onRescreened} />
    </div>
  );
}

function ResumeFullText({ projectId, round }: { projectId: string; round: ScreeningRoundView }) {
  const command = useScreeningCommand(projectId);
  return <div className="space-y-3"><label className="block space-y-2 text-sm"><span>Đính kèm PDF toàn văn (tối đa 10 MiB)</span><input type="file" accept="application/pdf" disabled={command.isPending} onChange={e => { const file = e.target.files?.[0]; if (file) void command.run({ upload: file.name, size: file.size, modified: file.lastModified }, () => researchApi.upload(projectId, round.paperId, file)); e.target.value = ""; }} /></label><Button disabled={command.isPending} onClick={() => { const payload = { expectedVersion: round.version, confirmed: true, reason: "Đã bổ sung nguồn toàn văn để tiếp tục quy trình" }; void command.run(payload, clientKey => screeningApi.resumeFullText(projectId, round.id, { ...payload, clientKey })); }}>Đã có toàn văn · Mở vòng 2</Button><ScreeningError error={command.error} /></div>;
}

function RoundRecoveryBanner({
  projectId,
  round,
  paper,
  readOnly,
  onRecovered,
}: {
  projectId: string;
  round: ScreeningRoundView;
  paper?: ScreeningPaperRow;
  readOnly: boolean;
  onRecovered?: () => void;
}) {
  const recovery = round.roundRecovery;
  const command = useScreeningCommand(projectId);
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [applyToFuture, setApplyToFuture] = useState(true);
  const [replaceAllUnsubmitted, setReplaceAllUnsubmitted] = useState(true);
  if (!recovery) return null;

  const isUnsubmitted = recovery.kind === "UNSUBMITTED_MISMATCH";
  const isUnderstaffed = isUnsubmitted && recovery.requiredReviewers > recovery.eligibleReviewerCount;
  const isSettingsOutdated = isUnsubmitted && !isUnderstaffed;
  const isConflictMissing = recovery.kind === "CONFLICT_MISSING_REVIEWER";
  const isOneStepSolo = Boolean(recovery.canAdoptSoloWorkflow);
  const mismatchCount = recovery.unsubmittedMismatchCount ?? 1;

  return (
    <section
      role="status"
      aria-label="Phục hồi cấu hình vòng sàng lọc"
      data-screening-section="round-recovery"
      className={
        isSettingsOutdated
          ? "rounded-lg border border-primary/30 bg-primary/[0.04] p-4 space-y-3 text-xs"
          : "rounded-lg border border-amber-500/40 bg-amber-500/[0.06] p-4 space-y-3 text-xs"
      }
    >
      <div className="flex items-start gap-2.5">
        {isSettingsOutdated ? (
          <Info size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        )}
        <div className="space-y-1 min-w-0">
          <h5 className="text-sm font-semibold text-foreground">
            {isOneStepSolo
              ? "Dự án hiện có 1 thành viên — chưa thể hoàn tất vòng 2 reviewer"
              : isSettingsOutdated
                ? `Vòng chưa có phiếu đang dùng cấu hình cũ (${recovery.requiredReviewers} reviewer)`
                : isUnderstaffed
                  ? `Vòng chưa có phiếu chưa khớp quy mô nhóm (${recovery.eligibleReviewerCount} thành viên / yêu cầu ${recovery.requiredReviewers})`
                  : isConflictMissing
                    ? "Vòng bất đồng thiếu reviewer đang hoạt động"
                    : `Vòng đang đánh giá thiếu người hoàn tất (${round.completed}/${recovery.requiredReviewers} phiếu)`}
          </h5>
          <p className="text-muted-foreground leading-relaxed">
            {isOneStepSolo
              ? "Vòng này chưa có phiếu gửi. Chuyển sang đánh giá cá nhân (1 reviewer) sẽ cập nhật cấu hình tương lai và thay thế vòng chưa có phiếu có lưu lịch sử."
              : isSettingsOutdated
                ? "Dự án đã cập nhật sang quy trình đánh giá mới. Vì vòng này chưa có phiếu gửi nào, bạn có thể thay thế theo cấu hình hiện hành (có lưu vết kiểm toán)."
                : isUnderstaffed
                  ? "Vòng chưa có phiếu gửi; có thể thay thế theo cấu hình hiện hành có lưu vết kiểm toán."
                  : isConflictMissing
                    ? "Reviewer đã rời dự án. Phiếu cũ được giữ nguyên; chủ dự án không chốt thay reviewer và cần mở vòng phục hồi mới có lý do."
                    : "Phiếu đã gửi được bảo toàn nguyên vẹn. Hệ thống không tự giảm số reviewer yêu cầu hoặc chuyển phiếu cũ thành phiếu độc lập mới."}
          </p>
          {!isOneStepSolo && recovery.requiresConfigConfirmation && (
            <p className="font-medium text-amber-900 dark:text-amber-200">
              {round.settings.workflowKind === "SYSTEMATIC_REVIEW" || round.settings.screeningMode === "TWO_STAGE"
                ? "Tổng quan hệ thống giữ yêu cầu 2 reviewer độc lập. Mời thêm thành viên đủ điều kiện để tiếp tục."
                : "Chủ dự án cần xác nhận lại cấu hình phù hợp trong Quy trình đánh giá hoặc mời thêm thành viên trước khi mở vòng mới."}
            </p>
          )}
        </div>
      </div>

      {!readOnly && isOneStepSolo && (
        <div className="space-y-2 pl-6">
          <label className="flex items-start gap-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0"
              checked={applyToFuture}
              onChange={e => setApplyToFuture(e.target.checked)}
            />
            <span>Áp dụng đánh giá cá nhân (1 reviewer) cho vòng này và các vòng mới</span>
          </label>
          {mismatchCount > 1 && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 shrink-0"
                checked={replaceAllUnsubmitted}
                onChange={e => setReplaceAllUnsubmitted(e.target.checked)}
              />
              <span>Thay thế đồng thời toàn bộ {mismatchCount} vòng 0/2 chưa có phiếu trong dự án</span>
            </label>
          )}
        </div>
      )}

      <ScreeningError error={command.error} />

      {!readOnly && isOneStepSolo && (
        <div className="pl-6">
          <Button
            type="button"
            size="sm"
            variant="default"
            className="h-9 px-3.5 text-xs gap-1.5"
            disabled={command.isPending || !applyToFuture}
            onClick={async () => {
              let nextRoundId: string | undefined;
              const ok = await command.run(
                { roundId: round.id, action: "adopt-solo", replaceAllUnsubmitted: mismatchCount > 1 ? replaceAllUnsubmitted : false },
                clientKey =>
                  screeningApi
                    .adoptSolo(projectId, round.id, {
                      expectedVersion: round.version,
                      applyToFutureRounds: true,
                      replaceAllUnsubmitted: mismatchCount > 1 ? replaceAllUnsubmitted : false,
                      clientKey,
                    })
                    .then(res => {
                      nextRoundId = res.roundId;
                      return res;
                    }),
              );
              if (ok) {
                toast.success("Đã chuyển sang đánh giá cá nhân (1 reviewer).");
                if (nextRoundId) {
                  const next = new URLSearchParams(params);
                  next.set("round", nextRoundId);
                  next.set("section", "review");
                  setParams(next);
                }
                void queryClient.invalidateQueries({ queryKey: ["project-research"] });
                onRecovered?.();
              }
            }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {command.isPending ? "Đang chuyển sang đánh giá cá nhân…" : "Sử dụng đánh giá cá nhân"}
          </Button>
        </div>
      )}

      {!readOnly && !isOneStepSolo && recovery.canReplaceUnsubmitted && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 text-xs gap-1.5"
          disabled={command.isPending}
          onClick={async () => {
            let newRoundId: string | undefined;
            const ok = await command.run(
              { roundId: round.id, paperId: round.paperId, action: "replace-unsubmitted" },
              clientKey =>
                screeningApi
                  .start(projectId, { paperIds: [round.paperId], phase: round.phase, confirmRescreen: true, clientKey })
                  .then(res => {
                    newRoundId = (res as { roundIds?: string[] }).roundIds?.[0];
                    return res;
                  }),
            );
            if (ok) {
              toast.success("Đã thay thế vòng chưa có phiếu theo cấu hình hiện tại.");
              if (newRoundId) {
                const next = new URLSearchParams(params);
                next.set("round", newRoundId);
                next.set("section", "review");
                setParams(next);
              }
              void queryClient.invalidateQueries({ queryKey: ["project-research"] });
              onRecovered?.();
            }
          }}
        >
          <RotateCcw size={13} aria-hidden="true" />
          {command.isPending ? "Đang thay thế vòng…" : "Thay thế vòng theo cấu hình mới"}
        </Button>
      )}

      {!readOnly && recovery.canOpenRecoveryRound && (
        <RescreenAction
          projectId={projectId}
          round={round}
          paper={paper}
          readOnly={readOnly}
          triggerLabel="Mở vòng phục hồi mới"
          onSuccess={onRecovered}
        />
      )}
    </section>
  );
}

const OTHER_EXCLUSION_VALUE = "__OTHER__";
const DEFAULT_EXCLUSION_REASONS = [
  "Không phù hợp chủ đề nghiên cứu",
  "Không phù hợp đối tượng hoặc bối cảnh",
  "Không phù hợp phương pháp nghiên cứu",
  "Chưa qua bình duyệt",
  "Không đủ bằng chứng liên quan",
  "Trùng lặp với tài liệu đã có",
];

function sanitizeReferenceSnippet(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, match => {
      try {
        const u = new URL(match);
        return u.hostname;
      } catch {
        return "";
      }
    })
    .replace(/\s+/g, " ")
    .trim();
}

function ReviewForm({
  projectId,
  round,
  readOnly,
  initialDecision,
  initialReason,
  onCancel,
  incomingReference,
  onSubmittedAdvance,
  onFooterControlChange,
  hideInlineSubmitFooter = false,
}: {
  projectId: string;
  round: ScreeningRoundView;
  readOnly: boolean;
  initialDecision?: ScreeningChoice;
  initialReason?: string;
  onCancel?: () => void;
  incomingReference?: { id: number; payload: AssessmentReferencePayload } | null;
  onSubmittedAdvance?: () => void;
  onFooterControlChange?: (control: ScreeningFooterControl | null) => void;
  hideInlineSubmitFooter?: boolean;
}) {
  const actorId = useAuthStore(s => s.user?.id);
  const draftKey = !initialDecision ? screeningDraftKey(projectId, round.id, actorId) : null;
  const savedDraft = useRef(loadScreeningDraft(draftKey));
  const formRef = useRef<HTMLFormElement>(null);

  const criteriaList = filterMeaningfulItems(round.settings.exclusionCriteria);
  const hasCriteriaList = criteriaList.length > 0;
  const exclusionOptions = hasCriteriaList ? criteriaList : DEFAULT_EXCLUSION_REASONS;

  const initialCriterionState = (() => {
    const raw = initialDecision === "EXCLUDE" ? (round.myReview?.exclusionReason ?? initialReason ?? "") : (savedDraft.current?.decision === "EXCLUDE" ? savedDraft.current.reason : "");
    if (!raw) return { selected: "", custom: "" };
    if (exclusionOptions.includes(raw)) return { selected: raw, custom: "" };
    return { selected: OTHER_EXCLUSION_VALUE, custom: raw };
  })();

  const [context, setContext] = useState(() =>
    !initialDecision && savedDraft.current?.context
      ? { ...savedDraft.current.context, scope: round.phase }
      : initialAssessmentContext(initialDecision ? round.myReview : null, round.phase),
  );
  const [decision, setDecision] = useState<ScreeningChoice | "">(
    initialDecision ?? (savedDraft.current?.decision ?? ""),
  );
  const [selectedCriterion, setSelectedCriterion] = useState<string>(initialCriterionState.selected);
  const [otherExclusionReason, setOtherExclusionReason] = useState<string>(initialCriterionState.custom);
  const [note, setNote] = useState<string>(() => {
    if (initialDecision) {
      if (initialDecision === "EXCLUDE") return round.myReview?.comment ?? "";
      return initialReason ?? round.myReview?.comment ?? "";
    }
    return savedDraft.current?.comment ?? "";
  });
  const [showNoteField, setShowNoteField] = useState<boolean>(() => Boolean(
    (initialDecision && (initialDecision === "EXCLUDE" ? round.myReview?.comment : (initialReason ?? round.myReview?.comment))) ||
    savedDraft.current?.comment,
  ));
  const advanceAfterSubmitRef = useRef(false);
  const lastAppliedRefId = useRef<number | null>(null);

  const effectiveExclusionReason =
    decision === "EXCLUDE"
      ? selectedCriterion === OTHER_EXCLUSION_VALUE
        ? otherExclusionReason.trim()
        : selectedCriterion
      : "";

  // Persist draft in sessionStorage (never presets decision, never auto-submits)
  useEffect(() => {
    if (!draftKey) return;
    saveScreeningDraft(draftKey, {
      decision,
      reason: decision === "EXCLUDE" ? effectiveExclusionReason : "",
      comment: note,
      context,
    });
  }, [draftKey, decision, effectiveExclusionReason, note, context]);

  useEffect(() => {
    if (!incomingReference || incomingReference.id === lastAppliedRefId.current) return;
    lastAppliedRefId.current = incomingReference.id;
    const { payload } = incomingReference;
    const cleanText = sanitizeReferenceSnippet(payload.text);
    if (!cleanText) return;
    if (payload.kind === "fulltext_source") {
      if (context.scope === "FULL_TEXT") {
        setContext(prev => ({ ...prev, fullTextReference: cleanText.slice(0, 1000) }));
        toast.success("Đã điền nguồn toàn văn vào phiếu đánh giá.");
      } else {
        setShowNoteField(true);
        setNote(prev => {
          const addition = `Nguồn tham chiếu: ${cleanText}`;
          if (!prev.trim()) return addition.slice(0, 500);
          if (prev.includes(cleanText)) return prev;
          return `${prev.trim()}\n${addition}`.slice(0, 500);
        });
        toast.success("Đã thêm nguồn tham chiếu vào ghi chú.");
      }
    } else {
      setShowNoteField(true);
      const quoted = cleanText.startsWith("Trích từ") ? cleanText : `Căn cứ: "${cleanText}"`;
      setNote(prev => {
        if (!prev.trim()) return quoted.slice(0, 500);
        if (prev.includes(cleanText)) return prev;
        return `${prev.trim()}\n${quoted}`.slice(0, 500);
      });
      toast.success("Đã gắn đoạn trích vào ghi chú đánh giá.");
    }
  }, [incomingReference, context.scope]);

  const hasText = Boolean(
    note.trim() ||
    otherExclusionReason.trim() ||
    (selectedCriterion && selectedCriterion !== OTHER_EXCLUSION_VALUE) ||
    (context.scope === "FULL_TEXT" && context.fullTextReference.trim()),
  );
  const command = useScreeningCommand(projectId);
  useUnsavedWorkspace(hasText || command.isPending);
  const [assignment] = useState(() => round.assignments.find(a => a.id === round.myAssignmentId));
  const currentAssignment = round.assignments.find(a => a.id === round.myAssignmentId);
  const isSoloDirect = Boolean(round.canSoloAutoClaim && !round.myAssignmentId);
  const unavailable =
    readOnly ||
    (!round.canReview && !initialDecision) ||
    (!isSoloDirect && assignment?.id !== round.myAssignmentId) ||
    Boolean(
      initialDecision &&
      (!round.active ||
        round.finalDecision ||
        round.unblindedAt ||
        round.completed >= round.settings.requiredReviewers ||
        round.assignments.some(a => a.id !== round.myAssignmentId && a.completed)),
    );

  const isTitleAbstractTwoStage =
    round.phase === "TITLE_ABSTRACT" && round.settings.screeningMode === "TWO_STAGE";
  const isFullTextStage = round.phase === "FULL_TEXT";
  const baseOptions = screeningReviewOptions.filter(o => o.value !== "UNSURE");
  const stageDecisionOptions = baseOptions.map(opt => ({
    ...opt,
    label: opt.value === "INCLUDE"
      ? (isTitleAbstractTwoStage ? "Phù hợp (Tiếp tục)" : "Phù hợp")
      : "Không phù hợp",
  }));

  const excludeValid = decision !== "EXCLUDE" || effectiveExclusionReason.length >= 3;
  const unsureValid = decision !== "UNSURE" || note.trim().length >= 3;
  const fullTextValid = !(context.scope === "FULL_TEXT" && context.fullTextReference.trim().length < 10);

  const canSubmit =
    Boolean(assignment || isSoloDirect) &&
    !command.isPending &&
    !unavailable &&
    Boolean(decision) &&
    excludeValid &&
    unsureValid &&
    fullTextValid;

  const disabledReason = !decision
    ? "Chọn Phù hợp hoặc Không phù hợp để lưu đánh giá."
    : !excludeValid
      ? "Chọn hoặc nhập lý do loại (tối thiểu 3 ký tự) để lưu."
      : !fullTextValid
        ? "Nhập nguồn toàn văn / vị trí đối chiếu (tối thiểu 10 ký tự) để lưu."
        : !unsureValid
          ? "Nhập ghi chú tối thiểu 3 ký tự để lưu."
          : undefined;

  const usingOtherReason = decision === "EXCLUDE" && selectedCriterion === OTHER_EXCLUSION_VALUE;

  // Coordinate Sticky Footer CTAs in ReadingPaperModal
  useEffect(() => {
    if (!onFooterControlChange) return;
    if (!assignment && !isSoloDirect) {
      onFooterControlChange(null);
      return;
    }
    onFooterControlChange({
      canSubmit,
      disabledReason,
      isPending: command.isPending,
      isEditing: Boolean(initialDecision),
      submitOnly: () => {
        advanceAfterSubmitRef.current = false;
        formRef.current?.requestSubmit();
      },
      submitAndNext: () => {
        advanceAfterSubmitRef.current = true;
        formRef.current?.requestSubmit();
      },
      cancelEdit: onCancel,
    });
    return () => onFooterControlChange(null);
  }, [onFooterControlChange, assignment, isSoloDirect, canSubmit, disabledReason, command.isPending, initialDecision, onCancel]);

  if (!assignment && !isSoloDirect) return null;

  return (
    <form
      ref={formRef}
      className="screening-form space-y-4"
      onSubmit={async e => {
        e.preventDefault();
        const shouldAdvance = advanceAfterSubmitRef.current;
        advanceAfterSubmitRef.current = false;
        if (!canSubmit || !decision) return;
        const payload = {
          ...(assignment ? { assignmentId: assignment.id } : {}),
          expectedRevision: assignment ? (currentAssignment ?? assignment).revision : 1,
          decision,
          exclusionReason: decision === "EXCLUDE" ? effectiveExclusionReason : "",
          comment: note.trim(),
          confirmed: true as const,
          ...context,
        };
        if (await command.run({ roundId: round.id, ...payload }, clientKey => screeningApi.action(projectId, round.id, "reviews", { ...payload, clientKey }))) {
          if (draftKey) {
            saveScreeningDraft(draftKey, { decision: "", reason: "", comment: "", context: initialAssessmentContext(null, round.phase) });
          }
          toast.success("Đã lưu đánh giá.");
          if (onCancel) {
            onCancel();
          } else {
            setDecision("");
            setSelectedCriterion("");
            setOtherExclusionReason("");
            setNote("");
            setShowNoteField(false);
            if (shouldAdvance && onSubmittedAdvance) {
              onSubmittedAdvance();
            }
          }
        }
      }}
    >
      {unavailable && <p role="status" className="text-xs text-muted-foreground">Quyền gửi phiếu đã thay đổi. Bản nháp vẫn được giữ; tải lại để kiểm tra phân công.</p>}
      <fieldset disabled={command.isPending} className="space-y-4">
        {/* 6 & 7. Direct Question Heading + Binary Decision Buttons */}
        <div className="space-y-2.5">
          <h4 className="text-[15px] font-semibold text-foreground">
            {initialDecision ? "Cập nhật đánh giá của bạn" : "Tài liệu có phù hợp không?"}
          </h4>
          <ScreeningDecisionChoices
            legend={initialDecision ? "Cập nhật đánh giá" : "Tài liệu có phù hợp không?"}
            hideLegend
            value={decision}
            options={stageDecisionOptions}
            onChange={setDecision}
            required
          />
        </div>

        {/* 8. Exclusion Reason — ONLY shown when EXCLUDE */}
        {decision === "EXCLUDE" && (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-foreground">{hasCriteriaList ? "Tiêu chí loại" : "Lý do loại"} <span className="text-destructive">*</span></span>
            <select
              required
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
              value={selectedCriterion}
              onChange={e => setSelectedCriterion(e.target.value)}
            >
              <option value="">{hasCriteriaList ? "Chọn tiêu chí loại…" : "Chọn lý do loại…"}</option>
              {exclusionOptions.map(item => (
                <option key={item} value={item}>{item}</option>
              ))}
              <option value={OTHER_EXCLUSION_VALUE}>Khác (nhập lý do)</option>
            </select>
          </label>
        )}

        {decision === "EXCLUDE" && usingOtherReason && (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-foreground">Nhập lý do loại khác <span className="text-destructive">*</span></span>
            <textarea
              placeholder="Nêu rõ tiêu chí không đạt hoặc lý do loại tài liệu…"
              required
              minLength={3}
              maxLength={500}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              value={otherExclusionReason}
              onChange={e => setOtherExclusionReason(e.target.value)}
              rows={isFullTextStage ? 3 : 2}
            />
            <small className="block text-xs text-muted-foreground">Bắt buộc tối thiểu 3 ký tự.</small>
          </label>
        )}

        {/* 9. Optional "+ Thêm ghi chú hoặc căn cứ" (always optional, auto-opens on source quote) */}
        {showNoteField ? (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-foreground">Ghi chú / căn cứ bổ sung (tùy chọn)</span>
            <textarea
              placeholder="Ghi chú ngắn gọn hoặc trích đoạn căn cứ…"
              maxLength={500}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={2}
            />
            <small className="block text-xs text-muted-foreground">
              {!decision
                ? "Ghi chú này sẽ lưu cùng quyết định đánh giá — hãy chọn Phù hợp hoặc Không phù hợp ở trên để bật nút Lưu đánh giá."
                : "Ghi chú này sẽ được lưu kèm cùng quyết định đánh giá bên dưới."}
            </small>
          </label>
        ) : (
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setShowNoteField(true)}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Thêm ghi chú hoặc căn cứ</span>
          </button>
        )}

        {/* 10. Full-text Source & Optional RQ Context */}
        <AssessmentContextFields value={context} settings={round.settings} fixedScope disabled={unavailable || command.isPending} onChange={setContext} />
      </fieldset>
      <ScreeningError error={command.error} />

      {/* Inline submit buttons ONLY for standalone usage outside ReadingPaperModal */}
      {!hideInlineSubmitFooter && (
        <div className="screening-review-sticky-footer space-y-1.5">
          {!canSubmit && disabledReason && !command.isPending && (
            <p className="text-xs text-muted-foreground">{disabledReason}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              className="h-10 px-4 text-sm"
              disabled={!canSubmit}
              onClick={() => { advanceAfterSubmitRef.current = false; }}
            >
              {command.isPending ? "Đang lưu…" : initialDecision ? "Cập nhật đánh giá" : "Lưu đánh giá"}
            </Button>
            {onSubmittedAdvance && !initialDecision && (
              <Button
                type="submit"
                variant="outline"
                className="h-10 px-4 text-sm"
                disabled={!canSubmit}
                onClick={() => { advanceAfterSubmitRef.current = true; }}
              >
                Lưu đánh giá và đọc bài tiếp theo
              </Button>
            )}
            {onCancel && (
              <Button
                type="button"
                variant="ghost"
                className="h-10 px-3 text-sm"
                disabled={command.isPending}
                onClick={onCancel}
              >
                Hủy
              </Button>
            )}
          </div>
        </div>
      )}
    </form>
  );
}

export function OwnerActions(props: { projectId: string; round: ScreeningRoundView; people: WorkspacePerson[]; readOnly: boolean }) {
  if (props.round.settings.reviewMode === "INDEPENDENT" && (props.round.settings.workflowVersion ?? 5) >= 5) return null;
  if ((props.round.settings.workflowVersion ?? 0) >= 5 || props.round.adjudicationCase) {
    const hasFinalResult = ["INCLUDED", "EXCLUDED"].includes(props.round.status)
      && props.round.finalDecision?.decision === props.round.status;
    return hasFinalResult ? <CaseReopenAction {...props} /> : null;
  }
  return <LegacyOwnerActions {...props} />;
}
function CaseReopenAction({ projectId, round, readOnly }: { projectId: string; round: ScreeningRoundView; readOnly: boolean }) {
  const [assignmentId, setAssignmentId] = useState(""), [reason, setReason] = useState(""), [version, setVersion] = useState<number | null>(null);
  const command = useScreeningCommand(projectId);
  useUnsavedWorkspace(Boolean(reason) || command.isPending);
  if (!round.canManage) return null;
  const stale = version !== null && version !== round.version;
  return <details className="owner-actions-details"><summary>Mở lại phiếu có lưu lịch sử</summary><form className="screening-form" onSubmit={async e => { e.preventDefault(); if (stale || readOnly) return; const payload = { assignmentId, reason, expectedVersion: version ?? round.version, confirmed: true }; if (await command.run(payload, clientKey => screeningApi.action(projectId, round.id, "reopen", { ...payload, clientKey }))) { setReason(""); setVersion(null); setAssignmentId(""); } }}><p>Reviewer sẽ đánh giá lại phiếu đã chọn. Phiếu và kết quả đã chốt được giữ trong lịch sử.</p><label>Phiếu đã gửi<select value={assignmentId} disabled={readOnly || command.isPending} required onChange={e => { setAssignmentId(e.target.value); if (version === null) setVersion(round.version); }}><option value="">Chọn phiếu</option>{round.assignments.filter(a => a.completed && (round.canManage || a.id === round.myAssignmentId)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Lý do mở lại<textarea minLength={10} maxLength={2000} required disabled={readOnly || command.isPending} value={reason} onChange={e => { setReason(e.target.value); if (version === null) setVersion(round.version); }} /></label>{stale && <p role="alert">Vòng đã thay đổi. Đọc lại thông tin trước khi mở lại. <button type="button" className="underline" onClick={() => setVersion(round.version)}>Tôi đã kiểm tra</button></p>}<ScreeningError error={command.error} /><Button variant="outline" disabled={readOnly || stale || command.isPending || !assignmentId || reason.trim().length < 10}>Mở lại phiếu</Button></form></details>;
}

function LegacyOwnerActions({ projectId, round, people, readOnly }: { projectId: string; round: ScreeningRoundView; people: WorkspacePerson[]; readOnly: boolean }) {
  const [action, setAction] = useState<"defer" | "finalize" | "finalizer" | "unblind" | "reopen">(round.finalDecision ? (round.canDefer ? "defer" : "reopen") : round.canFinalize ? "finalize" : round.canReopenOwn && (!round.canManage || !round.adjudicators?.length) ? "reopen" : "finalizer"), [decision, setDecision] = useState("INCLUDED"), [assignmentId, setAssignmentId] = useState(""), [finalizerId, setFinalizerId] = useState(round.finalizer.id), [reason, setReason] = useState(""), [confirmed, setConfirmed] = useState(false);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [acknowledgeProposer, setAcknowledgeProposer] = useState(false), [shareWithMentor, setShareWithMentor] = useState(false), [packetVersion, setPacketVersion] = useState<number | null>(null);
  const [discussionIds, setDiscussionIds] = useState<string[]>([]);
  const protocol = (round.settings.workflowVersion ?? 0) >= 3 && round.settings.reviewMode === "INDEPENDENT" || (round.settings.workflowVersion ?? 0) >= 5 && round.settings.reviewMode === "SIMPLE";
  const candidates = round.adjudicators ?? people.map(p => ({ ...p, proposer: false, mentor: false }));
  const candidate = candidates.find(p => p.id === finalizerId);
  const command = useScreeningCommand(projectId); useUnsavedWorkspace(Boolean(reason) || command.isPending);
  const hasUnsure = round.reviews.some(r => r.decision === "UNSURE");
  const matchesVotes = round.reviews.length > 0 && round.reviews.every(r => r.decision === (decision === "INCLUDED" ? "INCLUDE" : "EXCLUDE"));
  const available = !readOnly && (action === "finalize" ? round.canFinalize && round.assigned >= round.settings.requiredReviewers && round.completed === round.assigned && (protocol || round.settings.reviewMode === "COLLABORATIVE" || !hasUnsure) && (round.settings.reviewMode === "COLLABORATIVE" || matchesVotes || (round.settings.resolutionPolicy === "ADJUDICATION")) : action === "defer" ? Boolean(round.canDefer) : action === "reopen" ? Boolean(assignmentId) && (round.canManage || Boolean(round.canReopenOwn && assignmentId === round.myAssignmentId)) : round.canManage && (action === "finalizer" ? Boolean(candidate) && !round.finalDecision && (!protocol || Boolean(round.discussionReady) && round.settings.resolutionPolicy === "ADJUDICATION" && ["NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(round.status) && (!candidate?.proposer || acknowledgeProposer) && (!candidate?.mentor || shareWithMentor && packetVersion === round.version)) : !round.unblindedAt && round.settings.blindReview));
  if (!(round.canManage || round.canFinalize || round.canDefer || round.canReopenOwn) && !reason && !confirmed && !command.isPending) return null;
  return <details className="owner-actions-details"><summary>Quyết định lựa chọn{round.canFinalize ? " · Chờ người phụ trách" : ""}</summary><form className="screening-form" onSubmit={async e => { e.preventDefault(); if (!available || !confirmed) return; const payload = { expectedVersion: baseVersion ?? round.version, reason, confirmed: true, ...(action === "finalize" ? { decision } : action === "reopen" ? { assignmentId } : action === "finalizer" ? { finalizerId, ...(protocol ? { acknowledgeProposer, shareWithMentor, discussionIds } : {}) } : {}) }; if (await command.run({ roundId: round.id, action, ...payload }, clientKey => screeningApi.action(projectId, round.id, action, { ...payload, clientKey }))) { setReason(""); setConfirmed(false); setBaseVersion(null); } }}>
    {(readOnly || !(round.canManage || round.canFinalize || round.canDefer || round.canReopenOwn)) && <p role="status">Quyền thao tác đã thay đổi. Bản nháp vẫn được giữ để bạn sao chép; chưa thể gửi thao tác này.</p>}
    <fieldset disabled={command.isPending}><label>Thao tác<select value={action} onChange={e => { setAction(e.target.value as typeof action); setConfirmed(false); }}>{(round.canFinalize || action === "finalize") && <option value="finalize" disabled={!round.canFinalize || readOnly}>Ghi quyết định chọn bài</option>}{round.canDefer && <option value="defer">Cần xem xét thêm / mở lại</option>}{(round.canManage && (!protocol || candidates.length > 0) || action === "finalizer") && <option value="finalizer" disabled={!round.canManage || readOnly}>Giao người chốt</option>}{(round.canManage || round.canReopenOwn || action === "reopen") && <option value="reopen" disabled={!(round.canManage || round.canReopenOwn) || readOnly}>Mở lại phiếu để sửa</option>}</select></label>
      {action === "finalize" && <><ScreeningDecisionChoices legend="Kết quả chính thức" value={decision}
        options={[
          { value: "INCLUDED", label: "Chọn cho phân tích", tone: "success" },
          { value: "BACKGROUND", label: "Chỉ dùng làm tài liệu nền", tone: "neutral" },
          { value: "EXCLUDED", label: "Loại khỏi tập phân tích", tone: "excluded" },
          ...(protocol ? [{ value: "NEEDS_MORE_INFO", label: "Cần đọc thêm / bổ sung thông tin", tone: "warning" as const }] : []),
        ]} onChange={value => { setDecision(value); setConfirmed(false); }} />
        <p>{round.settings.reviewMode === "COLLABORATIVE" ? "Người phụ trách chọn theo tiêu chí và minh chứng, có giải thích; không tự quyết định theo số phiếu." : hasUnsure ? "Còn phiếu chưa đủ thông tin. Bổ sung minh chứng và mở lại phiếu trước khi chốt." : round.settings.resolutionPolicy === "CONSENSUS" ? "Dùng quyết định chung sau thảo luận; mỗi reviewer xác nhận riêng và giữ nguyên ý kiến cá nhân." : "Khi bất đồng, người được giao chốt cần giải thích kết luận dựa trên tiêu chí và minh chứng."}</p></>}
      {action === "finalizer" && <><label>Người chịu trách nhiệm chốt<select value={finalizerId} onChange={e => { setFinalizerId(e.target.value); setAcknowledgeProposer(false); setShareWithMentor(false); setConfirmed(false); if (baseVersion === null) setBaseVersion(round.version); }} required><option value="">Chọn người được giao</option>{candidates.map(p => <option key={p.id} value={p.id}>{p.name}{p.mentor ? " · Giảng viên hướng dẫn" : p.proposer ? " · Người đề xuất bài" : ""}</option>)}</select></label>
        {protocol && <p>Ưu tiên người không đề xuất bài và không tham gia hai phiếu. Cần hai reviewer trao đổi sau khi hoàn tất đánh giá trước khi giao phân xử. Giảng viên cần quyền xem và góp ý bài đã được cấp.</p>}
        {protocol && !round.discussionReady && <p role="status">Chưa đủ trao đổi từ hai reviewer. Thảo luận bên dưới và thử thống nhất quyết định chung trước.</p>}
        {protocol && candidate?.proposer && <label className="screening-check"><input type="checkbox" checked={acknowledgeProposer} onChange={e => setAcknowledgeProposer(e.target.checked)} />Tôi xác nhận người phân xử đã đề xuất bài và đã ghi lý do chọn người này.</label>}
        {protocol && candidate?.mentor && <><ScreeningPacketPreview projectId={projectId} roundId={round.id} onReady={setPacketVersion} selectedDiscussionIds={discussionIds} onDiscussionChange={ids => { setDiscussionIds(ids); setShareWithMentor(false); setConfirmed(false); }} /><label className="screening-check"><input type="checkbox" checked={shareWithMentor} disabled={packetVersion !== round.version} onChange={e => setShareWithMentor(e.target.checked)} />Tôi đã duyệt và đồng ý chia sẻ riêng gói ở trên cho giảng viên được chọn.</label></>}
      </>}
      {action === "reopen" && <label>Phiếu đã gửi<select value={assignmentId} onChange={e => setAssignmentId(e.target.value)} required><option value="">Chọn người đánh giá</option>{round.assignments.filter(a => a.completed && (round.canManage || a.id === round.myAssignmentId)).map(a => <option value={a.id} key={a.id}>{a.name}</option>)}</select></label>}
      {action === "finalize" && decision === "EXCLUDED" && Boolean(round.settings.exclusionCriteria?.length) && (
        <div className="assessment-quick-reasons mb-2">
          <span className="text-xs text-muted-foreground block mb-1">Gợi ý từ tiêu chí loại trừ của nhóm:</span>
          <div className="flex flex-wrap gap-1.5">
            {round.settings.exclusionCriteria.map((c, idx) => (
              <button
                type="button"
                key={idx}
                className="assessment-quick-reason-chip"
                onClick={() => {
                  setReason(c);
                  if (baseVersion === null) setBaseVersion(round.version);
                }}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      )}
      <label>Lý do (ít nhất 10 ký tự)<textarea value={reason} onChange={e => { setReason(e.target.value); if (baseVersion === null) setBaseVersion(round.version); }} minLength={10} maxLength={2000} required rows={3} placeholder="Nêu rõ lý do loại hoặc đưa vào phân tích dựa trên tiêu chí nghiên cứu…" /></label>
      <p>{action === "unblind" ? "Công bố không thể thu hồi; vòng này sẽ không được dùng tính độ đồng ý độc lập." : action === "reopen" ? "Phiếu và quyết định cũ được giữ trong lịch sử. Reviewer sẽ gửi phiên bản mới." : "Mọi thao tác đều ghi người thực hiện, thời gian và lý do vào lịch sử."}</p>
      <label className="screening-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />Tôi hiểu tác động và xác nhận thao tác.</label></fieldset>
    <ScreeningError error={command.error} />{command.isError && baseVersion !== round.version && <Button type="button" variant="outline" onClick={() => { setBaseVersion(round.version); setConfirmed(false); }}>Tôi đã kiểm tra phiếu mới, dùng phiên bản hiện tại</Button>}<div className="flex flex-wrap items-center gap-2"><Button disabled={command.isPending || !available || !confirmed || reason.trim().length < 10}>Xác nhận và lưu lịch sử</Button>{available && (reason.trim().length < 10 || !confirmed) && <span className="text-xs text-muted-foreground">{reason.trim().length < 10 ? `Nhập lý do tối thiểu 10 ký tự (còn thiếu ${10 - reason.trim().length}).` : "Tick vào ô xác nhận bên trên để lưu."}</span>}</div>
  </form></details>;
}

function ProposalReason({ projectId, paper, readOnly }: { projectId: string; paper: ScreeningPaperRow; readOnly: boolean }) {
  const [reason, setReason] = useState(paper.proposalReason), [base, setBase] = useState(paper.updatedAt), [savedReason, setSavedReason] = useState(paper.proposalReason);
  const command = useScreeningCommand(projectId), dirty = reason !== savedReason;
  const canEdit = !readOnly && paper.canEditProposal;
  const stale = Date.parse(paper.updatedAt) > Date.parse(base);
  useUnsavedWorkspace(dirty || command.isPending);
  if (!canEdit && !dirty && !command.isPending) {
    return (
      <section className="paper-proposal-card">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Lý do đề xuất</h4>
        <p className={paper.proposalReason ? "text-sm text-foreground" : "text-sm text-muted-foreground italic"}>
          {paper.proposalReason || "Chưa ghi lý do đề xuất."}
        </p>
      </section>
    );
  }
  return <details className="paper-proposal-details"><summary>Lý do đề xuất</summary><form className="screening-form" onSubmit={async e => {
    e.preventDefault(); if (!canEdit || stale || !dirty) return;
    const payload = { reason, expectedUpdatedAt: base }; let savedAt = base;
    if (await command.run({ paperId: paper.paperId, ...payload }, async clientKey => {
      const result = await screeningApi.proposal(projectId, paper.paperId, { ...payload, clientKey }) as { updatedAt: string };
      savedAt = result.updatedAt; return result;
    })) { setBase(savedAt); setSavedReason(reason); }
  }}>
    {!canEdit && <p role="status">Quyền sửa đề xuất đã thay đổi. Bản nháp vẫn ở đây để bạn sao chép.</p>}
    <label>Bài này liên quan câu hỏi nghiên cứu nào?<textarea disabled={command.isPending} rows={2} minLength={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} required placeholder="Ví dụ: Bài cung cấp phương pháp đo lường cho câu hỏi nghiên cứu thứ nhất." /></label>
    <ScreeningError error={command.error} />{stale && canEdit && <Button type="button" variant="outline" disabled={command.isPending} onClick={() => setBase(paper.updatedAt)}>Tôi đã kiểm tra thay đổi, dùng phiên bản hiện tại</Button>}
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={command.isPending || !canEdit || !dirty || stale || reason.trim().length < 3}>Lưu lý do đề xuất</Button>
      {canEdit && !stale && dirty && reason.trim().length < 3 && <span className="text-xs text-muted-foreground">Nhập tối thiểu 3 ký tự để lưu.</span>}
    </div>
  </form></details>;
}


const RESCREEN_RESTRICTION_LABELS: Record<ScreeningRescreenRestrictionReason, string> = {
  ALREADY_RESCREENED: "Bài đã từng mở đánh giá lại trước đó",
  USED_DOWNSTREAM: "Bài đã được dùng trong trích xuất minh chứng, tổng hợp hoặc bản thảo",
  WINDOW_EXPIRED: "Đã quá 48 giờ kể từ khi chốt kết quả",
};

function PendingRescreenProposalCard({
  projectId,
  round,
  readOnly,
  onResolved,
}: {
  projectId: string;
  round: ScreeningRoundView;
  readOnly: boolean;
  onResolved?: () => void;
}) {
  const proposal = round.pendingRescreenProposal;
  const [note, setNote] = useState("");
  const command = useScreeningCommand(projectId);
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();

  if (!proposal || proposal.status !== "PENDING") return null;

  const handleRespond = async (decision: "APPROVE" | "DECLINE") => {
    if (command.isPending || readOnly) return;
    let newRoundId: string | undefined;
    const payload = {
      expectedVersion: round.version,
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const ok = await command.run({ roundId: round.id, proposalId: proposal.id, ...payload }, clientKey =>
      screeningApi.respondRescreenProposal(projectId, round.id, proposal.id, { ...payload, clientKey }).then(res => {
        newRoundId = res.newRoundId;
        return res;
      })
    );
    if (ok) {
      setNote("");
      if (decision === "APPROVE") {
        toast.success(`Đã phê duyệt và mở vòng đánh giá lại (Vòng ${round.number + 1}).`);
        if (newRoundId) {
          const next = new URLSearchParams(params);
          next.set("round", newRoundId);
          next.set("section", "review");
          setParams(next);
        }
      } else {
        toast.success("Đã từ chối đề xuất đánh giá lại. Kết quả hiện tại vẫn được giữ nguyên.");
      }
      void queryClient.invalidateQueries({ queryKey: ["project-research"] });
      void queryClient.invalidateQueries({ queryKey: ["projects", projectId, "screening"] });
      onResolved?.();
    }
  };

  return (
    <section
      role="status"
      aria-label="Đề xuất đánh giá lại chờ phê duyệt"
      data-screening-section="rescreen-proposal"
      className="rounded-lg border border-amber-500/35 bg-amber-500/[0.06] p-3.5 space-y-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <RotateCcw size={13} className="text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span>Đề xuất đánh giá lại chờ chủ dự án phê duyệt</span>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {proposal.proposedByName} · {new Date(proposal.proposedAt).toLocaleString("vi-VN")}
        </span>
      </div>

      <p className="text-foreground/90 leading-relaxed">{proposal.reason}</p>

      <div className="flex flex-wrap gap-1.5">
        <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
          {rescreenReasonLabels[proposal.reasonCategory] ?? "Lý do khác"}
        </span>
        {proposal.targetPhase && proposal.targetPhase !== round.phase && (
          <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground">
            Mở lại từ: {screeningStageLabel(proposal.targetPhase)}
          </span>
        )}
        {proposal.restrictionReasons.map(code => (
          <span
            key={code}
            className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-900 dark:text-amber-200"
          >
            {RESCREEN_RESTRICTION_LABELS[code]}
          </span>
        ))}
      </div>

      <ScreeningError error={command.error} />

      {(round.canReviewRescreenProposal ?? round.canManage) && !readOnly ? (
        <div className="pt-1 space-y-2 border-t border-border/60">
          <input
            type="text"
            maxLength={500}
            value={note}
            disabled={command.isPending}
            onChange={e => setNote(e.target.value)}
            placeholder="Ghi chú phê duyệt hoặc lý do từ chối (tùy chọn)…"
            aria-label="Ghi chú xử lý đề xuất đánh giá lại"
            className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs gap-1.5"
              disabled={command.isPending}
              onClick={() => void handleRespond("APPROVE")}
            >
              <CheckCircle2 size={13} aria-hidden="true" />
              {command.isPending ? "Đang xử lý…" : "Duyệt & mở vòng mới"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              disabled={command.isPending}
              onClick={() => void handleRespond("DECLINE")}
            >
              Từ chối
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Đề xuất đã được gửi tới chủ dự án. Kết quả hiện tại vẫn được giữ nguyên cho đến khi chủ dự án phê duyệt.
        </p>
      )}
    </section>
  );
}

function RescreenAction({ projectId, round, paper, readOnly, triggerLabel = "Đánh giá lại", onSuccess }: { projectId: string; round: ScreeningRoundView; paper?: ScreeningPaperRow; readOnly: boolean; triggerLabel?: string; onSuccess?: () => void }) {
  const [isReopenOpen, setIsReopenOpen] = useState(false);
  const [reasonCategory, setReasonCategory] = useState<ScreeningRescreenReasonCategory>("NEW_INFORMATION");
  const [reopenReason, setReopenReason] = useState("");
  const [targetPhase, setTargetPhase] = useState<ScreeningPhase>(round.phase);
  const command = useScreeningCommand(projectId);
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  useUnsavedWorkspace(Boolean(reopenReason) || command.isPending);

  useEffect(() => {
    setTargetPhase(round.phase);
  }, [round.id, round.phase]);

  const isProposalMode = !round.canReopenUnresolved && Boolean(round.canProposeRescreen);

  const handleReopenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (command.isPending || readOnly || reopenReason.trim().length < 5) return;
    const payload = {
      expectedVersion: round.version,
      reasonCategory,
      reason: reopenReason.trim(),
      ...(targetPhase !== round.phase ? { targetPhase } : {}),
    };
    if (isProposalMode) {
      const success = await command.run({ roundId: round.id, action: "propose-rescreen", ...payload }, clientKey =>
        screeningApi.proposeRescreen(projectId, round.id, { ...payload, clientKey })
      );
      if (success) {
        setIsReopenOpen(false);
        setReopenReason("");
        setReasonCategory("NEW_INFORMATION");
        toast.success("Đã gửi đề xuất đánh giá lại tới chủ dự án để xem xét phê duyệt.");
        void queryClient.invalidateQueries({ queryKey: ["project-research"] });
        void queryClient.invalidateQueries({ queryKey: ["projects", projectId, "screening"] });
        onSuccess?.();
      }
      return;
    }
    let newRoundId: string | undefined;
    const success = await command.run({ roundId: round.id, ...payload }, clientKey =>
      screeningApi.reopenUnresolved(projectId, round.id, { ...payload, clientKey }).then(result => { newRoundId = (result as { roundId?: string }).roundId; return result; })
    );
    if (success) {
      setIsReopenOpen(false);
      setReopenReason("");
      setReasonCategory("NEW_INFORMATION");
      toast.success(`Đã mở vòng đánh giá lại (Vòng ${round.number + 1}). Kết quả cũ vẫn được giữ đến khi vòng mới hoàn tất.`);
      if (newRoundId) { const next = new URLSearchParams(params); next.set("round", newRoundId); next.set("section", "review"); setParams(next); }
      void queryClient.invalidateQueries({ queryKey: ["project-research"] });
      void queryClient.invalidateQueries({ queryKey: ["projects", projectId, "screening"] });
      onSuccess?.();
    }
  };

  if (readOnly || (!round.canReopenUnresolved && !round.canProposeRescreen) || round.canReviewRescreenProposal) return null;
  const stageChoices = round.canRescreenStages && round.canRescreenStages.length > 1 ? round.canRescreenStages : null;
  const buttonText = isProposalMode ? "Đề xuất đánh giá lại" : triggerLabel;
  return <>
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="text-xs gap-1.5"
      onClick={() => setIsReopenOpen(true)}
    >
      <RotateCcw size={13} aria-hidden="true" />
      {buttonText}
    </Button>

    <Dialog open={isReopenOpen} onOpenChange={open => { if (!command.isPending) setIsReopenOpen(open); }}>
      <DialogContent className="max-w-lg z-[60]" overlayClassName="z-[60]">
        <DialogHeader>
          <DialogTitle>{isProposalMode ? "Đề xuất đánh giá lại bài báo" : "Đánh giá lại bài báo"}</DialogTitle>
          <DialogDescription>
            {isProposalMode
              ? "Vòng này cần chủ dự án phê duyệt trước khi mở đánh giá lại. Kết quả hiện tại vẫn được giữ nguyên cho đến khi được duyệt."
              : "Nhóm sẽ xem xét lại quyết định trước đó. Kết quả cũ được giữ cho đến khi vòng đánh giá mới hoàn tất."}
          </DialogDescription>
        </DialogHeader>

        {isProposalMode && round.rescreenRestrictionReasons && round.rescreenRestrictionReasons.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-medium">Cần chủ dự án phê duyệt vì:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              {round.rescreenRestrictionReasons.map(code => (
                <li key={code}>{RESCREEN_RESTRICTION_LABELS[code]}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="rescreen-context-card" aria-label="Thông tin vòng hiện tại">
          {paper?.title && (
            <p className="font-semibold text-foreground line-clamp-2">{paper.title}</p>
          )}
          <div className="rescreen-context-row">
            <span className="text-muted-foreground">Giai đoạn sàng lọc:</span>
            <strong className="text-foreground">{screeningStageLabel(round.phase)}</strong>
          </div>
          <div className="rescreen-context-row">
            <span className="text-muted-foreground">Kết quả hiện tại (Vòng {round.number}):</span>
            <strong className="text-foreground">{screeningOutcomeSummaryLabel(round.status)}</strong>
          </div>
          <div className="rescreen-context-row">
            <span className="text-muted-foreground">Hai reviewer được phân công:</span>
            <span className="font-medium text-foreground">
              {round.assignments.length ? round.assignments.map(a => a.name).join(" · ") : "Chưa phân công"}
            </span>
          </div>
        </div>

        <ScreeningError error={command.error} />
        <form onSubmit={handleReopenSubmit} className="space-y-3.5">
          <div>
            <label htmlFor={`rescreen-reason-${round.id}`} className="text-xs font-semibold text-foreground block mb-1">
              {isProposalMode ? "Lý do đề xuất đánh giá lại" : "Vì sao bạn muốn đánh giá lại?"} <span className="text-rose-500">*</span>
            </label>
            <textarea
              id={`rescreen-reason-${round.id}`}
              maxLength={2000}
              value={reopenReason}
              disabled={command.isPending}
              onChange={e => setReopenReason(e.target.value)}
              placeholder="Ví dụ: Sau khi đọc phần Methodology, nhóm nhận thấy bài báo không đáp ứng tiêu chí về dữ liệu nghiên cứu."
              rows={3}
              required
              minLength={5}
              className="w-full rounded-lg border border-border bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <p className="text-[11px] text-muted-foreground mt-0.5">Tối thiểu 5 ký tự để lưu vào lịch sử đánh giá.</p>
          </div>
          <details className="space-y-3 text-sm"><summary className="cursor-pointer text-muted-foreground">Tùy chọn giai đoạn và lý do</summary><div className="space-y-4 pt-2">
            {stageChoices && (
              <fieldset disabled={command.isPending} className="space-y-1.5">
                <legend className="text-xs font-semibold text-foreground">Giai đoạn cần đánh giá lại</legend>
                <div className="rescreen-reason-grid">
                  {stageChoices.map(stage => (
                    <label key={stage} className="rescreen-reason-option" data-selected={targetPhase === stage}>
                      <input
                        type="radio"
                        name={`rescreen-stage-${round.id}`}
                        value={stage}
                        checked={targetPhase === stage}
                        onChange={() => setTargetPhase(stage)}
                      />
                      <span>
                        {stage === round.phase
                          ? `${screeningStageLabel(stage)} (Giữ nguyên kết quả giai đoạn trước)`
                          : `${screeningStageLabel(stage)} (Mở lại từ vòng trước)`}
                      </span>
                    </label>
                  ))}
                </div>
                {targetPhase !== round.phase && (
                  <p role="status" className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] text-amber-900 dark:text-amber-200">
                    Mở lại Tiêu đề & Tóm tắt sẽ đánh dấu kết quả Toàn văn trước đây cần rà soát lại. Lịch sử phiếu, minh chứng và trích dẫn vẫn được bảo toàn.
                  </p>
                )}
              </fieldset>
            )}

            <fieldset disabled={command.isPending} className="space-y-1.5">
              <legend className="text-xs font-semibold text-foreground">Vì sao cần đánh giá lại?</legend>
              <div className="rescreen-reason-grid">
                {rescreenReasonOptions.map(opt => (
                  <label key={opt.value} className="rescreen-reason-option" data-selected={reasonCategory === opt.value}>
                    <input
                      type="radio"
                      name={`rescreen-reason-cat-${round.id}`}
                      value={opt.value}
                      checked={reasonCategory === opt.value}
                      onChange={() => setReasonCategory(opt.value)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {reasonCategory === "CRITERIA_CHANGED" && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <p className="leading-relaxed">
                  Thay đổi tiêu chí nghiên cứu có thể ảnh hưởng đến nhiều bài báo khác. Hãy đối chiếu phiên bản tiêu chí (v{round.settings.version}) và rà soát các bài liên quan. Thao tác này <strong>không</strong> âm thầm sửa protocol hay tiêu chí dự án.
                </p>
              </div>
            )}

          </div></details>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" disabled={command.isPending} onClick={() => setIsReopenOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" size="sm" disabled={command.isPending || reopenReason.trim().length < 5}>
              {command.isPending
                ? isProposalMode ? "Đang gửi đề xuất…" : "Đang mở vòng mới…"
                : isProposalMode ? "Gửi đề xuất cho chủ dự án" : "Bắt đầu đánh giá lại"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog></>;
}
