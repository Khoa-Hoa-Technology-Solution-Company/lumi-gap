import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type { Paper, QualityView } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { PaperIdentifiersCard } from "./paper-identifiers-card";
import { PaperRatingsCard } from "./paper-ratings-card";
import { PaperScoreCard } from "./paper-score-card";
import { PaperTopicTrendCard } from "./paper-topic-trend-card";

export interface PaperMetadataSidebarProps {
  paper: Paper;
  reportCount?: number;
  isReportCountLoading?: boolean;
  currentUser?: { id: string; role?: string } | null;
  ratingView?: QualityView | null;
  ratingLoading?: boolean;
  ratingError?: string | null;
  onRefreshRatingView?: () => void | Promise<void>;
}

/** Right rail: score, topic trend, identifiers, AI reports and community ratings. Sticky on desktop. */
export function PaperMetadataSidebar({
  paper,
  reportCount,
  isReportCountLoading,
  currentUser,
  ratingView,
  ratingLoading,
  ratingError,
  onRefreshRatingView,
}: PaperMetadataSidebarProps) {
  const { t } = useI18n();

  return (
    <aside
      aria-label={t("Additional information")}
      className="w-full min-w-0 space-y-4 lg:sticky lg:top-[calc(var(--app-header-height)+16px)] lg:w-80 lg:shrink-0 lg:self-start"
    >
      {paper.aiScore && <PaperScoreCard aiScore={paper.aiScore} />}

      <PaperTopicTrendCard paper={paper} />

      <PaperIdentifiersCard paper={paper} />

      <Panel aria-labelledby="paper-reports-title">
        <PanelHeader
          level={3}
          title={<span id="paper-reports-title">{t("AI Reports")}</span>}
          actions={isReportCountLoading
            ? <span role="status" aria-label={t("Loading report count")} className="h-5 w-8 animate-pulse rounded-full bg-muted" />
            : reportCount !== undefined ? <Badge variant="secondary" className="font-mono">{formatNumber(reportCount)}</Badge> : undefined}
        />
        <PanelBody className="space-y-3">
          <p className="text-xs text-muted-foreground">{t("Synthesized reports referencing this work in LumiGap.")}</p>
          <Button asChild variant="outline" size="sm" className="w-full justify-between">
            <Link to={`/reports?citesPaper=${paper.id}`}>
              <span>{t("View citing reports")}</span>
              <ChevronRight />
            </Link>
          </Button>
        </PanelBody>
      </Panel>

      <PaperRatingsCard
        paperId={paper.id}
        currentUser={currentUser}
        ratingView={ratingView}
        ratingLoading={ratingLoading}
        ratingError={ratingError}
        onRefresh={onRefreshRatingView}
      />
    </aside>
  );
}
