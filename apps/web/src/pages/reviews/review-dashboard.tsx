import { useReviewPageNavigation } from "@/features/reviews/hooks/use-review-page-navigation";
import { isMentorReviewReady } from "@/features/reviews/mentor-follow-up-helpers";
import { buildMentorReviewsReturn, mentorWorkspaceDestination, readMentorReviewFilter, withMentorWorkReturn, type MentorReviewFilter } from "@/features/projects/utils/mentor-workspace-navigation";
import { useVerifiedLecturer } from "@/features/academic-profile/hooks/use-verified-lecturer";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, BookOpenCheck, Check, Clock3, FileCheck2, Inbox, Send, Shapes } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InlineLoader, PageSkeleton, SectionErrorState } from "@/components/loading";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useReviewCenter, useReviewRequestAction, type ReviewCenterItem } from "@/features/reviews";
import { useI18n } from "@/i18n";

type CenterTab = MentorReviewFilter;
const activeStatuses = new Set(["ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED"]);
const finalStatuses = new Set(["COMPLETED", "DECLINED", "CANCELLED", "EXPIRED"]);

function statusClass(status: string) {
  if (status === "COMPLETED") return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300";
  if (["DECLINED", "CANCELLED", "EXPIRED"].includes(status)) return "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300";
  if (["REQUESTED", "REVISION_REQUESTED"].includes(status)) return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300";
  return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300";
}

function artifactLabelKey(type?: string | null): string {
  if (!type) return "reviewTemplates.anyArtifact";
  const known = [
    "RESEARCH_PAPER",
    "LITERATURE_REVIEW",
    "RESEARCH_PROPOSAL",
    "METHODOLOGY",
    "SOFTWARE_RESEARCH_PROJECT",
    "MANUSCRIPT",
    "THESIS_CHAPTER",
    "THESIS_DRAFT",
    "GAP_ANALYSIS",
    "EVIDENCE_SYNTHESIS",
    "RESEARCH_PLAN",
    "GENERAL_REPORT",
  ];
  return known.includes(type) ? `reviewTemplates.artifact.${type}` : type.replaceAll("_", " ");
}

