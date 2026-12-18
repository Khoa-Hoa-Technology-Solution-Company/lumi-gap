import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Highlighter,
  Info,
  Languages,
  Loader2,
  MapPin,
  Quote,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  FullTextStatus,
  PaperReadingSource,
  PaperTranslation,
  ProjectPaperAnalysis,
  ScreeningPaperRow,
  ScreeningRoundView,
} from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { papersApi } from "@/features/papers/api/papers.api";
import { researchApi } from "../api/project-research.api";
import { useScreeningCommand } from "./screening-common";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import type { PdfPinMarker } from "@/features/academic-profile/components/private-evidence-pdf-preview";
import { cn } from "@/utils/cn";

const PdfPreviewLazy = lazy(
  () => import("@/features/academic-profile/components/private-evidence-pdf-preview"),
);

export type ReadingTabId = "abstract" | "fulltext" | "understanding" | "info";

export interface AssessmentReferencePayload {
  kind: "abstract_quote" | "fulltext_source";
  text: string;
  sourceLabel?: string;
}

export interface SourceCapturePayload {
  action: "ask_ai" | "evidence" | "note";
  quotation: string;
  locator: string;
  sourceScope: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED";
  sourceChunkId?: string;
  pin?: { id?: string; page: number; xPct: number; yPct: number };
}

