import { useMemo, useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { Sparkles, Loader2, AlertCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { TREND_CITATION_BANDS, type TrendCitationBand, type TrendSizeBand } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { FacetChip } from "@/components/ui/pill";
import { Panel } from "@/components/ui/panel";
import { Tabs, TabPanel } from "@/components/ui/tabs";
import { useTrendsOverview, useTrendCompare, useTrendRelationships, useExplainTrend, useTrendExplainHistory } from "@/features/trends/hooks/use-trends";
import { getRisingKeywordTarget, getTopicTrendTarget } from "@/features/trends/trend-navigation";
import { buildTopicRows, summarizeVerdicts } from "@/features/trends/trend-workspace";
import { type RisingKeywordRow, type TrendBarChartDatum } from "@/features/trends/components/trends-shared.components";
import { OverviewTab } from "@/features/trends/components/overview-tab";
import { TopicsTab } from "@/features/trends/components/topics-tab";
import { DatasetTab } from "@/features/trends/components/dataset-tab";
import { CompareTab } from "@/features/trends/components/compare-tab";
import { EmergingTab } from "@/features/trends/components/emerging-tab";
import { AITab } from "@/features/trends/components/ai-tab";
import { PeriodsTab } from "@/features/trends/components/periods-tab";
import { parseSizeBands } from "@/features/trends/cross-topic";
import { isVerdictFilter, VerdictFilterChips, type VerdictFilter } from "@/features/trends/components/verdict-filter";
import type { TrendsOverviewParams } from "@/features/trends/api/trends.api";
import { DataSourceBadge, ScopeNotice } from "@/features/trends/components/trend-data-source";
import { StaleDataNotice } from "@/features/trends/components/stale-data-notice";
import { TrendsFilterPopover } from "@/features/trends/components/trends-filter-popover";
import { resolveMetricMode, type TimelinePoint, type TrendMetricMode } from "@/features/trends/trend-impact";
import {
  formatMetricValue,
  formatSigned,
  getFastestKeyword,
  getTopRisingTopic,
  getTopicMetric,
  parseTrendSortKey,
  sortTopics,
  type TrendSortKey,
  DEFAULT_TREND_YEAR_FROM,
  DEFAULT_TREND_YEAR_TO,
} from "./trends.insights";
import { buildTrendsPageParams, DEFAULT_TREND_MIN_PAPERS, parseTrendTab, type TrendTabId } from "./trends.url";
import { formatNumber } from "@/utils";
import { formatLanguageName } from "@/utils/language";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";

type CitationBand = TrendCitationBand;
type TrendTab = TrendTabId;

const TREND_TABS: Array<{ id: TrendTab; label: string }> = [
  { id: "overview", label: "Start here" },
  { id: "topics", label: "Find signals" },
  { id: "periods", label: "By month / quarter" },
  { id: "dataset", label: "Data Scope" },
  { id: "compare", label: "Compare topics" },
  { id: "emerging", label: "Emerging signals" },
  { id: "ai", label: "Explain trend" },
];

function isCitationBand(value: string): value is CitationBand {
  return (TREND_CITATION_BANDS as readonly string[]).includes(value);
}

function parseNumberParam(params: URLSearchParams, key: string, defaultValue: number, options?: { min?: number }): number {
  const raw = params.get(key);
  if (!raw) return defaultValue;
  const num = parseInt(raw, 10);
  if (isNaN(num)) return defaultValue;
  if (options?.min !== undefined && num < options.min) return options.min;
  return num;
}

function parseArrayParam(params: URLSearchParams, key: string): string[] {
  const raw = params.get(key);
  if (!raw) return [];
  return raw.split(",").map(x => x.trim()).filter(Boolean);
}

function parseCitationBandsParam(params: URLSearchParams, key: string): CitationBand[] {
  return parseArrayParam(params, key).filter(isCitationBand);
}

function parseTabParam(params: URLSearchParams): TrendTab {
  return parseTrendTab(params.get("tab"));
}

export function TrendsPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();

  // Controlled states synchronized with URL search params (with safety bounds)
  const [yearFrom, setYearFrom] = useState<number>(() => parseNumberParam(searchParams, "yearFrom", DEFAULT_TREND_YEAR_FROM, { min: 1900 }));
  const [yearTo, setYearTo] = useState<number>(() => parseNumberParam(searchParams, "yearTo", DEFAULT_TREND_YEAR_TO, { min: 1900 }));
  const openTopicTarget = (topic: string, openalexTopicId?: string) => getTopicTrendTarget(topic, openalexTopicId, { yearFrom, yearTo });
  // ?sort= is the older name of ?sortBy=; unknown values fall back to the verdict ranking.
  const [sortBy, setSortBy] = useState<TrendSortKey>(() => parseTrendSortKey(searchParams.get("sortBy") ?? searchParams.get("sort")));
  const [minPapers, setMinPapers] = useState<number>(() => parseNumberParam(searchParams, "minPapers", DEFAULT_TREND_MIN_PAPERS, { min: 1 }));

  // Taxonomy name-based filters. The page always covers the Information Technology scope, so there is no
  // domain or field filter; old links that still carry ?domainIds= or ?fieldIds= are ignored.
  const [subfields, setSubfields] = useState<string[]>(() => parseArrayParam(searchParams, "subfields"));
  const [topicsFilter, setTopicsFilter] = useState<string[]>(() => parseArrayParam(searchParams, "topicsFilter"));

  // Taxonomy ID-based filters
  const [subfieldIds, setSubfieldIds] = useState<string[]>(() => parseArrayParam(searchParams, "subfieldIds"));
  const [topicIds, setTopicIds] = useState<string[]>(() => parseArrayParam(searchParams, "topicIds"));

  // Other metadata facets
  const [paperKinds, setPaperKinds] = useState<string[]>(() => parseArrayParam(searchParams, "paperKinds"));
  const [openAccessStatuses, setOpenAccessStatuses] = useState<string[]>(() => parseArrayParam(searchParams, "openAccessStatuses"));
  const [providers, setProviders] = useState<string[]>(() => parseArrayParam(searchParams, "providers"));
  const [sources, setSources] = useState<string[]>(() => parseArrayParam(searchParams, "sources"));
  const [languages, setLanguages] = useState<string[]>(() => parseArrayParam(searchParams, "languages"));
  const [citationBands, setCitationBands] = useState<CitationBand[]>(() => parseCitationBandsParam(searchParams, "citationBands"));

  const [sizeBands, setSizeBands] = useState<TrendSizeBand[]>(() => parseSizeBands(searchParams.get("sizeBands")));
  const [activeTab, setActiveTab] = useState<TrendTab>(() => parseTabParam(searchParams));
  const [selectedTopics, setSelectedTopics] = useState<string[]>(() => parseArrayParam(searchParams, "compare").slice(0, 5));
  const [focusTopic, setFocusTopic] = useState<string>(() => searchParams.get("focus")?.trim() ?? "");
  // OpenAlex id of the focus topic when a topic page linked here; dropped as soon as the user picks another topic.
  const [focusTopicId, setFocusTopicId] = useState<string>(() => searchParams.get("focusTopicId")?.trim() ?? "");
  const chooseFocusTopic = (topic: string) => {
    setFocusTopic(topic);
    setFocusTopicId("");
  };
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>(() => {
    const raw = searchParams.get("verdict");
    return isVerdictFilter(raw) ? raw : "all";
  });

  // Synchronize state changes back to searchParams
  useEffect(() => {
    setSearchParams(buildTrendsPageParams({
      yearFrom, yearTo, sortBy, minPapers, activeTab, verdictFilter, focusTopic, focusTopicId,
      domains: [], fields: [], subfields, topicsFilter,
      domainIds: [], fieldIds: [], subfieldIds, topicIds,
      paperKinds, openAccessStatuses, providers, sources, languages, citationBands, sizeBands,
      selectedTopics,
    }), { replace: true });
  }, [
    yearFrom, yearTo, sortBy, minPapers, activeTab, verdictFilter, focusTopic, focusTopicId,
    subfields, topicsFilter,
    subfieldIds, topicIds,
    paperKinds, openAccessStatuses, providers, sources, languages, citationBands, sizeBands,
    selectedTopics, setSearchParams
  ]);

  // Hook query: Trends Overview with all active filters
  const overviewParams = useMemo<TrendsOverviewParams>(() => ({
    yearFrom,
    yearTo,
    sortBy,
    minPapers,
    subfields,
    topics: topicsFilter,
    subfieldIds,
    topicIds,
    paperKinds,
    openAccessStatuses,
    providers,
    sources,
    languages,
    citationBands,
    sizeBands,
  }), [
    yearFrom, yearTo, sortBy, minPapers, subfields, topicsFilter,
    subfieldIds, topicIds, paperKinds, openAccessStatuses, providers, sources, languages, citationBands, sizeBands,
  ]);
  const { data, isLoading, isFetching, isError, isPlaceholderData } = useTrendsOverview(overviewParams);
  // keepPreviousData shows the last result while new filters load; it must not pass for the new answer.
  const showingStaleData = Boolean(data) && isPlaceholderData && isFetching;

  const [datasetMode, setDatasetMode] = useState<"corpus" | "displayed">("corpus");
  const [metricMode, setMetricMode] = useState<TrendMetricMode>("papers");
  // PP(top 10%) replaces the citation sums when the source reports it; sums are
  // dropped when the source cannot provide them.
  const resolvedMetricMode = useMemo(() => resolveMetricMode(metricMode, data?.citationTrend), [metricMode, data?.citationTrend]);
  // `focus` lets another page (e.g. topic detail) open the AI tab on its topic.

  // Calculated displayed topics yearly sum
  const displayedTopicsYearlyData = useMemo(() => {
    if (!data?.topics) return [];
    const yearlyMap = new Map<number, number>();
    data.topics.forEach((t) => {
      t.yearlyBreakdown.forEach((y) => {
        yearlyMap.set(y.year, (yearlyMap.get(y.year) || 0) + y.count);
      });
    });
    return Array.from(yearlyMap.entries())
      .map(([year, count]) => ({ year: String(year), value: count }))
      .sort((a, b) => Number(a.year) - Number(b.year));
  }, [data]);

  // Unified timelineChartData based on datasetMode and metricMode. Years without
  // a value (null citation totals, no papers for PP) are left out, never drawn as 0.
  const timelineChartData = useMemo<TimelinePoint[]>(() => {
    if (!data) return [];
    let chartData: TimelinePoint[] = [];
    if (resolvedMetricMode === "pp_top10") {
      chartData = (data.citationTrend ?? []).flatMap((c) =>
        typeof c.ppTop10Pct === "number"
          ? [{ year: String(c.year), value: c.ppTop10Pct, topCount: c.topCitedCount, papers: c.count }]
          : [],
      );
    } else if (resolvedMetricMode === "citations_total") {
      chartData = (data.citationTrend ?? []).flatMap((c) =>
        typeof c.totalCitations === "number" ? [{ year: String(c.year), value: c.totalCitations }] : [],
      );
    } else if (resolvedMetricMode === "citations_avg") {
      chartData = (data.citationTrend ?? []).flatMap((c) =>
        typeof c.avgCitations === "number" ? [{ year: String(c.year), value: c.avgCitations }] : [],
      );
    } else if (datasetMode === "corpus") {
      chartData = (data.yearlyTotalPapers ?? []).map((y) => ({
        year: String(y.year),
        value: y.count,
      }));
    } else {
      chartData = displayedTopicsYearlyData;
    }

    return chartData
      .filter((item) => {
        const y = Number(item.year);
        return y >= yearFrom && y <= yearTo;
      })
      .sort((a, b) => Number(a.year) - Number(b.year));
  }, [data, datasetMode, resolvedMetricMode, displayedTopicsYearlyData, yearFrom, yearTo]);

  const peakYear = useMemo(() => {
    // The running year is still being indexed: it is never the peak, as in the takeaway ("among complete years").
    const complete = timelineChartData.filter((point) => data?.lastCompleteYear === undefined || Number(point.year) <= data.lastCompleteYear);
    return [...complete].sort((a, b) => b.value - a.value)[0] ?? null;
  }, [timelineChartData, data?.lastCompleteYear]);

  // Transform data for top topics bar chart
  const barChartData = useMemo<TrendBarChartDatum[]>(() => {
    if (!data?.topics) return [];
    return sortTopics(data.topics, sortBy)
      .map((topic) => ({
        topic: topic.topic,
        taxonomy: topic.taxonomy,
        value: getTopicMetric(topic, sortBy),
        totalPapers: topic.totalPapers,
        classification: topic.classification,
        metricLabel: sortBy === "total" ? t("Total papers") : t("Relative change per year"),
        metricDisplay: formatMetricValue(getTopicMetric(topic, sortBy), sortBy),
      }))
      .slice(0, 5);
  }, [data, sortBy, t]);

  const keywordsData = useMemo<RisingKeywordRow[]>(() => {
    if (!data?.risingKeywords) return [];
    return data.risingKeywords.map((k) => ({
      keyword: k.keyword,
      totalPapers: k.totalPapers,
      yearlyBreakdown: k.yearlyBreakdown,
      status: k.shift && k.shift.qValue < 0.05 ? "Hot" : "Rising",
      shift: k.shift,
    }));
  }, [data]);

  const topRisingTopic = useMemo(() => getTopRisingTopic(data?.topics ?? []), [data?.topics]);
  const fastestKeyword = useMemo(() => getFastestKeyword((data?.risingKeywords ?? [])), [data?.risingKeywords]);

  const activeFocusTopic = useMemo(() => {
    return focusTopic || topRisingTopic?.topic || data?.topics[0]?.topic || "";
  }, [focusTopic, topRisingTopic, data]);

  const scopeString = useMemo(() => {
    const parts: string[] = [];
    if (subfieldIds.length > 0) {
      const name = data?.facets?.subfields?.find(s => s.openalexId === subfieldIds[0] || s.id === subfieldIds[0])?.name || subfieldIds[0];
      if (name) parts.push(name);
    } else if (subfields.length > 0 && subfields[0]) {
      parts.push(subfields[0]);
    }

    if (topicIds.length > 0) {
      const name = data?.facets?.topics?.find(t => t.openalexId === topicIds[0] || t.id === topicIds[0])?.name || topicIds[0];
      if (name) parts.push(name);
    } else if (topicsFilter.length > 0 && topicsFilter[0]) {
      parts.push(topicsFilter[0]);
    }

    // Without a filter the page covers the whole IT scope the backend tests (trend.scope.ts), not all of OpenAlex.
    return parts.length > 0 ? parts.join(" → ") : t("Information Technology scope");
  }, [data, subfieldIds, subfields, topicIds, topicsFilter, t]);

  // Hook queries for sub-features
  const compareQuery = useTrendCompare(
    {
      topics: selectedTopics,
      yearFrom,
      yearTo,
      subfields,
      subfieldIds,
      topicIds,
      paperKinds,
      openAccessStatuses,
      providers,
      sources,
      languages,
      citationBands,
    },
    selectedTopics.length >= 2
  );

  const activeFocusTopicId = focusTopic && focusTopicId ? focusTopicId : undefined;
  const relationshipsQuery = useTrendRelationships(
    {
      topic: activeFocusTopic,
      topicId: activeFocusTopicId,
      yearFrom,
      yearTo,
      limit: 12,
      subfields,
      topics: topicsFilter,
      subfieldIds,
      topicIds,
      paperKinds,
      openAccessStatuses,
      providers,
      sources,
      languages,
      citationBands,
    },
    !!activeFocusTopic
  );

  const explainMutation = useExplainTrend();
  // Explain history is per account; signed-out visitors would only get 401s.
  const signedIn = useAuthStore((state) => Boolean(state.user));
  const explainHistoryQuery = useTrendExplainHistory({ topic: activeFocusTopic, limit: 5 }, signedIn && activeTab === "ai" && !!activeFocusTopic);


  // Taxonomy selector clear and toggle actions
  const toggleFilter = <T extends string>(list: T[], setList: Dispatch<SetStateAction<T[]>>, val: T) => {
    setList(prev => prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val]);
  };

  const handleBucketClick = (facet: string, val: string, openalexId?: string) => {
    const isClear = !val && !openalexId;
    if (facet === "Subfields") {
      if (isClear) {
        setSubfieldIds([]);
        setSubfields([]);
      } else if (openalexId) {
        setSubfieldIds(prev => prev.includes(openalexId) ? [] : [openalexId]);
        setSubfields([]);
      } else {
        setSubfields(prev => prev.includes(val) ? [] : [val]);
        setSubfieldIds([]);
      }
      setTopicIds([]); setTopicsFilter([]);
    } else if (facet === "Topics") {
      if (isClear) {
        setTopicIds([]);
        setTopicsFilter([]);
      } else if (openalexId) {
        setTopicIds(prev => prev.includes(openalexId) ? [] : [openalexId]);
        setTopicsFilter([]);
      } else {
        setTopicsFilter(prev => prev.includes(val) ? [] : [val]);
        setTopicIds([]);
      }
    } else if (facet === "Paper Types") {
      toggleFilter(paperKinds, setPaperKinds, val);
    } else if (facet === "Open Access") {
      toggleFilter(openAccessStatuses, setOpenAccessStatuses, val);
    } else if (facet === "Providers") {
      toggleFilter(providers, setProviders, val);
    } else if (facet === "Top Sources") {
      toggleFilter(sources, setSources, val);
    } else if (facet === "Languages") {
      toggleFilter(languages, setLanguages, val);
    } else if (facet === "Citation Bands") {
      if (isCitationBand(val)) {
        toggleFilter<CitationBand>(citationBands, setCitationBands, val);
      }
    }
  };

  const clearAllFilters = () => {
    setSubfields([]);
    setTopicsFilter([]);
    setSubfieldIds([]);
    setTopicIds([]);
    setPaperKinds([]);
    setOpenAccessStatuses([]);
    setProviders([]);
    setSources([]);
    setLanguages([]);
    setCitationBands([]);
  };

  const hasAnyFilter = useMemo(() => {
    return (
      subfields.length > 0 || topicsFilter.length > 0 ||
      subfieldIds.length > 0 || topicIds.length > 0 ||
      paperKinds.length > 0 || openAccessStatuses.length > 0 || providers.length > 0 || sources.length > 0 ||
      languages.length > 0 || citationBands.length > 0
    );
  }, [
    subfields, topicsFilter,
    subfieldIds, topicIds,
    paperKinds, openAccessStatuses, providers, sources, languages, citationBands
  ]);

  const buildScopedUrl = (path: string, baseParams: Record<string, string>) => {
    const params = new URLSearchParams(baseParams);
    params.set("yearFrom", String(yearFrom));
    params.set("yearTo", String(yearTo));

    const addList = (key: string, values: string[]) => {
      const cleaned = values.map((value) => value.trim()).filter(Boolean);
      if (cleaned.length > 0) params.set(key, cleaned.join(","));
    };

    addList("subfieldIds", subfieldIds);
    addList("subfields", subfields);
    addList("topicIds", topicIds);
    addList("topics", topicsFilter);
    addList("topicsFilter", topicsFilter);
    addList("paperKinds", paperKinds);
    addList("openAccessStatuses", openAccessStatuses);
    addList("providers", providers);
    addList("sources", sources);
    addList("languages", languages);
    addList("citationBands", citationBands);

    return `${path}?${params.toString()}`;
  };

  const topicRows = useMemo(() => buildTopicRows(data?.topics ?? [], data?.yearlyTotalPapers, data?.lastCompleteYear), [data]);
  const lede = useMemo(() => {
    if (!data?.topics?.length) return undefined;
    const summary = summarizeVerdicts(topicRows, data.verdictCounts);
    const tested = data.testedTopicCount ?? data.topics.length;
    const counts = t("{{rising}} of {{tested}} topics are rising and {{falling}} are falling or past their peak.", {
      rising: formatNumber(summary.rising),
      tested: formatNumber(tested),
      falling: formatNumber(summary.falling),
    });
    // The server picks the fastest riser among all tested topics; the page holds only the first few (older cached answers lack the field).
    const fastest = data.fastestRising !== undefined ? (data.fastestRising ? { topic: data.fastestRising.topic, slope: data.fastestRising.senSlope } : null) : summary.fastest;
    return fastest
      ? `${counts} ${t("{{topic}} grows fastest, adding {{slope}} percentage points a year.", { topic: fastest.topic, slope: formatSigned(fastest.slope, 2) })}`
      : counts;
  }, [data, topicRows, t]);

  const facetName = (list: Array<{ id: string; name: string; openalexId?: string }> | undefined, id: string) =>
    list?.find((bucket) => bucket.openalexId === id || bucket.id === id)?.name ?? id;
  const facetChips: Array<{ key: string; label: string; value: string; onRemove?: () => void }> = [
    {
      key: "years",
      label: t("Years"),
      value: `${yearFrom}–${yearTo}`,
      onRemove: yearFrom !== DEFAULT_TREND_YEAR_FROM || yearTo !== DEFAULT_TREND_YEAR_TO
        ? () => { setYearFrom(DEFAULT_TREND_YEAR_FROM); setYearTo(DEFAULT_TREND_YEAR_TO); }
        : undefined,
    },
    ...subfieldIds.map((x) => ({ key: `subfieldId:${x}`, label: t("Subfield"), value: facetName(data?.facets?.subfields, x), onRemove: () => toggleFilter(subfieldIds, setSubfieldIds, x) })),
    ...topicIds.map((x) => ({ key: `topicId:${x}`, label: t("Topic"), value: facetName(data?.facets?.topics, x), onRemove: () => toggleFilter(topicIds, setTopicIds, x) })),
    ...subfields.map((x) => ({ key: `subfield:${x}`, label: t("Subfield"), value: x, onRemove: () => toggleFilter(subfields, setSubfields, x) })),
    ...topicsFilter.map((x) => ({ key: `topic:${x}`, label: t("Topic"), value: x, onRemove: () => toggleFilter(topicsFilter, setTopicsFilter, x) })),
    ...paperKinds.map((x) => ({ key: `kind:${x}`, label: t("Type"), value: x, onRemove: () => toggleFilter(paperKinds, setPaperKinds, x) })),
    ...openAccessStatuses.map((x) => ({ key: `oa:${x}`, label: t("Open Access"), value: x, onRemove: () => toggleFilter(openAccessStatuses, setOpenAccessStatuses, x) })),
    ...providers.map((x) => ({ key: `provider:${x}`, label: t("Providers"), value: x, onRemove: () => toggleFilter(providers, setProviders, x) })),
    ...sources.map((x) => ({ key: `source:${x}`, label: t("Source"), value: facetName(data?.facets?.topSources, x), onRemove: () => toggleFilter(sources, setSources, x) })),
    ...languages.map((x) => ({ key: `language:${x}`, label: t("Language"), value: formatLanguageName(x), onRemove: () => toggleFilter(languages, setLanguages, x) })),
    ...citationBands.map((x) => ({ key: `band:${x}`, label: t("Citations"), value: x, onRemove: () => toggleFilter<CitationBand>(citationBands, setCitationBands, x) })),
  ];

  const scopeParams = {
    yearFrom,
    yearTo,
    subfieldIds,
    subfields,
    topicIds,
    topicsFilter,
    paperKinds,
    openAccessStatuses,
    providers,
    sources,
    languages,
    citationBands,
  };

  const tabItems = TREND_TABS.map((tab) => ({ value: tab.id, label: t(tab.label) }));

  if (isLoading && !data) {
    return (
      <div className="flex h-96 w-full flex-col items-center justify-center gap-3">
        <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{t("Loading trends data...")}</p>
      </div>
    );
  }

  const header = (
    <PageHeader
      title="Research Trend Workbench"
      description="Find rising research topics, validate whether the signal is reliable, and move from trend to papers, reports, or AI explanation."
      lede={lede}
      eyebrow={
        <>
          <span>{scopeString}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{yearFrom}–{yearTo}</span>
          <DataSourceBadge source={data?.dataSource} />
        </>
      }
      actions={
        <Button
          type="button"
          onClick={() => navigate(buildScopedUrl("/reports", {
            create: "true",
            topic: scopeString,
            query: `Analyze research trends, research gaps, and future directions within ${scopeString}.`,
          }))}
        >
          <Sparkles /> {t("Generate AI Report")}
        </Button>
      }
      facets={
        <>
          {facetChips.map((chip) => (
            <FacetChip key={chip.key} label={chip.label} onRemove={chip.onRemove} removeLabel={t("Remove filter")}>{chip.value}</FacetChip>
          ))}
          {hasAnyFilter ? (
            <button type="button" onClick={clearAllFilters} className="h-8 rounded-pill px-2.5 text-[13px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              {t("Clear all")}
            </button>
          ) : null}
          <TrendsFilterPopover
            yearFrom={yearFrom}
            yearTo={yearTo}
            onYearFrom={setYearFrom}
            onYearTo={setYearTo}
            minPapers={minPapers}
            onMinPapers={setMinPapers}
            sortBy={sortBy}
            onSortBy={setSortBy}
            subfields={data?.facets?.subfields}
            topics={data?.facets?.topics}
            subfieldId={subfieldIds[0] ?? ""}
            topicId={topicIds[0] ?? ""}
            onPickSubfield={(id, name) => handleBucketClick("Subfields", name, id)}
            onPickTopic={(id, name) => handleBucketClick("Topics", name, id)}
            onOpenTopic={(topic) => navigate(openTopicTarget(topic))}
          />
        </>
      }
    />
  );

  return (
    <div className="w-full">
      {header}
      <ScopeNotice notice={data?.scopeNotice} className="mb-4" />

      {isError ? (
        <Panel className="flex min-h-[350px] flex-col items-center justify-center p-8 text-center">
          <p className="font-display text-lg font-semibold text-foreground">{t("Failed to load trends data.")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("Please check your network connection or adjust your filters and try again.")}</p>
        </Panel>
      ) : !data?.topics?.length ? (
        <Panel className="flex min-h-[350px] flex-col items-center justify-center p-8 text-center">
          <AlertCircle className="mb-4 size-9 text-verdict-insufficient" aria-hidden="true" />
          <p className="font-display text-lg font-semibold text-foreground">{t("No trends found for this scope.")}</p>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {t("Try clearing the deepest filter first (e.g. Topic or Subfield) to broaden your scope, lowering \"Min Papers\", or expanding the year range.")}
          </p>
          <div className="mt-6 flex gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (topicIds.length > 0) setTopicIds([]);
                else if (subfieldIds.length > 0) setSubfieldIds([]);
              }}
              disabled={!(subfieldIds.length > 0 || topicIds.length > 0)}
            >
              {t("Clear deepest filter")}
            </Button>
            <Button type="button" variant="destructive" onClick={() => { setSubfieldIds([]); setTopicIds([]); }}>
              {t("Clear taxonomy filters")}
            </Button>
          </div>
        </Panel>
      ) : (
        <div className="space-y-6">
          {showingStaleData && data && <StaleDataNotice requested={{ yearFrom, yearTo }} shown={{ yearFrom: data.yearFrom, yearTo: data.yearTo }} />}

          {activeTab === "overview" && (
            <div aria-busy={showingStaleData} className={`space-y-2 transition-opacity duration-200 ${showingStaleData ? "pointer-events-none select-none opacity-40" : ""}`}>
              <p className="text-[13px] text-muted-foreground">
                {t("Verdicts for {{count}} topics: Mann-Kendall test on the yearly share. Metrics use complete years through {{year}}.", {
                  count: formatNumber(data.testedTopicCount ?? data.topics.length),
                  year: data.lastCompleteYear,
                })}
              </p>
              <VerdictFilterChips value={verdictFilter} onChange={setVerdictFilter} counts={data.verdictCounts} tested={data.testedTopicCount ?? data.topics.length} />
            </div>
          )}

          <Tabs items={tabItems} value={activeTab} onValueChange={setActiveTab} label={t("Trend analysis sections")} idBase="trends" />

          <div id="trends-tab-panels" aria-busy={showingStaleData} className={`w-full scroll-mt-24 transition-opacity duration-200 ${showingStaleData ? "pointer-events-none select-none opacity-40" : ""}`}>
            <TabPanel idBase="trends" value={activeTab}>
              {activeTab === "overview" && (
                <OverviewTab
                  data={data}
                  overviewParams={overviewParams}
                  metricMode={resolvedMetricMode}
                  setMetricMode={setMetricMode}
                  datasetMode={datasetMode}
                  setDatasetMode={setDatasetMode}
                  peakYear={peakYear}
                  timelineChartData={timelineChartData}
                  fastestKeyword={fastestKeyword}
                  navigate={navigate}
                  getTopicTrendTarget={openTopicTarget}
                  verdictFilter={verdictFilter}
                  onClearVerdict={() => setVerdictFilter("all")}
                  scopeParams={scopeParams}
                />
              )}

              {activeTab === "topics" && (
                <TopicsTab
                  data={data}
                  barChartData={barChartData}
                  keywordsData={keywordsData}
                  sortBy={sortBy}
                  navigate={navigate}
                  getTopicTrendTarget={openTopicTarget}
                  getRisingKeywordTarget={getRisingKeywordTarget}
                  selectedTopics={selectedTopics}
                  setSelectedTopics={setSelectedTopics}
                  setActiveTab={setActiveTab}
                  setFocusTopic={chooseFocusTopic}
                  verdictFilter={verdictFilter}
                  setVerdictFilter={setVerdictFilter}
                  sizeBands={sizeBands}
                  setSizeBands={setSizeBands}
                  overviewParams={overviewParams}
                  scopeParams={scopeParams}
                />
              )}

              {activeTab === "periods" && (
                <PeriodsTab
                  onOpenTopic={(topic, openalexTopicId) => navigate(openTopicTarget(topic, openalexTopicId))}
                  scope={{
                    sortBy,
                    minPapers,
                    subfields,
                    topics: topicsFilter,
                    subfieldIds,
                    topicIds,
                    paperKinds,
                    openAccessStatuses,
                    providers,
                    sources,
                    languages,
                    citationBands,
                  }}
                />
              )}

              {activeTab === "dataset" && (
                <DatasetTab
                  data={data}
                  yearFrom={yearFrom}
                  yearTo={yearTo}
                  subfieldIds={subfieldIds}
                  subfields={subfields}
                  topicIds={topicIds}
                  topicsFilter={topicsFilter}
                  paperKinds={paperKinds}
                  openAccessStatuses={openAccessStatuses}
                  providers={providers}
                  sources={sources}
                  languages={languages}
                  citationBands={citationBands}
                  handleBucketClick={handleBucketClick}
                  setActiveTab={setActiveTab}
                  navigate={navigate}
                  clearAllFilters={clearAllFilters}
                  hasAnyFilter={hasAnyFilter}
                  isUpdating={isFetching}
                />
              )}

              {activeTab === "compare" && (
                <CompareTab
                  data={data}
                  selectedTopics={selectedTopics}
                  setSelectedTopics={setSelectedTopics}
                  compareQuery={compareQuery}
                  yearFrom={yearFrom}
                  yearTo={yearTo}
                  sortBy={sortBy}
                  setFocusTopic={chooseFocusTopic}
                  setActiveTab={setActiveTab}
                  clearAllFilters={clearAllFilters}
                  scopeParams={scopeParams}
                />
              )}

              {activeTab === "emerging" && <EmergingTab subfieldIds={subfieldIds} topicIds={topicIds} />}

              {activeTab === "ai" && (
                <AITab
                  data={data}
                  activeFocusTopic={activeFocusTopic}
                  activeFocusTopicId={activeFocusTopicId}
                  setFocusTopic={chooseFocusTopic}
                  relationshipsQuery={relationshipsQuery}
                  explainMutation={explainMutation}
                  explainHistoryQuery={explainHistoryQuery}
                  yearFrom={yearFrom}
                  yearTo={yearTo}
                  subfields={subfields}
                  topicsFilter={topicsFilter}
                  subfieldIds={subfieldIds}
                  topicIds={topicIds}
                  paperKinds={paperKinds}
                  openAccessStatuses={openAccessStatuses}
                  providers={providers}
                  sources={sources}
                  languages={languages}
                  citationBands={citationBands}
                  minPapers={minPapers}
                />
              )}
            </TabPanel>
          </div>
        </div>
      )}
    </div>
  );
}
