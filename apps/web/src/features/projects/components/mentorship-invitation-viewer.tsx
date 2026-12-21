import { MentoringScopeSummary } from "./mentoring-scope";
import { useEffect, useRef, useState } from "react";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock3,
  Info,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  researchContextText,
  type MentorshipRequest,
  type NeedScopeConfirmation,
  type NeedScopeConfirmationResponse,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipViewer } from "../utils/mentorship-viewer";
import { mentorWorkspaceDestination } from "../utils/mentor-workspace-navigation";
import { InvitationAttachments } from "./mentorship-invitation-content";
import { MentorshipInvitationTeamTab } from "./mentorship-invitation-team-tab";
import { MentorInvitationProjectDetails } from "./mentor-invitation-brief";
import { mentorshipError } from "./mentoring-preferences";
import {
  MentorshipClarificationPanel,
  MentorshipCounterProposalDialog,
} from "./mentorship-request-actions";
import { formatSupportLabel } from "./research-team-dossier-sheet";
import {
  availabilitySummary,
  blockedReasonMessage,
  createDossierTranslator,
  formatDateShort,
  formatDateTimeExact,
  isMentorPerspective,
  isWorkspaceAccessible,
  stageLabel,
  personInitials,
} from "./mentorship-dossier-helpers";
import { MentorshipDossierOverview } from "./mentorship-dossier-overview";
import { MentorshipDossierHistory } from "./mentorship-dossier-history";
import {
  EmailDeliveryStatusBadge,
  WithdrawInvitationDialog,
} from "./mentor-invitation-lifecycle";
import "../mentorship-invitation-viewer.css";
import "../mentorship-conversation.css";

/** All viewers fetch the same authorized snapshot. Only server-derived actions can mutate it. */
export function MentorshipInvitationViewer(props: {
  projectId: string;
  requestId: string;
  currentProjectId?: string;
  defaultMode?: "pending" | "history";
  initialTab?: InvitationTab;
  onClose: () => void;
}) {
  const userId = useAuthStore(state => state.user?.id);
  return <InvitationViewer key={`${userId}:${props.projectId}:${props.requestId}`} {...props} />;
}

export type InvitationTab = "overview" | "profile" | "conversation" | "history";
type DossierTab = InvitationTab;

