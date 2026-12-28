import { useState } from "react";
import { Link } from "react-router-dom";
import type { ManuscriptCompilationState } from "@trend/shared-types";
import { CircleCheck, Clock3, Download, Loader2, Lock, MessageSquareWarning } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { PdfDownloadDialog } from "../manuscript-pdf";
import { manuscriptsApi, saveDownload } from "../manuscripts.api";

export function ManuscriptLockNotice({ projectId, id, snapshotId, state, onRefresh }: {
  projectId: string; id: string; snapshotId: string; state?: ManuscriptCompilationState; onRefresh: () => void;
}) {
  const vi = useI18n().language === "vi";
  const [downloading, setDownloading] = useState(false);
  const [warnAnonymous, setWarnAnonymous] = useState(false);
  const compilation = state?.successful;
  const integrity = compilation?.snapshotId === snapshotId && state?.exportIntegrity?.snapshotId === snapshotId
    ? state.exportIntegrity : undefined;
  const review = integrity?.lockedReview;
  const verified = Boolean(integrity?.checkId && integrity.authorshipVerified && !review?.needsAttention);
  const details = "/projects/" + projectId + "/manuscripts/" + id + "/integrity?snapshot=" + encodeURIComponent(snapshotId);
  const progress = review?.progress;
  let Icon = Lock;
  let message = vi ? "Bản thảo chỉ đọc" : "Read-only manuscript";
  let action = vi ? "Xem chi tiết" : "View details";
  let href = details;
  if (review?.submitted) {
    Icon = CircleCheck;
    message = vi ? "Bản thảo đã được nộp" : "Manuscript submitted";
    if (review.submissionId) {
      action = vi ? "Xem bài nộp" : "View submission";
      href = "/submissions/" + encodeURIComponent(review.submissionId);
    }
  } else if (review?.needsAttention) {
    Icon = MessageSquareWarning;
    message = vi ? "Có phản hồi cần giải quyết" : "Authorship feedback needs attention";
    action = vi ? "Xem phản hồi" : "View feedback";
  } else if (verified) {
    Icon = CircleCheck;
    message = vi ? "Đã xác nhận quyền tác giả" : "Authorship confirmed";
  } else if (review) {
    Icon = Clock3;
    message = progress
      ? (vi ? "Đang chờ xác nhận quyền tác giả" : "Awaiting authorship confirmation") + " (" + progress.confirmed + "/" + progress.total + ")"
      : (vi ? "Chưa hoàn tất kiểm tra quyền tác giả" : "Authorship review incomplete");
    action = vi ? "Xem tiến độ" : "View progress";
  }

  async function download() {
    if (!verified || !compilation || downloading) return;
    setDownloading(true);
    try {
      const result = await manuscriptsApi.downloadPdf(projectId, id, compilation.id);
      // A participant may have changed their decision since the last status refresh.
      if (result.status !== "VERIFIED_CLEAN") {
        onRefresh();
        toast.error(vi ? "Chưa thể tải PDF sạch. Hãy kiểm tra lại trạng thái xác nhận." : "Clean PDF unavailable. Check the current authorship status.");
        return;
      }
      saveDownload(result.blob, "manuscript-v" + compilation.sourceVersion + ".pdf");
    } catch {
      toast.error(vi ? "Không tải được PDF. Hãy kiểm tra quyền truy cập và thử lại." : "PDF download failed. Check your access and try again.");
    } finally {
      setDownloading(false);
    }
  }

  return <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border bg-muted/50 px-3 py-1.5 text-xs text-foreground">
    <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1" role="status">
      <Icon aria-hidden="true" className={"size-4 shrink-0 " + (Icon === CircleCheck ? "text-success" : Icon === MessageSquareWarning ? "text-warning" : "text-muted-foreground")} />
      <span className="font-medium">{message}</span>
      {Icon !== Lock && <span className="text-muted-foreground">· {vi ? "Chỉ đọc" : "Read-only"}</span>}
    </div>
    <div className="flex items-center gap-3">
      {verified && <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 px-2 text-xs" disabled={downloading}
        onClick={() => integrity?.doubleBlind ? setWarnAnonymous(true) : void download()}>
        {downloading ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Download aria-hidden="true" className="size-3.5" />}
        {vi ? "Tải PDF sạch" : "Download clean PDF"}
      </Button>}
      <Link to={href} className="inline-flex min-h-7 items-center font-medium text-primary underline-offset-4 hover:underline">{action}</Link>
    </div>
    {verified && integrity?.doubleBlind && <PdfDownloadDialog projectId={projectId} id={id} snapshotId={snapshotId}
      anonymous isUnverifiedTeam={false} downloading={downloading} draftDialogOpen={warnAnonymous}
      setDraftDialogOpen={setWarnAnonymous} executeDownload={download} />}
  </div>;
}
