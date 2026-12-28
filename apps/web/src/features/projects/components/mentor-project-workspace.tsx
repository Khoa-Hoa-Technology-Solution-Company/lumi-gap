import { MentoringScopeSummary } from "./mentoring-scope";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, BookCheck, Building2, Calendar, ChevronRight, ExternalLink, Lock, LogOut, ShieldCheck, Users, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import {
  mentorRoleLabelKeys,
  type GuidanceTaskState,
  type MentorGuidanceSection,
  type MentorAccessWorkspace as Workspace,
  type MentorPublicationStatusItem,
  type MentorProjectTeamMember,
  type MentorRole,
  type PublicationAttemptStatus,
} from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { canLeaveWorkspace, stageLabels, WorkspaceDate } from "./workspace-common";
import { MentorAccessWorkspace, MentorAdjudicationTasks, MentorSubmissionTasks } from "./mentor-access-workspace";
import { ProjectSectionNav, type ProjectTab } from "./project-section-nav";
import { ProjectHorizontalTabs } from "./project-horizontal-tabs";
import { MentorProjectTasks } from "./mentor-project-tasks";
import { canonicalMentorProjectQuery, mentorProjectDocumentsHref, mentorWorkspaceDestination, safeMentorWorkReturn, withMentorWorkReturn } from "../utils/mentor-workspace-navigation";
import { useMentorOffboardingImpact, useRespondToProjectMentorship } from "../hooks/use-projects";
import { UnifiedContributionList } from "./unified-contribution-list";
import { PersonalContributionProfile } from "./personal-contribution-profile";
import { MentorRoleAssignments } from "./mentor-role-assignments";
import { formatPermissionLabel } from "./research-team-dossier-sheet";
import { useI18n } from "@/i18n";
import { useNotifications, useMarkNotificationRead } from "@/features/notifications";
import { getNotificationDestination } from "@/features/notifications/utils/notification-destination";
import { mentorAccessApi } from "../api/mentor-access.api";
import "../project-workspace.css";
import "../workspace-coordination.css";
import "@/pages/academics/mentor-project.css";

const ProjectReviewCenter = lazy(() => import("@/pages/reviews/review-dashboard").then(module => ({ default: module.ReviewDashboardPage })));
const ProjectResourceInbox = lazy(() => import("./mentor-paper-sharing").then(module => ({ default: module.MentorSharedResourceInbox })));
const SharedPlan = lazy(() => import("./workspace-plan").then(module => ({ default: module.WorkspacePlanPanel })));
const SharedPlanDiscussions = lazy(() => import("./workspace-discussions").then(module => ({ default: module.WorkspaceDiscussionsPanel })));

const MENTOR_PROJECT_TAB_LABELS: Partial<Record<ProjectTab, string>> = {
  chat: "mentorGuidance.projectGuidance",
  papers: "mentorGuidance.projectDocuments",
  submissions: "mentorGuidance.projectReviews",
  tasks: "mentorWorkspace.myWork",
  contributions: "mentorGuidance.projectContributions",
};

