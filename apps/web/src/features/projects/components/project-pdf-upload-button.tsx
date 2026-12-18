import { useId, useState, type DragEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import type { PrivatePdfUploadResult } from "@trend/shared-types";
import { researchApi } from "../api/project-research.api";
import { cn } from "@/utils/cn";

export const PRIVATE_PDF_MAX_BYTES = 10 * 1024 * 1024;

function extractUploadError(error: unknown): string {
  const data = (error as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response?.data;
  const msg = data?.error?.message ?? data?.message;
  if (typeof msg === "string" && msg.trim().length > 0) return msg.trim();
  return "Không thể tải tệp PDF lúc này. Kiểm tra định dạng PDF hợp lệ (≤ 10 MiB) và thử lại.";
}

export function ProjectPdfUploadButton({
  projectId,
  paperId,
  label = "Bổ sung PDF",
  variant = "outline",
  size = "sm",
  disabled = false,
  dropzone = false,
  className,
  onUploaded,
}: {
  projectId: string;
  paperId: string;
  label?: string;
  variant?: "primary" | "outline" | "ghost";
  size?: "xs" | "sm";
  disabled?: boolean;
  dropzone?: boolean;
  className?: string;
  onUploaded?: (result: PrivatePdfUploadResult) => void;
}) {
  const inputId = useId();
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  const handleFile = async (file: File) => {
    if (disabled || uploading) return;
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Chỉ hỗ trợ tệp định dạng PDF (.pdf).");
      return;
    }
    if (file.size > PRIVATE_PDF_MAX_BYTES) {
      toast.error("Tệp PDF vượt giới hạn 10 MiB của dự án.");
      return;
    }
    setUploading(true);
    setProgress(5);
    try {
      const result = await researchApi.upload(projectId, paperId, file, pct => setProgress(pct));
      setProgress(100);
      if (result.duplicate) {
        toast.info("Tệp PDF này đã có sẵn trong dự án — giữ nguyên bản hiện có và không tạo trùng lặp.");
      } else if (result.identityStatus === "DOI_MATCHED") {
        toast.success("Đã bổ sung PDF cho cả nhóm (khớp DOI). Các thành viên có quyền đã có thể đọc ngay.");
      } else {
        toast.success("Đã bổ sung PDF riêng cho dự án. Thành viên có quyền đã có thể mở đọc ngay.");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project-research"] }),
        queryClient.invalidateQueries({ queryKey: ["project-screening"] }),
      ]);
      onUploaded?.(result);
    } catch (error) {
      toast.error(extractUploadError(error));
    } finally {
      setUploading(false);
      setProgress(0);
      setDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const buttonClasses = cn(
    "project-pdf-upload-btn inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors select-none",
    disabled || uploading ? "cursor-not-allowed opacity-60" : "cursor-pointer",
    dropzone
      ? cn(
          "rounded-lg border border-dashed px-3.5 py-2 text-xs",
          dragging ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:border-primary/50 text-foreground",
        )
      : cn(
          "rounded-md",
          size === "xs" ? "h-7 px-2 text-xs" : "h-8 px-2.5 text-xs",
          variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
          variant === "outline" && "border border-border bg-background text-foreground hover:bg-muted",
          variant === "ghost" && "text-muted-foreground hover:bg-muted hover:text-foreground",
        ),
    className,
  );

  return (
    <label
      htmlFor={inputId}
      className={buttonClasses}
      title="Tệp PDF chỉ lưu riêng cho dự án này (tối đa 10 MiB, không tự động công khai). Đảm bảo bạn có quyền sử dụng hợp pháp tài liệu."
      onDragOver={dropzone ? e => { e.preventDefault(); setDragging(true); } : undefined}
      onDragLeave={dropzone ? () => setDragging(false) : undefined}
      onDrop={dropzone ? handleDrop : undefined}
    >
      {uploading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{uploading ? (progress > 0 ? `Đang tải lên ${progress}%…` : "Đang kiểm tra PDF…") : label}</span>
      <input
        id={inputId}
        type="file"
        accept="application/pdf,.pdf"
        disabled={disabled || uploading}
        className="sr-only"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />
    </label>
  );
}
