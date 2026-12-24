import { useMemo, useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { Sparkles, Loader2, AlertCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { TREND_CITATION_BANDS, parseTopicNames, type TrendCitationBand, type TrendListScope, type TrendSizeBand } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { FacetChip } from "@/components/ui/pill";
import { Panel } from "@/components/ui/panel";
import { Tabs, TabPanel } from "@/components/ui/tabs";
import { useTrendsOverview, useTrendPersonalScope, useTrendCompare, useTrendRelationships, useExplainTrend, useTrendExplainHistory } from "@/features/trends/hooks/use-trends";
import { getRisingKeywordTarget, getTopicTrendTarget } from "@/features/trends/trend-navigation";
import { buildTopicRows, summarizeVerdicts } from "@/features/trends/trend-workspace";
import { type RisingKeywordRow, type TrendBarChartDatum } from "@/features/trends/components/trends-shared.components";
import { TopicsTab } from "@/features/trends/components/topics-tab";
import { CompareTab } from "@/features/trends/components/compare-tab";
import { EarlySignalsSection } from "@/features/trends/components/early-signals-section";
import { ForecastCompareBar } from "@/features/trends/components/forecast-compare-bar";
import { TopicFocusPanel } from "@/features/trends/components/topic-focus-panel";
import { PersonalScopeBar } from "@/features/trends/components/personal-scope-bar";
import { ForecastTab } from "@/features/trends/components/forecast-tab";
import { AITab } from "@/features/trends/components/ai-tab";
import { parseSizeBands } from "@/features/trends/cross-topic";
import { isVerdictFilter, type VerdictFilter } from "@/features/trends/components/verdict-filter";
import type { TrendsOverviewParams } from "@/features/trends/api/trends.api";
import { DataSourceBadge, ScopeNotice } from "@/features/trends/components/trend-data-source";
import { StaleDataNotice } from "@/features/trends/components/stale-data-notice";
import { TrendsFilterPopover } from "@/features/trends/components/trends-filter-popover";
import {
  formatMetricValue,
  getTopicMetric,
  parseTrendSortKey,
  sortTopics,
  type TrendSortKey,
  DEFAULT_TREND_YEAR_FROM,
  DEFAULT_TREND_YEAR_TO,
} from "./trends.insights";
import { buildTrendsPageParams, DEFAULT_TREND_MIN_PAPERS, parseScopeChoice, parseTrendTab, type ParsedTrendTab, type TrendTabId } from "./trends.url";
import { formatNumber } from "@/utils";
import { formatLanguageName } from "@/utils/language";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";

type CitationBand = TrendCitationBand;
type TrendTab = TrendTabId;

/** Labels are i18n keys, translated where the tab list is built. */
const TREND_TABS: Array<{ id: TrendTab; label: string }> = [
  { id: "forecast", label: "Trends tab forecast" },
  { id: "topics", label: "Trends tab topics" },
  { id: "compare", label: "Trends tab compare" },
];

/** Most topics the forecast can send to the comparison; the Compare tab itself takes up to 5. */
const FORECAST_COMPARE_MAX = 3;

/** A filtered scope below this many papers gets a caution under the header. */
const NARROW_SCOPE_PAPERS = 500;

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

function parseTabParam(params: URLSearchParams): ParsedTrendTab {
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

  // "My fields" (the academic profile) is the default of a signed-in reader. A subfield or topic filter replaces it:
  // those filters, and the links that carry them, name topics of the whole scope.
  const signedIn = useAuthStore((state) => Boolean(state.user));
  const [scopeChoice, setScopeChoice] = useState<TrendListScope>(() => parseScopeChoice(searchParams.get("scope")));
  const hasTaxonomyFilter = subfieldIds.length + topicIds.length + subfields.length + topicsFilter.length > 0;
  const listScope: TrendListScope = signedIn && scopeChoice === "mine" && !hasTaxonomyFilter ? "mine" : "all";
  const personalScope = useTrendPersonalScope(signedIn).data;
  const [fieldChoice, setFieldChoice] = useState(() => searchParams.get("field")?.trim() ?? "");
  // A field that is no longer in the profile is dropped once the profile is known.
  const personalField = listScope === "mine" && (!personalScope || personalScope.groups?.some((group) => group.name === fieldChoice)) ? fieldChoice : "";
  const changeListScope = (next: TrendListScope) => {
    setScopeChoice(next);
    setFieldChoice("");
    if (next === "mine") {
      setSubfieldIds([]); setTopicIds([]); setSubfields([]); setTopicsFilter([]);
    }
  };

  // Other metadata facets
  const [paperKinds, setPaperKinds] = useState<string[]>(() => parseArrayParam(searchParams, "paperKinds"));
  const [openAccessStatuses, setOpenAccessStatuses] = useState<string[]>(() => parseArrayParam(searchParams, "openAccessStatuses"));
  const [providers, setProviders] = useState<string[]>(() => parseArrayParam(searchParams, "providers"));
  const [sources, setSources] = useState<string[]>(() => parseArrayParam(searchParams, "sources"));
  const [languages, setLanguages] = useState<string[]>(() => parseArrayParam(searchParams, "languages"));
  const [citationBands, setCitationBands] = useState<CitationBand[]>(() => parseCitationBandsParam(searchParams, "citationBands"));

  const [sizeBands, setSizeBands] = useState<TrendSizeBand[]>(() => parseSizeBands(searchParams.get("sizeBands")));
  // Old links (?tab=emerging) land on the forecast with the early signals already open.
  const [initialTab] = useState(() => parseTabParam(searchParams));
  const [activeTab, setActiveTab] = useState<TrendTab>(initialTab.tab);
  const [earlySignalsOpen, setEarlySignalsOpen] = useState(initialTab.openEarlySignals);
  const showingForecast = activeTab === "forecast";
  const [selectedTopics, setSelectedTopics] = useState<string[]>(() => parseTopicNames(searchParams.get("compare")).slice(0, 5));
  const [focusTopic, setFocusTopic] = useState<string>(() => searchParams.get("focus")?.trim() ?? "");
  // OpenAlex id of the focus topic when a topic page linked here; dropped as soon as the user picks another topic.
  const [focusTopicId, setFocusTopicId] = useState<string>(() => searchParams.get("focusTopicId")?.trim() ?? "");
  const chooseFocusTopic = (topic: string) => {
    setFocusTopic(topic);
    setFocusTopicId("");
  };
  const clearFocusTopic = () => chooseFocusTopic("");
  // "View evidence" on a forecast direction: the Topics tab opens on that topic, keeping its OpenAlex id.
  const viewEvidence = (topic: string, openalexTopicId: string) => {
    setFocusTopic(topic);
    setFocusTopicId(openalexTopicId);
    setActiveTab("topics");
  };
  const toggleForecastCompare = (topic: string) => {
    if (selectedTopics.includes(topic)) {
      setSelectedTopics(selectedTopics.filter((name) => name !== topic));
    } else if (selectedTopics.length >= FORECAST_COMPARE_MAX) {
      toast.warning(t("Trends compare limit"));
    } else {
      setSelectedTopics([...selectedTopics, topic]);
    }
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
      selectedTopics, scopeChoice, personalField,
    }), { replace: true });
  }, [
    yearFrom, yearTo, sortBy, minPapers, activeTab, verdictFilter, focusTopic, focusTopicId,
    subfields, topicsFilter,
    subfieldIds, topicIds,
    paperKinds, openAccessStatuses, providers, sources, languages, citationBands, sizeBands,
    selectedTopics, scopeChoice, personalField, setSearchParams
  ]);

  // Hook query: Trends Overview with all active filters. The chosen order applies to the Compare candidates here; on
  // the Topics tab the table sorts its own request, and the cards above it keep the verdict order.
  const overviewSortBy: TrendSortKey = activeTab === "compare" ? sortBy : "trend";
  const overviewParams = useMemo<TrendsOverviewParams>(() => ({
    ...(listScope === "mine" ? { scope: listScope, ...(personalField ? { field: personalField } : {}) } : {}),
    yearFrom,
    yearTo,
    sortBy: overviewSortBy,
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
    listScope, personalField, yearFrom, yearTo, overviewSortBy, minPapers, subfields, topicsFilter,
    subfieldIds, topicIds, paperKinds, openAccessStatuses, providers, sources, languages, citationBands, sizeBands,
  ]);
  const { data, isLoading, isFetching, isError, isPlaceholderData } = useTrendsOverview(overviewParams, { enabled: !showingForecast });
  // keepPreviousData shows the last result while new filters load; it must not pass for the new answer.
  const showingStaleData = Boolean(data) && isPlaceholderData && isFetching;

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

  // The Topics tab explains a topic only once one is focused; nothing is requested for a default pick.
  const activeFocusTopic = focusTopic;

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

    if (data?.listScope === "mine" && listScope === "mine" && personalScope?.fields.length) return personalField || personalScope.fields.join(", ");

    // Without a filter the page covers the whole IT scope the backend tests (trend.scope.ts), not all of OpenAlex.
    return parts.length > 0 ? parts.join(" → ") : t("Information Technology scope");
  }, [data, subfieldIds, subfields, topicIds, topicsFilter, listScope, personalScope, personalField, t]);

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
    !!activeFocusTopic && activeTab === "topics"
  );

  const explainMutation = useExplainTrend();
  // Explain history is per account; signed-out visitors would only get 401s.
  const explainHistoryQuery = useTrendExplainHistory({ topic: activeFocusTopic, limit: 5 }, signedIn && activeTab === "topics" && !!activeFocusTopic);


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
    // The same topic as the "Top rising topic" card. The server picks it among all tested topics; the page holds only the first few.
    const fastest = data.fastestRising !== undefined ? data.fastestRising : summary.fastest;
    return fastest
      ? `${counts} ${t("{{topic}} grows fastest: its share rises by {{change}}% a year.", { topic: fastest.topic, change: fastest.relativeChangePct.toFixed(1) })}`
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

  const header = (
    <PageHeader
      title="Research Trend Workbench"
      description={t("Trends page journey description")}
      lede={showingForecast ? undefined : lede}
      eyebrow={showingForecast ? undefined : (
        <>
          <span>{scopeString}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{yearFrom}–{yearTo}</span>
          {showingStaleData ? (
            // The count still belongs to the previous filters, and a first-time filter can take OpenAlex a minute.
            <span role="status" className="inline-flex items-center gap-1.5 text-primary">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{t("Applying scope filters...")}
            </span>
          ) : data?.totalPapersInWindow ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{t("{{count}} papers", { count: formatNumber(data.totalPapersInWindow) })}</span>
            </>
          ) : null}
          <DataSourceBadge source={data?.dataSource} />
        </>
      )}
      // A report covers one scope, so the comparison has no report button; its rows link to each topic instead.
      actions={showingForecast || activeTab === "compare" ? undefined : (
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
      )}
      facets={showingForecast ? undefined : (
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
            advancedFacets={[
              { facet: "Paper Types", buckets: data?.facets?.paperKinds, active: paperKinds },
              { facet: "Open Access", buckets: data?.facets?.openAccessStatuses, active: openAccessStatuses },
              { facet: "Providers", buckets: data?.facets?.providers, active: providers },
              { facet: "Top Sources", buckets: data?.facets?.topSources, active: sources },
              { facet: "Languages", buckets: data?.facets?.languages?.map((bucket) => ({ ...bucket, name: formatLanguageName(bucket.id) })), active: languages },
              { facet: "Citation Bands", buckets: data?.facets?.citationBands, active: citationBands },
            ]}
            onToggleFacet={(facet, value) => handleBucketClick(facet, value)}
          />
        </>
      )}
    />
  );

  const forecastContent = (
    <div className="space-y-5">
      <ForecastTab scope={listScope} field={personalField} onFieldChange={setFieldChoice} onViewEvidence={viewEvidence} compareTopics={selectedTopics} onToggleCompare={toggleForecastCompare} />
      <EarlySignalsSection
        open={earlySignalsOpen}
        onOpenChange={setEarlySignalsOpen}
        scrollIntoViewOnOpen={initialTab.openEarlySignals}
        subfieldIds={subfieldIds}
        topicIds={topicIds}
      />
      <ForecastCompareBar
        topics={selectedTopics}
        onCompare={() => setActiveTab("compare")}
        onClear={() => setSelectedTopics([])}
      />
    </div>
  );

  const content = showingForecast ? forecastContent : isLoading && !data ? (
    <div role="status" className="flex h-96 w-full flex-col items-center justify-center gap-3">
      <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{t("Loading trends data...")}</p>
    </div>
  ) : isError ? (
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
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {listScope === "mine" && <Button type="button" onClick={() => changeListScope("all")}>{t("Trends scope show all")}</Button>}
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

      <div aria-busy={showingStaleData} className={`w-full transition-opacity duration-200 ${showingStaleData ? "pointer-events-none select-none opacity-40" : ""}`}>
        {activeTab === "topics" && (
          <TopicsTab
            data={data}
            barChartData={barChartData}
            keywordsData={keywordsData}
            sortBy={sortBy}
            setSortBy={setSortBy}
            navigate={navigate}
            getTopicTrendTarget={openTopicTarget}
            getRisingKeywordTarget={getRisingKeywordTarget}
            selectedTopics={selectedTopics}
            setSelectedTopics={setSelectedTopics}
            setActiveTab={setActiveTab}
            setFocusTopic={chooseFocusTopic}
            focusPanel={activeFocusTopic ? (
              <TopicFocusPanel topic={activeFocusTopic} onClear={clearFocusTopic}>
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
              </TopicFocusPanel>
            ) : undefined}
            verdictFilter={verdictFilter}
            setVerdictFilter={setVerdictFilter}
            sizeBands={sizeBands}
            setSizeBands={setSizeBands}
            overviewParams={overviewParams}
            scopeParams={scopeParams}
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

      </div>
    </div>
  );

  return (
    <div className="w-full">
      {header}
      {!showingForecast && <ScopeNotice notice={data?.scopeNotice} className="mb-4" />}
      {!showingForecast && hasAnyFilter && data?.topics?.length && !showingStaleData && (data.totalPapersInWindow ?? NARROW_SCOPE_PAPERS) < NARROW_SCOPE_PAPERS ? (
        <p role="status" className="mb-4 rounded-xl bg-apricot-soft px-3 py-2.5 text-xs text-foreground">
          {t("This scope is narrow. Treat growth signals as exploratory unless supporting evidence volume is high.")}
        </p>
      ) : null}
      <div className="space-y-6">
        {signedIn && <PersonalScopeBar value={listScope} onChange={changeListScope} personal={personalScope} field={personalField} onFieldChange={setFieldChoice} />}
        <Tabs items={tabItems} value={activeTab} onValueChange={setActiveTab} label={t("Trend analysis sections")} idBase="trends" />
        <div id="trends-tab-panels" className="w-full scroll-mt-24">
          <TabPanel idBase="trends" value={activeTab}>{content}</TabPanel>
        </div>
      </div>
    </div>
  );
}
