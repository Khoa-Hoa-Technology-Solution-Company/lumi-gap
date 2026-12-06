import { useEffect, useMemo, useRef, useState } from "react";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useNavigate } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  MentorGuidanceIntent,
  MentorPermission,
  MentorResourceKind,
  ProgressEvidenceRef,
  ProgressIncludedSections,
  ProgressMetricsCounts,
  ProgressMetricsPreview,
  ProgressPeriodPreset,
} from "@trend/shared-types";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  X,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { mentorAccessApi } from "../api/mentor-access.api";
import { WorkspaceError } from "./workspace-common";

const VIEW_PERMISSION: Record<MentorResourceKind, MentorPermission> = {
  OVERVIEW: "OVERVIEW_VIEW",
  PAPER: "PAPERS_VIEW",
  GAP: "GAPS_VIEW",
  TASK: "TASKS_VIEW",
  MILESTONE: "TASKS_VIEW",
  MANUSCRIPT: "MANUSCRIPTS_VIEW",
  SUBMISSION: "SUBMISSIONS_VIEW",
  CONTRIBUTION: "CONTRIBUTIONS_VIEW",
};

export function canMentorReadShare(
  permissions: readonly MentorPermission[],
  share: { kind: MentorResourceKind; accessMode?: "VIEW" | "COMMENT" | null; revokedAt?: string | null },
): boolean {
  if (share.revokedAt) return false;
  if (share.kind === "PAPER" && (share.accessMode === "VIEW" || share.accessMode === "COMMENT")) return true;
  return permissions.includes(VIEW_PERMISSION[share.kind]);
}

function localDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function localDayBoundaryIso(ymd: string, boundary: "start" | "end"): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = boundary === "start"
    ? new Date(year, month, day, 0, 0, 0, 0)
    : new Date(year, month, day, 23, 59, 59, 999);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function formatShortPeriodRange(fromIso?: string | null, toIso?: string | null, language = "vi"): string {
  if (!fromIso || !toIso) return "";
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "";

  const sameDay =
    from.getFullYear() === to.getFullYear() &&
    from.getMonth() === to.getMonth() &&
    from.getDate() === to.getDate();
  const sameYear = from.getFullYear() === to.getFullYear();

  if (language === "vi") {
    const pad = (n: number) => String(n).padStart(2, "0");
    const toFull = `${pad(to.getDate())}/${pad(to.getMonth() + 1)}/${to.getFullYear()}`;
    if (sameDay) return toFull;
    const fromPart = sameYear
      ? `${pad(from.getDate())}/${pad(from.getMonth() + 1)}`
      : `${pad(from.getDate())}/${pad(from.getMonth() + 1)}/${from.getFullYear()}`;
    return `${fromPart} – ${toFull}`;
  }

  const toFull = to.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (sameDay) return toFull;
  const fromPart = from.toLocaleDateString("en-US", sameYear
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" });
  return `${fromPart} – ${toFull}`;
}

export function buildAutoProgressTitle(
  fromIso: string | null | undefined,
  toIso: string | null | undefined,
  language = "vi",
): string {
  const range = formatShortPeriodRange(fromIso, toIso, language);
  if (range) {
    return language === "vi" ? `Báo cáo tiến độ ${range}` : `Progress update ${range}`;
  }
  const todayRange = formatShortPeriodRange(new Date().toISOString(), new Date().toISOString(), language);
  return language === "vi" ? `Báo cáo tiến độ ${todayRange}` : `Progress update ${todayRange}`;
}

function mentorInitials(name?: string): string {
  const clean = (name ?? "").replace(/\([^)]*\)/g, "").replace(/\b(TS|ThS|GS|PGS|Dr|Prof)\b\.?/gi, "").trim() || name || "";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toLocaleUpperCase("vi-VN");
  return parts[0]?.slice(0, 2).toLocaleUpperCase("vi-VN") || "CV";
}

interface ProgressDraftState {
  customTitle: string;
  editingTitle: boolean;
  preset: ProgressPeriodPreset;
  customFrom: string;
  customTo: string;
  completed: string;
  blockersAndQuestions: string;
  nextSteps: string;
  responseRequested: boolean;
  includeMetrics: boolean;
  selectedAccessIds: string[];
  evidenceShareIdsByAccess: Record<string, string[]>;
}

const defaultDraft = (): ProgressDraftState => ({
  customTitle: "",
  editingTitle: false,
  preset: "SINCE_LAST",
  customFrom: localDateInputValue(new Date(Date.now() - 14 * 86_400_000)),
  customTo: localDateInputValue(new Date()),
  completed: "",
  blockersAndQuestions: "",
  nextSteps: "",
  responseRequested: false,
  includeMetrics: false,
  selectedAccessIds: [],
  evidenceShareIdsByAccess: {},
});

