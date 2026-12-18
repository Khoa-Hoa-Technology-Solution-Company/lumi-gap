import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  scientificIntegrityChecks,
  type AcademicReviewInput,
  type FeedbackItemPriority,
  type IntegrityEvidencePreview,
  type IntegrityExecutionStatus,
  type IntegrityFindingSeverity,
  type IntegrityToolFinding,
  type ReviewIntegrityAiSuggestion,
  type ReviewIntegrityEvidenceMap,
  type ReviewIntegrityWorkspaceState,
  type ScientificIntegrityCheckKey,
  type ScientificIntegrityCheckStatus,
} from "@trend/shared-types";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HelpCircle,
  Info,
  Lightbulb,
  Loader2,
  Lock,
  Minus,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import {
  localizeIntegrityGuidance,
  localizeIntegrityTitle,
} from "@/features/reviews/system-rubric-i18n";

type Checks = NonNullable<AcademicReviewInput["integrityChecks"]>;
type CheckStatus = ScientificIntegrityCheckStatus;

const CONCERN_MIN_CHARS = 10;

function focusIntegrityNote(key: ScientificIntegrityCheckKey) {
  const note = document.getElementById(`integrity-note-${key}`);
  if (!(note instanceof HTMLTextAreaElement)) return false;
  note.focus({ preventScroll: true });
  // Keep the save action in view along with the editor in the split review pane.
  const editor = note.closest(".rw-integrity-concern-box") ?? note;
  editor.scrollIntoView?.({ block: "nearest" });
  return true;
}

