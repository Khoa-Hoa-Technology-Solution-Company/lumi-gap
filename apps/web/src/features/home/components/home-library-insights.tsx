import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, TrendingUp } from "lucide-react";
import type { HomeOverview, YearlyCount } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { cn } from "@/utils/cn";
import { useHomeOverview } from "../hooks/use-home-overview";
import { LITERATURE_PATH } from "../utils/home-search";

const STATE_CLASS = "home-insights-state grid justify-items-start gap-2 px-5 pb-5 text-[13px] text-muted-foreground";

/** Papers or citations per publication year for the whole library. */
export function HomeLibraryInsights() {
  const { t } = useI18n();
  const query = useHomeOverview();
  const [metric, setMetric] = useState<"papers" | "citations">("papers");
  const data = query.data;
  // Hide the citation toggle when the source reports no citation sums (null totals).
  const citationsAvailable = !data || data.trends.citationTrend.length === 0 || data.trends.citationTrend.some((entry) => entry.totalCitations !== null);
  const activeMetric = citationsAvailable ? metric : "papers";

  return <Panel className="home-library-insights" aria-labelledby="home-insights-heading">
    <PanelHeader
      icon={<TrendingUp aria-hidden="true" />}
      title={<span id="home-insights-heading">{t("Inside the LumiGap library")}</span>}
      actions={<div role="group" aria-label={t("Chart metric")} className="flex gap-1.5">
        <Pill active={activeMetric === "papers"} onClick={() => setMetric("papers")}>{t("Publications")}</Pill>
        {citationsAvailable ? <Pill active={activeMetric === "citations"} onClick={() => setMetric("citations")}>{t("Citations")}</Pill> : null}
      </div>}
    />
    {query.isLoading ? <div role="status" className={STATE_CLASS} aria-label={t("Loading library trends")}><Skeleton className="h-6 w-48" /><Skeleton className="h-44 w-full" /></div>
      : query.isError || !data ? <div role="alert" className={STATE_CLASS}><p className="font-medium text-foreground">{t("The library is taking a moment.")}</p><span>{t("You can still search while we reconnect to the latest literature.")}</span><Button variant="outline" size="sm" onClick={() => { void query.refetch(); }}>{t("Retry")}</Button></div>
      : <PublicationChart data={data} metric={activeMetric} />}
    <p className="px-5 pb-4 text-xs text-muted-foreground">{t("Based on indexed literature. The current year is incomplete.")}</p>
  </Panel>;
}

function PublicationChart({ data, metric }: { data: HomeOverview; metric: "papers" | "citations" }) {
  const { t } = useI18n();
  const [selectedYear, setSelectedYear] = useState<number>();
  // Citation totals are null when the source cannot sum citations; those years are left out, never drawn as 0.
  const series: YearlyCount[] = metric === "papers"
    ? data.trends.yearlyTotalPapers
    : data.trends.citationTrend.flatMap((entry) => (entry.totalCitations === null ? [] : [{ year: entry.year, count: entry.totalCitations }]));
  const years = series.slice(-6);
  const selected = years.find((entry) => entry.year === selectedYear) ?? years.at(-1);
  const maximum = Math.max(1, ...years.map((entry) => entry.count));

  if (!years.length) return <div className={STATE_CLASS}><p>{t("Publication trends will appear as the library grows.")}</p><Link to="/trends" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{t("Explore Trends")}<ArrowUpRight className="size-3.5" aria-hidden="true" /></Link></div>;

  return <div className="home-chart-body px-5 pb-2">
    <div className="home-chart-selection flex items-baseline gap-2" aria-live="polite" aria-atomic="true"><strong className="font-mono text-[1.375rem] font-medium tracking-[-0.02em]">{formatNumber(selected?.count ?? 0)}</strong><span className="text-[13px] text-muted-foreground">{t(metric === "papers" ? "papers published in {{year}}" : "citations to papers published in {{year}}", { year: selected?.year ?? "" })}</span></div>
    <figure className="mt-4">
      <figcaption className="sr-only">{t(metric === "papers" ? "Papers by publication year" : "Citations by publication year")}</figcaption>
      <div className="home-chart-bars grid h-40 grid-flow-col auto-cols-fr gap-2.5">{years.map((entry) => {
        const incomplete = entry.year > data.trends.lastCompleteYear;
        const active = selected?.year === entry.year;
        return <button key={entry.year} type="button" aria-pressed={active} aria-label={t(metric === "papers" ? "{{year}}: {{count}} papers" : "{{year}}: {{count}} citations", { year: entry.year, count: entry.count })} onClick={() => setSelectedYear(entry.year)} style={{ "--bar-height": `${entry.count / maximum * 100}%` } as CSSProperties} className="group flex min-w-0 flex-col justify-end gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <span className="flex min-h-0 flex-1 items-end"><span className={cn("home-chart-bar block h-[var(--bar-height)] min-h-[3px] w-full rounded-t-[4px] transition-colors", incomplete && "is-incomplete", active ? "bg-primary" : "bg-primary/35 group-hover:bg-primary/55", incomplete && "opacity-70")} /></span>
          <span className="font-mono text-[11px] text-muted-foreground">{entry.year}{incomplete ? <small className="block font-sans text-[10px]">{t("Year to date")}</small> : null}</span>
        </button>;
      })}</div>
    </figure>
    <div className="home-chart-footer mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{t("Select a year to explore")}</span><Link to={`${LITERATURE_PATH}?yearFrom=${selected?.year}&yearTo=${selected?.year}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{t("View papers from {{year}}", { year: selected?.year ?? "" })}<ArrowUpRight className="size-3.5" aria-hidden="true" /></Link></div>
  </div>;
}
