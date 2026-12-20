import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCode2,
  FileInput,
  Github,
  Lock,
  MessagesSquare,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { MANUSCRIPT_TYPES, MANUSCRIPT_DOCUMENT_TYPES, MANUSCRIPT_TEMPLATE_REGISTRY, isManuscriptTemplateCompatible, type CreateManuscript, type ManuscriptSummary, type ManuscriptType, type ManuscriptTemplate } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { canLeaveWorkspace, useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useQuickChatStore } from "@/features/projects/stores/quick-chat-store";
import { manuscriptsApi } from "./manuscripts.api";
import { workspaceApi } from "@/features/projects/api/workspace.api";
import { ManuscriptFeedbackLink } from "./manuscript-feedback-link";
import { ImportManuscript } from "./manuscript-import";
import { ManuscriptTemplates } from "./manuscript-templates";
import { ManuscriptGithub } from "./manuscript-github";
import { ImportManuscriptPdf } from "./manuscript-pdf-import";
import { ManuscriptActionsMenu } from "./manuscript-delete";
import "./manuscripts.css";
import "./manuscript-creation.css";
export const typeLabel = Object.fromEntries(MANUSCRIPT_TYPES.map(type => [type, MANUSCRIPT_DOCUMENT_TYPES[type].label])) as Record<ManuscriptType, string>;
export const templateLabel = Object.fromEntries(Object.values(MANUSCRIPT_TEMPLATE_REGISTRY).map(item => [item.id, item.name])) as Record<ManuscriptTemplate, string>;

export type ManuscriptCreationDraft = Pick<CreateManuscript, "title" | "description" | "documentType" | "documentTypeLabel" | "template" | "researchLink">;

type ScopeFilter = "ALL" | "COLLABORATIVE" | "PERSONAL_DRAFT";

function personInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function formatUpdatedTimestamp(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const locale = language === "vi" ? "vi-VN" : "en-GB";
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const day = date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
  return `${time} ${day}`;
}

