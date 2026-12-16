import type { TrendForecastOutlook } from "@trend/shared-types";

/** Topics that show the same calibrated probability (isotonic calibration is a step function, so ties are common). */
export interface ProbabilityTies {
  /** Number of topics per displayed probability label. */
  counts: Map<string, number>;
  /** The biggest group, null when there are no topics. */
  largest: { label: string; count: number } | null;
}

/** Counts how many topics share each displayed probability. `format` must be the same formatter the table cell uses. Pure. */
export function probabilityTies(topics: ReadonlyArray<{ probability: number }>, format: (probability: number) => string): ProbabilityTies {
  const counts = new Map<string, number>();
  for (const topic of topics) {
    const label = format(topic.probability);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  let largest: ProbabilityTies["largest"] = null;
  for (const [label, count] of counts) if (!largest || count > largest.count) largest = { label, count };
  return { counts, largest };
}

/** Other topics sharing this topic's displayed probability (0 when it is alone). */
export function tiedWithOthers(ties: ProbabilityTies, label: string): number {
  return Math.max(0, (ties.counts.get(label) ?? 1) - 1);
}

/** Smallest group size that gets the explanatory note under the table. */
export const TIE_NOTE_MIN_GROUP = 3;

/** Probability as a whole percent, kept inside 1-99 so the model never claims certainty. */
export function formatForecastProbability(probability: number): string {
  return `${Math.min(99, Math.max(1, Math.round(probability * 100)))}%`;
}

export function formatSignedPct(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

export const OUTLOOK_LABELS = {
  likely: "forecast.outlookLikely",
  possible: "forecast.outlookPossible",
  unlikely: "forecast.outlookUnlikely",
} as const;

export const OUTLOOK_STYLE: Record<TrendForecastOutlook, string> = {
  likely: "bg-verdict-rising/15 text-verdict-rising",
  possible: "bg-verdict-saturated/15 text-verdict-saturated",
  unlikely: "bg-surface-3 text-foreground-2",
};
