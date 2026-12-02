import { Link } from "react-router-dom";
import { Check, Download, Edit, FileText, Loader2, Trash2, Upload, X } from "lucide-react";
import type { Paper } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import type { PaperPdfPanelState } from "@/pages/papers/paper-pdf-panel";
import type { PaperPdfActions } from "./use-paper-pdf-actions";

export interface PaperPdfSectionProps {
  paper: Paper;
  panel: PaperPdfPanelState;
  isAdmin: boolean;
  actions: PaperPdfActions;
}

export function PaperPdfSection({ paper, panel, isAdmin, actions }: PaperPdfSectionProps) {
  const { t } = useI18n();
  const title = panel.mode === "upload"
    ? t("Submit internal PDF")
    : panel.isExternalPdf
      ? t("Open Access full-text PDF")
      : t("Internal full-text PDF");

  return (
    <Panel aria-labelledby="paper-pdf-title">
      <PanelHeader icon={<FileText />} title={<span id="paper-pdf-title">{title}</span>} />
      <PanelBody className="space-y-4">
        {panel.isExternalPdf ? (
          <>
            <div className="flex flex-col gap-3 rounded-lg bg-sage-soft p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <FileText className="h-8 w-8 shrink-0 text-sage" />
                <div>
                  <p className="text-sm font-medium text-foreground">{t("PDF is available for reading")}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("Hosted by an external Open Access repository")}</p>
                </div>
              </div>
              <span className="text-xs font-medium text-sage">{t("Free external access")}</span>
            </div>
            <Button onClick={actions.read}>
              <FileText /> {t("Read PDF")}
            </Button>
          </>
        ) : paper.pdfPath ? (
          <>
            <div className="flex flex-col justify-between gap-3 rounded-lg bg-surface-2 p-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <FileText className="h-8 w-8 shrink-0 text-destructive" />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {paper.paperStatus === "downloaded"
                      ? t("PDF is available for download")
                      : paper.paperStatus === "pending"
                        ? t("PDF is awaiting admin approval")
                        : t("PDF is awaiting requester acceptance")}
                  </p>
                  {paper.uploadedBy && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t("Uploaded by:")} <strong>{paper.uploadedBy.fullName}</strong>
                      {paper.uploadedBy.university && ` (${paper.uploadedBy.university})`}
                    </p>
                  )}
                </div>
              </div>

              {paper.paperStatus === "downloaded" && (
                <div className="shrink-0 text-xs text-muted-foreground sm:text-right">
                  {panel.isPrivateDownload ? (
                    <span className="font-medium text-sage">{t("Free (Owner/Admin)")}</span>
                  ) : (
                    <span>{t("Download Cost:")} <strong className="text-primary">{t("{{count}} credits", { count: paper.downloadCost ?? 0 })}</strong></span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {paper.paperStatus === "rejected" && panel.isRequester && (
                <Button asChild>
                  <Link to={`/settings/submit-paper?edit=${paper.id}`}>
                    <Edit /> {t("Edit & Resubmit")}
                  </Link>
                </Button>
              )}

              {panel.canDownloadPdf && (
                <Button onClick={actions.read} disabled={actions.downloading}>
                  {actions.downloading ? <Loader2 className="animate-spin" /> : <Download />}
                  {t("Download PDF")}
                </Button>
              )}

              {panel.canAcceptPdf && (
                <>
                  <Button onClick={actions.accept} disabled={actions.accepting} className="bg-success text-white hover:bg-success/90">
                    {actions.accepting ? <Loader2 className="animate-spin" /> : <Check />}
                    {t("Accept PDF")}
                  </Button>
                  <Button variant="outline" onClick={actions.reject} disabled={actions.rejecting} className="border-destructive/30 text-destructive hover:bg-destructive/10">
                    {actions.rejecting ? <Loader2 className="animate-spin" /> : <X />}
                    {t("Reject PDF")}
                  </Button>
                </>
              )}

              {isAdmin && (
                <Button variant="outline" onClick={actions.remove} disabled={actions.deleting} className="border-destructive/30 text-destructive hover:bg-destructive/10">
                  {actions.deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
                  {t("Delete PDF")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-dashed border-border p-8 text-center">
            <p className="mb-4 text-sm text-muted-foreground">
              {panel.mode === "pending-approval"
                ? t("This paper request is waiting for admin approval. PDF upload unlocks after approval.")
                : t("No internal PDF has been uploaded for this paper yet.")}
            </p>

            {panel.canUploadPdf && (
              <div className="mx-auto max-w-md">
                <label
                  htmlFor="pdf-upload"
                  className="group flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-card p-6 transition-colors hover:border-primary"
                >
                  <Upload className="mb-2 h-8 w-8 text-muted-foreground transition-colors group-hover:text-primary" />
                  <span className="text-sm font-medium text-foreground-2">{t("Upload internal PDF")}</span>
                  <span className="mt-1 text-xs text-muted-foreground">{t("PDF only (Max 10MB)")}</span>
                  <input id="pdf-upload" type="file" accept="application/pdf" className="hidden" disabled={actions.uploading} onChange={actions.upload} />
                </label>
              </div>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
