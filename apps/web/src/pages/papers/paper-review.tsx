import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FlaskConical,
  Languages,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import type { PaperReviewPaperType, ReviewCriterionAnalysis, ReviewIssue } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { papersApi } from "@/features/papers/api/papers.api";
import { useCreditBalance } from "@/features/credits";
import { useI18n } from "@/i18n";
import { ReviewClaimsSection, ReviewFindings } from "./review-findings";
import {
  ManuscriptPdfInput,
  paperToolLayout,
  paperToolSidebar,
  usePaperReportRef,
  PdfPagePreviewDialog,
  type PdfPreviewTarget,
} from "./paper-tool-shared";

const PAPER_TYPE_OPTIONS: Array<{
  value: PaperReviewPaperType;
  label: string;
  focus: string;
}> = [
  { value: "auto", label: "Tự động nhận diện", focus: "AI tự xác định loại bài và điều chỉnh tiêu chí" },
  { value: "empirical", label: "Nghiên cứu thực nghiệm", focus: "Phương pháp, dữ liệu, thực nghiệm, thống kê" },
  { value: "literature_review", label: "Tổng quan tài liệu", focus: "Phạm vi, tổng hợp, phân tích & khoảng trống" },
  { value: "systematic_review", label: "Tổng quan hệ thống", focus: "Chiến lược tìm kiếm, tiêu chí chọn lọc, tái lập" },
  { value: "methodology", label: "Bài đề xuất phương pháp", focus: "Tính mới, cơ sở lý thuyết, đánh giá phương pháp" },
];

const CRITERION_LABELS: Record<string, { vi: string; en: string }> = {
  scientific_quality: { vi: "Chất lượng khoa học", en: "Scientific Quality" },
  originality: { vi: "Tính nguyên bản / Mới", en: "Originality" },
  quality_of_writing: { vi: "Chất lượng trình bày", en: "Quality of Writing" },
  topical_suitability: { vi: "Phù hợp chủ đề", en: "Topical Suitability" },
  completeness_of_references: { vi: "Tài liệu tham khảo", en: "Completeness of References" },
  innovation_potential: { vi: "Tiềm năng đổi mới", en: "Innovation Potential" },
  implementation_viability: { vi: "Khả năng triển khai", en: "Implementation Viability" },
  personal_expertise: { vi: "Mức độ tự tin miền", en: "Domain Familiarity" },
};

function parseNumericScore(item: unknown): number | null {
  if (typeof item === "number" && !Number.isNaN(item)) return item;
  if (typeof item === "object" && item !== null && "score" in item) {
    const num = Number((item as { score: unknown }).score);
    return Number.isNaN(num) ? null : num;
  }
  if (typeof item === "string" && item.trim() !== "") {
    const num = Number(item);
    return Number.isNaN(num) ? null : num;
  }
  return null;
}

