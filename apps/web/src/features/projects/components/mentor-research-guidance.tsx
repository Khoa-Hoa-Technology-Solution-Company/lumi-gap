import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MentorAccessPage, MentorAccessWorkspace, MentorFeedback, MentorGuidanceIntent, MentorCheckIn, MentorResourceKind, MentorPermission } from "@trend/shared-types";
import { Calendar, CheckCircle2, ClipboardList, FileText, GraduationCap, Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useUnsavedWorkspace, WorkspaceError, WorkspaceDate } from "./workspace-common";
import { ProgressMetricsTable, ResearchProgressUpdateDialog } from "./research-progress-update-dialog";
import { AcceptMentorProposalDialog } from "./accept-mentor-proposal-dialog";
import { ReportTaskResultDialog } from "./report-task-result-dialog";
import "../mentor-research-guidance.css";
import { useAddPaperToProject } from "../hooks/use-projects";

type Entry = MentorAccessWorkspace["policies"][number];
const emptyCheckIn: MentorCheckIn = { completed: "", difficulties: "", questions: "", nextSteps: "", agreedFrequency: "" };
const viewPermission: Record<MentorResourceKind, MentorPermission> = { OVERVIEW: "OVERVIEW_VIEW", PAPER: "PAPERS_VIEW", GAP: "GAPS_VIEW", TASK: "TASKS_VIEW", MILESTONE: "TASKS_VIEW", MANUSCRIPT: "MANUSCRIPTS_VIEW", SUBMISSION: "SUBMISSIONS_VIEW", CONTRIBUTION: "CONTRIBUTIONS_VIEW" };

