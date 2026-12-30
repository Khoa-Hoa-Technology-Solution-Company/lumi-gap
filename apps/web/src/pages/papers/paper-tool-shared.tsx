import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  FileText,
  FolderOpen,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import type { ProjectManuscriptPdfSource } from "@trend/shared-types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { papersApi } from "@/features/papers/api/papers.api";

const PrivateEvidencePdfPreview = lazy(
  () => import("@/features/academic-profile/components/private-evidence-pdf-preview"),
);

export const MAX_PAPER_PDF_BYTES = 50 * 1024 * 1024;

export const paperToolLayout = "grid grid-cols-1 items-start gap-6 lg:grid-cols-[clamp(20rem,32%,25rem)_minmax(0,1fr)]";
export const paperToolSidebar = "min-w-0 space-y-5 lg:sticky lg:top-[calc(var(--app-header-height)+1rem)] lg:max-h-[calc(100dvh-var(--app-header-height)-2rem)] lg:overflow-y-auto lg:pr-2 lg:[scrollbar-width:thin]";

export function usePaperReportRef(reportId?: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const report = ref.current;
    if (!reportId || !report) return;
    // Selecting another report deep in the page should reveal its summary.
    const top = report.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight / 2) report.scrollIntoView?.({ block: "start" });
  }, [reportId]);
  return ref;
}

