import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Quote,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type {
  EvidenceCaptureKind,
  EvidenceContent,
  EvidenceSourceScope,
  EvidenceVerificationStatus,
  ExtractionSuggestion,
  ProjectChatCitation,
  ProjectEvidence,
  ScreeningPaperRow,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { projectChatApi } from "../api/project-chat.api";
import { researchApi } from "../api/project-research.api";
import { useUpdateProjectPaper } from "../hooks/use-projects";
import { useResearchCommand, useResearchResource } from "../hooks/use-project-research";
import { PaperReadingPanel, type SourceCapturePayload } from "./paper-reading-panel";
import type { PdfPinMarker } from "@/features/academic-profile/components/private-evidence-pdf-preview";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import { canLeaveWorkspace, useUnsavedWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";

const blank: EvidenceContent = {
  claim: "",
  quotation: "",
  locator: "",
  context: "",
  methodology: "",
  population: "",
  results: "",
  limitations: "",
  themes: [],
  criteriaValues: {},
};

export const verificationLabels = {
  DRAFT: "AI gợi ý / Bản nháp",
  NEEDS_VERIFICATION: "Cần kiểm chứng",
  VERIFIED: "Đã đối chiếu với nguồn",
  REVISIT: "Cần xem xét lại",
} as const;

export const EVIDENCE_KIND_LABELS: Record<EvidenceCaptureKind, string> = {
  FINDING: "Phát hiện / Kết quả",
  METHOD: "Phương pháp",
  DATASET: "Dữ liệu / Mẫu",
  LIMITATION: "Hạn chế",
  CONCEPT: "Khái niệm / Bối cảnh",
  FUTURE_WORK: "Hướng tương lai",
  CRITIQUE: "Nhận định phản biện",
  OTHER: "Khác",
};

const QUICK_KIND_OPTIONS: Array<{ id: EvidenceCaptureKind; shortLabel: string }> = [
  { id: "FINDING", shortLabel: "Phát hiện" },
  { id: "METHOD", shortLabel: "Phương pháp" },
  { id: "DATASET", shortLabel: "Dữ liệu" },
  { id: "LIMITATION", shortLabel: "Hạn chế" },
  { id: "CONCEPT", shortLabel: "Khái niệm" },
  { id: "FUTURE_WORK", shortLabel: "Hướng tương lai" },
  { id: "CRITIQUE", shortLabel: "Phản biện" },
  { id: "OTHER", shortLabel: "Khác" },
];

function parsePdfPageFromLocator(locator?: string | null): number | null {
  if (!locator) return null;
  const match = locator.match(/(?:pdf\s*p\.?|trang|p\.?)\s*(\d{1,4})\b/i);
  if (!match) return null;
  const page = Number(match[1]);
  return Number.isInteger(page) && page >= 1 && page <= 1000 ? page : null;
}

const CRITICAL_THINKING_PROMPTS = [
  "Phương pháp này có phù hợp với câu hỏi nghiên cứu của nhóm không?",
  "Kết luận của tác giả có được hỗ trợ đầy đủ bởi dữ liệu và kết quả thực nghiệm không?",
  "Những giả định quan trọng nào nằm sau thiết kế hoặc mô hình này?",
  "Có giới hạn nào về mẫu, bối cảnh hoặc dữ liệu ảnh hưởng đến khả năng áp dụng không?",
  "Kết quả có thể khái quát sang bối cảnh hoặc tập dữ liệu khác không?",
  "Nhóm có thể tái sử dụng hoặc đối chiếu thiết kế thực nghiệm này như thế nào?",
] as const;

const PAPER_AI_QUICK_PROMPTS = [
  "Giải thích phương pháp nghiên cứu của bài báo này.",
  "Các kết quả chính được hỗ trợ bởi bằng chứng nào?",
  "Có thể áp dụng hoặc lưu ý gì cho đề tài của nhóm?",
] as const;

interface PaperAiTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: ProjectChatCitation[];
  sourceLabel?: string;
  attachedQuote?: string;
  attachedLocator?: string;
}

export function VerificationBadge({ status = "NEEDS_VERIFICATION" }: { status?: EvidenceVerificationStatus }) {
  return <span className={`evidence-verification evidence-verification-${status.toLowerCase()}`}>{verificationLabels[status]}</span>;
}

export function EvidenceKindTag({ kind }: { kind?: EvidenceCaptureKind }) {
  if (!kind) return null;
  return <span className="evidence-kind-tag">{EVIDENCE_KIND_LABELS[kind]}</span>;
}

const snapshotScope = (item?: ProjectEvidence): EvidenceSourceScope =>
  item?.sourceScope ?? (String(item?.sourceSnapshot.sourceKind ?? "").toUpperCase() === "ABSTRACT" ? "ABSTRACT" : "UNSPECIFIED");

export const scopeLabel = (scope: EvidenceSourceScope, origin?: "SYSTEM" | "DECLARED") => {
  const base =
    scope === "ABSTRACT"
      ? "Dựa trên tóm tắt"
      : scope === "FULL_TEXT"
        ? "Dựa trên nội dung toàn văn"
        : "Chưa xác định phạm vi nguồn";
  if (!origin || scope === "UNSPECIFIED") return base;
  return origin === "SYSTEM" ? `${base} (xác định từ nguồn)` : `${base} (khai báo thủ công)`;
};

function contentOf(item?: ProjectEvidence): EvidenceContent {
  return item
    ? {
      claim: item.claim,
      quotation: item.quotation,
      locator: item.locator,
      context: item.context,
      methodology: item.methodology,
      population: item.population,
      results: item.results,
      limitations: item.limitations,
      themes: item.themes,
      criteriaValues: { ...(item.criteriaValues ?? {}) },
    }
    : { ...blank, criteriaValues: {} };
}

function hasStructuredFields(item?: ProjectEvidence): boolean {
  if (!item) return false;
  const hasMultiFields = [item.context, item.methodology, item.population, item.results, item.limitations].filter(v => v.trim().length > 0).length >= 2;
  const hasCriteria = Object.values(item.criteriaValues ?? {}).some(v => v.trim().length > 0);
  return hasMultiFields || hasCriteria;
}

export function EvidenceEditor({
  projectId,
  item,
  initialPaperId,
  readOnly = false,
  backLabel = "Quay lại Bảng tổng hợp",
  onClose,
}: {
  projectId: string;
  item?: ProjectEvidence;
  initialPaperId?: string;
  readOnly?: boolean;
  backLabel?: string;
  onClose: () => void;
}) {
  const [editingItem, setEditingItem] = useState<ProjectEvidence | undefined>(item);
  const [base, setBase] = useState<EvidenceContent>(() => contentOf(item));
  const [content, setContent] = useState<EvidenceContent>(() => contentOf(item));
  const [paperId, setPaperId] = useState(item?.paperId ?? initialPaperId ?? "");
  const [showPaperPicker, setShowPaperPicker] = useState(!item && !initialPaperId);
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const [sourceQ, setSourceQ] = useState("");
  const [sourcePage, setSourcePage] = useState(1);
  const [themes, setThemes] = useState(item?.themes.join(", ") ?? "");
  const [questionIds, setQuestions] = useState<string[]>(() => item?.relatedQuestions?.map(question => question.id) ?? []);
  const [scope, setScope] = useState<EvidenceSourceScope>(() => snapshotScope(item));
  const [evidenceKind, setEvidenceKind] = useState<EvidenceCaptureKind | undefined>(() => item?.evidenceKind);
  const [structuredMode, setStructuredMode] = useState(() => hasStructuredFields(item));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<ExtractionSuggestion | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [sourceChunkId, setSourceChunk] = useState<string | undefined>();

  // Right pane 3-tab switcher (AI Assistant | Evidence | Shared Team Notes) & layout toggles
  const [rightTab, setRightTab] = useState<"ai" | "evidence" | "notes">("evidence");
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [mobilePane, setMobilePane] = useState<"source" | "work">("source");
  const [sessionPins, setSessionPins] = useState<PdfPinMarker[]>([]);
  const [jumpToPage, setJumpToPage] = useState<{ page: number; key: number } | undefined>(undefined);
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);
  const [quoteExpanded, setQuoteExpanded] = useState(false);
  const [composerOpen, setComposerOpen] = useState(true);
  const [savedSearch, setSavedSearch] = useState("");
  const [savedFilterPinnedOnly, setSavedFilterPinnedOnly] = useState(false);

  // Single-paper grounded AI assistant state (reuses POST /projects/:id/chat, zero auto-AI on open!)
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiTurns, setAiTurns] = useState<PaperAiTurn[]>([]);
  const [aiSending, setAiSending] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [selectedAiPassage, setSelectedAiPassage] = useState<{
    quote: string;
    locator?: string;
    sourceScope?: EvidenceSourceScope;
  } | null>(null);

  // Team reading notes state (strictly separate from Evidence & Direct Quotation)
  const [savedNotes, setSavedNotes] = useState("");
  const [paperNotes, setPaperNotes] = useState("");
  const [notesEditing, setNotesEditing] = useState(false);
  const [notesSavedAt, setNotesSavedAt] = useState<string | null>(null);
  const [notesConflict, setNotesConflict] = useState(false);
  const lastPaperIdRef = useRef(paperId);
  const lastSyncedServerNotesRef = useRef<string | undefined>(undefined);

  const command = useResearchCommand(projectId);
  const updatePaper = useUpdateProjectPaper(projectId);

  const criteria = useResearchResource(
    projectId,
    ["matrix-criteria"],
    () => (typeof researchApi.matrixCriteria === "function" ? researchApi.matrixCriteria(projectId) : Promise.resolve([])),
  );
  const sources = useResearchResource(
    projectId,
    ["evidence-sources", sourceQ, sourcePage],
    () => researchApi.evidenceWorkspace(projectId, { eligibility: "ELIGIBLE", page: sourcePage, pageSize: 20, q: sourceQ }),
  );
  const selectedSource = useResearchResource(
    projectId,
    ["evidence-source-eligibility", paperId],
    () => researchApi.evidenceWorkspace(projectId, { paperId, eligibility: "ALL", page: 1, pageSize: 1 }),
    Boolean(paperId),
  );
  const savedExtractions = useResearchResource(
    projectId,
    ["paper-extractions", paperId, 1],
    () => (typeof researchApi.evidence === "function" ? researchApi.evidence(projectId, { paperId, page: 1, pageSize: 20 }) : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false })),
    Boolean(paperId),
  );
  const suggestions = useResearchResource(
    projectId,
    ["suggestions", paperId],
    () => researchApi.suggestions(projectId, paperId),
    showSuggestions && Boolean(paperId) && !editingItem && !readOnly,
  );

  const selectedPaperMeta =
    selectedSource.data?.items.find(paper => paper.paperId === paperId) ??
    sources.data?.items.find(paper => paper.paperId === paperId);

  // Follow server notes while keeping an unsaved draft or an optimistic local save.
  const notesDirty = paperNotes !== savedNotes;
  const serverNotes = selectedPaperMeta ? (selectedPaperMeta.notes ?? "") : undefined;
  useEffect(() => {
    if (!paperId) return;
    const paperChanged = lastPaperIdRef.current !== paperId;
    if (paperChanged) {
      lastPaperIdRef.current = paperId;
      lastSyncedServerNotesRef.current = serverNotes;
      const incoming = serverNotes ?? "";
      setSavedNotes(incoming);
      setPaperNotes(incoming);
      setNotesSavedAt(selectedPaperMeta?.paperUpdatedAt ?? null);
      setNotesEditing(false);
      setNotesConflict(false);
      setSessionPins([]);
      return;
    }
    if (serverNotes === undefined || serverNotes === lastSyncedServerNotesRef.current) return;
    if (notesDirty) return;
    lastSyncedServerNotesRef.current = serverNotes;
    setSavedNotes(serverNotes);
    setPaperNotes(serverNotes);
    if (selectedPaperMeta?.paperUpdatedAt) {
      setNotesSavedAt(selectedPaperMeta.paperUpdatedAt);
    }
    setNotesConflict(false);
  }, [paperId, serverNotes, selectedPaperMeta?.paperUpdatedAt, notesDirty]);

