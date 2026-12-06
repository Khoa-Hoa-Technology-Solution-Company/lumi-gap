import { useEffect, useRef, useState } from "react";
import { useLatest } from "@/hooks/use-latest";
import { useLocation, useNavigate } from "react-router-dom";
import type { GithubConnectionStatus, GithubRepositoryOption } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { githubConnectionApi } from "./github-connection.api";
import { manuscriptsApi } from "./manuscripts.api";
import { ManuscriptGithubClient } from "./manuscript-github-client";

export function useGithubConnection(open: boolean) {
  const userId = useAuthStore(state => state.user?.id);
  const [status, setStatus] = useState<GithubConnectionStatus>(), [error, setError] = useState(false);
  const [identity, setIdentity] = useState<string>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setStatus(undefined); setError(false); setIdentity(userId);
    if (!open || !userId) return;
    const abort = new AbortController();
    void githubConnectionApi.status(userId, abort.signal).then(value => { if (!abort.signal.aborted) setStatus(value); }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [open, userId, revision]);
  return { userId, status: identity === userId ? status : undefined, error, refresh: () => setRevision(value => value + 1), connectedUser: identity === userId && status?.connected ? userId : undefined };
}
export type GithubConnection = ReturnType<typeof useGithubConnection>;

/** Reopen the originating dialog after OAuth without putting any credential in the URL. */
export function useGithubDialogOpen() {
  const location = useLocation(), navigate = useNavigate();
  const [open, setOpen] = useState(() => location.state?.githubConnected === true);
  useEffect(() => {
    if (location.state?.githubConnected === true) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, location.state, navigate]);
  return [open, setOpen] as const;
}

export async function startGithubOAuth(
  userId: string,
  returnTo: string,
  beforeConnect?: () => Promise<unknown>,
) {
  await beforeConnect?.();
  const result = await githubConnectionApi.start(userId, returnTo);
  const url = new URL(result.url);
  if (url.origin !== "https://github.com" || url.pathname !== "/login/oauth/authorize") throw new Error("Invalid OAuth URL");
  if (useAuthStore.getState().user?.id !== userId) throw new Error("Account changed");
  window.location.assign(url.toString());
}

export function useGithubBranches(
  repository: string,
  defaultBranch: string,
  connectedUser: string | undefined,
  projectId: string | undefined,
  enabled: boolean,
) {
  const [branches, setBranches] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const repo = repository.trim();
    if (!enabled || !connectedUser || !repo) {
      setBranches(defaultBranch ? [defaultBranch] : []);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        const list = await new ManuscriptGithubClient(repo, "", controller.signal, connectedUser, projectId).branches();
        if (controller.signal.aborted) return;
        const unique = [...new Set([defaultBranch, ...list].filter(Boolean))];
        setBranches(unique);
      } catch {
        if (!controller.signal.aborted) setBranches(defaultBranch ? [defaultBranch] : []);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [repository, defaultBranch, connectedUser, projectId, enabled]);
  return { branches, loading };
}