export function MentorProjectNav({
  horizontal = false,
}: {
  horizontal?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const projectParams = canonicalMentorProjectQuery(params);
  const active: ProjectTab = projectParams.get("section") === "resources" || params.get("view") === "resources" ? "papers" : ["chat", "papers", "submissions"].includes(projectParams.get("tab") ?? "")
    ? projectParams.get("tab") as ProjectTab : "overview";
  const allowed: readonly ProjectTab[] = ["overview", "chat", "papers", "submissions"];

  const handleChange = async (tab: ProjectTab) => {
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    next.set("tab", tab); next.delete("section"); if (next.get("view") === "resources") next.delete("view"); next.delete("feedback");
    for (const key of ["guidanceCompose", "mentorShare", "access", "plan", "revision", "discussion", "discussionView"]) next.delete(key);
    if (tab === "chat") { next.set("channel", "mentors"); next.set("guidance", "1"); }
    else { next.delete("channel"); next.delete("guidance"); next.delete("guidanceSection"); }
    setParams(next);
  };

  if (horizontal) {
    return (
      <ProjectHorizontalTabs
        activeTab={active}
        paperCount={0}
        memberCount={0}
        allowedTabs={allowed}
        labelOverrides={MENTOR_PROJECT_TAB_LABELS}
        preserveTabOrder
        showCounts={false}
        onChange={handleChange}
      />
    );
  }
  return (
    <ProjectSectionNav
      activeTab={active}
      paperCount={0}
      memberCount={0}
      allowedTabs={allowed}
      labelOverrides={MENTOR_PROJECT_TAB_LABELS}
      showCounts={false}
      onChange={handleChange}
    />
  );
}

const personInitials = (name: string) => getUserInitials(name);

function formatAcademicRole(role: string | null | undefined, isVi: boolean): string | null {
  if (!role) return null;
  if (role === "STUDENT") return isVi ? "Sinh viên nghiên cứu" : "Student researcher";
  if (role === "RESEARCHER") return isVi ? "Nghiên cứu viên" : "Researcher";
  if (role === "LECTURER") return isVi ? "Giảng viên" : "Lecturer";
  return role;
}

const PUBLICATION_STATUS_META: Record<
  PublicationAttemptStatus,
  { vi: string; en: string; tone: string }
> = {
  NOT_SUBMITTED: { vi: "Chưa nộp", en: "Not submitted", tone: "border-border bg-muted/40 text-muted-foreground" },
  SUBMITTED: { vi: "Đã nộp", en: "Submitted", tone: "border-primary/30 bg-primary/10 text-primary" },
  UNDER_REVIEW: { vi: "Đang phản biện", en: "Under review", tone: "border-primary/30 bg-primary/10 text-primary" },
  REVISION_REQUESTED: { vi: "Yêu cầu chỉnh sửa", en: "Revision requested", tone: "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300" },
  RESUBMITTED: { vi: "Đã nộp lại", en: "Resubmitted", tone: "border-primary/30 bg-primary/10 text-primary" },
  ACCEPTED: { vi: "Được chấp nhận", en: "Accepted", tone: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  REJECTED: { vi: "Bị từ chối", en: "Rejected", tone: "border-border bg-muted/50 text-muted-foreground" },
  WITHDRAWN: { vi: "Đã rút bài", en: "Withdrawn", tone: "border-border bg-muted/50 text-muted-foreground" },
  PUBLISHED: { vi: "Đã công bố", en: "Published", tone: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
};

const PUBLICATION_VENUE_LABELS: Record<MentorPublicationStatusItem["venueType"], [string, string]> = {
  JOURNAL: ["Tạp chí", "Journal"],
  CONFERENCE: ["Hội nghị", "Conference"],
  WORKSHOP: ["Workshop", "Workshop"],
  PREPRINT: ["Preprint", "Preprint"],
  OTHER: ["Khác", "Other"],
};

function MentorPublicationStatusSection({
  publications,
  isVi,
}: {
  publications: MentorPublicationStatusItem[];
  isVi: boolean;
}) {
  if (!publications.length) return null;
  return (
    <section
      className="mentor-project-summary space-y-2.5"
      aria-label={isVi ? "Trạng thái công bố" : "Publication status"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2">
          <BookCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <span>{isVi ? "Trạng thái công bố" : "Publication status"}</span>
        </h2>
        <span className="text-[11px] text-muted-foreground">
          {isVi ? "Chỉ xem" : "Read-only"}
        </span>
      </div>
      <ul className="divide-y divide-border/70">
        {publications.map(item => {
          const statusMeta = PUBLICATION_STATUS_META[item.status];
          const venueLabel = PUBLICATION_VENUE_LABELS[item.venueType]?.[isVi ? 0 : 1] ?? "";
          const pubLink = item.status === "PUBLISHED"
            ? (item.publicationUrl || (item.doi ? `https://doi.org/${item.doi}` : null))
            : null;
          return (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-1 last:pb-0">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-medium text-foreground break-words">
                  {item.manuscriptTitle || item.venueName}
                </p>
                {item.manuscriptTitle && (
                  <p className="text-xs text-foreground/80 break-words">
                    {venueLabel ? `${venueLabel} · ` : ""}{item.venueName}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {!item.manuscriptTitle && venueLabel && <span>{venueLabel}</span>}
                  {item.submittedAt && (
                    <span>
                      {!item.manuscriptTitle && venueLabel ? "· " : ""}
                      {isVi ? "Nộp: " : "Submitted: "}
                      <WorkspaceDate value={item.submittedAt} />
                    </span>
                  )}
                  {item.status === "REVISION_REQUESTED" && item.revisionDeadline && (
                    <span className="font-medium text-amber-800 dark:text-amber-300">
                      · {isVi ? "Hạn sửa: " : "Revision due: "}
                      <WorkspaceDate value={item.revisionDeadline} />
                    </span>
                  )}
                  {(item.status === "ACCEPTED" || item.status === "PUBLISHED") && item.acceptedAt && (
                    <span>
                      · {isVi ? "Chấp nhận: " : "Accepted: "}
                      <WorkspaceDate value={item.acceptedAt} />
                    </span>
                  )}
                  {item.status === "PUBLISHED" && item.publishedAt && (
                    <span>
                      · {isVi ? "Công bố: " : "Published: "}
                      <WorkspaceDate value={item.publishedAt} />
                    </span>
                  )}
                  {item.correspondingAuthorName && (
                    <span>
                      · {isVi ? "Phụ trách: " : "Contact: "}
                      {item.correspondingAuthorName}
                    </span>
                  )}
                  {item.status === "PUBLISHED" && item.doi && (
                    pubLink ? (
                      <a
                        href={pubLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                      >
                        <span>· DOI: {item.doi}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="font-mono text-[11px]">· DOI: {item.doi}</span>
                    )
                  )}
                </div>
              </div>
              <Badge variant="outline" className={`shrink-0 text-[11px] font-medium ${statusMeta.tone}`}>
                {isVi ? statusMeta.vi : statusMeta.en}
              </Badge>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MentorProjectAttention({ data, policy, embedded }: { data: Workspace; policy: Workspace["policies"][number]; embedded: boolean }) {
  const { language } = useI18n(), vi = language === "vi";
  const followUps: { section: Exclude<MentorGuidanceSection, "discussion" | "messages">; taskState?: GuidanceTaskState; label: string }[] = [
    { section: "progress", label: vi ? "Tiến độ gần nhất" : "Latest progress" },
    { section: "proposals", taskState: "AWAITING_REVIEW", label: vi ? "Kết quả cần phản hồi" : "Result needs feedback" },
    { section: "proposals", taskState: "AWAITING_TEAM", label: vi ? "Yêu cầu chờ nhóm tiếp nhận" : "Request awaiting the team" },
    { section: "proposals", taskState: "OVERDUE", label: vi ? "Công việc quá hạn" : "Overdue assignment" },
    { section: "proposals", taskState: "IN_PROGRESS", label: vi ? "Công việc đang mở" : "Open assignment" },
  ];
  const feeds = useQueries({ queries: followUps.map(({ section, taskState }) => ({
    queryKey: ["mentor-access", data.viewerId, data.projectId, policy.policy.id, policy.policy.version, "guidance", "topics", section, 1, { taskState }],
    queryFn: () => mentorAccessApi.feedback(data.projectId, policy.policy.id, 1, undefined, { section, ...(taskState ? { taskState } : {}) }),
    enabled: policy.policy.effective && policy.policy.permissions.includes("MENTOR_CHAT"),
    retry: false,
  })) });
  const items = followUps.flatMap((entry, index) => {
    const feed = feeds[index];
    if (feed?.isError) return [];
    const rows = feed?.data?.items ?? [];
    const item = rows[0];
    return item ? [{ ...entry, item }] : [];
  });
  const review = policy.reviewResources?.find(entry => ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(entry.status));
  const notificationsQuery = useNotifications();
  const markRead = useMarkNotificationRead();
  const attributionAlerts = (notificationsQuery.data ?? [])
    .filter(n =>
      !n.isRead &&
      n.targetKind === "project" &&
      n.targetId === data.projectId &&
      (n.type.startsWith("MANUSCRIPT_ATTRIBUTION_") || n.type === "MANUSCRIPT_INTEGRITY_DECLARATION"),
    )
    .slice(0, 3);
  const hasFeed = policy.policy.permissions.includes("MENTOR_CHAT");
  const loading = hasFeed && feeds.some(feed => feed.isLoading);
  const error = hasFeed && feeds.some(feed => feed.isError);
  return <section className="mentor-project-summary space-y-2">
    <h2>{vi ? "Theo dõi dự án" : "Project follow-up"}</h2>
    {loading && <p role="status" className="text-sm text-muted-foreground">{vi ? "Đang tải cập nhật…" : "Loading updates…"}</p>}
    {error && <p role="status" className="text-sm text-muted-foreground">{vi ? "Một số cập nhật chưa tải được." : "Some updates could not be loaded."}</p>}
    {!loading && !error && items.length === 0 && !review && attributionAlerts.length === 0 && <p className="text-sm text-muted-foreground">{vi ? "Chưa có nội dung cần theo dõi." : "There are no follow-ups yet."}</p>}
    <ul className="divide-y">
      {attributionAlerts.map(alert => {
        const dest = getNotificationDestination(alert, false);
        return <li key={alert.id} className="py-2.5">
          <p className="text-xs font-medium text-primary">{vi ? "Xác nhận quyền tác giả / khai báo bản thảo" : "Manuscript attribution / declaration"} · <WorkspaceDate value={alert.createdAt} /></p>
          {dest ? (
            <Link
              className="text-sm font-medium text-primary hover:underline break-words"
              to={dest}
              onClick={() => markRead.mutate(alert.id)}
            >
              {alert.title}
            </Link>
          ) : (
            <p className="text-sm font-medium text-foreground break-words">{alert.title}</p>
          )}
        </li>;
      })}
      {items.map(({ section, label, item }) => {
        const query = new URLSearchParams({ tab: "chat", channel: "mentors", guidance: "1", guidanceSection: section, mentorAccess: policy.policy.id, feedback: item.id });
        const path = `/projects/${encodeURIComponent(data.projectId)}?${query}`;
        return <li key={item.id + label} className="py-2.5">
          <p className="text-xs text-muted-foreground">{label} · <WorkspaceDate value={item.createdAt} /></p>
          <Link className="text-sm font-medium text-primary hover:underline break-words" to={embedded ? mentorWorkspaceDestination(path) : path}>{item.guidance?.title ?? item.body.slice(0, 100)}</Link>
        </li>;
      })}
      {review && <li className="py-2.5">
        <p className="text-xs text-muted-foreground">{vi ? "Yêu cầu đánh giá đang chờ" : "Pending review request"}</p>
        <Link className="text-sm font-medium text-primary hover:underline break-words" to={withMentorWorkReturn(`/mentor-workspace?view=review-request&requestId=${encodeURIComponent(review.id)}`, mentorProjectDocumentsHref(data.projectId, "submissions"))}>{review.title}</Link>
      </li>}
    </ul>
  </section>;
}

function readMutationErrorMessage(error: unknown, fallback: string): string {
  const apiMessage = (error as { response?: { data?: { error?: { message?: string }; message?: string } } } | null)
    ?.response?.data?.error?.message
    ?? (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage.trim();
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return fallback;
}

export function MentorProjectWorkspace({
  data,
  standalone = false,
  embedded = false,
}: {
  data: Workspace;
  standalone?: boolean;
  embedded?: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language !== "en";
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [otherReviewWorkOpen, setOtherReviewWorkOpen] = useState(false);
  const projectParams = canonicalMentorProjectQuery(params);
  useEffect(() => {
    if (canonicalMentorProjectQuery(params) !== params) setParams(canonicalMentorProjectQuery, { replace: true });
  }, [params, setParams]);
  const [selectedMember, setSelectedMember] = useState<MentorProjectTeamMember | null>(null);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [endReason, setEndReason] = useState("");

  const href = (path: string) => (embedded ? mentorWorkspaceDestination(path) : path);
  const documentsHref = (showAccess: boolean) => {
    const next = new URLSearchParams(projectParams);
    next.set("tab", "papers");
    for (const key of ["mentorShare", "plan", "revision", "discussion", "discussionView"]) next.delete(key);
    if (showAccess) next.set("access", "1");
    else next.delete("access");
    return { search: next.toString() };
  };
  const activeTab: ProjectTab = params.get("section") === "resources" || params.get("view") === "resources" ? "papers" : ["contributions", "chat", "tasks", "papers", "submissions"].includes(projectParams.get("tab") ?? "")
    ? projectParams.get("tab") as ProjectTab : "overview";
  const showMessages = projectParams.get("guidance") === "0"
    || (projectParams.has("channel") && !projectParams.has("guidance") && !projectParams.has("feedback"));

  const ownPolicy = data.policies.find(p => p.mentorId === data.viewerId && p.policy.effective);
  const contributionAccess = Boolean(ownPolicy?.policy.permissions.includes("CONTRIBUTIONS_VIEW"));
  const ownRelationshipId = ownPolicy?.policy.relationshipId ?? null;
  const endImpact = useMentorOffboardingImpact(data.projectId, ownRelationshipId, endDialogOpen && Boolean(ownRelationshipId));
  const endMentorship = useRespondToProjectMentorship(data.projectId, "end");
  const returnDestination = safeMentorWorkReturn(params.get("returnTo")) ?? (embedded ? "/mentor-workspace?view=projects" : "/academic-support?view=history");
  const closeEndDialog = () => {
    if (endMentorship.isPending) return;
    setEndDialogOpen(false);
    setEndReason("");
    endMentorship.reset();
  };
  const confirmEndMentorship = async () => {
    if (!ownRelationshipId || endMentorship.isPending) return;
    try {
      await endMentorship.mutateAsync({
        relationshipId: ownRelationshipId,
        data: endReason.trim() ? { note: endReason.trim() } : {},
      });
      setEndDialogOpen(false);
      setEndReason("");
      toast.success(
        isVi
          ? "Đã rời khỏi nhóm hướng dẫn. Các góp ý và đóng góp trước đây vẫn được bảo toàn."
          : "Mentorship ended. Prior feedback and recorded contributions remain preserved.",
      );
      navigate(returnDestination, { replace: true });
    } catch {
      // Inline alert renders error details inside the confirmation dialog.
    }
  };
  const panelProps = (tab: ProjectTab) =>
    standalone && embedded
      ? { role: "tabpanel" as const, id: `project-panel-${tab}`, "aria-labelledby": `project-content-tab-${tab === "tasks" || tab === "contributions" ? "overview" : tab}` }
      : {};

  const statuses: Record<string, { vi: string; en: string }> = {
    PLANNING: { vi: "Đang lập kế hoạch", en: "Planning" },
    ACTIVE: { vi: "Đang thực hiện", en: "Active" },
    PAUSED: { vi: "Tạm dừng", en: "Paused" },
    COMPLETED: { vi: "Đã hoàn thành", en: "Completed" },
    ARCHIVED: { vi: "Đã lưu trữ", en: "Archived" },
  };
  const statusLabel = statuses[data.basics?.status ?? ""]
    ? isVi
      ? statuses[data.basics?.status ?? ""]!.vi
      : statuses[data.basics?.status ?? ""]!.en
    : null;

  const mentorRole = (ownPolicy?.mentorRole as MentorRole | undefined) ?? undefined;
  const mentorRoleLabel = mentorRole && mentorRole in mentorRoleLabelKeys
    ? t(mentorRoleLabelKeys[mentorRole])
    : isVi ? "Cố vấn nghiên cứu" : "Research mentor";
  const teamCount = data.basics?.team.length ?? 0;

  return (
    <div className="project-workspace coord-mentor-page" data-embedded={embedded ? "true" : undefined} data-no-i18n>
      <div className="project-page-width mentor-project-shell-inner">
        {/* Persistent Shared Project Header — compact, identical position & chrome across every tab */}
        <header className="mentor-project-context">
          <div className="min-w-0 flex-1 space-y-1">
            {!embedded && (
              <Link to="/academic-support?view=active" className="text-xs text-muted-foreground hover:text-primary">
                {isVi ? "Nhóm đang hướng dẫn" : "Mentored teams"}
              </Link>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <h1>{data.title}</h1>
              {data.readOnly ? (
                <Badge variant="outline" className="h-5 px-2 text-[11px] text-muted-foreground">
                  {isVi ? "Chỉ đọc" : "Read-only"}
                </Badge>
              ) : null}
            </div>
            <p className="mentor-project-meta-line">
              {[
                mentorRoleLabel,
                teamCount > 0 ? (isVi ? `${teamCount} thành viên` : `${teamCount} members`) : null,
                statusLabel,
                data.basics?.researchField || null,
                data.basics?.researchStage ? t(stageLabels[data.basics.researchStage as keyof typeof stageLabels] ?? data.basics.researchStage) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>

        </header>

        {/* Persistent Shared Project Tab Navigation — fixed position across Overview, Tasks, Chat, Contributions */}
        {standalone ? (
          <MentorProjectNav horizontal={embedded} />
        ) : null}


        {/* Active Tab Content Region */}
        <div className="mentor-project-tab-body">
          {activeTab === "papers" ? <div {...panelProps("papers")} className="space-y-4">
            {projectParams.get("plan") === "1" ? <>
              <Button asChild variant="ghost" size="sm">
                <Link to={documentsHref(false)}>{t("mentorWorkspace.resources")}</Link>
              </Button>
              <Suspense fallback={<p role="status">{t("mentorGuidance.loading")}</p>}>
                <SharedPlan projectId={data.projectId} mentor />
                <SharedPlanDiscussions projectId={data.projectId} readOnly={data.readOnly} mentor />
              </Suspense>
            </> : params.has("mentorShare") || params.get("access") === "1" ? <>
              <Button asChild variant="ghost" size="sm">
                <Link to={documentsHref(false)}>{t("mentorWorkspace.resources")}</Link>
              </Button>
              <MentorAccessWorkspace projectId={data.projectId} mentorView mode="documents" embedded hideMentorHeader />
            </> : <>
              <div className="flex justify-end">
                <Button asChild variant="ghost" size="sm">
                  <Link to={documentsHref(true)}>{t("mentorWorkspace.projectDocumentAccess")}</Link>
                </Button>
              </div>
              <Suspense fallback={<p role="status">{t("mentorGuidance.loading")}</p>}>
                <ProjectResourceInbox projectId={data.projectId} hideHeading />
              </Suspense>
            </>}
          </div>
          : activeTab === "submissions" ? <div {...panelProps("submissions")} className="space-y-4">
            <Suspense fallback={<p role="status">{t("loading.reviewCenter")}</p>}>
              <ProjectReviewCenter projectId={data.projectId} />
            </Suspense>
            <details
              className="space-y-3 rounded-lg border p-3"
              open={otherReviewWorkOpen}
              onToggle={event => setOtherReviewWorkOpen(event.currentTarget.open)}
            >
              <summary className="cursor-pointer text-sm font-medium">{t("mentorWorkspace.otherProjectReviewWork")}</summary>
              {otherReviewWorkOpen && (
                <>
                  <MentorSubmissionTasks projectId={data.projectId} excludeSubmissionIds={ownPolicy?.reviewResources?.map(review => review.submissionId)} />
                  <MentorAdjudicationTasks projectId={data.projectId} />
                </>
              )}
            </details>
          </div>
          : activeTab === "contributions" ? (
            <div {...panelProps("contributions")} className="space-y-6">
              {contributionAccess && ["declarations", "team", "work", "my", "pending"].includes(params.get("contributionTab") ?? "") ? (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <Link to={href(`/projects/${data.projectId}?tab=contributions`)}>
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t("contributionFlow.personalHistory")}
                    </Link>
                  </Button>
                  <UnifiedContributionList projectId={data.projectId} currentUserId={data.viewerId} readOnly={data.readOnly} mentorView />
                </>
              ) : (
                <>
                  <PersonalContributionProfile scope="project" projectId={data.projectId} embedded />
                  {contributionAccess ? (
                    <div className="flex flex-wrap gap-2 border-t pt-4">
                      <Button asChild variant="outline" size="sm">
                        <Link to={href(`/projects/${encodeURIComponent(data.projectId)}?tab=contributions&contributionTab=team`)}>
                          {t("researchContribution.research")}
                        </Link>
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : activeTab === "tasks" ? (
            <div {...panelProps("tasks")}>
              <MentorProjectTasks
                key={`${data.projectId}:${data.viewerId}`}
                projectId={data.projectId}
                readOnly={data.readOnly}
              />
            </div>
          ) : activeTab === "chat" ? (
            <div {...panelProps("chat")} className="coord-discussions">
              <MentorAccessWorkspace projectId={data.projectId} mentorView mode={showMessages ? "conversation" : "guidance"} embedded hideMentorHeader />
            </div>
          ) : (
            <div className="space-y-6" {...panelProps("overview")}>
              <div className="mentor-project-overview-grid">
                <section className="mentor-project-overview-main">
                  <MentorRoleAssignments projectId={data.projectId} />

                  {/* Project Information */}
                  <div className="mentor-project-summary space-y-3">
                    <h2>{isVi ? "Thông tin dự án" : "Project information"}</h2>
                    <p className={!data.basics?.summary ? "text-muted-foreground" : undefined}>
                      {data.basics?.summary ||
                        (isVi
                          ? "Nhóm chưa thêm giới thiệu. Bạn có thể trao đổi với các thành viên để làm rõ mục tiêu nghiên cứu."
                          : "The team has not added a project summary yet. Use the mentor conversation to align on goals.")}
                    </p>
                    {data.basics?.researchAreas?.length ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {data.basics.researchAreas.map(area => (
                          <span
                            key={area}
                            className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground/85"
                          >
                            {t(area)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {ownPolicy?.mentoringScope && <MentoringScopeSummary
                    agreedSupportAreas={ownPolicy.mentoringScope.agreedSupportAreas}
                    sharedSupportAreas={ownPolicy.mentoringScope.sharedSupportAreas}
                    sharedNeeds={ownPolicy.mentoringScope.sharedNeeds}
                    answers={ownPolicy.mentoringScope.needConfirmations}
                  />}

                  {/* My Mentoring Relationship & Effective Permissions */}
                  {ownPolicy ? (
                    <section className="mentor-project-summary space-y-3" aria-label={isVi ? "Quan hệ hướng dẫn của tôi" : "My mentoring relationship"}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                          <span>{isVi ? "Quan hệ hướng dẫn & quyền truy cập hiện tại" : "My mentoring relationship & effective access"}</span>
                        </h2>
                        <Badge variant="outline" className="text-[11px] border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                          {isVi ? "Đang hiệu lực" : "Active"}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          <strong className="text-foreground">{isVi ? "Vai trò: " : "Role: "}</strong>
                          {mentorRoleLabel}
                        </span>
                        {ownPolicy.startedAt ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isVi ? "Bắt đầu: " : "Started: "}
                              {new Date(ownPolicy.startedAt).toLocaleDateString(isVi ? "vi-VN" : "en-US")}
                            </span>
                          </span>
                        ) : null}
                        {ownPolicy.policy.expiresAt ? (
                          <span>
                            {isVi ? "Hiệu lực đến: " : "Valid until: "}
                            {new Date(ownPolicy.policy.expiresAt).toLocaleDateString(isVi ? "vi-VN" : "en-US")}
                          </span>
                        ) : null}
                      </div>
                      {ownPolicy.policy.permissions.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {ownPolicy.policy.permissions.map(perm => (
                            <span
                              key={perm}
                              className="rounded-md border border-border/75 bg-muted/30 px-2 py-0.5 text-[11px] text-foreground/90"
                            >
                              {formatPermissionLabel(perm, language)}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {ownRelationshipId ? (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/60 pt-3">
                          <p className="text-xs text-muted-foreground">
                            {isVi
                              ? "Rời nhóm hướng dẫn sẽ thu hồi quyền truy cập workspace nhưng giữ nguyên lịch sử góp ý và đóng góp."
                              : "Leaving revokes workspace access while preserving your feedback and contribution history."}
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="shrink-0 gap-1.5 border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => {
                              setEndReason("");
                              endMentorship.reset();
                              setEndDialogOpen(true);
                            }}
                          >
                            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isVi ? "Rời nhóm hướng dẫn" : "Leave mentorship"}</span>
                          </Button>
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {ownPolicy?.policy.effective && data.publications?.length ? (
                    <MentorPublicationStatusSection publications={data.publications} isVi={isVi} />
                  ) : null}

                  {ownPolicy && <MentorProjectAttention data={data} policy={ownPolicy} embedded={embedded} />}
                  {contributionAccess && <Link className="text-sm font-medium text-primary hover:underline" to={href(`/projects/${encodeURIComponent(data.projectId)}?tab=contributions`)}>{t("mentorGuidance.projectContributions")}</Link>}

                  {data.readOnly ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      {isVi ? "Dự án đang ở chế độ chỉ đọc." : "This project is currently read-only."}
                    </p>
                  ) : null}

                </section>

                {/* Clickable Team Members Roster (respects Academic Profile privacy) */}
                <section aria-label={isVi ? "Thành viên nhóm" : "Team members"} className="mentor-project-roster">
                  <h2 className="flex items-center gap-2 font-semibold">
                    <Users size={18} aria-hidden="true" />
                    <span>
                      {isVi ? "Thành viên nhóm" : "Team members"}
                      {teamCount ? ` (${teamCount})` : ""}
                    </span>
                  </h2>
                  {data.basics?.team.length ? (
                    <ul>
                      {data.basics.team.map(person => {
                        const accessible = person.profileAccessible !== false;
                        const roleText = person.role === "OWNER" ? (isVi ? "Chủ dự án" : "Project Owner") : (isVi ? "Thành viên" : "Member");
                        const acadRoleText = formatAcademicRole(person.academicRole, isVi);
                        const subtitle = [roleText, acadRoleText].filter(Boolean).join(" · ");

                        if (!accessible) {
                          return (
                            <li key={person.id} className="mentor-project-member-row">
                              <span className="mentor-project-person-avatar overflow-hidden" aria-hidden="true">
                                <AvatarImage src={person.avatarUrl} className="h-full w-full rounded-full object-cover" fallback={personInitials(person.name)} />
                              </span>
                              <span className="mentor-project-person-copy">
                                <strong>{person.name}</strong>
                                <small>{subtitle}</small>
                                <small className="inline-flex items-center gap-1 text-[11px]">
                                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>{isVi ? "Hồ sơ học thuật giới hạn" : "Limited profile"}</span>
                                </small>
                              </span>
                            </li>
                          );
                        }

                        return (
                          <li key={person.id} className="mentor-project-member-row">
                            <button
                              type="button"
                              className="mentor-project-member-trigger"
                              onClick={() => setSelectedMember(person)}
                              aria-label={isVi ? `Xem hồ sơ học thuật của ${person.name}` : `View Academic Profile for ${person.name}`}
                            >
                              <span className="mentor-project-person-avatar overflow-hidden" aria-hidden="true">
                                <AvatarImage src={person.avatarUrl} className="h-full w-full rounded-full object-cover" fallback={personInitials(person.name)} />
                              </span>
                              <span className="mentor-project-person-copy">
                                <strong className="mentor-project-member-name">{person.name}</strong>
                                <small>{subtitle}</small>
                                {person.institutionName ? (
                                  <small className="truncate">{person.institutionName}</small>
                                ) : null}
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-muted-foreground">
                      {isVi ? "Chưa có thông tin thành viên để hiển thị." : "No team member information available."}
                    </p>
                  )}
                </section>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Dialog for Mentor Leaving / Ending Mentorship */}
      <Dialog open={endDialogOpen} onOpenChange={open => { if (!open) closeEndDialog(); }}>
        <DialogContent className="max-w-md space-y-4" closeLabel={t("Close")} data-no-i18n>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1 pr-6">
              <DialogTitle className="text-base leading-snug">
                {isVi ? "Rời khỏi nhóm hướng dẫn?" : "Leave this mentored team?"}
              </DialogTitle>
              <DialogDescription className="text-xs leading-5">
                {isVi
                  ? "Bạn sẽ kết thúc vai trò cố vấn cho dự án này và không còn truy cập tài nguyên nội bộ. Mọi góp ý, phản biện đã nộp và đóng góp CRediT trước đây vẫn được bảo toàn."
                  : "You will end your mentoring role for this project and lose access to internal workspace resources. Prior feedback, submitted reviews, and recorded contributions remain preserved."}
              </DialogDescription>
            </div>
          </div>

          <div
            className="space-y-1.5 rounded-lg border border-border/80 bg-muted/25 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground"
            role="region"
            aria-label={isVi ? "Tóm tắt ảnh hưởng khi rời nhóm hướng dẫn" : "Mentorship offboarding impact summary"}
          >
            {endImpact.isLoading ? (
              <p role="status">
                {isVi ? "Đang kiểm tra các công việc và yêu cầu đánh giá liên quan…" : "Checking pending reviews and assigned work…"}
              </p>
            ) : endImpact.isError ? (
              <p>
                {isVi
                  ? "Không thể tải số liệu ảnh hưởng lúc này. Bạn vẫn có thể rời nhóm hướng dẫn an toàn."
                  : "Could not load impact counts right now. You can still end mentorship safely."}
              </p>
            ) : endImpact.data ? (
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  {isVi ? "Yêu cầu đánh giá đang chờ sẽ hủy:" : "Pending review requests to cancel:"}{" "}
                  {endImpact.data.pendingReviewRequests}
                </li>
                <li>
                  {isVi ? "Báo cáo tiến độ chưa phản hồi:" : "Unresponded progress reports:"}{" "}
                  {endImpact.data.unrespondedProgressReports}
                </li>
                <li>
                  {isVi ? "Công việc được giao chưa hoàn thành:" : "Open assigned tasks to unassign:"}{" "}
                  {endImpact.data.openAssignedTasks}
                </li>
                <li>
                  {isVi ? "Quyền cố vấn sẽ được thu hồi:" : "Mentor permissions to revoke:"}{" "}
                  {endImpact.data.permissionsToRevoke.length}
                </li>
              </ul>
            ) : (
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  {isVi ? "Thu hồi quyền truy cập tài liệu chia sẻ và kênh trao đổi của nhóm." : "Revokes access to shared documents and mentor channels."}
                </li>
                <li>
                  {isVi ? "Giữ nguyên toàn bộ góp ý và đóng góp học thuật trước đây." : "Preserves all prior feedback and recorded academic contributions."}
                </li>
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mentor-self-offboard-reason" className="text-xs font-medium">
              {isVi ? "Lý do rời nhóm hướng dẫn (tùy chọn)" : "Reason for leaving mentorship (optional)"}
            </Label>
            <Input
              id="mentor-self-offboard-reason"
              value={endReason}
              disabled={endMentorship.isPending}
              maxLength={500}
              placeholder={isVi ? "VD: Hoàn tất giai đoạn hướng dẫn hoặc đổi lịch công tác" : "e.g. Completed mentoring scope or schedule change"}
              onChange={e => setEndReason(e.target.value)}
            />
          </div>

          {endMentorship.isError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {readMutationErrorMessage(
                endMentorship.error,
                isVi ? "Không thể kết thúc hướng dẫn lúc này. Vui lòng thử lại." : "Could not end mentorship right now. Please try again.",
              )}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" disabled={endMentorship.isPending} onClick={closeEndDialog}>
              {isVi ? "Hủy" : "Cancel"}
            </Button>
            <Button type="button" variant="destructive" size="sm" disabled={endMentorship.isPending} onClick={() => void confirmEndMentorship()}>
              {endMentorship.isPending
                ? (isVi ? "Đang xử lý…" : "Leaving…")
                : (isVi ? "Xác nhận rời nhóm" : "Confirm leave mentorship")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Compact Authorized Academic Profile Preview Drawer for Clicked Team Member */}
      <Sheet open={Boolean(selectedMember)} onOpenChange={open => { if (!open) setSelectedMember(null); }}>
        <SheetContent className="flex flex-col p-0 sm:max-w-md" closeLabel={t("Close")} data-no-i18n>
          {selectedMember ? (
            <>
              <div className="border-b border-border/80 px-6 py-4 pr-12">
                <div className="flex items-center gap-3">
                  <span className="mentor-project-person-avatar h-11 w-11 overflow-hidden text-sm" aria-hidden="true">
                    <AvatarImage src={selectedMember.avatarUrl} className="h-full w-full rounded-full object-cover" fallback={personInitials(selectedMember.name)} />
                  </span>
                  <div className="min-w-0">
                    <SheetTitle className="text-base truncate">{selectedMember.name}</SheetTitle>
                    <SheetDescription className="text-xs">
                      {[
                        selectedMember.role === "OWNER" ? (isVi ? "Chủ dự án" : "Project Owner") : (isVi ? "Thành viên dự án" : "Team member"),
                        formatAcademicRole(selectedMember.academicRole, isVi),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </SheetDescription>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-4 px-6 py-5 text-sm">
                {(selectedMember.institutionName || selectedMember.department || selectedMember.programName) ? (
                  <div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/20 p-3.5 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Building2 className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span>{selectedMember.institutionName || (isVi ? "Đơn vị học thuật" : "Academic affiliation")}</span>
                    </p>
                    {(selectedMember.department || selectedMember.programName) ? (
                      <p className="text-muted-foreground">
                        {[selectedMember.department, selectedMember.programName].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {selectedMember.headline ? (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {isVi ? "Giới thiệu học thuật" : "Academic headline"}
                    </p>
                    <p className="text-sm leading-6 text-foreground/90">{selectedMember.headline}</p>
                  </div>
                ) : null}

                {selectedMember.researchInterests?.length ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {isVi ? "Hướng quan tâm nghiên cứu" : "Research interests"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMember.researchInterests.map(item => (
                        <span key={item} className="rounded-md border border-border/80 bg-muted/35 px-2 py-0.5 text-xs">
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {selectedMember.skills?.length ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {isVi ? "Kỹ năng nghiên cứu" : "Research skills"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMember.skills.map(item => (
                        <span key={item} className="rounded-md border border-border/80 bg-background px-2 py-0.5 text-xs">
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <p className="text-xs leading-5 text-muted-foreground">
                  {isVi
                    ? "Chỉ hiển thị thông tin học thuật được phép chia sẻ theo thiết lập quyền riêng tư của thành viên."
                    : "Only academic details permitted by this member's privacy settings are shown."}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border/80 bg-muted/15 px-6 py-3.5">
                <Button type="button" variant="outline" size="sm" onClick={() => setSelectedMember(null)}>
                  {t("Close")}
                </Button>
                <Button asChild size="sm" className="gap-1.5">
                  <Link
                    to={
                      selectedMember.publicHandle
                        ? `/u/${encodeURIComponent(selectedMember.publicHandle)}`
                        : `/academics/${encodeURIComponent(selectedMember.id)}`
                    }
                    onClick={() => setSelectedMember(null)}
                  >
                    <span>{isVi ? "Xem hồ sơ học thuật" : "View Academic Profile"}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
