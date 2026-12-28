import { confirmUnsavedChanges } from "@/services/confirmation";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useLatest } from "@/hooks/use-latest";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EditorView } from "@codemirror/view";
import { ArrowLeft, Plus, Upload, Download, History, BookOpen, MessageSquare, ChevronRight, Trash2, Pencil, PanelLeft, PanelRight, MoreHorizontal, X, FileText, FileWarning, Maximize2, Columns3, Search, Sparkles, Github, Users, RefreshCw, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { ManuscriptFile, ManuscriptSyncState, SnapshotFile, ManuscriptEngine, ManuscriptAiResult, ManuscriptResearchSourceEvidence } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getUserInitials } from "@/components/ui/user-avatar";
import { Input } from "@/components/ui/input";
import { PageSkeleton } from "@/components/loading";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { manuscriptsApi, saveDownload } from "./manuscripts.api";
import { ManuscriptProvider } from "./collaboration-provider";
import { SourceEditor, SnapshotSourceEditor, type SourceSelection } from "./source-editor";
import { writingOriginLabel, writingRangeAt, writingRangeLabel } from "./writing-source-decoration";
import { writingMemberColor } from "./writing-source-color";
import { ManuscriptPanes } from "./manuscript-panes";
import { ManuscriptFileTree } from "./manuscript-file-tree";
import { ManuscriptSearch } from "./manuscript-search";
import { ManuscriptVersionHistory, formatSnapshotLabel } from "./manuscript-version-history";
import { ManuscriptVisual } from "./manuscript-visual";
import { ManuscriptRemoteSyncDialog } from "./manuscript-remote-sync";
import { useGithubDialogOpen } from "./github-connection";
import { ManuscriptFeedbackLink } from "./manuscript-feedback-link";
import { MentorManuscriptDialog } from "@/features/submissions/components/mentor-manuscript-dialog";
import { projectSubmissionPath } from "@/features/submissions/project-submission-path";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { ManuscriptCommentThread } from "./manuscript-comment-thread";
import type { AuthorFileChange } from "./author-layout-proposal";
import { ManuscriptAttributionDialog } from "./components/manuscript-attribution-dialog";
import { ManuscriptLockNotice } from "./components/manuscript-lock-notice";
import { AuthorLayoutDialog } from "./components/author-layout-dialog";
import type { AuthorPdfIdentity } from "./attribution-pdf-check";
import { authorLayoutEdits } from "./author-layout-edits";
import { ManuscriptPdf, compilerUnavailableMessage, latexErrors } from "./manuscript-pdf";
import { selectRepairWindow } from "./latex-repair-diff";
import { ManuscriptOutline } from "./manuscript-outline";
import { ManuscriptWriting } from "./manuscript-writing";
import { ManuscriptSourceToolbar } from "./manuscript-source-toolbar";
import { ManuscriptCitationPicker, detectBibliographySetup, extractCitedKeysFromTex, extractKeysFromBib, resolveReferenceCitationPolicy } from "./manuscript-citation-picker";
import { structureAt } from "./latex-structures";
import type { StructureDraft } from "./manuscript-structure-dialog";
import { latexOutline, sourceLanguage } from "./latex-tools";
import { ManuscriptAi } from "./manuscript-ai";
import { ManuscriptResearchSources } from "./manuscript-research-sources";
import { manuscriptIntegrityApi } from "./manuscript-integrity.api";
import { captureAiSelection, resolveAiSelection, type AiSelection } from "./ai-selection";
import { resolveWritingCitations } from "./ai-citations";
import {
  clearPendingAttributionLatex,
  loadPendingAttributionLatex,
  type AttributionDraftCarryOver,
  type PendingAttributionLatexProposal,
} from "./attribution-latex-insert";
import "./manuscripts.css";

const StructureDialog = lazy(() => import("./manuscript-structure-dialog").then(module => ({ default: module.ManuscriptStructureDialog })));

const syncLabels: Record<ManuscriptSyncState, string> = { CONNECTING: "Connecting", SYNCING: "Synchronizing", SAVED: "Saved to server", RECONNECTING: "Reconnecting", OFFLINE: "Offline, local edits pending", SYNC_ERROR: "Synchronization error", READ_ONLY: "Read-only" };
const noProvider = { status: "CONNECTING" as ManuscriptSyncState, canWrite: false, ready: false, pending: 0, sequence: 0, fileVersion: 1, error: null };
const mobilePaneQuery = "(max-width: 780px)";
const getMobilePane = () => window.matchMedia?.(mobilePaneQuery).matches ?? false;
const subscribeMobilePane = (changed: () => void) => {
  const query = window.matchMedia?.(mobilePaneQuery);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
};
type Pane = "files" | "editor" | "preview";
type Aside = "preview" | "references" | "comments" | "versions" | "ai" | "writing";
export function ManuscriptEditorPage() {
  const { projectId, id } = useParams(), [params] = useSearchParams();
  const userId = useAuthStore(s => s.user?.id ?? "");
  return <ManuscriptWorkspace key={`${userId}:${projectId}:${id}:${params.get("snapshot") ?? "live"}`} />;
}

