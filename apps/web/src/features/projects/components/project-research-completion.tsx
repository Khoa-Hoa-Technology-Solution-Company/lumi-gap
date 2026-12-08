import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IProject } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { useUnsavedWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";

export function ProjectResearchCompletion({ project }: { project: IProject }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const tr = (v: string, en: string) => vi ? v : en;
  const client = useQueryClient();
  const projectId = project._id;
  const readiness = useWorkspaceResource(projectId, "completion-readiness", () => researchOutcomesApi.getCompletionReadiness(projectId));
  const [action, setAction] = useState<"complete" | "reopen" | null>(null);
  const [outcome, setOutcome] = useState<"COMPLETED" | "ENDED_INCOMPLETE">("COMPLETED");
  const [summary, setSummary] = useState("");
  const [limitations, setLimitations] = useState("");
  const [baseline, setBaseline] = useState(project.version);
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  useUnsavedWorkspace(Boolean(action && (summary.trim() || limitations.trim())));
  function begin(next: typeof action) {
    setBaseline(project.version);
    setClientKey(crypto.randomUUID());
    setAction(next);
  }
  const mutation = useMutation({
    mutationFn: async () => {
      if (action === "reopen") await researchOutcomesApi.reopenProject(projectId, summary.trim());
      else await researchOutcomesApi.completeProject(projectId, {
        outcome, summary: summary.trim(), limitations: limitations.trim(), expectedVersion: baseline, clientKey,
      });
    },
    onSuccess: async () => {
      setAction(null);
      setSummary("");
      setLimitations("");
      await Promise.all([
        client.invalidateQueries({ predicate: query => query.queryKey[0] === "project" && query.queryKey.includes(projectId) }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        readiness.refetch(),
      ]);
    },
  });
  const history = readiness.data?.completionHistory ?? (readiness.data?.latestCompletionRecord ? [readiness.data.latestCompletionRecord] : []);
  const needsReopen = project.status === "COMPLETED" || project.status === "ON_HOLD";
  const canComplete = ["ACTIVE", "PLANNING", "ON_HOLD"].includes(project.status);
  const warnings = [
    { count: readiness.data?.incompleteTaskCount, text: tr("công việc chưa hoàn thành", "unfinished tasks") },
    { count: readiness.data?.pendingContributionCount, text: tr("đóng góp đang chờ xác nhận hoặc xử lý", "contributions awaiting review or resolution") },
    { count: readiness.data?.openIntegrityCaseCount, text: tr("vụ việc liêm chính đang mở", "open integrity cases") },
  ].filter(item => Boolean(item.count));
  function submit(event: FormEvent) {
    event.preventDefault();
    if (summary.trim().length >= 5 && !mutation.isPending) mutation.mutate();
  }
  return <section className="space-y-3 border-t border-border pt-4">
    <h4 className="font-semibold">{tr("Hoàn tất nghiên cứu", "Research completion")}</h4>
    {readiness.isLoading && <WorkspaceLoading />}
    {readiness.isError && <WorkspaceError error={readiness.error} retry={() => void readiness.refetch()} />}
    {!readiness.isError && history.map(record => <details key={record.id} className="text-sm">
      <summary className="cursor-pointer font-medium">
        {record.outcome === "ENDED_INCOMPLETE" ? tr("Kết thúc sớm", "Ended early") : record.outcome === "PAUSED" ? tr("Hồ sơ tạm dừng cũ", "Earlier pause record") : tr("Đã hoàn thành", "Completed")} · {new Date(record.recordedAt).toLocaleString(language)}
      </summary>
      <p className="pt-2 text-xs text-muted-foreground">{record.recordedBy.name}</p>
      <p className="whitespace-pre-wrap pt-1">{record.summary}</p>
      {record.limitations && <p className="whitespace-pre-wrap pt-1">{record.limitations}</p>}
      {record.reopenedAt && <p className="pt-1 text-xs text-muted-foreground">{tr("Đã mở lại", "Reopened")} · {new Date(record.reopenedAt).toLocaleString(language)} · {record.reopenReason}</p>}
    </details>)}
    {readiness.data && !readiness.isError && !action && <div className="flex flex-wrap gap-2">
      {canComplete && <Button type="button" size="sm" onClick={() => begin("complete")}>{tr("Ghi nhận hoàn tất", "Record completion")}</Button>}
      {needsReopen && <Button type="button" size="sm" variant="outline" onClick={() => begin("reopen")}>{tr("Mở lại dự án", "Reopen project")}</Button>}
    </div>}
    {action && <form className="space-y-3 border-y py-3" onSubmit={submit}>
      {action === "complete" && <>
        <label className="block space-y-1 text-sm"><span>{tr("Kết quả nghiên cứu", "Completion outcome")}</span>
          <select className="project-form-select w-full" value={outcome} onChange={event => setOutcome(event.target.value as typeof outcome)}>
            <option value="COMPLETED">{tr("Hoàn thành mục tiêu nghiên cứu", "Research objectives completed")}</option>
            <option value="ENDED_INCOMPLETE">{tr("Kết thúc sớm, chưa đạt đủ mục tiêu", "Ended before all objectives were met")}</option>
          </select>
        </label>
        {warnings.length > 0 && <ul className="space-y-1 text-sm text-muted-foreground" role="note">
          {warnings.map(item => <li key={item.text}>{item.count} {item.text}</li>)}
        </ul>}
      </>}
      <label className="block space-y-1 text-sm"><span>{action === "reopen" ? tr("Lý do mở lại", "Reason for reopening") : tr("Tổng kết nghiên cứu", "Research summary")}</span>
        <textarea className="project-form-textarea" required minLength={5} maxLength={action === "reopen" ? 2000 : 4000} value={summary} onChange={event => setSummary(event.target.value)} />
      </label>
      {action === "complete" && <label className="block space-y-1 text-sm"><span>{tr("Hạn chế và công việc còn lại", "Limitations and outstanding work")}</span>
        <textarea className="project-form-textarea" maxLength={4000} value={limitations} onChange={event => setLimitations(event.target.value)} />
      </label>}
      {mutation.isError && <WorkspaceError error={mutation.error} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={() => { setAction(null); setSummary(""); setLimitations(""); }}>{tr("Hủy", "Cancel")}</Button>
        <Button type="submit" disabled={summary.trim().length < 5 || mutation.isPending}>
          {action === "reopen" ? tr("Xác nhận mở lại", "Confirm reopening") : tr("Xác nhận hoàn tất", "Confirm completion")}
        </Button>
      </div>
    </form>}
  </section>;
}
