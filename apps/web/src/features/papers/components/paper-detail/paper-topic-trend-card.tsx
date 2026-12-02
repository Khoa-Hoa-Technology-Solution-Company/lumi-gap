import { Link } from "react-router-dom";
import type { Paper, YearlyCount } from "@trend/shared-types";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useTopicTrend } from "@/features/trends/hooks/use-trends";
import { getTopicTrendTarget } from "@/features/trends/trend-navigation";
import { TrendVerdictBadge } from "@/features/trends/components/trend-verdict-badge";
import { useI18n } from "@/i18n";
import { getBestTaxonomyTopic } from "./paper-detail-utils";

const SPARK_WIDTH = 100;
const SPARK_HEIGHT = 36;
const SPARK_YEARS = 10;

function Sparkline({ series }: { series: YearlyCount[] }) {
  if (series.length < 2) return null;
  const max = Math.max(...series.map((point) => point.count), 1);
  const points = series
    .map((point, index) => {
      const x = (index / (series.length - 1)) * (SPARK_WIDTH - 4) + 2;
      const y = SPARK_HEIGHT - 3 - (point.count / max) * (SPARK_HEIGHT - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={SPARK_WIDTH} height={SPARK_HEIGHT} viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} aria-hidden="true" className="shrink-0">
      <polyline points={points} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="stroke-primary" />
    </svg>
  );
}

/** "How is the main topic doing?": the trend verdict of the paper's primary topic. */
export function PaperTopicTrendCard({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const topic = getBestTaxonomyTopic(paper.topics ?? []);
  const openalexTopicId = topic?.openalexTopicId;
  const { data, isLoading } = useTopicTrend(topic?.topicName ?? "", openalexTopicId ? { topicId: openalexTopicId } : undefined);

  if (!topic) return null;

  const classification = data?.statistics?.classification;
  const series = (data?.yearlyBreakdown ?? [])
    .filter((point) => data?.lastCompleteYear === undefined || point.year <= data.lastCompleteYear)
    .slice(-SPARK_YEARS);

  return (
    <Panel aria-labelledby="paper-trend-title" data-testid="paper-topic-trend-card">
      <PanelHeader level={3} title={<span id="paper-trend-title">{t("How is the main topic doing?")}</span>} />
      <PanelBody className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="truncate text-sm font-medium text-foreground" title={topic.topicName}>{topic.topicName}</p>
            {classification ? (
              <TrendVerdictBadge classification={classification} size="sm" />
            ) : (
              <p className="text-xs text-muted-foreground" role={isLoading ? "status" : undefined}>
                {isLoading ? t("Loading trend...") : t("No trend verdict available for this topic.")}
              </p>
            )}
          </div>
          <Sparkline series={series} />
        </div>
        <Link
          to={getTopicTrendTarget(topic.topicName, openalexTopicId)}
          className="inline-block text-[13px] font-medium text-primary hover:underline"
        >
          {t("See it in Trends")} →
        </Link>
      </PanelBody>
    </Panel>
  );
}
