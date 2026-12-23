import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpRight, Filter, Search, X } from "lucide-react";
import { contributionCategories, creditRoleMetadata, inferContributionCategoryFromRoles, type CreditRole, type ResearchContributionRecord, type WorkContribution } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";
import { activityLabels, activityTypeLabels } from "./contribution-activity";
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const search = useDebouncedValue(filters.q.trim(), 250);
  const [page, setPage] = useState(1);
  const [selectedActivity, setSelectedActivity] = useState<ResearchContributionRecord | null>(null);
  const [supplement, setSupplement] = useState<ResearchContributionRecord | null>(null);
  const [correction, setCorrection] = useState<WorkContribution | null>(null);
  const create = !readOnly && params.get("newContribution") === "1";
  const dateFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const dateOnlyFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium" });

  useEffect(() => {
    if (!filtersOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen]);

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
    setFiltersOpen(false);
    changeParams(next => {
      next.set("contributionTab", view);
      ["memberId", "creditRole", "contributionOrigin", "contributionId", "editContribution", "artifactKind", "artifactId"].forEach(key => next.delete(key));
    });
  }

  function resetAllFilters() {
    setFilters(current => ({ ...current, category: "", state: "" }));
    setPage(1);
    changeParams(next => {
      if (next.get("contributionTab") === "declarations") next.set("contributionTab", mine ? "my" : "work");
      ["memberId", "creditRole", "contributionOrigin"].forEach(key => next.delete(key));
    });
  }

  function closeEditor(record?: WorkContribution) {
    const closingDirectLinkedEdit = !record && Boolean(linkedEdit) && !correction && !supplement;
    setSupplement(null);
    setCorrection(null);
    changeParams(next => {
      next.delete("newContribution");
      next.delete("editContribution");
      if (record) next.set("contributionId", record.id);
      else if (closingDirectLinkedEdit) next.delete("contributionId");
    }, true);
  }

  function activityLabel(record: ResearchContributionRecord) {
    if (record.type === "MENTOR_REVIEW_SUBMITTED") return t("researchContribution.versionReview");
    if (record.type === "MENTOR_FEEDBACK_RECORDED") return t("researchContribution.academicFeedback");
    const specificKey = activityTypeLabels[record.type];
    return specificKey ? t(specificKey) : t(activityLabels[record.category]);
  }

  function title(record: ResearchContributionRecord) {
    if (record.title) return record.title;
    return record.sourceType === "CONTRIBUTION" ? t("researchContribution.declaredWork") : activityLabel(record);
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

  const selectedPerson = memberId ? people.find(person => person.id === memberId) : undefined;
  const selectedPersonLabel = selectedPerson
    ? (selectedPerson.formerMember ? t("contributionFlow.formerPerson", { name: selectedPerson.name }) : selectedPerson.name)
    : t("Current selection");
  const creditRoleMeta = creditRole ? creditRoleMetadata[creditRole as CreditRole] : undefined;
  const creditRoleLabel = creditRoleMeta ? (language === "vi" ? creditRoleMeta.nameVi : creditRoleMeta.name) : creditRole;

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (!pending) {
    if (origin) {
      activeChips.push({
        key: "origin",
        label: `${t("contributionFlow.sourceFilter")}: ${t(origin === "SYSTEM" ? "researchContribution.SYSTEM_RECORDED" : "contributionFlow.declared")}`,
        onClear: () => {
          setPage(1);
          changeParams(next => {
            next.set("contributionTab", mine ? "my" : "work");
            next.delete("contributionOrigin");
          });
        },
      });
    }
    if (showPersonFilter && memberId) {
      activeChips.push({
        key: "memberId",
        label: `${t("contributionFlow.person")}: ${selectedPersonLabel}`,
        onClear: () => {
          setPage(1);
          changeParams(next => next.delete("memberId"));
        },
      });
    }
    if (filters.category) {
      const catMeta = CONTRIBUTION_CATEGORY_META[filters.category as keyof typeof CONTRIBUTION_CATEGORY_META];
      activeChips.push({
        key: "category",
        label: `${t("contributionFlow.workType")}: ${t(catMeta?.title ?? filters.category)}`,
        onClear: () => {
          setFilters(current => ({ ...current, category: "" }));
          setPage(1);
        },
      });
    }
    if (filters.state) {
      activeChips.push({
        key: "state",
        label: `${t("Status")}: ${t(filters.state === "RECORDED" ? "contributionFlow.recorded" : (contributionStatusLabels[filters.state] ?? filters.state))}`,
        onClear: () => {
          setFilters(current => ({ ...current, state: "" }));
          setPage(1);
        },
      });
    }
    if (creditRole) {
      activeChips.push({
        key: "creditRole",
        label: creditRoleLabel || t("contributionFlow.clearRole"),
        onClear: () => {
          setPage(1);
          changeParams(next => next.delete("creditRole"));
        },
      });
    }
  }
  const activeFilterCount = (origin ? 1 : 0) + (showPersonFilter && memberId ? 1 : 0) + (filters.category ? 1 : 0) + (filters.state ? 1 : 0);

  return <section className="contribution-feed space-y-3.5" data-no-i18n>
    <div className="contribution-feed-toolbar">
      <nav className="contribution-feed-views" aria-label={t("contributionFlow.views")}>
        <button type="button" aria-current={!mine && !pending ? "page" : undefined} onClick={() => selectView("work")}>{t("All")}</button>
        <button type="button" aria-current={mine ? "page" : undefined} onClick={() => selectView("my")}>{t("contributionFlow.mine")}</button>
        {!readOnly && (
          <button type="button" aria-current={pending ? "page" : undefined} onClick={() => selectView("pending")}>
            <span>{t("contributionFlow.pending")}</span>
            {pendingCount > 0 && <span className="contribution-pending-badge">{pendingCount}</span>}
          </button>
        )}
      </nav>
      <div className="contribution-feed-controls">
        <label className="contribution-feed-search-box">
          <span className="sr-only">{t("Search contributions")}</span>
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            maxLength={200}
            placeholder={t("Search contributions")}
            value={filters.q}
            onChange={e => { setFilters({ ...filters, q: e.target.value }); setPage(1); }}
          />
        </label>
        {!pending && (
          <div className="relative" ref={filterPopoverRef}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 px-3 text-xs font-medium"
              aria-expanded={filtersOpen}
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen(open => !open)}
            >
              <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span>{t("contributionFlow.filters")}</span>
              {activeFilterCount > 0 && <span className="contribution-filter-badge">{activeFilterCount}</span>}
            </Button>
            {filtersOpen && (
              <div className="contribution-filter-popover" role="dialog" aria-label={t("contributionFlow.filters")}>
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="text-xs font-semibold text-foreground">{t("contributionFlow.filters")}</span>
                  {activeFilterCount > 0 && (
                    <button type="button" className="text-xs text-primary hover:underline" onClick={resetAllFilters}>
                      {t("contributionFlow.resetFilters")}
                    </button>
                  )}
                </div>
                <label>{t("contributionFlow.sourceFilter")}
                  <select value={origin} onChange={e => { setPage(1); changeParams(next => { next.set("contributionTab", mine ? "my" : "work"); if (e.target.value) next.set("contributionOrigin", e.target.value); else next.delete("contributionOrigin"); }); }}>
                    <option value="">{t("All")}</option>
                    <option value="SYSTEM">{t("researchContribution.SYSTEM_RECORDED")}</option>
                    <option value="DECLARED">{t("contributionFlow.declared")}</option>
                  </select>
                </label>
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
                  <Button type="button" variant="ghost" size="sm" className="justify-start px-0 text-xs" onClick={() => void contributorRoster.refetch()}>{t("contributionFlow.retryPeople")}</Button>
                )}
                <label>{t("contributionFlow.workType")}
                  <select value={filters.category} onChange={e => { setFilters({ ...filters, category: e.target.value }); setPage(1); }}>
                    <option value="">{t("All")}</option>
                    {contributionCategories.map(category => <option key={category} value={category}>{t(CONTRIBUTION_CATEGORY_META[category].title)}</option>)}
                  </select>
                </label>
                <label>{t("Status")}
                  <select value={filters.state} onChange={e => { setFilters({ ...filters, state: e.target.value }); setPage(1); }}>
                    <option value="">{t("All")}</option>
                    {states.map(state => <option key={state} value={state}>{t(state === "RECORDED" ? "contributionFlow.recorded" : (contributionStatusLabels[state] ?? state))}</option>)}
                  </select>
                </label>
                <div className="flex justify-end pt-1">
                  <Button type="button" size="sm" className="h-8 px-3 text-xs" onClick={() => setFiltersOpen(false)}>
                    {t("contributionFlow.done")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {mentorView && !readOnly && (
          <Button type="button" size="sm" className="h-9" onClick={() => changeParams(next => next.set("newContribution", "1"))}>
            {t("contributionFlow.create")}
          </Button>
        )}
      </div>
    </div>
    {activeChips.length > 0 && (
      <div className="contribution-active-chips">
        {activeChips.map(chip => (
          <button key={chip.key} type="button" className="contribution-active-chip" onClick={chip.onClear}>
            <span>{chip.label}</span>
            <X className="h-3 w-3 shrink-0" aria-hidden="true" />
          </button>
        ))}
        {activeChips.length > 1 && (
          <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={resetAllFilters}>
            {t("contributionFlow.clearAllFilters")}
          </button>
        )}
      </div>
    )}
    {loadingResults ? <WorkspaceLoading /> : data.isError ? <WorkspaceError error={data.error} retry={() => void data.refetch()} /> : !data.data?.items.length ? (
      <p className="contribution-empty">{t(pending ? "contributionFlow.noPending" : filters.q || filters.state || filters.category || memberId || origin || creditRole ? "contributionFlow.noMatches" : "contributionFlow.noWork")}</p>
    ) : <ul className="contribution-feed-list">
      {pending ? needsReview.data?.items.map(item =>
        row(item.id, item.title, [item.participants.map(person => person.name).join(", "),
          t(CONTRIBUTION_CATEGORY_META[item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(person => person.roles))].title),
          dateOnlyFormatter.format(new Date(item.workDate))].filter(Boolean).join(" · "),
          t(item.reviewActions.includes("ACKNOWLEDGE") ? "contributionFlow.ackMine" : "contributionFlow.reviewWork"), () => openDeclaration(item.id), "pending")
      ) : work.data?.items.map(record => {
        const isDeclared = record.sourceType === "CONTRIBUTION";
        const detailContextLabel = !isDeclared && record.title
          ? activityLabel(record)
          : t(record.workCategory ? CONTRIBUTION_CATEGORY_META[record.workCategory].title : activityLabels[record.category]);
        return row(record.id, title(record), [(record.participants ?? [record.actor]).map(person => person.name).join(", "),
          detailContextLabel,
          (isDeclared ? dateOnlyFormatter : dateFormatter).format(new Date(record.createdAt))].filter(Boolean).join(" · "), status(record),
        () => isDeclared ? openDeclaration(record.sourceId) : setSelectedActivity(record), statusTone(record));
      })}
    </ul>}
    {!loadingResults && !data.isError && data.data && data.data.total > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground tabular-nums">
        <span>
          {language === "vi"
            ? `Hiển thị ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.data.total)} / ${data.data.total} mục`
            : `Showing ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.data.total)} of ${data.data.total} items`}
        </span>
        <WorkspacePager data={data.data} page={page} onPage={setPage} />
      </div>
    )}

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
          <p className="text-xs font-medium text-foreground">{activityLabel(selectedActivity)}</p>
          <p className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {t("contributionFlow.systemActivityHint")}
          </p>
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
      initialParticipantNames={supplement ? { [supplement.actor.id]: supplement.actor.name } : undefined}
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
