import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Clock3,
  GraduationCap,
  Info,
  RefreshCw,
  ShieldCheck,
  User,
} from "lucide-react";
import type {
  MentorshipRequest,
  NeedScopeConfirmation,
  NeedScopeConfirmationResponse,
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
import { InvitationDossierView } from "./invitation-dossier-view";
import { mentorshipError } from "./mentoring-preferences";
import { MentorPolicySummary } from "./mentor-access-workspace";
import {
  MentorshipClarificationPanel,
  MentorshipCounterProposalDialog,
  MentorshipRevisionHistory,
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
  roleLabel,
} from "./mentorship-dossier-helpers";
import { MentorshipDossierOverview } from "./mentorship-dossier-overview";
import { MentorshipDossierHistory } from "./mentorship-dossier-history";
import "../mentorship-invitation-viewer.css";

/** All viewers fetch the same authorized snapshot. Only server-derived actions can mutate it. */
export function MentorshipInvitationViewer(props: {
  projectId: string;
  requestId: string;
  currentProjectId?: string;
  defaultMode?: "pending" | "history";
  onClose: () => void;
}) {
  const userId = useAuthStore(state => state.user?.id);
  return <InvitationViewer key={`${userId}:${props.projectId}:${props.requestId}`} {...props} />;
}

type DossierTab = "overview" | "history";

function InvitationViewer({
  projectId,
  requestId,
  currentProjectId,
  defaultMode = "pending",
  onClose,
}: {
  projectId: string;
  requestId: string;
  currentProjectId?: string;
  defaultMode?: "pending" | "history";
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
  const [activeTab, setActiveTab] = useState<DossierTab>("overview");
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
  });

  const item = query.data;
  const viewer = item ? mentorshipViewer(item, userId) : "TEAM";
  const pending = item?.status === "PENDING";
  const isHistory = item ? !pending : defaultMode === "history";

  const scopeTopics: Array<{ id: string; title: string }> = [
    ...(item?.project?.supportTypes ?? []).map(st => ({
      id: `support-${st.toLowerCase()}`,
      title: formatSupportLabel(st, language, t),
    })),
    ...(item?.dossier?.expectations.supportAreas ?? [])
      .filter(st => !(item?.project?.supportTypes ?? []).includes(st as never))
      .map(st => ({
        id: `support-${st.toLowerCase()}`,
        title: formatSupportLabel(st, language, t),
      })),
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
    item?.dossier?.project.title || item?.project?.title || t("Research project");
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

  // Single concise Level-3 metadata line in header
  const headerMetaParts: string[] = [];
  if (teamMemberCount) {
    headerMetaParts.push(`${teamMemberCount} ${t("supervisor.members")}`);
  }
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

  // Strictly TWO top-level tabs for historical dossier records: Overview & History
  const timelineCount = item?.timeline?.length ?? 0;
  const dossierTabs: Array<{ id: DossierTab; label: string; count?: number }> = [
    { id: "overview", label: t("dossier.tabOverview") },
    {
      id: "history",
      label: t("dossier.tabHistory"),
      count: timelineCount > 0 ? timelineCount : undefined,
    },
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
  };

  const handleInspectOriginalAgreement = () => {
    setActiveTab("history");
    setAgreementExpanded(true);
  };

  const pendingStatusBadgeClass =
    item?.status === "PENDING"
      ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
      : "border-border bg-muted text-muted-foreground";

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
          {isHistory ? (
            <DialogHeader className="mentor-invitation-viewer-header mentor-invitation-viewer-header--tabbed text-left sm:text-left">
              <p className="miv-eyebrow">{t("dossier.eyebrow")}</p>
              <DialogTitle className="miv-title">
                {item ? projectTitle : t("Loading…")}
              </DialogTitle>
              <DialogDescription asChild>
                <div className="miv-header-meta">
                  {item && headerStatus ? (
                    <>
                      <span className={`miv-status-pill miv-status-pill--${headerStatus.tone}`}>
                        <span className="miv-status-dot" aria-hidden="true" />
                        <span>{headerStatus.label}</span>
                      </span>
                      {headerMetaParts.length > 0 ? (
                        <span className="tabular-nums">{headerMetaParts.join(" · ")}</span>
                      ) : null}
                    </>
                  ) : (
                    <span>{t("Loading…")}</span>
                  )}
                </div>
              </DialogDescription>

              {item ? (
                <div
                  className="miv-tabs"
                  role="tablist"
                  aria-label={t("dossier.eyebrow")}
                >
                  {dossierTabs.map((tab, idx) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        id={`miv-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-controls={`miv-panel-${tab.id}`}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setActiveTab(tab.id)}
                        onKeyDown={e => handleTabKeyDown(e, idx)}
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
                    );
                  })}
                </div>
              ) : null}
            </DialogHeader>
          ) : (
            <DialogHeader className="mentor-invitation-viewer-header">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>{pendingDialogTitle}</DialogTitle>
                {item?.proposalVersion && item.proposalVersion > 1 ? (
                  <Badge variant="secondary" className="h-6 px-2 text-xs font-semibold">
                    v{item.proposalVersion}
                  </Badge>
                ) : null}
                {item ? (
                  <Badge
                    variant="outline"
                    className={`h-6 gap-1.5 px-2.5 text-xs font-semibold ${pendingStatusBadgeClass}`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                    <span>{t(item.status)}</span>
                  </Badge>
                ) : null}
              </div>
              <DialogDescription>{t("supervisor.snapshotDescription")}</DialogDescription>
            </DialogHeader>
          )}

          <div
            ref={bodyRef}
            className="mentor-invitation-viewer-body"
            role="region"
            aria-label={t("supervisor.invitationContent")}
            tabIndex={0}
          >
            {query.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t("Loading…")}
              </p>
            ) : query.isError ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>{t(mentorshipError(query.error))}</p>
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                  {t("Reload invitation")}
                </Button>
              </div>
            ) : item && isHistory ? (
              activeTab === "overview" ? (
                <div
                  id="miv-panel-overview"
                  role="tabpanel"
                  aria-labelledby="miv-tab-overview"
                >
                  <MentorshipDossierOverview
                    item={item}
                    t={t}
                    isVi={isVi}
                    isMentorActor={isMentorActor}
                    onInspectOriginalAgreement={handleInspectOriginalAgreement}
                  />
                </div>
              ) : (
                <div
                  id="miv-panel-history"
                  role="tabpanel"
                  aria-labelledby="miv-tab-history"
                >
                  <MentorshipDossierHistory
                    item={item}
                    t={t}
                    isVi={isVi}
                    agreementExpanded={agreementExpanded}
                    onToggleAgreement={() => setAgreementExpanded(prev => !prev)}
                    onSelectRevision={nextId => setActiveRequestId(nextId)}
                  />
                </div>
              )
            ) : item ? (
              /* Pending Invitation View — decision-making workflow preserved intact */
              <div className="space-y-4">
                <div className="miv-meta-grid">
                  <div className="miv-meta-item">
                    <span className="miv-meta-icon" aria-hidden="true">
                      <GraduationCap size={15} />
                    </span>
                    <div className="min-w-0">
                      <p className="miv-meta-label">
                        {isLecturerProposal
                          ? isVi
                            ? "Giảng viên đề nghị"
                            : "Proposing lecturer"
                          : t("supervisor.recipient")}
                      </p>
                      <Link
                        className="block truncate text-sm font-semibold text-primary hover:underline"
                        target="_blank"
                        rel="noopener noreferrer"
                        to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}
                      >
                        {item.mentorUser.fullName}
                      </Link>
                    </div>
                  </div>
                  <div className="miv-meta-item">
                    <span className="miv-meta-icon" aria-hidden="true">
                      <User size={15} />
                    </span>
                    <div className="min-w-0">
                      <p className="miv-meta-label">{t("dossier.proposedRole")}</p>
                      <p className="truncate text-sm font-semibold text-foreground">
                        {roleLabel(t, item.mentorRole)}
                      </p>
                    </div>
                  </div>
                  {item.createdAt ? (
                    <div className="miv-meta-item">
                      <span className="miv-meta-icon" aria-hidden="true">
                        <Calendar size={15} />
                      </span>
                      <div className="min-w-0">
                        <p className="miv-meta-label">{t("supervisor.sentOn")}</p>
                        <p className="text-sm font-medium tabular-nums text-foreground">
                          {formatDateTimeExact(item.createdAt)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>

                {blockedMsg && viewer === "RECIPIENT" ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{blockedMsg}</span>
                  </div>
                ) : null}

                {item.terms ? (
                  <section className="rounded-xl border border-primary/20 bg-primary/[0.03] p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                        <span>
                          {item.terms.proposalKind === "COUNTER_PROPOSAL"
                            ? isVi
                              ? "Điều kiện hợp tác đề xuất điều chỉnh"
                              : "Proposed revised collaboration terms"
                            : isVi
                              ? "Điều kiện đề nghị hướng dẫn chính thức"
                              : "Formal mentorship proposal terms"}
                        </span>
                      </span>
                      {item.terms.consentConfirmedAt ? (
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {isVi ? "Đã xác nhận đồng thuận:" : "Consent confirmed:"}{" "}
                          {formatDateTimeExact(item.terms.consentConfirmedAt)}
                        </span>
                      ) : null}
                    </div>

                    {item.terms.changeSummary ? (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-foreground">
                        <p className="font-semibold text-[11px] uppercase tracking-wide text-amber-900 dark:text-amber-200">
                          {isVi
                            ? "Nội dung điều chỉnh so với phiên bản trước"
                            : "Changes from previous version"}
                        </p>
                        <p className="mt-0.5">{item.terms.changeSummary}</p>
                      </div>
                    ) : null}

                    {item.terms.supportAreas.length > 0 ? (
                      <div className="space-y-1">
                        <p className="font-medium text-muted-foreground">
                          {t("dossier.supportScopeTitle")}:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {item.terms.supportAreas.map(area => (
                            <span
                              key={area}
                              className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
                            >
                              {formatSupportLabel(area, language, t)}
                            </span>
                          ))}
                        </div>
                      </div>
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
                          {isVi ? "Ghi chú đề xuất quyền truy cập: " : "Access note: "}
                        </strong>
                        {item.terms.requestedAccessNote}
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {item.legacyPreview && !item.dossier ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl border border-blue-500/20 bg-blue-500/[0.05] px-3.5 py-2.5 text-xs leading-5 text-muted-foreground"
                  >
                    <Info
                      size={14}
                      className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400"
                      aria-hidden="true"
                    />
                    <span>{t("supervisor.legacySnapshot")}</span>
                  </div>
                ) : null}

                <InvitationDossierView
                  dossier={item.dossier}
                  legacyProject={item.project}
                  legacySender={item.requestedBy}
                  legacyMessage={item.message}
                  attachments={item.attachments}
                  showAccessNotice={false}
                />

                {item.accessPolicy ? <MentorPolicySummary policy={item.accessPolicy} /> : null}
                <MentorshipRevisionHistory history={item.revisionHistory} />
                <MentorshipClarificationPanel item={item} />

                {viewer === "SENDER" ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300"
                  >
                    <Clock3 size={15} className="shrink-0" aria-hidden="true" />
                    <span>
                      {t(
                        item.direction === "PROJECT_TO_LECTURER"
                          ? "supervisor.waitingMentor"
                          : "supervisor.waitingTeam",
                      )}
                    </span>
                  </div>
                ) : null}

                {viewer === "RECIPIENT" && recipientMentor && scopeTopics.length > 0 ? (
                  <section className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-foreground">
                        {isVi
                          ? "Xác nhận phạm vi hỗ trợ dự kiến (tùy chọn)"
                          : "Confirm intended support scope (optional)"}
                      </p>
                      <p className="text-[11.5px] text-muted-foreground">
                        {isVi
                          ? "Chọn riêng từng nội dung. Lựa chọn được lưu khi thầy/cô chấp nhận lời mời; có thể dùng trao đổi riêng bên trên để làm rõ trước. Không chọn không có nghĩa là từ chối hỗ trợ."
                          : "Choose each area separately. Choices are saved when you accept; use the private clarification above first if needed. Leaving an area unanswered does not mean declining support."}
                      </p>
                    </div>
                    <div className="space-y-2">
                      {scopeTopics.map(topic => {
                        const current = scopeResponses[topic.id];
                        return (
                          <div
                            key={topic.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-3 py-2"
                          >
                            <span className="font-medium text-foreground">{topic.title}</span>
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { value: "CAN_SUPPORT", vi: "Có thể hỗ trợ", en: "Can support" },
                                  {
                                    value: "NEEDS_DISCUSSION",
                                    vi: "Cần trao đổi thêm",
                                    en: "Needs discussion",
                                  },
                                  {
                                    value: "OUTSIDE_SCOPE",
                                    vi: "Ngoài phạm vi",
                                    en: "Outside scope",
                                  },
                                ] as const
                              ).map(opt => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  aria-pressed={current === opt.value}
                                  onClick={() =>
                                    setScopeResponses(prev => ({
                                      ...prev,
                                      [topic.id]: opt.value,
                                    }))
                                  }
                                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                    current === opt.value
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "border-border/75 bg-background text-muted-foreground hover:text-foreground"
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

                {viewer === "RECIPIENT" ? (
                  <div className="space-y-1 rounded-xl border border-primary/20 bg-primary/[0.04] p-3.5 text-xs leading-5">
                    <p className="font-semibold text-foreground">{t("supervisor.ifAccepted")}</p>
                    <p className="text-muted-foreground">
                      {t(recipientMentor ? "supervisor.acceptedAccess" : "supervisor.offerAccess")}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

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

          {confirmWithdraw && pending && viewer === "SENDER" && item?.actions.cancel ? (
            <div
              role="alertdialog"
              aria-labelledby="withdraw-confirm-title"
              className="mx-6 mb-3 rounded-xl border border-destructive/35 bg-destructive/[0.06] p-3.5 text-xs space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p id="withdraw-confirm-title" className="font-semibold text-foreground">
                    {t("supervisor.withdrawConfirmTitle")}
                    {item.direction === "PROJECT_TO_LECTURER" && item.mentorUser.fullName
                      ? ` (${item.mentorUser.fullName})`
                      : ""}
                  </p>
                  <p className="leading-5 text-muted-foreground">
                    {t("supervisor.withdrawConfirmBody")}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={mutation.isPending}
                  onClick={() => setConfirmWithdraw(false)}
                >
                  {t("supervisor.withdrawKeep")}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={mutation.isPending || query.isFetching}
                  onClick={() => void act("cancel")}
                >
                  {t("supervisor.withdrawConfirm")}
                </Button>
              </div>
            </div>
          ) : null}

          <footer className="mentor-invitation-viewer-footer">
            <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
              {t("Close")}
            </Button>

            {!query.isError &&
            pending &&
            viewer === "SENDER" &&
            item?.actions.cancel &&
            !confirmWithdraw ? (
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
    </>
  );
}
