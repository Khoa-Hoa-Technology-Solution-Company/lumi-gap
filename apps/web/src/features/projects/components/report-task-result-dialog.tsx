import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { mentorAccessApi } from "../api/mentor-access.api";
import { WorkspaceError } from "./workspace-common";

type Props = {
  projectId: string;
  accessId: string;
  feedbackId: string;
  taskId: string;
  taskTitle: string;
  mentorName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted?: () => void;
};

export function ReportTaskResultDialog(props: Props) {
  const actorId = useAuthStore(state => state.user?.id);
  const key = actorId ? `lumigap:mentor-task-result:${actorId}:${props.projectId}:${props.accessId}:${props.feedbackId}:${props.taskId}` : undefined;
  return <ResultForm key={key} {...props} draftKey={key} />;
}

function ResultForm({
  projectId,
  accessId,
  feedbackId,
  taskId,
  taskTitle,
  mentorName,
  open,
  onOpenChange,
  onSubmitted,
  draftKey,
}: Props & { draftKey?: string }) {
  const { t, language } = useI18n();
  const cache = useQueryClient();
  const [initial] = useState(() => {
    try { return draftKey ? JSON.parse(sessionStorage.getItem(draftKey) ?? "{}") as Record<string, unknown> : {}; } catch { return {}; }
  });
  const [summary, setSummary] = useState(typeof initial?.summary === "string" ? initial.summary.slice(0, 4000) : "");
  const [limitations, setLimitations] = useState(typeof initial?.limitations === "string" ? initial.limitations.slice(0, 1000) : "");
  const [evidenceShareId, setEvidenceShareId] = useState(typeof initial?.evidenceShareId === "string" ? initial.evidenceShareId : "");
  useEffect(() => {
    if (!draftKey) return;
    try {
      if (summary || limitations || evidenceShareId) sessionStorage.setItem(draftKey, JSON.stringify({ summary, limitations, evidenceShareId }));
      else sessionStorage.removeItem(draftKey);
    } catch { /* The current draft stays in memory. */ }
  }, [draftKey, summary, limitations, evidenceShareId]);
  const receiptRef = useRef<{ sig: string; key: string }>({ sig: "", key: crypto.randomUUID() });

  const accessQuery = useQuery({
    queryKey: ["mentor-access", "task-result-shares", projectId, accessId],
    queryFn: () => mentorAccessApi.workspace(projectId, 1, false, accessId),
    enabled: open,
    retry: false,
  });

  const activeShares = (accessQuery.data?.policies.find(p => p.policy.id === accessId)?.shares ?? []).filter(s => !s.revokedAt);
  const unavailableEvidence = Boolean(evidenceShareId && !activeShares.some(share => share.id === evidenceShareId));

  const submitMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        taskId,
        summary: summary.trim(),
        evidenceShareId: evidenceShareId || null,
        ...(limitations.trim() ? { limitations: limitations.trim() } : {}),
      };
      const sig = JSON.stringify(payload);
      if (receiptRef.current.sig !== sig) {
        receiptRef.current = { sig, key: crypto.randomUUID() };
      }
      return mentorAccessApi.reportTaskResult(projectId, accessId, feedbackId, {
        ...payload,
        clientKey: receiptRef.current.key,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["mentor-access"] }),
        cache.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        cache.invalidateQueries({ queryKey: ["project-workspace"] }),
      ]);
      setSummary("");
      setLimitations("");
      setEvidenceShareId("");
      if (draftKey) try { sessionStorage.removeItem(draftKey); } catch { /* Optional draft recovery. */ }
      onSubmitted?.();
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={next => { if (!submitMutation.isPending) onOpenChange(next); }}>
      <DialogContent className="max-h-[90dvh] max-w-md space-y-4 overflow-y-auto bg-background" data-no-i18n>
        <div className="space-y-1">
          <DialogTitle className="text-base font-bold">{t("mentorGuidance.sendResultToMentor")}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {taskTitle} · {t("mentorGuidance.recipient")}: <strong>{mentorName}</strong>
          </DialogDescription>
        </div>

        <div className="rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-xs text-muted-foreground flex items-start gap-2">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
          <span>{t("mentorGuidance.resultStatusNotice")}</span>
        </div>

        {submitMutation.isError && <WorkspaceError error={submitMutation.error} />}

        <label className="block space-y-1.5 text-xs">
          <span className="font-semibold text-foreground">{t("mentorGuidance.resultSummaryLabel")} *</span>
          <textarea
            rows={4}
            maxLength={4000}
            value={summary}
            onChange={e => setSummary(e.target.value)}
            placeholder={language === "vi" ? "Tóm tắt kết quả đã làm, dữ liệu/bằng chứng thu được hoặc điểm cần cố vấn góp ý thêm..." : "Summarize completed outputs, evidence collected, or points for mentor feedback..."}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </label>

        <label className="block space-y-1.5 text-xs">
          <span className="font-semibold text-foreground">{language === "vi" ? "Hạn chế hoặc vấn đề còn lại (tùy chọn)" : "Limitations or open issues (optional)"}</span>
          <textarea rows={2} maxLength={1000} value={limitations} onChange={event => setLimitations(event.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </label>

        {(activeShares.length > 0 || unavailableEvidence) && (
          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-foreground">{t("mentorGuidance.resultEvidenceLabel")}</span>
            <select
              value={evidenceShareId}
              onChange={e => setEvidenceShareId(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">{language === "vi" ? "-- Không đính kèm --" : "-- None --"}</option>
              {unavailableEvidence && <option value={evidenceShareId} disabled>{t("mentorGuidance.unavailableArtifact")}</option>}
              {activeShares.map(s => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </label>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitMutation.isPending}>
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={submitMutation.isPending || summary.trim().length < 3 || unavailableEvidence}
            onClick={() => submitMutation.mutate()}
            className="gap-1.5"
          >
            {submitMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {t("mentorGuidance.sendResultToMentor")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
