import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  HelpCircle,
  Info,
  Loader2,
  Sliders,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import type {
  FormatCheckFinding,
  FormatCheckFindingStatus,
  FormatCheckOutcome,
  FormatCheckPreset,
  PaperFormatCheckResult,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { papersApi } from "@/features/papers/api/papers.api";
import {
  ManuscriptPdfInput,
  paperToolLayout,
  paperToolSidebar,
  usePaperReportRef,
  PdfPagePreviewDialog,
  type PdfPreviewTarget,
} from "./paper-tool-shared";

const FALLBACK_PRESETS: FormatCheckPreset[] = [
  {
    name: "IEEE Conference · A4",
    description: "Cấu hình khởi đầu cho bản conference A4. Chỉnh theo template của hội nghị; chưa đặt giới hạn trang hoặc lề.",
    source_url: "https://conferences.ieeeauthorcenter.ieee.org/write-your-paper/authoring-tools-and-templates/",
    rules: {
      page_sizes: [{ width_mm: 210, height_mm: 297 }],
      body_font_pt: 10,
      columns: 2,
      required_sections: ["Abstract", "References"],
      manual_checks: [
        "Đối chiếu font, lề, tiêu đề, tác giả, caption và tài liệu tham khảo với template của hội nghị.",
        "Kiểm tra yêu cầu PDF eXpress nếu hội nghị sử dụng.",
      ],
    },
  },
  {
    name: "IEEE Conference · US Letter",
    description: "Cấu hình khởi đầu cho bản conference US Letter. Chỉnh theo template của hội nghị; chưa đặt giới hạn trang hoặc lề.",
    source_url: "https://conferences.ieeeauthorcenter.ieee.org/write-your-paper/authoring-tools-and-templates/",
    rules: {
      page_sizes: [{ width_mm: 215.9, height_mm: 279.4 }],
      body_font_pt: 10,
      columns: 2,
      required_sections: ["Abstract", "References"],
      manual_checks: [
        "Đối chiếu font, lề, tiêu đề, tác giả, caption và tài liệu tham khảo với template của hội nghị.",
      ],
    },
  },
  {
    name: "Springer · LNCS",
    description: "Cấu hình khởi đầu cho proceedings LNCS, không áp dụng cho mọi tạp chí Springer. Khổ giấy và lề cần lấy từ template cụ thể.",
    source_url: "https://link.springer.com/series/558/information-for-authors-and-editors",
    rules: {
      body_font_pt: 10,
      columns: 1,
      required_sections: ["Abstract", "References"],
      manual_checks: [
        "Kiểm tra khổ giấy, vùng in và font theo template Word hoặc LaTeX đã chọn.",
        "Kiểm tra tiêu đề, tác giả, caption hình/bảng, trích dẫn và yêu cầu nguồn LaTeX/DOCX.",
      ],
    },
  },
];

interface GroupedFormatRow {
  key: string;
  rule: string;
  status: FormatCheckFindingStatus;
  informational?: boolean;
  expected: string;
  actualSummary: string;
  locationLabel: string;
  pages: number[];
  correction: string;
  items: FormatCheckFinding[];
}

function formatPageRanges(pages: number[], totalPages?: number): string {
  const unique = [...new Set(pages.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  if (unique.length === 0) return "Toàn bài";
  if (totalPages && unique.length === totalPages) return `Toàn bộ (${totalPages} trang)`;
  const ranges: string[] = [];
  let start = unique[0]!;
  let prev = unique[0]!;
  for (let i = 1; i < unique.length; i++) {
    const cur = unique[i]!;
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
  return `Trang ${ranges.join(", ")}`;
}

function humanizePaperSize(text: string): string {
  return text
    .replace(/210(?:\.0)?\s*×\s*297(?:\.0)?\s*mm/g, "A4 (210 × 297 mm)")
    .replace(/215\.9\s*×\s*279\.4\s*mm/g, "US Letter (215.9 × 279.4 mm)");
}

const STATUS_PRIORITY: Record<FormatCheckFindingStatus, number> = {
  fail: 0,
  warning: 1,
  not_assessed: 2,
  pass: 3,
};

function buildGroupedRows(result: PaperFormatCheckResult): GroupedFormatRow[] {
  const totalPages = result.measurements?.page_count ?? result.measurements?.pages?.length;
  const groups = new Map<string, FormatCheckFinding[]>();

  for (const f of result.findings ?? []) {
    const groupKey = f.page === null ? `${f.rule}__${f.status}__${f.expected}` : `${f.rule}__${f.status}`;
    const list = groups.get(groupKey) ?? [];
    list.push(f);
    groups.set(groupKey, list);
  }

  const rows: GroupedFormatRow[] = [];
  for (const [key, items] of groups.entries()) {
    const first = items[0]!;
    const pages = items.map((i) => i.page).filter((p): p is number => typeof p === "number");
    const uniqueEvidences = [...new Set(items.map((i) => i.evidence.trim()).filter(Boolean))];
    const actualSummary =
      uniqueEvidences.length === 1
        ? humanizePaperSize(uniqueEvidences[0]!)
        : `${humanizePaperSize(uniqueEvidences[0] ?? "")} (+${uniqueEvidences.length - 1} biến thể)`;

    rows.push({
      key,
      rule: first.rule,
      status: first.status,
      expected: humanizePaperSize(first.expected),
      actualSummary,
      locationLabel:
        first.rule === "Kiểm tra thủ công"
          ? "Kiểm tra thủ công"
          : pages.length > 0
            ? formatPageRanges(pages, totalPages)
            : "Toàn bài",
      pages: [...new Set(pages)].sort((a, b) => a - b),
      correction: first.correction,
      items,
    });
  }

  // Explicitly surface margin scope when preset does not configure min_text_margins_mm
  const hasMarginFinding = rows.some((r) => r.rule.toLowerCase().includes("lề"));
  if (!hasMarginFinding && result.findings.length > 0) {
    const measuredMargins = (result.measurements?.pages ?? [])
      .map((p) => p.text_margins_mm)
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
    let actual = "Chưa cấu hình giới hạn trong mẫu";
    if (measuredMargins.length > 0) {
      const minLeft = Math.min(...measuredMargins.map((m) => m.left));
      const minRight = Math.min(...measuredMargins.map((m) => m.right));
      const minTop = Math.min(...measuredMargins.map((m) => m.top));
      const minBottom = Math.min(...measuredMargins.map((m) => m.bottom));
      actual = `Chưa cấu hình · Đo tối thiểu T:${minTop} B:${minBottom} L:${minLeft} R:${minRight} mm`;
    }
    rows.push({
      key: "margin_manual_notice",
      rule: "Lề trang",
      status: "not_assessed",
      informational: true,
      expected: "Theo template gốc",
      actualSummary: actual,
      locationLabel: "Kiểm tra thủ công",
      pages: [],
      correction:
        "Mẫu hiện tại chưa đặt ngưỡng lề cứng vì từng hội nghị có quy định riêng. Hãy đối chiếu thông số đo tối thiểu với template chính thức.",
      items: [],
    });
  }

  return rows.sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]);
}

function getOutcomeMeta(outcome: FormatCheckOutcome) {
  switch (outcome) {
    case "checks_passed":
      return {
        label: "Đạt các phép kiểm tra",
        badge: "ĐẠT",
        description: "Tất cả quy tắc tự động trong mẫu đều đạt.",
        containerClass: "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25",
        badgeClass: "bg-emerald-600 text-white hover:bg-emerald-600",
        icon: <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" />,
      };
    case "needs_changes":
      return {
        label: "Cần chỉnh sửa",
        badge: "CẦN SỬA",
        description: "Phát hiện lỗi sai quy tắc bắt buộc cần khắc phục trước khi nộp.",
        containerClass: "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/25",
        badgeClass: "bg-rose-600 text-white hover:bg-rose-600",
        icon: <AlertCircle className="h-6 w-6 text-rose-600 dark:text-rose-400 shrink-0" />,
      };
    default:
      return {
        label: "Cần đối chiếu thêm",
        badge: "ĐỐI CHIẾU THỦ CÔNG",
        description: "Không phát hiện lỗi bắt buộc — các phép đo tự động đã đạt, còn một số mục ước lượng cần bạn tự đối chiếu trực quan.",
        containerClass: "border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25",
        badgeClass: "bg-amber-600 text-white hover:bg-amber-600",
        icon: <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0" />,
      };
  }
}

function StatusPill({ status, informational }: { status: FormatCheckFindingStatus; informational?: boolean }) {
  if (informational) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
        <Info className="h-3 w-3" /> Chưa cấu hình
      </span>
    );
  }
  if (status === "pass") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" /> Đạt
      </span>
    );
  }
  if (status === "fail") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
        <AlertCircle className="h-3 w-3" /> Cần sửa
      </span>
    );
  }
  if (status === "warning") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" /> Cần đối chiếu
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <HelpCircle className="h-3 w-3" /> Thủ công
    </span>
  );
}

