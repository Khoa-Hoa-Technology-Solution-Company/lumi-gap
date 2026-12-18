import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { MentorRole, MentorshipAttachment } from "@trend/shared-types";
import { Download, Eye, FileText, Loader2, Paperclip, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { useUnsavedWorkspace } from "./workspace-common";

const PdfPreviewLazy = lazy(
  () => import("@/features/academic-profile/components/private-evidence-pdf-preview"),
);

type Form = { dossier?: import("@trend/shared-types").InvitationDossierInput; message: string; mentorRole: MentorRole; attachments: MentorshipAttachment[] };
const fingerprint = (value: Form) => JSON.stringify([value.dossier, value.message, value.mentorRole, value.attachments.map(a => a.id).sort()]);

export function useInvitationContent(projectId: string, direction: string, enabled: boolean, allowedRoles: MentorRole[], recipientId?: string) {
  const cache = useQueryClient(), userId = useAuthStore(s => s.user?.id);
  const queryKey = ["academic-support", userId, "invitation-draft", projectId, direction, recipientId ?? "reusable"];
  const draft = useQuery({ queryKey, queryFn: () => academicSupportApi.draft(projectId, direction, recipientId), enabled, staleTime: 0 });
  // Every async operation retains its own project/user context. A late response
  // must never initialize or overwrite a different project's invitation.
  const session = useMemo(() => ({ projectId, direction, userId, enabled, recipientId,
    value: { message: "", mentorRole: "UNASSIGNED", attachments: [] } as Form,
    initialized: false, version: 0, saved: "", queue: Promise.resolve() as Promise<void>, uploading: false,
  }), [projectId, direction, userId, enabled, recipientId]);
  const current = useRef(session); current.current = session;
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "saved" | "error">(enabled ? "loading" : "idle");
  const [error, setError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [, rerender] = useState(0);
  const persistRef = useRef<() => Promise<void>>(async () => {});
  const ownsSession = () => current.current === session && useAuthStore.getState().user?.id === userId;
  useEffect(() => {
    setStatus(enabled ? "loading" : "idle"); setError(""); setUploadError(""); setUploading(false);
  }, [session, enabled]);
  useEffect(() => {
    if (!enabled || !draft.data || draft.isFetching || session.initialized) return;
    const initial: Form = { dossier: draft.data.dossier, message: draft.data.message, attachments: draft.data.attachments, mentorRole: allowedRoles.includes(draft.data.mentorRole) ? draft.data.mentorRole : allowedRoles[0] ?? "UNASSIGNED" };
    session.initialized = true; session.value = initial; session.version = draft.data.version; session.saved = fingerprint(draft.data);
    rerender(n => n + 1); setStatus(draft.data.version > 0 ? "saved" : "idle"); setError("");
  }, [enabled, draft.data, draft.isFetching, allowedRoles, session]);
  const change = (update: Partial<Form>) => {
    if (current.current !== session) return;
    session.value = { ...session.value, ...update }; rerender(n => n + 1); setError("");
    if (update.attachments) setUploadError("");
  };
  const persist = (force = false) => {
    if (!enabled || !session.initialized || !ownsSession()) return Promise.resolve();
    const snapshot = session.value, key = fingerprint(snapshot);
    const job = session.queue.catch(() => {}).then(async () => {
      if ((session.saved === key && (!force || session.version > 0)) || !ownsSession()) return;
      setStatus("saving"); setError("");
      try {
        const result = await academicSupportApi.saveDraft(projectId, direction, { message: snapshot.message, mentorRole: snapshot.mentorRole, attachmentIds: snapshot.attachments.map(a => a.id), expectedVersion: session.version, ...(snapshot.dossier ? { dossier: snapshot.dossier } : {}), ...(recipientId ? { recipientId } : {}) });
        session.version = result.version; session.saved = key; cache.setQueryData(queryKey, result);
        if (current.current === session) { setStatus("saved"); rerender(n => n + 1); }
      } catch (failure) { if (current.current === session) { setStatus("error"); setError(mentorshipError(failure)); } throw failure; }
    });
    session.queue = job; return job;
  };
  persistRef.current = persist;
  // SPA Back/navigation can unmount the dialog before the debounce fires.
  // Flush only for the original signed-in account; never save after sign-out.
  useEffect(() => () => { void persistRef.current().catch(() => {}); }, []);
  const value = session.value, dirty = enabled && session.initialized && fingerprint(value) !== session.saved;
  useUnsavedWorkspace(dirty || uploading);
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => { void persistRef.current().catch(() => {}); }, 1000);
    return () => window.clearTimeout(timer);
  }, [value, dirty, session]);
  const upload = async (files: FileList | null) => {
    if (!files?.length || session.uploading || !ownsSession()) return;
    const selected = [...files];
    if (session.value.attachments.length + selected.length > 5) { setUploadError("Choose at most five different invitation files"); return; }
    if (selected.some(file => file.size > 5 * 1024 * 1024)) { setUploadError("Use PDF, DOCX, JPEG, PNG or WebP files up to 5 MB"); return; }
    const total = session.value.attachments.reduce((sum, file) => sum + file.byteSize, 0) + selected.reduce((sum, file) => sum + file.size, 0);
    if (total > 20 * 1024 * 1024) { setUploadError("Invitation attachments must total at most 20 MB"); return; }
    session.uploading = true; setUploading(true); setUploadError("");
    try {
      for (const file of selected) {
        if (!ownsSession()) return;
        const attachment = await academicSupportApi.uploadAttachment(projectId, direction, file);
        if (!ownsSession()) return;
        if (!session.value.attachments.some(a => a.id === attachment.id)) {
          if (session.value.attachments.reduce((sum, a) => sum + a.byteSize, attachment.byteSize) > 20 * 1024 * 1024) {
            setUploadError("Invitation attachments must total at most 20 MB"); return;
          }
          change({ attachments: [...session.value.attachments, attachment] });
        }
      }
    } catch (failure) { if (current.current === session) setUploadError(mentorshipError(failure)); }
    finally { session.uploading = false; if (current.current === session) setUploading(false); }
  };
  return { ...value, change, upload, uploading, persist, error: draft.isError ? mentorshipError(draft.error) : error || uploadError, status,
    canReload: draft.isError || status === "error", ready: !enabled || session.initialized, dirty, hasSavedDraft: session.version > 0,
    reload: async () => {
      const result = await draft.refetch();
      if (!result.isSuccess || current.current !== session) return;
      session.value = { dossier: result.data.dossier, message: result.data.message, attachments: result.data.attachments,
        mentorRole: allowedRoles.includes(result.data.mentorRole) ? result.data.mentorRole : allowedRoles[0] ?? "UNASSIGNED" };
      session.initialized = true; session.version = result.data.version; session.saved = fingerprint(result.data);
      setStatus(result.data.version > 0 ? "saved" : "idle"); setError(""); rerender(n => n + 1);
    } };
}

