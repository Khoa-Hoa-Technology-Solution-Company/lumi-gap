import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Archive, ArrowLeft, Eye, Loader2, PanelLeftOpen } from "lucide-react";
import type { GapAnalysisResult, ResearchGapItem } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageLoading } from "@/components/page-loading";
import { useProject } from "@/features/projects/hooks/use-projects";
import { useGaps } from "@/features/gaps";
import { gapSourceQuery, type GapAssessmentFilter, type GapSourceFilter } from "@/features/projects/components/gap-list-filters";
import { resolveProjectTab, projectSections, type ProjectTab } from "@/features/projects/components/project-section-nav";
import { WorkspaceOverviewPanel } from "@/features/projects/components/workspace-overview";
import { canLeaveWorkspace } from "@/features/projects/components/workspace-common";
import { ProjectSectionContent } from "@/features/projects/components/project-section-content";
import { WorkspaceBreadcrumb } from "@/components/layout/workspace-breadcrumb";
import "@/features/projects/project-workspace.css";
import type { PaperPickerSource } from "@/features/projects/components/project-paper-picker-dialog";
import { QuickChatTrigger, QuickChatPanel } from "@/features/projects/components/quick-chat-panel";
import { useQuickChatStore } from "@/features/projects/stores/quick-chat-store";
import { useAuthStore } from "@/stores/auth-store";
import { ProjectNextSteps } from "@/features/projects/components/project-next-steps";
import type { ManuscriptCreationDraft } from "@/features/manuscripts/manuscripts-panel";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { projectAccessDenied, useProjectMentorFallback } from "@/features/projects/hooks/use-mentor-project-entry";
import { MentorProjectWorkspace } from "@/features/projects/components/mentor-project-workspace";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { PublicProjectView } from "@/features/projects/components/public-project-view";
import { publicPortfolioPath } from "@/features/projects/utils/project-workspace-navigation";
import { useProjectWorkspaceShell } from "./projects-workspace";

type ContentLayoutVariant = "fluid" | "wide" | "contained";

const FLUID_PROJECT_TABS: ReadonlySet<ProjectTab> = new Set([
  "tasks",
  "papers",
  "chat",
]);

const WIDE_PROJECT_TABS: ReadonlySet<ProjectTab> = new Set([
  "overview",
  "gaps",
  "support",
  "manuscripts",
  "submissions",
]);

function resolveContentLayout(tab: ProjectTab): ContentLayoutVariant {
  if (FLUID_PROJECT_TABS.has(tab)) return "fluid";
  if (WIDE_PROJECT_TABS.has(tab)) return "wide";
  return "contained";
}

