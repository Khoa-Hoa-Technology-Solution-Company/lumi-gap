import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ManuscriptCompilationState } from "@trend/shared-types";
import { ArrowRight, Check, Copy, Download, FileText, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import type { AuthorPdfIdentity } from "./attribution-pdf-check";
import { PdfIdentityWarnings } from "./components/attribution-pdf-check";
import { manuscriptsApi, saveDownload } from "./manuscripts.api";
const PdfPreview = lazy(() => import("@/features/academic-profile/components/private-evidence-pdf-preview"));

export function latexErrors(log: string) {
  const errors = log.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^(?:\.\/)?([A-Za-z0-9][A-Za-z0-9_./ ()-]*\.(?:tex|sty|cls|bib|bst)):(\d+):\s*(.+)$/);
    return match ? [{ path: match[1]!, line: Number(match[2]), message: match[3]! }] : [];
  });
  const actionable = errors.filter(error => !/Fatal error occurred, no output PDF/i.test(error.message));
  return (actionable.length ? actionable : errors).slice(0, 20);
}
export const latexErrorHint = (message: string) =>
  /Missing \\begin\{document\}/.test(message)
    ? "Place document content, including the abstract, after \\begin{document}."
    : /Environment abstract\s+.+ undefined/.test(message)
      ? "Use \\begin{abstract} and \\end{abstract}. Write the abstract text between these commands."
      : /Can be used only in preamble/i.test(message)
        ? "This command or standalone file (such as original-layout.tex) cannot appear after \\begin{document}. If it is loaded via \\include or \\input in main.tex, remove that line from main.tex."
        : undefined;
