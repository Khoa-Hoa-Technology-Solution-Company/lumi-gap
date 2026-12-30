import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { isAdminSystemRole, type IProject, type NotificationItem, type ResearchStage } from "@trend/shared-types";
import {
  ArrowUpRight,
  Bell,
  UsersRound,
  GraduationCap,
  Compass,
  BookOpen,
  Filter,
  CheckCircle2,
  FileSpreadsheet,
  HelpCircle,
  CheckSquare,
  Clock,
  AlertTriangle,
  TrendingUp,
  Layers,
  FileText,
  Globe2,
  LockKeyhole,
  Clock3,
  CalendarDays,
  Settings2,
  Info,
  FileBarChart2,
  Flag,
  ShieldCheck,
  AlertCircle,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { useNotifications, useMarkNotificationRead } from "@/features/notifications";
import { getNotificationDestination } from "@/features/notifications/utils/notification-destination";
import { workspaceApi } from "../api/workspace.api";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceCommand, useWorkspaceOverview } from "../hooks/use-workspace";
import { ProjectTrendEvidence } from "@/features/trends/components/project-trend-evidence";
import { approachLabels, formatRelativeActivity, projectSectionHref, stageLabels, taskLabels, WorkspaceDate, WorkspaceError, WorkspaceLoading } from "./workspace-common";
import { LiteratureScreeningFunnel } from "./workspace-overview-widgets";
import { ResearchProgressUpdateDialog } from "./research-progress-update-dialog";