function ManuscriptWorkspace() {
  const { projectId = "", id = "" } = useParams(), navigate = useNavigate(), [searchParams, setSearchParams] = useSearchParams();
  const snapshotId = searchParams.get("snapshot") ?? undefined;
  const { t, language } = useI18n(), client = useQueryClient(), userId = useAuthStore(s => s.user?.id ?? ""), academicRole = useAuthStore(s => s.user?.academicRole);
  const isVi = language === "vi";
  const [preparingReview, setPreparingReview] = useState(false);
  const [authorSnapshot, setAuthorSnapshot] = useState<string>();
  const [review, setReview] = useState<{ id: string; sourceVersion: number; draft: AttributionDraftCarryOver; revision: number }>();
  const key = ["manuscript", userId, projectId, id];
  const detail = useQuery({ queryKey: key, queryFn: () => manuscriptsApi.detail(projectId, id), enabled: !snapshotId, refetchInterval: 15000 });
  const draftKey = ["authorship-draft", userId, projectId, id];
  const canDeclare = Boolean(!snapshotId && detail.data?.canManageAttribution && !detail.data.attributionLockSnapshotId);
  const draftQuery = useQuery({
    queryKey: draftKey, queryFn: () => manuscriptsApi.attributionDraft(projectId, id),
    enabled: canDeclare, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
  });
  const legacy = useMemo(() => {
    if (!canDeclare || draftQuery.data?.revision !== 0) return null;
    const saved = loadPendingAttributionLatex(projectId, id);
    return saved?.preparedBy === userId ? saved : null;
  }, [canDeclare, draftQuery.data?.revision, userId, projectId, id]);
  const pendingAttribution = draftQuery.data?.draft ? { draft: draftQuery.data.draft } : legacy;
  const snapshot = useQuery({ queryKey: [...key, "snapshot", snapshotId], queryFn: () => manuscriptsApi.viewSnapshot(projectId, id, snapshotId!), enabled: Boolean(snapshotId) });
  const context = useQuery({ queryKey: [...key, "context"], queryFn: () => manuscriptsApi.context(projectId, id), enabled: !snapshotId && Boolean(detail.data), staleTime: 30000 });
  const comments = useInfiniteQuery({ queryKey: [...key, "comment-pages", snapshotId], queryFn: ({ pageParam }) => manuscriptsApi.commentPage(projectId, id, snapshotId, pageParam), initialPageParam: undefined as string | undefined, getNextPageParam: page => page.nextCursor ?? undefined, enabled: Boolean(snapshotId && snapshot.data), refetchInterval: snapshotId ? 10000 : false });
  const versions = useQuery({ queryKey: [...key, "versions"], queryFn: () => manuscriptsApi.snapshots(projectId, id), enabled: !snapshotId && Boolean(detail.data) });
  const lockedSnapshotId = !snapshotId ? detail.data?.attributionLockSnapshotId : undefined;
  const compilationSnapshot = snapshotId ?? lockedSnapshotId ?? undefined;
  const compilations = useQuery({ queryKey: [...key, "compilations", compilationSnapshot], queryFn: () => manuscriptsApi.compilations(projectId, id, compilationSnapshot), enabled: Boolean(detail.data || snapshot.data), refetchInterval: query => ["QUEUED", "COMPILING"].includes(query.state.data?.latest?.status ?? "") ? 2000 : 15000 });
  const commentItems = comments.data?.pages.flatMap(page => page.items) ?? [];
  const [engineChoice, setEngine] = useState<ManuscriptEngine>(), [compiling, setCompiling] = useState(false);
  const [texChoice, setTexChoice] = useState<import("@trend/shared-types").ManuscriptTexLive>();
  const texVersions = detail.data?.compiler.versions?.length
    ? detail.data.compiler.versions
    : detail.data?.compiler.configuredVersions?.length
      ? detail.data.compiler.configuredVersions
      : (["2022"] as import("@trend/shared-types").ManuscriptTexLive[]);
  const texLiveVersion = texChoice ?? detail.data?.compilerSettings?.texLiveVersion ?? compilations.data?.latest?.texLiveVersion ?? texVersions[texVersions.length - 1] ?? "2022";
  const engine = engineChoice ?? detail.data?.compilerSettings?.engine ?? compilations.data?.latest?.engine ?? "pdflatex";
  const [sourceTarget, setSourceTarget] = useState<{ fileId: string; line: number } | null>(() => {
    const fileId = searchParams.get("file"), line = Number(searchParams.get("line"));
    return snapshotId && fileId && Number.isSafeInteger(line) && line > 0 ? { fileId, line } : null;
  });
  const [pdfSourceTarget, setPdfSourceTarget] = useState<{ path: string; line: number; key: number }>();
  const [repairRequest, setRepairRequest] = useState(0);
  const [repairAnchor, setRepairAnchor] = useState<{ path?: string; line?: number }>();
  const [fileId, setFileId] = useState(snapshotId ? searchParams.get("file") ?? "" : ""), [pane, setPane] = useState<Pane>("editor"), [aside, setAside] = useState<Aside>("preview");
  const [githubReturned, setGithubReturned] = useGithubDialogOpen();
  const [githubOpen, setGithubOpen] = useState(githubReturned);
  const githubTrigger = useRef<HTMLButtonElement>(null);
  const mobilePane = useSyncExternalStore(subscribeMobilePane, getMobilePane);
  const [filesOpen, setFilesOpen] = useState(true), [asideOpen, setAsideOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mentorSendOpen, setMentorSendOpen] = useState(false);
  const [exportWarnOpen, setExportWarnOpen] = useState(false);
  const [mentorFocusSection, setMentorFocusSection] = useState<{ filePath: string; fromLine: number }>();
  const [identityCheck, setIdentityCheck] = useState<{ jobId: string; identity: AuthorPdfIdentity }>();
  const [authorLayoutOpen, setAuthorLayoutOpen] = useState(false);
  const [citationPickerOpen, setCitationPickerOpen] = useState(false);
  const [selectedAiEvidence, setSelectedAiEvidence] = useState<ManuscriptResearchSourceEvidence[]>([]);
  const toggleSelectedAiEvidence = (item: ManuscriptResearchSourceEvidence) => {
    setSelectedAiEvidence(prev =>
      prev.some(existing => existing.id === item.id)
        ? prev.filter(existing => existing.id !== item.id)
        : prev.length >= 10
          ? prev
          : [...prev, item],
    );
  };
  const [structure, setStructure] = useState<StructureDraft>();
  const [visual, setVisual] = useState(false);
  const [showWritingAttribution, setShowWritingAttribution] = useState(false);
  const [attributionRequest, setAttributionRequest] = useState<{ fileId: string; sequence: number; fileVersion: number }>();
  const visualRef = useLatest(visual);
  const [visualDirty, setVisualDirty] = useState(false);
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const [cursor, setCursor] = useState<SourceSelection>({ line: 1, column: 1, length: 0 });
  const onSelection = (next: SourceSelection) => setCursor(current => current.line === next.line && current.column === next.column && current.length === next.length && current.position === next.position ? current : next);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [fileForm, setFileForm] = useState<"TEXT" | "FOLDER" | "RENAME" | "DELETE" | null>(null), [path, setPath] = useState("");
  const [fileTarget, setFileTarget] = useState<ManuscriptFile>();
  const [note, setNote] = useState("");
  const [commentFilter, setCommentFilter] = useState("ALL");
  const [label, setLabel] = useState("");
  const [noteKey, setNoteKey] = useState(() => crypto.randomUUID()), [snapshotKey, setSnapshotKey] = useState(() => crypto.randomUUID());
  const [fileKey, setFileKey] = useState(() => crypto.randomUUID());
  const providers = useRef(new Map<string, ManuscriptProvider>()), view = useRef<EditorView | null>(null), refreshTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastSelected = useRef<ManuscriptFile | SnapshotFile>();
  const operation = useRef(false);
  const [, setProviderVersion] = useState(0);
  const files: Array<ManuscriptFile | SnapshotFile> = snapshot.data?.manifest?.files ?? detail.data?.files ?? [];
  // Metadata polling must not unmount an unfinished local buffer when a teammate removes its file.
  const removedDraft = visualDirty && lastSelected.current && !files.some(file => file.id === lastSelected.current?.id) ? lastSelected.current : undefined;
  const selected = removedDraft ?? files.find(file => file.id === fileId) ?? files.find(file => file.id === (snapshot.data?.manifest?.mainFileId ?? detail.data?.mainFileId)) ?? files.find(file => file.kind === "TEXT");
  lastSelected.current = selected;
  const selectedAvailable = files.some(file => file.id === selected?.id);
  const provider = selected ? providers.current.get(selected.id) : undefined;
  const sync = useSyncExternalStore(provider?.subscribe ?? (() => () => { }), provider?.getSnapshot ?? (() => noProvider));
  const attributionFileId = !snapshotId && !visual && selectedAvailable && selected?.kind === "TEXT" ? selected.id : undefined;
  const canLoadAttribution = Boolean(attributionFileId && provider && sync.ready && !sync.pending);
  useEffect(() => {
    if (!showWritingAttribution || !canLoadAttribution || !attributionFileId) return;
    setAttributionRequest(current => current?.fileId === attributionFileId ? current : { fileId: attributionFileId, sequence: sync.sequence, fileVersion: sync.fileVersion });
  }, [showWritingAttribution, canLoadAttribution, attributionFileId, sync.sequence, sync.fileVersion]);
  const attributionMatches = Boolean(attributionRequest && attributionRequest.fileId === attributionFileId && attributionRequest.sequence === sync.sequence && attributionRequest.fileVersion === sync.fileVersion);
  const attributionQuery = useQuery({
    queryKey: [...key, "file-writing-attribution", attributionRequest?.fileId, attributionRequest?.sequence, attributionRequest?.fileVersion],
    queryFn: () => manuscriptsApi.fileWritingAttribution(projectId, id, attributionRequest!.fileId, attributionRequest!.sequence),
    enabled: showWritingAttribution && canLoadAttribution && attributionMatches,
    staleTime: Infinity,
    retry: false,
  });
  const writingAttribution = showWritingAttribution && canLoadAttribution && attributionMatches && attributionQuery.data?.fileVersion === sync.fileVersion ? attributionQuery.data : undefined;
  const attributionLegend = [...new Map((writingAttribution?.ranges ?? []).map(({ origin }) => [origin.kind === "MEMBER" ? origin.userId : origin.kind, origin])).values()];
  const cursorAttribution = writingAttribution && cursor.position !== undefined ? writingRangeAt(writingAttribution.ranges, cursor.position) : undefined;
  const pendingAny = [...providers.current.values()].some(p => p.getSnapshot().pending > 0);
  const rawDisplayedSync: ManuscriptSyncState = pendingAny && sync.status === "SAVED" ? "SYNCING" : sync.status;
  const [displayedSync, setDisplayedSync] = useState<ManuscriptSyncState>(rawDisplayedSync);
  useEffect(() => {
    if (rawDisplayedSync === displayedSync) return;
    // Prevent per-keystroke SAVED -> SYNCING -> SAVED flicker and toolbar shift
    // when normal WebSocket receipts arrive within a few hundred milliseconds.
    // Urgent states (OFFLINE / RECONNECTING / SYNC_ERROR / READ_ONLY / CONNECTING)
    // and returning to SAVED still update immediately.
    if (displayedSync === "SAVED" && rawDisplayedSync === "SYNCING") {
      const timer = setTimeout(() => setDisplayedSync("SYNCING"), 600);
      return () => clearTimeout(timer);
    }
    setDisplayedSync(rawDisplayedSync);
  }, [rawDisplayedSync, displayedSync]);
  useUnsavedWorkspace(pendingAny || visualDirty || Boolean(note.trim()));
  const canWrite = Boolean(!snapshotId && detail.data?.canWrite);
  const canSendMentorFeedback = Boolean(!snapshotId && detail.data?.canSendMentorFeedback);
  const canComment = Boolean(snapshotId && snapshot.data?.canComment);
  const title = snapshot.data?.manifest?.title ?? detail.data?.title;
  const refresh = () => { clearTimeout(refreshTimer.current); refreshTimer.current = setTimeout(() => { void client.invalidateQueries({ queryKey: key, exact: true }); }, 250); };
  const refreshRef = useLatest(refresh);
  const selectedId = selected?.id, selectedKind = selected?.kind, hasDetail = Boolean(detail.data);
  useEffect(() => {
    if (!selectedId || !selectedAvailable || selectedKind !== "TEXT" || snapshotId || !hasDetail || !userId) return;
    if (!providers.current.has(selectedId)) {
      for (const [other, existing] of providers.current) if (other !== selectedId && !existing.getSnapshot().pending && providers.current.size >= 12) { existing.destroy(); providers.current.delete(other); }
      const next = new ManuscriptProvider(projectId, id, selectedId, userId, () => refreshRef.current());
      next.subscribe(() => setProviderVersion(value => value + 1));
      providers.current.set(selectedId, next); setProviderVersion(value => value + 1);
    }
    // Canonical identity, not the mutable filename, binds the room.
  }, [selectedId, selectedKind, selectedAvailable, snapshotId, userId, projectId, id, hasDetail, refreshRef]);
  useEffect(() => {
    const collection = providers.current;
    return () => { clearTimeout(refreshTimer.current); for (const p of collection.values()) p.destroy(); collection.clear(); };
  }, [id, projectId, userId]);
  useEffect(() => {
    if (!detail.data) return;
    const live = new Set(detail.data.files.map(f => f.id));
    for (const [file, p] of providers.current) if (!live.has(file) && !p.getSnapshot().pending && file !== removedDraft?.id) { p.destroy(); providers.current.delete(file); }
  }, [detail.data, removedDraft?.id]);
  const run = async (work: () => Promise<void>) => {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === "FILE_TOO_LARGE") {
        setError(t("Choose a file smaller than 5 MB."));
        return false;
      }
      const data = (err as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response?.data;
      const apiMsg = data?.error?.message ?? data?.message;
      const resolved = typeof apiMsg === "string" && apiMsg.trim().length > 0
        ? t(apiMsg.trim())
        : t("The operation failed. Your changes are retained; refresh and try again.");
      setError(resolved);
      return false;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  const flush = async () => { await Promise.all([...providers.current.values()].map(p => p.waitForSaved())); };
  const canExportSource = snapshotId
    ? (snapshot.data?.canExportSource ?? detail.data?.canExportSource ?? true)
    : (detail.data?.canExportSource ?? true);
  const exportRestrictedHint = language === "vi"
    ? "Chỉ chủ dự án được xuất mã nguồn (theo cài đặt bảo mật dự án)."
    : "Only the project owner can export source files (per project security settings).";
  const exportOwnerOnlyTag = language === "vi" ? "Chỉ chủ dự án" : "Owner only";
  const exportSource = () => {
    if (!canExportSource) return;
    return run(async () => { if (!snapshotId) await flush(); saveDownload(await manuscriptsApi.export(projectId, id, snapshotId), "manuscript-source.zip"); });
  };
  const unverifiedTeamExport = Boolean(
    compilations.data?.exportIntegrity?.requiresAuthorshipVerification
    && !compilations.data.exportIntegrity.authorshipVerified,
  );
  const requestExportSource = () => {
    if (!canExportSource) return;
    if (unverifiedTeamExport || compilations.data?.exportIntegrity?.doubleBlind) {
      setExportWarnOpen(true);
      return;
    }
    void exportSource();
  };
  const localRecovery = () => { if (provider) saveDownload(new Blob([provider.text.toString()], { type: "text/plain;charset=utf-8" }), selected?.path.split("/").pop() ?? "unsaved-source.tex"); };
  const openSide = (side: Aside) => { setAside(side); setAsideOpen(true); setPane("preview"); };
  useEffect(() => {
    if (!githubReturned || snapshotId) return;
    setGithubOpen(true); setGithubReturned(false);
  }, [githubReturned, snapshotId, setGithubReturned]);
  const liveMainFileId = detail.data?.mainFileId;
  const showAuthorTool = Boolean(canWrite && liveMainFileId && !detail.data?.attributionLockSnapshotId);
  const captureAuthorVersion = async () => {
    await flush();
    return manuscriptsApi.snapshot(projectId, id, {
      label: isVi ? "Kiểm tra tác giả và đóng góp" : "Review authors and contributions",
      clientKey: crypto.randomUUID(), reuseUnchanged: true,
      minimumSequences: Object.fromEntries([...providers.current.entries()].map(([file, p]) => [file, p.getSnapshot().sequence])),
    });
  };
  const [syncFromDeclaration, setSyncFromDeclaration] = useState(false);
  const openAuthorLayout = () => openAuthorForm(false);
  const openAuthorForm = (sync: boolean) => {
    if (!showAuthorTool || !liveMainFileId || visualDirty || busy || preparingReview) return;
    setSyncFromDeclaration(sync);
    setFileId(liveMainFileId);
    setVisual(false);
    setPane("editor");
    if (!canDeclare) { setAuthorLayoutOpen(true); return; }
    void run(async () => {
      const result = await draftQuery.refetch({ throwOnError: true });
      if (!result.data) throw new Error("Could not load the authorship draft.");
      const latest = versions.data?.[0];
      if (!latest || latest.sourceVersion !== detail.data?.version || [...providers.current.values()].some(p => p.getSnapshot().pending)) {
        const saved = await captureAuthorVersion();
        setAuthorSnapshot(saved.id);
        void versions.refetch();
      } else setAuthorSnapshot(latest.id);
      setAuthorLayoutOpen(true);
    });
  };
  useEffect(() => {
    if (!showAuthorTool || busy || !searchParams.has("authors") || !sync.ready || visualDirty) return;
    const next = new URLSearchParams(searchParams);
    next.delete("authors");
    setSearchParams(next, { replace: true });
    openAuthorLayout();
  }, [showAuthorTool, busy, searchParams, sync.ready, visualDirty]);
  const persistDraft = async (draft: AttributionDraftCarryOver | null) => {
    if (!draftQuery.data || !canDeclare) throw new Error("DRAFT_SAVE_FAILED");
    try {
      const saved = await manuscriptsApi.saveAttributionDraft(projectId, id, draftQuery.data.revision, draft);
      client.setQueryData(draftKey, saved);
      clearPendingAttributionLatex(projectId, id);
      return saved;
    } catch (error) {
      throw new Error((error as { response?: { status?: number } }).response?.status === 409 ? "DRAFT_CONFLICT" : "DRAFT_SAVE_FAILED");
    }
  };
  const applyAuthorLayout = async (
    before: string, after: string, expectedSequence: number, proposal?: PendingAttributionLatexProposal,
    batch?: { version: number; changes: AuthorFileChange[] },
  ) => {
    const editor = view.current;
    const state = provider?.getSnapshot();
    if (!showAuthorTool || !detail.data?.canManageAttribution || !editor || !provider || !state?.canWrite ||
        !state.ready || state.pending || visual || visualDirty || busy || selected?.id !== liveMainFileId ||
        provider.fileId !== liveMainFileId || state.sequence !== expectedSequence ||
        provider.text.toString() !== before || editor.state.doc.toString() !== before) return false;
    if (proposal) {
      await persistDraft(proposal.draft);
      // The collaborative source may have moved during the draft request.
      const latest = provider.getSnapshot();
      if (!latest.canWrite || latest.pending || latest.sequence !== expectedSequence ||
          view.current !== editor || editor.state.doc.toString() !== before || provider.text.toString() !== before) return false;
    }
    if (batch) {
      if ([...providers.current.values()].some(p => p.getSnapshot().pending)) return false;
      const patches = batch.changes.map(change => ({
        path: change.path, edits: authorLayoutEdits(change.before, change.content),
      }));
      await manuscriptsApi.applyAuthorLayout(projectId, id, batch.version, patches);
      void detail.refetch();
    } else if (before !== after) {
      const changes = authorLayoutEdits(before, after);
      if (!changes.length) return false;
      const transaction = editor.state.update({ changes, scrollIntoView: true, selection: { anchor: changes[0]!.from } });
      if (transaction.newDoc.toString() !== after) return false;
      provider.undoManager.stopCapturing();
      editor.dispatch(transaction);
      provider.undoManager.stopCapturing();
    } else if (!proposal && !detail.data.compiler.available) return false;
    setAuthorLayoutOpen(false);
    if (batch || before !== after) {
      toast.success(isVi ? "Đã cập nhật LaTeX" : "LaTeX updated", { id: "author-layout-" + id });
    }
    return true;
  };
  const prepareAuthorReview = async () => {
    if (!pendingAttribution || preparingReview || !canDeclare || !draftQuery.data) return;
    setPreparingReview(true);
    setError("");
    try {
      const saved = legacy ? await persistDraft(legacy.draft) : draftQuery.data;
      if (!saved.draft) return;
      const sealed = await captureAuthorVersion();
      void versions.refetch();
      const last = compilations.data?.successful ?? compilations.data?.latest;
      const alreadyCompiled = last?.status === "SUCCESS" && last.snapshotId === sealed.id && last.engine === engine && last.texLiveVersion === texLiveVersion;
      if (!alreadyCompiled) {
        const compiler = detail.data?.compiler.available ? detail.data.compiler : (await detail.refetch()).data?.compiler;
        if (!compiler?.available) {
          openSide("preview");
          setError(compilerUnavailableMessage(compiler?.reason, t));
          return;
        }
        let job = await manuscriptsApi.compile(projectId, id, sealed.id, engine, texLiveVersion);
        const deadline = Date.now() + 30_000;
        while ((job.status === "QUEUED" || job.status === "COMPILING") && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 900));
          const compState = await manuscriptsApi.compilations(projectId, id, sealed.id, job.id);
          if (compState.latest) job = compState.latest;
          else break;
        }
        await compilations.refetch();
        await versions.refetch();
        if (job.status !== "SUCCESS") {
          openSide("preview");
          setError(
            job.status === "FAILED" || job.status === "TIMED_OUT"
              ? (isVi
                  ? "Bản LaTeX bị lỗi biên dịch nên không thể gửi sang xác nhận tác giả. Hãy xem lỗi ở khung bên phải, sửa mã LaTeX rồi thử lại."
                  : "LaTeX compilation failed, so this version cannot be sent for authorship confirmation. Fix the errors shown in the preview panel and try again.")
              : (isVi
                  ? "PDF vẫn đang biên dịch. Hãy đợi biên dịch hoàn tất thành công ở khung bên phải rồi kiểm tra lại."
                  : "PDF is still compiling. Wait for compilation to succeed in the preview panel, then continue."),
          );
          return;
        }
      }
      setReview({ ...sealed, draft: saved.draft, revision: saved.revision });
    } catch {
      setError(isVi ? "Chưa thể chuẩn bị PDF. Bản khai vẫn được giữ, hãy tải lại và thử lại." : "Could not prepare the PDF. Your draft is kept. Reload and try again.");
    } finally {
      setPreparingReview(false);
    }
  };
  const addCitation = async (
    paperId: string,
    command = "\\cite",
    options?: Omit<import("@trend/shared-types").InsertManuscriptCitationInput, "paperId">,
  ): Promise<boolean | string> => {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      const active = view.current, source = provider;
      if (visualRef.current || !active || !source || !canWrite || !selected?.path.endsWith(".tex")) throw new Error("CITATION_NOT_READY");
      const safeCommand = ["\\cite", "\\citep", "\\citet", "\\autocite", "\\parencite", "\\textcite"].includes(command) ? command : "\\cite";
      const selection = active.state.selection.main;
      const target = captureAiSelection(selected.id, source.text, selection.from, selection.to);
      const ensureTarget = () => {
        const state = source.getSnapshot(), range = resolveAiSelection(target, source.fileId, source.text, true);
        if (visualRef.current || !range || !state.canWrite || !state.ready || !active || state.pending || active !== view.current || active.state.readOnly || active.state.doc.toString() !== source.text.toString()) throw new Error("CITATION_SOURCE_CHANGED");
        return range;
      };
      await flush();
      ensureTarget();
      const { key: citation } = await manuscriptsApi.insertCitation(projectId, id, paperId, options);
      void context.refetch();
      void client.invalidateQueries({ queryKey: ["manuscript-research-sources", projectId, id] });
      void client.invalidateQueries({ queryKey: ["project-research"] });
      const range = ensureTarget();
      source.undoManager.stopCapturing();
      active.dispatch({ changes: { from: range.from, to: range.to, insert: `${safeCommand}{${citation}}` } });
      source.undoManager.stopCapturing(); active.focus(); setPane("editor");
      return true;
    } catch (err) {
      const data = (err as { response?: { data?: { error?: { message?: string }; message?: string } } })?.response?.data;
      const apiMsg = data?.error?.message ?? data?.message;
      const message = typeof apiMsg === "string" && apiMsg.trim().length > 0
        ? apiMsg.trim()
        : t("The operation failed. Your changes are retained; refresh and try again.");
      setError(message);
      return message;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  const prepareReviewSnapshot = async (label: string) => {
    if (visualRef.current || visualDirty) throw new Error(t("Finish any visual edits and switch to Source before preparing a review version."));
    await flush();
    const minimumSequences = Object.fromEntries([...providers.current].map(([file, source]) => [file, source.getSnapshot().sequence]));
    return manuscriptsApi.snapshot(projectId, id, { label, clientKey: crypto.randomUUID(), minimumSequences, reuseUnchanged: true });
  };
  const createSnapshot = () => run(async () => { await flush(); const minimumSequences = Object.fromEntries([...providers.current.entries()].map(([file, p]) => [file, p.getSnapshot().sequence])); await manuscriptsApi.snapshot(projectId, id, { label: label.trim(), clientKey: snapshotKey, minimumSequences }); setLabel(""); setSnapshotKey(crypto.randomUUID()); await versions.refetch(); });
  const compile = (identity?: AuthorPdfIdentity) => run(async () => {
    setCompiling(true); openSide("preview");
    try {
      await flush();
      const minimumSequences = Object.fromEntries([...providers.current.entries()].map(([file, p]) => [file, p.getSnapshot().sequence]));
      const sealed = await manuscriptsApi.snapshot(projectId, id, { label: `PDF · ${new Date().toISOString()}`, clientKey: crypto.randomUUID(), minimumSequences, reuseUnchanged: true });
      const job = await manuscriptsApi.compile(projectId, id, sealed.id, engine, texLiveVersion);
      if (identity) setIdentityCheck({ jobId: job.id, identity });
      await Promise.all([compilations.refetch(), versions.refetch(), detail.refetch()]);
    } finally { setCompiling(false); }
  });
  useEffect(() => {
    if (!sourceTarget || selected?.id !== sourceTarget.fileId || (!snapshotId && !sync.ready) || !view.current) return;
    const editor = view.current, position = editor.state.doc.line(Math.max(1, Math.min(sourceTarget.line, editor.state.doc.lines))).from;
    editor.dispatch({ selection: { anchor: position }, scrollIntoView: true }); editor.focus(); setSourceTarget(null);
  }, [sourceTarget, selected?.id, sync.ready, snapshotId]);
  const comment = () => run(async () => {
    if (!snapshotId || !canComment || !note.trim()) return;
    await manuscriptsApi.comment(projectId, id, { body: note.trim(), clientKey: noteKey, fileId: selected?.id, snapshotId });
    setNote("");
    setNoteKey(crypto.randomUUID());
    await comments.refetch();
  });
  const fileOperation = () => run(async () => {
    if ((fileForm === "DELETE" || fileForm === "RENAME") && fileTarget && (fileTarget.id === selected?.id || (fileTarget.kind === "FOLDER" && selected?.path.startsWith(`${fileTarget.path}/`)))) {
      if (visualDirty && !await confirmUnsavedChanges()) return;
      setVisualDirty(false); setVisual(false);
    }
    let normalizedPath = path.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (fileForm === "TEXT") {
      const lastSegment = normalizedPath.split("/").pop() ?? "";
      if (lastSegment && !lastSegment.includes(".")) normalizedPath = `${normalizedPath}.tex`;
    }
    let createdFile: ManuscriptFile | undefined;
    const deletedTarget = fileForm === "DELETE" ? fileTarget : undefined;
    if (fileForm === "TEXT" || fileForm === "FOLDER") createdFile = await manuscriptsApi.createFile(projectId, id, normalizedPath, fileForm, fileKey);
    else if (fileTarget) await manuscriptsApi.changeFile(projectId, id, fileTarget.id, { expectedVersion: fileTarget.version, ...(fileForm === "DELETE" ? { delete: true } : { path: normalizedPath }) });
    setFileForm(null); setFileTarget(undefined); setPath(""); setFileKey(crypto.randomUUID()); await detail.refetch();
    if (deletedTarget) {
      setOpenFiles(current => current.filter(fid => fid !== deletedTarget.id));
    }
    if (createdFile && createdFile.kind === "TEXT") {
      setFileId(createdFile.id);
      setOpenFiles(current => current.includes(createdFile.id) ? current : [...current, createdFile.id]);
      setPane("editor");
    }
  });
  const uploaded = (uploads: FileList | null) => {
    if (!uploads?.length) return; const batch = [...uploads]; void run(async () => {
      try {
        for (const upload of batch) {
          if (upload.size > 5_000_000) throw new Error("FILE_TOO_LARGE");
          if (/\.(tex|bib|txt|sty|cls|bst|csv|tsv|dat|tikz|pgf|ist|bbx|cbx|lbx|def|cfg|fd)$/i.test(upload.name)) await manuscriptsApi.uploadSource(projectId, id, upload, upload.name, crypto.randomUUID());
          else await manuscriptsApi.upload(projectId, id, upload, `figures/${upload.name}`);
        }
      } finally { await detail.refetch(); }
    });
  };
  if ((snapshotId ? snapshot.isLoading : detail.isLoading)) return <PageSkeleton variant="manuscript-editor" label={t("loading.manuscriptEditor")} />;
  if (!title) {
    const loadError = Boolean(snapshotId ? snapshot.error : detail.error);
    const retrying = snapshotId ? snapshot.isFetching : detail.isFetching;
    return (
      <main
        className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-12"
        data-no-i18n
      >
        <section
          role="alert"
          className="w-full max-w-[440px] rounded-xl border border-border bg-card p-6 text-center shadow-sm sm:p-7"
        >
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-border/80 bg-muted/50 text-muted-foreground">
            <FileWarning className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
            {t("Manuscript unavailable")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t("This manuscript or version is unavailable, or your access has ended.")}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Button asChild size="sm" className="h-9 gap-1.5 px-4">
              <Link to={academicRole === "LECTURER" ? mentorWorkspaceDestination(`/projects/${projectId}?tab=overview`) : `/projects/${projectId}?tab=manuscripts`}>
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("Back to project")}</span>
              </Link>
            </Button>
            {loadError ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5 px-4"
                disabled={retrying}
                onClick={() => void (snapshotId ? snapshot.refetch() : detail.refetch())}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${retrying ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {t("Try again")}
              </Button>
            ) : null}
          </div>
        </section>
      </main>
    );
  }
  const online = provider
    ? (() => {
      const unique = new Map<string, { clientId: number; user: { id: string; name: string; color: string } }>();
      for (const [clientId, state] of provider.awareness.getStates()) {
        const u = state.user as { id: string; name: string; color: string } | undefined;
        if (u?.id && !unique.has(u.id)) {
          unique.set(u.id, { clientId, user: u });
        }
      }
      return [...unique.values()].sort((a, b) => a.user.id.localeCompare(b.user.id));
    })()
    : [];
  const compileRunning = compiling || ["QUEUED", "COMPILING"].includes(compilations.data?.latest?.status ?? "");
  const selectFile = async (target: string) => {
    if (target !== selected?.id && visualDirty) {
      if (!await confirmUnsavedChanges()) return false;
      setVisualDirty(false);
    }
    if (!files.find(file => file.id === target)?.path.endsWith(".tex")) setVisual(false);
    setFileId(target);
    if (files.find(file => file.id === target)?.kind !== "FOLDER") {
      setOpenFiles(current => current.includes(target) ? current : [...current, target]);
      setPane("editor");
    }
    return true;
  };
  const navigateSource = async (target: string, line: number) => {
    if (!await selectFile(target)) return false;
    setVisual(false); setSourceTarget({ fileId: target, line }); setPane("editor");
    return true;
  };
  const closeFile = async (target: string) => {
    if (selected?.id === target && visualDirty && !await confirmUnsavedChanges()) return;
    setOpenFiles(current => current.filter(file => file !== target));
    if (selected?.id === target) { setVisualDirty(false); setFileId(mainFileId ?? tabs.find(tab => tab.id !== target)?.id ?? ""); }
  };
  const mainFileId = snapshot.data?.manifest?.mainFileId ?? detail.data?.mainFileId;
  const captureWritingTarget = (wholeFileIfEmpty = false, anchorLine?: number) => {
    const editor = view.current, live = provider?.getSnapshot();
    if (visual || visualDirty || !editor || !provider || !selected || !selectedAvailable || !canWrite || !live?.canWrite || !live.ready || live.pending) throw new Error("Wait for synchronization");
    const selection = editor.state.selection.main;
    const docText = editor.state.doc.toString();
    let range: { from: number; to: number };
    let startLine: number;
    let endLine: number;
    let windowed = false;
    if (wholeFileIfEmpty && selection.empty) {
      const win = selectRepairWindow(docText, anchorLine ?? editor.state.doc.lineAt(selection.from).number, undefined, selection.from);
      range = { from: win.from, to: win.to };
      startLine = win.startLine;
      endLine = win.endLine;
      windowed = win.windowed;
    } else {
      range = selection;
      startLine = editor.state.doc.lineAt(range.from).number;
      endLine = editor.state.doc.lineAt(range.to).number;
    }
    const target = captureAiSelection(selected.id, provider.text, range.from, range.to);
    return { target, input: { fileId: selected.id, from: range.from, to: range.to, original: target.original, sourceSequence: live.sequence }, startLine, endLine, windowed };
  };
  const applyWritingSuggestion = async (target: AiSelection, text: string, mode: "insert" | "replace", paperId?: string, sources: ManuscriptAiResult["citations"] = [], preserveReferences = false) => {
    const editor = view.current, active = provider;
    const live = await manuscriptsApi.detail(projectId, id);
    if (!live.canWrite || !canWrite || !active || !editor || active !== providers.current.get(target.fileId) || !live.files.some(f => f.id === target.fileId)) throw new Error("Access or file changed");
    const ensureTarget = () => {
      const state = active.getSnapshot(), range = resolveAiSelection(target, active.fileId, active.text, true);
      if ((visualRef.current && !preserveReferences) || !range || !state.ready || state.pending || !state.canWrite || view.current !== editor || editor.state.readOnly || editor.state.doc.toString() !== active.text.toString()) throw new Error("Source changed");
      return range;
    };
    ensureTarget();
    let insertion = text;
    if (paperId) {
      const citation = await manuscriptsApi.insertCitation(projectId, id, paperId, true);
      insertion = `\\cite{${citation.key}}`;
      void context.refetch();
    } else if (!preserveReferences) {
      const references = /\\[A-Za-z]*cite/i.test(text) ? (await manuscriptsApi.context(projectId, id)).references : [];
      insertion = await resolveWritingCitations(text, sources, references, async referenceId => {
        ensureTarget();
        return manuscriptsApi.insertCitation(projectId, id, referenceId, sources.some(source => source.id === referenceId));
      });
      if (references.length) void context.refetch();
    }
    // Recheck after network requests: both collaboration and navigation can change while awaiting.
    const range = ensureTarget();
    active.undoManager.stopCapturing();
    editor.dispatch({ changes: { from: mode === "insert" ? range.to : range.from, to: range.to, insert: insertion } });
    if (paperId) target.after = insertion + target.after;
    active.undoManager.stopCapturing(); editor.focus();
  };
  const prepareIntegration = async () => {
    await flush();
    const minimumSequences = Object.fromEntries([...providers.current].map(([file, p]) => [file, p.getSnapshot().sequence]));
    const sealed = await manuscriptsApi.snapshot(projectId, id, { label: "External synchronization backup", clientKey: crypto.randomUUID(), minimumSequences, reuseUnchanged: true });
    void versions.refetch();
    const [bundle, version] = await Promise.all([manuscriptsApi.sourceBundle(projectId, id, sealed.id), manuscriptsApi.viewSnapshot(projectId, id, sealed.id)]);
    const mainFile = version.manifest?.files.find(file => file.id === version.manifest?.mainFileId)?.path;
    if (!mainFile) throw new Error("Missing main file");
    return { files: bundle.files.filter(file => file.path !== "lumigap-version.json"), sourceVersion: sealed.sourceVersion, mainFile, snapshotId: sealed.id };
  };
  const saveCompilerSettings = (nextEngine: ManuscriptEngine, release: import("@trend/shared-types").ManuscriptTexLive) => run(async () => {
    const expectedRevision = detail.data?.compilerSettings?.revision;
    if (!expectedRevision) throw new Error("Reload compiler settings");
    await manuscriptsApi.compilerSettings(projectId, id, { engine: nextEngine, texLiveVersion: release, expectedRevision });
    await detail.refetch(); setEngine(undefined); setTexChoice(undefined);
  });
  const openStructure = async (kind: "table" | "equation") => {
    try {
      if (!view.current || !provider || !selected) throw new Error();
      if (provider.getSnapshot().pending > 0) {
        await provider.waitForSaved();
      }
      if (!view.current) throw new Error();
      const selection = view.current.state.selection.main;
      const range = structureAt(view.current.state.doc.toString(), selection.from, selection.to, kind);
      view.current.dispatch({ selection: { anchor: range.from, head: range.to } });
      const { target } = captureWritingTarget();
      setStructure({ kind, target });
    } catch { setError(t("Wait for synchronization")); }
  };
  const requestRepair = async (path?: string, line = 1) => {
    let target = files.find(file => file.kind === "TEXT" && file.path === path) ?? files.find(file => file.id === mainFileId);
    let targetLine = line;
    const mainFile = files.find(file => file.id === mainFileId);
    const matchingErr = failedCompileErrors.find(item => item.path === path && item.line === line);
    if (
      target &&
      mainFile &&
      target.id !== mainFile.id &&
      matchingErr &&
      /Can be used only in preamble/i.test(matchingErr.message)
    ) {
      const mainText = providers.current.get(mainFile.id)?.text.toString() ?? "";
      const withoutExt = target.path.replace(/\.tex$/i, "");
      const escaped = [target.path, withoutExt]
        .filter(Boolean)
        .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|");
      const includeMatch = new RegExp(`\\\\(?:include|input)\\s*\\{\\s*(?:\\.\\/)?(?:${escaped})\\s*\\}`, "i").exec(mainText);
      const isStandaloneSubfile =
        /(?:^|\/)original-layout\.tex$/i.test(target.path) ||
        /\\includepdf\b/.test(providers.current.get(target.id)?.text.toString() ?? "");
      if (includeMatch && isStandaloneSubfile) {
        target = mainFile;
        targetLine = mainText.slice(0, includeMatch.index).split("\n").length;
      }
    }
    if (target && !await navigateSource(target.id, targetLine)) return;
    setRepairAnchor({ path: target?.path ?? path, line: targetLine });
    setRepairRequest(value => value + 1); openSide("ai");
  };
  const tabs = [...new Set([mainFileId, ...openFiles, selected?.id])].flatMap(target => {
    const file = selected && selected.id === target && selected.kind !== "FOLDER" ? selected : files.find(file => file.id === target && file.kind !== "FOLDER");
    return file ? [file] : [];
  });
  const bibliography = files.find(f => f.path === "references.bib") ?? files.find(f => f.kind === "TEXT" && f.path.endsWith(".bib"));
  const bibContent = bibliography ? providers.current.get(bibliography.id)?.text.toString() : undefined;
  const texSources = files
    .filter(f => f.kind === "TEXT" && f.path.endsWith(".tex"))
    .map(f => providers.current.get(f.id)?.text.toString() ?? (f.id === selected?.id && provider ? provider.text.toString() : ""))
    .filter(Boolean);
  const effectiveTexSources = texSources.length ? texSources : provider ? [provider.text.toString()] : [];
  const bibFilePaths = files.filter(f => f.kind === "TEXT" && f.path.endsWith(".bib")).map(f => f.path);
  const bibSetup = detectBibliographySetup(effectiveTexSources, bibFilePaths);
  const citedKeySet = extractCitedKeysFromTex(effectiveTexSources);
  const bibKeySet = extractKeysFromBib(bibContent);
  const missing = bibContent === undefined ? [] : [...citedKeySet].filter(k => !bibKeySet.has(k));
  const autocompleteCitationKeys = [...new Set([
    ...(context.data?.references ?? [])
      .filter(r => resolveReferenceCitationPolicy(r) === "APPROVED" || bibKeySet.has(r.citationKey))
      .map(r => r.citationKey),
    ...bibKeySet,
  ])];
  const savedIdentity = canDeclare && pendingAttribution?.draft;
  const authorIdentity = savedIdentity ? {
        declared: savedIdentity.proposedAuthors,
        anonymous: !!savedIdentity.publicationPolicy.doubleBlind,
        authors: savedIdentity.proposedAuthors.flatMap(a => a.displayName?.trim() ? [a.displayName.trim()] : []),
        acknowledged: savedIdentity.acknowledgements.map(a => a.name),
        affiliations: savedIdentity.proposedAuthors.flatMap(a => a.affiliation ? [a.affiliation] : []),
      } : identityCheck && identityCheck.jobId === compilations.data?.successful?.id ? identityCheck.identity : undefined;
  const compiledSuccess = !pendingAny && compilations.data?.latest?.status === "SUCCESS" && compilations.data.latest.sourceVersion === (snapshot.data?.sourceVersion ?? detail.data?.version);
  const failedCompileErrors = compilations.data?.latest && ["FAILED", "BLOCKED", "TIMED_OUT"].includes(compilations.data.latest.status)
    ? latexErrors(compilations.data.latest.diagnostics)
    : [];
  const disconnected = sync.error || ["OFFLINE", "RECONNECTING", "SYNC_ERROR"].includes(sync.status);
  const syncUnavailable = !sync.ready || displayedSync === "SYNCING" ? t("Wait for the current file to finish syncing.")
    : !sync.canWrite ? t("This manuscript is read-only.")
    : "";
  const authorLayoutUnavailable = !selectedAvailable || selected?.kind !== "TEXT" || visualDirty || visual
    ? (isVi ? "Mở tệp LaTeX ở chế độ mã nguồn để chỉnh sửa thông tin tác giả." : "Open the LaTeX file in Source mode to edit author details.")
    : disconnected ? (isVi ? "Hãy kết nối lại để chỉnh sửa bản thảo." : "Reconnect to edit the manuscript.")
    : syncUnavailable;
  const aiUnavailableReason = !selectedAvailable || selected?.kind !== "TEXT" ? t("Open a .tex file to use LaTeX AI assistance.")
    : visualDirty ? t("Save or cancel your visual edit before using AI.")
    : visual ? t("Switch to Source to select text and use AI.")
    : disconnected ? t("AI will be available when the editor reconnects.")
    : syncUnavailable;
  const activeRepairAnchorLine = repairAnchor?.path === selected?.path
    ? repairAnchor?.line
    : failedCompileErrors.find(item => item.path === selected?.path)?.line;
  const canCiteHere = Boolean(selectedAvailable && !visual && canWrite && sync.canWrite && !busy && selected?.path.endsWith(".tex"));
  const activeOutline = selected?.kind === "TEXT" && selected.path.endsWith(".tex")
    ? latexOutline(snapshotId ? (selected as SnapshotFile).text ?? "" : provider?.text.toString() ?? "")
    : [];
  return <div className="writing-workspace" data-no-i18n>
    {review && canDeclare && <ManuscriptAttributionDialog
      key={review.id} projectId={projectId} manuscriptId={id} snapshotId={review.id} sourceVersion={review.sourceVersion}
      snapshotLabel={"v" + review.sourceVersion} canWrite defaultOpen hideTrigger
      editorReview={{ draft: review.draft, revision: review.revision, onEdit: () => { setReview(undefined); openAuthorLayout(); },
        onSync: () => { setReview(undefined); openAuthorForm(true); },
        onSent: () => {
          setReview(undefined);
          client.removeQueries({ queryKey: draftKey, exact: true });
          navigate("/projects/" + encodeURIComponent(projectId) + "/manuscripts/" + encodeURIComponent(id) + "/integrity?snapshot=" + encodeURIComponent(review.id));
        },
      }}
      onClose={() => setReview(undefined)} />}
    {authorLayoutOpen && showAuthorTool && selected?.id === liveMainFileId && provider && sync.ready && liveMainFileId && selected ? (
      <AuthorLayoutDialog syncFromDeclaration={syncFromDeclaration} key={liveMainFileId} project={projectId} manuscript={id} viewer={userId}
        path={selected.path} source={provider.text.toString()} sequence={sync.sequence} title={title ?? ""}
        collaborators={detail.data?.collaborators} canApply={!!detail.data?.canManageAttribution} unavailable={authorLayoutUnavailable}
        snapshot={authorSnapshot ?? versions.data?.[0]?.id ?? compilations.data?.successful?.snapshotId}
        onCompile={detail.data?.compiler.available && !compileRunning ? identity => { void compile(identity); } : undefined}
        pending={pendingAttribution} onApply={applyAuthorLayout} onClose={() => setAuthorLayoutOpen(false)} />
    ) : null}
    {!snapshotId ? (
      <ManuscriptCitationPicker
        open={citationPickerOpen}
        onOpenChange={setCitationPickerOpen}
        projectId={projectId}
        references={context.data?.references ?? []}
        isLoading={context.isLoading}
        citedKeys={citedKeySet}
        bibKeys={bibKeySet}
        compiledSuccess={compiledSuccess}
        bibSetup={bibSetup}
        canInsert={canCiteHere}
        busy={busy}
        onInsert={(paperId, cmd, opts) => addCitation(paperId, cmd, opts)}
      />
    ) : null}
    {!snapshotId ? (
      <ManuscriptRemoteSyncDialog
        open={githubOpen}
        onOpenChange={setGithubOpen}
        restoreFocus={() => githubTrigger.current?.focus()}
        project={projectId}
        manuscript={id}
        canWrite={canWrite}
        canManageGithub={Boolean(detail.data?.canManageGithub)}
        prepare={async (backup) => {
          if (visualDirty) {
            const error = new Error(t("Save or discard the open editing draft before synchronizing with GitHub."));
            error.name = "UnsavedManuscriptError";
            throw error;
          }
          if (backup) return prepareIntegration();
          await flush();
          return manuscriptsApi.syncPreview(projectId, id);
        }}
        onChanged={() => { void detail.refetch(); void versions.refetch(); }}
      />
    ) : null}
    {canSendMentorFeedback ? <MentorManuscriptDialog open={mentorSendOpen} onOpenChange={setMentorSendOpen} projectId={projectId} manuscriptId={id} initialSection={mentorFocusSection} prepareSnapshot={() => prepareReviewSnapshot(t("Mentor feedback snapshot"))} onSent={result => { setMentorSendOpen(false); navigate(projectSubmissionPath(projectId, result.submissionId)); }} /> : null}
    <Dialog open={exportWarnOpen} onOpenChange={setExportWarnOpen}>
      <DialogContent className="sm:max-w-[520px]" data-no-i18n>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>{compilations.data?.exportIntegrity?.doubleBlind ? (isVi ? "Tệp nguồn có thể lộ danh tính" : "Source files may reveal identities") : t("Authorship is not verified yet")}</span>
          </DialogTitle>
          <DialogDescription className="pt-1 text-sm leading-relaxed">
            {compilations.data?.exportIntegrity?.doubleBlind
              ? (isVi ? "ZIP chứa mã LaTeX gốc, có thể có tên tác giả, email và lời cảm ơn kể cả khi PDF đã ẩn tên. Hãy kiểm tra trước khi chia sẻ." : "The original LaTeX archive may contain author names, email and acknowledgments even if the PDF is anonymous. Inspect it before sharing.")
              : t("This manuscript has not completed authorship review. A source archive is not a verified submission.")}
          </DialogDescription>
        </DialogHeader>
        {unverifiedTeamExport && <ul className="space-y-2 rounded-lg border border-border bg-muted/40 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
          <li>• {t("Exporting raw LaTeX source (.zip) now will be recorded in the project audit ledger and teammates will be notified.")}</li>
          <li>• {t("Complete authorship confirmation in the Research Integrity Center to unlock clean submission PDFs and SHA-256 verification.")}</li>
        </ul>}
        <DialogFooter className="flex-wrap gap-2 sm:justify-end">
          <Button type="button" size="sm" variant="ghost" onClick={() => setExportWarnOpen(false)}>
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setExportWarnOpen(false);
              void exportSource();
            }}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t("Export source anyway (.zip)")}
          </Button>
          {unverifiedTeamExport && <Button asChild size="sm">
            <Link
              to={`/projects/${projectId}/manuscripts/${id}/integrity${snapshotId ? `?snapshot=${encodeURIComponent(snapshotId)}` : compilations.data?.successful?.snapshotId ? `?snapshot=${encodeURIComponent(compilations.data.successful.snapshotId)}&panel=authors` : ""}`}
              onClick={() => setExportWarnOpen(false)}
            >
              {t("Verify authorship")}
            </Link>
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {structure ? <Suspense fallback={<p role="status">{t("Loading…")}</p>}><StructureDialog draft={structure} onClose={() => setStructure(undefined)} onApply={(target, text) => applyWritingSuggestion(target, text, "replace", undefined, [], true)} /></Suspense> : null}
    <nav className="writing-breadcrumbs" aria-label={t("Manuscript navigation")}><Link to={`/projects/${projectId}`}>{t("Project")}</Link><ChevronRight aria-hidden="true" /><Link to={`/projects/${projectId}?tab=manuscripts`}>{t("Manuscripts")}</Link><ChevronRight aria-hidden="true" /><span>{title}</span></nav>
    <header className="writing-toolbar"><div className="writing-title"><Link aria-label={t("Back to project")} to={`/projects/${projectId}?tab=manuscripts`}><ArrowLeft className="h-4 w-4" /></Link><div><h1 title={title}>{title}</h1><span className="writing-draft-label">{snapshotId ? `${t("Immutable version")} · ${snapshot.data?.label ? formatSnapshotLabel(snapshot.data.label, language).displayTitle : ""}` : lockedSnapshotId ? "v" + detail.data?.version + " · " + t("Read-only") : t("Working draft")}</span></div></div>
      <div className="writing-online" aria-label={t("Online collaborators")}>{online.map(person => <span key={person.user.id} title={person.user.name} style={{ borderColor: person.user.color }} aria-label={person.user.name}>{getUserInitials(person.user.name)}</span>)}</div>
      <span role="status" className={`writing-sync ${displayedSync === "SAVED" ? "is-saved" : ""}`}>{snapshotId ? t("Read-only") : pendingAny || selected?.kind === "TEXT" ? t(syncLabels[displayedSync]) : t("Persisted file")}</span>
      <div className="writing-toolbar-actions">
        {canSendMentorFeedback ? <Button size="sm" variant="outline" className="writing-toolbar-trigger writing-mentor-trigger" onClick={() => { setMentorFocusSection(undefined); setMentorSendOpen(true); }}>{t("Send for mentor feedback")}</Button> : null}
        {!snapshotId ? (
          <Button
            ref={githubTrigger}
            size="sm"
            variant="outline"
            className="writing-toolbar-trigger"
            aria-label="GitHub"
            title={detail.data?.governance?.remoteBinding
              ? `GitHub · ${detail.data.governance.remoteBinding.repository} (${detail.data.governance.remoteBinding.branch})`
              : "GitHub"}
            onClick={() => setGithubOpen(true)}
          >
            <Github className="h-4 w-4" aria-hidden="true" />
            <span>GitHub</span>
            {detail.data?.governance?.remoteBinding ? (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            ) : null}
          </Button>
        ) : null}
        {!snapshotId ? <Button size="sm" variant="ghost" aria-label={t("AI Assistant")} title={t("AI Assistant")} aria-pressed={asideOpen && aside === "ai"} disabled={!canWrite} onClick={() => openSide("ai")}><Sparkles className="h-4 w-4" aria-hidden="true" /><span>{t("AI Assistant")}</span></Button> : null}
        {snapshotId ? <Button size="sm" variant="ghost" aria-label={t("Comments")} title={t("Comments")} aria-pressed={asideOpen && aside === "comments"} onClick={() => openSide("comments")}><MessageSquare className="h-4 w-4" /><span>{t("Comments")}</span>{commentItems.filter(thread => thread.status === "OPEN").length ? <small className="writing-count">{commentItems.filter(thread => thread.status === "OPEN").length}{comments.hasNextPage ? "+" : ""}</small> : null}</Button> : null}
        <Button size="sm" variant="ghost" aria-label={t("Version history")} title={t("Version history")} aria-pressed={asideOpen && aside === "versions"} onClick={() => openSide("versions")} disabled={Boolean(snapshotId)}><History className="h-4 w-4" /><span>{t("Version history")}</span></Button>
        <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label={t("Workspace layout")} title={t("Workspace layout")}><Columns3 className="h-4 w-4" /><span>{t("Layout")}</span></Button></DropdownMenuTrigger><DropdownMenuContent align="end" data-no-i18n>
          <DropdownMenuItem onSelect={() => { setFilesOpen(true); setAsideOpen(true); setAside("preview"); setPane("editor"); }}>{t("Editor and PDF")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setFilesOpen(false); setAsideOpen(false); setPane("editor"); }}>{t("Focus on writing")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setFilesOpen(open => !open)}>{t("Toggle files panel")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setAsideOpen(open => !open); setPane(asideOpen ? "editor" : "preview"); }}>{t("Toggle information panel")}</DropdownMenuItem>
        </DropdownMenuContent></DropdownMenu>
        <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label={t("Manuscript actions")} title={t("Manuscript actions")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" data-no-i18n>
          {showAuthorTool && <DropdownMenuItem disabled={visualDirty || busy} onSelect={openAuthorLayout}><Users />{isVi ? "Tác giả & đóng góp" : "Authors & contributions"}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => requestExportSource()} disabled={busy || !canExportSource} title={!canExportSource ? exportRestrictedHint : undefined}><Download /><span>{t("Export source")}</span>{!canExportSource ? <span className="ml-auto pl-3 text-[11px] text-muted-foreground">{exportOwnerOnlyTag}</span> : null}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openSide("references")} disabled={Boolean(snapshotId)}><BookOpen />{t("Research context")}</DropdownMenuItem>
          {!snapshotId && <DropdownMenuItem onSelect={() => openSide("writing")}><Users />{t("Manuscript contributions")}</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link to={`/projects/${projectId}/manuscripts/${id}/integrity${snapshotId ? `?snapshot=${snapshotId}` : ""}`}>{t("Research Integrity Center")}</Link></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { setFilesOpen(false); setAsideOpen(false); setPane("editor"); }}><Maximize2 />{t("Focus on writing")}</DropdownMenuItem>
        </DropdownMenuContent></DropdownMenu>
        <div className="writing-compile-action"><label className="sr-only" htmlFor="writing-tex-release">TeX Live</label><select id="writing-tex-release" aria-label="TeX Live" value={texLiveVersion} disabled={!canWrite || busy || compileRunning || !detail.data?.compiler.available} onChange={event => void saveCompilerSettings(engine, event.target.value as "2022" | "2025")}>{[...new Set([...texVersions, texLiveVersion])].map(version => <option key={version} value={version} disabled={!texVersions.includes(version)}>TeX Live {version === "2025" ? "2025/dev · Debian 13" : version}</option>)}</select><label className="sr-only" htmlFor="writing-tex-engine">{t("LaTeX engine")}</label><select id="writing-tex-engine" value={engine} disabled={!canWrite || busy || compileRunning} onChange={event => void saveCompilerSettings(event.target.value as ManuscriptEngine, texLiveVersion)}><option value="pdflatex">pdfLaTeX</option><option value="xelatex">XeLaTeX</option><option value="lualatex">LuaLaTeX</option></select><Button size="sm" aria-label={t("Compile PDF")} title={!detail.data?.compiler.available ? t("Cannot compile PDF yet.") : t("Compile PDF")} disabled={!canWrite || !detail.data?.compiler.available || busy || compileRunning} onClick={() => void compile()}><FileText className="h-4 w-4" />{t(compileRunning ? "Compiling PDF…" : "Compile PDF")}</Button></div>
      </div>
    </header>
    {error ? <div role="alert" className="writing-error">{error}</div> : null}
    {(snapshotId ? snapshot.error : detail.error) ? <div role="alert" className="writing-notice"><p>{t("The operation failed. Your changes are retained; refresh and try again.")}</p><Button size="sm" variant="outline" onClick={() => void (snapshotId ? snapshot.refetch() : detail.refetch())}>{t("Try again")}</Button></div> : null}
    {sync.recoveryError ? <div role="alert" className="writing-notice">{t("Local recovery is unavailable in this browser. Keep this tab open until changes are saved to the server.")}</div> : null}
    {snapshot.data?.formalAssignmentId ? <div className="writing-notice"><Link to={`/reviews/${snapshot.data.formalAssignmentId}`}>{t("Open formal review workspace")}</Link></div> : null}
    {[...providers.current.entries()].filter(([file, p]) => !files.some(f => f.id === file) && (p.getSnapshot().pending || removedDraft?.id === file)).map(([file, p]) => <div key={file} role="alert" className="writing-notice"><p>{t("A file was removed while this tab had unsaved edits.")}</p><Button size="sm" variant="outline" onClick={() => saveDownload(new Blob([p.text.toString()], { type: "text/plain;charset=utf-8" }), "recovered-source.tex")}>{t("Download unsaved file")}</Button></div>)}
    {sync.error ? <div role="alert" className="writing-notice"><p>{t("Synchronization is interrupted. Unsaved edits remain in this tab.")}</p><Button size="sm" variant="outline" onClick={localRecovery}>{t("Download unsaved file")}</Button></div> : null}
    {lockedSnapshotId ? (
      <ManuscriptLockNotice key={lockedSnapshotId} projectId={projectId} id={id} snapshotId={lockedSnapshotId}
        state={compilations.isError ? undefined : compilations.data} onRefresh={() => { void detail.refetch(); void compilations.refetch(); }} />
    ) : !canWrite && !snapshotId ? <p className="writing-notice">{t("This manuscript is read-only.")}</p> : null}
    <nav className="writing-mobile-tabs" aria-label={t("Writing panels")}>{(["files", "editor", "preview"] as Pane[]).map(tab => <button key={tab} aria-pressed={pane === tab} onClick={() => setPane(tab)}>{t(tab === "files" ? "Files" : tab === "editor" ? "Editor" : aside === "writing" ? "Contributions" : "Preview")}</button>)}</nav>
    <div className="writing-viewbar"><div><Button size="sm" variant="ghost" aria-label={t("Toggle files panel")} aria-expanded={filesOpen} aria-controls="writing-files" onClick={() => setFilesOpen(open => !open)}><PanelLeft className="h-4 w-4" />{t("Files")}</Button><Button size="sm" variant="ghost" disabled={pendingAny || !selected?.path.endsWith(".tex") || !compilations.data?.successful || compilations.data.successful.sourceVersion !== (snapshot.data?.sourceVersion ?? detail.data?.version)} onClick={() => { if (selected) { setPdfSourceTarget({ path: selected.path, line: cursor.line, key: Date.now() }); openSide("preview"); } }}>{t("Find in PDF")}</Button><span className="writing-file-total">{files.filter(file => file.kind !== "FOLDER").length} {t("files")}</span></div><div><Button size="sm" variant="ghost" aria-label={t("Manuscript contributions")} aria-pressed={asideOpen && aside === "writing"} disabled={Boolean(snapshotId)} onClick={() => openSide("writing")}><Users className="h-4 w-4" />{t("Contributions")}</Button><Button size="sm" variant="ghost" aria-label={t("Research context")} aria-pressed={asideOpen && aside === "references"} disabled={Boolean(snapshotId)} onClick={() => openSide("references")}><BookOpen className="h-4 w-4" />{t("Research context")}</Button><Button size="sm" variant="ghost" aria-label={t("Toggle information panel")} aria-expanded={asideOpen} aria-controls="writing-aside" onClick={() => setAsideOpen(open => !open)}><PanelRight className="h-4 w-4" />{t(aside === "preview" ? "PDF preview" : aside === "comments" ? "Comments" : aside === "versions" ? "Version history" : aside === "ai" ? "AI Assistant" : aside === "writing" ? "Manuscript contributions" : "Research context")}</Button></div></div>
    <ManuscriptPanes filesOpen={filesOpen} asideOpen={asideOpen} activePane={pane} files={
      <aside id="writing-files" className="writing-files" aria-label={t("Project files")}><header><h2>{t("Project files")}</h2><div className="writing-actions">{!snapshotId ? <button aria-label={t("Search all source files")} aria-pressed={searchOpen} onClick={() => setSearchOpen(open => !open)}><Search className="h-4 w-4" /></button> : null}{canWrite ? <button aria-label={t("Create source file")} onClick={() => { setFileForm("TEXT"); setFileTarget(undefined); setPath(""); setFileKey(crypto.randomUUID()); }}><Plus className="h-4 w-4" /></button> : null}</div></header>
        {searchOpen && !snapshotId ? <ManuscriptSearch project={projectId} manuscript={id} user={userId} beforeSearch={flush} onSelect={(fileId, line) => { void navigateSource(fileId, line); }} /> : null}
        {canWrite ? <div className="writing-file-actions"><button onClick={() => { setFileForm("FOLDER"); setFileTarget(undefined); setPath(""); setFileKey(crypto.randomUUID()); }}>{t("New folder")}</button><label className="writing-upload"><Upload className="h-3 w-3" />{t("Upload files")}<input type="file" multiple accept=".tex,.bib,.sty,.cls,.bst,.txt,.csv,.tsv,.dat,.tikz,.pgf,.ist,.bbx,.cbx,.lbx,.def,.cfg,.fd,.png,.jpg,.jpeg,.webp,.pdf,.svg,.eps" disabled={busy} onChange={event => { uploaded(event.target.files); event.target.value = ""; }} /></label>{selected?.kind === "ASSET" && "version" in selected ? <label className="writing-upload">{t("Replace figure")}<input type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.svg,.eps" disabled={busy} onChange={event => { const upload = event.target.files?.[0]; if (upload) void run(async () => { await manuscriptsApi.upload(projectId, id, upload, selected.path, selected); await detail.refetch(); }); event.target.value = ""; }} /></label> : null}</div> : null}
        {fileForm ? <form className="writing-file-form" onSubmit={event => { event.preventDefault(); void fileOperation(); }}><strong>{t(fileForm === "DELETE" ? "Delete selected file?" : fileForm === "RENAME" ? "Rename or move file" : fileForm === "FOLDER" ? "Create folder" : "Create source file")}</strong>{fileTarget ? <p>{fileTarget.path}</p> : null}{fileForm === "DELETE" ? <p>{t("The live file will be removed. Its saved history and existing snapshots are retained.")}</p> : <><Input aria-label={t("File path")} required value={path} maxLength={240} placeholder={fileForm === "FOLDER" ? "figures" : "sections/discussion.tex"} onChange={e => setPath(e.target.value)} />{fileForm === "TEXT" ? <p className="writing-file-form-hint">{t("Use ASCII letters, numbers, -, _ or /. Defaults to .tex if omitted.")}</p> : null}</>}<div className="writing-actions"><Button size="sm" disabled={busy || (fileForm !== "DELETE" && !path.trim())}>{t(fileForm === "DELETE" ? "Delete" : "Confirm")}</Button><Button size="sm" type="button" variant="ghost" onClick={() => setFileForm(null)}>{t("Cancel")}</Button></div></form> : null}
        <ManuscriptFileTree files={files} selectedId={selected?.id} mainFileId={snapshot.data?.manifest?.mainFileId ?? detail.data?.mainFileId} onSelect={selectFile} />
        {canWrite && selectedAvailable && selected && "version" in selected ? <footer><Button size="sm" variant="ghost" onClick={() => { setFileForm("RENAME"); setFileTarget({ ...selected }); setPath(selected.path); }}><Pencil className="h-3 w-3" />{t("Rename / move")}</Button><Button size="sm" variant="ghost" onClick={() => { setFileForm("DELETE"); setFileTarget({ ...selected }); }}><Trash2 className="h-3 w-3" />{t("Delete")}</Button>{selected.kind === "TEXT" && selected.path.endsWith(".tex") ? <Button size="sm" variant="ghost" disabled={selected.id === detail.data?.mainFileId || busy} onClick={() => void run(async () => { await manuscriptsApi.changeFile(projectId, id, selected.id, { expectedVersion: selected.version, main: true }); await detail.refetch(); })}>{t("Set main file")}</Button> : null}</footer> : null}
        {selected?.kind === "TEXT" && selected.path.endsWith(".tex") ? <ManuscriptOutline provider={snapshotId ? undefined : provider} text={snapshotId ? (selected as SnapshotFile).text ?? "" : ""} activeLine={cursor.line} onRequestFeedback={canSendMentorFeedback ? line => { setMentorFocusSection({ filePath: selected.path, fromLine: line }); setMentorSendOpen(true); } : undefined} onNavigate={line => { void navigateSource(selected.id, line); }} /> : null}
      </aside>} editor={
        <section className="writing-source" aria-label={t("Editor")}>
          <header className="writing-file-tabs" role="tablist" aria-label={t("Open files")}>{tabs.map(file => <div className={`writing-file-tab ${selected?.id === file.id ? "is-active" : ""}`} key={file.id}><button role="tab" tabIndex={selected?.id === file.id ? 0 : -1} aria-selected={selected?.id === file.id} aria-controls="writing-source-document" title={file.path} onClick={() => selectFile(file.id)} onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const index = tabs.findIndex(tab => tab.id === file.id);
            const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            selectFile(tabs[next]!.id);
            event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}><FileText aria-hidden="true" /><span>{file.path.split("/").pop()}</span></button>{file.id !== mainFileId ? <button aria-label={t("Close file {{name}}", { name: file.path })} onClick={() => void closeFile(file.id)}><X /></button> : null}</div>)}</header>
          <div hidden={visual && !snapshotId && selected?.path.endsWith(".tex")}><ManuscriptSourceToolbar onAuthors={showAuthorTool && !busy && !visualDirty ? openAuthorLayout : undefined} onStructure={kind => { void openStructure(kind); }} filename={selected?.path ?? ""} getView={() => view.current} canEdit={Boolean(selectedAvailable && provider && sync.canWrite)} canStructure={Boolean(selectedAvailable && provider && sync.canWrite && sync.ready && displayedSync !== "SYNCING")} canCite={canCiteHere} onOpenCitationPicker={!snapshotId ? () => setCitationPickerOpen(true) : undefined} canSearch={selected?.kind === "TEXT" && (Boolean(snapshotId) || sync.ready)} /></div>
          {canDeclare && draftQuery.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs text-destructive">
              {isVi ? "Chưa tải được bản khai tác giả." : "Could not load your authorship draft."}
              <Button variant="outline" size="sm" onClick={() => void draftQuery.refetch()}>{isVi ? "Thử lại" : "Retry"}</Button>
            </div>
          )}
          {canDeclare && pendingAttribution && (
            <section aria-label={isVi ? "Bản khai tác giả" : "Authorship draft"} className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 text-xs">
              <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4 shrink-0 text-primary" />
                {legacy ? (isVi ? "Bản khai trên thiết bị này" : "Draft on this device")
                  : (isVi ? "Đã lưu bản khai nháp" : "Authorship draft saved")}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="ghost" disabled={busy || preparingReview || visualDirty} onClick={openAuthorLayout}>
                  {isVi ? "Chỉnh sửa" : "Edit draft"}
                </Button>
                <Button size="sm" disabled={busy || preparingReview || pendingAny || visualDirty} onClick={() => void prepareAuthorReview()}>
                  {preparingReview ? (isVi ? "Đang chuẩn bị PDF…" : "Preparing PDF…") : (isVi ? "Kiểm tra PDF và gửi" : "Review PDF and send")}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy || preparingReview} onClick={() => {
                  if (window.confirm(isVi ? "Xóa bản khai nháp? Nội dung LaTeX vẫn được giữ nguyên." : "Discard this draft? Your LaTeX files will be kept.")) {
                    void run(async () => { await persistDraft(null); });
                  }
                }}>{isVi ? "Xóa nháp" : "Discard draft"}</Button>
              </div>
            </section>
          )}
          {attributionFileId && <div className="writing-source-attribution-controls">
            <label><input type="checkbox" checked={showWritingAttribution} onChange={event => {
              setShowWritingAttribution(event.target.checked);
              setAttributionRequest(undefined);
            }} />{t("Show writing attribution")}</label>
            {showWritingAttribution && (writingAttribution ? <>
              <ul aria-label={t("Writing sources in this file")} className="writing-source-legend">
                {attributionLegend.map(origin => <li key={origin.kind === "MEMBER" ? origin.userId : origin.kind}>
                  <i aria-hidden="true" style={origin.kind === "MEMBER" ? { background: writingMemberColor(origin.userId) } : undefined} />
                  {writingOriginLabel(origin, t)}
                </li>)}
              </ul>
              {writingAttribution.truncated && <p className="writing-small">{t("Only the first attribution ranges are shown in this file.")}</p>}
            </> : <div className="writing-source-attribution-status">
              <p role="status">{t(!canLoadAttribution ? "Waiting for saved source…" : !attributionMatches ? "Writing attribution is out of date." : attributionQuery.isError ? "Could not load writing attribution." : "Loading writing attribution…")}</p>
              {canLoadAttribution && (!attributionMatches || attributionQuery.isError) && <Button type="button" size="sm" variant="outline" onClick={() => {
                if (attributionMatches) void attributionQuery.refetch();
                else setAttributionRequest({ fileId: attributionFileId, sequence: sync.sequence, fileVersion: sync.fileVersion });
              }}>{t("Refresh writing attribution")}</Button>}
            </div>)}
          </div>}
          <div id="writing-source-document" className="writing-source-document">
            {!snapshotId && provider && selected?.kind === "TEXT" && selected.path.endsWith(".tex") ? <div className="writing-editor-modes"><button aria-pressed={!visual} onClick={() => setVisual(false)}>{t("Source")}</button><button aria-pressed={visual} onClick={() => setVisual(true)}>{t("Visual writing")}</button></div> : null}
            <div className="writing-source-code-host" hidden={visual && !snapshotId && selected?.path.endsWith(".tex")}>
              {selected?.kind === "TEXT" ? snapshotId || !selectedAvailable ? <SnapshotSourceEditor text={snapshotId ? (selected as SnapshotFile).text ?? "" : provider?.text.toString() ?? ""} filename={selected.path} onSelection={onSelection} onView={instance => { view.current = instance; }} /> : <SourceEditor writingAttribution={writingAttribution} provider={provider} filename={selected.path} citationKeys={autocompleteCitationKeys} filePaths={files.filter(file => file.kind !== "FOLDER").map(file => file.path)} onView={instance => { view.current = instance; }} onSelection={onSelection} /> : <div className="writing-empty"><p>{selected?.kind === "ASSET" ? t("Images are stored separately from collaborative source.") : t("Select a source file to start writing.")}</p>{selected?.kind === "ASSET" && !snapshotId ? <><Button variant="outline" disabled={busy || !canExportSource} title={!canExportSource ? exportRestrictedHint : undefined} onClick={() => { if (!canExportSource) return; void run(async () => saveDownload(await manuscriptsApi.downloadAsset(projectId, id, selected.id), selected.path.split("/").pop()!)); }}>{t("Download image")}</Button>{!canExportSource ? <p className="writing-small">{exportRestrictedHint}</p> : null}</> : null}</div>}
            </div>
            {!snapshotId && provider && selected?.kind === "TEXT" && selected.path.endsWith(".tex") ? <div hidden={!visual} className="writing-visual-host"><ManuscriptVisual onDirty={setVisualDirty} key={selected.id} provider={provider} canWrite={selectedAvailable && canWrite && sync.canWrite && sync.ready && !sync.pending} apply={(target, replacement) => applyWritingSuggestion(target, replacement, "replace", undefined, [], true)} source={line => { setVisual(false); setSourceTarget({ fileId: selected.id, line }); }} /></div> : null}
          </div>
          <footer className="writing-editor-status"><span>{selected?.kind === "TEXT" ? t("Line {{line}}, Col {{column}}", { line: cursor.line, column: cursor.column }) : t("Select a file")}</span><span>{t(sourceLanguage(selected?.path ?? ""))} · {t(snapshotId || !canWrite || !selectedAvailable ? "Read-only" : "Auto-save")}</span></footer>
          {writingAttribution && cursorAttribution && <p className="writing-source-attribution-cursor" aria-label={t("Writing source at the cursor")}>
            {writingRangeLabel(cursorAttribution, writingAttribution.fileVersion, t, language)}
          </p>}
        </section>} aside={
          <aside id="writing-aside" className="writing-aside" aria-label={t("Context panel")}><header><label className="sr-only" htmlFor="writing-context-panel">{t("Context panel")}</label><select id="writing-context-panel" value={aside} onChange={e => openSide(e.target.value as Aside)}><option value="preview">{t("PDF preview")}</option>{!snapshotId && canWrite ? <option value="ai">{t("AI Assistant")}</option> : null}{!snapshotId ? <option value="references">{t("Research context")}</option> : null}{snapshotId ? <option value="comments">{t("Comments")}</option> : null}{!snapshotId ? <><option value="versions">{t("Version history")}</option><option value="writing">{t("Manuscript contributions")}</option></> : null}</select><button className="writing-collapse-aside" aria-label={t("Hide information panel")} onClick={() => { setAsideOpen(false); setPane("editor"); }}><X className="h-4 w-4" /></button></header>
            {aside === "preview" ? <div className="writing-preview-tabpanel" id="writing-preview-tabpanel">{compilations.error ? <div role="alert" className="writing-notice"><p>{t("Could not load the PDF. Check your access and try again.")}</p><Button size="sm" variant="outline" onClick={() => void compilations.refetch()}>{t("Try again")}</Button></div> : <ManuscriptPdf authorIdentity={authorIdentity} onSyncAuthors={savedIdentity && showAuthorTool && !busy && !visualDirty && !preparingReview ? () => openAuthorForm(true) : undefined} sourceTarget={pdfSourceTarget} projectId={projectId} id={id} userId={userId} state={compilations.data} sourceVersion={snapshot.data?.sourceVersion ?? detail.data?.version} pending={pendingAny} available={canWrite && Boolean(detail.data?.compiler.available)} compilerReason={detail.data?.compiler.reason} compiling={compiling} onCompile={() => void compile()} onRetryCompiler={canWrite ? () => void detail.refetch() : undefined} checkingCompiler={detail.isFetching} onExportSource={!snapshotId && canExportSource ? () => requestExportSource() : undefined} onRepair={canWrite && !snapshotId ? requestRepair : undefined} onSource={(path, line) => { const target = files.find(file => file.path === path); if (target) void navigateSource(target.id, line); }} />}</div> : null}
            {!snapshotId && canWrite ? <div className="writing-ai-scroll" hidden={aside !== "ai"}>
              <ManuscriptAi
                key={`${projectId}:${id}:${userId}`}
                project={projectId} manuscript={id} filename={selected?.path ?? ""} activeFileId={selected?.id ?? ""}
                selectionLength={cursor.length} canWrite={canWrite && !aiUnavailableReason} unavailableReason={aiUnavailableReason}
                onOpenSource={visual && !visualDirty ? () => { setVisual(false); setPane("editor"); } : undefined}
                capture={captureWritingTarget} apply={applyWritingSuggestion}
                onAccepted={async (runId, fileId, paperId) => {
                  const source = providers.current.get(fileId);
                  if (!source) throw new Error("Source unavailable");
                  await source.waitForSaved();
                  await manuscriptIntegrityApi.acceptAi(projectId, id, runId, {
                    fileId, sequence: source.getSnapshot().sequence, clientKey: crypto.randomUUID(), ...(paperId ? { paperId } : {}),
                  });
                  void client.invalidateQueries({ queryKey: ["manuscript-research-sources", projectId, id] });
                  void client.invalidateQueries({ queryKey: ["manuscript-integrity"] });
                  void client.invalidateQueries({ queryKey: ["project-research"] });
                }}
                sourceVersion={detail.data?.version} repairRequest={repairRequest}
                repairAnchorLine={activeRepairAnchorLine} compileErrors={failedCompileErrors}
                onNavigateLine={async (path, line) => {
                  const target = files.find(file => file.path === path && file.kind === "TEXT");
                  if (target && await navigateSource(target.id, line)) setRepairAnchor({ path, line });
                }}
                onCompile={() => void compile()} canCompile={Boolean(detail.data?.compiler.available) && !compileRunning}
                repairCompiled={compiledSuccess}
                selectedEvidence={selectedAiEvidence}
                onRemoveEvidence={evidenceId => setSelectedAiEvidence(prev => prev.filter(item => item.id !== evidenceId))}
                onClearEvidence={() => setSelectedAiEvidence([])} onOpenResearchSources={() => openSide("references")}
              />
            </div> : null}
            {aside === "writing" && !snapshotId ? <ManuscriptWriting key={`${projectId}:${id}:${userId}`} projectId={projectId} manuscriptId={id} manuscriptTitle={title} currentVersion={detail.data?.version} canWrite={canWrite} selectedFileId={selected?.id} selectedFilePath={selected?.path} activeOutline={activeOutline} onNavigateSource={(targetFileId, line) => { void navigateSource(targetFileId, line ?? 1); }} prepare={async () => {
              await flush();
              const minimumSequences = Object.fromEntries([...providers.current].map(([file, source]) => [file, source.getSnapshot().sequence]));
              const sealed = await manuscriptsApi.snapshot(projectId, id, { label: t("Writing contributions"), clientKey: crypto.randomUUID(), minimumSequences, reuseUnchanged: true, writingEvidence: true });
              await versions.refetch(); return sealed.id;
            }} /> : null}
            {aside === "references" ? (
              <ManuscriptResearchSources
                projectId={projectId}
                manuscriptId={id}
                snapshotId={snapshotId}
                contextData={context.data}
                contextLoading={context.isLoading}
                contextError={Boolean(context.error)}
                canWrite={canWrite}
                canCiteHere={canCiteHere}
                canInsertInTex={selectedAvailable && !visual && canWrite && sync.canWrite && Boolean(selected?.path.endsWith(".tex"))}
                busy={busy}
                bibKeySet={bibKeySet}
                citedKeySet={citedKeySet}
                missingKeys={missing}
                compiledSuccess={compiledSuccess}
                selectedEvidence={selectedAiEvidence}
                onToggleSelectEvidence={toggleSelectedAiEvidence}
                onOpenAiWithSelection={() => openSide("ai")}
                onInsertCitation={addCitation}
                onOpenCitationPicker={() => setCitationPickerOpen(true)}
              />
            ) : null}
            {snapshotId ? <div className="writing-context" hidden={aside !== "comments"}><h2>{t("Manuscript comments")}</h2><p className="writing-small">{t("Feedback stays attached to this immutable version.")}</p>{comments.error ? <p className="writing-error">{t("Could not load comments.")}</p> : null}<label>{t("Filter comments")}<select value={commentFilter} onChange={e => setCommentFilter(e.target.value)}><option value="ALL">{t("All comments")}</option><option value="OPEN">{t("Open")}</option><option value="RESOLVED">{t("Resolved")}</option></select></label>{commentItems.map(thread => <ManuscriptCommentThread hidden={aside !== "comments" || (mobilePane ? pane !== "preview" : !asideOpen) || (commentFilter !== "ALL" && thread.status !== commentFilter)} projectId={projectId} userId={userId} key={thread.id} thread={thread} canResolve={Boolean(snapshot.data?.canResolve)} canReply={canComment} onNavigate={target => { void selectFile(target); }} onReply={(body, clientKey) => run(async () => { await manuscriptsApi.reply(projectId, thread.id, body, clientKey); await comments.refetch(); })} onResolve={(conclusion, status, expectedVersion) => run(async () => { await manuscriptsApi.resolve(projectId, thread.id, status, expectedVersion, conclusion); await comments.refetch(); })} />)}
              {comments.hasNextPage ? <Button size="sm" variant="outline" disabled={comments.isFetchingNextPage} onClick={() => void comments.fetchNextPage()}>{t("Load older comments")}</Button> : null}
              {canComment ? <form onSubmit={event => { event.preventDefault(); void comment(); }}><label>{t("Add comment")}<textarea value={note} disabled={busy} maxLength={5000} onChange={e => setNote(e.target.value)} required /></label><Button size="sm" disabled={busy || !note.trim()}>{t("Post comment")}</Button></form> : <p>{t("This version is read-only. Use your assigned formal review workspace to submit an evaluation.")}</p>}
            </div> : null}
            {aside === "versions" ? (
              <ManuscriptVersionHistory
                projectId={projectId}
                manuscriptId={id}
                manuscriptTitle={title}
                canWrite={canWrite}
                busy={busy}
                pendingAny={pendingAny}
                label={label}
                onLabelChange={setLabel}
                onCreateSnapshot={() => void createSnapshot()}
                versions={versions.data}
                versionsLoading={versions.isLoading}
                versionsError={Boolean(versions.error)}
                onRestore={version => void run(async () => {
                  await flush();
                  const cleanLabel = formatSnapshotLabel(version.label, language).displayTitle;
                  const restored = await manuscriptsApi.restore(projectId, id, version.id, `${title.slice(0, 120)} (${cleanLabel.slice(0, 20)} v${version.sourceVersion})`, crypto.randomUUID());
                  navigate(`/projects/${projectId}/manuscripts/${restored.id}`);
                })}
                createComparisonSnapshot={canWrite ? async () => {
                  await flush();
                  const minimumSequences = Object.fromEntries([...providers.current].map(([file, source]) => [file, source.getSnapshot().sequence]));
                  return manuscriptsApi.snapshot(projectId, id, { label: "History comparison", clientKey: crypto.randomUUID(), minimumSequences, reuseUnchanged: true });
                } : undefined}
                activeTextFile={selected?.kind === "TEXT" && provider && sync.ready ? selected : undefined}
                readCurrentTextFile={selected?.kind === "TEXT" && provider && sync.ready ? async () => {
                  await flush();
                  return provider.text.toString();
                } : undefined}
              />
            ) : null}
          </aside>} />
    <footer className="writing-statusbar"><span>{snapshotId ? t("Immutable version") : t("Source sync") + ": " + (pendingAny || selected?.kind === "TEXT" ? t(syncLabels[displayedSync]) : t("Persisted file"))}</span>{!snapshotId && detail.data?.latestFeedback ? <ManuscriptFeedbackLink projectId={projectId} manuscriptId={id} feedback={detail.data.latestFeedback} /> : null}<span>{t("PDF")}: {t(compileRunning ? "Compiling PDF…" : compilations.data?.latest?.status === "TIMED_OUT" ? "PDF compilation timed out" : compilations.data?.latest?.status === "FAILED" ? "PDF compilation failed" : compilations.data?.successful ? "Compiled" : "Not compiled")}</span><span>{snapshotId ? `${t("Source revision")} ${snapshot.data?.sourceVersion}` : `${t("Source revision")} ${detail.data?.version}`}</span></footer>
  </div>;
}
