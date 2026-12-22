import { Link } from "react-router-dom";
import type { Paper, TopicTrendStatistics } from "@trend/shared-types";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { TREND_DOC_CONSTANTS } from "@/features/docs/content/trends/trend-doc-constants";
import { useTopicTrend } from "@/features/trends/hooks/use-trends";
import { getTopicTrendTarget } from "@/features/trends/trend-navigation";
import { TrendSparkline } from "@/features/trends/components/trend-sparkline";
import { TrendVerdictBadge } from "@/features/trends/components/trend-verdict-badge";
import { useI18n } from "@/i18n";
import { formatSigned } from "@/pages/trends.insights";
import { getBestTaxonomyTopic } from "./paper-detail-utils";

/** Window of `recentRelativeChangePct`, and the % per year below which the share counts as flat (mirrors of the backend verdict). */
const { recentWindowYears: RECENT_YEARS, flatPct: FLAT_PCT } = TREND_DOC_CONSTANTS;

/**
 * The verdict covers the whole window, so a topic that fell for a decade and has grown since still reads "Declining",
 * while the forecast, which looks at the last years, calls it likely to grow. This line says what the last years did.
 */
function RecentChange({ statistics }: { statistics: TopicTrendStatistics }) {
  const { t } = useI18n();
  const { verdict, recentRelativeChangePct: recent } = statistics.classification;
  if (verdict === "insufficient" || recent === null || !Number.isFinite(recent)) return null;

  const params = { years: RECENT_YEARS, value: formatSigned(recent, 1) };
  if (verdict === "declining" && recent >= FLAT_PCT) {
    return <p className="text-[13px] leading-relaxed text-foreground">{t("Down over the whole period, but growing again in the last {{years}} years: {{value}}% per year.", params)}</p>;
  }
  if (verdict === "rising" && recent <= -FLAT_PCT) {
    return <p className="text-[13px] leading-relaxed text-foreground">{t("Up over the whole period, but shrinking in the last {{years}} years: {{value}}% per year.", params)}</p>;
  }
  return <p className="text-[13px] leading-relaxed text-foreground-2">{t("Last {{years}} years: {{value}}% per year.", params)}</p>;
}

/** "How is the main topic doing?": the trend verdict of the paper's primary topic, its period and its recent change. */
export function PaperTopicTrendCard({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const topic = getBestTaxonomyTopic(paper.topics ?? []);
  const openalexTopicId = topic?.openalexTopicId;
  const { data, isLoading } = useTopicTrend(topic?.topicName ?? "", openalexTopicId ? { topicId: openalexTopicId } : undefined);

  if (!topic) return null;

  const statistics = data?.statistics;
  const years = statistics?.yearsUsed ?? [];

  return (
    <Panel aria-labelledby="paper-trend-title" data-testid="paper-topic-trend-card">
      <PanelHeader level={3} title={<span id="paper-trend-title">{t("How is the main topic doing?")}</span>} />
      <PanelBody className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="truncate text-sm font-medium text-foreground" title={topic.topicName}>{topic.topicName}</p>
            {statistics ? (
              <TrendVerdictBadge classification={statistics.classification} size="sm" />
            ) : (
              <p className="text-xs text-muted-foreground" role={isLoading ? "status" : undefined}>
                {isLoading ? t("Loading trend...") : t("No trend verdict available for this topic.")}
              </p>
            )}
          </div>
          {/* The share, not the paper count: the count of nearly every topic grows, whatever its verdict. */}
          {statistics && (
            <div className="shrink-0">
              <TrendSparkline values={statistics.shareSeries.map((point) => point.sharePct)} verdict={statistics.classification.verdict} />
            </div>
          )}
        </div>
        {statistics && years.length > 1 && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {t("Share of publications, {{from}}–{{to}} ({{count}} years)", { from: years[0]!, to: years[years.length - 1]!, count: years.length })}
            </p>
            <RecentChange statistics={statistics} />
          </div>
        )}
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
