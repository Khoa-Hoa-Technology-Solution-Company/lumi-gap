import { MentoringScopeSummary } from "./mentoring-scope";
import { useEffect, useRef, useState } from "react";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCheck,
  Clock3,
  Info,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  MinusCircle,
  ShieldCheck,
} from "lucide-react";
import {
  researchContextText,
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
import { MentorshipClarificationPanel } from "./mentorship-request-actions";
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
  AcceptInvitationDialog,
  DeclineInvitationDialog,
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
  const isVi = language === "vi";
  const t = createDossierTranslator(rawT, isVi);

  const [activeRequestId, setActiveRequestId] = useState(requestId);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [confirmDecline, setConfirmDecline] = useState(false);
  const [confirmAccept, setConfirmAccept] = useState(false);
  const [reviewAfterConflict, setReviewAfterConflict] = useState(false);
  const [activeTab, setActiveTab] = useState<DossierTab>(initialTab);
  const [clarificationPrefill, setClarificationPrefill] = useState<string>("");
  const [clarificationNonce, setClarificationNonce] = useState(0);
  const [agreementExpanded, setAgreementExpanded] = useState(false);
  const [scopeResponses, setScopeResponses] = useState<
    Record<string, NeedScopeConfirmationResponse>
  >({});
  const bodyRef = useRef<HTMLDivElement>(null);
  const scopeSectionRef = useRef<HTMLElement>(null);

  const key = ["academic-support", userId, "invitation-detail", projectId, activeRequestId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => academicSupportApi.requestDetail(projectId, activeRequestId),
    enabled: Boolean(userId),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: current => !confirmAccept && current.state.data?.status === "PENDING" ? 10_000 : false,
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

  const needConfirmations: NeedScopeConfirmation[] = scopeTopics
    .filter(topic => Boolean(scopeResponses[topic.id]))
    .map(topic => ({
      needId: topic.id,
      needTitle: topic.title,
      response: scopeResponses[topic.id]!,
    }));

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab, activeRequestId]);
  useEffect(() => {
    setScopeResponses({});
    setConfirmWithdraw(false);
    setConfirmDecline(false);
    setConfirmAccept(false);
    setReviewAfterConflict(false);
  }, [activeRequestId]);

  const isLecturerProposal = item?.direction === "LECTURER_TO_PROJECT";
  const recipientMentor = viewer === "RECIPIENT" && item?.direction === "PROJECT_TO_LECTURER";
  const blockedMsg = blockedReasonMessage(item?.acceptBlockedReason, isVi) ||
    (reviewAfterConflict && !query.isFetching
      ? (isVi
        ? "Chưa thể chấp nhận lời mời. Hãy xem lại thông tin và quyền truy cập mới nhất trước khi xác nhận."
        : "The invitation could not be accepted. Review the latest details and access permissions before confirming again.")
      : null);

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
  const clarificationMessages = item?.clarificationMessages ?? [];
  const conversationCount = clarificationMessages.length;
  const latestClarification = clarificationMessages.reduce<typeof clarificationMessages[number] | undefined>(
    (latest, current) => (!latest || current.createdAt.localeCompare(latest.createdAt) >= 0 ? current : latest),
    undefined,
  );
  const awaitingMyReply = Boolean(
    pending
    && (viewer === "SENDER" || viewer === "RECIPIENT")
    && latestClarification
    && latestClarification.authorId !== userId,
  );
  const team = item?.dossier?.team;
  const sharedProfileCount = (team?.representative && !team.representative.redacted ? 1 : 0) + (team?.sharedMembers.length ?? 0);

  const dossierTabs: Array<{ id: DossierTab; label: string; count?: number; dot?: boolean }> = [
    { id: "overview", label: isVi ? "Tổng quan" : "Overview" },
    { id: "profile", label: isVi ? "Hồ sơ nhóm" : "Team profile" },
    ...(viewer === "SENDER" || viewer === "RECIPIENT"
      ? [{ id: "conversation" as const, label: isVi ? "Trao đổi" : "Conversation", count: conversationCount || undefined, dot: awaitingMyReply }]
      : []),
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
  const distinctSupportAreas = [...new Set(supportAreas.filter(area => area && !item?.dossier?.project.details?.supportTypes?.some(type => type === area)))];
  const canClarifyPending = Boolean(pending && item?.actions.clarify && viewer === "RECIPIENT");
  const hasScopeConfirmation = Boolean(pending && item?.actions.accept && viewer === "RECIPIENT" && recipientMentor && scopeTopics.length > 0);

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
          if (!open && !confirmWithdraw && !confirmDecline && !confirmAccept) onClose();
        }}
      >
        <DialogContent
          className="mentor-invitation-viewer flex flex-col gap-0 p-0 overflow-hidden focus:outline-none"
          data-mode={isHistory ? "history" : "pending"}
          data-no-i18n
          showClose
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
                    {tab.dot ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-primary shrink-0"
                        aria-label={isVi ? "Có tin nhắn chờ phản hồi" : "Message awaiting reply"}
                      />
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

                  {awaitingMyReply && latestClarification ? (
                    <div
                      role="status"
                      data-testid="miv-conversation-reminder"
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.05] px-3.5 py-2.5 text-xs leading-5"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground">
                            {isVi
                              ? `${latestClarification.authorName} đã nhắn trong mục Trao đổi`
                              : `${latestClarification.authorName} sent a message in Conversation`}
                          </p>
                          <p className="truncate text-muted-foreground">
                            {latestClarification.body}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 border-primary/30 bg-background/90 px-2.5 text-xs text-foreground hover:bg-background"
                        onClick={() => {
                          setActiveTab("conversation");
                          document.getElementById("miv-tab-conversation")?.focus();
                        }}
                      >
                        {isVi ? "Xem & trả lời" : "View & reply"}
                      </Button>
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
                    {distinctTopics.length > 0 && <div className="miv-doc-meta-col sm:col-span-2">
                      <p className="miv-doc-label">{t("supervisor.sharedTopics")}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {distinctTopics.map(topic => (
                          <span
                            key={topic}
                            className="inline-flex items-center rounded-md border border-border/75 bg-muted/45 px-2 py-0.5 text-xs font-medium text-foreground/90"
                          >
                            {topic}
                          </span>
                        ))}
                      </div>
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
                    <MentorInvitationProjectDetails details={item.dossier.project.details} summary={rawSummary} showTitle={false} hideNeeds={hasScopeConfirmation} />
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
                    <section className="miv-doc-section">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="text-xs font-semibold text-foreground">{t("supervisor.teamOverviewTitle")}</h3>
                          <p className="text-xs text-muted-foreground">
                            {team.teamMemberCount} {t("supervisor.members")}
                            {showConsentDetails && <> · {sharedProfileCount} {t("supervisor.teamSharedCount")}</>}
                          </p>
                          {team.teamOverviewNote && <p className="pt-1 text-xs leading-5 text-foreground/90 whitespace-pre-wrap">{team.teamOverviewNote}</p>}
                        </div>
                        <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => {
                          setActiveTab("profile");
                          document.getElementById("miv-tab-profile")?.focus();
                        }}>
                          {t("supervisor.viewTeamProfile")}
                        </Button>
                      </div>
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

{hasScopeConfirmation ? (() => {
                      const answeredCount = scopeTopics.filter(topic => Boolean(scopeResponses[topic.id])).length;
                      const allAnswered = answeredCount === scopeTopics.length;
                      const allSupported = scopeTopics.every(topic => scopeResponses[topic.id] === "CAN_SUPPORT");
                      return (
                      <section ref={scopeSectionRef} className="space-y-3 border-t border-border/70 pt-5 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-foreground">
                                {t("supervisor.scopeConfirmTitle")}
                              </h3>
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                                  allAnswered
                                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                    : "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                }`}
                              >
                                {isVi ? `Đã chọn ${answeredCount}/${scopeTopics.length}` : `${answeredCount}/${scopeTopics.length} selected`}
                              </span>
                            </div>
                            <p className="text-xs leading-5 text-muted-foreground">
                              {t("supervisor.scopeConfirmSubtitle")}
                            </p>
                          </div>
                          {scopeTopics.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className={`h-8 shrink-0 gap-1.5 px-3 text-xs font-medium shadow-xs ${
                                allSupported
                                  ? "border-border bg-muted/60 text-foreground hover:bg-muted"
                                  : "border-primary/35 bg-primary/[0.04] text-primary hover:bg-primary/10 hover:text-primary"
                              }`}
                              onClick={() =>
                                setScopeResponses(
                                  allSupported
                                    ? {}
                                    : Object.fromEntries(scopeTopics.map(topic => [topic.id, "CAN_SUPPORT" as const])),
                                )
                              }
                            >
                              <CheckCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {allSupported
                                  ? (isVi ? "Bỏ chọn nhanh" : "Clear all")
                                  : (isVi ? "Có thể hỗ trợ tất cả" : "Can support all")}
                              </span>
                            </Button>
                          )}
                        </div>
                        <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-card/60">
                          {scopeTopics.map(topic => {
                            const current = scopeResponses[topic.id];
                            return (
                              <div
                                key={topic.id}
                                className="flex flex-col justify-between gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center"
                              >
                                <span className="min-w-0 flex-1 text-xs font-medium text-foreground">
                                  {topic.title}
                                  {topic.description && topic.description !== topic.title && <span className="mt-1 block font-normal leading-5 text-muted-foreground">{topic.description}</span>}
                                </span>
                                <div
                                  role="group"
                                  aria-label={topic.title}
                                  className="inline-flex shrink-0 flex-wrap items-center gap-1 rounded-lg border border-border/70 bg-muted/55 p-1"
                                >
                                  {(
                                    [
                                      {
                                        value: "CAN_SUPPORT",
                                        vi: "Có thể hỗ trợ",
                                        en: "Can support",
                                        Icon: Check,
                                        activeClass: "border-emerald-600 bg-emerald-600 text-white shadow-xs dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950",
                                        idleHoverClass: "hover:border-emerald-500/45 hover:text-emerald-700 dark:hover:text-emerald-300",
                                        iconIdleClass: "text-emerald-600/80 dark:text-emerald-400/80",
                                      },
                                      {
                                        value: "NEEDS_DISCUSSION",
                                        vi: "Cần trao đổi thêm",
                                        en: "Needs discussion",
                                        Icon: MessageCircle,
                                        activeClass: "border-amber-500/70 bg-amber-500/15 text-amber-900 shadow-xs dark:border-amber-400/60 dark:bg-amber-500/20 dark:text-amber-200",
                                        idleHoverClass: "hover:border-amber-500/45 hover:text-amber-800 dark:hover:text-amber-300",
                                        iconIdleClass: "text-amber-600/80 dark:text-amber-400/80",
                                      },
                                      {
                                        value: "OUTSIDE_SCOPE",
                                        vi: "Ngoài phạm vi",
                                        en: "Outside scope",
                                        Icon: MinusCircle,
                                        activeClass: "border-slate-600 bg-slate-700 text-white shadow-xs dark:border-slate-300 dark:bg-slate-200 dark:text-slate-950",
                                        idleHoverClass: "hover:border-foreground/30 hover:text-foreground",
                                        iconIdleClass: "text-muted-foreground",
                                      },
                                    ] as const
                                  ).map(({ value, vi, en, Icon, activeClass, idleHoverClass, iconIdleClass }) => {
                                    const selected = current === value;
                                    const rowAnswered = Boolean(current);
                                    return (
                                      <button
                                        key={value}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() =>
                                          setScopeResponses(prev => {
                                            if (prev[topic.id] === value) {
                                              const next = { ...prev };
                                              delete next[topic.id];
                                              return next;
                                            }
                                            return { ...prev, [topic.id]: value };
                                          })
                                        }
                                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] ${
                                          selected
                                            ? activeClass
                                            : rowAnswered
                                              ? `border-transparent bg-transparent text-muted-foreground hover:bg-background/85 ${idleHoverClass}`
                                              : `border-border/80 bg-background text-foreground/85 shadow-[0_1px_1.5px_rgba(15,23,32,0.05)] hover:bg-background ${idleHoverClass}`
                                        }`}
                                      >
                                        <Icon
                                          className={`h-3 w-3 shrink-0 ${selected ? "opacity-100" : iconIdleClass}`}
                                          aria-hidden="true"
                                        />
                                        <span>{isVi ? vi : en}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                      );
                    })() : null}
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
          </div>

          <footer className="mentor-invitation-viewer-footer">
            <Button variant="outline" onClick={onClose}>
              {t("Close")}
            </Button>

            {!query.isError &&
              pending &&
              viewer === "SENDER" &&
              item?.actions.cancel ? (
              <Button
                variant="outline"
                className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                disabled={query.isFetching}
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
                {item?.actions.decline ? (
                  <Button
                    variant="outline"
                    className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                    disabled={query.isFetching}
                    onClick={() => setConfirmDecline(true)}
                  >
                    {t("Decline")}
                  </Button>
                ) : null}
                {item?.actions.accept ? (
                  <Button
                    disabled={query.isFetching}
                    onClick={() => {
                      setReviewAfterConflict(false);
                      setConfirmAccept(true);
                    }}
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

      {item && pending && viewer === "RECIPIENT" && item.actions.decline ? (
        <DeclineInvitationDialog
          item={item}
          open={confirmDecline}
          onOpenChange={setConfirmDecline}
          onDeclined={updated => {
            if (updated?.kind === "REQUEST") cache.setQueryData(key, updated);
          }}
        />
      ) : null}

      {item && pending && viewer === "RECIPIENT" && item.actions.accept ? (
        <AcceptInvitationDialog
          key={activeRequestId}
          item={item}
          open={confirmAccept}
          onOpenChange={setConfirmAccept}
          onReturnToScope={() => {
            setConfirmAccept(false);
            setActiveTab("overview");
            requestAnimationFrame(() => {
              scopeSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
            });
          }}
          onConflict={() => {
            setConfirmAccept(false);
            setReviewAfterConflict(true);
            setActiveTab("overview");
            setScopeResponses({});
            if (bodyRef.current) bodyRef.current.scrollTop = 0;
            void query.refetch();
          }}
          needConfirmations={needConfirmations}
          totalScopeTopics={hasScopeConfirmation ? scopeTopics.length : 0}
          onAccepted={updated => {
            if (updated?.kind === "REQUEST") cache.setQueryData(key, updated);
          }}
        />
      ) : null}
    </>
  );
}
