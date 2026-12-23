import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IProject } from "@trend/shared-types";
import { CheckCircle2, ChevronDown, History, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { useUnsavedWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";

export function ProjectResearchCompletion({ project }: { project: IProject }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const tr = (v: string, en: string) => vi ? v : en;
  const dateLocale = vi ? "vi-VN" : "en-US";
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
  const latestRecord = history[0];
  const needsReopen = project.status === "COMPLETED" || project.status === "ON_HOLD";
  const canComplete = ["ACTIVE", "PLANNING", "ON_HOLD"].includes(project.status);
  const warnings = [
    { count: readiness.data?.incompleteTaskCount, text: tr("công việc chưa hoàn thành", "unfinished tasks") },
    { count: readiness.data?.pendingContributionCount, text: tr("đóng góp đang chờ xác nhận hoặc xử lý", "contributions awaiting review or resolution") },
    { count: readiness.data?.openIntegrityCaseCount, text: tr("vụ việc liêm chính đang mở", "open integrity cases") },
  ].filter(item => Boolean(item.count));

  const statusMeta =
    project.status === "COMPLETED"
      ? {
          badge: tr("Đã hoàn tất", "Completed"),
          badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          heading: tr("Dự án đã ghi nhận hoàn tất", "Project marked as completed"),
          description: tr(
            "Bạn vẫn có thể cập nhật kết quả công bố, chốt đóng góp CRediT hoặc mở lại dự án bất kỳ lúc nào.",
            "You can still update publication status, finalize CRediT contributions, or reopen the project at any time.",
          ),
        }
      : project.status === "ON_HOLD"
        ? {
            badge: tr("Đang tạm dừng", "Paused"),
            badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            heading: tr("Dự án đang tạm dừng", "Project is currently paused"),
            description: tr(
              "Mở lại để tiếp tục triển khai, hoặc ghi nhận hoàn tất kèm bản tổng kết nếu đề tài đã kết thúc.",
              "Reopen to continue working, or record completion with a summary if the research has concluded.",
            ),
          }
        : project.status === "ARCHIVED"
          ? {
              badge: tr("Đã lưu trữ", "Archived"),
              badgeClass: "border-border bg-muted/60 text-muted-foreground",
              heading: tr("Dự án đang ở chế độ lưu trữ chỉ đọc", "Project is archived (read-only)"),
              description: tr(
                "Khôi phục từ lưu trữ ở mục bên dưới nếu bạn cần tiếp tục hoặc ghi nhận hoàn tất nghiên cứu.",
                "Restore the project from archive below if you need to continue or record research completion.",
              ),
            }
          : {
              badge: tr("Đang hoạt động", "Active"),
              badgeClass: "border-border bg-muted/50 text-muted-foreground",
              heading: tr("Ghi nhận hoàn tất nghiên cứu", "Record research completion"),
              description: tr(
                "Đánh dấu đề tài đã hoàn thành (hoặc kết thúc sớm) kèm bản tổng kết. Không khóa dự án — bạn vẫn có thể cập nhật công bố, CRediT hoặc mở lại sau.",
                "Mark the study as completed (or ended early) with a brief summary. Does not lock the workspace — you can still update publications, CRediT records, or reopen later.",
              ),
            };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (summary.trim().length >= 5 && !mutation.isPending) mutation.mutate();
  }

  return (
    <section className="space-y-2" aria-labelledby="project-research-completion-heading">
      <h4 id="project-research-completion-heading" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {tr("Hoàn tất nghiên cứu", "Research completion")}
      </h4>

      <div className="divide-y divide-border/70 rounded-lg border border-border/70 bg-background">
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="max-w-prose space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">{statusMeta.heading}</p>
              <Badge variant="outline" className={`h-5 px-2 text-[11px] font-medium ${statusMeta.badgeClass}`}>
                {statusMeta.badge}
              </Badge>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">{statusMeta.description}</p>
          </div>

          {readiness.data && !readiness.isError && !action ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {needsReopen && (
                <Button type="button" variant="outline" className="shrink-0 gap-2" onClick={() => begin("reopen")}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {tr("Mở lại dự án", "Reopen project")}
                </Button>
              )}
              {canComplete && (
                <Button type="button" variant="outline" className="shrink-0 gap-2" onClick={() => begin("complete")}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {tr("Ghi nhận hoàn tất", "Record completion")}
                </Button>
              )}
            </div>
          ) : null}
        </div>

        {readiness.isLoading && (
          <div className="p-4">
            <WorkspaceLoading />
          </div>
        )}

        {readiness.isError && (
          <div className="p-4">
            <WorkspaceError error={readiness.error} retry={() => void readiness.refetch()} />
          </div>
        )}

        {action && (
          <form className="space-y-3.5 bg-muted/15 p-4" onSubmit={submit}>
            {action === "complete" && (
              <>
                <label className="block space-y-1.5 text-sm">
                  <span className="text-xs font-medium text-foreground">{tr("Kết quả nghiên cứu", "Completion outcome")}</span>
                  <select
                    className="project-form-select w-full"
                    value={outcome}
                    onChange={event => setOutcome(event.target.value as typeof outcome)}
                  >
                    <option value="COMPLETED">{tr("Hoàn thành mục tiêu nghiên cứu", "Research objectives completed")}</option>
                    <option value="ENDED_INCOMPLETE">{tr("Kết thúc sớm, chưa đạt đủ mục tiêu", "Ended before all objectives were met")}</option>
                  </select>
                </label>

                {warnings.length > 0 && (
                  <div className="rounded-md border border-border/80 bg-background px-3.5 py-2.5 text-xs text-muted-foreground space-y-1" role="note">
                    <p className="font-medium text-foreground">
                      {tr("Lưu ý trước khi ghi nhận (không chặn thao tác):", "Notes before recording (non-blocking):")}
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {warnings.map(item => (
                        <li key={item.text}>
                          <span className="font-medium tabular-nums text-foreground">{item.count}</span> {item.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            <label className="block space-y-1.5 text-sm">
              <span className="text-xs font-medium text-foreground">
                {action === "reopen" ? tr("Lý do mở lại dự án *", "Reason for reopening *") : tr("Tổng kết nghiên cứu *", "Research summary *")}
              </span>
              <textarea
                className="project-form-textarea min-h-[84px]"
                required
                minLength={5}
                maxLength={action === "reopen" ? 2000 : 4000}
                placeholder={
                  action === "reopen"
                    ? tr("VD: Tiếp tục bổ sung thực nghiệm theo góp ý phản biện...", "e.g. Adding follow-up experiments based on reviewer feedback...")
                    : tr("Tóm tắt kết quả chính hoặc lý do kết thúc đề tài (tối thiểu 5 ký tự)...", "Summarize the main outcomes or reason for concluding (min 5 characters)...")
                }
                value={summary}
                onChange={event => setSummary(event.target.value)}
              />
            </label>

            {action === "complete" && (
              <label className="block space-y-1.5 text-sm">
                <span className="text-xs font-medium text-foreground">
                  {tr("Hạn chế và công việc còn lại (tùy chọn)", "Limitations and outstanding work (optional)")}
                </span>
                <textarea
                  className="project-form-textarea min-h-[72px]"
                  maxLength={4000}
                  placeholder={tr("VD: Cỡ mẫu còn nhỏ, dự kiến mở rộng trong giai đoạn sau...", "e.g. Limited sample size, planned for follow-up study...")}
                  value={limitations}
                  onChange={event => setLimitations(event.target.value)}
                />
              </label>
            )}

            {mutation.isError && <WorkspaceError error={mutation.error} />}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => {
                  setAction(null);
                  setSummary("");
                  setLimitations("");
                }}
              >
                {tr("Hủy", "Cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={summary.trim().length < 5 || mutation.isPending}>
                {action === "reopen" ? tr("Xác nhận mở lại", "Confirm reopening") : tr("Xác nhận hoàn tất", "Confirm completion")}
              </Button>
            </div>
          </form>
        )}

        {!readiness.isError && history.length > 0 && (
          <details className="group bg-muted/10">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-muted-foreground hover:bg-muted/25 hover:text-foreground transition-colors">
              <span className="inline-flex items-center gap-2 min-w-0">
                <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tr(`Lịch sử ghi nhận hoàn tất (${history.length})`, `Completion history (${history.length})`)}</span>
                {latestRecord ? (
                  <span className="hidden truncate font-normal text-muted-foreground sm:inline">
                    · {tr("Gần nhất:", "Latest:")} {new Date(latestRecord.recordedAt).toLocaleDateString(dateLocale)}
                    {latestRecord.reopenedAt ? ` (${tr("đã mở lại", "reopened")})` : ""}
                  </span>
                ) : null}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="divide-y divide-border/60 border-t border-border/60 bg-background px-4 py-1 text-xs">
              {history.map(record => (
                <li key={record.id} className="space-y-1 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {record.outcome === "ENDED_INCOMPLETE"
                        ? tr("Kết thúc sớm", "Ended early")
                        : record.outcome === "PAUSED"
                          ? tr("Hồ sơ tạm dừng cũ", "Earlier pause record")
                          : tr("Đã hoàn thành", "Completed")}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {record.recordedBy.name} · {new Date(record.recordedAt).toLocaleString(dateLocale)}
                    </span>
                  </div>
                  {record.summary && <p className="whitespace-pre-wrap text-foreground/85 leading-5">{record.summary}</p>}
                  {record.limitations && (
                    <p className="whitespace-pre-wrap text-muted-foreground leading-5">
                      <span className="font-medium text-foreground/80">{tr("Hạn chế:", "Limitations:")}</span> {record.limitations}
                    </p>
                  )}
                  {record.reopenedAt && (
                    <p className="text-muted-foreground">
                      {tr("Đã mở lại", "Reopened")} · {new Date(record.reopenedAt).toLocaleString(dateLocale)}
                      {record.reopenReason ? ` — ${record.reopenReason}` : ""}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
