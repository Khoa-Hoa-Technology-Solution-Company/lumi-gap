import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  MentorGuidanceIntent,
  ProgressEvidenceRef,
  ProgressIncludedSections,
  ProgressMetricsCounts,
  ProgressPeriodPreset,
} from "@trend/shared-types";
import { Calendar, CheckCircle2, Eye, FileText, Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { WorkspaceError } from "./workspace-common";

interface ProgressDraftState {
  title: string;
  preset: ProgressPeriodPreset;
  customFrom: string;
  customTo: string;
  completed: string;
  difficulties: string;
  questions: string;
  nextSteps: string;
  responseRequested: boolean;
  includeMetrics: boolean;
  selectedAccessIds: string[];
  evidenceShareIdsByAccess: Record<string, string[]>;
}

const defaultDraft = (): ProgressDraftState => ({
  title: "",
  preset: "SINCE_LAST",
  customFrom: new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10),
  customTo: new Date().toISOString().slice(0, 10),
  completed: "",
  difficulties: "",
  questions: "",
  nextSteps: "",
  responseRequested: true,
  includeMetrics: true,
  selectedAccessIds: [],
  evidenceShareIdsByAccess: {},
});

const draftStorageKey = (projectId: string) => `lumigap:research-progress-draft:${projectId}`;

function readStoredDraft(projectId: string): ProgressDraftState {
  try {
    const raw = sessionStorage.getItem(draftStorageKey(projectId));
    if (!raw) return defaultDraft();
    const parsed = JSON.parse(raw) as Partial<ProgressDraftState>;
    return { ...defaultDraft(), ...parsed };
  } catch {
    return defaultDraft();
  }
}

function MetricRow({ label, period, cumulative }: { label: string; period: string | number; cumulative: string | number }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50 last:border-b-0 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <div className="flex items-center gap-4 tabular-nums">
        <span className="font-semibold text-foreground min-w-[3.25rem] text-right">{period}</span>
        <span className="text-muted-foreground min-w-[3.25rem] text-right">{cumulative}</span>
      </div>
    </div>
  );
}

export function ProgressMetricsTable({
  inPeriod,
  cumulative,
  t,
}: {
  inPeriod: ProgressMetricsCounts;
  cumulative: ProgressMetricsCounts;
  t: (key: string) => string;
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-muted/20 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3 pb-1.5 mb-1 border-b border-border/70 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        <span>{t("mentorGuidance.metricsHeading")}</span>
        <div className="flex items-center gap-4">
          <span className="min-w-[3.25rem] text-right text-foreground">{t("mentorGuidance.inPeriod")}</span>
          <span className="min-w-[3.25rem] text-right">{t("mentorGuidance.cumulative")}</span>
        </div>
      </div>
      <MetricRow label={t("mentorGuidance.metricTasksDone")} period={inPeriod.tasksCompleted} cumulative={cumulative.tasksCompleted} />
      <MetricRow label={t("mentorGuidance.metricTasksBlocked")} period={inPeriod.tasksBlocked} cumulative={cumulative.tasksBlocked} />
      <MetricRow
        label={t("mentorGuidance.metricMilestones")}
        period={inPeriod.milestonesCompleted}
        cumulative={`${cumulative.milestonesCompleted}/${cumulative.milestonesTotal}`}
      />
      <MetricRow
        label={t("mentorGuidance.metricScreening")}
        period={`${inPeriod.papersScreened}/${inPeriod.papersIncluded}`}
        cumulative={`${cumulative.papersScreened}/${cumulative.papersIncluded}`}
      />
      <MetricRow label={t("mentorGuidance.metricEvidence")} period={inPeriod.evidenceCount} cumulative={cumulative.evidenceCount} />
      <MetricRow label={t("mentorGuidance.metricGaps")} period={inPeriod.gapsCount} cumulative={cumulative.gapsCount} />
      <MetricRow label={t("mentorGuidance.metricManuscript")} period={inPeriod.manuscriptUpdates} cumulative={cumulative.manuscriptUpdates} />
    </div>
  );
}

