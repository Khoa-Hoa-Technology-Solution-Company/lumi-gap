import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AcceptMentorTaskProposalInput, MentorFeedback } from "@trend/shared-types";
import { Check, Link2, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { workspaceApi } from "../api/workspace.api";
import { WorkspaceError, WorkspacePeoplePicker } from "./workspace-common";
import { taskPriorities } from "./workspace-task-utils";

export function AcceptMentorProposalDialog({
  projectId,
  accessId,
  proposal,
  open,
  onOpenChange,
  onAccepted,
}: {
  projectId: string;
  accessId: string;
  proposal: MentorFeedback;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccepted?: (taskId: string) => void;
}) {
  const { t, language } = useI18n();
  const cache = useQueryClient();
  const tp = proposal.guidance?.taskProposal;
  const [mode, setMode] = useState<"CREATE" | "LINK">("CREATE");
  const [title, setTitle] = useState(tp?.title ?? proposal.guidance?.title ?? "");
  const [description, setDescription] = useState(tp?.expectedOutcome ?? proposal.body ?? "");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState(tp?.suggestedDueAt ? tp.suggestedDueAt.slice(0, 10) : "");
  const [existingTaskId, setExistingTaskId] = useState("");
  const [response, setResponse] = useState(
    language === "vi" ? "Nhóm đã tiếp nhận đề xuất và đưa vào kế hoạch thực hiện." : "The team accepted this proposal and scheduled the task.",
  );
  const receiptRef = useRef<{ sig: string; key: string }>({ sig: "", key: crypto.randomUUID() });

  const existingTasksQuery = useQuery({
    queryKey: ["project-workspace", projectId, "tasks-for-proposal-link"],
    queryFn: () => workspaceApi.tasks(projectId, { page: 1, pageSize: 50, sort: "updated" }),
    enabled: open && mode === "LINK",
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: async () => {
      const payload: Omit<AcceptMentorTaskProposalInput, "clientKey"> = {
        expectedVersion: proposal.version,
        mode,
        ...(mode === "CREATE"
          ? { title: title.trim(), description: description.trim(), priority, assigneeId, dueAt: dueDate ? `${dueDate}T00:00:00.000Z` : null }
          : { existingTaskId }),
        response: response.trim(),
      };
      const sig = JSON.stringify(payload);
      if (receiptRef.current.sig !== sig) {
        receiptRef.current = { sig, key: crypto.randomUUID() };
      }
      return mentorAccessApi.acceptTaskProposal(projectId, accessId, proposal.id, {
        ...payload,
        clientKey: receiptRef.current.key,
      });
    },
    onSuccess: async res => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["mentor-access"] }),
        cache.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        cache.invalidateQueries({ queryKey: ["project-workspace"] }),
      ]);
      onAccepted?.(res.taskId);
      onOpenChange(false);
    },
  });

  const canConfirm =
    !acceptMutation.isPending &&
    response.trim().length >= 3 &&
    (mode === "CREATE" ? title.trim().length >= 1 : Boolean(existingTaskId));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden bg-background" data-no-i18n>
        <div className="px-5 py-4 border-b border-border/80 space-y-1">
          <DialogTitle className="text-base font-bold">{t("mentorGuidance.acceptModalTitle")}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {t("mentorGuidance.acceptModalDesc")}
          </DialogDescription>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {acceptMutation.isError && <WorkspaceError error={acceptMutation.error} />}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("CREATE")}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                mode === "CREATE" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("mentorGuidance.acceptModeCreate")}
            </button>
            <button
              type="button"
              onClick={() => setMode("LINK")}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                mode === "LINK" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              {t("mentorGuidance.acceptModeLink")}
            </button>
          </div>

          {mode === "CREATE" ? (
            <div className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-foreground">{t("Task title")} *</span>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-foreground">{t("Description")}</span>
                <textarea
                  rows={3}
                  maxLength={10000}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-foreground">{t("Priority")}</span>
                <select
                  value={priority}
                  onChange={e => setPriority(e.target.value as typeof priority)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  {Object.entries(taskPriorities).map(([value, label]) => (
                    <option key={value} value={value}>{t(label)}</option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-foreground">{language === "vi" ? "Chọn công việc sẵn có *" : "Select existing task *"}</span>
              <select
                value={existingTaskId}
                onChange={e => setExistingTaskId(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">{language === "vi" ? "-- Chọn công việc --" : "-- Select a task --"}</option>
                {(existingTasksQuery.data?.items ?? []).filter(item => !item.link || item.link.kind === "MENTOR_FEEDBACK" && item.link.id === proposal.id).map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.status})
                  </option>
                ))}
              </select>
              <small className="block text-muted-foreground">{language === "vi" ? "Chọn công việc chưa có liên kết nghiên cứu. Người thực hiện và hạn hiện tại được giữ nguyên." : "Choose a task without an existing research link. Its assignee and deadline are retained."}</small>
            </label>
          )}

          {mode === "CREATE" && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border/60">
            <div>
              <WorkspacePeoplePicker
                projectId={projectId}
                value={assigneeId ? [assigneeId] : []}
                onChange={ids => setAssigneeId(ids[0] ?? null)}
              />
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-foreground">{t("Deadline, optional")}</span>
              <input
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
              {tp?.suggestedDueAt && (
                <small className="text-[11px] text-muted-foreground block">
                  {language === "vi" ? "Cố vấn đề xuất: " : "Mentor suggested: "}
                  {tp.suggestedDueAt.slice(0, 10)}
                </small>
              )}
            </label>
          </div>}

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-foreground">{t("mentorGuidance.acceptResponseLabel")} *</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={response}
              onChange={e => setResponse(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y"
            />
          </label>
        </div>

        <div className="px-5 py-3.5 border-t border-border/80 bg-muted/15 flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)} disabled={acceptMutation.isPending}>
            {t("Cancel")}
          </Button>
          <Button type="button" size="sm" disabled={!canConfirm} onClick={() => acceptMutation.mutate()} className="gap-1.5">
            {acceptMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t("mentorGuidance.acceptConfirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
