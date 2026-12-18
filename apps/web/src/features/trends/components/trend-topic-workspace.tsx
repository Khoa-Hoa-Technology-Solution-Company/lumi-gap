import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { TrendsOverview } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { VERDICT_PAGE_SIZE, useVerdictListCaption, type VerdictFilter } from "./verdict-filter";
import type { TrendsOverviewParams } from "../api/trends.api";
import { useTrendsOverviewPages } from "../hooks/use-trends";
import { getTopicActionTargets, getTopicTrendTarget } from "../trend-navigation";
import { buildTopicRows } from "../trend-workspace";
import { TrendDetailPanel, type TrendExplainScope } from "./trend-detail-panel";
import { TrendLandscape } from "./trend-landscape";
import { TrendTopicTable } from "./trend-topic-table";
import { TrendWaves } from "./trend-waves";

/** "trend" is the verdict ranking. */
type TopicSort = "trend" | "slope" | "papers" | "name";

/** Sorting and the text filter run on the server, over every tested topic, not only the rows loaded so far. */
const SERVER_SORT: Record<TopicSort, NonNullable<TrendsOverviewParams["sortBy"]>> = { trend: "trend", slope: "slope", papers: "total", name: "name" };

interface TrendTopicWorkspaceProps {
  data: TrendsOverview;
  overviewParams: TrendsOverviewParams;
  verdictFilter: VerdictFilter;
  onClearVerdict: () => void;
}

/** The overview workspace: topic table with a sticky evidence panel, then the topic map and the topic waves. */
export function TrendTopicWorkspace({ data, overviewParams, verdictFilter, onClearVerdict }: TrendTopicWorkspaceProps) {
  const { t } = useI18n();
  const verdictCaption = useVerdictListCaption();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TopicSort>("trend");
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const filtered = verdictFilter !== "all";
  const needle = useDebouncedValue(query.trim(), 300);
  const narrowed = filtered || needle.length > 0;
  const pages = useTrendsOverviewPages({
    ...overviewParams,
    limit: VERDICT_PAGE_SIZE,
    verdict: filtered ? verdictFilter : undefined,
    sortBy: SERVER_SORT[sort],
    q: needle || undefined,
  });

  // Until the first page arrives, the overview's own topics stand in when they are the same list (all topics, verdict order).
  const sourceTopics = useMemo(
    () => pages.data?.pages.flatMap((page) => page.topics) ?? (!narrowed && sort === "trend" ? data.topics : []),
    [pages.data, narrowed, sort, data.topics],
  );
  const matched = pages.data?.pages[0]?.matchedTopicCount ?? (narrowed ? sourceTopics.length : data.matchedTopicCount ?? data.testedTopicCount ?? data.topics.length);
  const rows = useMemo(() => buildTopicRows(sourceTopics, data.yearlyTotalPapers, data.lastCompleteYear), [sourceTopics, data.yearlyTotalPapers, data.lastCompleteYear]);
  const selected = rows.find((row) => row.topic === selectedTopic) ?? rows[0] ?? null;

  const { yearFrom, yearTo } = data;
  const firstYear = rows.find((row) => row.years.length > 0)?.years[0] ?? yearFrom;
  const lastYear = data.lastCompleteYear ?? yearTo;
  const scope: TrendExplainScope = {
    minPapers: overviewParams.minPapers,
    subfields: overviewParams.subfields,
    topics: overviewParams.topics,
    subfieldIds: overviewParams.subfieldIds,
    topicIds: overviewParams.topicIds,
    paperKinds: overviewParams.paperKinds,
    openAccessStatuses: overviewParams.openAccessStatuses,
    providers: overviewParams.providers,
    sources: overviewParams.sources,
    languages: overviewParams.languages,
    citationBands: overviewParams.citationBands,
    sizeBands: overviewParams.sizeBands,
    yearFrom: overviewParams.yearFrom,
    yearTo: overviewParams.yearTo,
  };

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
        <Panel aria-labelledby="trend-list-title" className="overflow-hidden">
          <PanelHeader
            title={<span id="trend-list-title">{t("Topics")}</span>}
            description={t("Share = papers of the topic / all papers of the year in scope. Select a row to see the evidence.")}
          />
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
            <label className="flex h-9 min-w-[10rem] flex-1 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-muted-foreground focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30">
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Filter topics...")}
                aria-label={t("Filter topics...")}
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
            </label>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as TopicSort)}
              aria-label={t("Sort topics by")}
              className="h-9 rounded-md border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="trend">{t("Sort: verdict")}</option>
              <option value="slope">{t("Sort: slope")}</option>
              <option value="papers">{t("Sort: papers")}</option>
              <option value="name">{t("Sort: name A-Z")}</option>
            </select>
          </div>
          {rows.length > 0 ? (
            <TrendTopicTable rows={rows} selectedTopic={selected?.topic ?? null} onSelect={setSelectedTopic} yearRange={`${firstYear}–${lastYear}`} papersRange={{ from: yearFrom, to: yearTo }} />
          ) : (
            <p className="border-t border-border px-5 py-10 text-center text-sm text-muted-foreground">
              {pages.isLoading || pages.isFetching ? t("Loading...") : t("No topic matches. Try removing a filter or changing the keyword.")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>{verdictCaption(rows.length, matched, verdictFilter)}</span>
            <span className="flex gap-2">
              {filtered ? <Button type="button" variant="ghost" size="sm" onClick={onClearVerdict}>{t("Clear filter")}</Button> : null}
              {pages.hasNextPage ? (
                <Button type="button" variant="outline" size="sm" loading={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>{t("Show more")}</Button>
              ) : null}
            </span>
          </div>
        </Panel>

        {selected ? (
          <div className="lg:sticky lg:top-[calc(var(--app-header-height)+16px)] lg:max-h-[calc(100vh-var(--app-header-height)-32px)] lg:overflow-y-auto">
            <TrendDetailPanel
              key={selected.topic}
              row={selected}
              yearFrom={yearFrom}
              yearTo={yearTo}
              scope={scope}
              topicHref={getTopicTrendTarget(selected.topic, selected.openalexTopicId, { yearFrom, yearTo })}
              gapsHref={getTopicActionTargets(selected.topic, { yearFrom, yearTo }, selected.openalexTopicId).gaps}
            />
          </div>
        ) : null}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <TrendLandscape rows={rows} selectedTopic={selected?.topic ?? null} onSelect={setSelectedTopic} />
        <TrendWaves rows={rows} />
      </div>
    </div>
  );
}