export function ReviewDashboardPage({ projectId }: { projectId?: string } = {}) {
  const { t, language } = useI18n();
  const navigation = useReviewPageNavigation();
  const embedded = navigation.embedded || Boolean(projectId);
  const Container = embedded ? "section" : "main";
  const [params, setParams] = useSearchParams();
  const [localTab, setLocalTab] = useState<CenterTab>("incoming");
  const tab = embedded ? readMentorReviewFilter(params) : localTab;
  const changeTab = (nextTab: CenterTab) => {
    if (!embedded) { setLocalTab(nextTab); return; }
    setParams(current => {
      const next = new URLSearchParams(current);
      if (nextTab === "incoming") next.delete("reviewFilter");
      else next.set("reviewFilter", nextTab);
      return next;
    });
  };
  const canReview = useVerifiedLecturer();
  const centerHref = (path: string) =>
    embedded ? withMentorWorkReturn(mentorWorkspaceDestination(path), buildMentorReviewsReturn(params, projectId)) : navigation.href(path);
  const query = useReviewCenter();
  const actions = useReviewRequestAction();
  const [declining, setDeclining] = useState<ReviewCenterItem>();
  const [declineReason, setDeclineReason] = useState("");
  const withdrawing = declining && declining.status !== "REQUESTED";
  const data = useMemo(() => {
    const incoming = query.data?.incoming ?? [];
    const sent = query.data?.sent ?? [];
    if (!projectId) return { incoming, sent };
    const inProject = (item: ReviewCenterItem) => item.artifact.projectId === projectId || item.artifact.projectUuid === projectId;
    return { incoming: incoming.filter(inProject), sent: sent.filter(inProject) };
  }, [query.data, projectId]);

  const items = useMemo(() => {
    if (tab === "incoming") return data.incoming.filter((item) => item.status === "REQUESTED");
    if (tab === "sent") return data.sent.filter((item) => !finalStatuses.has(item.status));
    if (tab === "progress") return data.incoming.filter((item) => activeStatuses.has(item.status));
    const byId = new Map([...data.incoming, ...data.sent].filter((item) => finalStatuses.has(item.status)).map((item) => [item.id, item]));
    return [...byId.values()];
  }, [data.incoming, data.sent, tab]);

  const counts = {
    incoming: data.incoming.filter((item) => item.status === "REQUESTED").length,
    sent: data.sent.filter((item) => !finalStatuses.has(item.status)).length,
    progress: data.incoming.filter((item) => activeStatuses.has(item.status)).length,
    completed: new Set([...data.incoming, ...data.sent].filter((item) => finalStatuses.has(item.status)).map((item) => item.id)).size,
  };

  if (query.isLoading) {
    return (
      <Container className={embedded ? "min-w-0 w-full" : "mx-auto max-w-6xl px-4 py-6"}>
        <PageSkeleton variant="review-center" embedded={embedded} label={t("loading.reviewCenter")} />
      </Container>
    );
  }
  if (query.error) {
    return (
      <Container className={embedded ? "min-w-0 w-full" : "mx-auto max-w-2xl px-4 py-12"}>
        <SectionErrorState
          error={query.error}
          title={t("reviewCenter.loadError")}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Container>
    );
  }

  async function accept(item: ReviewCenterItem) {
    const readyForFeedback = isMentorReviewReady(item);
    try {
      await actions.accept.mutateAsync(item.id);
      if (readyForFeedback) {
        navigation.navigate(centerHref(`/reviews/${encodeURIComponent(item.assignment.id)}`));
        return;
      }
      toast.success(t("reviewCenter.toast.accepted"));
      changeTab("progress");
    } catch {
      toast.error(t(readyForFeedback ? "mentorWorkspace.reviewResponseError" : "reviewCenter.toast.acceptError"));
    }
  }

  async function decline() {
    if (!declining) return;
    try {
      await actions.decline.mutateAsync({ id: declining.id, reason: declineReason || undefined });
      toast.success(t(withdrawing ? "reviewCenter.toast.withdrawn" : "reviewCenter.toast.declined"));
      setDeclining(undefined);
      setDeclineReason("");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      toast.error(message || t("reviewCenter.toast.declineError"));
    }
  }

  // Withdrawing is allowed after accepting, as long as no review round has been submitted.
  const canWithdraw = (item: ReviewCenterItem) =>
    item.origin !== "MENTOR_GUIDANCE" && !item.directMentorDelivery &&
    ["ACCEPTED", "IN_REVIEW"].includes(item.status) &&
    (!item.latestReview || (item.latestReview.status === "DRAFT" && item.latestReview.roundNumber === 1));

  return (
    <Container className={embedded ? "min-w-0 w-full space-y-6" : "mx-auto min-w-0 w-full max-w-6xl py-4 sm:py-8"} data-no-i18n>
      {embedded ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="grid gap-1 text-sm font-medium">
            <span>{t("mentorWorkspace.reviewFilter")}</span>
            <select value={tab} onChange={event => changeTab(event.target.value as CenterTab)}
              className="min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="incoming">{t("mentorWorkspace.reviewAwaiting")} ({counts.incoming})</option>
              <option value="progress">{t("reviewCenter.tab.progress")} ({counts.progress})</option>
              <option value="completed">{t("mentorWorkspace.reviewHistory")} ({counts.completed})</option>
              <option value="sent">{t("reviewCenter.tab.sent")} ({counts.sent})</option>
            </select>
          </label>
          <Button asChild variant="ghost" size="sm">
            <Link to={centerHref("/review-templates")}><Shapes className="h-4 w-4" aria-hidden="true" />{t("reviewTemplates.title")}</Link>
          </Button>
        </div>
      ) : <header className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("reviewCenter.title")}</h1>
            {query.isFetching ? <InlineLoader label={t("loading.refreshing")} /> : null}
          </div>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">{t("reviewCenter.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canReview && !embedded ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/mentor-workspace">
                <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
                <span>{t("mentorWorkspace.title")}</span>
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to={centerHref("/review-templates")}>
              <Shapes className="h-4 w-4" aria-hidden="true" />
              <span>{t("reviewTemplates.title")}</span>
            </Link>
          </Button>
        </div>
      </header>}

      {!embedded && <nav
        className="flex w-full max-w-full gap-1 overflow-x-auto overscroll-x-contain border-b [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label={t("reviewCenter.title")}
      >
        {(
          [
            ["incoming", "reviewCenter.tab.incoming", Inbox],
            ["progress", "reviewCenter.tab.progress", Clock3],
            ["sent", "reviewCenter.tab.sent", Send],
            ["completed", "reviewCenter.tab.completed", FileCheck2],
          ] as const
        ).map(([value, labelKey, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => changeTab(value)}
            className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{t(labelKey)}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{counts[value]}</span>
          </button>
        ))}
      </nav>}

      {items.length ? (
        <div className="divide-y rounded-xl border bg-[hsl(var(--content-bg))] shadow-glass">
          {items.map((item) => (
            <article key={item.id} className="p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{t(artifactLabelKey(item.artifact.type))}</Badge>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusClass(isMentorReviewReady(item) ? "ACCEPTED" : item.status)}`}>
                      {t(isMentorReviewReady(item) ? "mentorLifecycle.readyForFeedback" : `reviewCenter.status.${item.status}`)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t("reviewCenter.revision", { version: item.artifact.revisionNumber })}
                    </span>
                  </div>
                  <h2 className="mt-2.5 text-base font-semibold text-foreground">{item.artifact.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {!projectId && item.artifact.projectTitle && <>{item.artifact.projectTitle} · </>}
                    {tab === "sent" || data.sent.some(sent => sent.id === item.id)
                      ? t("reviewCenter.reviewerLabel", { name: item.reviewer.fullName })
                      : t("reviewCenter.requesterLabel", { name: item.requester.fullName })}
                    {item.dueAt
                      ? ` · ${t("reviewCenter.dueLabel", { date: new Date(item.dueAt).toLocaleDateString(language) })}`
                      : ""}
                  </p>
                  {item.message ? (
                    <p className="mt-2.5 max-w-3xl text-sm leading-6 text-muted-foreground">{item.message}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {canReview && tab === "incoming" && item.status === "REQUESTED" ? (
                    <>
                      <Button asChild variant="ghost" size="sm"><Link to={centerHref(`/review-requests/${encodeURIComponent(item.id)}`)}>{t("reviewCenter.viewDetails")}</Link></Button>
                      {item.origin !== "MENTOR_GUIDANCE" && !item.directMentorDelivery && (
                        <Button variant="outline" size="sm" onClick={() => setDeclining(item)}>
                          {t("reviewCenter.decline")}
                        </Button>
                      )}
                      <Button size="sm" onClick={() => accept(item)} disabled={actions.accept.isPending}>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>{t(isMentorReviewReady(item) ? "mentorLifecycle.startFeedback" : "reviewCenter.accept")}</span>
                      </Button>
                    </>
                  ) : canReview && tab !== "sent" && activeStatuses.has(item.status) && item.status !== "REVISION_REQUESTED" ? (
                    <>
                      {canWithdraw(item) ? (
                        <Button variant="outline" size="sm" onClick={() => setDeclining(item)}>
                          {t("reviewCenter.withdraw")}
                        </Button>
                      ) : null}
                      <Button asChild variant="outline" size="sm">
                        <Link to={centerHref(`/review-requests/${encodeURIComponent(item.id)}`)}>
                          <span>{t("reviewCenter.viewDetails")}</span>
                        </Link>
                      </Button>
                      <Button asChild size="sm">
                        <Link to={centerHref(`/reviews/${encodeURIComponent(item.assignment.id)}`)}>
                          <span>
                            {t(item.latestReview?.status === "DRAFT" ? "reviewCenter.continueReview" : isMentorReviewReady(item) ? "mentorLifecycle.startFeedback" : "reviewCenter.startReview")}
                          </span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </Button>
                    </>
                  ) : (
                    <Button asChild variant="outline" size="sm">
                      <Link to={centerHref(`/review-requests/${encodeURIComponent(item.id)}`)}>
                        <span>{t("reviewCenter.viewDetails")}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed bg-card/60 p-10 text-center">
          <Inbox className="mx-auto h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-foreground">
            {t(`reviewCenter.empty.${tab}`)}
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {t(tab === "incoming" ? "reviewCenter.empty.incomingHint" : "reviewCenter.empty.defaultHint")}
          </p>
        </div>
      )}

      <Dialog open={Boolean(declining)} onOpenChange={(value) => { if (!value) setDeclining(undefined); }}>
        <DialogContent data-no-i18n>
          <DialogHeader>
            <DialogTitle>
              {t(
                withdrawing
                  ? "reviewCenter.dialog.withdrawTitle"
                  : "reviewCenter.dialog.declineTitle",
              )}
            </DialogTitle>
            <DialogDescription>{t("reviewCenter.dialog.description")}</DialogDescription>
          </DialogHeader>
          <label className="text-sm font-medium">
            {t("reviewCenter.dialog.reasonLabel")}
            <textarea
              value={declineReason}
              onChange={(event) => setDeclineReason(event.target.value)}
              maxLength={2000}
              className="mt-2 min-h-28 w-full rounded-md border bg-background px-3 py-2 text-sm"
              placeholder={t("reviewCenter.dialog.reasonPlaceholder")}
            />
          </label>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeclining(undefined)}>
              {t("reviewCenter.dialog.keep")}
            </Button>
            <Button variant="destructive" onClick={decline} disabled={actions.decline.isPending}>
              {t(
                withdrawing
                  ? "reviewCenter.dialog.confirmWithdraw"
                  : "reviewCenter.dialog.confirmDecline",
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Container>
  );
}
