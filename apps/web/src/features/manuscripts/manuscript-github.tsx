import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Github, X } from "lucide-react";
import type { GithubRepositoryOption } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "./manuscripts.api";
import {
  ManuscriptGithubClient,
  validateRepository,
  type RepositoryFile,
  type RepositoryHead,
} from "./manuscript-github-client";
import {
  GithubConnectionFields,
  startGithubOAuth,
  useGithubConnection,
  useGithubDialogOpen,
} from "./github-connection";
import { fingerprints } from "./remote-sync-plan";

const supportedImportPattern =
  /\.(tex|bib|txt|sty|cls|bst|csv|tsv|dat|tikz|pgf|ist|bbx|cbx|lbx|def|cfg|fd|png|jpg|jpeg|webp|pdf|svg|eps)$/;

function isSafeImportPath(path: string) {
  return (
    path.length <= 240 &&
    path
      .split("/")
      .every(
        part =>
          /^[A-Za-z0-9][A-Za-z0-9._ ()-]*$/.test(part) &&
          !part.endsWith(" ") &&
          part.length <= 100,
      ) &&
    path.split("/")[0]?.toLowerCase() !== "lumigap-build"
  );
}

function defaultMainTex(paths: string[]): string {
  const texFiles = paths.filter(p => p.toLowerCase().endsWith(".tex"));
  if (!texFiles.length) return "";
  const exactMain = texFiles.find(p => p.toLowerCase() === "main.tex");
  if (exactMain) return exactMain;
  const topLevel = texFiles.find(p => !p.includes("/"));
  return topLevel ?? texFiles[0]!;
}

function defaultTitleFromRepo(repoFullName: string): string {
  const name = repoFullName.split("/")[1] ?? repoFullName;
  return name.replace(/[-_]+/g, " ").trim().slice(0, 160);
}

type InspectedRepo = {
  head: RepositoryHead;
  includedFiles: string[];
  skippedFiles: string[];
  texFiles: string[];
};

