import { useEffect, useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Clock } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import type { ScreeningPaperRow, ScreeningRoundView, WorkspacePerson } from "@trend/shared-types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuthStore } from "@/stores/auth-store";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { ScreeningDecisionChoices, screeningReviewOptions } from "./screening-decision-choices";
import { ScreeningStatusBadge } from "./screening-status-badge";
import { screeningChoiceTone } from "../screening-status";
import { choiceLabels, screeningActorId, ScreeningError, useScreeningCommand } from "./screening-common";
import { RoundHistory, ReviewVersionHistory } from "./screening-round-history";
import { canLeaveWorkspace, useUnsavedWorkspace } from "./workspace-common";
import "../screening-review-workspace.css";

export function ScreeningConflictResolution({ projectId, round, people, readOnly, onBack }: {
  projectId: string; round: ScreeningRoundView; people: WorkspacePerson[]; readOnly: boolean;
  onBack?: () => void;
  paper?: ScreeningPaperRow | null; discussionRequested?: boolean;
}) {
  const publicId = useAuthStore(s => s.user?.id);
  const actorId = screeningActorId(round, publicId);
  const command = useScreeningCommand(projectId), cache = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requestedTab = params.get("section") === "review" ? "reviews" : "discussion";
  const [activeTab, setActiveTab] = useState<"discussion" | "reviews">(requestedTab);
  const tabId = useId();
  const tabs = [{ value: "discussion", label: "Trao đổi" }, { value: "reviews", label: "Hai phiếu đánh giá" }] as const;
  useEffect(() => { setActiveTab(requestedTab); }, [requestedTab]);
  const own = round.myReview;
  const oppositeDecision: "INCLUDE" | "EXCLUDE" | "" = own?.decision === "INCLUDE" ? "EXCLUDE" : own?.decision === "EXCLUDE" ? "INCLUDE" : "";
  const [baseRevision, setBaseRevision] = useState(own?.revision);
  const [reassessOpen, setReassessOpen] = useState(false);
  const [decision, setDecision] = useState<"INCLUDE" | "EXCLUDE" | "">(oppositeDecision);
  const [reason, setReason] = useState(""), [now, setNow] = useState(Date.now);
  const consensus = round.consensus, deadline = consensus?.deadline;
  useEffect(() => {
    if (!reassessOpen) setDecision(oppositeDecision);
  }, [oppositeDecision, reassessOpen]);
  useEffect(() => {
    if (!deadline || round.finalDecision) return;
    let refreshed = false;
    const timer = window.setInterval(() => {
      const time = Date.now(); setNow(time);
      if (!refreshed && time >= Date.parse(deadline)) {
        refreshed = true;
        void cache.invalidateQueries({ queryKey: ["project-research", publicId, projectId] });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline, round.finalDecision, cache, publicId, projectId]);
  const ai = useResearchResource(projectId, ["screening-ai", round.id], () => screeningApi.ai(projectId, round.id), round.aiVisible);
  const stale = Boolean(own && own.revision !== baseRevision);
  const expired = Boolean(deadline && Date.parse(deadline) <= now);
  const canUpdate = !round.finalDecision && !readOnly && consensus?.canUpdate;
  const [closureOpen, setClosureOpen] = useState(false), [closureReason, setClosureReason] = useState("");
  const proposal = round.agreement?.decision === "CLOSED_UNRESOLVED" ? round.agreement : null;
  const seconds = deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000)) : 0;
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
  const isUnchanged = Boolean(own && decision === own.decision);
  useUnsavedWorkspace(Boolean(reason || closureReason || (reassessOpen && decision && !isUnchanged)) || command.isPending);

  return <section className="screening-conflict-container" data-focus-chat={activeTab === "discussion"} aria-label="Hai Reviewer chưa thống nhất">
    <header className="screening-consensus-header">
      <div className="screening-consensus-heading">
        <h4>Hai Reviewer chưa thống nhất</h4>
        {deadline && <span className="screening-consensus-deadline" data-expired={expired || undefined} title={`Hạn: ${new Date(deadline).toLocaleString("vi-VN")}`}>
          <Clock size={12} aria-hidden="true" />
          {!expired && <span>Còn</span>}<time dateTime={deadline} aria-label="Thời gian thảo luận còn lại">{expired ? "Quá hạn" : clock}</time>
          <span className="sr-only">Hạn: {new Date(deadline).toLocaleString("vi-VN")}</span>
        </span>}
      </div>
      {(proposal || expired) && (
        <p>{proposal ? "Chờ người đánh giá còn lại xác nhận kết thúc." : "Quá hạn không tự kết thúc đánh giá; hai người vẫn có thể trao đổi."}</p>
      )}
    </header>
    <div className="screening-resolution-tabs" role="tablist" aria-label="Thảo luận và phiếu đánh giá">
      {tabs.map((tab, index) => <button key={tab.value} type="button" role="tab" id={`${tabId}-${tab.value}`} aria-controls={`${tabId}-${tab.value}-panel`} aria-selected={activeTab === tab.value} tabIndex={activeTab === tab.value ? 0 : -1}
        onClick={() => setActiveTab(tab.value)} onKeyDown={event => {
          const nextIndex = event.key === "ArrowRight" ? (index + 1) % tabs.length
            : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
            : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
          if (nextIndex === null) return;
          event.preventDefault();
          const next = tabs[nextIndex]!;
          setActiveTab(next.value);
          document.getElementById(`${tabId}-${next.value}`)?.focus();
        }}>{tab.label}</button>)}
    </div>
    <div role="tabpanel" id={`${tabId}-discussion-panel`} aria-labelledby={`${tabId}-discussion`} hidden={activeTab !== "discussion"} tabIndex={0} className="screening-resolution-panel screening-discussion-panel">
      <RoundHistory projectId={projectId} round={round} people={people} readOnly={readOnly} visible={activeTab === "discussion"} />
    </div>
    <div role="tabpanel" id={`${tabId}-reviews-panel`} aria-labelledby={`${tabId}-reviews`} hidden={activeTab !== "reviews"} tabIndex={0} className="screening-resolution-panel screening-reviews-panel">
      <div className="screening-reviews-scroll">
        <div className="screening-ballots-list">
          {round.assignments.filter(a => a.completed && !round.hiddenReviews).map((assignment, i) => {
            const current = round.reviews.find(r => r.assignmentId === assignment.id);
            const commentText = current?.comment?.trim() ?? "";
            const exclusionText = current?.exclusionReason?.trim() ?? "";
            const rationale = current?.comment || current?.exclusionReason || "";
            const hasMoreDetail = Boolean(
              current && (
                rationale.length > 220 ||
                (commentText && exclusionText && exclusionText !== commentText)
              ),
            );
            const isOwn = assignment.reviewerId === actorId;
            const avatarUrl = assignment.avatarUrl ?? people.find(p => p.id === assignment.reviewerId)?.avatarUrl;
            return <article key={assignment.id} className={`screening-ballot-card${isOwn ? " is-own" : ""}`}>
              <div className="screening-ballot-card-head">
                <div className="flex min-w-0 items-center gap-2">
                  <UserAvatar src={avatarUrl} name={assignment.name} className="h-7 w-7 shrink-0 rounded-full text-[11px]" />
                  <h5 className="min-w-0 truncate text-[12.5px] font-semibold text-foreground">
                    Reviewer {i + 1} · {assignment.name}{isOwn ? " (Bạn)" : ""}
                  </h5>
                </div>
                {current && <ScreeningStatusBadge className="shrink-0" tone={screeningChoiceTone(current.decision)}>{choiceLabels[current.decision]}</ScreeningStatusBadge>}
              </div>
              {current && <>
                {rationale ? (
                  <p className="line-clamp-3 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{rationale}</p>
                ) : (
                  <p className="text-xs italic text-muted-foreground">Chưa ghi chú căn cứ cụ thể.</p>
                )}
                {hasMoreDetail && (
                  <details className="text-xs">
                    <summary className="cursor-pointer font-medium text-primary hover:underline">Xem đầy đủ căn cứ</summary>
                    {commentText && <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{current.comment}</p>}
                    {exclusionText && exclusionText !== commentText && <p className="mt-1 whitespace-pre-wrap leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{current.exclusionReason}</p>}
                  </details>
                )}
                <p className="screening-ballot-card-meta">Phiên bản {current.revision} · <time dateTime={current.submittedAt}>{new Date(current.submittedAt).toLocaleString("vi-VN")}</time></p>
              </>}
              {current && <ReviewVersionHistory round={round} assignmentId={assignment.id} beforeRevision={current.revision} />}
            </article>;
          })}
        </div>
        {ai.data?.result && <details className="rounded-lg border bg-background p-3 text-xs"><summary className="cursor-pointer font-medium text-foreground">Gợi ý AI đã có (chỉ tham khảo)</summary><p className="mt-2 whitespace-pre-wrap leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{ai.data.result.explanation}</p>{ai.data.result.evidence.map((item, i) => <blockquote className="mt-2 border-l border-border pl-2.5 text-muted-foreground [overflow-wrap:anywhere]" key={i}>{item.quote}</blockquote>)}</details>}
        {canUpdate ? reassessOpen ? <form aria-label="Cập nhật đánh giá của tôi" className="screening-form screening-consensus-reassess-form" onSubmit={async e => {
          e.preventDefault();
          if (!canUpdate || stale || !decision || isUnchanged || reason.trim().length < 5 || !baseRevision) return;
          const payload = { decision, reason: reason.trim(), exclusionReason: decision === "EXCLUDE" ? reason.trim().slice(0, 500) : "", expectedRevision: baseRevision };
          let expiredOnServer = false;
          const ok = await command.run({ roundId: round.id, ...payload }, async clientKey => {
            const result = await screeningApi.action(projectId, round.id, "reassess", { ...payload, clientKey }) as { expired?: boolean };
            expiredOnServer = Boolean(result.expired); return result;
          });
          if (ok) {
            setReason("");
            setReassessOpen(false);
            if (!expiredOnServer) setBaseRevision(baseRevision + 1);
            toast[expiredOnServer ? "info" : "success"](expiredOnServer ? "Đã hết hạn thảo luận; xem kết quả mới nhất." : "Đã cập nhật đánh giá.");
          }
        }}>
          <ScreeningDecisionChoices legend="Đổi đánh giá của tôi" value={decision} options={screeningReviewOptions.filter((o): o is typeof o & { value: "INCLUDE" | "EXCLUDE" } => o.value !== "UNSURE")} onChange={setDecision} disabled={command.isPending} required />
          <label className="screening-consensus-reason-field">
            <span className="screening-consensus-reason-label">
              <span>Lý do thay đổi</span>
              <span className={`text-[11px] font-normal tabular-nums ${reason.trim().length >= 5 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                {reason.trim().length >= 5 ? `${reason.trim().length} ký tự` : `${reason.trim().length}/5`}
              </span>
            </span>
            <textarea required minLength={5} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} disabled={command.isPending || isUnchanged} rows={2} placeholder="Nêu căn cứ hoặc điểm đã thống nhất sau trao đổi (tối thiểu 5 ký tự)…" />
          </label>
          {stale && <p role="alert" className="text-xs text-destructive">Phiếu của bạn đã đổi ở nơi khác. Đọc phiếu hiện hành trước khi tiếp tục. <Button type="button" size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => setBaseRevision(own?.revision)}>Tôi đã đọc phiếu hiện hành</Button></p>}
          <ScreeningError error={command.error} />
          <div className="screening-consensus-reassess-actions">
            <p className="text-[11.5px] leading-snug text-muted-foreground">
              {isUnchanged
                ? "Đây đang là đánh giá hiện tại của bạn. Chọn kết quả khác để thay đổi, hoặc dùng tab Trao đổi để bổ sung ý kiến."
                : decision
                  ? `Đổi sang ${choiceLabels[decision]} sẽ lưu phiên bản mới và chốt nếu khớp với Reviewer còn lại.`
                  : "Chọn Phù hợp hoặc Không phù hợp để cập nhật."}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-xs"
                disabled={command.isPending}
                onClick={() => {
                  setReason("");
                  setDecision(oppositeDecision);
                  setReassessOpen(false);
                }}
              >
                Hủy
              </Button>
              <Button size="sm" className="h-8 px-3.5 text-xs" disabled={command.isPending || stale || !decision || isUnchanged || reason.trim().length < 5}>Cập nhật đánh giá</Button>
            </div>
          </div>
        </form> : <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background px-3.5 py-2.5">
          <p className="text-xs text-muted-foreground">
            {own?.decision === "INCLUDE"
              ? "Phiếu hiện tại của bạn là Phù hợp."
              : own?.decision === "EXCLUDE"
                ? "Phiếu hiện tại của bạn là Không phù hợp."
                : "Thay đổi đánh giá của bạn sau khi trao đổi."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 shrink-0 px-3 text-xs"
            onClick={() => {
              setDecision(oppositeDecision || decision);
              setReassessOpen(true);
            }}
          >
            Đổi đánh giá của tôi
          </Button>
        </div> : <p role="status" className="rounded-lg border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">Chỉ hai reviewer được phân công mới được cập nhật đánh giá.</p>}
      </div>
    </div>
    {proposal && <section aria-label="Đề nghị kết thúc đánh giá" className="screening-consensus-proposal">
      <h5 className="text-xs font-semibold text-foreground">Chờ xác nhận kết thúc</h5>
      <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{proposal.reason}</p>
      <p className="text-[11.5px] leading-snug text-muted-foreground">Nếu cả hai xác nhận, bài không được đưa vào tập nghiên cứu được chọn theo chính sách của nhóm. Đây là kết quả không đạt đồng thuận, không phải loại theo tiêu chí.</p>
      {(proposal.canConfirm || proposal.canDecline) && !readOnly ? <div className="flex flex-wrap gap-2 pt-0.5">
        <Button size="sm" variant="outline" disabled={command.isPending} onClick={() => void command.run({ roundId: round.id, proposalId: proposal.id, accept: false }, clientKey => screeningApi.declineAgreement(projectId, round.id, { expectedVersion: round.version, proposalId: proposal.id, reason: "Tiếp tục thảo luận và đối chiếu căn cứ", confirmed: true, clientKey }))}>Tiếp tục thảo luận</Button>
        <Button size="sm" disabled={command.isPending} onClick={() => void command.run({ roundId: round.id, proposalId: proposal.id, accept: true }, clientKey => screeningApi.confirmAgreement(projectId, round.id, { expectedVersion: round.version, proposalId: proposal.id, confirmed: true, clientKey }))}>Đồng ý kết thúc</Button>
      </div> : <p className="text-[11.5px] text-muted-foreground">Đề nghị chưa làm thay đổi kết quả. Hai người vẫn có thể trao đổi và cập nhật phiếu.</p>}
    </section>}
    <ScreeningError error={command.error} />
    <footer className="screening-consensus-footer">
      <div>
        {canUpdate && !proposal && (
          <Button type="button" size="sm" variant="outline" className="screening-consensus-closure-btn" onClick={() => setClosureOpen(true)}>Đề nghị kết thúc do không đạt đồng thuận</Button>
        )}
      </div>
      <Button type="button" size="sm" variant="ghost" className="screening-consensus-back" onClick={async () => { if (await canLeaveWorkspace()) { if (onBack) onBack(); else navigate(`/projects/${encodeURIComponent(projectId)}?tab=papers&view=my-work`); } }}><ArrowLeft size={13} aria-hidden="true" />Quay lại</Button>
    </footer>
    <Dialog open={closureOpen} onOpenChange={open => { if (!command.isPending) setClosureOpen(open); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Đề nghị kết thúc đánh giá</DialogTitle><DialogDescription>Bạn và người đánh giá còn lại chưa thống nhất được kết quả. Chỉ khi cả hai xác nhận, bài mới được đóng với kết quả Không đạt đồng thuận.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={async e => {
          e.preventDefault(); if (command.isPending || closureReason.trim().length < 10) return;
          const reason = closureReason.trim(), reviewIds = round.reviews.map(r => r.id).sort();
          const ok = await command.run({ roundId: round.id, decision: "CLOSED_UNRESOLVED", reason, reviewIds }, clientKey => screeningApi.proposeAgreement(projectId, round.id, { expectedVersion: round.version, decision: "CLOSED_UNRESOLVED", reason, reviewIds, confirmed: true, clientKey }));
          if (ok) { setClosureOpen(false); setClosureReason(""); toast.success("Đã gửi đề nghị cho người đánh giá còn lại."); }
        }}>
          <label className="block space-y-2 text-sm">
            <span className="flex items-center justify-between gap-2">
              <span>Lý do chưa thể thống nhất</span>
              <span className="text-xs font-normal tabular-nums text-muted-foreground">{closureReason.trim().length}/10+</span>
            </span>
            <textarea className="min-h-28 w-full rounded-md border bg-background p-3" required minLength={10} maxLength={2000} value={closureReason} onChange={e => setClosureReason(e.target.value)} disabled={command.isPending} placeholder="Nêu rõ điểm bất đồng chính (tối thiểu 10 ký tự)…" />
          </label>
          <p className="text-sm text-muted-foreground">Nếu đồng ý kết thúc, bài không được đưa vào tập nghiên cứu được chọn theo chính sách của nhóm. Phiếu và trao đổi vẫn được giữ.</p>
          <ScreeningError error={command.error} />
          <DialogFooter className="items-center gap-2">
            {closureReason.trim().length < 10 && <span className="mr-auto text-xs text-muted-foreground">Cần tối thiểu 10 ký tự lý do</span>}
            <Button type="button" variant="outline" disabled={command.isPending} onClick={() => setClosureOpen(false)}>Hủy</Button>
            <Button disabled={command.isPending || closureReason.trim().length < 10}>{command.isPending ? "Đang gửi…" : "Gửi đề nghị"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
