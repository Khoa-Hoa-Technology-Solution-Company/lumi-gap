import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  scientificIntegrityChecks,
  type AcademicReviewInput,
  type FeedbackItemPriority,
  type IntegrityEvidencePreview,
  type IntegrityExecutionStatus,
  type IntegrityFindingSeverity,
  type IntegrityToolFinding,
  type ReviewCitationSourceDetail,
  type ReviewIntegrityAiSuggestion,
  type ReviewIntegrityEvidenceMap,
  type ReviewIntegrityWorkspaceState,
  type ScientificIntegrityCheckKey,
  type ScientificIntegrityCheckStatus,
} from "@trend/shared-types";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  FileSearch,
  HelpCircle,
  Info,
  Lightbulb,
  Loader2,
  Lock,
  Minus,
  Paperclip,
  Plus,
  RefreshCw,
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

function formatCitationStatus(
  status: ReviewCitationSourceDetail["verificationStatus"],
  vi: boolean,
): string {
  switch (status) {
    case "VERIFIED":
      return vi ? "Khớp metadata" : "Metadata matched";
    case "MISMATCH":
      return vi ? "Không khớp" : "Mismatch";
    case "RETRACTED":
      return vi ? "Đã thu hồi" : "Retracted";
    case "CORRECTED":
      return vi ? "Có đính chính" : "Correction notice";
    case "MISSING_ENTRY":
      return vi ? "Thiếu trong danh mục" : "Missing entry";
    default:
      return vi ? "Chưa xác minh" : "Unverified";
  }
}

interface ScreeningIssueItem {
  id: string;
  criterionKey: ScientificIntegrityCheckKey;
  title: string;
  description: string;
  sourceLabel: string;
  locator?: string;
  evidenceQuote?: string;
  clarificationDraft: string;
  severity: IntegrityFindingSeverity;
  suggestionId?: string;
  isAi: boolean;
}