export function PdfDownloadDialog({ projectId, id, snapshotId, anonymous, isUnverifiedTeam, downloading,
  draftDialogOpen, setDraftDialogOpen, executeDownload }: {
  projectId: string; id: string; snapshotId: string; anonymous: boolean; isUnverifiedTeam: boolean;
  downloading: boolean; draftDialogOpen: boolean; setDraftDialogOpen: (open: boolean) => void; executeDownload: () => Promise<void>;
}) {
  const { t, language } = useI18n();
  return (
  <Dialog open={draftDialogOpen} onOpenChange={setDraftDialogOpen}>
    <DialogContent className="sm:max-w-[540px]" data-no-i18n>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>{isUnverifiedTeam ? t("Download draft PDF") : (language === "vi" ? "Tải PDF phản biện ẩn danh" : "Download anonymous review PDF")}</span>
        </DialogTitle>
        <DialogDescription className="pt-1 text-sm leading-relaxed">
          {anonymous && (language === "vi" ? "Hãy kiểm tra tên, email, đơn vị, lời cảm ơn và thuộc tính PDF trước khi chia sẻ. LumiGap không tự xóa các thông tin này. " : "Check names, email, affiliations, acknowledgments and PDF properties before sharing. LumiGap does not redact this information. ")}
          {isUnverifiedTeam && t("Authorship is pending. The preview and downloaded PDF carry a draft watermark on every page.")}
        </DialogDescription>
      </DialogHeader>
      {isUnverifiedTeam && <p className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        {t("Complete authorship confirmation in the Research Integrity Center to unlock clean submission PDFs and SHA-256 verification.")}
      </p>}
      <DialogFooter className="flex-wrap gap-2 sm:justify-end">
        <Button type="button" size="sm" variant="ghost" onClick={() => setDraftDialogOpen(false)}>
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={downloading}
          onClick={() => {
            setDraftDialogOpen(false);
            void executeDownload();
          }}
        >
          <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {isUnverifiedTeam ? t("Download watermarked draft") : (language === "vi" ? "Tải PDF" : "Download PDF")}
        </Button>
        {isUnverifiedTeam && <Button asChild size="sm">
          <Link
            to={`/projects/${projectId}/manuscripts/${id}/integrity?snapshot=${encodeURIComponent(snapshotId)}&panel=authors`}
            onClick={() => setDraftDialogOpen(false)}
          >
            {t("Verify authorship")}
          </Link>
        </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
  );
}

export function compilerUnavailableMessage(reason: string | undefined, t: (key: string) => string): string {
  if (reason === "COMPILER_UNAVAILABLE") return t("The PDF compiler service is temporarily unavailable. Your saved source is safe — try again shortly or export LaTeX source.");
  if (reason === "WORKER_UNAVAILABLE") return t("The PDF compilation queue worker is temporarily offline. Your saved source is safe — try again shortly or export LaTeX source.");
  return t("PDF compilation is not available on this server.");
}

export function ManuscriptPdf({ projectId, id, userId, state, sourceVersion, pending, available, compilerReason, compiling, onCompile, onRetryCompiler, checkingCompiler, onExportSource, onSource, onRepair, sourceTarget, authorIdentity, onSyncAuthors }: {
  onSyncAuthors?: () => void;
  authorIdentity?: AuthorPdfIdentity;
  projectId: string; id: string; userId: string; state?: ManuscriptCompilationState; sourceVersion?: number;
  pending: boolean; available: boolean; compilerReason?: string; compiling: boolean; onCompile: () => void; onExportSource?: () => void; onSource: (path: string, line: number) => void; onRepair?: (path?: string, line?: number) => void;
  onRetryCompiler?: () => void;
  checkingCompiler?: boolean;
  sourceTarget?: { path: string; line: number; key: number };
}) {
  const { t, language } = useI18n(), latest = state?.latest, success = state?.successful;
  const integrity = state?.exportIntegrity ?? null;
  const anonymous = integrity?.doubleBlind === true;
  const isUnverifiedTeam = Boolean(integrity?.requiresAuthorshipVerification && !integrity.authorshipVerified);
  const isVerifiedTeam = Boolean(integrity?.requiresAuthorshipVerification && integrity.authorshipVerified);
  const verifiedSha256 = integrity?.pdfSha256 ?? success?.checksum ?? null;
  const running = latest?.status === "QUEUED" || latest?.status === "COMPILING" || compiling;
  const failed = latest && ["FAILED", "BLOCKED", "TIMED_OUT"].includes(latest.status);
  const pdf = useQuery({ queryKey: ["manuscript-pdf", userId, projectId, id, success?.id, isUnverifiedTeam], queryFn: () => manuscriptsApi.pdf(projectId, id, success!.id), enabled: Boolean(success), staleTime: Infinity, gcTime: 0, retry: false });
  const stale = success && (pending || (sourceVersion !== undefined && success.sourceVersion !== sourceVersion));
  const [target, setTarget] = useState<{ page: number; x: number; y: number; key: number }>(), [syncError, setSyncError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const request = useRef(0);
  const successId = success?.id;
  useEffect(() => {
    if (!sourceTarget || !successId || stale) return;
    let cancelled = false;
    setSyncError("");
    void manuscriptsApi.syncTex(projectId, id, successId, { direction: "forward", path: sourceTarget.path, line: sourceTarget.line }).then(locations => {
      if (cancelled) return;
      const location = locations.find(point => point.page !== undefined && point.x !== undefined && point.y !== undefined);
      if (location) setTarget({ page: location.page!, x: location.x!, y: location.y!, key: sourceTarget.key });
      else setSyncError(t("No PDF location for this source line."));
    }).catch(() => { if (!cancelled) setSyncError(t("SyncTeX unavailable. Compile again and retry.")); });
    return () => { cancelled = true; };
  }, [sourceTarget, successId, stale, projectId, id, t]);
  const inverse = async (page: number, x: number, y: number) => {
    if (!success || stale) return;
    const token = ++request.current; setSyncError("");
    try {
      const locations = await manuscriptsApi.syncTex(projectId, id, success.id, { direction: "inverse", page, x, y });
      if (token !== request.current) return;
      const location = locations.find(point => point.path && point.line);
      if (location) onSource(location.path!, location.line!); else setSyncError(t("No source location for this PDF position."));
    } catch { if (token === request.current) setSyncError(t("SyncTeX unavailable. Compile again and retry.")); }
  };
  useEffect(() => () => { request.current++; }, [id, success?.id, stale]);
  const executeDownload = async () => {
    if (!success || !pdf.data || downloading) return;
    const filename = isUnverifiedTeam
      ? `manuscript-v${success.sourceVersion}-draft.pdf`
      : `manuscript-v${success.sourceVersion}.pdf`;
    if (typeof manuscriptsApi.downloadPdf !== "function") {
      saveDownload(pdf.data, filename);
      return;
    }
    setDownloading(true);
    try {
      const result = await manuscriptsApi.downloadPdf(projectId, id, success.id);
      const stampedName = result.status === "UNVERIFIED_DRAFT"
        ? `manuscript-v${success.sourceVersion}-draft.pdf`
        : `manuscript-v${success.sourceVersion}.pdf`;
      saveDownload(result.blob, stampedName);
    } catch {
      setSyncError(language === "vi" ? "Không tải được PDF. Hãy kiểm tra quyền truy cập và thử lại." : "PDF download failed. Check your access and try again.");
    } finally {
      setDownloading(false);
    }
  };
  const onDownloadClick = () => {
    if (!success || !pdf.data || downloading) return;
    if (isUnverifiedTeam || anonymous) {
      setDraftDialogOpen(true);
      return;
    }
    void executeDownload();
  };
  const copyHash = () => {
    if (!verifiedSha256 || !navigator.clipboard) return;
    void navigator.clipboard.writeText(verifiedSha256).then(() => {
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    });
  };
  const unavailableDetail = compilerUnavailableMessage(compilerReason, t);
  return <div className="writing-pdf-panel">
    {running ? <div className="writing-compile-progress" role="status"><Loader2 className="h-4 w-4 animate-spin" />{t(latest?.status === "COMPILING" ? "Compiling PDF…" : "Waiting for compiler…")}</div> : null}
    {latest && failed ? <section className="writing-compile-errors" role="alert"><strong>{t(latest.status === "TIMED_OUT" ? "PDF compilation timed out" : "PDF compilation failed")}</strong><p>{t("Fix the source errors and compile again. Your saved source is retained.")}</p>{latexErrors(latest.diagnostics).map((error, index) => <button key={index} onClick={() => onSource(error.path, error.line)}><code>{error.path}:{error.line}</code><span>{error.message}{latexErrorHint(error.message) ? <small className="writing-error-hint">{t(latexErrorHint(error.message)!)}</small> : null}</span></button>)}{onRepair ? <Button size="sm" variant="outline" className="writing-ai-repair-button" aria-label={t("Ask AI to fix errors")} disabled={running} onClick={() => { const error = latexErrors(latest.diagnostics)[0]; onRepair(error?.path, error?.line); }}>{t("Ask AI to fix errors")}</Button> : null}{latest.diagnostics ? <details><summary>{t("Compiler log")}</summary><pre>{latest.diagnostics}</pre></details> : null}</section> : null}
    {success ? <>
      <div className="writing-pdf-meta">
        <span>{t("Compiled source revision {{version}}", { version: success.sourceVersion })} · {success.engine === "lualatex" ? "LuaLaTeX" : success.engine === "xelatex" ? "XeLaTeX" : "pdfLaTeX"}</span>
        <div className="writing-pdf-meta-actions">
          {isVerifiedTeam && verifiedSha256 ? (
            <button
              type="button"
              className="writing-pdf-status-pill is-verified"
              aria-label={t("Authorship verified · View SHA-256")}
              title={t("Authorship verified · View SHA-256")}
              onClick={() => setVerifyDialogOpen(true)}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("Verified")}</span>
            </button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            disabled={!pdf.data || downloading}
            title={isUnverifiedTeam ? t("Unverified team authorship — downloaded PDF includes a draft watermark.") : undefined}
            onClick={onDownloadClick}
          >
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span>{t("Download PDF")}</span>
            {isUnverifiedTeam ? <span className="writing-pdf-draft-tag">{t("Draft")}</span> : null}
          </Button>
        </div>
      </div>

      {isUnverifiedTeam || anonymous ? (
        <PdfDownloadDialog projectId={projectId} id={id} snapshotId={success.snapshotId}
          anonymous={anonymous} isUnverifiedTeam={isUnverifiedTeam} downloading={downloading}
          draftDialogOpen={draftDialogOpen} setDraftDialogOpen={setDraftDialogOpen} executeDownload={executeDownload} />
      ) : null}

      {isVerifiedTeam && verifiedSha256 ? (
        <Dialog open={verifyDialogOpen} onOpenChange={setVerifyDialogOpen}>
          <DialogContent className="sm:max-w-[480px]" data-no-i18n>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>{anonymous ? (language === "vi" ? "Đã xác nhận tác giả nội bộ" : "Internal authorship confirmed") : t("Authorship verified · Clean PDF ready")}</span>
              </DialogTitle>
              <DialogDescription className="pt-1 text-sm leading-relaxed">
                {anonymous
                  ? (language === "vi" ? "Tra cứu PDF sẽ ẩn tên tác giả. Hãy tự kiểm tra nội dung PDF để bảo đảm ẩn danh." : "Public verification hides author names. Inspect the PDF itself for identifying details.")
                  : t("This PDF matches an authenticated LumiGap compilation whose co-author list was confirmed by the research team.")}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <div className="mb-1 text-[11px] font-medium text-muted-foreground">SHA-256</div>
              <code className="block break-all font-mono text-[11px] text-foreground">{verifiedSha256}</code>
            </div>
            <DialogFooter className="flex-wrap gap-2 sm:justify-end">
              <Button type="button" size="sm" variant="outline" onClick={copyHash}>
                {copiedHash ? <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                {copiedHash ? t("Copied SHA-256") : t("Copy SHA-256")}
              </Button>
              <Button asChild size="sm">
                <Link
                  to={`/verify-manuscript?sha256=${encodeURIComponent(verifiedSha256)}`}
                  onClick={() => setVerifyDialogOpen(false)}
                >
                  <span>{t("Open verification page")}</span>
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {failed || stale ? <div className="writing-pdf-stale space-y-2">
        <p role="status">{failed || (!available && onRetryCompiler)
          ? t("Showing the last successful PDF (revision {{version}}). The current source has not compiled.", { version: success.sourceVersion })
          : t("Source changed. Compile again to update this PDF.")}</p>
        {!available && onRetryCompiler ? <>
          <p>{unavailableDetail}</p>
          <Button type="button" variant="outline" size="sm" disabled={checkingCompiler} onClick={onRetryCompiler}>{t("Check compiler availability")}</Button>
        </> : null}
      </div> : null}
      {authorIdentity && pdf.data && !stale && !failed && !running && latest?.id === success.id &&
        <PdfIdentityWarnings key={success.id} compact blob={pdf.data} cacheKey={[userId, projectId, id, "compile", success.id]} identity={authorIdentity} onSync={onSyncAuthors} />}
      {syncError ? <p role="status" className="writing-small">{syncError}</p> : null}
      {pdf.isLoading ? <p role="status">{t("Loading private PDF…")}</p> : pdf.error ? <div role="alert"><p>{t("Could not load the PDF. Check your access and try again.")}</p><Button size="sm" variant="outline" onClick={() => void pdf.refetch()}>{t("Try again")}</Button></div> : pdf.data ? <Suspense fallback={<p role="status">{t("Loading private PDF…")}</p>}><PdfPreview blob={pdf.data} zoomable compact continuous target={target} onPoint={!stale ? (page, x, y) => void inverse(page, x, y) : undefined} /></Suspense> : null}
      {latest?.status === "SUCCESS" && latest.diagnostics ? <details className="writing-compile-log"><summary>{t("Compiler log")}</summary><pre>{latest.diagnostics}</pre></details> : null}
    </> : !running ? <div className="writing-preview"><FileText className="h-10 w-10" /><h2>{available ? t("PDF preview") : t("Cannot compile PDF yet.")}</h2><p>{available ? t("Compile manuscript to preview PDF.") : unavailableDetail}</p>{available ? <Button size="sm" disabled={compiling} onClick={onCompile}>{t("Compile PDF")}</Button> : onExportSource ? <Button size="sm" variant="outline" onClick={onExportSource}><Download className="h-4 w-4 mr-1.5" aria-hidden="true" />{t("Export source")}</Button> : null}{!available && (!compilerReason || compilerReason === "COMPILER_NOT_CONFIGURED") ? <p className="writing-small">{t("Keep writing with your team, or export the source to compile it in your LaTeX tool.")}</p> : null}<p className="writing-small">{t("Saving source does not compile a PDF.")}</p></div> : null}
  </div>;
}