export function ResearchProgressUpdateDialog({
  projectId,
  open,
  onOpenChange,
  defaultAccessId,
  onSent,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultAccessId?: string;
  onSent?: (sent: Array<{ accessId: string; feedbackId: string }>) => void;
}) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [draft, setDraft] = useState<ProgressDraftState>(() => readStoredDraft(projectId));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sentResult, setSentResult] = useState<Array<{ accessId: string; mentorName: string; feedbackId: string }> | null>(null);
  const clientKeysRef = useRef<{ signature: string; keys: Record<string, string> }>({ signature: "", keys: {} });

  const workspaceQuery = useQuery({
    queryKey: ["mentor-access", "progress-composer", projectId],
    queryFn: () => mentorAccessApi.workspace(projectId, 1, true),
    enabled: open,
    retry: false,
  });

  const eligibleMentors = useMemo(
    () =>
      (workspaceQuery.data?.policies ?? []).filter(
        p => p.policy.effective && p.policy.permissions.includes("MENTOR_CHAT"),
      ),
    [workspaceQuery.data],
  );

  // Sync default recipient selection when dialog opens and eligible mentors load.
  useEffect(() => {
    if (!open || !eligibleMentors.length) return;
    setDraft(prev => {
      const validExisting = prev.selectedAccessIds.filter(id => eligibleMentors.some(m => m.policy.id === id));
      if (validExisting.length > 0) return validExisting.length === prev.selectedAccessIds.length ? prev : { ...prev, selectedAccessIds: validExisting };
      const initial = defaultAccessId && eligibleMentors.some(m => m.policy.id === defaultAccessId)
        ? [defaultAccessId]
        : [eligibleMentors[0]!.policy.id];
      return { ...prev, selectedAccessIds: initial };
    });
  }, [open, eligibleMentors, defaultAccessId]);

  // Persist local draft safely across accidental closes/reloads.
  useEffect(() => {
    if (!open || sentResult) return;
    try {
      sessionStorage.setItem(draftStorageKey(projectId), JSON.stringify(draft));
    } catch {
      /* Ignore storage quota errors */
    }
  }, [projectId, draft, open, sentResult]);

  const primaryAccessId = draft.selectedAccessIds[0] ?? eligibleMentors[0]?.policy.id;
  const customFromIso = draft.preset === "CUSTOM" && draft.customFrom ? `${draft.customFrom}T00:00:00.000Z` : undefined;
  const customToIso = draft.preset === "CUSTOM" && draft.customTo ? `${draft.customTo}T23:59:59.999Z` : undefined;
  const validCustomRange = draft.preset !== "CUSTOM" || Boolean(customFromIso && customToIso && Date.parse(customFromIso) <= Date.parse(customToIso));

  const metricsQuery = useQuery({
    queryKey: ["mentor-access", "progress-metrics", projectId, draft.preset, customFromIso ?? "", customToIso ?? "", primaryAccessId ?? ""],
    queryFn: () =>
      mentorAccessApi.progressMetrics(projectId, {
        preset: draft.preset,
        ...(customFromIso ? { from: customFromIso } : {}),
        ...(customToIso ? { to: customToIso } : {}),
        ...(primaryAccessId ? { accessId: primaryAccessId } : {}),
      }),
    enabled: open && validCustomRange && Boolean(eligibleMentors.length),
    retry: false,
  });

  const hasContent = Boolean(
    draft.completed.trim() || draft.difficulties.trim() || draft.questions.trim() || draft.nextSteps.trim(),
  );
  const canSubmit =
    !sending &&
    !workspaceQuery.data?.readOnly &&
    draft.title.trim().length >= 3 &&
    hasContent &&
    draft.selectedAccessIds.length > 0 &&
    validCustomRange;

  const presets: Array<{ value: ProgressPeriodPreset; label: string }> = [
    { value: "SINCE_LAST", label: t("mentorGuidance.periodSinceLast") },
    { value: "7D", label: t("mentorGuidance.period7d") },
    { value: "14D", label: t("mentorGuidance.period14d") },
    { value: "30D", label: t("mentorGuidance.period30d") },
    { value: "CUSTOM", label: t("mentorGuidance.periodCustom") },
  ];

  const toggleMentor = (accessId: string) => {
    setDraft(prev => {
      const exists = prev.selectedAccessIds.includes(accessId);
      const next = exists ? prev.selectedAccessIds.filter(id => id !== accessId) : [...prev.selectedAccessIds, accessId];
      return { ...prev, selectedAccessIds: next };
    });
  };

  const toggleEvidenceForAccess = (accessId: string, shareId: string) => {
    setDraft(prev => {
      const list = prev.evidenceShareIdsByAccess[accessId] ?? [];
      const next = list.includes(shareId) ? list.filter(id => id !== shareId) : [...list, shareId];
      return { ...prev, evidenceShareIdsByAccess: { ...prev.evidenceShareIdsByAccess, [accessId]: next } };
    });
  };

  const buildPayloadBody = () => {
    const sections = [
      draft.completed.trim() ? `${t("mentorGuidance.completed")}: ${draft.completed.trim()}` : "",
      draft.difficulties.trim() ? `${t("mentorGuidance.difficulties")}: ${draft.difficulties.trim()}` : "",
      draft.questions.trim() ? `${t("mentorGuidance.questions")}: ${draft.questions.trim()}` : "",
      draft.nextSteps.trim() ? `${t("mentorGuidance.nextSteps")}: ${draft.nextSteps.trim()}` : "",
    ].filter(Boolean);
    return [draft.title.trim(), ...sections].join("\n\n");
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSending(true);
    setError(null);
    const bodyText = buildPayloadBody();
    const includedSections: ProgressIncludedSections = {
      metrics: draft.includeMetrics,
      tasks: draft.includeMetrics,
      milestones: draft.includeMetrics,
      screening: draft.includeMetrics,
      evidence: draft.includeMetrics,
      gaps: draft.includeMetrics,
      manuscripts: draft.includeMetrics,
    };
    const signature = JSON.stringify({
      title: draft.title.trim(),
      preset: draft.preset,
      customFromIso,
      customToIso,
      completed: draft.completed.trim(),
      difficulties: draft.difficulties.trim(),
      questions: draft.questions.trim(),
      nextSteps: draft.nextSteps.trim(),
      responseRequested: draft.responseRequested,
      includedSections,
      evidenceShareIdsByAccess: draft.evidenceShareIdsByAccess,
    });
    if (clientKeysRef.current.signature !== signature) {
      clientKeysRef.current = { signature, keys: {} };
    }

    const delivered: Array<{ accessId: string; mentorName: string; feedbackId: string }> = [];
    try {
      for (const accessId of draft.selectedAccessIds) {
        const mentorEntry = eligibleMentors.find(m => m.policy.id === accessId);
        if (!mentorEntry) continue;
        if (!clientKeysRef.current.keys[accessId]) {
          clientKeysRef.current.keys[accessId] = crypto.randomUUID();
        }
        const selectedShareIds = draft.evidenceShareIdsByAccess[accessId] ?? [];
        const evidenceRefs: ProgressEvidenceRef[] = selectedShareIds
          .map(shareId => mentorEntry.shares.find(s => s.id === shareId && !s.revokedAt))
          .filter((share): share is NonNullable<typeof share> => Boolean(share))
          .map(share => ({ kind: "SHARE", id: share.resourceId, label: share.title, shareId: share.id }));

        const guidance: MentorGuidanceIntent = {
          type: "CHECK_IN",
          title: draft.title.trim(),
          responseRequested: draft.responseRequested,
          checkIn: {
            completed: draft.completed.trim(),
            difficulties: draft.difficulties.trim(),
            questions: draft.questions.trim(),
            nextSteps: draft.nextSteps.trim(),
            period: {
              preset: draft.preset,
              ...(customFromIso ? { from: customFromIso } : {}),
              ...(customToIso ? { to: customToIso } : {}),
            },
            includedSections,
            ...(evidenceRefs.length ? { evidenceRefs } : {}),
          },
        };
        const res = await mentorAccessApi.comment(projectId, accessId, {
          kind: "MESSAGE",
          body: bodyText,
          shareId: null,
          clientKey: clientKeysRef.current.keys[accessId],
          guidance,
        });
        delivered.push({ accessId, mentorName: mentorEntry.mentorName, feedbackId: res.id });
      }
      try {
        sessionStorage.removeItem(draftStorageKey(projectId));
      } catch {
        /* ignore */
      }
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["mentor-access"] }),
        cache.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        cache.invalidateQueries({ queryKey: ["project-workspace"] }),
      ]);
      setSentResult(delivered);
      onSent?.(delivered.map(d => ({ accessId: d.accessId, feedbackId: d.feedbackId })));
    } catch (err) {
      setError(err);
    } finally {
      setSending(false);
    }
  };

  const resetAndClose = () => {
    if (sentResult) {
      setSentResult(null);
      setDraft(defaultDraft());
      setPreviewOpen(false);
    }
    onOpenChange(false);
  };

  const fmtDate = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleDateString(language === "vi" ? "vi-VN" : "en-US") : "—";

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) resetAndClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden bg-background" data-no-i18n>
        <div className="px-6 py-4 border-b border-border/80 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 pr-6">
            <DialogTitle className="text-lg font-bold">{t("mentorGuidance.progressTitle")}</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {t("mentorGuidance.progressSubtitle")}
            </DialogDescription>
          </div>
          {!sentResult && eligibleMentors.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant={previewOpen ? "secondary" : "outline"}
              className="h-8 text-xs shrink-0 gap-1.5"
              onClick={() => setPreviewOpen(v => !v)}
            >
              <Eye className="h-3.5 w-3.5" />
              {t("mentorGuidance.previewLabel")}
            </Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {workspaceQuery.isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t("mentorGuidance.loading")}</span>
            </div>
          ) : sentResult ? (
            <div className="py-6 space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/25 p-4">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-foreground">
                    {language === "vi" ? "Đã gửi báo cáo tiến độ nghiên cứu" : "Research progress update sent"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {language === "vi"
                      ? "Bản chụp số liệu và nội dung đã được lưu cố định cho từng cố vấn nhận."
                      : "An immutable snapshot of metrics and progress content has been saved per mentor."}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {sentResult.map(item => (
                  <div key={item.feedbackId} className="flex items-center justify-between gap-3 rounded-lg border border-border/80 px-3.5 py-2.5 text-sm">
                    <span className="font-medium text-foreground">{item.mentorName}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => {
                        resetAndClose();
                        navigate(`/projects/${projectId}?tab=chat&channel=mentors&guidance=1&mentorAccess=${item.accessId}&feedback=${item.feedbackId}`);
                      }}
                    >
                      {language === "vi" ? "Mở báo cáo vừa gửi" : "Open sent report"}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : eligibleMentors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-5 text-sm text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">
                {language === "vi" ? "Chưa có cố vấn nào đang bật kênh trao đổi hướng dẫn." : "No active mentor currently has guidance messaging enabled."}
              </p>
              <p className="text-xs">
                {language === "vi"
                  ? "Hãy kiểm tra mục Cố vấn học thuật để mời hoặc bật quyền trao đổi với cố vấn."
                  : "Check Academic Support to invite a mentor or enable guidance messaging."}
              </p>
            </div>
          ) : previewOpen ? (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                <span>{t("mentorGuidance.selectMentorHint")}</span>
              </p>
              {draft.selectedAccessIds.map(accessId => {
                const mentor = eligibleMentors.find(m => m.policy.id === accessId);
                if (!mentor) return null;
                const shares = (draft.evidenceShareIdsByAccess[accessId] ?? [])
                  .map(sid => mentor.shares.find(s => s.id === sid && !s.revokedAt))
                  .filter(Boolean);
                return (
                  <article key={accessId} className="rounded-xl border border-border/80 p-4 space-y-3 bg-background">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <div>
                        <p className="text-xs text-muted-foreground">{t("mentorGuidance.recipient")}: <strong className="text-foreground">{mentor.mentorName}</strong></p>
                        <h4 className="text-sm font-bold text-foreground mt-0.5">{draft.title.trim() || "—"}</h4>
                      </div>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        {draft.responseRequested ? t("mentorGuidance.requestMentorResponse") : (language === "vi" ? "Chỉ cập nhật thông tin" : "Informational only")}
                      </span>
                    </div>
                    {metricsQuery.data && (
                      <p className="text-xs text-muted-foreground">
                        {t("mentorGuidance.periodLabel")}: {fmtDate(metricsQuery.data.period.from)} – {fmtDate(metricsQuery.data.period.to)}
                      </p>
                    )}
                    {draft.includeMetrics && metricsQuery.data && (
                      <ProgressMetricsTable inPeriod={metricsQuery.data.inPeriod} cumulative={metricsQuery.data.cumulative} t={t} />
                    )}
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {draft.completed.trim() && <div><dt className="font-semibold text-muted-foreground mb-0.5">{t("mentorGuidance.completed")}</dt><dd className="whitespace-pre-wrap text-foreground">{draft.completed.trim()}</dd></div>}
                      {draft.difficulties.trim() && <div><dt className="font-semibold text-muted-foreground mb-0.5">{t("mentorGuidance.difficulties")}</dt><dd className="whitespace-pre-wrap text-foreground">{draft.difficulties.trim()}</dd></div>}
                      {draft.questions.trim() && <div><dt className="font-semibold text-muted-foreground mb-0.5">{t("mentorGuidance.questions")}</dt><dd className="whitespace-pre-wrap text-foreground">{draft.questions.trim()}</dd></div>}
                      {draft.nextSteps.trim() && <div><dt className="font-semibold text-muted-foreground mb-0.5">{t("mentorGuidance.nextSteps")}</dt><dd className="whitespace-pre-wrap text-foreground">{draft.nextSteps.trim()}</dd></div>}
                    </dl>
                    {shares.length > 0 && (
                      <div className="pt-2 border-t border-border/60 text-xs">
                        <span className="font-semibold text-muted-foreground block mb-1">{t("mentorGuidance.evidenceAttach")}:</span>
                        <ul className="list-disc pl-4 space-y-0.5 text-foreground">
                          {shares.map(s => <li key={s!.id}>{s!.title}</li>)}
                        </ul>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <>
              {Boolean(error) && <WorkspaceError error={error} />}

              {/* Recipients & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <label className="sm:col-span-7 block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">{t("mentorGuidance.topic")} *</span>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={draft.title}
                    onChange={e => setDraft(d => ({ ...d, title: e.target.value }))}
                    placeholder={language === "vi" ? "Ví dụ: Cập nhật tiến độ sàng lọc tài liệu tuần 4" : "e.g., Week 4 screening & evidence update"}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <div className="sm:col-span-5 space-y-1.5">
                  <span className="text-xs font-semibold text-foreground block">{t("mentorGuidance.recipientsLabel")} *</span>
                  <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/20 p-2">
                    {eligibleMentors.map(m => (
                      <label key={m.policy.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.selectedAccessIds.includes(m.policy.id)}
                          onChange={() => toggleMentor(m.policy.id)}
                          className="rounded border-input accent-primary"
                        />
                        <span className="font-medium text-foreground truncate">{m.mentorName}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* Reporting Period */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("mentorGuidance.periodLabel")}
                  </span>
                  {metricsQuery.data && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {fmtDate(metricsQuery.data.period.from)} – {fmtDate(metricsQuery.data.period.to)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map(p => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setDraft(d => ({ ...d, preset: p.value }))}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        draft.preset === p.value
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-muted-foreground border-border hover:text-foreground"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {draft.preset === "CUSTOM" && (
                  <div className="grid grid-cols-2 gap-3 max-w-md">
                    <label className="text-xs space-y-1">
                      <span className="text-muted-foreground">{t("mentorGuidance.periodFrom")}</span>
                      <input
                        type="date"
                        value={draft.customFrom}
                        onChange={e => setDraft(d => ({ ...d, customFrom: e.target.value }))}
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="text-muted-foreground">{t("mentorGuidance.periodTo")}</span>
                      <input
                        type="date"
                        value={draft.customTo}
                        onChange={e => setDraft(d => ({ ...d, customTo: e.target.value }))}
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Auto-computed canonical project metrics */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.includeMetrics}
                      onChange={e => setDraft(d => ({ ...d, includeMetrics: e.target.checked }))}
                      className="rounded border-input accent-primary"
                    />
                    <span>{t("mentorGuidance.includeMetrics")}</span>
                  </label>
                  <span className="text-[11px] text-muted-foreground">{t("mentorGuidance.metricsHint")}</span>
                </div>
                {draft.includeMetrics && (
                  metricsQuery.isLoading ? (
                    <div className="rounded-xl border border-border/60 p-4 text-xs text-muted-foreground flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{language === "vi" ? "Đang tính số liệu từ dự án…" : "Calculating project metrics…"}</span>
                    </div>
                  ) : metricsQuery.data ? (
                    <ProgressMetricsTable
                      inPeriod={metricsQuery.data.inPeriod}
                      cumulative={metricsQuery.data.cumulative}
                      t={t}
                    />
                  ) : null
                )}
              </div>

              {/* 4 structured progress sections */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-foreground">{t("mentorGuidance.completed")}</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.completed}
                    onChange={e => setDraft(d => ({ ...d, completed: e.target.value }))}
                    placeholder={language === "vi" ? "Kết quả cụ thể nhóm đã hoàn thành trong kỳ..." : "Concrete outputs completed in this period..."}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-foreground">{t("mentorGuidance.difficulties")}</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.difficulties}
                    onChange={e => setDraft(d => ({ ...d, difficulties: e.target.value }))}
                    placeholder={language === "vi" ? "Điểm nghẽn phương pháp, dữ liệu hoặc tiến độ..." : "Methodological, data, or schedule blockers..."}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-foreground">{t("mentorGuidance.questions")}</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.questions}
                    onChange={e => setDraft(d => ({ ...d, questions: e.target.value }))}
                    placeholder={language === "vi" ? "Nội dung nhóm cần thầy/cô góp ý cụ thể..." : "Specific questions where mentor feedback is needed..."}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-foreground">{t("mentorGuidance.nextSteps")}</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.nextSteps}
                    onChange={e => setDraft(d => ({ ...d, nextSteps: e.target.value }))}
                    placeholder={language === "vi" ? "Kế hoạch ưu tiên trong giai đoạn tới..." : "Planned next milestones and focus..."}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
              </div>

              {/* Per-mentor already-shared evidence picker */}
              {draft.selectedAccessIds.some(aid => (eligibleMentors.find(m => m.policy.id === aid)?.shares.filter(s => !s.revokedAt).length ?? 0) > 0) && (
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("mentorGuidance.evidenceAttach")}
                  </span>
                  <div className="space-y-2">
                    {draft.selectedAccessIds.map(aid => {
                      const mentor = eligibleMentors.find(m => m.policy.id === aid);
                      const activeShares = mentor?.shares.filter(s => !s.revokedAt) ?? [];
                      if (!mentor || activeShares.length === 0) return null;
                      return (
                        <div key={aid} className="rounded-lg border border-border/70 bg-muted/15 p-2.5 space-y-1.5">
                          {draft.selectedAccessIds.length > 1 && (
                            <p className="text-[11px] font-semibold text-muted-foreground">{mentor.mentorName}</p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {activeShares.slice(0, 12).map(share => {
                              const checked = (draft.evidenceShareIdsByAccess[aid] ?? []).includes(share.id);
                              return (
                                <label key={share.id} className="inline-flex items-center gap-1.5 text-xs bg-background border border-border/80 rounded-md px-2 py-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleEvidenceForAccess(aid, share.id)}
                                    className="accent-primary"
                                  />
                                  <span className="max-w-[200px] truncate">{share.title}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Response expectation toggle */}
              <label className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/20 px-3.5 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.responseRequested}
                  onChange={e => setDraft(d => ({ ...d, responseRequested: e.target.checked }))}
                  className="mt-0.5 accent-primary"
                />
                <span className="space-y-0.5 text-xs">
                  <strong className="block text-foreground">{t("mentorGuidance.requestMentorResponse")}</strong>
                  <span className="text-muted-foreground">{t("mentorGuidance.informationalHint")}</span>
                </span>
              </label>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-border/80 bg-muted/15 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-muted-foreground">
            {sentResult
              ? ""
              : language === "vi"
                ? "Bản nháp được lưu cục bộ trên trình duyệt, không tự động gửi."
                : "Draft is saved locally and never sent automatically."}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={resetAndClose} disabled={sending}>
              {sentResult ? (language === "vi" ? "Đóng" : "Close") : (language === "vi" ? "Hủy" : "Cancel")}
            </Button>
            {!sentResult && eligibleMentors.length > 0 && (
              <Button type="button" size="sm" disabled={!canSubmit} onClick={handleSubmit} className="gap-1.5">
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {sending ? t("mentorGuidance.sending") : t("mentorGuidance.progressCta")}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