export function ReviewIntegrityChecklist({
  value,
  onChange,
  disabled,
  variant = "workspace",
  evidence,
  integrityTools,
  revisionNumber,
  isNarrowPanel = false,
  focusedCheckKey = null,
  showMissingHighlight = false,
  commentOnly = false,
  previousIntegrity,
  runningTools = false,
  attachingSimilarity = false,
  onRunAssistedChecks,
  onAttachSimilarityReport,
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
  revisionNumber?: number;
  isNarrowPanel?: boolean;
  focusedCheckKey?: ScientificIntegrityCheckKey | null;
  showMissingHighlight?: boolean;
  commentOnly?: boolean;
  previousIntegrity?: { roundNumber: number; checks?: Checks };
  runningTools?: boolean;
  attachingSimilarity?: boolean;
  onRunAssistedChecks?: (tools?: Array<"references" | "ai_assistant">, forceRerun?: boolean) => void;
  onAttachSimilarityReport?: (input: {
    provider: "Turnitin" | "iThenticate" | "Other";
    reportId?: string;
    checkedAt: string;
    similarityPercent?: number | null;
    reportUrl?: string;
    scope?: string;
    notes?: string;
  }) => Promise<void>;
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
  // Progressive disclosure: Screening details collapsed by default unless a tool failed/needs retry
  const hasToolError = Boolean(
    integrityTools?.tools?.some(tool => tool.status === "FAILED" || tool.status === "UNAVAILABLE"),
  );
  const [detailsOpen, setDetailsOpen] = useState(hasToolError);
  const [showSimilarityForm, setShowSimilarityForm] = useState(false);
  const [showCitationSources, setShowCitationSources] = useState(false);
  const [expandedIssueId, setExpandedIssueId] = useState<string | null>(null);
  const [convertedIssueIds, setConvertedIssueIds] = useState<Record<string, boolean>>({});
  const [acknowledgedFindingIds, setAcknowledgedFindingIds] = useState<Record<string, boolean>>({});

  // External similarity form state
  const [simProvider, setSimProvider] = useState<"Turnitin" | "iThenticate" | "Other">("Turnitin");
  const [simPercent, setSimPercent] = useState("");
  const [simDate, setSimDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [simReportId, setSimReportId] = useState("");
  const [simReportUrl, setSimReportUrl] = useState("");
  const [simScope, setSimScope] = useState("");
  const [simNotes, setSimNotes] = useState("");

  // Human-confirmed AI suggestion local overrides (synced with persisted dismissedSuggestionIds)
  const [localDismissedOverrides, setLocalDismissedOverrides] = useState<Record<string, boolean>>({});
  const [applyingSuggestionNotice, setApplyingSuggestionNotice] = useState<Record<string, string>>({});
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

  // Layer D: Mentor Assessment Progress — strictly independent of tool completion, AI findings, or evidence availability
  const stats = useMemo(() => {
    let answered = 0;
    let valid = 0;
    let checked = 0;
    let concern = 0;
    let insufficient = 0;
    let na = 0;
    let missingNotes = 0;
    for (const check of scientificIntegrityChecks) {
      const entry = value[check.key];
      if (!entry?.status) continue;
      if (entry.status === "NOT_APPLICABLE" && !check.allowNotApplicable) continue;
      answered += 1;
      if (entry.status === "CHECKED") {
        checked += 1;
        valid += 1;
      } else if (entry.status === "NOT_APPLICABLE") {
        na += 1;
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
      answered,
      valid,
      unchecked: scientificIntegrityChecks.length - answered,
      checked,
      concern,
      insufficient,
      na,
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

  const suggestionsByCriterion = useMemo(() => {
    const map: Partial<Record<ScientificIntegrityCheckKey, ReviewIntegrityAiSuggestion[]>> = {};
    for (const s of integrityTools?.aiSuggestions ?? []) {
      const list = map[s.criterionKey] ?? [];
      list.push(s);
      map[s.criterionKey] = list;
    }
    return map;
  }, [integrityTools?.aiSuggestions]);

  // Layer C: Research evidence support count (used ONLY in Screening Details — never as assessment progress)
  const evidenceSupportCount = useMemo(() => {
    if (!evidence) return 0;
    return scientificIntegrityChecks.filter(c => evidence[c.key]?.access === "AVAILABLE").length;
  }, [evidence]);

  const firstAvailableEvidenceKey = useMemo<ScientificIntegrityCheckKey>(() => {
    if (evidence) {
      for (const check of scientificIntegrityChecks) {
        if (check.key !== "conflicts" && evidence[check.key]?.access === "AVAILABLE") {
          return check.key;
        }
      }
    }
    return "data";
  }, [evidence]);

  // Layer B: Screening Findings — unified, deduplicated list of real issues needing mentor review
  const screeningIssues = useMemo<ScreeningIssueItem[]>(() => {
    const items: ScreeningIssueItem[] = [];
    const seenFindingIds = new Set<string>();

    // 1. Active AI suggestions (grounded findings with suggestions)
    for (const sug of integrityTools?.aiSuggestions ?? []) {
      if (dismissedSet.has(sug.id)) continue;
      if (sug.findingId) seenFindingIds.add(sug.findingId);
      items.push({
        id: `sug:${sug.id}`,
        criterionKey: sug.criterionKey,
        title: sug.title,
        description: sug.rationale || sug.suggestedExplanation,
        sourceLabel: vi ? "AI hỗ trợ rà soát" : "AI screening assistant",
        locator: sug.locator,
        evidenceQuote: sug.evidenceQuote,
        clarificationDraft: sug.suggestedClarification || sug.suggestedExplanation,
        severity: sug.category === "REAL_CONCERN" ? "WARNING" : "INFO",
        suggestionId: sug.id,
        isAi: true,
      });
    }

    // 2. Objective tool findings from evidence (citation issues, non-suggestion AI findings)
    if (evidence) {
      for (const check of scientificIntegrityChecks) {
        for (const f of evidence[check.key]?.findings ?? []) {
          if (seenFindingIds.has(f.id) || acknowledgedFindingIds[f.id]) continue;
          // Exclude pure informational "no DOI" notes from headline issues (they remain visible inside criterion evidence)
          if (f.code === "NO_DOI_MANUAL_VERIFICATION") continue;
          seenFindingIds.add(f.id);
          const isAi = f.checker === "AI_INTEGRITY_ASSISTANT";
          items.push({
            id: f.id,
            criterionKey: check.key,
            title: f.title,
            description: f.description,
            sourceLabel: isAi
              ? (vi ? "AI hỗ trợ rà soát" : "AI screening assistant")
              : (vi ? "Đối chiếu tài liệu tham khảo" : "Reference verification"),
            locator: f.locator,
            clarificationDraft: f.recommendedAction || f.description,
            severity: f.severity,
            isAi,
          });
        }
      }
    }

    // 3. High-signal citation source issues (RETRACTED / MISMATCH / MISSING_ENTRY) if not already in evidence findings
    const hasCitationFinding = items.some(item => item.criterionKey === "sources" && !item.isAi);
    if (!hasCitationFinding && integrityTools?.citationSources?.length) {
      for (const src of integrityTools.citationSources) {
        if (!["RETRACTED", "MISMATCH", "MISSING_ENTRY"].includes(src.verificationStatus)) continue;
        const issueId = `cite:${src.key}:${src.verificationStatus}`;
        if (acknowledgedFindingIds[issueId]) continue;
        items.push({
          id: issueId,
          criterionKey: "sources",
          title:
            src.verificationStatus === "RETRACTED"
              ? vi
                ? `Nguồn tham khảo có thông báo thu hồi: ${src.title || src.key}`
                : `Retraction notice reported: ${src.title || src.key}`
              : src.verificationStatus === "MISSING_ENTRY"
                ? vi
                  ? `Trích dẫn thiếu trong danh mục tài liệu: ${src.key}`
                  : `Citation missing from bibliography: ${src.key}`
                : vi
                  ? `Thông tin nguồn tham khảo không khớp: ${src.title || src.key}`
                  : `Reference metadata mismatch: ${src.title || src.key}`,
          description:
            src.reason ||
            (vi
              ? "Cần đối chiếu lại tiêu đề, tác giả, năm xuất bản và ngữ cảnh sử dụng nguồn này."
              : "Verify title, authors, publication year, and citation context."),
          sourceLabel: vi ? "Đối chiếu tài liệu tham khảo" : "Reference verification",
          locator: src.locator,
          clarificationDraft:
            vi
              ? `Vui lòng kiểm tra và làm rõ nguồn tham khảo "${src.title || src.key}" (${formatCitationStatus(src.verificationStatus, true)}).`
              : `Please verify and clarify reference "${src.title || src.key}" (${formatCitationStatus(src.verificationStatus, false)}).`,
          severity: src.verificationStatus === "RETRACTED" ? "BLOCKER" : "WARNING",
          isAi: false,
        });
      }
    }

    return items;
  }, [acknowledgedFindingIds, dismissedSet, evidence, integrityTools?.aiSuggestions, integrityTools?.citationSources, vi]);

  // Layer A: Screening Execution Summary & Always-visible Limitations
  const refTool = integrityTools?.tools?.find(tool => tool.toolId === "references");
  const aiTool = integrityTools?.tools?.find(tool => tool.toolId === "ai_assistant");

  const screeningOverview = useMemo(() => {
    const refDone = refTool?.status === "COMPLETED" || refTool?.status === "PARTIAL";
    const aiDone = aiTool?.status === "COMPLETED";
    const aiRunning = aiTool?.status === "QUEUED" || aiTool?.status === "RUNNING";
    const aiFailed = aiTool?.status === "FAILED";
    const refFailed = refTool?.status === "FAILED" || refTool?.status === "UNAVAILABLE";
    const aiRestricted = aiTool?.status === "RESTRICTED";
    const isStale = refTool?.status === "STALE" || aiTool?.status === "STALE";

    const issueCount = screeningIssues.length;

    let headline: string;
    let tone: "neutral" | "attention" | "error" | "running" = "neutral";
    let primaryAction: { label: string; tools: Array<"references" | "ai_assistant">; forceRerun: boolean } | null = null;

    if (aiRunning) {
      headline = vi ? "Đang rà soát bản thảo bằng AI…" : "AI screening is in progress…";
      tone = "running";
    } else if (isStale) {
      headline = vi
        ? "Kết quả rà soát trước đó thuộc phiên bản hoặc phạm vi cũ."
        : "Previous screening results belong to an older revision or scope.";
      tone = "attention";
      primaryAction = {
        label: vi ? "Rà soát phiên bản này" : "Screen this revision",
        tools: ["references", "ai_assistant"],
        forceRerun: true,
      };
    } else if (aiFailed && refDone) {
      headline = vi
        ? "Đã có kết quả đối chiếu tài liệu tham khảo. AI chưa thể hoàn thành rà soát."
        : "Reference check completed. AI screening could not be completed.";
      tone = "error";
      primaryAction = {
        label: vi ? "Thử lại AI" : "Retry AI",
        tools: ["ai_assistant"],
        forceRerun: true,
      };
    } else if (aiFailed || refFailed) {
      headline = vi
        ? "Một phần rà soát tự động chưa hoàn thành. Bạn vẫn có thể tiếp tục nhận định thủ công."
        : "Automated screening could not be completed. You can continue manual review.";
      tone = "error";
      primaryAction = {
        label: vi ? "Thử lại" : "Retry",
        tools: aiFailed && refFailed ? ["references", "ai_assistant"] : aiFailed ? ["ai_assistant"] : ["references"],
        forceRerun: true,
      };
    } else if (issueCount > 0) {
      headline = vi ? `${issueCount} vấn đề cần xem xét.` : `${issueCount} item(s) need review.`;
      tone = "attention";
    } else if (aiDone) {
      headline = vi
        ? "AI chưa phát hiện vấn đề cụ thể trong phần đã phân tích."
        : "AI found no specific issues within the analyzed scope.";
    } else if (!aiRestricted && aiTool?.canRun) {
      headline = vi
        ? "Thông tin và minh chứng hiện có đã được tải. AI chưa rà soát bản thảo này."
        : "Available submission evidence is loaded. AI has not screened this revision yet.";
      primaryAction = {
        label: refDone ? (vi ? "Rà soát bằng AI" : "Screen with AI") : (vi ? "Bắt đầu rà soát" : "Start screening"),
        tools: refDone ? ["ai_assistant"] : ["references", "ai_assistant"],
        forceRerun: false,
      };
    } else if (refDone) {
      headline = vi
        ? "Đã hoàn thành rà soát nội bộ trong phạm vi được chia sẻ."
        : "Internal screening completed within the shared scope.";
    } else {
      headline = vi
        ? "Thông tin hiện có của bản thảo đã sẵn sàng để giảng viên rà soát."
        : "Available manuscript context is ready for mentor review.";
      if (refTool?.canRun) {
        primaryAction = {
          label: vi ? "Bắt đầu rà soát" : "Start screening",
          tools: ["references"],
          forceRerun: false,
        };
      }
    }

    // Always-visible important limitations (never hidden inside collapsed details)
    const limitations: string[] = [];
    if (integrityTools && !integrityTools.similarityReport) {
      limitations.push(vi ? "Chưa kiểm tra tương đồng văn bản." : "Text similarity has not been checked.");
    }
    if (isExcerptScope) {
      const sections = integrityTools?.sharedSectionTitles?.length
        ? ` (${integrityTools.sharedSectionTitles.join(", ")})`
        : "";
      limitations.push(
        vi
          ? `Chỉ rà soát bản trích được chia sẻ${sections}.`
          : `Screening covers only the shared excerpt${sections}.`,
      );
    }
    if (
      refTool?.status === "COMPLETED" &&
      (integrityTools?.citationSources?.length ?? 0) === 0 &&
      (isExcerptScope || /không có danh mục|không tìm thấy/i.test(refTool.summary))
    ) {
      limitations.push(
        isExcerptScope
          ? (vi ? "Không có danh mục tài liệu tham khảo trong phạm vi này." : "No reference list is included in this excerpt.")
          : (vi ? "Không tìm thấy danh mục tài liệu tham khảo trong bản thảo." : "No reference list was detected in this document."),
      );
    }
    if (aiRestricted) {
      limitations.push(
        vi
          ? "Chính sách dữ liệu của dự án không bật tính năng rà soát bằng AI."
          : "Project data policy disables AI-assisted screening.",
      );
    }

    return {
      headline,
      tone,
      primaryAction,
      limitations,
      hasCompletedAny: Boolean(refDone || aiDone),
    };
  }, [aiTool, integrityTools, isExcerptScope, refTool, screeningIssues.length, vi]);

  // Auto-open details if a tool fails so mentor sees the exact reason
  useEffect(() => {
    if (hasToolError) setDetailsOpen(true);
  }, [hasToolError]);

  // Auto-open and focus a specific check when navigated to from Bottom Bar / Summary / Submit Dialog
  useEffect(() => {
    if (!focusedCheckKey) return;
    setExpandedKey(focusedCheckKey);
    window.requestAnimationFrame(() => {
      const noteEl = document.getElementById(`integrity-note-${focusedCheckKey}`);
      if (noteEl instanceof HTMLTextAreaElement) {
        noteEl.focus();
        return;
      }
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

  const clearApplyingNotice = (checkKey: ScientificIntegrityCheckKey) => {
    setApplyingSuggestionNotice(prev => {
      if (!(checkKey in prev)) return prev;
      const next = { ...prev };
      delete next[checkKey];
      return next;
    });
  };

  const setCheckStatus = (checkKey: ScientificIntegrityCheckKey, allowNA: boolean, nextStatus: CheckStatus) => {
    if (disabled) return;
    if (nextStatus === "NOT_APPLICABLE" && !allowNA) return;
    clearApplyingNotice(checkKey);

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
      window.requestAnimationFrame(() => {
        const noteEl = document.getElementById(`integrity-note-${checkKey}`);
        if (noteEl instanceof HTMLTextAreaElement) noteEl.focus();
      });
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
    clearApplyingNotice(checkKey);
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
    setApplyingSuggestionNotice(prev => ({
      ...prev,
      [check.key]: vi
        ? "Đã áp dụng đề xuất vào nhận định của bạn — bạn có thể chỉnh sửa lại giải thích hoặc đổi trạng thái bất cứ lúc nào."
        : "Suggestion applied to your assessment — you can edit the explanation or change status anytime.",
    }));

    if (targetStatus === "CONCERN" || targetStatus === "INSUFFICIENT_EVIDENCE") {
      window.requestAnimationFrame(() => {
        const noteEl = document.getElementById(`integrity-note-${check.key}`);
        if (noteEl instanceof HTMLTextAreaElement) noteEl.focus();
      });
    }
  };

  /** Dismiss or restore an AI suggestion — strictly independent of Mentor Assessment (NEVER marks CHECKED). */
  const handleSuggestionDecision = (suggestionId: string, action: "DISMISS" | "RESTORE") => {
    setLocalDismissedOverrides(prev => ({ ...prev, [suggestionId]: action === "DISMISS" }));
    void onSuggestionDecision?.(suggestionId, action);
  };

  const acknowledgeScreeningIssue = (issue: ScreeningIssueItem) => {
    if (issue.suggestionId) {
      handleSuggestionDecision(issue.suggestionId, "DISMISS");
    } else {
      setAcknowledgedFindingIds(prev => ({ ...prev, [issue.id]: true }));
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
    const allActiveApplied = activeWithState.length > 0 && !hasUnappliedActiveSuggestion;

    return (
      <div
        className="rounded-md border border-primary/25 bg-primary/[0.04] p-2.5 space-y-2"
        data-ai-suggestion-section={check.key}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <Sparkles size={12} className="text-primary shrink-0" aria-hidden="true" />
            <span>
              {vi
                ? "Đề xuất từ AI (tham khảo — cần giảng viên xác nhận)"
                : "AI suggestion (advisory — requires mentor confirmation)"}
            </span>
          </p>
          {activeSuggestions.length > 0 ? (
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
        ) : hasExistingMentorAssessment && allActiveApplied ? (
          <p
            role="status"
            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
          >
            {vi
              ? `Bạn đã có nhận định (${formatStatusLabel(currentEntry?.status)}) theo đề xuất từ AI — bạn có thể chỉnh sửa lại giải thích hoặc đổi trạng thái bất cứ lúc nào.`
              : `Your assessment (${formatStatusLabel(currentEntry?.status)}) matches this AI suggestion — you can edit the explanation or change status anytime.`}
          </p>
        ) : null}

        {applyingSuggestionNotice[check.key] && !allActiveApplied ? (
          <p role="status" className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            {applyingSuggestionNotice[check.key]}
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

                  <div className="rounded bg-muted/40 px-2 py-1.5 space-y-1">
                    <p className="text-[10px] font-semibold text-foreground/80">
                      {vi ? "Giải thích soạn sẵn:" : "Drafted explanation:"}
                    </p>
                    <p className="text-[11px] text-foreground/90 leading-relaxed">{suggestion.suggestedExplanation}</p>
                    {suggestion.suggestedClarification ? (
                      <p className="text-[10px] text-muted-foreground">
                        <span className="font-medium text-foreground/80">
                          {vi ? "Gợi ý yêu cầu sinh viên làm rõ: " : "Suggested clarification for author: "}
                        </span>
                        {suggestion.suggestedClarification}
                      </p>
                    ) : null}
                  </div>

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
    const hasFindings = Boolean(preview.findings?.length);
    const hasFacts = preview.facts.length > 0;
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
                  {preview.findings!.map((finding: IntegrityToolFinding) => {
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

        {/* 2. Supporting Evidence & Findings */}
        {!noteOnly && renderEvidenceBlock(check.key, preview)}

        {/* 3. Prior Round Reference (read-only) */}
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

        {/* 4. Mentor Explanation Editor (progressive — shown when CONCERN or INSUFFICIENT_EVIDENCE) */}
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
              rows={2}
              disabled={disabled}
              maxLength={2000}
              placeholder={t("reviewWorkspace.integrity.notePlaceholder")}
              className={`rw-comment-textarea mt-1.5 ${
                needsMoreChars && showMissingHighlight ? "border-amber-500" : ""
              }`}
              value={noteText}
              onChange={e => updateConcernNote(check.key, e.target.value)}
            />

            {!noteOnly && !disabled && onCreateRevisionFromConcern && !isComposerOpen ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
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

        {/* 5. Shared Inline Clarification/Revision Composer */}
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

        {/* 6. Optional Criterion Guidance (collapsed by default) */}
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

  const scopeDescriptor = integrityTools
    ? isExcerptScope
      ? vi
        ? `Bản trích${integrityTools.analyzedPageCount ? ` ${integrityTools.analyzedPageCount} trang` : ""}`
        : `Excerpt${integrityTools.analyzedPageCount ? ` · ${integrityTools.analyzedPageCount}p` : ""}`
      : vi
        ? `Toàn văn${integrityTools.analyzedPageCount ? ` · ${integrityTools.analyzedPageCount} trang` : ""}`
        : `Full manuscript${integrityTools.analyzedPageCount ? ` · ${integrityTools.analyzedPageCount}p` : ""}`
    : null;

  return (
    <section id="review-integrity" data-no-i18n className="rw-integrity-card scroll-mt-24">
      {/* =====================================================================
          SECTION A — KẾT QUẢ RÀ SOÁT (Result-centric screening overview)
          ===================================================================== */}
      <header className="rw-integrity-header" data-section="screening-results">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck size={16} className="text-primary shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">{t("reviewWorkspace.integrityTitle")}</h2>
              {revisionNumber ? (
                <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                  v{revisionNumber}
                </span>
              ) : null}
              {scopeDescriptor ? (
                <span className="text-[11px] text-muted-foreground">{scopeDescriptor}</span>
              ) : null}
            </div>
            <p className="text-[11px] text-muted-foreground">{t("reviewWorkspace.integrityHint")}</p>
          </div>

          {!disabled && onRunAssistedChecks && integrityTools?.canRunChecks && screeningOverview.primaryAction ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 px-2.5 text-xs shrink-0"
              disabled={runningTools}
              onClick={() =>
                onRunAssistedChecks(
                  screeningOverview.primaryAction!.tools,
                  screeningOverview.primaryAction!.forceRerun,
                )
              }
            >
              {runningTools ? (
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={12} aria-hidden="true" />
              )}
              <span>{screeningOverview.primaryAction.label}</span>
            </Button>
          ) : null}
        </div>

        {/* Result-first status statement (honest, never certifies misconduct-free) */}
        {integrityTools ? (
          <div className="rw-screening-outcome" data-tone={screeningOverview.tone} role="status" aria-live="polite">
            <p className="text-xs font-medium text-foreground">{screeningOverview.headline}</p>
            {screeningOverview.limitations.length > 0 ? (
              <div className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
                <p className="font-medium text-foreground/75">
                  {vi ? "Giới hạn rà soát:" : "Screening limitations:"}
                </p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {screeningOverview.limitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Progressive Disclosure: Chi tiết rà soát (4 screening sources + single optional similarity attachment point) */}
        {(integrityTools || evidenceSupportCount > 0) ? (
          <details
            open={detailsOpen || showSimilarityForm || showCitationSources}
            onToggle={event => setDetailsOpen(event.currentTarget.open)}
            className="rw-integrity-assisted-strip mt-1 rounded-lg border border-border/75"
          >
            <summary className="rw-integrity-assisted-summary flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                {detailsOpen || showSimilarityForm || showCitationSources ? (
                  <ChevronUp size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <span>{vi ? "Chi tiết rà soát" : "Screening details"}</span>
                {evidenceSupportCount > 0 ? (
                  <span className="text-[11px] font-normal text-muted-foreground">
                    · {vi ? `${evidenceSupportCount}/8 tiêu chí có thông tin hỗ trợ` : `${evidenceSupportCount}/8 criteria with supporting info`}
                  </span>
                ) : null}
              </span>
              {!disabled && onRunAssistedChecks && integrityTools?.canRunChecks && screeningOverview.hasCompletedAny ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                  disabled={runningTools}
                  onClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    onRunAssistedChecks(["references", "ai_assistant"], true);
                  }}
                >
                  {runningTools ? (
                    <Loader2 size={11} className="mr-1 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw size={11} className="mr-1" aria-hidden="true" />
                  )}
                  {vi ? "Kiểm tra lại" : "Re-run"}
                </Button>
              ) : null}
            </summary>

            <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2.5 text-[11px]">
              {integrityTools?.tools?.length ? (
                <ul className="divide-y divide-border/60 rounded-md border border-border/75 bg-background">
                  {integrityTools.tools.map(tool => {
                    const ToolIcon =
                      tool.toolId === "similarity"
                        ? FileSearch
                        : tool.toolId === "references"
                          ? BookOpen
                          : tool.toolId === "ai_assistant"
                            ? Sparkles
                            : Database;
                    const toolLabel =
                      tool.toolId === "similarity"
                        ? (vi ? "Báo cáo tương đồng bên ngoài" : "External similarity report")
                        : tool.toolId === "references"
                          ? (vi ? "Tài liệu tham khảo" : "References & citations")
                          : tool.toolId === "ai_assistant"
                            ? (vi ? "AI hỗ trợ rà soát" : "AI screening assistant")
                            : (vi ? "Minh chứng nghiên cứu" : "Research evidence");
                    const dotTone =
                      tool.status === "FAILED"
                        ? "bg-destructive"
                        : tool.findingCount > 0
                          ? "bg-amber-500"
                          : tool.status === "COMPLETED"
                            ? "bg-emerald-500"
                            : "bg-muted-foreground/40";
                    return (
                      <li key={tool.toolId} className="flex flex-wrap items-start justify-between gap-2 px-2.5 py-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <ToolIcon size={13} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${dotTone}`} aria-hidden="true" />
                              <p className="font-medium text-foreground">{toolLabel}</p>
                              <span className="text-[10px] text-muted-foreground">
                                · {formatExecutionStatus(tool.status, vi)}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground leading-snug">{tool.summary}</p>
                            {tool.toolId === "similarity" && !integrityTools.similarityReport ? (
                              <p className="text-[10px] text-muted-foreground/85">
                                {vi
                                  ? "Nếu đã kiểm tra bản thảo bằng Turnitin hoặc dịch vụ tương đương, bạn có thể bổ sung báo cáo làm minh chứng (tùy chọn)."
                                  : "Optional: if you checked this manuscript via Turnitin or an equivalent service, attach the report as evidence."}
                              </p>
                            ) : null}
                            {tool.toolId === "similarity" && integrityTools.similarityReport ? (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-muted-foreground">
                                <span>{vi ? `Ngày kiểm tra: ${integrityTools.similarityReport.checkedAt}` : `Checked: ${integrityTools.similarityReport.checkedAt}`}</span>
                                {integrityTools.similarityReport.scope ? <span>· {integrityTools.similarityReport.scope}</span> : null}
                                {integrityTools.similarityReport.reportUrl ? (
                                  <a
                                    href={integrityTools.similarityReport.reportUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary underline"
                                  >
                                    {vi ? "Xem báo cáo" : "Open report"}
                                  </a>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {/* SINGLE entry point for external similarity report (no duplicate header button) */}
                          {tool.toolId === "similarity" && !disabled && onAttachSimilarityReport && integrityTools.canAttachSimilarity ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => setShowSimilarityForm(v => !v)}
                            >
                              <Paperclip size={11} className="mr-1" aria-hidden="true" />
                              {integrityTools.similarityReport
                                ? (vi ? "Cập nhật" : "Update")
                                : (vi ? "Bổ sung báo cáo" : "Add report")}
                            </Button>
                          ) : null}

                          {tool.toolId === "references" ? (
                            <>
                              {integrityTools.citationSources.length > 0 ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-2 text-[11px] text-primary"
                                  onClick={() => setShowCitationSources(v => !v)}
                                >
                                  {showCitationSources
                                    ? (vi ? "Ẩn nguồn" : "Hide sources")
                                    : (vi ? `Xem ${integrityTools.citationSources.length} nguồn` : `View ${integrityTools.citationSources.length} sources`)}
                                </Button>
                              ) : null}
                              {!disabled && onRunAssistedChecks && tool.canRun && tool.status !== "COMPLETED" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[11px]"
                                  disabled={runningTools}
                                  onClick={() => onRunAssistedChecks(["references"], tool.status === "FAILED" || tool.status === "PARTIAL" || tool.status === "STALE")}
                                >
                                  {tool.status === "FAILED" || tool.status === "UNAVAILABLE"
                                    ? (vi ? "Thử lại" : "Retry")
                                    : (vi ? "Kiểm tra" : "Check")}
                                </Button>
                              ) : null}
                            </>
                          ) : null}

                          {tool.toolId === "ai_assistant" && !disabled && onRunAssistedChecks && tool.canRun && tool.status !== "COMPLETED" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              disabled={runningTools || tool.status === "QUEUED" || tool.status === "RUNNING"}
                              onClick={() => onRunAssistedChecks(["ai_assistant"], tool.status === "FAILED" || tool.status === "STALE")}
                            >
                              {tool.status === "QUEUED" || tool.status === "RUNNING"
                                ? (vi ? "Đang chạy…" : "Running…")
                                : tool.status === "FAILED"
                                  ? (vi ? "Thử lại" : "Retry")
                                  : (vi ? "Rà soát bằng AI" : "Screen with AI")}
                            </Button>
                          ) : null}

                          {tool.toolId === "research_evidence" && evidenceSupportCount > 0 ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => openAndScrollCriterion(firstAvailableEvidenceKey)}
                            >
                              {vi ? "Xem minh chứng" : "View evidence"}
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}

              {/* Optional External Similarity Report Form */}
              {showSimilarityForm && onAttachSimilarityReport ? (
                <form
                  className="space-y-2 rounded-md border border-border bg-background p-3"
                  onSubmit={async event => {
                    event.preventDefault();
                    await onAttachSimilarityReport({
                      provider: simProvider,
                      similarityPercent: simPercent.trim() ? Number(simPercent) : null,
                      checkedAt: simDate,
                      reportId: simReportId.trim() || undefined,
                      reportUrl: simReportUrl.trim() || undefined,
                      scope: simScope.trim() || undefined,
                      notes: simNotes.trim() || undefined,
                    });
                    setShowSimilarityForm(false);
                  }}
                >
                  <p className="text-xs font-semibold text-foreground">
                    {vi ? "Bổ sung báo cáo tương đồng bên ngoài" : "Add external similarity report"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {vi
                      ? "Báo cáo được lưu với nguồn do giảng viên cung cấp (không phải xác thực trực tiếp từ API Turnitin). Tỷ lệ tương đồng không đồng nghĩa với kết luận đạo văn."
                      : "Stored as mentor-provided evidence (not Turnitin API verified). Similarity percentage is not a plagiarism verdict."}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="space-y-0.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{vi ? "Nguồn báo cáo" : "Provider"}</span>
                      <select
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                        value={simProvider}
                        onChange={e => setSimProvider(e.target.value as "Turnitin" | "iThenticate" | "Other")}
                      >
                        <option value="Turnitin">Turnitin</option>
                        <option value="iThenticate">iThenticate</option>
                        <option value="Other">{vi ? "Khác" : "Other"}</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{vi ? "Tỷ lệ (%) — tuỳ chọn" : "Similarity (%) — opt."}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                        value={simPercent}
                        onChange={e => setSimPercent(e.target.value)}
                        placeholder="VD: 12"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] font-medium text-muted-foreground">{vi ? "Ngày kiểm tra" : "Checked date"}</span>
                      <input
                        type="date"
                        required
                        className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                        value={simDate}
                        onChange={e => setSimDate(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      className="h-7 text-xs"
                      placeholder={vi ? "Mã báo cáo (tuỳ chọn)" : "Report ID (optional)"}
                      value={simReportId}
                      onChange={e => setSimReportId(e.target.value)}
                    />
                    <Input
                      type="url"
                      className="h-7 text-xs"
                      placeholder={vi ? "Link báo cáo HTTP(S) (tuỳ chọn)" : "Report URL (optional)"}
                      value={simReportUrl}
                      onChange={e => setSimReportUrl(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      className="h-7 text-xs"
                      placeholder={vi ? "Phạm vi đã kiểm tra (VD: Toàn văn / Bản trích)" : "Checked scope (e.g., Full draft / Excerpt)"}
                      value={simScope}
                      onChange={e => setSimScope(e.target.value)}
                    />
                    <Input
                      className="h-7 text-xs"
                      placeholder={vi ? "Ghi chú bộ lọc / nhận xét thêm (tuỳ chọn)" : "Exclusions & mentor notes (optional)"}
                      value={simNotes}
                      onChange={e => setSimNotes(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <Button type="submit" size="sm" className="h-7 text-xs" disabled={attachingSimilarity}>
                      {attachingSimilarity ? (vi ? "Đang lưu…" : "Saving…") : (vi ? "Lưu báo cáo" : "Save report")}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowSimilarityForm(false)}>
                      {vi ? "Hủy" : "Cancel"}
                    </Button>
                  </div>
                </form>
              ) : null}

              {/* Per-source Citation Verification Details */}
              {showCitationSources && integrityTools?.citationSources.length ? (
                <div className="space-y-1.5 rounded-md border border-border bg-background p-2.5">
                  <p className="text-[11px] font-semibold text-foreground">
                    {vi ? `Chi tiết đối chiếu ${integrityTools.citationSources.length} nguồn tài liệu` : `Per-source verification (${integrityTools.citationSources.length})`}
                  </p>
                  <ul className="max-h-56 divide-y divide-border/60 overflow-y-auto pr-1">
                    {integrityTools.citationSources.map((src, idx) => (
                      <li key={`${src.key}-${idx}`} className="py-1.5 space-y-0.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-medium text-foreground">
                            {src.title || src.key}
                            {src.year ? ` (${src.year})` : ""}
                          </span>
                          <span
                            data-verification-status={src.verificationStatus}
                            className={
                              src.verificationStatus === "VERIFIED"
                                ? "rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-300"
                                : ["RETRACTED", "MISMATCH", "MISSING_ENTRY"].includes(src.verificationStatus)
                                  ? "rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                                  : "rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                            }
                          >
                            {formatCitationStatus(src.verificationStatus, vi)}
                          </span>
                        </div>
                        {src.authors ? <p className="text-muted-foreground">{src.authors}</p> : null}
                        {src.reason ? <p className="text-muted-foreground">{src.reason}</p> : null}
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                          <span>{src.key}</span>
                          {src.provider ? <span>· {src.provider}</span> : null}
                          {src.doi ? (
                            <a
                              href={`https://doi.org/${encodeURIComponent(src.doi)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary underline"
                            >
                              DOI: {src.doi}
                            </a>
                          ) : null}
                          {src.statusNoticeDoi ? (
                            <a
                              href={`https://doi.org/${encodeURIComponent(src.statusNoticeDoi)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-amber-700 dark:text-amber-300 underline"
                            >
                              {vi ? "Thông báo rút/đính chính" : "Status notice"}
                            </a>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}
      </header>

      {/* =====================================================================
          SECTION B — VẤN ĐỀ CẦN XEM XÉT (Only rendered when real findings exist)
          ===================================================================== */}
      {screeningIssues.length > 0 ? (
        <div className="rw-screening-issues-section" data-section="screening-issues">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground">
              {vi ? `Vấn đề cần xem xét (${screeningIssues.length})` : `Items to review (${screeningIssues.length})`}
            </h3>
            <span className="text-[10px] text-muted-foreground">
              {vi ? "Tham khảo hỗ trợ — giảng viên quyết định cuối cùng" : "Advisory only — mentor decides"}
            </span>
          </div>
          <ul className="mt-2 space-y-1.5">
            {screeningIssues.map(issue => {
              const checkMeta = scientificIntegrityChecks.find(c => c.key === issue.criterionKey);
              const criterionTitle = checkMeta ? localizeIntegrityTitle(checkMeta.title, language) : issue.criterionKey;
              const pageNum = extractValidPageNumber(issue.locator);
              const isOpen = expandedIssueId === issue.id;
              const isConverted = Boolean(convertedIssueIds[issue.id]);
              return (
                <li
                  key={issue.id}
                  data-screening-issue-id={issue.id}
                  className="rounded-md border border-border/80 bg-background px-2.5 py-2 text-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left space-y-0.5"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedIssueId(prev => (prev === issue.id ? null : issue.id))}
                    >
                      <p className="font-semibold text-foreground leading-snug">{issue.title}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {[issue.locator, issue.sourceLabel, criterionTitle].filter(Boolean).join(" · ")}
                      </p>
                    </button>
                    <span
                      className={
                        issue.severity === "BLOCKER"
                          ? "shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive"
                          : issue.severity === "WARNING"
                            ? "shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                            : "shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                      }
                    >
                      {formatSeverityLabel(issue.severity, vi)}
                    </span>
                  </div>

                  {isOpen ? (
                    <div className="space-y-1.5 border-t border-border/60 pt-1.5 text-[11px]">
                      <p className="text-muted-foreground leading-relaxed">{issue.description}</p>
                      {issue.evidenceQuote ? (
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
                            priority: issue.severity === "BLOCKER" ? "MAJOR" : "MINOR",
                            sourceIssueId: issue.id,
                          })
                        }
                      >
                        <Plus size={10} aria-hidden="true" />
                        <span>
                          {isConverted
                            ? (vi ? "Đã tạo yêu cầu làm rõ" : "Clarification added")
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
                        onClick={() => acknowledgeScreeningIssue(issue)}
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
      ) : null}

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

        {/* Independent Mentor Progress Stats (never counts AI findings or evidence count) */}
        <div className="rw-integrity-stats" role="status" aria-live="polite">
          {stats.answered === stats.total && stats.missingNotes > 0 ? (
            <span className="font-medium text-amber-700 dark:text-amber-300">
              {t("reviewWorkspace.integrity.answeredMissingNotes", {
                answered: stats.valid,
                total: stats.total,
                count: stats.missingNotes,
              })}
            </span>
          ) : (
            <>
              <span className="font-medium text-foreground tabular-nums">
                {t("reviewWorkspace.integrity.headerStats", {
                  answered: stats.valid,
                  total: stats.total,
                })}
              </span>
              {stats.unchecked > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t("reviewWorkspace.integrity.statUnchecked", { count: stats.unchecked })}</span>
                </>
              ) : null}
              {stats.concern > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-amber-700 dark:text-amber-300">
                    {t("reviewWorkspace.integrity.statConcerns", { count: stats.concern })}
                  </span>
                </>
              ) : null}
              {stats.insufficient > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-sky-700 dark:text-sky-300">
                    {vi ? `${stats.insufficient} thiếu minh chứng` : `${stats.insufficient} insufficient evidence`}
                  </span>
                </>
              ) : null}
              {stats.missingNotes > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-amber-700 dark:text-amber-300">
                    {t("reviewWorkspace.integrity.statMissingNotes", { count: stats.missingNotes })}
                  </span>
                </>
              ) : null}
            </>
          )}
        </div>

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
                const findingCount = evidence?.[check.key]?.findings?.length ?? 0;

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
                          {findingCount > 0 ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 shrink-0">
                              {findingCount} {vi ? "lưu ý" : "finding(s)"}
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
