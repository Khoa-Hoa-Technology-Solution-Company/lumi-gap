import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Sparkles } from "lucide-react";
import type { PublicationTrend } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, SectionLabel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { formatSigned } from "../../../pages/trends.insights";
import type { TrendExplainInput } from "../api/trends.api";
import { useExplainTrend, useTopicTrend } from "../hooks/use-trends";
import { collectCitations, type TrendTopicRow } from "../trend-workspace";
import { confidenceLabel, reasonText, TrendHowLink, TrendVerdictBadge } from "./trend-verdict-badge";

export type TrendExplainScope = Omit<TrendExplainInput, "topic" | "topicId" | "language">;

interface TrendDetailPanelProps {
  row: TrendTopicRow;
  yearFrom: number;
  yearTo: number;
  /** Filters of the overview, so the AI explanation is grounded on the same scope. */
  scope: TrendExplainScope;
  topicHref: string;
  gapsHref: string;
  className?: string;
}

/** The backend answers LLM_UNAVAILABLE when the model is overloaded; retrying a little later usually works. */
function isModelBusy(error: unknown): boolean {
  return (error as { response?: { data?: { error?: { code?: string } } } } | null)?.response?.data?.error?.code === "LLM_UNAVAILABLE";
}

const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

function ShareChart({ statistics, label }: { statistics: NonNullable<PublicationTrend["statistics"]>; label: string }) {
  const { t } = useI18n();
  const line = statistics.eda.trendLine;
  const data = statistics.shareSeries.map((point) => ({
    year: point.year,
    share: point.sharePct,
    sen: line ? line.intercept + line.slope * point.year : null,
  }));
  return (
    <div role="img" aria-label={label} className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="year" axisLine={false} tickLine={false} tick={AXIS_TICK} minTickGap={16} />
          <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(value: number) => `${value}%`} />
          <Tooltip
            formatter={(value: number, name: string) => [`${value.toFixed(2)}%`, name === "sen" ? t("Sen trend") : t("Share of papers")]}
            labelFormatter={(year) => String(year)}
            contentStyle={{ borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--card))", fontSize: 12 }}
          />
          {line ? <Line type="linear" dataKey="sen" stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} /> : null}
          <Line type="monotone" dataKey="share" stroke="hsl(var(--primary))" strokeWidth={2.25} dot={{ r: 2.5, fill: "hsl(var(--primary))" }} activeDot={{ r: 4 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Sticky evidence panel of the selected topic: share chart, statistics, reasons, AI explanation and papers. */
export function TrendDetailPanel({ row, yearFrom, yearTo, scope, topicHref, gapsHref, className }: TrendDetailPanelProps) {
  const { t, language } = useI18n();
  const { data, isLoading, isError } = useTopicTrend(row.topic, { topicId: row.openalexTopicId, yearFrom, yearTo });
  const explain = useExplainTrend();
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const statistics = data?.statistics;
  const classification = statistics?.classification ?? row.classification;
  const mannKendall = statistics?.mannKendall ?? null;
  const hasTest = classification.verdict !== "insufficient";
  const explanation = explain.data;
  const { sources, drivers } = useMemo(() => collectCitations(explanation?.possibleDrivers), [explanation]);
  const confidence = classification.confidence ? confidenceLabel(classification.confidence, t) : null;
  const dash = "—";

  const runExplain = () =>
    explain.mutate({ ...scope, topic: row.topic, topicId: row.openalexTopicId, yearFrom, yearTo, language: language === "vi" ? "vi" : "en" });

  return (
    <Panel as="aside" aria-labelledby="trend-detail-title" className={`flex flex-col divide-y divide-border ${className ?? ""}`}>
      <div className="space-y-2 px-5 py-4">
        {row.path ? <p className="truncate text-xs text-muted-foreground">{row.path}</p> : null}
        <h2 id="trend-detail-title" className="break-words font-display text-xl font-semibold leading-tight tracking-[-0.025em] text-foreground">{row.topic}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <TrendVerdictBadge classification={classification} size="sm" showConfidence={false} />
          {confidence ? <span className="text-xs text-muted-foreground">{confidence}</span> : null}
        </div>
      </div>

      <div className="space-y-3 px-5 py-4">
        {isLoading ? (
          <Skeleton className="h-[220px] w-full" />
        ) : statistics ? (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full bg-primary" />{t("Share of papers")}</span>
              {statistics.eda.trendLine ? <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" />{t("Sen trend")}</span> : null}
            </div>
            <ShareChart statistics={statistics} label={t("Yearly share of papers chart")} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{isError ? t("Could not load the evidence of this topic.") : t("No yearly share is available for this topic.")}</p>
        )}
        <StatGrid className="grid-cols-2 lg:grid-cols-2">
          <StatTile tone="neutral" label={t("Sen slope")} value={hasTest && classification.senSlope !== null ? formatSigned(classification.senSlope, 2) : dash} />
          <StatTile tone="neutral" label={t("Kendall tau")} value={hasTest && mannKendall ? mannKendall.tau.toFixed(2) : dash} />
          <StatTile tone="neutral" label={t("p-value")} value={hasTest && mannKendall ? (mannKendall.pValue < 0.001 ? "< 0.001" : mannKendall.pValue.toFixed(3)) : dash} />
          <StatTile tone="neutral" label={t("Years · papers")} value={`${classification.yearsUsed} · ${formatNumber(classification.totalPapers)}`} />
        </StatGrid>
      </div>

      <div className="space-y-3 px-5 py-4">
        <SectionLabel>{t("Why this verdict")}</SectionLabel>
        <ul className="list-disc space-y-1 pl-4 text-sm text-foreground-2 marker:text-muted-foreground">
          {classification.reasons.map((code) => <li key={code}>{reasonText(code, t)}</li>)}
        </ul>
        <TrendHowLink />
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="button" variant="ai" size="sm" onClick={runExplain} loading={explain.isPending} loadingText={t("Explaining...")}>
            <Sparkles />{t("Explain with AI")}
          </Button>
          <Button asChild variant="outline" size="sm"><Link to={topicHref}>{t("Open topic page")}</Link></Button>
          <Button asChild variant="outline" size="sm"><Link to={gapsHref}>{t("Find Gaps")}</Link></Button>
        </div>
        {explain.isError ? (
          <p role="alert" className="text-sm text-destructive">{isModelBusy(explain.error) ? t("The AI model is busy. Try again in a moment.") : t("Could not generate the explanation. Try again.")}</p>
        ) : null}
        {explanation ? (
          <div className="space-y-2.5 rounded-xl bg-teal-soft px-4 py-3.5 text-sm text-foreground-2" aria-live="polite">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Sparkles className="size-3.5 text-teal" aria-hidden="true" />{t("Answer grounded in {{count}} retrieved papers", { count: sources.length })}</p>
            <p>{explanation.summary}</p>
            {drivers.length > 0 ? (
              <ul className="space-y-1.5">
                {drivers.map((driver) => (
                  <li key={driver.text}>
                    {driver.text}
                    {driver.citations.map((n) => {
                      const source = sources[n - 1];
                      if (!source) return null;
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-label={t("Show source {{n}}", { n })}
                          onMouseEnter={() => setActiveSource(source.id)}
                          onMouseLeave={() => setActiveSource(null)}
                          onFocus={() => setActiveSource(source.id)}
                          onBlur={() => setActiveSource(null)}
                          className={`mx-0.5 inline-grid h-[18px] min-w-[18px] place-items-center rounded-pill px-1 font-mono text-[10.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${activeSource === source.id ? "bg-primary text-primary-foreground" : "bg-surface-3 text-foreground-2"}`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </li>
                ))}
              </ul>
            ) : null}
            {sources.length > 0 ? (
              <ol className="space-y-1 text-xs text-muted-foreground">
                {sources.map((source, index) => (
                  <li key={source.id} className={`flex gap-2 rounded-md px-1.5 py-0.5 ${activeSource === source.id ? "bg-card" : ""}`}>
                    <span className="font-mono">[{index + 1}]</span>
                    <Link to={`/papers/${encodeURIComponent(source.id)}?topic=${encodeURIComponent(row.topic)}`} className="min-w-0 hover:text-foreground hover:underline">{source.title}</Link>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-2 px-5 py-4">
        <SectionLabel>{t("Representative papers")}</SectionLabel>
        {data?.topPapers && data.topPapers.length > 0 ? (
          <ol className="space-y-1">
            {data.topPapers.slice(0, 4).map((paper, index) => (
              <li key={paper.id} className={`-mx-2 grid grid-cols-[22px_1fr] gap-2 rounded-md px-2 py-2 transition-colors hover:bg-surface-2 ${activeSource === paper.id ? "bg-primary-soft" : ""}`}>
                <span className="pt-0.5 font-mono text-[11.5px] text-muted-foreground">[{index + 1}]</span>
                <div className="min-w-0">
                  <Link to={`/papers/${encodeURIComponent(paper.id)}?topic=${encodeURIComponent(row.topic)}`} className="line-clamp-2 font-display text-[0.9375rem] font-semibold leading-snug tracking-[-0.015em] text-foreground hover:text-primary">{paper.title}</Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">{paper.publicationYear} · <span className="font-mono">{t("{{count}} citations", { count: formatNumber(paper.citationCount) })}</span></p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">{isLoading ? t("Loading...") : t("No papers of this topic in the local corpus yet. Search to find and import them.")}</p>
        )}
      </div>
    </Panel>
  );
}
