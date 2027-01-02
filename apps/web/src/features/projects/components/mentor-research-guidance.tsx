import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { guidanceTaskStates, mentorAllowsDirectAssignment, mentorGuidanceSection, type GuidanceTaskState, type AssignMentorTaskInput, type MentorTaskAssignee, type MentorAccessPage, type MentorAccessWorkspace, type MentorFeedback, type MentorFeedbackResultEntry, type MentorGuidanceSection, type MentorResourceKind, type MentorPermission, type ReviewMentorTaskResultInput } from "@trend/shared-types";
import { ArrowLeft, Bell, Calendar, Check, CheckCircle2, ClipboardList, FileText, GraduationCap, MessageSquare, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useUnsavedWorkspace, WorkspaceError, WorkspaceDate } from "./workspace-common";
import {
  formatShortPeriodRange,
  ProgressMetricsSummary,
  ResearchProgressUpdateDialog,
} from "./research-progress-update-dialog";
import { AcceptMentorProposalDialog } from "./accept-mentor-proposal-dialog";
import { ReportTaskResultDialog } from "./report-task-result-dialog";
import { MentorGuidanceComposeDialog } from "./mentor-guidance-compose-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canLeaveWorkspace } from "./workspace-common";
import "../mentor-research-guidance.css";
import { useAddPaperToProject } from "../hooks/use-projects";

type Entry = MentorAccessWorkspace["policies"][number];

const viewPermission: Record<MentorResourceKind, MentorPermission> = { OVERVIEW: "OVERVIEW_VIEW", PAPER: "PAPERS_VIEW", GAP: "GAPS_VIEW", TASK: "TASKS_VIEW", MILESTONE: "TASKS_VIEW", MANUSCRIPT: "MANUSCRIPTS_VIEW", SUBMISSION: "SUBMISSIONS_VIEW", CONTRIBUTION: "CONTRIBUTIONS_VIEW" };

