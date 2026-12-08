import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowRight, CheckCircle2, ClipboardList, Clock3, FileText, Lightbulb, ListChecks, MessageSquare, Search, SlidersHorizontal, X } from "lucide-react";
import type { MentorWorkItem, MentorWorkQuery, MentorWorkStatus, MentorWorkspaceData } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import "../mentor-workspace.css";
import { mentorWorkspaceDestination, withMentorWorkReturn } from "../utils/mentor-workspace-navigation";

export const mentorKindKeys = {
  TASK: "task",
  MANUSCRIPT_REVIEW: "manuscriptReview",
  PROPOSAL_REVIEW: "proposalReview",
  MENTOR_QUESTION: "mentorQuestion",
} as const;

const STATUS_GROUP_ORDER: readonly MentorWorkStatus[] = ["BLOCKED", "IN_PROGRESS", "TODO", "WAITING", "DONE"];

export function MentorQueueLoading() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t("mentorWorkspace.loading")} className="mentor-queue-loading">
      {[1, 2, 3].map(n => (
        <Skeleton key={n} className="h-[74px] w-full rounded-lg" />
      ))}
    </div>
  );
}

function formatDateShort(iso: string, language: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(language === "vi" ? "vi-VN" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateTimeShort(iso: string, language: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(language === "vi" ? "vi-VN" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  });
}

function isReviewKind(kind: MentorWorkItem["kind"]): boolean {
  return kind === "MANUSCRIPT_REVIEW" || kind === "PROPOSAL_REVIEW";
}

type WorkVisualTone = "progress" | "proposal" | "question" | "review" | "task";

function resolveWorkVisual(item: MentorWorkItem): { Icon: typeof ClipboardList; tone: WorkVisualTone } {
  if (item.guidanceType === "CHECK_IN") return { Icon: ClipboardList, tone: "progress" };
  if (item.guidanceType === "SUGGESTION") return { Icon: Lightbulb, tone: "proposal" };
  if (isReviewKind(item.kind)) return { Icon: FileText, tone: "review" };
  if (item.kind === "MENTOR_QUESTION") return { Icon: MessageSquare, tone: "question" };
  return { Icon: ListChecks, tone: "task" };
}

function extractWorkExcerpt(item: MentorWorkItem, formattedTitle: string): string | null {
  const raw = item.description?.trim();
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n+/)
    .map(line => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!lines.length) return null;

  const normalizedRawTitle = item.title.trim().toLocaleLowerCase();
  const normalizedFormattedTitle = formattedTitle.trim().toLocaleLowerCase();
  const firstLower = lines[0]!.toLocaleLowerCase();
  const contentLines =
    firstLower === normalizedRawTitle || firstLower === normalizedFormattedTitle
      ? lines.slice(1)
      : lines;

  if (!contentLines.length) return null;
  return contentLines.join(" · ");
}

function formatWorkTitle(item: MentorWorkItem, t: (k: string, v?: Record<string, string | number>) => string, language: string): { title: string; embeddedKind: boolean } {
  const rawTitle = item.title.trim();
  if (!isReviewKind(item.kind)) {
    return { title: rawTitle, embeddedKind: false };
  }
  const kindLabel = t(`mentorWorkspace.${mentorKindKeys[item.kind]}`);
  const sameAsProject = rawTitle.toLocaleLowerCase() === item.projectTitle.trim().toLocaleLowerCase();
  const alreadyPrefixed = rawTitle.toLocaleLowerCase().startsWith(kindLabel.toLocaleLowerCase());
  if (sameAsProject && !alreadyPrefixed) {
    return {
      title: language === "vi" ? `${kindLabel} ${rawTitle}` : `${kindLabel}: ${rawTitle}`,
      embeddedKind: true,
    };
  }
  return { title: rawTitle, embeddedKind: alreadyPrefixed };
}