function ContributorCluster({
  row,
  t,
}: {
  row: ManuscriptSummary;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const people = row.governance?.contributors?.length
    ? row.governance.contributors
    : row.collaborators ?? [];
  if (!people.length) return null;

  const isCollaborative = row.governance?.ownershipScope === "COLLABORATIVE";
  const label = (
    row.governance?.contributors?.length
      ? t(isCollaborative ? "Contributors" : "Created by")
      : t("Project collaborators")
  ).replace(/:\s*$/, "");
  const visibleAvatars = people.slice(0, 3);
  const overflowCount = Math.max(0, people.length - visibleAvatars.length);
  const namesSummary =
    people.length <= 2
      ? people.map(p => p.name).join(", ")
      : `${people.slice(0, 2).map(p => p.name).join(", ")} +${people.length - 2}`;
  const fullNames = people.map(p => p.name).join(", ");

  return (
    <span className="writing-doc-contributors" title={`${label}: ${fullNames}`}>
      <span className="writing-avatar-stack" aria-hidden="true">
        {visibleAvatars.map(person => (
          <span key={person.id} className="writing-avatar-chip">
            {personInitials(person.name)}
          </span>
        ))}
        {overflowCount > 0 ? (
          <span className="writing-avatar-chip writing-avatar-overflow">+{overflowCount}</span>
        ) : null}
      </span>
      <span className="writing-doc-contributors-text">
        {label}: {namesSummary}
      </span>
    </span>
  );
}

export function ManuscriptsPanel({ projectId, readOnly, canManageGithub = false, draft, onDraftConsumed }: { projectId: string; readOnly: boolean; canManageGithub?: boolean; draft?: ManuscriptCreationDraft; onDraftConsumed?: () => void }) {
  const { t, language } = useI18n(), navigate = useNavigate(), client = useQueryClient();
  const userId = useAuthStore(s => s.user?.id);
  const query = useQuery({ queryKey: ["manuscripts", userId, projectId], queryFn: () => manuscriptsApi.list(projectId), refetchInterval: 15000 });
  const trashedQuery = useQuery({ queryKey: ["manuscripts-trash", userId, projectId], queryFn: () => manuscriptsApi.listDeleted(projectId), enabled: !readOnly, refetchInterval: 30000 });
  const [form, setForm] = useState(Boolean(draft) && !readOnly);
  const [importOpen, setImportOpen] = useState(false);
  const [pdfImportOpen, setPdfImportOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("ALL");
  const [showTrash, setShowTrash] = useState(false);

  const refreshManuscriptQueries = (id: string) => {
    void client.invalidateQueries({ queryKey: ["manuscripts", userId, projectId] });
    void client.invalidateQueries({ queryKey: ["manuscripts-trash", userId, projectId] });
    void client.invalidateQueries({ queryKey: ["manuscript", userId, projectId, id] });
  };

  const hasBothScopes = useMemo(() => {
    const rows = query.data ?? [];
    let hasCollaborative = false;
    let hasPersonal = false;
    for (const row of rows) {
      if (row.governance?.ownershipScope === "COLLABORATIVE") hasCollaborative = true;
      if (row.governance?.ownershipScope === "PERSONAL_DRAFT") hasPersonal = true;
      if (hasCollaborative && hasPersonal) return true;
    }
    return false;
  }, [query.data]);

  const recentManuscript = useMemo(() => {
    const rows = query.data ?? [];
    if (rows.length < 2) return null;
    const active = rows.filter(item => !item.archived);
    const pool = active.length ? active : rows;
    return [...pool].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
  }, [query.data]);

  const filteredManuscripts = useMemo(() => {
    if (!query.data) return [];
    const q = search.trim().toLowerCase();
    return query.data.filter(item => {
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.description?.toLowerCase().includes(q);
      const matchesType = typeFilter === "ALL" || item.documentType === typeFilter;
      const matchesScope =
        scopeFilter === "ALL" || item.governance?.ownershipScope === scopeFilter;
      return matchesSearch && matchesType && matchesScope;
    });
  }, [query.data, search, typeFilter, scopeFilter]);

  const hasActiveFilters = Boolean(search.trim() || typeFilter !== "ALL" || scopeFilter !== "ALL");
  const resetFilters = () => {
    setSearch("");
    setTypeFilter("ALL");
    setScopeFilter("ALL");
  };

  const documentTypeDisplay = (row: ManuscriptSummary) =>
    row.documentType === "OTHER" && row.documentTypeLabel
      ? row.documentTypeLabel
      : t(typeLabel[row.documentType]);

  const handleImported = (id: string) => {
    void client.invalidateQueries({ queryKey: ["manuscripts", userId, projectId] });
    navigate(`/projects/${projectId}/manuscripts/${id}`);
  };

  return <Dialog open={form} onOpenChange={open => { if (open) setForm(true); }}><section className="writing-overview" data-no-i18n>
    <header className="writing-section-heading">
      <div className="writing-heading-copy">
        <h2>{t("Manuscripts")}</h2>
        <p>{t("Write and refine your team's research documents together.")}</p>
      </div>
      {!readOnly ? (
        <div className="writing-actions">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="writing-header-secondary">
                <Upload size={15} aria-hidden="true" />
                <span>{t("Import manuscript")}</span>
                <ChevronDown size={14} aria-hidden="true" className="opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56" data-no-i18n>
              <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                <Upload size={15} aria-hidden="true" />
                <span>{t("Import source ZIP")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPdfImportOpen(true)}>
                <FileInput size={15} aria-hidden="true" />
                <span>{t("PDF to LaTeX")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setGithubOpen(true)}>
                <Github size={15} aria-hidden="true" />
                <span>{t("Import from GitHub")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DialogTrigger asChild>
            <Button size="sm" className="writing-create-btn">
              <Plus size={16} aria-hidden="true" />
              <span>{t("Create manuscript")}</span>
            </Button>
          </DialogTrigger>

          <ManuscriptGithub project={projectId} open={githubOpen} onOpenChange={setGithubOpen} canLink={canManageGithub && !readOnly} hideTrigger onImported={() => void client.invalidateQueries({ queryKey: ["manuscripts", userId, projectId] })} />
          <ImportManuscriptPdf project={projectId} open={pdfImportOpen} onOpenChange={setPdfImportOpen} hideTrigger onImported={handleImported} />
          <ImportManuscript project={projectId} open={importOpen} onOpenChange={setImportOpen} hideTrigger onImported={handleImported} />
        </div>
      ) : null}
    </header>

    {readOnly ? <p className="writing-notice">{t("This project is read-only.")}</p> : null}

    {form ? <CreateManuscriptDialog projectId={projectId} readOnly={readOnly} draft={draft} onImport={() => setImportOpen(true)} onClose={() => { setForm(false); onDraftConsumed?.(); }} onCreated={id => {
      setForm(false);
      onDraftConsumed?.();
      void client.invalidateQueries({ queryKey: ["manuscripts", userId, projectId] });
      navigate(`/projects/${projectId}/manuscripts/${id}`);
    }} /> : null}

    {query.isLoading ? (
      <div aria-busy="true" className="writing-skeleton">{t("Loading manuscripts…")}</div>
    ) : query.error ? (
      <div role="alert" className="writing-notice writing-error-banner">
        <p>{t("Manuscripts are unavailable or you do not have access.")}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>{t("Try again")}</Button>
      </div>
    ) : query.data?.length ? (
      <>
        {recentManuscript && !hasActiveFilters ? (
          <section className="writing-recent-bar" aria-label={t("Recently updated")}>
            <div className="writing-recent-main">
              <span className="writing-recent-kicker">{t("Recently updated")}</span>
              <div className="writing-recent-headline">
                <Link to={`/projects/${projectId}/manuscripts/${recentManuscript.id}`} className="writing-recent-title">
                  {recentManuscript.title}
                </Link>
              </div>
              <div className="writing-recent-meta">
                <span>{documentTypeDisplay(recentManuscript)}</span>
                {recentManuscript.governance ? (
                  <>
                    <span className="writing-meta-sep" aria-hidden="true">·</span>
                    <span>
                      {recentManuscript.governance.ownershipScope === "COLLABORATIVE"
                        ? t("Collaborative draft ({{count}})", { count: recentManuscript.governance.contributorCount })
                        : t("Personal draft")}
                    </span>
                  </>
                ) : null}
                <span className="writing-meta-sep" aria-hidden="true">·</span>
                <span className="writing-meta-inline">
                  <Clock size={12} aria-hidden="true" />
                  {t("Updated")} {formatUpdatedTimestamp(recentManuscript.updatedAt, language)}
                </span>
              </div>
            </div>
            <Button asChild size="sm" variant={recentManuscript.canWrite && !recentManuscript.archived && !readOnly ? "default" : "outline"} className="writing-recent-cta">
              <Link to={`/projects/${projectId}/manuscripts/${recentManuscript.id}`}>
                <span>{recentManuscript.canWrite && !recentManuscript.archived && !readOnly ? t("Continue writing") : t("View manuscript")}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </Button>
          </section>
        ) : null}

        {query.data.length > 2 ? (
          <div className="writing-manuscript-toolbar">
            <div className="writing-search-box">
              <Search size={15} aria-hidden="true" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={t("Search manuscripts…")}
                aria-label={t("Search manuscripts…")}
                maxLength={160}
              />
              {search ? (
                <button
                  type="button"
                  className="writing-search-clear"
                  onClick={() => setSearch("")}
                  aria-label={t("Clear search")}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="writing-filter-row">
              {hasBothScopes ? (
                <div className="writing-scope-segment" role="group" aria-label={t("Filter by scope")}>
                  {(
                    [
                      ["ALL", "All"],
                      ["COLLABORATIVE", "Shared drafts"],
                      ["PERSONAL_DRAFT", "Personal drafts"],
                    ] as const
                  ).map(([value, labelKey]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={scopeFilter === value}
                      className={scopeFilter === value ? "is-active" : ""}
                      onClick={() => setScopeFilter(value)}
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
              ) : null}

              <select
                value={typeFilter}
                onChange={e => setTypeFilter(e.target.value)}
                aria-label={t("Filter by document type")}
                className="writing-type-select"
              >
                <option value="ALL">{t("All document types")}</option>
                {MANUSCRIPT_TYPES.map(val => (
                  <option key={val} value={val}>{t(typeLabel[val])}</option>
                ))}
              </select>

              {hasActiveFilters ? (
                <Button type="button" variant="ghost" size="sm" className="writing-reset-btn" onClick={resetFilters}>
                  {t("Reset")}
                </Button>
              ) : null}

              <span className="writing-result-count" role="status">
                {hasActiveFilters
                  ? t("Showing {{shown}} of {{total}} manuscripts", {
                      shown: filteredManuscripts.length,
                      total: query.data.length,
                    })
                  : t("{{count}} manuscripts", { count: query.data.length })}
              </span>
            </div>
          </div>
        ) : null}

        <div className="writing-directory" role="list" aria-label={t("Manuscripts")}>
          {filteredManuscripts.map(row => {
            const isEditable = row.canWrite && !row.archived && !readOnly;
            return (
              <article key={row.id} role="listitem" className={`writing-doc-row ${row.archived ? "is-archived" : ""}`}>
                <div className="writing-doc-body">
                  <div className="writing-doc-icon" aria-hidden="true">
                    <FileCode2 size={18} />
                  </div>
                  <div className="writing-doc-content">
                    <div className="writing-doc-head">
                      <Link to={`/projects/${projectId}/manuscripts/${row.id}`} className="writing-doc-title">
                        {row.title}
                      </Link>
                      {row.archived ? (
                        <span className="writing-state-tag is-archived">
                          <Archive size={11} aria-hidden="true" />
                          {t("Archived (Read-only)")}
                        </span>
                      ) : !row.canWrite ? (
                        <span className="writing-state-tag is-readonly">
                          <Lock size={11} aria-hidden="true" />
                          {t("Read-only")}
                        </span>
                      ) : null}
                      {row.governance?.hasReviewsOrSubmissions ? (
                        <span className="writing-state-tag is-protected">
                          {t("Submitted / Reviewed")}
                        </span>
                      ) : null}
                    </div>

                    {row.description ? (
                      <p className="writing-doc-desc">{row.description}</p>
                    ) : null}

                    <div className="writing-doc-meta">
                      <span>
                        {documentTypeDisplay(row)} · {t(templateLabel[row.template] || "Article template")}
                      </span>
                      {row.governance ? (
                        <>
                          <span className="writing-meta-sep" aria-hidden="true">·</span>
                          <span>
                            {row.governance.ownershipScope === "COLLABORATIVE"
                              ? t("Collaborative draft ({{count}})", { count: row.governance.contributorCount })
                              : t("Personal draft")}
                          </span>
                        </>
                      ) : null}
                      <span className="writing-meta-sep" aria-hidden="true">·</span>
                      <span className="writing-meta-inline">
                        <Clock size={12} aria-hidden="true" />
                        {t("Updated")} {formatUpdatedTimestamp(row.updatedAt, language)}
                      </span>
                      {(row.governance?.contributors?.length || row.collaborators?.length) ? (
                        <>
                          <span className="writing-meta-sep" aria-hidden="true">·</span>
                          <ContributorCluster row={row} t={t} />
                        </>
                      ) : null}
                    </div>

                    {row.governance?.remoteBinding ? (
                      <div
                        className="writing-doc-github-meta"
                        title={`GitHub · ${row.governance.remoteBinding.repository} (${row.governance.remoteBinding.branch})`}
                      >
                        <Github size={12} aria-hidden="true" />
                        <span>{row.governance.remoteBinding.repository}</span>
                        <span className="writing-meta-sep" aria-hidden="true">·</span>
                        <span>{t("Linked")}</span>
                      </div>
                    ) : null}

                    {row.latestFeedback ? (
                      <div className="writing-doc-feedback">
                        <ManuscriptFeedbackLink projectId={projectId} manuscriptId={row.id} feedback={row.latestFeedback} />
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="writing-doc-actions">
                  {!readOnly ? (
                    <>
                      <Link
                        className="writing-integrity-link"
                        to={`/projects/${projectId}/manuscripts/${row.id}/integrity`}
                        title={t("Pre-submission review")}
                        aria-label={`${t("Pre-submission review")} — ${row.title}`}
                      >
                        <ShieldCheck size={14} aria-hidden="true" />
                        <span>{t("Pre-submission review")}</span>
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="writing-actions-trigger"
                        aria-label={t("Team discussion")}
                        title={t("Team discussion")}
                        onClick={() => {
                          if (row.latestFeedback?.snapshotId) {
                            useQuickChatStore.getState().openChat(projectId, {
                              kind: "MANUSCRIPT_SNAPSHOT",
                              id: row.latestFeedback.snapshotId,
                            });
                          } else {
                            useQuickChatStore.getState().openChat(projectId);
                          }
                        }}
                      >
                        <MessagesSquare size={15} aria-hidden="true" />
                      </Button>
                      <ManuscriptActionsMenu
                        projectId={projectId}
                        manuscript={row}
                        onRefresh={() => void query.refetch()}
                        onDeleted={() => {
                          client.setQueryData<ManuscriptSummary[]>(["manuscripts", userId, projectId], rows => rows?.filter(item => item.id !== row.id));
                          refreshManuscriptQueries(row.id);
                          setShowTrash(true);
                        }}
                        onChanged={() => refreshManuscriptQueries(row.id)}
                      />
                    </>
                  ) : (
                    <Link
                      className="writing-integrity-link"
                      to={`/projects/${projectId}/manuscripts/${row.id}/integrity`}
                      title={t("Pre-submission review")}
                      aria-label={`${t("Pre-submission review")} — ${row.title}`}
                    >
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>{t("Pre-submission review")}</span>
                    </Link>
                  )}
                  <Button asChild size="sm" variant="outline" className="writing-open-doc-btn">
                    <Link to={`/projects/${projectId}/manuscripts/${row.id}`}>
                      {isEditable ? t("Open") : t("View")}
                    </Link>
                  </Button>
                </div>
              </article>
            );
          })}
          {filteredManuscripts.length === 0 ? (
            <div className="writing-no-results" role="status">
              <p>{t("No manuscripts match your search.")}</p>
              <Button variant="outline" size="sm" onClick={resetFilters}>
                {t("Clear filters")}
              </Button>
            </div>
          ) : null}
        </div>
      </>
    ) : (
      <div className="writing-empty writing-empty-panel">
        <FileCode2 aria-hidden="true" />
        <h3>{t("Start your first manuscript")}</h3>
        <p>{t("Create a LaTeX draft when your team is ready. Literature, evidence and research questions remain available as you write.")}</p>
        {!readOnly ? (
          <div className="writing-empty-actions">
            <Button size="sm" className="writing-create-btn" onClick={() => setForm(true)}>
              <Plus size={15} aria-hidden="true" />
              <span>{t("Start writing")}</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              <Upload size={14} aria-hidden="true" />
              <span>{t("Import source ZIP")}</span>
            </Button>
          </div>
        ) : null}
      </div>
    )}

    {!readOnly && (trashedQuery.data?.length ?? 0) > 0 ? (
      <div className="writing-trash-section">
        <button
          type="button"
          className="writing-trash-toggle"
          aria-expanded={showTrash}
          onClick={() => setShowTrash(current => !current)}
        >
          <span className="writing-trash-toggle-label">
            <Trash2 size={14} aria-hidden="true" />
            {t("Manuscript Trash")} ({trashedQuery.data!.length})
          </span>
          {showTrash ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        </button>
        {showTrash ? (
          <div className="writing-trash-list">
            {trashedQuery.data!.map(item => (
              <article key={item.id} className="writing-trash-item">
                <div className="writing-trash-info">
                  <strong>{item.title}</strong>
                  <span className="writing-trash-meta">
                    {item.deletedAt
                      ? `${t("Moved to trash")} ${new Date(item.deletedAt).toLocaleDateString(language === "vi" ? "vi-VN" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })}`
                      : t("Personal draft")}
                    {item.governance?.createdBy ? ` · ${t("Created by").replace(/:\s*$/, "")}: ${item.governance.createdBy.name}` : ""}
                    {item.governance?.snapshotCount ? ` · ${item.governance.snapshotCount} ${t("snapshots preserved")}` : ""}
                  </span>
                </div>
                <ManuscriptActionsMenu
                  projectId={projectId}
                  manuscript={item}
                  mode="trash"
                  onRefresh={() => {
                    void query.refetch();
                    void trashedQuery.refetch();
                  }}
                  onChanged={() => refreshManuscriptQueries(item.id)}
                />
              </article>
            ))}
          </div>
        ) : null}
      </div>
    ) : null}
  </section></Dialog>;
}

export function CreateManuscriptDialog({ projectId, readOnly, draft, onClose, onCreated, onImport }: { projectId: string; readOnly: boolean; draft?: ManuscriptCreationDraft; onClose: () => void; onCreated: (id: string) => void; onImport: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(draft?.title ?? ""), [description, setDescription] = useState(draft?.description ?? "");
  const [type, setType] = useState<ManuscriptType>(draft?.documentType ?? "RESEARCH_PAPER"), [template, setTemplate] = useState<ManuscriptTemplate>(draft && isManuscriptTemplateCompatible(draft.documentType, draft.template) ? draft.template : MANUSCRIPT_DOCUMENT_TYPES[draft?.documentType ?? "RESEARCH_PAPER"].defaultTemplate);
  const [typeName, setTypeName] = useState(draft?.documentTypeLabel ?? ""), [selectionNotice, setSelectionNotice] = useState("");
  const key = useRef(crypto.randomUUID()), submitting = useRef(false);
  const requestSignature = useRef("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // Without a draft, start from the project's title and first research question; both stay editable.
  const plan = useQuery({ queryKey: ["manuscript-create-plan", projectId], queryFn: () => workspaceApi.plan(projectId), enabled: !draft && !readOnly, staleTime: 60_000, retry: false });
  const [baseline, setBaseline] = useState({ title: draft?.title ?? "", description: draft?.description ?? "" });
  useEffect(() => {
    if (draft || !plan.data) return;
    const next = { title: plan.data.projectTitle.slice(0, 160), description: (plan.data.content.questions[0]?.text ?? "").slice(0, 2000) };
    setTitle(current => current || next.title); setDescription(current => current || next.description); setBaseline(next);
  }, [draft, plan.data]);
  const dirty = title !== baseline.title || description !== baseline.description || type !== (draft?.documentType ?? "RESEARCH_PAPER") || template !== (draft?.template ?? "ARTICLE") || typeName !== (draft?.documentTypeLabel ?? "");
  useUnsavedWorkspace(dirty || busy);
  const close = async () => { if (!submitting.current && await canLeaveWorkspace() && !submitting.current) onClose(); };
  const create = async () => {
    if (submitting.current || readOnly || title.trim().length < 2) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const values = { title: title.trim().replace(/\s+/g, " "), description: description.trim(), documentType: type, template, ...(type === "OTHER" && typeName.trim() ? { documentTypeLabel: typeName.trim() } : {}), ...(draft?.researchLink ? { researchLink: draft.researchLink } : {}) };
      const signature = JSON.stringify(values);
      if (requestSignature.current && requestSignature.current !== signature) key.current = crypto.randomUUID();
      requestSignature.current = signature;
      const row = await manuscriptsApi.create(projectId, { ...values, clientKey: key.current });
      onCreated(row.id);
    } catch { setError(t("Could not create the manuscript. Your input is retained; try again.")); }
    finally { submitting.current = false; setBusy(false); }
  };
  return <DialogContent className="writing-create-dialog" data-no-i18n closeLabel={t("Close")} showClose={false}
    onEscapeKeyDown={event => { event.preventDefault(); void close(); }}
    onPointerDownOutside={event => { event.preventDefault(); void close(); }}>
    <button type="button" className="writing-create-close" aria-label={t("Close")} disabled={busy} onClick={() => void close()}><X size={18} aria-hidden="true" /></button>
    <DialogHeader className="writing-create-heading"><DialogTitle>{t("Create manuscript")}</DialogTitle><DialogDescription>{t("Choose a title and template. Your team can start writing together in the editor.")}</DialogDescription></DialogHeader>
    <form className="writing-create-form" aria-busy={busy} onSubmit={event => { event.preventDefault(); void create(); }}>
      <fieldset disabled={busy || readOnly}>
        <div className="writing-form-field">
          <label htmlFor="manuscript-create-title">{t("Manuscript title")}</label>
          <Input id="manuscript-create-title" autoFocus required minLength={2} maxLength={160} placeholder={t("Enter your research document title…")} value={title} onChange={e => setTitle(e.target.value)} />
        </div>
        <div className="writing-form-row">
          <div className="writing-form-field">
            <label htmlFor="manuscript-create-type">{t("What would you like to write?")}</label>
            <select id="manuscript-create-type" required value={type} onChange={e => { const next = e.target.value as ManuscriptType; setType(next); if (!isManuscriptTemplateCompatible(next, template)) { setTemplate(MANUSCRIPT_DOCUMENT_TYPES[next].defaultTemplate); setSelectionNotice(t("A compatible starting template has been selected for this document type.")); } else setSelectionNotice(""); }}>
              {MANUSCRIPT_TYPES.map(value => <option key={value} value={value}>{t(typeLabel[value])}</option>)}
            </select>
          </div>
          {type === "OTHER" ? <div className="writing-form-field"><label htmlFor="manuscript-custom-type">{t("Document type name (optional)")}</label><Input id="manuscript-custom-type" maxLength={80} value={typeName} onChange={e => setTypeName(e.target.value)} /></div> : null}
        </div>
        {selectionNotice ? <p className="writing-small" role="status">{selectionNotice}</p> : null}
        <ManuscriptTemplates key={type} documentType={type} value={template} onChange={setTemplate} />
        <div className="writing-form-field">
          <label htmlFor="manuscript-create-desc">{t("Short description (optional)")}</label>
          <textarea id="manuscript-create-desc" maxLength={2000} rows={3} value={description} onChange={e => setDescription(e.target.value)} />
        </div>
        <button type="button" className="writing-template-import" onClick={async () => { if (!submitting.current && await canLeaveWorkspace() && !submitting.current) { onClose(); onImport(); } }}>{t("Have your own LaTeX template? Import a ZIP project")}</button>
      </fieldset>
      {error ? <p role="alert" className="writing-error">{error}</p> : null}
      <div className="writing-create-actions"><Button type="button" variant="outline" disabled={busy} onClick={() => void close()}>{t("Cancel")}</Button><Button type="submit" disabled={busy || readOnly || title.trim().length < 2}>{busy ? t("Creating…") : t("Create and start writing")}</Button></div>
    </form>
  </DialogContent>;
}