export function GithubConnectionFields({
  connection,
  repository,
  branch,
  disabled,
  onRepository,
  onBranch,
  onRepositoryOption,
  onCredentialChange,
  beforeConnect,
  onBusyChange,
  projectId,
  showRepositories = true,
  showAccountSection = true,
  showBranchSelector = false,
  allowCreateRepository = true,
}: {
  connection: GithubConnection;
  repository: string;
  branch?: string;
  disabled: boolean;
  onRepository: (value: string) => void;
  onBranch: (value: string) => void;
  onRepositoryOption?: (option: GithubRepositoryOption | undefined) => void;
  onCredentialChange: () => void;
  beforeConnect?: () => Promise<unknown>;
  onBusyChange?: (busy: boolean) => void;
  projectId?: string;
  showRepositories?: boolean;
  showAccountSection?: boolean;
  showBranchSelector?: boolean;
  allowCreateRepository?: boolean;
}) {
  const { t } = useI18n(), location = useLocation();
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [repositories, setRepositories] = useState<GithubRepositoryOption[]>([]), [page, setPage] = useState(0), [hasMore, setHasMore] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [createOpen, setCreateOpen] = useState(false), [newName, setNewName] = useState(""), [newDesc, setNewDesc] = useState(""), [newPrivate, setNewPrivate] = useState(true);
  const [editingBranch, setEditingBranch] = useState(false);
  const pending = useRef(false), abort = useRef<AbortController>();
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { abort.current?.abort(); setRepositories([]); setPage(0); setHasMore(false); setConfirmDisconnect(false); setEditingBranch(false); }, [connection.connectedUser]);
  useEffect(() => { setEditingBranch(false); }, [repository]);
  const run = async (work: () => Promise<void>) => {
    if (pending.current || !connection.userId) return;
    pending.current = true; setBusy(true); onBusyChange?.(true); setError(""); setNotice("");
    try { await work(); } catch { setError(t("GitHub connection failed. Retry or reconnect; your manuscript is retained.")); }
    finally { pending.current = false; setBusy(false); onBusyChange?.(false); }
  };
  const loadRepositories = (reload = false) => run(async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const value = await githubConnectionApi.repositories(connection.userId!, reload ? 1 : page + 1, controller.signal)
      .catch(error => { if (!controller.signal.aborted) throw error; });
    if (!value || controller.signal.aborted) return;
    setRepositories(current => [...new Map([...(reload ? [] : current), ...value.repositories].map(repo => [repo.fullName, repo])).values()]); setPage(value.page); setHasMore(value.hasMore);
  });
  const selectedRepoOption = repositories.find(item => item.fullName === repository);
  const effectiveBranch = branch || selectedRepoOption?.defaultBranch || "main";
  const branchState = useGithubBranches(repository, effectiveBranch, connection.connectedUser, projectId, showBranchSelector && editingBranch && Boolean(repository.trim()));
  const choose = (name: string) => {
    onRepository(name);
    const repo = repositories.find(item => item.fullName === name);
    onRepositoryOption?.(repo);
    if (repo) onBranch(repo.defaultBranch);
  };
  const loadRepositoriesRef = useLatest(loadRepositories);
  useEffect(() => {
    if (!showRepositories || !connection.status?.connected || !connection.userId || page || repositories.length) return;
    // The first StrictMode setup is cleaned up before this work can acquire the request guard.
    let active = true;
    queueMicrotask(() => { if (active && !pending.current) void loadRepositoriesRef.current(); });
    return () => { active = false; };
  }, [showRepositories, connection.status?.connected, connection.userId, page, repositories.length, loadRepositoriesRef]);
  return <section className="writing-github-connection" aria-label={t("GitHub connection")}>
    {showAccountSection ? <>
      <div className="writing-gh-account-row">
        <div>
          <h3>{t("Your personal GitHub account")}</h3>
          <strong>{connection.status?.connected ? `${t("Connected to GitHub")} · @${connection.status.login}` : t("Connect your GitHub account")}</strong>
        </div>
      </div>
      <div className="writing-actions">
        <Button type="button" size="sm" variant={connection.status?.connected ? "outline" : "default"} disabled={disabled || busy || !connection.status?.configured} onClick={() => void run(async () => {
          await startGithubOAuth(connection.userId!, `${location.pathname}${location.search}`, beforeConnect);
        })}>{t(connection.status?.connected ? "Reconnect GitHub" : "Connect GitHub")}</Button>
        {connection.status?.connected ? <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => setConfirmDisconnect(value => !value)}>{t("Disconnect GitHub")}</Button> : null}
      </div>
      {!connection.status && !connection.error ? <p role="status" className="writing-small">{t("Checking GitHub connection…")}</p> : null}
      {connection.status && !connection.status.configured ? <p className="writing-small">{t("GitHub connection is not configured. Ask the administrator to register the GitHub App.")}</p> : null}
      {connection.error ? <div className="writing-actions"><p role="alert">{t("Could not load GitHub connection.")}</p><Button type="button" size="sm" variant="outline" onClick={connection.refresh}>{t("Try again")}</Button></div> : null}
      {confirmDisconnect ? <div className="writing-github-confirm"><p>{t("Disconnect this personal GitHub connection? Manuscripts and remote repositories are retained.")}</p><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
        const value = await githubConnectionApi.disconnect(connection.userId!); onCredentialChange(); connection.refresh(); setConfirmDisconnect(false);
        setNotice(t(value.revoked ? "GitHub disconnected." : "Local credentials removed. Revoke LumiGap in GitHub settings to finish removing upstream access."));
      })}>{t("Confirm disconnect")}</Button><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmDisconnect(false)}>{t("Cancel")}</Button></div> : null}
    </> : null}
    {connection.status?.connected && showRepositories ? <>
      {allowCreateRepository ? (
        <Dialog open={createOpen} onOpenChange={value => { if (!busy && !disabled) { setCreateOpen(value); setError(""); } }}>
          <div className="writing-gh-repo-toolbar">
            <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled || busy || !projectId}>{t("Create new GitHub repository")}</Button></DialogTrigger>
            <Button type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => void loadRepositories(true)}>{t("Reload repository list")}</Button>
          </div>
          <DialogContent closeLabel={t("Close")} showClose={!busy} data-no-i18n onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
            <DialogHeader><DialogTitle>{t("Create new GitHub repository")}</DialogTitle><DialogDescription>{t("Create a repository in your connected GitHub account, then connect it to this manuscript. Source files are not uploaded yet.")}</DialogDescription></DialogHeader>
            <form className="writing-create-form writing-github-repository-form" onSubmit={event => { event.preventDefault(); if (disabled || busy || !projectId || !/^[A-Za-z0-9._-]{1,100}$/.test(newName.trim())) return; void run(async () => {
              if (useAuthStore.getState().user?.id !== connection.userId) throw new Error("Account changed");
              const created = await manuscriptsApi.createRepository({ name: newName.trim(), description: newDesc.trim() || undefined, isPrivate: newPrivate, projectId }, connection.userId!);
              if (useAuthStore.getState().user?.id !== connection.userId) return;
              const option = { ...created, writable: true };
              setRepositories(current => [option, ...current.filter(repo => repo.fullName !== created.fullName)]);
              setPage(current => Math.max(1, current)); onRepository(created.fullName); onBranch(created.defaultBranch); onRepositoryOption?.(option);
              setCreateOpen(false); setNewName(""); setNewDesc(""); setNewPrivate(true);
              setNotice(`${t("Created repository")}: ${created.fullName}. ${t("Repository selected. Connect it to the manuscript below.")}`);
            }); }}>
              <label>{t("Repository name")}<Input autoFocus required pattern="[A-Za-z0-9._-]+" value={newName} placeholder="research-paper" maxLength={100} disabled={disabled || busy} onChange={e => setNewName(e.target.value)} /></label>
              <p className="text-sm text-muted-foreground">{t("Use letters, numbers, periods, hyphens or underscores.")}</p>
              <label>{t("Description (optional)")}<Input value={newDesc} placeholder="LumiGap manuscript source" maxLength={300} disabled={disabled || busy} onChange={e => setNewDesc(e.target.value)} /></label>
              <label className="writing-checkbox"><input type="checkbox" checked={newPrivate} disabled={disabled || busy} onChange={e => setNewPrivate(e.target.checked)} />{t("Private GitHub repository")}</label>
              {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              {busy ? <p role="status">{t("Creating repository…")}</p> : null}
              <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setCreateOpen(false)}>{t("Cancel")}</Button><Button type="submit" disabled={disabled || busy || !/^[A-Za-z0-9._-]{1,100}$/.test(newName.trim())}>{t("Create repository")}</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : (
        <div className="writing-gh-repo-toolbar">
          <Button type="button" size="sm" variant="outline" disabled={disabled || busy} onClick={() => void loadRepositories(true)}>{t("Reload repository list")}</Button>
        </div>
      )}
      <label className="writing-gh-field">
        <span>{t("Authorized repositories")}</span>
        <select value={repositories.some(repo => repo.fullName === repository) ? repository : ""} disabled={disabled || busy || !page} onChange={event => choose(event.target.value)}>
          <option value="">{t("Choose a repository")}</option>
          {repositories.map(repo => <option key={repo.fullName} value={repo.fullName}>{repo.fullName} · {t(repo.private ? "Private" : "Public")}{repo.writable ? "" : ` · ${t("Read only")}`}</option>)}
        </select>
      </label>
      {hasMore ? <div className="writing-actions"><Button type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => void loadRepositories()}>{t("Load more repositories")}</Button></div> : null}
      {showBranchSelector && repository.trim() ? (
        <div className="writing-gh-branch-row">
          {!editingBranch ? (
            <>
              <span className="writing-small">{t("Branch")}: <code>{effectiveBranch}</code></span>
              <Button type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => setEditingBranch(true)}>{t("Change branch")}</Button>
            </>
          ) : (
            <label className="writing-gh-field">
              <span>{t("Branch")}</span>
              <select
                aria-label={t("Branch")}
                value={effectiveBranch}
                disabled={disabled || busy || branchState.loading}
                onChange={event => onBranch(event.target.value)}
              >
                {(branchState.branches.length ? branchState.branches : [effectiveBranch]).map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : null}
      {page > 0 && !repositories.length ? <p className="writing-small">{t("No repositories available. Install the GitHub App for the repositories you want to use, then reload the list.")}</p> : null}
      <p className="writing-small">{t("Created a repository on GitHub? Reload the list. If it is missing, grant this app access to the new repository.")}{" "}{connection.status.installUrl ? <a href={connection.status.installUrl} target="_blank" rel="noopener noreferrer">{t("Manage repository access on GitHub")}</a> : null}</p>
    </> : null}
    {busy ? <p role="status" className="writing-small">{t("Updating GitHub connection…")}</p> : null}
    {error && !createOpen ? <p role="alert" className="writing-error">{error}</p> : null}{notice ? <p role="status">{notice}</p> : null}
  </section>;
}
