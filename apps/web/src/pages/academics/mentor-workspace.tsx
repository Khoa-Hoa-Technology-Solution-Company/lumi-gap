import { MentorSharedResourceInbox } from "@/features/projects/components/mentor-paper-sharing";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Clock3,
  FolderOpen,
  Inbox,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  MentorProjectFilter,
  MentorProjectSort,
  MentorWorkQuery,
  MentorWorkspaceData,
} from "@trend/shared-types";
import { LanguageSwitcher, useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useAcademicProfile } from "@/features/academic-profile/hooks/use-academic-profile";
import { useMentorWorkspace } from "@/features/projects/hooks/use-mentor-workspace";
import { useMentorChatInbox } from "@/features/projects/hooks/use-mentor-chat-inbox";
import { MentorWorkQueue } from "@/features/projects/components/mentor-work-queue";
import { MentorOverview } from "@/features/projects/components/mentor-overview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InlineLoader, PageSkeleton, RoutePendingSignal, SectionErrorState, type PageSkeletonVariant } from "@/components/loading";
import { AppSingleSidebar, useSidebarCollapse } from "@/components/layout/app-single-sidebar";
import { WorkspaceBreadcrumb } from "@/components/layout/workspace-breadcrumb";
import { cn } from "@/utils/cn";
import { ThemeToggle } from "@/components/theme-toggle";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import "@/features/projects/mentor-workspace-shell.css";
import {
  buildMentorProjectsReturn,
  mentorWorkspaceDestination,
  readMentorProjectFilters,
  readMentorWorkFilters,
  writeMentorProjectFilters,
  writeMentorWorkFilters,
  researchProjectDirectoryDestination,
  safeMentorWorkReturn,
  withMentorWorkReturn,
  type MentorProjectDirectoryQuery,
} from "@/features/projects/utils/mentor-workspace-navigation";
import { canLeaveWorkspace } from "@/features/projects/components/workspace-common";

const EmbeddedAcademicSupport = lazy(() => import("./academic-support").then(m => ({ default: m.AcademicSupportPage })));
const EmbeddedProjects = lazy(() => import("@/pages/projects/projects-list").then(m => ({ default: m.ProjectsListPage })));
const EmbeddedNotifications = lazy(() => import("@/pages/notifications").then(m => ({ default: m.NotificationsPage })));
const EmbeddedMentorProject = lazy(() => import("./mentor-project").then(m => ({ default: m.MentorProjectPage })));
const EmbeddedReviewReader = lazy(() => import("@/pages/reviews/review-workspace").then(m => ({ default: m.ReviewAssignmentReaderPage })));
const EmbeddedReviewCenter = lazy(() => import("@/pages/reviews/review-dashboard").then(m => ({ default: m.ReviewDashboardPage })));
const EmbeddedReviewTemplates = lazy(() => import("@/pages/reviews/review-templates").then(m => ({ default: m.ReviewTemplatesPage })));
const EmbeddedTemplateBuilder = lazy(() => import("@/pages/reviews/review-template-builder").then(m => ({ default: m.ReviewTemplateBuilderPage })));
const EmbeddedReviewWorkspace = lazy(() => import("@/pages/reviews/review-workspace").then(m => ({ default: m.ReviewWorkspacePage })));
const EmbeddedReviewRequest = lazy(() => import("@/pages/reviews/review-request-detail").then(m => ({ default: m.ReviewRequestDetailPage })));
const EmbeddedReviewEntry = lazy(() => import("@/pages/reviews/mentor-review-entry").then(m => ({ default: m.MentorReviewEntryPage })));
const EmbeddedPersonalContributions = lazy(() => import("@/features/projects/components/personal-contribution-profile").then(m => ({ default: m.PersonalContributionProfile })));
const EmbeddedMentorChatInbox = lazy(() => import("@/features/projects/components/mentor-chat-inbox").then(m => ({ default: m.MentorChatInbox })));

const PROJECT_FILTER_OPTIONS: readonly { value: MentorProjectFilter; labelKey: string }[] = [
  { value: "ALL", labelKey: "mentorWorkspace.filterAllProjects" },
  { value: "ATTENTION", labelKey: "mentorWorkspace.filterNeedsAttention" },
  { value: "NO_PENDING", labelKey: "mentorWorkspace.filterNoPendingProjects" },
];

const PROJECT_SORT_OPTIONS: readonly { value: MentorProjectSort; labelKey: string }[] = [
  { value: "attention", labelKey: "mentorWorkspace.projectSort.attention" },
  { value: "updated", labelKey: "mentorWorkspace.projectSort.updated" },
  { value: "name", labelKey: "mentorWorkspace.projectSort.name" },
];