function resolveManuscriptReadiness(recommendation: string, issues?: ReviewIssue[]) {
  const hasConfirmedCritical = (issues ?? []).some(
    (i) => i.classification === "Confirmed issue" && i.severity === "critical",
  );
  const hasMajorIssue = hasConfirmedCritical || (issues ?? []).some(
    (i) => i.classification === "Confirmed issue" && i.severity === "high",
  );
  if (!hasMajorIssue && (recommendation === "Strong Accept" || recommendation === "Accept")) {
    return {
      labelVi: "Có thể cân nhắc nộp",
      labelEn: "Ready to Consider for Submission",
      descVi: "Bản thảo có nền tảng tốt; hãy rà soát lại các góp ý nhỏ bên dưới trước khi nộp.",
      descEn: "Solid manuscript foundation; address minor suggestions below before submission.",
      bannerClass: "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25",
      pillClass: "bg-emerald-600 text-white hover:bg-emerald-600",
      icon: <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" />,
    };
  }
  if (recommendation === "Borderline" && !hasMajorIssue) {
    return {
      labelVi: "Cần chỉnh sửa nhỏ",
      labelEn: "Minor Revisions Recommended",
      descVi: "Bản thảo có hướng đi rõ ràng nhưng còn một số điểm cần làm chặt minh chứng và lập luận.",
      descEn: "Clear direction, though several claims and details need stronger evidence.",
      bannerClass: "border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25",
      pillClass: "bg-amber-600 text-white hover:bg-amber-600",
      icon: <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0" />,
    };
  }
  if (hasConfirmedCritical) {
    return {
      labelVi: "Còn vấn đề khoa học nghiêm trọng",
      labelEn: "Major Scientific Issues Detected",
      descVi: "Cần xử lý dứt điểm các vấn đề nghiêm trọng về phương pháp hoặc minh chứng trước khi gửi phản biện.",
      descEn: "Resolve confirmed critical methodological or evidence flaws before submission.",
      bannerClass: "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/25",
      pillClass: "bg-rose-600 text-white hover:bg-rose-600",
      icon: <AlertCircle className="h-6 w-6 text-rose-600 dark:text-rose-400 shrink-0" />,
    };
  }
  return {
    labelVi: "Cần chỉnh sửa đáng kể",
    labelEn: "Substantial Revisions Needed",
    descVi: "Nên tập trung xử lý danh sách vấn đề ưu tiên bên dưới để nâng độ thuyết phục của bản thảo.",
    descEn: "Focus on the prioritized issues below to strengthen the manuscript before submission.",
    bannerClass: "border-orange-200 bg-orange-50/70 dark:border-orange-900/60 dark:bg-orange-950/25",
    pillClass: "bg-orange-600 text-white hover:bg-orange-600",
    icon: <AlertTriangle className="h-6 w-6 text-orange-600 dark:text-orange-400 shrink-0" />,
  };
}

