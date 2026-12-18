import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendsOverview } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { formatCompactNumber, formatNumber } from "@/utils";
import { useI18n } from "@/i18n";
import { formatPercent, hasCitationTotals, hasPpTop10, WORLD_AVERAGE_PP_TOP10, type TimelinePoint, type TrendMetricMode } from "../trend-impact";
import { formatShiftCounts, isShiftSignificant } from "../trend-source";
import { buildTrendScopedUrl } from "../trend-navigation";
import type { TrendsOverviewParams } from "../api/trends.api";
import type { RisingKeywordLike } from "../../../pages/trends.insights";
import { DataSourceBadge } from "./trend-data-source";
import { CrossTopicSection } from "./cross-topic-section";
import { TrendIntro } from "./trend-verdict-badge";
import { TrendTopicWorkspace } from "./trend-topic-workspace";
import type { VerdictFilter } from "./verdict-filter";

interface OverviewTabProps {
  data: TrendsOverview;
  overviewParams: TrendsOverviewParams;
  metricMode: TrendMetricMode;
  setMetricMode: (mode: TrendMetricMode) => void;
  datasetMode: "corpus" | "displayed";
  setDatasetMode: (mode: "corpus" | "displayed") => void;
  peakYear: { year: string; value: number } | null;
  timelineChartData: TimelinePoint[];
  fastestKeyword: RisingKeywordLike | null;
  navigate: (path: string) => void;
  getTopicTrendTarget: (topic: string, openalexTopicId?: string) => string;
  verdictFilter: VerdictFilter;
  onClearVerdict: () => void;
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

type Translate = ReturnType<typeof useI18n>["t"];

const AXIS_TICK = { fontSize: 12, fill: "hsl(var(--muted-foreground))" };

/** One-sentence reading of the emerging keyword. With the shift test the
 *  verdict comes from q; without it (local fallback) the small-base rule applies. */
function describeKeywordInsight(keyword: RisingKeywordLike, t: Translate): string {
  const values = { keyword: keyword.keyword, counts: formatShiftCounts(keyword.shift) };
  return isShiftSignificant(keyword.shift)
    ? t("{{keyword}} is a clearly rising keyword ({{counts}} papers).", values)
    : t("{{keyword}} is rising, but not clearly enough ({{counts}} papers), so treat it as exploratory.", values);
}

/** Data-driven reading of the chart: the highest complete year of the series. */
function describeTimelineTakeaway(
  mode: TrendMetricMode,
  points: TimelinePoint[],
  lastCompleteYear: number | undefined,
  t: Translate,
): string | null {
  const complete = points.filter((point) => !lastCompleteYear || Number(point.year) <= lastCompleteYear);
  const pool = complete.length > 0 ? complete : points;
  const top = [...pool].sort((a, b) => b.value - a.value)[0];
  if (!top) return null;
  if (mode === "pp_top10") {
    return t("PP(top 10%) is highest in {{year}} ({{value}}) among complete years; 10% is the world average.", {
      year: top.year,
      value: formatPercent(top.value),
    });
  }
  if (mode === "papers") {
    return t("Publication activity is highest in {{year}} ({{value}} papers) among complete years.", {
      year: top.year,
      value: formatNumber(top.value),
    });
  }
  return t("Citation values are highest in {{year}}; older papers have had more time to collect citations.", { year: top.year });
}

function timelineTitle(mode: TrendMetricMode, datasetMode: "corpus" | "displayed", t: Translate): string {
  if (mode === "pp_top10") return t("Share of highly cited papers, PP(top 10%)");
  if (mode === "papers") return datasetMode === "corpus" ? t("Publication activity by year") : t("Displayed topic activity by year");
  if (mode === "citations_total") return t("Citation impact of papers published each year");
  return t("Average citation impact by publication year");
}

function timelineDescription(mode: TrendMetricMode, datasetMode: "corpus" | "displayed", t: Translate): string {
  if (mode === "pp_top10") {
    return t("Shows the share of each year's papers that are among the 10% most cited works of the same year, type and subfield. 10% is the world average, so values above the dashed line mean more highly cited papers than expected.");
  }
  if (mode === "papers") {
    return datasetMode === "corpus"
      ? t("Shows how many active papers in the selected dataset were published each year. Use this to judge research activity.")
      : t("This chart sums yearly paper counts for the topics currently shown below, not necessarily every paper in the corpus.");
  }
  if (mode === "citations_total") return t("Sums current cited-by counts for papers published in each year. Older papers usually have more time to collect citations.");
  return t("Shows average current citations per paper for each publication year. Useful for normalized impact, but newer years are citation-young.");
}

export function OverviewTab({
  data,
  overviewParams,
  metricMode,
  setMetricMode,
  datasetMode,
  setDatasetMode,
  peakYear,
  timelineChartData,
  fastestKeyword,
  navigate,
  getTopicTrendTarget,
  verdictFilter,
  onClearVerdict,
  scopeParams,
}: OverviewTabProps) {
  const { t } = useI18n();
  const hasPp = hasPpTop10(data.citationTrend);
  const hasTotals = hasCitationTotals(data.citationTrend);

  const getScopedSearchTarget = (query: string) =>
    scopeParams ? buildTrendScopedUrl("/home", { q: query }, scopeParams) : `/home?q=${encodeURIComponent(query)}`;

  const metricOptions = [
    { value: "papers" as const, label: t("Papers") },
    ...(hasPp
      ? [{ value: "pp_top10" as const, label: t("PP(top 10%)") }]
      : hasTotals
        ? [{ value: "citations_total" as const, label: t("Total Citations") }, { value: "citations_avg" as const, label: t("Avg Citations") }]
        : []),
  ];

  const CustomTimelineTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number; payload: TimelinePoint }>; label?: string }) => {
    const first = payload?.[0];
    if (!active || !first || !label) return null;
    const { value, payload: point } = first;
    const isYtd = data.lastCompleteYear ? parseInt(label, 10) > data.lastCompleteYear : false;
    const [labelText, explanation] =
      metricMode === "pp_top10"
        ? ["PP(top 10%)", t("Share of the year's papers among the 10% most cited works of the same year, type and subfield. 10% is the world average.")]
        : metricMode === "papers"
          ? [t("Papers"), t("Publication activity in the selected dataset.")]
          : metricMode === "citations_total"
            ? [t("Total Citations"), t("These are current citations of papers published in this year, not citations received during this year.")]
            : [t("Avg Citations"), t("These are current average citations of papers published in this year, not citations received during this year.")];
    return (
      <div className="max-w-[280px] space-y-1.5 rounded-lg border border-border bg-card px-3 py-2.5 text-xs shadow-md">
        <p className="font-medium text-foreground">
          {label}
          {isYtd ? <span className="ml-1.5 rounded-pill bg-apricot-soft px-1.5 py-0.5 text-[10px] text-foreground-2">YTD</span> : null}
        </p>
        <p className="font-mono text-primary">{labelText}: {metricMode === "pp_top10" ? formatPercent(value) : formatNumber(value)}</p>
        {metricMode === "pp_top10" && point.topCount !== undefined && point.papers !== undefined ? (
          <p className="text-muted-foreground">{t("{{value}}% ({{top}} of {{n}} papers)", { value: value.toFixed(1), top: formatNumber(point.topCount), n: formatNumber(point.papers) })}</p>
        ) : null}
        <p className="leading-normal text-muted-foreground">{explanation}</p>
        {isYtd ? <p className="border-t border-border pt-1 text-muted-foreground">{t("Warning: This year is year-to-date. Data is incomplete.")}</p> : null}
      </div>
    );
  };

  const takeaway = describeTimelineTakeaway(metricMode, timelineChartData, data.lastCompleteYear, t);
  const yearToIsYtd = Boolean(data.yearTo && data.yearTo > data.lastCompleteYear);
  // The "may look lower" warning only holds while the running year is still below the last complete one.
  const ytdCount = data.yearlyTotalPapers?.find((row) => row.year === data.yearTo)?.count;
  const lastCompleteCount = data.yearlyTotalPapers?.find((row) => row.year === data.lastCompleteYear)?.count;
  const ytdAlreadyHigher = ytdCount !== undefined && lastCompleteCount !== undefined && ytdCount >= lastCompleteCount;

  return (
    <div className="space-y-5">
      <TrendTopicWorkspace data={data} overviewParams={overviewParams} verdictFilter={verdictFilter} onClearVerdict={onClearVerdict} />

      <StatGrid>
        <StatTile tone="primary" label={t("Papers")} value={formatNumber(data.totalPapersInWindow)} hint={t("after filters")} />
        <StatTile
          tone="teal"
          label={t("Topics shown")}
          value={formatNumber(data.topics?.length || 0)}
          hint={t("of {{count}} topics tested", { count: formatNumber(data.testedTopicCount ?? data.topics?.length ?? 0) })}
        />
        <StatTile tone="sage" label={t("Rising Keywords")} value={formatNumber(data.risingKeywords?.length ?? 0)} />
        <StatTile tone="apricot" label={t("Window")} value={`${data.yearFrom ?? "-"}–${data.lastCompleteYear ?? "-"}`} hint={yearToIsYtd ? t("{{year}} is YTD.", { year: data.yearTo }) : undefined} />
      </StatGrid>

      <Panel aria-labelledby="trend-timeline-title">
        <PanelHeader
          title={<span id="trend-timeline-title">{timelineTitle(metricMode, datasetMode, t)}</span>}
          description={timelineDescription(metricMode, datasetMode, t)}
          actions={
            <>
              <DataSourceBadge source={data.dataSource} />
              {metricOptions.length > 1 ? (
                <SegmentedControl
                  aria-label={t("Metric")}
                  size="sm"
                  value={metricMode}
                  onValueChange={(mode) => {
                    setMetricMode(mode);
                    if (mode !== "papers") setDatasetMode("corpus");
                  }}
                  options={metricOptions}
                />
              ) : null}
              {metricMode === "papers" ? (
                <SegmentedControl
                  aria-label={t("Dataset")}
                  size="sm"
                  value={datasetMode}
                  onValueChange={setDatasetMode}
                  options={[{ value: "corpus", label: t("Corpus") }, { value: "displayed", label: t("Displayed") }]}
                />
              ) : null}
            </>
          }
        />
        <PanelBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            {peakYear ? (
              <span className="rounded-pill bg-primary-soft px-2.5 py-1 font-mono text-foreground">
                {t("Peak")}: {peakYear.year} · {metricMode === "pp_top10" ? formatPercent(peakYear.value) : formatCompactNumber(peakYear.value)}
              </span>
            ) : null}
            {metricMode !== "papers" ? <span>{t("Citation modes use full current dataset only.")}</span> : null}
            {yearToIsYtd ? (
              <span>
                {ytdAlreadyHigher
                  ? t("{{year}} is still running and OpenAlex keeps adding works to it, so it is left out of the peak and of every test.", { year: data.yearTo })
                  : t("{{year}} is year-to-date, so the final point may look lower until the year completes.", { year: data.yearTo })}
              </span>
            ) : null}
          </div>
          {takeaway ? <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-foreground-2">{takeaway}</p> : null}
          <div role="img" aria-label={timelineTitle(metricMode, datasetMode, t)} className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineChartData} margin={{ top: 14, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={8} minTickGap={30} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={64}
                  tick={AXIS_TICK}
                  tickFormatter={metricMode === "pp_top10" ? (value: number) => `${value}%` : formatCompactNumber}
                  domain={metricMode === "pp_top10" ? [0, (dataMax: number) => Math.max(dataMax, WORLD_AVERAGE_PP_TOP10 * 1.2)] : undefined}
                />
                <Tooltip content={<CustomTimelineTooltip />} />
                {metricMode === "pp_top10" ? (
                  <ReferenceLine y={WORLD_AVERAGE_PP_TOP10} stroke="hsl(var(--muted-foreground))" strokeDasharray="6 4" label={{ value: t("10% = world average"), position: "insideBottomRight", fill: "hsl(var(--muted-foreground))", fontSize: 10 }} />
                ) : null}
                {peakYear ? <ReferenceLine x={peakYear.year} stroke="hsl(var(--primary))" strokeDasharray="4 4" strokeOpacity={0.6} /> : null}
                <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" strokeWidth={2.25} fill="hsl(var(--primary))" fillOpacity={0.08} activeDot={{ r: 5, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2 }} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {hasPp
              ? t("This chart shows how the current dataset changes over time. Use Papers for activity and PP(top 10%) for the share of highly cited papers; 10% is the world average.")
              : t("This chart shows how the current dataset changes over time. Use Papers for activity, Total Citations for accumulated impact, and Avg Citations for normalized impact.")}
          </p>
        </PanelBody>
      </Panel>

      <Panel aria-labelledby="trend-keyword-title" className="px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id="trend-keyword-title" className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">{t("Supplementary: emerging keyword")}</h2>
            <p className="text-sm text-foreground-2">
              {fastestKeyword ? describeKeywordInsight(fastestKeyword, t) : t("No strong trend signals detected in the current scope.")}
            </p>
            <TrendIntro />
          </div>
          {fastestKeyword ? (
            <Button type="button" variant="outline" size="sm" onClick={() => navigate(getScopedSearchTarget(fastestKeyword.keyword))}>{t("Search keyword")}</Button>
          ) : null}
        </div>
      </Panel>

      <CrossTopicSection analysis={data.crossTopic} getTopicTrendTarget={getTopicTrendTarget} />
    </div>
  );
}