function formatDeadline(item: MentorWorkItem, language: string, t: (k: string, v?: Record<string, string | number>) => string): { label: string; title: string; overdue: boolean } | null {
  if (!item.dueAt) return null;
  const due = new Date(item.dueAt);
  if (Number.isNaN(due.getTime())) return null;
  const dateText = formatDateShort(item.dueAt, language);
  const fullTitle = formatDateTimeShort(item.dueAt, language);
  if (item.overdue) {
    const diffDays = Math.floor((Date.now() - due.getTime()) / 86_400_000);
    return {
      label: diffDays >= 1 ? t("mentorWorkspace.overdueDays", { days: diffDays }) : t("mentorWorkspace.overdue"),
      title: fullTitle,
      overdue: true,
    };
  }
  return {
    label: t("mentorWorkspace.dueShort", { date: dateText }),
    title: fullTitle,
    overdue: false,
  };
}

export function resolveActionLabelKey(item: MentorWorkItem): string {
  if (isReviewKind(item.kind)) {
    if (item.status === "WAITING") return "mentorLifecycle.track";
    if (item.status === "DONE") return "mentorLifecycle.results";
    if (item.reviewContext?.requestStatus === "REQUESTED") return "mentorWorkspace.action.VIEW_REQUEST";
    if (item.status === "IN_PROGRESS") return "mentorWorkspace.action.CONTINUE_REVIEW";
    if (item.needsAction && (item.reviewContext?.requestStatus === "RESUBMITTED" || (item.roundNumber ?? 1) > 1)) {
      return "mentorLifecycle.reviewRevision";
    }
    if (item.needsAction) {
      return item.kind === "PROPOSAL_REVIEW" ? "mentorWorkspace.action.START_PROPOSAL_REVIEW" : "mentorWorkspace.action.START_REVIEW";
    }
    return "mentorLifecycle.results";
  }
  if (item.kind === "MENTOR_QUESTION") {
    return item.needsAction ? "mentorWorkspace.action.REPLY" : "mentorWorkspace.action.VIEW_DISCUSSION";
  }
  if (item.accessIssue && item.canContactTeam) return "mentorWorkspace.contactTeam";
  if (item.accessIssue) return "mentorWorkspace.action.VIEW_BLOCKER";
  if (item.kind === "TASK" && item.href.startsWith("/submissions/")) return "mentorWorkspace.openManuscript";
  return "mentorWorkspace.action.VIEW_TASK";
}