const evidenceDirty =
  JSON.stringify(content) !== JSON.stringify(base) ||
  themes !== (editingItem?.themes.join(", ") ?? "") ||
  JSON.stringify(questionIds) !== JSON.stringify(editingItem?.relatedQuestions?.map(question => question.id) ?? []) ||
  scope !== snapshotScope(editingItem) ||
  evidenceKind !== editingItem?.evidenceKind ||
  Boolean(suggestion);

useUnsavedWorkspace(!readOnly && (evidenceDirty || notesDirty));

const isEligibleToCreate = Boolean(
  editingItem || selectedSource.data?.items.some(paper => paper.paperId === paperId && paper.eligible),
);
const canSave = Boolean(!readOnly && paperId && content.claim.trim().length >= 3 && !command.isPending && !sources.isError && isEligibleToCreate);

const resetComposerForNew = () => {
  setEditingItem(undefined);
  setBase({ ...blank, criteriaValues: {} });
  setContent({ ...blank, criteriaValues: {} });
  setThemes("");
  setQuestions([]);
  setScope("UNSPECIFIED");
  setEvidenceKind(undefined);
  setSuggestion(null);
  setSourceChunk(undefined);
  setClientKey(crypto.randomUUID());
  setStructuredMode(false);
  setAdvancedOpen(false);
  setQuoteExpanded(false);
};

const loadItemIntoComposer = async (target: ProjectEvidence) => {
  if (evidenceDirty && !(await canLeaveWorkspace())) return;
  const nextContent = contentOf(target);
  setEditingItem(target);
  setBase(nextContent);
  setContent(nextContent);
  setThemes(target.themes.join(", "));
  setQuestions(target.relatedQuestions?.map(q => q.id) ?? []);
  setScope(snapshotScope(target));
  setEvidenceKind(target.evidenceKind);
  setSuggestion(null);
  setSourceChunk(undefined);
  setStructuredMode(hasStructuredFields(target));
  setAdvancedOpen(hasStructuredFields(target));
  setRightTab("evidence");
  setMobilePane("work");
  setComposerOpen(true);
};

  const handleAddPdfPin = (pin: { page: number; xPct: number; yPct: number }): string => {
    const pinId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setSessionPins(prev => [
      ...prev,
      {
        id: pinId,
        page: pin.page,
        xPct: pin.xPct,
        yPct: pin.yPct,
        label: `Vị trí ghim · Trang ${pin.page}`,
        kind: "pending",
      },
    ]);
    return pinId;
  };

  const handleRemovePdfPin = (pinId: string) => {
    setSessionPins(prev => prev.filter(p => p.id !== pinId));
  };

  const handleCapturePassage = (payload: SourceCapturePayload) => {
    if (readOnly) return;
    if (payload.pin) {
      const targetKind: PdfPinMarker["kind"] = payload.action === "note" ? "note" : "evidence";
      const targetLabel =
        payload.action === "note"
          ? `Ghi chú · ${payload.locator}`
          : payload.action === "ask_ai"
            ? `Hỏi AI · ${payload.locator}`
            : `Minh chứng · ${payload.locator}`;
      if (payload.pin.id) {
        const existingId = payload.pin.id;
        setSessionPins(prev => {
          if (prev.some(p => p.id === existingId)) {
            return prev.map(p => (p.id === existingId ? { ...p, label: targetLabel, kind: targetKind } : p));
          }
          return [
            ...prev,
            {
              id: existingId,
              page: payload.pin!.page,
              xPct: payload.pin!.xPct,
              yPct: payload.pin!.yPct,
              label: targetLabel,
              kind: targetKind,
            },
          ];
        });
      } else if (payload.action === "note" || payload.action === "evidence") {
        const pinId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setSessionPins(prev => [
          ...prev,
          {
            id: pinId,
            page: payload.pin!.page,
            xPct: payload.pin!.xPct,
            yPct: payload.pin!.yPct,
            label: targetLabel,
            kind: targetKind,
          },
        ]);
      }
    }
    if (payload.action === "ask_ai") {
      setSelectedAiPassage({
        quote: payload.quotation || `Vị trí ghim tại ${payload.locator}`,
        locator: payload.locator || undefined,
        sourceScope: payload.sourceScope,
      });
      setPanelCollapsed(false);
      setRightTab("ai");
      setMobilePane("work");
      toast.success(
        payload.quotation
          ? "Đã đính kèm đoạn nguồn vào Trợ lý AI — nhập câu hỏi rồi bấm Gửi."
          : `Đã đính kèm vị trí ${payload.locator} vào Trợ lý AI.`,
      );
      return;
    }
    if (payload.action === "note") {
      const snippet = payload.quotation.trim()
        ? `> "${payload.quotation.slice(0, 400)}"${payload.locator ? ` (${payload.locator})` : ""}\n`
        : `[${payload.locator || "PDF"}] `;
      setPaperNotes(prev => (prev.trim() ? `${prev.trimEnd()}\n\n${snippet}` : snippet));
      setNotesEditing(true);
      setPanelCollapsed(false);
      setRightTab("notes");
      setMobilePane("work");
      toast.success(
        payload.quotation.trim()
          ? "Đã chèn đoạn trích vào Ghi chú nhóm."
          : `Đã ghim vị trí ${payload.locator} vào Ghi chú nhóm.`,
      );
      return;
    }
    setContent(prev => {
      const nextLocator = (() => {
        const incoming = payload.locator.trim();
        if (!incoming) return prev.locator;
        const current = prev.locator.trim();
        if (!current) return incoming;
        const existingParts = current.split(",").map(part => part.trim()).filter(Boolean);
        if (existingParts.includes(incoming)) return current;
        return `${current}, ${incoming}`;
      })();
      return {
        ...prev,
        quotation: payload.quotation.trim() ? payload.quotation : prev.quotation,
        locator: nextLocator,
      };
    });
    setScope(payload.sourceScope);
    setSourceChunk(payload.sourceChunkId);
    setQuoteExpanded(false);
    setComposerOpen(true);
    setPanelCollapsed(false);
    setRightTab("evidence");
    setMobilePane("work");
    toast.success(
      payload.quotation.trim()
        ? "Đã gắn đoạn trích & vị trí nguồn vào minh chứng."
        : `Đã gắn vị trí ${payload.locator} vào minh chứng.`,
    );
};

