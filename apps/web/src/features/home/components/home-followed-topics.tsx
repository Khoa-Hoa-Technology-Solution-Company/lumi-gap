import { Link } from "react-router-dom";
import { ArrowRight, Bell } from "lucide-react";
import type { TrendVerdict } from "@trend/shared-types";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useTrendFollows } from "@/features/trends/hooks/use-trends";
import { verdictLabel } from "@/features/trends/components/trend-verdict-badge";
import { getTopicTrendTarget } from "@/features/trends/trend-navigation";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

const VERDICT_TONE: Record<TrendVerdict, string> = {
  rising: "bg-verdict-rising/10 text-verdict-rising",
  saturated: "bg-verdict-saturated/10 text-verdict-saturated",
  past_peak: "bg-verdict-past-peak/10 text-verdict-past-peak",
  declining: "bg-verdict-declining/10 text-verdict-declining",
  stable: "bg-verdict-stable/10 text-verdict-stable",
  insufficient: "bg-verdict-insufficient/10 text-verdict-insufficient",
};
const MAX_TOPICS = 6;

/** The signed-in user's followed trend topics with their latest verdict. */
export function HomeFollowedTopics() {
  const { t } = useI18n();
  const { data: follows, isLoading } = useTrendFollows();
  const shown = follows?.slice(0, MAX_TOPICS) ?? [];

  return <Panel aria-labelledby="home-followed-heading">
    <PanelHeader
      icon={<Bell aria-hidden="true" />}
      title={<span id="home-followed-heading">{t("Topics you follow")}</span>}
      actions={<Link to="/trends" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">{t("Explore Trends")}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
    />
    <div className="px-2 pb-2">
      {isLoading ? <div className="grid gap-2 px-3 pb-2" role="status" aria-label={t("Loading")}><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-3/4" /></div>
        : shown.length === 0 ? <p className="px-3 pb-3 text-[13px] text-muted-foreground">{t("Follow a topic on the Trends page to see its verdict here.")}</p>
        : <ul>
          {shown.map((follow) => <li key={follow.id}>
            <Link to={getTopicTrendTarget(follow.topic, follow.openalexTopicId)} className="flex min-w-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-[13.5px] transition-colors hover:bg-surface-2">
              <span className="min-w-0 truncate font-medium text-foreground">{follow.topic}</span>
              {follow.lastVerdict
                ? <span data-verdict={follow.lastVerdict} className={cn("shrink-0 rounded-pill px-2 py-0.5 text-[11px] font-medium", VERDICT_TONE[follow.lastVerdict])}>{verdictLabel(follow.lastVerdict, t)}</span>
                : <span className="shrink-0 text-[11px] text-muted-foreground">{t("Not checked yet")}</span>}
            </Link>
          </li>)}
        </ul>}
    </div>
  </Panel>;
}
