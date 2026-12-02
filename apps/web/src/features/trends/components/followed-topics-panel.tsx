import { Link } from "react-router-dom";
import { Bell, X } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import { useToggleTrendFollow, useTrendFollows } from "../hooks/use-trends";
import { getTopicTrendTarget } from "../trend-navigation";
import { verdictLabel } from "./trend-verdict-badge";
import { DEFAULT_TREND_YEAR_FROM, DEFAULT_TREND_YEAR_TO } from "../../../pages/trends.insights";

/** The user's followed trend topics with their last verdict; renders nothing until the user follows one. */
export function FollowedTopicsPanel() {
  const { t, language } = useI18n();
  const { data: follows } = useTrendFollows();
  const toggle = useToggleTrendFollow();
  if (!follows || follows.length === 0) return null;

  return (
    <section className="mb-8 rounded-xl border border-border bg-card p-5 shadow-sm" aria-labelledby="followed-topics-title">
      <div className="mb-3 flex items-center gap-2">
        <Bell className="h-4 w-4 text-primary" />
        <h2 id="followed-topics-title" className="text-sm font-medium text-foreground">{t("Followed topics")}</h2>
        <span className="text-xs text-muted-foreground">{t("Each topic is checked daily over {{yearFrom}}–{{yearTo}}; you are notified when its trend verdict changes.", { yearFrom: DEFAULT_TREND_YEAR_FROM, yearTo: DEFAULT_TREND_YEAR_TO })}</span>
      </div>
      <ul className="flex flex-wrap gap-2">
        {follows.map((follow) => (
          <li key={follow.id} className="flex items-center gap-2 rounded-full border border-border bg-surface-2 py-1 pl-3 pr-1 text-xs">
            <Link to={getTopicTrendTarget(follow.topic, follow.openalexTopicId)} className="font-semibold text-foreground hover:text-primary">{follow.topic}</Link>
            <span className="text-muted-foreground" title={follow.lastCheckedAt ? t("Checked {{date}}", { date: new Date(follow.lastCheckedAt).toLocaleDateString(language) }) : undefined}>
              {follow.lastVerdict ? verdictLabel(follow.lastVerdict, t) : t("Not checked yet")}
            </span>
            {follow.inScope === false && (
              <span className="rounded-full border border-border bg-apricot-soft px-1.5 py-0.5 text-[10px] font-semibold text-foreground-2 dark:border-amber-700/70 dark:bg-amber-950/30 dark:text-amber-300" title={t("This topic is outside the Information Technology scope, so its trend is measured against its own field.")}>
                {t("Outside the IT scope")}
              </span>
            )}
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-slate-200 hover:text-foreground-2 dark:hover:bg-slate-800"
              aria-label={t("Unfollow {{topic}}", { topic: follow.topic })}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ topic: follow.topic, followId: follow.id }, { onError: () => toast.error(t("Could not update the followed topic.")) })}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
