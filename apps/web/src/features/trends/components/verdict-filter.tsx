import { ArrowRight } from "lucide-react";
import type { TrendVerdict } from "@trend/shared-types";
import { Pill } from "@/components/ui/pill";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";
import { verdictColor } from "../trend-verdict-colors";
import { verdictLabel } from "./trend-verdict-badge";

export type VerdictFilter = TrendVerdict | "all";

export const VERDICT_ORDER: TrendVerdict[] = ["rising", "saturated", "stable", "past_peak", "declining", "insufficient"];

/** Topics loaded per page of a verdict list. */
export const VERDICT_PAGE_SIZE = 20;

export function isVerdictFilter(value: string | null): value is VerdictFilter {
  return value === "all" || VERDICT_ORDER.includes(value as TrendVerdict);
}

/** Filter pills above a topic table: all tested topics or one verdict, with a colour dot and count. */
export function VerdictFilterChips({
  value,
  onChange,
  counts,
  tested,
  className = "",
}: {
  value: VerdictFilter;
  onChange: (value: VerdictFilter) => void;
  counts?: Record<TrendVerdict, number>;
  tested: number;
  className?: string;
}) {
  const { t } = useI18n();
  const options: Array<{ id: VerdictFilter; label: string; count: number | undefined; dot?: string }> = [
    { id: "all", label: t("All tested"), count: tested },
    ...VERDICT_ORDER.map((verdict) => ({ id: verdict, label: verdictLabel(verdict, t), count: counts?.[verdict], dot: verdictColor(verdict) })),
  ];
  return (
    <div role="group" aria-label={t("Filter topics by verdict")} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((option) => (
        <Pill
          key={option.id}
          active={option.id === value}
          dot={option.dot}
          count={option.count === undefined ? undefined : formatNumber(option.count)}
          onClick={() => onChange(option.id)}
          className="h-9"
        >
          {option.label}
        </Pill>
      ))}
    </div>
  );
}

/** One verdict count that opens the list of those topics. */
export function VerdictCountButton({
  verdict,
  count,
  onSelect,
  className = "",
}: {
  verdict: TrendVerdict;
  count: number;
  onSelect: (verdict: TrendVerdict) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const label = verdictLabel(verdict, t);
  return (
    <button
      type="button"
      onClick={() => onSelect(verdict)}
      aria-label={t("Show the {{count}} topics: {{verdict}}", { count: formatNumber(count), verdict: label })}
      className={`group flex w-full flex-col items-start rounded-lg bg-surface-2 px-3 py-2 text-left transition-colors hover:bg-surface-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${className}`}
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span aria-hidden="true" className="size-2 rounded-full" style={{ background: verdictColor(verdict) }} />
        {label}
      </span>
      <span className="flex w-full items-center justify-between gap-2">
        <span className="font-mono text-xl font-medium tracking-[-0.02em] text-foreground">{formatNumber(count)}</span>
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
      </span>
    </button>
  );
}

/** "Showing 20 of 40 stable topics" under a verdict list. */
export function useVerdictListCaption() {
  const { t } = useI18n();
  return (shown: number, matched: number, filter: VerdictFilter) =>
    filter === "all"
      ? t("Showing {{shown}} of {{matched}} topics tested", { shown: formatNumber(shown), matched: formatNumber(matched) })
      : t("Showing {{shown}} of {{matched}} topics: {{verdict}}", { shown: formatNumber(shown), matched: formatNumber(matched), verdict: verdictLabel(filter, t) });
}
