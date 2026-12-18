import React, { useMemo, type ReactNode } from "react";
import { ResponsiveContainer, Area, AreaChart } from "recharts";
import type { TrendSizeBand, TrendingTopic, TrendsOverview, YearlyCount } from "@trend/shared-types";
import { type RisingKeywordRow, type TrendBarChartDatum } from "./trends-shared.components";
import { formatSigned, getTopRisingTopic, type TrendSortKey } from "../../../pages/trends.insights";
import { SizeBandFilter, TopicCrossLabels } from "./size-band-filter";
import { TrendIntro, TrendVerdictBadge, formatRelativeChange } from "./trend-verdict-badge";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";
import { formatShiftCounts, formatShiftPeriods, formatShiftStats, isShiftSignificant } from "../trend-source";
import { useTrendsOverviewPages } from "../hooks/use-trends";
import type { TrendsOverviewParams } from "../api/trends.api";
import { VERDICT_PAGE_SIZE, VerdictFilterChips, useVerdictListCaption, type VerdictFilter } from "./verdict-filter";
import {
  Compass,
  LineChart,
  Search,
  GitCompare,
  Sparkles,
  AlertTriangle,
  ChevronRight,
  FileText,
  HelpCircle,
  Flame,
  Zap,
  ArrowRight,
  TrendingUp,
  ArrowDown,
  ArrowUpDown
} from "lucide-react";
import { toast } from "sonner";
import { buildTrendScopedUrl } from "../trend-navigation";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import type { TrendTabId } from "../../../pages/trends.url";

interface TopicsTabProps {
  data: TrendsOverview;
  barChartData: TrendBarChartDatum[];
  keywordsData: RisingKeywordRow[];
  /** Order of the topic table; the server sorts every tested topic, not only the loaded pages. */
  sortBy: TrendSortKey;
  setSortBy: (value: TrendSortKey) => void;
  navigate: (path: string) => void;
  getTopicTrendTarget: (topic: string) => string;
  getRisingKeywordTarget: (keyword: string) => string;
  selectedTopics: string[];
  setSelectedTopics: (topics: string[]) => void;
  setActiveTab: (tab: TrendTabId) => void;
  setFocusTopic: (topic: string) => void;
  /** Panel of the focused topic (trend evidence + AI explanation); the page passes it only while a topic is focused. */
  focusPanel?: ReactNode;
  /** Verdict shown in the topic table ("all" = every tested topic). */
  verdictFilter: VerdictFilter;
  setVerdictFilter: (value: VerdictFilter) => void;
  /** Same scope as the overview request; the table pages through it. */
  sizeBands: TrendSizeBand[];
  setSizeBands: (bands: TrendSizeBand[]) => void;
  overviewParams: TrendsOverviewParams;
  scopeParams?: {
    yearFrom: number;
    yearTo: number;
    subfieldIds: string[];
    subfields: string[];
    topicIds: string[];
    topicsFilter: string[];
    paperKinds: string[];
    openAccessStatuses: string[];
    providers: string[];
    sources: string[];
    languages: string[];
    citationBands: string[];
  };
}

