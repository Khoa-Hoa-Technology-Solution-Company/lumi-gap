import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IProject } from "@trend/shared-types";
import { CheckCircle2, ChevronDown, History, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { WorkspaceError, WorkspaceLoading } from "./workspace-common";

export function ProjectResearchCompletion({ project }: { project: IProject }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const tr = (v: string, en: string) => (vi ? v : en);
  const dateLocale = vi ? "vi-VN" : "en-US";
  const client = useQueryClient();
  const projectId = project._id;
  const readiness = useWorkspaceResource(projectId, "completion-readiness", () => researchOutcomesApi.getCompletionReadiness(projectId));
  const [action, setAction] = useState<"complete" | "reopen" | null>(null);
  const [baseline, setBaseline] = useState(project.version);
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());

  function begin(next: "complete" | "reopen") {
    mutation.reset();
    setBaseline(project.version);
    setClientKey(crypto.randomUUID());
    setAction(next);
  }

  const mutation = useMutation({
    mutationFn: async () => {
      if (action === "reopen") {
        await researchOutcomesApi.reopenProject(projectId);
      } else {
        await researchOutcomesApi.completeProject(projectId, {
          outcome: "COMPLETED",
          expectedVersion: baseline,
          clientKey,
        });
      }
    },
    onSuccess: async () => {
      const completedAction = action;
      setAction(null);
      toast.success(
        completedAction === "reopen"
          ? tr("Đã mở lại dự án", "Project reopened")
          : tr("Đã đánh dấu dự án hoàn thành", "Project marked as completed"),
      );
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
          heading: tr("Dự án đã hoàn thành", "Project marked as completed"),
          description: tr(
            "Phần triển khai nghiên cứu (bản thảo, tài liệu, sàng lọc, công việc) đang ở chế độ chỉ xem. Bạn vẫn có thể trao đổi nhóm, cập nhật Công bố/DOI, chốt CRediT, chỉnh Trang công khai hoặc mở lại dự án bất kỳ lúc nào.",
            "Active research work (manuscripts, literature, screening, tasks) is read-only. You can still use Team Chat, update Publications/DOI, finalize CRediT records, manage Public settings, or reopen the project at any time.",
          ),
        }
      : project.status === "ON_HOLD"
        ? {
            badge: tr("Đang tạm dừng", "Paused"),
            badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            heading: tr("Dự án đang tạm dừng", "Project is currently paused"),
            description: tr(
              "Mở lại để tiếp tục triển khai, hoặc đánh dấu hoàn thành nếu đề tài đã kết thúc.",
              "Reopen to continue working, or mark as completed if the research has concluded.",
            ),
          }
        : project.status === "ARCHIVED"
          ? {
              badge: tr("Đã lưu trữ", "Archived"),
              badgeClass: "border-border bg-muted/60 text-muted-foreground",
              heading: tr("Dự án đang ở chế độ lưu trữ chỉ đọc", "Project is archived (read-only)"),
              description: tr(
                "Khôi phục từ lưu trữ ở mục bên dưới nếu bạn cần tiếp tục hoặc đánh dấu hoàn thành.",
                "Restore the project from archive below if you need to continue or mark it as completed.",
              ),
            }
          : {
              badge: tr("Đang hoạt động", "Active"),
              badgeClass: "border-border bg-muted/50 text-muted-foreground",
              heading: tr("Đánh dấu hoàn thành nghiên cứu", "Mark research as completed"),
              description: tr(
                "Chuyển phần triển khai nghiên cứu (bản thảo, tài liệu, sàng lọc, công việc) sang chế độ chỉ xem. Bạn vẫn có thể trao đổi nhóm, cập nhật Công bố/DOI, chốt CRediT, chỉnh Trang công khai hoặc mở lại sau.",
                "Sets active research work (manuscripts, literature, screening, tasks) to read-only. You can still use Team Chat, update Publications/DOI, finalize CRediT records, manage Public settings, or reopen later.",
              ),
            };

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

          {readiness.data && !readiness.isError ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {needsReopen && (
                <Button type="button" variant="outline" className="shrink-0 gap-2" disabled={mutation.isPending} onClick={() => begin("reopen")}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {tr("Mở lại dự án", "Reopen project")}
                </Button>
              )}
              {canComplete && (
                <Button type="button" variant="outline" className="shrink-0 gap-2" disabled={mutation.isPending} onClick={() => begin("complete")}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {tr("Đánh dấu hoàn thành", "Mark as completed")}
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

        {!readiness.isError && history.length > 0 && (
          <details className="group bg-muted/10">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-muted-foreground hover:bg-muted/25 hover:text-foreground transition-colors">
              <span className="inline-flex items-center gap-2 min-w-0">
                <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tr(`Lịch sử hoàn tất (${history.length})`, `Completion history (${history.length})`)}</span>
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

      <Dialog
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setAction(null);
        }}
      >
        <DialogContent closeLabel={tr("Đóng", "Close")} data-no-i18n>
          <DialogHeader>
            <DialogTitle>
              {action === "reopen"
                ? tr("Mở lại dự án", "Reopen project")
                : tr("Đánh dấu dự án đã hoàn thành", "Mark project as completed")}
            </DialogTitle>
            <DialogDescription>
              {action === "reopen"
                ? tr(
                    "Dự án sẽ quay lại trạng thái Đang hoạt động. Lịch sử hoàn tất trước đó vẫn được lưu giữ.",
                    "The project will return to Active status. Previous completion history remains preserved.",
                  )
                : tr(
                    "Dự án sẽ chuyển sang Đã hoàn tất và gửi thông báo tới thành viên. Phần triển khai nghiên cứu (bản thảo, tài liệu, sàng lọc, công việc) sẽ chuyển sang chỉ xem; bạn vẫn có thể trao đổi nhóm, cập nhật Công bố/DOI, chốt CRediT, chỉnh Trang công khai hoặc mở lại bất kỳ lúc nào.",
                    "This sets the project to Completed and notifies active members. Active research work (manuscripts, literature, screening, tasks) becomes read-only; you can still use Team Chat, update Publications/DOI, finalize CRediT records, manage Public settings, or reopen at any time.",
                  )}
            </DialogDescription>
          </DialogHeader>

          {action === "complete" && warnings.length > 0 && (
            <div className="rounded-md border border-border/80 bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground space-y-1" role="note">
              <p className="font-medium text-foreground">
                {tr("Lưu ý (không chặn thao tác):", "Note (non-blocking):")}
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

          {mutation.isError && <WorkspaceError error={mutation.error} />}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setAction(null)}
            >
              {tr("Hủy", "Cancel")}
            </Button>
            <Button
              type="button"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending
                ? tr("Đang cập nhật…", "Updating…")
                : action === "reopen"
                  ? tr("Xác nhận mở lại", "Confirm reopening")
                  : tr("Xác nhận hoàn thành", "Confirm completion")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