export function FormatCheckerPage() {
  const [file, setFile] = useState<File | null>(null);
  const [fileSha256, setFileSha256] = useState<string>();
  const [selectingFile, setSelectingFile] = useState(false);
  const [fileSourceLabel, setFileSourceLabel] = useState<string | null>(null);
  const [preset, setPreset] = useState("IEEE Conference · A4");
  const [currentResult, setCurrentResult] = useState<PaperFormatCheckResult | null>(null);
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [pdfPreviewTarget, setPdfPreviewTarget] = useState<PdfPreviewTarget | null>(null);
  const reportRef = usePaperReportRef(currentResult?.id);

  const { data: presetsData } = useQuery({
    queryKey: ["format-presets"],
    queryFn: () => papersApi.getFormatPresets(),
  });

  const presets = presetsData && presetsData.length > 0 ? presetsData : FALLBACK_PRESETS;
  const activePreset = useMemo(
    () => presets.find((p) => p.name === preset) ?? presets[0],
    [presets, preset],
  );

  const { data: history, refetch: refetchHistory, isLoading: loadingHistory } = useQuery({
    queryKey: ["format-checks-history"],
    queryFn: () => papersApi.listFormatChecks(),
  });

  const checkMutation = useMutation({
    mutationFn: (pdf: File) => papersApi.checkFormat(pdf, preset),
    onSuccess: (data) => {
      toast.success("Kiểm tra định dạng hoàn tất!");
      setCurrentResult(data);
      setExpandedRowKey(null);
      setShowMarkdown(false);
      void refetchHistory();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      const msg = apiErr.response?.data?.error?.message || apiErr.response?.data?.message || apiErr.message || "Kiểm tra định dạng thất bại";
      toast.error(msg);
    },
  });

  const groupedRows = useMemo(
    () => (currentResult ? buildGroupedRows(currentResult) : []),
    [currentResult],
  );

  const busy = selectingFile || checkMutation.isPending;
  const canPreviewPdf = Boolean(file && currentResult && (
    (fileSha256 && fileSha256 === currentResult?.pdfSha256) ||
    (checkMutation.variables === file && checkMutation.data === currentResult)
  ));

  const openPdfPage = (page: number, title: string, note?: string) => {
    setPdfPreviewTarget({ page, title, note, key: Date.now() });
  };

  const officialSourceUrl = currentResult
    ? currentResult.sourceUrl || presets.find((p) => p.name === currentResult.preset)?.source_url
    : activePreset?.source_url;

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 py-6">
      {/* Flat Header per DESIGN.md */}
      <div className="mb-6 pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Kiểm tra định dạng bài báo
            </h1>
            <Badge variant="secondary" className="font-medium text-xs">
              Miễn phí · Đo trực tiếp trên PDF
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Đo khổ giấy, cỡ chữ phổ biến, ước lượng bố cục cột và kiểm tra sự hiện diện của các mục cơ bản trước khi nộp.
          </p>
        </div>
      </div>

      <div className={paperToolLayout}>
        {/* Left Column: Input, Preset Scope & History */}
        <div className={paperToolSidebar}>
          <Card className="border-border shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[15px] font-semibold">1. Chọn bản thảo PDF</CardTitle>
              <CardDescription className="text-xs">
                Tải file PDF từ máy hoặc chọn bản thảo đã biên dịch từ Dự án.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ManuscriptPdfInput
                inputId="pdf-format-upload"
                uploadHint="Tối đa 50 MB · Từ 1 đến 200 trang"
                file={file}
                sourceLabel={fileSourceLabel}
                disabled={busy}
                onBusyChange={setSelectingFile}
                onSelectFile={(nextFile, meta) => {
                  setFile(nextFile);
                  setFileSha256(meta.pdfSha256);
                  setFileSourceLabel(meta.sourceLabel ?? null);
                  if (!meta.pdfSha256 || meta.pdfSha256 !== currentResult?.pdfSha256) setCurrentResult(null);
                  setExpandedRowKey(null);
                }}
                onClearFile={() => {
                  setFile(null);
                  setFileSha256(undefined);
                  setFileSourceLabel(null);
                  setCurrentResult(null);
                }}
              />

              {/* Preset selection */}
              <div className="space-y-2 pt-1">
                <label htmlFor="format-preset-select" className="text-xs font-semibold text-foreground block">
                  2. Quy chuẩn hội nghị / tạp chí
                </label>
                <select
                  id="format-preset-select"
                  value={preset}
                  disabled={busy}
                  onChange={(e) => {
                    setPreset(e.target.value);
                    setCurrentResult(null);
                    setExpandedRowKey(null);
                    setPdfPreviewTarget(null);
                  }}
                  className="w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  {presets.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>

                {/* Honest preset scope disclosure */}
                {activePreset ? (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
                    <div className="flex items-start gap-1.5 text-muted-foreground">
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
                      <span>{activePreset.description}</span>
                    </div>
                    <div className="space-y-1 pt-1 border-t border-border/70">
                      <p className="font-semibold text-foreground text-[11px]">Mẫu này đo tự động:</p>
                      <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                        <li>
                          • Khổ giấy:{" "}
                          <span className="text-foreground font-medium">
                            {activePreset.rules?.page_sizes?.length
                              ? activePreset.rules.page_sizes
                                  .map((s) => humanizePaperSize(`${s.width_mm} × ${s.height_mm} mm`))
                                  .join(" / ")
                              : "Chưa cố định (kiểm tra theo template gốc)"}
                          </span>
                        </li>
                        <li>
                          • Cỡ chữ thân bài:{" "}
                          <span className="text-foreground font-medium">
                            {activePreset.rules?.body_font_pt ? `${activePreset.rules.body_font_pt} pt` : "Chưa cấu hình"}
                          </span>
                        </li>
                        <li>
                          • Bố cục cột:{" "}
                          <span className="text-foreground font-medium">
                            {activePreset.rules?.columns ? `Ước lượng ${activePreset.rules.columns} cột (tham khảo)` : "Chưa cấu hình"}
                          </span>
                        </li>
                        <li>
                          • Chuỗi mục cơ bản:{" "}
                          <span className="text-foreground font-medium">
                            {activePreset.rules?.required_sections?.length
                              ? activePreset.rules.required_sections.join(", ")
                              : "Không"}
                          </span>
                        </li>
                      </ul>
                      <p className="text-[11px] text-muted-foreground pt-1">
                        <span className="font-medium text-foreground">Chưa cấu hình / cần tự đối chiếu:</span>{" "}
                        {activePreset.rules?.min_text_margins_mm ? "" : "lề trang, "}
                        {activePreset.rules?.max_pages ? "" : "giới hạn số trang, "}
                        font nhúng, caption hình/bảng, PDF eXpress.
                      </p>
                    </div>
                    {activePreset.source_url ? (
                      <a
                        href={activePreset.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline pt-0.5"
                      >
                        Xem hướng dẫn chính thức của nhà xuất bản
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <Button
                className="w-full h-10 font-medium"
                disabled={!file || busy}
                onClick={() => file && checkMutation.mutate(file)}
              >
                {checkMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Đang đo thông số PDF…
                  </>
                ) : (
                  <>
                    <Sliders className="mr-2 h-4 w-4" />
                    Kiểm tra định dạng
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* History widget */}
          <Card className="border-border shadow-none">
            <CardHeader className="pb-2.5">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                Lịch sử kiểm tra gần đây
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingHistory ? (
                <p className="text-xs text-muted-foreground">Đang tải lịch sử…</p>
              ) : history && history.length > 0 ? (
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible lg:pr-0">
                  {history.map((item) => {
                    const isSelected = currentResult?.id === item.id;
                    const badgeLabel =
                      item.outcome === "checks_passed"
                        ? "Đạt"
                        : item.outcome === "needs_changes"
                          ? "Cần sửa"
                          : "Đối chiếu";
                    const badgeStyle =
                      item.outcome === "checks_passed"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                        : item.outcome === "needs_changes"
                          ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300"
                          : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300";
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCurrentResult(item);
                          if (presets.some((p) => p.name === item.preset)) setPreset(item.preset);
                          setExpandedRowKey(null);
                          setShowMarkdown(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-md border transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "border-border hover:bg-muted/50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-foreground truncate">{item.fileName}</p>
                          <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                            {item.preset} · {new Date(item.createdAt).toLocaleDateString("vi-VN")}
                          </p>
                        </div>
                        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium shrink-0 ${badgeStyle}`}>
                          {badgeLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Chưa có bản thảo nào được kiểm tra.</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Structured 3-state Format Check Report */}
        <div ref={reportRef} className="min-w-0 [overflow-wrap:anywhere]">
          {currentResult ? (
            (() => {
              const meta = getOutcomeMeta(currentResult.outcome);
              return (
                <div className="space-y-4">
                  <Card className="border-border shadow-none overflow-hidden">
                    {/* 3-State Outcome Banner */}
                    <div className={`p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${meta.containerClass}`}>
                      <div className="flex items-start gap-3 min-w-0">
                        {meta.icon}
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-muted-foreground truncate">
                            {currentResult.preset} · {currentResult.fileName}
                            {currentResult.measurements?.page_count ? ` · ${currentResult.measurements.page_count} trang` : ""}
                          </p>
                          <h2 className="text-lg font-semibold text-foreground mt-0.5">{meta.label}</h2>
                          <p className="text-xs text-muted-foreground mt-0.5">{meta.description}</p>
                        </div>
                      </div>
                      <Badge className={`text-xs px-2.5 py-1 font-semibold shrink-0 w-fit ${meta.badgeClass}`}>
                        {meta.badge}
                      </Badge>
                    </div>

                    <CardContent className="pt-5 space-y-5">
                      {/* 4 Summary KPI Counters */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="rounded-lg border border-border bg-card p-3">
                          <span className="text-[11px] font-medium text-muted-foreground block">Đã đạt</span>
                          <span className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5 block">
                            {currentResult.counts.pass}
                          </span>
                        </div>
                        <div className="rounded-lg border border-border bg-card p-3">
                          <span className="text-[11px] font-medium text-muted-foreground block">Cần sửa</span>
                          <span className={`text-2xl font-semibold tabular-nums mt-0.5 block ${currentResult.counts.fail > 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"}`}>
                            {currentResult.counts.fail}
                          </span>
                        </div>
                        <div className="rounded-lg border border-border bg-card p-3">
                          <span className="text-[11px] font-medium text-muted-foreground block">Cần đối chiếu</span>
                          <span className="text-2xl font-semibold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5 block">
                            {currentResult.counts.warning}
                          </span>
                        </div>
                        <div className="rounded-lg border border-border bg-card p-3">
                          <span className="text-[11px] font-medium text-muted-foreground block">Chưa đánh giá</span>
                          <span className="text-2xl font-semibold text-muted-foreground tabular-nums mt-0.5 block">
                            {currentResult.counts.not_assessed}
                          </span>
                        </div>
                      </div>

                      {/* Structured Grouped Table: Các mục cần xem xét */}
                      {groupedRows.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">Các mục cần xem xét</h3>
                            <span className="text-[11px] text-muted-foreground">
                              Nhấn vào từng dòng để xem hướng dẫn sửa & vị trí trang
                            </span>
                          </div>
                          <div className="rounded-lg border border-border overflow-hidden">
                            <div className="hidden sm:grid grid-cols-12 gap-2 px-3.5 py-2 bg-muted/40 border-b border-border text-[11px] font-semibold text-muted-foreground">
                              <div className="col-span-3">Hạng mục</div>
                              <div className="col-span-3">Yêu cầu</div>
                              <div className="col-span-3">Thực tế đo được</div>
                              <div className="col-span-3 text-right">Vị trí & trạng thái</div>
                            </div>
                            <div className="divide-y divide-border">
                              {groupedRows.map((row) => {
                                const isOpen = expandedRowKey === row.key;
                                return (
                                  <div key={row.key} className="bg-card">
                                    <button
                                      type="button"
                                      onClick={() => setExpandedRowKey(isOpen ? null : row.key)}
                                      className="w-full text-left px-3.5 py-2.5 hover:bg-muted/35 transition-colors grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                                    >
                                      <div className="sm:col-span-3 flex items-center gap-1.5 min-w-0">
                                        {isOpen ? (
                                          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                        ) : (
                                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                        )}
                                        <span className="text-xs font-semibold text-foreground truncate">{row.rule}</span>
                                      </div>
                                      <div className="sm:col-span-3 text-xs text-muted-foreground truncate">
                                        {row.expected}
                                      </div>
                                      <div className="sm:col-span-3 text-xs text-foreground truncate">
                                        {row.actualSummary}
                                      </div>
                                      <div className="sm:col-span-3 flex items-center sm:justify-end gap-2 flex-wrap">
                                        <span className="text-[11px] text-muted-foreground tabular-nums">
                                          {row.locationLabel}
                                        </span>
                                        <StatusPill status={row.status} informational={row.informational} />
                                      </div>
                                    </button>

                                    {isOpen ? (
                                      <div className="px-4 pb-3.5 pt-2 bg-muted/20 border-t border-border/70 space-y-2.5 text-xs">
                                        <div>
                                          <span className="font-semibold text-foreground">Hướng dẫn xử lý: </span>
                                          <span className="text-muted-foreground">{row.correction}</span>
                                        </div>

                                        {row.items.length > 1 && new Set(row.items.map((i) => i.evidence)).size > 1 ? (
                                          <div className="space-y-1">
                                            <span className="text-[11px] font-medium text-muted-foreground block">
                                              Chi tiết đo theo từng trang:
                                            </span>
                                            <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                                              {row.items.slice(0, 8).map((item, idx) => (
                                                <li key={idx}>
                                                  • {item.page ? `Trang ${item.page}: ` : ""}{humanizePaperSize(item.evidence)}
                                                </li>
                                              ))}
                                              {row.items.length > 8 ? (
                                                <li>• … và {row.items.length - 8} mục khác (xem thêm trong báo cáo Markdown).</li>
                                              ) : null}
                                            </ul>
                                          </div>
                                        ) : null}

                                        {row.pages.length > 0 ? (
                                          <div className="space-y-1.5">
                                            <span className="text-[11px] font-medium text-muted-foreground block">
                                              Mở trang tương ứng trong PDF:
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                              {row.pages.slice(0, 12).map((page) => {
                                                const pageFinding = row.items.find((i) => i.page === page);
                                                return (
                                                  <button
                                                    key={page}
                                                    type="button"
                                                    onClick={() =>
                                                      openPdfPage(
                                                        page,
                                                        `${row.rule} — Trang ${page}`,
                                                        pageFinding
                                                          ? `Đo được: ${pageFinding.evidence} · ${pageFinding.correction}`
                                                          : row.correction,
                                                      )
                                                    }
                                                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:text-primary transition-colors"
                                                  >
                                                    <Eye className="h-3 w-3" />
                                                    Trang {page}
                                                  </button>
                                                );
                                              })}
                                              {row.pages.length > 12 ? (
                                                <span className="text-[11px] text-muted-foreground self-center">
                                                  +{row.pages.length - 12} trang khác
                                                </span>
                                              ) : null}
                                            </div>
                                            {!canPreviewPdf ? (
                                              <p className="text-[11px] text-muted-foreground">
                                                {currentResult.pdfSha256
                                                  ? "Chọn đúng PDF gốc để xem trực tiếp từng trang."
                                                  : "Báo cáo cũ thiếu mã đối chiếu nên không thể mở trang PDF trực tiếp."}
                                              </p>
                                            ) : null}
                                          </div>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
                          <p className="font-medium text-foreground mb-1">Tóm tắt kết quả:</p>
                          <p>{currentResult.summary}</p>
                        </div>
                      )}

                      {/* Official guide + Limitations */}
                      <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-2 text-xs">
                        {currentResult.limitations.length > 0 ? (
                          <ul className="space-y-1 text-muted-foreground">
                            {currentResult.limitations.map((lim, idx) => (
                              <li key={idx}>• {lim}</li>
                            ))}
                          </ul>
                        ) : null}
                        {officialSourceUrl ? (
                          <div className="pt-1">
                            <a
                              href={officialSourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                            >
                              Xem hướng dẫn chính thức của {currentResult.preset.includes("Springer") ? "Springer" : "IEEE"}
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        ) : null}
                      </div>

                      {/* Collapsible Full Markdown Report */}
                      {currentResult.reportMarkdown ? (
                        <div className="border-t border-border pt-3">
                          <button
                            type="button"
                            onClick={() => setShowMarkdown((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                          >
                            {showMarkdown ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {showMarkdown ? "Ẩn báo cáo Markdown đầy đủ" : "Xem báo cáo Markdown đầy đủ"}
                          </button>
                          {showMarkdown ? (
                            <div className="mt-3 rounded-lg border border-border bg-card p-4 prose prose-slate dark:prose-invert max-w-none text-xs">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {currentResult.reportMarkdown}
                              </ReactMarkdown>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </div>
              );
            })()
          ) : (
            <div className="min-h-[380px] rounded-xl border border-dashed border-border bg-muted/15 flex flex-col items-center justify-center p-8 text-center">
              <FileCheck2 className="h-10 w-10 text-muted-foreground/50 mb-3" />
              <h3 className="text-sm font-semibold text-foreground">Chưa có kết quả kiểm tra</h3>
              <p className="text-xs text-muted-foreground max-w-md mt-1 leading-relaxed">
                Chọn file PDF từ máy tính hoặc bản thảo đã biên dịch trong Dự án, chọn chuẩn hội nghị (IEEE, Springer LNCS) rồi nhấn <strong className="text-foreground">Kiểm tra định dạng</strong>.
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