const handleAskPaperAi = async (promptOverride?: string) => {
  const clean = (promptOverride ?? aiQuestion).trim();
  if (!clean || !paperId || aiSending || readOnly) return;
  setAiError(null);
  setAiSending(true);
  const passageToSend = selectedAiPassage ?? undefined;
  const userTurn: PaperAiTurn = {
    id: crypto.randomUUID(),
    role: "user",
    content: clean,
    sourceLabel: passageToSend?.locator ? `Đoạn đính kèm (${passageToSend.locator})` : passageToSend?.quote ? "Đoạn nguồn đính kèm" : undefined,
    attachedQuote: passageToSend?.quote,
    attachedLocator: passageToSend?.locator,
  };
  setAiTurns(prev => [...prev, userTurn]);
  setAiQuestion("");
  try {
    const result = await projectChatApi.sendMessage(
      projectId,
      clean,
      "private",
      crypto.randomUUID(),
      { paperId, ...(passageToSend ? { selectedPassage: passageToSend } : {}) },
    );
    setSelectedAiPassage(null);
    setAiTurns(prev => [
      ...prev,
      {
        id: result.assistantMessage?.id ?? crypto.randomUUID(),
        role: "assistant",
        content: result.answer,
        citations: result.citations,
      },
    ]);
  } catch (error) {
    const data = (error as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response?.data;
    const msg = data?.error?.message ?? data?.message;
    setAiError(typeof msg === "string" && msg.trim() ? msg.trim() : "Không thể gửi câu hỏi AI lúc này. Vui lòng thử lại.");
  } finally {
    setAiSending(false);
  }
};

const saveEvidence = async (draft: boolean) => {
  if (!canSave) return;
  const active = new Set((criteria.data ?? []).map(column => column.id));
  const fields = {
    ...content,
    criteriaValues: Object.fromEntries(Object.entries(content.criteriaValues ?? {}).filter(([key]) => active.has(key))),
    themes: [...new Set(themes.split(",").map(value => value.trim()).filter(Boolean))],
    questionIds,
    draft,
    sourceScope: scope,
    ...(evidenceKind ? { evidenceKind } : {}),
  };
  try {
    await command.mutateAsync(() =>
      editingItem
        ? researchApi.editEvidence(projectId, editingItem.id, { ...fields, expectedVersion: editingItem.version })
        : researchApi.createEvidence(projectId, {
          ...fields,
          paperId,
          origin: suggestion ? "AI_SUGGESTED" : "HUMAN",
          clientKey,
          ...(suggestion?.analysisHash ? { analysisHash: suggestion.analysisHash } : {}),
          ...(suggestion?.corpusPaperId ? { corpusPaperId: suggestion.corpusPaperId } : {}),
          ...(sourceChunkId ? { sourceChunkId } : {}),
        }),
    );
    toast.success(
      editingItem
        ? "Đã cập nhật bản trích xuất minh chứng."
        : draft
          ? "Đã lưu bản nháp minh chứng."
          : "Đã lưu minh chứng để đối chiếu & kiểm chứng.",
    );
    if (item) {
      onClose();
    } else {
      resetComposerForNew();
    }
  } catch {
    // Keep the entire draft and its provenance for correction; expand advanced fields if needed.
    if (content.quotation || content.locator || themes) setAdvancedOpen(true);
  }
};

const saveTeamNotes = async () => {
  if (readOnly || !paperId) return;
  setNotesConflict(false);
  const normalized = paperNotes.trim();
  try {
    await updatePaper.mutateAsync({
      paperId,
      data: {
        notes: normalized || null,
        expectedUpdatedAt: selectedPaperMeta?.paperUpdatedAt,
      },
    });
    setSavedNotes(normalized);
    setPaperNotes(current => current === paperNotes ? normalized : current);
    setNotesSavedAt(new Date().toISOString());
    setNotesEditing(false);
    toast.success("Đã lưu ghi chú đọc bài cho nhóm.");
  } catch (error) {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    if (status === 409) {
      setNotesConflict(true);
      toast.error("Ghi chú vừa được thành viên khác cập nhật. Hãy tải bản mới nhất trước khi lưu.");
    } else {
      toast.error("Không thể lưu ghi chú lúc này. Vui lòng thử lại.");
    }
  }
};

const readingPaperRow: ScreeningPaperRow | null = useMemo(() => {
  if (!paperId) return null;
  const title = selectedPaperMeta?.title ?? editingItem?.sourceTitle ?? "Bài báo nghiên cứu";
  const year =
    selectedPaperMeta?.publicationYear ??
    (typeof editingItem?.sourceSnapshot.publicationYear === "number" ? editingItem.sourceSnapshot.publicationYear : null);
  const doi =
    selectedPaperMeta?.doi ??
    (typeof editingItem?.sourceSnapshot.doi === "string" ? editingItem.sourceSnapshot.doi : null);
  return {
    paperId,
    title,
    authors: selectedPaperMeta?.authors ?? [],
    publicationYear: year ?? 0,
    journalName: selectedPaperMeta?.journalName ?? null,
    doi,
    abstractText: selectedPaperMeta?.abstractText ?? null,
    paperLink: selectedPaperMeta?.paperLink ?? null,
    fullTextAvailable: Boolean(selectedPaperMeta?.fullTextAvailable),
    tags: selectedPaperMeta?.themes ?? [],
    notes: selectedPaperMeta?.notes ?? null,
    proposer: null,
    proposedAt: "",
    proposalReason: "",
    updatedAt: selectedPaperMeta?.paperUpdatedAt ?? "",
    canEditProposal: false,
    legacyStatus: selectedPaperMeta?.screeningStatus ?? "INCLUDED",
    legacyProvenance: false,
    round: null,
  };
}, [paperId, selectedPaperMeta, editingItem]);

const optionalFilledCount =
  (content.quotation.trim() ? 1 : 0) +
  (content.locator.trim() ? 1 : 0) +
  (scope !== "UNSPECIFIED" ? 1 : 0) +
  (themes.trim() ? 1 : 0) +
  (questionIds.length > 0 ? 1 : 0) +
  [content.context, content.methodology, content.population, content.results, content.limitations].filter(v => v.trim().length > 0).length +
  Object.values(content.criteriaValues ?? {}).filter(v => v.trim().length > 0).length;

const savedList = useMemo(() => savedExtractions.data?.items ?? [], [savedExtractions.data?.items]);
const contributorCount =
  selectedPaperMeta?.contributorCount ??
  new Set(savedList.map(entry => entry.extractedById)).size;
const availableQuestions = selectedSource.data?.questions ?? sources.data?.questions ?? [];

// Derive visual PDF margin pins for saved evidence items that reference a PDF page, plus session pins placed directly on the PDF
const pdfPins: PdfPinMarker[] = useMemo(() => {
  const perPageCount = new Map<number, number>();
  const savedPins: PdfPinMarker[] = [];
  for (const saved of savedList) {
    const pageNum = parsePdfPageFromLocator(saved.locator);
    if (!pageNum) continue;
    const idx = perPageCount.get(pageNum) ?? 0;
    perPageCount.set(pageNum, idx + 1);
    savedPins.push({
      id: `evidence:${saved.id}`,
      page: pageNum,
      xPct: 0.955,
      yPct: Math.min(0.9, 0.1 + idx * 0.085),
      label: saved.claim.slice(0, 90),
      kind: "evidence",
    });
  }
  return [...savedPins, ...sessionPins];
}, [savedList, sessionPins]);

const handlePdfPinClick = (pinId: string) => {
  if (pinId.startsWith("evidence:")) {
    const evId = pinId.slice("evidence:".length);
    setPanelCollapsed(false);
    setRightTab("evidence");
    setMobilePane("work");
    setExpandedEvidenceId(evId);
    return;
  }
  const found = sessionPins.find(p => p.id === pinId);
  if (found) {
    setPanelCollapsed(false);
    setRightTab(found.kind === "note" ? "notes" : "evidence");
    setMobilePane("work");
  }
};

const renderStructuredField = (
  key: keyof Omit<EvidenceContent, "themes" | "criteriaValues">,
  label: string,
  placeholder: string,
) => (
  <label key={key} className="evidence-field-label">
    <span>{label}</span>
    <textarea
      rows={3}
      maxLength={key === "locator" ? 500 : 5000}
      placeholder={placeholder}
      value={content[key]}
      onChange={event => {
        if (key === "quotation") setSourceChunk(undefined);
        setContent(value => ({ ...value, [key]: event.target.value }));
      }}
    />
  </label>
);

return (
  <section className="evidence-reading-shell" aria-label="Không gian đọc và trích xuất minh chứng">
    {/* Single Clean Flat Header Bar — Zero Redundant Metadata */}
    <header className="evidence-reading-topbar">
      <div className="evidence-reading-topbar-left">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="evidence-back-btn"
          onClick={async () => {
            if (await canLeaveWorkspace()) onClose();
          }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{backLabel}</span>
        </Button>

        {paperId ? (
          <div className="evidence-reading-title-block">
            <h2>{readingPaperRow?.title ?? "Bài báo nghiên cứu"}</h2>
            <p className="evidence-reading-meta-line">
              {readingPaperRow?.authors?.length ? `${readingPaperRow.authors.slice(0, 3).join(", ")}${readingPaperRow.authors.length > 3 ? " et al." : ""} · ` : ""}
              {readingPaperRow?.publicationYear ?? "Chưa rõ năm"}
              {readingPaperRow?.journalName ? ` · ${readingPaperRow.journalName}` : ""}
              {readingPaperRow?.doi ? ` · DOI: ${readingPaperRow.doi}` : ""}
            </p>
          </div>
        ) : (
          <div className="evidence-reading-title-block">
            <h2>Chọn tài liệu để đọc và trích xuất minh chứng</h2>
            <p className="evidence-reading-meta-line">Chọn một bài báo đã đủ điều kiện từ Thư viện đề tài.</p>
          </div>
        )}
      </div>

      <div className="evidence-reading-topbar-actions">
        {selectedPaperMeta?.eligible && (
          <span className="evidence-accepted-pill">Đã chấp nhận</span>
        )}
        {!readOnly && paperId && !selectedPaperMeta?.fullTextAvailable && (
          <ProjectPdfUploadButton
            projectId={projectId}
            paperId={paperId}
            label="Bổ sung PDF"
            variant="outline"
            size="sm"
          />
        )}
        {!editingItem && !readOnly && paperId && !initialPaperId && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowPaperPicker(v => !v)}>
            {showPaperPicker ? "Ẩn chọn bài" : "Đổi bài báo"}
          </Button>
        )}
        {paperId && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="evidence-collapse-panel-btn"
            onClick={() => setPanelCollapsed(v => !v)}
            title={panelCollapsed ? "Mở lại panel nghiên cứu" : "Thu gọn panel để đọc tập trung"}
          >
            {panelCollapsed ? <PanelRightOpen className="h-4 w-4 mr-1" aria-hidden="true" /> : <PanelRightClose className="h-4 w-4 mr-1" aria-hidden="true" />}
            <span>{panelCollapsed ? "Mở panel" : "Đọc tập trung"}</span>
          </Button>
        )}
        {paperId && (
          <Button asChild variant="outline" size="sm">
            <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(paperId)}`}>
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
              Mở trong Thư viện
            </Link>
          </Button>
        )}
      </div>
    </header>

    {/* Compact Source Picker — ONLY shown when no paper is selected or explicitly requested */}
    {showPaperPicker && !editingItem && !readOnly && (
      <div className="evidence-inline-picker" role="region" aria-label="Chọn bài báo đủ điều kiện">
        <label className="evidence-field-label">
          <span>Tìm nguồn đủ điều kiện</span>
          <Input
            type="search"
            maxLength={200}
            placeholder="Tìm theo tên bài báo, DOI..."
            value={sourceQ}
            onChange={event => {
              setSourceQ(event.target.value);
              setSourcePage(1);
            }}
          />
        </label>
        <label className="evidence-field-label">
          <span>Bài báo</span>
          <select
            value={paperId}
            required
            onChange={async event => {
              const next = event.target.value;
              if (next === paperId) return;
              if (!(await canLeaveWorkspace())) return;
              setPaperId(next);
              resetComposerForNew();
              setShowSuggestions(false);
              if (next) setShowPaperPicker(false);
            }}
          >
            <option value="">Chọn bài báo</option>
            {paperId && !sources.data?.items.some(paper => paper.paperId === paperId) && (
              <option value={paperId}>{selectedPaperMeta?.title ?? "Bài báo đang chọn"}</option>
            )}
            {sources.data?.items.map(paper => (
              <option key={paper.paperId} value={paper.paperId}>
                {paper.title}
              </option>
            ))}
          </select>
        </label>
        {(sourcePage > 1 || sources.data?.hasNext) && (
          <div className="research-actions">
            <Button variant="ghost" type="button" size="sm" disabled={sourcePage === 1} onClick={() => setSourcePage(v => v - 1)}>
              Nguồn trước
            </Button>
            <Button variant="ghost" type="button" size="sm" disabled={!sources.data?.hasNext} onClick={() => setSourcePage(v => v + 1)}>
              Nguồn sau
            </Button>
          </div>
        )}
        {sources.isLoading && <p className="research-help">Đang tải nguồn…</p>}
        {sources.isError && <WorkspaceError error={sources.error} retry={() => void sources.refetch()} />}
        {sources.isSuccess && !sources.data.items.length && (
          <p role="status" className="research-help">
            Chưa có nguồn phù hợp. Hoàn tất sàng lọc trong Thư viện hoặc đổi từ khóa tìm kiếm.
          </p>
        )}
      </div>
    )}

    {/* Mobile Pane Switcher (visible below 960px container width) */}
    {paperId && (
      <div className="evidence-mobile-switch" role="tablist" aria-label="Chuyển đổi khung đọc và ghi chú">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "source"}
          className={mobilePane === "source" ? "is-active" : ""}
          onClick={() => setMobilePane("source")}
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tài liệu nguồn</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "work"}
          className={mobilePane === "work" ? "is-active" : ""}
          onClick={() => setMobilePane("work")}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Minh chứng &amp; Ghi chú ({savedList.length})</span>
        </button>
      </div>
    )}

      {/* Main Container-Responsive Reading + Capture Split (60-65% Source Reader / 35-40% Research Panel) */}
      <div
        className={`evidence-reading-grid ${paperId ? "" : "is-unselected"} ${panelCollapsed ? "is-panel-collapsed" : ""}`}
        data-mobile-pane={mobilePane}
      >
        {/* LEFT PANE: Reused PaperReadingPanel (PDF-first when available, Abstract + Upload banner when missing) */}
        {paperId && readingPaperRow ? (
          <div className="evidence-reading-source-pane" aria-label="Tài liệu nguồn bài báo">
            <PaperReadingPanel
              projectId={projectId}
              paper={readingPaperRow}
              readOnly={readOnly}
              compactHeader
              hideByline
              defaultToPdf
              pdfPins={pdfPins}
              onPdfPinClick={handlePdfPinClick}
              onAddPdfPin={readOnly ? undefined : handleAddPdfPin}
              onRemovePdfPin={readOnly ? undefined : handleRemovePdfPin}
              jumpToPage={jumpToPage}
              onCapturePassage={handleCapturePassage}
            />
          </div>
      ) : (
        <div className="evidence-reading-source-pane evidence-reading-empty-source">
          <BookOpen className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">Chọn một bài báo ở trên để bắt đầu đọc</p>
          <p className="text-xs text-muted-foreground">
            Tài liệu nguồn (PDF toàn văn, Abstract, các đoạn đã lập chỉ mục và phân tích AI có sẵn) sẽ hiển thị trực tiếp tại đây.
          </p>
        </div>
      )}
        {/* RIGHT PANE: Minimal 3-Tab Research Panel (AI Assistant | Evidence | Shared Team Notes) */}
        {!panelCollapsed && (
          <div className="evidence-reading-work-pane" aria-label="Công cụ nghiên cứu của bài báo">
            <div className="evidence-work-tabs" role="tablist" aria-label="Phân tách Trợ lý AI, Minh chứng và Ghi chú">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "ai"}
                className={rightTab === "ai" ? "is-active" : ""}
                onClick={() => setRightTab("ai")}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Trợ lý AI</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "evidence"}
                className={rightTab === "evidence" ? "is-active" : ""}
                onClick={() => setRightTab("evidence")}
              >
                <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Minh chứng ({savedList.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "notes"}
                className={rightTab === "notes" ? "is-active" : ""}
                onClick={() => setRightTab("notes")}
              >
                <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ghi chú nhóm{paperNotes.trim() ? " •" : ""}</span>
              </button>
            </div>
          {rightTab === "ai" ? (
            <div className="evidence-ai-chat-panel" role="region" aria-label="Trợ lý AI hỗ trợ đọc hiểu bài báo">
              <div className="evidence-ai-grounding-bar" role="status">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  {selectedPaperMeta?.fullTextAvailable
                    ? "Phạm vi nguồn: Có toàn văn (AI chỉ dựa trên nội dung đã lập chỉ mục và đoạn bạn chọn)."
                    : "Hiện chỉ có Abstract — AI sẽ không suy diễn chi tiết toàn văn chưa có."}
                </span>
              </div>

              {aiTurns.length === 0 ? (
                <div className="evidence-ai-empty">
                  <h4>Bạn muốn tìm hiểu điều gì?</h4>
                  <p className="research-help">
                    Đặt câu hỏi trực tiếp hoặc bôi đen một đoạn trong tài liệu bên trái rồi chọn <strong>Hỏi AI</strong>. Hệ thống không tự chạy AI hay tiêu credit khi bạn chỉ mở bài báo.
                  </p>
                  {!readOnly && paperId && (
                    <div className="evidence-ai-quick-prompts">
                      {PAPER_AI_QUICK_PROMPTS.map(prompt => (
                        <button
                          key={prompt}
                          type="button"
                          className="evidence-ai-prompt-chip"
                          disabled={aiSending}
                          onClick={() => void handleAskPaperAi(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="evidence-ai-turns" aria-live="polite">
                  {aiTurns.map(turn => (
                    <div key={turn.id} className={`evidence-ai-turn is-${turn.role}`}>
                      {turn.attachedQuote ? (
                        <div className="mb-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1 font-medium">
                              <Quote className="h-3 w-3" aria-hidden="true" />
                              {turn.sourceLabel ?? "Đoạn nguồn đính kèm"}
                            </span>
                            <button
                              type="button"
                              className="text-primary hover:underline"
                              onClick={() =>
                                setSelectedAiPassage({
                                  quote: turn.attachedQuote!,
                                  locator: turn.attachedLocator,
                                })
                              }
                            >
                              Hỏi tiếp đoạn này
                            </button>
                          </div>
                          <p className="mt-1 line-clamp-3 text-foreground/85">“{turn.attachedQuote}”</p>
                        </div>
                      ) : (
                        turn.sourceLabel && <span className="evidence-meta">{turn.sourceLabel}</span>
                      )}
                      <p className="evidence-ai-turn-text">{turn.content}</p>
                      {turn.role === "assistant" && (
                        <div className="evidence-ai-turn-footer">
                          {Boolean(turn.citations?.length) && (
                            <span className="evidence-meta">
                              Nguồn tham chiếu:{" "}
                              {turn.citations!
                                .map(c =>
                                  c.pageNumber
                                    ? `Trang ${c.pageNumber}`
                                    : c.sourceKind === "ABSTRACT"
                                      ? "Tóm tắt"
                                      : c.sourceKind === "FULLTEXT"
                                        ? "Toàn văn"
                                        : "Metadata",
                                )
                                .join(" · ")}
                            </span>
                          )}
                          <span className="evidence-meta">Gợi ý AI tham khảo — không phải minh chứng đã kiểm chứng.</span>
                        </div>
                      )}
                    </div>
                  ))}
                  {aiSending && (
                    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                      <span>Đang phân tích theo nguồn hiện có…</span>
                    </p>
                  )}
                </div>
              )}

              {selectedAiPassage && (
                <div className="evidence-attached-quote" role="region" aria-label="Đoạn nguồn đính kèm cho câu hỏi AI">
                  <div className="evidence-attached-quote-head">
                    <span className="evidence-attached-quote-meta">
                      <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đoạn nguồn đính kèm</span>
                      {selectedAiPassage.locator && <strong>· {selectedAiPassage.locator}</strong>}
                    </span>
                    <button
                      type="button"
                      className="evidence-icon-close"
                      aria-label="Bỏ đoạn nguồn khỏi câu hỏi AI"
                      onClick={() => setSelectedAiPassage(null)}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <blockquote className="is-clamped">“{selectedAiPassage.quote}”</blockquote>
                </div>
              )}

              {aiError && (
                <p role="alert" className="evidence-warning">
                  {aiError}
                </p>
              )}

              {!readOnly && (
                <form
                  className="evidence-ai-composer"
                  onSubmit={event => {
                    event.preventDefault();
                    void handleAskPaperAi();
                  }}
                >
                  <Input
                    aria-label="Đặt câu hỏi cho Trợ lý AI về bài báo này"
                    placeholder="Đặt câu hỏi về phương pháp, kết quả hoặc hạn chế của bài báo…"
                    value={aiQuestion}
                    maxLength={2000}
                    disabled={!paperId || aiSending}
                    onChange={event => setAiQuestion(event.target.value)}
                  />
                  <Button type="submit" size="sm" disabled={!paperId || aiSending || !aiQuestion.trim()}>
                    <Send className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Gửi
                  </Button>
                </form>
              )}
            </div>
          ) : rightTab === "evidence" ? (
            <div className="evidence-work-stack">
              {!readOnly && savedList.length > 0 && !composerOpen && !editingItem && !content.claim.trim() && !content.quotation.trim() && !content.locator.trim() ? (
                <div className="evidence-composer-collapsed-bar">
                  <span className="text-xs text-muted-foreground">
                    Bôi đen chữ hoặc ghim trên PDF để tạo nhanh minh chứng.
                  </span>
                  <Button type="button" size="sm" onClick={() => setComposerOpen(true)}>
                    + Thêm minh chứng
                  </Button>
                </div>
              ) : !readOnly && (
                <form
                  className="evidence-capture-composer research-editor"
                  aria-label="Trích xuất nghiên cứu"
                  onSubmit={event => {
                    event.preventDefault();
                    void saveEvidence(false);
                  }}
                >
                  <div className="evidence-composer-header">
                    <h3>{editingItem ? `Chỉnh sửa minh chứng (v${editingItem.version})` : "Tạo minh chứng mới"}</h3>
                    {editingItem ? (
                      <button type="button" className="evidence-inline-link" onClick={resetComposerForNew}>
                        Hủy sửa · Tạo mới
                      </button>
                    ) : savedList.length > 0 ? (
                      <button
                        type="button"
                        className="evidence-inline-link"
                        onClick={() => setComposerOpen(false)}
                      >
                        Thu gọn biểu mẫu
                      </button>
                    ) : null}
                  </div>

                  {!editingItem && paperId && selectedSource.isSuccess && !isEligibleToCreate && (
                    <p role="status" className="evidence-warning">
                      Bài đang chọn chưa đủ điều kiện phân tích. Hoàn tất quy trình sàng lọc trước khi thêm trích xuất.
                    </p>
                  )}
                  {selectedSource.isError && <WorkspaceError error={selectedSource.error} retry={() => void selectedSource.refetch()} />}

                  {/* Attached Source Passage or Pin Strip (clamped cleanly to 3 lines by default) */}
                  {(content.quotation.trim().length > 0 || content.locator.trim().length > 0) && (
                    <div className="evidence-attached-quote" role="region" aria-label="Đoạn nguồn đính kèm">
                      <div className="evidence-attached-quote-head">
                        <span className="evidence-attached-quote-meta">
                          {content.quotation.trim() ? (
                            <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <strong>{content.locator || "Nguồn đính kèm"}</strong>
                          {scope !== "UNSPECIFIED" && (
                            <span>· {scope === "FULL_TEXT" ? "Toàn văn" : "Tóm tắt"}</span>
                          )}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {content.quotation.trim().length > 180 ? (
                            <button
                              type="button"
                              className="evidence-inline-link text-[11px]"
                              onClick={() => setQuoteExpanded(v => !v)}
                            >
                              {quoteExpanded ? "Thu gọn" : "Xem đầy đủ"}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="evidence-icon-close"
                            aria-label="Gỡ đoạn trích đính kèm"
                            onClick={() => {
                              setSourceChunk(undefined);
                              setQuoteExpanded(false);
                              setContent(prev => ({ ...prev, quotation: "", locator: "" }));
                            }}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {content.quotation.trim().length > 0 && (
                        <blockquote className={quoteExpanded ? "" : "is-clamped"}>“{content.quotation}”</blockquote>
                      )}
                    </div>
                  )}

                  {/* Minimal Single Primary Input */}
                  <label className="evidence-field-label evidence-primary-field">
                    <span>Nội dung trích xuất</span>
                    <textarea
                      required
                      rows={3}
                      maxLength={5000}
                      placeholder="Ghi lại phát hiện, phương pháp hoặc nhận định chính bằng lời của bạn…"
                      value={content.claim}
                      onChange={event => setContent(value => ({ ...value, claim: event.target.value }))}
                    />
                  </label>

                  {/* Single Compact Control Row: Kind dropdown | Unified Mở rộng toggle | On-demand AI button */}
                  <div className="evidence-compact-toolbar" role="toolbar" aria-label="Tùy chọn trích xuất">
                    <select
                      aria-label="Phân loại nội dung"
                      className="evidence-kind-select"
                      value={evidenceKind ?? ""}
                      onChange={event =>
                        setEvidenceKind((event.target.value || undefined) as EvidenceCaptureKind | undefined)
                      }
                    >
                      <option value="">Loại: Chung</option>
                      {QUICK_KIND_OPTIONS.map(option => (
                        <option key={option.id} value={option.id}>
                          {option.shortLabel}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className={`evidence-disclosure-toggle evidence-toolbar-chip ${advancedOpen || structuredMode ? "is-active" : ""}`}
                      aria-expanded={advancedOpen || structuredMode}
                      onClick={() => {
                        if (advancedOpen || structuredMode) {
                          setAdvancedOpen(false);
                          setStructuredMode(false);
                        } else {
                          setAdvancedOpen(true);
                        }
                      }}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{advancedOpen || structuredMode ? "Thu gọn" : "Mở rộng"}</span>
                      {optionalFilledCount > 0 && (
                        <span className="evidence-disclosure-count">{optionalFilledCount}</span>
                      )}
                    </button>

                    {!editingItem && paperId && (
                      <button
                        type="button"
                        className={`evidence-toolbar-chip ${showSuggestions ? "is-active" : ""}`}
                        aria-pressed={showSuggestions}
                        onClick={() => setShowSuggestions(v => !v)}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        <span>Gợi ý AI</span>
                      </button>
                    )}
                  </div>

                  {/* Unified Progressive Disclosure Drawer (Provenance + Optional Structured Analysis + Prompts) */}
                  {(advancedOpen || structuredMode) && (
                    <div className="evidence-disclosure-panel" role="region" aria-label="Thông tin mở rộng của minh chứng">
                      <div className="evidence-locator-row">
                        <label className="evidence-field-label">
                          <span>Vị trí nguồn</span>
                          <Input
                            maxLength={500}
                            placeholder="PDF p. 4, Table 2, Abstract…"
                            value={content.locator}
                            onChange={event => setContent(value => ({ ...value, locator: event.target.value }))}
                          />
                        </label>
                        <label className="evidence-field-label">
                          <span>Phạm vi nguồn</span>
                          <select value={scope} onChange={event => setScope(event.target.value as EvidenceSourceScope)}>
                            <option value="UNSPECIFIED">Chưa xác định</option>
                            <option value="ABSTRACT">Từ tóm tắt</option>
                            <option value="FULL_TEXT">Từ toàn văn</option>
                          </select>
                        </label>
                      </div>

                      <label className="evidence-field-label">
                        <span>Đoạn trích nguyên văn</span>
                        <textarea
                          rows={2}
                          maxLength={5000}
                          placeholder="Bôi đen trên PDF bên trái hoặc dán câu nguyên văn từ bài báo…"
                          value={content.quotation}
                          onChange={event => {
                            setSourceChunk(undefined);
                            setContent(value => ({ ...value, quotation: event.target.value }));
                          }}
                        />
                      </label>

                      <label className="evidence-field-label">
                        <span>Chủ đề</span>
                        <Input
                          value={themes}
                          maxLength={1000}
                          placeholder="Ngăn cách bằng dấu phẩy (vd: transformer, clinical trial)"
                          onChange={event => setThemes(event.target.value)}
                        />
                      </label>

                      {availableQuestions.length > 0 && (
                        <div className="evidence-rq-inline">
                          <span className="evidence-rq-inline-label">Research Question liên quan</span>
                          <div className="evidence-rq-checkbox-list">
                            {availableQuestions.map((question, index) => (
                              <label className="research-check" key={question.id}>
                                <input
                                  type="checkbox"
                                  checked={questionIds.includes(question.id)}
                                  onChange={event =>
                                    setQuestions(value =>
                                      event.target.checked ? [...value, question.id] : value.filter(id => id !== question.id),
                                    )
                                  }
                                />
                                <span>
                                  RQ{index + 1}: {question.text}
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="evidence-structured-toggle-row">
                        <button
                          type="button"
                          className="evidence-inline-toggle-link"
                          aria-expanded={structuredMode}
                          onClick={() => setStructuredMode(v => !v)}
                        >
                          {structuredMode ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{structuredMode ? "Ẩn trường phân tích cấu trúc" : "Phân tích có cấu trúc (phương pháp, mẫu, kết quả, hạn chế)"}</span>
                        </button>
                      </div>

                      {structuredMode && (
                        <div className="evidence-structured-section" role="region" aria-label="Trường phân tích có cấu trúc">
                          <div className="evidence-structured-grid">
                            {renderStructuredField("context", "Mục tiêu & bối cảnh", "Mục tiêu hoặc bài toán chính…")}
                            {renderStructuredField("methodology", "Phương pháp", "Thiết kế, mô hình hoặc quy trình…")}
                            {renderStructuredField("population", "Dữ liệu / Mẫu", "Bộ dữ liệu, kích thước mẫu…")}
                            {renderStructuredField("results", "Kết quả & chỉ số", "Số liệu thực nghiệm cụ thể…")}
                            {renderStructuredField("limitations", "Hạn chế", "Giới hạn về mẫu, dữ liệu hoặc giả định…")}
                          </div>

                          {!!criteria.data?.length && (
                            <fieldset className="evidence-matrix-fields">
                              <legend>
                                Tiêu chí dự án <span>(tùy chọn)</span>
                              </legend>
                              {criteria.data.map(column => (
                                <label key={column.id} className="evidence-field-label">
                                  <span>{column.label}</span>
                                  {column.description && <small className="research-help">{column.description}</small>}
                                  <textarea
                                    rows={2}
                                    maxLength={2000}
                                    value={content.criteriaValues?.[column.id] ?? ""}
                                    onChange={event =>
                                      setContent(value => ({
                                        ...value,
                                        criteriaValues: { ...(value.criteriaValues ?? {}), [column.id]: event.target.value },
                                      }))
                                    }
                                  />
                                </label>
                              ))}
                            </fieldset>
                          )}
                        </div>
                      )}

                      <details className="evidence-critical-prompts">
                        <summary>
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Gợi ý câu hỏi phản biện</span>
                        </summary>
                        <ul>
                          {CRITICAL_THINKING_PROMPTS.map(prompt => (
                            <li key={prompt}>{prompt}</li>
                          ))}
                        </ul>
                      </details>
                    </div>
                  )}

                  {/* Inline On-Demand AI Suggestions Drawer — Zero footprint until clicked, zero auto-fetch */}
                  {showSuggestions && !editingItem && paperId && (
                    <div className="evidence-ai-inline-drawer" role="region" aria-label="Gợi ý AI cho bài báo">
                      <div className="evidence-ai-inline-head">
                        <span className="evidence-meta">
                          Chọn từng ý hữu ích làm bản nháp — không tự chép hay kiểm chứng thay bạn.
                        </span>
                        <button
                          type="button"
                          className="evidence-icon-close"
                          aria-label="Đóng gợi ý AI"
                          onClick={() => setShowSuggestions(false)}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      {suggestions.isLoading ? (
                        <WorkspaceLoading />
                      ) : suggestions.isError ? (
                        <WorkspaceError error={suggestions.error} />
                      ) : !suggestions.data?.length ? (
                        <p className="research-help">
                          Chưa có gợi ý lưu sẵn. Bạn có thể dùng tab &ldquo;Trợ lý AI&rdquo; hoặc bôi đen trực tiếp trên PDF.
                        </p>
                      ) : (
                        <ul className="evidence-ai-item-list">
                          {suggestions.data.map((value, index) => (
                            <li key={`${value.corpusPaperId ?? value.analysisHash}-${index}`} className="evidence-ai-item-card">
                              <div className="evidence-ai-item-top">
                                <EvidenceKindTag kind={value.evidenceKind} />
                                {value.content.locator && <span className="evidence-meta">{value.content.locator}</span>}
                                <span className="evidence-meta">AI gợi ý</span>
                              </div>
                              <p className="evidence-ai-item-text">{value.content.claim}</p>
                              {value.content.quotation && (
                                <blockquote className="evidence-ai-item-quote">“{value.content.quotation}”</blockquote>
                              )}
                              <div className="research-actions">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={async () => {
                                    if (evidenceDirty && !(await canLeaveWorkspace())) return;
                                    setSuggestion(value);
                                    setContent(value.content);
                                    setThemes(value.content.themes.join(", "));
                                    setEvidenceKind(value.evidenceKind);
                                    setSourceChunk(value.sourceChunkId);
                                    setScope(
                                      value.sourceScope ??
                                      (selectedPaperMeta?.fullTextAvailable ? "UNSPECIFIED" : "ABSTRACT"),
                                    );
                                    setShowSuggestions(false);
                                  }}
                                >
                                  Dùng làm bản nháp
                                </Button>
                                {suggestion === value && (
                                  <Button type="button" variant="ghost" size="sm" onClick={() => setSuggestion(null)}>
                                    Bỏ chọn gợi ý
                                  </Button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {suggestion && (
                    <p role="status" className="evidence-warning">
                      AI gợi ý / Bản nháp. Nguồn gốc AI vẫn được giữ sau khi bạn sửa; lưu không đồng nghĩa đã kiểm chứng.
                    </p>
                  )}

                  {command.isError && <WorkspaceError error={command.error} />}

                  <div className="research-actions evidence-editor-actions">
                    <Button type="submit" size="sm" disabled={!canSave}>
                      {editingItem ? "Cập nhật trích xuất" : "Lưu để kiểm chứng"}
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={!canSave} onClick={() => void saveEvidence(true)}>
                      Lưu bản nháp
                    </Button>
                  </div>
                </form>
              )}

              {/* Saved Evidence Items & Active PDF Pins for THIS Paper */}
              {paperId && (() => {
                const q = savedSearch.trim().toLowerCase();
                const filteredSaved = savedList.filter(saved => {
                  if (savedFilterPinnedOnly && !parsePdfPageFromLocator(saved.locator)) return false;
                  if (!q) return true;
                  return (
                    saved.claim.toLowerCase().includes(q) ||
                    saved.quotation.toLowerCase().includes(q) ||
                    saved.locator.toLowerCase().includes(q)
                  );
                });
                return (
                  <div className="evidence-saved-list-panel" aria-label="Minh chứng đã lưu của bài báo">
                    <div className="evidence-saved-list-header">
                      <h4>
                        Minh chứng đã lưu ({savedList.length}
                        {contributorCount > 0 ? ` · ${contributorCount} người đóng góp` : ""})
                      </h4>
                      {savedList.length > 0 && (
                        <button
                          type="button"
                          className={`evidence-pin-filter-chip ${savedFilterPinnedOnly ? "is-active" : ""}`}
                          onClick={() => setSavedFilterPinnedOnly(v => !v)}
                        >
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                          <span>Có vị trí PDF</span>
                        </button>
                      )}
                    </div>

                    {savedList.length > 2 && (
                      <Input
                        className="h-8 text-xs"
                        placeholder="Tìm nhanh trong minh chứng đã lưu…"
                        value={savedSearch}
                        onChange={e => setSavedSearch(e.target.value)}
                      />
                    )}

                    {sessionPins.length > 0 && (
                      <div className="evidence-session-pins-bar" role="region" aria-label="Vị trí vừa ghim trên PDF">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Vị trí vừa ghim trên PDF ({sessionPins.length}):
                        </span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {sessionPins.map((pin, idx) => (
                            <button
                              key={pin.id}
                              type="button"
                              className="evidence-page-jump-btn"
                              style={{ marginLeft: 0 }}
                              onClick={() => {
                                setJumpToPage({ page: pin.page, key: Date.now() });
                                setMobilePane("source");
                              }}
                            >
                              <MapPin className="h-3 w-3" aria-hidden="true" />
                              <span>#{idx + 1} · Trang {pin.page}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {savedExtractions.isLoading ? (
                      <WorkspaceLoading />
                    ) : savedExtractions.isError ? (
                      <WorkspaceError error={savedExtractions.error} retry={() => void savedExtractions.refetch()} />
                    ) : !savedList.length ? (
                      <p className="research-help">
                        Chưa có minh chứng. Bôi đen chữ hoặc ghim vị trí trên PDF bên trái để lưu nhanh.
                      </p>
                    ) : !filteredSaved.length ? (
                      <p className="research-help">Không tìm thấy minh chứng phù hợp với bộ lọc hiện tại.</p>
                    ) : (
                      filteredSaved.map(saved => {
                        const pdfPage = parsePdfPageFromLocator(saved.locator);
                        return (
                          <details
                            className="evidence-record"
                            key={saved.id}
                            open={expandedEvidenceId === saved.id ? true : undefined}
                            onToggle={event => {
                              if (event.currentTarget.open) setExpandedEvidenceId(saved.id);
                              else if (expandedEvidenceId === saved.id) setExpandedEvidenceId(null);
                            }}
                          >
                            <summary>
                              <div className="evidence-record-summary-body">
                                <div className="evidence-record-top-row">
                                  <span className="evidence-record-claim">{saved.claim}</span>
                                  <VerificationBadge status={saved.verificationStatus} />
                                </div>
                                <div className="evidence-record-meta-row">
                                  {pdfPage && (
                                    <button
                                      type="button"
                                      className="evidence-page-jump-btn"
                                      style={{ marginLeft: 0 }}
                                      title={`Đi tới trang ${pdfPage} trên PDF`}
                                      onClick={event => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        setJumpToPage({ page: pdfPage, key: Date.now() });
                                        setMobilePane("source");
                                      }}
                                    >
                                      <MapPin className="h-3 w-3" aria-hidden="true" />
                                      <span>Trang {pdfPage}</span>
                                    </button>
                                  )}
                                  {saved.evidenceKind && <EvidenceKindTag kind={saved.evidenceKind} />}
                                  <span className="evidence-meta">
                                    v{saved.version} · {saved.origin === "AI_SUGGESTED" ? "AI gợi ý" : saved.extractedByName ?? "Thành viên"}
                                  </span>
                                </div>
                              </div>
                            </summary>
                            <EvidenceDetail
                              projectId={projectId}
                              item={saved}
                              readOnly={readOnly}
                              onEdit={() => void loadItemIntoComposer(saved)}
                            />
                          </details>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </div>
          ) : (
            /* TAB 2: SHARED TEAM READING NOTES (Strictly Separate from Evidence & Quotation!) */
            (() => {
                const hasSavedNotes = savedNotes.trim().length > 0;
                const showNotesEditor = !readOnly && (notesEditing || notesDirty || !hasSavedNotes);
                const formattedSavedAt = notesSavedAt ? new Date(notesSavedAt).toLocaleString("vi-VN", {
                  hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric",
                }) : null;
              return (
              <div className="evidence-notes-panel" role="region" aria-label="Ghi chú đọc bài dùng chung của nhóm">
                {notesConflict && (
                  <div role="alert" className="evidence-notes-conflict">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Ghi chú vừa được cập nhật ở nơi khác. Nội dung bạn đang viết vẫn được giữ lại.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const latest = selectedPaperMeta?.notes ?? "";
                        lastSyncedServerNotesRef.current = latest;
                        setNotesSavedAt(selectedPaperMeta?.paperUpdatedAt ?? null);
                        setSavedNotes(latest);
                        setPaperNotes(latest);
                        setNotesConflict(false);
                        setNotesEditing(false);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Tải bản mới
                    </Button>
                  </div>
                )}
                {showNotesEditor ? (
                  <>
                    <div className="evidence-notes-integrity-banner" role="status">
                      <StickyNote className="h-4 w-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                      <div>
                        <strong>Ghi chú tự do dùng chung của nhóm</strong>
                        <p>
                          Dùng để lưu ý tưởng cá nhân, câu hỏi, nhận định phản biện hoặc điểm cần trao đổi với mentor. Ghi chú KHÔNG phải minh chứng khoa học đã kiểm chứng và không được dùng làm đoạn trích nguyên văn cho Trợ lý AI bản thảo.
                        </p>
                      </div>
                    </div>
                    <label className="evidence-field-label">
                      <span className="flex items-center justify-between gap-2">
                        <span>Nội dung ghi chú của nhóm</span>
                        <small className="evidence-meta">{paperNotes.length} / 5000 ký tự</small>
                      </span>
                      <textarea
                        rows={8}
                        maxLength={5000}
                        disabled={readOnly || !paperId || updatePaper.isPending}
                        placeholder="Ví dụ: Có thể thử áp dụng cách chia tập dữ liệu của bài này vào thực nghiệm của nhóm; cần hỏi mentor về giả định ở mục 3..."
                        value={paperNotes}
                        onChange={event => setPaperNotes(event.target.value)}
                      />
                    </label>
                        <div className="research-actions">
                          <Button
                            type="button"
                            size="sm"
                            disabled={!paperId || updatePaper.isPending || !notesDirty}
                            onClick={() => void saveTeamNotes()}
                          >
                            <Save className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            {updatePaper.isPending ? "Đang lưu…" : "Lưu ghi chú"}
                          </Button>
                          {hasSavedNotes && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={updatePaper.isPending}
                              onClick={() => {
                                setPaperNotes(savedNotes);
                                setNotesEditing(false);
                                setNotesConflict(false);
                              }}
                            >
                              Hủy
                            </Button>
                          )}
                        </div>
                      </>
                    ) : hasSavedNotes ? (
                    <div className="evidence-notes-view" data-testid="saved-team-notes">
                      <div className="evidence-notes-view-header">
                        <div className="evidence-notes-view-title">
                          <StickyNote className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                          <span>Ghi chú chung của nhóm</span>
                          <span className="evidence-notes-saved-badge">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            Đã lưu{formattedSavedAt ? ` · ${formattedSavedAt}` : ""}
                          </span>
                        </div>
                        {!readOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs gap-1"
                            onClick={() => setNotesEditing(true)}
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Chỉnh sửa
                          </Button>
                        )}
                      </div>

                      <div className="evidence-notes-view-body">
                        {savedNotes.split("\n").map((line, index) =>
                          line.trimStart().startsWith(">") ? (
                            <blockquote key={index} className="evidence-notes-quote">
                              {line.replace(/^\s*>\s?/, "")}
                            </blockquote>
                          ) : line.trim() === "" ? (
                            <div key={index} className="h-2" aria-hidden="true" />
                          ) : (
                            <p key={index}>{line}</p>
                          ),
                        )}
                      </div>

                      <p className="evidence-notes-footnote" role="status">
                        Ghi chú KHÔNG phải minh chứng khoa học đã kiểm chứng và không được dùng làm trích dẫn nguyên văn cho Trợ lý AI bản thảo.
                      </p>
                    </div>
                    ) : (
                    <div className="evidence-notes-empty">
                      <StickyNote className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                      <p>Chưa có ghi chú chung cho bài báo này.</p>
                    </div>
                    )}
              </div>
              );
            })()
          )}
        </div>
      )}
    </div>
    </section>
);
}

export function EvidenceDetail({
  projectId,
  item,
  readOnly,
  onEdit,
}: {
  projectId: string;
  item: ProjectEvidence;
  readOnly: boolean;
  onEdit: () => void;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewVersion, setReviewVersion] = useState(item.version);
  const [confirmed, setConfirmed] = useState(false);
  const [rationale, setRationale] = useState("");
  const history = useResearchResource(projectId, ["evidence-history", item.id], () => researchApi.evidenceHistory(projectId, item.id), historyOpen);
  const command = useResearchCommand(projectId);
  const status =
    item.verificationStatus ??
    (item.sourceNeedsReview || item.reviewState === "REJECTED"
      ? "REVISIT"
      : item.reviewState === "ACCEPTED"
        ? "VERIFIED"
        : "NEEDS_VERIFICATION");
  useUnsavedWorkspace(reviewOpen && (confirmed || Boolean(rationale)));
  const currentScope = snapshotScope(item);
  const criteriaEntries = Object.entries(item.criteriaValues ?? {}).filter(([, val]) => val.trim().length > 0);
  const missingLocatorOrScope = !item.locator.trim() || currentScope === "UNSPECIFIED";

  const review = async (state: "ACCEPTED" | "REJECTED") => {
    try {
      await command.mutateAsync(() =>
        researchApi.reviewEvidence(projectId, item.id, {
          expectedVersion: reviewVersion,
          state,
          sourceConfirmed: confirmed,
          rationale:
            rationale.trim() ||
            (state === "ACCEPTED"
              ? "Đã đối chiếu nội dung trích xuất với nguồn đã đọc."
              : "Cần xem xét lại nội dung trích xuất."),
        }),
      );
      setReviewOpen(false);
      setConfirmed(false);
      setRationale("");
    } catch {
      /* Preserve review version and input on conflict. */
    }
  };

  return (
    <article className="evidence-detail" data-extraction-id={item.id}>
      <header>
        <div>
          <span className="evidence-meta">
            Bản trích xuất · v{item.version} · {item.origin === "AI_SUGGESTED" ? "Nguồn gốc: AI gợi ý" : "Trích xuất của thành viên"}
          </span>
          {item.evidenceKind && (
            <span className="ml-2">
              <EvidenceKindTag kind={item.evidenceKind} />
            </span>
          )}
          <h4>{item.claim}</h4>
        </div>
        <VerificationBadge status={status} />
      </header>
      <p className="evidence-meta">
        {item.extractedByName ?? item.extractedById} · {item.createdAt ? new Date(item.createdAt).toLocaleString("vi-VN") : ""}
        {item.reviewedByName ? ` · Đối chiếu bởi ${item.reviewedByName}` : ""}
      </p>
      <p className="evidence-scope">{scopeLabel(currentScope, item.sourceScopeOrigin)}</p>
      <div className="evidence-cross-links">
        <Link className="research-source-link" to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(item.paperId)}`}>
          Mở nguồn trong Thư viện
        </Link>
        <Link className="research-source-link" to={`/projects/${encodeURIComponent(projectId)}?tab=manuscripts`}>
          Mở bản thảo LaTeX
        </Link>
      </div>
      {item.sourceNeedsReview && (
        <p role="status" className="evidence-warning">
          Nguồn, điều kiện phân tích hoặc kết quả sàng lọc đã thay đổi. Giữ trích xuất và lịch sử để xem xét lại; nếu văn bản nguồn đã đổi, tạo bản trích xuất mới từ nguồn hiện tại.
        </p>
      )}
      {item.relatedQuestions?.length ? (
        <div className="evidence-linked-questions">
          <strong>RQ liên quan</strong>
          {item.relatedQuestions.map(question => (
            <Link key={question.id} to={`/projects/${encodeURIComponent(projectId)}?tab=gaps&research=questions`}>
              {question.text}
            </Link>
          ))}
        </div>
      ) : (
        <p className="research-help">Chưa liên kết RQ.</p>
      )}
      <dl className="evidence-detail-fields">
        {(
          [
            ["methodology", "Phương pháp"],
            ["results", "Kết quả bổ sung"],
            ["limitations", "Hạn chế"],
            ["context", "Bối cảnh"],
            ["population", "Dữ liệu / mẫu"],
          ] as const
        ).map(([key, label]) =>
          item[key] && !(key === "results" && item.results === item.claim) ? (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{item[key]}</dd>
            </div>
          ) : null,
        )}
        {criteriaEntries.map(([criterionId, val]) => (
          <div key={criterionId}>
            <dt>Tiêu chí dự án</dt>
            <dd>{val}</dd>
          </div>
        ))}
      </dl>
      {item.themes.length > 0 && (
        <div className="research-tags">
          {item.themes.map(theme => (
            <span key={theme}>{theme}</span>
          ))}
        </div>
      )}
      <details className="evidence-provenance">
        <summary>Đoạn nguồn và nguồn gốc</summary>
        <p>{item.sourceTitle}</p>
        {item.quotation ? (
          <blockquote>
            <p>{item.quotation}</p>
            <cite>{item.locator || "Chưa ghi vị trí nguồn"}</cite>
          </blockquote>
        ) : (
          <p className="research-help">
            Chưa đính kèm đoạn trích nguyên văn (bản diễn giải / paraphrase).{item.locator ? ` Vị trí nguồn: ${item.locator}.` : ""}
          </p>
        )}
        <p className="research-help">
          {item.sourceSnapshot.quoteCheckedAgainstIndexedSource
            ? "Đoạn trích khớp với văn bản nguồn đã lưu. Đây là kiểm tra văn bản, không tự xác nhận diễn giải."
            : "Đoạn trích chưa được kiểm tra khớp với văn bản đã lập chỉ mục."}
        </p>
        {typeof item.sourceSnapshot.doi === "string" && <p>DOI: {item.sourceSnapshot.doi}</p>}
        {typeof item.sourceSnapshot.chunkId === "string" && <p className="evidence-meta">Source chunk: {item.sourceSnapshot.chunkId}</p>}
        {item.relatedGaps?.map(gap => (
          <p key={gap.id}>
            <Link className="research-source-link" to={`/projects/${projectId}?tab=gaps&gap=${encodeURIComponent(gap.id)}`}>
              {gap.title}
            </Link>
          </p>
        ))}
      </details>
      {item.reviewRationale && <p className="research-help">Ghi chú đối chiếu: {item.reviewRationale}</p>}
      {!readOnly && (
        <div className="research-actions">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              if (!(await canLeaveWorkspace())) return;
              setReviewVersion(item.version);
              setReviewOpen(value => !value);
              setConfirmed(false);
            }}
          >
            Đối chiếu trích xuất
          </Button>
          <Button variant="ghost" size="sm" onClick={onEdit}>
            Chỉnh sửa
          </Button>
        </div>
      )}
      {reviewOpen && !readOnly && (
        <div className="research-review">
          <p className="research-help">
            Đọc nguồn và kiểm tra phương pháp, phát hiện, hạn chế của đúng phiên bản v{reviewVersion}. Xác nhận này không thay đổi kết quả sàng lọc bài báo.
          </p>
          {missingLocatorOrScope && (
            <p role="status" className="evidence-warning">
              Lưu ý: Bản trích xuất hiện chưa ghi đủ vị trí nguồn hoặc phạm vi nguồn. Nên chỉnh sửa để bổ sung vị trí đối chiếu trước khi xác nhận cho tổng hợp chính thức.
            </p>
          )}
          <label className="research-check">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            <span>Tôi đã đối chiếu nội dung trích xuất với nguồn đã đọc</span>
          </label>
          <label>
            Ghi chú đối chiếu (không bắt buộc)
            <textarea maxLength={2000} value={rationale} onChange={event => setRationale(event.target.value)} />
          </label>
          <div className="research-actions">
            <Button
              size="sm"
              disabled={command.isPending || !confirmed || item.sourceNeedsReview || item.version !== reviewVersion}
              onClick={() => void review("ACCEPTED")}
            >
              Xác nhận đã đối chiếu
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={command.isPending || item.version !== reviewVersion}
              onClick={() => void review("REJECTED")}
            >
              Cần xem xét lại
            </Button>
          </div>
          {item.version !== reviewVersion && (
            <p role="alert" className="evidence-warning">
              Bản trích xuất đã thay đổi. Đóng phần đối chiếu và mở lại phiên bản mới.
            </p>
          )}
        </div>
      )}
      {command.isError && <WorkspaceError error={command.error} />}
      <details onToggle={event => setHistoryOpen(event.currentTarget.open)}>
        <summary>Lịch sử và phiên bản</summary>
        {history.isLoading ? (
          <WorkspaceLoading />
        ) : history.isError ? (
          <WorkspaceError error={history.error} />
        ) : (
          history.data?.map(row => (
            <details className="research-history" key={row.id}>
              <summary>
                v{row.version} · {row.createdAt ? new Date(row.createdAt).toLocaleString("vi-VN") : ""} ·{" "}
                {String(row.snapshot.reviewState ?? "PENDING")}
              </summary>
              {(
                [
                  ["claim", "Nội dung trích xuất"],
                  ["methodology", "Phương pháp"],
                  ["limitations", "Hạn chế"],
                  ["quotation", "Đoạn nguồn"],
                  ["locator", "Vị trí"],
                  ["reviewRationale", "Ghi chú đối chiếu"],
                ] as const
              ).map(([key, label]) =>
                row.snapshot[key] ? (
                  <p key={key}>
                    <strong>{label}: </strong>
                    {String(row.snapshot[key])}
                  </p>
                ) : null,
              )}
              <p className="evidence-meta">
                Người trích xuất: {String(row.snapshot.extractedById ?? "")} · Người đối chiếu: {String(row.snapshot.reviewedById ?? "")}
              </p>
            </details>
          ))
        )}
      </details>
    </article>
  );
}