function InvitationFile({ file, onRemove }: { file: MentorshipAttachment; onRemove?: () => void }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const isImage = file.mimeType.startsWith("image/");
  const isPdf = file.mimeType === "application/pdf" || file.fileName.toLowerCase().endsWith(".pdf");
  const canPreview = isPdf || isImage;

  const [preview, setPreview] = useState<string>();
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const cachedBlobRef = useRef<Blob | null>(null);

  useEffect(() => {
    cachedBlobRef.current = null;
    setPdfBlob(null);
    setViewerOpen(false);
    setViewerError(false);
    setError(false);
  }, [file.id]);

  useEffect(() => {
    if (!isImage) return;
    let url: string | undefined, disposed = false;
    void academicSupportApi.attachment(file.id).then(blob => {
      if (!disposed) {
        cachedBlobRef.current = blob;
        url = URL.createObjectURL(blob);
        setPreview(url);
      }
    }).catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; if (url) URL.revokeObjectURL(url); };
  }, [file.id, isImage]);

  const loadBlob = async () => {
    if (cachedBlobRef.current) return cachedBlobRef.current;
    const blob = await academicSupportApi.attachment(file.id);
    cachedBlobRef.current = blob;
    return blob;
  };

  const openPreview = async () => {
    if (!canPreview) return;
    setViewerOpen(true);
    setViewerError(false);
    if (isPdf && pdfBlob) return;
    if (isImage && preview) return;
    setViewerLoading(true);
    try {
      const blob = await loadBlob();
      if (isPdf) {
        setPdfBlob(blob);
      } else if (isImage) {
        setPreview(prev => prev ?? URL.createObjectURL(blob));
      }
    } catch {
      setViewerError(true);
    } finally {
      setViewerLoading(false);
    }
  };

  const download = async () => {
    setBusy(true); setError(false);
    try {
      const blob = await loadBlob(), url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = file.fileName; document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError(true); } finally { setBusy(false); }
  };

  const sizeLabel = file.byteSize < 1024 ? `${file.byteSize} B` : `${Math.ceil(file.byteSize / 1024)} KB`;

  return <li className="mentor-invitation-file">
    {preview ? <img src={preview} alt={file.fileName} /> : <FileText size={22} aria-hidden="true" />}
    <div className="min-w-0 flex-1">
      {canPreview ? (
        <button
          type="button"
          className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-sm"
          title={file.fileName}
          onClick={() => void openPreview()}
        >
          {file.fileName}
        </button>
      ) : (
        <p className="truncate text-sm font-medium" title={file.fileName}>{file.fileName}</p>
      )}
      <p className="text-xs text-muted-foreground">{sizeLabel}{isPdf ? " · PDF" : ""}</p>
      {error && <p role="alert" className="text-xs text-destructive">{t("Could not load this attachment. Try again.")}</p>}
    </div>
    {canPreview && (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 gap-1.5 px-2.5 text-xs shrink-0"
        aria-label={`${isVi ? "Xem trực tiếp" : "Preview attachment"}: ${file.fileName}`}
        onClick={() => void openPreview()}
      >
        <Eye size={14} aria-hidden="true" />
        <span>{isVi ? "Xem" : "Preview"}</span>
      </Button>
    )}
    <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label={`${t("Download attachment")}: ${file.fileName}`} onClick={() => void download()}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}</Button>
    {onRemove && <Button type="button" size="icon" variant="ghost" aria-label={`${t("Remove attachment")}: ${file.fileName}`} onClick={onRemove}><X size={16} /></Button>}

    {canPreview && (
      <Dialog open={viewerOpen} onOpenChange={setViewerOpen}>
        <DialogContent className="max-w-4xl w-[95vw] max-h-[90dvh] flex flex-col z-[60]" overlayClassName="z-[60]">
          <DialogHeader className="pr-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-base" title={file.fileName}>{file.fileName}</DialogTitle>
                <DialogDescription className="text-xs">
                  {sizeLabel}{isPdf ? (isVi ? " · Xem trực tiếp tài liệu PDF đính kèm" : " · In-browser PDF preview") : ""}
                </DialogDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-xs shrink-0"
                disabled={busy}
                onClick={() => void download()}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} aria-hidden="true" />}
                <span>{isVi ? "Tải xuống" : "Download"}</span>
              </Button>
            </div>
          </DialogHeader>

          <div className="min-h-[320px] flex-1 overflow-auto rounded-md border border-border bg-muted/30 p-3">
            {viewerLoading ? (
              <div role="status" className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 size={18} className="animate-spin text-primary" aria-hidden="true" />
                <span>{isVi ? "Đang tải tài liệu…" : "Loading attachment…"}</span>
              </div>
            ) : viewerError ? (
              <div role="alert" className="flex h-64 flex-col items-center justify-center gap-3 text-center text-sm">
                <p className="text-destructive">{isVi ? "Không thể tải bản xem trước của tệp này." : "Could not load the preview for this file."}</p>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void openPreview()}>
                    <RotateCcw size={14} className="mr-1.5" aria-hidden="true" />
                    {isVi ? "Thử lại" : "Retry"}
                  </Button>
                  <Button type="button" size="sm" onClick={() => void download()}>
                    <Download size={14} className="mr-1.5" aria-hidden="true" />
                    {isVi ? "Tải xuống" : "Download"}
                  </Button>
                </div>
              </div>
            ) : isPdf && pdfBlob ? (
              <Suspense
                fallback={
                  <div role="status" className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 size={18} className="animate-spin text-primary" aria-hidden="true" />
                    <span>{isVi ? "Đang khởi tạo trình xem PDF…" : "Initializing PDF viewer…"}</span>
                  </div>
                }
              >
                <PdfPreviewLazy blob={pdfBlob} zoomable continuous />
              </Suspense>
            ) : isImage && preview ? (
              <img src={preview} alt={file.fileName} className="mx-auto max-h-[72dvh] w-auto rounded-md object-contain" />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    )}
  </li>;
}

