import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowRight,
  Check,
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
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { MANUSCRIPT_TYPES, MANUSCRIPT_DOCUMENT_TYPES, MANUSCRIPT_TEMPLATE_REGISTRY, MANUSCRIPT_TRASH_RETENTION_DAYS, isManuscriptTemplateCompatible, type CreateManuscript, type ManuscriptSummary, type ManuscriptType, type ManuscriptTemplate, type ProjectManuscriptCreationPolicy } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { canLeaveWorkspace, useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { projectsApi } from "@/features/projects/api/projects.api";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useQuickChatStore } from "@/features/projects/stores/quick-chat-store";
import { manuscriptsApi } from "./manuscripts.api";
import { ManuscriptFeedbackLink } from "./manuscript-feedback-link";
import { ImportManuscript } from "./manuscript-import";
import { ManuscriptTemplates } from "./manuscript-templates";
import { ManuscriptGithub } from "./manuscript-github";
import { ImportManuscriptPdf } from "./manuscript-pdf-import";
import { ManuscriptActionsMenu } from "./manuscript-delete";
import "./manuscripts.css";
import "./manuscript-creation.css";
const typeLabel = Object.fromEntries(MANUSCRIPT_TYPES.map(type => [type, MANUSCRIPT_DOCUMENT_TYPES[type].label])) as Record<ManuscriptType, string>;
const templateLabel = Object.fromEntries(Object.values(MANUSCRIPT_TEMPLATE_REGISTRY).map(item => [item.id, item.name])) as Record<ManuscriptTemplate, string>;
const creatableManuscriptTypes = MANUSCRIPT_TYPES.filter((type): type is Exclude<ManuscriptType, "PRESENTATION"> => type !== "PRESENTATION");

export type ManuscriptCreationDraft = Pick<CreateManuscript, "title" | "description" | "documentType" | "documentTypeLabel" | "template" | "researchLink">;

type ScopeFilter = "ALL" | "COLLABORATIVE" | "PERSONAL_DRAFT";

const personInitials = (name: string): string => getUserInitials(name);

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
          <span key={person.id} className="writing-avatar-chip overflow-hidden">
            <AvatarImage src={person.avatarUrl} fallback={personInitials(person.name)} />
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

