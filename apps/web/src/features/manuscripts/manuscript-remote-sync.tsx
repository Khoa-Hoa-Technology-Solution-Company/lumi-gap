import { useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  ExternalLink,
  GitFork,
  Github,
  History,
  Settings,
  X,
} from "lucide-react";
import type { GithubRepositoryOption, ManuscriptRemoteHistoryEntry } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GithubConnectionFields, startGithubOAuth, useGithubConnection } from "./github-connection";
import { githubConnectionApi } from "./github-connection.api";
import { GithubRecentCommits } from "./github-recent-commits";
import { GithubSourceDiff } from "./github-source-diff";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "./manuscripts.api";
import {
  ManuscriptGithubClient,
  validateRepository,
  type ConflictBranchResult,
  type RepositoryFile,
  type RepositoryHead,
} from "./manuscript-github-client";
import {
  fingerprints,
  hasIndependentHistories,
  mergedFiles,
  planSync,
  type SyncChange,
} from "./remote-sync-plan";

type Prepared = { files: RepositoryFile[]; sourceVersion: number; mainFile: string };
type Remote = Awaited<ReturnType<typeof manuscriptsApi.remote>>;
type Plan = {
  changes: SyncChange[];
  head: RepositoryHead;
  source: Prepared;
  remote: RepositoryFile[];
  binding: NonNullable<Remote>;
  base?: RepositoryHead;
};
type DialogView = "main" | "preview" | "settings" | "history";
type SyncDirection = "pull" | "push";
const overlapMessage = "This GitHub branch is linked to another manuscript. Choose a different branch or unlink it.";

function computeDeltaCounts(
  changes: SyncChange[],
  direction: SyncDirection,
  choices: Record<string, "LOCAL" | "REMOTE">,
) {
  let added = 0;
  let modified = 0;
  let deleted = 0;
  for (const change of changes) {
    if (change.kind === "SAME") continue;
    const targetBefore = direction === "pull" ? change.local : change.remote;
    let targetAfter: RepositoryFile | undefined;
    if (change.kind === "MERGED") {
      targetAfter = change.merged;
    } else if (change.kind === "CONFLICT") {
      const choice = choices[change.path];
      if (!choice) {
        modified += 1;
        continue;
      }
      targetAfter = choice === "REMOTE" ? change.remote : change.local;
    } else if (change.kind === "REMOTE") {
      targetAfter = change.remote;
    } else {
      targetAfter = change.local;
    }

    if (!targetBefore && targetAfter) added += 1;
    else if (targetBefore && !targetAfter) deleted += 1;
    else if (targetBefore && targetAfter && targetBefore.content !== targetAfter.content) modified += 1;
  }
  return { added, modified, deleted };
}

function historyEventLabel(entry: ManuscriptRemoteHistoryEntry): string {
  const dir = entry.metadata?.direction;
  if (entry.eventType === "MANUSCRIPT_REMOTE_UNBOUND") return "Manuscript unlinked";
  if (entry.eventType === "MANUSCRIPT_REMOTE_APPLIED") return "Source merged in LumiGap";
  if (entry.eventType === "MANUSCRIPT_REMOTE_PUSH_FAILED") return "GitHub branch update";
  if (entry.eventType === "MANUSCRIPT_SOURCE_EXPORTED") return "Sent changes to GitHub";
  if (entry.eventType === "MANUSCRIPT_REMOTE_BOUND") {
    if (dir === "PULL" || dir === "PUSH") return "GitHub sync baseline recorded";
    return "Repository linked";
  }
  return "Repository linked";
}

function classifyGithubFailure(error: unknown): "permission" | "protected" | "rate_limit" | "other" {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 429) return "rate_limit";
    if (status === 401 || status === 403) return "permission";
    if (status === 409 || status === 422) return "protected";
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate limit")) return "rate_limit";
    if (msg.includes("permission") || msg.includes("write access")) return "permission";
    if (msg.includes("protected") || msg.includes("branch changed")) return "protected";
  }
  return "other";
}