export function PaperReviewPage() {
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [fileSha256, setFileSha256] = useState<string>();
  const [selectingFile, setSelectingFile] = useState(false);
  const [fileSourceLabel, setFileSourceLabel] = useState<string | null>(null);
  const [strictness, setStrictness] = useState<"lenient" | "balanced" | "strict">("balanced");
  const [paperType, setPaperType] = useState<PaperReviewPaperType>("auto");
  const [usePersonalKey, setUsePersonalKey] = useState(false);
  const [lang, setLang] = useState<"vi" | "en">("vi");
  const [currentReview, setCurrentReview] = useState<any>(null);
  const [loadingReviewId, setLoadingReviewId] = useState<string | null>(null);
  const [expandedCriterion, setExpandedCriterion] = useState<string | null>(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);
  const reportRef = usePaperReportRef(currentReview?.id);

  const { data: balanceData, refetch: refetchBalance } = useCreditBalance();
  const credits = balanceData?.credits ?? 0;
  const creditCost = usePersonalKey ? 3 : 10;
  const insufficientCredits = credits < creditCost;

  const { data: history, refetch: refetchHistory, isLoading: loadingHistory } = useQuery({
    queryKey: ["paper-reviews-history"],
    queryFn: () => papersApi.listReviews(),
  });

  const reviewMutation = useMutation({
    mutationFn: (pdf: File) => papersApi.submitReview(pdf, strictness, usePersonalKey, paperType),
    onSuccess: (data) => {
      toast.success("Phản biện bài báo hoàn tất!");
      setCurrentReview(data);
      setExpandedCriterion(null);
      setShowMarkdown(false);
      void refetchBalance();
      void refetchHistory();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      const msg = apiErr.response?.data?.error?.message || apiErr.response?.data?.message || apiErr.message || "Quá trình phản biện thất bại";
      toast.error(msg);
      void refetchBalance();
      void refetchHistory();
    },
  });

  useEffect(() => {
    if (!reviewMutation.isPending) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reviewMutation.isPending]);

  const handleOpenHistoryItem = async (historyItem: any) => {
    if (loadingReviewId) return;
    setLoadingReviewId(historyItem.id);
    try {
      const full = await papersApi.getReviewById(historyItem.id);
      setCurrentReview(full);
      setExpandedCriterion(null);
      setShowMarkdown(false);
    } catch {
      toast.error("Không thể tải chi tiết báo cáo phản biện này.");
    } finally {
      setLoadingReviewId(null);
    }
  };

  const getStrengths = (): string[] => {
    const br = currentReview?.bilingualReview;
    if (!br) return [];
    if (lang === "vi") {
      if (Array.isArray(br.strengths_vi) && br.strengths_vi.length > 0) return br.strengths_vi;
      if (Array.isArray(br.strengths)) {
        return br.strengths.map((s: any) => (typeof s === "string" ? s : s?.vi || s?.en || "")).filter(Boolean);
      }
      if (Array.isArray(br.strengths_en)) return br.strengths_en;
    } else {
      if (Array.isArray(br.strengths_en) && br.strengths_en.length > 0) return br.strengths_en;
      if (Array.isArray(br.strengths)) {
        return br.strengths.map((s: any) => (typeof s === "string" ? s : s?.en || s?.vi || "")).filter(Boolean);
      }
      if (Array.isArray(br.strengths_vi)) return br.strengths_vi;
    }
    return [];
  };

  const getWeaknesses = (): string[] => {
    const br = currentReview?.bilingualReview;
    if (!br) return [];
    if (lang === "vi") {
      if (Array.isArray(br.changes_vi) && br.changes_vi.length > 0) return br.changes_vi;
      if (Array.isArray(br.weaknesses_vi) && br.weaknesses_vi.length > 0) return br.weaknesses_vi;
      if (Array.isArray(br.weaknesses)) {
        return br.weaknesses.map((w: any) => (typeof w === "string" ? w : w?.vi || w?.en || "")).filter(Boolean);
      }
      if (Array.isArray(br.changes_en)) return br.changes_en;
    } else {
      if (Array.isArray(br.changes_en) && br.changes_en.length > 0) return br.changes_en;
      if (Array.isArray(br.weaknesses_en) && br.weaknesses_en.length > 0) return br.weaknesses_en;
      if (Array.isArray(br.weaknesses)) {
        return br.weaknesses.map((w: any) => (typeof w === "string" ? w : w?.en || w?.vi || "")).filter(Boolean);
      }
      if (Array.isArray(br.changes_vi)) return br.changes_vi;
    }
    return [];
  };

  const getSummaryText = (): string => {
    const br = currentReview?.bilingualReview;
    if (!br) return "";
    if (typeof br.summary === "string") return br.summary;
    if (typeof br.summary === "object" && br.summary !== null) {
      return (lang === "vi" ? br.summary.vi || br.summary.en : br.summary.en || br.summary.vi) || "";
    }
    return "";
  };

  const getTpcRemarks = (): string => {
    const br = currentReview?.bilingualReview;
    if (!br) return "";
    if (typeof br.tpc === "string") return br.tpc;
    if (typeof br.tpc === "object" && br.tpc !== null) {
      return (lang === "vi" ? br.tpc.vi || br.tpc.en : br.tpc.en || br.tpc.vi) || "";
    }
    return "";
  };

  const numericScores = currentReview?.scores
    ? Object.entries(currentReview.scores).filter(([key, val]) => {
        if (key === "journal_publication" || key === "overall_recommendation") return false;
        return val === null || parseNumericScore(val) !== null;
      })
    : [];

  const analysis = currentReview?.analysis;
  const criteriaAnalysis = (analysis?.criteria ?? {}) as Record<string, ReviewCriterionAnalysis | undefined>;
  const reproducibility = analysis?.reproducibility as { score: number; available?: string[]; missing?: string[] } | undefined;
  const journalRecommendation = currentReview?.scores?.journal_publication;
  const strengths = getStrengths();
  const weaknesses = getWeaknesses();
  const summaryText = getSummaryText();
  const tpcRemarks = getTpcRemarks();

  const busy = selectingFile || reviewMutation.isPending || Boolean(loadingReviewId);
  const canPreviewPdf = Boolean(file && currentReview && (
    (fileSha256 && fileSha256 === currentReview?.analysis?.pdfSha256) ||
    (reviewMutation.variables === file && reviewMutation.data === currentReview)
  ));
  const openPdfPage = (page: number, title: string, note?: string) => {
    setPdfPreviewTarget({ page, title, note, key: Date.now() });
  };

  const activePaperTypeMeta = PAPER_TYPE_OPTIONS.find((opt) => opt.value === paperType);

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 py-6">
      {/* Flat Header per DESIGN.md */}
      <div className="mb-6 pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Phản biện bản thảo bằng AI
            </h1>
            <Badge variant="secondary" className="gap-1 font-medium text-xs">
              <Sparkles className="h-3 w-3 text-primary" />
              Đối chiếu trích dẫn trực tiếp trên PDF
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Phát hiện điểm yếu khoa học cần chỉnh sửa kèm số trang, đánh giá tuyên bố & khả năng tái lập trước khi nộp bài.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card px-3.5 py-2 text-right shrink-0 w-fit">
          <span className="text-[11px] text-muted-foreground block">Số dư ví</span>
          <span className="text-base font-semibold text-primary tabular-nums">{credits} Credits</span>
        </div>
      </div>

      <div className={paperToolLayout}>
        {/* Left Column: Upload, Options & History */}
        <div className={paperToolSidebar}>
          <Card className="border-border shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[15px] font-semibold">1. Chọn bản thảo PDF</CardTitle>
              <CardDescription className="text-xs">
                Hỗ trợ file PDF tối đa 50 MB có lớp văn bản, hoặc chọn trực tiếp từ Dự án.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ManuscriptPdfInput
                inputId="pdf-review-upload"
                uploadHint="Tối đa 50 MB · Hỗ trợ file PDF có lớp văn bản"
                file={file}
                sourceLabel={fileSourceLabel}
                disabled={busy}
                onBusyChange={setSelectingFile}
                onSelectFile={(nextFile, meta) => {
                  setFile(nextFile);
                  setFileSha256(meta.pdfSha256);
                  setFileSourceLabel(meta.sourceLabel ?? null);
                  if (!meta.pdfSha256 || meta.pdfSha256 !== currentReview?.analysis?.pdfSha256) setCurrentReview(null);
                  setExpandedCriterion(null);
                }}
                onClearFile={() => {
                  setFile(null);
                  setFileSha256(undefined);
                  setFileSourceLabel(null);
                  setCurrentReview(null);
                }}
              />

              {/* Paper Type Selector */}
              <div className="space-y-1.5">
                <label htmlFor="paper-type-select" className="text-xs font-semibold text-foreground block">
                  2. Loại bài báo
                </label>
                <select
                  id="paper-type-select"
                  value={paperType}
                  disabled={reviewMutation.isPending}
                  onChange={(e) => setPaperType(e.target.value as PaperReviewPaperType)}
                  className="w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  {PAPER_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {activePaperTypeMeta ? (
                  <p className="text-[11px] text-muted-foreground">
                    Trọng tâm: {activePaperTypeMeta.focus}
                  </p>
                ) : null}
              </div>

              {/* Strictness selector (fixed dark mode contrast!) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground block">
                  3. Mức độ phản biện
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["lenient", "balanced", "strict"] as const).map((s) => {
                    const active = strictness === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={reviewMutation.isPending}
                        onClick={() => setStrictness(s)}
                        className={`py-2 px-2.5 text-xs font-medium rounded-md border transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted/60"
                        }`}
                      >
                        {s === "lenient" ? "Khoan dung" : s === "balanced" ? "Cân bằng" : "Nghiêm ngặt"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Personal key toggle */}
              <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-muted/30 cursor-pointer">
                <div className="min-w-0">
                  <span className="text-xs font-semibold block text-foreground">Dùng Gemini Key cá nhân</span>
                  <span className="text-[11px] text-muted-foreground block">
                    Dùng kết nối Gemini trong Cài đặt AI · giảm còn 3 Credits
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={usePersonalKey}
                  disabled={reviewMutation.isPending}
                  onChange={(e) => setUsePersonalKey(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary shrink-0"
                />
              </label>

              {/* Cost & Submit */}
              <div className="space-y-2.5 pt-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Phí thực hiện (hoàn tự động nếu lỗi):</span>
                  <span className="font-semibold text-foreground tabular-nums">{creditCost} Credits</span>
                </div>

                {insufficientCredits ? (
                  <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    Số dư hiện tại ({credits} Credits) chưa đủ {creditCost} Credits cho lượt phản biện này.
                  </p>
                ) : null}

                <Button
                  className="w-full h-10 font-medium"
                  disabled={!file || busy || insufficientCredits}
                  onClick={() => file && reviewMutation.mutate(file)}
                >
                  {reviewMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Đang phân tích bản thảo ({elapsedSec}s)…
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-4 w-4" />
                      Bắt đầu phản biện AI
                    </>
                  )}
                </Button>

                {reviewMutation.isPending ? (
                  <p className="text-[11px] text-muted-foreground text-center">
                    AI đang đọc toàn văn và đối chiếu trích dẫn theo từng trang — thường mất 30–90 giây (tối đa 3 phút).
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* History widget */}
          <Card className="border-border shadow-none">
            <CardHeader className="pb-2.5">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                Lịch sử phản biện gần đây
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingHistory ? (
                <p className="text-xs text-muted-foreground">Đang tải lịch sử…</p>
              ) : history && history.length > 0 ? (
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible lg:pr-0">
                  {history.map((h: any) => {
                    const isSelected = currentReview?.id === h.id;
                    const isFailed = h.status === "failed";
                    const isInProgress = h.status === "pending" || h.status === "processing";
                    const isLoadingThis = loadingReviewId === h.id;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOpenHistoryItem(h)}
                        className={`w-full text-left p-2.5 rounded-md border transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "border-border hover:bg-muted/50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-foreground truncate">{h.fileName}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                            {new Date(h.createdAt).toLocaleDateString("vi-VN")}
                            {h.model ? ` · ${h.model}` : ""}
                          </p>
                        </div>
                        {isLoadingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                        ) : (
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium shrink-0 ${
                              isFailed
                                ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                                : isInProgress
                                  ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "border-border bg-muted/50 text-muted-foreground"
                            }`}
                          >
                            {isFailed ? "Thất bại" : isInProgress ? "Đang xử lý" : h.recommendation || h.status}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Chưa có bài báo nào được phản biện.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Review Report */}
        <div ref={reportRef} className="min-w-0 [overflow-wrap:anywhere]">
          {currentReview ? (
            currentReview.status === "pending" || currentReview.status === "processing" ? (
              <Card className="border-amber-200 dark:border-amber-900/60 shadow-none">
                <CardContent className="p-6 space-y-3" role="status">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Loader2 className="h-5 w-5 animate-spin text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h2 className="text-base font-semibold text-foreground">Đang xử lý phản biện</h2>
                        <p className="text-sm text-muted-foreground break-words">
                          {currentReview.fileName} chưa có kết quả. Mở lại mục này trong lịch sử hoặc nhấn tải lại để cập nhật.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void refetchHistory();
                        void handleOpenHistoryItem(currentReview);
                      }}
                      className="shrink-0 h-8 text-xs"
                    >
                      {loadingReviewId === currentReview.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                      ) : null}
                      Tải lại trạng thái
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : currentReview.status === "failed" ? (
              <Card className="border-rose-200 dark:border-rose-900/60 shadow-none">
                <CardContent className="p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="h-6 w-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-foreground">
                        Lượt phản biện không hoàn tất
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Tệp: <span className="font-medium text-foreground">{currentReview.fileName}</span> ·{" "}
                        {new Date(currentReview.createdAt).toLocaleString("vi-VN")}
                      </p>
                      <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-md px-3 py-2 border border-rose-200/80 dark:border-rose-900">
                        Lý do: {currentReview.errorMessage || "Dịch vụ AI gặp sự cố trong quá trình phân tích."}
                      </p>
                      <p className="text-xs text-muted-foreground pt-1">
                        Bạn có thể kiểm tra khoản trừ và hoàn credit trong lịch sử giao dịch.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : (
              (() => {
                const readiness = resolveManuscriptReadiness(currentReview.recommendation, analysis?.issues);
                return (
                  <Card className="border-border shadow-none overflow-hidden">
                    {/* Readiness Banner (Primary) + Simulated TPC Advisory (Secondary) */}
                    <div className={`p-5 border-b flex flex-col md:flex-row md:items-center justify-between gap-4 ${readiness.bannerClass}`}>
                      <div className="flex items-start gap-3 min-w-0">
                        {readiness.icon}
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-muted-foreground block">
                            {lang === "vi" ? "Mức độ sẵn sàng của bản thảo" : "Manuscript Readiness"}
                          </span>
                          <h2 className="text-lg font-semibold text-foreground mt-0.5">
                            {lang === "vi" ? readiness.labelVi : readiness.labelEn}
                          </h2>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {lang === "vi" ? readiness.descVi : readiness.descEn}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            <span className="rounded-md border border-border bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground">
                              {lang === "vi" ? "Khuyến nghị mô phỏng TPC (AI tham khảo): " : "Simulated TPC recommendation (AI advisory): "}
                              <strong className="text-foreground">{currentReview.recommendation}</strong>
                            </span>
                            {currentReview.model ? (
                              <span className="rounded-md border border-border bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground font-mono">
                                {currentReview.model}
                              </span>
                            ) : null}
                            {(() => {
                              const declaredType = (currentReview.paperType ?? analysis?.paper_type) as PaperReviewPaperType | undefined;
                              const metaType = declaredType && declaredType !== "auto"
                                ? PAPER_TYPE_OPTIONS.find((opt) => opt.value === declaredType)
                                : undefined;
                              return metaType ? (
                                <span className="rounded-md border border-border bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground">
                                  {metaType.label}
                                </span>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setLang(lang === "vi" ? "en" : "vi")}
                          className="gap-1.5 h-8 text-xs bg-background"
                        >
                          <Languages className="h-3.5 w-3.5" />
                          {lang === "vi" ? "English" : "Tiếng Việt"}
                        </Button>
                      </div>
                    </div>

                    <CardContent className="pt-5 space-y-6">
                      {/* Paper Profile */}
                      {currentReview.profile?.title ? (
                        <div className="rounded-lg border border-border bg-muted/25 p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {lang === "vi" ? "Bản thảo đang phân tích" : "Manuscript Profile"}
                            </span>
                            {currentReview.profile.paper_type ? (
                              <Badge variant="outline" className="text-[10px]">
                                {currentReview.profile.paper_type}
                              </Badge>
                            ) : null}
                          </div>
                          <h3 className="text-sm font-semibold text-foreground leading-snug">
                            {currentReview.profile.title}
                          </h3>
                          {currentReview.profile.authors ? (
                            <p className="text-xs text-muted-foreground mt-1">
                              {currentReview.profile.authors}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {/* 1. TOP PRIORITY: Issues & Evidence FIRST */}
                      <ReviewFindings
                        issues={analysis?.issues}
                        warnings={analysis?.validation_warnings}
                        showClaims={false}
                        lang={lang}
                        t={t}
                        onJumpToPage={openPdfPage}
                      />

                      {/* 2. Summary & Strengths / Changes */}
                      {summaryText ? (
                        <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-1">
                          <h4 className="text-xs font-semibold text-foreground">
                            {lang === "vi" ? "Tóm tắt nhận xét" : "Review Summary"}
                          </h4>
                          <p className="text-xs text-muted-foreground leading-relaxed">{summaryText}</p>
                        </div>
                      ) : null}

                      {(strengths.length > 0 || weaknesses.length > 0) ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-4 rounded-lg border border-border bg-card space-y-2">
                            <h4 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {lang === "vi" ? "Điểm mạnh nổi bật" : "Key Strengths"}
                            </h4>
                            {strengths.length > 0 ? (
                              <ul className="space-y-1.5 text-xs text-muted-foreground">
                                {strengths.map((item, i) => (
                                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                                    <span className="text-emerald-600 font-bold shrink-0">•</span>
                                    <span>{item}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground italic">
                                {lang === "vi" ? "Không có ghi nhận." : "None listed."}
                              </p>
                            )}
                          </div>

                          <div className="p-4 rounded-lg border border-border bg-card space-y-2">
                            <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {lang === "vi" ? "Đề xuất chỉnh sửa chính" : "Recommended Changes"}
                            </h4>
                            {weaknesses.length > 0 ? (
                              <ul className="space-y-1.5 text-xs text-muted-foreground">
                                {weaknesses.map((item, i) => (
                                  <li key={i} className="flex items-start gap-2 leading-relaxed">
                                    <span className="text-rose-600 font-bold shrink-0">•</span>
                                    <span>{item}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground italic">
                                {lang === "vi" ? "Không có đề xuất." : "None listed."}
                              </p>
                            )}
                          </div>
                        </div>
                      ) : null}

                      {/* 3. Dedicated Reproducibility Section */}
                      {reproducibility ? (
                        <section className="rounded-lg border border-border bg-card p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                              <FlaskConical className="h-4 w-4 text-primary" />
                              {lang === "vi" ? "Khả năng tái lập nghiên cứu (Reproducibility)" : "Reproducibility Assessment"}
                            </h3>
                            <Badge variant="secondary" className="tabular-nums font-semibold">
                              {reproducibility.score}/5
                            </Badge>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="rounded-md bg-muted/30 p-3 space-y-1">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400 block">
                                {lang === "vi" ? "Đã cung cấp trong bản thảo" : "Available in Manuscript"}
                              </span>
                              {reproducibility.available?.length ? (
                                <ul className="space-y-1 text-muted-foreground">
                                  {reproducibility.available.map((item, idx) => (
                                    <li key={idx}>• {item}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-muted-foreground italic">
                                  {lang === "vi" ? "Chưa ghi nhận chi tiết tái lập." : "No artifacts noted."}
                                </p>
                              )}
                            </div>
                            <div className="rounded-md bg-muted/30 p-3 space-y-1">
                              <span className="font-semibold text-amber-700 dark:text-amber-400 block">
                                {lang === "vi" ? "Còn thiếu / Cần bổ sung" : "Missing / Unspecified"}
                              </span>
                              {reproducibility.missing?.length ? (
                                <ul className="space-y-1 text-muted-foreground">
                                  {reproducibility.missing.map((item, idx) => (
                                    <li key={idx}>• {item}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-muted-foreground italic">
                                  {lang === "vi" ? "Không phát hiện thiếu sót lớn." : "No major gaps flagged."}
                                </p>
                              )}
                            </div>
                          </div>
                        </section>
                      ) : null}

                      {/* 4. Criteria Scores with Expandable Explanations & Quotes */}
                      {numericScores.length > 0 ? (
                        <section className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">
                              {lang === "vi" ? "Điểm tiêu chí khoa học (1–5)" : "Scientific Criteria (1–5)"}
                            </h3>
                            {journalRecommendation ? (
                              <Badge variant="outline" className="text-xs font-medium">
                                {lang === "vi"
                                  ? `Phù hợp tạp chí: ${journalRecommendation === "Yes" ? "Khuyến nghị" : "Chưa khuyến nghị"}`
                                  : `Journal Publication: ${journalRecommendation}`}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {numericScores.map(([key, rawVal]) => {
                              const scoreVal = parseNumericScore(rawVal);
                              const labelObj = CRITERION_LABELS[key];
                              const mainLabel = labelObj ? (lang === "vi" ? labelObj.vi : labelObj.en) : key.replace(/_/g, " ");
                              const detail = criteriaAnalysis[key];
                              const hasDetail = Boolean(detail?.explanation || detail?.evidence || detail?.quotes?.length);
                              const isOpen = expandedCriterion === key;
                              const explanationText = detail?.explanation
                                ? (lang === "vi" ? detail.explanation.vi || detail.explanation.en : detail.explanation.en || detail.explanation.vi)
                                : "";
                              const evidenceText = detail?.evidence
                                ? (lang === "vi" ? detail.evidence.vi || detail.evidence.en : detail.evidence.en || detail.evidence.vi)
                                : "";

                              return (
                                <div key={key} className="rounded-lg border border-border bg-card overflow-hidden">
                                  <button
                                    type="button"
                                    disabled={!hasDetail}
                                    onClick={() => hasDetail && setExpandedCriterion(isOpen ? null : key)}
                                    className={`w-full text-left p-3 flex items-center justify-between gap-2 ${
                                      hasDetail ? "hover:bg-muted/35 cursor-pointer" : "cursor-default"
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <span className="text-xs font-semibold text-foreground block truncate">
                                        {mainLabel}
                                      </span>
                                      {hasDetail ? (
                                        <span className="text-[11px] text-muted-foreground">
                                          {isOpen
                                            ? (lang === "vi" ? "Thu gọn giải thích" : "Hide rationale")
                                            : (lang === "vi" ? "Xem giải thích & trích dẫn" : "View rationale & quotes")}
                                        </span>
                                      ) : null}
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {scoreVal === null ? (
                                        <span className="text-xs text-muted-foreground">{t("Not assessable")}</span>
                                      ) : (
                                        <span className="text-lg font-semibold text-foreground tabular-nums">
                                          {scoreVal}<span className="text-xs text-muted-foreground font-normal">/5</span>
                                        </span>
                                      )}
                                      {hasDetail ? (
                                        isOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                                      ) : null}
                                    </div>
                                  </button>

                                  {isOpen && detail ? (
                                    <div className="px-3 pb-3 pt-2 border-t border-border/70 bg-muted/15 space-y-2 text-xs">
                                      {explanationText ? (
                                        <p className="text-foreground/90 leading-relaxed">{explanationText}</p>
                                      ) : null}
                                      {evidenceText ? (
                                        <p className="text-muted-foreground leading-relaxed">
                                          <strong className="text-foreground">{lang === "vi" ? "Bằng chứng: " : "Evidence: "}</strong>
                                          {evidenceText}
                                        </p>
                                      ) : null}
                                      {detail.quotes?.length ? (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                          {detail.quotes.map((q, qi) => (
                                            <button
                                              key={qi}
                                              type="button"
                                              onClick={() => openPdfPage(q.page, `${mainLabel} — Trang ${q.page}`, `“${q.text}”`)}
                                              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-primary hover:border-primary"
                                            >
                                              <Eye className="h-3 w-3" />
                                              Trang {q.page}
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {/* 5. Claims Section */}
                      <ReviewClaimsSection
                        claims={analysis?.claims}
                        t={t}
                        lang={lang}
                        onJumpToPage={openPdfPage}
                      />

                      {/* 6. TPC Remarks (Advisory) */}
                      {tpcRemarks ? (
                        <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-1">
                          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                            {lang === "vi" ? "Ghi chú mô phỏng cho Ban chương trình (TPC · tham khảo)" : "Simulated TPC Remarks (Advisory)"}
                          </h4>
                          <p className="text-xs text-muted-foreground italic leading-relaxed">{tpcRemarks}</p>
                        </div>
                      ) : null}

                      <p className="text-[11px] text-muted-foreground">
                        {t("AI review is advisory. Check every issue against the manuscript.")}
                      </p>

                      {/* 7. Collapsible Full Markdown Report */}
                      {currentReview.reportMarkdown ? (
                        <div className="border-t border-border pt-3">
                          <button
                            type="button"
                            onClick={() => setShowMarkdown((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                          >
                            {showMarkdown ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {showMarkdown
                              ? (lang === "vi" ? "Ẩn báo cáo phản biện Markdown đầy đủ" : "Hide full Markdown report")
                              : (lang === "vi" ? "Xem báo cáo phản biện Markdown đầy đủ" : "Show full Markdown report")}
                          </button>
                          {showMarkdown ? (
                            <div className="mt-3 rounded-lg border border-border bg-card p-4 prose prose-slate dark:prose-invert max-w-none text-xs">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {currentReview.reportMarkdown}
                              </ReactMarkdown>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })()
            )
          ) : (
            <div className="min-h-[380px] rounded-xl border border-dashed border-border bg-muted/15 flex flex-col items-center justify-center p-8 text-center">
              <Sparkles className="h-10 w-10 text-muted-foreground/50 mb-3" />
              <h3 className="text-sm font-semibold text-foreground">Chưa có báo cáo phản biện</h3>
              <p className="text-xs text-muted-foreground max-w-md mt-1 leading-relaxed">
                Chọn file PDF từ máy tính hoặc bản thảo biên dịch từ Dự án, chọn loại bài báo và nhấn <strong className="text-foreground">Bắt đầu phản biện AI</strong> để nhận danh sách vấn đề ưu tiên kèm số trang.
              </p>
            </div>
          )}
        </div>
      </div>

      <PdfPagePreviewDialog
        file={canPreviewPdf ? file : null}
        target={pdfPreviewTarget}
        onClose={() => setPdfPreviewTarget(null)}
      />
    </div>
  );
}
