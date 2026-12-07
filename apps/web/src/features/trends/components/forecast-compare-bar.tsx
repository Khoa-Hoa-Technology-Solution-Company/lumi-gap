import { GitCompare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

interface ForecastCompareBarProps {
  topics: readonly string[];
  onCompare: () => void;
  onClear: () => void;
}

/** Sticky bar under the forecast while topics are picked for the comparison; "Compare" opens the Compare tab with them. */
export function ForecastCompareBar({ topics, onCompare, onClear }: ForecastCompareBarProps) {
  const { t } = useI18n();
  if (topics.length === 0) return null;
  return (
    <div role="region" aria-label={t("Trends compare bar", { count: topics.length })} data-testid="forecast-compare-bar" className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-card px-4 py-3 shadow-float">
      <p className="min-w-0 truncate text-xs text-foreground-2">{topics.join(" · ")}</p>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          <X className="mr-1.5 size-4" aria-hidden="true" />{t("Trends compare bar clear")}
        </Button>
        <Button type="button" size="sm" onClick={onCompare}>
          <GitCompare className="mr-1.5 size-4" aria-hidden="true" />{t("Trends compare bar", { count: topics.length })}
        </Button>
      </div>
    </div>
  );
}