export function TopicsTab({
  data,
  barChartData,
  keywordsData,
  sortBy,
  setSortBy,
  navigate,
  getTopicTrendTarget,
  selectedTopics,
  setSelectedTopics,
  setActiveTab,
  setFocusTopic,
  focusPanel,
  verdictFilter,
  setVerdictFilter,
  sizeBands,
  setSizeBands,
  overviewParams,
  scopeParams,
}: TopicsTabProps) {
  const { t } = useI18n();
  const verdictCaption = useVerdictListCaption();
  const topicPages = useTrendsOverviewPages({
    ...overviewParams,
    sortBy,
    limit: VERDICT_PAGE_SIZE,
    ...(verdictFilter === "all" ? {} : { verdict: verdictFilter }),
  });
  const pagedTopics = useMemo(() => topicPages.data?.pages.flatMap((page) => page.topics) ?? [], [topicPages.data]);
  const matchedTopicCount = topicPages.data?.pages[0]?.matchedTopicCount ?? pagedTopics.length;
  // Rows from OpenAlex carry the log odds ratio test; the local fallback does not.
  const buildScopedUrl = (path: string, baseParams: Record<string, string>) => buildTrendScopedUrl(path, baseParams, scopeParams);

  const getScopedSearchTarget = (query: string) => {
    return scopeParams
      ? buildScopedUrl("/home", { q: query })
      : `/home?q=${encodeURIComponent(query)}`;
  };

  const getScopedReportTarget = (topic: string) => {
    return scopeParams
      ? buildScopedUrl("/reports", {
          create: "true",
          topic,
          query: `Analyze research trends and gaps for ${topic}`,
        })
      : `/reports?create=true&topic=${encodeURIComponent(topic)}&query=${encodeURIComponent(`Analyze research trends and gaps for ${topic}`)}`;
  };

  const personal = data.listScope === "mine";
  const strongestTopic = useMemo(() => getTopRisingTopic(data.topics ?? []), [data.topics]);

  const earlyKeyword = useMemo(() => {
    if (!keywordsData || keywordsData.length === 0) return null;
    const strong = keywordsData.filter(k => isShiftSignificant(k.shift));
    if (strong.length === 0) return null;
    return [...strong].sort((a, b) => b.shift.z - a.shift.z)[0];
  }, [keywordsData]);

  const exploratorySignal = useMemo(() => {
    if (!keywordsData || keywordsData.length === 0) return null;
    const weak = keywordsData.filter(k => !isShiftSignificant(k.shift));
    if (weak.length === 0) return null;
    return [...weak].sort((a, b) => b.shift.z - a.shift.z)[0];
  }, [keywordsData]);

  // Rows keep the server order. Before the first page arrives, show the overview's own top topics; they are in
  // verdict order, so they only stand in for that sort.
  const sortedTopics: Array<Pick<TrendingTopic, "topic" | "taxonomy" | "totalPapers" | "classification" | "crossTopic">> =
    topicPages.data ? pagedTopics : verdictFilter === "all" && sortBy === "trend" ? barChartData : [];

  // 3. Logic cho các nút hành động
  const handleCompare = (topic: string) => {
    if (selectedTopics.includes(topic)) {
      setActiveTab("compare");
      toast.info(`"${topic}" is already in comparison.`);
      return;
    }
    if (selectedTopics.length >= 5) {
      toast.warning("You can compare up to 5 topics at once.");
      return;
    }
    setSelectedTopics([...selectedTopics, topic]);
    setActiveTab("compare");
    toast.success(`Added "${topic}" to Compare workbench.`);
  };

  const handleExplain = (topic: string) => {
    setFocusTopic(topic);
    toast.success(`Loaded "${topic}" for AI analysis explanation.`);
  };

  const getSignalQuality = (row: RisingKeywordRow) => {
    const detail = t("{{counts}} papers, {{stats}}, {{periods}}", {
      counts: formatShiftCounts(row.shift),
      stats: formatShiftStats(row.shift),
      periods: formatShiftPeriods(row.shift),
    });
    if (isShiftSignificant(row.shift)) {
      return {
        label: "Significant rising",
        shortLabel: "Significant rising",
        bg: "bg-sage-soft text-verdict-rising border-border",
        tooltip: detail,
      };
    }
    return {
      label: "Not significant",
      shortLabel: "Not significant",
      bg: "bg-surface-2 text-foreground-2 border-border",
      tooltip: detail,
    };
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="space-y-6">
        {focusPanel}
        {/* 1. Workflow Header Guide */}
        <div className="bg-surface-2 border border-border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 select-none">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-medium text-foreground">Signal Discovery Workflow</h3>
            </div>
            <p className="text-xs text-slate-555 dark:text-muted-foreground leading-relaxed max-w-3xl">
              {personal ? t("Trends scope workflow note") : "Uncover promising research directions inside the current dataset. Review the strongest topics, discover early keywords inside papers, and move directly to comparative plotting or AI reports."}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-455">
            <span>Find Signal</span>
            <ChevronRight className="w-3 h-3 text-foreground-2" />
            <span>Compare Scope</span>
            <ChevronRight className="w-3 h-3 text-foreground-2" />
            <span>Explain Trend</span>
          </div>
        </div>

        {/* 2. Top section: What should I read next? */}
        <div className={`grid grid-cols-1 gap-6 ${personal ? "" : "md:grid-cols-3"}`}>
          {/* Card 1: Strongest Topic */}
          <div className="relative overflow-hidden bg-primary-soft border border-border rounded-xl p-5 flex flex-col justify-between shadow-[0_4px_12px_rgba(0,0,0,0.02)] hover:shadow-md transition-all duration-300 group select-none">
            <div className="space-y-3.5 relative z-10">
              <div className="flex items-center gap-1.5 text-primary uppercase tracking-widest text-[9.5px] font-semibold bg-primary-soft px-2 py-0.5 rounded w-fit">
                <Flame className="w-3.5 h-3.5" />
                {t("Top rising topic")}
              </div>
              {strongestTopic ? (
                <>
                  <h4 className="text-base font-semibold text-foreground truncate" title={strongestTopic.topic}>
                    {strongestTopic.topic}
                  </h4>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <TrendVerdictBadge classification={strongestTopic.classification} size="sm" />
                    <span className="bg-white/80 border border-border text-foreground-2 px-2.5 py-1 rounded-lg text-[11px] font-medium">
                      <strong className="text-primary font-semibold">{formatRelativeChange(strongestTopic.classification, t)}</strong>
                    </span>
                    <span className="bg-white/80 border border-border text-foreground-2 px-2.5 py-1 rounded-lg text-[11px] font-medium">
                      Volume: <strong className="text-foreground font-semibold">{formatNumber(strongestTopic.totalPapers)}</strong>
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-455">{t("No topic shows a statistically significant rise in its share of publications in this scope.")}</p>
              )}
            </div>

            {/* Decal background icon */}
            <TrendingUp className="w-16 h-16 text-blue-500/10 absolute right-3 bottom-3 select-none pointer-events-none group-hover:scale-110 transition-transform duration-300" />

            {strongestTopic && (
              <button
                onClick={() => navigate(getTopicTrendTarget(strongestTopic.topic))}
                className="mt-5 relative z-10 px-3.5 py-1.5 bg-card hover:bg-primary/15 dark:hover:bg-slate-800 border border-primary/30 dark:border-primary/30 text-primary dark:text-primary rounded-xl text-[10.5px] font-semibold flex items-center gap-1.5 self-start transition-all shadow-sm active:scale-95 group/btn"
              >
                Open trend details
                <ArrowRight className="w-3.5 h-3.5 group-hover/btn:translate-x-0.5 transition-transform duration-350" />
              </button>
            )}
          </div>

          {/* Cards 2 and 3 are keywords of all of Computer Science: the same for every reader, so not shown for "my fields". */}
          {!personal && <>
          {/* Card 2: Early Keyword */}
          <div className="relative overflow-hidden bg-sage-soft border border-border rounded-xl p-5 flex flex-col justify-between shadow-[0_4px_12px_rgba(0,0,0,0.02)] hover:shadow-md transition-all duration-300 group select-none">
            <div className="space-y-3.5 relative z-10">
              <div className="flex items-center gap-1.5 text-verdict-rising uppercase tracking-widest text-[9.5px] font-semibold bg-sage-soft px-2 py-0.5 rounded w-fit">
                <Zap className="w-3.5 h-3.5" />
                {t("Significant Rising Keyword")}
              </div>
              {earlyKeyword ? (
                <>
                  <h4 className="text-base font-semibold text-foreground truncate capitalize" title={earlyKeyword.keyword}>
                    {earlyKeyword.keyword}
                  </h4>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                                          <>
                        <span className="bg-white/80 border border-border text-foreground-2 px-2.5 py-1 rounded-lg text-[11px] font-medium">
                          Papers A → B: <strong className="text-verdict-rising font-semibold">{formatShiftCounts(earlyKeyword.shift)}</strong>
                        </span>
                      </>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-455">No keywords available</p>
              )}
            </div>


            {earlyKeyword && (
              <button
                onClick={() => navigate(getScopedSearchTarget(earlyKeyword.keyword))}
                className="mt-5 relative z-10 px-3.5 py-1.5 bg-card hover:bg-sage-soft dark:hover:bg-slate-800 border border-emerald-250/30 dark:border-emerald-900/40 text-verdict-rising rounded-xl text-[10.5px] font-semibold flex items-center gap-1.5 self-start transition-all shadow-sm active:scale-95 group/btn"
              >
                Explore papers
                <ArrowRight className="w-3.5 h-3.5 group-hover/btn:translate-x-0.5 transition-transform duration-350" />
              </button>
            )}
          </div>

          {/* Card 3: Exploratory Signal */}
          <div className="relative overflow-hidden bg-apricot-soft border border-border rounded-xl p-5 flex flex-col justify-between shadow-[0_4px_12px_rgba(0,0,0,0.02)] hover:shadow-md transition-all duration-300 group select-none">
            <div className="space-y-3.5 relative z-10">
              <div className="flex items-center gap-1.5 text-foreground-2 uppercase tracking-widest text-[9.5px] font-semibold bg-apricot-soft px-2 py-0.5 rounded w-fit">
                <AlertTriangle className="w-3.5 h-3.5 text-foreground-2" />
                {t("Not Significant Keyword")}
              </div>
              {exploratorySignal ? (
                <>
                  <h4 className="text-base font-semibold text-foreground truncate capitalize" title={exploratorySignal.keyword}>
                    {exploratorySignal.keyword}
                  </h4>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                                          <>
                        <span className="bg-white/80 border border-border text-foreground-2 px-2.5 py-1 rounded-lg text-[11px] font-medium">
                          Papers A → B: <strong className="text-foreground-2 font-semibold">{formatShiftCounts(exploratorySignal.shift)}</strong>
                        </span>
                      </>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-455">{t("No keywords without significance")}</p>
              )}
            </div>

            {/* Decal background icon */}
            <Compass className="w-16 h-16 text-amber-500/10 dark:text-amber-400/5 absolute right-3 bottom-3 select-none pointer-events-none group-hover:scale-110 transition-transform duration-300" />

            {exploratorySignal && (
              <button
                onClick={() => navigate(getScopedSearchTarget(exploratorySignal.keyword))}
                className="mt-5 relative z-10 px-3.5 py-1.5 bg-card hover:bg-apricot-soft dark:hover:bg-slate-800 border border-amber-250/30 dark:border-amber-900/40 text-foreground-2 rounded-xl text-[10.5px] font-semibold flex items-center gap-1.5 self-start transition-all shadow-sm active:scale-95 group/btn"
              >
                Analyze exploratory papers
                <ArrowRight className="w-3.5 h-3.5 group-hover/btn:translate-x-0.5 transition-transform duration-350" />
              </button>
            )}
          </div>
          </>}
        </div>

        <TrendIntro className="rounded-xl border border-border bg-surface-2 px-4 py-2" />

        {/* 3. Main Data Area: Ranked Topics vs. Emerging Keywords */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

          {/* Left: Ranked Topics Table (7 columns; the whole width without the keywords) */}
          <div className={`${personal ? "lg:col-span-12" : "lg:col-span-7"} bg-card border border-border rounded-xl p-0 shadow-sm overflow-hidden flex flex-col`}>
            <div className="p-5 pb-4 border-b border-border select-none">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h3 className="text-base font-medium text-foreground">
                    Top Ranked Topics by Scope
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                    {verdictCaption(sortedTopics.length, matchedTopicCount, verdictFilter)}.{" "}
                    {t("Every topic of the Information Technology scope is tested. Use the filters to narrow the list.")}
                  </p>
                </div>
                <span className="text-[9px] bg-primary-soft text-primary border border-border px-2 py-1 rounded font-medium uppercase tracking-wider">
                  {t("Active sort")}: {sortBy === "total" ? t("Total papers") : t("Trend")}
                </span>
              </div>
              <VerdictFilterChips
                className="mt-3"
                value={verdictFilter}
                onChange={setVerdictFilter}
                counts={data.verdictCounts}
                tested={data.testedTopicCount ?? data.topics.length}
              />
              <SizeBandFilter className="mt-2" value={sizeBands} onChange={setSizeBands} cutoffs={data.crossTopic?.bandCutoffs} />
            </div>

            <div id="trend-topic-table" aria-busy={topicPages.isPlaceholderData} className={`flex-1 overflow-x-auto select-text scroll-mt-24 transition-opacity ${topicPages.isPlaceholderData ? "opacity-50" : ""}`}>
              <table className="w-full min-w-[880px] text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-surface-2 border-b border-border select-none">
                  <tr>
                    <th className="pl-5 pr-2 py-3 font-semibold w-16 text-center whitespace-nowrap">Rank</th>
                    <th className="px-4 py-3 font-semibold min-w-[260px] whitespace-nowrap">Topic</th>
                    <th
                      className="px-3 py-3 font-semibold cursor-pointer transition-colors hover:text-primary dark:hover:text-blue-400 text-left whitespace-nowrap min-w-[190px]"
                      onClick={() => setSortBy("trend")}
                      aria-sort={sortBy === "trend" ? "descending" : "none"}
                    >
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        {t("Trend")}
                        {sortBy === "trend" ? (
                          <ArrowDown className="w-3.5 h-3.5 text-primary" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-foreground-2" />
                        )}
                      </span>
                    </th>
                    <th className="px-3 py-3 font-semibold text-left whitespace-nowrap min-w-[120px]">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        {t("Relative change")}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <HelpCircle className="w-3.5 h-3.5 text-muted-foreground cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-[280px] bg-popover text-popover-foreground border shadow-md p-3 text-xs">
                            {t("Relative change of the topic's share, per year")}
                          </TooltipContent>
                        </Tooltip>
                      </span>
                    </th>
                    <th
                      className="px-3 py-3 font-semibold cursor-pointer transition-colors hover:text-primary dark:hover:text-blue-400 text-right whitespace-nowrap min-w-[90px]"
                      onClick={() => setSortBy("total")}
                      aria-sort={sortBy === "total" ? "descending" : "none"}
                    >
                      <span className="inline-flex items-center gap-1 justify-end w-full whitespace-nowrap">
                        {t("Papers")}
                        {sortBy === "total" ? (
                          <ArrowDown className="w-3.5 h-3.5 text-primary" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-foreground-2" />
                        )}
                      </span>
                    </th>
                    <th className="pr-5 pl-2 py-3 font-semibold text-center whitespace-nowrap min-w-[110px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedTopics.map((entry, idx) => {
                    const classification = entry.classification;
                    const relativeText = formatRelativeChange(classification, t);
                    const changeColor = classification.verdict === "rising"
                      ? "text-verdict-rising"
                      : classification.verdict === "declining"
                        ? "text-verdict-declining"
                        : "text-foreground-2 dark:text-muted-foreground";

                    return (
                      <tr key={idx} className="hover:bg-surface-2 dark:hover:bg-slate-800/10 transition-colors">
                        <td className="pl-5 pr-2 py-3 text-center font-medium text-muted-foreground font-mono text-xs">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-foreground leading-snug text-sm">
                              {entry.topic}
                            </span>
                            {entry.taxonomy?.scopeLayer === "application" && (
                              <span
                                className="w-fit self-start cursor-help rounded-full border border-teal-300 bg-teal-50 px-1.5 py-px text-[10px] font-medium text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/30 dark:text-teal-300"
                                title={t("Layer 3 of the IT scope: an application topic from another field, chosen by the project team")}
                              >
                                {t("Application topic")}
                              </span>
                            )}
                            {entry.taxonomy && (
                              <span className="text-[10.5px] text-muted-foreground font-semibold truncate max-w-[170px]" title={`${entry.taxonomy.domainName} / ${entry.taxonomy.fieldName}`}>
                                {entry.taxonomy.domainName} / {entry.taxonomy.fieldName}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <TrendVerdictBadge classification={classification} size="sm" />
                            <TopicCrossLabels labels={entry.crossTopic} />
                          </div>
                        </td>
                        <td className="px-3 py-3 align-top">
                          {classification.verdict === "insufficient" ? (
                            <span className="text-[11px] font-semibold text-muted-foreground">—</span>
                          ) : (
                            <span className={`font-mono text-sm font-semibold ${changeColor}`}>{relativeText ?? "—"}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-foreground-2 align-top">
                          {formatNumber(entry.totalPapers)}
                        </td>
                        <td className="pr-5 pl-2 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => navigate(getTopicTrendTarget(entry.topic))}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <LineChart className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Open detailed trend analysis
                              </TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => navigate(getScopedSearchTarget(entry.topic))}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <Search className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Search papers matching this topic
                              </TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => handleCompare(entry.topic)}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <GitCompare className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Add topic to Compare tab
                              </TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => handleExplain(entry.topic)}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Explain trend using AI model
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {topicPages.data && sortedTopics.length === 0 && (
                <p className="p-5 text-sm text-muted-foreground">{t("No tested topic has this verdict in this scope.")}</p>
              )}
            </div>
            {topicPages.hasNextPage && (
              <div className="border-t border-border p-3 text-center">
                <button
                  type="button"
                  onClick={() => void topicPages.fetchNextPage()}
                  disabled={topicPages.isFetchingNextPage}
                  className="h-9 rounded-lg border border-border px-4 text-xs font-medium text-primary transition-colors hover:border-primary/30 hover:bg-primary/15 disabled:opacity-60 dark:text-primary dark:hover:bg-primary/15"
                >
                  {topicPages.isFetchingNextPage ? t("Loading...") : t("Show more topics")}
                </button>
              </div>
            )}
          </div>

          {/* Right: Emerging Keywords Table (5 columns), of all of Computer Science like the keyword cards above */}
          {!personal && (
          <div className="lg:col-span-5 bg-card border border-border rounded-xl p-0 shadow-sm overflow-hidden flex flex-col">
            <div className="p-5 pb-4 border-b border-border select-none">
              <h3 className="text-base font-medium text-foreground">Emerging Keywords</h3>
              <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                {t("Keywords whose share of papers changed between two periods. Click icons to act.")}
              </p>
            </div>

            <div className="flex-1 overflow-x-auto select-text">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-surface-2 border-b border-border select-none">
                  <tr>
                    <th className="pl-5 pr-2 py-3 font-semibold">Keyword</th>
                    <th className="px-3 py-3 font-semibold text-right">{t("Papers A → B")}</th>
                    <th className="px-3 py-3 font-semibold text-right" title={t("Test statistic of the keyword shift: larger means stronger evidence of a rise.")}>z</th>
                    <th className="px-2 py-3 font-semibold text-center">Trend</th>
                    <th className="pr-5 pl-2 py-3 font-semibold text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {keywordsData.map((row, idx) => {
                    const quality = getSignalQuality(row);
                    const keywordGrowthColor = isShiftSignificant(row.shift)
                      ? "text-verdict-rising font-medium"
                      : "text-muted-foreground font-semibold";

                    return (
                      <tr key={idx} className="hover:bg-surface-2 dark:hover:bg-slate-800/10 transition-colors">
                        <td className="pl-5 pr-2 py-3">
                          <div className="flex flex-col gap-1 items-start">
                            <span className="font-medium text-foreground capitalize leading-snug text-[13.5px]">
                              {row.keyword}
                            </span>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[8.5px] font-semibold cursor-help select-none ${quality.bg}`}
                                >
                                  {quality.shortLabel}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent className="bg-popover text-popover-foreground border shadow-sm text-xs">
                                {quality.tooltip}
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-foreground-2">
                                                      <div className="flex flex-col items-end leading-tight">
                              <span>{formatShiftCounts(row.shift)}</span>
                            </div>
                        </td>
                        <td className={`px-3 py-3 text-right font-mono text-xs ${keywordGrowthColor}`}>
                          {formatSigned(row.shift.z, 1)}
                        </td>
                        <td className="px-2 py-1.5">
                          {row.yearlyBreakdown && row.yearlyBreakdown.length > 0 && (
                            <div className="flex justify-center items-center">
                              <div className="h-6 w-14 opacity-80 hover:opacity-100 transition-opacity">
                                <ResponsiveContainer width="100%" height="100%">
                                  <AreaChart data={row.yearlyBreakdown.map((y: YearlyCount) => ({ year: String(y.year), count: y.count }))}>
                                    <Area type="monotone" dataKey="count" stroke="#10b981" fill="#ecfdf5" strokeWidth={1.5} fillOpacity={0.4} />
                                  </AreaChart>
                                </ResponsiveContainer>
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="pr-5 pl-2 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5 select-none">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => navigate(getScopedSearchTarget(row.keyword))}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <Search className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Search papers matching this keyword
                              </TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => navigate(getScopedReportTarget(row.keyword))}
                                  className="p-1 text-muted-foreground hover:text-primary dark:hover:text-primary hover:bg-surface-2 dark:hover:bg-slate-800 rounded transition-colors"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent className="text-xs bg-popover text-popover-foreground border shadow-sm">
                                Generate AI research report
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {keywordsData.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center py-10 text-xs text-muted-foreground italic select-none">
                        No rising keywords found matching current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}

        </div>

      </div>
    </TooltipProvider>
  );
}
