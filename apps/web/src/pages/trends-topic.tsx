import { useMemo, type ReactNode } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { ArrowLeft, Sparkles, TrendingUp, BookOpen, Users, Hash, Loader2, Search, AlertCircle, Bot, FileText, GitCompare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useTopicTrend } from "@/features/trends/hooks/use-trends";
import { TrendEvidencePanel } from "@/features/trends/components/trend-evidence-panel";
import { DataSourceBadge } from "@/features/trends/components/trend-data-source";
import { TrendVerdictBadge } from "@/features/trends/components/trend-verdict-badge";
import type { TopItem, TrendFacetBucket } from "@trend/shared-types";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";
import { getTopicActionTargets } from "@/features/trends/trend-navigation";
import { AddTrendToProjectButton, FollowTopicButton } from "@/features/trends/components/topic-research-actions";

function yearParam(params: URLSearchParams, key: string): number | undefined {
  const value = Number(params.get(key));
  return Number.isInteger(value) && value >= 1900 && value <= 2100 ? value : undefined;
}

const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

export function TopicDetailPage() {
  const { t } = useI18n();
  const { topic } = useParams<{ topic: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // useParams already returns the decoded segment; decoding again throws on names containing "%".
  const decodedTopic = topic ?? "";
  const topicId = searchParams.get("topicId") ?? undefined;
  const yearFrom = yearParam(searchParams, "yearFrom");
  const yearTo = yearParam(searchParams, "yearTo");
  const { data, isLoading, isError } = useTopicTrend(decodedTopic, topicId || yearFrom || yearTo ? { topicId, yearFrom, yearTo } : undefined);
  const targets = getTopicActionTargets(decodedTopic, { yearFrom, yearTo }, topicId ?? data?.taxonomy?.openalexTopicId);

  // Publication volume per year
  const pubChartData = useMemo(() => {
    if (!data?.yearlyBreakdown) return [];
    return data.yearlyBreakdown.map(y => ({
      year: String(y.year),
      publications: y.count,
      isYTD: y.year > (data.lastCompleteYear ?? 0),
    })).sort((a, b) => Number(a.year) - Number(b.year));
  }, [data]);

  const hasYTD = useMemo(() => {
    if (!data?.yearlyBreakdown || !data.lastCompleteYear) return false;
    return data.yearlyBreakdown.some(y => y.year > data.lastCompleteYear);
  }, [data]);

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-3">
        <Loader2 className="size-8 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{t("Analyzing trend data for \"{{topic}}\"...", { topic: decodedTopic })}</p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-2 text-center">
        <AlertCircle className="size-10 text-destructive" aria-hidden="true" />
        <p className="font-medium text-destructive">{t("Failed to load topic data.")}</p>
        <p className="mb-4 max-w-md text-sm text-muted-foreground">{t("The topic \"{{topic}}\" might not have enough active papers or does not exist.", { topic: decodedTopic })}</p>
        <Button onClick={() => navigate(targets.trends)} variant="outline">{t("Back to Trends")}</Button>
      </div>
    );
  }

  const dataSource = data.dataSource ?? data.statistics?.source;
  const openalexTopicId = topicId ?? data.taxonomy?.openalexTopicId;
  const path = [data.taxonomy?.fieldName, data.taxonomy?.subfieldName].filter(Boolean).join(" › ");

  return (
    <div className="w-full">
      <PageHeader
        title={decodedTopic}
        lede={
          dataSource === "openalex"
            ? t("{{count}} papers of this topic in OpenAlex (whole database). The trend below is judged by statistical tests on the topic's share of publications, not by raw counts.", { count: formatNumber(data.totalPapers) })
            : t("{{count}} papers of this topic in the local corpus. The trend below is judged by statistical tests on the topic's share of publications, not by raw counts.", { count: formatNumber(data.totalPapers) })
        }
        eyebrow={
          <>
            <Link to={targets.trends} className="inline-flex items-center gap-1 text-foreground-2 hover:text-foreground hover:underline">
              <ArrowLeft className="size-3.5" aria-hidden="true" />{t("Back to Trends Overview")}
            </Link>
            {path ? <span>{path}</span> : null}
            <DataSourceBadge source={dataSource} />
          </>
        }
        facets={data.statistics ? <TrendVerdictBadge classification={data.statistics.classification} /> : undefined}
        actions={
          <>
            <FollowTopicButton topic={decodedTopic} openalexTopicId={openalexTopicId} />
            <Button type="button" onClick={() => navigate(targets.report)}>
              <Sparkles /> {t("Generate AI Report")}
            </Button>
          </>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {data.statistics && <TrendEvidencePanel statistics={data.statistics} />}

          {hasYTD && (
            <p role="note" className="flex items-center gap-2 rounded-xl bg-apricot-soft px-4 py-3 text-xs text-foreground">
              <AlertCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {t("Charts include the current, incomplete year, but every statistical test uses complete years only. The last complete year is {{year}}.", { year: data.lastCompleteYear })}
            </p>
          )}

          <Panel aria-labelledby="topic-volume-title">
            <PanelHeader
              icon={<TrendingUp />}
              title={<span id="topic-volume-title">{t("Publication Volume")}</span>}
              actions={<span className="rounded-pill bg-surface-3 px-2.5 py-1 text-xs text-muted-foreground">{t("Descriptive counts, not the trend verdict")}</span>}
            />
            <PanelBody>
              <div role="img" aria-label={t("Publication Volume")} className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={pubChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="year" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={8} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} />
                    <Tooltip content={<CustomTooltip metricName={t("Publications")} />} />
                    <Area
                      type="monotone"
                      dataKey="publications"
                      stroke="hsl(var(--primary))"
                      strokeWidth={2.25}
                      fill="hsl(var(--primary))"
                      fillOpacity={0.08}
                      activeDot={{ r: 5, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </PanelBody>
          </Panel>

          {/* Most-cited papers of the topic in the corpus: the step from the trend to its literature. */}
          <Panel aria-labelledby="topic-papers-title">
            <PanelHeader
              icon={<FileText />}
              title={<span id="topic-papers-title">{t("Most-cited papers in the corpus")}</span>}
              actions={<Link to={targets.search} className="text-xs font-medium text-primary hover:underline">{t("Search all papers on this topic")}</Link>}
            />
            <PanelBody>
              {data.topPapers && data.topPapers.length > 0 ? (
                <ul className="divide-y divide-border">
                  {data.topPapers.map((paper) => (
                    <li key={paper.id} className="flex items-start justify-between gap-4 py-3">
                      <Link to={`/papers/${encodeURIComponent(paper.id)}?topic=${encodeURIComponent(decodedTopic)}`} className="line-clamp-2 text-sm font-medium text-foreground hover:text-primary">{paper.title}</Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{paper.publicationYear} · <span className="font-mono">{t("{{count}} citations", { count: formatNumber(paper.citationCount) })}</span></span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("No papers of this topic in the local corpus yet. Search to find and import them.")}</p>
              )}
            </PanelBody>
          </Panel>

          {/* Deep-dive lists: journals, authors, keywords */}
          <div className="grid gap-5 xl:grid-cols-3">
            <TopList icon={<BookOpen />} title={t("Top Journals & Sources")} items={data.topJournals} empty={t("No source metadata found.")} />
            <TopList icon={<Users />} title={t("Top Key Authors")} items={data.topAuthors} empty={t("No author metadata found.")} />
            <TopList icon={<Hash />} title={t("Co-occurring Keywords")} items={data.topKeywords} empty={t("No keyword co-occurrences.")} capitalize />
          </div>
        </div>

        <aside aria-label={t("Next steps")} className="min-w-0 space-y-5 lg:sticky lg:top-[calc(var(--app-header-height)+16px)] lg:max-h-[calc(100vh-var(--app-header-height)-32px)] lg:overflow-y-auto">
          <Panel>
            <PanelHeader level={3} title={t("Next steps")} />
            <PanelBody className="flex flex-col gap-2">
              <Button variant="outline" className="justify-start" onClick={() => navigate(targets.search)}><Search />{t("Search Papers")}</Button>
              <Button variant="outline" className="justify-start" onClick={() => navigate(targets.gaps)}><BookOpen />{t("Find Gaps")}</Button>
              <Button variant="outline" className="justify-start" onClick={() => navigate(targets.compare)}><GitCompare />{t("Compare Topic")}</Button>
              <Button variant="ai" className="justify-start" onClick={() => navigate(targets.explain)}><Bot />{t("Explain with AI")}</Button>
              <AddTrendToProjectButton className="justify-start" topic={decodedTopic} openalexTopicId={openalexTopicId} yearFrom={yearFrom ?? data.yearlyBreakdown[0]?.year} yearTo={yearTo ?? data.yearlyBreakdown.at(-1)?.year} />
            </PanelBody>
          </Panel>

          {data.facets && (
            <Panel>
              <PanelHeader level={3} title={t("Topic Facets Context")} description={t("Breakdown of active publications under this specific topic by scholarly facets.")} />
              <PanelBody className="space-y-5">
                <TopicFacetGroup title={t("Paper Types")} buckets={data.facets.paperKinds} total={data.totalPapers} />
                <TopicFacetGroup title={t("Open Access")} buckets={data.facets.openAccessStatuses} total={data.totalPapers} />
                {/* OpenAlex data has no provider facet. */}
                {(data.facets.providers?.length ?? 0) > 0 && (
                  <TopicFacetGroup title={t("Providers")} buckets={data.facets.providers} total={data.totalPapers} />
                )}
                <TopicFacetGroup title={t("Citation Bands")} buckets={data.facets.citationBands} total={data.totalPapers} />
              </PanelBody>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  );
}

function TopList({ icon, title, items, empty, capitalize }: { icon: ReactNode; title: string; items?: TopItem[]; empty: string; capitalize?: boolean }) {
  return (
    <Panel className="flex flex-col overflow-hidden">
      <PanelHeader level={3} icon={icon} title={title} className="border-b border-border pb-3" />
      <div className="max-h-[360px] flex-1 overflow-auto">
        {items && items.length > 0 ? (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-4 px-5 py-3 hover:bg-surface-2">
                <span className={`line-clamp-2 text-sm text-foreground ${capitalize ? "capitalize" : ""}`}>{item.name}</span>
                <span className="shrink-0 rounded-pill bg-surface-3 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">{item.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-5 text-sm text-muted-foreground">{empty}</p>
        )}
      </div>
    </Panel>
  );
}

// Subcomponents helper for topic facets
type TopicTooltipPayload = Array<{
  payload: {
    isYTD?: boolean;
  };
  value?: number;
}>;

function TopicFacetGroup({ title, buckets, total }: { title: string; buckets: TrendFacetBucket[]; total: number }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2.5">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      <div className="space-y-2.5">
        {(buckets ?? []).slice(0, 4).map((b) => {
          const percentage = total > 0 ? Math.min(100, Math.round((b.count / total) * 100)) : 0;
          return (
            <div key={b.id || b.name} className="text-xs">
              <div className="mb-1 flex justify-between gap-2 text-foreground-2">
                <span className="truncate capitalize" title={b.name}>{b.name}</span>
                <span className="shrink-0 font-mono text-muted-foreground">{formatNumber(b.count)}</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-primary" style={{ width: `${percentage}%` }} />
              </div>
            </div>
          );
        })}
        {(!buckets || buckets.length === 0) && (
          <p className="text-xs text-muted-foreground">{t("No data available")}</p>
        )}
      </div>
    </div>
  );
}

function CustomTooltip({ active, payload, label, metricName }: { active?: boolean; payload?: TopicTooltipPayload; label?: string; metricName: string }) {
  const { t } = useI18n();
  const first = active ? payload?.[0] : undefined;
  if (!first) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-foreground">{t("Year: {{year}}", { year: label ?? "" })}</p>
      <p className="text-muted-foreground">
        {metricName}: <span className="font-mono text-foreground">{formatNumber(first.value ?? 0)}</span>
        {first.payload.isYTD && <span className="ml-1.5 rounded-pill bg-apricot-soft px-1.5 py-0.5 text-[10px] text-foreground-2">YTD</span>}
      </p>
    </div>
  );
}
