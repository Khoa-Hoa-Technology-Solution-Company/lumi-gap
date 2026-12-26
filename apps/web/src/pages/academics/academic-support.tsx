import { InvitationConversationShortcut } from "@/features/projects/components/invitation-conversation-shortcut";
import { MentorshipInvitationViewer } from "@/features/projects/components/mentorship-invitation-viewer";
import { MentorIncomingInvitationCard } from "@/features/projects/components/mentor-incoming-invitation-card";
import { MentorshipHistorySection } from "@/features/projects/components/mentorship-history-section";
import { mentorshipViewer } from "@/features/projects/utils/mentorship-viewer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { academicProfileApi } from "@/features/academic-profile/api/academic-profile.api";
import { SupervisorInvitationForm } from "@/features/projects/components/supervisor-invitation-form";
import { mentorRoleLabelKeys } from "@trend/shared-types";
import { MentorshipApplicantPool, MentorshipApplicationDialog, MyMentorshipApplications } from "@/features/projects/components/mentorship-applicants";
import { ResearchTeamDossierSheet } from "@/features/projects/components/research-team-dossier-sheet";
import { LecturerProposalDialog } from "@/features/projects/components/lecturer-proposal-dialog";
import { mentorshipApplicationsApi } from "@/features/projects/api/mentorship-applications.api";
import type { MentorshipApplicationView, ResearchTeamDossier } from "@trend/shared-types";
import { useEffect, useState, useMemo, useRef } from "react";
import { Link, Navigate, useSearchParams, useNavigate, useLocation } from "react-router-dom";
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { AcademicPageMeta, AvailableMentor, MentorshipPerson, MentorRole, MentorPlanCandidate } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { useAcademicProfile } from "@/features/academic-profile/hooks/use-academic-profile";
import { PositionVerificationPanel } from "@/features/academic-profile/components/position-verification-panel";
import { MentorDiscoverySettings } from "@/features/projects/components/mentor-discovery-settings";
import { isMentorDiscoveryPlaceholder, researchContextText } from "@trend/shared-types";
import { MentoringScopeSummary } from "@/features/projects/components/mentoring-scope";
import { DiscoveryProfilePrivacyHint, MentorDiscoveryProfile, mentorSupportLabels } from "@/features/projects/components/mentor-discovery-profile";
import { academicSupportApi, type MentorshipItem, type MentorPreview, type AcademicSearch } from "@/features/projects/api/academic-support.api";
import { MentoringPreferencesPanel, useMentoringPreferences, mentorshipError } from "@/features/projects/components/mentoring-preferences";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { authApi } from "@/features/auth/api/auth.api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { canLeaveWorkspace, useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { MentorPreviewContent, MentorInvitationSender, MentorInvitationAccessNotice } from "@/features/projects/components/mentor-preview";
import { InvitationDossierView } from "@/features/projects/components/invitation-dossier-view";
import { InvitationDossierForm, SupportAreasChecklist, createInitialDossierState, toInvitationDossierInput, type DossierDraftState } from "@/features/projects/components/invitation-dossier-composer";
import { MentorGuidance } from "@/features/projects/components/mentor-guidance";
import { MentorAccessWorkspace, MentorAssignmentNotice, MentorPolicySummary, defaultMentorPolicy } from "@/features/projects/components/mentor-access-workspace";
import { MentorRecruitmentPlan } from "@/features/projects/components/mentor-recruitment-plan";
import { SuggestMentorDialog } from "@/features/projects/components/suggest-mentor-dialog";
import { OwnerMentorSuggestionsInbox, MemberMentorSuggestionsList } from "@/features/projects/components/mentor-suggestions-panel";
import { MentorSearchPagination } from "@/features/projects/components/mentor-search-pagination";
import { projectsApi } from "@/features/projects/api/projects.api";
import { useAuthStore } from "@/stores/auth-store";
import { ArrowUpRight, BadgeCheck, Bookmark, Calendar, CheckCircle2, ChevronDown, FileText, GraduationCap, History, Inbox, Info, Mail, MessageSquare, MoreHorizontal, Paperclip, Search, Send, Settings2, ShieldCheck, SlidersHorizontal, Users, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { useInvitationContent, InvitationAttachments, InvitationUpload } from "@/features/projects/components/mentorship-invitation-content";
import { MentorMatchEvidenceDialog } from "@/features/projects/components/mentor-match-evidence-dialog";
import { MentorComparisonBar } from "@/features/projects/components/mentor-comparison-bar";
import { MentorComparisonDialog } from "@/features/projects/components/mentor-comparison-dialog";
import { MentorDiscoveryToolbar } from "@/features/projects/components/mentor-discovery-toolbar";
import { MentorCandidateCard, localizeTaxonomyLabel } from "@/features/projects/components/mentor-candidate-card";
import {
  MentorCapacityOverviewCard,
  PendingInvitationCard,
  WithdrawInvitationDialog,
} from "@/features/projects/components/mentor-invitation-lifecycle";
import "@/features/projects/mentor-discovery.css";
import "./academic-support.css";
import { legacyAcademicSupportDestination, mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";

function useSupportRefresh() {
  const cache = useQueryClient();
  return () => { for (const key of ["mentor-workspace", "academic-support", "notifications", "home-research", "projects"]) void cache.invalidateQueries({ queryKey: [key] }); };
}
function Pager({ meta, onPage }: { meta?: AcademicPageMeta; onPage: (page: number) => void }) {
  const { t } = useI18n();
  if (!meta || meta.totalPages < 2) return null;
  return <nav aria-label={t("Pagination")} className="flex items-center justify-end gap-3 pt-2 text-xs text-muted-foreground">
    <Button size="sm" variant="ghost" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>{t("Previous")}</Button>
    <span>{meta.page} / {meta.totalPages}</span><Button size="sm" variant="ghost" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>{t("Next")}</Button>
  </nav>;
}
const personInitials = (name?: string) => getUserInitials(name);
function mentorshipStatusTone(item: MentorshipItem): "emerald" | "amber" | "slate" {
  if (item.kind === "RELATIONSHIP") return item.status === "ACTIVE" ? "emerald" : "slate";
  if (item.status === "PENDING") return "amber";
  if (item.status === "ACCEPTED") return "emerald";
  return "slate";
}
function projectMentorshipStatusLabel(item: MentorshipItem, language: string, t: (key: string) => string): string {
  const isVi = language === "vi";
  if (item.kind === "RELATIONSHIP") {
    return item.status === "ACTIVE"
      ? (isVi ? "Đang hướng dẫn" : "Active mentor")
      : (isVi ? "Đã kết thúc" : "Ended");
  }
  if (item.status === "PENDING") {
    return item.direction === "LECTURER_TO_PROJECT"
      ? (isVi ? "Chờ chủ dự án phản hồi" : "Awaiting owner response")
      : (isVi ? "Chờ giảng viên phản hồi" : "Awaiting lecturer response");
  }
  switch (item.status) {
    case "ACCEPTED":
      return isVi ? "Đã chấp thuận" : "Accepted";
    case "DECLINED":
      return isVi ? "Đã từ chối" : "Declined";
    case "CANCELED_BY_PROJECT":
    case "CANCELLED":
      return isVi ? "Đã thu hồi" : "Withdrawn";
    case "EXPIRED":
      return isVi ? "Đã hết hạn" : "Expired";
    case "CLOSED_CAPACITY_REACHED":
    case "SUPERSEDED":
      return isVi ? "Không còn khả dụng" : "No longer available";
    default:
      return t(item.status);
  }
}
function statusPillStyle(tone: "emerald" | "amber" | "slate") {
  if (tone === "emerald") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (tone === "amber") return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  return "border-border bg-muted/60 text-muted-foreground";
}
function formatAcademicRoleLabel(role: string | undefined, t: (key: string) => string): string | undefined {
  if (!role) return undefined;
  const translated = t(role);
  if (translated === translated.toLocaleUpperCase("vi-VN") && translated.length > 3) {
    return translated[0] + translated.slice(1).toLocaleLowerCase("vi-VN");
  }
  return translated;
}
function MentoringItems({ items, onOpen, onOpenAccess, onManageAccess, currentProjectId, directHistory = false }: { items: MentorshipItem[]; onOpen?: (id: string) => void; onOpenAccess?: () => void; onManageAccess?: (mentorUserId: string) => void; currentProjectId?: string; directHistory?: boolean }) {
  const { t } = useI18n();
  if (currentProjectId) {
    const active = items.filter(item => item.kind === "RELATIONSHIP" && item.status === "ACTIVE");
    const pending = items.filter(item => item.kind === "REQUEST" && item.status === "PENDING");
    const history = items.filter(item => item.kind === "RELATIONSHIP" ? item.status !== "ACTIVE" : item.status !== "PENDING");
    return <div className="space-y-4">
      <section className="space-y-2" aria-label={t("supervisor.activeSection")}>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/85">{t("supervisor.activeSection")} ({active.length})</h3>
        </div>
        {!active.length ? (
          <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">{t("supervisor.noActive")}</p>
        ) : (
          <MentorshipList items={active} currentProjectId={currentProjectId} variant="active" onManageAccess={onManageAccess} showEmpty={false} />
        )}
      </section>

      <section className="space-y-2" aria-label={t("supervisor.pendingSection")}>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/85">{t("supervisor.pendingSection")} ({pending.length})</h3>
        </div>
        {!pending.length ? (
          <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">{t("supervisor.noPending")}</p>
        ) : (
          <MentorshipList items={pending} currentProjectId={currentProjectId} variant="pending" showEmpty={false} />
        )}
      </section>

      {history.length > 0 && (
        <details className="group rounded-xl border border-border/80 bg-muted/15 overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-foreground/90 hover:bg-muted/35 transition-colors">
            <span className="inline-flex items-center gap-2">
              <History className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span>{t("Mentoring history")}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{history.length}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="border-t border-border/70 bg-card">
            <MentorshipList items={history} currentProjectId={currentProjectId} variant="history" showEmpty={false} />
          </div>
        </details>
      )}
    </div>;
  }
  if (directHistory) {
    return <MentorshipList items={items} onOpen={onOpen} onOpenAccess={onOpenAccess} showEmpty={false} variant="history" />;
  }
  const current = items.filter(i => i.kind === "RELATIONSHIP" ? i.status === "ACTIVE" : i.status === "PENDING");
  const history = items.filter(i => i.kind === "RELATIONSHIP" ? i.status !== "ACTIVE" : i.status !== "PENDING");
  return <div className="space-y-3"><MentorshipList items={current} onOpen={onOpen} onOpenAccess={onOpenAccess} showEmpty={false} /><details hidden={!history.length}><summary className="cursor-pointer text-xs text-muted-foreground">{t("Mentoring history")} ({history.length})</summary><div className="mt-3"><MentorshipList items={history} onOpen={onOpen} onOpenAccess={onOpenAccess} showEmpty={false} variant="history" /></div></details></div>;
}
/** Compatibility entry only; the support UI lives in the mentor shell or a team's project. */
export function AcademicSupportEntryPage() {
  const profile = useAcademicProfile();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const { t } = useI18n();
  if (profile.isLoading) return <main className="mx-auto max-w-5xl p-6" role="status">{t("Loading…")}</main>;
  if (profile.isError || !profile.data) return <main className="mx-auto max-w-5xl space-y-3 p-6"><p role="alert">{t("Unable to load your profile.")}</p><Button variant="outline" onClick={() => void profile.refetch()}>{t("Try again")}</Button></main>;
  return <Navigate to={legacyAcademicSupportDestination(params, profile.data.academicRole === "LECTURER", hash)} replace />;
}

export function AcademicSupportPage({ embedded = false }: { embedded?: boolean }) {
  const Container = embedded ? "section" : "main";
  const { t, language } = useI18n(), navigate = useNavigate(), profile = useAcademicProfile(), pref = useMentoringPreferences();
  const lecturer = profile.data?.academicRole === "LECTURER";
  const userId = useAuthStore(s => s.user?.id);
  const [area, setArea] = useState("");
  const [showArea, setShowArea] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(() => typeof window !== "undefined" && window.location.hash === "#mentoring-settings");
  const [offerProject, setOfferProject] = useState<MentorPreview>();
  const [proposalState, setProposalState] = useState<{ project: MentorPreview; dossier?: ResearchTeamDossier }>();
  const [dossierProjectId, setDossierProjectId] = useState<string>();
  const [existingRequestViewer, setExistingRequestViewer] = useState<{ projectId: string; requestId: string }>();
  const deferredArea = useDebouncedValue(area, 300);
  const [search, setSearch] = useState(""), q = useDebouncedValue(search, 300), [page, setPage] = useState(1), [opportunityPage, setOpportunityPage] = useState(1);
  const [params, setParams] = useSearchParams(), projectId = params.get("projectId");
  const invitationProjectId = params.get("invitationProjectId"), requestId = params.get("requestId");
  const linkedInvitation = useQuery({
    queryKey: ["academic-support", userId, "invitation-detail", invitationProjectId, requestId],
    queryFn: () => academicSupportApi.requestDetail(invitationProjectId!, requestId!), enabled: Boolean(userId && invitationProjectId && requestId), retry: false, staleTime: 0
  });
  const requestedView = params.get("view");
  const view = requestedView === "discover" && lecturer ? "discover" : (["incoming", "outgoing", "active", "history"] as const).find(tab => tab === requestedView) ?? "incoming";
  const requestView = view === "discover" ? "incoming" : view;
  const changeView = (next: string) => { setPage(1); setParams(current => { const updated = new URLSearchParams(current); updated.set("view", next); updated.delete("projectId"); updated.delete("invitationProjectId"); updated.delete("requestId"); updated.delete("invitationTab"); updated.delete("hCat"); updated.delete("hOutcome"); updated.delete("hDir"); updated.delete("hQ"); updated.delete("hPage"); return updated; }); };
  const queryClient = useQueryClient();
  const mine = useQuery({
    queryKey: ["academic-support", userId, "mine", requestView, page],
    queryFn: () => academicSupportApi.mine({ page, view: requestView }),
    enabled: Boolean(userId && view !== "history"),
    staleTime: 30_000,
    placeholderData: page > 1 ? keepPreviousData : undefined,
  });
  // Keep same-actor tab counts visually stable across incoming/outgoing/history transitions;
  // strictly clear when userId changes or authorization/fetch fails.
  const stableCountsRef = useRef<{ userId?: string; counts?: { incoming: number; active: number; outgoing?: number; outgoingNeedsReply?: number } }>({});
  if (mine.isError || stableCountsRef.current.userId !== userId) {
    stableCountsRef.current = { userId };
  }
  if (mine.data?.counts) {
    stableCountsRef.current = { userId, counts: mine.data.counts };
  }
  const navCounts = mine.data?.counts ?? stableCountsRef.current.counts;
  const prefetchSupportTab = (tab: "incoming" | "outgoing" | "active" | "history") => {
    if (!userId) return;
    void queryClient.prefetchQuery({
      queryKey: ["academic-support", userId, "mine", tab, 1],
      queryFn: () => academicSupportApi.mine({ page: 1, view: tab }),
      staleTime: 30_000,
    });
  };
  const listedItems = [...(mine.data?.relationships ?? []), ...(mine.data?.requests ?? []).filter(item => item.id !== linkedInvitation.data?.id)];
  const opportunities = useQuery({
    queryKey: ["academic-support", userId, "opportunities", q, deferredArea, opportunityPage],
    queryFn: () => academicSupportApi.opportunities({ q, area: deferredArea || undefined, page: opportunityPage }),
    enabled: lecturer && view === "discover" && pref.data?.acceptingMentorships === true,
    placeholderData: opportunityPage > 1 ? keepPreviousData : undefined,
  });
  const sentOffers = useQuery({
    queryKey: ["academic-support", userId, "my-applications", 1],
    queryFn: () => mentorshipApplicationsApi.mine(1),
    enabled: Boolean(userId && lecturer && view === "discover"),
    staleTime: 30_000,
    retry: false,
  });
  const pendingOfferProjectIds = useMemo(
    () => new Set((sentOffers.data?.items ?? []).filter(item => ["APPLIED", "SHORTLISTED", "INVITED", "ACCEPTED"].includes(item.status)).map(item => item.projectId)),
    [sentOffers.data?.items],
  );
  const pendingOfferCount = useMemo(
    () => (sentOffers.data?.items ?? []).filter(item => ["APPLIED", "SHORTLISTED"].includes(item.status)).length,
    [sentOffers.data?.items],
  );
  const tabs = embedded && lecturer
    ? (view === "discover" ? [] : (["incoming", "outgoing", "history"] as const))
    : ([...(lecturer ? ["discover" as const] : []), "incoming", "active", "outgoing", "history"] as const);
  const tabLabels = { discover: "Find teams to mentor", incoming: "Incoming Requests", active: lecturer ? "Teams you mentor" : "Active Mentorships", outgoing: lecturer ? "My mentoring applications" : "Outgoing Requests", history: "Mentoring history" };
  const tabIcons = { discover: Search, incoming: Inbox, active: Users, outgoing: Send, history: History };
  const clearFilters = () => { setSearch(""); setArea(""); setOpportunityPage(1); };
  const projectHref = (id: string) => { const href = `/academic-support/projects/${encodeURIComponent(id)}`; return embedded ? mentorWorkspaceDestination(href) : href; };
  const openProject = (id: string) => { if (lecturer) navigate(projectHref(id)); else setParams(current => { const next = new URLSearchParams(current); next.set("projectId", id); return next; }); };
  if (profile.isLoading) return <main className="mx-auto w-full max-w-5xl px-4 py-7"><p role="status">{t("Loading…")}</p></main>;
  if (profile.isError) return <main className="mx-auto w-full max-w-5xl space-y-3 px-4 py-7"><p role="alert">{t("Unable to load your profile.")}</p><Button variant="outline" onClick={() => void profile.refetch()}>{t("Try again")}</Button></main>;
  if (lecturer && projectId) return <Navigate to={projectHref(projectId)} replace />;
  return <Container className={`academic-support-page ${lecturer ? "lecturer-workspace" : ""} ${embedded ? "mentor-embedded-support" : ""}`} data-no-i18n>
    {lecturer && !embedded && <Button asChild variant="ghost" className="mb-3"><Link to="/mentor-workspace">{t("mentorWorkspace.backGlobal")}</Link></Button>}
    <header className="academic-support-heading"><div><h1>{t(embedded ? view === "discover" ? "mentorWorkspace.discovery" : "mentorWorkspace.invitations" : lecturer ? "Lecturer workspace" : "Academic Support")}</h1><p>{t(lecturer ? "Connect with student teams and guide their next research step." : "Mentoring provides project guidance. Formal review requires a separate artifact request.")}</p></div>{lecturer ? <a role="button" href="#mentoring-settings" className="lecturer-availability" data-enabled={pref.data?.acceptingMentorships === true} onClick={e => { e.preventDefault(); setSettingsOpen(true); }} onKeyDown={e => { if (e.key === " ") { e.preventDefault(); setSettingsOpen(true); } }}><span data-enabled={pref.data?.acceptingMentorships === true} aria-hidden="true" />{t(pref.isError ? "Availability unavailable" : pref.isLoading ? "Loading…" : pref.data?.acceptingMentorships ? "Accepting new teams" : "Not accepting new teams")}<Settings2 size={15} aria-hidden="true" /></a> : <Button type="button" size="sm" variant="outline" className="gap-1.5 shrink-0" onClick={() => setSettingsOpen(true)}><Settings2 size={15} aria-hidden="true" /><span>{t("Mentoring availability & notifications")}</span></Button>}</header>
    <div className="academic-support-layout">{tabs.length > 0 && <aside className="academic-support-sidebar"><nav className="academic-support-nav" aria-label={t("Mentoring workspace")}>
      {tabs.map(tab => {
        const Icon = tabIcons[tab];
        return (
          <button
            type="button"
            key={tab}
            aria-current={view === tab ? "page" : undefined}
            onMouseEnter={() => tab !== "discover" && prefetchSupportTab(tab)}
            onFocus={() => tab !== "discover" && prefetchSupportTab(tab)}
            onClick={() => changeView(tab)}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{t(tabLabels[tab])}</span>
            {(tab === "incoming" || tab === "active") && navCounts && (
              <span className="academic-nav-count">
                {tab === "incoming" ? navCounts.incoming : navCounts.active}
              </span>
            )}
            {tab === "outgoing" && navCounts && (navCounts.outgoingNeedsReply || navCounts.outgoing) ? (
              <span
                className={
                  navCounts.outgoingNeedsReply
                    ? "academic-nav-count !bg-primary !text-primary-foreground"
                    : "academic-nav-count"
                }
                title={
                  navCounts.outgoingNeedsReply
                    ? (language === "vi"
                        ? `${navCounts.outgoingNeedsReply} đề nghị có tin nhắn mới từ nhóm`
                        : `${navCounts.outgoingNeedsReply} proposal(s) with a new message from the team`)
                    : undefined
                }
              >
                {navCounts.outgoingNeedsReply || navCounts.outgoing}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav><div className="academic-support-links"><Link to="/reviews">{t("Academic Reviews")}<ArrowUpRight size={14} aria-hidden="true" /></Link><Link to="/projects">{t("Your projects")}<ArrowUpRight size={14} aria-hidden="true" /></Link></div></aside>}
      <div className="academic-support-content">
        {invitationProjectId && requestId && <section className="space-y-3 pb-2" aria-label={t("Research mentorship invitation")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">{t("Research mentorship invitation")}</h2>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                const next = new URLSearchParams(params);
                next.delete("invitationProjectId");
                next.delete("requestId");
                next.delete("invitationTab");
                setParams(next);
              }}
            >
              <X size={13} aria-hidden="true" />
              <span>{language === "vi" ? "Đóng" : "Dismiss"}</span>
            </Button>
          </div>
          {linkedInvitation.isLoading ? <Skeleton className="h-28 w-full rounded-xl" /> : linkedInvitation.isError ? <div role="alert" className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4"><p className="text-sm">{t(mentorshipError(linkedInvitation.error))}</p><Button variant="outline" size="sm" onClick={() => void linkedInvitation.refetch()}>{t("Try again")}</Button></div> : linkedInvitation.data && <MentorshipList items={[linkedInvitation.data]} onOpen={openProject} initialConversationRequestId={params.get("invitationTab") === "conversation" ? requestId : undefined} />}
        </section>}
        {view === "discover" ? <section className="space-y-4" aria-label={t("Find teams to mentor")}><div className="academic-section-heading flex flex-wrap items-start justify-between gap-3"><div><h2>{language === "vi" ? "Khám phá nhóm" : t("Find teams to mentor")}</h2><p>{language === "vi" ? "Các nhóm được ưu tiên hiển thị dựa trên lĩnh vực nghiên cứu, mối quan tâm và thông tin chuyên môn trong hồ sơ học thuật của bạn." : "Research teams are prioritized using the research fields, interests, and expertise in your Academic Profile."}</p></div>{embedded && lecturer && <Button asChild size="sm" variant="outline" className="gap-1.5"><Link to="/mentor-workspace?view=outgoing"><Send size={14} aria-hidden="true" /><span>{language === "vi" ? "Đề nghị đã gửi" : t(tabLabels.outgoing)}</span>{pendingOfferCount > 0 && <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/12 px-1.5 text-[11px] font-semibold tabular-nums text-primary">{pendingOfferCount}</span>}</Link></Button>}</div>
          {pref.data?.acceptingMentorships && !(pref.data.supportTypes?.length) ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/25 bg-primary/[0.04] px-3.5 py-2.5 text-xs">
              <p className="text-foreground/90">
                {language === "vi"
                  ? "Bổ sung phạm vi hướng dẫn để các nhóm nghiên cứu hiểu rõ những nội dung thầy/cô có thể hỗ trợ."
                  : "Add your preferred mentoring support scope so research teams clearly understand how you can guide them."}
              </p>
              <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => setSettingsOpen(true)}>
                {language === "vi" ? "Cập nhật phạm vi hướng dẫn" : "Update mentoring scope"}
              </Button>
            </div>
          ) : null}
          {pref.isLoading ? <p role="status">{t("Loading…")}</p> : pref.isError ? <div role="alert" className="space-y-2"><p>{t("Unable to load mentoring preferences.")}</p><Button variant="outline" onClick={() => void pref.refetch()}>{t("Try again")}</Button></div> : !pref.data?.acceptingMentorships ? <div className="space-y-3 rounded-xl border bg-muted/30 p-5"><p className="text-sm">{t(pref.data?.canEnable ? "Enable mentoring availability below to discover teams and receive invitations." : "Lecturer verification is required before accepting official mentorships.")}</p><Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setSettingsOpen(true)}><Settings2 size={14} aria-hidden="true" /><span>{t("Mentoring availability")}</span></Button></div> : <>
            <div className="mentor-search-controls"><div className="mentor-search-input"><Search size={18} aria-hidden="true" /><Input aria-label={t("Search mentor opportunities")} placeholder={t("Search by project or topic")} value={search} maxLength={160} onChange={e => { setSearch(e.target.value); setOpportunityPage(1); }} />{search && <Button size="icon" variant="ghost" aria-label={t("Clear search")} onClick={() => { setSearch(""); setOpportunityPage(1); }}><X size={16} aria-hidden="true" /></Button>}</div><Button variant="outline" aria-expanded={showArea} aria-controls="team-area-filter" onClick={() => setShowArea(value => !value)}><SlidersHorizontal size={16} aria-hidden="true" />{t("Research Area")}{area && <span className="mentor-filter-count">1</span>}</Button></div>
            <div id="team-area-filter" hidden={!showArea} className="team-area-filter"><label htmlFor="team-area-input">{t("Filter by research area")}</label><Input id="team-area-input" placeholder={t("For example: Artificial Intelligence")} value={area} maxLength={120} onChange={e => { setArea(e.target.value); setOpportunityPage(1); }} /></div>
            <div className="team-results-summary" role="status" aria-live="polite"><span>{opportunities.isFetching ? t("Finding teams…") : opportunities.isSuccess ? `${opportunities.data.meta.total} ${language === "vi" ? "nhóm đang tìm người hướng dẫn" : t("teams seeking guidance")}` : ""}</span>{(search || area) ? <Button variant="ghost" size="sm" onClick={clearFilters}><X size={14} aria-hidden="true" />{t("Clear filters")}</Button> : null}</div>
            {opportunities.isLoading && <div aria-label={t("Loading…")} className="space-y-3"><Skeleton className="h-48 w-full rounded-xl" /><Skeleton className="h-48 w-full rounded-xl" /></div>}{opportunities.isError && <div role="alert" className="academic-empty"><p>{t(mentorshipError(opportunities.error))}</p><Button variant="outline" size="sm" onClick={() => void opportunities.refetch()}>{t("Try again")}</Button></div>}
            {opportunities.isSuccess && !opportunities.isFetching && !opportunities.data.items.length && <div className="academic-empty"><Search size={24} aria-hidden="true" /><p>{t(q || deferredArea ? "No teams match these filters. Try another topic or clear the filters." : "No projects are seeking mentors right now.")}</p>{(search || area) && <Button variant="outline" size="sm" onClick={clearFilters}>{t("Clear filters")}</Button>}</div>}
            <div className="team-opportunities" aria-busy={opportunities.isFetching}>{!opportunities.isError && opportunities.data?.items.map(p => <Opportunity key={p.id} preview={p} alreadyOffered={pendingOfferProjectIds.has(p.id)} onViewDossier={() => setDossierProjectId(p.id)} onOffer={() => { if (p.hasProspectiveAccessPolicy) setProposalState({ project: p }); else setOfferProject(p); }} />)}</div><Pager meta={opportunities.data?.meta} onPage={setOpportunityPage} />
          </>}</section> : view === "history" ? <MentorshipHistorySection lecturer={lecturer} /> : <section className="space-y-4" aria-label={t(tabLabels[view])}><div className="academic-section-heading"><div>{lecturer && !embedded && view === "incoming" && <p className="mb-1 text-xs font-medium text-muted-foreground">Lecturer Dashboard / Supervision Requests</p>}<h2>{lecturer && view === "incoming" ? (language === "vi" ? "Yêu cầu hướng dẫn mới" : t("Incoming Requests")) : t(tabLabels[view])}</h2>
            {lecturer && <p>{t(view === "incoming" ? "Review the team's request before accepting a mentoring role." : view === "active" ? "Open a team to review its research and provide guidance." : view === "outgoing" ? "Follow the offers you have sent. Teams decide whether to accept." : "Review previous requests and completed mentorships.")}</p>}</div></div>
            {lecturer && view === "outgoing" && (
              <MyMentorshipApplications hideHeading hideWhenEmpty={Boolean(mine.data?.requests.length || mine.isLoading)} />
            )}
            {mine.isLoading ? (
              <div role="status" aria-label={t("Loading…")} className="space-y-3">
                <Skeleton className="h-32 w-full rounded-xl" />
                <Skeleton className="h-32 w-full rounded-xl" />
              </div>
            ) : mine.isError ? <div role="alert" className="space-y-2"><p>{t("Unable to load mentorship requests.")}</p><Button variant="outline" size="sm" onClick={() => void mine.refetch()}>{t("Try again")}</Button></div> : <>
              {mine.data && !mine.data.requests.length && !mine.data.relationships.length && !(lecturer && view === "outgoing") ? (
                <div className="academic-empty-card">
                  <span className="academic-empty-icon" aria-hidden="true">
                    <Inbox size={22} />
                  </span>
                  <h3 className="text-sm font-semibold text-foreground">
                    {view === "incoming"
                      ? (language === "vi" ? "Chưa có lời mời hướng dẫn mới" : "No incoming mentorship invitations")
                      : t(tabLabels[view])}
                  </h3>
                  <p className="max-w-md text-xs leading-5 text-muted-foreground">
                    {t(view === "incoming" ? "No incoming mentorship invitations. Teams can invite you from your profile when you are accepting new teams." : view === "outgoing" ? "No outgoing mentorship requests yet." : "No active mentorships yet. Accepted invitations and offers will appear here.")}
                  </p>
                  {lecturer && view === "incoming" ? (
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      {embedded ? (
                        <Button asChild size="sm" className="gap-1.5">
                          <Link to="/mentor-workspace?view=discover">
                            <span>{t("mentorWorkspace.discovery")}</span>
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <MentoringItems items={listedItems} onOpen={openProject} directHistory={false} />
              <Pager meta={mine.data && (mine.data.requestMeta.totalPages >= mine.data.relationshipMeta.totalPages ? mine.data.requestMeta : mine.data.relationshipMeta)} onPage={setPage} /></>}
          </section>}
        {!lecturer && <ProjectMentorFinder onSelect={id => setParams(id ? { projectId: id } : {})} selected={projectId ?? ""} />}
        {projectId && <MentorProjectPanel key={projectId} projectId={projectId} />}
      </div></div>

    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent id="mentoring-settings" className="sm:max-w-lg" data-no-i18n>
        <DialogHeader>
          <DialogTitle>{t("Mentoring availability & notifications")}</DialogTitle>
          <DialogDescription>
            {language === "vi"
              ? "Quản lý trạng thái tiếp nhận nhóm nghiên cứu mới và thông báo email cho các lời mời hướng dẫn."
              : "Manage whether research teams can invite you and configure email notifications for invitations."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-1">
          {lecturer && profile.data && pref.data && !pref.data.canEnable ? (
            <PositionVerificationPanel
              profile={profile.data}
              editable
              onEditPosition={() => {
                setSettingsOpen(false);
                navigate("/profile?edit=affiliation");
              }}
            />
          ) : null}
          <MentoringPreferencesPanel lecturer={lecturer} plain />
        </div>
      </DialogContent>
    </Dialog>

    {offerProject && <MentorshipApplicationDialog project={offerProject} onClose={() => setOfferProject(undefined)} />}
    {dossierProjectId && (
      <ResearchTeamDossierSheet
        projectId={dossierProjectId}
        mode="lecturer"
        onClose={() => setDossierProjectId(undefined)}
        onPropose={dossier => {
          const matched = opportunities.data?.items.find(item => item.id === dossier.projectId) ?? {
            id: dossier.projectId,
            title: dossier.overview.title,
            summary: dossier.overview.summary,
            stage: dossier.overview.stage,
            discovery: dossier.discovery,
            researchAreas: dossier.overview.researchAreas,
            expertise: dossier.needs.expertise,
            mentoringNeeds: dossier.needs.mentoringNeeds,
            availableRoles: dossier.needs.availableRoles,
            hasProspectiveAccessPolicy: Boolean(dossier.collaborationTerms.prospectiveAccess),
          };
          setDossierProjectId(undefined);
          setProposalState({ project: matched, dossier });
        }}
        onOpenExistingRequest={(pid, rid) => {
          setDossierProjectId(undefined);
          setExistingRequestViewer({ projectId: pid, requestId: rid });
        }}
      />
    )}
    {proposalState && (
      <LecturerProposalDialog
        project={proposalState.project}
        initialDossier={proposalState.dossier}
        onClose={() => setProposalState(undefined)}
        onOpenDossier={() => {
          const pid = proposalState.project.id;
          setProposalState(undefined);
          setDossierProjectId(pid);
        }}
        onFallbackLegacyInterest={() => {
          const p = proposalState.project;
          setProposalState(undefined);
          setOfferProject(p);
        }}
      />
    )}
    {existingRequestViewer && (
      <MentorshipInvitationViewer
        projectId={existingRequestViewer.projectId}
        requestId={existingRequestViewer.requestId}
        onClose={() => setExistingRequestViewer(undefined)}
      />
    )}
  </Container>;
}
function ProjectMentorFinder({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const { t } = useI18n(), userId = useAuthStore(s => s.user?.id);
  const projects = useQuery({ queryKey: ["projects", userId, "mentorship-finder"], queryFn: projectsApi.list });
  return <section className="space-y-2 border-t pt-5"><h2 className="text-base font-semibold">{t("Find Mentors")}</h2><label className="block text-sm text-muted-foreground" htmlFor="mentorship-project">{t("Choose a project to find or suggest mentors.")}</label><select id="mentorship-project" className="h-10 w-full rounded-md border bg-background px-3 text-sm sm:max-w-md" value={selected} onChange={async e => { const id = e.target.value; if (await canLeaveWorkspace()) onSelect(id); }}><option value="">{t("Choose a project")}</option>{projects.data?.filter(p => !["ARCHIVED", "COMPLETED"].includes(p.status)).map(p => <option key={p._id} value={p._id}>{p.title}</option>)}</select>{projects.isError && <p role="alert" className="text-sm">{t("Unable to load project. Please try again.")}</p>}</section>;
}
type ComposerMentor = MentorshipPerson & Partial<Pick<AvailableMentor, "expertiseAreas" | "researchInterests" | "matchedTerms" | "sameInstitution" | "acceptingMentorships">>;
export function ConsentComposer(props: { project: MentorPreview; mentor?: ComposerMentor; suggestion?: boolean; onClose: () => void; planned?: { candidate: MentorPlanCandidate; version: number }; application?: { id: string; version: number } }) {
  if (props.suggestion && props.mentor) {
    return <SuggestMentorDialog project={props.project} mentor={props.mentor} onClose={props.onClose} />;
  }
  if (props.mentor) return <SupervisorInvitationForm project={props.project} mentor={props.mentor} planned={props.planned} application={props.application} onClose={props.onClose} />;
  return <ConsentComposerInner {...props} />;
}
function ConsentComposerInner({ project, mentor, suggestion = false, onClose, planned, application }: { project: MentorPreview; mentor?: ComposerMentor; suggestion?: boolean; onClose: () => void; planned?: { candidate: MentorPlanCandidate; version: number }; application?: { id: string; version: number } }) {
  const { t } = useI18n(), refresh = useSupportRefresh(), cache = useQueryClient(), [key, setKey] = useState(() => crypto.randomUUID());
  const userId = useAuthStore(s => s.user?.id);
  const invitation = Boolean(mentor && !suggestion), direction = mentor ? "PROJECT_TO_LECTURER" : "LECTURER_TO_PROJECT";
  const positions = useQuery({ queryKey: ["academic-support", userId, "composer-positions", project.id], queryFn: () => academicSupportApi.list(project.id), enabled: invitation });
  const allowedRoles: MentorRole[] = invitation && (positions.data?.capacity?.remaining ?? Math.max(0, 2 - (positions.data?.counts.active ?? 0))) <= 0 ? [] : ["UNASSIGNED"];
  const content = useInvitationContent(project.id, direction, !suggestion, allowedRoles, mentor?._id);
  const [editingBrief, setEditingBrief] = useState(false), [closing, setClosing] = useState(false);
  const [step, setStep] = useState<"compose" | "preview">("compose");
  const [confirmedConsent, setConfirmedConsent] = useState(false);
  const [abstractDraft, setAbstractDraft] = useState<string | null>(null);
  const [savingAbstract, setSavingAbstract] = useState(false);
  const [dossierState, setDossierState] = useState<DossierDraftState>(() => createInitialDossierState());
  const seededSettings = useRef(false);
  const [accessPolicy] = useState(defaultMentorPolicy);
  const settings = useQuery({ queryKey: ["academic-support", userId, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), enabled: invitation });
  useEffect(() => {
    if (!settings.data || seededSettings.current) return;
    seededSettings.current = true;
    const defaults = settings.data.dossierDefaults;
    setDossierState(prev => ({
      ...prev,
      keywordsText: prev.keywordsText || defaults?.keywords.join(", ") || "",
      proposedNote: prev.proposedNote || settings.data?.mentoringNeeds || "",
    }));
  }, [settings.data]);
  const effectiveSummary = (abstractDraft !== null ? abstractDraft : settings.data?.summary ?? "").trim();
  const summaryEdited = Boolean(invitation && settings.data && abstractDraft !== null && abstractDraft.trim() !== settings.data.summary.trim());
  useUnsavedWorkspace(invitation && summaryEdited);
  const dossierInput = useMemo(() => toInvitationDossierInput(dossierState), [dossierState]);
  const abstractTooShort = invitation && (effectiveSummary.length < 30 || effectiveSummary.split(/\s+/).filter(Boolean).length < 5);
  const persistAbstractIfEdited = async () => {
    if (!invitation || !summaryEdited || !settings.data) return settings.data?.previewToken;
    const saved = await academicSupportApi.saveSettings(project.id, {
      discovery: settings.data.discovery,
      summary: effectiveSummary,
      expertise: settings.data.expertise,
      researchAreas: settings.data.researchAreas,
      mentoringNeeds: settings.data.mentoringNeeds,
      expectedVersion: settings.data.version,
    });
    cache.setQueryData(["academic-support", userId, "discovery-settings", project.id], saved);
    setAbstractDraft(null);
    return saved.previewToken;
  };
  const dossierPreview = useQuery({
    queryKey: ["academic-support", userId, "dossier-preview", project.id, mentor?._id, content.mentorRole, content.message, accessPolicy, dossierInput, settings.data?.previewToken],
    queryFn: () => academicSupportApi.previewDossier(project.id, { mentorUserId: mentor!._id, message: content.message, mentorRole: content.mentorRole, access: accessPolicy, dossier: dossierInput }),
    enabled: Boolean(invitation && step === "preview" && mentor && !editingBrief && !savingAbstract),
    staleTime: 0,
  });
  const sendLock = useRef(false);
  const send = useMutation({
    mutationFn: async () => {
      if (useAuthStore.getState().user?.id !== userId) throw new Error("Your account changed. Reopen the invitation before continuing.");
      if (!suggestion) await content.persist();
      const latestToken = await persistAbstractIfEdited();
      if (useAuthStore.getState().user?.id !== userId) throw new Error("Your account changed. Reopen the invitation before continuing.");
      const payload = { ...(application ? { applicationId: application.id, expectedApplicationVersion: application.version } : {}), ...(planned ? { candidateId: planned.candidate.id, expectedPlanVersion: planned.version } : {}), mentorRole: content.mentorRole, attachmentIds: content.attachments.map(a => a.id), ...(invitation ? { access: accessPolicy, dossier: dossierInput, ...(latestToken ? { expectedPreviewToken: latestToken } : {}) } : {}) };
      return mentor ? suggestion ? academicSupportApi.suggest(project.id, mentor._id, content.message) : academicSupportApi.request(project.id, mentor._id, content.message, key, payload) : academicSupportApi.offer(project.id, content.message, key, payload);
    }, onSuccess: () => { if (useAuthStore.getState().user?.id !== userId) return; toast.success(t(!mentor ? "Mentorship offer sent. Track the team's response in Sent mentorship offers." : suggestion ? "Mentor suggestion sent to the project owner." : "Invitation sent. Track the response in Invitations & mentors.")); refresh(); onClose(); }, onError: refresh
  });
  const submit = () => { if (sendLock.current) return; sendLock.current = true; void send.mutateAsync().catch(() => { }).finally(() => { sendLock.current = false; }); };
  const close = async () => {
    if (send.isPending || savingAbstract || closing || content.uploading || !await canLeaveWorkspace()) return;
    setClosing(true);
    try { await content.persist(); onClose(); } catch { setClosing(false); /* Keep unsaved input visible for recovery. */ }
  };
  const change = (value: Parameters<typeof content.change>[0]) => { if (send.isError) { setKey(crypto.randomUUID()); send.reset(); } setConfirmedConsent(false); content.change(value); };
  const updateDossier = (updater: (prev: DossierDraftState) => DossierDraftState) => { if (send.isError) { setKey(crypto.randomUUID()); send.reset(); } setConfirmedConsent(false); setDossierState(updater); };
  const openPreview = async () => {
    if (summaryEdited && !abstractTooShort) {
      setSavingAbstract(true);
      try { await persistAbstractIfEdited(); }
      catch { setSavingAbstract(false); return; }
      setSavingAbstract(false);
    }
    setStep("preview");
  };
  const roleBlocked = !suggestion && !allowedRoles.length && (!invitation || positions.isSuccess);
  const canSendInvitation = !send.isPending && !savingAbstract && !closing && !content.uploading && content.ready && Boolean(content.message.trim() || (!suggestion && content.attachments.length)) && (suggestion || allowedRoles.includes(content.mentorRole)) && (!invitation || (confirmedConsent && !abstractTooShort && !settings.isFetching && !settings.isError && !positions.isLoading && !positions.isError && !editingBrief && !dossierPreview.isError));
  const sharedPreviewModel = settings.data ? { ...settings.data, summary: abstractDraft !== null ? abstractDraft : settings.data.summary } : { ...project, summary: "" };
  const mentorFields = [...(mentor?.expertiseAreas ?? []), ...(mentor?.researchInterests ?? [])].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 3);
  const sharedField = settings.data?.researchField || settings.data?.researchAreas?.[0] || project.researchField || project.researchAreas?.[0];
  const sharedKeywordsText = dossierState.keywordsText || settings.data?.dossierDefaults?.keywords.slice(0, 3).join(", ") || project.expertise?.slice(0, 3).join(", ");
  const sharedGoalText = dossierState.approvedObjective.trim() || settings.data?.mentoringNeeds?.trim();
  const privacyNoticeBox = (
    <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <ShieldCheck size={17} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="space-y-1 text-xs leading-5">
          <p className="font-semibold text-foreground">Quyền riêng tư</p>
          <p className="text-muted-foreground">
            Chỉ chia sẻ Proposal Preview. Giảng viên chưa được xem thư viện tài liệu, dữ liệu nhóm hoặc bản thảo riêng tư cho đến khi chấp nhận và được cấp quyền.
          </p>
        </div>
      </div>
      <label className="flex items-start gap-2.5 rounded-lg border bg-background p-2.5 text-xs leading-5 cursor-pointer">
        <input type="checkbox" aria-label="Xác nhận chia sẻ hồ sơ mời hướng dẫn" className="mt-0.5" checked={confirmedConsent} disabled={send.isPending || savingAbstract || closing} onChange={e => setConfirmedConsent(e.target.checked)} />
        <span>Tôi xác nhận thông tin đề tài, hồ sơ học thuật và tệp đính kèm được chọn tại đây có thể được chia sẻ với giảng viên này.</span>
      </label>
    </div>
  );
  return <Dialog open onOpenChange={open => { if (!open) void close(); }}><DialogContent className="mentor-invitation-dialog max-h-[88dvh] overflow-y-auto sm:max-w-3xl" data-no-i18n><DialogHeader className="pr-6 text-left">
    <DialogTitle className="break-words leading-snug">{invitation ? "Gửi yêu cầu hướng dẫn" : `${t(suggestion ? "Suggest Mentor" : "Offer Mentorship")}${mentor ? ` · ${mentor.fullName}` : ""}`}</DialogTitle>
    <DialogDescription>{t(suggestion ? "Only the project owner can send the official invitation." : "Both parties must agree before mentor access is granted. Your draft is saved privately for reuse.")}</DialogDescription></DialogHeader>
    {invitation && (
      <nav aria-label="Các bước gửi yêu cầu hướng dẫn" className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-1 text-xs">
        <button
          type="button"
          disabled={editingBrief || send.isPending || savingAbstract}
          onClick={() => setStep("compose")}
          aria-current={step === "compose" ? "step" : undefined}
          className={step === "compose" ? "rounded-md bg-background px-3 py-1.5 font-semibold text-foreground shadow-sm" : "rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"}
        >
          1. Soạn yêu cầu hướng dẫn
        </button>
        <button
          type="button"
          disabled={editingBrief || send.isPending || savingAbstract}
          onClick={() => void openPreview()}
          aria-current={step === "preview" ? "step" : undefined}
          className={step === "preview" ? "rounded-md bg-background px-3 py-1.5 font-semibold text-foreground shadow-sm" : "rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"}
        >
          2. Xem trước hồ sơ
        </button>
      </nav>
    )}
    {mentor && (!invitation || step === "compose") && (
      <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5">
        <div className="flex items-start gap-3">
          <div className="mentor-composer-recipient-avatar shrink-0" aria-hidden="true">
            <AvatarImage src={mentor.avatarUrl} fallback={getUserInitials(mentor.fullName)} />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            {invitation && <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5"><GraduationCap size={14} aria-hidden="true" /><span>Giảng viên đã chọn</span></p>}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-sm text-foreground">{mentor.fullName}</span>
              {Boolean(/\bdemo\b/i.test(mentor.fullName ?? "")) && <Badge variant="outline">{t("supervisor.demo")}</Badge>}
              {Boolean(mentor.verifiedLecturer && !mentor.fullName?.includes("Demo")) && (
                <BadgeCheck size={16} className="text-blue-600 dark:text-blue-400 shrink-0" aria-label={t("Verified Lecturer")} />
              )}
              {invitation && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Sẵn sàng nhận hướng dẫn</span>}
            </div>
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {[mentor.positionTitle, mentor.institutionName, mentorFields.join(", ")].filter(Boolean).join(" · ") || t("Academic Mentor")}
            </p>
          </div>
        </div>
      </div>
    )}
    {roleBlocked && <p role="status" className="text-sm leading-6 text-muted-foreground">{t("No mentoring position is available. Review current mentors and pending invitations before sending another request.")}</p>}
    {invitation && step === "compose" && (settings.isLoading ? <Skeleton className="h-24 w-full" /> : settings.isError ? <div role="alert" className="space-y-2 text-sm"><p>{t("Could not load the invitation preview.")}</p><Button size="sm" variant="outline" onClick={() => void settings.refetch()}>{t("Try again")}</Button></div> : editingBrief ? <MentorDiscoverySettings projectId={project.id} startEditing onDone={() => setEditingBrief(false)} /> : <>
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">Đề tài được chia sẻ</p>
        <div className="rounded-xl border border-border/80 bg-background p-3.5 space-y-2">
          <div>
            <p className="text-sm font-semibold text-foreground">{project.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {[sharedField, sharedKeywordsText, sharedGoalText].filter(Boolean).join(" · ") || "Thông tin từ dự án nghiên cứu"}
            </p>
          </div>
          <details open className="rounded-lg border bg-muted/20 p-3">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">{t("Project information shared with the lecturer")} · {project.title}</summary>
            <div className="mt-2.5 space-y-2.5">
              <MentorPreviewContent preview={sharedPreviewModel} />
              {settings.data?.invitationSender && <MentorInvitationSender sender={settings.data.invitationSender} />}
              <Button size="sm" type="button" variant="outline" disabled={send.isPending || closing} onClick={() => setEditingBrief(true)}>{t("Edit project information")}</Button>
              <MentorInvitationAccessNotice />
            </div>
          </details>
        </div>
      </div>

      <label className="block space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-foreground">Research Abstract</span>
          {summaryEdited && <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Chưa lưu tóm tắt chia sẻ</span>}
        </div>
        <textarea
          aria-label="Research Abstract"
          className="min-h-24 w-full rounded-xl border bg-background p-3 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={abstractDraft !== null ? abstractDraft : (settings.data?.summary ?? "")}
          maxLength={2000}
          disabled={send.isPending || savingAbstract || closing}
          placeholder="Tóm tắt vấn đề, mục tiêu, phương pháp dự kiến..."
          onChange={e => { setAbstractDraft(e.target.value); if (send.isError) { setKey(crypto.randomUUID()); send.reset(); } }}
        />
        <p className="text-xs leading-5 text-muted-foreground">
          {abstractTooShort
            ? "Bổ sung tóm tắt nghiên cứu được phép chia sẻ, ít nhất 30 ký tự và 5 từ, để giảng viên hiểu đề tài trước khi quyết định."
            : "Bạn có thể soạn hoặc rà soát lại tóm tắt từ mô tả đề tài, và phải tự xác nhận nội dung trước khi gửi."}
        </p>
      </label>

      <div className="space-y-2 text-sm">
        <p className="font-medium text-foreground">Loại hỗ trợ mong muốn</p>
        <SupportAreasChecklist
          selected={dossierState.supportAreas}
          disabled={send.isPending || closing}
          onToggle={area => updateDossier(prev => ({
            ...prev,
            supportAreas: prev.supportAreas.includes(area)
              ? prev.supportAreas.filter(x => x !== area)
              : [...prev.supportAreas, area],
          }))}
        />
      </div>

      {!content.ready ? <Skeleton className="h-28 w-full" /> : (
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-foreground">Lời nhắn tới giảng viên *</span>
          <textarea
            aria-label={t("Message")}
            className="min-h-24 w-full rounded-xl border bg-background p-3 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={content.message}
            disabled={send.isPending || closing}
            maxLength={1000}
            onChange={e => change({ message: e.target.value })}
            placeholder="Giới thiệu ngắn gọn nhóm và lý do mong muốn được thầy/cô hướng dẫn..."
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <button type="button" className="underline underline-offset-2 hover:text-foreground" disabled={!content.ready || send.isPending || content.uploading} onClick={async () => { if (await canLeaveWorkspace()) await content.reload(); }}>
              Dùng lại lời nhắn và tệp của bản nháp đã lưu
            </button>
            <span>{content.message.length}/1000</span>
          </div>
        </label>
      )}

      <details className="rounded-xl border border-border/80 bg-muted/15 p-3.5">
        <summary className="cursor-pointer text-xs font-semibold text-foreground">
          Tùy chọn nâng cao: Mục tiêu nghiên cứu, hồ sơ nhóm, quyền sau khi chấp nhận & tệp đính kèm
        </summary>
        <div className="mt-3 space-y-4">
          <InvitationDossierForm state={dossierState} onChange={updateDossier} settings={settings.data} disabled={send.isPending || closing} onEditProjectBrief={() => setEditingBrief(true)} hideSupportAreas />
          <div className="rounded-lg border bg-background p-3.5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vai trò, quyền và nội dung chia sẻ sau khi chấp nhận</p>
            <MentorAssignmentNotice policy={accessPolicy} />
          </div>
          <div className="space-y-2">
            <InvitationAttachments attachments={content.attachments} onRemove={send.isPending || closing || content.uploading ? undefined : id => change({ attachments: content.attachments.filter(a => a.id !== id) })} />
            <InvitationUpload disabled={!content.ready || send.isPending || closing || content.attachments.length >= 5} uploading={content.uploading} onUpload={files => { if (send.isError) { setKey(crypto.randomUUID()); send.reset(); } void content.upload(files); }} />
            <p className="text-xs leading-5 text-muted-foreground">{t("Only files you attach here are shared with this invitation. Your project library stays private.")}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p role="status" className="text-xs text-muted-foreground">{t(content.status === "saving" ? "Saving invitation draft…" : content.status === "saved" && !content.dirty ? "Draft saved privately · reusable for another mentor" : "Unsaved invitation changes")}</p>
            <Button type="button" size="sm" variant="ghost" disabled={!content.ready || send.isPending || closing || content.uploading || content.status === "saving"} onClick={() => void content.persist().catch(() => { })}>{t("Save for reuse")}</Button>
          </div>
        </div>
      </details>

      {privacyNoticeBox}
    </>)}
    {invitation && step === "preview" && <div className="space-y-4">
      <div className="rounded-md border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">
        Đây là bản xem trước chính xác của <strong>Hồ sơ mời hướng dẫn nghiên cứu</strong> mà Thầy/Cô sẽ nhận được sau khi hệ thống lọc các trường riêng tư.
      </div>
      {dossierPreview.isLoading ? <Skeleton className="h-64 w-full" /> : dossierPreview.isError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>{mentorshipError(dossierPreview.error)}</p><Button type="button" size="sm" variant="outline" onClick={() => void dossierPreview.refetch()}>{t("Try again")}</Button></div> : (
        <InvitationDossierView
          dossier={dossierPreview.data}
          legacyProject={sharedPreviewModel}
          legacySender={settings.data?.invitationSender}
          legacyMessage={content.message}
          attachments={content.attachments}
        />
      )}
      {abstractTooShort && <p role="alert" className="text-sm text-destructive">Cần hoàn thiện tóm tắt đề tài (tối thiểu 30 ký tự và 5 từ) trước khi gửi.</p>}
      {!content.message.trim() && !content.attachments.length && <p role="alert" className="text-sm text-destructive">Vui lòng nhập lời nhắn gửi giảng viên hoặc đính kèm tệp giới thiệu.</p>}
      {privacyNoticeBox}
    </div>}
    {!invitation && <>
      {!content.ready && !suggestion ? <Skeleton className="h-28 w-full" /> : <label className="space-y-2 text-sm"><span className="font-medium">{t("Message")}{suggestion ? " *" : ""}</span><textarea aria-label={t("Message")} autoFocus={!invitation} className="min-h-32 w-full rounded-md border bg-background p-3 text-sm leading-6" value={content.message} disabled={send.isPending || closing} maxLength={1000} onChange={e => change({ message: e.target.value })} placeholder={t("Explain the guidance you are seeking or offering.")} /><span className="block text-right text-xs text-muted-foreground">{content.message.length}/1000</span></label>}
      {!suggestion && <>
        <InvitationAttachments attachments={content.attachments} onRemove={send.isPending || closing || content.uploading ? undefined : id => change({ attachments: content.attachments.filter(a => a.id !== id) })} />
        <InvitationUpload disabled={!content.ready || send.isPending || closing || content.attachments.length >= 5} uploading={content.uploading} onUpload={files => { if (send.isError) { setKey(crypto.randomUUID()); send.reset(); } void content.upload(files); }} />
        <p className="text-xs leading-5 text-muted-foreground">{t("Only files you attach here are shared with this invitation. Your project library stays private.")}</p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p role="status" className="text-xs text-muted-foreground">{t(content.status === "saving" ? "Saving invitation draft…" : content.status === "saved" && !content.dirty ? "Draft saved privately · reusable for another mentor" : "Unsaved invitation changes")}</p><Button type="button" size="sm" variant="ghost" disabled={!content.ready || send.isPending || closing || content.uploading || content.status === "saving"} onClick={() => void content.persist().catch(() => { })}>{t("Save for reuse")}</Button></div>
      </>}
    </>}
    {(content.error || send.error || positions.isError) && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{t(content.error || mentorshipError(send.error ?? positions.error))}</p>{content.canReload && <Button type="button" size="sm" variant="outline" disabled={content.status === "saving" || content.uploading || send.isPending || closing} onClick={() => void content.reload()}>{t("Reload saved draft")}</Button>}</div>}
    <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
      <div className="flex gap-2">
        <Button variant="ghost" disabled={send.isPending || savingAbstract || closing || content.uploading} onClick={() => void close()}>{t("Cancel")}</Button>
        {invitation && step === "preview" && <Button type="button" variant="outline" disabled={send.isPending || savingAbstract || closing || editingBrief} onClick={() => setStep("compose")}>Quay lại chỉnh sửa</Button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {invitation && step === "compose" && !roleBlocked && (
          <Button type="button" variant="outline" disabled={editingBrief || send.isPending || savingAbstract} onClick={() => void openPreview()}>
            Xem trước hồ sơ
          </Button>
        )}
        <Button disabled={!canSendInvitation} onClick={submit}>{t(send.isPending || savingAbstract ? "Sending…" : suggestion ? "Send suggestion" : mentor ? "Send Invitation" : "Send offer")}</Button>
      </div>
    </div>
  </DialogContent></Dialog>;
}
export function Opportunity({ preview, alreadyOffered = false, onViewDossier, onOffer }: { preview: MentorPreview; alreadyOffered?: boolean; onViewDossier: () => void; onOffer: () => void }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  return (
    <article className="team-opportunity">
      <MentorDiscoveryProfile profile={preview} compact />
      {Boolean(preview.relatedTopics?.length) && <p className="pb-3 text-xs text-muted-foreground">
        {isVi ? "Chủ đề trùng với hồ sơ của bạn" : "Topics matching your profile"} · {preview.relatedTopics?.join(" · ")}
      </p>}

      <div className="team-opportunity-actions">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={onViewDossier}>
            <FileText size={14} aria-hidden="true" />
            <span>{isVi ? "Xem hồ sơ nhóm và thành viên" : "View team and member profiles"}</span>
          </Button>
          {alreadyOffered ? (
            <Button size="sm" variant="secondary" disabled className="gap-1.5">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{t("Offer already sent")}</span>
            </Button>
          ) : (
            <Button size="sm" onClick={onOffer}>
              {preview.hasProspectiveAccessPolicy ? (isVi ? "Đề nghị hướng dẫn" : "Offer Mentorship") : t("Offer to support team")}
              <ArrowUpRight size={15} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
export function MentorshipList({
  items,
  onOpen,
  onOpenAccess,
  onManageAccess,
  showEmpty = true,
  currentProjectId,
  variant,
  initialConversationRequestId,
}: {
  items: MentorshipItem[];
  onOpen?: (id: string) => void;
  onOpenAccess?: () => void;
  onManageAccess?: (mentorUserId: string) => void;
  showEmpty?: boolean;
  currentProjectId?: string;
  variant?: "active" | "pending" | "history";
  initialConversationRequestId?: string;
}) {
  const { t, language } = useI18n(), refresh = useSupportRefresh();
  const isVi = language === "vi";
  const userId = useAuthStore(s => s.user?.id);
  const [action, setAction] = useState<{ item: MentorshipItem; kind: "accept" | "decline" | "cancel" | "end" | "request-info"; open: boolean }>(), [note, setNote] = useState(""), [preview, setPreviewState] = useState<MentorshipItem>();
  const [previewTab, setPreviewTab] = useState<"overview" | "conversation">("overview");
  const setPreview = (item?: MentorshipItem) => { setPreviewTab("overview"); setPreviewState(item); };
  const openConversation = (item: import("@trend/shared-types").MentorshipRequest) => { setPreviewTab("conversation"); setPreviewState(item); };
  const openedDeepLink = useRef<string>();
  useEffect(() => {
    const binding = `${userId}:${initialConversationRequestId}`;
    const item = initialConversationRequestId ? items.find(candidate => candidate.kind === "REQUEST" && candidate.id === initialConversationRequestId) : undefined;
    if (item?.kind === "REQUEST" && mentorshipViewer(item, userId) !== "TEAM" && openedDeepLink.current !== binding) { openedDeepLink.current = binding; openConversation(item); }
  }, [initialConversationRequestId, items, userId]);
  const [withdrawItem, setWithdrawItem] = useState<import("@trend/shared-types").MentorshipRequest | null>(null);
  const responseLock = useRef(false);

  const acceptRequest = action?.kind === "accept" && action.item.kind === "REQUEST" ? action.item : undefined;
  const endRelationship = action?.kind === "end" && action.item.kind === "RELATIONSHIP" ? action.item : undefined;
  const details = useQuery({
    queryKey: ["academic-support", userId, "invitation-detail", acceptRequest?.projectId, acceptRequest?.id],
    queryFn: () => academicSupportApi.requestDetail(acceptRequest!.projectId, acceptRequest!.id), enabled: Boolean(action?.open && acceptRequest), retry: false, staleTime: 0, refetchOnWindowFocus: false
  });
  const endImpact = useQuery({
    queryKey: ["project", endRelationship?.projectId, "mentorship-impact", endRelationship?.id],
    queryFn: () => projectsApi.mentorshipEndImpact(endRelationship!.projectId, endRelationship!.id),
    enabled: Boolean(action?.open && endRelationship && typeof projectsApi.mentorshipEndImpact === "function"),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const reviewedItem = acceptRequest && details.data ? details.data : action?.item;
  const canConfirm = Boolean(
    action?.open
    && (action.kind !== "request-info" || note.trim().length >= 5)
    && (!acceptRequest || (details.isSuccess && !details.isFetching && details.data.actions.accept)),
  );
  const briefChanged = Boolean(acceptRequest && details.data && (details.data.previewToken !== acceptRequest.previewToken || details.data.accessPolicy?.version !== acceptRequest.accessPolicy?.version));
  const closeAction = () => setAction(current => current && { ...current, open: false });

  const response = useMutation({
    mutationFn: async (submission: { item: MentorshipItem; kind: "accept" | "decline" | "cancel" | "end" | "request-info"; note: string }) => {
      if (useAuthStore.getState().user?.id !== userId) throw new Error("Your account changed. Reopen the invitation before continuing.");
      if (submission.kind === "request-info") return academicSupportApi.requestInfo(submission.item, submission.note);
      return academicSupportApi.respond(submission.item, submission.kind, submission.note);
    }, onSuccess: (_result, submission) => {
      if (useAuthStore.getState().user?.id !== userId) return;
      if (submission.kind === "accept") toast.success(t("supervisor.accepted"));
      else if (submission.kind === "request-info") toast.success(isVi ? "Đã gửi yêu cầu bổ sung thông tin tới nhóm nghiên cứu." : "Clarification request sent to the research team.");
      closeAction(); setNote(""); refresh();
    }, onError: refresh
  });
  const confirm = () => {
    if (responseLock.current || !canConfirm || !action || !reviewedItem) return; responseLock.current = true;
    void response.mutateAsync({ item: reviewedItem, kind: action.kind, note }).catch(() => { }).finally(() => { responseLock.current = false; });
  };
  function choose(item: MentorshipItem, kind: "accept" | "decline" | "cancel" | "end" | "request-info") { response.reset(); setNote(""); setAction({ item, kind, open: true }); }
  const listContainerClass = currentProjectId
    ? variant === "history"
      ? "mentorship-list divide-y divide-border/70"
      : "mentorship-list space-y-2.5"
    : "mentorship-list space-y-3";
  return <>{showEmpty && !items.length && <p className="text-sm text-muted-foreground">{t("No mentorship requests or active mentors.")}</p>}{Boolean(items.length) && <ul className={listContainerClass} data-no-i18n>{items.map(item => {
    if (currentProjectId) {
      const tone = mentorshipStatusTone(item);
      const statusLabel = projectMentorshipStatusLabel(item, language, t);
      const metaLine = [item.mentorUser.positionTitle, item.mentorUser.institutionName].filter(Boolean).join(" · ");
      const dateLocale = isVi ? "vi-VN" : "en-US";
      const dateStr = new Date(item.kind === "RELATIONSHIP" ? item.startedAt : item.createdAt).toLocaleDateString(dateLocale);
      const endedStr = item.kind === "RELATIONSHIP" && item.endedAt ? new Date(item.endedAt).toLocaleDateString(dateLocale) : undefined;
      const roleLabelText = t(mentorRoleLabelKeys[item.mentorRole ?? "UNASSIGNED"]);
      const isIncomingProposal = item.kind === "REQUEST" && item.direction === "LECTURER_TO_PROJECT";
      const directionTag = item.kind === "REQUEST"
        ? (isIncomingProposal ? (isVi ? "Đề nghị đến" : "Incoming proposal") : (isVi ? "Lời mời đã gửi" : "Sent invitation"))
        : (isVi ? "Quan hệ hướng dẫn" : "Mentoring relationship");

      if (variant === "history") {
        const secondaryReason = item.kind === "RELATIONSHIP"
          ? item.endReason
          : item.closeReason === "MENTOR_POSITION_FILLED"
            ? t("The mentor position has been filled.")
            : item.responseNote;
        return (
          <li key={`${item.kind}-${item.id}`} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="break-words text-[13.5px] font-semibold text-foreground">{item.mentorUser.fullName}</p>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{directionTag}</span>
                {item.kind === "RELATIONSHIP" && (
                  <span className="text-[11.5px] text-muted-foreground">
                    {roleLabelText} · {isVi ? `Từ ${dateStr}` : `From ${dateStr}`}{endedStr ? (isVi ? ` đến ${endedStr}` : ` to ${endedStr}`) : ""}
                  </span>
                )}
                {item.kind === "REQUEST" && (
                  <span className="text-[11.5px] text-muted-foreground">{t("supervisor.sentOn")} {dateStr}</span>
                )}
              </div>
              {metaLine && <p className="truncate text-xs text-muted-foreground">{metaLine}</p>}
              {secondaryReason && <p className="line-clamp-1 text-xs text-muted-foreground/90">{secondaryReason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Badge variant="outline" className={`h-5 px-2 text-[11px] font-medium ${statusPillStyle(tone)}`}>
                {statusLabel}
              </Badge>
              {item.kind === "REQUEST" ? (
                <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => setPreview(item)}>
                  {isVi ? "Xem chi tiết" : "View details"}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground" asChild>
                  <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}>{t("View profile")}</Link>
                </Button>
              )}
            </div>
          </li>
        );
      }

      if (variant === "pending" && item.kind === "REQUEST" && item.direction === "PROJECT_TO_LECTURER") {
        return (
          <li key={`${item.kind}-${item.id}`}>
            <PendingInvitationCard
              item={item}
              onView={req => setPreview(req)}
              onConversation={openConversation}
              onWithdraw={req => setWithdrawItem(req)}
            />
          </li>
        );
      }

      const isActiveCard = item.kind === "RELATIONSHIP" && item.status === "ACTIVE";
      const avatarStyle = isActiveCard
        ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300"
        : isIncomingProposal
          ? "bg-blue-500/10 text-blue-700 border-blue-500/25 dark:text-blue-300"
          : "bg-amber-500/10 text-amber-800 border-amber-500/25 dark:text-amber-300";

      return (
        <li
          key={`${item.kind}-${item.id}`}
          className={`flex flex-col gap-3 rounded-xl border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${isActiveCard
            ? "border-border/90 bg-card shadow-2xs"
            : "border-border/80 bg-card"
            }`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-bold ${avatarStyle}`} aria-hidden="true">
              <AvatarImage src={item.mentorUser.avatarUrl} fallback={personInitials(item.mentorUser.fullName)} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  target="_blank"
                  rel="noopener noreferrer"
                  to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}
                  className="break-words text-sm font-semibold text-foreground hover:text-primary hover:underline"
                >
                  {item.mentorUser.fullName}
                </Link>
                {Boolean(item.mentorUser.verifiedLecturer && !/\bdemo\b/i.test(item.mentorUser.fullName ?? "")) && (
                  <BadgeCheck size={15} className="text-blue-600 dark:text-blue-400 shrink-0" aria-label={t("Verified Lecturer")} />
                )}
                {isActiveCard && (
                  <Badge variant="secondary" className="h-5 px-2 text-[11px] font-medium">
                    {roleLabelText}
                  </Badge>
                )}
                {isIncomingProposal && item.proposalVersion && item.proposalVersion > 1 ? (
                  <Badge variant="secondary" className="h-5 px-2 text-[11px] font-medium">
                    v{item.proposalVersion}
                  </Badge>
                ) : null}
                <Badge variant="outline" className={`h-5 gap-1.5 px-2 text-[11px] font-medium ${statusPillStyle(tone)}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${tone === "emerald" ? "bg-emerald-500" : tone === "amber" ? "bg-amber-500" : "bg-muted-foreground/50"}`} aria-hidden="true" />
                  {statusLabel}
                </Badge>
              </div>
              {metaLine && <p className="truncate text-xs text-muted-foreground">{metaLine}</p>}
              <p className="text-xs text-muted-foreground/90">
                {item.kind === "RELATIONSHIP"
                  ? `${isVi ? "Đồng hành từ" : "Mentoring since"} ${dateStr}`
                  : `${t("supervisor.sentOn")} ${dateStr}`}
              </p>
              {item.kind === "RELATIONSHIP" && item.initialAgreement && <MentoringScopeSummary
                agreedSupportAreas={item.initialAgreement.agreedSupportAreas} sharedSupportAreas={item.initialAgreement.sharedSupportAreas}
                sharedNeeds={item.initialAgreement.sharedNeeds} answers={item.initialAgreement.needConfirmations}
              />}
              {item.kind === "REQUEST" && item.message ? (
                <p className="line-clamp-2 pt-0.5 text-xs leading-5 text-foreground/85">{item.message}</p>
              ) : null}
              {item.kind === "RELATIONSHIP" && "terms" in item && Array.isArray((item as { terms?: { needConfirmations?: Array<{ needId: string; title: string; status: string }> } }).terms?.needConfirmations) && (item as { terms?: { needConfirmations?: Array<{ needId: string; title: string; status: string }> } }).terms!.needConfirmations!.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(item as { terms?: { needConfirmations?: Array<{ needId: string; title: string; status: string }> } }).terms!.needConfirmations!.slice(0, 4).map(conf => (
                    <Badge
                      key={conf.needId}
                      variant="outline"
                      className={`h-5 px-2 text-[10.5px] font-normal ${conf.status === "CAN_SUPPORT"
                          ? "border-emerald-500/30 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300"
                          : conf.status === "NEEDS_DISCUSSION"
                            ? "border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-300"
                            : "border-border text-muted-foreground"
                        }`}
                    >
                      {conf.title} · {conf.status === "CAN_SUPPORT" ? (isVi ? "Có thể hỗ trợ" : "Can support") : conf.status === "NEEDS_DISCUSSION" ? (isVi ? "Cần trao đổi" : "Discuss") : (isVi ? "Ngoài phạm vi" : "Outside scope")}
                    </Badge>
                  ))}
                </div>
              ) : null}
              {item.kind === "REQUEST" && item.status === "PENDING" && Date.now() - new Date(item.createdAt).getTime() >= 14 * 86400000 ? (
                <p className="text-[11.5px] text-amber-700 dark:text-amber-300">{t("supervisor.unanswered")}</p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 sm:pl-2">
            {item.kind === "REQUEST" ? (
              <>
                <InvitationConversationShortcut item={item} onOpen={() => openConversation(item)} />
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPreview(item)}>
                  {isIncomingProposal
                    ? (isVi ? "Xem đề nghị" : "View proposal")
                    : t(mentorshipViewer(item, userId) === "RECIPIENT" ? "supervisor.viewInvitation" : "supervisor.viewSent")}
                </Button>
                {isIncomingProposal && item.actions.accept ? (
                  <Button size="sm" className="h-8 text-xs" onClick={() => choose(item, "accept")}>
                    {isVi ? "Chấp nhận" : "Accept"}
                  </Button>
                ) : null}
                {isIncomingProposal && item.actions.decline ? (
                  <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground hover:text-foreground" onClick={() => choose(item, "decline")}>
                    {t("Decline")}
                  </Button>
                ) : null}
                {!isIncomingProposal && item.actions.cancel ? (
                  <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground hover:text-destructive" onClick={() => choose(item, "cancel")}>
                    {t("supervisor.withdraw")}
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                {item.status === "ACTIVE" && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-medium" asChild>
                    <Link to={`/projects/${encodeURIComponent(currentProjectId)}?tab=chat&channel=mentors&mentorUser=${encodeURIComponent(item.mentorUser._id)}`}>
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("supervisor.chat")}
                    </Link>
                  </Button>
                )}
                {item.status === "ACTIVE" && onManageAccess && (
                  <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs font-medium" onClick={() => onManageAccess(item.mentorUser._id)}>
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {isVi ? "Tài liệu đã chia sẻ" : "Shared documents"}
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground" asChild>
                  <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}>
                    {t("View profile")}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
                {item.actions.end && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-foreground" aria-label={`${t("supervisor.manageMentor")} ${item.mentorUser.fullName}`} title={t("supervisor.manageMentor")}>
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {item.actions.end && (
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => choose(item, "end")}>
                          {t("End mentorship")}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </>
            )}
          </div>
        </li>
      );
    }
    const incomingForLecturer = item.kind === "REQUEST" && item.status === "PENDING" && item.direction === "PROJECT_TO_LECTURER" && item.mentorUser._id === userId;
    if (incomingForLecturer) {
      return (
        <MentorIncomingInvitationCard
          key={`${item.kind}-${item.id}`}
          item={item}
          onConversation={openConversation}
          onOpen={selected => {
            response.reset();
            setPreview(selected);
          }}
        />
      );
    }
    if (item.kind === "REQUEST" && item.dossier?.presentation === "BRIEF") {
      const briefTone = mentorshipStatusTone(item);
      const briefTitle = item.mentorUser._id === userId ? item.project?.title : item.mentorUser.fullName;
      const briefSub = [
        item.mentorUser._id !== userId ? item.project?.title : null,
        item.dossier.project.researchField,
      ].filter(Boolean).join(" · ");
      return (
        <li key={item.id} className="rounded-xl border border-border bg-card p-4 shadow-2xs space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-words text-sm font-semibold text-foreground">{briefTitle}</h3>
                <Badge variant="outline" className={`h-5 gap-1.5 px-2 text-[11px] font-medium ${statusPillStyle(briefTone)}`}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${briefTone === "emerald" ? "bg-emerald-500" : briefTone === "amber" ? "bg-amber-500" : "bg-muted-foreground/60"}`}
                    aria-hidden="true"
                  />
                  <span>{t(item.status)}</span>
                </Badge>
              </div>
              {briefSub ? <p className="text-xs text-muted-foreground">{briefSub}</p> : null}
              <p className="text-xs text-muted-foreground">
                {item.requestedBy.fullName} · {new Date(item.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {item.actions.openProject && (
                <Button size="sm" asChild>
                  <Link to={item.mentorUser._id === userId ? mentorWorkspaceDestination(`/academic-support/projects/${encodeURIComponent(item.projectId)}`) : `/projects/${encodeURIComponent(item.projectId)}?tab=support`}>
                    {t("Open project")}
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => { response.reset(); setPreview(item); }}>
                {t(mentorshipViewer(item, userId) === "SENDER" ? "supervisor.viewSent" : "supervisor.viewInvitation")}
              </Button>
              {item.actions.cancel && (
                <Button size="sm" variant="ghost" onClick={() => choose(item, "cancel")}>
                  {t("Cancel request")}
                </Button>
              )}
            </div>
            <InvitationConversationShortcut item={item} onOpen={() => openConversation(item)} />
          </div>
        </li>
      );
    }

    const tone = mentorshipStatusTone(item);
    const statusText = t(item.kind === "RELATIONSHIP" ? (item.status === "ACTIVE" ? "Mentorship active" : "Mentorship ended") : item.status);
    const roleText = t(mentorRoleLabelKeys[item.mentorRole ?? "UNASSIGNED"]);
    const kindText = t(item.kind === "REQUEST" ? (item.direction === "LECTURER_TO_PROJECT" ? "Mentorship offer" : "Mentorship request") : "Academic Mentor");
    const isMentorSide = item.mentorUser._id === userId;
    const primaryTitle = isMentorSide ? (item.project?.title ?? t("Research project")) : item.mentorUser.fullName;
    const representative = item.kind === "REQUEST" ? item.dossier?.team.representative : undefined;
    const senderInstitution = item.kind === "REQUEST"
      ? (representative?.institutionName || item.requestedBy.institutionName)
      : undefined;
    const senderRole = item.kind === "REQUEST"
      ? formatAcademicRoleLabel(item.requestedBy.academicRole, t)
      : undefined;
    const avatarTint = tone === "emerald"
      ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : tone === "amber"
        ? "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300"
        : "border-border bg-muted/60 text-muted-foreground";

    return (
      <li key={`${item.kind}-${item.id}`} className="mentorship-history-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border text-xs font-bold ${avatarTint}`} aria-hidden="true">
              <AvatarImage src={isMentorSide ? representative?.avatarUrl : item.mentorUser.avatarUrl} fallback={personInitials(primaryTitle)} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {isMentorSide ? (
                  <h3 className="break-words text-base font-semibold leading-snug text-foreground">{primaryTitle}</h3>
                ) : (
                  <Link
                    target="_blank"
                    rel="noopener noreferrer"
                    to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}
                    className="text-base font-semibold leading-snug text-foreground hover:text-primary hover:underline"
                  >
                    {primaryTitle}
                  </Link>
                )}
                <Badge variant="outline" className={`h-5 gap-1.5 px-2 text-[11px] font-medium ${statusPillStyle(tone)}`}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${tone === "emerald" ? "bg-emerald-500" : tone === "amber" ? "bg-amber-500" : "bg-muted-foreground/60"
                      }`}
                    aria-hidden="true"
                  />
                  <span>{statusText}</span>
                </Badge>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {!isMentorSide && item.project?.title ? (
                  <span className="font-medium text-foreground/85">{item.project.title}</span>
                ) : null}
                <span className="rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                  {roleText}
                </span>
                <span className="text-muted-foreground/80">{kindText}</span>
                {item.kind === "RELATIONSHIP" ? (
                  <span className="inline-flex items-center gap-1">
                    <span>·</span>
                    <Calendar size={12} aria-hidden="true" />
                    <span>
                      {t("Mentoring since")} {new Date(item.startedAt).toLocaleDateString("vi-VN")}
                    </span>
                  </span>
                ) : null}
              </div>

              {!isMentorSide && (item.mentorUser.positionTitle || item.mentorUser.institutionName) ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {[item.mentorUser.positionTitle, item.mentorUser.institutionName, item.mentorUser.verifiedLecturer ? t("Verified Lecturer") : undefined].filter(Boolean).join(" · ")}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {item.kind === "REQUEST" ? (
              <Button variant="outline" size="sm" onClick={() => setPreview(item)}>
                <FileText size={14} aria-hidden="true" />
                <span>{t("Review Invitation Dossier")}</span>
              </Button>
            ) : null}
            {item.actions.cancel ? <Button variant="ghost" size="sm" onClick={() => choose(item, "cancel")}>{t("Cancel request")}</Button> : null}
            {item.actions.decline ? <Button variant="outline" size="sm" onClick={() => choose(item, "decline")}>{t("Decline")}</Button> : null}
            {item.actions.accept ? <Button size="sm" onClick={() => choose(item, "accept")}>{t("Accept")}</Button> : null}
            {item.actions.openProject ? (
              onOpen ? (
                <Button size="sm" variant={item.kind === "REQUEST" ? "default" : "outline"} onClick={() => onOpen(item.projectId)}>
                  <span>{t("Open project")}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Button>
              ) : (
                <Button size="sm" variant={item.kind === "REQUEST" ? "default" : "outline"} asChild>
                  <Link to={isMentorSide ? `/academic-support/projects/${encodeURIComponent(item.projectId)}` : `/academic-support?projectId=${encodeURIComponent(item.projectId)}`}>
                    <span>{t("Open project")}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                </Button>
              )
            ) : null}
            {item.kind === "RELATIONSHIP" && item.status === "ACTIVE" && onOpenAccess ? (
              <Button variant="outline" size="sm" onClick={onOpenAccess}>
                <ShieldCheck size={13} className="mr-1 text-primary" aria-hidden="true" />
                {t("Configure permissions & access")}
              </Button>
            ) : null}
            {item.actions.end ? <Button variant="ghost" size="sm" onClick={() => choose(item, "end")}>{t("End mentorship")}</Button> : null}
          </div>
        </div>

        {item.kind === "REQUEST" ? (
          <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
            {item.reviewRequired ? (
              <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                Lời mời cũ đang cần chủ dự án rà soát vị trí. Bạn chưa thể nhận cho đến khi bước này hoàn tất.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>
                {t("Requested by")}: <strong className="font-medium text-foreground">{item.requestedBy.fullName}</strong>
              </span>
              {item.dossier?.team.representative?.affiliationVerified ? (
                <BadgeCheck size={13} className="text-emerald-600 shrink-0" aria-hidden="true" />
              ) : null}
              {senderInstitution || senderRole ? (
                <span>· {[senderInstitution, senderRole].filter(Boolean).join(" · ")}</span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <span>·</span>
                <Calendar size={12} aria-hidden="true" />
                <span>{language === "vi" ? "Gửi" : "Sent"} {new Date(item.createdAt).toLocaleDateString(language === "vi" ? "vi-VN" : "en-US")}</span>
              </span>
            </div>

            {item.infoRequest ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-1">
                <p className="font-semibold text-amber-800 dark:text-amber-300">
                  Giảng viên yêu cầu làm rõ thông tin ({new Date(item.infoRequest.requestedAt).toLocaleDateString("vi-VN")})
                </p>
                <p className="whitespace-pre-wrap text-foreground/90">{item.infoRequest.message}</p>
              </div>
            ) : null}

            {item.message || item.responseNote || Boolean(item.attachments?.length) ? (
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3 space-y-2">
                {item.message ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t(item.direction === "PROJECT_TO_LECTURER" ? "Guidance requested" : "Message")}
                    </p>
                    <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground/90">
                      {item.message}
                    </p>
                  </div>
                ) : null}

                {item.responseNote ? (
                  <div className={item.message ? "border-t border-border/60 pt-2" : undefined}>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {language === "vi" ? "Phản hồi ghi nhận" : "Recorded response"}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                      {item.responseNote}
                    </p>
                  </div>
                ) : null}

                {item.attachments?.length ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
                      <Paperclip size={12} aria-hidden="true" />
                      <span>
                        {language === "vi"
                          ? `${item.attachments.length} tệp đính kèm trong hồ sơ`
                          : `${item.attachments.length} attachment${item.attachments.length > 1 ? "s" : ""} in dossier`}
                      </span>
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {(item.status === "PENDING" || Boolean(item.clarificationCount) || Boolean(item.latestClarificationMessage)) ? (
              <InvitationConversationShortcut item={item} onOpen={() => openConversation(item)} />
            ) : null}

            {item.closeReason === "MENTOR_POSITION_FILLED" ? (
              <p className="text-xs text-muted-foreground">{t("The mentor position has been filled.")}</p>
            ) : null}
            {item.status === "PENDING" && Date.now() - new Date(item.createdAt).getTime() >= 14 * 86400000 ? (
              <p role="status" className="text-xs text-muted-foreground">{t("supervisor.unanswered")}</p>
            ) : null}
            {item.status === "PENDING" && item.expiresAt ? (
              <p className="text-xs text-muted-foreground">{t("Expires")}: {new Date(item.expiresAt).toLocaleDateString("vi-VN")}</p>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  })}</ul>}
    <Dialog open={action?.open ?? false} onOpenChange={open => { if (!open && !response.isPending) closeAction(); }}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg" data-no-i18n><DialogHeader><DialogTitle>{action?.kind === "request-info" ? "Yêu cầu bổ sung thông tin (Request More Info)" : action?.kind === "end" && action.item.mentorUser?.fullName ? (isVi ? `Kết thúc hướng dẫn với ${action.item.mentorUser.fullName}` : `End mentorship with ${action.item.mentorUser.fullName}`) : t(action?.kind === "accept" ? "Accept mentorship" : action?.kind === "decline" ? "Decline mentorship" : action?.kind === "end" ? "End mentorship" : "Cancel mentorship request")}</DialogTitle><DialogDescription>{action?.kind === "request-info" ? "Giảng viên có thể yêu cầu sinh viên làm rõ Abstract, phương pháp hoặc phạm vi đề tài trước khi quyết định. Lời mời vẫn giữ trạng thái Pending." : action?.kind === "end" ? (isVi ? "Giảng viên sẽ ngừng quyền truy cập dự án này. Toàn bộ đóng góp học thuật (CRediT), góp ý đã nộp và lịch sử hướng dẫn vẫn được giữ nguyên." : "This lecturer will lose access to the project workspace. All recorded academic contributions (CRediT), submitted feedback, and mentoring history are preserved.") : t("Mentorship remains separate from formal academic review.")}</DialogDescription></DialogHeader>
      {action?.kind === "end" && (
        <div
          className="rounded-lg border border-border/80 bg-muted/25 divide-y divide-border/60 text-xs"
          role="region"
          aria-label={isVi ? "Tóm tắt thay đổi khi kết thúc hướng dẫn" : "Mentorship offboarding summary"}
        >
          {endImpact.isLoading ? (
            <div className="px-3.5 py-2.5 text-muted-foreground">
              {isVi ? "Đang kiểm tra các mục đang chờ xử lý…" : "Checking pending items…"}
            </div>
          ) : (
            <>
              {endImpact.data && endImpact.data.pendingReviewRequests > 0 && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="text-foreground">{isVi ? "Yêu cầu góp ý bản thảo đang chờ sẽ bị hủy" : "Pending manuscript review requests cancelled"}</span>
                  <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">{endImpact.data.pendingReviewRequests}</span>
                </div>
              )}
              {endImpact.data && endImpact.data.unrespondedProgressReports > 0 && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="text-foreground">{isVi ? "Báo cáo tiến độ chưa phản hồi" : "Unresponded progress reports"}</span>
                  <span className="font-semibold tabular-nums text-foreground">{endImpact.data.unrespondedProgressReports}</span>
                </div>
              )}
              {endImpact.data && endImpact.data.activeSharesCount > 0 && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="text-foreground">{isVi ? "Tài liệu đang chia sẻ sẽ ngừng chia sẻ" : "Shared documents revoked"}</span>
                  <span className="font-semibold tabular-nums text-foreground">{endImpact.data.activeSharesCount}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-muted-foreground">{isVi ? "Quyền truy cập dự án & trao đổi" : "Project workspace & chat access"}</span>
                <span className="font-medium text-foreground">{isVi ? "Ngừng ngay" : "Revoked immediately"}</span>
              </div>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-muted-foreground">{isVi ? "Đóng góp (CRediT), góp ý & lịch sử" : "CRediT contributions, feedback & history"}</span>
                <span className="font-medium text-foreground">{isVi ? "Giữ nguyên" : "Preserved"}</span>
              </div>
            </>
          )}
        </div>
      )}
      {action?.kind === "accept" && reviewedItem && <>
        {acceptRequest && details.isFetching && <p role="status" className="text-sm text-muted-foreground">{t("Checking the latest invitation…")}</p>}
        {acceptRequest && details.isError && <div role="alert" className="space-y-2 text-sm"><p>{t("Could not verify the current invitation. Your note is kept.")}</p><Button variant="outline" size="sm" onClick={() => void details.refetch()}>{t("Reload invitation")}</Button></div>}
        {briefChanged && <p role="status" className="text-sm leading-6">{t("The invitation has changed. Review the updated introduction and permissions before confirming.")}</p>}
        {acceptRequest && details.isSuccess && !details.data.actions.accept && <p role="alert" className="text-sm">{t("This invitation can no longer be accepted. It may have expired, been withdrawn or lost its available position.")}</p>}
        {reviewedItem.project && <MentorPreviewContent preview={reviewedItem.project} />}
        <p className="text-sm font-medium">{t(mentorRoleLabelKeys[reviewedItem.mentorRole ?? "UNASSIGNED"])}</p>
        {reviewedItem.kind === "REQUEST" && reviewedItem.dossier?.expectations && (reviewedItem.dossier.expectations.supportAreas.length > 0 || reviewedItem.dossier.expectations.expectedPeriod || reviewedItem.dossier.expectations.meetingFrequency) && (
          <div className="rounded-md border bg-muted/30 p-3 text-xs space-y-1">
            <p className="font-medium text-foreground">Kỳ vọng đồng hành đề xuất</p>
            <p className="text-muted-foreground">{[reviewedItem.dossier.expectations.expectedPeriod, reviewedItem.dossier.expectations.meetingFrequency, reviewedItem.dossier.expectations.expectedMilestone].filter(Boolean).join(" · ") || "Theo nhu cầu đã nêu trong hồ sơ mời."}</p>
          </div>
        )}
        {reviewedItem.kind === "REQUEST" && <>{reviewedItem.message && <div><p className="text-xs font-medium text-muted-foreground">{t(reviewedItem.direction === "PROJECT_TO_LECTURER" ? "Guidance requested" : "Message")}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{reviewedItem.message}</p></div>}<InvitationAttachments attachments={reviewedItem.attachments ?? []} /></>}<MentorInvitationAccessNotice /><MentorPolicySummary policy={reviewedItem.accessPolicy} />
      </>}
      <label className="space-y-1.5 text-sm"><span className="font-medium text-foreground">{action?.kind === "request-info" ? "Nội dung cần sinh viên làm rõ (ít nhất 5 ký tự) *" : action?.kind === "end" ? (isVi ? "Lý do (tùy chọn)" : "Reason (optional)") : t("Optional note")}</span><textarea aria-label={t("Note")} className="min-h-[76px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1" value={note} maxLength={1000} disabled={response.isPending} placeholder={action?.kind === "request-info" ? "Ví dụ: Nhờ nhóm làm rõ thêm Research Abstract, cỡ mẫu hoặc phương pháp đánh giá..." : action?.kind === "end" ? (isVi ? "VD: Hoàn tất giai đoạn tư vấn hoặc đổi hướng đề tài" : "e.g. Completed the advising phase or shifted research direction") : undefined} onChange={e => setNote(e.target.value)} /></label>{response.error && <p role="alert" className="text-sm text-destructive">{t(mentorshipError(response.error))}</p>}
      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" disabled={response.isPending} onClick={closeAction}>{t("Cancel")}</Button>
        <Button type="button" variant={action?.kind === "end" || action?.kind === "decline" ? "destructive" : "default"} size="sm" disabled={response.isPending || !canConfirm} onClick={confirm}>{action?.kind === "end" ? t("End mentorship") : t("Confirm")}</Button>
      </div>
    </DialogContent></Dialog>
    {preview?.kind === "REQUEST" && <MentorshipInvitationViewer projectId={preview.projectId} requestId={preview.id} initialTab={previewTab} currentProjectId={currentProjectId} onClose={() => setPreview(undefined)} />}
    <WithdrawInvitationDialog
      item={withdrawItem}
      open={Boolean(withdrawItem)}
      onOpenChange={open => { if (!open) setWithdrawItem(null); }}
    />

  </>;
}
const DEFAULT_MENTOR_FILTERS: AcademicSearch = { availability: "accepting" };

function uniqueMentorSummaryLabels(labels: Array<string | null | undefined>) {
  const key = (label: string) => label.normalize("NFC").toLowerCase();
  const seen = new Set<string>();
  return labels.flatMap(label => {
    const clean = label?.trim().replace(/\s+/g, " ");
    if (!clean || seen.has(key(clean))) return [];
    seen.add(key(clean));
    return [clean];
  });
}

function MentorSearch({
  project,
  disabled,
  canInvite,
  pendingSuggestedMentorIds,
  shortlistCandidates = [],
  shortlistBusy = false,
  onToggleShortlist,
  onRemoveShortlistCandidate,
  onInviteShortlistCandidate,
  onOpenShortlist,
  onSuggestionSubmitted,
  onOpenSettings,
  onOpenDossier,
}: {
  project: MentorPreview;
  disabled: boolean;
  canInvite: boolean;
  pendingSuggestedMentorIds?: Set<string>;
  shortlistCandidates?: MentorPlanCandidate[];
  shortlistBusy?: boolean;
  onToggleShortlist?: (mentor: AvailableMentor) => void;
  onRemoveShortlistCandidate?: (candidate: MentorPlanCandidate) => void;
  onInviteShortlistCandidate?: (candidate: MentorPlanCandidate) => void;
  onOpenShortlist?: () => void;
  onSuggestionSubmitted?: (lecturerName: string) => void;
  onOpenSettings?: () => void;
  onOpenDossier?: () => void;
}) {
  const shortlistedMentorIds = useMemo(
    () => new Set(shortlistCandidates.map(c => c.mentorUserId)),
    [shortlistCandidates],
  );
  const shortlistFull = shortlistCandidates.length >= 4;
  const showShortlist = canInvite && shortlistCandidates.length > 0;
  const { t, language } = useI18n(), isVi = language === "vi", [filters, setFilters] = useState<AcademicSearch>(DEFAULT_MENTOR_FILTERS), deferred = useDebouncedValue(filters, 300), [page, setPage] = useState(1), [selected, setSelected] = useState<AvailableMentor>();
  const [inviteDraftMessage, setInviteDraftMessage] = useState<string | undefined>();
  const [pageSize, setPageSize] = useState(6);
  const [evidenceMentor, setEvidenceMentor] = useState<AvailableMentor>();
  const [comparedMentors, setComparedMentors] = useState<AvailableMentor[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [existingRequestId, setExistingRequestId] = useState<string>();
  const resultsHeading = useRef<HTMLDivElement>(null);
  const showPage = (next: number) => { setPage(next); resultsHeading.current?.scrollIntoView?.({ block: "start" }); };
  const [showFilters, setShowFilters] = useState(false);
  const [editingPreferences, setEditingPreferences] = useState(false);
  const taxonomy = useQuery({ queryKey: ["onboarding-options"], queryFn: () => authApi.academicOnboardingOptions() });
  const userId = useAuthStore(s => s.user?.id);
  const settings = useQuery({ queryKey: ["academic-support", userId, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), enabled: canInvite });
  const ownAcademicProfile = useAcademicProfile(Boolean(userId), { refetchOnWindowFocus: "always" });
  const ownProfilePrivate = !ownAcademicProfile.isError && ownAcademicProfile.data?.profileVisibility === "PRIVATE";
  useEffect(() => {
    setComparedMentors([]);
    setCompareOpen(false);
    setEvidenceMentor(undefined);
  }, [project.id, userId]);
  const preferences = settings.data ?? project;
  const terms = useMemo(() => [...new Set([...preferences.researchAreas, ...preferences.expertise])], [preferences.researchAreas, preferences.expertise]);
  const search = useQuery({ queryKey: ["academic-support", userId, "mentor-search", project.id, deferred, page, pageSize], queryFn: () => academicSupportApi.mentors(project.id, { ...deferred, page, pageSize }), placeholderData: keepPreviousData, staleTime: 0, refetchOnWindowFocus: true });
  // Owner settings also contain the private project classification. A null shared value means none.
  const classification = settings.data ? settings.data.sharedResearchClassification : project.researchClassification;
  const profile = settings.data?.mentorshipProfile ?? preferences;
  const introduction = researchContextText(preferences.summary);
  const profileFields = uniqueMentorSummaryLabels([
    preferences.researchField,
    ...preferences.researchAreas,
    ...(classification?.nodes
      .filter(node => classification.nodeIds?.includes(node.id))
      .map(node => (isVi ? node.labelVi || node.name : node.name)) ?? []),
  ]);
  const fallbackProjectFields = uniqueMentorSummaryLabels([
    project.researchField,
    ...(project.researchAreas ?? []),
    ...(settings.data?.researchField ? [settings.data.researchField] : []),
    ...(settings.data?.researchAreas ?? []),
  ]);
  const confirmedNeeds = settings.data?.mentorshipProfile?.researchSupportNeeds?.filter(
    need => need.status === "CONFIRMED" && need.sharedWithMentors === true,
  ) ?? preferences.sharedNeeds ?? [];
  const supportLabels = mentorSupportLabels({
    supportTypes: preferences.supportTypes, sharedNeeds: confirmedNeeds,
    mentoringNeeds: preferences.mentoringNeeds, supportUndecided: profile.supportUndecided, ongoingSupport: profile.ongoingSupport,
  }, isVi, true);
  const lastPage = Math.max(1, search.data?.meta.totalPages ?? 1);
  const correctingPage = search.data?.meta.page === page && page > lastPage;
  useEffect(() => { if (correctingPage) setPage(lastPage); }, [correctingPage, lastPage]);
  const change = (field: keyof AcademicSearch, value: string) => {
    setFilters(current => {
      const next = { ...current };
      if (field === "availability") {
        next.availability = value === "all" ? "all" : "accepting";
      } else if (!value) {
        delete next[field];
      } else {
        (next as Record<string, unknown>)[field] = value;
      }
      return next;
    });
    setPage(1);
  };
  const showingAllEligible = filters.availability === "all";
  const secondaryFilterCount = [
    filters.area,
    filters.specialization,
    filters.interest,
    filters.technology,
    filters.institution,
    filters.position,
  ].filter(Boolean).length;
  const hasSearchOrSecondaryFilters = Boolean(filters.q?.trim() || secondaryFilterCount);
  const filtered = Boolean(hasSearchOrSecondaryFilters || showingAllEligible);
  const clear = () => { setFilters(DEFAULT_MENTOR_FILTERS); setPage(1); };
  // Accumulate seen lecturer facets across searches so selecting a filter does not shrink available options.
  const [knownFacets, setKnownFacets] = useState<{
    areas: string[];
    interests: string[];
    specializations: string[];
    institutions: string[];
    positions: string[];
  }>({ areas: [], interests: [], specializations: [], institutions: [], positions: [] });

  useEffect(() => {
    const items = search.data?.items;
    if (!items?.length) return;
    setKnownFacets(prev => {
      const merge = (existing: string[], incoming: Array<string | undefined>) => {
        const map = new Map<string, string>();
        for (const item of [...existing, ...incoming]) {
          const clean = item?.trim();
          if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
        }
        return Array.from(map.values());
      };
      const areas = merge(prev.areas, items.flatMap(m => m.expertiseAreas ?? []));
      const interests = merge(prev.interests, items.flatMap(m => m.researchInterests ?? []));
      const specializations = merge(prev.specializations, items.flatMap(m => m.researchSpecializations ?? []));
      const institutions = merge(prev.institutions, items.map(m => m.institutionName));
      const positions = merge(prev.positions, items.map(m => m.positionTitle));
      if (
        areas.length === prev.areas.length &&
        interests.length === prev.interests.length &&
        specializations.length === prev.specializations.length &&
        institutions.length === prev.institutions.length &&
        positions.length === prev.positions.length
      ) {
        return prev;
      }
      return { areas, interests, specializations, institutions, positions };
    });
  }, [search.data?.items]);

  const areaOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const candidate of [
      ...terms,
      ...knownFacets.areas,
      ...(taxonomy.data?.researchAreas ?? []),
      filters.area ?? "",
    ]) {
      const clean = candidate.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    return Array.from(map.values());
  }, [terms, knownFacets.areas, taxonomy.data?.researchAreas, filters.area]);

  const projectTopicSet = new Set(terms.map(item => item.trim().toLowerCase()).filter(Boolean));
  const projectAreas = areaOptions.filter(a => projectTopicSet.has(a.toLowerCase()));
  const otherAreas = areaOptions.filter(a => !projectTopicSet.has(a.toLowerCase()));
  const sharedNodes = classification?.nodes ?? [];
  const topicOptions = [...new Set([...sharedNodes.filter(node => node.level === "topic").map(node => node.name), ...knownFacets.interests])];
  const specializationOptions = [...new Set([...sharedNodes.filter(node => node.level === "subfield").map(node => node.name), ...knownFacets.specializations])];
  const isSeeking = preferences.discovery === "SEEKING_MENTOR";
  const openSettingsPanel = () => {
    if (onOpenSettings) onOpenSettings();
    else setEditingPreferences(true);
  };

  const toggleCompareMentor = (mentor: AvailableMentor) => {
    setComparedMentors(prev => {
      if (prev.some(item => item._id === mentor._id)) {
        return prev.filter(item => item._id !== mentor._id);
      }
      if (prev.length >= 3) return prev;
      return [...prev, mentor];
    });
  };
  const openInviteWithDraft = (mentor: AvailableMentor, draftMessage?: string) => {
    setInviteDraftMessage(draftMessage);
    setSelected(mentor);
  };
  const resultItems = search.data?.items ?? [];
  const directOrClose = resultItems.filter(item => item.academicRelevance?.relevanceClass === "DIRECTLY_RELATED" || item.academicRelevance?.relevanceClass === "CLOSELY_RELATED");
  const sameField = resultItems.filter(item => item.academicRelevance?.relevanceClass === "SAME_FIELD");
  const groupedSuggestions = !filtered && resultItems.some(item => item.academicRelevance);
  const renderMentorCard = (mentor: AvailableMentor) => <MentorCandidateCard
    key={mentor._id}
    mentor={mentor}
    canInvite={canInvite}
    disabled={disabled}
    editingPreferences={editingPreferences}
    isFetching={search.isFetching}
    isAlreadySuggested={Boolean(pendingSuggestedMentorIds?.has(mentor._id))}
    isCompared={comparedMentors.some(candidate => candidate._id === mentor._id)}
    compareDisabled={comparedMentors.length >= 3}
    isShortlisted={shortlistedMentorIds.has(mentor._id)}
    shortlistFull={shortlistFull}
    shortlistBusy={shortlistBusy}
    onToggleCompare={toggleCompareMentor}
    onToggleShortlist={onToggleShortlist}
    onViewEvidence={setEvidenceMentor}
    onInviteOrSuggest={m => openInviteWithDraft(m)}
    onOpenExistingRequest={setExistingRequestId}
  />;

  return <section aria-label={t("Discover Lecturers")} className="mentor-search">
    {settings.isError && <p role="alert" className="text-sm text-destructive mb-3">{t("Could not load mentor discovery settings.")}</p>}

    <div className="mentor-discovery-layout">
      {/* Search remains the first action; taxonomy context can refine suggestions without blocking manual search. */}
      <MentorDiscoveryToolbar
        projectId={project.id}
        filters={filters}
        showAdvanced={showFilters}
        onToggleAdvanced={() => setShowFilters(value => !value)}
        onChangeFilter={change}
        onClearFilters={clear}
        projectAreas={projectAreas}
        otherAreas={otherAreas}
        knownFacets={{ ...knownFacets, interests: topicOptions, specializations: specializationOptions }}
      />

      <div className="mentor-discovery-main space-y-4">
        <div className="mentor-results-heading" ref={resultsHeading}>
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="mentor-section-heading">
                {hasSearchOrSecondaryFilters
                  ? t("Search results")
                  : showingAllEligible
                    ? (isVi ? "Tất cả cố vấn đủ điều kiện" : "All eligible lecturers")
                  : search.data?.items.some(m => m.academicRelevance && m.academicRelevance.relevanceClass !== "INSUFFICIENT_EVIDENCE")
                      ? (isVi ? "Giảng viên được đề xuất" : "Recommended Lecturers")
                      : t("Lecturers for your project")}
              </h3>
              {search.data && (
                <span className="mentor-results-count tabular-nums">{search.data.meta.total}</span>
              )}
            </div>
            {search.data && search.data.meta.total > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="mentor-ranking-pill"
                    aria-label={
                      isVi
                        ? "Giải thích cách sắp xếp danh sách giảng viên"
                        : "How lecturers are ordered"
                    }
                  >
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isVi ? "Theo chủ đề taxonomy" : "By taxonomy topics"}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-xs leading-relaxed">
                  {isVi
                    ? "Gợi ý dựa trên chủ đề, chuyên ngành và lĩnh vực khớp rõ ràng trong taxonomy. Trạng thái tiếp nhận chỉ xác định khả năng gửi lời mời."
                    : "Suggestions use clear taxonomy matches across topics, subfields, and fields. Availability only determines whether an invitation can be sent."}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {search.data && !filtered && search.data.items.length > 0 && !search.data.items.some(m => m.academicRelevance && m.academicRelevance.relevanceClass !== "INSUFFICIENT_EVIDENCE") && (
          <div role="status" className="mentor-soft-notice">
            {isVi
              ? "Chưa có kết quả khớp taxonomy để gợi ý. Hãy tìm giảng viên theo tên hoặc bổ sung chủ đề cho dự án."
              : "No taxonomy matches are available to suggest. Search lecturers by name or add project topics."}
          </div>
        )}

        {disabled && <p role="status" className="mentor-ranking-note">{t("The project has reached its mentor or pending request limit.")}</p>}
        {editingPreferences && <p role="status" className="mentor-ranking-note">{t("Save or cancel your preference changes before choosing a lecturer.")}</p>}
        {!canInvite && <p className="mentor-ranking-note">{t("Members can suggest lecturers. The project owner sends invitations.")}</p>}

        <div className="mentor-results" aria-busy={search.isFetching}>
          {search.isLoading && (
            <div role="status" aria-label={t("Loading…")} className="space-y-3.5">
              {[1, 2, 3].map(key => (
                <div key={key} className="mentor-skeleton-card">
                  <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2.5">
                    <Skeleton className="h-5 w-2/5" />
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-14 w-full rounded-lg" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {search.isError && (
            <div role="alert" className="mentor-empty-state">
              <p className="text-sm text-destructive">{t(mentorshipError(search.error))}</p>
              <Button variant="outline" size="sm" onClick={() => void search.refetch()}>{t("Try again")}</Button>
            </div>
          )}
          {groupedSuggestions ? <>
            {directOrClose.length > 0 && <section aria-label={isVi ? "Gợi ý theo chủ đề hoặc chuyên ngành" : "Suggested by topic or subfield"} className="space-y-2">
              <div><h4 className="mentor-section-heading">{isVi ? "Gợi ý phù hợp" : "Suggested"}</h4><p className="text-xs text-muted-foreground">{isVi ? "Khớp chủ đề đã khai báo hoặc chung chuyên ngành." : "Exact topic matches or a shared subfield."}</p></div>
              {directOrClose.map(renderMentorCard)}
            </section>}
            {sameField.length > 0 && <section aria-label={isVi ? "Giảng viên cùng lĩnh vực" : "Lecturers in the same field"} className="mt-4 space-y-2">
              <div><h4 className="mentor-section-heading">{isVi ? "Cùng lĩnh vực" : "Same field"}</h4><p className="text-xs text-muted-foreground">{isVi ? "Lĩnh vực chính hoặc lĩnh vực liên quan của dự án." : "The project's primary or a related field."}</p></div>
              {sameField.map(renderMentorCard)}
            </section>}
          </> : resultItems.map(renderMentorCard)}
          {search.data && !search.isError && !correctingPage && !search.data.items.length && (
            <div className="mentor-empty-state">
              <span className="mentor-empty-state-icon" aria-hidden="true"><Search size={20} /></span>
              <h4 className="text-base font-semibold text-foreground">
                {hasSearchOrSecondaryFilters
                  ? t("No available Mentors match these filters.")
                  : showingAllEligible
                    ? t("No lecturers are available right now.")
                    : (isVi ? "Chưa tìm thấy giảng viên phù hợp đang nhận lời mời." : "No matching lecturers are accepting invitations right now.")}
              </h4>
              <p className="max-w-md text-sm leading-6 text-muted-foreground">
                {hasSearchOrSecondaryFilters
                  ? t("Try a broader search or remove a filter.")
                  : showingAllEligible
                    ? t("Lecturers appear here when they are verified and accepting new teams.")
                    : (isVi ? "Tìm theo tên hoặc xem tất cả giảng viên đủ điều kiện, kể cả người đã đủ chỉ tiêu." : "Search by name or view all eligible lecturers, including those at capacity.")}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {!showingAllEligible && (
                  <Button type="button" variant={hasSearchOrSecondaryFilters ? "outline" : "default"} size="sm" onClick={() => change("availability", "all")}>
                    {isVi ? "Xem tất cả cố vấn đủ điều kiện" : "Show all eligible lecturers"}
                  </Button>
                )}
                {filtered && <Button type="button" variant="outline" size="sm" onClick={clear}>{t("Clear filters")}</Button>}
              </div>
            </div>
          )}
        </div>
        {search.data && !search.isError && !correctingPage && <MentorSearchPagination meta={search.data.meta} busy={search.isFetching} onPage={showPage} onPageSize={size => { setPageSize(size); showPage(1); }} />}
        <MentorComparisonBar
          mentors={comparedMentors}
          onRemove={id => setComparedMentors(prev => prev.filter(mentor => mentor._id !== id))}
          onClear={() => setComparedMentors([])}
          onCompare={() => setCompareOpen(true)}
        />
      </div>

      <div className="mentor-discovery-rail">
        <section className="mentor-discovery-summary" aria-label={t("Mentoring Settings")}>
          <header className="mentor-discovery-summary-header">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="text-sm font-semibold text-foreground">{isVi ? "Hồ sơ tìm cố vấn" : "Mentor discovery profile"}</h3>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="mentor-discovery-summary-dot" data-seeking={isSeeking} aria-hidden="true" />
                {t(isSeeking ? "Open to lecturer proposals" : "Direct invitations only")}
              </span>
            </div>
          </header>
          {introduction && !isMentorDiscoveryPlaceholder(introduction) && <p className="line-clamp-2 text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
            {profile.discoveryTitle && profile.discoveryTitle !== project.title && <strong>{profile.discoveryTitle} · </strong>}{introduction}
          </p>}
          <div className="mentor-discovery-summary-grid">
            <div className="mentor-discovery-summary-item">
              <div className="mentor-discovery-summary-item-heading">
                <h4>{t("What the team needs help with")}</h4>
              </div>
              {supportLabels.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4 text-sm leading-5 text-foreground marker:text-muted-foreground [overflow-wrap:anywhere]">
                  {supportLabels.slice(0, onOpenDossier ? 3 : undefined).map(label => <li key={label}><span className={onOpenDossier ? "line-clamp-2" : undefined}>{label}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">{t("No specific support needs selected.")}</p>}
              {supportLabels.length > 3 && onOpenDossier && <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={onOpenDossier}>
                {isVi ? `Xem cả ${supportLabels.length} nhu cầu` : `View all ${supportLabels.length} needs`}
              </Button>}
            </div>
            <div className="mentor-discovery-summary-item">
              <div className="mentor-discovery-summary-item-heading">
                <h4>{isVi ? "Lĩnh vực và chủ đề chia sẻ" : "Shared fields and topics"}</h4>
              </div>
              {profileFields.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {profileFields.map(label => <li key={label} className="min-w-0 max-w-full">
                    <Badge variant="secondary" className="max-w-full whitespace-normal font-normal [overflow-wrap:anywhere]">{label}</Badge>
                  </li>)}
                </ul>
              ) : fallbackProjectFields.length ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">
                    {isVi
                      ? "Chưa chọn chủ đề chia sẻ riêng · Đang gợi ý nội bộ theo lĩnh vực dự án:"
                      : "No separate shared topics · Suggesting internally from project fields:"}
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {fallbackProjectFields.map(label => <li key={label} className="min-w-0 max-w-full">
                      <Badge variant="outline" className="max-w-full whitespace-normal font-normal [overflow-wrap:anywhere]">{localizeTaxonomyLabel(label, isVi)}</Badge>
                    </li>)}
                  </ul>
                </div>
              ) : <p className="text-sm text-muted-foreground">{isVi ? "Chưa chọn chủ đề để chia sẻ." : "No topics selected for sharing."}</p>}
              {profile.sharedCollaboration && <p className="text-sm leading-5 [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">{isVi ? "Mong muốn hợp tác" : "Collaboration preferences"}</span> · {profile.sharedCollaboration}
              </p>}
            </div>
          </div>
          {ownProfilePrivate && <DiscoveryProfilePrivacyHint />}
          <div className="mentor-discovery-summary-actions">
            {onOpenDossier && <Button type="button" variant="ghost" size="sm" onClick={onOpenDossier}>
              {isVi ? "Xem như giảng viên" : "View as lecturer"}
            </Button>}
            {canInvite && <Button type="button" variant="outline" size="sm" aria-label={t("Edit mentoring settings")} onClick={openSettingsPanel}>
              {isVi ? "Chỉnh sửa" : "Edit"}
            </Button>}
          </div>
        </section>

        {showShortlist && (
        <aside aria-label={isVi ? "Giảng viên đã lưu" : "Saved lecturers"}>
          <section
            className="rounded-2xl border border-border/80 bg-[hsl(var(--content-bg))] p-4 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bookmark className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <h4 className="text-sm font-semibold text-foreground truncate">
                  {isVi ? "Giảng viên đã lưu" : "Saved lecturers"}
                </h4>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {shortlistCandidates.length}/4
                </span>
              </div>
              {onOpenShortlist && (
                <button
                  type="button"
                  onClick={onOpenShortlist}
                  className="text-xs font-medium text-primary hover:underline shrink-0"
                >
                  {isVi ? "Quản lý" : "Manage"}
                </button>
              )}
            </div>
            <p className="text-[11.5px] leading-4 text-muted-foreground">
              {isVi
                ? "Danh sách riêng để nhóm cân nhắc trước khi gửi lời mời. Giảng viên chưa nhận thông báo."
                : "Private list for reviewing candidates before inviting. Lecturers are not notified."}
            </p>
            <ul className="divide-y divide-border/70">
              {shortlistCandidates.map(candidate => {
                const statusText = candidate.status === "READY"
                  ? (isVi ? "Có thể mời" : "Ready to invite")
                  : candidate.status === "INELIGIBLE"
                    ? (isVi ? "Tạm ngừng / đủ chỉ tiêu" : "Currently unavailable")
                    : candidate.status === "PENDING"
                      ? (isVi ? "Đang chờ phản hồi" : "Awaiting response")
                      : candidate.status === "ACCEPTED"
                        ? (isVi ? "Đã chấp nhận" : "Accepted")
                        : (isVi ? "Đang cân nhắc" : "Considering");
                return (
                  <li key={candidate.id} className="flex items-start justify-between gap-2 py-2.5 first:pt-1 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/academics/${encodeURIComponent(candidate.mentorUserId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-[13px] font-medium text-foreground hover:text-primary hover:underline"
                        title={candidate.fullName}
                      >
                        {candidate.fullName}
                      </Link>
                      <span
                        className={`block text-[11px] mt-0.5 ${
                          candidate.status === "READY"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : candidate.status === "INELIGIBLE"
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-muted-foreground"
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {candidate.canSend && !disabled && onInviteShortlistCandidate && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={shortlistBusy}
                          onClick={() => onInviteShortlistCandidate(candidate)}
                        >
                          {isVi ? "Mời" : "Invite"}
                        </Button>
                      )}
                      {onRemoveShortlistCandidate && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          disabled={shortlistBusy}
                          aria-label={`${isVi ? "Bỏ lưu" : "Unsave"} ${candidate.fullName}`}
                          onClick={() => onRemoveShortlistCandidate(candidate)}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
        )}
      </div>
    </div>

    {evidenceMentor && (
      <MentorMatchEvidenceDialog
        projectId={project.id}
        mentor={evidenceMentor}
        canInvite={canInvite && !disabled && !editingPreferences}
        isShortlisted={shortlistedMentorIds.has(evidenceMentor._id)}
        shortlistFull={shortlistFull}
        shortlistBusy={shortlistBusy}
        onToggleShortlist={canInvite ? onToggleShortlist : undefined}
        onInvite={(m, draft) => openInviteWithDraft(m, draft)}
        onClose={() => setEvidenceMentor(undefined)}
      />
    )}
    {compareOpen && comparedMentors.length >= 2 && (
      <MentorComparisonDialog
        mentors={comparedMentors}
        canInvite={canInvite && !disabled && !editingPreferences}
        onRemove={id => setComparedMentors(prev => prev.filter(item => item._id !== id))}
        onAssess={m => setEvidenceMentor(m)}
        onInvite={m => openInviteWithDraft(m)}
        onClose={() => setCompareOpen(false)}
      />
    )}
    {existingRequestId && <MentorshipInvitationViewer projectId={project.id} requestId={existingRequestId} currentProjectId={project.id} onClose={() => setExistingRequestId(undefined)} />}
    {selected && (canInvite ? <SupervisorInvitationForm project={project} mentor={selected} initialMessage={inviteDraftMessage} onClose={() => { setSelected(undefined); setInviteDraftMessage(undefined); }} /> : <SuggestMentorDialog project={project} mentor={selected} onClose={() => { setSelected(undefined); setInviteDraftMessage(undefined); }} onSubmitted={name => onSuggestionSubmitted?.(name)} />)}
    <UnifiedMentorSettingsDialog
      open={editingPreferences}
      projectId={project.id}
      canManage={canInvite}
      onOpenChange={setEditingPreferences}
      onDone={() => setEditingPreferences(false)}
      onNeedsSaved={() => {
        setComparedMentors([]);
        setCompareOpen(false);
        setEvidenceMentor(undefined);
      }}
    />
  </section>;
}

function UnifiedMentorSettingsDialog({
  open, projectId, canManage, onOpenChange, onDone, onNeedsSaved,
}: {
  open: boolean;
  projectId: string;
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (findMentors?: boolean) => void;
  onNeedsSaved?: () => void;
}) {
  const { t, language } = useI18n();
  return (
    <Dialog open={open && canManage} onOpenChange={async next => { if (next || await canLeaveWorkspace()) onOpenChange(next); }}>
      <DialogContent className="mentor-preferences-dialog max-h-[90dvh] overflow-y-auto sm:max-w-3xl" data-no-i18n>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("Mentoring Settings")}</DialogTitle>
          <DialogDescription>
            {language === "vi" ? "Tạo một hồ sơ dùng chung khi tìm và mời giảng viên." : "Use one team profile for discovery and direct invitations."}
          </DialogDescription>
        </DialogHeader>
        {open && canManage && <MentorDiscoverySettings projectId={projectId} startEditing onDone={onDone} onNeedsSaved={onNeedsSaved} />}
      </DialogContent>
    </Dialog>
  );
}
type SupportPanelTab = "find" | "requests" | "mentors";
type RequestSubTab = "incoming" | "outgoing" | "suggestions" | "history";
type HistoryStatusFilter = "all" | "accepted" | "declined" | "closed";

function resolveSupportPanelTab(value: string | null): SupportPanelTab {
  if (value === "mentors" || value === "access" || value === "permissions") return "mentors";
  if (value === "requests") return "requests";
  return "find";
}

export function MentorProjectPanel({ projectId }: { projectId: string }) {
  const userId = useAuthStore(s => s.user?.id), { t, language } = useI18n();
  const queryClient = useQueryClient();
  const isVi = language === "vi";
  const [params, setParams] = useSearchParams();
  const initialView = params.get("view");
  const sharedResourceRequested = params.has("mentorShare") && params.has("mentorAccess");
  const [tab, setTab] = useState<SupportPanelTab>(() => resolveSupportPanelTab(initialView));
  const [requestSubTab, setRequestSubTab] = useState<RequestSubTab>("incoming");
  const [historyFilter, setHistoryFilter] = useState<HistoryStatusFilter>("all");
  const [historyPage, setHistoryPage] = useState(1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [sharingDialogOpen, setSharingDialogOpen] = useState(initialView === "access" || initialView === "permissions");
  const [focusedAccessMentorId, setFocusedAccessMentorId] = useState<string>();
  const [suggestedMentor, setSuggestedMentor] = useState<AvailableMentor>();
  const [selectedApplicant, setSelectedApplicant] = useState<MentorshipApplicationView>();
  const [planned, setPlanned] = useState<{ candidate: MentorPlanCandidate; version: number }>();
  const [openInitialInvite, setOpenInitialInvite] = useState(true);
  const initialMentorId = params.get("inviteMentor");
  const initialMentor = useQuery({ queryKey: ["academic-profile", userId, "invitation-recipient", initialMentorId], queryFn: () => academicProfileApi.publicProfile(initialMentorId!), enabled: Boolean(initialMentorId && openInitialInvite), retry: false, staleTime: 0, refetchOnWindowFocus: true });
  const [recentSuggestionNotice, setRecentSuggestionNotice] = useState<string | null>(null);
  const workspace = useQuery({ queryKey: ["academic-support", userId, "workspace", projectId], queryFn: () => academicSupportApi.workspace(projectId) });
  const list = useQuery({ queryKey: ["academic-support", userId, "project", projectId, 1], queryFn: () => academicSupportApi.list(projectId, { page: 1, pageSize: 30 }), staleTime: 0, refetchOnWindowFocus: true });
  const historyList = useQuery({
    queryKey: ["academic-support", userId, "project-history", projectId, historyPage],
    queryFn: () => academicSupportApi.list(projectId, { page: historyPage, view: "history" }),
    enabled: Boolean(userId && tab === "requests" && requestSubTab === "history"),
    placeholderData: historyPage > 1 ? keepPreviousData : undefined,
  });
  const applicantsQuery = useQuery({
    queryKey: ["academic-support", userId, "project-applicants-count", projectId],
    queryFn: () => mentorshipApplicationsApi.list(projectId, 1),
    enabled: Boolean(userId && workspace.data?.canManage),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const pendingSuggestionsQuery = useQuery({
    queryKey: ["academic-support", userId, "pending-suggestions-lookup", projectId],
    queryFn: () => academicSupportApi.suggestions?.(projectId, 1, "pending") ?? Promise.resolve({ items: [], meta: { page: 1, pageSize: 30, total: 0, totalPages: 0 } }),
    enabled: Boolean(userId && workspace.data?.accessRole === "TEAM" && workspace.data?.canProvideFeedback && academicSupportApi.suggestions),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const shortlistQuery = useQuery({
    queryKey: ["academic-support", userId, "mentor-plan", projectId],
    queryFn: async () => (await academicSupportApi.plan(projectId)) ?? null,
    enabled: Boolean(userId && workspace.data?.canManage && academicSupportApi.plan),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const shortlistCandidates = shortlistQuery.data?.candidates ?? [];
  const shortlistVersion = shortlistQuery.data?.version ?? 0;
  const shortlistMutation = useMutation({
    mutationFn: async (input: { mode: "add"; mentor: AvailableMentor } | { mode: "remove"; candidateId: string; fullName: string }) => {
      const latestPlan = shortlistQuery.data ?? (await academicSupportApi.plan(projectId));
      if (input.mode === "add") {
        await academicSupportApi.changePlan(projectId, { action: "add", expectedVersion: latestPlan.version, mentorUserId: input.mentor._id });
        return { mode: "add" as const, name: input.mentor.fullName };
      }
      await academicSupportApi.changePlan(projectId, { action: "remove", expectedVersion: latestPlan.version, candidateId: input.candidateId });
      return { mode: "remove" as const, name: input.fullName };
    },
    onSuccess: result => {
      void queryClient.invalidateQueries({ queryKey: ["academic-support"] });
      toast.success(
        result.mode === "add"
          ? (isVi ? `Đã lưu ${result.name} vào danh sách cân nhắc (chưa gửi lời mời)` : `Saved ${result.name} to shortlist (no invitation sent)`)
          : (isVi ? `Đã bỏ ${result.name} khỏi danh sách cân nhắc` : `Removed ${result.name} from shortlist`),
      );
    },
    onError: error => {
      void queryClient.invalidateQueries({ queryKey: ["academic-support"] });
      toast.error(t(mentorshipError(error)));
    },
  });
  const handleToggleShortlist = (mentor: AvailableMentor) => {
    if (shortlistMutation.isPending) return;
    const existing = shortlistCandidates.find(c => c.mentorUserId === mentor._id);
    if (existing) {
      shortlistMutation.mutate({ mode: "remove", candidateId: existing.id, fullName: existing.fullName });
    } else {
      shortlistMutation.mutate({ mode: "add", mentor });
    }
  };
  const handleRemoveShortlistCandidate = (candidate: MentorPlanCandidate) => {
    if (shortlistMutation.isPending) return;
    shortlistMutation.mutate({ mode: "remove", candidateId: candidate.id, fullName: candidate.fullName });
  };
  const pendingSuggestedMentorIds = useMemo(
    () => new Set((pendingSuggestionsQuery.data?.items ?? []).map(item => item.mentorUser._id)),
    [pendingSuggestionsQuery.data?.items],
  );
  useEffect(() => {
    const v = params.get("view");
    setTab(resolveSupportPanelTab(v));
    if (v === "access" || v === "permissions") {
      setSharingDialogOpen(true);
    }
    setHistoryPage(1);
  }, [projectId, params]);

  if (workspace.isLoading) {
    return (
      <div className="mentor-workspace space-y-5" role="status" aria-label={t("Loading academic support…")}>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-10 w-96" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }
  if (!workspace.data) {
    return (
      <div role="alert" className="mentor-workspace space-y-3 text-sm text-muted-foreground">
        <p>{t("Academic Support is available to the project team and active verified mentors.")}</p>
        <Button variant="outline" size="sm" onClick={() => void workspace.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }

  const data = workspace.data;
  const canFind = data.accessRole === "TEAM" && data.canProvideFeedback;
  const activeTab: SupportPanelTab = canFind ? tab : tab === "requests" ? "requests" : "mentors";
  const unavailable = !list.data || list.isError || !data.canProvideFeedback;

  const activeRelationships = (list.data?.relationships ?? []).filter(item => item.status === "ACTIVE");
  const endedRelationships = (list.data?.relationships ?? []).filter(item => item.status !== "ACTIVE");
  const pendingRequests = (list.data?.requests ?? []).filter(item => item.status === "PENDING");
  const incomingProposals = pendingRequests.filter(item => item.direction === "LECTURER_TO_PROJECT");
  const outgoingInvitations = pendingRequests.filter(item => item.direction === "PROJECT_TO_LECTURER");
  const pendingApplicantsCount = (applicantsQuery.data?.items ?? []).filter(item => ["APPLIED", "SHORTLISTED"].includes(item.status)).length;
  const pendingSuggestionsCount = pendingSuggestionsQuery.data?.counts?.pending ?? pendingSuggestionsQuery.data?.items.length ?? 0;

  const incomingActionCount = incomingProposals.length + (data.canManage ? pendingApplicantsCount : 0);
  const outgoingPendingCount = outgoingInvitations.length;
  const requestsTabCount = incomingActionCount + outgoingPendingCount + (data.canManage ? pendingSuggestionsCount : 0);
  const activeMentorsCount = list.data?.counts.active ?? activeRelationships.length;
  const maxMentors = list.data?.policy?.maxActiveMentors ?? 2;
  const capacity = list.data?.capacity ?? {
    active: activeMentorsCount,
    pendingOutgoing: outgoingPendingCount,
    used: activeMentorsCount + outgoingPendingCount,
    maximum: maxMentors,
    remaining: Math.max(0, maxMentors - (activeMentorsCount + outgoingPendingCount)),
    overCapacity: activeMentorsCount + outgoingPendingCount > maxMentors,
  };
  const capacityFull = capacity.remaining <= 0;

  const rawHistoryRequests = (historyList.data?.requests ?? list.data?.requests ?? []).filter(item => item.status !== "PENDING");
  const filteredHistoryRequests = rawHistoryRequests.filter(item => {
    if (historyFilter === "accepted") return item.status === "ACCEPTED";
    if (historyFilter === "declined") return item.status === "DECLINED";
    if (historyFilter === "closed") return !["ACCEPTED", "DECLINED"].includes(item.status);
    return true;
  });

  const focusedMentorName = activeRelationships.find(r => r.mentorUser._id === focusedAccessMentorId)?.mentorUser.fullName;

  const changeTab = async (next: SupportPanelTab, focus = false) => {
    if (next !== activeTab && !await canLeaveWorkspace()) return;
    setTab(next);
    setParams(current => {
      const nextParams = new URLSearchParams(current);
      nextParams.set("view", next);
      return nextParams;
    }, { replace: true });
    if (focus) document.getElementById(`mentor-${next}-tab-${projectId}`)?.focus();
  };

  const visibleTabs: SupportPanelTab[] = canFind ? ["find", "requests", "mentors"] : ["mentors", "requests"];

  return <TooltipProvider delayDuration={200}><section className="mentor-workspace space-y-4" data-no-i18n>
    {params.get("invitationTab") === "conversation" && params.get("requestId") && <MentorshipInvitationViewer projectId={projectId} requestId={params.get("requestId")!} initialTab="conversation" currentProjectId={projectId} onClose={() => setParams(current => { const next = new URLSearchParams(current); next.delete("requestId"); next.delete("invitationTab"); return next; }, { replace: true })} />}
    {workspace.isError && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive flex flex-wrap items-center justify-between gap-2"><p>{t("Academic Support is available to the project team and active verified mentors.")}</p><Button variant="outline" size="sm" onClick={() => void workspace.refetch()}>{t("Try again")}</Button></div>}

    {/* Clean Editorial Header & Integrated Underline Tab Navigation */}
    <header className="mentor-workspace-header">
      <div className="mentor-workspace-header-top">
        <div className="min-w-0 space-y-1">
          <h2 className="mentor-workspace-title">
            {t("Research Mentoring")}
          </h2>
          <p className="mentor-workspace-subtitle">
            {t("Research mentoring subtitle")}
          </p>
        </div>

        <div className="mentor-workspace-header-actions">
          {data.accessRole === "MENTOR" && (
            <Button asChild variant="outline" size="sm" className="mentor-header-action-btn">
              <Link to={`/projects/${encodeURIComponent(projectId)}/plan-review`}>{t("Open shared plan and questions")}</Link>
            </Button>
          )}
          {data.canManage && activeTab !== "find" && (
            <Button type="button" variant="outline" size="sm" className="mentor-header-action-btn" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("Mentoring Settings")}</span>
            </Button>
          )}
          {data.canManage && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mentor-header-action-ghost"
              onClick={() => setShowPlan(true)}
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("Recruitment Plan")}</span>
              {shortlistCandidates.length > 0 && (
                <span className="mentor-tab-count">{shortlistCandidates.length}</span>
              )}
            </Button>
          )}
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t("Project mentorship")}
        className="mentor-workspace-tabs"
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const curIdx = visibleTabs.indexOf(activeTab);
          const nextIdx = event.key === "Home"
            ? 0
            : event.key === "End"
              ? visibleTabs.length - 1
              : event.key === "ArrowLeft"
                ? (curIdx - 1 + visibleTabs.length) % visibleTabs.length
                : (curIdx + 1) % visibleTabs.length;
          const targetTab = visibleTabs[nextIdx];
          if (targetTab) void changeTab(targetTab, true);
        }}
      >
        {canFind && (
          <button
            type="button"
            role="tab"
            id={`mentor-find-tab-${projectId}`}
            aria-selected={activeTab === "find"}
            aria-controls={`mentor-find-panel-${projectId}`}
            tabIndex={activeTab === "find" ? 0 : -1}
            onClick={() => void changeTab("find")}
          >
            <Search size={14} aria-hidden="true" />
            <span>{t("Discover Lecturers")}</span>
          </button>
        )}
        <button
          type="button"
          role="tab"
          id={`mentor-requests-tab-${projectId}`}
          aria-selected={activeTab === "requests"}
          aria-controls={`mentor-requests-panel-${projectId}`}
          tabIndex={activeTab === "requests" ? 0 : -1}
          onClick={() => void changeTab("requests")}
        >
          <Mail size={14} aria-hidden="true" />
          <span>{t("Invitations & Proposals")}</span>
          {requestsTabCount > 0 && <span className="mentor-tab-count">{requestsTabCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          id={`mentor-mentors-tab-${projectId}`}
          aria-selected={activeTab === "mentors"}
          aria-controls={`mentor-mentors-panel-${projectId}`}
          tabIndex={activeTab === "mentors" ? 0 : -1}
          onClick={() => void changeTab("mentors")}
        >
          <Users size={14} aria-hidden="true" />
          <span>{t("Team Mentors")}</span>
          {activeMentorsCount > 0 && <span className="mentor-tab-count">{activeMentorsCount}</span>}
        </button>
      </div>
    </header>

    {initialMentorId && openInitialInvite && initialMentor.isError && <p role="alert">{t("supervisor.loadError")}</p>}
    {initialMentorId && openInitialInvite && data.canManage && initialMentor.data && (
      initialMentor.data.supportAvailability.enabled &&
        !initialMentor.data.portfolio?.mentoringActivity?.capacityReached &&
        !capacityFull ? (
        <SupervisorInvitationForm
          project={data.project}
          mentor={{ _id: initialMentorId, fullName: initialMentor.data.displayName, avatarUrl: initialMentor.data.avatarUrl, institutionName: initialMentor.data.affiliation.institutionName, expertiseAreas: initialMentor.data.expertiseAreas }}
          onClose={() => { setOpenInitialInvite(false); setParams(current => { const next = new URLSearchParams(current); next.delete("inviteMentor"); return next; }, { replace: true }); }}
        />
      ) : (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900 dark:text-amber-200">
          <span>
            {capacityFull
              ? (isVi ? "Dự án đã dùng hết 2 suất hướng dẫn (đang hướng dẫn và lời mời đang chờ)." : "This project has used all 2 mentorship slots (active and pending).")
              : initialMentor.data.portfolio?.mentoringActivity?.capacityReached
                ? (isVi ? `${initialMentor.data.displayName} hiện đã đủ chỉ tiêu nhận hướng dẫn.` : `${initialMentor.data.displayName} has reached their mentoring capacity.`)
                : (isVi ? `${initialMentor.data.displayName} hiện không mở tiếp nhận lời mời hướng dẫn mới.` : `${initialMentor.data.displayName} is not currently accepting new mentorship invitations.`)}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setOpenInitialInvite(false); setParams(current => { const next = new URLSearchParams(current); next.delete("inviteMentor"); return next; }, { replace: true }); }}>
            {t("Close")}
          </Button>
        </div>
      )
    )}
    {suggestedMentor && <SupervisorInvitationForm project={data.project} mentor={suggestedMentor} onClose={() => setSuggestedMentor(undefined)} />}
    {planned && <SupervisorInvitationForm project={data.project} mentor={{ _id: planned.candidate.mentorUserId, fullName: planned.candidate.fullName }} planned={planned} onClose={() => setPlanned(undefined)} />}
    {selectedApplicant && (
      <ConsentComposer
        project={data.project}
        mentor={{ _id: selectedApplicant.lecturer.id, fullName: selectedApplicant.lecturer.name, verifiedLecturer: selectedApplicant.lecturer.verifiedLecturer }}
        application={{ id: selectedApplicant.id, version: selectedApplicant.version }}
        onClose={() => setSelectedApplicant(undefined)}
      />
    )}

    {/* TAB 1: Khám phá giảng viên (Discover Lecturers) */}
    {canFind && (
      <div role="tabpanel" id={`mentor-find-panel-${projectId}`} aria-labelledby={`mentor-find-tab-${projectId}`} hidden={activeTab !== "find"} className="space-y-3">
        {recentSuggestionNotice && !data.canManage && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 px-4 py-2.5 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>
                {isVi
                  ? <>Đã gửi đề xuất <strong>{recentSuggestionNotice}</strong> đến chủ dự án. Giảng viên chưa nhận được lời mời.</>
                  : <>Suggested <strong>{recentSuggestionNotice}</strong> to the project owner. No invitation has been sent to the lecturer.</>}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => { setRequestSubTab("suggestions"); void changeTab("requests"); }}
              >
                {isVi ? "Xem đề xuất của tôi" : "View my suggestions"}
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label={isVi ? "Đóng thông báo" : "Dismiss"} onClick={() => setRecentSuggestionNotice(null)}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
        <MentorSearch
          key={projectId}
          project={data.project}
          canInvite={data.canManage}
          disabled={unavailable || capacityFull}
          pendingSuggestedMentorIds={pendingSuggestedMentorIds}
          shortlistCandidates={shortlistCandidates}
          shortlistBusy={shortlistMutation.isPending}
          onToggleShortlist={data.canManage ? handleToggleShortlist : undefined}
          onRemoveShortlistCandidate={data.canManage ? handleRemoveShortlistCandidate : undefined}
          onInviteShortlistCandidate={data.canManage ? candidate => setPlanned({ candidate, version: shortlistVersion }) : undefined}
          onOpenShortlist={data.canManage ? () => setShowPlan(true) : undefined}
          onSuggestionSubmitted={name => setRecentSuggestionNotice(name)}
          onOpenSettings={data.canManage ? () => setSettingsOpen(true) : undefined}
          onOpenDossier={data.accessRole === "TEAM" ? () => setDossierOpen(true) : undefined}
        />
      </div>
    )}

    {/* TAB 2: Lời mời & đề nghị (Invitations & Proposals) */}
    <div role="tabpanel" id={`mentor-requests-panel-${projectId}`} aria-labelledby={`mentor-requests-tab-${projectId}`} hidden={activeTab !== "requests"} className="mentor-requests-panel space-y-4">
      {activeTab === "requests" && !list.isLoading && !list.isError && data.accessRole === "TEAM" && (
        <MentorCapacityOverviewCard
          capacity={capacity}
          canInvite={data.canManage && canFind}
          onInviteClick={() => void changeTab("find")}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t("Invitations & Proposals")} className="mentor-subtabs">
          <button
            type="button"
            role="tab"
            aria-selected={requestSubTab === "incoming"}
            onClick={() => setRequestSubTab("incoming")}
          >
            <Inbox size={13} aria-hidden="true" />
            <span>{isVi ? "Đề nghị đến" : "Incoming Proposals"}</span>
            {incomingActionCount > 0 && <span className="mentor-tab-count">{incomingActionCount}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={requestSubTab === "outgoing"}
            onClick={() => setRequestSubTab("outgoing")}
          >
            <Send size={13} aria-hidden="true" />
            <span>{isVi ? "Lời mời đã gửi" : "Sent Invitations"}</span>
            {outgoingPendingCount > 0 && <span className="mentor-tab-count">{outgoingPendingCount}</span>}
          </button>
          {data.accessRole === "TEAM" && (
            <button
              type="button"
              role="tab"
              aria-selected={requestSubTab === "suggestions"}
              onClick={() => setRequestSubTab("suggestions")}
            >
              <Users size={13} aria-hidden="true" />
              <span>{isVi ? "Đề xuất nội bộ" : "Team Suggestions"}</span>
              {pendingSuggestionsCount > 0 && <span className="mentor-tab-count">{pendingSuggestionsCount}</span>}
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={requestSubTab === "history"}
            onClick={() => setRequestSubTab("history")}
          >
            <History size={13} aria-hidden="true" />
            <span>{isVi ? "Lịch sử" : "History"}</span>
          </button>
        </div>
      </div>

      {list.isLoading && <Skeleton className="h-36 w-full rounded-xl" />}
      {list.isError && (
        <div role="alert" className="mentor-empty-state">
          <p className="text-sm text-destructive">{t("Unable to load mentorship requests.")}</p>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>{t("Try again")}</Button>
        </div>
      )}

      {!list.isLoading && !list.isError && requestSubTab === "incoming" && (
        <div className="space-y-4">
          {incomingProposals.length > 0 && (
            <MentorshipList items={incomingProposals} currentProjectId={projectId} variant="pending" showEmpty={false} />
          )}
          {data.canManage && pendingApplicantsCount > 0 && (
            <MentorshipApplicantPool projectId={projectId} onInvite={setSelectedApplicant} />
          )}
          {incomingProposals.length === 0 && (!data.canManage || pendingApplicantsCount === 0) && (
            <div className="mentor-empty-state">
              <span className="mentor-empty-state-icon" aria-hidden="true"><Inbox size={20} /></span>
              <h3 className="text-sm font-semibold text-foreground">
                {isVi ? "Chưa có đề nghị hướng dẫn từ giảng viên" : "No incoming lecturer proposals yet"}
              </h3>
              <p className="max-w-md text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Khi bạn bật chế độ tìm cố vấn, giảng viên đã xác minh có thể xem hồ sơ nhóm và chủ động gửi đề nghị hướng dẫn tại đây."
                  : "When mentor discovery is enabled, verified lecturers can review your team dossier and send mentorship proposals here."}
              </p>
              {data.accessRole === "TEAM" && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  {data.canManage && <Button type="button" size="sm" variant="outline" onClick={() => setSettingsOpen(true)}>
                    {t("Mentoring Settings")}
                  </Button>}
                  {canFind && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => void changeTab("find")}>
                      {t("Discover Lecturers")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!list.isLoading && !list.isError && requestSubTab === "outgoing" && (
        <div className="space-y-3">
          {outgoingInvitations.length > 0 ? (
            <section className="space-y-3" aria-label={isVi ? "Lời mời đang chờ" : "Pending invitations"}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-foreground">
                  {isVi ? "Lời mời đang chờ" : "Pending invitations"}
                </h3>
                <span className="text-[13px] tabular-nums text-muted-foreground">
                  {isVi
                    ? `${outgoingInvitations.length} giảng viên`
                    : `${outgoingInvitations.length} ${outgoingInvitations.length === 1 ? "lecturer" : "lecturers"}`}
                </span>
              </div>
              <MentorshipList items={outgoingInvitations} currentProjectId={projectId} variant="pending" showEmpty={false} />
            </section>
          ) : (
            <div className="mentor-empty-state">
              <span className="mentor-empty-state-icon" aria-hidden="true"><Send size={20} /></span>
              <h3 className="text-sm font-semibold text-foreground">
                {isVi ? "Chưa có lời mời hướng dẫn đang chờ" : "No pending outgoing invitations"}
              </h3>
              <p className="max-w-md text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Các lời mời chính thức nhóm đã gửi tới giảng viên và đang chờ phản hồi sẽ hiển thị tại đây."
                  : "Official invitations sent by your project owner that are awaiting a lecturer response appear here."}
              </p>
              {canFind && (
                <Button type="button" size="sm" variant="outline" disabled={capacityFull} onClick={() => void changeTab("find")}>
                  {t("Discover Lecturers")}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {!list.isLoading && !list.isError && requestSubTab === "suggestions" && data.accessRole === "TEAM" && (
        <div className="space-y-3">
          {data.canManage ? (
            pendingSuggestionsCount > 0 || (pendingSuggestionsQuery.data?.counts?.total ?? 0) > 0 ? (
              <OwnerMentorSuggestionsInbox
                projectId={projectId}
                disabled={unavailable || capacityFull}
                onOpenPlan={() => setShowPlan(true)}
                onInvite={setSuggestedMentor}
              />
            ) : (
              <div className="mentor-empty-state">
                <span className="mentor-empty-state-icon" aria-hidden="true"><Users size={20} /></span>
                <h3 className="text-sm font-semibold text-foreground">
                  {isVi ? "Chưa có đề xuất nội bộ từ thành viên" : "No internal team suggestions yet"}
                </h3>
                <p className="max-w-md text-xs leading-5 text-muted-foreground">
                  {isVi
                    ? "Các thành viên trong nhóm có thể đề xuất giảng viên phù hợp để chủ dự án xem xét trước khi gửi lời mời chính thức."
                    : "Project members can suggest lecturers here for the project owner to review before sending an official invitation."}
                </p>
              </div>
            )
          ) : (
            <MemberMentorSuggestionsList projectId={projectId} />
          )}
        </div>
      )}

      {!list.isLoading && !list.isError && requestSubTab === "history" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {([
              { key: "all", label: isVi ? "Tất cả" : "All" },
              { key: "accepted", label: isVi ? "Đã chấp thuận" : "Accepted" },
              { key: "declined", label: isVi ? "Đã từ chối" : "Declined" },
              { key: "closed", label: isVi ? "Thu hồi / Hết hạn" : "Withdrawn / Closed" },
            ] as const).map(opt => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setHistoryFilter(opt.key)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors border ${historyFilter === opt.key
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border/80 hover:text-foreground"
                  }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {historyList.isLoading ? (
            <Skeleton className="h-28 w-full rounded-xl" />
          ) : historyList.isError ? (
            <div role="alert" className="mentor-empty-state">
              <p className="text-sm text-destructive">{t("Unable to load mentorship requests.")}</p>
              <Button size="sm" variant="outline" onClick={() => void historyList.refetch()}>{t("Try again")}</Button>
            </div>
          ) : filteredHistoryRequests.length > 0 ? (
            <div className="rounded-xl border border-border/80 bg-[hsl(var(--content-bg))] overflow-hidden shadow-glass">
              <MentorshipList items={filteredHistoryRequests} currentProjectId={projectId} variant="history" showEmpty={false} />
            </div>
          ) : (
            <div className="mentor-empty-state">
              <span className="mentor-empty-state-icon" aria-hidden="true"><History size={20} /></span>
              <h3 className="text-sm font-semibold text-foreground">
                {isVi ? "Chưa có lịch sử lời mời hoặc đề nghị" : "No request history yet"}
              </h3>
              <p className="max-w-md text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Các lời mời và đề nghị đã chấp thuận, từ chối, thu hồi hoặc hết hạn sẽ được lưu tại đây."
                  : "Accepted, declined, withdrawn, and expired invitations or proposals are recorded here."}
              </p>
            </div>
          )}

          <Pager meta={historyList.data?.requestMeta} onPage={setHistoryPage} />
        </div>
      )}
    </div>

    {/* TAB 3: Cố vấn của nhóm (Team Mentors) */}
    <div role="tabpanel" id={`mentor-mentors-panel-${projectId}`} aria-labelledby={`mentor-mentors-tab-${projectId}`} hidden={activeTab !== "mentors"} className="space-y-4">
      {list.isLoading && <Skeleton className="h-36 w-full rounded-xl" />}
      {list.isError && (
        <div role="alert" className="mentor-empty-state">
          <p className="text-sm text-destructive">{t("Unable to load mentorship requests.")}</p>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>{t("Try again")}</Button>
        </div>
      )}

      {!list.isLoading && !list.isError && (
        <>
          {activeRelationships.length === 0 ? (
            <div className="mentor-empty-state">
              <span className="mentor-empty-state-icon" aria-hidden="true"><GraduationCap size={22} /></span>
              <h3 className="text-sm font-semibold text-foreground">
                {isVi ? "Chưa có cố vấn đang hướng dẫn" : "No active mentors yet"}
              </h3>
              <p className="max-w-md text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Khi lời mời hoặc đề nghị hướng dẫn được hai bên chấp thuận, cố vấn sẽ hiển thị tại đây để nhóm theo dõi tiến độ, công việc và tài liệu chia sẻ."
                  : "Once an invitation or proposal is accepted by both sides, active mentors appear here for progress reports, guided tasks, and shared resources."}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {canFind && (
                  <Button type="button" size="sm" disabled={capacityFull} onClick={() => void changeTab("find")}>
                    {t("Discover Lecturers")}
                  </Button>
                )}
                {requestsTabCount > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => { setRequestSubTab(outgoingPendingCount > 0 ? "outgoing" : "incoming"); void changeTab("requests"); }}>
                    {isVi ? `Xem lời mời đang chờ (${requestsTabCount})` : `View pending requests (${requestsTabCount})`}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/85">
                    {isVi
                      ? `Cố vấn đang hướng dẫn (${activeRelationships.length}/${capacity.maximum})`
                      : `Active Mentors (${activeRelationships.length}/${capacity.maximum})`}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {outgoingInvitations.length > 0 && (
                    <button
                      type="button"
                      className="text-xs font-medium text-primary hover:underline underline-offset-2"
                      onClick={() => { setRequestSubTab("outgoing"); void changeTab("requests"); }}
                    >
                      {isVi
                        ? `${outgoingInvitations.length} lời mời đang chờ →`
                        : `${outgoingInvitations.length} pending invitation${outgoingInvitations.length > 1 ? "s" : ""} →`}
                    </button>
                  )}
                  {data.canManage && canFind && !capacityFull && (
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void changeTab("find")}>
                      {isVi ? "Mời thêm cố vấn" : "Invite mentor"}
                    </Button>
                  )}
                </div>
              </div>

              <MentorshipList
                items={activeRelationships}
                currentProjectId={projectId}
                variant="active"
                showEmpty={false}
                onManageAccess={data.canManage ? mentorUserId => {
                  setFocusedAccessMentorId(mentorUserId);
                  setSharingDialogOpen(true);
                } : undefined}
              />
            </div>
          )}

          {activeRelationships.length > 0 && <MentorAccessWorkspace projectId={projectId} mode="guidance" embedded hideMentorHeader />}

          {(endedRelationships.length > 0 || data.guidance.length > 0) && (
            <details className="group rounded-xl border border-border/80 bg-muted/15 overflow-hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-semibold text-foreground/90 hover:bg-muted/35 transition-colors">
                <span className="inline-flex items-center gap-2">
                  <History className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{isVi ? "Lịch sử hướng dẫn" : "Mentoring history"}</span>
                  {endedRelationships.length > 0 && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {endedRelationships.length}
                    </span>
                  )}
                </span>
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="border-t border-border/70 bg-card space-y-3">
                {endedRelationships.length > 0 && (
                  <MentorshipList items={endedRelationships} currentProjectId={projectId} variant="history" showEmpty={false} />
                )}
                {data.guidance.length > 0 && (
                  <div className="px-4 py-3 border-t border-border/60">
                    <MentorGuidance projectId={projectId} data={{ ...data, canProvideFeedback: false }} />
                  </div>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </div>

    <UnifiedMentorSettingsDialog
      open={settingsOpen && data.canManage}
      projectId={projectId}
      canManage={data.canManage}
      onOpenChange={setSettingsOpen}
      onDone={findMentors => {
        setSettingsOpen(false);
        if (findMentors && canFind) {
          setTab("find");
          setParams(current => { const next = new URLSearchParams(current); next.set("view", "find"); return next; }, { replace: true });
        }
      }}
    />

    {dossierOpen && data.accessRole === "TEAM" && (
      <ResearchTeamDossierSheet
        projectId={projectId}
        mode="owner-preview"
        onClose={() => setDossierOpen(false)}
      />
    )}

    {/* Recruitment Plan Dialog */}
    {showPlan && (
      <Dialog open onOpenChange={setShowPlan}>
        <DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto" data-no-i18n>
          <DialogHeader>
            <DialogTitle>{t("Recruitment Plan")}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Quản lý danh sách ứng viên và thứ tự mời giảng viên hướng dẫn cho đề tài."
                : "Manage shortlisted lecturer candidates and invitation order for this project."}
            </DialogDescription>
          </DialogHeader>
          <MentorRecruitmentPlan
            projectId={projectId}
            onSend={(candidate, version) => {
              setShowPlan(false);
              setPlanned({ candidate, version });
            }}
          />
        </DialogContent>
      </Dialog>
    )}

    {/* Focused Resource Sharing & Permissions Dialog */}
    {(data.canManage || sharedResourceRequested && data.accessRole === "TEAM") && (
      <Dialog open={sharingDialogOpen || sharedResourceRequested} onOpenChange={open => {
        setSharingDialogOpen(open);
        if (!open && sharedResourceRequested) setParams(current => {
          const next = new URLSearchParams(current);
          next.delete("mentorShare");
          return next;
        }, { replace: true });
      }}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto" data-no-i18n>
          <DialogHeader>
            <DialogTitle>
              {focusedMentorName
                ? (isVi ? `Tài liệu đã chia sẻ · ${focusedMentorName}` : `Shared documents · ${focusedMentorName}`)
                : (isVi ? "Tài liệu đã chia sẻ" : "Shared documents")}
            </DialogTitle>
            <DialogDescription>
              {isVi
                ? "Theo dõi bài báo từ thư viện và bản thảo đã gửi cho cố vấn. Bạn có thể ngừng chia sẻ bài báo bất kỳ lúc nào."
                : "Review library papers and manuscript drafts shared with this mentor. You can revoke paper shares at any time."}
            </DialogDescription>
          </DialogHeader>
          {(sharingDialogOpen || sharedResourceRequested) && (
            <MentorAccessWorkspace
              projectId={projectId}
              mode={sharedResourceRequested ? "documents" : "manage"}
              focusMentorId={focusedAccessMentorId}
              embedded
              hideMentorHeader={Boolean(focusedAccessMentorId)}
            />
          )}
        </DialogContent>
      </Dialog>
    )}

  </section></TooltipProvider>;
}