export function ManuscriptsPanel({
  projectId,
  readOnly,
  isOwner = false,
  manuscriptCreationPolicy = "ALL_MEMBERS",
  projectVersion,
  canManageGithub = false,
  draft,
  onDraftConsumed,
}: {
  projectId: string;
  readOnly: boolean;
  isOwner?: boolean;
  manuscriptCreationPolicy?: ProjectManuscriptCreationPolicy;
  projectVersion?: number;
  canManageGithub?: boolean;
  draft?: ManuscriptCreationDraft;
  onDraftConsumed?: () => void;
}) {
  const { t, language } = useI18n(), navigate = useNavigate(), client = useQueryClient();
  const isVi = language !== "en";
  const userId = useAuthStore(s => s.user?.id);
  const canCreateManuscript = !readOnly && (isOwner || manuscriptCreationPolicy !== "OWNER_ONLY");
  const query = useQuery({ queryKey: ["manuscripts", userId, projectId], queryFn: () => manuscriptsApi.list(projectId), refetchInterval: 15000 });
  const trashedQuery = useQuery({ queryKey: ["manuscripts-trash", userId, projectId], queryFn: () => manuscriptsApi.listDeleted(projectId), enabled: !readOnly, refetchInterval: 30000 });
  const [form, setForm] = useState(Boolean(draft) && canCreateManuscript);
  const [localPolicy, setLocalPolicy] = useState<ProjectManuscriptCreationPolicy | null>(null);
  const effectivePolicy = localPolicy ?? manuscriptCreationPolicy;
  const effectiveCanCreate = !readOnly && (isOwner || effectivePolicy !== "OWNER_ONLY");

  const policyMutation = useMutation({
    mutationFn: (nextPolicy: ProjectManuscriptCreationPolicy) =>
      projectsApi.update(projectId, {
        manuscriptCreationPolicy: nextPolicy,
        ...(projectVersion ? { expectedVersion: projectVersion } : {}),
      }),
    onMutate: (nextPolicy) => {
      setLocalPolicy(nextPolicy);
    },
    onSuccess: (updated) => {
      setLocalPolicy(null);
      client.setQueryData(["project", userId, projectId], updated);
      void client.invalidateQueries({ queryKey: ["project"] });
      toast.success(
        updated.manuscriptCreationPolicy === "OWNER_ONLY"
          ? (isVi ? "Đã chuyển sang: Chỉ chủ dự án được tạo bản thảo mới." : "Updated: Only the project owner can create new manuscripts.")
          : (isVi ? "Đã chuyển sang: Tất cả thành viên có thể tạo bản thảo mới." : "Updated: All project members can create new manuscripts."),
      );
    },
    onError: () => {
      setLocalPolicy(null);
      toast.error(isVi ? "Không thể cập nhật quyền tạo bản thảo. Vui lòng thử lại." : "Could not update manuscript creation policy.");
    },
  });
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

  return <Dialog open={form && effectiveCanCreate} onOpenChange={open => { if (open && effectiveCanCreate) setForm(true); }}><section className="writing-overview" data-no-i18n>
    <header className="writing-section-heading">
      <div className="writing-heading-copy">
        <h2>{t("Manuscripts")}</h2>
        <p>{t("Write and refine your team's research documents together.")}</p>
      </div>
      {!readOnly && (isOwner || effectiveCanCreate || (trashedQuery.data?.length ?? 0) > 0) ? (
        <div className="writing-actions">
          {(trashedQuery.data?.length ?? 0) > 0 ? (
            <Button
              type="button"
              variant={showTrash ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowTrash(current => !current);
                if (!showTrash) {
                  setTimeout(() => {
                    document.getElementById("manuscript-trash-section")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  }, 50);
                }
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{isVi ? `Thùng rác (${trashedQuery.data!.length})` : `Trash (${trashedQuery.data!.length})`}</span>
            </Button>
          ) : null}
          {isOwner ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={policyMutation.isPending}
                  className="writing-header-secondary"
                  aria-label={isVi ? "Cài đặt quyền tạo bản thảo" : "Manuscript creation permissions"}
                  title={isVi ? "Chọn ai có quyền tạo hoặc nhập bản thảo mới trong dự án" : "Choose who can create or import new manuscripts"}
                >
                  {effectivePolicy === "OWNER_ONLY" ? (
                    <Lock size={14} aria-hidden="true" />
                  ) : (
                    <Settings2 size={14} aria-hidden="true" />
                  )}
                  <span>
                    {effectivePolicy === "OWNER_ONLY"
                      ? (isVi ? "Quyền tạo: Chỉ chủ dự án" : "Create: Owner only")
                      : (isVi ? "Quyền tạo: Cả nhóm" : "Create: All members")}
                  </span>
                  <ChevronDown size={13} aria-hidden="true" className="opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72" data-no-i18n>
                <DropdownMenuLabel className="text-xs font-semibold">
                  {isVi ? "Ai có quyền tạo bản thảo mới?" : "Who can create new manuscripts?"}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="items-start gap-2.5 py-2.5 cursor-pointer"
                  onSelect={() => {
                    if (effectivePolicy !== "ALL_MEMBERS") policyMutation.mutate("ALL_MEMBERS");
                  }}
                >
                  <Users size={15} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                      <span>{isVi ? "Tất cả thành viên" : "All project members"}</span>
                      {effectivePolicy === "ALL_MEMBERS" && <Check size={14} className="text-primary shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      {isVi
                        ? "Thành viên có thể tự tạo hoặc nhập bản thảo LaTeX mới."
                        : "Members can create or import new LaTeX manuscripts."}
                    </p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="items-start gap-2.5 py-2.5 cursor-pointer"
                  onSelect={() => {
                    if (effectivePolicy !== "OWNER_ONLY") policyMutation.mutate("OWNER_ONLY");
                  }}
                >
                  <Lock size={15} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                      <span>{isVi ? "Chỉ chủ dự án" : "Project owner only"}</span>
                      {effectivePolicy === "OWNER_ONLY" && <Check size={14} className="text-primary shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      {isVi
                        ? "Chỉ chủ dự án được tạo hoặc nhập bản thảo mới; thành viên vẫn sửa chung bên trong bản thảo."
                        : "Only the owner can create or import manuscripts; members can still co-edit existing ones."}
                    </p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          {effectiveCanCreate ? (
            <>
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
            </>
          ) : null}
        </div>
      ) : null}
    </header>

    {readOnly ? <p className="writing-notice">{t("This project is read-only.")}</p> : null}
    {!readOnly && !isOwner && effectivePolicy === "OWNER_ONLY" ? (
      <p className="writing-notice flex items-center gap-2 text-xs">
        <Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        <span>
          {isVi
            ? "Dự án đang bật chế độ chỉ chủ dự án được tạo bản thảo mới. Bạn vẫn có thể mở và chỉnh sửa chung các bản thảo bên dưới."
            : "Only the project owner can create new manuscripts under this project's settings. You can still open and co-edit existing manuscripts below."}
        </span>
      </p>
    ) : null}

    {form && effectiveCanCreate ? <CreateManuscriptDialog projectId={projectId} readOnly={readOnly} draft={draft} onImport={() => setImportOpen(true)} onClose={() => { setForm(false); onDraftConsumed?.(); }} onCreated={id => {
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
                {(query.data.some(item => item.documentType === "PRESENTATION")
                  ? MANUSCRIPT_TYPES
                  : creatableManuscriptTypes
                ).map(val => (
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
                      ) : row.attributionLockSnapshotId ? (
                        <span className="writing-state-tag is-readonly">
                          <Lock size={11} aria-hidden="true" />
                          {language === "vi" ? "Đã khóa bản thảo" : "Manuscript locked"}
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
                      {row.documentType !== "PRESENTATION" && row.documentType !== "RESEARCH_PROPOSAL" ? (
                        <Link
                          className="writing-integrity-link"
                          to={`/projects/${projectId}/manuscripts/${row.id}/integrity${row.attributionLockSnapshotId ? `?snapshot=${row.attributionLockSnapshotId}` : ""}`}
                          title={t("Pre-submission review")}
                          aria-label={`${t("Pre-submission review")} — ${row.title}`}
                        >
                          <ShieldCheck size={14} aria-hidden="true" />
                          <span>{t("Pre-submission review")}</span>
                        </Link>
                      ) : null}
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
                          toast.info(
                            isVi
                              ? `Đã chuyển "${row.title}" vào Thùng rác bản thảo (tự xóa vĩnh viễn sau ${MANUSCRIPT_TRASH_RETENTION_DAYS} ngày).`
                              : `Moved "${row.title}" to Manuscript Trash (auto-deleted after ${MANUSCRIPT_TRASH_RETENTION_DAYS} days).`,
                            {
                              action: {
                                label: isVi ? "Mở thùng rác" : "Open trash",
                                onClick: () => setShowTrash(true),
                              },
                            },
                          );
                        }}
                        onChanged={() => refreshManuscriptQueries(row.id)}
                      />
                    </>
                  ) : row.documentType !== "PRESENTATION" && row.documentType !== "RESEARCH_PROPOSAL" ? (
                    <Link
                      className="writing-integrity-link"
                      to={`/projects/${projectId}/manuscripts/${row.id}/integrity${row.attributionLockSnapshotId ? `?snapshot=${row.attributionLockSnapshotId}` : ""}`}
                      title={t("Pre-submission review")}
                      aria-label={`${t("Pre-submission review")} — ${row.title}`}
                    >
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>{t("Pre-submission review")}</span>
                    </Link>
                  ) : null}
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
        <p>
          {!effectiveCanCreate && !readOnly
            ? (isVi
                ? "Chủ dự án đang bật chế độ chỉ chủ dự án được tạo bản thảo mới. Khi bản thảo được tạo, bạn có thể vào viết chung tại đây."
                : "Only the project owner can create new manuscripts. Once created, you can collaborate on it here.")
            : t("Create a LaTeX draft when your team is ready. Literature, evidence and research questions remain available as you write.")}
        </p>
        {effectiveCanCreate ? (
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
      <div id="manuscript-trash-section" className="writing-trash-section">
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
            <p className="px-1 pb-1.5 text-xs text-muted-foreground">
              {isVi
                ? `Bản nháp cá nhân trong thùng rác sẽ tự động bị xóa vĩnh viễn sau ${MANUSCRIPT_TRASH_RETENTION_DAYS} ngày. Bạn có thể khôi phục hoặc xóa vĩnh viễn ngay.`
                : `Personal drafts in trash are automatically deleted permanently after ${MANUSCRIPT_TRASH_RETENTION_DAYS} days. You can restore or delete them permanently now.`}
            </p>
            {trashedQuery.data!.map(item => (
              <article key={item.id} className="writing-trash-item">
                <div className="writing-trash-info">
                  <strong>{item.title}</strong>
                  <span className="writing-trash-meta">
                    {item.deletedAt
                      ? `${t("Moved to trash")} ${new Date(item.deletedAt).toLocaleDateString(language === "vi" ? "vi-VN" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })}`
                      : t("Personal draft")}
                    {typeof item.daysRemaining === "number"
                      ? ` · ${
                          item.daysRemaining > 0
                            ? (isVi ? `Còn ${item.daysRemaining} ngày trước khi xóa vĩnh viễn` : `${item.daysRemaining} day(s) left before permanent deletion`)
                            : (isVi ? "Sắp tự động xóa vĩnh viễn" : "Scheduled for automatic deletion")
                        }`
                      : ""}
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
  const initialType: ManuscriptType = draft?.documentType && draft.documentType !== "PRESENTATION" ? draft.documentType : "RESEARCH_PAPER";
  const initialTemplate: ManuscriptTemplate = draft && isManuscriptTemplateCompatible(initialType, draft.template) ? draft.template : MANUSCRIPT_DOCUMENT_TYPES[initialType].defaultTemplate;
  const [title, setTitle] = useState(draft?.title ?? ""), [description, setDescription] = useState(draft?.description ?? "");
  const [type, setType] = useState<ManuscriptType>(initialType), [template, setTemplate] = useState<ManuscriptTemplate>(initialTemplate);
  const [typeName, setTypeName] = useState(draft?.documentTypeLabel ?? ""), [selectionNotice, setSelectionNotice] = useState("");
  const key = useRef(crypto.randomUUID()), submitting = useRef(false);
  const requestSignature = useRef("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const dirty = title !== (draft?.title ?? "") || description !== (draft?.description ?? "") || type !== initialType || template !== initialTemplate || typeName !== (draft?.documentTypeLabel ?? "");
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
              {creatableManuscriptTypes.map(value => <option key={value} value={value}>{t(typeLabel[value])}</option>)}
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