function readStoredDraft(key?: string): ProgressDraftState {
  try {
    const raw = key ? sessionStorage.getItem(key) : null;
    if (!raw) return defaultDraft();
    const parsed = JSON.parse(raw) as Partial<ProgressDraftState>;
    const base = defaultDraft();
    return {
      ...base,
      ...parsed,
      customTitle: typeof parsed.customTitle === "string" ? parsed.customTitle.slice(0, 160) : "",
      editingTitle: parsed.editingTitle === true && Boolean(parsed.customTitle?.trim()),
      completed: typeof parsed.completed === "string" ? parsed.completed.slice(0, 1000) : "",
      blockersAndQuestions: typeof parsed.blockersAndQuestions === "string" ? parsed.blockersAndQuestions.slice(0, 1000) : "",
      nextSteps: typeof parsed.nextSteps === "string" ? parsed.nextSteps.slice(0, 1000) : "",
      responseRequested: parsed.responseRequested === true,
      includeMetrics: parsed.includeMetrics === true,
      selectedAccessIds: Array.isArray(parsed.selectedAccessIds) ? parsed.selectedAccessIds.filter(v => typeof v === "string") : [],
      evidenceShareIdsByAccess:
        parsed.evidenceShareIdsByAccess && typeof parsed.evidenceShareIdsByAccess === "object"
          ? parsed.evidenceShareIdsByAccess
          : {},
    };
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
    <div className="rounded-lg border border-border/75 bg-muted/20 px-3.5 py-2.5">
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

export interface CompactMetricItem {
  key: string;
  label: string;
  value: string | number;
  emphasis?: "default" | "warning";
  active: boolean;
}

export function selectHighlightMetrics(
  inPeriod: ProgressMetricsCounts,
  cumulative: ProgressMetricsCounts,
  t: (key: string) => string,
): CompactMetricItem[] {
  const candidates: CompactMetricItem[] = [
    {
      key: "screening",
      label: t("mentorGuidance.metricScreening"),
      value: `${inPeriod.papersScreened}/${inPeriod.papersIncluded}`,
      active: inPeriod.papersScreened > 0 || inPeriod.papersIncluded > 0 || cumulative.papersTotal > 0,
    },
    {
      key: "tasksDone",
      label: t("mentorGuidance.metricTasksDone"),
      value: inPeriod.tasksCompleted,
      active: inPeriod.tasksCompleted > 0 || cumulative.tasksCompleted > 0 || cumulative.tasksInProgress > 0,
    },
    ...(inPeriod.tasksBlocked > 0 || cumulative.tasksBlocked > 0
      ? [{
          key: "tasksBlocked",
          label: t("mentorGuidance.metricTasksBlocked"),
          value: inPeriod.tasksBlocked > 0 ? inPeriod.tasksBlocked : cumulative.tasksBlocked,
          emphasis: "warning" as const,
          active: true,
        }]
      : []),
    {
      key: "evidence",
      label: t("mentorGuidance.metricEvidence"),
      value: inPeriod.evidenceCount,
      active: inPeriod.evidenceCount > 0 || cumulative.evidenceCount > 0,
    },
    {
      key: "gaps",
      label: t("mentorGuidance.metricGaps"),
      value: inPeriod.gapsCount,
      active: inPeriod.gapsCount > 0 || cumulative.gapsCount > 0,
    },
    {
      key: "manuscript",
      label: t("mentorGuidance.metricManuscript"),
      value: inPeriod.manuscriptUpdates,
      active: inPeriod.manuscriptUpdates > 0 || cumulative.manuscriptUpdates > 0,
    },
    {
      key: "milestones",
      label: t("mentorGuidance.metricMilestones"),
      value: `${inPeriod.milestonesCompleted}/${cumulative.milestonesTotal}`,
      active: inPeriod.milestonesCompleted > 0 || cumulative.milestonesTotal > 0,
    },
  ];

  // Prioritize items with current activity or blockers first, keeping 0 values visible when relevant.
  const prioritized = [
    ...candidates.filter(item => item.emphasis === "warning"),
    ...candidates.filter(item => item.emphasis !== "warning" && item.active),
    ...candidates.filter(item => item.emphasis !== "warning" && !item.active),
  ];

  const seen = new Set<string>();
  const picked: CompactMetricItem[] = [];
  for (const item of prioritized) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    picked.push(item);
    if (picked.length === 4) break;
  }
  return picked;
}

export function ProgressMetricsSummary({
  inPeriod,
  cumulative,
  t,
  language,
  variant = "snapshot",
  computedAt,
  provenanceNote,
}: {
  inPeriod: ProgressMetricsCounts;
  cumulative: ProgressMetricsCounts;
  t: (key: string) => string;
  language: string;
  variant?: "preview" | "snapshot";
  computedAt?: string;
  provenanceNote?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const vi = language === "vi";
  const highlights = useMemo(() => selectHighlightMetrics(inPeriod, cumulative, t), [inPeriod, cumulative, t]);

  return (
    <div className="rounded-lg border border-border/75 bg-muted/15 px-3.5 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          {variant === "preview"
            ? (vi ? "Tóm tắt số liệu trong kỳ (xem trước)" : "In-period metrics preview")
            : (vi ? "Số liệu dự án tại thời điểm gửi" : "Project metrics snapshot")}
        </span>
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {expanded
            ? (vi ? "Thu gọn số liệu" : "Hide details")
            : (vi ? "Xem chi tiết số liệu" : "View detailed metrics")}
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {highlights.map(item => (
          <div key={item.key} className="rounded-md border border-border/60 bg-background px-2.5 py-2">
            <p className="text-[11px] text-muted-foreground truncate">{item.label}</p>
            <p className={`text-sm font-semibold tabular-nums mt-0.5 ${item.emphasis === "warning" ? "text-amber-700 dark:text-amber-400" : "text-foreground"}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {expanded && <ProgressMetricsTable inPeriod={inPeriod} cumulative={cumulative} t={t} />}

      <p className="text-[11px] text-muted-foreground leading-relaxed">
        {variant === "preview"
          ? (vi
              ? "Số liệu xem trước tính từ dữ liệu hiện tại của dự án. Khi gửi, hệ thống sẽ lưu bản chụp cố định."
              : "Preview calculated from current project data. An immutable snapshot is saved on send.")
          : (vi
              ? `Bản chụp cố định lúc gửi${computedAt ? ` (${new Date(computedAt).toLocaleString("vi-VN")})` : ""}; không thay đổi theo số liệu hiện tại.${provenanceNote ? ` ${provenanceNote}` : ""}`
              : `Immutable snapshot captured at send time${computedAt ? ` (${new Date(computedAt).toLocaleString("en-US")})` : ""}; current project numbers may have changed.${provenanceNote ? ` ${provenanceNote}` : ""}`)}
      </p>
    </div>
  );
}

interface RecipientDeliveryResult {
  accessId: string;
  mentorName: string;
  status: "sent" | "failed";
  feedbackId?: string;
  error?: unknown;
}

type ProgressDialogProps = {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultAccessId?: string;
  onSent?: (sent: Array<{ accessId: string; feedbackId: string }>) => void;
};

export function ResearchProgressUpdateDialog(props: ProgressDialogProps) {
  const actorId = useAuthStore(state => state.user?.id);
  const scope = props.defaultAccessId ? `mentor:${props.defaultAccessId}` : "project";
  const key = actorId ? `lumigap:research-progress-draft:v2:${actorId}:${props.projectId}:${scope}` : undefined;
  return <ProgressDialog key={`${key ?? "anon"}:${props.defaultAccessId ?? ""}`} {...props} draftKey={key} actorId={actorId} />;
}

function ProgressDialog({
  projectId,
  open,
  onOpenChange,
  defaultAccessId,
  onSent,
  draftKey,
  actorId,
}: ProgressDialogProps & { draftKey?: string; actorId?: string }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const navigate = useNavigate();
  const cache = useQueryClient();

  const [draft, setDraft] = useState<ProgressDraftState>(() => readStoredDraft(draftKey));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [evidencePickerOpen, setEvidencePickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [deliveryResults, setDeliveryResults] = useState<RecipientDeliveryResult[] | null>(null);
  const clientKeysRef = useRef<{ signature: string; keys: Record<string, string> }>({ signature: "", keys: {} });

  const workspaceQuery = useQuery({
    queryKey: ["mentor-access", actorId, "progress-composer", projectId],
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

  // Respect explicit mentor context (`defaultAccessId`): never let an old draft override it.
  // From project scope, pick a single mentor by default (never auto-select all mentors).
  useEffect(() => {
    if (!open || !eligibleMentors.length) return;
    setDraft(prev => {
      if (defaultAccessId && eligibleMentors.some(m => m.policy.id === defaultAccessId)) {
        if (prev.selectedAccessIds.length === 1 && prev.selectedAccessIds[0] === defaultAccessId) return prev;
        return { ...prev, selectedAccessIds: [defaultAccessId] };
      }
      const validExisting = prev.selectedAccessIds.filter(id => eligibleMentors.some(m => m.policy.id === id));
      if (validExisting.length > 0) {
        return validExisting.length === prev.selectedAccessIds.length ? prev : { ...prev, selectedAccessIds: validExisting };
      }
      return { ...prev, selectedAccessIds: [eligibleMentors[0]!.policy.id] };
    });
  }, [open, eligibleMentors, defaultAccessId]);

  // Persist local draft safely scoped by actor + project + mentor context.
  useEffect(() => {
    if (!draftKey || !open || deliveryResults?.every(r => r.status === "sent")) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      /* Ignore storage quota errors */
    }
  }, [draftKey, draft, open, deliveryResults]);

  const customFromIso = draft.preset === "CUSTOM" ? localDayBoundaryIso(draft.customFrom, "start") : undefined;
  const customToIso = draft.preset === "CUSTOM" ? localDayBoundaryIso(draft.customTo, "end") : undefined;
  const validCustomRange =
    draft.preset !== "CUSTOM" ||
    Boolean(customFromIso && customToIso && Date.parse(customFromIso) <= Date.parse(customToIso));

  // Query each selected recipient's accurate period & metrics preview independently.
  const activeAccessIds = draft.selectedAccessIds.filter(id => eligibleMentors.some(m => m.policy.id === id));
  const metricsQueries = useQueries({
    queries: activeAccessIds.map(accessId => ({
      queryKey: ["mentor-access", actorId, "progress-metrics", projectId, draft.preset, customFromIso ?? "", customToIso ?? "", accessId],
      queryFn: () =>
        mentorAccessApi.progressMetrics(projectId, {
          preset: draft.preset,
          ...(customFromIso ? { from: customFromIso } : {}),
          ...(customToIso ? { to: customToIso } : {}),
          accessId,
        }),
      enabled: open && validCustomRange && Boolean(eligibleMentors.length),
      retry: false,
    })),
  });

  const metricsByAccess = useMemo(() => {
    const map = new Map<string, { data?: ProgressMetricsPreview; isLoading: boolean; isError: boolean }>();
    activeAccessIds.forEach((accessId, idx) => {
      const q = metricsQueries[idx];
      map.set(accessId, { data: q?.data, isLoading: Boolean(q?.isLoading), isError: Boolean(q?.isError) });
    });
    return map;
  }, [activeAccessIds, metricsQueries]);

  const primaryAccessId = activeAccessIds[0];
  const primaryMetrics = primaryAccessId ? metricsByAccess.get(primaryAccessId)?.data : undefined;

  // Detect if multiple selected mentors have different reporting windows (common with SINCE_LAST).
  const hasDistinctRecipientPeriods = useMemo(() => {
    if (activeAccessIds.length <= 1) return false;
    const ranges = new Set(
      activeAccessIds
        .map(id => {
          const p = metricsByAccess.get(id)?.data?.period;
          return p ? formatShortPeriodRange(p.from, p.to, language) : "";
        })
        .filter(Boolean),
    );
    return ranges.size > 1;
  }, [activeAccessIds, metricsByAccess, language]);

  const fallbackWindow = useMemo(() => {
    const now = new Date();
    if (draft.preset === "CUSTOM" && customFromIso && customToIso) {
      return { from: customFromIso, to: customToIso };
    }
    const days = draft.preset === "7D" ? 7 : draft.preset === "14D" ? 14 : draft.preset === "30D" ? 30 : 0;
    if (days > 0) {
      return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: now.toISOString() };
    }
    return { from: now.toISOString(), to: now.toISOString() };
  }, [draft.preset, customFromIso, customToIso]);

  const autoTitleForAccess = (accessId?: string) => {
    const m = accessId ? metricsByAccess.get(accessId)?.data : primaryMetrics;
    const fromIso = m?.period.from ?? fallbackWindow.from;
    const toIso = m?.period.to ?? fallbackWindow.to;
    return buildAutoProgressTitle(fromIso, toIso, language);
  };

  const resolvedTitleForAccess = (accessId?: string) => {
    const custom = draft.customTitle.trim();
    return custom.length >= 3 ? custom : autoTitleForAccess(accessId);
  };

  const displayAutoTitle = autoTitleForAccess(primaryAccessId);
  const displayEffectiveTitle = draft.customTitle.trim() || displayAutoTitle;

  const readableSharesByAccess = useMemo(() => {
    const map = new Map<string, typeof eligibleMentors[number]["shares"]>();
    for (const mentor of eligibleMentors) {
      map.set(
        mentor.policy.id,
        mentor.shares.filter(share => canMentorReadShare(mentor.policy.permissions, share)),
      );
    }
    return map;
  }, [eligibleMentors]);

  const totalSelectedEvidenceCount = useMemo(
    () =>
      activeAccessIds.reduce((sum, aid) => {
        const readableIds = new Set((readableSharesByAccess.get(aid) ?? []).map(s => s.id));
        const selected = (draft.evidenceShareIdsByAccess[aid] ?? []).filter(id => readableIds.has(id));
        return sum + selected.length;
      }, 0),
    [activeAccessIds, readableSharesByAccess, draft.evidenceShareIdsByAccess],
  );

  const staleEvidence = activeAccessIds.some(aid => {
    const readableIds = new Set((readableSharesByAccess.get(aid) ?? []).map(s => s.id));
    return (draft.evidenceShareIdsByAccess[aid] ?? []).some(shareId => !readableIds.has(shareId));
  });

  const hasContent = Boolean(
    draft.completed.trim() || draft.blockersAndQuestions.trim() || draft.nextSteps.trim(),
  );
  const titleValid = !draft.customTitle.trim() || draft.customTitle.trim().length >= 3;
  const canSubmit =
    !sending &&
    !workspaceQuery.data?.readOnly &&
    titleValid &&
    hasContent &&
    activeAccessIds.length > 0 &&
    validCustomRange &&
    !staleEvidence &&
    !workspaceQuery.isError;

  const isLockedToMentorContext = Boolean(defaultAccessId && eligibleMentors.some(m => m.policy.id === defaultAccessId));
  const showMentorSelector = !isLockedToMentorContext && eligibleMentors.length > 1;
  const singleRecipientMentor = activeAccessIds.length === 1
    ? eligibleMentors.find(m => m.policy.id === activeAccessIds[0])
    : undefined;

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

  const buildPayloadBody = (title: string) => {
    const sections = [
      draft.completed.trim() ? `${vi ? "Kết quả đạt được" : "Outcomes achieved"}: ${draft.completed.trim()}` : "",
      draft.blockersAndQuestions.trim()
        ? `${vi ? "Khó khăn & nội dung cần góp ý" : "Challenges & feedback needed"}: ${draft.blockersAndQuestions.trim()}`
        : "",
      draft.nextSteps.trim() ? `${vi ? "Kế hoạch tiếp theo" : "Next steps"}: ${draft.nextSteps.trim()}` : "",
    ].filter(Boolean);
    return [title, ...sections].join("\n\n");
  };

  const sendToRecipients = async (targetAccessIds: string[], existingResults: RecipientDeliveryResult[] = []) => {
    setSending(true);
    setError(null);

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
      customTitle: draft.customTitle.trim(),
      preset: draft.preset,
      customFromIso,
      customToIso,
      completed: draft.completed.trim(),
      blockersAndQuestions: draft.blockersAndQuestions.trim(),
      nextSteps: draft.nextSteps.trim(),
      responseRequested: draft.responseRequested,
      includedSections,
      evidenceShareIdsByAccess: draft.evidenceShareIdsByAccess,
    });
    if (clientKeysRef.current.signature !== signature) {
      clientKeysRef.current = { signature, keys: {} };
    }

    const resultMap = new Map<string, RecipientDeliveryResult>(existingResults.map(r => [r.accessId, r]));

    for (const accessId of targetAccessIds) {
      if (resultMap.get(accessId)?.status === "sent") continue;
      const mentorEntry = eligibleMentors.find(m => m.policy.id === accessId);
      if (!mentorEntry) continue;

      if (!clientKeysRef.current.keys[accessId]) {
        clientKeysRef.current.keys[accessId] = crypto.randomUUID();
      }

      const readableShares = readableSharesByAccess.get(accessId) ?? [];
      const selectedShareIds = draft.evidenceShareIdsByAccess[accessId] ?? [];
      const evidenceRefs: ProgressEvidenceRef[] = selectedShareIds
        .map(shareId => readableShares.find(s => s.id === shareId))
        .filter((share): share is NonNullable<typeof share> => Boolean(share))
        .map(share => ({ kind: "SHARE", id: share.resourceId, label: share.title, shareId: share.id }));

      const reportTitle = resolvedTitleForAccess(accessId).slice(0, 160);
      const bodyText = buildPayloadBody(reportTitle);

      // Map merged field cleanly to `difficulties` without duplicating text into `questions`.
      const guidance: MentorGuidanceIntent = {
        type: "CHECK_IN",
        title: reportTitle,
        responseRequested: draft.responseRequested,
        checkIn: {
          completed: draft.completed.trim(),
          difficulties: draft.blockersAndQuestions.trim(),
          questions: "",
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

      try {
        const res = await mentorAccessApi.comment(projectId, accessId, {
          kind: "MESSAGE",
          body: bodyText,
          shareId: null,
          clientKey: clientKeysRef.current.keys[accessId],
          guidance,
        });
        resultMap.set(accessId, {
          accessId,
          mentorName: mentorEntry.mentorName,
          status: "sent",
          feedbackId: res.id,
        });
      } catch (err) {
        resultMap.set(accessId, {
          accessId,
          mentorName: mentorEntry.mentorName,
          status: "failed",
          error: err,
        });
      }
    }

    const finalResults = activeAccessIds
      .map(id => resultMap.get(id))
      .filter((r): r is RecipientDeliveryResult => Boolean(r));

    const succeeded = finalResults.filter(r => r.status === "sent" && r.feedbackId);
    const failed = finalResults.filter(r => r.status === "failed");

    if (succeeded.length > 0) {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["mentor-access"] }),
        cache.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        cache.invalidateQueries({ queryKey: ["project-workspace"] }),
      ]);
      onSent?.(succeeded.map(d => ({ accessId: d.accessId, feedbackId: d.feedbackId! })));
    }

    if (failed.length === 0) {
      try {
        if (draftKey) sessionStorage.removeItem(draftKey);
      } catch {
        /* ignore */
      }
      setDeliveryResults(finalResults);
    } else if (succeeded.length === 0 && finalResults.length === 1) {
      // Single-mentor failure: keep form open with error banner so the user can fix or retry directly.
      setError(failed[0]!.error);
      setDeliveryResults(null);
    } else {
      // Multi-mentor partial or full failure: show per-recipient delivery summary with targeted retry.
      setDeliveryResults(finalResults);
    }

    setSending(false);
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    await sendToRecipients(activeAccessIds);
  };

  const handleRetryFailed = async () => {
    if (!deliveryResults || sending) return;
    const failedIds = deliveryResults.filter(r => r.status === "failed").map(r => r.accessId);
    if (!failedIds.length) return;
    await sendToRecipients(failedIds, deliveryResults);
  };

  const resetAndClose = () => {
    if (deliveryResults?.every(r => r.status === "sent")) {
      setDeliveryResults(null);
      setDraft(defaultDraft());
      setPreviewOpen(false);
      setEvidencePickerOpen(false);
    } else if (deliveryResults) {
      setDeliveryResults(null);
    }
    setError(null);
    onOpenChange(false);
  };

  const allSent = Boolean(deliveryResults && deliveryResults.length > 0 && deliveryResults.every(r => r.status === "sent"));
  const hasFailedDeliveries = Boolean(deliveryResults?.some(r => r.status === "failed"));
  const showResponseReminder = Boolean(draft.blockersAndQuestions.trim() && !draft.responseRequested);

  const anyReadableSharesAvailable = activeAccessIds.some(aid => (readableSharesByAccess.get(aid)?.length ?? 0) > 0);

  return (
    <Dialog open={open} onOpenChange={v => { if (!v && !sending) resetAndClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden bg-background" data-no-i18n>
        <div className="px-6 py-4 border-b border-border/80 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0 pr-6">
            <DialogTitle className="text-base font-bold text-foreground">
              {vi ? "Gửi cập nhật tiến độ" : "Send progress update"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {vi ? "Chia sẻ ngắn gọn kết quả, khó khăn và kế hoạch nghiên cứu với cố vấn." : "Share outcomes, blockers, and next steps with your mentor."}
            </DialogDescription>
          </div>
          {!deliveryResults && eligibleMentors.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant={previewOpen ? "secondary" : "ghost"}
              className="h-8 text-xs shrink-0 gap-1.5 mr-6"
              onClick={() => setPreviewOpen(v => !v)}
            >
              <Eye className="h-3.5 w-3.5" />
              {previewOpen ? (vi ? "Quay lại chỉnh sửa" : "Back to edit") : (vi ? "Xem trước" : "Preview")}
            </Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {workspaceQuery.isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t("mentorGuidance.loading")}</span>
            </div>
          ) : deliveryResults ? (
            <div className="py-3 space-y-4">
              {allSent ? (
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/25 p-4">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold text-foreground">
                      {vi ? "Đã gửi cập nhật tiến độ" : "Progress update sent"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {draft.includeMetrics
                        ? (vi ? "Nội dung và bản chụp số liệu tại thời điểm gửi đã được lưu." : "Your update and an immutable metrics snapshot have been saved.")
                        : (vi ? "Nội dung cập nhật đã được gửi tới cố vấn." : "Your progress update has been delivered to your mentor.")}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/25 p-4">
                  <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold text-foreground">
                      {vi ? "Một số cố vấn chưa nhận được báo cáo" : "Some recipients could not receive the update"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {vi
                        ? "Cố vấn đã nhận thành công sẽ không bị gửi trùng khi bạn thử lại phần thất bại."
                        : "Already delivered updates will not be duplicated when you retry failed recipients."}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {deliveryResults.map(item => (
                  <div key={item.accessId} className="rounded-lg border border-border/80 px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-foreground truncate">{item.mentorName}</span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            item.status === "sent"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          {item.status === "sent" ? (vi ? "Đã gửi" : "Sent") : (vi ? "Thất bại" : "Failed")}
                        </span>
                      </div>
                      {item.status === "sent" && item.feedbackId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs shrink-0"
                          onClick={() => {
                            resetAndClose();
                            navigate(
                              `/projects/${projectId}?tab=chat&channel=mentors&guidance=1&guidanceSection=progress&mentorAccess=${item.accessId}&feedback=${item.feedbackId}`,
                            );
                          }}
                        >
                          {vi ? "Mở báo cáo" : "Open report"}
                        </Button>
                      )}
                    </div>
                    {item.status === "failed" && Boolean(item.error) && <WorkspaceError error={item.error} />}
                  </div>
                ))}
              </div>
            </div>
          ) : eligibleMentors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-5 text-sm text-muted-foreground space-y-1.5">
              <p className="font-medium text-foreground">
                {vi ? "Chưa có cố vấn nào đang bật kênh trao đổi hướng dẫn." : "No active mentor currently has guidance messaging enabled."}
              </p>
              <p className="text-xs">
                {vi
                  ? "Kiểm tra mục Cố vấn học thuật để mời hoặc bật quyền trao đổi."
                  : "Check Academic Support to invite a mentor or enable guidance messaging."}
              </p>
            </div>
          ) : previewOpen ? (
            <div className="space-y-4">
              {activeAccessIds.map(accessId => {
                const mentor = eligibleMentors.find(m => m.policy.id === accessId);
                if (!mentor) return null;
                const readableShares = readableSharesByAccess.get(accessId) ?? [];
                const shares = (draft.evidenceShareIdsByAccess[accessId] ?? [])
                  .map(sid => readableShares.find(s => s.id === sid))
                  .filter(Boolean);
                const recipientMetrics = metricsByAccess.get(accessId)?.data;
                const periodText = recipientMetrics
                  ? formatShortPeriodRange(recipientMetrics.period.from, recipientMetrics.period.to, language)
                  : formatShortPeriodRange(fallbackWindow.from, fallbackWindow.to, language);
                const recipientTitle = resolvedTitleForAccess(accessId);

                return (
                  <article key={accessId} className="rounded-xl border border-border/80 p-4 space-y-3 bg-background">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-2.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs text-muted-foreground">
                          {t("mentorGuidance.recipient")}: <strong className="text-foreground">{mentor.mentorName}</strong>
                        </p>
                        <h4 className="text-sm font-bold text-foreground">{recipientTitle}</h4>
                        {periodText && (
                          <p className="text-xs text-muted-foreground inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            <span>{periodText}</span>
                            {draft.preset === "SINCE_LAST" && recipientMetrics && !recipientMetrics.lastCheckInAt && (
                              <span>· {vi ? "Tính từ khi bắt đầu dự án" : "Since project start"}</span>
                            )}
                          </p>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          draft.responseRequested
                            ? "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {draft.responseRequested
                          ? (vi ? "Cần cố vấn phản hồi" : "Response requested")
                          : (vi ? "Chỉ cập nhật thông tin" : "Informational update")}
                      </span>
                    </div>

                    <dl className="space-y-2.5 text-sm">
                      {draft.completed.trim() && (
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground mb-0.5">
                            {vi ? "Kết quả đạt được" : "Outcomes achieved"}
                          </dt>
                          <dd className="whitespace-pre-wrap text-foreground leading-relaxed">{draft.completed.trim()}</dd>
                        </div>
                      )}
                      {draft.blockersAndQuestions.trim() && (
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground mb-0.5">
                            {vi ? "Khó khăn & nội dung cần góp ý" : "Challenges & feedback needed"}
                          </dt>
                          <dd className="whitespace-pre-wrap text-foreground leading-relaxed">{draft.blockersAndQuestions.trim()}</dd>
                        </div>
                      )}
                      {draft.nextSteps.trim() && (
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground mb-0.5">
                            {vi ? "Kế hoạch tiếp theo" : "Next steps"}
                          </dt>
                          <dd className="whitespace-pre-wrap text-foreground leading-relaxed">{draft.nextSteps.trim()}</dd>
                        </div>
                      )}
                    </dl>

                    {shares.length > 0 && (
                      <div className="pt-2 border-t border-border/60 text-xs">
                        <span className="font-semibold text-muted-foreground block mb-1">
                          {vi ? "Minh chứng đính kèm" : "Attached evidence"} ({shares.length})
                        </span>
                        <ul className="list-disc pl-4 space-y-0.5 text-foreground">
                          {shares.map(s => <li key={s!.id}>{s!.title}</li>)}
                        </ul>
                      </div>
                    )}

                    {draft.includeMetrics && recipientMetrics && (
                      <ProgressMetricsSummary
                        inPeriod={recipientMetrics.inPeriod}
                        cumulative={recipientMetrics.cumulative}
                        t={t}
                        language={language}
                        variant="preview"
                      />
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <>
              {Boolean(error) && <WorkspaceError error={error} />}

              {/* Recipient info or compact multi-mentor selector */}
              {singleRecipientMentor && !showMentorSelector ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
                  <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-primary text-xs font-semibold shrink-0" aria-hidden="true">
                    <AvatarImage src={singleRecipientMentor.mentorAvatarUrl} alt={singleRecipientMentor.mentorName} fallback={mentorInitials(singleRecipientMentor.mentorName)} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-muted-foreground leading-none">{vi ? "Gửi tới cố vấn" : "Recipient"}</p>
                    <p className="text-sm font-semibold text-foreground truncate mt-0.5">
                      {singleRecipientMentor.mentorName}
                      {singleRecipientMentor.mentorInstitution ? (
                        <span className="font-normal text-xs text-muted-foreground"> · {singleRecipientMentor.mentorInstitution}</span>
                      ) : null}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-foreground block">
                    {vi ? "Người nhận" : "Recipients"} <span className="text-destructive">*</span>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {eligibleMentors.map(m => {
                      const checked = activeAccessIds.includes(m.policy.id);
                      return (
                        <label
                          key={m.policy.id}
                          className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                            checked
                              ? "border-primary/50 bg-primary/5 text-foreground font-medium"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMentor(m.policy.id)}
                            className="rounded border-input accent-primary"
                          />
                          <span className="flex h-5 w-5 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold shrink-0" aria-hidden="true">
                            <AvatarImage src={m.mentorAvatarUrl} fallback={mentorInitials(m.mentorName)} />
                          </span>
                          <span className="max-w-[180px] truncate">{m.mentorName}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Reporting period dropdown + auto-generated editable title */}
              <div className="space-y-2 rounded-lg border border-border/70 bg-muted/10 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                    <span>{vi ? "Kỳ báo cáo" : "Period"}</span>
                    <select
                      aria-label={vi ? "Kỳ báo cáo" : "Reporting period"}
                      value={draft.preset}
                      onChange={e => setDraft(d => ({ ...d, preset: e.target.value as ProgressPeriodPreset }))}
                      className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      {presets.map(p => (
                        <option key={p.value} value={p.value}>{p.label}</option>
                      ))}
                    </select>
                  </label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {hasDistinctRecipientPeriods
                      ? (vi ? "Tính riêng theo kỳ của từng cố vấn" : "Calculated per mentor's last report")
                      : primaryMetrics
                        ? (
                            <>
                              {formatShortPeriodRange(primaryMetrics.period.from, primaryMetrics.period.to, language)}
                              {draft.preset === "SINCE_LAST" && !primaryMetrics.lastCheckInAt && (
                                <span className="ml-1">
                                  ({vi ? "từ khi bắt đầu dự án" : "since project start"})
                                </span>
                              )}
                            </>
                          )
                        : formatShortPeriodRange(fallbackWindow.from, fallbackWindow.to, language)}
                  </span>
                </div>

                {draft.preset === "CUSTOM" && (
                  <div className="grid grid-cols-2 gap-3 pt-1 max-w-md">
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

                {!validCustomRange && (
                  <p role="alert" className="text-xs text-destructive">
                    {vi ? "Ngày bắt đầu không được sau ngày kết thúc." : "Start date cannot be after end date."}
                  </p>
                )}

                {/* Auto-generated title with optional secondary edit */}
                <div className="pt-1.5 border-t border-border/50 flex flex-wrap items-center justify-between gap-2">
                  {draft.editingTitle ? (
                    <div className="w-full space-y-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={vi ? "Tiêu đề báo cáo" : "Report title"}
                          maxLength={160}
                          value={draft.customTitle}
                          onChange={e => setDraft(d => ({ ...d, customTitle: e.target.value }))}
                          placeholder={displayAutoTitle}
                          className="flex-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs px-2"
                          onClick={() => setDraft(d => ({ ...d, customTitle: "", editingTitle: false }))}
                        >
                          {vi ? "Dùng tiêu đề tự động" : "Use auto title"}
                        </Button>
                      </div>
                      {!titleValid && (
                        <p className="text-[11px] text-destructive">
                          {vi ? "Tiêu đề cần ít nhất 3 ký tự hoặc để trống để dùng tiêu đề tự động." : "Title needs at least 3 characters, or leave blank for auto title."}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground truncate">
                        {vi ? "Tiêu đề: " : "Title: "}
                        <span className="font-medium text-foreground">{displayEffectiveTitle}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => setDraft(d => ({ ...d, editingTitle: true, customTitle: d.customTitle || displayAutoTitle }))}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        {vi ? "Đổi tiêu đề" : "Edit title"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 3 focused core content fields */}
              <div className="space-y-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {vi ? "Kết quả đạt được" : "Outcomes achieved"}
                  </span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.completed}
                    onChange={e => setDraft(d => ({ ...d, completed: e.target.value }))}
                    placeholder={vi ? "Nhóm đã làm được những gì trong kỳ?" : "What did the team accomplish in this period?"}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {vi ? "Khó khăn & nội dung cần góp ý" : "Challenges & feedback needed"}
                  </span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.blockersAndQuestions}
                    onChange={e => setDraft(d => ({ ...d, blockersAndQuestions: e.target.value }))}
                    placeholder={vi ? "Nhóm đang gặp vấn đề gì hoặc cần mentor hỗ trợ gì?" : "What blockers or questions does the team need mentor input on?"}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {vi ? "Kế hoạch tiếp theo" : "Next steps"}
                  </span>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={draft.nextSteps}
                    onChange={e => setDraft(d => ({ ...d, nextSteps: e.target.value }))}
                    placeholder={vi ? "Nhóm sẽ ưu tiên làm gì trong kỳ tới?" : "What will the team prioritize next?"}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
              </div>

              {/* Progressive disclosure optional controls */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={evidencePickerOpen || totalSelectedEvidenceCount > 0 ? "secondary" : "outline"}
                    className="h-8 text-xs gap-1.5"
                    onClick={() => setEvidencePickerOpen(v => !v)}
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    {vi ? "Đính kèm minh chứng" : "Attach evidence"}
                    {totalSelectedEvidenceCount > 0 && (
                      <span className="ml-0.5 rounded-full bg-primary/15 text-primary px-1.5 py-0.25 text-[11px] font-semibold tabular-nums">
                        {totalSelectedEvidenceCount}
                      </span>
                    )}
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant={draft.includeMetrics ? "secondary" : "outline"}
                    className="h-8 text-xs gap-1.5"
                    onClick={() => setDraft(d => ({ ...d, includeMetrics: !d.includeMetrics }))}
                    aria-pressed={draft.includeMetrics}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    {draft.includeMetrics
                      ? (vi ? "Đã thêm số liệu dự án" : "Project metrics added")
                      : (vi ? "Thêm số liệu dự án" : "Add project metrics")}
                  </Button>
                </div>

                {/* Selected evidence summary pills (always visible when items are attached, even if picker is collapsed) */}
                {totalSelectedEvidenceCount > 0 && !evidencePickerOpen && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeAccessIds.flatMap(aid => {
                      const readable = readableSharesByAccess.get(aid) ?? [];
                      return (draft.evidenceShareIdsByAccess[aid] ?? [])
                        .map(sid => readable.find(s => s.id === sid))
                        .filter((s): s is NonNullable<typeof s> => Boolean(s))
                        .map(share => (
                          <span
                            key={`${aid}:${share.id}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-muted/25 px-2 py-1 text-xs text-foreground"
                          >
                            <span className="max-w-[200px] truncate">{share.title}</span>
                            <button
                              type="button"
                              aria-label={`${vi ? "Bỏ đính kèm" : "Remove"} ${share.title}`}
                              onClick={() => toggleEvidenceForAccess(aid, share.id)}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ));
                    })}
                  </div>
                )}

                {/* Expanded evidence picker */}
                {evidencePickerOpen && (
                  <div className="rounded-lg border border-border/80 bg-muted/15 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {vi ? "Chọn tài liệu đã chia sẻ với cố vấn" : "Select documents shared with mentor"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEvidencePickerOpen(false)}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        {vi ? "Thu gọn" : "Done"}
                      </button>
                    </div>
                    {!anyReadableSharesAvailable ? (
                      <p className="text-xs text-muted-foreground">
                        {vi
                          ? "Chưa có tài liệu nào được chia sẻ với cố vấn nhận báo cáo. Báo cáo sẽ không tự động chia sẻ tài liệu nội bộ."
                          : "No documents are currently shared with the selected mentor. Progress updates do not auto-share private documents."}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activeAccessIds.map(aid => {
                          const mentor = eligibleMentors.find(m => m.policy.id === aid);
                          const readableShares = readableSharesByAccess.get(aid) ?? [];
                          if (!mentor) return null;
                          return (
                            <div key={aid} className="space-y-1.5">
                              {activeAccessIds.length > 1 && (
                                <p className="text-[11px] font-semibold text-muted-foreground">{mentor.mentorName}</p>
                              )}
                              {readableShares.length === 0 ? (
                                <p className="text-xs text-muted-foreground">
                                  {vi ? "Chưa có tài liệu đã chia sẻ với cố vấn này." : "No shared documents for this mentor."}
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {readableShares.slice(0, 12).map(share => {
                                    const checked = (draft.evidenceShareIdsByAccess[aid] ?? []).includes(share.id);
                                    return (
                                      <label
                                        key={share.id}
                                        className={`inline-flex items-center gap-1.5 text-xs rounded-md border px-2 py-1 cursor-pointer transition-colors ${
                                          checked
                                            ? "border-primary/50 bg-primary/5 text-foreground font-medium"
                                            : "border-border/80 bg-background text-muted-foreground hover:text-foreground"
                                        }`}
                                      >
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
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {staleEvidence && (
                  <p role="status" className="text-xs text-destructive">
                    {vi ? "Có minh chứng đã ngừng chia sẻ hoặc không còn quyền truy cập." : "Some attached evidence is no longer shared."}{" "}
                    <button
                      type="button"
                      className="underline font-medium"
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          evidenceShareIdsByAccess: Object.fromEntries(
                            Object.entries(current.evidenceShareIdsByAccess).map(([id, selected]) => {
                              const readableIds = new Set((readableSharesByAccess.get(id) ?? []).map(s => s.id));
                              return [id, selected.filter(shareId => readableIds.has(shareId))];
                            }),
                          ),
                        }))
                      }
                    >
                      {vi ? "Bỏ minh chứng không khả dụng" : "Remove unavailable evidence"}
                    </button>
                  </p>
                )}

                {/* Compact metrics summary (only shown when explicitly toggled ON) */}
                {draft.includeMetrics && (
                  metricsQueries.some(q => q.isLoading) && !primaryMetrics ? (
                    <div className="rounded-lg border border-border/60 p-3 text-xs text-muted-foreground flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{vi ? "Đang tính số liệu từ dự án…" : "Calculating project metrics…"}</span>
                    </div>
                  ) : primaryMetrics ? (
                    <div className="space-y-1.5">
                      {hasDistinctRecipientPeriods && (
                        <p className="text-[11px] text-muted-foreground">
                          {vi
                            ? `Đang xem trước theo kỳ của ${eligibleMentors.find(m => m.policy.id === primaryAccessId)?.mentorName ?? "cố vấn đầu tiên"}. Khi gửi, mỗi cố vấn sẽ nhận bản chụp riêng theo kỳ của mình.`
                            : `Showing preview for ${eligibleMentors.find(m => m.policy.id === primaryAccessId)?.mentorName ?? "first mentor"}. Each mentor receives their own period snapshot on send.`}
                        </p>
                      )}
                      <ProgressMetricsSummary
                        inPeriod={primaryMetrics.inPeriod}
                        cumulative={primaryMetrics.cumulative}
                        t={t}
                        language={language}
                        variant="preview"
                      />
                    </div>
                  ) : null
                )}

                {/* Response requested checkbox — unchecked by default */}
                <div className="space-y-1.5 pt-1">
                  <label className="flex items-start gap-2.5 rounded-lg border border-border/75 bg-muted/15 px-3 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.responseRequested}
                      onChange={e => setDraft(d => ({ ...d, responseRequested: e.target.checked }))}
                      className="mt-0.5 accent-primary"
                    />
                    <span className="space-y-0.5 text-xs">
                      <strong className="block text-foreground">
                        {vi ? "Cần cố vấn phản hồi" : "Request mentor response"}
                      </strong>
                      <span className="text-muted-foreground">
                        {vi
                          ? "Bật nếu cần cố vấn xử lý trong danh sách việc cần làm; bỏ chọn nếu chỉ cập nhật thông tin."
                          : "Check to add to the mentor's action list; leave unchecked for an informational update."}
                      </span>
                    </span>
                  </label>

                  {showResponseReminder && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 px-1">
                      {vi
                        ? "Gợi ý: Bạn đang có nội dung khó khăn/cần góp ý — hãy bật “Cần cố vấn phản hồi” nếu cần thầy/cô ưu tiên trả lời."
                        : "Tip: You included challenges or questions — check “Request mentor response” if you need a reply."}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-border/80 bg-muted/15 flex items-center justify-end gap-2 shrink-0">
          {hasFailedDeliveries ? (
            <>
              <Button type="button" size="sm" variant="ghost" onClick={resetAndClose} disabled={sending}>
                {vi ? "Đóng" : "Close"}
              </Button>
              <Button type="button" size="sm" onClick={handleRetryFailed} disabled={sending} className="gap-1.5">
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                {vi ? "Thử lại phần thất bại" : "Retry failed"}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" size="sm" variant="ghost" onClick={resetAndClose} disabled={sending}>
                {allSent ? (vi ? "Đóng" : "Close") : (vi ? "Hủy" : "Cancel")}
              </Button>
              {!allSent && eligibleMentors.length > 0 && (
                <Button type="button" size="sm" disabled={!canSubmit} onClick={handleSubmit} className="gap-1.5">
                  {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {sending ? t("mentorGuidance.sending") : (vi ? "Gửi cập nhật" : "Send update")}
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