export function ManuscriptGithub({
  project,
  open: controlledOpen,
  onOpenChange,
  onImported,
  canLink = false,
  hideTrigger = false,
}: {
  project: string;
  manuscript?: string;
  prepare?: () => Promise<{ files: RepositoryFile[] }>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onImported?: (id: string) => void;
  canLink?: boolean;
  hideTrigger?: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [oauthOpen, setOauthOpen] = useGithubDialogOpen();
  const open = (controlledOpen ?? false) || oauthOpen;
  const setOpen = (next: boolean) => {
    setOauthOpen(next);
    onOpenChange?.(next);
  };

  const [step, setStep] = useState<2 | 3 | 4>(2);
  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("main");
  const [selectedRepo, setSelectedRepo] = useState<GithubRepositoryOption>();
  const [inspected, setInspected] = useState<InspectedRepo>();
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [main, setMain] = useState("");
  const [linkAfterImport, setLinkAfterImport] = useState(false);

  const [error, setError] = useState("");
  const [transferBusy, setBusy] = useState(false);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{
    id: string;
    skipped?: string[];
    linked?: boolean;
    linkNote?: string;
  }>();

  const busy = transferBusy || connectionBusy || oauthBusy;
  const abort = useRef<AbortController>();
  const pending = useRef(false);
  const key = useRef(crypto.randomUUID());
  const connection = useGithubConnection(open);

  const resetFlow = () => {
    abort.current?.abort();
    setStep(2);
    setInspected(undefined);
    setResult(undefined);
    setError("");
    setProgress("");
    setLinkAfterImport(false);
    key.current = crypto.randomUUID();
  };

  useEffect(() => {
    setInspected(undefined);
    setResult(undefined);
    setStep(2);
    abort.current?.abort();
  }, [connection.connectedUser, connection.userId]);

  useEffect(() => () => abort.current?.abort(), []);

  const run = async (work: (client: ManuscriptGithubClient) => Promise<void>) => {
    if (pending.current || connectionBusy || oauthBusy) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setProgress("");
    try {
      validateRepository(repository.trim(), branch.trim());
      abort.current = new AbortController();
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
      if (caught instanceof Error && caught.name === "HandledImportError") {
        // Specific error message already set.
      } else {
        setError(
          t(
            abort.current?.signal.aborted
              ? "Source transfer cancelled."
              : caught instanceof Error && caught.message === "GitHub rate limit reached"
                ? "GitHub's request limit has been reached. Wait before retrying. Existing drafts are retained."
                : "GitHub operation failed. Check the repository, branch, permissions and file limits, then try again.",
          ),
        );
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const handleStartOAuth = async () => {
    if (busy || !connection.userId || !connection.status?.configured) return;
    setOauthBusy(true);
    setError("");
    try {
      await startGithubOAuth(
        connection.userId,
        `${window.location.pathname}${window.location.search}`,
      );
    } catch {
      setError(t("GitHub connection failed. Retry or reconnect; your manuscript is retained."));
    } finally {
      setOauthBusy(false);
    }
  };

  const inspectRepository = () => {
    if (!repository.trim() || !branch.trim()) return;
    void run(async client => {
      const head = await client.head(branch.trim());
      const blobs = head.entries.filter(entry => entry.type === "blob");
      const included = blobs.filter(
        entry => supportedImportPattern.test(entry.path) && isSafeImportPath(entry.path),
      );
      if (!included.length) {
        setError(
          t(
            "This repository has no supported LaTeX or manuscript source files to import.",
          ),
        );
        const err = new Error("Empty source");
        err.name = "HandledImportError";
        throw err;
      }
      const includedPaths = included.map(entry => entry.path).sort();
      const includedSet = new Set(includedPaths);
      const skippedPaths = blobs
        .filter(entry => !includedSet.has(entry.path) && entry.path !== "lumigap-version.json")
        .map(entry => entry.path)
        .sort();
      const texFiles = includedPaths.filter(path => path.toLowerCase().endsWith(".tex"));
      setInspected({
        head,
        includedFiles: includedPaths,
        skippedFiles: skippedPaths,
        texFiles,
      });
      setMain(defaultMainTex(includedPaths));
      if (!titleTouched || !title.trim()) {
        setTitle(defaultTitleFromRepo(repository.trim()));
      }
      setStep(3);
    });
  };

  const performImport = () => {
    if (!inspected || title.trim().length < 2) return;
    void run(async client => {
      const report = (done: number, total: number) => setProgress(`${done} / ${total}`);
      const bundle = await client.pull(inspected.head, report);
      const imported = await manuscriptsApi.importBundle(
        project,
        { files: bundle.files },
        title.trim(),
        main.trim(),
        key.current,
        connection.connectedUser ? { repository: repository.trim(), branch: branch.trim(), head: inspected.head.sha } : undefined,
      );
      let linked = false;
      let linkNote: string | undefined;
      if (canLink && linkAfterImport) {
        try {
          const baseline = await fingerprints(bundle.files);
          await manuscriptsApi.bindRemote(project, imported.id, {
            repository: repository.trim(),
            branch: branch.trim(),
            head: inspected.head.sha,
            baseline,
            isPrivate: inspected.head.private,
            direction: "LINK",
            expectedRevision: 0,
            expectedVersion: imported.version,
          });
          linked = true;
        } catch {
          linkNote = t(
            "Manuscript was imported, but automatic GitHub linking could not be enabled (owner access and export policy are required).",
          );
        }
      }
      onImported?.(imported.id);
      setResult({
        id: imported.id,
        skipped: [...new Set([...bundle.skipped, ...imported.ignoredFiles])],
        linked,
        linkNote,
      });
    });
  };

  const currentStepNumber = !connection.connectedUser ? 1 : step;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!busy) {
          setOpen(next);
          if (!next) resetFlow();
        }
      }}
    >
      {!hideTrigger ? (
        <DialogTrigger asChild>
          <Button
            className="writing-github-trigger"
            variant="outline"
            size="sm"
            aria-label="GitHub"
            title="GitHub"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
            <span>GitHub</span>
          </Button>
        </DialogTrigger>
      ) : null}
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
      >
        <DialogTitle className="sr-only">{t("Import from GitHub")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("Import LaTeX source files from a GitHub repository into a new manuscript.")}
        </DialogDescription>

        <section className="writing-gh-workspace" aria-label={t("Import from GitHub")}>
          <header className="writing-gh-header">
            <div className="writing-gh-header-left">
              <Github className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2 className="writing-gh-title">{t("Import from GitHub")}</h2>
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("Close")}
              disabled={busy}
              onClick={() => {
                if (!busy) {
                  setOpen(false);
                  resetFlow();
                }
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </header>

          <div className="writing-gh-body">
            {!result ? (
              <ol className="writing-gh-stepper" aria-label={t("Import steps")}>
                {(
                  [
                    [1, "Connect"],
                    [2, "Repository"],
                    [3, "Source files"],
                    [4, "Import"],
                  ] as const
                ).map(([num, labelKey]) => (
                  <li
                    key={num}
                    className={
                      currentStepNumber === num
                        ? "is-current"
                        : currentStepNumber > num
                          ? "is-done"
                          : ""
                    }
                    aria-current={currentStepNumber === num ? "step" : undefined}
                  >
                    <span>{num}</span>
                    {t(labelKey)}
                  </li>
                ))}
              </ol>
            ) : null}

            {result ? (
              <div className="writing-gh-stack">
                <div className="writing-gh-linked-status">
                  <Check
                    className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span className="font-medium">{t("Manuscript imported.")}</span>
                </div>
                {result.linked ? (
                  <p className="writing-small">
                    {t("Linked to {{repo}} ({{branch}}) for ongoing synchronization.", {
                      repo: repository.trim(),
                      branch: branch.trim(),
                    })}
                  </p>
                ) : null}
                {result.linkNote ? (
                  <p className="writing-small" role="status">
                    {result.linkNote}
                  </p>
                ) : null}
                {result.skipped?.length ? (
                  <details className="writing-gh-advanced">
                    <summary>
                      {t("Skipped repository files")} ({result.skipped.length})
                    </summary>
                    <ul className="writing-import-skipped">
                      {result.skipped.map(path => (
                        <li key={path}>
                          <code>{path}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <div className="writing-gh-footer-actions">
                  <Button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(`/projects/${project}/manuscripts/${result.id}`);
                    }}
                  >
                    {t("Open editor")}
                  </Button>
                </div>
              </div>
            ) : currentStepNumber === 1 ? (
              <div className="writing-gh-empty-connect">
                <div className="writing-gh-empty-icon" aria-hidden="true">
                  <Github className="h-7 w-7" />
                </div>
                <h3>{t("Connect manuscript to GitHub")}</h3>
                <p className="writing-gh-muted">
                  {t("Connect your GitHub account to choose a repository and import LaTeX source files.")}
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
                    {t(
                      "GitHub connection is not configured. Ask the administrator to register the GitHub App.",
                    )}
                  </p>
                ) : null}
              </div>
            ) : currentStepNumber === 2 ? (
              <fieldset disabled={busy} className="writing-gh-fieldset">
                <div className="writing-gh-connected-line">
                  <Check
                    className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>
                    {t("Connected to GitHub")}
                    {connection.status?.login ? ` · @${connection.status.login}` : ""}
                  </span>
                </div>

                <GithubConnectionFields
                  connection={connection}
                  projectId={project}
                  repository={repository}
                  branch={branch}
                  disabled={busy}
                  showAccountSection={false}
                  showRepositories
                  showBranchSelector
                  allowCreateRepository={false}
                  onBusyChange={setConnectionBusy}
                  onCredentialChange={() => {
                    setInspected(undefined);
                    setError("");
                  }}
                  onRepository={value => {
                    setRepository(value);
                    setInspected(undefined);
                    setError("");
                    key.current = crypto.randomUUID();
                  }}
                  onBranch={value => {
                    setBranch(value);
                    setInspected(undefined);
                    setError("");
                    key.current = crypto.randomUUID();
                  }}
                  onRepositoryOption={setSelectedRepo}
                />

                {selectedRepo ? (
                  <p className="writing-small">
                    {t(selectedRepo.private ? "Private repository" : "Public repository")}
                  </p>
                ) : null}

                <div className="writing-gh-footer-actions">
                  <Button
                    type="button"
                    disabled={busy || !repository.trim() || !branch.trim()}
                    onClick={inspectRepository}
                  >
                    {t("Continue")}
                  </Button>
                </div>
              </fieldset>
            ) : currentStepNumber === 3 && inspected ? (
              <fieldset disabled={busy} className="writing-gh-fieldset">
                <div className="writing-gh-linked-summary">
                  <div className="writing-gh-repo-name">{repository}</div>
                  <div className="writing-gh-repo-meta">
                    <span>{branch}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t(inspected.head.private ? "Private repository" : "Public repository")}
                    </span>
                  </div>
                </div>

                <p className="writing-small">
                  {t("{{count}} source files will be imported.", {
                    count: inspected.includedFiles.length,
                  })}
                  {inspected.skippedFiles.length
                    ? ` ${t("{{count}} unsupported files will be skipped.", { count: inspected.skippedFiles.length })}`
                    : ""}
                </p>

                <details className="writing-gh-advanced">
                  <summary>
                    {t("Files to import")} ({inspected.includedFiles.length})
                  </summary>
                  <ul className="writing-import-skipped">
                    {inspected.includedFiles.map(path => (
                      <li key={path}>
                        <code>{path}</code>
                      </li>
                    ))}
                  </ul>
                </details>

                {inspected.skippedFiles.length > 0 ? (
                  <details className="writing-gh-advanced">
                    <summary>
                      {t("Skipped repository files")} ({inspected.skippedFiles.length})
                    </summary>
                    <ul className="writing-import-skipped">
                      {inspected.skippedFiles.map(path => (
                        <li key={path}>
                          <code>{path}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}

                {inspected.texFiles.length > 0 ? (
                  <label className="writing-gh-field">
                    <span>{t("Main LaTeX file")}</span>
                    <select
                      aria-label={t("Main LaTeX file")}
                      value={main}
                      onChange={event => setMain(event.target.value)}
                    >
                      {inspected.texFiles.map(path => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="writing-gh-field">
                    <span>{t("Main file path (optional)")}</span>
                    <Input
                      value={main}
                      maxLength={240}
                      placeholder="main.tex"
                      onChange={event => setMain(event.target.value)}
                    />
                  </label>
                )}

                <div className="writing-gh-footer-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setStep(2)}
                  >
                    {t("Back")}
                  </Button>
                  <Button type="button" disabled={busy} onClick={() => setStep(4)}>
                    {t("Continue")}
                  </Button>
                </div>
              </fieldset>
            ) : currentStepNumber === 4 && inspected ? (
              <fieldset disabled={busy} className="writing-gh-fieldset">
                <label className="writing-gh-field">
                  <span>{t("Imported manuscript title")}</span>
                  <Input
                    autoFocus
                    value={title}
                    minLength={2}
                    maxLength={160}
                    placeholder={t("Enter your research document title…")}
                    onChange={event => {
                      setTitle(event.target.value);
                      setTitleTouched(true);
                      key.current = crypto.randomUUID();
                    }}
                  />
                </label>

                {canLink && (
                  <>
                    <label className="writing-checkbox writing-github-target">
                      <input
                        type="checkbox"
                        checked={linkAfterImport}
                        onChange={event => setLinkAfterImport(event.target.checked)}
                      />
                      <span>{t("Link this repository to keep synchronizing")}</span>
                    </label>
                    <p className="writing-gh-note">
                      {t("Optional. You can import the manuscript as an independent draft without keeping a GitHub connection.")}
                    </p>
                  </>
                )}

                <div className="writing-gh-footer-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setStep(3)}
                  >
                    {t("Back")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || title.trim().length < 2}
                    onClick={performImport}
                  >
                    {t("Import manuscript")}
                  </Button>
                </div>
              </fieldset>
            ) : null}

            {transferBusy ? (
              <div className="writing-gh-progress" role="status">
                <span>
                  {t("Synchronizing source…")} {progress}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => abort.current?.abort()}
                >
                  {t("Cancel")}
                </Button>
              </div>
            ) : null}

            {error ? (
              <p role="alert" className="writing-error">
                {error}
              </p>
            ) : null}
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