function InvitationViewer({
  projectId,
  requestId,
  currentProjectId,
  defaultMode = "pending",
  initialTab = "overview",
  onClose,
}: {
  projectId: string;
  requestId: string;
  currentProjectId?: string;
  defaultMode?: "pending" | "history";
  initialTab?: InvitationTab;
  onClose: () => void;
}) {
  const { t: rawT, language } = useI18n();
  const userId = useAuthStore(state => state.user?.id);
  const cache = useQueryClient();
  const lock = useRef(false);
  const isVi = language === "vi";
  const t = createDossierTranslator(rawT, isVi);

  const [activeRequestId, setActiveRequestId] = useState(requestId);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [counterOpen, setCounterOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DossierTab>(initialTab);
  const [clarificationPrefill, setClarificationPrefill] = useState<string>("");
  const [clarificationNonce, setClarificationNonce] = useState(0);
  const [agreementExpanded, setAgreementExpanded] = useState(false);
  const [scopeResponses, setScopeResponses] = useState<
    Record<string, NeedScopeConfirmationResponse>
  >({});
  const bodyRef = useRef<HTMLDivElement>(null);

  const key = ["academic-support", userId, "invitation-detail", projectId, activeRequestId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => academicSupportApi.requestDetail(projectId, activeRequestId),
    enabled: Boolean(userId),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: current => current.state.data?.status === "PENDING" ? 10_000 : false,
  });

  const item = query.data;
  const viewer = item ? mentorshipViewer(item, userId) : "TEAM";
  const pending = item?.status === "PENDING";
  const isHistory = item ? !pending : defaultMode === "history";

  const sharedSupportAreas = [...new Set([
    ...(item?.project?.supportTypes ?? []), ...(item?.dossier?.expectations.supportAreas ?? []),
    ...(item?.terms?.proposalKind === "COUNTER_PROPOSAL" ? item.terms.supportAreas : []),
  ])];
  const scopeTopics: Array<{ id: string; title: string; description?: string }> = [
    ...sharedSupportAreas.map(area => ({
      id: `support-${area.toLowerCase()}`,
      title: formatSupportLabel(area, language, t),
    })),
    ...(item?.dossier?.project.details?.sharedNeeds ?? []).map(need => ({ id: need.scopeId, title: need.title, description: need.description })),
  ];

  const mutation = useMutation({
    mutationFn: async (action: "accept" | "decline" | "cancel") => {
      if (!item || useAuthStore.getState().user?.id !== userId) {
        throw new Error("Your account changed. Reopen the invitation before continuing.");
      }
      const needConfirmations: NeedScopeConfirmation[] =
        action === "accept"
          ? scopeTopics
            .filter(topic => Boolean(scopeResponses[topic.id]))
            .map(topic => ({
              needId: topic.id,
              needTitle: topic.title,
              response: scopeResponses[topic.id]!,
            }))
          : [];
      return needConfirmations.length
        ? academicSupportApi.respond(item, action, "", needConfirmations)
        : academicSupportApi.respond(item, action, "");
    },
    onSuccess: async (result: MentorshipRequest) => {
      if (useAuthStore.getState().user?.id !== userId) return;
      setConfirmWithdraw(false);
      if (result?.kind === "REQUEST") cache.setQueryData(key, result);
      await Promise.all(
        ["academic-support", "mentor-workspace", "notifications", "projects", "home-research"].map(
          group => cache.invalidateQueries({ queryKey: [group] }),
        ),
      );
    },
    onError: () => {
      void query.refetch();
    },
  });

  const act = async (action: "accept" | "decline" | "cancel") => {
    if (
      lock.current ||
      mutation.isPending ||
      query.isFetching ||
      !item ||
      !pending ||
      !item.actions[action] ||
      (action === "cancel" ? viewer !== "SENDER" : viewer !== "RECIPIENT")
    ) {
      return;
    }
    lock.current = true;
    try {
      await mutation.mutateAsync(action);
    } catch {
      /* Keep the snapshot and show the error. */
    } finally {
      lock.current = false;
    }
  };

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab, activeRequestId]);
  useEffect(() => { setScopeResponses({}); }, [activeRequestId]);

  const isLecturerProposal = item?.direction === "LECTURER_TO_PROJECT";
  const recipientMentor = viewer === "RECIPIENT" && item?.direction === "PROJECT_TO_LECTURER";
  const blockedMsg = blockedReasonMessage(item?.acceptBlockedReason, isVi);

  const pendingDialogTitle = isLecturerProposal
    ? viewer === "SENDER"
      ? isVi
        ? "Đề nghị hướng dẫn đã gửi"
        : "Sent mentorship proposal"
      : isVi
        ? "Đề nghị hướng dẫn nhận được"
        : "Received mentorship proposal"
    : t(viewer === "SENDER" ? "supervisor.sentTitle" : "supervisor.receivedTitle");

  const projectTitle =
    item?.dossier?.project.details?.discoveryTitle || item?.dossier?.project.title || item?.project?.discoveryTitle || item?.project?.title || t("Research project");
  const teamMemberCount =
    item?.dossier?.team.teamMemberCount ?? item?.project?.teamMemberCount;

  const rel = item?.currentRelationship ?? null;
  const sameProjectContext = Boolean(currentProjectId && currentProjectId === projectId);
  const canOpenWorkspace = Boolean(
    !query.isError &&
    !pending &&
    item &&
    !sameProjectContext &&
    isWorkspaceAccessible(item),
  );
  const isMentorActor = Boolean(
    item && (item.mentorUser?._id === userId || isMentorPerspective(item)),
  );

  // Header status badge reflects CURRENT relationship state when accepted + relationship exists,
  // otherwise invitation outcome (never showing a contradictory green "Accepted" pill for ended mentorships).
  const headerStatus = (() => {
    if (!item) return null;
    if (item.status === "ACCEPTED" && rel) {
      if (rel.status === "ACTIVE") {
        return { label: t("dossier.statusActive"), tone: "active" as const };
      }
      return { label: t("dossier.statusEnded"), tone: "ended" as const };
    }
    if (item.status === "ACCEPTED") {
      return { label: t(item.status), tone: "active" as const };
    }
    if (item.status === "DECLINED") {
      return { label: t(item.status), tone: "danger" as const };
    }
    return { label: t(item.status), tone: "neutral" as const };
  })();

  const showConsentDetails = !recipientMentor && !isMentorActor;
  const timelineCount = item?.timeline?.length ?? 0;
  const team = item?.dossier?.team;
  const sharedProfileCount = (team?.representative && !team.representative.redacted ? 1 : 0) + (team?.sharedMembers.length ?? 0);

  const dossierTabs: Array<{ id: DossierTab; label: string; count?: number }> = [
    { id: "overview", label: isVi ? "Tổng quan" : "Overview" },
    { id: "profile", label: isVi ? "Hồ sơ nhóm" : "Team profile" },
    ...(viewer === "SENDER" || viewer === "RECIPIENT" ? [{ id: "conversation" as const, label: isVi ? "Trao đổi" : "Conversation" }] : []),
    { id: "history", label: isVi ? "Lịch sử" : "History", count: timelineCount || undefined },
  ];

  const handleTabKeyDown = (event: React.KeyboardEvent, idx: number) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    let nextIdx = idx;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % dossierTabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + dossierTabs.length) % dossierTabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = dossierTabs.length - 1;
    setActiveTab(dossierTabs[nextIdx]!.id);
    document.getElementById(`miv-tab-${dossierTabs[nextIdx]!.id}`)?.focus();
  };

  const handleInspectOriginalAgreement = () => {
    setActiveTab("history");
    setAgreementExpanded(true);
  };

  const handleRequestMoreInfo = (prefill: string) => {
    setClarificationPrefill(prefill);
    setClarificationNonce(n => n + 1);
    setActiveTab("conversation");
  };

  const rawSummary = item?.dossier?.project.abstract ?? item?.project?.summary ?? "";
  const cleanSummary = researchContextText(rawSummary);
  const rawMessage = item?.dossier?.whyThisLecturer.message ?? item?.message ?? "";
  const cleanMessage = researchContextText(rawMessage);
  const researchMethods = [
    ...(item?.dossier?.project.researchMethods ?? []),
    ...(item?.dossier?.competencies.researchMethods.map(m => m.name) ?? []),
  ];
  const distinctMethods = [...new Set(researchMethods.filter(Boolean))];
  const researchTopics = [
    item?.dossier?.project.researchField ?? item?.project?.researchField,
    ...(item?.dossier?.project.researchAreas ?? item?.project?.researchAreas ?? []),
    ...(item?.dossier?.project.keywords ?? []),
  ].filter((v): v is string => Boolean(v?.trim()));
  const distinctTopics = [...new Set(researchTopics)];
  const supportAreas = [
    ...(item?.dossier?.expectations.supportAreas ?? []),
    ...(item?.project?.supportTypes ?? []),
  ];
  const distinctSupportAreas = [...new Set(supportAreas.filter(Boolean))];
  const canClarifyPending = Boolean(pending && item?.actions.clarify && viewer === "RECIPIENT");
  const hasScopeConfirmation = Boolean(viewer === "RECIPIENT" && recipientMentor && scopeTopics.length > 0);

  const headerMetaParts: string[] = [];
  if (teamMemberCount) headerMetaParts.push(`${teamMemberCount} ${t("supervisor.members")}`);
  if (item) {
    if (item.status === "ACCEPTED" && rel?.status === "ACTIVE") {
      const since = formatDateShort(rel.startedAt ?? item.respondedAt ?? item.createdAt);
      if (since) headerMetaParts.push(`${t("dossier.supervisingSince")} ${since}`);
    } else if (item.status === "ACCEPTED" && rel?.status === "ENDED") {
      const start = formatDateShort(rel.startedAt ?? item.respondedAt);
      const end = formatDateShort(rel.endedAt);
      if (start && end) headerMetaParts.push(`${start} – ${end}`);
      else if (end) headerMetaParts.push(end);
    } else {
      const dateStr = formatDateShort(item.respondedAt ?? item.createdAt);
      if (dateStr) headerMetaParts.push(dateStr);
    }
  }

  const counterpart = item?.mentorUser._id === userId ? item?.dossier?.team.representative : item?.mentorUser;
  return (
    <>
      <Dialog
        open
        onOpenChange={open => {
          if (!open && !lock.current && !mutation.isPending && !counterOpen) onClose();
        }}
      >
        <DialogContent
          className="mentor-invitation-viewer flex flex-col gap-0 p-0 overflow-hidden focus:outline-none"
          data-mode={isHistory ? "history" : "pending"}
          data-no-i18n
          showClose={!mutation.isPending}
          closeLabel={t("Close")}
          onOpenAutoFocus={event => event.preventDefault()}
          onInteractOutside={event => event.preventDefault()}
        >
          <DialogHeader className="mentor-invitation-viewer-header mentor-invitation-viewer-header--tabbed text-left sm:text-left">
            <div className="flex flex-wrap items-center gap-2">
              <p className="miv-eyebrow !mb-0">{isHistory ? t("dossier.eyebrow") : pendingDialogTitle}</p>
              {!isHistory && item?.proposalVersion && item.proposalVersion > 1 ? (
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-semibold">
                  v{item.proposalVersion}
                </Badge>
              ) : null}
            </div>
            <DialogTitle className="miv-title mt-1">{item ? projectTitle : t("Loading…")}</DialogTitle>
            <DialogDescription asChild>
              <div className="miv-header-meta">
                {item && headerStatus ? (
                  <>
                    <span className={`miv-status-pill miv-status-pill--${headerStatus.tone}`}>
                      <span className="miv-status-dot" aria-hidden="true" />
                      <span>{headerStatus.label}</span>
                    </span>
                    {isHistory ? (
                      headerMetaParts.length > 0 ? (
                        <span className="tabular-nums">{headerMetaParts.join(" · ")}</span>
                      ) : null
                    ) : (
                      <>
                        {teamMemberCount ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab("profile")}
                            className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                          >
                            {teamMemberCount} {t("supervisor.members")}
                          </button>
                        ) : null}
                        {item.createdAt ? (
                          <span className="tabular-nums">
                            {t("supervisor.inboxSentDate")} {formatDateShort(item.createdAt)}
                          </span>
                        ) : null}
                        <span className="tabular-nums">
                          {t("supervisor.inboxDeadline")}:{" "}
                          {item.expiresAt
                            ? formatDateShort(item.expiresAt)
                            : t("supervisor.inboxNoDeadline")}
                        </span>

                      </>
                    )}
                  </>
                ) : (
                  <span>{t("Loading…")}</span>
                )}
              </div>
            </DialogDescription>
            {item && <div className="miv-counterpart"><span className="miv-counterpart-avatar" aria-hidden="true"><AvatarImage src={counterpart?.avatarUrl} fallback={personInitials(item.mentorUser._id === userId ? item.dossier?.team.representative?.fullName ?? item.dossier?.senderDisplayName : item.mentorUser.fullName)} /></span><span><strong>{item.mentorUser._id === userId ? item.dossier?.team.representative?.fullName ?? item.dossier?.senderDisplayName ?? (isVi ? "Chủ dự án" : "Project owner") : item.mentorUser.fullName}</strong><small>{item.mentorUser._id === userId ? (isVi ? "Đại diện nhóm" : "Team representative") : (isVi ? "Giảng viên" : "Lecturer")}</small></span></div>}
            {item && (
              <div className="miv-tabs" role="tablist" aria-label={isHistory ? t("dossier.eyebrow") : pendingDialogTitle}>
                {dossierTabs.map((tab, idx) => (
                  <button
                    key={tab.id}
                    id={`miv-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls={`miv-panel-${tab.id}`}
                    tabIndex={activeTab === tab.id ? 0 : -1}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={event => handleTabKeyDown(event, idx)}
                    className="miv-tab"
                  >
                    <span>{tab.label}</span>
                    {tab.count !== undefined ? (
                      <>
                        {" "}
                        <span className="miv-tab-count">({tab.count})</span>
                      </>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </DialogHeader>

          <div
            ref={bodyRef}
            className="mentor-invitation-viewer-body"
            data-conversation={activeTab === "conversation"}
            role="region"
            aria-label={t("supervisor.invitationContent")}
            tabIndex={0}
          >
            {query.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">{t("Loading…")}</p>
            ) : query.isError ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>{t(mentorshipError(query.error))}</p>
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                  {t("Reload invitation")}
                </Button>
              </div>
            ) : item && isHistory ? (
              <>
                <div id="miv-panel-overview" role="tabpanel" aria-labelledby="miv-tab-overview" hidden={activeTab !== "overview"}>
                  <MentorshipDossierOverview
                    item={item}
                    t={t}
                    isVi={isVi}
                    isMentorActor={isMentorActor}
                    onInspectOriginalAgreement={handleInspectOriginalAgreement}
                  />
                </div>
                <div id="miv-panel-history" role="tabpanel" aria-labelledby="miv-tab-history" hidden={activeTab !== "history"}>
                  <MentorshipDossierHistory
                    item={item}
                    t={t}
                    isVi={isVi}
                    agreementExpanded={agreementExpanded}
                    onToggleAgreement={() => setAgreementExpanded(prev => !prev)}
                    onSelectRevision={nextId => setActiveRequestId(nextId)}
                  />
                </div>
              </>
            ) : item ? (
              <>
                {/* Tab 1: Research Project */}
                <div
                  id="miv-panel-overview"
                  role="tabpanel"
                  aria-labelledby="miv-tab-overview"
                  hidden={activeTab !== "overview"}
                  className="miv-pending-panel space-y-6"
                >
                  {blockedMsg && viewer === "RECIPIENT" ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{blockedMsg}</span>
                    </div>
                  ) : null}

                  {viewer === "SENDER" ? (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Clock3 size={15} className="shrink-0" aria-hidden="true" />
                        <span>
                          {t(
                            item.direction === "PROJECT_TO_LECTURER"
                              ? "supervisor.waitingMentor"
                              : "supervisor.waitingTeam",
                          )}
                        </span>
                      </span>
                      {item.direction === "PROJECT_TO_LECTURER" && item.emailDelivery ? (
                        <EmailDeliveryStatusBadge status={item.emailDelivery.status} />
                      ) : null}
                    </div>
                  ) : null}

                  {item.legacyPreview && !item.dossier ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground"
                    >
                      <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{t("supervisor.legacySnapshot")}</span>
                    </div>
                  ) : null}

                  {(distinctTopics.length > 0 || distinctMethods.length > 0 || showConsentDetails) && <section className="miv-doc-grid">
                    {showConsentDetails && !item.dossier?.project.details?.researchStage && <div className="miv-doc-meta-col">
                      <p className="miv-doc-label">{isVi ? "Giai đoạn" : "Stage"}</p>
                      <p className="miv-doc-value">
                        {stageLabel(t, item.dossier?.project.stage ?? item.project?.stage) || t("supervisor.notProvided")}
                      </p>
                    </div>}
                    {distinctTopics.length > 0 && <div className="miv-doc-meta-col">
                      <p className="miv-doc-label">{t("supervisor.sharedTopics")}</p>
                      <p className="miv-doc-value">
                        {distinctTopics.join(" · ")}
                      </p>
                    </div>}
                    {distinctMethods.length > 0 ? (
                      <div className="miv-doc-meta-col sm:col-span-2">
                        <p className="miv-doc-label">{t("supervisor.researchMethods")}</p>
                        <p className="miv-doc-value">{distinctMethods.join(" · ")}</p>
                      </div>
                    ) : null}
                  </section>}

                  {item.dossier?.project.primaryObjective ? (
                    <section className="miv-doc-section">
                      <h3 className="miv-doc-heading">{t("supervisor.researchObjective")}</h3>
                      <p className="miv-doc-prose">{item.dossier.project.primaryObjective}</p>
                    </section>
                  ) : null}

                  <section className="miv-doc-section">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="miv-doc-heading">{t("supervisor.summary")}</h3>
                      {!cleanSummary && canClarifyPending ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          onClick={() => handleRequestMoreInfo(t("supervisor.requestInfoTemplate"))}
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("supervisor.missingInfoAction")}</span>
                        </button>
                      ) : null}
                    </div>
                    <p
                      data-testid="invitation-summary-preview"
                      className={`miv-doc-prose ${cleanSummary ? "" : "italic text-muted-foreground"}`}
                    >
                      {cleanSummary ? rawSummary.trim() : t("supervisor.notProvided")}
                    </p>
                  </section>

                  {item.dossier?.project.details && <section className="miv-doc-section">
                    <MentorInvitationProjectDetails details={item.dossier.project.details} summary={rawSummary} showTitle={false} />
                  </section>}

                  {(cleanMessage || showConsentDetails) && <section className="miv-doc-section">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="miv-doc-heading">{t("supervisor.reason")}</h3>
                      {!cleanMessage && canClarifyPending ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          onClick={() => handleRequestMoreInfo(t("supervisor.requestInfoTemplate"))}
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("supervisor.missingInfoAction")}</span>
                        </button>
                      ) : null}
                    </div>
                    <p
                      data-testid="invitation-message-preview"
                      className={`miv-doc-prose ${cleanMessage ? "" : "italic text-muted-foreground"}`}
                    >
                      {cleanMessage ? rawMessage.trim() : t("supervisor.notProvided")}
                    </p>
                  </section>}

                  {item.dossier?.presentation === "BRIEF" && team && (showConsentDetails || sharedProfileCount > 0 || team.teamOverviewNote) && (
                    <section className="miv-doc-section space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="miv-doc-heading">{t("supervisor.teamOverviewTitle")}</h3>
                        <Button type="button" size="sm" variant="outline" onClick={() => {
                          setActiveTab("profile");
                          document.getElementById("miv-tab-profile")?.focus();
                        }}>
                          {t("supervisor.viewTeamProfile")}
                        </Button>
                      </div>
                      {team.teamOverviewNote && <p className="miv-doc-prose">{team.teamOverviewNote}</p>}
                      <p className="text-xs text-muted-foreground">{team.teamMemberCount} {t("supervisor.members")}{showConsentDetails && <> · {sharedProfileCount} {t("supervisor.teamSharedCount")}</>}</p>
                    </section>
                  )}

                  <section className="miv-doc-section">
                    {distinctSupportAreas.length > 0 && <>
                      <h3 className="miv-doc-heading">{t("supervisor.support")}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {distinctSupportAreas.map(area => (
                          <span
                            key={area}
                            className="rounded-md border border-border/80 bg-muted/45 px-2.5 py-1 text-xs font-medium text-foreground/90"
                          >
                            {formatSupportLabel(area, language, t)}
                          </span>
                        ))}
                      </div>
                    </>}

                    {(item.dossier?.expectations.expectedPeriod
                      || item.dossier?.expectations.meetingFrequency
                      || item.dossier?.expectations.expectedMilestone
                      || item.dossier?.expectations.preferredChannel
                      || item.dossier?.expectations.proposedNote) ? (
                      <dl className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                        {item.dossier?.expectations.expectedPeriod ? (
                          <div>
                            <dt className="font-medium text-foreground/80">{isVi ? "Thời gian dự kiến" : "Expected duration"}</dt>
                            <dd className="mt-0.5">{item.dossier.expectations.expectedPeriod}</dd>
                          </div>
                        ) : null}
                        {item.dossier?.expectations.meetingFrequency ? (
                          <div>
                            <dt className="font-medium text-foreground/80">{isVi ? "Tần suất trao đổi" : "Meeting cadence"}</dt>
                            <dd className="mt-0.5">{item.dossier.expectations.meetingFrequency}</dd>
                          </div>
                        ) : null}
                        {item.dossier?.expectations.expectedMilestone ? (
                          <div>
                            <dt className="font-medium text-foreground/80">{isVi ? "Mục tiêu đầu ra" : "Target milestone"}</dt>
                            <dd className="mt-0.5">{item.dossier.expectations.expectedMilestone}</dd>
                          </div>
                        ) : null}
                        {item.dossier?.expectations.preferredChannel ? (
                          <div>
                            <dt className="font-medium text-foreground/80">{isVi ? "Hình thức trao đổi" : "Preferred channel"}</dt>
                            <dd className="mt-0.5">{item.dossier.expectations.preferredChannel}</dd>
                          </div>
                        ) : null}
                        {item.dossier?.expectations.proposedNote ? (
                          <div className="sm:col-span-2">
                            <dt className="font-medium text-foreground/80">{isVi ? "Ghi chú thêm" : "Additional note"}</dt>
                            <dd className="mt-0.5 whitespace-pre-wrap">{item.dossier.expectations.proposedNote}</dd>
                          </div>
                        ) : null}
                      </dl>
                    ) : null}

                    {item.terms ? (
                      <div className="mt-3 rounded-lg border border-primary/20 bg-primary/[0.03] p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            <span>
                              {item.terms.proposalKind === "COUNTER_PROPOSAL"
                                ? isVi ? "Điều kiện đề xuất điều chỉnh" : "Proposed revised terms"
                                : isVi ? "Điều kiện đề nghị hướng dẫn" : "Formal mentorship proposal terms"}
                            </span>
                          </span>
                          {item.terms.consentConfirmedAt ? (
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              {formatDateTimeExact(item.terms.consentConfirmedAt)}
                            </span>
                          ) : null}
                        </div>
                        {item.terms.proposalKind === "FORMAL_PROPOSAL" && <MentoringScopeSummary answers={item.terms.needConfirmations}
                          sharedNeeds={item.terms.sharedNeeds} sharedSupportAreas={item.terms.sharedSupportAreas}
                          agreedSupportAreas={item.terms.supportAreas} />}
                        {item.terms.changeSummary ? (
                          <p className="text-foreground/90">{item.terms.changeSummary}</p>
                        ) : null}
                        {item.terms.availability ? (
                          <p className="text-muted-foreground">
                            <strong className="text-foreground">{t("dossier.cadenceLabel")}: </strong>
                            {availabilitySummary(t, item.terms.availability)}
                          </p>
                        ) : null}
                        {item.terms.requestedAccessNote ? (
                          <p className="text-muted-foreground">
                            <strong className="text-foreground">
                              {isVi ? "Ghi chú quyền truy cập: " : "Access note: "}
                            </strong>
                            {item.terms.requestedAccessNote}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </section>

                  {(showConsentDetails || Boolean(item.attachments?.length)) && <section className="miv-doc-section">
                    <h3 className="miv-doc-heading">{t("supervisor.sharedDocuments")}</h3>
                    {item.attachments && item.attachments.length > 0 ? (
                      <InvitationAttachments attachments={item.attachments} />
                    ) : (
                      <p className="text-xs text-muted-foreground">{t("supervisor.noSharedDocuments")}</p>
                    )}
                    {item.dossier?.project.progressSummary ? (
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
                        {item.dossier.project.progressSummary}
                      </p>
                    ) : null}
                  </section>}

                  {viewer === "RECIPIENT" ? (
                    <section className="border-t border-border/70 pt-4 text-xs leading-5 text-muted-foreground">
                      <span className="font-semibold text-foreground">{t("supervisor.ifAccepted")}: </span>
                      <span>{t(recipientMentor ? "supervisor.acceptedAccess" : "supervisor.offerAccess")}</span>
                    </section>
                  ) : null}

{hasScopeConfirmation ? (
                      <section className="miv-pending-panel space-y-3 border-t border-border/70 pt-5 text-xs">
                        <div className="space-y-1">
                          <h3 className="text-sm font-semibold text-foreground">
                            {isVi
                              ? "Xác nhận phạm vi hỗ trợ dự kiến (tùy chọn)"
                              : "Confirm intended support scope (optional)"}
                          </h3>
                          <p className="text-xs leading-5 text-muted-foreground">
                            {isVi
                              ? "Chọn riêng từng nội dung. Lựa chọn được lưu khi thầy/cô chấp nhận lời mời; có thể trao đổi riêng bên trên để làm rõ trước. Không chọn không đồng nghĩa với từ chối hỗ trợ."
                              : "Choose each area separately. Choices are saved when you accept; use the private clarification above first if needed. Leaving an area unanswered does not mean declining support."}
                          </p>
                        </div>
                        <div className="divide-y divide-border/70 rounded-lg border border-border/80">
                          {scopeTopics.map(topic => {
                            const current = scopeResponses[topic.id];
                            return (
                              <div
                                key={topic.id}
                                className="flex flex-col justify-between gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center"
                              >
                                <span className="min-w-0 text-xs font-medium text-foreground">
                                  {topic.title}
                                  {topic.description && topic.description !== topic.title && <span className="mt-1 block font-normal leading-5 text-muted-foreground">{topic.description}</span>}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {(
                                    [
                                      { value: "CAN_SUPPORT", vi: "Có thể hỗ trợ", en: "Can support" },
                                      { value: "NEEDS_DISCUSSION", vi: "Cần trao đổi thêm", en: "Needs discussion" },
                                      { value: "OUTSIDE_SCOPE", vi: "Ngoài phạm vi", en: "Outside scope" },
                                    ] as const
                                  ).map(opt => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={current === opt.value}
                                      onClick={() =>
                                        setScopeResponses(prev => {
                                          if (prev[topic.id] === opt.value) {
                                            const next = { ...prev };
                                            delete next[topic.id];
                                            return next;
                                          }
                                          return { ...prev, [topic.id]: opt.value };
                                        })
                                      }
                                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                                        current === opt.value
                                          ? "border-primary bg-primary/10 text-primary"
                                          : "border-border/80 bg-background text-muted-foreground hover:text-foreground"
                                      }`}
                                    >
                                      {isVi ? opt.vi : opt.en}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ) : null}
</div>

                {/* Tab 2: Team Dossier */}
                <div
                  id="miv-panel-profile"
                  role="tabpanel"
                  aria-labelledby="miv-tab-profile"
                  hidden={activeTab !== "profile"}
                  className="miv-pending-panel"
                >
                  <MentorshipInvitationTeamTab
                    dossier={item.dossier}
                    fallbackRepresentativeName={item.requestedBy.fullName}
                    fallbackTeamCount={teamMemberCount}
                    showConsentDetails={showConsentDetails}
                    canRequestInfo={canClarifyPending}
                    onRequestTeamInfo={handleRequestMoreInfo}
                  />
                </div>

                {/* Tab 3: Discussion & Response */}
              </>
            ) : null}

            {item && !query.isError && <>
              {isHistory && <div id="miv-panel-profile" role="tabpanel" aria-labelledby="miv-tab-profile" hidden={activeTab !== "profile"}><MentorshipInvitationTeamTab dossier={item.dossier} fallbackRepresentativeName={item.requestedBy.fullName} fallbackTeamCount={teamMemberCount} showConsentDetails={showConsentDetails} /><InvitationAttachments attachments={item.attachments ?? []} /></div>}
              {(viewer === "SENDER" || viewer === "RECIPIENT") && <div id="miv-panel-conversation" role="tabpanel" aria-labelledby="miv-tab-conversation" hidden={activeTab !== "conversation"}><MentorshipClarificationPanel item={item} active={activeTab === "conversation"} onLatestRequest={id => setActiveRequestId(id)} prefill={clarificationPrefill} prefillNonce={clarificationNonce} /></div>}
              {!isHistory && <div id="miv-panel-history" role="tabpanel" aria-labelledby="miv-tab-history" hidden={activeTab !== "history"}><MentorshipDossierHistory item={item} t={t} isVi={isVi} agreementExpanded={agreementExpanded} onToggleAgreement={() => setAgreementExpanded(prev => !prev)} onSelectRevision={id => setActiveRequestId(id)} /></div>}
            </>}
            {query.isFetching && !query.isLoading ? (
              <p role="status" className="mt-3 text-xs text-muted-foreground">
                {t("Checking the latest invitation…")}
              </p>
            ) : null}
            {mutation.error ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {t(mentorshipError(mutation.error))}
              </p>
            ) : null}
          </div>

          <footer className="mentor-invitation-viewer-footer">
            <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
              {t("Close")}
            </Button>

            {!query.isError &&
              pending &&
              viewer === "SENDER" &&
              item?.actions.cancel ? (
              <Button
                variant="outline"
                className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                disabled={mutation.isPending || query.isFetching}
                onClick={() => setConfirmWithdraw(true)}
              >
                {isLecturerProposal
                  ? isVi
                    ? "Rút đề nghị"
                    : "Withdraw Proposal"
                  : t("supervisor.withdraw")}
              </Button>
            ) : null}

            {!query.isError && pending && viewer === "RECIPIENT" ? (
              <>
                {item?.actions.counterPropose ? (
                  <Button
                    variant="outline"
                    className="gap-1.5"
                    disabled={mutation.isPending || query.isFetching}
                    onClick={() => setCounterOpen(true)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>{isVi ? "Đề xuất điều chỉnh" : "Propose Changes"}</span>
                  </Button>
                ) : null}
                {item?.actions.decline ? (
                  <Button
                    variant="outline"
                    disabled={mutation.isPending || query.isFetching}
                    onClick={() => void act("decline")}
                  >
                    {t("Decline")}
                  </Button>
                ) : null}
                {item?.actions.accept ? (
                  <Button
                    disabled={mutation.isPending || query.isFetching}
                    onClick={() => void act("accept")}
                  >
                    {isLecturerProposal
                      ? isVi
                        ? "Chấp nhận đề nghị"
                        : "Accept Proposal"
                      : t("supervisor.accept")}
                  </Button>
                ) : null}
              </>
            ) : null}

            {canOpenWorkspace && item ? (
              <Button asChild className="gap-1.5">
                <Link
                  to={
                    isMentorActor
                      ? mentorWorkspaceDestination(
                        `/academic-support/projects/${encodeURIComponent(projectId)}`,
                      )
                      : `/projects/${encodeURIComponent(projectId)}?tab=support`
                  }
                >
                  <span>
                    {isMentorActor
                      ? t("Open Mentoring Workspace")
                      : t("Open project")}
                  </span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
          </footer>
        </DialogContent>
      </Dialog>

      {counterOpen && item ? (
        <MentorshipCounterProposalDialog
          item={item}
          onClose={() => setCounterOpen(false)}
          onCreated={next => setActiveRequestId(next.id)}
        />
      ) : null}

      {item && pending && viewer === "SENDER" && item.actions.cancel ? (
        <WithdrawInvitationDialog
          item={item}
          open={confirmWithdraw}
          onOpenChange={setConfirmWithdraw}
          onWithdrawn={updated => {
            if (updated?.kind === "REQUEST") cache.setQueryData(key, updated);
          }}
        />
      ) : null}
    </>
  );
}
