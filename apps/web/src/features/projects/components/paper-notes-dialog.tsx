import { useState, useEffect, useRef, type ChangeEvent } from "react";
import { toast } from "sonner";
import { AlertTriangle, FileText, RotateCcw, Save } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useUpdateProjectPaper } from "../hooks/use-projects";
import { useUnsavedWorkspace } from "./workspace-common";

export function PaperNotesDialog({
  projectId,
  paperId,
  paperTitle,
  initialNotes,
  updatedAt,
  open,
  onClose,
  readOnly,
}: {
  projectId: string;
  paperId: string;
  paperTitle: string;
  initialNotes?: string | null;
  updatedAt?: string;
  open: boolean;
  onClose: () => void;
  readOnly: boolean;
}) {
  const baselineRef = useRef(initialNotes ?? "");
  const initialNotesRef = useRef(initialNotes ?? "");
  initialNotesRef.current = initialNotes ?? "";
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [conflict, setConflict] = useState(false);
  const updatePaper = useUpdateProjectPaper(projectId);
  const dirty = notes !== baselineRef.current;

  useUnsavedWorkspace(open && !readOnly && dirty);

  // Sync from props when dialog opens or switches paper, without clobbering dirty edits during background refetch.
  useEffect(() => {
    if (!open) return;
    const latest = initialNotesRef.current;
    baselineRef.current = latest;
    setNotes(latest);
    setConflict(false);
  }, [open, paperId]);

  useEffect(() => {
    if (!open || dirty) return;
    const next = initialNotes ?? "";
    baselineRef.current = next;
    setNotes(next);
  }, [initialNotes, open, dirty]);

  const handleSave = async () => {
    if (readOnly) return;
    setConflict(false);
    try {
      await updatePaper.mutateAsync({
        paperId,
        data: {
          notes: notes.trim() || null,
          expectedUpdatedAt: updatedAt,
        },
      });
      baselineRef.current = notes;
      toast.success("Đã lưu ghi chú cho bài báo thành công.");
      onClose();
    } catch (error) {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      if (status === 409) {
        setConflict(true);
        toast.error("Ghi chú vừa được thành viên khác cập nhật. Hãy tải lại phiên bản mới nhất trước khi lưu.");
      } else {
        toast.error("Không thể lưu ghi chú. Vui lòng thử lại.");
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !updatePaper.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg" data-no-i18n>
        <DialogHeader>
          <div className="flex items-center gap-2 text-primary font-semibold text-xs mb-1">
            <FileText size={14} />
            <span>Ghi chú nghiên cứu</span>
          </div>
          <DialogTitle className="text-base font-bold leading-snug line-clamp-2">
            {paperTitle}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            Ghi chú tự do dùng chung của nhóm (ý tưởng, câu hỏi, điểm cần lưu ý). Không thay thế minh chứng đã kiểm chứng.
          </DialogDescription>
        </DialogHeader>

        {conflict && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200">
            <span className="flex items-center gap-1.5">
              <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
              Ghi chú vừa thay đổi ở nơi khác. Nội dung đang soạn của bạn vẫn được giữ lại.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => {
                const latest = initialNotes ?? "";
                baselineRef.current = latest;
                setNotes(latest);
                setConflict(false);
              }}
            >
              <RotateCcw size={12} aria-hidden="true" />
              Tải bản mới
            </Button>
          </div>
        )}

        <div className="space-y-3 py-2">
          <label className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span>Nội dung ghi chú</span>
            <span className="text-muted-foreground font-normal">{notes.length} / 5000 ký tự</span>
          </label>
          <textarea
            value={notes}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
            placeholder="Nhập ghi chú quan trọng về bài báo này..."
            rows={6}
            maxLength={5000}
            disabled={readOnly || updatePaper.isPending}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 resize-y"
          />
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={updatePaper.isPending}>
            Đóng
          </Button>
          {!readOnly && (
            <Button
              type="button"
              onClick={() => void handleSave()}
              disabled={updatePaper.isPending}
              className="gap-1.5"
            >
              <Save size={14} />
              {updatePaper.isPending ? "Đang lưu..." : "Lưu ghi chú"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