export function WorkspaceStageSelector({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const overview = useWorkspaceOverview(projectId);
  const update = useWorkspaceCommand(projectId, (stage: ResearchStage | null) => workspaceApi.stage(projectId, { stage, expectedVersion: overview.data!.project.version }));

  if (!overview.data) return null;
  const { project, capabilities } = overview.data;

  return (
    <div className="coord-stage-inline inline-flex max-w-full min-w-0 flex-wrap items-center gap-2" data-no-i18n>
      <span className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1.5 whitespace-nowrap">
        <Layers className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        {t("Research stage")}:
      </span>
      {capabilities.manageProject ? (
        <select
          aria-label={t("Research stage")}
          value={project.researchStage ?? ""}
          disabled={update.isPending}
          onChange={e => update.mutate((e.target.value || null) as ResearchStage | null)}
          className="h-7 min-w-0 max-w-full flex-1 rounded-md border border-border bg-background px-2 py-0 text-xs font-medium text-foreground focus:ring-2 focus:ring-primary/20 focus:outline-none cursor-pointer hover:border-border-strong transition-colors"
        >
          <option value="">{t("Not set")}</option>
          {Object.entries(stageLabels).map(([key, value]) => <option key={key} value={key}>{t(value)}</option>)}
        </select>
      ) : (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-primary/10 text-primary">
          {t(project.researchStage ? stageLabels[project.researchStage] : "Not set")}
        </span>
      )}
      {update.isError && <WorkspaceError error={update.error} retry={() => void overview.refetch()} />}
    </div>
  );
}

export function WorkspaceStage({ projectId, compact }: { projectId: string; compact?: boolean }) {
  const { t } = useI18n();
  const overview = useWorkspaceOverview(projectId);
  const update = useWorkspaceCommand(projectId, (stage: ResearchStage | null) => workspaceApi.stage(projectId, { stage, expectedVersion: overview.data!.project.version }));

  if (compact) {
    return <WorkspaceStageSelector projectId={projectId} />;
  }

  if (!overview.data) return overview.isError ? <WorkspaceError error={overview.error} retry={() => void overview.refetch()} /> : null;
  const { project, capabilities, memberCount, mentors } = overview.data;

  return (
    <div className="coord-stage" data-no-i18n>
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
          {t("Research stage")}:
        </span>
        {capabilities.manageProject ? (
          <select
            aria-label={t("Research stage")}
            value={project.researchStage ?? ""}
            disabled={update.isPending}
            onChange={e => update.mutate((e.target.value || null) as ResearchStage | null)}
            className="h-9 rounded-lg border border-border/80 bg-background px-3 py-1.5 text-sm font-semibold text-foreground shadow-sm focus:ring-2 focus:ring-primary/20 focus:outline-none cursor-pointer hover:border-primary/40 transition-colors"
          >
            <option value="">{t("Not set")}</option>
            {Object.entries(stageLabels).map(([key, value]) => <option key={key} value={key}>{t(value)}</option>)}
          </select>
        ) : (
          <span className="inline-flex items-center px-3 py-1 rounded-md text-sm font-semibold bg-primary/10 text-primary">
            {t(project.researchStage ? stageLabels[project.researchStage] : "Not set")}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 ml-auto text-sm font-medium">
        <Link
          to={projectSectionHref(projectId, "members")}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-border/70 bg-[hsl(var(--content-bg))] hover:bg-accent/60 hover:text-foreground text-muted-foreground transition-all shadow-sm"
        >
          <UsersRound size={15} className="text-blue-500" aria-hidden="true" />
          <span>{t("Team")} · <strong className="text-foreground font-semibold">{memberCount}</strong></span>
        </Link>
        <Link
          to={projectSectionHref(projectId, "support")}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border border-border/70 bg-[hsl(var(--content-bg))] hover:bg-accent/60 hover:text-foreground text-muted-foreground transition-all shadow-sm"
        >
          <GraduationCap size={16} className="text-purple-500" aria-hidden="true" />
          <span>{t("Mentors")} · <strong className="text-foreground font-semibold">{mentors.length}</strong></span>
        </Link>
      </div>
      {update.isError && <WorkspaceError error={update.error} retry={() => void overview.refetch()} />}
    </div>
  );
}

const activityLabels: Record<string, string> = {
  PLAN_UPDATED: "Updated the research plan", PLAN_SHARED: "Shared a plan revision with a mentor", PLAN_SHARE_REVOKED: "Revoked plan access",
  PLAN_DRAFT_SAVED: "Updated the plan draft", PLAN_SNAPSHOT_CREATED: "Created a plan version", PLAN_RESTORED: "Restored a plan version to the draft",
  PLAN_SECTION_COMMENTED: "Commented on a plan section",
  RESEARCH_STAGE_CHANGED: "Changed the research stage", TASK_CREATED: "Created a task", TASK_UPDATED: "Updated a task", TASK_STATUS_CHANGED: "Changed a task status", TASK_DELETED: "Deleted a task",
  MILESTONE_CREATED: "Created a milestone", MILESTONE_UPDATED: "Updated a milestone", DISCUSSION_CREATED: "Started a discussion", DISCUSSION_UPDATED: "Updated a discussion", DISCUSSION_RESOLVED: "Recorded a discussion conclusion", DISCUSSION_REOPENED: "Reopened a discussion", DISCUSSION_REPLY: "Replied to a discussion", DECISION_CREATED: "Recorded a research decision", DECISION_UPDATED: "Revised a research decision", WORKSPACE_COMMENT_ADDED: "Left a comment", MENTOR_PLAN_FEEDBACK: "Left mentor feedback", PROJECT_CREATED: "Created the project", PROJECT_UPDATED: "Updated project details", PAPER_ADDED: "Added a paper", PAPER_REMOVED: "Removed a paper", MEMBER_JOINED: "Joined the project", MEMBER_INVITED: "Invited a team member",
};

export function WorkspaceOverviewPanel({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const navigate = useNavigate();
  const currentUserId = useAuthStore(state => state.user?.id);
  const currentSystemRole = useAuthStore(state => state.user?.systemRole);
  const isAdmin = isAdminSystemRole(currentSystemRole);
  const id = project._id;
  const overview = useWorkspaceOverview(id);
  const contributionSummary = useQuery({
    queryKey: ["project-workspace", currentUserId, id, "contribution-summary", null],
    queryFn: () => contributionsApi.summary(id),
    enabled: Boolean(id && currentUserId && typeof contributionsApi.summary === "function"),
    staleTime: 15_000,
  });
  const notificationsQuery = useNotifications({ enabled: Boolean(currentUserId) });
  const markNotificationRead = useMarkNotificationRead();
  const [progressDialogOpen, setProgressDialogOpen] = useState(false);

  if (overview.isLoading) return <WorkspaceLoading />;
  if (!overview.data) return <WorkspaceError error={overview.error} retry={() => void overview.refetch()} />;

  const data = overview.data;
  const createdAt = project.createdAt ? new Date(project.createdAt) : null;
  const createdAtLabel = createdAt && Number.isFinite(createdAt.getTime())
    ? new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(createdAt)
    : null;

  // Shared contribution acknowledgement count used consistently by both Needs Attention and Integrity & Contributions.
  const pendingForViewer = contributionSummary.data?.pendingForViewer ?? 0;
  const pendingAttributions = data.pendingAttributions ?? [];

  // Project-scoped notifications preview (shared cache with header NotificationMenu, strictly newest first).
  const projectIds = new Set([id, data.project.id].filter(Boolean));
  const projectNotifications = (notificationsQuery.data ?? [])
    .filter((item): item is NotificationItem => item.targetKind === "project" && Boolean(item.targetId && projectIds.has(item.targetId)))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const projectUnreadCount = projectNotifications.filter(n => !n.isRead).length;
  const previewNotifications = projectNotifications.slice(0, 4);

  const openProjectNotification = (notification: NotificationItem) => {
    if (!notification.isRead && notification.type !== "SCREENING_DISCUSSION_MESSAGE") {
      markNotificationRead.mutate(notification.id);
    }
    const destination = getNotificationDestination(notification, isAdmin);
    if (destination) navigate(destination);
  };

  const teamAttention = [
    { count: data.attention.overdueTasks, label: "Overdue tasks", href: projectSectionHref(id, "tasks") },
    { count: data.attention.blockedTasks, label: "Blocked tasks", href: projectSectionHref(id, "tasks") },
    { count: data.attention.mentorFeedback, label: "Mentor feedback is waiting for a team response", href: projectSectionHref(id, "plan") },
    { count: data.attention.reviewResponses, label: "Review responses requiring action", href: projectSectionHref(id, "submissions", { filter: "NEEDS_REVISION" }) },
  ].filter(item => item.count > 0);

  const personalAttention = [
    ...pendingAttributions.map(item => ({
      key: `attr:${item.checkId}`,
      count:
        item.action === "RESPOND_TO_FEEDBACK"
          ? (item.pendingFeedbackCount ?? 1)
          : item.action === "AWAITING_CONFIRMATIONS" && item.totalRequiredCount !== undefined && item.confirmedCount !== undefined
            ? Math.max(1, item.totalRequiredCount - item.confirmedCount)
            : 1,
      label:
        item.action === "CONFIRM_AUTHORSHIP"
          ? (isVi
              ? `Xác nhận quyền tác giả · ${item.manuscriptTitle} (khai báo #${item.declarationVersion})`
              : `Confirm authorship · ${item.manuscriptTitle} (declaration #${item.declarationVersion})`)
          : item.action === "CONFIRM_ACKNOWLEDGEMENT"
            ? (isVi
                ? `Xác nhận lời cảm ơn · ${item.manuscriptTitle} (khai báo #${item.declarationVersion})`
                : `Confirm acknowledgment · ${item.manuscriptTitle} (declaration #${item.declarationVersion})`)
            : item.action === "REVIEW_OMISSION"
              ? (isVi
                  ? `Xem lý do không ghi tên tác giả · ${item.manuscriptTitle} (khai báo #${item.declarationVersion})`
                  : `Review non-author explanation · ${item.manuscriptTitle} (declaration #${item.declarationVersion})`)
              : item.action === "AWAITING_CONFIRMATIONS"
                ? (isVi
                    ? `Đang chờ xác nhận quyền tác giả · ${item.manuscriptTitle}${item.totalRequiredCount ? ` (${item.confirmedCount ?? 0}/${item.totalRequiredCount})` : ""}`
                    : `Awaiting authorship confirmations · ${item.manuscriptTitle}${item.totalRequiredCount ? ` (${item.confirmedCount ?? 0}/${item.totalRequiredCount})` : ""}`)
                : (isVi
                    ? `Phản hồi tác giả cần xử lý · ${item.manuscriptTitle} (khai báo #${item.declarationVersion})`
                    : `Authorship feedback to address · ${item.manuscriptTitle} (declaration #${item.declarationVersion})`),
      href: item.href,
      raw: true,
    })),
    ...(pendingForViewer > 0
      ? [{
          key: "contrib:pending",
          count: pendingForViewer,
          label: "Contributions awaiting your acknowledgement",
          href: projectSectionHref(id, "contributions", { contributionTab: "pending" }),
          raw: false,
        }]
      : []),
    ...((data.attention.contributionFeedback ?? 0) > 0
      ? [{
          key: "contrib:feedback",
          count: data.attention.contributionFeedback ?? 0,
          label: isVi ? "Đóng góp cần bổ sung thông tin / chỉnh sửa" : "Contributions needing more info or edits",
          href: projectSectionHref(
            id,
            "contributions",
            data.attention.contributionFeedbackItemId
              ? { contributionTab: "declarations", contributionId: data.attention.contributionFeedbackItemId }
              : { contributionTab: "declarations" },
          ),
          raw: true,
        }]
      : []),
  ];

  const hasAnyAttention = teamAttention.length > 0 || personalAttention.length > 0 || data.attention.mentorQuestions > 0;

  // Research Direction derived data
  const problemText = (data.plan.problem || project.description || "").trim();
  const savedQuestions = (data.plan.questions ?? []).filter(q => typeof q?.text === "string" && q.text.trim().length > 0);
  const representativeQuestion = savedQuestions[0] ?? null;
  const hasResearchDirectionContent = Boolean(problemText || savedQuestions.length > 0 || data.plan.objectives.length > 0);

  // Next Milestone overdue check (UTC date comparison matching backend `now = new Date(iso.slice(0,10))`)
  const todayIso = new Date().toISOString().slice(0, 10);
  const nextMilestone = data.nextMilestone;
  const milestoneOverdue = Boolean(nextMilestone?.dueAt && nextMilestone.dueAt.slice(0, 10) < todayIso);

  // 6 KPI Metric Cards (Research Progress — saved workspace deliverables)
  const kpiItems = [
    {
      key: "papers",
      label: "Literature",
      sublabel: "Articles in library",
      count: data.progress.papers,
      icon: BookOpen,
      color: "blue",
      href: projectSectionHref(id, "papers"),
      alert: false,
    },
    {
      key: "pendingScreening",
      label: "Awaiting screening",
      sublabel: "Needs criteria review",
      count: data.progress.pendingScreening,
      icon: Filter,
      color: "amber",
      href: projectSectionHref(id, "papers", { view: "screening" }),
      alert: data.progress.pendingScreening > 0,
      badge: data.progress.pendingScreening > 0 ? "Needs screening" : undefined,
    },
    {
      key: "included",
      label: "Included papers",
      sublabel: "Meets research criteria",
      count: data.progress.included,
      icon: CheckCircle2,
      color: "emerald",
      href: projectSectionHref(id, "papers", { screening: "INCLUDED" }),
      alert: false,
    },
    {
      key: "evidence",
      label: "Evidence records",
      sublabel: "Extracted matrix entries",
      count: data.progress.evidence,
      icon: FileSpreadsheet,
      color: "violet",
      href: projectSectionHref(id, "papers", { view: "evidence" }),
      alert: false,
    },
    {
      key: "gaps",
      label: "Research gaps",
      sublabel: "Candidate gap opportunities",
      count: data.progress.gaps,
      icon: Compass,
      color: "rose",
      href: projectSectionHref(id, "gaps"),
      alert: false,
    },
    {
      key: "questions",
      label: "Plan questions",
      sublabel: "Formulated research inquiries",
      count: data.progress.questions,
      icon: HelpCircle,
      color: "sky",
      href: projectSectionHref(id, "plan"),
      alert: false,
    },
  ];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="coord-overview pw-overview-root space-y-6" data-no-i18n>
        {/* Flat Linear-style Overview Header directly on canvas */}
        <div className="border-b border-border pb-5">
          <div className="flex flex-col gap-3.5">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground leading-snug break-words">
                  {project.title}
                </h1>
                <span className="project-status-tag" data-status={project.status}>
                  {t({ ACTIVE: "Active", PLANNING: "Planning", ON_HOLD: "On hold", COMPLETED: "Completed", ARCHIVED: "Archived" }[project.status])}
                </span>
                {project.researchField ? (
                  <span className="project-detail-scope">
                    <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{project.researchField}</span>
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  {["PUBLIC", "PUBLIC_SUMMARY"].includes(project.visibility) ? (
                    <Globe2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : project.visibility === "INVITE_ONLY" ? (
                    <UsersRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <LockKeyhole className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                  {t(project.visibility === "PRIVATE" ? "Private" : project.visibility === "INVITE_ONLY" ? "Invite only" : "Public summary")}
                </span>
                {createdAtLabel && (
                  <span className="inline-flex items-center gap-3">
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t("Created at")} <time dateTime={project.createdAt}>{createdAtLabel}</time></span>
                    </span>
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock3 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {t("Updated {{time}}", { time: formatRelativeActivity(project.updatedAt, language, t) })}
                </span>
                {project.accessRole ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <Link
                      to={projectSectionHref(id, "members", { team: "settings" })}
                      className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("Project settings")}</span>
                    </Link>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <WorkspaceStageSelector projectId={id} />
              {data.mentors.length > 0 && data.capabilities.collaborate && !["ARCHIVED", "COMPLETED"].includes(project.status) ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 px-3 text-xs font-medium"
                  onClick={() => setProgressDialogOpen(true)}
                >
                  <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  {t("mentorGuidance.progressCta")}
                </Button>
              ) : null}
              <Button asChild size="sm" className="project-primary-action h-8 px-3.5 text-xs font-medium">
                <Link to={projectSectionHref(id, "plan")}>
                  {t(hasResearchDirectionContent ? "Open research plan" : "Build research plan")}
                  <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
            <ResearchProgressUpdateDialog projectId={id} open={progressDialogOpen} onOpenChange={setProgressDialogOpen} />
          </div>
        </div>

        {/* Highlighted authorship confirmation / feedback banner so teammates never miss it when entering Overview */}
        {pendingAttributions.length > 0 ? (() => {
          const hasOwnPendingAction = pendingAttributions.some(
            item => item.action === "CONFIRM_AUTHORSHIP" || item.action === "CONFIRM_ACKNOWLEDGEMENT" || item.action === "REVIEW_OMISSION",
          );
          const hasFeedbackAction = pendingAttributions.some(item => item.action === "RESPOND_TO_FEEDBACK");
          const waitingOnly = !hasOwnPendingAction && !hasFeedbackAction;
          const primaryItem = pendingAttributions[0]!;
          return (
          <section
            aria-label={isVi ? "Xác nhận quyền tác giả đang chờ" : "Pending authorship confirmations"}
            className={cn(
              "rounded-lg border px-4 py-3",
              waitingOnly
                ? "border-amber-500/30 bg-amber-500/[0.05]"
                : "border-primary/30 bg-primary/[0.04]",
            )}
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 min-w-0">
                {waitingOnly ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-foreground leading-snug">
                    {hasOwnPendingAction
                      ? (isVi
                          ? "Bạn có khai báo quyền tác giả bản thảo đang chờ xác nhận"
                          : "You have manuscript authorship declarations awaiting your confirmation")
                      : hasFeedbackAction
                        ? (isVi
                            ? "Có phản hồi quyền tác giả cần bạn xem xét và chỉnh sửa"
                            : "Authorship feedback requires your review")
                        : (isVi
                            ? "Khai báo quyền tác giả đang chờ hoàn tất xác nhận"
                            : "Manuscript authorship declarations awaiting confirmations")}
                  </p>
                  <ul className="space-y-1">
                    {pendingAttributions.slice(0, 3).map(item => (
                      <li key={item.checkId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <Link to={item.href} className="font-medium text-foreground hover:text-primary hover:underline">
                          {item.manuscriptTitle}
                        </Link>
                        <span>· {isVi ? `Khai báo #${item.declarationVersion}` : `Declaration #${item.declarationVersion}`}</span>
                        {item.totalRequiredCount ? (
                          <span className="tabular-nums">
                            · {item.confirmedCount ?? 0}/{item.totalRequiredCount} {isVi ? "đã xác nhận" : "confirmed"}
                          </span>
                        ) : null}
                        {item.action === "RESPOND_TO_FEEDBACK" && item.pendingFeedbackCount ? (
                          <span className="font-medium text-amber-700 dark:text-amber-300">
                            · {isVi ? `${item.pendingFeedbackCount} phản hồi cần xử lý` : `${item.pendingFeedbackCount} open feedback`}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 sm:pl-0">
                <Button asChild size="sm" variant={waitingOnly ? "outline" : "default"} className={cn("h-8 px-3 text-xs font-medium", waitingOnly && "bg-background")}>
                  <Link to={primaryItem.href}>
                    {primaryItem.action === "RESPOND_TO_FEEDBACK"
                      ? (isVi ? "Xem phản hồi" : "Review feedback")
                      : primaryItem.action === "AWAITING_CONFIRMATIONS"
                        ? (isVi ? "Xem chi tiết" : "View status")
                        : (isVi ? "Xem & xác nhận ngay" : "Review & confirm")}
                    <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          </section>
          );
        })() : null}

        {/* Container-aware 2-column grid (main flexible + 280–340px secondary column, 24–28px gap) */}
        <div className="pw-overview-grid">
          {/* Main Column */}
          <div className="pw-overview-main space-y-7 min-w-0">
            {/* Section 1: Research Direction (flat, hairline-divided) */}
            <section className="pb-6 border-b border-border">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Compass className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <h2 className="font-semibold text-[15px] text-foreground leading-snug">{t("Research direction")}</h2>
                  <span className="text-xs text-muted-foreground hidden sm:inline">· {t("Core focus & framing")}</span>
                </div>
                {hasResearchDirectionContent ? (
                  <Link
                    to={projectSectionHref(id, "plan")}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    {t("Edit plan")}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>

              {hasResearchDirectionContent ? (
                <div className="space-y-4">
                  {/* Research Problem */}
                  {problemText ? (
                    <div>
                      <span className="text-[11px] font-medium text-muted-foreground block mb-1.5">
                        {t("Research problem")}
                      </span>
                      <div className="border-l-2 border-border-strong pl-3.5 py-0.5 text-sm text-foreground leading-relaxed break-words max-w-[70ch]">
                        {problemText}
                      </div>
                    </div>
                  ) : null}

                  {/* Research Question */}
                  {representativeQuestion ? (
                    <div className="pt-3 border-t border-border/60">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-medium text-muted-foreground inline-flex items-center gap-1.5">
                          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          {t("Research question")}
                        </span>
                        {savedQuestions.length > 1 ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {t("+{{count}} more questions", { count: savedQuestions.length - 1 })}
                            </span>
                            <Link
                              to={projectSectionHref(id, "plan")}
                              className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-0.5"
                            >
                              {t("View all questions")}
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          </div>
                        ) : null}
                      </div>
                      <p className="text-sm text-foreground leading-relaxed break-words max-w-[70ch]">
                        {representativeQuestion.text}
                      </p>
                    </div>
                  ) : null}

                  {/* Research Objectives */}
                  {data.plan.objectives.length > 0 ? (
                    <div className="pt-3 border-t border-border/60">
                      <span className="text-[11px] font-medium text-muted-foreground block mb-2">
                        {t("Research objectives")}
                      </span>
                      <ol className="space-y-1.5">
                        {data.plan.objectives.map((obj, i) => (
                          <li key={i} className="text-sm flex items-start gap-2.5 text-foreground/90 leading-relaxed">
                            <span
                              className="mt-0.5 h-5 w-5 rounded bg-muted text-muted-foreground text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums"
                              aria-hidden="true"
                            >
                              {i + 1}
                            </span>
                            <span className="break-words">{obj}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {t("Define the research problem and questions to guide your team's work.")}
                  </p>
                  <Button asChild variant="outline" size="sm" className="shrink-0 text-xs font-medium rounded-md">
                    <Link to={projectSectionHref(id, "plan")}>
                      {t("Build research plan")}
                      <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3.5 mt-4 border-t border-border/60 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{t("Approach")}:</span>
                  <span className="px-2 py-0.5 rounded-md bg-muted font-medium text-foreground">
                    {t(approachLabels[data.plan.approach])}
                  </span>
                </div>
                {project.researchField ? (
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{t("Research field")}:</span>
                    <span className="px-2 py-0.5 rounded-md bg-muted font-medium text-foreground">
                      {project.researchField}
                    </span>
                  </div>
                ) : null}
              </div>
            </section>

            {/* Research Trend Evidence (preserved) */}
            <ProjectTrendEvidence projectId={id} currentUserId={currentUserId} ownerId={project.ownerId} />

            {/* Section 2: Continue Working */}
            <section className="pb-6 border-b border-border">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckSquare className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <h2 className="font-semibold text-[15px] text-foreground leading-snug">{t("Continue working")}</h2>
                </div>
                <Link
                  to={projectSectionHref(id, "tasks")}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  {t("All tasks")}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {/* 1. Next Milestone */}
              {nextMilestone ? (
                <div
                  className={`mb-4 rounded-lg border p-3.5 ${
                    milestoneOverdue
                      ? "border-destructive/30 bg-destructive/[0.04]"
                      : "border-border bg-surface-2"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-medium text-muted-foreground inline-flex items-center gap-1.5">
                          <Flag className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          {t("Next milestone")}
                        </span>
                        {milestoneOverdue ? (
                          <Badge variant="destructive" className="text-[11px] font-medium px-1.5 py-0">
                            {t("Overdue")}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[11px] font-medium px-1.5 py-0">
                            {t("Planned")}
                          </Badge>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-foreground break-words">
                        {nextMilestone.title}
                      </h3>
                      {nextMilestone.description ? (
                        <p className="text-xs text-muted-foreground line-clamp-2 break-words">
                          {nextMilestone.description}
                        </p>
                      ) : null}
                    </div>

                    <Link
                      to={projectSectionHref(id, "tasks")}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 shrink-0 mt-0.5 transition-colors"
                    >
                      {t("View milestone")}
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {nextMilestone.dueAt ? (
                        <>
                          {t("Deadline")}: <strong className={milestoneOverdue ? "text-destructive font-semibold" : "text-foreground font-medium"}><WorkspaceDate value={nextMilestone.dueAt} /></strong>
                        </>
                      ) : (
                        t("No deadline")
                      )}
                    </span>
                  </div>
                </div>
              ) : null}

              {/* 2. My Tasks */}
              <div>
                <h3 className="text-[11px] font-medium text-muted-foreground mb-2">
                  {t("My tasks")}
                </h3>
                {data.myTasks.length ? (
                  <ul className="divide-y divide-border/70 border-y border-border/70">
                    {data.myTasks.map(task => (
                      <li key={task.id}>
                        <Link to={projectSectionHref(id, "tasks", { task: task.id })} className="group flex items-center justify-between gap-4 py-2.5 px-2 -mx-2 rounded-md hover:bg-muted/60 transition-colors">
                          <div className="min-w-0 flex items-center gap-2.5">
                            <strong className="text-sm font-medium text-foreground group-hover:text-primary transition-colors truncate">
                              {task.title}
                            </strong>
                            <span className="text-xs text-muted-foreground shrink-0">{t(taskLabels[task.status])}</span>
                          </div>
                          <div className="text-xs text-muted-foreground shrink-0 flex items-center gap-1.5 tabular-nums">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <WorkspaceDate value={task.dueAt} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-lg border border-dashed border-border p-4 text-center bg-surface-2/60">
                    <p className="text-sm font-medium text-foreground">{t("No tasks assigned to you")}</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                      {t("Divide the next research steps into tasks and assign them to your team.")}
                    </p>
                    <Button asChild variant="outline" size="sm" className="mt-3 text-xs font-medium rounded-md">
                      <Link to={projectSectionHref(id, "tasks")}>
                        {t("Plan the next task")}
                        <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>

              {/* 3. Recently Edited Outputs */}
              {data.recentArtifacts.length > 0 ? (
                <div className="mt-4 pt-4 border-t border-border/60">
                  <h3 className="text-[11px] font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("Recently edited outputs")}
                  </h3>
                  <ul className="divide-y divide-border/70">
                    {data.recentArtifacts.map(item => (
                      <li key={item.id}>
                        <Link
                          to={item.kind === "REPORT" ? `/reports/${encodeURIComponent(item.id)}` : `/projects/${encodeURIComponent(id)}/manuscripts/${encodeURIComponent(item.id)}`}
                          className="group flex items-center justify-between gap-3 py-2 px-2 -mx-2 rounded-md hover:bg-muted/60 transition-colors text-sm"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.kind === "REPORT" ? (
                              <FileBarChart2 className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            ) : (
                              <FileText className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            )}
                            <span className="font-medium text-foreground group-hover:text-primary truncate">{item.title}</span>
                            <Badge variant="secondary" className="text-[10.5px] px-1.5 py-0 font-medium shrink-0">
                              {t(item.kind === "REPORT" ? "Report" : "Manuscript")}
                            </Badge>
                          </div>
                          <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                            <WorkspaceDate value={item.updatedAt} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            {/* Section 3: Research Progress (flat compact metric grid) */}
            <section>
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <TrendingUp className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <h2 className="font-semibold text-[15px] text-foreground leading-snug">{t("Research progress")}</h2>
                  <span className="text-xs text-muted-foreground hidden sm:inline">· {t("Saved workspace deliverables")}</span>
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("Notes on workspace metrics")}
                      className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition-colors shrink-0"
                    >
                      <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs leading-relaxed">
                    {t("Counts reflect saved work. They do not indicate academic approval or research quality.")}
                  </TooltipContent>
                </Tooltip>
              </div>

              <LiteratureScreeningFunnel
                projectId={id}
                papers={data.progress.papers}
                pendingScreening={data.progress.pendingScreening}
                included={data.progress.included}
              />

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {kpiItems.map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <Link
                      key={kpi.key}
                      to={kpi.href}
                      className={`group relative rounded-lg border p-3.5 transition-colors duration-150 ${
                        kpi.alert
                          ? "border-warning/35 bg-warning/[0.04] hover:border-warning/55"
                          : "border-border bg-card hover:bg-muted/40 hover:border-border-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <Icon className={`h-4 w-4 ${kpi.alert ? "text-warning" : "text-muted-foreground"}`} aria-hidden="true" />
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                      </div>
                      <div className="text-xl font-semibold font-mono tracking-tight text-foreground tabular-nums">{kpi.count}</div>
                      <div className="mt-0.5 line-clamp-1 text-xs font-medium text-foreground">{t(kpi.label)}</div>
                      {kpi.badge ? (
                        <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-warning">
                          <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
                          {t(kpi.badge)}
                        </span>
                      ) : (
                        <span className="mt-0.5 block line-clamp-1 text-[11px] text-muted-foreground">{t(kpi.sublabel)}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Secondary Column (280–340px quiet properties rail) */}
          <aside className="pw-overview-aside space-y-5 min-w-0">
            {/* Panel 1: Needs Attention */}
            <section className="rounded-lg border border-border bg-surface-2/60 p-4">
              <div className="flex items-center gap-2 mb-3">
                {hasAnyAttention ? (
                  <AlertTriangle className="h-4 w-4 text-warning shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <h2 className="font-semibold text-sm text-foreground">{t("Needs attention")}</h2>
              </div>

              {personalAttention.length > 0 ? (
                <div className="mb-3">
                  <span className="text-[11px] font-medium text-muted-foreground block mb-1.5">
                    {t("Needs your response")}
                  </span>
                  <ul className="space-y-1.5">
                    {personalAttention.map(item => (
                      <li key={item.key}>
                        <Link
                          to={item.href}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-card border border-border hover:border-border-strong text-xs text-foreground transition-colors"
                        >
                          <span className="h-5 min-w-[20px] px-1.5 rounded-full bg-primary/12 text-primary font-semibold flex items-center justify-center text-[11px] tabular-nums">
                            {item.count}
                          </span>
                          <span className="font-medium leading-snug flex-1">{item.raw ? item.label : t(item.label)}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {teamAttention.length > 0 ? (
                <div>
                  {personalAttention.length > 0 ? (
                    <span className="text-[11px] font-medium text-muted-foreground block mb-1.5">
                      {t("Team follow-ups")}
                    </span>
                  ) : null}
                  <ul className="space-y-1.5">
                    {teamAttention.map(item => (
                      <li key={item.label}>
                        <Link
                          to={item.href}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-card border border-border hover:border-border-strong text-xs text-foreground transition-colors"
                        >
                          <span className="h-5 min-w-[20px] px-1.5 rounded-full bg-warning/15 text-warning font-semibold flex items-center justify-center text-[11px] tabular-nums">
                            {item.count}
                          </span>
                          <span className="font-medium leading-snug flex-1">{t(item.label)}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {data.attention.mentorQuestions > 0 ? (
                <Link
                  to={projectSectionHref(id, "chat")}
                  className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-primary hover:underline"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                  {t("Open mentor questions")} · {data.attention.mentorQuestions}
                </Link>
              ) : null}

              {contributionSummary.isError ? (
                <div role="status" className="mt-3 rounded-md border border-border bg-card p-2.5 text-xs text-muted-foreground flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t("Could not check pending contribution acknowledgements.")}
                  </span>
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline shrink-0"
                    onClick={() => void contributionSummary.refetch()}
                  >
                    {t("Try again")}
                  </button>
                </div>
              ) : !hasAnyAttention ? (
                contributionSummary.isLoading ? (
                  <Skeleton className="h-4 w-48" />
                ) : (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("No items require your attention right now.")}
                  </p>
                )
              ) : null}
            </section>

            {/* Panel 1.5: Project Notifications Preview (surfaces bell notifications right inside Overview) */}
            <section className="rounded-lg border border-border bg-surface-2/60 p-4" aria-label={isVi ? "Thông báo dự án" : "Project notifications"}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className={cn("h-4 w-4 shrink-0", projectUnreadCount > 0 ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                  <h2 className="font-semibold text-sm text-foreground truncate">
                    {isVi ? "Thông báo dự án" : "Project notifications"}
                  </h2>
                  {projectUnreadCount > 0 ? (
                    <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
                      {isVi ? `${projectUnreadCount} mới` : `${projectUnreadCount} new`}
                    </span>
                  ) : null}
                </div>
                <Link
                  to="/notifications"
                  className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 shrink-0 transition-colors"
                >
                  {isVi ? "Tất cả" : "View all"}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {notificationsQuery.isLoading ? (
                <div className="space-y-2" role="status" aria-label={t("Loading notifications...")}>
                  <Skeleton className="h-12 rounded-md" />
                  <Skeleton className="h-12 rounded-md" />
                </div>
              ) : previewNotifications.length > 0 ? (
                <div className="space-y-1.5">
                  <ul className="space-y-1.5">
                    {previewNotifications.map(item => {
                      const destination = getNotificationDestination(item, isAdmin);
                      const rowClasses = cn(
                        "group flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors",
                        !item.isRead
                          ? "border-primary/25 bg-card hover:border-primary/45"
                          : "border-border bg-card/65 hover:border-border-strong hover:bg-card",
                      );
                      const content = (
                        <>
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              !item.isRead ? "bg-primary" : "bg-border-strong",
                            )}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 space-y-0.5">
                            <span className="flex items-center justify-between gap-2">
                              <span className={cn("truncate text-xs leading-snug", !item.isRead ? "font-semibold text-foreground" : "font-medium text-foreground/90")}>
                                {item.title}
                              </span>
                              {destination ? (
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-70 group-hover:opacity-100" aria-hidden="true" />
                              ) : null}
                            </span>
                            <span className="block line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                              {item.message}
                            </span>
                            <span className="block text-[10.5px] text-muted-foreground/80 tabular-nums">
                              {formatRelativeActivity(item.createdAt, language, t)}
                            </span>
                          </span>
                        </>
                      );
                      return (
                        <li key={item.id}>
                          {destination ? (
                            <button
                              type="button"
                              className={rowClasses}
                              onClick={() => openProjectNotification(item)}
                            >
                              {content}
                            </button>
                          ) : (
                            <div className={rowClasses}>{content}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {projectNotifications.length > previewNotifications.length ? (
                    <Link
                      to="/notifications"
                      className="block pt-1 text-center text-xs font-medium text-primary hover:underline"
                    >
                      {isVi
                        ? `Xem thêm ${projectNotifications.length - previewNotifications.length} thông báo khác`
                        : `View ${projectNotifications.length - previewNotifications.length} more notifications`}
                    </Link>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {isVi
                    ? "Chưa có thông báo mới cho dự án này."
                    : "No recent notifications for this project."}
                </p>
              )}
            </section>

            {/* Panel 2: Integrity & Contributions */}
            <section className="rounded-lg border border-border bg-surface-2/60 p-4">
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <h2 className="font-semibold text-sm text-foreground leading-snug">
                    {t("Integrity & Contributions")}
                  </h2>
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("About contribution records")}
                      className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted inline-flex items-center justify-center transition-colors shrink-0"
                    >
                      <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs leading-relaxed">
                    {t("Recording contributions does not certify research quality or authorship eligibility.")}
                  </TooltipContent>
                </Tooltip>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed mb-3">
                {t("Track research credit, evidence, and contributions awaiting review.")}
              </p>

              {contributionSummary.isLoading ? (
                <div className="space-y-2 mb-3" role="status" aria-label={t("Loading contribution summary")}>
                  <Skeleton className="h-8 rounded-md" />
                  <Skeleton className="h-8 rounded-md" />
                  <Skeleton className="h-8 rounded-md" />
                </div>
              ) : contributionSummary.isError ? (
                <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 mb-3 space-y-2">
                  <p className="text-xs text-destructive leading-relaxed">
                    {t("Could not load contribution summary. Other workspace data remains available.")}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => void contributionSummary.refetch()}
                  >
                    {t("Try again")}
                  </Button>
                </div>
              ) : contributionSummary.data && contributionSummary.data.totalRecords > 0 ? (
                <dl className="divide-y divide-border/70 border-y border-border/70 mb-3">
                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-xs text-muted-foreground">
                      {t("Contribution records")}
                    </dt>
                    <dd className="text-xs font-semibold font-mono text-foreground tabular-nums shrink-0">
                      {contributionSummary.data.totalRecords}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-xs text-muted-foreground">
                      {t("Independently acknowledged")}
                    </dt>
                    <dd className="text-xs font-semibold font-mono text-foreground tabular-nums shrink-0">
                      {contributionSummary.data.independentlyAcknowledged}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-xs text-muted-foreground">
                      {t("Awaiting your response")}
                    </dt>
                    <dd
                      className={`text-xs font-semibold font-mono tabular-nums shrink-0 ${
                        contributionSummary.data.pendingForViewer > 0 ? "text-primary" : "text-foreground"
                      }`}
                    >
                      {contributionSummary.data.pendingForViewer}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="rounded-md border border-dashed border-border bg-card p-3 text-xs text-muted-foreground mb-3 leading-relaxed">
                  {t("No contribution records recorded yet.")}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm" className="h-7 text-xs font-medium rounded-md">
                  <Link to={projectSectionHref(id, "contributions", { contributionTab: "work" })}>
                    {t(
                      contributionSummary.data && contributionSummary.data.totalRecords === 0
                        ? "Learn how contributions are recorded"
                        : "View contribution records",
                    )}
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
                {pendingForViewer > 0 ? (
                  <Button asChild size="sm" className="h-7 text-xs font-medium rounded-md">
                    <Link to={projectSectionHref(id, "contributions", { contributionTab: "pending" })}>
                      {t("Respond now ({{count}})", { count: pendingForViewer })}
                    </Link>
                  </Button>
                ) : null}
              </div>
            </section>

            {/* Panel 3: Recent Activity */}
            <section className="rounded-lg border border-border bg-surface-2/60 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Clock className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <h2 className="font-semibold text-sm text-foreground">{t("Recent activity")}</h2>
              </div>

              {data.activity.length ? (
                <ol className="relative border-l border-border ml-2 space-y-3 my-1">
                  {data.activity.slice(0, 6).map(event => (
                    <li key={event.id} className="ml-3.5 relative">
                      <span className="absolute -left-[18.5px] top-1.5 h-2 w-2 rounded-full bg-border-strong" aria-hidden="true" />
                      <p className="text-xs leading-normal">
                        <strong className="font-medium text-foreground">{event.actor?.name ?? t("Research team")}</strong>{" "}
                        <span className="text-muted-foreground">{t(activityLabels[event.type] ?? "Updated research work")}</span>
                      </p>
                      <span className="text-[11px] text-muted-foreground block mt-0.5 tabular-nums">
                        <WorkspaceDate value={event.createdAt} />
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("Saved research work and team changes will appear here.")}
                </p>
              )}
            </section>
          </aside>
        </div>
      </div>
    </TooltipProvider>
  );
}
