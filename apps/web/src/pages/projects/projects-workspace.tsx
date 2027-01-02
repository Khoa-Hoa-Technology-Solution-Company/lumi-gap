import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, FolderOpen, PanelLeft, PanelLeftOpen, Trash2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { PageLoading } from "@/components/page-loading";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { useProject, useProjects } from "@/features/projects/hooks/use-projects";
import { readProjectSearchFilters, selectDirectoryProjects } from "@/features/projects/utils/project-directory";
import { projectWorkspaceHref, readLastVisitedProject, writeLastVisitedProject } from "@/features/projects/utils/project-workspace-navigation";
import { ProjectsListPage } from "./projects-list";
import { ProjectSectionNav, projectSections, resolveProjectTab, type ProjectTab } from "@/features/projects/components/project-section-nav";
import { canLeaveWorkspace } from "@/features/projects/components/workspace-common";
import { useProjectMentorFallback } from "@/features/projects/hooks/use-mentor-project-entry";
import { useProjectChatUnread } from "@/features/projects/hooks/use-project-team-chat-unread";
import { MentorProjectNav } from "@/features/projects/components/mentor-project-workspace";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { useMentoredProjects } from "@/features/projects/hooks/use-mentored-projects";
import { AppSingleSidebar, useSidebarCollapse } from "@/components/layout/app-single-sidebar";
import { cn } from "@/utils/cn";
import "@/features/projects/project-browser.css";
import "@/features/projects/workspace-coordination.css";

export interface ProjectWorkspaceShellContext {
  projectSidebarCollapsed: boolean;
  toggleProjectSidebar: (val?: boolean) => void;
}

export function useProjectWorkspaceShell(): ProjectWorkspaceShellContext | null {
  return useOutletContext<ProjectWorkspaceShellContext | null>() ?? null;
}

export function ProjectsWorkspacePage() {
  const user = useAuthStore(state => state.user);
  const { id } = useParams();
  const location = useLocation();
  const [params] = useSearchParams();
  const { t } = useI18n();
  const [collapsed, toggleCollapse] = useSidebarCollapse();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const publicPreview = params.get("preview") === "public";
  const { data: currentProject, isLoading: currentProjectLoading, error: currentProjectError } = useProject(publicPreview ? undefined : id);
  const currentProjectStatus = (currentProjectError as { response?: { status?: number } } | null)?.response?.status;
  const lecturerNeedsMentorCheck = Boolean(
    id && !publicPreview && user?.academicRole === "LECTURER" && !currentProject?.accessRole
      && (currentProjectStatus === 403 || currentProjectStatus === 404 || currentProject?.isPublicSummary),
  );
  const lecturerMentorEntry = useProjectMentorFallback(id, lecturerNeedsMentorCheck);
  const activeTab = resolveProjectTab(params.get("tab"));
  const activeSectionLabel = t(projectSections.find(section => section.key === activeTab)?.label ?? "Overview");

  useEffect(() => {
    setMobileNavOpen(false);
  }, [id, activeTab]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    const media = window.matchMedia?.("(min-width: 900px)");
    const onResize = () => {
      if (media?.matches) setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    media?.addEventListener?.("change", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      media?.removeEventListener?.("change", onResize);
    };
  }, [mobileNavOpen]);

  // Public summary links remain available without loading a personal project library.
  if (publicPreview || !user || (user.systemRole !== "ADMIN" && !user.emailVerifiedAt)) return <Outlet />;
  // Verified mentors opening a legacy /projects/:id link must transition straight to Mentor Workspace
  // without flashing or mounting the student project shell.
  if (id && user.academicRole === "LECTURER") {
    if (currentProjectLoading || (lecturerNeedsMentorCheck && lecturerMentorEntry.isLoading)) {
      return <div className="project-workspace flex min-h-screen items-center justify-center"><PageLoading /></div>;
    }
    if (lecturerNeedsMentorCheck && lecturerMentorEntry.data) {
      return <Navigate to={mentorWorkspaceDestination(`${location.pathname}${location.search}${location.hash}`)} replace />;
    }
  }
  // Old links must not hide projects behind controls that no longer exist.
  const showDirectory = !id && (user.academicRole === "LECTURER" || params.get("view") === "directory");
  if (!showDirectory && ["scope", "status", "sort"].some(key => params.has(key))) {
    const search = new URLSearchParams(params);
    ["scope", "status", "sort"].forEach(key => search.delete(key));
    return <Navigate to={{ pathname: location.pathname, search: search.toString(), hash: location.hash }} replace />;
  }
  return <div className={cn("projects-page project-browser", collapsed && "sidebar-collapsed")}>
    <div className="project-mobile-bar">
      <button
        type="button"
        className="project-mobile-bar-trigger"
        aria-expanded={mobileNavOpen}
        aria-controls="project-workspace-sidebar"
        onClick={() => setMobileNavOpen(open => !open)}
      >
        <PanelLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate font-semibold text-foreground">{currentProject?.title ?? t("Projects")}</span>
        {id && (
          <>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            <span className="truncate text-muted-foreground">{activeSectionLabel}</span>
          </>
        )}
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform", mobileNavOpen && "rotate-180")} aria-hidden="true" />
      </button>
    </div>
    {mobileNavOpen ? (
      <div
        aria-hidden="true"
        className="project-sidebar-scrim"
        onClick={closeMobileNav}
      />
    ) : null}
    <aside
      id="project-workspace-sidebar"
      className="project-browser-sidebar"
      data-mobile-open={mobileNavOpen ? "true" : undefined}
    >
      <div className="project-sidebar-drawer-head">
        <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("Project sections")}</span>
        <button
          type="button"
          className="project-sidebar-drawer-close"
          onClick={closeMobileNav}
          aria-label={t("Close navigation")}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <WorkspaceSidebar collapsed={collapsed && !mobileNavOpen} onToggleCollapse={toggleCollapse} onNavigate={closeMobileNav} />
    </aside>
    <div className="project-browser-panel">
      {collapsed && !id ? (
        <div className="project-directory-reopen-bar">
          <button
            type="button"
            className="project-sidebar-reopen-btn"
            onClick={() => toggleCollapse(false)}
            aria-label={t("Show project sidebar")}
          >
            <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("Show project sidebar")}</span>
          </button>
        </div>
      ) : null}
      <Suspense fallback={<ProjectWorkspaceLoading />}>
        <Outlet key={id} context={{ projectSidebarCollapsed: collapsed, toggleProjectSidebar: toggleCollapse } satisfies ProjectWorkspaceShellContext} />
      </Suspense>
    </div>
  </div>;
}