export function ManuscriptRemoteSyncDialog({
  open,
  onOpenChange,
  project,
  manuscript,
  canWrite,
  canManageGithub,
  prepare,
  onChanged,
  restoreFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: string;
  manuscript: string;
  canWrite: boolean;
  canManageGithub: boolean;
  prepare: (backup?: boolean) => Promise<Prepared>;
  onChanged: () => void;
  restoreFocus?: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        className="writing-github-dialog"
        closeLabel={t("Close")}
        showClose={false}
        data-no-i18n
        onInteractOutside={event => {
          if (busy) event.preventDefault();
        }}
        onEscapeKeyDown={event => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={restoreFocus ? event => {
          event.preventDefault();
          restoreFocus();
        } : undefined}
      >
        <DialogTitle className="sr-only">GitHub</DialogTitle>
        <DialogDescription className="sr-only">
          {t("Save and exchange manuscript source between LumiGap and GitHub.")}
        </DialogDescription>
        <ManuscriptRemoteSync
          project={project}
          manuscript={manuscript}
          active={open}
          canWrite={canWrite}
          canManageGithub={canManageGithub}
          prepare={prepare}
          onChanged={onChanged}
          onClose={() => {
            if (!busy) onOpenChange(false);
          }}
          onBusyChange={setBusy}
        />
      </DialogContent>
    </Dialog>
  );
}

export function ManuscriptRemoteSync({
  project,
  manuscript,
  active,
  canWrite: manuscriptWritable,
  canManageGithub,
  prepare,
  onChanged,
  onClose,
  onBusyChange,
}: {
  project: string;
  manuscript: string;
  active: boolean;
  canWrite: boolean;
  canManageGithub: boolean;
  prepare: (backup?: boolean) => Promise<Prepared>;
  onChanged: () => void;
  onClose?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, language } = useI18n();
  const canWrite = manuscriptWritable && canManageGithub;

  const [view, setView] = useState<DialogView>("main");
  const [changingRepository, setChangingRepository] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [confirmDisconnectAccount, setConfirmDisconnectAccount] = useState(false);

  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("main");
  const [selectedRepoOption, setSelectedRepoOption] = useState<GithubRepositoryOption>();
  const [repoPrivate, setRepoPrivate] = useState<boolean | null>(null);

  const [binding, setBinding] = useState<Remote>();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRevision, setLoadRevision] = useState(0);

  const [confirmTarget, setConfirmTarget] = useState(false);
  const [applying, setApplying] = useState(false);
  const [linking, setLinking] = useState(false);
  const [emptyRepository, setEmptyRepository] = useState(false);

  const [confirmConflict, setConfirmConflict] = useState(false);
  const [conflictResult, setConflictResult] = useState<ConflictBranchResult>();
  const [lastCommitUrl, setLastCommitUrl] = useState<string>();

  const [transferBusy, setBusy] = useState(false);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [plan, setPlan] = useState<Plan>();
  const [pendingDirection, setPendingDirection] = useState<SyncDirection>();
  const [choices, setChoices] = useState<Record<string, "LOCAL" | "REMOTE">>({});
  const [replacementMain, setReplacementMain] = useState("");
  const [diffFile, setDiffFile] = useState<string | null>(null);

  const [history, setHistory] = useState<ManuscriptRemoteHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [recentCommitsExpanded, setRecentCommitsExpanded] = useState(false);

  const busy = transferBusy || connectionBusy || oauthBusy;
  const visibleView: DialogView = !canWrite && (view === "settings" || view === "preview") ? "main" : view;

  const pending = useRef(false);
  const abort = useRef<AbortController>();
  const requestKey = useRef(crypto.randomUUID());
  const linkOperation = useRef(false);

  const connection = useGithubConnection(active || busy);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    if (!active || pending.current) return;
    let live = true;
    setLoading(true);
    setLoadFailed(false);
    setPlan(undefined);
    setPendingDirection(undefined);
    setChoices({});
    setDiffFile(null);
    setConfirmTarget(false);
    setEmptyRepository(false);
    setChangingRepository(false);
    setConfirmUnlink(false);
    setConfirmDisconnectAccount(false);
    setView("main");
    setError("");
    setMessage("");
    setLastCommitUrl(undefined);

    void manuscriptsApi
      .remote(project, manuscript)
      .then(value => {
        if (!live) return;
        setBinding(value);
        setRepository(value?.repository ?? "");
        setBranch(value?.branch ?? "main");
        setRepoPrivate(typeof value?.isPrivate === "boolean" ? value.isPrivate : null);
      })
      .catch(() => {
        if (live) setLoadFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [active, project, manuscript, connection.userId, loadRevision]);

  useEffect(() => {
    if (!active) return;
    let live = true;
    setHistory([]);
    setHistoryLoading(true);
    setHistoryFailed(false);
    void manuscriptsApi
      .remoteHistory(project, manuscript)
      .then(data => {
        if (live) setHistory(data);
      })
      .catch(() => {
        if (live) setHistoryFailed(true);
      })
      .finally(() => {
        if (live) setHistoryLoading(false);
      });
    return () => {
      live = false;
    };
  }, [active, project, manuscript, connection.userId, historyRevision]);

  useEffect(() => {
    if (!active && !busy) {
      setPlan(undefined);
      setPendingDirection(undefined);
      setChoices({});
      setDiffFile(null);
      setRecentCommitsExpanded(false);
    }
  }, [active, busy]);

  useEffect(() => {
    setPlan(undefined);
    setPendingDirection(undefined);
    setChoices({});
    setDiffFile(null);
    setEmptyRepository(false);
    abort.current?.abort();
  }, [connection.connectedUser, connection.userId]);

  useEffect(() => {
    setConflictResult(undefined);
    setConfirmConflict(false);
  }, [project, manuscript, connection.connectedUser, connection.userId]);

  const invalidate = () => {
    setPlan(undefined);
    setPendingDirection(undefined);
    setConfirmConflict(false);
    setChoices({});
    setDiffFile(null);
    setMessage("");
    setError("");
    setEmptyRepository(false);
    setConfirmTarget(false);
    requestKey.current = crypto.randomUUID();
  };

  const targetLinked = Boolean(
    binding && binding.repository === repository.trim() && binding.branch === branch.trim(),
  );
  const replacingTarget = Boolean(binding && !targetLinked);
  let validTarget = false;
  try {
    validateRepository(repository.trim(), branch.trim());
    validTarget = Boolean(repository.trim() && branch.trim());
  } catch {
    /* Keep invalid targets disabled */
  }

  const run = async (work: (client: ManuscriptGithubClient) => Promise<void>) => {
    if (pending.current || connectionBusy || oauthBusy || loading || loadFailed || !canWrite) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    abort.current = new AbortController();
    try {
      validateRepository(repository.trim(), branch.trim());
      await work(
        new ManuscriptGithubClient(
          repository.trim(),
          "",
          abort.current.signal,
          connection.connectedUser,
          project,
        ),
      );
    } catch (caught) {
      if (caught instanceof Error && caught.name === "HandledSyncError") {
        // Error message was already set with specific context (stale or partial failure).
      } else if (caught instanceof Error && caught.name === "UnsavedManuscriptError") {
        setError(caught.message);
      } else if (
        linkOperation.current &&
        isAxiosError<{ error?: { details?: { reason?: string } } }>(caught) &&
        caught.response?.data.error?.details?.reason === "EMPTY_REPOSITORY"
      ) {
        setEmptyRepository(true);
      } else if (isAxiosError(caught) && caught.response?.data?.error?.details?.reason === "GITHUB_BINDING_OVERLAP") {
        setError(t(overlapMessage));
      } else {
        setPlan(undefined);
        setPendingDirection(undefined);
        const kind = classifyGithubFailure(caught);
        if (linkOperation.current) {
          setError(
            t(
              kind === "permission"
                ? "GitHub repository access denied. Check your GitHub permissions or private project export policy."
                : "Could not connect the repository. Check GitHub access and that the branch has an initial commit, then retry.",
            ),
          );
        } else if (kind === "rate_limit") {
          setError(
            t("GitHub's request limit has been reached. Wait before retrying. Existing drafts are retained."),
          );
        } else if (kind === "permission") {
          setError(
            t("GitHub permission denied or authorization expired. Check repository access or reconnect GitHub."),
          );
        } else {
          setError(
            t("Synchronization interrupted. Inspect again before retrying; source snapshots and remote commits are retained."),
          );
        }
      }
    } finally {
      pending.current = false;
      setBusy(false);
      setApplying(false);
      setLinking(false);
      linkOperation.current = false;
    }
  };

  const handleStartOAuth = async () => {
    if (busy || !connection.userId || !connection.status?.configured) return;
    setOauthBusy(true);
    setError("");
    setMessage("");
    try {
      await startGithubOAuth(
        connection.userId,
        `${window.location.pathname}${window.location.search}`,
        prepare,
      );
    } catch {
      setError(t("GitHub connection failed. Retry or reconnect; your manuscript is retained."));
    } finally {
      setOauthBusy(false);
    }
  };

  const handleDisconnectAccount = async () => {
    if (busy || !connection.userId) return;
    setOauthBusy(true);
    setError("");
    setMessage("");
    try {
      const value = await githubConnectionApi.disconnect(connection.userId);
      invalidate();
      connection.refresh();
      setConfirmDisconnectAccount(false);
      setView("main");
      setMessage(
        t(
          value.revoked
            ? "GitHub account disconnected. Your manuscript and repository data are retained."
            : "Local credentials removed. Revoke LumiGap in GitHub settings to finish removing upstream access.",
        ),
      );
    } catch {
      setError(t("GitHub connection failed. Retry or reconnect; your manuscript is retained."));
    } finally {
      setOauthBusy(false);
    }
  };

  const connectRepository = (initialize = false) => {
    if (
      !connection.connectedUser ||
      !validTarget ||
      targetLinked ||
      (replacingTarget && !confirmTarget)
    ) {
      return;
    }
    void run(async client => {
      linkOperation.current = true;
      setLinking(true);
      const [current, detail] = await Promise.all([
        manuscriptsApi.remote(project, manuscript),
        manuscriptsApi.detail(project, manuscript),
      ]);
      if (
        !detail.canWrite ||
        !detail.canManageGithub ||
        (current?.revision ?? 0) !== (binding?.revision ?? 0) ||
        abort.current?.signal.aborted
      ) {
        throw new Error("Connection changed");
      }
      if (initialize) {
        await githubConnectionApi.initializeRepository(connection.connectedUser!, {
          repository: repository.trim(),
          branch: branch.trim(),
          projectId: project,
        });
        setEmptyRepository(false);
      }
      const head = await client.head(branch.trim());
      if (abort.current?.signal.aborted) return;
      await manuscriptsApi.bindRemote(project, manuscript, {
        repository: repository.trim(),
        branch: branch.trim(),
        head: head.sha,
        baseline: [],
        isPrivate: head.private,
        direction: "LINK",
        expectedRevision: current?.revision ?? 0,
        expectedVersion: detail.version,
      });
      if (abort.current?.signal.aborted) return;
      setBinding({
        repository: repository.trim(),
        branch: branch.trim(),
        head: head.sha,
        baseline: [],
        revision: (current?.revision ?? 0) + 1,
        isPrivate: head.private,
      });
      setRepoPrivate(head.private);
      setEmptyRepository(false);
      setConfirmTarget(false);
      setChangingRepository(false);
      setView("main");
      setMessage(t("Repository connected. You can now receive or send source."));
      setHistoryRevision(value => value + 1);
      onChanged();
    });
  };

  const unlinkManuscript = async () => {
    if (busy || !canWrite || !binding) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const [current, detail] = await Promise.all([
        manuscriptsApi.remote(project, manuscript),
        manuscriptsApi.detail(project, manuscript),
      ]);
      if (!detail.canWrite || !detail.canManageGithub || !current || current.revision !== binding.revision) {
        throw new Error("Connection changed");
      }
      await manuscriptsApi.unbindRemote(project, manuscript, current.revision);
      setBinding(null);
      setRepository("");
      setBranch("main");
      setRepoPrivate(null);
      setSelectedRepoOption(undefined);
      setConfirmUnlink(false);
      setChangingRepository(false);
      setPlan(undefined);
      setPendingDirection(undefined);
      setConflictResult(undefined);
      setLastCommitUrl(undefined);
      setView("main");
      setMessage(t("Manuscript unlinked from GitHub. Files on both sides are preserved."));
      setHistoryRevision(value => value + 1);
      onChanged();
    } catch {
      setError(t("Could not unlink manuscript. Refresh and try again; your files are preserved."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const prepareComparison = async (client: ManuscriptGithubClient): Promise<Plan> => {
    if (!targetLinked || !connection.connectedUser) throw new Error("Connect repository first");
    const [currentBinding, source, head] = await Promise.all([
      manuscriptsApi.remote(project, manuscript),
      prepare(),
      client.head(branch.trim()),
    ]);
    setBinding(currentBinding);
    if (
      !currentBinding ||
      currentBinding.repository !== repository.trim() ||
      currentBinding.branch !== branch.trim()
    ) {
      throw new Error("Connect repository first");
    }
    if (currentBinding.scopeConflict) {
      setError(t(overlapMessage));
      const error = new Error("Overlapping GitHub binding");
      error.name = "HandledSyncError";
      throw error;
    }
    setRepoPrivate(head.private);
    const remote = (await client.pull(head, () => undefined, true)).files.filter(
      file => file.path !== "lumigap-version.json",
    );
    let changes = await planSync(currentBinding.baseline, source.files, remote);
    let base: RepositoryHead | undefined;
    if (changes.some(change => change.kind === "CONFLICT") && currentBinding.baseline.length) {
      try {
        base = await client.commonBase(head, currentBinding.head, currentBinding.baseline);
        if (base) {
          const paths = new Set(
            changes
              .filter(change => change.kind === "CONFLICT" && change.local && change.remote)
              .map(change => change.path),
          );
          const entries = base.entries.filter(
            entry =>
              paths.has(entry.path) &&
              (entry.size ?? Infinity) <= 128_000 &&
              /\.(tex|bib|txt|sty|cls|bst|csv|tsv|dat|tikz|pgf|ist|bbx|cbx|lbx|def|cfg|fd)$/.test(
                entry.path,
              ),
          );
          const original = (await client.pull({ ...base, entries }, () => undefined, true)).files;
          changes = await planSync(currentBinding.baseline, source.files, remote, original);
        }
      } catch {
        base = undefined;
      }
    }
    if (abort.current?.signal.aborted) throw new Error("Cancelled");
    requestKey.current = crypto.randomUUID();
    return { changes, head, source, remote, binding: currentBinding, base };
  };

  const startDirection = (direction: SyncDirection) => {
    setLastCommitUrl(undefined);
    void run(async client => {
      const prepared = await prepareComparison(client);
      if (direction === "push" && (!client.authenticated || !prepared.head.writable)) {
        const err = new Error("Write access required");
        err.name = "HandledSyncError";
        setError(t("This GitHub account has read-only access. Push requires Contents write permission."));
        throw err;
      }

      const hasDiffs = prepared.changes.some(change => change.kind !== "SAME");
      const independent = hasIndependentHistories(
        prepared.binding?.baseline ?? [],
        prepared.source.files,
        prepared.remote,
      );

      if (!hasDiffs && ((prepared.binding.head === prepared.head.sha && prepared.binding.baseline.length > 0) || !prepared.remote.length)) {
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setMessage(t("No new changes between LumiGap and GitHub."));
        return;
      }

      if (
        direction === "pull" &&
        !independent &&
        hasDiffs &&
        prepared.binding.head === prepared.head.sha &&
        prepared.changes.every(change => change.kind === "SAME" || change.kind === "LOCAL")
      ) {
        const localChanges = prepared.changes.filter(change => change.kind === "LOCAL");
        const listedFiles = localChanges.slice(0, 2).map(change => change.path).join(", ");
        const fileListSummary = localChanges.length > 2
          ? `${listedFiles}, +${localChanges.length - 2}`
          : listedFiles;
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setMessage(
          language === "vi"
            ? `GitHub chưa có thay đổi mới. LumiGap hiện có ${localChanges.length} tệp đã chỉnh sửa (${fileListSummary}) được giữ nguyên; bấm Gửi thay đổi lên GitHub để đẩy lên.`
            : `No new changes on GitHub. ${localChanges.length} edited ${localChanges.length === 1 ? "file" : "files"} on LumiGap (${fileListSummary}) kept; use Send changes to GitHub to upload.`,
        );
        return;
      }

      setPlan(prepared);
      setPendingDirection(direction);
      setChoices({});
      setReplacementMain("");
      setDiffFile(null);
      setConfirmConflict(false);
      setView("preview");
    });
  };

  const confirmApply = () => {
    if (!plan || !pendingDirection || !syncMainFile) return;
    const currentPlan = plan;
    const direction = pendingDirection;
    const selectedChoices = { ...choices };

    void run(async client => {
      // Re-flush and verify local source matches the previewed plan.
      const latest = await prepare();
      const stripMeta = (files: RepositoryFile[]) =>
        files.filter(file => file.path !== "lumigap-version.json");
      const latestFiles = stripMeta(latest.files);
      const comparedFiles = stripMeta(currentPlan.source.files);
      const localChanged =
        latest.sourceVersion !== currentPlan.source.sourceVersion ||
        latest.mainFile !== currentPlan.source.mainFile ||
        latestFiles.length !== comparedFiles.length ||
        latestFiles.some(
          file =>
            !comparedFiles.some(
              previous => previous.path === file.path && previous.content === file.content,
            ),
        );

      if (localChanged) {
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setError(
          t("Manuscript changed after preview. Start Receive or Send again to inspect the latest version."),
        );
        const err = new Error("Stale source");
        err.name = "HandledSyncError";
        throw err;
      }

      if (direction === "push" && (!client.authenticated || !currentPlan.head.writable)) {
        setError(t("This GitHub account has read-only access. Push requires Contents write permission."));
        const err = new Error("Read-only");
        err.name = "HandledSyncError";
        throw err;
      }

      setApplying(true);

      const files = mergedFiles(currentPlan.changes, selectedChoices);
      const [currentDetail, latestHead, currentBinding] = await Promise.all([
        manuscriptsApi.detail(project, manuscript),
        client.head(branch.trim()),
        manuscriptsApi.remote(project, manuscript),
      ]);

      if (!currentDetail.canWrite || !currentDetail.canManageGithub) {
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setError(t("You no longer have permission to synchronize this manuscript with GitHub."));
        const err = new Error("Permission revoked");
        err.name = "HandledSyncError";
        throw err;
      }

      const stale =
        currentDetail.version !== currentPlan.source.sourceVersion ||
        latestHead.sha !== currentPlan.head.sha ||
        (currentBinding?.revision ?? 0) !== (currentPlan.binding?.revision ?? 0) ||
        !currentBinding ||
        currentBinding.scopeConflict ||
        currentBinding.repository !== repository.trim() ||
        currentBinding.branch !== branch.trim();

      if (stale) {
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setError(
          t("Data changed on LumiGap or GitHub after preview. Start Receive or Send again to review the latest state."),
        );
        const err = new Error("Stale comparison");
        err.name = "HandledSyncError";
        throw err;
      }

      // First sync of already identical sources: record baseline without modifying files or creating a commit.
      if (!currentPlan.changes.some(change => change.kind !== "SAME")) {
        if (currentPlan.remote.length && (!currentBinding.baseline.length || currentBinding.head !== currentPlan.head.sha)) {
          const baseline = await fingerprints(currentPlan.remote);
          await manuscriptsApi.bindRemote(project, manuscript, {
            repository: repository.trim(),
            branch: branch.trim(),
            head: currentPlan.head.sha,
            baseline,
            isPrivate: currentPlan.head.private,
            direction: direction === "pull" ? "PULL" : "PUSH",
            expectedRevision: currentBinding.revision,
            expectedVersion: currentPlan.source.sourceVersion,
          });
          setBinding({
            ...currentBinding,
            head: currentPlan.head.sha,
            baseline,
            revision: currentBinding.revision + 1,
            isPrivate: currentPlan.head.private,
          });
          setHistoryRevision(value => value + 1);
        }
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setMessage(t("Both sides are identical."));
        return;
      }

      const localNeedsUpdate = currentPlan.changes.some(
        change =>
          change.kind === "REMOTE" ||
          change.kind === "MERGED" ||
          (change.kind === "CONFLICT" && selectedChoices[change.path] === "REMOTE"),
      );

      let head = currentPlan.head.sha;
      let baseline = await fingerprints(currentPlan.remote);
      let version = currentPlan.source.sourceVersion;
      let localApplied = false;
      let pushedUrl: string | undefined;

      try {
        const changed = direction === "push" ? await client.changes(currentPlan.head, files) : [];
        const deleted = direction === "push"
          ? currentPlan.remote.filter(file => !files.some(keep => keep.path === file.path)).map(file => file.path)
          : [];
        const hasPushChanges = changed.length > 0 || deleted.length > 0;
        if (localNeedsUpdate || hasPushChanges) {
          const backup = await prepare(true);
          if (backup.sourceVersion !== version) throw new Error("Source changed while preparing the recovery snapshot");
        }
        if (localNeedsUpdate) {
          const applied = await manuscriptsApi.syncSource(
            project,
            manuscript,
            { files },
            syncMainFile,
            version,
            requestKey.current,
            { head: currentPlan.head.sha, revision: currentBinding.revision },
          );
          localApplied = applied.version !== version;
          version = applied.version;
        }

        if (direction === "push") {
          if (hasPushChanges) {
            const url = await client.push(
              currentPlan.head,
              changed,
              branch.trim(),
              "Synchronize manuscript from LumiGap",
              () => undefined,
              true,
              deleted,
              { manuscriptId: manuscript, bindingRevision: currentBinding.revision, sourceVersion: version },
            );
            pushedUrl = url;
            head = url.split("/").at(-1)!;
          }
          baseline = await fingerprints(files);
        }

        await manuscriptsApi.bindRemote(project, manuscript, {
          repository: repository.trim(),
          branch: branch.trim(),
          head,
          baseline,
          isPrivate: currentPlan.head.private,
          direction: direction === "pull" ? "PULL" : "PUSH",
          expectedRevision: currentBinding.revision,
          expectedVersion: version,
        });
      } catch (stageError) {
        if (localApplied) onChanged();
        setPlan(undefined);
        setPendingDirection(undefined);
        setView("main");
        setHistoryRevision(value => value + 1);
        const failKind = classifyGithubFailure(stageError);

        if (pushedUrl) {
          setLastCommitUrl(pushedUrl);
          setError(
            t(
              "Changes were saved in LumiGap and committed to GitHub, but recording the sync baseline failed. Retry to refresh sync status; no data was lost.",
            ),
          );
        } else if (localApplied && direction === "push") {
          setError(
            t(
              failKind === "protected"
                ? "Merged changes were saved in LumiGap (a recovery snapshot is preserved), but GitHub rejected the push because the branch is protected or changed. Check branch rules and try Send again."
                : failKind === "permission"
                  ? "Merged changes were saved in LumiGap (a recovery snapshot is preserved), but GitHub denied push permission. Check repository access and try Send again."
                  : "Merged changes were saved in LumiGap (a recovery snapshot is preserved), but sending to GitHub failed. Try Send again after checking GitHub.",
            ),
          );
        } else if (localApplied && direction === "pull") {
          setError(
            t(
              "Changes were applied to LumiGap (a recovery snapshot is preserved), but updating the sync record failed. Try Receive again to refresh sync status.",
            ),
          );
        } else if (direction === "push" && failKind === "protected") {
          setError(
            t("GitHub rejected the push because the branch is protected or has new commits. Try Send again to inspect the latest branch."),
          );
        } else if (failKind === "permission") {
          setError(
            t("GitHub denied access. Check your repository permissions or private project export policy, then retry."),
          );
        } else {
          setError(
            t("Synchronization interrupted. Inspect again before retrying; source snapshots and remote commits are retained."),
          );
        }
        const handled = new Error("Partial or handled failure");
        handled.name = "HandledSyncError";
        throw handled;
      }

      setBinding({
        ...currentBinding,
        head,
        baseline,
        revision: currentBinding.revision + 1,
        isPrivate: currentPlan.head.private,
      });
      setPlan(undefined);
      setPendingDirection(undefined);
      setView("main");
      if (pushedUrl) setLastCommitUrl(pushedUrl);
      if (direction === "pull") {
        setMessage(t(localApplied ? "Remote changes applied. Compile to verify the merged manuscript." : "Received GitHub status and kept the selected LumiGap source."));
      } else if (pushedUrl) {
        setMessage(t(localApplied ? "Merged source saved locally and pushed to GitHub." : "Changes sent to GitHub."));
      } else {
        setMessage(t(localApplied ? "Merged source saved in LumiGap. GitHub already has these changes." : "GitHub is already up to date."));
      }
      if (localApplied) onChanged();
      setHistoryRevision(value => value + 1);
    });
  };

  const createConflictBranch = () => {
    if (!plan?.base || !confirmConflict) return;
    const currentPlan = plan;
    void run(async client => {
      if (!client.authenticated || !currentPlan.head.writable) return;
      const [current, currentBinding, head] = await Promise.all([
        manuscriptsApi.detail(project, manuscript),
        manuscriptsApi.remote(project, manuscript),
        client.head(branch.trim()),
      ]);
      if (
        !current.canWrite ||
        !current.canManageGithub ||
        current.version !== currentPlan.source.sourceVersion ||
        head.sha !== currentPlan.head.sha ||
        !currentBinding || currentBinding.scopeConflict ||
        currentBinding.revision !== currentPlan.binding?.revision ||
        currentBinding.repository !== repository.trim() ||
        currentBinding.branch !== branch.trim() ||
        abort.current?.signal.aborted
      ) {
        throw new Error("Source or connection changed");
      }
      setApplying(true);
      const backup = await prepare(true);
      if (backup.sourceVersion !== currentPlan.source.sourceVersion) throw new Error("Source changed while preparing the recovery snapshot");
      const result = await client.createConflictBranch(
        currentPlan.base!,
        currentPlan.source.files,
        currentBinding.branch,
      );
      setPlan(undefined);
      setPendingDirection(undefined);
      setConfirmConflict(false);
      setConflictResult(result);
      setView("main");
      setHistoryRevision(value => value + 1);
    });
  };

  const conflicts = plan?.changes.filter(change => change.kind === "CONFLICT") ?? [];
  const nonConflictChanges =
    plan?.changes.filter(change => change.kind !== "SAME" && change.kind !== "CONFLICT") ?? [];
  const isUnbaselined = Boolean(
    plan &&
      hasIndependentHistories(
        plan.binding?.repository === repository.trim() && plan.binding.branch === branch.trim()
          ? plan.binding.baseline
          : [],
        plan.source.files,
        plan.remote,
      ),
  );
  const needsConflictResolution = conflicts.length > 0 || isUnbaselined;
  const unresolvedCount = conflicts.filter(change => !choices[change.path]).length;
  const mainCandidates = plan && !unresolvedCount
    ? mergedFiles(plan.changes, choices).filter(file => /\.tex$/i.test(file.path)).map(file => file.path)
    : [];
  const originalMainRetained = Boolean(plan && mainCandidates.includes(plan.source.mainFile));
  const syncMainFile = originalMainRetained ? plan?.source.mainFile : mainCandidates.includes(replacementMain) ? replacementMain : undefined;
  const localWillUpdate = Boolean(
    plan?.changes.some(
      change =>
        change.kind === "REMOTE" ||
        change.kind === "MERGED" ||
        (change.kind === "CONFLICT" && choices[change.path] === "REMOTE"),
    ),
  );
  const previewDelta =
    plan && pendingDirection ? computeDeltaCounts(plan.changes, pendingDirection, choices) : null;
  const confirmBlocked =
    busy ||
    !canWrite ||
    unresolvedCount > 0 ||
    !syncMainFile ||
    (pendingDirection === "push" && plan?.head.writable === false);

  const selectedPrivacy =
    repoPrivate !== null
      ? repoPrivate
      : typeof binding?.isPrivate === "boolean"
        ? binding.isPrivate
        : null;

  const isStateA = canWrite && !binding && !connection.connectedUser;
  const isStateB = canWrite && !binding && Boolean(connection.connectedUser);
  const isStateC = Boolean(binding);

  const handleBackToMain = () => {
    if (busy) return;
    if (view === "settings" && binding && !targetLinked) {
      setRepository(binding.repository);
      setBranch(binding.branch);
      invalidate();
    }
    if (view === "preview") {
      setPlan(undefined);
      setPendingDirection(undefined);
      setChoices({});
      setDiffFile(null);
      setConfirmConflict(false);
    }
    setChangingRepository(false);
    setConfirmUnlink(false);
    setConfirmDisconnectAccount(false);
    setError("");
    setView("main");
  };

  const renderHeader = () => {
    if (visibleView !== "main") {
      const title =
        visibleView === "settings"
          ? t("GitHub settings")
          : visibleView === "history"
            ? t("Synchronization history")
            : needsConflictResolution
              ? t("Choose content to keep")
              : t("Preview changes");
      return (
        <header className="writing-gh-header">
          <div className="writing-gh-header-left">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("Back")}
              disabled={busy}
              onClick={handleBackToMain}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <h2 className="writing-gh-title">{title}</h2>
          </div>
          {onClose ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("Close")}
              disabled={busy}
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </header>
      );
    }

    return (
      <header className="writing-gh-header">
        <div className="writing-gh-header-left">
          <Github className="h-5 w-5 shrink-0" aria-hidden="true" />
          <h2 className="writing-gh-title">GitHub</h2>
        </div>
        <div className="writing-gh-header-right">
          {canWrite && (isStateC || isStateB) ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("GitHub settings")}
              title={t("GitHub settings")}
              disabled={busy || loading}
              onClick={() => {
                setError("");
                setMessage("");
                setView("settings");
              }}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
          {onClose ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("Close")}
              disabled={busy}
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </header>
    );
  };

  return (
    <section className="writing-gh-workspace" aria-label={t("GitHub synchronization")}>
      {renderHeader()}

      <div className="writing-gh-body">
        {loading ? (
          <p role="status" className="writing-gh-muted">
            {t("Loading remote repository…")}
          </p>
        ) : loadFailed ? (
          <div role="alert" className="writing-gh-stack">
            <p className="writing-error">{t("Could not load the remote connection.")}</p>
            <div>
              <Button size="sm" variant="outline" onClick={() => setLoadRevision(v => v + 1)}>
                {t("Try again")}
              </Button>
            </div>
          </div>
        ) : visibleView === "main" ? (
          <>
            {/* STATE A: Not connected & not linked (Owner) */}
            {isStateA ? (
              <div className="writing-gh-empty-connect">
                <div className="writing-gh-empty-icon" aria-hidden="true">
                  <Github className="h-7 w-7" />
                </div>
                <h3>{t("Connect manuscript to GitHub")}</h3>
                <p className="writing-gh-muted">
                  {t("Save and exchange manuscript source between LumiGap and GitHub.")}
                </p>
                {!connection.status && !connection.error ? (
                  <p role="status" className="writing-small">
                    {t("Checking GitHub connection…")}
                  </p>
                ) : null}
                {connection.error ? (
                  <div className="writing-gh-stack">
                    <p role="alert" className="writing-error">
                      {t("Could not load GitHub connection.")}
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={connection.refresh}>
                      {t("Try again")}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    className="writing-gh-primary-action"
                    disabled={busy || !connection.status?.configured}
                    onClick={() => void handleStartOAuth()}
                  >
                    <Github className="h-4 w-4" aria-hidden="true" />
                    <span>{t("Connect GitHub")}</span>
                  </Button>
                )}
                {connection.status && !connection.status.configured ? (
                  <p className="writing-small">
                    {t("GitHub connection is not configured. Ask the administrator to register the GitHub App.")}
                  </p>
                ) : null}
                <p className="writing-gh-note">
                  {t("Not required to use the editor.")}
                </p>
              </div>
            ) : null}

            {/* STATE B: Connected, not yet linked (Owner) */}
            {isStateB ? (
              <div className="writing-gh-stack">
                <div className="writing-gh-connected-line">
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>
                    {t("Connected to GitHub")}
                    {connection.status?.login ? ` · @${connection.status.login}` : ""}
                  </span>
                </div>

                <fieldset disabled={busy} className="writing-gh-fieldset">
                  <GithubConnectionFields
                    connection={connection}
                    repository={repository}
                    branch={branch}
                    disabled={busy}
                    showAccountSection={false}
                    showRepositories
                    showBranchSelector
                    projectId={project}
                    beforeConnect={prepare}
                    onBusyChange={setConnectionBusy}
                    onCredentialChange={invalidate}
                    onRepository={value => {
                      setRepository(value);
                      invalidate();
                    }}
                    onBranch={value => {
                      setBranch(value);
                      invalidate();
                    }}
                    onRepositoryOption={setSelectedRepoOption}
                  />

                  {selectedRepoOption ? (
                    <p className="writing-small">
                      {t(
                        selectedRepoOption.private
                          ? "Private repository"
                          : "Public repository",
                      )}
                      {!selectedRepoOption.writable ? ` · ${t("Read only")}` : ""}
                    </p>
                  ) : null}

                  {emptyRepository ? (
                    <div className="writing-gh-callout" role="status">
                      <p className="writing-small">
                        {t(
                          "This repository has no commits yet. Initialize a README on GitHub and connect it. Manuscript files will not be uploaded.",
                        )}
                      </p>
                      <div className="writing-actions">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || !validTarget}
                          onClick={() => connectRepository(true)}
                        >
                          {t(linking ? "Connecting repository…" : "Initialize README and connect")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy || !validTarget}
                          onClick={() => connectRepository(false)}
                        >
                          {t("Check repository again")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      className="writing-gh-primary-action"
                      disabled={busy || !validTarget}
                      onClick={() => connectRepository(false)}
                    >
                      {t(linking ? "Connecting repository…" : "Link manuscript")}
                    </Button>
                  )}

                  <p className="writing-gh-note">
                    {t("Linking does not overwrite or send source automatically.")}
                  </p>
                </fieldset>

                {history.length > 0 ? (
                  <>
                    <hr className="writing-gh-divider" />
                    <button
                      type="button"
                      className="writing-gh-history-link"
                      disabled={busy}
                      onClick={() => setView("history")}
                    >
                      <span className="writing-gh-history-link-left">
                        <History className="h-4 w-4" aria-hidden="true" />
                        <span>{t("Synchronization history")}</span>
                      </span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* Non-owner & Unlinked */}
            {!canWrite && !binding ? (
              <div className="writing-gh-stack">
                <p className="writing-gh-muted">
                  {t("This manuscript is not linked to a GitHub repository.")}
                </p>
                <p className="writing-small">
                  {t(
                    "Only the project owner can create, connect, replace and synchronize repositories. You can continue writing in LumiGap.",
                  )}
                </p>
                {history.length > 0 ? (
                  <>
                    <hr className="writing-gh-divider" />
                    <button
                      type="button"
                      className="writing-gh-history-link"
                      onClick={() => setView("history")}
                    >
                      <span className="writing-gh-history-link-left">
                        <History className="h-4 w-4" aria-hidden="true" />
                        <span>{t("Synchronization history")}</span>
                      </span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* STATE C: Linked (Owner & Read-only/Member) */}
            {isStateC && binding ? (
              <div className="writing-gh-stack">
                <div className="writing-gh-linked-summary">
                  <div className="writing-gh-linked-status">
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>{t("Linked")}</span>
                  </div>
                  <div className="writing-gh-repo-name">{binding.repository}</div>
                  <div className="writing-gh-repo-meta">
                    <span>{binding.branch}</span>
                    {selectedPrivacy !== null ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t(selectedPrivacy ? "Private repository" : "Public repository")}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>

                <hr className="writing-gh-divider" />

                {canWrite ? (
                  binding.scopeConflict ? (
                    <p role="alert" className="writing-small writing-error">{t(overlapMessage)}</p>
                  ) : connection.connectedUser ? (
                    <div className="writing-gh-sync-actions">
                      <Button
                        type="button"
                        variant="outline"
                        className="writing-gh-sync-btn"
                        disabled={busy}
                        onClick={() => startDirection("pull")}
                      >
                        <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                        <span>{t("Receive changes from GitHub")}</span>
                      </Button>
                      <Button
                        type="button"
                        className="writing-gh-sync-btn"
                        disabled={busy}
                        onClick={() => startDirection("push")}
                      >
                        <ArrowUpFromLine className="h-4 w-4" aria-hidden="true" />
                        <span>{t("Send changes to GitHub")}</span>
                      </Button>
                    </div>
                  ) : !connection.status && !connection.error ? (
                    <p role="status" className="writing-small">
                      {t("Checking GitHub connection…")}
                    </p>
                  ) : (
                    <div className="writing-gh-stack">
                      <p className="writing-small">
                        {t("Connect your GitHub account to receive or send changes.")}
                      </p>
                      <Button
                        type="button"
                        className="writing-gh-primary-action"
                        disabled={busy || !connection.status?.configured}
                        onClick={() => void handleStartOAuth()}
                      >
                        <Github className="h-4 w-4" aria-hidden="true" />
                        <span>{t("Connect GitHub")}</span>
                      </Button>
                    </div>
                  )
                ) : (
                  <p className="writing-small">
                    {t(
                      "Only the project owner can create, connect, replace and synchronize repositories. You can continue writing in LumiGap.",
                    )}
                  </p>
                )}

                {conflictResult &&
                binding.repository === conflictResult.repository &&
                binding.branch === conflictResult.target ? (
                  <section className="writing-gh-callout" role="status">
                    <p className="font-medium text-sm">{t("Created conflict branch on GitHub")}</p>
                    <code className="text-xs">{conflictResult.branch}</code>
                    <p className="writing-small">
                      {t(
                        "The connected branch is unchanged. Resolve conflicts in a pull request, merge it into the connected branch, then compare again in LumiGap.",
                      )}
                    </p>
                    <div className="writing-actions">
                      <a
                        href={conflictResult.compareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="writing-gh-ext-link"
                      >
                        <span>{t("Open a pull request on GitHub")}</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                      <a
                        href={conflictResult.commitUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="writing-gh-ext-link"
                      >
                        <span>{t("View saved commit")}</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </section>
                ) : null}

                {lastCommitUrl ? (
                  <a
                    href={lastCommitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="writing-gh-ext-link"
                  >
                    <span>{t("Open GitHub commit")}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}

                <hr className="writing-gh-divider" />

                <button
                  type="button"
                  className="writing-gh-history-link"
                  disabled={busy}
                  onClick={() => setView("history")}
                >
                  <span className="writing-gh-history-link-left">
                    <History className="h-4 w-4" aria-hidden="true" />
                    <span>{t("Synchronization history")}</span>
                  </span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </>
        ) : visibleView === "preview" && plan && pendingDirection ? (
          <div className="writing-gh-stack">
            {/* Operation impact summary */}
            <div className="writing-gh-preview-summary">
              <p className="writing-gh-impact">
                {pendingDirection === "pull"
                  ? localWillUpdate || conflicts.length > 0
                    ? t("Receive changes: apply merged changes to LumiGap without pushing to GitHub.")
                    : t("Confirm the reviewed GitHub version. Your LumiGap source stays as it is.")
                  : localWillUpdate || conflicts.length > 0
                    ? t("Send changes: save the merged result in LumiGap (including GitHub changes) and send it to GitHub.")
                    : t("Send changes: send your LumiGap changes to GitHub.")}
              </p>

              {!plan.head.private && pendingDirection === "push" ? (
                <p role="alert" className="writing-small writing-error">
                  {t("Public GitHub repository: exported source will be public")}
                </p>
              ) : null}

              {!plan.remote.length ? (
                <p className="writing-small">
                  {t(
                    "This repository has no manuscript source yet. Send the saved LumiGap files to add them to GitHub.",
                  )}
                </p>
              ) : null}

              {isUnbaselined ? (
                <p role="alert" className="writing-small writing-error">
                  <strong>{t("Independent histories detected")}</strong>:{" "}
                  {t(
                    "No common baseline is available. Review each file and choose a version for every conflict before the first synchronization.",
                  )}
                </p>
              ) : null}

              {previewDelta && (previewDelta.added || previewDelta.modified || previewDelta.deleted) ? (
                <div className="writing-gh-delta-row" aria-live="polite">
                  {previewDelta.added ? (
                    <span>{t("{{count}} added", { count: previewDelta.added })}</span>
                  ) : null}
                  {previewDelta.modified ? (
                    <span>{t("{{count}} modified", { count: previewDelta.modified })}</span>
                  ) : null}
                  {previewDelta.deleted ? (
                    <span>{t("{{count}} deleted", { count: previewDelta.deleted })}</span>
                  ) : null}
                </div>
              ) : null}

              <div className="writing-gh-side-summary" aria-live="polite">
                {(
                  [
                    { kind: "LOCAL", label: "Changed in LumiGap" },
                    { kind: "REMOTE", label: "Changed on GitHub" },
                    { kind: "MERGED", label: "Automatically merged" },
                    { kind: "CONFLICT", label: "Conflict" },
                  ] as const
                ).map(item => {
                  const count = plan.changes.filter(change => change.kind === item.kind).length;
                  return count ? (
                    <span key={item.kind}>
                      {t(item.label)}: {count}
                    </span>
                  ) : null;
                })}
              </div>
            </div>

            {!plan.changes.some(change => change.kind !== "SAME") ? (
              <p className="writing-small">
                {t("Both sides are identical. Confirm to record the shared sync baseline without creating a commit.")}
              </p>
            ) : null}

            {/* Conflict files — explicit choice required per file, no default */}
            {conflicts.length > 0 ? (
              <div className="writing-gh-file-list" aria-label={t("Choose content to keep")}>
                {conflicts.map(change => {
                  const selected = choices[change.path];
                  return (
                    <div key={change.path} className="writing-gh-conflict-item">
                      <div className="writing-gh-file-row">
                        <code className="writing-gh-file-path">{change.path}</code>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setDiffFile(current => (current === change.path ? null : change.path))
                          }
                        >
                          {t(diffFile === change.path ? "Hide diff" : "View diff")}
                        </Button>
                      </div>

                      <div
                        className="writing-gh-choice-group"
                        role="radiogroup"
                        aria-label={`${t("Keep version")} ${change.path}`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected === "LOCAL"}
                          className={`writing-gh-choice-btn ${selected === "LOCAL" ? "is-selected" : ""}`}
                          disabled={busy}
                          onClick={() =>
                            setChoices(current => ({ ...current, [change.path]: "LOCAL" }))
                          }
                        >
                          <span>{t("Content on LumiGap")}</span>
                          {!change.local ? (
                            <span className="writing-small">({t("Deleted")})</span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected === "REMOTE"}
                          className={`writing-gh-choice-btn ${selected === "REMOTE" ? "is-selected" : ""}`}
                          disabled={busy}
                          onClick={() =>
                            setChoices(current => ({ ...current, [change.path]: "REMOTE" }))
                          }
                        >
                          <span>{t("Content on GitHub")}</span>
                          {!change.remote ? (
                            <span className="writing-small">({t("Deleted")})</span>
                          ) : null}
                        </button>
                      </div>

                      {diffFile === change.path ? <GithubSourceDiff change={change} /> : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Non-conflict changed files */}
            {nonConflictChanges.length > 0 ? (
              <div className="writing-gh-file-list">
                {nonConflictChanges.map(change => (
                  <div key={change.path} className="writing-gh-change-block">
                    <div className="writing-gh-file-row">
                      <div className="writing-gh-file-meta">
                        <code className="writing-gh-file-path">{change.path}</code>
                        <span className="writing-small">
                          {t(
                            change.kind === "MERGED"
                              ? "Automatically merged"
                              : change.kind === "REMOTE"
                                ? "Changed on GitHub"
                                : "Changed in LumiGap",
                          )}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setDiffFile(current => (current === change.path ? null : change.path))
                        }
                      >
                        {t(diffFile === change.path ? "Hide diff" : "View diff")}
                      </Button>
                    </div>
                    {diffFile === change.path ? <GithubSourceDiff change={change} /> : null}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Advanced conflict resolution (kept out of main screen) */}
            {conflicts.length > 0 ? (
              <details className="writing-gh-advanced">
                <summary>{t("Advanced options")}</summary>
                <div className="writing-gh-advanced-body">
                  <p className="font-medium text-sm">{t("Resolve conflicts on GitHub")}</p>
                  <p className="writing-small">
                    {t(
                      "Save the LumiGap version on a separate branch, then open a pull request and resolve conflicts on GitHub.",
                    )}
                  </p>
                  {!plan.base ? (
                    <p className="writing-small">
                      {t(
                        "The common commit could not be verified. Choose file versions above; a conflict branch is unavailable.",
                      )}
                    </p>
                  ) : confirmConflict ? (
                    <div className="writing-github-confirm">
                      <p className="writing-small">
                        {t(
                          "This sends the saved LumiGap source to a new GitHub branch. The connected branch and LumiGap source stay unchanged.",
                        )}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setConfirmConflict(false)}
                      >
                        {t("Cancel")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void createConflictBranch()}
                      >
                        {t("Confirm and create branch")}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || !connection.connectedUser || !plan.head.writable}
                      onClick={() => setConfirmConflict(true)}
                    >
                      <GitFork className="h-4 w-4" aria-hidden="true" />
                      <span>{t("Create conflict branch")}</span>
                    </Button>
                  )}
                </div>
              </details>
            ) : null}

            {!plan.head.writable && pendingDirection === "push" ? (
              <p role="alert" className="writing-error">
                {t("This GitHub account has read-only access. Push requires Contents write permission.")}
              </p>
            ) : null}

            {unresolvedCount > 0 ? (
              <p className="writing-small">
                {t("Choose a version for every conflict before synchronizing.")}
              </p>
            ) : null}

            {!unresolvedCount && !originalMainRetained && (mainCandidates.length ? (
              <label className="mc-select-label">
                <span>{t("Choose a new main LaTeX file")}</span>
                <select value={syncMainFile ?? ""} onChange={event => setReplacementMain(event.target.value)}>
                  <option value="">{t("Select a LaTeX file")}</option>
                  {mainCandidates.map(path => <option key={path} value={path}>{path}</option>)}
                </select>
              </label>
            ) : (
              <p role="alert" className="writing-small writing-error">{t("The merged manuscript needs at least one LaTeX file.")}</p>
            ))}

            <hr className="writing-gh-divider" />

            <div className="writing-gh-footer-actions">
              <Button type="button" variant="outline" disabled={busy} onClick={handleBackToMain}>
                {t("Cancel")}
              </Button>
              <Button type="button" disabled={confirmBlocked} onClick={confirmApply}>
                {t(
                  pendingDirection === "pull"
                    ? "Confirm receive"
                    : "Confirm send",
                )}
              </Button>
            </div>
          </div>
        ) : visibleView === "settings" && canWrite ? (
          <div className="writing-gh-stack">
            {/* GitHub Account Section */}
            <div className="writing-gh-settings-group">
              <h3 className="writing-gh-section-label">{t("GitHub account")}</h3>
              {connection.status?.connected ? (
                <>
                  <p className="writing-gh-account-id">@{connection.status.login}</p>
                  <div className="writing-actions">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || !connection.status.configured}
                      onClick={() => void handleStartOAuth()}
                    >
                      {t("Reconnect GitHub")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDisconnectAccount(v => !v);
                        setConfirmUnlink(false);
                      }}
                    >
                      {t("Disconnect GitHub account")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="writing-small">{t("Not connected to GitHub.")}</p>
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || !connection.status?.configured}
                      onClick={() => void handleStartOAuth()}
                    >
                      {t("Connect GitHub")}
                    </Button>
                  </div>
                </>
              )}

              {confirmDisconnectAccount ? (
                <div className="writing-github-confirm">
                  <p className="writing-small">
                    {t(
                      "Disconnect your GitHub account from LumiGap? Your manuscript link, LumiGap files, and GitHub repositories are preserved.",
                    )}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleDisconnectAccount()}
                  >
                    {t("Confirm disconnect")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setConfirmDisconnectAccount(false)}
                  >
                    {t("Cancel")}
                  </Button>
                </div>
              ) : null}
            </div>

            {binding ? (
              <>
                <hr className="writing-gh-divider" />

                {/* Linked Repository Section */}
                <div className="writing-gh-settings-group">
                  <h3 className="writing-gh-section-label">{t("Linked repository")}</h3>
                  <div className="writing-gh-repo-name">{binding.repository}</div>
                  <div className="writing-gh-repo-meta">
                    <span>{binding.branch}</span>
                    {selectedPrivacy !== null ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t(selectedPrivacy ? "Private repository" : "Public repository")}
                        </span>
                      </>
                    ) : null}
                  </div>

                  {!changingRepository ? (
                    <div className="writing-actions">
                      {connection.connectedUser ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setChangingRepository(true);
                            setConfirmUnlink(false);
                          }}
                        >
                          {t("Change repository")}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setConfirmUnlink(v => !v);
                          setConfirmDisconnectAccount(false);
                        }}
                      >
                        {t("Unlink manuscript")}
                      </Button>
                    </div>
                  ) : (
                    <fieldset disabled={busy} className="writing-gh-fieldset">
                      <GithubConnectionFields
                        connection={connection}
                        repository={repository}
                        branch={branch}
                        disabled={busy}
                        showAccountSection={false}
                        showRepositories
                        showBranchSelector
                        projectId={project}
                        beforeConnect={prepare}
                        onBusyChange={setConnectionBusy}
                        onCredentialChange={invalidate}
                        onRepository={value => {
                          setRepository(value);
                          invalidate();
                        }}
                        onBranch={value => {
                          setBranch(value);
                          invalidate();
                        }}
                        onRepositoryOption={setSelectedRepoOption}
                      />

                      {replacingTarget ? (
                        <label className="writing-checkbox writing-github-target">
                          <input
                            type="checkbox"
                            checked={confirmTarget}
                            onChange={event => setConfirmTarget(event.target.checked)}
                          />
                          {t(
                            "I confirm changing the shared repository or branch for this manuscript.",
                          )}
                        </label>
                      ) : null}

                      {emptyRepository ? (
                        <div className="writing-gh-callout" role="status">
                          <p className="writing-small">
                            {t(
                              "This repository has no commits yet. Initialize a README on GitHub and connect it. Manuscript files will not be uploaded.",
                            )}
                          </p>
                          <div className="writing-actions">
                            <Button
                              type="button"
                              size="sm"
                              disabled={
                                busy || !validTarget || (replacingTarget && !confirmTarget)
                              }
                              onClick={() => connectRepository(true)}
                            >
                              {t(
                                linking
                                  ? "Connecting repository…"
                                  : "Initialize README and connect",
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={
                                busy || !validTarget || (replacingTarget && !confirmTarget)
                              }
                              onClick={() => connectRepository(false)}
                            >
                              {t("Check repository again")}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="writing-actions">
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              busy ||
                              !validTarget ||
                              targetLinked ||
                              (replacingTarget && !confirmTarget)
                            }
                            onClick={() => connectRepository(false)}
                          >
                            {t(linking ? "Connecting repository…" : "Change connected repository")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => {
                              setRepository(binding.repository);
                              setBranch(binding.branch);
                              setChangingRepository(false);
                              invalidate();
                            }}
                          >
                            {t("Cancel repository change")}
                          </Button>
                        </div>
                      )}
                    </fieldset>
                  )}

                  {confirmUnlink ? (
                    <div className="writing-github-confirm">
                      <p className="writing-small">
                        {t(
                          "Unlink this manuscript from GitHub? Your GitHub account stays connected and files on both LumiGap and GitHub are preserved.",
                        )}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void unlinkManuscript()}
                      >
                        {t("Confirm unlink")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirmUnlink(false)}
                      >
                        {t("Cancel")}
                      </Button>
                    </div>
                  ) : null}
                </div>

                <details className="writing-gh-advanced">
                  <summary>{t("Technical details")}</summary>
                  <div className="writing-gh-advanced-body writing-small">
                    <p>
                      {t(binding.baseline.length ? "Last synchronized commit" : "Repository commit")}:{" "}
                      <a
                        href={`https://github.com/${binding.repository}/commit/${binding.head}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <code>{binding.head.slice(0, 7)}</code>
                      </a>
                    </p>
                    <p>
                      {t("Baseline files")}: {binding.baseline.length} · {t("Binding revision")}:{" "}
                      {binding.revision}
                    </p>
                  </div>
                </details>
              </>
            ) : null}
          </div>
        ) : visibleView === "history" ? (
          <section className="writing-gh-stack" aria-label={t("Synchronization history")}>
            {historyLoading ? (
              <p role="status" className="writing-gh-muted">
                {t("Loading synchronization history…")}
              </p>
            ) : historyFailed ? (
              <div role="alert" className="writing-gh-stack">
                <p className="writing-error">{t("Could not load synchronization history.")}</p>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setHistoryRevision(value => value + 1)}
                  >
                    {t("Try again")}
                  </Button>
                </div>
              </div>
            ) : !history.length ? (
              <p className="writing-gh-muted">{t("No synchronization events recorded yet.")}</p>
            ) : (
              <ul className="writing-gh-history-list">
                {history.map(entry => {
                  const repo = entry.metadata.repository;
                  const snapshot = entry.metadata.snapshotId;
                  let commitUrl: string | undefined;
                  if (
                    typeof repo === "string" &&
                    entry.currentVersionRef &&
                    /^[a-f0-9]{7,40}$/i.test(entry.currentVersionRef)
                  ) {
                    try {
                      validateRepository(repo, "main");
                      commitUrl = `https://github.com/${repo}/commit/${entry.currentVersionRef}`;
                    } catch {
                      /* Keep malformed historical data as plain text */
                    }
                  }
                  const createdAt = new Date(entry.createdAt);
                  return (
                    <li key={entry.id} className="writing-gh-history-item">
                      <div className="writing-gh-history-top">
                        <span className="font-medium text-sm">{t(historyEventLabel(entry))}</span>
                        <span className="writing-gh-history-status">{t(entry.metadata.status === "REJECTED" ? "Rejected" : entry.metadata.status === "UNCONFIRMED" ? "Unconfirmed" : "Completed")}</span>
                      </div>
                      <div className="writing-gh-history-meta">
                        <span>{entry.actor?.name ?? t("System")}</span>
                        {Number.isFinite(createdAt.getTime()) ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <time dateTime={entry.createdAt}>
                              {new Intl.DateTimeFormat(language, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }).format(createdAt)}
                            </time>
                          </>
                        ) : null}
                        {entry.currentVersionRef ? (
                          <>
                            <span aria-hidden="true">·</span>
                            {commitUrl ? (
                              <a
                                href={commitUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="writing-gh-commit-link"
                              >
                                <code>{entry.currentVersionRef.slice(0, 7)}</code>
                              </a>
                            ) : (
                              <code>{entry.currentVersionRef.slice(0, 7)}</code>
                            )}
                          </>
                        ) : null}
                        {typeof snapshot === "string" && /^[a-f0-9-]{36}$/i.test(snapshot) && (
                          <a className="writing-gh-commit-link" href={`/projects/${encodeURIComponent(project)}/manuscripts/${encodeURIComponent(manuscript)}?snapshot=${encodeURIComponent(snapshot)}`}>
                            {t("Open recovery version")}
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {canWrite && binding && connection.connectedUser ? (
              <details
                className="writing-gh-advanced"
                open={recentCommitsExpanded}
                onToggle={event => setRecentCommitsExpanded(event.currentTarget.open)}
              >
                <summary>{t("Recent commits on GitHub")}</summary>
                <div className="writing-gh-advanced-body">
                  {recentCommitsExpanded ? (
                    <GithubRecentCommits
                      repository={binding.repository}
                      branch={binding.branch}
                      userId={connection.connectedUser}
                      project={project}
                      active={active && visibleView === "history" && recentCommitsExpanded}
                      revision={historyRevision}
                      disabled={busy}
                    />
                  ) : null}
                </div>
              </details>
            ) : null}
          </section>
        ) : null}

        {transferBusy ? (
          <div className="writing-gh-progress" role="status">
            <span>
              {t(
                linking
                  ? "Connecting repository…"
                  : applying
                    ? "Synchronizing source…"
                    : "Checking changes…",
              )}
            </span>
            {!applying && !linking ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => abort.current?.abort()}
              >
                {t("Cancel")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p className="writing-error" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="writing-gh-status-msg" role="status">
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