/** Extract an explicit positive page number only when a real page locator is present (never invent coordinates). */
function extractValidPageNumber(locator?: string): number | null {
  if (!locator) return null;
  const match = locator.match(/(?:^|\b)(?:page|trang|p\.|pp\.)\s*(\d{1,4})(?:\b|$)/i);
  if (!match) return null;
  const parsed = Number.parseInt(match[1]!, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
}

/** Localize structured backend evidence fact values cleanly so zero raw English enums leak into Vietnamese UI. */
function formatFactValue(raw: string, language: string, t: (key: string) => string): string {
  const vi = language === "vi";
  if (raw === "YES") return t("reviewWorkspace.integrity.factValue.YES");
  if (raw === "SEPARATE") return t("reviewWorkspace.integrity.factValue.SEPARATE");

  // Structured research outputs token: "outputs:total:withProvenance" or legacy "N (M with version/DOI/hash)"
  const outStructured = raw.match(/^outputs:(\d+):(\d+)$/);
  if (outStructured) {
    const total = Number(outStructured[1]);
    const tracked = Number(outStructured[2]);
    return vi
      ? `${total} sản phẩm (${tracked} có phiên bản/DOI)`
      : `${total} output(s) (${tracked} with version/DOI)`;
  }
  const outLegacy = raw.match(/^(\d+)\s*\((\d+)\s+with version\/DOI\/hash\)$/i);
  if (outLegacy) {
    const total = Number(outLegacy[1]);
    const tracked = Number(outLegacy[2]);
    return vi
      ? `${total} sản phẩm (${tracked} có phiên bản/DOI)`
      : `${total} output(s) (${tracked} with version/DOI)`;
  }

  // Structured external similarity token: "sim:Provider:Percent:Provenance"
  const simMatch = raw.match(/^sim:([^:]*):([^:]*):([^:]*)$/);
  if (simMatch) {
    const provider = simMatch[1] || (vi ? "Báo cáo ngoài" : "External");
    const pct = simMatch[2]?.trim();
    const prov = simMatch[3]?.trim();
    const provLabel =
      prov === "PROVIDER_VERIFIED"
        ? (vi ? "xác thực từ nhà cung cấp" : "provider-verified")
        : prov === "MENTOR_UPLOADED" || prov === "HUMAN_VERIFIED"
          ? (vi ? "do giảng viên cung cấp" : "mentor-provided")
          : (vi ? "do nhóm nghiên cứu cung cấp" : "team-provided");
    return pct
      ? vi
        ? `Tương đồng ${pct}% — ${provider} (${provLabel})`
        : `${pct}% similarity — ${provider} (${provLabel})`
      : `${provider} (${provLabel})`;
  }

  // Common backend enum values
  const enumLabels: Record<string, { vi: string; en: string }> = {
    READY: { vi: "Đã xác nhận", en: "Confirmed" },
    CONFIRMED: { vi: "Đã xác nhận", en: "Confirmed" },
    APPROVED: { vi: "Đã phê duyệt", en: "Approved" },
    PENDING: { vi: "Đang chờ xử lý", en: "Pending" },
    NEEDS_REVIEW: { vi: "Cần đối chiếu thêm", en: "Needs review" },
    DISPUTED: { vi: "Đang có ý kiến cần làm rõ", en: "Under clarification" },
    NOT_REQUIRED: { vi: "Không yêu cầu phê duyệt", en: "Not required" },
    EXEMPT: { vi: "Được miễn phê duyệt", en: "Exempt" },
  };
  if (enumLabels[raw]) {
    return vi ? enumLabels[raw]!.vi : enumLabels[raw]!.en;
  }

  return raw;
}

function formatExecutionStatus(status: IntegrityExecutionStatus, vi: boolean): string {
  switch (status) {
    case "COMPLETED":
      return vi ? "Đã hoàn thành" : "Completed";
    case "PARTIAL":
      return vi ? "Hoàn tất một phần" : "Partially completed";
    case "QUEUED":
      return vi ? "Đang chờ xử lý" : "Queued";
    case "RUNNING":
      return vi ? "Đang rà soát" : "Running";
    case "FAILED":
      return vi ? "Chưa hoàn thành" : "Failed";
    case "UNAVAILABLE":
      return vi ? "Chưa khả dụng" : "Unavailable";
    case "RESTRICTED":
      return vi ? "Giới hạn theo chính sách" : "Restricted by policy";
    case "STALE":
      return vi ? "Cần rà soát lại" : "Outdated";
    default:
      return vi ? "Chưa thực hiện" : "Not run";
  }
}

function formatSeverityLabel(severity: IntegrityFindingSeverity, vi: boolean): string {
  if (severity === "BLOCKER") return vi ? "Ưu tiên cao" : "High priority";
  if (severity === "WARNING") return vi ? "Cần xem xét" : "Needs review";
  return vi ? "Lưu ý tham khảo" : "Advisory note";
}

export function ReviewIntegrityChecklist({
  value,
  onChange,
  disabled,
  variant = "workspace",
  evidence,
  integrityTools,
  hasPriorFeedback = false,
  revisionNumber,
  isNarrowPanel = false,
  focusedCheckKey = null,
  showMissingHighlight = false,
  commentOnly = false,
  previousIntegrity,
  runningTools = false,
  onRunAi,
  onSaveDraft,
  draftState,
  submitting = false,
  onSuggestionDecision,
  onCreateRevisionFromConcern,
  onNavigateToRevisions,
  onJumpToPdfPage,
}: {
  value: Checks;
  onChange: (value: Checks) => void;
  disabled: boolean;
  variant?: "workspace" | "readonly";
  evidence?: ReviewIntegrityEvidenceMap;
  integrityTools?: ReviewIntegrityWorkspaceState;
  hasPriorFeedback?: boolean;
  revisionNumber?: number;
  isNarrowPanel?: boolean;
  focusedCheckKey?: ScientificIntegrityCheckKey | null;
  showMissingHighlight?: boolean;
  commentOnly?: boolean;
  previousIntegrity?: { roundNumber: number; checks?: Checks };
  runningTools?: boolean;
  onRunAi?: (forceRerun: boolean) => void;
  onSaveDraft?: () => void;
  draftState?: "pending" | "saving" | "saved" | "error";
  submitting?: boolean;
  onSuggestionDecision?: (suggestionId: string, action: "DISMISS" | "RESTORE") => Promise<void> | void;
  onCreateRevisionFromConcern?: (draft: {
    description: string;
    priority: FeedbackItemPriority;
    locator?: string;
    integrityCheckKey?: ScientificIntegrityCheckKey;
  }) => { added: boolean; duplicate?: boolean };
  onNavigateToRevisions?: () => void;
  onJumpToPdfPage?: (pageNum: number) => void;
}) {
  const { t, language } = useI18n();
  const vi = language === "vi";

  // Single-open accordion for checklist criteria
  const [expandedKey, setExpandedKey] = useState<ScientificIntegrityCheckKey | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [expandedIssueId, setExpandedIssueId] = useState<string | null>(null);
  const [convertedIssueIds, setConvertedIssueIds] = useState<Record<string, boolean>>({});

  // Human-confirmed AI suggestion local overrides (synced with persisted dismissedSuggestionIds)
  const [localDismissedOverrides, setLocalDismissedOverrides] = useState<Record<string, boolean>>({});
  const savingDecisions = useRef(new Set<string>());
  const [decisionError, setDecisionError] = useState(false);
  const noteDraftsRef = useRef<Record<string, string>>({});

  // Inline clarification/revision composer state
  const [composerKey, setComposerKey] = useState<ScientificIntegrityCheckKey | null>(null);
  const [composerSourceIssueId, setComposerSourceIssueId] = useState<string | null>(null);
  const [composerDesc, setComposerDesc] = useState("");
  const [composerLocator, setComposerLocator] = useState("");
  const [composerPriority, setComposerPriority] = useState<FeedbackItemPriority>("MAJOR");
  const [composerNotice, setComposerNotice] = useState<{
    key: string;
    type: "added" | "duplicate";
  } | null>(null);
  const submittingRef = useRef(false);

  const isExcerptScope = integrityTools?.reviewScopeMode === "EXCERPT";

  // Assessment progress counts only decisions made by the mentor.
  const stats = useMemo(() => {
    let valid = 0;
    let concern = 0;
    let insufficient = 0;
    let missingNotes = 0;
    for (const check of scientificIntegrityChecks) {
      const entry = value[check.key];
      if (!entry?.status) continue;
      if (entry.status === "NOT_APPLICABLE" && !check.allowNotApplicable) continue;
      if (entry.status === "CHECKED" || entry.status === "NOT_APPLICABLE") {
        valid += 1;
      } else if (entry.status === "CONCERN") {
        concern += 1;
        if ((entry.note?.trim().length ?? 0) >= CONCERN_MIN_CHARS) {
          valid += 1;
        } else {
          missingNotes += 1;
        }
      } else if (entry.status === "INSUFFICIENT_EVIDENCE") {
        insufficient += 1;
        if ((entry.note?.trim().length ?? 0) >= CONCERN_MIN_CHARS) {
          valid += 1;
        } else {
          missingNotes += 1;
        }
      }
    }
    return {
      total: scientificIntegrityChecks.length,
      valid,
      concern,
      insufficient,
      missingNotes,
    };
  }, [value]);

  const dismissedSet = useMemo(() => {
    const next = new Set<string>(integrityTools?.dismissedSuggestionIds ?? []);
    for (const [id, dismissed] of Object.entries(localDismissedOverrides)) {
      if (dismissed) next.add(id);
      else next.delete(id);
    }
    return next;
  }, [integrityTools?.dismissedSuggestionIds, localDismissedOverrides]);

  // Only AI suggestions belong in screening. Stored evidence remains available per criterion.
  const aiTool = integrityTools?.tools.find(tool => tool.toolId === "ai_assistant");
  const aiStatus = aiTool?.status ?? integrityTools?.aiJobStatus ?? "UNAVAILABLE";
  const aiRunning = runningTools || aiStatus === "RUNNING" || aiStatus === "QUEUED";
  const aiDone = aiStatus === "COMPLETED" || aiStatus === "PARTIAL";
  const canRunAi = !disabled && integrityTools?.canRunChecks && aiTool?.canRun &&
    aiStatus !== "RESTRICTED" && aiStatus !== "UNAVAILABLE";
  const comparison = !isExcerptScope && aiDone ? integrityTools?.feedbackComparison : undefined;
  const suggestions = aiDone ? integrityTools?.aiSuggestions ?? [] : [];
  const suggestionsByCriterion: Partial<Record<ScientificIntegrityCheckKey, ReviewIntegrityAiSuggestion[]>> = {};
  for (const suggestion of suggestions) {
    (suggestionsByCriterion[suggestion.criterionKey] ??= []).push(suggestion);
  }
  const reviewedSuggestions = suggestions.filter(s => dismissedSet.has(s.id));
  const screeningIssues = suggestions.filter(s => !dismissedSet.has(s.id)).map(s => ({
    ...s,
    id: `sug:${s.id}`,
    suggestionId: s.id,
    description: s.rationale || s.suggestedExplanation,
    clarificationDraft: s.suggestedClarification || s.suggestedExplanation,
    needsInformation: s.category !== "REAL_CONCERN" || s.suggestedStatus === "INSUFFICIENT_EVIDENCE",
  }));

  const screeningStatus = () => {
    if (aiRunning) return formatExecutionStatus(runningTools ? "RUNNING" : aiStatus, vi);
    if (aiStatus === "RESTRICTED") return vi ? "Dự án đã tắt tính năng AI." : "AI is disabled for this project.";
    if (aiStatus === "FAILED") return vi ? "AI chưa thể rà soát bản thảo." : "AI could not review the manuscript.";
    if (aiStatus !== "COMPLETED") return formatExecutionStatus(aiStatus, vi);
    if (screeningIssues.length) {
      const concerns = screeningIssues.filter(issue => !issue.needsInformation).length;
      const gaps = screeningIssues.length - concerns;
      return [
        concerns && (vi ? `${concerns} vấn đề cần xem xét` : `${concerns} to review`),
        gaps && (vi ? `${gaps} mục cần bổ sung thông tin` : `${gaps} needing more information`),
      ].filter(Boolean).join(" · ");
    }
    if (reviewedSuggestions.length) return vi ? "Đã xem xét hết các gợi ý." : "All suggestions reviewed.";
    if (aiTool?.findingCount) return vi ? "Đã có kết quả AI từ lần rà soát trước." : "Previous AI results available.";
    return vi ? "AI chưa phát hiện vấn đề cụ thể trong phần đã phân tích." : "AI found no specific issues in the text reviewed.";
  };

  // Auto-open and focus a specific check when navigated to from Bottom Bar / Summary / Submit Dialog
  useEffect(() => {
    if (!focusedCheckKey) return;
    setExpandedKey(focusedCheckKey);
    window.requestAnimationFrame(() => {
      if (focusIntegrityNote(focusedCheckKey)) return;
      const rowEl = document.getElementById(`integrity-row-${focusedCheckKey}`);
      if (rowEl && typeof rowEl.scrollIntoView === "function") {
        rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  }, [focusedCheckKey]);

  const openAndScrollCriterion = (checkKey: ScientificIntegrityCheckKey) => {
    setExpandedKey(checkKey);
    window.requestAnimationFrame(() => {
      const rowEl = document.getElementById(`integrity-row-${checkKey}`);
      if (rowEl && typeof rowEl.scrollIntoView === "function") {
        rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  };

  const formatStatusLabel = (status: CheckStatus | undefined): string => {
    if (status === "CHECKED") return t("reviewWorkspace.integrity.checked");
    if (status === "CONCERN") return t("reviewWorkspace.integrity.concern");
    if (status === "INSUFFICIENT_EVIDENCE") return vi ? "Thiếu minh chứng" : "Insufficient evidence";
    if (status === "NOT_APPLICABLE") return t("reviewWorkspace.integrity.notApplicable");
    return t("reviewWorkspace.integrity.unchecked");
  };

  const setCheckStatus = (checkKey: ScientificIntegrityCheckKey, allowNA: boolean, nextStatus: CheckStatus) => {
    if (disabled) return;
    if (nextStatus === "NOT_APPLICABLE" && !allowNA) return;

    const currentEntry = value[checkKey];
    if ((currentEntry?.status === "CONCERN" || currentEntry?.status === "INSUFFICIENT_EVIDENCE") && currentEntry.note?.trim()) {
      noteDraftsRef.current[checkKey] = currentEntry.note;
    }

    if (nextStatus === "CONCERN" || nextStatus === "INSUFFICIENT_EVIDENCE") {
      const restoredNote = currentEntry?.note ?? noteDraftsRef.current[checkKey] ?? "";
      onChange({
        ...value,
        [checkKey]: {
          status: nextStatus,
          ...(restoredNote ? { note: restoredNote } : {}),
        },
      });
      setExpandedKey(checkKey);
      window.requestAnimationFrame(() => focusIntegrityNote(checkKey));
      return;
    }

    // Strip any stale note when switching to CHECKED or NOT_APPLICABLE
    onChange({
      ...value,
      [checkKey]: { status: nextStatus },
    });
    if (composerKey === checkKey) {
      setComposerKey(null);
      setComposerSourceIssueId(null);
    }
  };

  const updateConcernNote = (checkKey: ScientificIntegrityCheckKey, note: string) => {
    if (disabled) return;
    noteDraftsRef.current[checkKey] = note;
    const currentStatus = value[checkKey]?.status === "INSUFFICIENT_EVIDENCE" ? "INSUFFICIENT_EVIDENCE" : "CONCERN";
    onChange({
      ...value,
      [checkKey]: {
        status: currentStatus,
        note,
      },
    });
  };

  const toggleRowDetails = (checkKey: ScientificIntegrityCheckKey) => {
    setExpandedKey(current => (current === checkKey ? null : checkKey));
  };

  const openClarificationComposer = (params: {
    checkKey: ScientificIntegrityCheckKey;
    description: string;
    locator?: string;
    priority?: FeedbackItemPriority;
    sourceIssueId?: string;
  }) => {
    setExpandedKey(params.checkKey);
    setComposerKey(params.checkKey);
    setComposerSourceIssueId(params.sourceIssueId ?? null);
    setComposerDesc(params.description.trim());
    setComposerLocator(params.locator ?? "");
    setComposerPriority(params.priority ?? "MAJOR");
    setComposerNotice(null);
    window.requestAnimationFrame(() => {
      const rowEl = document.getElementById(`integrity-detail-${params.checkKey}`);
      if (rowEl && typeof rowEl.scrollIntoView === "function") {
        rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  };

  const submitConcernComposer = (checkKey: ScientificIntegrityCheckKey) => {
    if (submittingRef.current || !onCreateRevisionFromConcern) return;
    const trimmed = composerDesc.trim();
    if (!trimmed) return;
    submittingRef.current = true;
    try {
      const result = onCreateRevisionFromConcern({
        description: trimmed,
        priority: composerPriority,
        locator: composerLocator.trim() || undefined,
        integrityCheckKey: checkKey,
      });
      if (result.duplicate) {
        setComposerNotice({ key: checkKey, type: "duplicate" });
        return;
      }
      if (result.added) {
        if (composerSourceIssueId) {
          setConvertedIssueIds(prev => ({ ...prev, [composerSourceIssueId]: true }));
        }
        setComposerNotice({ key: checkKey, type: "added" });
        setComposerKey(null);
        setComposerSourceIssueId(null);
        setComposerDesc("");
        setComposerLocator("");
      }
    } finally {
      submittingRef.current = false;
    }
  };

  /**
   * Explicitly apply a single AI suggestion to Mentor Assessment ONLY on explicit mentor click.
   * Never auto-applied; never selects CHECKED; allows immediate editing.
   */
  const applyAiSuggestion = (
    check: (typeof scientificIntegrityChecks)[number],
    suggestion: ReviewIntegrityAiSuggestion,
  ) => {
    if (disabled) return;
    let targetStatus: Exclude<CheckStatus, "CHECKED"> =
      suggestion.suggestedStatus ??
      (suggestion.category === "INSUFFICIENT_EVIDENCE" ? "INSUFFICIENT_EVIDENCE" : "CONCERN");
    if (targetStatus === "NOT_APPLICABLE" && !check.allowNotApplicable) {
      targetStatus = "INSUFFICIENT_EVIDENCE";
    }

    const explanation = (suggestion.suggestedExplanation?.trim() || suggestion.rationale.trim()).slice(0, 2000);
    if (targetStatus === "CONCERN" || targetStatus === "INSUFFICIENT_EVIDENCE") {
      noteDraftsRef.current[check.key] = explanation;
      onChange({
        ...value,
        [check.key]: {
          status: targetStatus,
          ...(explanation ? { note: explanation } : {}),
        },
      });
    } else {
      onChange({
        ...value,
        [check.key]: { status: targetStatus },
      });
    }

    setExpandedKey(check.key);
    if (targetStatus === "CONCERN" || targetStatus === "INSUFFICIENT_EVIDENCE") {
      window.requestAnimationFrame(() => focusIntegrityNote(check.key));
    }
  };

  /** Dismiss or restore an AI suggestion — strictly independent of Mentor Assessment (NEVER marks CHECKED). */
  const handleSuggestionDecision = async (suggestionId: string, action: "DISMISS" | "RESTORE") => {
    if (savingDecisions.current.has(suggestionId)) return;
    savingDecisions.current.add(suggestionId);
    setDecisionError(false);
    try {
      await onSuggestionDecision?.(suggestionId, action);
      setLocalDismissedOverrides(prev => ({ ...prev, [suggestionId]: action === "DISMISS" }));
    } catch {
      setDecisionError(true);
    } finally {
      savingDecisions.current.delete(suggestionId);
    }
  };

  const renderAiSuggestionsBlock = (check: (typeof scientificIntegrityChecks)[number]) => {
    const allForCheck = suggestionsByCriterion[check.key] ?? [];
    if (allForCheck.length === 0) return null;

    const activeSuggestions = allForCheck.filter(s => !dismissedSet.has(s.id));
    const dismissedSuggestions = allForCheck.filter(s => dismissedSet.has(s.id));
    const currentEntry = value[check.key];
    const hasExistingMentorAssessment = Boolean(currentEntry?.status);
    const activeWithState = activeSuggestions.map(suggestion => {
      const effectiveSuggestedStatus: Exclude<CheckStatus, "CHECKED"> =
        suggestion.suggestedStatus && !(suggestion.suggestedStatus === "NOT_APPLICABLE" && !check.allowNotApplicable)
          ? suggestion.suggestedStatus
          : suggestion.category === "INSUFFICIENT_EVIDENCE"
            ? "INSUFFICIENT_EVIDENCE"
            : "CONCERN";
      const expectedExplanation = (suggestion.suggestedExplanation?.trim() || suggestion.rationale.trim()).slice(0, 2000);
      const needsNote = effectiveSuggestedStatus === "CONCERN" || effectiveSuggestedStatus === "INSUFFICIENT_EVIDENCE";
      const isApplied =
        currentEntry?.status === effectiveSuggestedStatus &&
        (!needsNote || (currentEntry.note ?? "").trim() === expectedExplanation);
      return { suggestion, effectiveSuggestedStatus, isApplied };
    });
    const hasUnappliedActiveSuggestion = activeWithState.some(item => !item.isApplied);

    return (
      <div
        className="rounded-md border border-primary/25 bg-primary/[0.04] p-2.5 space-y-2"
        data-ai-suggestion-section={check.key}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <Sparkles size={12} className="text-primary shrink-0" aria-hidden="true" />
            <span>{vi ? "Đề xuất từ AI" : "AI suggestions"}</span>
          </p>
          {activeSuggestions.length > 1 ? (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              {vi ? `${activeSuggestions.length} đề xuất` : `${activeSuggestions.length} suggestion(s)`}
            </span>
          ) : null}
        </div>

        {hasExistingMentorAssessment && hasUnappliedActiveSuggestion ? (
          <p className="rounded border border-border/80 bg-background px-2 py-1.5 text-[11px] text-muted-foreground">
            {vi
              ? `Bạn đã có nhận định (${formatStatusLabel(currentEntry?.status)}). Đề xuất từ AI hiển thị riêng bên dưới và không tự động ghi đè nhận định của bạn.`
              : `You already recorded an assessment (${formatStatusLabel(currentEntry?.status)}). AI suggestions are shown separately below and never overwrite your assessment automatically.`}
          </p>
        ) : null}

        {activeWithState.length > 0 ? (
          <ul className="space-y-2">
            {activeWithState.map(({ suggestion, effectiveSuggestedStatus, isApplied }) => {
              const pageNum = extractValidPageNumber(suggestion.locator);
              const isClarificationCreated = Boolean(convertedIssueIds[`sug:${suggestion.id}`]);
              return (
                <li
                  key={suggestion.id}
                  data-ai-suggestion-id={suggestion.id}
                  data-applied={isApplied ? "true" : undefined}
                  className={
                    isApplied
                      ? "rounded-md border border-emerald-500/35 bg-emerald-500/[0.04] p-2.5 text-[11px] space-y-1.5"
                      : "rounded-md border border-border/80 bg-card p-2.5 text-[11px] space-y-1.5"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-foreground">{suggestion.title}</span>
                    <span
                      className={
                        suggestion.category === "REAL_CONCERN"
                          ? "rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                          : "rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-300"
                      }
                    >
                      {vi
                        ? `Đề xuất: ${formatStatusLabel(effectiveSuggestedStatus)}`
                        : `Suggested: ${formatStatusLabel(effectiveSuggestedStatus)}`}
                    </span>
                  </div>

                  <p className="text-muted-foreground leading-relaxed">{suggestion.rationale}</p>

                  {suggestion.evidenceQuote ? (
                    <blockquote className="rounded bg-muted/35 px-2.5 py-1.5 text-[11px] italic text-foreground/85">
                      “{suggestion.evidenceQuote}”
                      {suggestion.locator ? ` (${suggestion.locator})` : ""}
                    </blockquote>
                  ) : null}

                  <details
                    open={!hasExistingMentorAssessment}
                    className="space-y-1 rounded bg-muted/40 px-2 py-1.5"
                  >
                    <summary className="cursor-pointer font-medium">
                      {vi ? "Giải thích và gợi ý của AI" : "AI explanation and suggestions"}
                    </summary>
                    <p className="text-[11px] text-foreground/90 leading-relaxed">{suggestion.suggestedExplanation}</p>
                    {suggestion.suggestedClarification ? (
                      <p className="text-[10px] text-muted-foreground">
                        <span className="font-medium text-foreground/80">
                          {vi ? "Gợi ý yêu cầu sinh viên làm rõ: " : "Suggested clarification for author: "}
                        </span>
                        {suggestion.suggestedClarification}
                      </p>
                    ) : null}
                  </details>

                  {suggestion.scopeLimitationNote ? (
                    <p className="text-[10px] italic text-muted-foreground">{suggestion.scopeLimitationNote}</p>
                  ) : null}

                  {!disabled ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {isApplied ? (
                        <span className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          <Check size={11} aria-hidden="true" />
                          <span>{vi ? "Đã áp dụng đề xuất" : "Suggestion applied"}</span>
                        </span>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="h-7 gap-1 px-2.5 text-[11px]"
                            onClick={() => applyAiSuggestion(check, suggestion)}
                          >
                            <Check size={11} aria-hidden="true" />
                            <span>
                              {hasExistingMentorAssessment
                                ? (vi ? "Cập nhật theo đề xuất" : "Update with suggestion")
                                : (vi ? "Áp dụng đề xuất" : "Apply suggestion")}
                            </span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                            onClick={() => handleSuggestionDecision(suggestion.id, "DISMISS")}
                          >
                            {vi ? "Bỏ qua đề xuất" : "Dismiss suggestion"}
                          </Button>
                        </>
                      )}
                      {pageNum && onJumpToPdfPage ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-[11px]"
                          onClick={() => onJumpToPdfPage(pageNum)}
                        >
                          <ExternalLink size={10} aria-hidden="true" />
                          <span>{vi ? `Xem trang ${pageNum}` : `View page ${pageNum}`}</span>
                        </Button>
                      ) : null}
                      {onCreateRevisionFromConcern && suggestion.suggestedClarification ? (
                        isClarificationCreated ? (
                          <span className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            <Check size={10} aria-hidden="true" />
                            <span>{vi ? "Đã tạo yêu cầu làm rõ" : "Clarification created"}</span>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 px-2 text-[11px]"
                            onClick={() =>
                              openClarificationComposer({
                                checkKey: check.key,
                                description: suggestion.suggestedClarification!,
                                locator: suggestion.locator,
                                priority: suggestion.category === "REAL_CONCERN" ? "MAJOR" : "MINOR",
                                sourceIssueId: `sug:${suggestion.id}`,
                              })
                            }
                          >
                            <Plus size={10} aria-hidden="true" />
                            <span>{vi ? "Tạo yêu cầu làm rõ" : "Request clarification"}</span>
                          </Button>
                        )
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {dismissedSuggestions.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {vi
                ? `Đã bỏ qua ${dismissedSuggestions.length} đề xuất AI (không tự động xác nhận tiêu chí là Đạt).`
                : `Dismissed ${dismissedSuggestions.length} AI suggestion(s) (does not mark criterion as Checked).`}
            </span>
            {!disabled ? (
              <button
                type="button"
                className="text-primary hover:underline text-[11px] font-medium"
                onClick={() => {
                  for (const s of dismissedSuggestions) {
                    handleSuggestionDecision(s.id, "RESTORE");
                  }
                }}
              >
                {vi ? "Hiện lại đề xuất" : "Show again"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  const renderEvidenceBlock = (
    checkKey: ScientificIntegrityCheckKey,
    preview: IntegrityEvidencePreview | undefined,
  ) => {
    if (!preview) return null;
    const findings = (preview.findings ?? []).filter(f => f.checker !== "AI_INTEGRITY_ASSISTANT" ||
      (integrityTools?.aiJobStatus === "COMPLETED" && !suggestionsByCriterion[checkKey]?.some(s => s.findingId === f.id)));
    const hasFindings = findings.length > 0;
    const hasFacts = preview.facts.length > 0;
    if (suggestionsByCriterion[checkKey]?.length && preview.access !== "RESTRICTED" && !hasFacts &&
      !hasFindings && !preview.advisoryNotes?.length && !preview.limitations?.length) return null;
    return (
      <div className="rw-integrity-evidence">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-foreground">
            {vi ? "Minh chứng được chia sẻ" : "Shared supporting evidence"}
          </p>
          {preview.executionStatus ? (
            <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {formatExecutionStatus(preview.executionStatus, vi)}
            </span>
          ) : null}
        </div>
        {preview.access === "RESTRICTED" ? (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock size={12} className="shrink-0" aria-hidden="true" />
            <span>{t("reviewWorkspace.integrity.evidenceRestricted")}</span>
          </p>
        ) : preview.access === "EMPTY" || (!hasFacts && !hasFindings) ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {isExcerptScope
              ? vi
                ? "Thông tin này không xuất hiện trong phần tài liệu được chia sẻ."
                : "This information does not appear in the shared excerpt."
              : t("reviewWorkspace.integrity.evidenceEmpty")}
          </p>
        ) : (
          <div className="mt-1.5 space-y-2">
            {hasFacts && (
              <dl className="rw-integrity-facts">
                {preview.facts.map((fact, idx) => (
                  <div key={`${fact.label}-${idx}`} className="rw-integrity-fact-row" data-tone={fact.tone ?? "neutral"}>
                    <dt>{t(`reviewWorkspace.integrity.fact.${fact.label}`)}</dt>
                    <dd>{formatFactValue(fact.value, language, t)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {hasFindings ? (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-foreground/85">
                  {vi ? "Phát hiện từ rà soát hỗ trợ (tham khảo)" : "Screening findings (advisory)"}
                </p>
                <ul className="space-y-1.5">
                  {findings.map((finding: IntegrityToolFinding) => {
                    const pageNum = extractValidPageNumber(finding.locator);
                    return (
                      <li
                        key={finding.id}
                        className="rounded-md border border-border/75 bg-card px-2.5 py-2 text-[11px] space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-semibold text-foreground">{finding.title}</span>
                          <span
                            className={
                              finding.severity === "BLOCKER"
                                ? "rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive"
                                : finding.severity === "WARNING"
                                  ? "rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                                  : "rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                            }
                          >
                            {formatSeverityLabel(finding.severity, vi)}
                          </span>
                        </div>
                        <p className="leading-relaxed text-muted-foreground">{finding.description}</p>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[10px] text-muted-foreground/85">
                          <span>
                            {finding.checker === "AI_INTEGRITY_ASSISTANT"
                              ? (vi ? "AI hỗ trợ rà soát" : "AI screening assistant")
                              : (vi ? "Đối chiếu tài liệu tham khảo" : "Reference verification")}
                            {finding.locator ? ` · ${finding.locator}` : ""}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {pageNum && onJumpToPdfPage ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-muted/60"
                                onClick={() => onJumpToPdfPage(pageNum)}
                              >
                                <ExternalLink size={10} aria-hidden="true" />
                                {vi ? `Đi tới trang ${pageNum}` : `Jump to page ${pageNum}`}
                              </button>
                            ) : null}
                            {!disabled && onCreateRevisionFromConcern ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted/60"
                                onClick={() =>
                                  openClarificationComposer({
                                    checkKey,
                                    description: finding.recommendedAction || finding.description,
                                    locator: finding.locator,
                                    priority: finding.severity === "BLOCKER" ? "MAJOR" : "MINOR",
                                    sourceIssueId: finding.id,
                                  })
                                }
                              >
                                <Plus size={10} aria-hidden="true" />
                                {vi ? "Tạo yêu cầu làm rõ" : "Request clarification"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {preview.advisoryNotes?.length ? (
              <div className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground space-y-1">
                <p className="font-medium text-foreground/80">
                  {t("reviewWorkspace.integrity.evidenceAdvisoryTag")}
                </p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {preview.advisoryNotes.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {preview.limitations?.length ? (
              <p className="text-[10px] italic text-muted-foreground">
                {preview.limitations[0]}
              </p>
            ) : null}
          </div>
        )}
      </div>
    );
  };

  const renderRowDetail = (check: (typeof scientificIntegrityChecks)[number]) => {
    const entry = value[check.key];
    const isConcern = entry?.status === "CONCERN";
    const isInsufficient = entry?.status === "INSUFFICIENT_EVIDENCE";
    const needsNote = isConcern || isInsufficient;
    const noteText = entry?.note ?? "";
    const trimmedLen = noteText.trim().length;
    const needsMoreChars = needsNote && trimmedLen < CONCERN_MIN_CHARS;
    const hasSuggestionsForCheck = (suggestionsByCriterion[check.key]?.length ?? 0) > 0;
    const noteOnly = check.key === "conflicts" && !hasSuggestionsForCheck;
    const showNoteHint = !noteOnly || (needsMoreChars && (showMissingHighlight || noteText.length > 0));
    const guidance = noteOnly ? undefined : localizeIntegrityGuidance(check.key, language);
    const preview = evidence?.[check.key];
    const isComposerOpen = composerKey === check.key;

    return (
      <div id={`integrity-detail-${check.key}`} className="rw-integrity-detail">
        {/* 1. AI Suggestions (if any — human-confirmed only) */}
        {hasSuggestionsForCheck ? renderAiSuggestionsBlock(check) : null}

        {/* Prior round reference (read-only) */}
        {!noteOnly && previousIntegrity?.checks?.[check.key]?.status ? (() => {
          const prevEntry = previousIntegrity.checks![check.key]!;
          const prevStatusText = formatStatusLabel(prevEntry.status);
          return (
            <div
              className="rounded-md border border-border/75 bg-muted/20 px-2.5 py-2 text-xs space-y-1"
              data-tone={prevEntry.status === "CONCERN" ? "concern" : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {t("reviewWorkspace.priorRound.integrityRefTitle", { round: previousIntegrity.roundNumber })}
                </span>
                <span
                  className="rw-integrity-status-pill"
                  data-tone={
                    prevEntry.status === "CHECKED"
                      ? "checked"
                      : prevEntry.status === "CONCERN"
                        ? "concern"
                        : prevEntry.status === "INSUFFICIENT_EVIDENCE"
                          ? "insufficient"
                          : "na"
                  }
                >
                  {prevStatusText}
                </span>
              </div>
              {(prevEntry.status === "CONCERN" || prevEntry.status === "INSUFFICIENT_EVIDENCE") && prevEntry.note ? (
                <p className="whitespace-pre-wrap leading-5 text-muted-foreground">{prevEntry.note}</p>
              ) : null}
            </div>
          );
        })() : null}

        {/* The explanation belongs to the review draft. Clarification requests are separate. */}
        {needsNote ? (
          <div className={noteOnly ? undefined : "rw-integrity-concern-box"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`integrity-note-${check.key}`}
                className="text-xs font-semibold text-foreground"
              >
                {isInsufficient
                  ? (vi ? "Nêu rõ minh chứng còn thiếu cần nhóm bổ sung" : "Specify what evidence is missing")
                  : t("reviewWorkspace.integrity.noteLabel")}
              </label>
              {showNoteHint && (
                <span
                  className={
                    needsMoreChars
                      ? "text-[11px] font-medium text-amber-700 dark:text-amber-300"
                      : "text-[11px] text-muted-foreground"
                  }
                >
                  {needsMoreChars
                    ? t("reviewWorkspace.integrity.noteMinHint", { current: trimmedLen })
                    : t("reviewWorkspace.integrity.noteReadyHint")}
                </span>
              )}
            </div>
            <textarea
              id={`integrity-note-${check.key}`}
              rows={hasSuggestionsForCheck ? (isNarrowPanel ? 6 : 4) : 2}
              disabled={disabled}
              maxLength={2000}
              placeholder={t("reviewWorkspace.integrity.notePlaceholder")}
              className={`rw-comment-textarea mt-1.5 ${
                needsMoreChars && showMissingHighlight ? "border-amber-500" : ""
              }`}
              value={noteText}
              onChange={e => updateConcernNote(check.key, e.target.value)}
            />

            {!disabled && !noteOnly && onSaveDraft && draftState ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2" data-draft-state={draftState}>
                <span
                  role="status"
                  className={`inline-flex items-center gap-1 text-xs ${draftState === "error" ? "text-destructive" : "text-muted-foreground"}`}
                >
                  {draftState === "saved" ? <Check size={14} className="text-success" aria-hidden="true" /> : null}
                  {draftState === "saving" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                  {draftState === "saved" ? t("reviewWorkspace.draftSaved")
                    : draftState === "saving" ? t("reviewWorkspace.savingDraft")
                    : draftState === "error" ? (vi ? "Chưa lưu được" : "Save failed")
                    : (vi ? "Chưa lưu" : "Unsaved changes")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={draftState === "saved" ? "outline" : "default"}
                  className="h-8 gap-1.5 px-3 text-xs"
                  disabled={draftState === "saving" || draftState === "saved" || submitting}
                  onClick={onSaveDraft}
                >
                  <Save size={13} aria-hidden="true" />
                  {draftState === "error" ? (vi ? "Thử lưu lại" : "Retry save") : (vi ? "Lưu nhận định" : "Save assessment")}
                </Button>
              </div>
            ) : null}

            {!noteOnly && !disabled && onCreateRevisionFromConcern && !isComposerOpen ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() =>
                    openClarificationComposer({
                      checkKey: check.key,
                      description: noteText,
                      priority: "MAJOR",
                    })
                  }
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{t("reviewWorkspace.integrity.createRevisionCta")}</span>
                </Button>
                {composerNotice?.key === check.key ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      role="status"
                      className={
                        composerNotice.type === "added"
                          ? "font-medium text-emerald-700 dark:text-emerald-400"
                          : "font-medium text-amber-700 dark:text-amber-300"
                      }
                    >
                      {composerNotice.type === "added"
                        ? t("reviewWorkspace.matrix.revisionAdded")
                        : t("reviewWorkspace.matrix.revisionDuplicate")}
                    </span>
                    {composerNotice.type === "added" && onNavigateToRevisions ? (
                      <button
                        type="button"
                        className="rw-text-action"
                        onClick={onNavigateToRevisions}
                      >
                        {t("reviewWorkspace.subTab.revisions")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Shared inline clarification composer */}
        {!noteOnly && !disabled && onCreateRevisionFromConcern && isComposerOpen ? (
          <div
            className="rw-inline-composer"
            role="form"
            aria-label={t("reviewWorkspace.integrity.createRevisionCta")}
          >
            <p className="text-[11px] text-muted-foreground">
              {t("reviewWorkspace.integrity.createRevisionHint")}
            </p>
            <textarea
              rows={2}
              maxLength={2000}
              aria-label={t("reviewWorkspace.revisionContentLabel")}
              placeholder={t("reviewWorkspace.revisionPlaceholder")}
              className="rw-comment-textarea"
              value={composerDesc}
              onChange={e => {
                setComposerDesc(e.target.value);
                if (composerNotice?.type === "duplicate") setComposerNotice(null);
              }}
            />
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t("reviewWorkspace.matrix.priorityLabel")}
            >
              {(["MAJOR", "MINOR", "SUGGESTION"] as FeedbackItemPriority[]).map(priority => {
                const active = composerPriority === priority;
                const tone =
                  priority === "MAJOR"
                    ? "major"
                    : priority === "SUGGESTION"
                      ? "suggestion"
                      : "minor";
                const Icon =
                  priority === "MAJOR"
                    ? AlertCircle
                    : priority === "SUGGESTION"
                      ? Lightbulb
                      : AlertTriangle;
                return (
                  <button
                    key={priority}
                    type="button"
                    aria-pressed={active}
                    className="rw-severity-btn"
                    data-active={active ? "true" : undefined}
                    data-tone={tone}
                    onClick={() => setComposerPriority(priority)}
                  >
                    <Icon size={12} aria-hidden="true" />
                    <span>{t(`reviewWorkspace.feedbackFirst.severity.${priority}`)}</span>
                  </button>
                );
              })}
            </div>
            <Input
              className="h-8 text-xs"
              aria-label={t("reviewWorkspace.evidenceLabel")}
              placeholder={t("reviewWorkspace.evidencePlaceholder")}
              value={composerLocator}
              onChange={e => setComposerLocator(e.target.value)}
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setComposerKey(null);
                  setComposerSourceIssueId(null);
                }}
              >
                {t("reviewWorkspace.matrix.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 gap-1 text-xs"
                disabled={!composerDesc.trim()}
                onClick={() => submitConcernComposer(check.key)}
              >
                <Check size={12} aria-hidden="true" />
                <span>{t("reviewWorkspace.matrix.confirmAddRevision")}</span>
              </Button>
            </div>
          </div>
        ) : !needsNote && !noteOnly && composerNotice?.key === check.key ? (
          <div className="flex items-center gap-2 text-xs">
            <span
              role="status"
              className={
                composerNotice.type === "added"
                  ? "font-medium text-emerald-700 dark:text-emerald-400"
                  : "font-medium text-amber-700 dark:text-amber-300"
              }
            >
              {composerNotice.type === "added"
                ? t("reviewWorkspace.matrix.revisionAdded")
                : t("reviewWorkspace.matrix.revisionDuplicate")}
            </span>
            {composerNotice.type === "added" && onNavigateToRevisions ? (
              <button
                type="button"
                className="rw-text-action"
                onClick={onNavigateToRevisions}
              >
                {t("reviewWorkspace.subTab.revisions")}
              </button>
            ) : null}
          </div>
        ) : null}

        {!noteOnly && renderEvidenceBlock(check.key, preview)}

        {/* Optional criterion guidance */}
        {guidance ? (
          <details className="rw-integrity-guidance text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
              {vi ? "Hướng dẫn rà soát tiêu chí" : "Criterion review guidance"}
            </summary>
            <div className="mt-1.5 space-y-1">
              <p className="font-medium text-foreground">{guidance.summary}</p>
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed text-muted-foreground">
                {guidance.points.map((point, idx) => (
                  <li key={idx}>{point}</li>
                ))}
              </ul>
              <p className="text-[11px] italic text-muted-foreground">{guidance.caution}</p>
            </div>
          </details>
        ) : null}
      </div>
    );
  };

  // Compact read-only view (used in ReviewRequestDetailPage history)
  if (variant === "readonly") {
    return (
      <section id="review-integrity" data-no-i18n className="rounded-lg border border-border/75 bg-muted/15 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-primary shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-foreground">{t("reviewWorkspace.integrityTitle")}</h3>
          </div>
          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
            {t("reviewWorkspace.integrity.headerStats", { answered: stats.valid, total: stats.total })}
            {stats.concern > 0 ? ` · ${t("reviewWorkspace.integrity.statConcerns", { count: stats.concern })}` : ""}
          </span>
        </div>
        <ul className="divide-y divide-border/60 rounded-md border border-border/70 bg-background">
          {scientificIntegrityChecks.map(check => {
            const entry = value[check.key];
            const status = entry?.status;
            const title = localizeIntegrityTitle(check.title, language);
            const statusLabel = formatStatusLabel(status);
            const tone =
              status === "CHECKED"
                ? "checked"
                : status === "CONCERN"
                  ? "concern"
                  : status === "INSUFFICIENT_EVIDENCE"
                    ? "insufficient"
                    : status === "NOT_APPLICABLE"
                      ? "na"
                      : "unchecked";
            return (
              <li key={check.key} className="px-3 py-2 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{title}</span>
                  <span className="rw-integrity-status-pill" data-tone={tone}>
                    {statusLabel}
                  </span>
                </div>
                {(status === "CONCERN" || status === "INSUFFICIENT_EVIDENCE") && entry?.note ? (
                  <p className="text-muted-foreground leading-relaxed">{entry.note}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  const pageCount = aiDone && !aiRunning && integrityTools?.analyzedPageCount;
  const scope = isExcerptScope ? (vi ? "Bản trích" : "Excerpt") : (vi ? "Toàn văn" : "Full manuscript");
  const runLabel = aiStatus === "FAILED"
    ? (vi ? "Thử lại" : "Retry")
    : aiStatus === "NOT_RUN"
      ? (vi ? "Rà soát bằng AI" : "Review with AI")
      : (vi ? "Rà soát lại" : "Run again");

  return (
    <section id="review-integrity" data-no-i18n className="rw-integrity-card scroll-mt-24">
      <header className="rw-integrity-header" data-section="screening-results">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles size={15} className="shrink-0 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold">{vi ? "AI hỗ trợ rà soát" : "AI-assisted review"}</h2>
            {revisionNumber ? <span className="rounded bg-muted px-1.5 text-xs font-medium">v{revisionNumber}</span> : null}
          </div>
          {canRunAi && onRunAi ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={aiRunning}
              onClick={() => {
                if (hasPriorFeedback && !isExcerptScope) setComparisonOpen(true);
                onRunAi(aiStatus !== "NOT_RUN");
              }}
            >
              {runLabel}
            </Button>
          ) : null}
        </div>
        <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {integrityTools ? (
            <span className="text-muted-foreground">
              {scope}{pageCount ? (vi ? ` ${pageCount} trang` : ` · ${pageCount}p`) : ""}
            </span>
          ) : null}
          {aiRunning ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
          <span className={aiStatus === "FAILED" && !aiRunning ? "text-destructive" : "font-medium"}>
            {screeningStatus()}
          </span>
        </div>
        <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          <p>{vi ? "AI chỉ đọc nội dung được chia sẻ, không kiểm tra đạo văn hay chấm điểm." : "AI reads shared content only. It does not check for plagiarism or assign grades."}</p>
          {isExcerptScope && integrityTools?.sharedSectionTitles?.length ? (
            <p>{vi ? "Phần được chia sẻ" : "Shared sections"} · {integrityTools.sharedSectionTitles.join(", ")}</p>
          ) : null}
          {canRunAi && onRunAi && !aiRunning && hasPriorFeedback && !isExcerptScope && !comparison?.items.length ? (
            <p>{vi ? "Khi rà soát, AI sẽ đối chiếu với góp ý bạn đã gửi ở bản trước." : "The review will also compare your previous feedback with this revision."}</p>
          ) : null}
          {aiDone && !aiRunning ? [...new Set(integrityTools?.aiLimitations)].map(note => <p key={note}>{note}</p>) : null}
        </div>
      </header>

      {comparison?.items.length ? (
        <details className="border-b px-3.5 py-2.5 text-xs" data-section="feedback-comparison"
          open={comparisonOpen} onToggle={event => setComparisonOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer font-semibold">
            {vi ? `Đối chiếu góp ý v${comparison.revisionNumber} với v${revisionNumber}` : `Feedback on v${comparison.revisionNumber} compared with v${revisionNumber}`}
            <span className="ml-2 font-normal text-muted-foreground">
              {vi ? `${comparison.items.length}/${comparison.total} góp ý` : `${comparison.items.length}/${comparison.total} comments`}
            </span>
          </summary>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {vi ? "AI đối chiếu tối đa 8 góp ý. Bạn quyết định nội dung nào đã được xử lý." : "AI compares up to 8 comments. You decide which changes to accept."}
          </p>
          <ul className="mt-1 divide-y">
            {comparison.items.map((item, i) => (
              <li key={i} className="space-y-1 py-2 leading-relaxed [overflow-wrap:anywhere]">
                <p>{item.feedback}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium">
                    {({
                      ADDRESSED: vi ? "Có dấu hiệu đã xử lý" : "Appears addressed",
                      PARTIAL: vi ? "Đã xử lý một phần" : "Partly addressed",
                      NOT_ADDRESSED: vi ? "Vẫn cần chỉnh sửa" : "Still needs revision",
                      UNCLEAR: vi ? "Chưa đủ căn cứ" : "Insufficient evidence",
                    })[item.status]}
                  </span>
                  {item.pageNumber && item.evidenceQuote && onJumpToPdfPage ? (
                    <button type="button" className="text-primary hover:underline" onClick={() => onJumpToPdfPage(item.pageNumber!)}>
                      {vi ? `Xem trang ${item.pageNumber}` : `View page ${item.pageNumber}`}
                    </button>
                  ) : null}
                </div>
                {item.evidenceQuote ? <blockquote className="border-l-2 pl-2 text-muted-foreground">“{item.evidenceQuote}”</blockquote> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {decisionError ? <p role="alert" className="px-3.5 py-2 text-xs text-destructive">
        {vi ? "Chưa lưu được trạng thái. Vui lòng thử lại." : "Could not save this decision. Please retry."}
      </p> : null}
      {reviewedSuggestions.length > 0 && !disabled ? (
        <details className="border-b px-3.5 py-2 text-xs">
          <summary className="cursor-pointer text-muted-foreground">{vi ? "Đã xem xét" : "Reviewed"} ({reviewedSuggestions.length})</summary>
          {reviewedSuggestions.map(s => (
            <div key={s.id} className="mt-2 flex items-center justify-between gap-2">
              <span>{s.title}</span>
              <button type="button" className="shrink-0 text-primary hover:underline" onClick={() => handleSuggestionDecision(s.id, "RESTORE")}>
                {vi ? "Hoàn tác" : "Undo"}
              </button>
            </div>
          ))}
        </details>
      ) : null}

      {/* =====================================================================
          SECTION B — VẤN ĐỀ CẦN XEM XÉT (Only rendered when real findings exist)
          ===================================================================== */}
      {[false, true].map(needsInformation => {
        const group = screeningIssues.filter(issue => Boolean(issue.needsInformation) === needsInformation);
        if (!group.length) return null;
        return (
        <div key={String(needsInformation)} className="rw-screening-issues-section" data-section={needsInformation ? "information-gaps" : "screening-issues"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground">
              {needsInformation
                ? (vi ? "Nội dung cần bổ sung" : "Information needed")
                : (vi ? `Vấn đề cần xem xét (${group.length})` : `Items to review (${group.length})`)}
            </h3>
          </div>
          <ul className="mt-2 space-y-1.5">
            {group.map(issue => {
              const checkMeta = scientificIntegrityChecks.find(c => c.key === issue.criterionKey);
              const criterionTitle = checkMeta ? localizeIntegrityTitle(checkMeta.title, language) : issue.criterionKey;
              const pageNum = extractValidPageNumber(issue.locator);
              const isOpen = expandedIssueId === issue.id || (needsInformation && expandedIssueId === null && group.length === 1);
              const isConverted = Boolean(convertedIssueIds[issue.id]);
              return (
                <li
                  key={issue.id}
                  data-screening-issue-id={issue.id}
                  className="rounded-md border border-border/80 bg-background px-2.5 py-2 text-xs space-y-1.5"
                >
                  <button
                    type="button"
                    className="flex w-full items-start justify-between gap-2 text-left"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedIssueId(isOpen ? "" : issue.id)}
                  >
                    <span className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                      <span className="block font-semibold leading-snug">{issue.title}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {[issue.locator, criterionTitle].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {isOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                  </button>

                  {isOpen ? (
                    <div className="space-y-1.5 border-t border-border/60 pt-1.5 text-[11px] [overflow-wrap:anywhere]">
                      <p className="text-muted-foreground leading-relaxed">{issue.description}</p>
                      {needsInformation && issue.clarificationDraft !== issue.description ? (
                        <p className="leading-relaxed">{issue.clarificationDraft}</p>
                      ) : issue.evidenceQuote ? (
                        <blockquote className="rounded bg-muted/35 px-2 py-1 italic text-foreground/85">
                          “{issue.evidenceQuote}”
                        </blockquote>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {pageNum && onJumpToPdfPage ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => onJumpToPdfPage(pageNum)}
                      >
                        <ExternalLink size={10} aria-hidden="true" />
                        <span>{vi ? `Xem trang ${pageNum}` : `View page ${pageNum}`}</span>
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px] text-primary"
                      onClick={() => openAndScrollCriterion(issue.criterionKey)}
                    >
                      {vi ? "Xem minh chứng & tiêu chí" : "View evidence & criterion"}
                    </Button>
                    {!disabled && onCreateRevisionFromConcern ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 gap-1 px-2 text-[11px]"
                        disabled={isConverted}
                        onClick={() =>
                          openClarificationComposer({
                            checkKey: issue.criterionKey,
                            description: issue.clarificationDraft,
                            locator: issue.locator,
                            priority: "MINOR",
                            sourceIssueId: issue.id,
                          })
                        }
                      >
                        <Plus size={10} aria-hidden="true" />
                        <span>
                          {isConverted
                            ? (vi ? "Đã tạo yêu cầu làm rõ" : "Clarification added")
                            : needsInformation ? (vi ? "Tạo yêu cầu bổ sung" : "Request information")
                            : (vi ? "Tạo yêu cầu làm rõ" : "Request clarification")}
                        </span>
                      </Button>
                    ) : null}
                    {!disabled ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() => handleSuggestionDecision(issue.suggestionId, "DISMISS")}
                      >
                        {vi ? "Đã xem xét" : "Reviewed"}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        );
      })}

      {/* =====================================================================
          SECTION C — NHẬN ĐỊNH CỦA GIẢNG VIÊN (8-criterion checklist)
          ===================================================================== */}
      <div className="rw-mentor-assessment-head" data-section="mentor-assessment">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">
            {vi ? "Nhận định của giảng viên" : "Mentor assessment"}
          </h3>
          <span
            className="rw-integrity-complete-pill"
            data-state={stats.valid === stats.total ? "done" : "pending"}
          >
            {stats.valid === stats.total ? <Check size={11} aria-hidden="true" /> : null}
            <span>
              {stats.valid === stats.total
                ? t("reviewWorkspace.integrity.completedLabel")
                : vi
                  ? `${stats.valid}/${stats.total} tiêu chí đã nhận định`
                  : `${stats.valid}/${stats.total} criteria assessed`}
            </span>
          </span>
        </div>

        {stats.concern || stats.insufficient || stats.missingNotes ? (
          <div className="rw-integrity-stats" role="status">
            {stats.concern > 0 ? <span>{t("reviewWorkspace.integrity.statConcerns", { count: stats.concern })}</span> : null}
            {stats.insufficient > 0 ? (
              <span>{vi ? `${stats.insufficient} thiếu minh chứng` : `${stats.insufficient} insufficient evidence`}</span>
            ) : null}
            {stats.missingNotes > 0 ? (
              <span className="font-medium text-amber-700 dark:text-amber-300">
                {t("reviewWorkspace.integrity.statMissingNotes", { count: stats.missingNotes })}
              </span>
            ) : null}
          </div>
        ) : null}

        {commentOnly ? (
          <p className="text-[11px] text-muted-foreground">
            {vi
              ? "Không bắt buộc hoàn thành toàn bộ tiêu chí để gửi góp ý."
              : "Completing all criteria is optional when sending comment-only feedback."}
          </p>
        ) : isExcerptScope ? (
          <p className="text-[11px] text-muted-foreground">
            {vi
              ? "Với nội dung nằm ngoài bản trích, chọn Thiếu minh chứng nếu cần nhóm bổ sung hoặc Không áp dụng khi phù hợp."
              : "For areas outside the shared excerpt, choose Insufficient evidence if clarification is needed or N/A where permitted."}
          </p>
        ) : null}
      </div>

      {/* Compact Integrity Matrix (Desktop) OR Segmented List (Narrow panel) */}
      {!isNarrowPanel ? (
        <div className="rw-matrix-wrap">
          <table className="rw-integrity-table" aria-label={t("reviewWorkspace.integrityTitle")}>
            <thead>
              <tr>
                <th scope="col" className="rw-matrix-th-criterion">
                  {t("reviewWorkspace.integrity.colCheck")}
                </th>
                <th scope="col" className="rw-integrity-th-status">
                  {t("reviewWorkspace.integrity.checked")}
                </th>
                <th scope="col" className="rw-integrity-th-status">
                  {t("reviewWorkspace.integrity.concern")}
                </th>
                <th scope="col" className="rw-integrity-th-status">
                  {vi ? "Thiếu minh chứng" : "Insufficient"}
                </th>
                <th scope="col" className="rw-integrity-th-status">
                  {t("reviewWorkspace.integrity.notApplicable")}
                </th>
                <th scope="col" className="rw-integrity-th-info">
                  <span className="sr-only">{t("reviewWorkspace.integrity.infoButton")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {scientificIntegrityChecks.map(check => {
                const entry = value[check.key];
                const status = entry?.status;
                const title = localizeIntegrityTitle(check.title, language);
                const isConcern = status === "CONCERN";
                const isInsufficient = status === "INSUFFICIENT_EVIDENCE";
                const missingNote = (isConcern || isInsufficient) && (entry?.note?.trim().length ?? 0) < CONCERN_MIN_CHARS;
                const isMissing = showMissingHighlight && (!status || missingNote);
                const activeSuggestionCount = (suggestionsByCriterion[check.key] ?? []).filter(s => !dismissedSet.has(s.id)).length;
                const hasDetails = check.key !== "conflicts" || activeSuggestionCount > 0;
                const isExpanded = isConcern || isInsufficient || (hasDetails && expandedKey === check.key);

                return (
                  <Fragment key={check.key}>
                    <tr
                      id={`integrity-row-${check.key}`}
                      className="rw-integrity-row"
                      data-status={status ?? "UNCHECKED"}
                      data-missing={isMissing ? "true" : undefined}
                      data-expanded={isExpanded ? "true" : undefined}
                    >
                      <td className="rw-integrity-td-title">
                        <div className="flex items-center gap-2 min-w-0">
                          {hasDetails ? (
                            <button
                              type="button"
                              className="rw-integrity-title-btn"
                              aria-expanded={isExpanded}
                              aria-controls={`integrity-detail-${check.key}`}
                              onClick={() => toggleRowDetails(check.key)}
                            >
                              <span className="truncate">{title}</span>
                            </button>
                          ) : (
                            <span className="rw-integrity-title">{title}</span>
                          )}
                          {previousIntegrity?.checks?.[check.key]?.status === "CONCERN" ? (
                            <span
                              className="rw-prior-ref-pill rw-prior-ref-concern shrink-0"
                              title={t("reviewWorkspace.priorRound.integrityRefTitle", {
                                round: previousIntegrity.roundNumber,
                              })}
                            >
                              {t("reviewWorkspace.priorRound.priorConcernBadge")}
                            </span>
                          ) : null}
                          {activeSuggestionCount > 0 ? (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary shrink-0">
                              {vi ? "Đề xuất AI" : "AI suggestion"}
                            </span>
                          ) : null}
                          {missingNote ? (
                            <span className="rw-matrix-warn-pill shrink-0">
                              {t("reviewWorkspace.integrity.statMissingNotes", { count: 1 })}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="rw-integrity-td-btn">
                        <button
                          type="button"
                          disabled={disabled}
                          aria-pressed={status === "CHECKED"}
                          aria-label={`${title}: ${t("reviewWorkspace.integrity.checked")}`}
                          title={t("reviewWorkspace.integrity.checked")}
                          className="rw-integrity-choice-btn"
                          data-choice="checked"
                          onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "CHECKED")}
                        >
                          <Check size={14} aria-hidden="true" />
                          <span className="sr-only">{t("reviewWorkspace.integrity.checked")}</span>
                        </button>
                      </td>

                      <td className="rw-integrity-td-btn">
                        <button
                          type="button"
                          disabled={disabled}
                          aria-pressed={status === "CONCERN"}
                          aria-label={`${title}: ${t("reviewWorkspace.integrity.concern")}`}
                          title={t("reviewWorkspace.integrity.concern")}
                          className="rw-integrity-choice-btn"
                          data-choice="concern"
                          onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "CONCERN")}
                        >
                          <AlertTriangle size={14} aria-hidden="true" />
                          <span className="sr-only">{t("reviewWorkspace.integrity.concern")}</span>
                        </button>
                      </td>

                      <td className="rw-integrity-td-btn">
                        <button
                          type="button"
                          disabled={disabled}
                          aria-pressed={status === "INSUFFICIENT_EVIDENCE"}
                          aria-label={`${title}: ${vi ? "Thiếu minh chứng" : "Insufficient evidence"}`}
                          title={vi ? "Thiếu minh chứng" : "Insufficient evidence"}
                          className="rw-integrity-choice-btn"
                          data-choice="insufficient"
                          onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "INSUFFICIENT_EVIDENCE")}
                        >
                          <HelpCircle size={14} aria-hidden="true" />
                          <span className="sr-only">{vi ? "Thiếu minh chứng" : "Insufficient evidence"}</span>
                        </button>
                      </td>

                      <td className="rw-integrity-td-btn">
                        {check.allowNotApplicable ? (
                          <button
                            type="button"
                            disabled={disabled}
                            aria-pressed={status === "NOT_APPLICABLE"}
                            aria-label={`${title}: ${t("reviewWorkspace.integrity.notApplicable")}`}
                            title={t("reviewWorkspace.integrity.notApplicable")}
                            className="rw-integrity-choice-btn"
                            data-choice="na"
                            onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "NOT_APPLICABLE")}
                          >
                            <Minus size={13} aria-hidden="true" />
                            <span className="sr-only">{t("reviewWorkspace.integrity.notApplicable")}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground/45 select-none" aria-hidden="true">
                            —
                          </span>
                        )}
                      </td>

                      <td className="rw-integrity-td-info">
                        {hasDetails && (
                          <button
                            type="button"
                            className="rw-integrity-info-btn"
                            aria-expanded={isExpanded}
                            aria-controls={`integrity-detail-${check.key}`}
                            aria-label={`${title} — ${t("reviewWorkspace.integrity.infoButton")}`}
                            title={t("reviewWorkspace.integrity.infoButton")}
                            onClick={() => toggleRowDetails(check.key)}
                          >
                            {isExpanded ? (
                              <ChevronUp size={14} aria-hidden="true" />
                            ) : (
                              <Info size={14} aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </td>
                    </tr>

                    {isExpanded ? (
                      <tr className="rw-matrix-detail-row">
                        <td colSpan={6} className="p-0">
                          {renderRowDetail(check)}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Narrow-panel & mobile segmented list fallback (zero horizontal overflow) */
        <div className="divide-y divide-border/70">
          {scientificIntegrityChecks.map(check => {
            const entry = value[check.key];
            const status = entry?.status;
            const title = localizeIntegrityTitle(check.title, language);
            const isConcern = status === "CONCERN";
            const isInsufficient = status === "INSUFFICIENT_EVIDENCE";
            const missingNote = (isConcern || isInsufficient) && (entry?.note?.trim().length ?? 0) < CONCERN_MIN_CHARS;
            const isMissing = showMissingHighlight && (!status || missingNote);
            const activeSuggestionCount = (suggestionsByCriterion[check.key] ?? []).filter(s => !dismissedSet.has(s.id)).length;
            const hasDetails = check.key !== "conflicts" || activeSuggestionCount > 0;
            const isExpanded = isConcern || isInsufficient || (hasDetails && expandedKey === check.key);

            return (
              <div
                key={check.key}
                id={`integrity-row-${check.key}`}
                className="p-3 space-y-2"
                data-missing={isMissing ? "true" : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  {hasDetails ? (
                    <>
                      <button
                        type="button"
                        className="rw-integrity-title-btn"
                        aria-expanded={isExpanded}
                        aria-controls={`integrity-detail-${check.key}`}
                        onClick={() => toggleRowDetails(check.key)}
                      >
                        <span>{title}</span>
                      </button>
                      <button
                        type="button"
                        className="rw-integrity-info-btn shrink-0"
                        aria-expanded={isExpanded}
                        aria-controls={`integrity-detail-${check.key}`}
                        aria-label={`${title} — ${t("reviewWorkspace.integrity.infoButton")}`}
                        onClick={() => toggleRowDetails(check.key)}
                      >
                        {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                      </button>
                    </>
                  ) : (
                    <span className="rw-integrity-title">{title}</span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5" role="group" aria-label={title}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={status === "CHECKED"}
                    className="rw-integrity-seg-btn"
                    data-choice="checked"
                    onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "CHECKED")}
                  >
                    <Check size={12} aria-hidden="true" />
                    <span>{t("reviewWorkspace.integrity.checked")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={status === "CONCERN"}
                    className="rw-integrity-seg-btn"
                    data-choice="concern"
                    onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "CONCERN")}
                  >
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>{t("reviewWorkspace.integrity.concern")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={status === "INSUFFICIENT_EVIDENCE"}
                    className="rw-integrity-seg-btn"
                    data-choice="insufficient"
                    onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "INSUFFICIENT_EVIDENCE")}
                  >
                    <HelpCircle size={12} aria-hidden="true" />
                    <span>{vi ? "Thiếu minh chứng" : "Insufficient evidence"}</span>
                  </button>
                  {check.allowNotApplicable ? (
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={status === "NOT_APPLICABLE"}
                      className="rw-integrity-seg-btn"
                      data-choice="na"
                      onClick={() => setCheckStatus(check.key, check.allowNotApplicable, "NOT_APPLICABLE")}
                    >
                      <Minus size={12} aria-hidden="true" />
                      <span>{t("reviewWorkspace.integrity.notApplicableShort")}</span>
                    </button>
                  ) : null}
                </div>

                {isExpanded ? renderRowDetail(check) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Quiet Policy Footnote */}
      <footer className="border-t border-border/60 bg-muted/10 px-3.5 py-2">
        <p className="rw-integrity-disclaimer">{t("reviewWorkspace.integrityDisclaimer")}</p>
      </footer>
    </section>
  );
}