function WorkspaceSidebar({
  collapsed,
  onToggleCollapse,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggleCollapse?: (val?: boolean) => void;
  onNavigate?: () => void;
}) {
  const { id } = useParams();
  const { t, language } = useI18n();
  const user = useAuthStore(state => state.user);
  const userId = user?.id;
  const { data: projects, isLoading: projectsLoading, isFetching: projectsFetching, isError: projectsError } = useProjects();
  const mentoring = useMentoredProjects(user?.academicRole !== "LECTURER");
  const { data: currentProject, isLoading: projectLoading, error: projectError } = useProject(id);
  const [params, setParams] = useSearchParams();
  const detailsRef = useRef<HTMLDetailsElement>(null);

  // Detail carries fresh counts and access after mutations; the library may
  // still contain an older row while its background refresh is in progress.
  const status = (projectError as { response?: { status?: number } } | null)?.response?.status;
  const unavailable = status === 403 || status === 404;
  const { data: mentor } = useProjectMentorFallback(id, Boolean(id && (unavailable || currentProject?.isPublicSummary)));
  const project = unavailable ? undefined : currentProject ? (currentProject.accessRole ? currentProject : undefined) : projects?.find(item => item._id === id);
  const { totalUnreadCount: chatUnreadCount, supportAttentionCount, markSupportAttentionSeen } = useProjectChatUnread(id, Boolean(id && project));
  const loading = !!id && !unavailable && !project && (projectsLoading || projectLoading);
  // The directory redirects as soon as its query settles. Opening its picker
  // before that decision flashes a dropdown on the first visit.
  const directoryNeedsChoice = user?.academicRole !== "LECTURER" && !id && !mentoring.isLoading && !mentoring.data?.length && !mentoring.isError && !["directory", "invitations", "trash"].includes(params.get("view") ?? "") && (
    params.get("create") === "1" ||
    (!projectsLoading && !projectsFetching && (
      projectsError ||
      !selectDirectoryProjects(projects ?? [], readProjectSearchFilters(params), userId, language).length
    ))
  );
  // With no project open the list sits inside the sidebar; collapsed, only the icon
  // shows and the list opens as the floating panel beside the rail.
  const inlinePicker = directoryNeedsChoice && !collapsed;
  const active = resolveProjectTab(params.get("tab"));
  const rawTab = params.get("tab");
  const supportViewParam = params.get("view");
  const guidanceSectionParam = params.get("guidanceSection");
  useEffect(() => {
    if (active === "support" && supportAttentionCount > 0 && (supportViewParam === "mentors" || guidanceSectionParam === "proposals")) {
      markSupportAttentionSeen?.();
    }
  }, [active, supportAttentionCount, supportViewParam, guidanceSectionParam, markSupportAttentionSeen]);
  useEffect(() => {
    if (!userId || !id || (!project && (!mentor || user?.academicRole === "LECTURER"))) return;
    writeLastVisitedProject(userId, id, rawTab);
  }, [userId, id, project, mentor, rawTab, user?.academicRole]);
  const navigate = async (tab: ProjectTab) => {
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams();
    next.set("tab", tab);
    if (tab === "support" && supportAttentionCount > 0) {
      next.set("view", "mentors");
      next.set("guidance", "1");
      next.set("guidanceSection", "proposals");
      markSupportAttentionSeen?.();
    }
    if (params.get("q")) next.set("q", params.get("q")!);
    setParams(next);
    onNavigate?.();
  };

  useEffect(() => {
    // Only the floating switcher closes on its own; the inline list (no project open) stays put.
    const floatingOpen = () => Boolean(detailsRef.current?.open && !detailsRef.current.classList.contains("coord-project-picker--inline"));
    const handlePointerDown = (event: PointerEvent) => {
      if (floatingOpen() && !detailsRef.current!.contains(event.target as Node)) {
        detailsRef.current!.removeAttribute("open");
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && floatingOpen()) {
        detailsRef.current!.removeAttribute("open");
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handlePopoverClick = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest("a") || target.closest(".project-switcher-item")) {
      detailsRef.current?.removeAttribute("open");
      onNavigate?.();
    }
  };

  if (mentor && (unavailable || currentProject?.isPublicSummary)) {
    if (user?.academicRole === "LECTURER") return null;
    return <div className="space-y-4 p-3" data-no-i18n><div className="border-b pb-4"><p className="break-words font-semibold">{mentor.title}</p><p className="mt-1 text-xs text-muted-foreground">Cố vấn dự án</p></div><MentorProjectNav /></div>;
  }

  const canAccessMentor = Boolean(
    user?.academicRole === "LECTURER" ||
    (mentoring.data && mentoring.data.length > 0) ||
    user?.systemRole === "ADMIN"
  );

  return (
    <AppSingleSidebar
      activeWorkspace="research"
      canAccessMentor={canAccessMentor}
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
      currentProjectId={id}
      researchProjects={projects}
    >
      <details ref={detailsRef} className={cn("coord-project-picker", inlinePicker && "coord-project-picker--inline")} open={inlinePicker || undefined} key={`${id ? "selected" : "directory"}-${inlinePicker}`}>
        <summary className="group" title={`${project?.title ?? t("Projects")} · ${t("Switch project")}`} aria-label={t("Switch project")}>
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-md bg-muted border border-border/80 text-muted-foreground flex items-center justify-center shrink-0 group-hover:text-foreground transition-colors">
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block font-semibold text-[13px] leading-snug truncate text-foreground">{project?.title ?? t("Projects")}</span>
              <small className="block text-[11px] font-medium text-muted-foreground group-hover:text-foreground transition-colors">{t("Switch project")}</small>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0 group-hover:text-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="coord-project-picker-popover" onClick={handlePopoverClick}>
          <ProjectsListPage compact />
        </div>
      </details>
      {id && (project || loading) && <ProjectSectionNav activeTab={active} onChange={navigate} paperCount={project?.paperCount ?? 0} memberCount={project?.memberCount ?? 0} chatUnreadCount={chatUnreadCount} supportAttentionCount={supportAttentionCount} loading={loading} collapsed={collapsed} />}
    </AppSingleSidebar>
  );
}

function ProjectWorkspaceLoading() {
  return (
    <div className="project-browser-loading">
      <PageLoading className="min-h-[450px] items-start pt-8" />
    </div>
  );
}

export function ProjectWorkspaceStart() {
  const { data: projects, isLoading, isError, isFetching } = useProjects();
  const user = useAuthStore(state => state.user);
  const userId = user?.id;
  const mentoring = useMentoredProjects(user?.academicRole !== "LECTURER");
  const { t, language } = useI18n();
  const [params] = useSearchParams();
  const saved = readLastVisitedProject(userId);
  const candidates = useMemo(() => selectDirectoryProjects(projects ?? [], readProjectSearchFilters(params), userId, language), [projects, params, userId, language]);
  const savedProject = saved ? candidates.find(project => project._id === saved.projectId) : undefined;
  const first = candidates.find(project => project.status !== "ARCHIVED") ?? candidates[0];
  if (params.get("view") === "trash") return <ProjectsListPage trashOnly />;
  if (params.get("view") === "invitations") return <ProjectsListPage invitationsOnly />;
  // A breadcrumb explicitly requests the list. Plain /projects still resumes the last workspace.
  if (params.get("view") === "directory" || user?.academicRole === "LECTURER") return <ProjectsListPage />;
  if (isLoading || mentoring.isLoading) return <ProjectWorkspaceLoading />;
  if (mentoring.isError || (!mentoring.error && mentoring.data?.length)) return <ProjectsListPage />;
  // Confirm the refreshed library before redirecting: a cached project may have
  // just been deleted or left by this user. Keep the workspace steady while
  // creating a project (?create=1) so refetches do not flash a full-page loader.
  if (isFetching && params.get("create") !== "1") return <ProjectWorkspaceLoading />;
  const target = savedProject ?? first;
  if (target && !isError && params.get("create") !== "1") return <Navigate to={projectWorkspaceHref(target._id, params, savedProject ? saved?.tab : undefined)} replace />;
  return <div className="project-browser-welcome" data-no-i18n>
    <FolderOpen aria-hidden="true" />
    <h1>{t(projects?.length ? "Choose a project" : "Your research workspace")}</h1>
    <p>{t(projects?.length ? "Choose a project to open its literature, research outputs and team." : "Create a project to bring your literature, research outputs and team together.")}</p>
    <div className="mt-5 flex justify-center">
      <Link to="/projects?view=trash" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline">
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        <span>{t("Trash")}</span>
      </Link>
    </div>
  </div>;
}