// Code-split heavy project tab workspaces so opening one tab does not pull in every other tab.
const AnalysisSetDiscovery = lazy(() => import("@/features/projects/components/analysis-set-discovery").then(m => ({ default: m.AnalysisSetDiscovery })));
const GapDetailDrawer = lazy(() => import("@/features/gaps/components/gap-detail-drawer").then(m => ({ default: m.GapDetailDrawer })));
const ProjectGapDiscovery = lazy(() => import("@/features/projects/components/project-gap-discovery").then(m => ({ default: m.ProjectGapDiscovery })));
const ProjectResearchWorkspace = lazy(() => import("@/features/projects/components/project-research-workspace").then(m => ({ default: m.ProjectResearchWorkspace })));
const ProjectGapList = lazy(() => import("@/features/projects/components/project-gap-results").then(m => ({ default: m.ProjectGapList })));
const ProjectDiscussionPanel = lazy(() => import("@/features/projects/components/project-discussion-panel").then(m => ({ default: m.ProjectDiscussionPanel })));
const ProjectLiteratureWorkspace = lazy(() => import("@/features/projects/components/project-literature-workspace").then(m => ({ default: m.ProjectLiteratureWorkspace })));
const ResearchLiterature = lazy(() => import("@/features/projects/components/research-literature").then(m => ({ default: m.ResearchLiterature })));
const WorkspacePlanPanel = lazy(() => import("@/features/projects/components/workspace-plan").then(m => ({ default: m.WorkspacePlanPanel })));
const WorkspaceTasksPanel = lazy(() => import("@/features/projects/components/workspace-tasks").then(m => ({ default: m.WorkspaceTasksPanel })));
const WorkspaceDiscussionsPanel = lazy(() => import("@/features/projects/components/workspace-discussions").then(m => ({ default: m.WorkspaceDiscussionsPanel })));
const ProjectPaperPickerDialog = lazy(() => import("@/features/projects/components/project-paper-picker-dialog").then(m => ({ default: m.ProjectPaperPickerDialog })));
const MentorProjectPanel = lazy(() => import("@/pages/academics/academic-support").then(m => ({ default: m.MentorProjectPanel })));
const ProjectTeamSettings = lazy(() => import("@/features/projects/components/project-team-settings").then(m => ({ default: m.ProjectTeamSettings })));
const ProjectContributionsWorkspace = lazy(() => import("@/features/projects/components/project-contributions-workspace").then(m => ({ default: m.ProjectContributionsWorkspace })));
const ManuscriptsPanel = lazy(() => import("@/features/manuscripts/manuscripts-panel").then(m => ({ default: m.ManuscriptsPanel })));
const ProjectSubmissionsPanel = lazy(() => import("@/features/projects/components/project-submissions-panel").then(m => ({ default: m.ProjectSubmissionsPanel })));
const ProjectOutcomesWorkspace = lazy(() => import("@/features/projects/components/project-outcomes-workspace").then(m => ({ default: m.ProjectOutcomesWorkspace })));

function ProjectTabFallback() {
  return (
    <div className="space-y-3 py-2" role="status">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-44 w-full rounded-xl" />
    </div>
  );
}

