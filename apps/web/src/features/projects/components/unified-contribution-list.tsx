import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { contributionCategories, inferContributionCategoryFromRoles, type ResearchContributionRecord, type WorkContribution } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";
import { activityLabels } from "./contribution-activity";
import { ContributionArtifactReference } from "./contribution-artifact-link";
import { ContributionEditor, contributionStatusLabels, WorkDetail } from "./work-contributions";
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading, WorkspacePager } from "./workspace-common";

const states = ["RECORDED", "DRAFT", "SUBMITTED", "ACCEPTED", "SELF_RECORDED", "NEEDS_CHANGES", "DISPUTED"];
const emptyFilters = { q: "", category: "", state: "" };

export function UnifiedContributionList({ projectId, currentUserId, readOnly, mentorView = false }: {
  projectId: string; currentUserId: string; readOnly: boolean; mentorView?: boolean;
}) {
  const { t, language } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = params.get("contributionTab");
  const pending = tab === "pending";
  const mine = ["my", "evidence"].includes(tab ?? "");
  const recordId = params.get("contributionId");
  const creditRole = params.get("creditRole");
  const memberId = params.get("memberId") ?? "";
  const origin = params.get("contributionOrigin") ?? (tab === "declarations" && !mentorView ? "DECLARED" : "");
  const [filters, setFilters] = useState(emptyFilters);
  const search = useDebouncedValue(filters.q.trim(), 250);
  const [page, setPage] = useState(1);
  const [selectedActivity, setSelectedActivity] = useState<ResearchContributionRecord | null>(null);
  const [supplement, setSupplement] = useState<ResearchContributionRecord | null>(null);
  const [correction, setCorrection] = useState<WorkContribution | null>(null);
  const create = !readOnly && params.get("newContribution") === "1";
  const projectCode = encodeURIComponent(projectId);
  const dateFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const dateOnlyFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium" });

  const showPersonFilter = !pending && !mine;
  const query = {
    view: "WORK", includeProfiles: "false", page, pageSize: 20, q: search || undefined,
    mine: mine ? "true" : undefined, origin: origin || undefined,
    memberId: memberId || undefined, workCategory: filters.category || undefined,
    state: filters.state || undefined, role: creditRole || undefined,
    artifactKind: params.get("artifactKind") || undefined, artifactId: params.get("artifactId") || undefined,
  };
  const work = useWorkspaceResource(projectId, "research-contributions", () => contributionsApi.research(projectId, query), query, !pending);
  const contributorRoster = useWorkspaceResource(projectId, "research-contribution-people", () => contributionsApi.researchPeople(projectId), null, showPersonFilter);
  const pendingQuery = { filter: "PENDING", q: query.q, page, pageSize: 20, memberId: memberId || undefined };
  const needsReview = useWorkspaceResource(projectId, "work-contributions", () => contributionsApi.work(projectId, pendingQuery), pendingQuery, pending && !readOnly);
  const summary = useWorkspaceResource(projectId, "contribution-summary", () => contributionsApi.summary(projectId), null, !readOnly);
  const detail = useWorkspaceResource(projectId, "work-contribution-detail", () => contributionsApi.detail(projectId, recordId!), recordId, Boolean(recordId));
  const detailRecord = detail.isError ? undefined : detail.data;
  const linkedEdit = params.get("editContribution") === "1" && detailRecord?.canManage && detailRecord.status === "DRAFT" ? detailRecord : null;
  const activeEditor = !readOnly && (create || supplement || correction || linkedEdit);
  const data = pending ? needsReview : work;
  const people = contributorRoster.isError ? [] : contributorRoster.data ?? [];
  const loadingResults = data.isLoading || data.isPlaceholderData || filters.q.trim() !== search;
  const pendingCount = summary.isError ? 0 : summary.data?.pendingForViewer ?? 0;

  function changeParams(change: (next: URLSearchParams) => void, replace = false) {
    setParams(current => {
      const next = new URLSearchParams(current);
      change(next);
      return next;
    }, { replace });
  }

  function selectView(view: string) {
    setPage(1);
    changeParams(next => {
      next.set("contributionTab", view);
      ["memberId", "creditRole", "contributionOrigin", "contributionId", "editContribution", "artifactKind", "artifactId"].forEach(key => next.delete(key));
    });
  }

  function closeEditor(record?: WorkContribution) {
    setSupplement(null);
    setCorrection(null);
    changeParams(next => {
      next.delete("newContribution");
      next.delete("editContribution");
      if (record) next.set("contributionId", record.id);
    }, true);
  }

  function title(record: ResearchContributionRecord) {
    return record.title || t(record.type === "MENTOR_REVIEW_SUBMITTED" ? "researchContribution.versionReview"
      : record.type === "MENTOR_FEEDBACK_RECORDED" ? "researchContribution.academicFeedback"
      : record.sourceType === "CONTRIBUTION" ? "researchContribution.declaredWork" : activityLabels[record.category]);
  }

  function status(record: ResearchContributionRecord) {
    if (record.sourceType !== "CONTRIBUTION") return t("contributionFlow.recorded");
    if (record.independentlyAcknowledged) return t("contributionFlow.independent");
    if (record.participantAcknowledged && ["ACCEPTED", "SUBMITTED", "SELF_RECORDED"].includes(record.status)) return t("contributionFlow.participant");
    if (record.status === "ACCEPTED") return t("contributionFlow.declared");
    return t(contributionStatusLabels[record.status] ?? "contributionFlow.declared");
  }

  function statusTone(record: ResearchContributionRecord): string {
    if (record.sourceType !== "CONTRIBUTION") return "recorded";
    if (record.status === "DISPUTED" || record.status === "NEEDS_CHANGES") return "attention";
    if (record.independentlyAcknowledged || record.status === "ACCEPTED") return "confirmed";
    if (record.status === "SUBMITTED") return "pending";
    return "declared";
  }

  function row(key: string, label: string, meta: string, state: string, onOpen: () => void, tone = "recorded") {
    return <li key={key}>
      <button type="button" className="contribution-feed-row" onClick={onOpen}>
        <span className="min-w-0"><strong>{label}</strong><small>{meta}</small></span>
        <span className="contribution-feed-state"><span className={`contribution-status-pill contribution-status-pill--${tone}`}>{state}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" /></span>
      </button>
    </li>;
  }

  const openDeclaration = (id: string) => changeParams(next => next.set("contributionId", id));
  const editorActorId = work.data?.currentActorId ?? needsReview.data?.currentActorId ?? currentUserId;
  const activityTitle = selectedActivity && title(selectedActivity);
  const dialogOpen = Boolean(!activeEditor && (recordId || selectedActivity));
  const dismissDetail = async () => {
    if (!await canLeaveWorkspace()) return;
    setSelectedActivity(null);
    changeParams(next => { next.delete("contributionId"); next.delete("editContribution"); }, true);
  };

  return <section className="contribution-feed space-y-4" data-no-i18n>
    {!pending && pendingCount > 0 && <div className="flex flex-wrap items-center justify-between gap-x-3 border-b pb-2">
      <p className="text-sm font-medium">{t("contributionFlow.pendingNotice", { count: pendingCount })}</p>
      <Button type="button" variant="ghost" size="sm" className="px-2 text-primary" onClick={() => selectView("pending")}>{t("contributionFlow.reviewQueue")}</Button>
    </div>}
    <nav className="contribution-feed-views" aria-label={t("contributionFlow.views")}>
      <button type="button" aria-current={!mine && !pending ? "page" : undefined} onClick={() => selectView("work")}>{t("All")}</button>
      <button type="button" aria-current={mine ? "page" : undefined} onClick={() => selectView("my")}>{t("contributionFlow.mine")}</button>
      {!readOnly && <button type="button" aria-current={pending ? "page" : undefined} onClick={() => selectView("pending")}>{t("contributionFlow.pending")}{pendingCount > 0 ? " (" + pendingCount + ")" : ""}</button>}
      {!pending && !mentorView && (
        <button
          type="button"
          className="ml-auto text-xs"
          aria-pressed={origin === "DECLARED"}
          onClick={() => {
            setPage(1);
            changeParams(next => {
              next.set("contributionTab", mine ? "my" : "work");
              if (origin === "DECLARED") next.delete("contributionOrigin");
              else next.set("contributionOrigin", "DECLARED");
            });
          }}
        >
          {t("contributionFlow.declarationsOnly")}
        </button>
      )}
      {mentorView && !readOnly && <Button type="button" size="sm" onClick={() => changeParams(next => next.set("newContribution", "1"))}>{t("contributionFlow.create")}</Button>}
    </nav>
    <div className="contribution-feed-filters">
      <label className="contribution-feed-search">{t("Search contributions")}<input type="search" maxLength={200} value={filters.q} onChange={e => { setFilters({ ...filters, q: e.target.value }); setPage(1); }} /></label>
      {showPersonFilter && <label>{t("contributionFlow.person")}
        <select value={memberId} aria-busy={contributorRoster.isLoading} onChange={event => {
          const selected = event.target.value;
          setPage(1);
          changeParams(next => {
            if (selected) next.set("memberId", selected);
            else next.delete("memberId");
          });
        }}>
          <option value="">{t(contributorRoster.isLoading ? "contributionFlow.loadingPeople" : "All")}</option>
          {memberId && !people.some(person => person.id === memberId) && <option value={memberId}>{t("Current selection")}</option>}
          {people.map(person => <option key={person.id} value={person.id}>
            {person.formerMember ? t("contributionFlow.formerPerson", { name: person.name }) : person.name}
          </option>)}
        </select>
      </label>}
      {showPersonFilter && contributorRoster.isError && (
        <Button type="button" variant="ghost" size="sm" className="self-end" onClick={() => void contributorRoster.refetch()}>{t("contributionFlow.retryPeople")}</Button>
      )}
      {!pending && <label>{t("contributionFlow.workType")}<select value={filters.category} onChange={e => { setFilters({ ...filters, category: e.target.value }); setPage(1); }}>
        <option value="">{t("All")}</option>{contributionCategories.map(category => <option key={category} value={category}>{t(CONTRIBUTION_CATEGORY_META[category].title)}</option>)}
      </select></label>}
      {!pending && <label>{t("Status")}<select value={filters.state} onChange={e => { setFilters({ ...filters, state: e.target.value }); setPage(1); }}>
        <option value="">{t("All")}</option>{states.map(state => <option key={state} value={state}>{t(state === "RECORDED" ? "contributionFlow.recorded" : (contributionStatusLabels[state] ?? state))}</option>)}
      </select></label>}
      {!pending && <label>{t("contributionFlow.sourceFilter")}<select value={origin} onChange={e => { setPage(1); changeParams(next => { next.set("contributionTab", mine ? "my" : "work"); if (e.target.value) next.set("contributionOrigin", e.target.value); else next.delete("contributionOrigin"); }); }}>
        <option value="">{t("All")}</option><option value="SYSTEM">{t("researchContribution.SYSTEM_RECORDED")}</option><option value="DECLARED">{t("contributionFlow.declared")}</option>
      </select></label>}
    </div>
    {!pending && creditRole && <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="ghost" onClick={() => changeParams(next => next.delete("creditRole"))}>{t("contributionFlow.clearRole")}</Button>
    </div>}
    {loadingResults ? <WorkspaceLoading /> : data.isError ? <WorkspaceError error={data.error} retry={() => void data.refetch()} /> : !data.data?.items.length ? (
      <p className="contribution-empty">{t(pending ? "contributionFlow.noPending" : filters.q || filters.state || filters.category || memberId || origin || creditRole ? "contributionFlow.noMatches" : "contributionFlow.noWork")}</p>
    ) : <ul className="contribution-feed-list">
      {pending ? needsReview.data?.items.map(item =>
        row(item.id, item.title, [item.participants.map(person => person.name).join(", "),
          t(CONTRIBUTION_CATEGORY_META[item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(person => person.roles))].title),
          dateOnlyFormatter.format(new Date(item.workDate))].filter(Boolean).join(" · "),
          t(item.reviewActions.includes("ACKNOWLEDGE") ? "contributionFlow.ackMine" : "contributionFlow.reviewWork"), () => openDeclaration(item.id), "pending")
      ) : work.data?.items.map(record =>
        row(record.id, title(record), [(record.participants ?? [record.actor]).map(person => person.name).join(", "),
          t(record.workCategory ? CONTRIBUTION_CATEGORY_META[record.workCategory].title : activityLabels[record.category]),
          (record.sourceType === "CONTRIBUTION" ? dateOnlyFormatter : dateFormatter).format(new Date(record.createdAt))].filter(Boolean).join(" · "), status(record),
        () => record.sourceType === "CONTRIBUTION" ? openDeclaration(record.sourceId) : setSelectedActivity(record), statusTone(record))
      )}
    </ul>}
    <WorkspacePager data={loadingResults || data.isError ? undefined : data.data} page={page} onPage={setPage} />
    {!mentorView && <nav className="flex flex-wrap gap-x-4 gap-y-2 pt-2 text-sm" aria-label={t("researchContribution.more")}>
      <Link className="coord-inline-link" to={"/projects/" + projectCode + "?tab=contributions&contributionTab=activity"}>{t("researchContribution.activity")}</Link>
      <Link className="coord-inline-link" to={"/projects/" + projectCode + "?tab=contributions&contributionTab=history"}>{t("contributionFlow.personalHistory")}</Link>
    </nav>}

    {dialogOpen && <Dialog open onOpenChange={open => { if (!open) void dismissDetail(); }}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-2xl" closeLabel={t("Close")} data-no-i18n>
        <DialogTitle className="pr-9">{activityTitle || t("contributionFlow.detail")}</DialogTitle>
        <DialogDescription className={selectedActivity ? undefined : "sr-only"}>
          {selectedActivity ? selectedActivity.actor.name + " · " + dateFormatter.format(new Date(selectedActivity.createdAt)) : t("contributionFlow.detailContext")}
        </DialogDescription>
        {recordId && (detail.isLoading ? <WorkspaceLoading /> : detail.isError ? <WorkspaceError error={detail.error} retry={() => void detail.refetch()} /> : detailRecord && (
          <WorkDetail key={detailRecord.id + ":" + detailRecord.version} projectId={projectId} item={detailRecord} currentUserId={editorActorId} readOnly={readOnly || detailRecord.readOnly} edit={() => setCorrection(detailRecord)} />
        ))}
        {!recordId && selectedActivity && <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("contributionFlow.recorded")}</p>
          {selectedActivity.description && <p className="contribution-prose">{selectedActivity.description}</p>}
          <ContributionArtifactReference projectId={projectId} link={selectedActivity.link ?? selectedActivity.sourceRecord ?? null} />
          {selectedActivity.linkedDeclarationId ? <div>
            <Button type="button" variant="outline" size="sm" onClick={() => { setSelectedActivity(null); openDeclaration(selectedActivity.linkedDeclarationId!); }}>{t("researchContribution.reviewDeclaration")}</Button>
          </div> : !readOnly && selectedActivity.sourceRecord && <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setSupplement(selectedActivity)}>{t("Supplement recorded activity")}</Button>
          </div>}
        </div>}
      </DialogContent>
    </Dialog>}
    {activeEditor && <ContributionEditor projectId={projectId} currentUserId={editorActorId} readOnly={readOnly} mentorView={mentorView}
      existing={correction ?? linkedEdit ?? undefined} suggestedRoles={supplement?.suggestedRoles}
      initialWork={supplement ? {
        sourceRecord: supplement.sourceRecord,
        title: title(supplement).slice(0, 240),
        description: supplement.description || title(supplement),
        workDate: supplement.createdAt, source: "WORKSPACE",
        participants: [{ userId: supplement.actor.id, roles: [] }],
        evidenceRefs: [...(supplement.sourceRecord ? [supplement.sourceRecord] : []), ...(supplement.link && !(supplement.link.kind === supplement.sourceRecord?.kind && supplement.link.id === supplement.sourceRecord.id) ? [supplement.link] : [])],
      } : undefined}
      close={() => closeEditor()} saved={record => { setSelectedActivity(null); closeEditor(record); }} />}
  </section>;
}