export function getFullTextStatusBadge(
  status?: FullTextStatus,
  fullTextAvailable?: boolean,
  hasAbstract?: boolean,
): { label: string; tone: "success" | "info" | "warning" | "neutral" } {
  switch (status) {
    case "AUTHORIZED_PROJECT_PDF":
      return { label: "PDF dự án", tone: "success" };
    case "AUTHORIZED_CORPUS_PDF":
      return { label: "PDF trong LumiGap", tone: "success" };
    case "EXTERNAL_PDF_LINK":
      return { label: "Liên kết PDF mở", tone: "info" };
    case "LANDING_PAGE_ONLY":
      return { label: "Trang nguồn ngoài (chưa có PDF)", tone: "warning" };
    case "UNAVAILABLE":
      return hasAbstract
        ? { label: "Chỉ có tóm tắt", tone: "neutral" }
        : { label: "Chỉ có metadata", tone: "neutral" };
    default:
      if (fullTextAvailable) return { label: "Có nguồn toàn văn", tone: "success" };
      return hasAbstract
        ? { label: "Đánh giá từ tóm tắt", tone: "neutral" }
        : { label: "Chưa có tóm tắt", tone: "warning" };
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractCriteriaHighlightTerms(round?: ScreeningRoundView | null): string[] {
  if (!round?.settings) return [];
  const raw = [
    ...(round.settings.researchQuestions ?? []),
    ...(round.settings.inclusionCriteria ?? []),
    ...(round.settings.exclusionCriteria ?? []),
  ].join(" ");
  const stopWords = new Set([
    "nghiên", "cứu", "bài", "báo", "liệu", "tài", "tiêu", "chí", "phải", "không", "được", "trong", "của", "với", "những", "này", "theo", "cho", "các", "một", "trên", "như",
    "study", "studies", "paper", "papers", "research", "using", "based", "with", "from", "that", "this", "have", "must", "only", "about", "which", "their", "between",
  ]);
  const tokens = raw
    .split(/[^a-zA-Z0-9À-ỹ-]+/u)
    .map(w => w.trim())
    .filter(w => w.length >= 4 && !stopWords.has(w.toLocaleLowerCase()));
  return Array.from(new Set(tokens.map(t => t.toLocaleLowerCase()))).slice(0, 14);
}

function renderHighlightedText(text: string, query: string, criteriaTerms: string[], highlightCriteria: boolean) {
  const activeQuery = query.trim();
  const terms = [
    ...(activeQuery.length >= 2 ? [activeQuery] : []),
    ...(highlightCriteria ? criteriaTerms : []),
  ];
  if (!terms.length) return text;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(regex);
  const lowerQuery = activeQuery.toLocaleLowerCase();
  return parts.map((part, idx) => {
    const lower = part.toLocaleLowerCase();
    if (activeQuery.length >= 2 && lower === lowerQuery) {
      return (
        <mark key={idx} className="rounded bg-primary/25 px-0.5 text-foreground font-medium">
          {part}
        </mark>
      );
    }
    if (highlightCriteria && criteriaTerms.includes(lower)) {
      return (
        <mark
          key={idx}
          className="rounded bg-amber-300/45 px-0.5 text-foreground dark:bg-amber-500/30"
          title="Từ khóa xuất hiện trong tiêu chí/câu hỏi của vòng — chỉ hỗ trợ quét nhanh"
        >
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function formatPaperKindLabel(kind?: string | null): string {
  switch (kind) {
    case "article":
      return "Bài báo tạp chí (Article)";
    case "review":
      return "Bài tổng quan (Review)";
    case "proceedings":
    case "conference":
      return "Kỷ yếu hội nghị (Proceedings)";
    case "preprint":
      return "Bản tiền ấn phẩm (Preprint)";
    case "book-chapter":
      return "Chương sách (Book chapter)";
    default:
      return kind || "Chưa phân loại";
  }
}

function isRepositoryVenue(venue?: string | null): boolean {
  if (!venue) return false;
  return /\b(arxiv|biorxiv|medrxiv|ssrn|zenodo|osf|research square|preprints\.org|hal)\b/i.test(venue);
}

export function PaperReadingPanel({
  projectId,
  paper,
  round,
  readOnly,
  onUseReference,
  onCapturePassage,
  extraFooter,
  compactHeader = false,
  hideByline = false,
  defaultToPdf = false,
  pdfPins,
  onPdfPinClick,
  onAddPdfPin,
  onRemovePdfPin,
  jumpToPage,
}: {
  projectId: string;
  paper: ScreeningPaperRow;
  round?: ScreeningRoundView | null;
  readOnly: boolean;
  onUseReference?: (ref: AssessmentReferencePayload) => void;
  onCapturePassage?: (payload: SourceCapturePayload) => void;
  extraFooter?: React.ReactNode;
  compactHeader?: boolean;
  hideByline?: boolean;
  defaultToPdf?: boolean;
  pdfPins?: readonly PdfPinMarker[];
  onPdfPinClick?: (pinId: string) => void;
  onAddPdfPin?: (pin: { page: number; xPct: number; yPct: number }) => string;
  onRemovePdfPin?: (pinId: string) => void;
  jumpToPage?: { page: number; key: number };
}) {
  const tabId = useId();
  const preferPdfInitially = round?.phase === "FULL_TEXT" || (defaultToPdf && Boolean(paper.fullTextAvailable));
  const defaultTab: ReadingTabId = preferPdfInitially ? "fulltext" : "abstract";
  const [activeTab, setActiveTab] = useState<ReadingTabId>(defaultTab);
  const [newPdfAvailableNotice, setNewPdfAvailableNotice] = useState(false);
  const seenProjectFilesCountRef = useRef<number | null>(null);
  const [abstractSize, setAbstractSize] = useState<"sm" | "base" | "lg">("base");
  const [showFullAuthors, setShowFullAuthors] = useState(false);
  const [copiedAbstract, setCopiedAbstract] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightCriteria, setHighlightCriteria] = useState(false);
  const [selectedPassageQuote, setSelectedPassageQuote] = useState<string>("");

  // Translation state (explicit on-demand; preserves original abstract)
  const [showTranslation, setShowTranslation] = useState(false);
  const [translationData, setTranslationData] = useState<PaperTranslation | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);

  // Full-text source selector & PDF blob state
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfReloadNonce, setPdfReloadNonce] = useState(0);
  const [pdfTarget, setPdfTarget] = useState<{ page: number; x: number; y: number; key: number } | undefined>(undefined);
  const [pdfPinMode, setPdfPinMode] = useState(false);
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const [selectedPdfSnippet, setSelectedPdfSnippet] = useState<{ page: number; text: string } | null>(null);
  const [pendingPdfPin, setPendingPdfPin] = useState<{ id?: string; page: number; xPct: number; yPct: number } | null>(null);
  const loadedFileKeyRef = useRef<string | null>(null);

  const actorId = useAuthStore(state => state.user?.id);
  const hasPaperAnalysisApi = typeof researchApi?.paperAnalysis === "function";
  const shouldLoadDetail =
    activeTab !== "abstract" ||
    round?.phase === "FULL_TEXT" ||
    showTranslation;
  const detailQuery = useQuery<ProjectPaperAnalysis | null>({
    queryKey: ["project-research", actorId, projectId, "paper-reading-detail", paper.paperId],
    queryFn: () =>
      hasPaperAnalysisApi
        ? researchApi.paperAnalysis(projectId, paper.paperId)
        : Promise.resolve(null),
    enabled: Boolean(actorId && projectId && paper.paperId && hasPaperAnalysisApi && shouldLoadDetail),
    staleTime: 60_000,
    retry: false,
    refetchInterval: query =>
      ["queued", "processing"].includes(query.state.data?.knowledge?.status ?? "") ? 2500 : false,
  });
  const command = useScreeningCommand(projectId);

  // Reset per-paper reading state cleanly when paper or round stage changes
  useEffect(() => {
    setActiveTab(round?.phase === "FULL_TEXT" || (defaultToPdf && Boolean(paper.fullTextAvailable)) ? "fulltext" : "abstract");
    setShowTranslation(false);
    setTranslationData(null);
    setTranslationError(null);
    setSearchOpen(false);
    setSearchQuery("");
    setSelectedPassageQuote("");
    setSelectedSourceId(null);
    setPdfBlob(null);
    setPdfError(null);
    setPdfTarget(undefined);
    setPdfPinMode(false);
    setSelectedPdfSnippet(null);
    setPendingPdfPin(null);
    setNewPdfAvailableNotice(false);
    seenProjectFilesCountRef.current = null;
    loadedFileKeyRef.current = null;
  }, [paper.paperId, round?.id, round?.phase, defaultToPdf, paper.fullTextAvailable]);

  // Allow parent workspace (e.g., clicking a saved evidence's "PDF p. N" locator) to jump directly to a PDF page
  useEffect(() => {
    if (!jumpToPage) return;
    setActiveTab("fulltext");
    setPdfTarget({ page: jumpToPage.page, x: 0, y: 0, key: jumpToPage.key });
  }, [jumpToPage]);

  // Detect new PDF uploaded by a teammate while user is reading/screening without disturbing their draft
  useEffect(() => {
    const count = detailQuery.data?.projectFiles?.length;
    if (typeof count !== "number") return;
    if (seenProjectFilesCountRef.current === null) {
      seenProjectFilesCountRef.current = count;
      return;
    }
    if (count > seenProjectFilesCountRef.current) {
      seenProjectFilesCountRef.current = count;
      if (activeTab !== "fulltext") {
        setNewPdfAvailableNotice(true);
      }
    }
  }, [detailQuery.data?.projectFiles?.length, activeTab]);

  // Preload cached Vietnamese translation if available (zero cost)
  const cachedViTranslation = useMemo(
    () => detailQuery.data?.cachedTranslations?.find(tr => tr.targetLanguage === "vi") ?? null,
    [detailQuery.data?.cachedTranslations],
  );

  const detail = detailQuery.data;
  const sources: PaperReadingSource[] = useMemo(() => {
    if (detail?.sources?.length) return detail.sources;
    const fallback: PaperReadingSource[] = [];
    if (paper.paperLink) {
      fallback.push({
        id: "fallback-link",
        kind: paper.fullTextAvailable ? "EXTERNAL_FULLTEXT_PDF" : "EXTERNAL_LANDING_PAGE",
        label: paper.fullTextAvailable ? "Liên kết toàn văn mở" : "Trang nguồn bên ngoài (Landing page)",
        availability: paper.fullTextAvailable ? "FULLTEXT_LINK_UNVERIFIED" : "EXTERNAL_LANDING_PAGE",
        accessState: "EXTERNAL_OPEN",
        verificationState: paper.fullTextAvailable ? "URL_PATTERN_PDF" : "UNVERIFIED_EXTERNAL",
        url: paper.paperLink,
        readableInWorkspace: false,
        usableForFullTextScreening: Boolean(paper.fullTextAvailable),
      });
    }
    if (paper.doi && /^10\.\d{4,9}\/\S+$/i.test(paper.doi)) {
      fallback.push({
        id: `doi:${paper.doi}`,
        kind: "DOI_RESOLVER",
        label: "Định danh DOI (Trang xuất bản gốc)",
        provider: "DOI.org",
        availability: "EXTERNAL_LANDING_PAGE",
        accessState: "EXTERNAL_OPEN",
        verificationState: "UNVERIFIED_EXTERNAL",
        url: `https://doi.org/${encodeURIComponent(paper.doi)}`,
        readableInWorkspace: false,
        usableForFullTextScreening: false,
      });
    }
    return fallback;
  }, [detail?.sources, paper.paperLink, paper.doi, paper.fullTextAvailable]);

  const fullTextSources = useMemo(
    () => sources.filter(s => !["ABSTRACT_ONLY", "METADATA_ONLY"].includes(s.kind)),
    [sources],
  );

  const activeSource = useMemo(() => {
    if (selectedSourceId) {
      const match = fullTextSources.find(s => s.id === selectedSourceId);
      if (match) return match;
    }
    return fullTextSources[0] ?? null;
  }, [fullTextSources, selectedSourceId]);

  const activeProjectPdfFileId =
    activeSource?.kind === "PROJECT_PDF" ? activeSource.fileId ?? null : null;

  // Lazy-load authorized Project PDF blob ONLY when user enters Full Text tab & selects a Project PDF
  useEffect(() => {
    if (activeTab !== "fulltext" || !activeProjectPdfFileId) {
      return;
    }
    const loadKey = `${projectId}:${activeProjectPdfFileId}:${pdfReloadNonce}`;
    if (loadedFileKeyRef.current === loadKey) return;
    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);
    void researchApi
      .download(projectId, activeProjectPdfFileId)
      .then(blob => {
        if (cancelled) return;
        loadedFileKeyRef.current = loadKey;
        setPdfBlob(blob);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403) {
          setPdfError("Liên kết hoặc quyền tải PDF đã hết hạn. Thử tải lại hoặc chọn nguồn thay thế.");
        } else if (status === 404) {
          setPdfError("Không tìm thấy tệp PDF trong lưu trữ dự án. Bạn có thể chọn nguồn khác hoặc tải lên bản PDF hợp pháp.");
        } else {
          setPdfError("Không thể tải tệp PDF lúc này. Thử tải lại hoặc mở nguồn thay thế.");
        }
      })
      .finally(() => {
        if (!cancelled) setPdfLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, activeProjectPdfFileId, projectId, pdfReloadNonce]);

  const effectiveAbstract = detail?.abstractText ?? paper.abstractText ?? "";
  const effectiveAuthors = detail?.authors?.length ? detail.authors : paper.authors ?? [];
  const effectiveKeywords = detail?.bibliographic?.keywords?.length
    ? detail.bibliographic.keywords
    : paper.keywords ?? [];
  const effectiveTopics = detail?.bibliographic?.topics ?? [];
  const effectiveFtStatus = detail?.fullTextStatus ?? paper.fullTextStatus;
  const effectiveFtAvailable = detail?.fullTextAvailable ?? paper.fullTextAvailable ?? false;
  const statusBadge = getFullTextStatusBadge(effectiveFtStatus, effectiveFtAvailable, Boolean(effectiveAbstract.trim()));
  const criteriaTerms = useMemo(() => extractCriteriaHighlightTerms(round), [round]);
  const isBlindScreening = Boolean(round?.hiddenReviews);

  async function handleToggleTranslation() {
    if (showTranslation) {
      setShowTranslation(false);
      return;
    }
    if (translationData || cachedViTranslation) {
      setShowTranslation(true);
      return;
    }
    if (!effectiveAbstract.trim()) return;
    setTranslating(true);
    setTranslationError(null);
    try {
      const translated = await papersApi.translate(paper.paperId, "vi");
      setTranslationData(translated);
      setShowTranslation(true);
    } catch {
      setTranslationError("Không thể dịch tóm tắt lúc này. Bạn vẫn có thể đọc nguyên văn bên dưới.");
    } finally {
      setTranslating(false);
    }
  }

  async function handleCopyAbstract() {
    if (!effectiveAbstract) return;
    try {
      await navigator.clipboard.writeText(effectiveAbstract);
      setCopiedAbstract(true);
      toast.success("Đã sao chép tóm tắt nguyên văn");
      window.setTimeout(() => setCopiedAbstract(false), 2000);
    } catch {
      toast.error("Không thể sao chép tóm tắt");
    }
  }

  function handlePdfUploaded(result: { id: string }) {
    loadedFileKeyRef.current = null;
    setPdfBlob(null);
    setPdfError(null);
    setSelectedSourceId(`project-pdf:${result.id}`);
    setNewPdfAvailableNotice(false);
    setActiveTab("fulltext");
    void detailQuery.refetch();
  }

  async function handleRequestAnalysis() {
    if (readOnly) return;
    const ok = await command.run({ paperId: paper.paperId, action: "analyze" }, () =>
      researchApi.requestPaperAnalysis(projectId, paper.paperId),
    );
    if (ok) {
      toast.success("Đã gửi yêu cầu phân tích hỗ trợ đọc hiểu.");
      void detailQuery.refetch();
    }
  }

  function handleJumpToEvidence(quote: string, pageNumber?: number | null) {
    if (pageNumber && activeSource?.kind === "PROJECT_PDF") {
      setActiveTab("fulltext");
      setPdfTarget({ page: pageNumber, x: 0, y: 0, key: Date.now() });
      return;
    }
    setActiveTab("abstract");
    setShowTranslation(false);
    setSearchOpen(true);
    setSearchQuery(quote.slice(0, 60));
  }

  function handleCaptureAbstractSelection() {
    const sel = window.getSelection?.()?.toString().trim() ?? "";
    if (sel.length >= 8 && effectiveAbstract.includes(sel)) {
      setSelectedPassageQuote(sel.slice(0, 320));
    }
  }

  const displayedTranslatedAbstract =
    translationData?.translatedAbstract || cachedViTranslation?.translatedAbstract || "";
  const displayedTranslatedTitle =
    translationData?.translatedTitle || cachedViTranslation?.translatedTitle || "";
  const translationProvider =
    translationData?.provider || cachedViTranslation?.provider || "Hệ thống dịch học thuật";

  const analysis = detail?.analysis ?? null;
  const knowledge = detail?.knowledge ?? null;
  const provenance = detail?.analysisProvenance;
  const knowledgeStatus = provenance?.knowledgeStatus ?? knowledge?.status ?? (analysis ? "ready" : "not_indexed");
  const isAnalysisBusy = command.isPending || ["queued", "processing"].includes(knowledgeStatus);
  const rawSourceKind = provenance?.indexedSourceKind ?? knowledge?.sourceKind ?? (analysis as { sourceKind?: string } | null)?.sourceKind ?? null;
  const normalizedSourceKind = typeof rawSourceKind === "string" ? rawSourceKind.trim().toLowerCase() : "";
  const analysisScope: "abstract" | "full_text" | "unknown" = provenance?.analysisSourceScope ?? (
    ["uploaded_pdf", "open_access_pdf", "pdf"].includes(normalizedSourceKind)
      ? "full_text"
      : ["abstract", "title_abstract"].includes(normalizedSourceKind)
        ? "abstract"
        : "unknown"
  );
  const pdfIndexed = provenance?.pdfIndexed ?? (knowledgeStatus === "ready" && analysisScope === "full_text");

  const tabs: Array<{ id: ReadingTabId; label: string; icon: typeof FileText; count?: string }> = [
    { id: "abstract", label: "Tóm tắt", icon: FileText },
    { id: "understanding", label: "Đọc hiểu", icon: Sparkles },
    {
      id: "fulltext",
      label: "Toàn văn",
      icon: BookOpen,
      count: detail?.projectFiles?.length ? `${detail.projectFiles.length}` : undefined,
    },
    { id: "info", label: "Thông tin", icon: Info },
  ];

  const venueIsRepo = isRepositoryVenue(paper.journalName);

  const normalizeItems = (items?: string[] | string | null): string[] =>
    Array.isArray(items)
      ? items.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : typeof items === "string" && items.trim().length > 0
        ? [items.trim()]
        : [];

  const understandingSummary = analysis?.summary?.trim() || "";
  const understandingRqs = normalizeItems(analysis?.researchQuestions);
  const understandingMethods = analysis?.methods?.trim() || "";
  const understandingDataset = analysis?.dataset?.trim() || "";
  const understandingFindings = normalizeItems(analysis?.findings);
  const understandingContributions = normalizeItems(analysis?.contributions);
  const understandingLimitations = normalizeItems(analysis?.limitations);
  const understandingFutureWork = normalizeItems(analysis?.futureWork);
  const understandingKeyTerms = normalizeItems(analysis?.keyTerms);

  const missingUnderstandingFields: string[] = [];
  if (analysis) {
    if (!understandingSummary) missingUnderstandingFields.push("Mục tiêu & Tóm lược");
    if (!understandingRqs.length) missingUnderstandingFields.push("Câu hỏi nghiên cứu");
    if (!understandingMethods) missingUnderstandingFields.push("Phương pháp");
    if (!understandingDataset) missingUnderstandingFields.push("Dữ liệu & Đối tượng");
    if (!understandingFindings.length) missingUnderstandingFields.push("Phát hiện chính");
    if (!understandingContributions.length) missingUnderstandingFields.push("Đóng góp");
    if (!understandingLimitations.length) missingUnderstandingFields.push("Hạn chế được báo cáo");
    if (!understandingFutureWork.length) missingUnderstandingFields.push("Hướng nghiên cứu tiếp theo");
  }

  const conciseSourceScopeLine =
    knowledgeStatus === "outdated"
      ? "Nguồn đọc hiểu có thể đã cũ do tài liệu thay đổi"
      : knowledgeStatus === "failed"
        ? "Không thể trích xuất hồ sơ đọc hiểu từ nguồn hiện có"
        : !analysis && knowledgeStatus === "not_indexed"
          ? "Chưa có hồ sơ đọc hiểu"
          : analysisScope === "full_text"
            ? `Phạm vi nguồn: Toàn văn PDF${knowledge?.pageCount ? ` (${knowledge.pageCount} trang)` : ""} · PDF đã lập chỉ mục`
            : analysisScope === "abstract"
              ? `Phạm vi nguồn: Chỉ tiêu đề & tóm tắt · ${pdfIndexed ? "PDF đã lập chỉ mục" : "PDF chưa lập chỉ mục"}`
              : `Phạm vi nguồn: Chưa xác định · ${pdfIndexed ? "PDF đã lập chỉ mục" : "PDF chưa lập chỉ mục"}`;

  const formatCompactSourceReference = (src: PaperReadingSource): string => {
    if (src.kind === "PROJECT_PDF") {
      return `PDF dự án (${src.label}, phiên bản #${src.documentVersion ?? src.fileId})`;
    }
    const parts = [src.label];
    if (src.provider) parts.push(src.provider);
    if (paper.doi) parts.push(`DOI: ${paper.doi}`);
    return parts.join(" · ");
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {/* Standalone Bibliographic Byline (hidden inside ReadingPaperModal where Header displays metadata once) */}
      {!hideByline && (
        <div className="space-y-1 pb-3 border-b border-border/70">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            {paper.publicationYear ? (
              <span className="font-semibold text-foreground tabular-nums">{paper.publicationYear}</span>
            ) : null}
            {paper.journalName ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground/90" title={paper.journalName}>
                  {paper.journalName}{venueIsRepo ? " (Kho lưu trữ)" : ""}
                </span>
              </>
            ) : null}
            {paper.doi && /^10\.\d{4,9}\/\S+$/i.test(paper.doi) ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://doi.org/${encodeURIComponent(paper.doi)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-xs text-primary hover:underline"
                >
                  DOI: {paper.doi}
                </a>
              </>
            ) : null}
            {!compactHeader ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`/papers/${encodeURIComponent(paper.paperId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
                >
                  <ExternalLink size={12} />
                  <span>Hồ sơ bài báo</span>
                </a>
              </>
            ) : null}
            <span
              className={cn(
                "ml-auto inline-flex items-center rounded px-2 py-0.5 text-xs font-medium",
                statusBadge.tone === "success" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                statusBadge.tone === "info" && "bg-sky-500/10 text-sky-700 dark:text-sky-300",
                statusBadge.tone === "warning" && "bg-amber-500/10 text-amber-800 dark:text-amber-300",
                statusBadge.tone === "neutral" && "bg-muted text-muted-foreground",
              )}
            >
              {statusBadge.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
            <span>
              {effectiveAuthors.length
                ? showFullAuthors || effectiveAuthors.length <= 3
                  ? effectiveAuthors.join(", ")
                  : `${effectiveAuthors.slice(0, 3).join(", ")} và cộng sự`
                : "Chưa rõ tác giả"}
            </span>
            {effectiveAuthors.length > 3 ? (
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => setShowFullAuthors(v => !v)}
              >
                {showFullAuthors ? "(Thu gọn)" : `(+${effectiveAuthors.length - 3} tác giả)`}
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* Flat Underline Tab Bar: Tóm tắt | Đọc hiểu | Toàn văn | Thông tin */}
      <div
        role="tablist"
        aria-label="Khu vực đọc hiểu tài liệu"
        className="flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`${tabId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${tabId}-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={e => {
                const next =
                  e.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : e.key === "ArrowLeft"
                      ? (index - 1 + tabs.length) % tabs.length
                      : e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? tabs.length - 1
                          : null;
                if (next !== null) {
                  e.preventDefault();
                  setActiveTab(tabs[next]!.id);
                  (e.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined)?.focus();
                }
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 h-10 text-sm font-medium transition-colors -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                active
                  ? "border-primary text-foreground font-semibold"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.count ? (
                <span className="text-xs font-medium tabular-nums text-muted-foreground">({tab.count})</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ============================================================ */}
      {/* TAB 1: TÓM TẮT (CONTENT-FIRST FLAT READING SURFACE)          */}
      {/* ============================================================ */}
      <div
        id={`${tabId}-panel-abstract`}
        role="tabpanel"
        aria-labelledby={`${tabId}-tab-abstract`}
        hidden={activeTab !== "abstract"}
        className="space-y-4"
      >
        {/* Flat Reading Toolbar */}
        {effectiveAbstract ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border/60">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {showTranslation ? "Bản dịch tiếng Việt" : "Tóm tắt nguyên văn"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {effectiveAbstract.split(/\s+/).filter(Boolean).length} từ
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant={showTranslation ? "secondary" : "ghost"}
                disabled={translating}
                onClick={() => void handleToggleTranslation()}
                className="h-9 gap-1.5 px-2.5 text-xs"
              >
                {translating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{showTranslation ? "Xem nguyên văn" : "Dịch tiếng Việt"}</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant={searchOpen ? "secondary" : "ghost"}
                onClick={() => setSearchOpen(v => !v)}
                className="h-9 gap-1.5 px-2.5 text-xs"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Tìm kiếm</span>
              </Button>

              {criteriaTerms.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant={highlightCriteria ? "secondary" : "ghost"}
                  aria-pressed={highlightCriteria}
                  onClick={() => setHighlightCriteria(v => !v)}
                  className="h-9 gap-1.5 px-2.5 text-xs"
                  title="Tô sáng từ khóa trùng tiêu chí vòng (chỉ hỗ trợ đọc)"
                >
                  <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Tô sáng</span>
                </Button>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleCopyAbstract()}
                className="h-9 gap-1.5 px-2.5 text-xs"
              >
                {copiedAbstract ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{copiedAbstract ? "Đã chép" : "Sao chép"}</span>
              </Button>

              <div className="inline-flex h-9 items-center rounded-md border border-border bg-background p-0.5" role="group" aria-label="Cỡ chữ tóm tắt">
                {(["sm", "base", "lg"] as const).map(size => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={abstractSize === size}
                    onClick={() => setAbstractSize(size)}
                    title={size === "sm" ? "Cỡ chữ nhỏ" : size === "base" ? "Cỡ chữ chuẩn" : "Cỡ chữ lớn"}
                    className={cn(
                      "rounded px-2 py-1 text-xs font-medium transition-colors",
                      abstractSize === size
                        ? "bg-muted text-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {size === "sm" ? "A-" : size === "base" ? "A" : "A+"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Concurrent Upload Informational Banner (non-intrusive, preserves active review/draft) */}
        {newPdfAvailableNotice ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
            <div className="min-w-0">
              <strong className="font-semibold text-foreground">Đã có PDF toàn văn mới</strong>
              <p className="text-muted-foreground">
                Một thành viên vừa bổ sung nguồn cho bài báo này. Nội dung đánh giá hoặc ghi chú hiện tại của bạn vẫn được giữ nguyên.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                onClick={() => {
                  setNewPdfAvailableNotice(false);
                  setActiveTab("fulltext");
                }}
              >
                Xem PDF mới
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label="Đóng thông báo" onClick={() => setNewPdfAvailableNotice(false)}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* Missing-PDF Compact Strip (No error screen, preserves reading Abstract + inline upload) */}
        {defaultToPdf && !paper.fullTextAvailable && !(detail?.projectFiles?.length) ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/35 px-3 py-2.5 text-xs">
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-foreground">Chưa có PDF toàn văn · Hiện chỉ có Abstract</p>
              <p className="text-muted-foreground">Bạn có thể bổ sung PDF cho cả nhóm hoặc tiếp tục đọc tóm tắt bên dưới.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!readOnly ? (
                <ProjectPdfUploadButton
                  projectId={projectId}
                  paperId={paper.paperId}
                  label="Tải PDF lên"
                  variant="primary"
                  size="sm"
                  dropzone
                  onUploaded={handlePdfUploaded}
                />
              ) : null}
              {(paper.paperLink || paper.doi) ? (
                <Button asChild size="sm" variant="outline" className="h-8 gap-1 text-xs">
                  <a
                    href={paper.paperLink || `https://doi.org/${encodeURIComponent(paper.doi!)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mở nguồn gốc</span>
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Inline Search Strip */}
        {searchOpen && effectiveAbstract ? (
          <div className="flex items-center gap-2 pb-2">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <Input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Tìm từ hoặc cụm từ trong tóm tắt…"
              className="h-9 text-sm"
            />
            {searchQuery ? (
              <Button type="button" size="sm" variant="ghost" className="h-9 w-9 p-0" onClick={() => setSearchQuery("")}>
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Xóa từ khóa tìm</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {translationError ? (
          <p role="alert" className="text-xs text-destructive">{translationError}</p>
        ) : null}

        {showTranslation && displayedTranslatedAbstract ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pb-1">
            <span>Bản dịch hỗ trợ đọc hiểu ({translationProvider}) — đối chiếu nguyên văn khi trích dẫn.</span>
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setShowTranslation(false)}>
              Xem nguyên văn
            </button>
          </div>
        ) : null}

        {/* Reading Body (15-16px, line-height ~1.72) */}
        <div onMouseUp={handleCaptureAbstractSelection}>
          {effectiveAbstract ? (
            <div className="space-y-4">
              {showTranslation && displayedTranslatedAbstract ? (
                <div className="space-y-4">
                  {displayedTranslatedTitle ? (
                    <p className="text-base font-semibold text-foreground leading-snug">
                      {displayedTranslatedTitle}
                    </p>
                  ) : null}
                  <div
                    className={cn(
                      "w-full space-y-3.5 text-foreground",
                      abstractSize === "sm" && "text-[14.5px] leading-[1.68]",
                      abstractSize === "base" && "text-[15.5px] leading-[1.72]",
                      abstractSize === "lg" && "text-[17px] leading-[1.8]",
                    )}
                  >
                    {displayedTranslatedAbstract.split(/\n{2,}/).map((para, idx) => (
                      <p key={idx} className="whitespace-pre-line">{para}</p>
                    ))}
                  </div>
                  <div className="pt-4 border-t border-border/60 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Nguyên văn tóm tắt
                    </h4>
                    <div className="space-y-2.5 text-[14.5px] leading-[1.7] text-foreground/85">
                      {effectiveAbstract.split(/\n{2,}/).map((para, idx) => (
                        <p key={idx} className="whitespace-pre-line">
                          {renderHighlightedText(para, searchQuery, criteriaTerms, highlightCriteria)}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={cn(
                    "w-full space-y-3.5 text-foreground",
                    abstractSize === "sm" && "text-[14.5px] leading-[1.68]",
                    abstractSize === "base" && "text-[15.5px] leading-[1.72]",
                    abstractSize === "lg" && "text-[17px] leading-[1.8]",
                  )}
                >
                  {effectiveAbstract.split(/\n{2,}/).map((para, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      {renderHighlightedText(para, searchQuery, criteriaTerms, highlightCriteria)}
                    </p>
                  ))}
                </div>
              )}

              {/* Passage Selection Helper */}
              {(onUseReference || onCapturePassage) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/60">
                  <span className="text-xs text-muted-foreground">
                    {selectedPassageQuote
                      ? `Đoạn đã chọn: “${selectedPassageQuote.slice(0, 80)}${selectedPassageQuote.length > 80 ? "…" : ""}”`
                      : onCapturePassage
                        ? "Bôi đen một đoạn trong tóm tắt để tạo minh chứng hoặc ghi chú ngay."
                        : "Bôi đen một đoạn trong tóm tắt để gắn nhanh làm căn cứ."}
                  </span>
                  {selectedPassageQuote ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onCapturePassage && !readOnly ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => {
                              onCapturePassage({
                                action: "ask_ai",
                                quotation: selectedPassageQuote,
                                locator: "Abstract",
                                sourceScope: "ABSTRACT",
                              });
                              setSelectedPassageQuote("");
                            }}
                          >
                            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            <span>Hỏi AI</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => {
                              onCapturePassage({
                                action: "note",
                                quotation: selectedPassageQuote,
                                locator: "Abstract",
                                sourceScope: "ABSTRACT",
                              });
                              setSelectedPassageQuote("");
                            }}
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ghi chú</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => {
                              onCapturePassage({
                                action: "evidence",
                                quotation: selectedPassageQuote,
                                locator: "Abstract",
                                sourceScope: "ABSTRACT",
                              });
                              setSelectedPassageQuote("");
                            }}
                          >
                            <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lưu minh chứng</span>
                          </Button>
                        </>
                      ) : null}
                      {onUseReference ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1.5 text-xs"
                          onClick={() => {
                            onUseReference({
                              kind: "abstract_quote",
                              text: `Trích từ tóm tắt: "${selectedPassageQuote}"`,
                              sourceLabel: "Tóm tắt nguyên văn",
                            });
                            setSelectedPassageQuote("");
                          }}
                        >
                          <Quote className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Dùng đoạn này làm căn cứ</span>
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3 py-4">
              <p className="text-sm font-medium text-foreground">
                Chưa có tóm tắt trong kho dữ liệu.
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Kiểm tra tab Toàn văn hoặc mở trang xuất bản gốc trước khi đánh giá.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" className="h-9 text-xs" onClick={() => setActiveTab("fulltext")}>
                  Kiểm tra toàn văn
                </Button>
                {paper.doi && /^10\.\d{4,9}\/\S+$/i.test(paper.doi) ? (
                  <Button asChild size="sm" variant="outline" className="h-9 text-xs">
                    <a href={`https://doi.org/${encodeURIComponent(paper.doi)}`} target="_blank" rel="noopener noreferrer">
                      <Globe className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      Mở nguồn DOI
                    </a>
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Topics & Keywords */}
        {(effectiveKeywords.length > 0 || effectiveTopics.length > 0 || (paper.tags?.length ?? 0) > 0) ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border/60">
            {effectiveTopics.slice(0, 4).map((topic, idx) => {
              const label = typeof topic === "string" ? topic : topic.topicName;
              return (
                <Badge key={`topic-${idx}-${label}`} variant="secondary" className="text-xs font-normal">
                  {label}
                </Badge>
              );
            })}
            {effectiveKeywords.slice(0, 8).map(kw => (
              <Badge key={kw} variant="outline" className="text-xs font-normal text-muted-foreground">
                {kw}
              </Badge>
            ))}
            {paper.tags?.map(tag => (
              <Badge key={tag} variant="outline" className="border-primary/30 text-xs font-normal text-primary">
                <Tag className="mr-1 h-3 w-3" aria-hidden="true" />
                {tag}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      {/* ============================================================ */}
      {/* TAB 3: TOÀN VĂN (MAXIMIZED PDF READER + COMPACT SOURCE BAR)  */}
      {/* ============================================================ */}
      <div
        id={`${tabId}-panel-fulltext`}
        role="tabpanel"
        aria-labelledby={`${tabId}-tab-fulltext`}
        hidden={activeTab !== "fulltext"}
        className="space-y-3"
      >
        {/* Compact Single-Row Source Selector & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/70">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {fullTextSources.length > 1 ? (
              <select
                aria-label="Chọn nguồn tài liệu"
                value={activeSource?.id ?? ""}
                onChange={e => setSelectedSourceId(e.target.value)}
                className="h-8 max-w-[260px] rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground"
              >
                {fullTextSources.map(src => (
                  <option key={src.id} value={src.id}>
                    {src.label}{src.provider ? ` (${src.provider})` : ""}
                  </option>
                ))}
              </select>
            ) : activeSource ? (
              <span className="text-xs font-medium text-foreground truncate">
                {activeSource.label}
                {activeSource.provider ? (
                  <span className="font-normal text-muted-foreground"> · {activeSource.provider}</span>
                ) : null}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">Chưa có tệp PDF</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {activeSource?.kind === "PROJECT_PDF" && pdfBlob && (pdfPins?.length ?? 0) > 0 ? (
              <div className="relative">
                <Button
                  type="button"
                  size="sm"
                  variant={pinMenuOpen ? "secondary" : "outline"}
                  className="h-8 gap-1 px-2.5 text-xs whitespace-nowrap shrink-0"
                  aria-expanded={pinMenuOpen}
                  onClick={() => setPinMenuOpen(v => !v)}
                >
                  <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Ghim ({pdfPins!.length})</span>
                </Button>
                {pinMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="Danh sách vị trí đã ghim trên PDF"
                    className="absolute right-0 top-full z-30 mt-1 w-72 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover p-1.5 shadow-md"
                  >
                    <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-muted-foreground border-b border-border/60 mb-1">
                      <span>Nhảy nhanh tới vị trí đã ghim</span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-foreground"
                        aria-label="Đóng danh sách ghim"
                        onClick={() => setPinMenuOpen(false)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {pdfPins!.map((pin, idx) => (
                      <div key={pin.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          role="menuitem"
                          className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/70 transition-colors"
                          onClick={() => {
                            setPdfTarget({ page: pin.page, x: pin.xPct, y: pin.yPct, key: Date.now() });
                            if (pin.id.startsWith("session-") && !readOnly) {
                              setPendingPdfPin({ id: pin.id, page: pin.page, xPct: pin.xPct, yPct: pin.yPct });
                            }
                            onPdfPinClick?.(pin.id);
                            setPinMenuOpen(false);
                          }}
                        >
                          <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                            {idx + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium text-foreground truncate">{pin.label}</span>
                            <span className="block text-[11px] text-muted-foreground">Trang {pin.page}</span>
                          </span>
                        </button>
                        {onRemovePdfPin && !readOnly && pin.id.startsWith("session-") ? (
                          <button
                            type="button"
                            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                            aria-label={`Xóa ghim trang ${pin.page}`}
                            title="Xóa ghim này"
                            onClick={() => {
                              onRemovePdfPin(pin.id);
                              if (pendingPdfPin?.id === pin.id) setPendingPdfPin(null);
                            }}
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {activeSource?.kind === "PROJECT_PDF" && pdfBlob && onCapturePassage && !readOnly ? (
              <Button
                type="button"
                size="sm"
                variant={pdfPinMode ? "secondary" : "ghost"}
                aria-pressed={pdfPinMode}
                className="h-8 gap-1 px-2 text-xs whitespace-nowrap shrink-0"
                title={pdfPinMode ? "Tắt chế độ ghim trên PDF" : "Bật chế độ ghim: nhấp vào hình, bảng hoặc đoạn bất kỳ trên PDF để đặt nhiều ghim ghi chú/minh chứng"}
                onClick={() => {
                  setPdfPinMode(v => {
                    const next = !v;
                    if (!next) setPendingPdfPin(null);
                    return next;
                  });
                  setSelectedPdfSnippet(null);
                  setPinMenuOpen(false);
                }}
              >
                <MapPin className={cn("h-3.5 w-3.5", pdfPinMode ? "text-primary" : "")} aria-hidden="true" />
                <span>{pdfPinMode ? "Tắt chế độ ghim" : "Ghim vào PDF"}</span>
              </Button>
            ) : null}
            {activeSource?.usableForFullTextScreening && onUseReference ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs whitespace-nowrap shrink-0"
                onClick={() =>
                  onUseReference({
                    kind: "fulltext_source",
                    text: formatCompactSourceReference(activeSource),
                    sourceLabel: activeSource.label,
                  })
                }
              >
                Gắn làm nguồn toàn văn
              </Button>
            ) : null}
            {activeSource?.url ? (
              <Button asChild size="sm" variant="outline" className="h-8 gap-1 text-xs whitespace-nowrap shrink-0">
                <a href={activeSource.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mở nguồn ngoài</span>
                </a>
              </Button>
            ) : null}
            {!readOnly ? (
              <ProjectPdfUploadButton
                projectId={projectId}
                paperId={paper.paperId}
                label={detail?.projectFiles?.length ? "Thêm bản PDF" : "Tải PDF lên"}
                variant="outline"
                size="sm"
                className="h-8 px-2.5 whitespace-nowrap shrink-0"
                onUploaded={handlePdfUploaded}
              />
            ) : null}
          </div>
        </div>

        {/* Contextual Action Strip for Direct PDF Text Selection or Pin-on-PDF */}
        {activeSource?.kind === "PROJECT_PDF" && pdfBlob && onCapturePassage && !readOnly && (selectedPdfSnippet || pendingPdfPin || pdfPinMode) ? (
          <div
            role="region"
            aria-label="Thao tác nhanh trên trang PDF"
            className="evidence-pdf-action-bar"
          >
            {selectedPdfSnippet ? (
              <>
                <span className="evidence-pdf-action-summary">
                  <strong>Trang {selectedPdfSnippet.page}</strong> · “{selectedPdfSnippet.text.slice(0, 72)}{selectedPdfSnippet.text.length > 72 ? "…" : ""}”
                </span>
                <div className="evidence-pdf-action-buttons">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "ask_ai",
                        quotation: selectedPdfSnippet.text,
                        locator: `PDF p. ${selectedPdfSnippet.page}`,
                        sourceScope: "FULL_TEXT",
                      });
                      setSelectedPdfSnippet(null);
                    }}
                  >
                    <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                    <span>Hỏi AI</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "note",
                        quotation: selectedPdfSnippet.text,
                        locator: `PDF p. ${selectedPdfSnippet.page}`,
                        sourceScope: "FULL_TEXT",
                      });
                      setSelectedPdfSnippet(null);
                    }}
                  >
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    <span>Ghi chú</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "evidence",
                        quotation: selectedPdfSnippet.text,
                        locator: `PDF p. ${selectedPdfSnippet.page}`,
                        sourceScope: "FULL_TEXT",
                      });
                      setSelectedPdfSnippet(null);
                    }}
                  >
                    <Quote className="h-3 w-3" aria-hidden="true" />
                    <span>Lưu minh chứng</span>
                  </Button>
                  <button
                    type="button"
                    className="evidence-icon-close"
                    aria-label="Đóng thanh chọn đoạn PDF"
                    onClick={() => setSelectedPdfSnippet(null)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : pendingPdfPin ? (
              <>
                <span className="evidence-pdf-action-summary">
                  <MapPin className="h-3.5 w-3.5 inline mr-1 text-primary" aria-hidden="true" />
                  <strong>Đã ghim vị trí · Trang {pendingPdfPin.page}</strong>
                  {(pdfPins?.length ?? 0) > 1 ? ` · Đang có ${pdfPins!.length} ghim (nhấp tiếp trên PDF để thêm ghim mới)` : " · Nhấp tiếp trên PDF để thêm ghim mới"}
                </span>
                <div className="evidence-pdf-action-buttons">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "ask_ai",
                        quotation: "",
                        locator: `PDF p. ${pendingPdfPin.page}`,
                        sourceScope: "FULL_TEXT",
                        pin: pendingPdfPin,
                      });
                      setPendingPdfPin(null);
                    }}
                  >
                    <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                    <span>Hỏi AI</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "note",
                        quotation: "",
                        locator: `PDF p. ${pendingPdfPin.page}`,
                        sourceScope: "FULL_TEXT",
                        pin: pendingPdfPin,
                      });
                      setPendingPdfPin(null);
                    }}
                  >
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    <span>Ghi chú tại đây</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => {
                      onCapturePassage({
                        action: "evidence",
                        quotation: "",
                        locator: `PDF p. ${pendingPdfPin.page}`,
                        sourceScope: "FULL_TEXT",
                        pin: pendingPdfPin,
                      });
                      setPendingPdfPin(null);
                    }}
                  >
                    <Quote className="h-3 w-3" aria-hidden="true" />
                    <span>Lưu minh chứng</span>
                  </Button>
                  {onRemovePdfPin && pendingPdfPin.id ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        onRemovePdfPin(pendingPdfPin.id!);
                        setPendingPdfPin(null);
                      }}
                    >
                      Xóa ghim
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    className="evidence-icon-close"
                    aria-label="Đóng thanh ghim trên PDF"
                    onClick={() => {
                      setPendingPdfPin(null);
                    }}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="evidence-pdf-action-summary">
                  <MapPin className="h-3.5 w-3.5 inline mr-1 text-primary" aria-hidden="true" />
                  Chế độ ghim đang bật: nhấp vào bất kỳ vị trí nào trên trang PDF để đặt ghim (có thể đặt nhiều ghim).
                </span>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPdfPinMode(false)}>
                  Thoát
                </Button>
              </>
            )}
          </div>
        ) : null}

        {/* Maximized Reader Canvas (no nested card) */}
        {activeSource ? (
          activeSource.kind === "PROJECT_PDF" ? (
            pdfLoading ? (
              <div role="status" className="flex items-center gap-2 py-12 justify-center text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
                <span>Đang tải tệp PDF…</span>
              </div>
            ) : pdfError ? (
              <div role="alert" className="rounded-md border border-amber-500/35 bg-amber-500/[0.06] p-4 space-y-2.5 text-xs">
                <p className="font-medium text-foreground">{pdfError}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => {
                      loadedFileKeyRef.current = null;
                      setPdfBlob(null);
                      setPdfError(null);
                      setPdfReloadNonce(n => n + 1);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Thử tải lại</span>
                  </Button>
                  {fullTextSources.find(s => s.id !== activeSource.id) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs"
                      onClick={() => {
                        const alt = fullTextSources.find(s => s.id !== activeSource.id);
                        if (alt) setSelectedSourceId(alt.id);
                      }}
                    >
                      Chuyển nguồn thay thế
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : pdfBlob ? (
              <div className="min-h-[540px]">
                <Suspense
                  fallback={
                    <p role="status" className="py-10 text-center text-xs text-muted-foreground">
                      Đang khởi tạo trình đọc PDF…
                    </p>
                  }
                >
                  <PdfPreviewLazy
                    blob={pdfBlob}
                    zoomable
                    continuous
                    target={pdfTarget}
                    selectable={Boolean(onCapturePassage)}
                    pinMode={pdfPinMode}
                    pins={[
                      ...(pdfPins ?? []),
                      ...(pendingPdfPin && !pendingPdfPin.id
                        ? [{
                            id: "pending-pin",
                            page: pendingPdfPin.page,
                            xPct: pendingPdfPin.xPct,
                            yPct: pendingPdfPin.yPct,
                            label: `Vị trí đang ghim · Trang ${pendingPdfPin.page}`,
                            kind: "pending" as const,
                          }]
                        : []),
                    ]}
                    onPinClick={pinId => {
                      const clicked = pdfPins?.find(p => p.id === pinId);
                      if (clicked && clicked.id.startsWith("session-") && !readOnly) {
                        setSelectedPdfSnippet(null);
                        setPendingPdfPin({ id: clicked.id, page: clicked.page, xPct: clicked.xPct, yPct: clicked.yPct });
                      }
                      onPdfPinClick?.(pinId);
                    }}
                    onSelectText={
                      onCapturePassage && !readOnly
                        ? selection => {
                            setPendingPdfPin(null);
                            setSelectedPdfSnippet(selection);
                          }
                        : undefined
                    }
                    onPoint={
                      onCapturePassage && !readOnly
                        ? (page, _x, _y, xPct = 0.5, yPct = 0.5) => {
                            setSelectedPdfSnippet(null);
                            const id = onAddPdfPin ? onAddPdfPin({ page, xPct, yPct }) : undefined;
                            setPendingPdfPin({ id, page, xPct, yPct });
                          }
                        : undefined
                    }
                  />
                </Suspense>
              </div>
            ) : null
          ) : activeSource.kind === "CORPUS_PDF" ? (
            <div className="py-6 space-y-3 text-sm">
              <p className="font-medium text-foreground">
                Tệp PDF có sẵn trong kho LumiGap{activeSource.license ? ` (${activeSource.license})` : ""}.
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Mở Hồ sơ bài báo để kiểm tra quyền truy cập và đọc PDF theo chính sách hiện hành, hoặc tải lên bản PDF hợp pháp của nhóm.
              </p>
              <Button asChild size="sm" variant="outline" className="h-9 text-xs">
                <a href={`/papers/${encodeURIComponent(paper.paperId)}`} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Mở Hồ sơ bài báo
                </a>
              </Button>
            </div>
          ) : activeSource.kind === "EXTERNAL_FULLTEXT_PDF" ? (
            <div className="py-6 space-y-2.5 text-xs text-muted-foreground">
              <p className="text-sm font-medium text-foreground">
                Liên kết PDF bên ngoài ({activeSource.provider ?? "Nguồn mở"}) — chưa xác minh lưu trữ cục bộ.
              </p>
              <p className="leading-relaxed">
                Mở liên kết ngoài không đồng nghĩa đã đọc toàn văn. Nếu cần đọc trực tiếp ổn định và lưu dấu vết phiên bản, tải lên bản PDF hợp pháp cho dự án.
              </p>
            </div>
          ) : (
            <div className="py-6 space-y-2.5 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span>Trang nguồn bên ngoài — chưa xác nhận tệp toàn văn</span>
              </div>
              <p className="leading-relaxed">
                Liên kết dẫn tới trang thông tin nhà xuất bản / DOI (landing page), không phải tệp toàn văn trực tiếp. Mở trang nguồn để kiểm tra quyền truy cập hoặc tải lên PDF hợp pháp cho dự án.
              </p>
            </div>
          )
        ) : (
          <div className="py-8 space-y-2 text-xs text-muted-foreground">
            <p className="text-sm font-medium text-foreground">Chưa có tệp toàn văn hoặc liên kết nguồn hợp lệ.</p>
            <p className="leading-relaxed">
              Bổ sung bản PDF hợp pháp (tối đa 10 MiB) để đọc trực tiếp trong không gian này.
            </p>
          </div>
        )}

        {/* Indexed Passages for Source-Grounded Evidence Capture */}
        {onCapturePassage && !readOnly && detail?.knowledge?.status === "ready" && detail.knowledge.passages.length > 0 ? (
          <details className="mt-4 border-t border-border/60 pt-3" open={!pdfBlob}>
            <summary className="cursor-pointer text-xs font-semibold text-foreground select-none">
              Đoạn nguồn đã lập chỉ mục ({detail.knowledge.passages.length}) — chọn để trích xuất minh chứng có vị trí nguồn
            </summary>
            <ul className="mt-2.5 space-y-2.5 max-h-[26rem] overflow-y-auto pr-1">
              {detail.knowledge.passages.map(passage => {
                const scope = detail.knowledge.sourceKind === "abstract" ? "ABSTRACT" as const : "FULL_TEXT" as const;
                const locator = passage.pageNumber ? `PDF p. ${passage.pageNumber}` : scope === "ABSTRACT" ? "Abstract" : "";
                return (
                  <li key={passage.id} className="rounded-md border border-border/70 bg-muted/20 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {passage.pageNumber ? `Trang ${passage.pageNumber}` : scope === "ABSTRACT" ? "Từ tóm tắt" : "Đoạn nguồn đã lập chỉ mục"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            onCapturePassage({
                              action: "ask_ai",
                              quotation: passage.text,
                              locator,
                              sourceScope: scope,
                              sourceChunkId: passage.id,
                            })
                          }
                        >
                          Hỏi AI
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            onCapturePassage({
                              action: "note",
                              quotation: passage.text,
                              locator,
                              sourceScope: scope,
                              sourceChunkId: passage.id,
                            })
                          }
                        >
                          Ghi chú
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            onCapturePassage({
                              action: "evidence",
                              quotation: passage.text,
                              locator,
                              sourceScope: scope,
                              sourceChunkId: passage.id,
                            })
                          }
                        >
                          Lưu minh chứng
                        </Button>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap">{passage.text}</p>
                  </li>
                );
              })}
            </ul>
          </details>
        ) : null}
      </div>

      {/* ============================================================ */}
      {/* TAB 2: ĐỌC HIỂU (UNIFIED HEADING HIERARCHY, NO INFOGRAPHIC)  */}
      {/* ============================================================ */}
      <div
        id={`${tabId}-panel-understanding`}
        role="tabpanel"
        aria-labelledby={`${tabId}-tab-understanding`}
        hidden={activeTab !== "understanding"}
        className="space-y-5"
      >
        {/* ONE Source-Scope Line + ONE Neutral AI Notice */}
        <div className="pb-3 border-b border-border/70 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-foreground">
              {conciseSourceScopeLine}
            </p>
            {!readOnly && (knowledgeStatus === "not_indexed" || knowledgeStatus === "outdated" || knowledgeStatus === "failed") ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isAnalysisBusy}
                onClick={() => void handleRequestAnalysis()}
                className="h-8 gap-1.5 text-xs"
              >
                {isAnalysisBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{knowledgeStatus === "outdated" ? "Cập nhật hồ sơ đọc" : "Phân tích hỗ trợ đọc"}</span>
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Hỗ trợ đọc hiểu trung lập từ nguồn hiện có — không chấm điểm liên quan và không đề xuất Chọn / Loại.
          </p>
          {knowledge?.warnings?.length ? (
            <p className="text-xs text-amber-800 dark:text-amber-300">
              {knowledge.warnings.join(" · ")}
            </p>
          ) : null}
        </div>

        {detailQuery.isLoading ? (
          <div role="status" className="flex items-center gap-2 py-8 justify-center text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            <span>Đang tải hồ sơ đọc hiểu…</span>
          </div>
        ) : isAnalysisBusy ? (
          <div role="status" className="py-8 text-center space-y-1.5">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">Đang trích xuất hồ sơ đọc hiểu…</p>
            <p className="text-xs text-muted-foreground">Bạn vẫn có thể đọc nguyên văn tóm tắt và đánh giá bình thường.</p>
          </div>
        ) : analysis ? (
          <div className="space-y-5">
            {understandingSummary ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Mục tiêu &amp; Tóm lược</h4>
                <p className="text-[15px] leading-[1.7] text-foreground/90 whitespace-pre-line">{understandingSummary}</p>
              </section>
            ) : null}

            {understandingRqs.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Câu hỏi nghiên cứu</h4>
                <ul className="list-disc pl-5 space-y-1 text-[15px] leading-[1.7] text-foreground/90">
                  {understandingRqs.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              </section>
            ) : null}

            {understandingMethods ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Phương pháp</h4>
                <p className="text-[15px] leading-[1.7] text-foreground/90 whitespace-pre-line">{understandingMethods}</p>
              </section>
            ) : null}

            {understandingDataset ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Dữ liệu &amp; Đối tượng</h4>
                <p className="text-[15px] leading-[1.7] text-foreground/90 whitespace-pre-line">{understandingDataset}</p>
              </section>
            ) : null}

            {understandingFindings.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Phát hiện chính</h4>
                <ul className="list-disc pl-5 space-y-1 text-[15px] leading-[1.7] text-foreground/90">
                  {understandingFindings.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Lưu ý: Có thể gồm cả kết quả gốc của nghiên cứu lẫn kết quả trích dẫn nền; đối chiếu đoạn nguồn để xác nhận.
                </p>
              </section>
            ) : null}

            {understandingContributions.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Đóng góp</h4>
                <ul className="list-disc pl-5 space-y-1 text-[15px] leading-[1.7] text-foreground/90">
                  {understandingContributions.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              </section>
            ) : null}

            {understandingLimitations.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Hạn chế được báo cáo</h4>
                <ul className="list-disc pl-5 space-y-1 text-[15px] leading-[1.7] text-foreground/90">
                  {understandingLimitations.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Phân biệt hạn chế thiết kế của chính công trình với thách thức chung của lĩnh vực khi đối chiếu toàn văn.
                </p>
              </section>
            ) : null}

            {understandingFutureWork.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Hướng nghiên cứu tiếp theo</h4>
                <ul className="list-disc pl-5 space-y-1 text-[15px] leading-[1.7] text-foreground/90">
                  {understandingFutureWork.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              </section>
            ) : null}

            {understandingKeyTerms.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[15px] font-semibold text-foreground">Thuật ngữ chính</h4>
                <p className="text-sm leading-relaxed text-foreground/85">{understandingKeyTerms.join(" · ")}</p>
              </section>
            ) : null}

            {/* Grounded Source Passages */}
            {(knowledge?.edges?.length || knowledge?.passages?.length) ? (
              <section className="pt-4 border-t border-border/60 space-y-2.5">
                <h4 className="text-[15px] font-semibold text-foreground">Đoạn nguồn &amp; trích dẫn căn cứ</h4>
                {knowledge.edges?.length ? (
                  <ul className="space-y-2.5">
                    {knowledge.edges.slice(0, 6).map(edge => (
                      <li key={edge.id} className="border-l-2 border-primary/40 pl-3 py-0.5 space-y-1">
                        <p className="text-sm italic leading-relaxed text-foreground/90">“{edge.quote}”</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>{edge.pageNumber ? `Trang ${edge.pageNumber} (PDF đã lập chỉ mục)` : analysisScope === "abstract" ? "Từ tóm tắt" : "Từ nguồn đã lập chỉ mục"}</span>
                          <div className="flex flex-wrap items-center gap-3">
                            {onCapturePassage && !readOnly ? (
                              <button
                                type="button"
                                className="font-medium text-primary hover:underline"
                                onClick={() =>
                                  onCapturePassage({
                                    action: "evidence",
                                    quotation: edge.quote,
                                    locator: edge.pageNumber ? `PDF p. ${edge.pageNumber}` : analysisScope === "abstract" ? "Abstract" : "",
                                    sourceScope: analysisScope === "abstract" ? "ABSTRACT" : "FULL_TEXT",
                                    sourceChunkId: edge.chunkId,
                                  })
                                }
                              >
                                Tạo minh chứng
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="font-medium text-primary hover:underline"
                              onClick={() => handleJumpToEvidence(edge.quote, edge.pageNumber)}
                            >
                              Xem căn cứ
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className="space-y-2.5">
                    {knowledge.passages.slice(0, 4).map(passage => (
                      <li key={passage.id} className="border-l-2 border-border pl-3 py-0.5 space-y-1">
                        <p className="text-sm leading-relaxed text-foreground/85 line-clamp-4">{passage.text}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>{passage.pageNumber ? `Trang ${passage.pageNumber} (PDF đã lập chỉ mục)` : analysisScope === "abstract" ? "Từ tóm tắt" : "Từ nguồn đã lập chỉ mục"}</span>
                          <div className="flex flex-wrap items-center gap-3">
                            {onCapturePassage && !readOnly ? (
                              <button
                                type="button"
                                className="font-medium text-primary hover:underline"
                                onClick={() =>
                                  onCapturePassage({
                                    action: "evidence",
                                    quotation: passage.text,
                                    locator: passage.pageNumber ? `PDF p. ${passage.pageNumber}` : analysisScope === "abstract" ? "Abstract" : "",
                                    sourceScope: analysisScope === "abstract" ? "ABSTRACT" : "FULL_TEXT",
                                    sourceChunkId: passage.id,
                                  })
                                }
                              >
                                Tạo minh chứng
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="font-medium text-primary hover:underline"
                              onClick={() => handleJumpToEvidence(passage.text, passage.pageNumber)}
                            >
                              Xem căn cứ
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {/* Grouped Missing Fields Section (Single Clean Section) */}
            {missingUnderstandingFields.length > 0 ? (
              <section className="pt-4 border-t border-border/60 space-y-1" data-reading-section="missing-fields">
                <h4 className="text-sm font-semibold text-muted-foreground">Thông tin chưa xác định</h4>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Chưa đủ căn cứ từ nguồn hiện có cho: {missingUnderstandingFields.join(", ")}.
                </p>
              </section>
            ) : null}
          </div>
        ) : (
          <div className="py-8 space-y-2">
            <p className="text-sm font-medium text-foreground">Chưa có hồ sơ đọc hiểu cho bài báo này.</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Bạn vẫn có thể đọc nguyên văn và đánh giá bình thường, hoặc nhấn “Phân tích hỗ trợ đọc” ở phía trên khi cần tóm lược cấu trúc.
            </p>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* TAB 4: THÔNG TIN (CLEAN KEY-VALUE BIBLIOGRAPHIC LAYOUT)      */}
      {/* ============================================================ */}
      <div
        id={`${tabId}-panel-info`}
        role="tabpanel"
        aria-labelledby={`${tabId}-tab-info`}
        hidden={activeTab !== "info"}
        className="space-y-4"
      >
        <dl className="divide-y divide-border/60 text-sm">
          <InfoRow label={venueIsRepo ? "Kho lưu trữ" : "Nơi công bố"} value={paper.journalName || "Chưa có thông tin"} />
          <InfoRow
            label="Nguồn siêu dữ liệu"
            value={
              detail?.bibliographic?.primaryProvider
                ? detail.bibliographic.primaryProvider === "openalex"
                  ? "OpenAlex"
                  : detail.bibliographic.primaryProvider
                : paper.importSource || "Chưa rõ"
            }
          />
          <InfoRow label="Loại tài liệu thư mục" value={formatPaperKindLabel(detail?.bibliographic?.paperKind ?? paper.paperKind)} />
          <InfoRow label="Loại nghiên cứu" value="Chưa phân loại tự động (đối chiếu mục Phương pháp)" muted />
          <InfoRow
            label="Ngôn ngữ & Năm"
            value={`${detail?.bibliographic?.language && detail.bibliographic.language !== "und"
                ? detail.bibliographic.language.toUpperCase()
                : "Chưa rõ"
              } · ${paper.publicationYear || "Chưa rõ"}`}
          />
          <InfoRow
            label="Truy cập mở & Giấy phép"
            value={`${detail?.bibliographic?.openAccessStatus && detail.bibliographic.openAccessStatus !== "unknown"
                ? `OA (${detail.bibliographic.openAccessStatus})`
                : paper.openAccessStatus && paper.openAccessStatus !== "unknown"
                  ? `OA (${paper.openAccessStatus})`
                  : "Chưa xác định"
              } · ${detail?.bibliographic?.licenseName || "Chưa rõ giấy phép"}`}
          />
          <InfoRow label="Trạng thái tệp PDF" value={`${statusBadge.label} · ${pdfIndexed ? "PDF đã lập chỉ mục" : "PDF chưa lập chỉ mục"}`} />
          <div className="grid grid-cols-1 sm:grid-cols-[170px_minmax(0,1fr)] gap-1 sm:gap-4 py-2.5">
            <dt className="text-xs font-medium text-muted-foreground">Định danh học thuật</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-xs text-foreground">
              {paper.doi ? <span>DOI: {paper.doi}</span> : null}
              {detail?.bibliographic?.openalexId ? <span>OpenAlex: {detail.bibliographic.openalexId}</span> : null}
              {detail?.bibliographic?.arxivId ? <span>arXiv: {detail.bibliographic.arxivId}</span> : null}
              {detail?.bibliographic?.pubmedId ? <span>PubMed: {detail.bibliographic.pubmedId}</span> : null}
              {!paper.doi && !detail?.bibliographic?.openalexId && !detail?.bibliographic?.arxivId ? (
                <span className="font-sans text-muted-foreground">Chưa có định danh chuẩn</span>
              ) : null}
            </dd>
          </div>
          <InfoRow
            label={`Tác giả (${effectiveAuthors.length})`}
            value={effectiveAuthors.length ? effectiveAuthors.join(", ") : "Chưa có dữ liệu tác giả"}
          />
          {!isBlindScreening ? (
            <InfoRow
              label="Thống kê thư mục"
              value={`Trích dẫn: ${detail?.bibliographic?.citationCount ?? paper.citationCount ?? 0}${typeof detail?.bibliographic?.referencedWorksCount === "number"
                  ? ` · Tài liệu tham khảo: ${detail.bibliographic.referencedWorksCount}`
                  : ""
                } (chỉ tham khảo ngữ cảnh, không phải tiêu chí chọn/loại)`}
            />
          ) : (
            <InfoRow
              label="Thống kê thư mục"
              value="Ẩn trong vòng đánh giá mù để giảm thiên lệch"
              muted
            />
          )}
        </dl>
      </div>

      {extraFooter}
    </div>
  );
}

function InfoRow({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[170px_minmax(0,1fr)] gap-1 sm:gap-4 py-2.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("text-xs leading-relaxed", muted ? "text-muted-foreground" : "text-foreground")}>{value}</dd>
    </div>
  );
}
