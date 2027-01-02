import { ResearchAttribution } from "./research-attribution";
import { lazy, Suspense, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { SaveWorkspaceTask, WorkspaceLink, WorkspaceTask, WorkspaceTaskStatus } from "@trend/shared-types";
import { ArrowLeft, Check, CheckCheck, ChevronRight, GraduationCap, MessagesSquare, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/i18n";
import { useQuickChatStore } from "../stores/quick-chat-store";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceCommand, useWorkspaceResource } from "../hooks/use-workspace";
import { canLeaveWorkspace, linkLabels, taskLabels, useUnsavedWorkspace, WorkspaceArtifactLink, WorkspaceArtifactPicker, WorkspaceComments, WorkspaceDate, WorkspaceError, WorkspaceHeading, WorkspaceLoading, WorkspacePager, WorkspacePeoplePicker } from "./workspace-common";
import { taskPriorities, taskStatuses, taskToForm } from "./workspace-task-utils";
const TaskBoardView = lazy(() => import("./workspace-task-board").then(module => ({ default: module.TaskBoardView })));
import { WorkspaceTaskHistory } from "./workspace-task-history";
import { ScreeningAdjudicationDialog } from "./screening-adjudication";
import { AssignedScreeningReviews } from "./assigned-screening-reviews";
import { isTaskArtifactPopupKind, type TaskArtifactPreview } from "./workspace-task-artifact-dialog";
import { ReportTaskResultDialog } from "./report-task-result-dialog";

const TaskArtifactPreviewDialog = lazy(() => import("./workspace-task-artifact-dialog").then(module => ({ default: module.TaskArtifactPreviewDialog })));
import "../research-tasks.css";

const newTask: SaveWorkspaceTask = { title: "", description: "", status: "TODO", blockedReason: "", assigneeId: null, milestoneId: null, dueAt: null, link: null, priority: "MEDIUM", parentTaskId: null, checklist: [] };
const dateValue = (value: string | null) => value?.slice(0, 10) ?? "";
const fromDate = (value: string) => value ? `${value}T00:00:00.000Z` : null;
export function WorkspaceTasksPanel({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { t } = useI18n(); const [params, setParams] = useSearchParams(); const view = params.get("view"), selected = params.get("task");
  const changeView = async (value: string) => { if (!(await canLeaveWorkspace())) return; const next = new URLSearchParams(params); next.set("view", value); next.delete("screeningTab"); next.delete("screeningHistory"); setParams(next, { replace: true }); };
  const closeScreening = () => { const next = new URLSearchParams(params); for (const key of ["screeningRound", "screeningPaper", "screeningSection"]) next.delete(key); setParams(next, { replace: true }); };
  const select = (value: string | null, status?: WorkspaceTaskStatus, parent?: string) => { const next = new URLSearchParams(params); for (const key of ["task", "newTaskStatus", "parentTask", "linkKind", "linkId"]) next.delete(key); if (value) next.set("task", value); if (status) next.set("newTaskStatus", status); if (parent) next.set("parentTask", parent); setParams(next, { replace: true }); };
  const open = async (value: string, status?: WorkspaceTaskStatus, parent?: string) => { if ((await canLeaveWorkspace())) select(value, status, parent); };
  const close = async () => { if ((await canLeaveWorkspace())) select(null); };
  const requestedNewStatus = (params.get("newTaskStatus") ?? params.get("taskStatus")) as WorkspaceTaskStatus | null;
  const initialStatus = requestedNewStatus && taskStatuses.includes(requestedNewStatus) ? requestedNewStatus : "TODO";
  const initialLink = Object.hasOwn(linkLabels, params.get("linkKind") ?? "") && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(params.get("linkId") ?? "") ? { kind: params.get("linkKind") as WorkspaceLink["kind"], id: params.get("linkId")! } : null;
  return <div className="coord-tasks research-tasks" data-no-i18n>
    <WorkspaceHeading title={t("Team tasks")} description={t("Divide work and follow your research progress.")} action={!readOnly && <Button size="sm" onClick={() => open("new")}><Plus className="mr-2 h-4 w-4" />{t("Create task")}</Button>} />
    {!readOnly && <AssignedScreeningReviews key={projectId} projectId={projectId} />}
    <Suspense fallback={<WorkspaceLoading />}><TaskBoardView projectId={projectId} readOnly={readOnly} onSelect={open} mode={view === "list" ? "list" : "board"} onMode={changeView} /></Suspense>
    {params.get("screeningRound") && <ScreeningAdjudicationDialog key={params.get("screeningRound")} projectId={projectId} roundId={params.get("screeningRound")!} focusSection={params.get("screeningSection") ?? undefined} open onClose={closeScreening} />}
    {selected && <Sheet open onOpenChange={isOpen => { if (!isOpen) close(); }}><SheetContent className="research-task-drawer" closeLabel={t("Close task details")} data-no-i18n><header className="task-drawer-heading"><SheetTitle>{t(selected === "new" ? "New task" : "Task details")}</SheetTitle><SheetDescription>{t("Keep the next step clear for everyone.")}</SheetDescription></header><TaskDetail key={`${selected}:${params.get("parentTask") ?? ""}`} projectId={projectId} selected={selected} readOnly={readOnly} onClose={close} onSaved={id => select(id || null)} onSelect={open} initialStatus={initialStatus} parentTaskId={params.get("parentTask")} initialLink={initialLink} /></SheetContent></Sheet>}
  </div>;
}
function TaskDetail({ projectId, selected, readOnly, onClose, onSaved, onSelect, initialStatus, parentTaskId, initialLink }: { projectId: string; selected: string; readOnly: boolean; onClose: () => void; onSaved: (id: string) => void; onSelect: (id: string, status?: WorkspaceTaskStatus, parent?: string) => void; initialStatus: WorkspaceTaskStatus; parentTaskId: string | null; initialLink: WorkspaceLink | null }) {
  const { t, language } = useI18n(); const [page, setPage] = useState(1); const [confirmDelete, setConfirmDelete] = useState(false); const [artifactPreview, setArtifactPreview] = useState<TaskArtifactPreview | null>(null); const [reportResultOpen, setReportResultOpen] = useState(false);
  const vi = language === "vi";
  const detail = useWorkspaceResource(projectId, "task", () => workspaceApi.task(projectId, selected, page), { selected, page }, selected !== "new");
  const remove = useWorkspaceCommand(projectId, () => workspaceApi.deleteTask(projectId, selected, detail.data!.task.version));
  if (selected !== "new" && detail.isLoading) return <WorkspaceLoading />;
  if (selected !== "new" && !detail.data) return <WorkspaceError error={detail.error} retry={() => void detail.refetch()} />;
  const task = detail.data?.task;
  const teamWork = task?.mentorOrigin?.proposalStatus === "ACCEPTED";
  readOnly = readOnly || Boolean(task?.deletedAt);
  return <div className="task-drawer-body"><Button size="sm" variant="ghost" onClick={onClose}><ArrowLeft className="mr-2 h-4 w-4" />{t("Back to tasks")}</Button>
    {task?.deletedAt && <p className="coord-share-notice" role="status">{t("This task was deleted. Its history is retained.")}</p>}
    {task && !readOnly && (
      <Button
        type="button"
        variant="link"
        className="coord-inline-link h-auto p-0 text-xs font-semibold text-primary"
        onClick={() => {
          useQuickChatStore.getState().openChat(projectId, { kind: "TASK", id: task.id });
        }}
      >
        <MessagesSquare className="mr-1 h-3.5 w-3.5" />
        {t("Trao đổi với nhóm")}
      </Button>
    )}
    {task?.mentorOrigin && (
      <section className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 font-semibold text-primary">
            <GraduationCap className="h-4 w-4 shrink-0" />
            <span>{t(teamWork ? "mentorGuidance.teamWork" : ["ASSIGNED", "WITHDRAWN"].includes(task.mentorOrigin.proposalStatus) ? "mentorGuidance.directAssignment" : "mentorGuidance.mentorProposedBadge")}</span>
            <span className="text-muted-foreground font-normal">· {task.mentorOrigin.mentorName}</span>
          </div>
          <Link
            to={`/projects/${projectId}?tab=support&view=mentors&guidance=1&guidanceSection=proposals&mentorAccess=${task.mentorOrigin.accessId}&feedback=${task.mentorOrigin.feedbackId}`}
            className="font-semibold text-primary hover:underline"
          >
            {t(task.mentorOrigin.proposalStatus === "ASSIGNED" ? "mentorGuidance.discussAssignment" : "mentorGuidance.thread")} →
          </Link>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
          {!["ASSIGNED", "WITHDRAWN"].includes(task.mentorOrigin.proposalStatus) && <span>{t("mentorGuidance.statusProposal")}: <strong className="text-foreground">{t(task.mentorOrigin.proposalStatus === "ACCEPTED" ? "mentorGuidance.accepted" : task.mentorOrigin.proposalStatus === "RESOLVED" ? "mentorGuidance.resolved" : task.mentorOrigin.proposalStatus === "REJECTED" ? "mentorGuidance.rejected" : "mentorGuidance.open")}</strong></span>}
          <span>{t("mentorGuidance.statusTask")}: <strong className="text-foreground">{t(taskLabels[task.status])}</strong></span>
          {task.mentorOrigin.suggestedDueAt && <span>{t("mentorGuidance.proposalDueOptional")}: <strong className="text-foreground">{task.mentorOrigin.suggestedDueAt.slice(0, 10)}</strong></span>}
        </div>
        {task.mentorOrigin.originalOutcome && task.mentorOrigin.originalOutcome !== task.description &&
          <p className="whitespace-pre-wrap">{t("mentorGuidance.proposalOutcome")} · {task.mentorOrigin.originalOutcome}</p>}
        {task.mentorOrigin.assignmentShare && <p>
          {t("mentorGuidance.relatedArtifact")} · <Link className="text-primary underline underline-offset-2"
            to={`/projects/${projectId}?tab=support&view=mentors&mentorAccess=${task.mentorOrigin.accessId}&mentorShare=${task.mentorOrigin.assignmentShare.id}`}>
            {task.mentorOrigin.assignmentShare.title}
          </Link>
        </p>}
        {task.mentorOrigin.sourceReportId && (
          <p className="text-muted-foreground">
            {vi ? "Trao đổi hoặc báo cáo nguồn" : "Source discussion or report"} ·{" "}
            <Link
              to={`/projects/${projectId}?tab=support&view=mentors&guidance=1&mentorAccess=${task.mentorOrigin.accessId}&feedback=${task.mentorOrigin.sourceReportId}`}
              className="text-primary underline underline-offset-2"
            >
              {task.mentorOrigin.sourceReportTitle ?? t("mentorGuidance.progressReportLabel")}
            </Link>
          </p>
        )}
        {task.mentorOrigin.latestResultSummary && (
          <div className="rounded-lg border border-border/70 bg-background/80 p-2.5 space-y-0.5">
            <span className="font-semibold text-foreground block">{t("mentorGuidance.submittedResults")}</span>
            <p className="text-muted-foreground whitespace-pre-wrap">{task.mentorOrigin.latestResultSummary}</p>
            {task.mentorOrigin.latestResultReview && <p className="text-muted-foreground">{task.mentorOrigin.latestResultReview === "CONFIRMED"
              ? (vi ? "Đã xác nhận kết quả" : "Result confirmed") : task.mentorOrigin.latestResultReview === "NEEDS_SUPPLEMENT"
                ? (vi ? "Cần bổ sung" : "Supplement requested") : (vi ? "Chờ giảng viên phản hồi" : "Awaiting mentor feedback")}</p>}
            {task.mentorOrigin.latestResultNote && <p className="whitespace-pre-wrap">{task.mentorOrigin.latestResultNote}</p>}
          </div>
        )}
        {!readOnly && task.mentorOrigin.mentorAccessEffective && (["ACCEPTED", "RESOLVED"].includes(task.mentorOrigin.proposalStatus) ||
          task.mentorOrigin.canReportResult && task.mentorOrigin.latestResultReview !== "PENDING") && task.mentorOrigin.latestResultReview !== "CONFIRMED" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-muted-foreground">{t("mentorGuidance.resultStatusNotice")}</span>
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1.5 border-primary/35 text-primary" onClick={() => setReportResultOpen(true)}>
                <Send className="h-3 w-3" />
                {task.mentorOrigin.latestResultReview === "NEEDS_SUPPLEMENT" ? (vi ? "Gửi kết quả bổ sung" : "Submit an updated result") : t("mentorGuidance.sendResultToMentor")}
              </Button>
            </div>
          )}
        <ReportTaskResultDialog
          projectId={projectId}
          accessId={task.mentorOrigin.accessId}
          feedbackId={task.mentorOrigin.feedbackId}
          taskId={task.id}
          taskTitle={task.title}
          mentorName={task.mentorOrigin.mentorName}
          open={reportResultOpen}
          onOpenChange={setReportResultOpen}
          onSubmitted={() => void detail.refetch()}
        />
      </section>
    )}
    <TaskEditor projectId={projectId} task={task} teamWork={teamWork} initialStatus={initialStatus} parentTaskId={parentTaskId} initialLink={initialLink} readOnly={readOnly} onRefresh={() => detail.refetch()} onSaved={onSaved} />
    {task && <><div className="task-provenance"><span>{t("Created by")} <strong>{task.creator.name}</strong> · <WorkspaceDate value={task.createdAt} /></span><span>{t("Updated")}: <WorkspaceDate value={task.updatedAt} /></span>{task.completedAt && <span>{t("Completed")}: <WorkspaceDate value={task.completedAt} />{task.completedBy ? ` · ${task.completedBy.name}` : ""}</span>}</div>
      <WorkspaceArtifactLink
        projectId={projectId}
        link={task.link}
        openInNewTab
        popup={Boolean(task.link && isTaskArtifactPopupKind(task.link.kind))}
        onOpenArtifact={(link, href) => {
          if (!isTaskArtifactPopupKind(link.kind)) return false;
          setArtifactPreview({ link, href });
          return true;
        }}
      />
      {artifactPreview && (
        <Suspense fallback={null}>
          <TaskArtifactPreviewDialog projectId={projectId} readOnly={readOnly} artifact={artifactPreview} onClose={() => setArtifactPreview(null)} />
        </Suspense>
      )}
      {task.parentTaskId ? <button type="button" className="task-parent-link" onClick={() => onSelect(task.parentTaskId!)}><ArrowLeft size={14} />{t("Open parent task")}</button> : <TaskSubtasks projectId={projectId} task={task} readOnly={readOnly} onSelect={onSelect} />}
      <WorkspaceComments projectId={projectId} targetKind="TASK" targetId={task.id} readOnly={readOnly} />
      <ResearchAttribution projectId={projectId} kind="TASK" resourceId={task.id} />
      <details className="coord-history-panel"><summary>{t("Activity history")}</summary><WorkspaceTaskHistory items={detail.data?.history.items ?? []} /><WorkspacePager data={detail.data?.history} page={page} onPage={setPage} /></details>
      {!readOnly && detail.data?.canDelete && <div className="coord-delete-area">{confirmDelete ? <><p>{t("Delete this task? Its history will be kept.")}</p><Button size="sm" variant="destructive" disabled={remove.isPending} onClick={async () => { if (!(await canLeaveWorkspace())) return; try { await remove.mutateAsync(); onSaved(""); } catch { /* Error remains visible. */ } }}>{t("Confirm delete")}</Button><Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>{t("Cancel")}</Button></> : <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}><Trash2 className="mr-2 h-4 w-4" />{t("Delete task")}</Button>}{remove.error && <WorkspaceError error={remove.error} />}</div>}
    </>}
  </div>;
}
function TaskEditor({ projectId, task, teamWork, readOnly, onSaved, initialStatus, parentTaskId, initialLink, onRefresh }: { projectId: string; task?: WorkspaceTask; teamWork: boolean; readOnly: boolean; onSaved: (id: string) => void; initialStatus: WorkspaceTaskStatus; parentTaskId: string | null; initialLink: WorkspaceLink | null; onRefresh: () => Promise<unknown> }) {
  const { t, language } = useI18n(); const initial = task ? taskToForm(task) : { ...newTask, status: initialStatus, parentTaskId, link: initialLink };
  const isVi = language === "vi";
  const todayUtc = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState<SaveWorkspaceTask>(initial); const [advanced, setAdvanced] = useState(Boolean(task || parentTaskId || initialLink || initialStatus === "BLOCKED"));
  const receipt = useRef<{ payload: string; key: string }>(); const busy = useRef(false); const [saved, setSaved] = useState(false);
  const [baseline, setBaseline] = useState<SaveWorkspaceTask>(initial); const [expectedVersion, setExpectedVersion] = useState(task?.version);
  const save = useWorkspaceCommand(projectId, (data: SaveWorkspaceTask) => {
    const payload = JSON.stringify(data);
    if (receipt.current?.payload !== payload) receipt.current = { payload, key: crypto.randomUUID() };
    return workspaceApi.saveTask(projectId, { ...data, ...(task ? { expectedVersion } : { clientKey: receipt.current.key }) }, task?.id);
  });
  const dirty = !saved && JSON.stringify(form) !== JSON.stringify(baseline); useUnsavedWorkspace(dirty);
  const field = <K extends keyof SaveWorkspaceTask>(name: K, value: SaveWorkspaceTask[K]) => { setSaved(false); setForm(previous => ({ ...previous, [name]: value })); };
  return <form className="task-editor" onSubmit={async e => { e.preventDefault(); if (busy.current || readOnly) return; busy.current = true; try { const result = await save.mutateAsync(form); setExpectedVersion(result.version); setBaseline(form); setSaved(true); onSaved(result.id); } catch { if (task) await onRefresh(); /* Keep unsaved form and original version. */ } finally { busy.current = false; } }}>
    {task && task.version !== expectedVersion && <div role="status" className="coord-share-notice"><p>{t("A newer version is available. Your draft has been kept.")}</p><Button type="button" size="sm" variant="outline" onClick={async () => { if (!dirty || (await canLeaveWorkspace())) { setForm(initial); setBaseline(initial); setExpectedVersion(task.version); setSaved(false); } }}>{t("Load latest version")}</Button></div>}
    <fieldset disabled={readOnly || save.isPending} className="task-edit-fields">
      <label className="task-title-field">{t("Task title")}<textarea rows={2} value={form.title} onChange={e => field("title", e.target.value)} maxLength={240} required autoFocus={!task} placeholder={t("What is the next research step?")} /></label>
      {!advanced && <button type="button" className="task-expand" onClick={() => setAdvanced(true)}><Plus size={14} />{t("Add description, assignee and details")}</button>}
      {advanced && <><div className="task-edit-grid"><div className="task-edit-main"><label>{t("Description")}<textarea rows={5} value={form.description} maxLength={10000} onChange={e => field("description", e.target.value)} placeholder={t("Describe the outcome, context or acceptance criteria…")} /></label>
        {form.status === "BLOCKED" && <label className="task-blocker-field">{t("What is blocking this task?")}<textarea rows={2} value={form.blockedReason} onChange={e => field("blockedReason", e.target.value)} maxLength={2000} required /></label>}
        <section className="task-checklist"><div><h3><CheckCheck size={15} />{t("Checklist")}</h3><span>{(form.checklist ?? []).filter(item => item.done).length}/{form.checklist?.length ?? 0}</span></div>
          {(form.checklist ?? []).map((item, index) => <div className="task-checklist-row" key={item.id}><input type="checkbox" aria-label={t("Complete checklist item {{number}}", { number: index + 1 })} checked={item.done} onChange={e => field("checklist", form.checklist!.map(row => row.id === item.id ? { ...row, done: e.target.checked } : row))} /><input aria-label={t("Checklist item {{number}}", { number: index + 1 })} value={item.text} required maxLength={500} onChange={e => field("checklist", form.checklist!.map(row => row.id === item.id ? { ...row, text: e.target.value } : row))} /><button type="button" aria-label={t("Remove checklist item {{number}}", { number: index + 1 })} onClick={() => field("checklist", form.checklist!.filter(row => row.id !== item.id))}><Trash2 size={14} /></button></div>)}
          <button type="button" className="task-expand" disabled={(form.checklist?.length ?? 0) >= 50} onClick={() => field("checklist", [...form.checklist ?? [], { id: crypto.randomUUID(), text: "", done: false }])}><Plus size={14} />{t("Add checklist item")}</button>
        </section>
        {!readOnly && task?.mentorOrigin?.proposalStatus !== "ASSIGNED" && <WorkspaceArtifactPicker projectId={projectId} value={form.link} onChange={value => field("link", value)} />}
      </div><aside className="task-properties"><h3>{t("Properties")}</h3><label>{t("Status")}<select value={form.status} onChange={e => field("status", e.target.value as SaveWorkspaceTask["status"])}>{Object.entries(taskLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label><label>{t("Priority")}<select value={form.priority ?? "MEDIUM"} onChange={e => field("priority", e.target.value as SaveWorkspaceTask["priority"])}>{Object.entries(taskPriorities).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
          {!readOnly ? <WorkspacePeoplePicker projectId={projectId} label={teamWork ? t("mentorGuidance.teamWorkLead") : undefined} emptyLabel={teamWork ? t("mentorGuidance.assignTeam") : undefined} value={form.assigneeId ? [form.assigneeId] : []} onChange={ids => field("assigneeId", ids[0] ?? null)} /> : <label>{t(teamWork ? "mentorGuidance.teamWorkLead" : "Assignee")}<input value={task?.assignee?.name ?? t(teamWork ? "mentorGuidance.assignTeam" : "Unassigned")} readOnly /></label>}
          <label>
            {t("Deadline, optional")}
            <input
              type="date"
              value={dateValue(form.dueAt)}
              onChange={e => field("dueAt", fromDate(e.target.value))}
              className={form.dueAt && form.status !== "DONE" && dateValue(form.dueAt) < todayUtc ? "border-amber-500/70" : undefined}
            />
            {form.dueAt && form.status !== "DONE" && dateValue(form.dueAt) < todayUtc ? (
              <small role="status" className="text-amber-700 dark:text-amber-400">
                {isVi
                  ? "Ngày hạn đã qua — công việc sẽ được đánh dấu Quá hạn."
                  : "This deadline is in the past — the task will be marked Overdue."}
              </small>
            ) : (
              <small>{t("Deadlines use the UTC calendar date.")}</small>
            )}
          </label>
          {form.parentTaskId && <button type="button" className="task-expand" onClick={() => field("parentTaskId", null)}>{t("Detach from parent task")}</button>}
        </aside></div></>}
    </fieldset>
    {save.error && <WorkspaceError error={save.error} />}{!readOnly && <div className="task-editor-actions"><span role="status">{dirty ? t("Unsaved changes") : saved ? t("Saved") : t("A clear next step helps the whole team.")}</span><Button disabled={save.isPending || !form.title.trim() || form.status === "BLOCKED" && !form.blockedReason.trim()}>{t(save.isPending ? "Saving…" : "Save task")}</Button></div>}
  </form>;
}
function TaskSubtasks({ projectId, task, readOnly, onSelect }: { projectId: string; task: WorkspaceTask; readOnly: boolean; onSelect: (id: string, status?: WorkspaceTaskStatus, parent?: string) => void }) {
  const { t } = useI18n(); const [page, setPage] = useState(1);
  const query = { parentTaskId: task.id, page };
  const subtasks = useWorkspaceResource(projectId, "subtasks", () => workspaceApi.tasks(projectId, query), query);
  return <section className="task-subtasks"><header><h3>{t("Subtasks")} <span>{task.completedSubtaskCount ?? 0}/{task.subtaskCount ?? 0}</span></h3>{!readOnly && task.status !== "DONE" && <Button size="sm" variant="ghost" onClick={() => onSelect("new", "TODO", task.id)}><Plus size={14} />{t("Add subtask")}</Button>}</header>
    {subtasks.isLoading ? <WorkspaceLoading /> : subtasks.isError ? <WorkspaceError error={subtasks.error} retry={() => void subtasks.refetch()} /> : <ul>{subtasks.data?.items.map(child => <li key={child.id}><button type="button" onClick={() => onSelect(child.id)}><span className="task-subtask-check" data-done={child.status === "DONE"}>{child.status === "DONE" && <Check size={12} />}</span><span><strong>{child.title}</strong><small>{child.assignee?.name ?? t("Unassigned")} · {t(taskLabels[child.status])}</small></span><ChevronRight size={14} /></button></li>)}</ul>}
    {subtasks.data?.total === 0 && <p className="coord-muted">{t("Split assignable work into subtasks. Keep small steps in the checklist.")}</p>}<WorkspacePager data={subtasks.data} page={page} onPage={setPage} />
  </section>;
}