export function ProjectDetailPage() {
  const currentUser = useAuthStore(s => s.user);
  const { t, language } = useI18n();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const publicPreview = searchParams.get("preview") === "public";
  const { data: project, isLoading, isError, error, isFetching, refetch } = useProject(id, publicPreview ? "public" : undefined);
  const mentorFallback = Boolean(!publicPreview && currentUser && (projectAccessDenied(error) || project?.isPublicSummary));
  const mentorEntry = useProjectMentorFallback(id, mentorFallback);
  const tabParam = searchParams.get("tab");
  const legacyCloseout = ["outcomes", "closeout"].includes(tabParam ?? "") && (
    tabParam === "closeout" || ["closeout", "completion"].includes(searchParams.get("outcomeTab") ?? searchParams.get("outcome") ?? searchParams.get("view") ?? "")
  );
  const activeTab = legacyCloseout ? "members" : resolveProjectTab(tabParam);
  useEffect(() => {
    if (legacyCloseout) {
      const params = new URLSearchParams(searchParams);
      params.set("tab", "members");
      params.set("team", "settings");
      params.set("section", "lifecycle");
      for (const key of ["outcomeTab", "outcome", "view"]) params.delete(key);
      setSearchParams(params, { replace: true });
    }
  }, [legacyCloseout, searchParams, setSearchParams]);
  useEffect(() => {
    if (tabParam !== "reports") return;
    const params = new URLSearchParams(searchParams);
    params.set("tab", "manuscripts");
    setSearchParams(params, { replace: true });
  }, [tabParam, searchParams, setSearchParams]);
  const setActiveTab = async (tab: ProjectTab, settings = false) => {
    if (!(await canLeaveWorkspace())) return;
    const params = new URLSearchParams(searchParams);
    params.set("tab", tab);
    params.delete("submission");
    if (settings) params.set("team", "settings"); else params.delete("team");
    setSearchParams(params, { replace: true });
  };
  const [autoOpenGap, setAutoOpenGap] = useState(false);
  const [paperPickerOpen, setPaperPickerOpen] = useState(false);
  const [paperPickerSource, setPaperPickerSource] = useState<PaperPickerSource | { semanticQuery: string }>("search");
  const [manuscriptDraft, setManuscriptDraft] = useState<ManuscriptCreationDraft>();
  const isQuickChatOpen = useQuickChatStore((s) => s.isOpen && s.activeProjectId === project?._id);
  const lastQuickChatUserRef = useRef(currentUser?.id);
  useEffect(() => {
    if (lastQuickChatUserRef.current && lastQuickChatUserRef.current !== currentUser?.id) {
      useQuickChatStore.getState().closeChat();
    }
    lastQuickChatUserRef.current = currentUser?.id;
  }, [currentUser?.id]);
  const canAccessChat = Boolean(project && !project.isPublicSummary && project.accessRole);
  const showQuickChatDock = canAccessChat && isQuickChatOpen && activeTab !== "chat";
  const workspaceShell = useProjectWorkspaceShell();
  const contentLayout: ContentLayoutVariant = resolveContentLayout(activeTab);

  if (isLoading) {
    return (
      <div className="project-workspace">
        <PageLoading className="min-h-[450px] items-start pt-8" />
      </div>
    );
  }

  if (mentorFallback && mentorEntry.isLoading) return <div className="project-page-width py-6" role="status"><Skeleton className="h-10 w-64" /><Skeleton className="mt-5 h-64 w-full" /><span className="sr-only">Đang tải không gian cố vấn…</span></div>;
  if (mentorFallback && mentorEntry.data) {
    if (currentUser?.academicRole === "LECTURER") {
      return <Navigate to={mentorWorkspaceDestination(`${location.pathname}${location.search}${location.hash}`)} replace />;
    }
    return <MentorProjectWorkspace data={mentorEntry.data} />;
  }

  const invitationHint = (
    <p className="text-sm text-muted-foreground">
      {t("Ask the project leader to invite you, or check your invitations with the account they invited.")}{" "}
      <Link className="font-medium text-primary underline underline-offset-2" to="/projects?view=invitations">
        {t("View project invitations")}
      </Link>
    </p>
  );
  const unavailable = projectAccessDenied(error);
  if (!project || unavailable || (project.isPublicSummary && isError)) {
    return (
      <div className="project-workspace">
        <div className="project-page-width">
          {currentUser && <Link to="/projects" className="project-breadcrumb hover:text-primary">{t("Back to projects")}</Link>}
          <div className="border-y py-12 text-center text-muted-foreground space-y-3" role="status">
            <p className="font-medium text-foreground">{isError && !unavailable ? t("The project could not be loaded. Refresh and try again.") : t("Project not found or you do not have access.")}</p>
            {unavailable && currentUser && invitationHint}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {isError && !unavailable ? <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t("Try again")}</Button> : null}
              {unavailable && currentUser ? (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/profile?tab=contributions&contributionProjectId=${encodeURIComponent(id ?? "")}`}>{t("View personal contribution history")}</Link>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (project.isPublicSummary) {
    if (!currentUser) {
      return <div className="px-4 sm:px-6"><PublicProjectView project={project} guest /></div>;
    }
    const portfolioBack = publicPreview ? publicPortfolioPath(location.state?.fromPortfolio) : undefined;
    const hasPublicResults = Boolean(project.publicResearch?.outputs.length || project.publicResearch?.publications.length);
    return (
      <div className="project-workspace min-w-0 flex-1 overflow-y-auto bg-card max-[899px]:min-h-[calc(100dvh-var(--app-header-height))]">
        {!publicPreview && activeTab !== "overview" && (
          <div className="border-b border-border bg-surface-2 px-4 sm:px-6" role="status">
            <div className="project-content-frame space-y-1 py-3 text-sm" data-content-layout="contained">
              <p className="font-medium text-foreground">
                {activeTab === "manuscripts"
                  ? t("You do not have access to the manuscripts. You can view the public project summary below.")
                  : t("You do not have access to this section. You can view the public project summary below.")}
              </p>
              {invitationHint}
            </div>
          </div>
        )}
        {publicPreview && (
          <div className="border-b border-border bg-surface-2 px-4 sm:px-6" data-no-i18n>
            <div className="project-content-frame flex flex-wrap items-center justify-between gap-3 py-2.5 text-[13px]" data-content-layout="contained">
              <div className="flex items-start gap-2 text-foreground">
                <Eye className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  {language === "vi"
                    ? "Đây là trang dự án mà khách truy cập nhìn thấy."
                    : "This is the project page visitors see."}
                  {!hasPublicResults && <p className="mt-0.5 text-xs text-muted-foreground">
                    {language === "vi" ? "Chưa có công bố hoặc sản phẩm hiển thị công khai." : "No publications or outputs are visible to visitors yet."}
                  </p>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link to={"/projects/" + project._id + "?tab=members&team=settings&section=privacy"}>
                    <span>{language === "vi" ? "Cài đặt hiển thị công khai" : "Public visibility settings"}</span>
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link to={portfolioBack ?? "/projects/" + project._id}>
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{portfolioBack ? (language === "vi" ? "Quay lại hồ sơ" : "Back to profile") : (language === "vi" ? "Quay lại dự án" : t("Back to project"))}</span>
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        )}
        <div className="px-4 sm:px-6">
          <PublicProjectView project={project} />
        </div>
      </div>
    );
  }

  return (
    <div className="project-workspace" data-active-tab={activeTab}>
      <div
        className="project-page-width project-detail-page"
        data-content-layout={contentLayout}
        data-active-tab={activeTab}
      >
        <div className="project-detail-topbar">
          <div className="project-detail-topbar-left">
            {workspaceShell?.projectSidebarCollapsed ? (
              <button
                type="button"
                className="project-sidebar-reopen-btn"
                onClick={() => workspaceShell.toggleProjectSidebar(false)}
                aria-label={t("Show project sidebar")}
                title={t("Show project sidebar")}
              >
                <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("Show project sidebar")}</span>
              </button>
            ) : null}
            <WorkspaceBreadcrumb
              items={(() => {
                const activeSectionLabel = t(projectSections.find(s => s.key === activeTab)?.label ?? "Overview");
                const selectedSubmission = searchParams.get("submission");
                const base = [
                  { label: project.title, href: `/projects/${project._id}?tab=overview` },
                ];
                if (activeTab === "submissions" && selectedSubmission && selectedSubmission !== "new") {
                  return [
                    ...base,
                    { label: activeSectionLabel, href: `/projects/${project._id}?tab=submissions` },
                    { label: t("Chi tiết bản thảo"), active: true },
                  ];
                }
                return [
                  ...base,
                  { label: activeSectionLabel, active: true },
                ];
              })()}
              className="mb-0"
            />
          </div>
          {canAccessChat && activeTab !== "chat" && (
            <QuickChatTrigger projectId={project._id} />
          )}
        </div>

        <div
          className="project-content-frame"
          data-content-layout={contentLayout}
          data-active-tab={activeTab}
        >
        {project.status === "ARCHIVED" ? (
          <p role="status" className="flex items-center gap-2 rounded-lg border bg-[hsl(var(--content-bg))] px-4 py-3 text-sm text-muted-foreground mb-4">
            <Archive className="h-4 w-4 shrink-0" />
            {t("Archived projects are read-only.")}
          </p>
        ) : null}

        <>
            {activeTab === "overview" && (
              <ProjectNextSteps
                key={project._id}
                project={project}
                onAddPaper={() => {
                  setPaperPickerSource("search");
                  setPaperPickerOpen(true);
                }}
                onNavigate={(tab, settings) => setActiveTab(tab, settings)}
              />
            )}
            <div className={cn("project-workspace-layout", showQuickChatDock && "has-quick-chat")}>
              <div className="project-workspace-shell">
                <ProjectSectionContent activeTab={activeTab}>
                  <Suspense fallback={<ProjectTabFallback />}>
                    {activeTab === "overview" && <section id="project-panel-overview" role="tabpanel" aria-labelledby="project-tab-overview"><WorkspaceOverviewPanel project={project} /></section>}
                    {activeTab === "manuscripts" && <section id="project-panel-manuscripts" role="tabpanel" aria-labelledby="project-tab-manuscripts"><ManuscriptsPanel projectId={project._id} readOnly={project.status === "ARCHIVED" || !project.accessRole} isOwner={project.accessRole === "OWNER"} manuscriptCreationPolicy={project.manuscriptCreationPolicy ?? "ALL_MEMBERS"} projectVersion={project.version} canManageGithub={project.accessRole === "OWNER"} draft={manuscriptDraft} onDraftConsumed={() => setManuscriptDraft(undefined)} /></section>}
                    {activeTab === "plan" && <section id="project-panel-plan" role="tabpanel" aria-labelledby="project-tab-plan"><WorkspacePlanPanel projectId={project._id} /></section>}
                    {activeTab === "tasks" && <section id="project-panel-tasks" role="tabpanel" aria-labelledby="project-tab-tasks"><WorkspaceTasksPanel projectId={project._id} readOnly={project.status === "ARCHIVED" || !project.accessRole} /></section>}
                    {activeTab === "submissions" && <section id="project-panel-submissions" role="tabpanel" aria-labelledby="project-tab-submissions">
                      <ProjectSubmissionsPanel projectId={project._id} projectTitle={project.title} readOnly={project.status === "ARCHIVED" || !project.accessRole} isOwner={project.accessRole === "OWNER"} />
                    </section>}
                    {activeTab === "outcomes" && <section id="project-panel-outcomes" role="tabpanel" aria-labelledby="project-tab-outcomes">
                      <ProjectOutcomesWorkspace
                        projectId={project._id}
                        canEdit={project.status !== "ARCHIVED" && Boolean(project.accessRole)}
                        isOwner={project.accessRole === "OWNER"}
                      />
                    </section>}
                    {activeTab === "papers" && (
                      <section id="project-panel-papers" role="tabpanel" aria-labelledby="project-tab-papers">
                        <ResearchLiterature onAddPaper={() => { setPaperPickerSource("search"); setPaperPickerOpen(true); }} projectId={project._id} readOnly={project.status === "ARCHIVED" || !project.accessRole}>
                          <ProjectLiteratureWorkspace
                            projectId={project._id}
                            papers={project.papers}
                            screeningMode={project.screeningMode}
                            readOnly={project.status === "ARCHIVED" || !project.accessRole}
                            onRequestAddPaper={(source = "search") => { setPaperPickerSource(source); setPaperPickerOpen(true); }}
                            onViewEvidence={() => { setAutoOpenGap(false); setSearchParams({ tab: "papers", view: "evidence" }); }}
                          />
                        </ResearchLiterature>
                      </section>
                    )}
                    {activeTab === "members" && (
                      <section id="project-panel-members" role="tabpanel" aria-labelledby="project-tab-members">
                        <ProjectTeamSettings key={project._id} project={project} />
                      </section>
                    )}
                    {activeTab === "support" && <div role="tabpanel" id="project-panel-support" aria-labelledby="project-tab-support"><MentorProjectPanel projectId={id!} /></div>}
                    {activeTab === "contributions" && (
                      <section id="project-panel-contributions" role="tabpanel" aria-labelledby="project-tab-contributions">
                        <ProjectContributionsWorkspace
                          projectId={project._id}
                          currentUserId={currentUser?.id ?? ""}
                          isOwner={project.accessRole === "OWNER"}
                          readOnly={project.status === "ARCHIVED" || !project.accessRole}
                          isPublic={project.visibility === "PUBLIC"}
                        />
                      </section>
                    )}
                    {activeTab === "gaps" && (
                      <section id="project-panel-gaps" role="tabpanel" aria-labelledby="project-tab-gaps">
                        <ProjectResearchWorkspace projectId={project._id} readOnly={project.status === "ARCHIVED" || !project.accessRole}>
                          <GapsTab
                            projectId={project._id}
                            defaultTopic={project.title}
                            openOnInit={autoOpenGap}
                            onOpenChange={setAutoOpenGap}
                            onDraftProposal={project.status === "ARCHIVED" || !project.accessRole ? undefined : async (gap) => {
                              if (!(await canLeaveWorkspace())) return;
                              setManuscriptDraft({
                                title: `${t("Research proposal")}: ${gap.title}`.slice(0, 160),
                                description: (gap.suggestedResearchQuestion || gap.description || "").slice(0, 2000),
                                documentType: "RESEARCH_PROPOSAL",
                                template: "PROPOSAL",
                                researchLink: { kind: "GAP", id: gap.id },
                              });
                              const params = new URLSearchParams(searchParams);
                              params.set("tab", "manuscripts");
                              params.delete("gap");
                              params.delete("gapStatus");
                              params.delete("submission");
                              params.delete("team");
                              setSearchParams(params, { replace: true });
                            }}
                          />
                        </ProjectResearchWorkspace>
                      </section>
                    )}
                    {activeTab === "chat" && (
                      <section id="project-panel-chat" role="tabpanel" aria-labelledby="project-tab-chat">
                        <WorkspaceDiscussionsPanel projectId={project._id} readOnly={project.status === "ARCHIVED" || !project.accessRole} owner={project.accessRole === "OWNER"} legacyChat={<ProjectDiscussionPanel
                          projectId={project._id}
                          paperCount={project.papers?.length || 0}
                          ownerId={project.ownerId}
                          onAddPapers={project.status === "ARCHIVED" || project.status === "COMPLETED" || !project.accessRole ? undefined : semanticQuery => {
                            setPaperPickerSource(semanticQuery === undefined ? "search" : { semanticQuery });
                            setPaperPickerOpen(true);
                          }}
                        />} />
                      </section>
                    )}
                  </Suspense>
                </ProjectSectionContent>
              </div>
              {showQuickChatDock && (
                <QuickChatPanel
                  projectId={project._id}
                  ownerId={project.ownerId}
                  readOnly={project.status === "ARCHIVED" || !project.accessRole}
                />
              )}
            </div>
            {paperPickerOpen ? (
              <Suspense fallback={null}>
                <ProjectPaperPickerDialog
                  initialSource={typeof paperPickerSource === "string" ? paperPickerSource : "search"}
                  semanticQuery={typeof paperPickerSource === "string" ? undefined : paperPickerSource.semanticQuery}
                  readOnly={project.status === "ARCHIVED" || !project.accessRole}
                  projectId={project._id}
                  papers={project.papers ?? []}
                  open={paperPickerOpen}
                  onOpenChange={open => {
                    setPaperPickerOpen(open);
                    if (!open) setPaperPickerSource("search");
                  }}
                />
              </Suspense>
            ) : null}
          </>
        </div>
      </div>
    </div>
  );
}

function GapsTab({
  projectId,
  defaultTopic,
  openOnInit,
  onOpenChange,
  onDraftProposal
}: {
  projectId: string;
  defaultTopic?: string;
  openOnInit?: boolean;
  onOpenChange?: (open: boolean) => void;
  onDraftProposal?: (gap: ResearchGapItem) => void;
}) {
  const [page, setPage] = useState(1);
  const [gapParams, setGapParams] = useSearchParams();
  const linkedGapId = gapParams.get("gap");
  const linkedGapStatus = gapParams.get("gapStatus") === "dismissed" ? "dismissed" : gapParams.get("gapStatus") === "resolved" ? "resolved" : "active";
  const analysisSetId = gapParams.get("analysisSet");
  const [latestAnalysis, setLatestAnalysis] = useState<GapAnalysisResult | null>(null);
  const { data: currentProject } = useProject(projectId);
  const readOnly = currentProject?.status === "ARCHIVED" || !currentProject?.accessRole;
  const [source, setSource] = useState<GapSourceFilter>("all");
  const [assessment, setAssessment] = useState<GapAssessmentFilter>("all");
  const running = latestAnalysis?.status === "queued" || latestAnalysis?.status === "analyzing";
  const ready = latestAnalysis?.status === "ready";
  // One list for every candidate (AI analyses, team proposals, imported ideas); a saved paper set lists its own analysis only.
  const { data: gapsData, isLoading, isError, refetch } = useGaps({
    projectId, status: "active", page, pageSize: 20, sortBy: "newest",
    ...(analysisSetId ? { analysisId: latestAnalysis?.id } : gapSourceQuery(source)),
    ...(assessment === "all" ? {} : { assessmentStatus: assessment }),
  }, !analysisSetId || ready);

  const [selectedGap, setSelectedGap] = useState<ResearchGapItem | null>(null);
  useEffect(() => { setSelectedGap(null); setSource("all"); setAssessment("all"); }, [projectId]);
  // Deep link (?gap=<id>) from research questions and limitations: open that candidate's drawer.
  const { data: linkedGap, isPlaceholderData: linkedGapPending } = useGaps({ projectId, gapId: linkedGapId ?? undefined, status: linkedGapStatus, page: 1, pageSize: 1 }, Boolean(linkedGapId));
  useEffect(() => { const gap = linkedGap?.data[0]; if (linkedGapId && gap && !linkedGapPending) setSelectedGap(gap); }, [linkedGapId, linkedGap, linkedGapPending]);
  const closeGap = () => {
    setSelectedGap(null);
    if (linkedGapId) { const next = new URLSearchParams(gapParams); next.delete("gap"); next.delete("gapStatus"); setGapParams(next, { replace: true }); }
  };

  useEffect(() => { if (openOnInit) onOpenChange?.(false); }, [openOnInit, onOpenChange]);
  useEffect(() => { setPage(1); }, [projectId, analysisSetId, latestAnalysis?.id, source, assessment]);

  const total = gapsData?.meta?.total ?? gapsData?.data.length ?? 0;
  // Nothing to list yet: during the first analysis only its progress is shown.
  const showList = analysisSetId ? ready : !(running && !isLoading && !isError && total === 0 && source === "all" && assessment === "all");

  return (
    <div className="space-y-6 mt-2">
      {analysisSetId ? <AnalysisSetDiscovery key={`${projectId}:${analysisSetId}`} projectId={projectId} setId={analysisSetId} readOnly={readOnly} onAnalysisChange={setLatestAnalysis} /> : <ProjectGapDiscovery key={projectId} projectId={projectId} defaultTopic={defaultTopic} readOnly={readOnly} onAnalysisChange={setLatestAnalysis} />}
      {showList && <ProjectGapList
        projectId={projectId}
        gaps={gapsData?.data ?? []}
        total={total}
        page={page}
        totalPages={gapsData?.meta?.totalPages ?? 1}
        onPage={setPage}
        source={source}
        onSource={setSource}
        assessment={assessment}
        onAssessment={setAssessment}
        onOpen={setSelectedGap}
        highlightAnalysisId={ready ? latestAnalysis.id : undefined}
        loading={isLoading}
        error={isError}
        onRetry={() => void refetch()}
        readOnly={readOnly}
        topic={defaultTopic ?? ""}
        onShowAll={analysisSetId ? () => {
          const next = new URLSearchParams(gapParams);
          next.delete("analysisSet");
          next.delete("analysisRun");
          setGapParams(next);
        } : undefined}
      />}

      <GapDetailDrawer
        researchProjectId={projectId}
        gap={gapsData?.data.find(item => item.id === selectedGap?.id) ?? selectedGap}
        isOpen={selectedGap !== null}
        onClose={closeGap}
        onDraftProposal={onDraftProposal}
      />
    </div>
  );
}