function statusPillTone(status: MentorWorkStatus): string {
  switch (status) {
    case "IN_PROGRESS":
      return "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300";
    case "BLOCKED":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "WAITING":
      return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "DONE":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    default:
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

export function MentorWorkRows({
  items,
  groupBy = "none",
  projectOnly = false,
}: {
  items: MentorWorkItem[];
  groupBy?: "none" | "project" | "status";
  projectOnly?: boolean;
}) {
  const { t, language } = useI18n();
  const { pathname, search } = useLocation();
  const href = (path: string) =>
    pathname === "/mentor-workspace" ? withMentorWorkReturn(mentorWorkspaceDestination(path), `${pathname}${search}`) : path;

  const groups: Array<{ key: string; label?: string; rows: MentorWorkItem[] }> = [];
  if (groupBy === "status") {
    for (const statusKey of STATUS_GROUP_ORDER) {
      const matching = items.filter(item => item.status === statusKey);
      if (matching.length > 0) {
        groups.push({ key: statusKey, label: t(`mentorWorkspace.group.${statusKey}`), rows: matching });
      }
    }
  } else if (groupBy === "project") {
    const byProject = new Map<string, MentorWorkItem[]>();
    for (const item of items) {
      const bucket = byProject.get(item.projectId);
      if (bucket) bucket.push(item);
      else byProject.set(item.projectId, [item]);
    }
    for (const [projId, rows] of byProject.entries()) {
      groups.push({ key: projId, label: rows[0]!.projectTitle, rows });
    }
  } else {
    groups.push({ key: "all", rows: items });
  }

  return (
    <div className="mentor-work-groups">
      {groups.map(group => (
        <section key={group.key} className="mentor-work-group">
          {group.label ? (
            <h3 className="mentor-group-title">
              <span>{group.label}</span>
              <span className="mentor-group-count">({group.rows.length})</span>
            </h3>
          ) : null}
          <ul className="mentor-work-list">
            {group.rows.map(item => {
              const { title, embeddedKind } = formatWorkTitle(item, t, language);
              const { Icon: WorkKindIcon, tone: workTone } = resolveWorkVisual(item);
              const isProgressReport = item.guidanceType === "CHECK_IN";
              const deadline = formatDeadline(item, language, t);
              const review = item.reviewContext;
              const currentReview = review?.currentReview;
              const prevFeedback = review?.previousFeedback;
              const isExplicitPriority = item.prioritySource === "USER" && (item.priority === "URGENT" || item.priority === "HIGH");
              const showStatusBadge = groupBy !== "status";
              const kindLabel =
                item.guidanceType === "CHECK_IN"
                  ? t("mentorGuidance.progressReportLabel")
                  : item.guidanceType === "SUGGESTION"
                    ? t("mentorGuidance.taskProposalLabel")
                    : t(`mentorWorkspace.${mentorKindKeys[item.kind]}`);
              const showKindPill = !embeddedKind;
              const excerpt =
                isProgressReport || item.guidanceType === "SUGGESTION" || item.kind === "MENTOR_QUESTION"
                  ? extractWorkExcerpt(item, title)
                  : null;

              // Build concise secondary metadata tokens (never dump irrelevant fields)
              const metaTokens: Array<{ key: string; node: React.ReactNode }> = [];
              if (isReviewKind(item.kind)) {
                if (item.version !== null) {
                  metaTokens.push({ key: "version", node: <span>{t("mentorWorkspace.version", { version: item.version })}</span> });
                }
                if (item.roundNumber) {
                  metaTokens.push({ key: "round", node: <span>{t("mentorWorkspace.round", { round: item.roundNumber })}</span> });
                }
              } else if (item.kind === "TASK" && item.version !== null) {
                metaTokens.push({ key: "version", node: <span>{t("mentorWorkspace.version", { version: item.version })}</span> });
              }
              if (!projectOnly) {
                metaTokens.push({
                  key: "project",
                  node: (
                    <Link className="mentor-meta-project" to={href(`/projects/${encodeURIComponent(item.projectId)}?tab=tasks`)}>
                      {item.projectTitle}
                    </Link>
                  ),
                });
              }
              if (item.sender) {
                const senderKey = item.kind === "MENTOR_QUESTION" ? "mentorWorkspace.sentBy" : "mentorWorkspace.requestedBy";
                metaTokens.push({ key: "sender", node: <span>{t(senderKey, { name: item.sender })}</span> });
              }
              const sentDate = item.sentAt ? formatDateTimeShort(item.sentAt, language) : "";
              if (sentDate) {
                metaTokens.push({
                  key: "sent",
                  node: (
                    <time className="tabular-nums" dateTime={item.sentAt}>
                      {t(item.kind === "TASK" ? "mentorWorkspace.workCreatedAt" : "mentorWorkspace.workSentAt", { date: sentDate })}
                    </time>
                  ),
                });
              }

              // Operational / feedback status line (strictly verified current vs previous feedback)
              const currentFeedbackText = (() => {
                if (!isReviewKind(item.kind)) return null;
                if (currentReview?.status === "SUBMITTED" && currentReview.submittedAt) {
                  return t("mentorWorkspace.feedbackSentRound", {
                    round: currentReview.roundNumber,
                    date: formatDateTimeShort(currentReview.submittedAt, language),
                  });
                }
                if (currentReview?.status === "DRAFT") {
                  return currentReview.updatedAt
                    ? `${t("mentorWorkspace.reviewDrafting")} · ${t("mentorWorkspace.reviewDraftSavedAt", { date: formatDateTimeShort(currentReview.updatedAt, language) })}`
                    : t("mentorWorkspace.reviewDrafting");
                }
                // Legacy fallback only when no reviewContext exists and the item itself is already submitted/waiting/done
                if (!review && item.submittedAt && (item.status === "WAITING" || item.status === "DONE")) {
                  return t("mentorWorkspace.feedbackSentAt", { date: formatDateTimeShort(item.submittedAt, language) });
                }
                return null;
              })();

              const hasOperationalLine = Boolean(
                currentFeedbackText ||
                prevFeedback ||
                (review?.unresolvedRevisionCount && review.unresolvedRevisionCount > 0) ||
                item.accessIssue ||
                item.blockedReason ||
                item.readOnly,
              );

              return (
                <li
                  key={item.id}
                  className="mentor-work-row"
                  data-status={item.status}
                  data-kind={workTone}
                  data-blocked={item.blocked ? "true" : undefined}
                >
                  <div className="mentor-work-row-lead">
                    <span className="mentor-work-row-icon" data-tone={workTone} aria-hidden="true">
                      <WorkKindIcon size={18} />
                    </span>

                    <div className="mentor-work-row-main">
                      <div className="mentor-work-row-title-line">
                        <Link className="mentor-row-title" to={href(item.href)}>
                          {title}
                        </Link>
                        {showKindPill ? (
                          <span className="mentor-work-kind-pill" data-tone={workTone}>
                            {kindLabel}
                          </span>
                        ) : null}
                        {item.overdue && (
                          <Badge variant="destructive" className="h-5 px-2 text-[11px] font-medium">
                            {t("mentorWorkspace.overdue")}
                          </Badge>
                        )}
                        {item.blocked && (
                          <Badge variant="destructive" className="h-5 px-2 text-[11px] font-medium">
                            {t("mentorWorkspace.blocked")}
                          </Badge>
                        )}
                        {isExplicitPriority && (
                          <span className="mentor-priority-pill" data-priority={item.priority}>
                            {t(`mentorWorkspace.priority.${item.priority}`)}
                          </span>
                        )}
                      </div>

                      {excerpt ? (
                        <p className={`mentor-work-row-excerpt${isProgressReport ? " is-progress" : ""}`}>
                          {excerpt}
                        </p>
                      ) : null}

                      <div className="mentor-work-row-meta">
                        {metaTokens.map((token, idx) => (
                          <span key={token.key} className="inline-flex items-center">
                            {idx > 0 ? <span className="mx-1.5 text-muted-foreground/50" aria-hidden="true">·</span> : null}
                            {token.node}
                          </span>
                        ))}
                      </div>

                      {hasOperationalLine ? (
                        <div className="mentor-work-row-context">
                          {currentFeedbackText ? (
                            <span className="mentor-context-note">{currentFeedbackText}</span>
                          ) : null}
                          {prevFeedback ? (
                            <Link className="mentor-context-link" to={href(prevFeedback.href)}>
                              {t("mentorWorkspace.previousFeedbackShort", {
                                round: prevFeedback.roundNumber,
                                date: formatDateTimeShort(prevFeedback.submittedAt, language),
                              })}
                            </Link>
                          ) : null}
                          {review?.unresolvedRevisionCount && review.unresolvedRevisionCount > 0 ? (
                            <span className="mentor-context-revisions">
                              {t("mentorWorkspace.unresolvedRevisions", { count: review.unresolvedRevisionCount })}
                            </span>
                          ) : null}
                          {item.accessIssue ? (
                            <span className="mentor-context-warning">
                              {t("mentorWorkspace.manuscriptNotShared")}
                            </span>
                          ) : null}
                          {!item.accessIssue && item.blockedReason ? (
                            <span className="mentor-context-warning">
                              {t("mentorWorkspace.blockedReasonPrefix", { reason: item.blockedReason })}
                            </span>
                          ) : null}
                          {item.readOnly ? (
                            <span className="mentor-context-muted">{t("mentorWorkspace.workReadOnly")}</span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="mentor-work-row-aside">
                    {deadline ? (
                      <time
                        dateTime={item.dueAt!}
                        title={deadline.title}
                        className={`mentor-row-deadline${deadline.overdue ? " is-overdue" : ""}`}
                      >
                        <Clock3 size={13} aria-hidden="true" />
                        <span>{deadline.label}</span>
                      </time>
                    ) : null}
                    {showStatusBadge ? (
                      <Badge variant="outline" className={`h-6 px-2.5 text-xs font-medium ${statusPillTone(item.status)}`}>
                        {t(`mentorWorkspace.status.${item.status}`)}
                      </Badge>
                    ) : null}
                    <Button
                      asChild
                      size="sm"
                      variant={item.needsAction ? "default" : "outline"}
                      className="h-9 shrink-0 gap-1.5 px-3.5 text-[13px] font-medium"
                    >
                      <Link to={href(item.href)}>
                        <span>{t(resolveActionLabelKey(item))}</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const WORK_TABS: Array<{ status: MentorWorkQuery["status"]; labelKey: string }> = [
  { status: "ACTIONABLE", labelKey: "mentorWorkspace.tab.actionable" },
  { status: "WAITING", labelKey: "mentorWorkspace.tab.waiting" },
  { status: "DONE", labelKey: "mentorWorkspace.tab.done" },
  { status: "ALL", labelKey: "mentorWorkspace.tab.all" },
];

export function MentorWorkQueue({
  data,
  query,
  onChange,
  loading,
  fetching,
  error,
  retry,
  projectOnly = false,
}: {
  data?: MentorWorkspaceData;
  query: MentorWorkQuery;
  onChange: (query: MentorWorkQuery) => void;
  loading: boolean;
  fetching: boolean;
  error: unknown;
  retry: () => void;
  projectOnly?: boolean;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const currentStatus = query.status ?? "ACTIONABLE";
  const groupParam = params.get("workGroup");
  const defaultGroup: "none" | "status" =
    currentStatus === "ACTIONABLE" || currentStatus === "ALL" ? "status" : "none";
  const groupBy: "none" | "project" | "status" =
    groupParam === "none"
      ? "none"
      : groupParam === "status"
        ? "status"
        : groupParam === "project" && !projectOnly
          ? "project"
          : defaultGroup;

  const setGroupBy = (value: "none" | "project" | "status") =>
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value === defaultGroup) next.delete("workGroup");
      else next.set("workGroup", value);
      return next;
    });

  const [filtersOpen, setFiltersOpen] = useState(false);

  const update = (patch: Partial<MentorWorkQuery>) => onChange({ ...query, ...patch, page: 1 });
  const isDetailedStatus = !["ACTIONABLE", "WAITING", "DONE", "ALL"].includes(currentStatus);
  const activeAdvancedCount =
    (query.projectId && !projectOnly ? 1 : 0) +
    (query.kind ? 1 : 0) +
    (isDetailedStatus ? 1 : 0);
  const hasActiveFilter = Boolean(query.q || activeAdvancedCount > 0 || currentStatus !== "ACTIONABLE" || (query.sort && query.sort !== "priority"));
  const showAdvancedBar = filtersOpen || isDetailedStatus || Boolean(query.kind) || Boolean(groupParam);
  const selectedProjectTitle = !error && !loading
    ? data?.projectOptions.find(project => project.id === query.projectId)?.title
    : undefined;

  return (
    <section className="mentor-queue" aria-label={t("mentorWorkspace.work")}>
      {/* Primary Non-Overlapping Status Tabs */}
      <div className="mentor-queue-tabs-row">
        <div className="mentor-work-tabs" role="tablist" aria-label={t("mentorWorkspace.statusFilter")}>
          {WORK_TABS.map(tab => {
            const active = currentStatus === tab.status;
            return (
              <button
                key={tab.status}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active || (!WORK_TABS.some(item => item.status === currentStatus) && tab === WORK_TABS[0]) ? 0 : -1}
                className="mentor-work-tab"
                data-active={active ? "true" : undefined}
                onClick={() => update({ status: tab.status })}
                onKeyDown={event => {
                  const index = WORK_TABS.indexOf(tab);
                  const next =
                    event.key === "ArrowRight"
                      ? (index + 1) % WORK_TABS.length
                      : event.key === "ArrowLeft"
                        ? (index + WORK_TABS.length - 1) % WORK_TABS.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? WORK_TABS.length - 1
                            : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="tab"]')[next]?.focus();
                  update({ status: WORK_TABS[next]!.status });
                }}
              >
                {t(tab.labelKey)}
                <span className="ml-1.5 tabular-nums text-muted-foreground">
                  {!error && !loading && data?.facets ? data.facets[tab.status!] : "—"}
                </span>
              </button>
            );
          })}
        </div>

        <p role="status" aria-live="polite" className="mentor-queue-statusline">
          {error
            ? ""
            : loading
              ? t("mentorWorkspace.loading")
              : data
                ? t("mentorWorkspace.resultCount", { count: data.meta.total })
                : ""}
          {fetching && !loading ? ` · ${t("mentorWorkspace.updating")}` : ""}
        </p>
      </div>

      {/* Compact Visible Search + Filter/Sort Bar */}
      <div className="mentor-queue-toolbar-bar">
        <div className="mentor-search mentor-search-compact">
          <Search size={15} className="mentor-search-icon" aria-hidden="true" />
          <Input
            type="search"
            className="h-9 pl-9 pr-8 text-xs sm:text-sm"
            aria-label={t(projectOnly ? "mentorWorkspace.searchProjectWork" : "mentorWorkspace.searchWork")}
            placeholder={t(projectOnly ? "mentorWorkspace.searchProjectWork" : "mentorWorkspace.searchWork")}
            value={query.q ?? ""}
            maxLength={160}
            onChange={e => update({ q: e.target.value })}
          />
          {query.q ? (
            <button
              type="button"
              className="mentor-search-clear"
              aria-label={t("mentorWorkspace.clearProjectSearch")}
              onClick={() => update({ q: "" })}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="mentor-queue-quick-actions">
          <Button
            type="button"
            size="sm"
            variant={showAdvancedBar ? "secondary" : "outline"}
            aria-expanded={showAdvancedBar}
            onClick={() => setFiltersOpen(open => !open)}
            className="h-9 gap-1.5 shrink-0 text-xs"
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t("mentorWorkspace.filtersToggle")}</span>
            {activeAdvancedCount > 0 ? (
              <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                {activeAdvancedCount}
              </Badge>
            ) : null}
          </Button>
          <select
            aria-label={t("mentorWorkspace.sort")}
            className="mentor-queue-sort-select"
            value={query.sort ?? "priority"}
            onChange={e => update({ sort: e.target.value as MentorWorkQuery["sort"] })}
          >
            <option value="priority">
              {t("mentorWorkspace.sort")}: {t("mentorWorkspace.prioritySort")}
            </option>
            <option value="deadline">
              {t("mentorWorkspace.sort")}: {t("mentorWorkspace.deadlineSort")}
            </option>
          </select>
          {hasActiveFilter ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 gap-1 shrink-0 px-2.5 text-xs"
              onClick={() => {
                onChange({ page: 1, status: "ACTIONABLE", sort: "priority" });
              }}
            >
              <X size={14} aria-hidden="true" />
              <span>{t("mentorWorkspace.clearFilters")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {!projectOnly && query.projectId ? (
        <div className="mentor-queue-project-scope" role="group" aria-label={t("mentorWorkspace.activeProjectFilter")}>
          <span>{t("mentorWorkspace.projectFilter")}: <strong>{selectedProjectTitle ?? t("mentorWorkspace.selectedProject")}</strong></span>
          <button type="button" aria-label={t("mentorWorkspace.removeProjectFilter")}
            onClick={() => update({ projectId: undefined })}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Advanced Filters (Work Type, Detailed Status, Group By, Global Project) */}
      {showAdvancedBar ? (
        <div className="mentor-queue-controls">
          {!projectOnly && (
            <select
              aria-label={t("mentorWorkspace.projectFilter")}
              value={query.projectId ?? ""}
              onChange={e => update({ projectId: e.target.value || undefined })}
            >
              <option value="">{t("mentorWorkspace.allProjects")}</option>
              {!error &&
                data?.projectOptions.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
            </select>
          )}
          <select
            aria-label={t("mentorWorkspace.kindFilter")}
            value={query.kind ?? ""}
            onChange={e => update({ kind: (e.target.value || undefined) as MentorWorkQuery["kind"] })}
          >
            <option value="">{t("mentorWorkspace.allKinds")}</option>
            <option value="REVIEW">{t("mentorWorkspace.reviewKinds")}</option>
            {Object.entries(mentorKindKeys).map(([value, key]) => (
              <option key={value} value={value}>
                {t(`mentorWorkspace.${key}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("mentorWorkspace.statusFilter")}
            value={currentStatus}
            onChange={e => update({ status: e.target.value as MentorWorkQuery["status"] })}
          >
            {["ACTIONABLE", "OVERDUE", "ALL", "TODO", "IN_PROGRESS", "BLOCKED", "WAITING", "DONE"].map(s => (
              <option key={s} value={s}>
                {t(`mentorWorkspace.status.${s}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("mentorWorkspace.group")}
            value={groupBy}
            onChange={e => setGroupBy(e.target.value as typeof groupBy)}
          >
            <option value="status">
              {t("mentorWorkspace.group")}: {t("mentorWorkspace.statusFilter")}
            </option>
            {!projectOnly && (
              <option value="project">
                {t("mentorWorkspace.group")}: {t("mentorWorkspace.projectFilter")}
              </option>
            )}
            <option value="none">
              {t("mentorWorkspace.group")}: {t("mentorWorkspace.noGroup")}
            </option>
          </select>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="mentor-queue-empty">
          <AlertCircle size={22} aria-hidden="true" />
          <p>{t("mentorWorkspace.loadError")}</p>
          <Button variant="outline" size="sm" onClick={retry}>
            {t("Try again")}
          </Button>
        </div>
      ) : loading ? (
        <MentorQueueLoading />
      ) : data?.items.length ? (
        <div aria-busy={fetching}>
          <MentorWorkRows items={data.items} groupBy={groupBy} projectOnly={projectOnly} />
        </div>
      ) : (
        <div className="mentor-queue-empty">
          <CheckCircle2 size={24} aria-hidden="true" />
          <h3>{query.q || activeAdvancedCount > 0 ? t("mentorWorkspace.emptySearch") : t(`mentorWorkspace.empty.${currentStatus}`)}</h3>
          {currentStatus === "ACTIONABLE" && !query.q && (data?.facets?.WAITING ?? 0) > 0 ? (
            <>
              <p>{t("mentorWorkspace.waitingHint", { count: data!.facets!.WAITING })}</p>
              <Button variant="outline" size="sm" onClick={() => update({ status: "WAITING" })}>
                {t("mentorWorkspace.viewWaiting")}
              </Button>
            </>
          ) : (
            <p>{t("mentorWorkspace.emptyWorkHint")}</p>
          )}
          {hasActiveFilter ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onChange({ page: 1, status: "ACTIONABLE", sort: "priority" });
              }}
            >
              {t("mentorWorkspace.clearFilters")}
            </Button>
          ) : null}
        </div>
      )}

      {!error && data && data.meta.totalPages > 1 && (
        <nav className="mentor-pagination" aria-label={t("mentorWorkspace.pagination")}>
          <Button
            size="sm"
            variant="outline"
            disabled={data.meta.page <= 1 || fetching}
            onClick={() => onChange({ ...query, page: data.meta.page - 1 })}
          >
            {t("Previous")}
          </Button>
          <span>{t("mentorWorkspace.pageCount", { page: data.meta.page, total: data.meta.totalPages })}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={data.meta.page >= data.meta.totalPages || fetching}
            onClick={() => onChange({ ...query, page: data.meta.page + 1 })}
          >
            {t("Next")}
          </Button>
        </nav>
      )}
      {groupBy !== "none" && data && data.meta.totalPages > 1 && (
        <p className="mentor-group-note">{t("mentorWorkspace.pageGroups")}</p>
      )}
    </section>
  );
}