export function InvitationAttachments({ attachments, onRemove }: { attachments: MentorshipAttachment[]; onRemove?: (id: string) => void }) {
  if (!attachments.length) return null;
  return <ul className="space-y-2">{attachments.map(file => <InvitationFile key={file.id} file={file} onRemove={onRemove ? () => onRemove(file.id) : undefined} />)}</ul>;
}

export function InvitationUpload({ disabled, uploading, onUpload }: { disabled: boolean; uploading: boolean; onUpload: (files: FileList | null) => void }) {
  const { t } = useI18n(), input = useRef<HTMLInputElement>(null);
  return <div className="flex flex-wrap items-center gap-2">
    <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-label={t("Invitation attachments")} accept=".pdf,.docx,.jpg,.jpeg,.png,.webp" disabled={disabled || uploading} onChange={e => { onUpload(e.target.files); e.target.value = ""; }} />
    <Button type="button" size="sm" variant="outline" disabled={disabled || uploading} onClick={() => input.current?.click()}>{uploading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Paperclip size={15} className="mr-2" />}{t(uploading ? "Uploading attachments…" : "Attach images or documents")}</Button>
    <span className="text-xs text-muted-foreground">{t("PDF, DOCX, JPG, PNG, WebP · 5 MB each · 20 MB total · up to 5 files")}</span>
  </div>;
}
