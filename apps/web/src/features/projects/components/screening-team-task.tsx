import { Link, useLocation } from "react-router-dom";
import { ArrowRight, BookOpen, Clock, MessageSquare, Scale } from "lucide-react";
import { automaticTaskStatuses, sectionForTask, screeningWorkLink, type MyWorkTask } from "../my-work-model";

export const screeningTeamAction = (task: MyWorkTask) => task.obligation?.endedAt ? "Xem lại" : task.obligation?.status === "BLOCKED" ? "Xem trạng thái" : task.kind === "STATEMENT" ? "Bổ sung quan điểm" : task.kind === "ADJUDICATION" ? "Đưa ra kết luận" : task.kind === "DISCUSSION" ? task.obligation?.actionLabel === "Làm rõ đánh giá" ? "Làm rõ đánh giá" : "Thảo luận và giải quyết" : task.action;
export function ScreeningTeamTaskDeadline({ task }: { task: MyWorkTask }) {
  if (!task.deadline) return null;
  const date = new Date(task.deadline);
  const full = date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
  const compact = date.toLocaleString("vi-VN", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
  return <span className="task-due" title={full}><Clock size={12} aria-hidden="true" /><time dateTime={task.deadline}>{compact}</time></span>;
}

/** A read projection of real Screening work; never draggable or manually marked done. */
export function ScreeningTeamTask({ projectId, task }: { projectId: string; task: MyWorkTask }) {
  const location = useLocation();
  const Icon = task.kind === "REVIEW" ? BookOpen : task.kind === "ADJUDICATION" || task.kind === "COORDINATION" ? Scale : MessageSquare;
  const href = withTaskReturn(screeningWorkLink(projectId, task, sectionForTask(task)), task, location.pathname + location.search);
  const phaseFull = task.obligation?.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề / tóm tắt";
  const phaseShort = task.obligation?.phase === "FULL_TEXT" ? "Toàn văn" : "Tóm tắt";
  const statusLabel = task.obligation ? automaticTaskStatuses[task.obligation.status] : null;
  const summaryTitle = statusLabel ? `${statusLabel} · ${task.description}` : undefined;
  return <article className="task-card task-screening-card" data-screening-round={task.roundId} data-status={task.obligation?.status}>
    <div className="task-card-top">
      <span className="task-screening-kind" title={task.label}><Icon size={12} aria-hidden="true" /><span>{task.label}</span></span>
      {task.obligation && <span className="task-screening-round" title={`Vòng ${task.obligation.roundNumber} · ${phaseFull}`}>V{task.obligation.roundNumber} · {phaseShort}</span>}
    </div>
    <Link className="task-card-title" to={href} title={task.title}>{task.title}</Link>
    {task.obligation && <p className="task-screening-summary" title={summaryTitle}><span className="task-screening-status" data-status={task.obligation.status}>{statusLabel}</span><span> · {task.description}</span></p>}
    <div className="task-card-footer">
      <span className="task-screening-meta">
        <ScreeningTeamTaskDeadline task={task} />
        <span className="task-person">Bạn</span>
      </span>
      <Link className="task-screening-action" to={href}><span>{screeningTeamAction(task)}</span><ArrowRight size={12} aria-hidden="true" /></Link>
    </div>
  </article>;
}

export function withTaskReturn(href: string, task: MyWorkTask, returnTo: string) {
  return task.obligation ? `${href}&taskReturn=${encodeURIComponent(returnTo)}` : href;
}