const taskStatusLabel = (status: string, language: string) => {
  if (language === "vi") {
    return ({ TODO: "Cần làm", IN_PROGRESS: "Đang làm", BLOCKED: "Đang vướng", DONE: "Hoàn thành" } as Record<string, string>)[status] ?? status;
  }
  return ({ TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" } as Record<string, string>)[status] ?? status;
};

export function MentorResearchGuidance({ projectId, entry, actorId, readOnly = false }: { projectId: string; entry: Entry; actorId: string; readOnly?: boolean }) {
  const { t, language } = useI18n(), cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1), [replyPage, setReplyPage] = useState(1), [composing, setComposing] = useState(params.get("guidanceCompose") === "1");
  const [progressDialogOpen, setProgressDialogOpen] = useState(false);
  const [acceptTarget, setAcceptTarget] = useState<MentorFeedback | null>(null);
  const [reportTarget, setReportTarget] = useState<{ feedbackId: string; taskId: string; taskTitle: string } | null>(null);
  const [mobilePanel, setMobilePanel] = useState<"read" | "respond">("read");
  const team = actorId !== entry.mentorId;
  const [type, setType] = useState<MentorGuidanceIntent["type"]>(team ? "QUESTION" : "SUGGESTION");
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [shareId, setShareId] = useState(() => entry.shares.find(share => !share.revokedAt && share.kind === params.get("guidanceKind") && share.resourceId === params.get("guidanceResource"))?.id ?? "");
  const [paperLink, setPaperLink] = useState("");
  // Optional mentor standalone task proposal due date
  const [standaloneDueDate, setStandaloneDueDate] = useState("");
  const [asTaskProposal, setAsTaskProposal] = useState(!team);
  // Inline 3-field mentor task proposal form inside a progress report
  const [inlineProposalTitle, setInlineProposalTitle] = useState("");
  const [inlineProposalOutcome, setInlineProposalOutcome] = useState("");
  const [inlineProposalDue, setInlineProposalDue] = useState("");
  const addPaper = useAddPaperToProject(projectId);
  const [checkIn, setCheckIn] = useState<MentorCheckIn>({ ...emptyCheckIn }), [responseRequested, setResponseRequested] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const receipt = useRef({ signature: "", key: crypto.randomUUID() }), busy = useRef(false);
  const canWrite = !readOnly && entry.policy.effective && entry.policy.permissions.includes("MENTOR_CHAT");
  const focus = params.get("feedback") ?? "";
  const reply = replyDrafts[focus] ?? "";
  const setReply = (value: string) => setReplyDrafts(drafts => ({ ...drafts, [focus]: value }));
  const base = ["mentor-access", actorId, projectId, entry.policy.id, entry.policy.version, "guidance"];
  const topics = useQuery({ queryKey: [...base, "topics", page], queryFn: () => mentorAccessApi.feedback(projectId, entry.policy.id, page, undefined, { guidanceOnly: "true" }), retry: false, refetchInterval: 10000 });
  const thread = useQuery({ queryKey: [...base, "thread", focus, replyPage], queryFn: () => mentorAccessApi.feedback(projectId, entry.policy.id, replyPage, undefined, { threadId: focus }), enabled: Boolean(focus), retry: false, refetchInterval: 10000 });
  const denied = Boolean(topics.error || focus && thread.error);
  const firstPage = cache.getQueryData<MentorAccessPage<MentorFeedback>>([...base, "thread", focus, 1]);
  const root = denied ? undefined : thread.data?.items.find(item => item.id === focus) ?? firstPage?.items.find(item => item.id === focus) ?? topics.data?.items.find(item => item.id === focus);
  const rootShare = root?.shareId ? entry.shares.find(share => share.id === root.shareId) : undefined;
  const sourceUnavailable = Boolean(root?.shareId && (!rootShare || rootShare.revokedAt));
  const sourceReadOnly = rootShare?.kind === "PAPER" && (rootShare.accessMode ? rootShare.accessMode !== "COMMENT" : !entry.policy.permissions.includes("PAPERS_COMMENT"));
  const replies = denied ? [] : [...(thread.data?.items.filter(item => item.id !== focus) ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  useUnsavedWorkspace(Boolean(title || body || paperLink || inlineProposalTitle || inlineProposalOutcome || Object.values(replyDrafts).some(Boolean) || Object.values(checkIn).some(Boolean)));
  const command = useMutation({ mutationFn: async (input: { action: "create" | "reply" | "resolve"; payload: Record<string, unknown> }) => {
    const signature = JSON.stringify(input);
    if (receipt.current.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    return input.action === "resolve" ? mentorAccessApi.handle(projectId, entry.policy.id, focus, input.payload) : mentorAccessApi.comment(projectId, entry.policy.id, { ...input.payload, clientKey: receipt.current.key });
  }, onSuccess: async () => { await Promise.all([cache.invalidateQueries({ queryKey: ["mentor-access"] }), cache.invalidateQueries({ queryKey: ["mentor-workspace"] }), cache.invalidateQueries({ queryKey: ["project-workspace"] })]); } });
  async function run(action: "create" | "reply" | "resolve", payload: Record<string, unknown>) {
    if (busy.current || !canWrite || denied) return false;
    busy.current = true;
    try { await command.mutateAsync({ action, payload }); return true; } catch { return false; } finally { busy.current = false; }
  }
  const open = (id: string) => { const next = new URLSearchParams(params); next.set("feedback", id); next.set("guidance", "1"); setReplyPage(1); setMobilePanel("read"); setParams(next); };
  const closeThread = () => { const next = new URLSearchParams(params); next.delete("feedback"); setParams(next); setReplyPage(1); };
  const fieldKeys = ["completed", "difficulties", "questions", "nextSteps"] as const;
  const checkInBody = [title.trim(), ...fieldKeys.filter(key => checkIn[key].trim()).map(key => `${t(`mentorGuidance.${key}`)}: ${checkIn[key].trim()}`), ...(checkIn.agreedFrequency?.trim() ? [`${t("mentorGuidance.frequency")}: ${checkIn.agreedFrequency.trim()}`] : [])].join("\n\n");
  const status = (item: MentorFeedback) => t(item.status === "REJECTED" ? "mentorGuidance.rejected" : item.status === "RESOLVED" ? "mentorGuidance.resolved" : item.status === "ACCEPTED" ? "mentorGuidance.accepted" : "mentorGuidance.open");
  const isSplitLayout = Boolean(root && (root.guidance?.type === "CHECK_IN" || root.guidance?.taskProposal));
  const fmtDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString(language === "vi" ? "vi-VN" : "en-US") : "—";

  const canReplyThread = canWrite && !sourceReadOnly && !sourceUnavailable && root && !["RESOLVED", "REJECTED"].includes(root.status);
  const canProposeInlineTask = Boolean(!team && canReplyThread && root?.guidance?.type === "CHECK_IN");

  const handleInlineProposalSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!root || inlineProposalTitle.trim().length < 3 || inlineProposalOutcome.trim().length < 3) return;
    const dueIso = inlineProposalDue ? `${inlineProposalDue}T00:00:00.000Z` : null;
    const guidancePayload: MentorGuidanceIntent = {
      type: "SUGGESTION",
      title: inlineProposalTitle.trim(),
      responseRequested: true,
      taskProposal: {
        title: inlineProposalTitle.trim(),
        expectedOutcome: inlineProposalOutcome.trim(),
        suggestedDueAt: dueIso,
        sourceFeedbackId: root.id,
      },
    };
    const ok = await run("create", {
      kind: "MESSAGE",
      body: inlineProposalOutcome.trim(),
      shareId: null,
      guidance: guidancePayload,
    });
    if (ok) {
      setInlineProposalTitle("");
      setInlineProposalOutcome("");
      setInlineProposalDue("");
    }
  };

  const renderReplyComposer = () => {
    if (!canReplyThread || !root) return null;
    return (
      <form className="research-guidance-compose" onSubmit={async event => { event.preventDefault(); if (reply.trim() && await run("reply", { kind: root.guidance || !root.shareId ? "MESSAGE" : "COMMENT", body: reply.trim(), shareId: root.shareId, replyToId: root.id })) setReply(""); }}>
        <label>
          {t("mentorGuidance.reply")}
          <textarea maxLength={2000} rows={3} value={reply} onChange={event => setReply(event.target.value)} disabled={command.isPending} />
        </label>
        <div className="research-guidance-actions">
          <Button type="submit" size="sm" disabled={!reply.trim() || command.isPending}>{t("mentorGuidance.sendReply")}</Button>
          {team && root.guidance?.type === "SUGGESTION" && root.status === "PENDING" && (
            <>
              <Button type="button" size="sm" variant="default" disabled={command.isPending} onClick={() => setAcceptTarget(root)}>
                {t("mentorGuidance.acceptAndAssign")}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "ACCEPTED", response: reply.trim() })) setReply(""); }}>
                {t("mentorGuidance.acceptSuggestion")}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "REJECTED", response: reply.trim() })) setReply(""); }}>
                {t("mentorGuidance.declineSuggestion")}
              </Button>
            </>
          )}
          {team && (
            <Button type="button" size="sm" variant="outline" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "RESOLVED", response: reply.trim() })) setReply(""); }}>
              {t(root.status === "ACCEPTED" ? "mentorGuidance.reportResult" : "mentorGuidance.resolve")}
            </Button>
          )}
        </div>
      </form>
    );
  };

  const renderLeftContext = (item: MentorFeedback) => (
    <div className="research-guidance-read-col">
      <div className="research-guidance-topic-heading">
        <h3>{item.guidance?.title ?? t("mentorGuidance.thread")}</h3>
        <span data-resolved={["RESOLVED", "REJECTED"].includes(item.status)}>{status(item)}</span>
      </div>
      <p className="research-guidance-meta">
        {item.authorName} · <WorkspaceDate value={item.createdAt} />
        {item.guidance?.checkIn?.period && (
          <> · <span className="inline-flex items-center gap-1"><Calendar className="inline h-3 w-3" /> {fmtDate(item.guidance.checkIn.period.from)} – {fmtDate(item.guidance.checkIn.period.to)}</span></>
        )}
      </p>

      {item.guidance?.taskProposal?.sourceFeedbackId && (
        <p className="research-guidance-context">
          {t("mentorGuidance.fromReport")}:{" "}
          <button type="button" className="text-primary underline underline-offset-2 font-medium" onClick={() => open(item.guidance!.taskProposal!.sourceFeedbackId!)}>
            {item.guidance.taskProposal.sourceReportTitle ?? t("mentorGuidance.progressReportLabel")}
          </button>
        </p>
      )}

      {item.shareId && (
        <p className="research-guidance-context">
          {t("mentorGuidance.relatedArtifact")}: {entry.shares.find(share => share.id === item.shareId)?.title ?? t("mentorGuidance.unavailableArtifact")}
        </p>
      )}

      {/* Immutable project metrics snapshot for progress updates */}
      {item.guidance?.checkIn?.metrics && (
        <div className="my-3.5">
          <ProgressMetricsTable
            inPeriod={item.guidance.checkIn.metrics.inPeriod}
            cumulative={item.guidance.checkIn.metrics.cumulative}
            t={t}
          />
          {item.guidance.checkIn.provenance && (
            <p className="text-[11px] text-muted-foreground mt-1.5">
              {t("mentorGuidance.metricsHint")} ({item.guidance.checkIn.provenance.senderName} → {item.guidance.checkIn.provenance.recipientMentorName})
            </p>
          )}
        </div>
      )}

      {/* Check-in content or Task Proposal spec or regular body */}
      {item.guidance?.checkIn ? (
        <dl className="research-check-in-fields">
          {fieldKeys.filter(key => item.guidance!.checkIn![key]).map(key => (
            <div key={key}>
              <dt>{t(`mentorGuidance.${key}`)}</dt>
              <dd>{item.guidance!.checkIn![key]}</dd>
            </div>
          ))}
          {item.guidance.checkIn.agreedFrequency && (
            <div>
              <dt>{t("mentorGuidance.frequency")}</dt>
              <dd>{item.guidance.checkIn.agreedFrequency}</dd>
            </div>
          )}
        </dl>
      ) : item.guidance?.taskProposal ? (
        <div className="my-3.5 rounded-xl border border-border/80 bg-muted/20 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <GraduationCap className="h-4 w-4" />
              {t("mentorGuidance.taskProposalLabel")}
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
              <li key={`${ref.kind}:${ref.id}`}>{ref.label}</li>
            ))}
          </ul>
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
        <p className="research-guidance-response">
          <strong>{t("mentorGuidance.teamResponse")}: </strong>{item.response}
        </p>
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
              {team && canWrite && item.status !== "REJECTED" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1"
                  onClick={() => setReportTarget({ feedbackId: item.id, taskId: task.id, taskTitle: task.title })}
                >
                  <Send className="h-3 w-3" />
                  {t("mentorGuidance.sendResultToMentor")}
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
              {entryRes.report.evidenceTitle && (
                <p className="text-muted-foreground">{t("mentorGuidance.relatedArtifact")}: <strong className="text-foreground">{entryRes.report.evidenceTitle}</strong></p>
              )}
            </div>
          ))}
        </div>
      )}

      {team && canWrite && (item.guidance?.type === "SUGGESTION" || item.kind === "SUGGESTION") && !["RESOLVED", "REJECTED"].includes(item.status) && (
        <div className="my-2 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to={`/projects/${projectId}?tab=tasks&task=new&linkKind=MENTOR_FEEDBACK&linkId=${item.id}`}>
              {t("mentorGuidance.createTask")}
            </Link>
          </Button>
        </div>
      )}

      {/* Linked task proposals created by the mentor from this progress report */}
      {item.guidance?.type === "CHECK_IN" && (item.linkedProposals ?? []).length > 0 && (
        <div className="mt-5 pt-4 border-t border-border/80 space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
            <ClipboardList className="h-3.5 w-3.5" />
            {t("mentorGuidance.linkedProposalsHeading")} ({item.linkedProposals!.length})
          </h4>
          <ul className="space-y-2">
            {item.linkedProposals!.map(prop => (
              <li key={prop.id} className="rounded-xl border border-border/80 bg-background p-3 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button type="button" className="font-semibold text-sm text-foreground hover:text-primary text-left" onClick={() => open(prop.id)}>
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
                    {team && canWrite && prop.status === "PENDING" && (
                      <Button type="button" size="sm" variant="default" className="h-7 text-xs" onClick={() => setAcceptTarget(prop)}>
                        {t("mentorGuidance.acceptAndAssign")}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => open(prop.id)}>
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

  const renderRightActions = () => (
    <div className="research-guidance-action-col">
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
      {thread.data && (thread.data.hasNext || replyPage > 1) && (
        <div className="research-guidance-actions">
          <Button type="button" size="sm" variant="outline" disabled={replyPage === 1} onClick={() => setReplyPage(value => value - 1)}>{t("mentorGuidance.previous")}</Button>
          <Button type="button" size="sm" variant="outline" disabled={!thread.data.hasNext} onClick={() => setReplyPage(value => value + 1)}>{t("mentorGuidance.next")}</Button>
        </div>
      )}
      {renderReplyComposer()}

      {/* Mentor compact 3-field inline Task Proposal form inside a progress report */}
      {canProposeInlineTask && (
        <form className="research-guidance-inline-proposal" onSubmit={handleInlineProposalSubmit}>
          <div className="space-y-1 mb-3">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-primary" />
              {t("mentorGuidance.proposeTaskTitle")}
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("mentorGuidance.proposeTaskHint")}
            </p>
          </div>
          <fieldset disabled={command.isPending} className="space-y-3 border-0 p-0">
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("mentorGuidance.proposalTaskName")} *</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={240}
                value={inlineProposalTitle}
                onChange={e => setInlineProposalTitle(e.target.value)}
                placeholder={language === "vi" ? "Ví dụ: Bổ sung kiểm chứng nhóm đối chứng" : "e.g., Add baseline control verification"}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("mentorGuidance.proposalOutcome")} *</span>
              <textarea
                required
                minLength={3}
                maxLength={4000}
                rows={3}
                value={inlineProposalOutcome}
                onChange={e => setInlineProposalOutcome(e.target.value)}
                placeholder={language === "vi" ? "Mô tả ngắn yêu cầu cụ thể và kết quả mong muốn..." : "Briefly state requirements and expected output..."}
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("mentorGuidance.proposalDueOptional")}</span>
              <input
                type="date"
                value={inlineProposalDue}
                onChange={e => setInlineProposalDue(e.target.value)}
              />
            </label>
            <div className="research-guidance-actions">
              <Button
                type="submit"
                size="sm"
                variant="default"
                disabled={command.isPending || inlineProposalTitle.trim().length < 3 || inlineProposalOutcome.trim().length < 3}
              >
                {t("mentorGuidance.sendProposal")}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );

  return (
    <section className="research-guidance" aria-label={t("mentorGuidance.title")} data-no-i18n>
      <header className="research-guidance-heading">
        <div>
          <h2>{t("mentorGuidance.title")}</h2>
          <p>{t("mentorGuidance.description")}</p>
        </div>
        {canWrite && !denied && !composing && (
          <div className="flex flex-wrap items-center gap-2">
            {team && (
              <Button type="button" size="sm" variant="default" className="gap-1.5" onClick={() => setProgressDialogOpen(true)}>
                <Send className="h-3.5 w-3.5" />
                {t("mentorGuidance.progressCta")}
              </Button>
            )}
            <Button type="button" size="sm" variant={team ? "outline" : "default"} onClick={() => setComposing(true)}>
              {t(team ? "mentorGuidance.ask" : "mentorGuidance.suggest")}
            </Button>
          </div>
        )}
      </header>
      {command.isError && <WorkspaceError error={command.error} />}
      {addPaper.isError && <WorkspaceError error={addPaper.error} />}

      {composing && (
        <form className="research-guidance-compose" onSubmit={async event => {
          event.preventDefault();
          const text = type === "CHECK_IN" ? checkInBody : body.trim();
          if (title.trim().length < 3 || !text || type === "CHECK_IN" && !fieldKeys.some(key => checkIn[key].trim())) return;
          const paperId = paperLink.trim().match(/(?:^|\/papers\/)([0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{24})\/?$/i)?.[1];
          if (type === "SUGGESTION" && paperLink.trim() && !paperId) return;
          const guidance: MentorGuidanceIntent = {
            ...(type === "SUGGESTION" && paperId ? { recommendedPaperId: paperId } : {}),
            ...(type === "SUGGESTION" && !team && asTaskProposal ? {
              taskProposal: {
                title: title.trim(),
                expectedOutcome: text,
                suggestedDueAt: standaloneDueDate ? `${standaloneDueDate}T00:00:00.000Z` : null,
                sourceFeedbackId: null,
              },
            } : {}),
            type,
            title: title.trim(),
            responseRequested: type === "QUESTION" || responseRequested,
            ...(type === "CHECK_IN" ? { checkIn } : {}),
          };
          if (await run("create", { kind: "MESSAGE", body: text, shareId: shareId || null, guidance })) {
            setTitle(""); setBody(""); setPaperLink(""); setStandaloneDueDate(""); setCheckIn({ ...emptyCheckIn }); setShareId(""); setComposing(false); setPage(1);
          }
        }}>
          <fieldset disabled={command.isPending || !canWrite || denied}>
            <label>
              {t("mentorGuidance.kind")}
              <select aria-label={t("mentorGuidance.kind")} value={type} onChange={event => setType(event.target.value as MentorGuidanceIntent["type"])}>
                <option value="QUESTION">{t("mentorGuidance.question")}</option>
                <option value="SUGGESTION">{t("mentorGuidance.suggestion")}</option>
                <option value="CHECK_IN">{t("mentorGuidance.checkIn")}</option>
              </select>
            </label>
            <label>
              {!team && type === "SUGGESTION" && asTaskProposal ? t("mentorGuidance.proposalTaskName") : t("mentorGuidance.topic")}
              <input required minLength={3} maxLength={160} value={title} onChange={event => setTitle(event.target.value)} />
            </label>
            {type === "CHECK_IN" ? (
              <>
                <div className="research-check-in-fields">
                  {fieldKeys.map(key => (
                    <label key={key}>
                      {t(`mentorGuidance.${key}`)}
                      <textarea maxLength={1000} rows={3} value={checkIn[key]} onChange={event => setCheckIn(value => ({ ...value, [key]: event.target.value }))} />
                    </label>
                  ))}
                </div>
                <label>
                  {t("mentorGuidance.frequency")}
                  <input maxLength={100} value={checkIn.agreedFrequency} onChange={event => setCheckIn(value => ({ ...value, agreedFrequency: event.target.value }))} />
                </label>
              </>
            ) : (
              <label>
                {!team && type === "SUGGESTION" && asTaskProposal ? t("mentorGuidance.proposalOutcome") : t("mentorGuidance.details")}
                <textarea required maxLength={5000} rows={4} value={body} onChange={event => setBody(event.target.value)} />
              </label>
            )}
            {!team && type === "SUGGESTION" && (
              <>
                <label className="research-guidance-check">
                  <input type="checkbox" checked={asTaskProposal} onChange={e => setAsTaskProposal(e.target.checked)} />
                  <span>{t("mentorGuidance.proposeTaskTitle")}</span>
                </label>
                {asTaskProposal && (
                  <label>
                    {t("mentorGuidance.proposalDueOptional")}
                    <input type="date" value={standaloneDueDate} onChange={e => setStandaloneDueDate(e.target.value)} />
                  </label>
                )}
              </>
            )}
            <label>
              {t("mentorGuidance.relatedArtifact")}
              <select aria-label={t("mentorGuidance.relatedArtifact")} value={shareId} onChange={event => setShareId(event.target.value)}>
                <option value="">{t("mentorGuidance.noArtifact")}</option>
                {entry.shares.filter(share => !share.revokedAt && (share.kind !== "PAPER" ? entry.policy.permissions.includes(viewPermission[share.kind]) : (share.accessMode ? share.accessMode === "COMMENT" : entry.policy.permissions.includes("PAPERS_COMMENT")))).map(share => (
                  <option key={share.id} value={share.id}>{share.title}</option>
                ))}
              </select>
            </label>
            {type === "SUGGESTION" && entry.policy.permissions.includes("PAPERS_SUGGEST") && (
              <label>
                {t("mentorGuidance.paperLink")}
                <input value={paperLink} maxLength={200} pattern="(?:.*/papers/)?(?:[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|[0-9a-fA-F]{24})/?" onChange={event => setPaperLink(event.target.value)} placeholder="/papers/…" />
              </label>
            )}
            {type !== "QUESTION" && (
              <label className="research-guidance-check">
                <input type="checkbox" checked={responseRequested} onChange={event => setResponseRequested(event.target.checked)} />
                {t("mentorGuidance.requestResponse")}
              </label>
            )}
            <div className="research-guidance-actions">
              <Button type="submit" size="sm" disabled={command.isPending || title.trim().length < 3 || (type === "CHECK_IN" ? !fieldKeys.some(key => checkIn[key].trim()) : !body.trim())}>
                {t(command.isPending ? "mentorGuidance.sending" : "mentorGuidance.send")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setComposing(false)}>{t("mentorGuidance.hideDraft")}</Button>
            </div>
          </fieldset>
        </form>
      )}

      {topics.error && <WorkspaceError error={topics.error} retry={() => void topics.refetch()} />}

      {focus ? (
        <section className="research-guidance-thread" aria-label={t("mentorGuidance.thread")}>
          <Button type="button" variant="link" className="h-auto p-0" onClick={closeThread}>{t("mentorGuidance.back")}</Button>
          {thread.error && <WorkspaceError error={thread.error} retry={() => void thread.refetch()} />}
          {!denied && root && (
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
          {thread.isLoading && <p role="status">{t("mentorGuidance.loading")}</p>}
        </section>
      ) : (
        <>
          {topics.isLoading && <p role="status">{t("mentorGuidance.loading")}</p>}
          {!denied && topics.data?.total === 0 && <p className="research-guidance-empty">{t("mentorGuidance.empty")}</p>}
          <ol className="research-guidance-topics">
            {!denied && topics.data?.items.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => open(item.id)}>
                  <span>
                    <strong>{item.guidance?.title ?? item.body.slice(0, 100)}</strong>
                    <small>
                      {item.guidance?.taskProposal
                        ? t("mentorGuidance.taskProposalLabel")
                        : t(`mentorGuidance.${item.guidance?.type === "CHECK_IN" ? "checkIn" : item.guidance?.type === "SUGGESTION" ? "suggestion" : "question"}`)}
                      {" · "}{item.authorName}
                      {item.guidance?.checkIn?.period ? ` · ${fmtDate(item.guidance.checkIn.period.from)}–${fmtDate(item.guidance.checkIn.period.to)}` : ""}
                      {(item.relatedTasks?.length ?? 0) > 0 ? ` · ${item.relatedTasks!.length} ${t("mentorGuidance.statusTask").toLowerCase()}` : ""}
                    </small>
                  </span>
                  <span data-resolved={["RESOLVED", "REJECTED"].includes(item.status)}>{status(item)}</span>
                </button>
              </li>
            ))}
          </ol>
          {topics.data && (topics.data.hasNext || page > 1) && (
            <div className="research-guidance-actions">
              <Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>{t("mentorGuidance.previous")}</Button>
              <Button type="button" size="sm" variant="outline" disabled={!topics.data.hasNext} onClick={() => setPage(value => value + 1)}>{t("mentorGuidance.next")}</Button>
            </div>
          )}
        </>
      )}

      {(!canWrite || denied || focus && (sourceReadOnly || sourceUnavailable)) && <p className="research-guidance-empty">{t("mentorGuidance.readOnly")}</p>}

      {team && (
        <ResearchProgressUpdateDialog
          projectId={projectId}
          open={progressDialogOpen}
          onOpenChange={setProgressDialogOpen}
          defaultAccessId={entry.policy.id}
          onSent={sent => {
            const matched = sent.find(s => s.accessId === entry.policy.id);
            if (matched) open(matched.feedbackId);
          }}
        />
      )}

      {acceptTarget && (
        <AcceptMentorProposalDialog
          projectId={projectId}
          accessId={entry.policy.id}
          proposal={acceptTarget}
          open={Boolean(acceptTarget)}
          onOpenChange={openState => { if (!openState) setAcceptTarget(null); }}
        />
      )}

      {reportTarget && (
        <ReportTaskResultDialog
          projectId={projectId}
          accessId={entry.policy.id}
          feedbackId={reportTarget.feedbackId}
          taskId={reportTarget.taskId}
          taskTitle={reportTarget.taskTitle}
          mentorName={entry.mentorName}
          open={Boolean(reportTarget)}
          onOpenChange={openState => { if (!openState) setReportTarget(null); }}
        />
      )}
    </section>
  );
}