function MentorProjects({
  data,
  query,
  loading,
  fetching,
  error,
  retry,
  returnTo,
  onChange,
  onOpenProjectWork,
}: {
  data?: MentorWorkspaceData;
  query: MentorProjectDirectoryQuery;
  loading: boolean;
  fetching: boolean;
  error: unknown;
  retry: () => void;
  returnTo: string;
  onChange: (patch: Partial<MentorProjectDirectoryQuery>) => void;
  onOpenProjectWork: (projectId: string, status?: MentorWorkQuery["status"]) => void;
}) {
  const { t, language } = useI18n();
  const projects = !error && !loading && data ? data.projects : [];
  const facets = !error && !loading ? data?.projectFacets : undefined;
  const total = !error && !loading && data ? data.projectMeta.total : 0;
  const pageSize = data?.projectMeta.pageSize || 20;
  const totalPages = data?.projectMeta.totalPages ?? 0;
  const hasFilters = Boolean(query.projectSearch || query.projectFilter !== "ALL" || query.projectSort !== "attention");
  const isGlobalEmpty = !loading && !error && Boolean(data) && (data?.projectMeta.total ?? 0) === 0 && !hasFilters;
  const showToolbar = !error && (!isGlobalEmpty || hasFilters);

  const rangeFrom = total > 0 ? (query.projectPage - 1) * pageSize + 1 : 0;
  const rangeTo = total > 0 ? Math.min(total, rangeFrom + projects.length - 1) : 0;
  const resultsSummary =
    total === 0
      ? null
      : total > pageSize
        ? t("mentorWorkspace.projectsCountRange", { from: rangeFrom, to: rangeTo, total })
        : query.projectFilter === "ATTENTION"
          ? t("mentorWorkspace.projectsCountAttention", { total })
          : query.projectFilter === "NO_PENDING"
            ? t("mentorWorkspace.projectsCountNoPending", { total })
            : t("mentorWorkspace.projectsCountTotal", { total });

  const clearFilters = () =>
    onChange({ projectPage: 1, projectSearch: "", projectFilter: "ALL", projectSort: "attention" });

  return (
    <section className="mentor-projects-section">
      {showToolbar ? (
        <div className="mentor-projects-toolbar">
          <div className="mentor-project-search">
            <Search size={16} aria-hidden="true" className="mentor-project-search-icon" />
            <Input
              type="search"
              maxLength={160}
              aria-label={t("mentorWorkspace.searchProjects")}
              placeholder={t("mentorWorkspace.searchProjects")}
              value={query.projectSearch}
              onChange={e => onChange({ projectPage: 1, projectSearch: e.target.value })}
            />
            {query.projectSearch ? (
              <button
                type="button"
                className="mentor-search-clear"
                aria-label={t("mentorWorkspace.clearProjectSearch")}
                onClick={() => onChange({ projectPage: 1, projectSearch: "" })}
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="mentor-projects-toolbar-right">
            <div className="mentor-filter-chips" role="tablist" aria-label={t("mentorWorkspace.projects")}>
              {PROJECT_FILTER_OPTIONS.map(({ value, labelKey }) => {
                const active = query.projectFilter === value;
                const count = facets ? facets[value] : undefined;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    className="mentor-filter-chip"
                    data-active={active ? "true" : undefined}
                    data-tone={value === "ATTENTION" && (count ?? 0) > 0 ? "attention" : undefined}
                    onClick={() => onChange({ projectPage: 1, projectFilter: value })}
                    onKeyDown={event => {
                      const index = PROJECT_FILTER_OPTIONS.findIndex(option => option.value === value);
                      const next = event.key === "ArrowRight" ? (index + 1) % PROJECT_FILTER_OPTIONS.length
                        : event.key === "ArrowLeft" ? (index + PROJECT_FILTER_OPTIONS.length - 1) % PROJECT_FILTER_OPTIONS.length
                          : event.key === "Home" ? 0 : event.key === "End" ? PROJECT_FILTER_OPTIONS.length - 1 : -1;
                      if (next < 0) return;
                      event.preventDefault();
                      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="tab"]')[next]?.focus();
                      onChange({ projectPage: 1, projectFilter: PROJECT_FILTER_OPTIONS[next]!.value });
                    }}
                  >
                    <span>{t(labelKey)}</span>
                    {count !== undefined ? <span className="mentor-chip-count">{count}</span> : null}
                  </button>
                );
              })}
            </div>

            <select
              className="mentor-project-sort"
              aria-label={t("mentorWorkspace.projectSort.label")}
              value={query.projectSort}
              onChange={e => onChange({ projectPage: 1, projectSort: e.target.value as MentorProjectSort })}
            >
              {PROJECT_SORT_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {t(opt.labelKey)}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {resultsSummary ? (
        <div className="mentor-projects-statusline">
          <p className="mentor-projects-count">{resultsSummary}</p>
          {fetching && !loading ? <InlineLoader label={t("loading.updatingResults")} /> : null}
        </div>
      ) : null}

      {error ? (
        <SectionErrorState
          error={error}
          title={t("mentorWorkspace.projectsLoadError")}
          onRetry={retry}
          retrying={fetching}
        />
      ) : loading ? (
        <div role="status" className="mentor-project-skeleton-list" aria-label={t("mentorWorkspace.updating")}>
          <span className="sr-only">{t("mentorWorkspace.updating")}</span>
          {[1, 2, 3].map(n => (
            <div key={n} className="mentor-project-skeleton-row">
              <div className="h-9 w-9 shrink-0 rounded-lg bg-muted" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-2/3 rounded bg-muted" />
                <div className="h-3 w-1/2 rounded bg-muted" />
                <div className="h-3 w-1/3 rounded bg-muted" />
              </div>
              <div className="h-8 w-28 shrink-0 rounded-md bg-muted" />
            </div>
          ))}
        </div>
      ) : isGlobalEmpty ? (
        <div className="mentor-queue-empty" role="status">
          <FolderOpen size={28} aria-hidden="true" />
          <h3>{t("mentorWorkspace.emptyProjects")}</h3>
          <p>{t("mentorWorkspace.emptyProjectsHint")}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/mentor-workspace?view=incoming">{t("mentorWorkspace.invitations")}</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/mentor-workspace?view=discover">{t("mentorWorkspace.discovery")}</Link>
            </Button>
          </div>
        </div>
      ) : !projects.length ? (
        <div className="mentor-queue-empty" role="status">
          <FolderOpen size={24} aria-hidden="true" />
          {query.projectFilter === "ATTENTION" && !query.projectSearch ? (
            <>
              <h3>{t("mentorWorkspace.emptyAttentionProjects")}</h3>
              <Button variant="outline" size="sm" onClick={() => onChange({ projectPage: 1, projectFilter: "ALL" })}>
                {t("mentorWorkspace.viewAllProjects")}
              </Button>
            </>
          ) : (
            <>
              <h3>{t("mentorWorkspace.noMatchingProjects")}</h3>
              <Button variant="outline" size="sm" onClick={clearFilters}>
                {t("mentorWorkspace.clearFilters")}
              </Button>
            </>
          )}
        </div>
      ) : (
        <ul className="mentor-project-list" aria-busy={fetching}>
          {projects.map(project => {
            const isReadOnly = ["ARCHIVED", "COMPLETED"].includes(project.status);
            const hasPending = !isReadOnly && project.pendingCount > 0;
            const hasWaiting = (project.waitingCount ?? 0) > 0;
            const hasOverdue = hasPending && (project.overdueCount ?? 0) > 0;
            const showSpecialStatus = ["ARCHIVED", "COMPLETED", "PAUSED"].includes(project.status);
            const openTeamHref = withMentorWorkReturn(
              mentorWorkspaceDestination(`/projects/${encodeURIComponent(project.id)}`),
              returnTo,
            );
            const chatHref = withMentorWorkReturn(
              mentorWorkspaceDestination(`/projects/${encodeURIComponent(project.id)}?tab=chat&channel=mentors`),
              returnTo,
            );
            const updatedDateText = new Date(project.updatedAt).toLocaleDateString(language);
            const stageLabel = project.researchStage
              ? t("mentorWorkspace.stageLabel", { stage: t(`mentorWorkspace.stage.${project.researchStage}`) })
              : t("mentorWorkspace.projectStatusLabel", { status: t(`mentorWorkspace.projectStatus.${project.status}`) });
            const roleKey =
              project.mentorRole && ["PRIMARY", "SECONDARY"].includes(project.mentorRole)
                ? `mentorWorkspace.overview.role.${project.mentorRole}`
                : "mentorWorkspace.overview.role.UNASSIGNED";
            const scopedWorkHref = (status: MentorWorkQuery["status"]) =>
              `/mentor-workspace?${writeMentorWorkFilters(new URLSearchParams({ view: "work" }), { projectId: project.id, status, sort: "priority", page: 1 })}`;
            const openScopedWork = (event: MouseEvent<HTMLAnchorElement>, status: MentorWorkQuery["status"]) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onOpenProjectWork(project.id, status);
            };

            return (
              <li
                key={project.id}
                className="mentor-project-card"
                data-pending={hasPending ? "true" : undefined}
                data-overdue={hasOverdue ? "true" : undefined}
                data-readonly={isReadOnly ? "true" : undefined}
              >
                <div className="mentor-project-card-body">
                  <span className="mentor-project-icon" aria-hidden="true">
                    <FolderOpen size={17} />
                    {hasPending ? <span className="mentor-project-icon-dot" /> : null}
                  </span>

                  <div className="mentor-project-card-main">
                    <div className="mentor-project-card-top">
                      <Link className="mentor-project-title" to={openTeamHref}>
                        {project.title}
                      </Link>
                      {showSpecialStatus ? (
                        <Badge variant="secondary" className="mentor-status-badge">
                          {t(`mentorWorkspace.projectStatus.${project.status}`)}
                        </Badge>
                      ) : null}
                    </div>

                    <p className="mentor-project-meta">
                      <span>{t("mentorWorkspace.team", { name: project.teamLead, count: project.teamSize })}</span>
                      {project.researchField ? (
                        <>
                          {" · "}
                          <span className="mentor-project-field-text">{project.researchField}</span>
                        </>
                      ) : null}
                      {roleKey ? (
                        <>
                          {" · "}
                          <span>{t(roleKey)}</span>
                        </>
                      ) : null}
                    </p>

                    <p className="mentor-project-meta mentor-project-meta-secondary">
                      <span>{stageLabel}</span>
                      {" · "}
                      <time dateTime={project.updatedAt}>
                        {t("mentorWorkspace.projectUpdatedDate", { date: updatedDateText })}
                      </time>
                    </p>

                    <div className="mentor-project-work-status">
                      {hasPending ? (
                        <Link className="mentor-project-work-link" to={scopedWorkHref("ACTIONABLE")}
                          aria-label={t("mentorWorkspace.projectPendingLinkLabel", { count: project.pendingCount, project: project.title })}
                          onClick={event => openScopedWork(event, "ACTIONABLE")}>
                          <span className="mentor-attention-dot" aria-hidden="true" />
                          <span>{t(project.pendingCount === 1 ? "mentorWorkspace.projectPendingLinkOne" : "mentorWorkspace.projectPendingLink", { count: project.pendingCount })}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      ) : null}
                      {hasOverdue ? (
                        <span className="mentor-overdue-pill">
                          {t("mentorWorkspace.overdueShort", { count: project.overdueCount ?? 0 })}
                        </span>
                      ) : null}
                      {hasWaiting ? (
                        <Link className="mentor-project-work-link mentor-project-waiting-link" to={scopedWorkHref("WAITING")}
                          aria-label={t("mentorWorkspace.projectWaitingLinkLabel", { count: project.waitingCount ?? 0, project: project.title })}
                          onClick={event => openScopedWork(event, "WAITING")}>
                          <span>{t("mentorWorkspace.projectWaitingLink", { count: project.waitingCount ?? 0 })}</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      ) : null}
                      {!hasPending && !hasWaiting ? (
                        <span className="mentor-project-no-work">{t("mentorWorkspace.noPendingWork")}</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="mentor-project-card-actions">
                  <Button asChild size="sm" variant={isReadOnly ? "outline" : "default"}>
                    <Link to={openTeamHref}>
                      <span>{t(isReadOnly ? "mentorWorkspace.viewTeam" : "mentorWorkspace.openTeam")}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </Button>
                  {!isReadOnly && project.canChat === true ? (
                    <Button asChild size="sm" variant="ghost" className="mentor-shortcut-btn">
                      <Link to={chatHref}>{t("mentorWorkspace.projectChat")}</Link>
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!error && !loading && totalPages > 1 ? (
        <nav className="mentor-pagination" aria-label={t("mentorWorkspace.projectsPagination")}>
          <Button
            size="sm"
            variant="outline"
            disabled={query.projectPage <= 1}
            onClick={() => onChange({ projectPage: query.projectPage - 1 })}
          >
            {t("Previous")}
          </Button>
          <span>{t("mentorWorkspace.pageCount", { page: query.projectPage, total: totalPages })}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={query.projectPage >= totalPages}
            onClick={() => onChange({ projectPage: query.projectPage + 1 })}
          >
            {t("Next")}
          </Button>
        </nav>
      ) : null}
    </section>
  );
}

export function MentorWorkspacePage() {
  const [params] = useSearchParams();
  const location = useLocation();
  if (params.get("view") === "research-projects") return <Navigate to={researchProjectDirectoryDestination(params, location.hash)} replace />;
  return <MentorWorkspaceContent />;
}

function MentorWorkspaceContent() {
  const { t } = useI18n();
  const [workspaceCollapsed, toggleWorkspaceSidebar] = useSidebarCollapse();
  const [inboxCollapsed, toggleInboxSidebar] = useSidebarCollapse("lumigap.mentorInbox.sidebar.collapsed", true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [reviewSidebarOpen, setReviewSidebarOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLButtonElement>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const profile = useAcademicProfile();
  const routerNavigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const safeReturnTo = safeMentorWorkReturn(params.get("returnTo"));
  const view =
    (
      [
        "overview",
        "work",
        "projects",
        "messages",
        "research-projects",
        "incoming",
        "outgoing",
        "active",
        "history",
        "discover",
        "notifications",
        "project",
        "reviews",
        "templates",
        "template-builder",
        "review",
        "review-request",
        "review-entry",
        "manuscript",
        "resources",
        "contributions",
      ] as const
    ).find(value => value === params.get("view")) ?? "overview";
  const inboxView = view === "messages";
  const collapsed = inboxView ? inboxCollapsed : workspaceCollapsed;
  const toggleCollapse = inboxView ? toggleInboxSidebar : toggleWorkspaceSidebar;
  const dashboard = ["overview", "work", "projects"].includes(view);
  const breadcrumbKey =
    view === "project"
      ? "projects"
      : ["incoming", "outgoing", "active", "history"].includes(view)
        ? "invitations"
        : view === "discover"
          ? "discovery"
          : view;
  const breadcrumbLabel =
    view === "research-projects"
      ? t(
        params.get("directory") === "trash"
          ? "Trash"
          : params.get("directory") === "invitations"
            ? "Project invitations"
            : "mentorWorkspace.personalProjects",
      )
      : ["resources", "reviews", "review", "review-request", "review-entry", "manuscript", "templates", "template-builder"].includes(view)
        ? t("mentorWorkspace.documentsAndReviews")
        : view === "contributions"
            ? t("mentorWorkspace.myContributions")
            : t(`mentorWorkspace.${breadcrumbKey}`);

  const scrollSection = ["incoming", "outgoing", "active", "history"].includes(view) ? "invitations" : view;
  const isReviewView = view === "review";
  useEffect(() => {
    if (contentScrollRef.current) contentScrollRef.current.scrollTop = 0;
    if (isReviewView) setReviewSidebarOpen(false);
  }, [scrollSection, isReviewView]);

  const filters = readMentorWorkFilters(params);
  const setFilters = (next: MentorWorkQuery) => setParams(current => writeMentorWorkFilters(current, next));
  const projectFilters = readMentorProjectFilters(params);
  const setProjectFilters = (patch: Partial<MentorProjectDirectoryQuery>) =>
    setParams(current => writeMentorProjectFilters(current, patch), { replace: true });
  const projectsReturnTo = useMemo(() => buildMentorProjectsReturn(params), [params]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const lecturer = profile.data?.academicRole === "LECTURER";
  const verified =
    lecturer &&
    profile.data?.academicRoleVerificationStatus === "VERIFIED" &&
    profile.data?.verificationStatuses?.position === "VERIFIED";

  const actorId = useAuthStore(s => s.user?.id);
  const messageInbox = useMentorChatInbox(actorId, {}, verified);
  const unreadMentorMessageCount = messageInbox.isSuccess ? messageInbox.data.totalUnread : 0;
  const stableSidebarRef = useRef<{
    actorId?: string;
    metrics?: MentorWorkspaceData["summary"];
    projects?: MentorWorkspaceData["projects"];
  }>({});

  const query = useMentorWorkspace(
    {
      ...(view === "work" ? filters : { pageSize: 6 }),
      projectPage: view === "projects" ? projectFilters.projectPage : 1,
      projectSearch: view === "projects" ? (projectFilters.projectSearch || undefined) : undefined,
      ...(view === "projects" && projectFilters.projectFilter !== "ALL" ? { projectFilter: projectFilters.projectFilter } : {}),
      ...(view === "projects" && projectFilters.projectSort !== "attention" ? { projectSort: projectFilters.projectSort } : {}),
    },
    verified,
  );

  const navigate = async (next: string) => {
    if (!(await canLeaveWorkspace())) return;
    setParams({ view: next });
    setMobileOpen(false);
  };

  const openWorkWithFilter = async (patch: Partial<MentorWorkQuery>) => {
    if (!(await canLeaveWorkspace())) return;
    setParams(writeMentorWorkFilters(new URLSearchParams({ view: "work" }), { page: 1, sort: "priority", status: "ACTIONABLE", ...patch }));
    setMobileOpen(false);
  };

  if (profile.isLoading) {
    return (
      <main className="mentor-global-page p-6">
        <PageSkeleton variant="mentor-overview" />
      </main>
    );
  }
  if (profile.isError) {
    return (
      <main className="mentor-global-page mx-auto max-w-xl p-6">
        <SectionErrorState
          error={profile.error}
          title={t("mentorWorkspace.loadError")}
          onRetry={() => void profile.refetch()}
          retrying={profile.isFetching}
        />
      </main>
    );
  }
  if (!lecturer) {
    if (profile.isFetching) {
      return (
        <main className="mentor-global-page p-6">
          <PageSkeleton variant="mentor-overview" />
        </main>
      );
    }
    return <Navigate to="/projects" replace />;
  }
  // A lecturer's own project library does not require mentor verification.
  if (!verified && view !== "research-projects") {
    return (
      <main className="mentor-global-page" data-no-i18n>
        <h1>{t("mentorWorkspace.title")}</h1>
        <p>{t("mentorWorkspace.verifyRequired")}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/settings/verification/lecturer">{t("mentorWorkspace.verify")}</Link>
          </Button>
        </div>
      </main>
    );
  }

  const data = !query.error ? query.data : undefined;
  if (query.error || stableSidebarRef.current.actorId !== actorId) {
    stableSidebarRef.current = { actorId };
  }
  if (data) {
    stableSidebarRef.current = {
      actorId,
      metrics: data.summary,
      projects: data.projects,
    };
  }
  const metrics = data?.summary ?? stableSidebarRef.current.metrics;
  const sidebarRecentProjects = data?.projects ?? stableSidebarRef.current.projects;
  const assignmentReader = view === "review" && params.get("reader") === "1";
  const reviewFocusMode = view === "review" && !assignmentReader && !reviewSidebarOpen;

  const returnParams = new URLSearchParams(safeReturnTo?.split("?")[1]);
  const fromResources = returnParams.get("view") === "resources" || returnParams.get("view") === "project" && returnParams.get("tab") === "papers";
  const academicLabel = t("mentorWorkspace.documentsAndReviews");
  const reviewList = returnParams.get("view") === "reviews" || returnParams.get("tab") === "submissions"
    ? safeReturnTo : "/mentor-workspace?view=reviews";
  const academicBack = { label: academicLabel, href: fromResources ? safeReturnTo : reviewList };
  const resolvedSidebarView =
    view === "research-projects"
      ? "projects"
      : view === "manuscript"
        ? fromResources ? "resources" : "reviews"
        : view;

  return (
    <div
      className={cn(
        "mentor-workspace-shell",
        collapsed && !reviewFocusMode && "mentor-shell-collapsed",
        reviewFocusMode && "mentor-shell-focus",
      )}
      data-no-i18n
    >
      <div className="mentor-shell-sidebar">
        <AppSingleSidebar
          activeWorkspace="mentor"
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          activeMentorView={resolvedSidebarView}
          onSelectMentorView={navigate}
          mentorMetrics={metrics}
          unreadMentorMessageCount={unreadMentorMessageCount}
          recentProjects={sidebarRecentProjects}
        />
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          id="mentor-mobile-navigation"
          className="mentor-mobile-sidebar"
          closeLabel={t("Close navigation")}
          onCloseAutoFocus={event => {
            event.preventDefault();
            mobileMenuRef.current?.focus();
          }}
        >
          <SheetTitle className="sr-only">{t("mentorWorkspace.navigation")}</SheetTitle>
          <SheetDescription className="sr-only">{t("mentorWorkspace.subtitle")}</SheetDescription>
          <div
            className="mentor-mobile-sidebar-body"
            onClickCapture={event => {
              if (event.target instanceof Element && event.target.closest("a")) setMobileOpen(false);
            }}
          >
            <AppSingleSidebar
              activeWorkspace="mentor"
              activeMentorView={resolvedSidebarView}
              onSelectMentorView={navigate}
              mentorMetrics={metrics}
              unreadMentorMessageCount={unreadMentorMessageCount}
              recentProjects={sidebarRecentProjects}
            />
          </div>
        </SheetContent>
      </Sheet>

      <div ref={contentScrollRef} className={cn("mentor-shell-main", inboxView && "mentor-shell-main-messages", view === "review" && !assignmentReader && "mentor-shell-main-fixed")}>
        <div className={cn("mentor-shell-toolbar", view === "review" && !assignmentReader && "mentor-shell-toolbar-review")}>
          <div className="mentor-toolbar-location">
            <Button
              ref={mobileMenuRef}
              type="button"
              variant="ghost"
              size="icon"
              className="mentor-mobile-menu"
              onClick={() => setMobileOpen(true)}
              aria-label={t("Open navigation")}
              aria-expanded={mobileOpen}
              aria-controls="mentor-mobile-navigation"
            >
              <Menu size={19} aria-hidden="true" />
            </Button>
            {view === "review" && !assignmentReader ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="hidden lg:inline-flex h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setReviewSidebarOpen(open => !open)}
                  aria-expanded={reviewSidebarOpen}
                  title={reviewSidebarOpen ? t("reviewWorkspace.hideSidebar") : t("reviewWorkspace.showSidebar")}
                >
                  {reviewSidebarOpen ? (
                    <PanelLeftClose size={15} aria-hidden="true" />
                  ) : (
                    <PanelLeftOpen size={15} aria-hidden="true" />
                  )}
                  <span>{reviewSidebarOpen ? t("reviewWorkspace.hideSidebar") : t("reviewWorkspace.showSidebar")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs shrink-0"
                  onClick={async () => {
                    if (!(await canLeaveWorkspace())) return;
                    if (safeReturnTo) routerNavigate(safeReturnTo);
                    else setParams({ view: "work" });
                    setMobileOpen(false);
                  }}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span className="hidden sm:inline">{t("reviewWorkspace.backToWork")}</span>
                  <span className="sm:hidden">{t("Back")}</span>
                </Button>
              </>
            ) : null}
            <WorkspaceBreadcrumb
              className="mentor-shell-breadcrumb"
              items={(() => {
                const root = { label: t("mentorWorkspace.title"), href: "/mentor-workspace" };
                if (view === "manuscript") {
                  if (fromResources && safeReturnTo) {
                    return [
                      root,
                      academicBack,
                      { label: t("mentorLifecycle.readOnly"), active: true },
                    ];
                  }
                  const reqId = params.get("requestId");
                  const reqParams = new URLSearchParams({ view: "review-request" });
                  if (reqId) reqParams.set("requestId", reqId);
                  if (safeReturnTo) reqParams.set("returnTo", safeReturnTo);
                  return [
                    root,
                    academicBack,
                    ...(reqId
                      ? [{ label: t("mentorWorkspace.breadcrumb.reviewDetail"), href: `/mentor-workspace?${reqParams}` }]
                      : []),
                    { label: t("mentorLifecycle.readOnly"), active: true },
                  ];
                }
                if (["review", "review-request", "review-entry"].includes(view)) {
                  return [
                    root,
                    academicBack,
                    {
                      label: t(
                        view === "review-request"
                          ? "mentorWorkspace.breadcrumb.reviewDetail"
                          : "mentorWorkspace.breadcrumb.reviewSpace",
                      ),
                      active: true,
                    },
                  ];
                }
                if (view === "template-builder") {
                  return [
                    root,
                    academicBack,
                    { label: t("mentorWorkspace.templatesTitle"), href: safeReturnTo ? `/mentor-workspace?view=templates&returnTo=${encodeURIComponent(safeReturnTo)}` : "/mentor-workspace?view=templates" },
                    {
                      label: t(
                        params.get("templateId")
                          ? "mentorWorkspace.breadcrumb.editTemplate"
                          : "mentorWorkspace.breadcrumb.newTemplate",
                      ),
                      active: true,
                    },
                  ];
                }
                if (view === "project") {
                  if (returnParams.get("view") === "messages") {
                    return [
                      root,
                      { label: t("mentorWorkspace.messages"), href: safeReturnTo },
                      { label: t("mentorWorkspace.breadcrumb.projectSpace"), active: true },
                    ];
                  }
                  const backProjectsHref =
                    safeReturnTo &&
                    new URLSearchParams(safeReturnTo.slice(safeReturnTo.indexOf("?") + 1)).get("view") === "projects"
                      ? safeReturnTo
                      : "/mentor-workspace?view=projects";
                  return [
                    root,
                    { label: t("mentorWorkspace.projects"), href: backProjectsHref },
                    { label: t("mentorWorkspace.breadcrumb.projectSpace"), active: true },
                  ];
                }
                if (view === "templates") return [root, academicBack, { label: t("mentorWorkspace.templatesTitle"), active: true }];
                return [root, { label: breadcrumbLabel, active: true }];
              })()}
            />
          </div>

          <div className="mentor-toolbar-actions">
            <Button
              asChild
              variant={view === "notifications" ? "secondary" : "ghost"}
              size="icon"
              aria-label={t("mentorWorkspace.notifications")}
              title={t("mentorWorkspace.notifications")}
            >
              <Link to="/mentor-workspace?view=notifications">
                <Bell size={17} aria-hidden="true" />
              </Link>
            </Button>
            <ThemeToggle />
            <LanguageSwitcher />
            <Button asChild variant="outline" size="sm" className="mentor-main-site-link">
              <Link to="/home" aria-label={t("mentorWorkspace.mainSite")}>
                <ArrowLeft size={14} aria-hidden="true" />
                <span>{t("mentorWorkspace.mainSite")}</span>
              </Link>
            </Button>
          </div>
        </div>

        <main className={cn("mentor-global-page mentor-shell-content", inboxView && "mentor-shell-content-messages", view === "review" && !assignmentReader && "mentor-shell-content-review")}>
          {!dashboard ? (
            <Suspense
              fallback={(
                <>
                  <RoutePendingSignal />
                  <PageSkeleton
                    embedded
                    variant={
                      (view === "review"
                        ? "review-workspace"
                        : ["reviews", "templates", "template-builder", "review-request", "review-entry", "manuscript"].includes(view)
                          ? "review-center"
                          : view === "notifications"
                            ? "notifications"
                            : view === "research-projects"
                              ? "projects"
                              : view === "project"
                                ? "project-detail"
                                : "mentor-queue") as PageSkeletonVariant
                    }
                  />
                </>
              )}
            >
              {inboxView && actorId ? (
                <EmbeddedMentorChatInbox key={actorId} actorId={actorId} />
              ) : view === "research-projects" ? (
                <EmbeddedProjects
                  compact
                  invitationsOnly={params.get("directory") === "invitations"}
                  trashOnly={params.get("directory") === "trash"}
                />
              ) : view === "resources" || view === "reviews" ? (
                <section className="min-w-0 space-y-5" aria-labelledby="mentor-documents-title">
                  <header className="mentor-page-header">
                    <h1 id="mentor-documents-title">{academicLabel}</h1>
                  </header>
                  <nav className="flex flex-wrap gap-x-5 border-b" aria-label={academicLabel}>
                    {([
                      ["resources", "mentorWorkspace.resources"],
                      ["reviews", "mentorWorkspace.reviewRequests"],
                    ] as const).map(([target, label]) => (
                      <Link
                        key={target}
                        to={`/mentor-workspace?view=${target}`}
                        aria-current={view === target ? "page" : undefined}
                        className={cn("border-b-2 py-2.5 text-sm font-medium", view === target ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
                      >
                        {t(label)}
                      </Link>
                    ))}
                  </nav>
                  {view === "resources" ? <MentorSharedResourceInbox hideHeading /> : <EmbeddedReviewCenter />}
                </section>
              ) : view === "templates" ? (
                <div className="mentor-review-content">
                  <EmbeddedReviewTemplates />
                </div>
              ) : view === "template-builder" ? (
                <div className="mentor-review-content">
                  <EmbeddedTemplateBuilder key={params.get("templateId") ?? "new"} />
                </div>
              ) : view === "review" ? (
                <div className="mentor-review-content">
                  {assignmentReader ? <EmbeddedReviewReader key={params.get("assignmentId")} /> : <EmbeddedReviewWorkspace key={params.get("assignmentId")} />}
                </div>
              ) : view === "review-request" ? (
                <div className="mentor-review-content">
                  <EmbeddedReviewRequest key={params.get("requestId")} />
                </div>
              ) : view === "manuscript" ? (
                <div className="mentor-review-content">
                  <EmbeddedReviewRequest key={params.get("requestId")} forceReader />
                </div>
              ) : view === "review-entry" ? (
                <div className="mentor-review-content">
                  <EmbeddedReviewEntry key={params.get("submissionId")} />
                </div>
              ) : view === "contributions" ? (
                <div className="mentor-global-content">
                  <EmbeddedPersonalContributions scope="global" />
                </div>
              ) : view === "notifications" ? (
                <EmbeddedNotifications embedded />
              ) : view === "project" ? (
                <EmbeddedMentorProject embedded />
              ) : (
                <EmbeddedAcademicSupport embedded />
              )}
            </Suspense>
          ) : (
            <div className="mentor-global-content">
              {view === "work" ? (
                query.isError ? (
                  <SectionErrorState
                    error={query.error}
                    title={t("mentorWorkspace.loadError")}
                    onRetry={() => void query.refetch()}
                    retrying={query.isFetching}
                  />
                ) : (
                <>
                  <header className="mentor-page-header">
                    <div className="min-w-0">
                      <h1>{t("mentorWorkspace.work")}</h1>
                      <p>{t("mentorWorkspace.workHint")}</p>
                    </div>
                    {metrics && (metrics.overdue > 0 || metrics.blocked > 0) ? (
                      <div className="mentor-header-pills">
                        {metrics.overdue > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 gap-1.5"
                            onClick={() => openWorkWithFilter({ status: "OVERDUE", sort: "deadline" })}
                          >
                            <Clock3 size={14} aria-hidden="true" />
                            <span>{t("mentorWorkspace.overdueRequests", { count: metrics.overdue })}</span>
                          </Button>
                        ) : null}
                        {metrics.blocked > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 gap-1.5"
                            onClick={() => openWorkWithFilter({ status: "BLOCKED" })}
                          >
                            <ShieldAlert size={14} aria-hidden="true" />
                            <span>{t("mentorWorkspace.blockedRequests", { count: metrics.blocked })}</span>
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </header>
                  <MentorWorkQueue
                    data={data}
                    query={filters}
                    onChange={setFilters}
                    loading={query.isLoading}
                    fetching={query.isFetching}
                    error={query.error}
                    retry={() => void query.refetch()}
                  />
                </>
                )
              ) : view === "projects" ? (
                <>
                  <header className="mentor-page-header">
                    <div className="min-w-0">
                      <h1>{t("mentorWorkspace.projects")}</h1>
                      <p>{t("mentorWorkspace.projectsPageHint")}</p>
                    </div>
                    {metrics && metrics.invitations > 0 ? (
                      <Button asChild size="sm" variant="outline" className="gap-1.5 shrink-0">
                        <Link to="/mentor-workspace?view=incoming">
                          <Inbox size={15} aria-hidden="true" />
                          <span>
                            {t("mentorWorkspace.invitations")} ({metrics.invitations})
                          </span>
                        </Link>
                      </Button>
                    ) : null}
                  </header>
                  <MentorProjects
                    data={data}
                    query={projectFilters}
                    loading={query.isLoading}
                    fetching={query.isFetching}
                    error={query.error}
                    retry={() => void query.refetch()}
                    returnTo={projectsReturnTo}
                    onChange={setProjectFilters}
                    onOpenProjectWork={(projectId, status = "ACTIONABLE") =>
                      openWorkWithFilter({ projectId, status, sort: "priority" })
                    }
                  />
                </>
              ) : query.isError ? (
                <SectionErrorState
                  error={query.error}
                  title={t("mentorWorkspace.loadError")}
                  onRetry={() => void query.refetch()}
                  retrying={query.isFetching}
                />
              ) : query.isLoading || !data || (view === "overview" && query.isPlaceholderData) ? (
                <PageSkeleton variant="mentor-overview" embedded />
              ) : (
                <MentorOverview
                  data={data}
                  fetching={query.isFetching}
                  refresh={() => void query.refetch()}
                  openWork={openWorkWithFilter}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