const taskStatusLabel = (status: string, language: string) => {
  if (language === "vi") {
    return ({ TODO: "Cần làm", IN_PROGRESS: "Đang làm", BLOCKED: "Đang vướng", DONE: "Hoàn thành" } as Record<string, string>)[status] ?? status;
  }
  return ({ TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" } as Record<string, string>)[status] ?? status;
};

export type GuidanceAttentionLevel = "action" | "update" | null;

export function getGuidanceItemAttention(
  item: MentorFeedback,
  isTeam: boolean,
  section: "progress" | "proposals",
): GuidanceAttentionLevel {
  const closed = ["RESOLVED", "REJECTED", "WITHDRAWN"].includes(item.status) || Boolean(item.proposalWithdrawn);
  if (section === "proposals" || item.guidance?.taskProposal) {
    if (closed) return null;
    if (!isTeam) {
      return item.resultReports?.some(r => !r.review) ? "action" : null;
    }
    if (item.status === "PENDING") return "action";
    if (item.resultReports?.[0]?.review?.outcome === "NEEDS_SUPPLEMENT") return "action";
    if (item.status === "ASSIGNED" && item.relatedTasks?.some(t => t.status !== "DONE")) return "update";
    return null;
  }

  // Progress reports (CHECK_IN)
  if (!isTeam) {
    if (closed) return null;
    if (item.awaitingResponse) return "action";
    const ageMs = Date.now() - Date.parse(item.createdAt);
    if (!Number.isNaN(ageMs) && ageMs <= 7 * 86_400_000 && (item.replyCount ?? 0) === 0) return "update";
    return null;
  }

  // Team view: highlight mentor replies or recently acknowledged feedback
  if (!closed && (item.replyCount ?? 0) > 0) return "update";
  if (item.status === "RESOLVED" && Boolean(item.response?.trim())) {
    const handledIso = item.handledAt ?? item.createdAt;
    const ageMs = Date.now() - Date.parse(handledIso);
    if (!Number.isNaN(ageMs) && ageMs <= 7 * 86_400_000) return "update";
  }
  return null;
}

export function MentorResearchGuidance({ projectId, entry, entries, actorId, section = "progress", readOnly = false, canManage = false, assignableMembers, teamMembers }: { teamMembers?: MentorTaskAssignee[]; assignableMembers?: MentorTaskAssignee[]; projectId: string; entry: Entry; entries?: Entry[]; actorId: string; section?: Exclude<MentorGuidanceSection, "messages" | "discussion">; readOnly?: boolean; canManage?: boolean }) {
  const { t, language } = useI18n(), cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [taskState, setTaskState] = useState<GuidanceTaskState | "">("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const taskFilters = section === "proposals" ? { ...(taskState ? { taskState } : {}), ...(assigneeFilter ? { assigneeId: assigneeFilter } : {}) } : {};
  const [page, setPage] = useState(1), [replyPage, setReplyPage] = useState(1);
  const [focusedAccessId, setFocusedAccessId] = useState("");
  const [compose, setCompose] = useState<{ source?: MentorFeedback } | null>(null);
  const [progressDialogOpen, setProgressDialogOpen] = useState(false);
  const [acceptTarget, setAcceptTarget] = useState<MentorFeedback | null>(null);
  const [reportTarget, setReportTarget] = useState<{ feedbackId: string; taskId: string; taskTitle: string } | null>(null);
  const [decision, setDecision] = useState<{ kind: "withdrawAssignment"; version: number } | { kind: "review"; result: MentorFeedbackResultEntry; outcome: ReviewMentorTaskResultInput["outcome"] } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [mobilePanel, setMobilePanel] = useState<"read" | "respond">("read");
  const activeEntries = useMemo(() => (entries && entries.length > 0 ? entries : [entry]), [entries, entry]);
  const isMultiMentor = activeEntries.length > 1;
  const vi = language === "vi";
  const addPaper = useAddPaperToProject(projectId);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const receipt = useRef({ signature: "", key: crypto.randomUUID() }), busy = useRef(false);
  const focus = params.get("feedback") ?? "";
  const reply = replyDrafts[focus] ?? "";
  const setReply = (value: string) => setReplyDrafts(drafts => ({ ...drafts, [focus]: value }));
  const topicQueries = useQueries({
    queries: activeEntries.map(e => ({
      queryKey: ["mentor-access", actorId, projectId, e.policy.id, e.policy.version, "guidance", "topics", section, isMultiMentor ? 1 : page, taskFilters],
      queryFn: () => mentorAccessApi.feedback(projectId, e.policy.id, isMultiMentor ? 1 : page, undefined, { section, ...taskFilters }),
      enabled: !focus || section === "proposals",
      retry: false,
      refetchInterval: 10000,
    })),
  });
  const mergedTopicEntries = useMemo(() => {
    const byId = new Map<string, { item: MentorFeedback; entry: Entry }>();
    topicQueries.forEach((query, idx) => {
      const owner = activeEntries[idx];
      if (!owner || query.error || !query.data?.items.length) return;
      for (const item of query.data.items) {
        if (!byId.has(item.id)) byId.set(item.id, { item, entry: owner });
      }
    });
    const list = [...byId.values()];
    if (isMultiMentor) {
      list.sort((a, b) => Date.parse(b.item.createdAt) - Date.parse(a.item.createdAt) || a.item.id.localeCompare(b.item.id));
    }
    return list;
  }, [topicQueries, activeEntries, isMultiMentor]);
  const itemEntryMap = useMemo(() => new Map(mergedTopicEntries.map(({ item, entry: owner }) => [item.id, owner])), [mergedTopicEntries]);
  const targetEntry = (focus
    ? (focusedAccessId ? activeEntries.find(e => e.policy.id === focusedAccessId) : undefined) ?? itemEntryMap.get(focus) ?? entry
    : entry);
  const team = actorId !== targetEntry.mentorId;
  const canWrite = !readOnly && targetEntry.policy.effective && targetEntry.policy.permissions.includes("MENTOR_CHAT");
  const canWriteList = !readOnly && activeEntries.some(e => e.policy.effective && e.policy.permissions.includes("MENTOR_CHAT"));
  const canAccept = team && canManage && canWrite;
  const canAssign = !team && !readOnly && targetEntry.policy.effective && mentorAllowsDirectAssignment(targetEntry.policy);
  const base = ["mentor-access", actorId, projectId, targetEntry.policy.id, targetEntry.policy.version, "guidance"];
  const primaryTopics = topicQueries[0];
  const topicsLoading = topicQueries.some(q => q.isLoading) && mergedTopicEntries.length === 0;
  const topicsError = topicQueries.length > 0 && topicQueries.every(q => Boolean(q.error)) ? topicQueries[0]?.error : undefined;
  const topicsHasData = topicQueries.some(q => q.data !== undefined);
  const topicsTotal = topicQueries.reduce((sum, q) => sum + (q.data?.total ?? 0), 0);
  const refetchTopics = () => Promise.all(topicQueries.map(q => q.refetch()));
  const thread = useQuery({ queryKey: [...base, "thread", focus, replyPage], queryFn: () => mentorAccessApi.feedback(projectId, targetEntry.policy.id, replyPage, undefined, { threadId: focus }), enabled: Boolean(focus), retry: false, refetchInterval: 10000 });
  const threadDenied = Boolean(focus && thread.error);
  const topicsDenied = Boolean(topicsError);
  const denied = Boolean(focus ? thread.error : topicsError);
  const firstPage = cache.getQueryData<MentorAccessPage<MentorFeedback>>([...base, "thread", focus, 1]);
  const root = denied ? undefined : thread.data?.items.find(item => item.id === focus) ?? firstPage?.items.find(item => item.id === focus) ?? mergedTopicEntries.find(({ item }) => item.id === focus)?.item;
  const rootShare = root?.shareId ? targetEntry.shares.find(share => share.id === root.shareId) : undefined;
  const sourceUnavailable = Boolean(root?.shareId && (!rootShare || rootShare.revokedAt));
  const sourceReadOnly = rootShare?.kind === "PAPER" && (rootShare.accessMode ? rootShare.accessMode !== "COMMENT" : !targetEntry.policy.permissions.includes("PAPERS_COMMENT"));
  const replies = denied ? [] : [...(thread.data?.items.filter(item => item.id !== focus && !item.resultReport) ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  const rawSection = root ? mentorGuidanceSection(root.guidance) : section;
  const activeSection: "progress" | "proposals" = rawSection === "proposals" ? "proposals" : "progress";
  const sectionTitle = {
    progress: vi ? "Báo cáo tiến độ" : "Progress reports",
    proposals: t("mentorGuidance.guidedWork"),
  }[activeSection];
  const sectionDescription = {
    progress: vi ? "Cập nhật kết quả, khó khăn và kế hoạch theo kỳ." : "Share outcomes, blockers, and next steps by period.",
    proposals: t("mentorGuidance.guidedWorkHint"),
  }[activeSection];
  useEffect(() => { setPage(1); }, [section]);
  useEffect(() => { setReplyPage(1); setMobilePanel("read"); setDecision(null); if (!focus) setFocusedAccessId(""); }, [focus]);
  useEffect(() => {
    if (!root?.guidance || params.get("guidanceSection") === activeSection) return;
    setParams(current => { const next = new URLSearchParams(current); next.set("guidanceSection", activeSection); return next; }, { replace: true });
  }, [root?.guidance, activeSection, params, setParams]);
  useUnsavedWorkspace(Object.values(replyDrafts).some(text => Boolean(text.trim())));
  const command = useMutation({ mutationFn: async (input: { action: "create" | "reply" | "resolve" | "review" | "assign" | "withdrawAssignment"; payload: Record<string, unknown> }) => {
    const signature = JSON.stringify(input);
    if (receipt.current.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    if (input.action === "assign") return mentorAccessApi.assignTask(projectId, targetEntry.policy.id, { ...input.payload, clientKey: receipt.current.key } as AssignMentorTaskInput);
    if (input.action === "withdrawAssignment") return mentorAccessApi.withdrawTask(projectId, targetEntry.policy.id, focus, input.payload as { expectedVersion: number; reason: string });
    if (input.action === "resolve") return mentorAccessApi.handle(projectId, targetEntry.policy.id, focus, input.payload);
    if (input.action === "review") return mentorAccessApi.reviewTaskResult(projectId, targetEntry.policy.id, focus, { ...input.payload, clientKey: receipt.current.key } as ReviewMentorTaskResultInput);
    return mentorAccessApi.comment(projectId, targetEntry.policy.id, { ...input.payload, clientKey: receipt.current.key });
  }, onSuccess: async () => { await Promise.all([cache.invalidateQueries({ queryKey: ["mentor-access"] }), cache.invalidateQueries({ queryKey: ["mentor-workspace"] }), cache.invalidateQueries({ queryKey: ["project-workspace"] })]); } });
  async function run(action: "create" | "reply" | "resolve" | "review" | "assign" | "withdrawAssignment", payload: Record<string, unknown>) {
    if (busy.current || !canWrite || denied) return false;
    busy.current = true;
    try {
      const result: unknown = await command.mutateAsync({ action, payload });
      receipt.current.signature = "";
      return result || true;
    } catch { return false; } finally { busy.current = false; }
  }
  const open = (id: string, nextSection?: Exclude<MentorGuidanceSection, "messages" | "discussion">, accessId?: string) => {
    if (accessId) setFocusedAccessId(accessId);
    const next = new URLSearchParams(params);
    next.set("feedback", id); next.set("guidance", "1");
    if (nextSection) next.set("guidanceSection", nextSection); else next.delete("guidanceSection");
    next.delete("guidanceCompose");
    setParams(next);
  };
  const closeThread = async () => {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params); next.delete("feedback"); setParams(next);
  };
  const status = (item: MentorFeedback) => {
    if (item.status === "ASSIGNED") return t("mentorGuidance.directAssignment");
    if (item.status === "WITHDRAWN" || item.proposalWithdrawn) return vi ? "Đã thu hồi" : "Withdrawn";
    if (item.guidance?.taskProposal) return item.status === "PENDING" ? (vi ? "Chờ tiếp nhận" : "Awaiting acceptance") : item.status === "REJECTED" ? (vi ? "Không tiếp nhận" : "Declined") : (vi ? "Đã tiếp nhận" : "Accepted");
    if (item.guidance?.type === "CHECK_IN") {
      if (item.status === "RESOLVED") return t("mentorGuidance.resolved");
      if (item.awaitingResponse) return vi ? "Cần phản hồi" : "Needs response";
      if ((item.replyCount ?? 0) > 0) return vi ? "Đã có phản hồi" : "Responded";
      if (item.guidance.responseRequested === false) return vi ? "Cập nhật thông tin" : "Informational";
    }
    return t(item.status === "REJECTED" ? "mentorGuidance.rejected" : item.status === "RESOLVED" ? "mentorGuidance.resolved" : item.status === "ACCEPTED" ? "mentorGuidance.accepted" : item.awaitingResponse ? "mentorGuidance.open" : "mentorGuidance.thread");
  };
  const progressSummarySnippet = (item: MentorFeedback): string => {
    const checkIn = item.guidance?.checkIn;
    if (!checkIn) return "";
    const parts = [
      checkIn.completed?.trim(),
      checkIn.difficulties?.trim(),
      checkIn.questions?.trim() && checkIn.questions.trim() !== checkIn.difficulties?.trim() ? checkIn.questions.trim() : "",
      checkIn.nextSteps?.trim(),
    ].filter(Boolean);
    return parts[0] ?? "";
  };
  const isTaskProposalThread = Boolean(root?.guidance?.taskProposal);
  const openProposalInDialog = Boolean(focus) && (isTaskProposalThread || (section === "proposals" && !root));
  const hasProposalSubDialog = Boolean(decision || acceptTarget || reportTarget);
  const showInlineThread = Boolean(focus) && !openProposalInDialog;
  const isSplitLayout = Boolean(root && !isTaskProposalThread);
  const fmtDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString(vi ? "vi-VN" : "en-US") : "—";
  const canReplyThread = canWrite && !sourceReadOnly && !sourceUnavailable && root && !isTaskProposalThread && !["RESOLVED", "REJECTED", "WITHDRAWN"].includes(root.status);
  const canProposeFromThread = Boolean(!team && canWrite && root?.guidance && !root.guidance.taskProposal && !sourceUnavailable);
  const shares = targetEntry.shares.filter(share => !share.revokedAt && (share.kind !== "PAPER"
    ? targetEntry.policy.permissions.includes(viewPermission[share.kind])
    : share.accessMode ? share.accessMode === "COMMENT" : targetEntry.policy.permissions.includes("PAPERS_COMMENT")));
  const selectDecision = (value: NonNullable<typeof decision>) => { command.reset(); setDecisionNote(""); setDecision(value); };
  const shareLink = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", team ? "support" : "papers");
    if (team) next.set("view", "mentors");
    next.set("mentorAccess", targetEntry.policy.id);
    next.set("mentorShare", id);
    for (const key of ["feedback", "guidance", "guidanceSection", "channel", "guidanceCompose"]) next.delete(key);
    return `?${next}`;
  };

  const renderReplyComposer = () => {
    if (!canReplyThread || !root) return null;
    const isProgressReport = root.guidance?.type === "CHECK_IN";
    const isResolved = ["RESOLVED", "REJECTED"].includes(root.status);
    // Students discuss follow-ups in Mentor Messages rather than duplicating a second chat inside progress reports.
    if (isProgressReport && team) return null;
    return (
      <form
        className="research-guidance-compose"
        onSubmit={async event => {
          event.preventDefault();
          if (reply.trim() && await run("reply", { kind: root.guidance || !root.shareId ? "MESSAGE" : "COMMENT", body: reply.trim(), shareId: root.shareId, replyToId: root.id })) {
            setReply("");
          }
        }}
      >
        <label>
          {isProgressReport
            ? (vi ? "Nhận xét của giảng viên" : "Mentor review note")
            : t("mentorGuidance.reply")}
          <textarea
            maxLength={2000}
            rows={3}
            placeholder={
              isProgressReport
                ? (vi ? "Ghi nhận kết quả, góp ý hướng điều chỉnh cho kỳ tới (không bắt buộc nếu chỉ xác nhận đã xem)…" : "Share feedback or guidance for the next period (optional if acknowledging)…")
                : undefined
            }
            value={reply}
            onChange={event => setReply(event.target.value)}
            disabled={command.isPending}
          />
        </label>
        <div className="research-guidance-actions">
          {isProgressReport && !team && !isResolved ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={command.isPending}
                onClick={async () => {
                  const reviewNote = reply.trim() || (vi ? "Đã xem và ghi nhận báo cáo tiến độ." : "Reviewed and acknowledged progress report.");
                  if (await run("resolve", { expectedVersion: root.version, status: "RESOLVED", response: reviewNote })) {
                    setReply("");
                  }
                }}
              >
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {vi ? "Xác nhận đã xem & hoàn tất" : "Acknowledge & complete"}
              </Button>
              <Button type="submit" size="sm" variant="outline" disabled={!reply.trim() || command.isPending}>
                {vi ? "Gửi nhận xét" : "Post review note"}
              </Button>
            </>
          ) : (
            <>
              <Button type="submit" size="sm" disabled={!reply.trim() || command.isPending}>
                {t("mentorGuidance.sendReply")}
              </Button>
              {team && !root.guidance?.taskProposal && !isResolved && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={reply.trim().length < 3 || command.isPending}
                  onClick={async () => {
                    if (await run("resolve", { expectedVersion: root.version, status: "RESOLVED", response: reply.trim() })) {
                      setReply("");
                    }
                  }}
                >
                  {t("mentorGuidance.resolve")}
                </Button>
              )}
            </>
          )}
        </div>
      </form>
    );
  };

  const renderProposalDialog = () => {
    const item = !threadDenied ? root : undefined;
    const proposal = item?.guidance?.taskProposal;
    if (!item || !proposal) {
      return (
        <>
          <DialogHeader className="border-b border-border/75 px-5 py-4 pr-12 text-left sm:px-6">
            <DialogTitle className="text-base font-semibold leading-snug text-foreground">
              {t("mentorGuidance.guidedWork")}
            </DialogTitle>
            <DialogDescription className="text-xs leading-5 text-muted-foreground">
              {t("mentorGuidance.guidedWorkHint")}
            </DialogDescription>
          </DialogHeader>
          <div className="px-5 py-5 sm:px-6">
            {thread.error && <WorkspaceError error={thread.error} retry={() => void thread.refetch()} />}
            {thread.isLoading && <p role="status" className="text-xs text-muted-foreground">{t("mentorGuidance.loading")}</p>}
            {!threadDenied && !thread.isLoading && (
              <p role="status" className="text-xs text-muted-foreground">
                {vi ? "Không tìm thấy nội dung." : "This item could not be found."}
              </p>
            )}
          </div>
          <DialogFooter className="border-t border-border/75 bg-muted/15 px-5 py-3 sm:px-6">
            <Button type="button" size="sm" variant="ghost" onClick={() => void closeThread()}>
              {t("Close")}
            </Button>
          </DialogFooter>
        </>
      );
    }

    const latestResult = item.resultReports?.[0];
    const shared = item.assignmentShare ?? (item.shareId ? targetEntry.shares.find(share => share.id === item.shareId && !share.revokedAt) : undefined);
    const primaryTask = item.relatedTasks?.[0];
    const isDirect = ["ASSIGNED", "WITHDRAWN"].includes(item.status) && !item.proposalWithdrawn;
    const isClosed = ["WITHDRAWN", "REJECTED"].includes(item.status) || Boolean(item.proposalWithdrawn);
    const isConfirmed = item.status === "RESOLVED" || latestResult?.review?.outcome === "CONFIRMED";
    const isAwaitingReview = Boolean(latestResult && !latestResult.review);
    const isNeedsSupplement = latestResult?.review?.outcome === "NEEDS_SUPPLEMENT";
    const isAccepted = Boolean(primaryTask) || ["ACCEPTED", "ASSIGNED", "RESOLVED"].includes(item.status);
    const dueDate = proposal.suggestedDueAt?.slice(0, 10) ?? primaryTask?.dueAt?.slice(0, 10) ?? null;
    const statusHint = item.status === "WITHDRAWN" || item.proposalWithdrawn
      ? t("mentorGuidance.detail.hintWithdrawn")
      : item.status === "REJECTED"
        ? t("mentorGuidance.detail.hintRejected")
        : isConfirmed
          ? t("mentorGuidance.detail.hintConfirmed")
          : isAwaitingReview
            ? t("mentorGuidance.detail.hintAwaitingReview")
            : isNeedsSupplement
              ? t("mentorGuidance.detail.hintNeedsSupplement")
              : item.status === "PENDING"
                ? t(canAccept ? "mentorGuidance.detail.hintPendingOwner" : team ? "mentorGuidance.detail.hintPendingTeam" : "mentorGuidance.detail.hintPendingMentor")
                : t("mentorGuidance.detail.hintInProgress");
    const statusBadgeClass = isConfirmed
      ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/16 dark:text-emerald-300"
      : isClosed
        ? "border-border bg-muted/60 text-muted-foreground"
        : item.status === "PENDING" || isAwaitingReview || isNeedsSupplement
          ? "border-amber-500/40 bg-amber-500/12 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/16 dark:text-amber-300"
          : "border-primary/30 bg-primary/10 text-primary";
    const steps = [
      { label: t(isDirect ? "mentorGuidance.detail.stepAssigned" : "mentorGuidance.detail.stepSent"), state: "done" as const },
      {
        label: t(isAccepted ? "mentorGuidance.detail.stepInProgress" : "mentorGuidance.detail.stepAccept"),
        state: (isConfirmed || isAwaitingReview ? "done" : "current") as "done" | "current" | "upcoming",
      },
      {
        label: t("mentorGuidance.detail.stepResult"),
        state: (isConfirmed ? "done" : isAwaitingReview || isNeedsSupplement ? "current" : "upcoming") as "done" | "current" | "upcoming",
      },
    ];
    const hasPendingFooterAction = canWrite && item.status === "PENDING" && canAccept;

    return (
      <>
        <DialogHeader className="space-y-2.5 border-b border-border/75 px-5 py-4 pr-12 text-left sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t(["ASSIGNED", "WITHDRAWN"].includes(item.status) ? "mentorGuidance.directAssignment" : "mentorGuidance.taskProposalLabel")}</span>
            </span>
            <span
              data-resolved={["RESOLVED", "REJECTED"].includes(item.status)}
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${statusBadgeClass}`}
            >
              {status(item)}
            </span>
          </div>
          <DialogTitle className="text-base font-semibold leading-snug text-foreground sm:text-lg">
            {proposal.title || item.guidance?.title || t("mentorGuidance.thread")}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-muted-foreground">
            {statusHint}
          </DialogDescription>
          {!isClosed && (
            <ol className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs" aria-label={t("mentorGuidance.workStatus")}>
              {steps.map((step, index) => (
                <li key={step.label} className="inline-flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                      step.state === "done"
                        ? "bg-emerald-600 text-white dark:bg-emerald-500"
                        : step.state === "current"
                          ? "border border-primary bg-primary/10 text-primary"
                          : "border border-border bg-muted/40 text-muted-foreground"
                    }`}
                    aria-hidden="true"
                  >
                    {step.state === "done" ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : index + 1}
                  </span>
                  <span className={step.state === "upcoming" ? "text-muted-foreground" : "font-medium text-foreground"}>
                    {step.label}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-b border-border/70 bg-muted/20 px-5 py-3 text-xs sm:grid-cols-4 sm:px-6">
            <div className="min-w-0">
              <dt className="text-[11px] text-muted-foreground">{t("mentorGuidance.detail.assignedBy")}</dt>
              <dd className="mt-0.5 truncate font-medium text-foreground">{item.authorName}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-muted-foreground">{t("mentorGuidance.detail.createdAt")}</dt>
              <dd className="mt-0.5 font-medium text-foreground"><WorkspaceDate value={item.createdAt} /></dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-muted-foreground">{t("mentorGuidance.detail.dueDate")}</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {dueDate ? (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                    <span>{dueDate}</span>
                  </span>
                ) : (
                  <span className="font-normal text-muted-foreground">{t("mentorGuidance.detail.noDeadline")}</span>
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] text-muted-foreground">{t("mentorGuidance.detail.assignment")}</dt>
              <dd className="mt-0.5 truncate font-medium text-foreground">
                {primaryTask ? (
                  <>
                    <span>{primaryTask.assigneeName || t(isDirect ? "mentorGuidance.detail.unassigned" : "mentorGuidance.teamWork")}</span>
                    <span className="font-normal text-muted-foreground"> · {taskStatusLabel(primaryTask.status, language)}</span>
                  </>
                ) : (
                  <span className="font-normal text-muted-foreground">{t("mentorGuidance.detail.notAcceptedYet")}</span>
                )}
              </dd>
            </div>
          </dl>

          <div className="space-y-4 px-5 py-4 sm:px-6">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t("mentorGuidance.detail.requirements")}
              </p>
              <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">
                {proposal.expectedOutcome || item.body}
              </p>
            </div>

            {(proposal.sourceFeedbackId || item.shareId || item.assignmentShare) && (
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                {proposal.sourceFeedbackId && (
                  <span>
                    {t("mentorGuidance.detail.sourceReport")}:{" "}
                    <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => open(proposal.sourceFeedbackId!)}>
                      {proposal.sourceReportTitle ?? t("mentorGuidance.progressReportLabel")}
                    </button>
                  </span>
                )}
                {(item.shareId || item.assignmentShare) && (
                  <span>
                    {t("mentorGuidance.relatedArtifact")}:{" "}
                    {shared ? (
                      <Link className="font-medium text-primary underline underline-offset-2" to={shareLink(shared.id)}>{shared.title}</Link>
                    ) : t("mentorGuidance.unavailableArtifact")}
                  </span>
                )}
              </div>
            )}

            {item.response && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2.5 text-sm">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {t("mentorGuidance.teamResponse")}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-foreground">{item.response}</p>
              </div>
            )}

            {(item.relatedTasks ?? []).length > 0 && (
              <div className="space-y-2">
                {item.relatedTasks!.map(task => (
                  <div key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background px-3.5 py-2.5 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      {team ? (
                        <Link className="research-guidance-task !my-0 font-semibold" to={`/projects/${projectId}?tab=tasks&task=${task.id}`}>
                          {t("mentorGuidance.resultingTask")}: {task.title}
                        </Link>
                      ) : (
                        <p className="font-semibold text-foreground">{t("mentorGuidance.resultingTask")}: {task.title}</p>
                      )}
                      <p className="text-muted-foreground">
                        {t("mentorGuidance.statusTask")}: <strong className="text-foreground">{taskStatusLabel(task.status, language)}</strong>
                        {task.assigneeName ? ` · ${task.assigneeName}` : ""}
                        {task.dueAt ? ` · ${task.dueAt.slice(0, 10)}` : ""}
                      </p>
                    </div>
                    {canAssign && item.status === "ASSIGNED" && task.status === "TODO" && task.version === 1 && !latestResult && (
                      <Button type="button" size="sm" variant="outline" onClick={() => selectDecision({ kind: "withdrawAssignment", version: task.version! })}>
                        {t("mentorGuidance.withdrawAssignment")}
                      </Button>
                    )}
                    {team && canWrite && (["ACCEPTED", "RESOLVED"].includes(item.status) ||
                      item.status === "ASSIGNED" && item.canReportResult && (!latestResult || latestResult.review)) && latestResult?.review?.outcome !== "CONFIRMED" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        onClick={() => setReportTarget({ feedbackId: item.id, taskId: task.id, taskTitle: task.title })}
                      >
                        <Send className="h-3 w-3" />
                        {latestResult?.review?.outcome === "NEEDS_SUPPLEMENT" ? (vi ? "Gửi kết quả bổ sung" : "Submit an updated result") : t("mentorGuidance.sendResultToMentor")}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {(item.resultReports ?? []).length > 0 && (
              <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/20">
                <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t("mentorGuidance.submittedResults")}</span>
                </div>
                {item.resultReports!.map(entryRes => (
                  <div key={entryRes.id} className="space-y-1 border-t border-emerald-200/60 pt-2 first:border-t-0 first:pt-0 dark:border-emerald-900/60">
                    <p className="text-muted-foreground">
                      <strong className="text-foreground">{entryRes.authorName}</strong> · <WorkspaceDate value={entryRes.createdAt} /> · {t("mentorGuidance.statusTask")}: <strong>{taskStatusLabel(entryRes.report.taskStatus, language)}</strong>
                    </p>
                    <p className="whitespace-pre-wrap text-foreground">{entryRes.report.summary}</p>
                    {entryRes.report.limitations && <p className="whitespace-pre-wrap text-foreground"><strong>{vi ? "Hạn chế" : "Limitations"} · </strong>{entryRes.report.limitations}</p>}
                    {entryRes.report.evidenceTitle && <p className="text-muted-foreground">{t("mentorGuidance.relatedArtifact")} · {entryRes.report.evidenceShareId && targetEntry.shares.some(share => share.id === entryRes.report.evidenceShareId && !share.revokedAt)
                      ? <Link className="text-primary underline underline-offset-2" to={shareLink(entryRes.report.evidenceShareId)}>{entryRes.report.evidenceTitle}</Link> : entryRes.report.evidenceTitle}</p>}
                    {entryRes.review ? <div className="space-y-1 border-t border-border/60 pt-2">
                      <p><strong>{entryRes.review.outcome === "CONFIRMED" ? (vi ? "Đã xác nhận kết quả" : "Result confirmed") : (vi ? "Cần bổ sung" : "Supplement requested")}</strong> · {entryRes.review.authorName} · <WorkspaceDate value={entryRes.review.createdAt} /></p>
                      {entryRes.review.note && <p className="whitespace-pre-wrap">{entryRes.review.note}</p>}
                    </div> : latestResult?.id === entryRes.id && <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span>{vi ? "Chờ giảng viên phản hồi" : "Awaiting mentor feedback"}</span>
                      {!team && canWrite && Boolean(item.relatedTasks?.some(task => task.id === entryRes.report.taskId)) && <>
                        <Button type="button" size="sm" variant="outline" onClick={() => selectDecision({ kind: "review", result: entryRes, outcome: "NEEDS_SUPPLEMENT" })}>{vi ? "Yêu cầu bổ sung" : "Request supplement"}</Button>
                        <Button type="button" size="sm" onClick={() => selectDecision({ kind: "review", result: entryRes, outcome: "CONFIRMED" })}>{vi ? "Xác nhận kết quả" : "Confirm result"}</Button>
                      </>}
                    </div>}
                  </div>
                ))}
              </div>
            )}

            {(!canWrite || sourceReadOnly || sourceUnavailable) && (
              <p className="text-xs text-muted-foreground">{t("mentorGuidance.readOnly")}</p>
            )}
          </div>
        </div>

        <DialogFooter className={`flex-row items-center gap-2 border-t border-border/75 bg-muted/15 px-5 py-3 sm:space-x-0 sm:px-6 ${hasPendingFooterAction ? "justify-between" : "justify-end"}`}>
          {hasPendingFooterAction && (
            <div>
              <Button type="button" size="sm" onClick={() => setAcceptTarget(item)}>
                {t("mentorGuidance.acceptTeamWork")}
              </Button>
            </div>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={() => void closeThread()}>
            {t("Close")}
          </Button>
        </DialogFooter>
      </>
    );
  };

  const renderLeftContext = (item: MentorFeedback) => {
    const latestResult = item.resultReports?.[0];
    const shared = item.assignmentShare ?? (item.shareId ? targetEntry.shares.find(share => share.id === item.shareId && !share.revokedAt) : undefined);
    return (
    <div className="research-guidance-read-col">
      <div className="research-guidance-topic-heading">
        <h3>{item.guidance?.title ?? t("mentorGuidance.thread")}</h3>
        <span data-resolved={["RESOLVED", "REJECTED"].includes(item.status)}>{status(item)}</span>
      </div>
      <p className="research-guidance-meta">
        {item.authorName} · <WorkspaceDate value={item.createdAt} />
        {item.guidance?.checkIn?.period && (
          <> · <span className="inline-flex items-center gap-1"><Calendar className="inline h-3 w-3" /> {formatShortPeriodRange(item.guidance.checkIn.period.from, item.guidance.checkIn.period.to, language) || `${fmtDate(item.guidance.checkIn.period.from)} – ${fmtDate(item.guidance.checkIn.period.to)}`}</span></>
        )}
      </p>

      {item.guidance?.taskProposal?.sourceFeedbackId && (
        <p className="research-guidance-context">
          {vi ? "Trao đổi hoặc báo cáo nguồn" : "Source discussion or report"} ·{" "}
          <button type="button" className="text-primary underline underline-offset-2 font-medium" onClick={() => open(item.guidance!.taskProposal!.sourceFeedbackId!)}>
            {item.guidance.taskProposal.sourceReportTitle ?? t("mentorGuidance.progressReportLabel")}
          </button>
        </p>
      )}

      {(item.shareId || item.assignmentShare) && (
        <p className="research-guidance-context">
          {t("mentorGuidance.relatedArtifact")} · {shared ? <Link to={shareLink(shared.id)}>{shared.title}</Link> : t("mentorGuidance.unavailableArtifact")}
        </p>
      )}

      {/* Check-in content (ordered: Outcomes -> Challenges & feedback needed -> Next steps) or Task Proposal spec or regular body */}
      {item.guidance?.checkIn ? (() => {
        const ci = item.guidance.checkIn;
        const completedText = ci.completed?.trim() || "";
        const diffText = ci.difficulties?.trim() || "";
        const qText = ci.questions?.trim() || "";
        const combinedChallenges = diffText && qText && diffText !== qText
          ? `${diffText}\n\n${vi ? "Câu hỏi cho cố vấn:" : "Questions for mentor:"}\n${qText}`
          : (diffText || qText);
        const nextText = ci.nextSteps?.trim() || "";
        return (
          <dl className="research-check-in-fields research-check-in-stacked">
            {completedText && (
              <div>
                <dt>{vi ? "Kết quả đạt được" : "Outcomes achieved"}</dt>
                <dd>{completedText}</dd>
              </div>
            )}
            {combinedChallenges && (
              <div>
                <dt>{vi ? "Khó khăn & nội dung cần góp ý" : "Challenges & feedback needed"}</dt>
                <dd>{combinedChallenges}</dd>
              </div>
            )}
            {nextText && (
              <div>
                <dt>{vi ? "Kế hoạch tiếp theo" : "Next steps"}</dt>
                <dd>{nextText}</dd>
              </div>
            )}
            {ci.agreedFrequency && (
              <div>
                <dt>{t("mentorGuidance.frequency")}</dt>
                <dd>{ci.agreedFrequency}</dd>
              </div>
            )}
          </dl>
        );
      })() : item.guidance?.taskProposal ? (
        <div className="my-3.5 rounded-xl border border-border/80 bg-muted/20 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <GraduationCap className="h-4 w-4" />
              {t(["ASSIGNED", "WITHDRAWN"].includes(item.status) ? "mentorGuidance.directAssignment" : "mentorGuidance.taskProposalLabel")}
            </span>
            {item.guidance.taskProposal.suggestedDueAt && (
              <span className="text-xs text-muted-foreground">
                {t("mentorGuidance.proposalDueOptional")}: <strong className="text-foreground">{item.guidance.taskProposal.suggestedDueAt.slice(0, 10)}</strong>
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-foreground">{item.guidance.taskProposal.title}</p>
          <p className="research-guidance-body !my-0">{item.guidance.taskProposal.expectedOutcome}</p>
        </div>
      ) : (
        <p className="research-guidance-body">{item.body}</p>
      )}

      {/* Shared evidence references attached to a progress report */}
      {item.guidance?.checkIn?.evidenceRefs && item.guidance.checkIn.evidenceRefs.length > 0 && (
        <div className="my-3 rounded-lg border border-border/70 bg-muted/15 px-3.5 py-2.5 text-xs space-y-1">
          <span className="font-semibold text-muted-foreground inline-flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            {t("mentorGuidance.evidenceAttach")}
          </span>
          <ul className="list-disc pl-5 space-y-0.5 text-foreground">
            {item.guidance.checkIn.evidenceRefs.map(ref => (
              <li key={`${ref.kind}:${ref.id}`}>{ref.shareId && targetEntry.shares.some(share => share.id === ref.shareId && !share.revokedAt) ? <Link to={shareLink(ref.shareId)}>{ref.label}</Link> : ref.label}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Compact immutable project metrics snapshot (optional, placed after research content & evidence) */}
      {item.guidance?.checkIn?.metrics && (
        <div className="my-3.5">
          <ProgressMetricsSummary
            inPeriod={item.guidance.checkIn.metrics.inPeriod}
            cumulative={item.guidance.checkIn.metrics.cumulative}
            t={t}
            language={language}
            variant="snapshot"
            computedAt={item.guidance.checkIn.metrics.computedAt}
            provenanceNote={
              item.guidance.checkIn.provenance
                ? `(${item.guidance.checkIn.provenance.senderName} → ${item.guidance.checkIn.provenance.recipientMentorName})`
                : undefined
            }
          />
        </div>
      )}

      {item.guidance?.recommendedPaperId && (
        <div className="research-guidance-context">
          {item.recommendedPaper ? (
            <>
              <Link className="research-guidance-task" to={`/papers/${item.recommendedPaper.id}`}>
                {t("mentorGuidance.recommendedPaper")}: {item.recommendedPaper.title}
              </Link>
              {team && (item.recommendedPaper.inProject ? (
                <Link to={`/projects/${projectId}?tab=papers&source=${item.recommendedPaper.id}`}>{t("mentorGuidance.inLiterature")}</Link>
              ) : canWrite && (
                <Button type="button" size="sm" variant="outline" disabled={addPaper.isPending} onClick={async () => { try { await addPaper.mutateAsync({ paperId: item.recommendedPaper!.id, proposalReason: `${t("mentorGuidance.recommendedPaper")}: ${item.guidance!.title}` }); await cache.invalidateQueries({ queryKey: ["mentor-access"] }); } catch { /* Retain the recommendation and show the API error. */ } }}>
                  {t("mentorGuidance.addLiterature")}
                </Button>
              ))}
            </>
          ) : t("mentorGuidance.paperUnavailable")}
        </div>
      )}

      {item.response && (
        <div className="my-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2.5 text-sm">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            {item.guidance?.type === "CHECK_IN"
              ? (vi ? "Xác nhận & nhận xét hoàn tất" : "Review acknowledgement")
              : t("mentorGuidance.teamResponse")}
          </p>
          <p className="mt-1 whitespace-pre-wrap text-foreground">{item.response}</p>
        </div>
      )}

      {/* Authorized linked tasks (strictly separated statuses: Proposal vs Task vs Mentor feedback) */}
      {(item.relatedTasks ?? []).length > 0 && (
        <div className="my-3 space-y-2">
          {item.relatedTasks!.map(task => (
            <div key={task.id} className="rounded-lg border border-border/80 bg-background px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                {team ? (
                  <Link className="research-guidance-task !my-0 font-semibold" to={`/projects/${projectId}?tab=tasks&task=${task.id}`}>
                    {t("mentorGuidance.resultingTask")}: {task.title}
                  </Link>
                ) : (
                  <p className="font-semibold text-foreground">{t("mentorGuidance.resultingTask")}: {task.title}</p>
                )}
                <p className="text-muted-foreground">
                  {t("mentorGuidance.statusTask")}: <strong className="text-foreground">{taskStatusLabel(task.status, language)}</strong>
                  {task.assigneeName ? ` · ${task.assigneeName}` : ""}
                  {task.dueAt ? ` · ${task.dueAt.slice(0, 10)}` : ""}
                </p>
              </div>
              {canAssign && item.status === "ASSIGNED" && task.status === "TODO" && task.version === 1 && !latestResult &&
                <Button type="button" size="sm" variant="outline" onClick={() => selectDecision({ kind: "withdrawAssignment", version: task.version! })}>
                  {t("mentorGuidance.withdrawAssignment")}
                </Button>}
              {team && canWrite && (["ACCEPTED", "RESOLVED"].includes(item.status) ||
                item.status === "ASSIGNED" && item.canReportResult && (!latestResult || latestResult.review)) && latestResult?.review?.outcome !== "CONFIRMED" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1"
                  onClick={() => setReportTarget({ feedbackId: item.id, taskId: task.id, taskTitle: task.title })}
                >
                  <Send className="h-3 w-3" />
                  {latestResult?.review?.outcome === "NEEDS_SUPPLEMENT" ? (vi ? "Gửi kết quả bổ sung" : "Submit an updated result") : t("mentorGuidance.sendResultToMentor")}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Submitted task result reports */}
      {(item.resultReports ?? []).length > 0 && (
        <div className="my-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{t("mentorGuidance.submittedResults")}</span>
          </div>
          {item.resultReports!.map(entryRes => (
            <div key={entryRes.id} className="border-t border-emerald-200/60 dark:border-emerald-900/60 pt-2 first:border-t-0 first:pt-0 space-y-1">
              <p className="text-muted-foreground">
                <strong className="text-foreground">{entryRes.authorName}</strong> · <WorkspaceDate value={entryRes.createdAt} /> · {t("mentorGuidance.statusTask")}: <strong>{taskStatusLabel(entryRes.report.taskStatus, language)}</strong>
              </p>
              <p className="text-foreground whitespace-pre-wrap">{entryRes.report.summary}</p>
              {entryRes.report.limitations && <p className="text-foreground whitespace-pre-wrap"><strong>{vi ? "Hạn chế" : "Limitations"} · </strong>{entryRes.report.limitations}</p>}
              {entryRes.report.evidenceTitle && <p className="text-muted-foreground">{t("mentorGuidance.relatedArtifact")} · {entryRes.report.evidenceShareId && targetEntry.shares.some(share => share.id === entryRes.report.evidenceShareId && !share.revokedAt)
                ? <Link to={shareLink(entryRes.report.evidenceShareId)}>{entryRes.report.evidenceTitle}</Link> : entryRes.report.evidenceTitle}</p>}
              {entryRes.review ? <div className="space-y-1 border-t border-border/60 pt-2">
                <p><strong>{entryRes.review.outcome === "CONFIRMED" ? (vi ? "Đã xác nhận kết quả" : "Result confirmed") : (vi ? "Cần bổ sung" : "Supplement requested")}</strong> · {entryRes.review.authorName} · <WorkspaceDate value={entryRes.review.createdAt} /></p>
                {entryRes.review.note && <p className="whitespace-pre-wrap">{entryRes.review.note}</p>}
              </div> : latestResult?.id === entryRes.id && <div className="flex flex-wrap items-center gap-2">
                <span>{vi ? "Chờ giảng viên phản hồi" : "Awaiting mentor feedback"}</span>
                {!team && canWrite && Boolean(item.relatedTasks?.some(task => task.id === entryRes.report.taskId)) && <>
                  <Button type="button" size="sm" variant="outline" onClick={() => selectDecision({ kind: "review", result: entryRes, outcome: "NEEDS_SUPPLEMENT" })}>{vi ? "Yêu cầu bổ sung" : "Request supplement"}</Button>
                  <Button type="button" size="sm" onClick={() => selectDecision({ kind: "review", result: entryRes, outcome: "CONFIRMED" })}>{vi ? "Xác nhận kết quả" : "Confirm result"}</Button>
                </>}
              </div>}
            </div>
          ))}
        </div>
      )}

      {item.guidance?.taskProposal && canWrite && item.status === "PENDING" && canAccept && <div className="research-guidance-actions">
        <Button type="button" size="sm" onClick={() => setAcceptTarget(item)}>{t("mentorGuidance.acceptTeamWork")}</Button>
      </div>}

      {/* Linked task proposals created by the mentor from this progress report */}
      {(item.linkedProposals ?? []).length > 0 && (
        <div className="mt-5 pt-4 border-t border-border/80 space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
            <ClipboardList className="h-3.5 w-3.5" />
            {t("mentorGuidance.linkedProposalsHeading")} ({item.linkedProposals!.length})
          </h4>
          <ul className="space-y-2">
            {item.linkedProposals!.map(prop => (
              <li key={prop.id} className="rounded-xl border border-border/80 bg-background p-3 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button type="button" className="font-semibold text-sm text-foreground hover:text-primary text-left" onClick={() => open(prop.id, "proposals")}>
                    {prop.guidance?.taskProposal?.title ?? prop.guidance?.title ?? prop.body.slice(0, 80)}
                  </button>
                  <span data-resolved={["RESOLVED", "REJECTED"].includes(prop.status)} className="font-medium">
                    {status(prop)}
                  </span>
                </div>
                {prop.guidance?.taskProposal?.expectedOutcome && (
                  <p className="text-muted-foreground line-clamp-2 whitespace-pre-wrap">{prop.guidance.taskProposal.expectedOutcome}</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                    {prop.guidance?.taskProposal?.suggestedDueAt && (
                      <span>{t("mentorGuidance.proposalDueOptional")}: {prop.guidance.taskProposal.suggestedDueAt.slice(0, 10)}</span>
                    )}
                    {prop.relatedTasks?.[0] && (
                      <span>
                        {t("mentorGuidance.statusTask")}: <strong className="text-foreground">{taskStatusLabel(prop.relatedTasks[0].status, language)}</strong>
                      </span>
                    )}
                    {(prop.resultReports?.length ?? 0) > 0 && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {t("mentorGuidance.submittedResults")} ({prop.resultReports!.length})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canAccept && prop.status === "PENDING" && (
                      <Button type="button" size="sm" variant="default" className="h-7 text-xs" onClick={() => setAcceptTarget(prop)}>
                        {t("mentorGuidance.acceptTeamWork")}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => open(prop.id, "proposals")}>
                      {language === "vi" ? "Chi tiết" : "Open"}
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    );
  };

  const renderRightActions = () => {
    const isProgressReport = root?.guidance?.type === "CHECK_IN";
    const mentorChatHref = `/projects/${encodeURIComponent(projectId)}?tab=chat&channel=mentors&mentorAccess=${encodeURIComponent(targetEntry.policy.id)}`;
    return (
      <div className="research-guidance-action-col">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {isProgressReport
              ? (team
                  ? (vi ? "Phản hồi của giảng viên" : "Mentor feedback")
                  : (vi ? "Nhận xét & Xác nhận kỳ báo cáo" : "Report Review & Notes"))
              : (vi ? "Trao đổi liên quan" : "Related Replies")}
          </h4>
          {replies.length > 0 && (
            <span className="text-[11px] text-muted-foreground">{replies.length}</span>
          )}
        </div>
        {isProgressReport && team && replies.length === 0 && (
          <div className="rounded-lg border border-border/75 bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-2.5">
            <p className="leading-relaxed">
              {root?.status === "RESOLVED"
                ? (vi ? "Giảng viên đã xác nhận báo cáo kỳ này." : "Your mentor has acknowledged this progress report.")
                : (vi ? "Đang chờ giảng viên xem và nhận xét báo cáo kỳ này." : "Waiting for your mentor to review this progress report.")}
            </p>
            <Button asChild type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
              <Link to={mentorChatHref}>
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{vi ? "Nhắn tin cho giảng viên" : "Message mentor"}</span>
              </Link>
            </Button>
          </div>
        )}
        {replies.length > 0 && (
          <ol className="research-guidance-replies">
            {replies.map(item => (
              <li key={item.id}>
                <p className="research-guidance-meta">
                  <strong>{item.authorName}</strong> · <WorkspaceDate value={item.createdAt} />
                  {item.resultReport && (
                    <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                      {t("mentorGuidance.submittedResults")}
                    </span>
                  )}
                </p>
                <p className="research-guidance-body">{item.body}</p>
              </li>
            ))}
          </ol>
        )}
        {isProgressReport && team && replies.length > 0 && (
          <div className="pt-3">
            <Link to={mentorChatHref} className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{vi ? "Trao đổi thêm trong Tin nhắn →" : "Continue in Mentor Messages →"}</span>
            </Link>
          </div>
        )}
        {thread.data && (thread.data.hasNext || replyPage > 1) && (
          <div className="research-guidance-actions">
            <Button type="button" size="sm" variant="outline" disabled={replyPage === 1} onClick={() => setReplyPage(value => value - 1)}>{t("mentorGuidance.previous")}</Button>
            <Button type="button" size="sm" variant="outline" disabled={!thread.data.hasNext} onClick={() => setReplyPage(value => value + 1)}>{t("mentorGuidance.next")}</Button>
          </div>
        )}
        {renderReplyComposer()}

        {canProposeFromThread && root && <Button type="button" size="sm" variant="outline" onClick={() => { command.reset(); setCompose({ source: root }); }}>
          {t("mentorGuidance.assignTask")}
        </Button>}
      </div>
    );
  };

  return (
    <section className="research-guidance" aria-label={sectionTitle} data-no-i18n>
      <header className="research-guidance-heading">
        <div><h2>{sectionTitle}</h2><p>{sectionDescription}</p></div>
        {canWriteList && !topicsDenied && !showInlineThread && (activeSection === "progress" && team
          ? <Button type="button" size="sm" onClick={() => setProgressDialogOpen(true)}>{vi ? "Gửi cập nhật" : "Send update"}</Button>
          : activeSection === "proposals" && !team
            ? <Button type="button" size="sm" onClick={() => { command.reset(); setCompose({}); }}>{t("mentorGuidance.assignTask")}</Button> : null)}
      </header>
      {command.isError && !compose && !decision && <WorkspaceError error={command.error} />}
      {addPaper.isError && <WorkspaceError error={addPaper.error} />}

      {compose && canWrite && !denied && <MentorGuidanceComposeDialog
        key={`proposals:${compose.source?.id ?? ""}`}
        draftKey={`lumigap:mentor-guidance:${actorId}:${projectId}:${targetEntry.policy.id}:proposals:${compose.source?.id ?? ""}`}
        source={compose.source ? { id: compose.source.id, title: compose.source.guidance?.title ?? sectionTitle } : undefined}
        shares={shares}
        initialShare={shares.find(share => share.kind === params.get("guidanceKind") && share.resourceId === params.get("guidanceResource"))?.id}
        assignableMembers={canAssign ? assignableMembers ?? [] : undefined}
        onAssign={async input => {
          const assigned = await run("assign", { ...input });
          if (assigned) {
            setPage(1);
            if (assigned && typeof assigned === "object" && "feedbackId" in assigned && typeof assigned.feedbackId === "string") open(assigned.feedbackId, "proposals");
          }
          return Boolean(assigned);
        }}
        pending={command.isPending}
        error={command.error}
        onClose={() => { setCompose(null); command.reset(); if (params.has("guidanceCompose")) setParams(current => { const next = new URLSearchParams(current); next.delete("guidanceCompose"); return next; }, { replace: true }); }}
        onSend={async input => { const saved = await run("create", input); if (saved) setPage(1); return Boolean(saved); }}
      />}

      {decision && root && canWrite && !denied && <Dialog open onOpenChange={openState => { if (!openState && !command.isPending) setDecision(null); }}>
        <DialogContent className="max-w-md" data-no-i18n>
          <DialogHeader>
            <DialogTitle>{decision.kind === "withdrawAssignment" ? t("mentorGuidance.withdrawAssignment") : decision.outcome === "CONFIRMED" ? (vi ? "Xác nhận kết quả" : "Confirm result") : (vi ? "Yêu cầu bổ sung" : "Request supplement")}</DialogTitle>
            <DialogDescription>{root.guidance?.title ?? sectionTitle}</DialogDescription>
          </DialogHeader>
          <form className="research-guidance-compose !m-0 !border-0 !p-0" onSubmit={async event => {
            event.preventDefault();
            const note = decisionNote.trim();
            if ((decision.kind === "withdrawAssignment" || decision.outcome === "NEEDS_SUPPLEMENT") && note.length < 3) return;
            const saved = decision.kind === "review"
              ? await run("review", { resultId: decision.result.id, outcome: decision.outcome, note })
              : await run("withdrawAssignment", { expectedVersion: decision.version, reason: note });
            if (saved) setDecision(null);
          }}>
            <fieldset disabled={command.isPending}>
              <label>{decision.kind === "withdrawAssignment" ? t("mentorGuidance.withdrawReason") : decision.outcome === "NEEDS_SUPPLEMENT" ? (vi ? "Nội dung cần bổ sung" : "What should the team add?") : (vi ? "Ghi chú (tùy chọn)" : "Note (optional)")}
                <textarea rows={3} maxLength={2000} value={decisionNote} onChange={event => setDecisionNote(event.target.value)} />
              </label>
              {command.isError && <WorkspaceError error={command.error} />}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setDecision(null)}>{t("Cancel")}</Button>
                <Button type="submit" disabled={(decision.kind === "withdrawAssignment" || decision.outcome === "NEEDS_SUPPLEMENT") && decisionNote.trim().length < 3}>{vi ? "Xác nhận" : "Confirm"}</Button>
              </DialogFooter>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>}

      {!showInlineThread && topicsError && <WorkspaceError error={topicsError} retry={() => void refetchTopics()} />}

      {showInlineThread ? (
        <section className="research-guidance-thread" aria-label={t("mentorGuidance.thread")}>
          <Button type="button" variant="link" className="h-auto gap-1.5 p-0 text-xs font-medium" onClick={() => void closeThread()}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("mentorGuidance.back")}</span>
          </Button>
          {thread.error && <WorkspaceError error={thread.error} retry={() => void thread.refetch()} />}
          {!threadDenied && root && (
            isSplitLayout ? (
              <>
                <div className="research-guidance-mobile-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={mobilePanel === "read"} onClick={() => setMobilePanel("read")}>
                    {t("mentorGuidance.panelRead")}
                  </button>
                  <button type="button" role="tab" aria-selected={mobilePanel === "respond"} onClick={() => setMobilePanel("respond")}>
                    {t("mentorGuidance.panelRespond")}
                  </button>
                </div>
                <div className="research-guidance-split" data-mobile-panel={mobilePanel}>
                  {renderLeftContext(root)}
                  {renderRightActions()}
                </div>
              </>
            ) : (
              <>
                {renderLeftContext(root)}
                {renderRightActions()}
              </>
            )
          )}
          {thread.isLoading && <p role="status">{t("mentorGuidance.loading")}</p>}{!threadDenied && !thread.isLoading && !root && <p role="status">{vi ? "Không tìm thấy nội dung." : "This item could not be found."}</p>}
        </section>
      ) : (
        <>
          {section === "proposals" && <div className="research-guidance-filters">
            <label className="research-guidance-filter">
              <span>{t("mentorGuidance.workStatus")}</span>
              <select value={taskState} onChange={event => { setTaskState(event.target.value as GuidanceTaskState | ""); setPage(1); }}>
                <option value="">{t("mentorGuidance.allAssignments")}</option>
                {guidanceTaskStates.map(state => <option key={state} value={state}>{t(`mentorGuidance.workState.${state}`)}</option>)}
              </select>
            </label>
            {Boolean(teamMembers?.length) && <label className="research-guidance-filter">
              <span>{t("mentorGuidance.assignee")}</span>
              <select value={assigneeFilter} onChange={event => { setAssigneeFilter(event.target.value); setPage(1); }}>
                <option value="">{t("mentorGuidance.allAssignees")}</option>
                {teamMembers?.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
              </select>
            </label>}
          </div>}
          {topicsLoading && <p role="status" className="text-xs text-muted-foreground py-3">{t("mentorGuidance.loading")}</p>}
          {!topicsDenied && topicsHasData && !topicsLoading && mergedTopicEntries.length === 0 && (
            <div className="research-guidance-empty-box">
              <span className="research-guidance-empty-icon" aria-hidden="true">
                {activeSection === "proposals" ? <ClipboardList className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
              </span>
              <p className="research-guidance-empty">
                {activeSection === "proposals"
                  ? t(taskState || assigneeFilter ? "mentorGuidance.noMatchingAssignments" : "mentorGuidance.noGuidedWork")
                  : (vi ? "Chưa có báo cáo tiến độ nào." : "No progress reports yet.")}
              </p>
            </div>
          )}
          {!topicsDenied && Boolean(mergedTopicEntries.length) && (() => {
            const actionCount = mergedTopicEntries.filter(({ item }) => getGuidanceItemAttention(item, team, activeSection) === "action").length;
            const updateCount = mergedTopicEntries.filter(({ item }) => getGuidanceItemAttention(item, team, activeSection) === "update").length;
            const attentionTotal = actionCount + updateCount;
            const bannerMessage = attentionTotal === 0
              ? null
              : activeSection === "progress"
                ? (!team
                    ? (actionCount > 0
                        ? (vi ? `Có ${actionCount} báo cáo tiến độ cần bạn xem và phản hồi.` : `${actionCount} progress report(s) awaiting your feedback.`)
                        : (vi ? `Có ${updateCount} cập nhật tiến độ mới từ nhóm.` : `${updateCount} new progress update(s) from the team.`))
                    : (vi ? `Giảng viên đã có phản hồi mới cho ${attentionTotal} báo cáo tiến độ.` : `Your mentor left new feedback on ${attentionTotal} progress report(s).`))
                : (!team
                    ? (vi ? `Có ${actionCount} kết quả công việc mới cần bạn xem và xác nhận.` : `${actionCount} submitted work result(s) awaiting your review.`)
                    : (actionCount > 0
                        ? (vi ? `Có ${actionCount} công việc từ giảng viên cần nhóm tiếp nhận hoặc bổ sung.` : `${actionCount} mentor work item(s) need team action.`)
                        : (vi ? `Có ${updateCount} công việc được giảng viên giao đang thực hiện.` : `${updateCount} mentor-assigned task(s) in progress.`)));

            return (
              <>
                {bannerMessage && (
                  <div
                    className="research-guidance-attention-banner"
                    data-tone={actionCount > 0 ? "action" : "update"}
                    role="status"
                  >
                    <span className="research-guidance-attention-icon" aria-hidden="true">
                      <Bell className="h-3.5 w-3.5" />
                    </span>
                    <span>{bannerMessage}</span>
                  </div>
                )}
                <ol className="research-guidance-topics">
                  {mergedTopicEntries.map(({ item, entry: itemEntry }) => {
                    const periodLabel = item.guidance?.checkIn?.period
                      ? (formatShortPeriodRange(item.guidance.checkIn.period.from, item.guidance.checkIn.period.to, language)
                        || `${fmtDate(item.guidance.checkIn.period.from)}–${fmtDate(item.guidance.checkIn.period.to)}`)
                      : "";
                    const titleText = item.guidance?.title ?? item.body.slice(0, 100);
                    const showPeriodInMeta = Boolean(periodLabel && !titleText.includes(periodLabel));
                    const snippet = activeSection === "progress" ? progressSummarySnippet(item) : "";
                    const attention = getGuidanceItemAttention(item, team, activeSection);
                    return (
                      <li key={item.id} data-attention={attention ?? undefined}>
                        <button type="button" onClick={() => open(item.id, section, itemEntry.policy.id)}>
                          <span className="min-w-0 flex-1">
                            <strong className="research-guidance-topic-title">
                              {attention && <span className="research-guidance-dot" data-tone={attention} aria-hidden="true" />}
                              <span>{titleText}</span>
                            </strong>
                            <small>
                              {activeSection === "progress" ? (
                                <>
                                  {showPeriodInMeta ? `${periodLabel} · ` : ""}
                                  {item.authorName}
                                  {isMultiMentor ? ` → ${itemEntry.mentorName}` : ""}
                                  {" · "}<WorkspaceDate value={item.createdAt} />
                                </>
                              ) : (
                                <>
                                  {item.guidance?.taskProposal
                                    ? t(["ASSIGNED", "WITHDRAWN"].includes(item.status) ? "mentorGuidance.directAssignment" : "mentorGuidance.taskProposalLabel")
                                    : t(`mentorGuidance.${item.guidance?.type === "CHECK_IN" ? "checkIn" : item.guidance?.type === "SUGGESTION" ? "suggestion" : "question"}`)}
                                  {" · "}{item.authorName}{" · "}<WorkspaceDate value={item.createdAt} />
                                  {showPeriodInMeta ? ` · ${periodLabel}` : ""}
                                </>
                              )}
                            </small>
                            {activeSection === "progress" && snippet && (
                              <small className="line-clamp-2 text-foreground/80">{snippet}</small>
                            )}
                            {activeSection === "proposals" && <small>
                                {item.relatedTasks?.[0]?.assigneeName ?? t(item.status === "ASSIGNED" ? "mentorGuidance.detail.unassigned" : "mentorGuidance.assignTeam")}
                                {" · "}{item.relatedTasks?.[0] ? taskStatusLabel(item.relatedTasks[0].status, language) : status(item)}
                                {(item.relatedTasks?.[0]?.dueAt ?? item.guidance?.taskProposal?.suggestedDueAt) && <>{" · "}{fmtDate(item.relatedTasks?.[0]?.dueAt ?? item.guidance?.taskProposal?.suggestedDueAt)}</>}
                                {item.resultReports?.[0] && <>{" · "}{item.resultReports[0].review?.outcome === "CONFIRMED" ? t("mentorGuidance.resultConfirmed") : item.resultReports[0].review?.outcome === "NEEDS_SUPPLEMENT" ? t("mentorGuidance.supplementRequested") : t("mentorGuidance.resultPending")}</>}
                            </small>}
                            {!item.guidance?.taskProposal && item.replyCount !== undefined && item.replyCount > 0 && <small>{item.replyCount} {vi ? "phản hồi" : "replies"}</small>}
                          </span>
                          <span data-resolved={["RESOLVED", "REJECTED"].includes(item.status)} data-attention={attention ?? undefined}>
                            {status(item)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </>
            );
          })()}
          {!isMultiMentor && primaryTopics?.data && topicsTotal > 0 && (primaryTopics.data.hasNext || page > 1) && (
            <div className="research-guidance-actions">
              <Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>{t("mentorGuidance.previous")}</Button>
              <Button type="button" size="sm" variant="outline" disabled={!primaryTopics.data.hasNext} onClick={() => setPage(value => value + 1)}>{t("mentorGuidance.next")}</Button>
            </div>
          )}
        </>
      )}

      {(!canWriteList || topicsDenied || showInlineThread && (threadDenied || sourceReadOnly || sourceUnavailable)) && <p className="research-guidance-empty">{t("mentorGuidance.readOnly")}</p>}

      {openProposalInDialog && (
        <Dialog
          open={openProposalInDialog && !hasProposalSubDialog}
          onOpenChange={openState => {
            if (!openState && !hasProposalSubDialog) void closeThread();
          }}
        >
          <DialogContent
            className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
            closeLabel={t("Close")}
            data-no-i18n
          >
            {renderProposalDialog()}
          </DialogContent>
        </Dialog>
      )}

      {team && (
        <ResearchProgressUpdateDialog
          projectId={projectId}
          open={progressDialogOpen}
          onOpenChange={setProgressDialogOpen}
          defaultAccessId={isMultiMentor ? undefined : targetEntry.policy.id}
          onSent={sent => {
            const matched = isMultiMentor ? sent[0] : sent.find(s => s.accessId === targetEntry.policy.id);
            if (matched) open(matched.feedbackId, "progress", matched.accessId);
          }}
        />
      )}

      {acceptTarget && canAccept && !denied && (
        <AcceptMentorProposalDialog
          projectId={projectId}
          accessId={targetEntry.policy.id}
          proposal={acceptTarget}
          open={Boolean(acceptTarget)}
          onOpenChange={openState => { if (!openState) setAcceptTarget(null); }}
        />
      )}

      {reportTarget && (
        <ReportTaskResultDialog
          projectId={projectId}
          accessId={targetEntry.policy.id}
          feedbackId={reportTarget.feedbackId}
          taskId={reportTarget.taskId}
          taskTitle={reportTarget.taskTitle}
          mentorName={targetEntry.mentorName}
          open={Boolean(reportTarget)}
          onOpenChange={openState => { if (!openState) setReportTarget(null); }}
        />
      )}
    </section>
  );
}