export async function pdfFingerprint(file: File): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function validatePdfFile(file: File): Promise<string | null> {
  if (!file) return "Vui lòng chọn file PDF.";
  const isPdfName = file.name.toLowerCase().endsWith(".pdf");
  const isPdfMime = file.type === "application/pdf" || file.type === "";
  if (!isPdfName && !isPdfMime) {
    return "Chỉ hỗ trợ tệp định dạng PDF (.pdf).";
  }
  if (file.size <= 0) {
    return "Tệp PDF trống (0 byte). Vui lòng kiểm tra lại tệp nguồn.";
  }
  if (file.size > MAX_PAPER_PDF_BYTES) {
    return `Tệp vượt quá giới hạn 50 MB (hiện tại ${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  }
  try {
    const headerBuf = await file.slice(0, 5).arrayBuffer();
    const header = new TextDecoder("ascii").decode(headerBuf);
    if (header !== "%PDF-") {
      return "Tệp không phải PDF hợp lệ (sai chữ ký %PDF-). Hãy xuất lại bản PDF chuẩn trước khi gửi.";
    }
  } catch {
    return "Không thể đọc tệp PDF trên trình duyệt. Vui lòng thử chọn lại tệp.";
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface PdfPreviewTarget {
  page: number;
  title: string;
  note?: string;
  key: number;
}

export function PdfPagePreviewDialog({
  file,
  target,
  onClose,
}: {
  file: File | null;
  target: PdfPreviewTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl h-[86vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="text-base font-semibold flex items-center gap-2 pr-8">
            <FileText className="h-4 w-4 text-primary shrink-0" />
            <span className="truncate">{target?.title ?? "Xem trang PDF"}</span>
            {target?.page ? (
              <span className="ml-1 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                Trang {target.page}
              </span>
            ) : null}
          </DialogTitle>
          {target?.note ? (
            <DialogDescription className="text-xs text-muted-foreground line-clamp-2">
              {target.note}
            </DialogDescription>
          ) : (
            <DialogDescription className="text-xs text-muted-foreground">
              {file?.name ?? "Tài liệu PDF"}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 bg-muted/30">
          {file && target ? (
            <Suspense
              fallback={
                <div className="h-full flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tải trình xem PDF…
                </div>
              }
            >
              <PrivateEvidencePdfPreview
                blob={file}
                zoomable
                continuous
                target={{ page: target.page, x: 0, y: 0, key: target.key }}
              />
            </Suspense>
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-2">
              <AlertCircle className="h-7 w-7 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Chưa có tệp PDF trong phiên hiện tại</p>
              <p className="text-xs text-muted-foreground max-w-md">
                Hãy chọn đúng PDF gốc để xem trang {target?.page}. Báo cáo cũ thiếu mã đối chiếu chỉ có thể xem nội dung nhận xét.
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ManuscriptPdfInput({
  inputId,
  uploadHint,
  file,
  sourceLabel,
  disabled,
  onSelectFile,
  onClearFile,
  onBusyChange,
}: {
  inputId: string;
  uploadHint: string;
  file: File | null;
  sourceLabel?: string | null;
  disabled?: boolean;
  onSelectFile: (file: File, meta: { sourceLabel?: string; pdfSha256?: string }) => void;
  onClearFile: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [sourceTab, setSourceTab] = useState<"upload" | "project">("upload");
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadingManuscriptId, setLoadingManuscriptId] = useState<string | null>(null);
  const [selectedCompilationId, setSelectedCompilationId] = useState<string>();

  const { data: projectManuscripts, isLoading: loadingManuscripts, isError: manuscriptsError } = useQuery({
    queryKey: ["paper-tools-project-manuscripts"],
    queryFn: () => papersApi.listProjectManuscripts(),
    enabled: sourceTab === "project",
    staleTime: 30_000,
  });

  const selecting = useRef(false);
  const handleCandidateFile = async (candidate: File | ProjectManuscriptPdfSource | undefined) => {
    if (!candidate || disabled || selecting.current) return;
    selecting.current = true;
    onBusyChange(true);
    setFileError(null);
    const source = "compilationId" in candidate ? candidate : undefined;
    if (source) setLoadingManuscriptId(source.compilationId);
    try {
      const pdfFile = "compilationId" in candidate ? await papersApi.downloadProjectManuscriptPdf(candidate) : candidate;
      const err = await validatePdfFile(pdfFile);
      if (err) {
        setFileError(err);
        toast.error(err);
        return;
      }
      const pdfSha256 = await pdfFingerprint(pdfFile);
      const sourceLabel = source ? `${source.projectTitle} · ${source.manuscriptName} (v${source.sourceVersion})` : undefined;
      setSelectedCompilationId(source?.compilationId);
      onSelectFile(pdfFile, { sourceLabel, pdfSha256 });
      if (source) toast.success(`Đã chọn bản thảo "${source.manuscriptName}" từ dự án.`);
    } catch {
      toast.error(source ? "Không thể tải bản thảo PDF từ dự án. Hãy kiểm tra quyền truy cập và bản đã biên dịch." : "Không thể đọc tệp PDF. Hãy chọn lại tệp.");
    } finally {
      selecting.current = false;
      onBusyChange(false);
      setLoadingManuscriptId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact segmented source switch */}
      <div className="grid grid-cols-2 rounded-lg bg-muted/70 p-0.5 border border-border">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setSourceTab("upload")}
          className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            sourceTab === "upload"
              ? "bg-background text-foreground shadow-sm border border-border/80"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          Tải file từ máy
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setSourceTab("project")}
          className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            sourceTab === "project"
              ? "bg-background text-foreground shadow-sm border border-border/80"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Bản thảo Dự án
        </button>
      </div>

      {sourceTab === "upload" ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!disabled) void handleCandidateFile(e.dataTransfer.files[0]);
          }}
          onClick={(e) => { if (!disabled && !(e.target instanceof HTMLInputElement)) document.getElementById(inputId)?.click(); }}
          className={`rounded-lg border border-dashed p-5 text-center transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary ${
            disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
          } ${
            file
              ? "border-primary/50 bg-primary/5"
              : "border-border hover:border-primary/50 bg-muted/30"
          }`}
        >
          <input
            id={inputId}
            type="file"
            accept=".pdf,application/pdf"
            aria-label="Chọn bản thảo PDF"
            className="sr-only"
            disabled={disabled}
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              void handleCandidateFile(selected);
            }}
          />
          {file ? (
            <div className="flex flex-col items-center gap-1">
              <FileText className="h-8 w-8 text-primary" />
              <p className="text-sm font-semibold text-foreground break-all line-clamp-2">{file.name}</p>
              {sourceLabel ? (
                <p className="text-[11px] text-primary font-medium break-all">{sourceLabel}</p>
              ) : null}
              <p className="text-xs text-muted-foreground tabular-nums">{formatFileSize(file.size)} · PDF hợp lệ</p>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-xs text-primary hover:underline">Đổi tệp khác</span>
                <span className="text-muted-foreground">·</span>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-destructive inline-flex items-center gap-0.5"
                  disabled={disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFileError(null);
                    onClearFile();
                  }}
                >
                  <X className="h-3 w-3" /> Bỏ chọn
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <Upload className="h-8 w-8 text-muted-foreground/70" />
              <p className="text-sm font-medium text-foreground">Kéo thả PDF vào đây hoặc bấm để chọn</p>
              <p className="text-xs text-muted-foreground">{uploadHint}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
          {loadingManuscripts ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang tải bản thảo từ các dự án…
            </div>
          ) : manuscriptsError ? (
            <p className="text-xs text-destructive py-3 text-center">
              Không thể tải danh sách bản thảo dự án. Vui lòng thử lại hoặc tải file từ máy.
            </p>
          ) : projectManuscripts && projectManuscripts.length > 0 ? (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
              {projectManuscripts.map((item) => {
                const isLoadingThis = loadingManuscriptId === item.compilationId;
                const isSelected = Boolean(file && selectedCompilationId === item.compilationId);
                return (
                  <button
                    key={item.compilationId}
                    aria-pressed={isSelected}
                    type="button"
                    disabled={disabled || Boolean(loadingManuscriptId)}
                    onClick={() => void handleCandidateFile(item)}
                    className={`w-full text-left rounded-md border p-2.5 transition-colors flex items-start justify-between gap-2 ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">{item.manuscriptName}</p>
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {item.projectTitle} · v{item.sourceVersion} · {formatFileSize(item.pdfSizeBytes)}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-primary shrink-0 pt-0.5">
                      {isLoadingThis ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isSelected ? "Đang chọn" : "Chọn"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-5 px-2 text-center space-y-1">
              <BookOpen className="h-6 w-6 text-muted-foreground/60 mx-auto" />
              <p className="text-xs font-medium text-foreground">Chưa có bản thảo PDF nào được biên dịch</p>
              <p className="text-[11px] text-muted-foreground">
                Biên dịch bản thảo LaTeX thành PDF trong một Dự án để chọn trực tiếp tại đây.
              </p>
            </div>
          )}

          {file && sourceLabel ? (
            <div className="pt-2 border-t border-border flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-foreground font-medium">Đã chọn: {file.name}</span>
              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[11px]" disabled={disabled} onClick={onClearFile}>
                Bỏ chọn
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {fileError ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{fileError}</span>
        </div>
      ) : null}
    </div>
  );
}
