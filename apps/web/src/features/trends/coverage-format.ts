import { researchBriefStrings } from "@/i18n/locales/research-briefs";
import type { LensCoverage, OpportunityLabel, TrendForecastResearchDirection, TrendForecastResearchKind } from "@trend/shared-types";

/** Translator for the coverage strings: English source strings in, text out (the global `t` from useI18n). */
export type CoverageTranslate = (key: string, values?: Record<string, string | number>) => string;

/** English fallback used when no translator is given: fills {{placeholders}} in the source string. */
export const englishCoverageTranslate: CoverageTranslate = (key, values) =>
  (researchBriefStrings[key as keyof typeof researchBriefStrings] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));

export const OPPORTUNITY_KEYS: Record<OpportunityLabel, string> = {
  rising_low_coverage: "Coverage opportunity rising low",
  rising_covered: "Coverage opportunity rising covered",
  coverage_not_comparable: "Coverage opportunity not comparable",
  unclear_momentum: "Coverage opportunity unclear momentum",
  coverage_unknown: "Coverage opportunity unknown",
};

export const OPPORTUNITY_ORDER: OpportunityLabel[] = ["rising_low_coverage", "rising_covered", "coverage_not_comparable", "unclear_momentum", "coverage_unknown"];

export const OPPORTUNITY_STYLE: Record<OpportunityLabel, string> = {
  rising_low_coverage: "bg-verdict-rising/15 text-verdict-rising",
  rising_covered: "bg-primary-soft text-primary",
  coverage_not_comparable: "bg-surface-3 text-foreground-2",
  unclear_momentum: "bg-verdict-saturated/15 text-verdict-saturated",
  coverage_unknown: "bg-surface-3 text-foreground-2",
};

export const LENS_KEYS: Record<TrendForecastResearchKind, string> = {
  "field-validation": "Coverage lens field validation",
  reproducibility: "Coverage lens reproducibility",
  transfer: "Coverage lens transfer",
};

/** 0.032 -> "3.2%" (vi: "3,2%"); one decimal at most, so small shares stay readable. */
export function formatCoveragePercent(value: number, language: string): string {
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 1 }).format(value);
}

export function formatCount(value: number, language: string): string {
  return new Intl.NumberFormat(language).format(value);
}

export function coverageSummary(coverage: LensCoverage, language: string, t: CoverageTranslate): string {
  if (coverage.coverage === null) return t("Coverage figure missing");
  return t("Coverage value", {
    percent: formatCoveragePercent(coverage.coverage, language),
    lensPapers: formatCount(coverage.lensPapers, language),
    topicPapers: formatCount(coverage.topicPapers, language),
    from: coverage.yearFrom,
    to: coverage.yearTo,
  });
}

export function opportunityOf(direction: TrendForecastResearchDirection): OpportunityLabel {
  return direction.opportunity ?? "coverage_unknown";
}

export type DirectionSort = "look-first" | "probability" | "coverage";

/** Coverage relative to the lens median; null coverage sorts last. */
function relativeCoverage(direction: TrendForecastResearchDirection): number {
  const value = direction.coverage?.coverage;
  if (value === null || value === undefined) return Number.POSITIVE_INFINITY;
  const median = direction.lensMedianCoverage;
  return median ? value / median : value;
}

export function sortDirections(directions: TrendForecastResearchDirection[], sort: DirectionSort): TrendForecastResearchDirection[] {
  const probability = (direction: TrendForecastResearchDirection) => direction.probability ?? 0;
  const coverage = (direction: TrendForecastResearchDirection) => direction.coverage?.coverage ?? Number.POSITIVE_INFINITY;
  const compare: Record<DirectionSort, (a: TrendForecastResearchDirection, b: TrendForecastResearchDirection) => number> = {
    "look-first": (a, b) =>
      Number(opportunityOf(b) === "rising_low_coverage") - Number(opportunityOf(a) === "rising_low_coverage")
      || relativeCoverage(a) - relativeCoverage(b) || probability(b) - probability(a),
    probability: (a, b) => probability(b) - probability(a),
    coverage: (a, b) => coverage(a) - coverage(b),
  };
  return directions
    .map((direction, index) => ({ direction, index }))
    .sort((a, b) => compare[sort](a.direction, b.direction) || a.index - b.index)
    .map(({ direction }) => direction);
}

/** "My area" lens: optional subfield and keyword narrowing; never applied unless the user chose it. */
export function matchesMyArea(direction: TrendForecastResearchDirection, subfield: string, keyword: string): boolean {
  if (subfield && direction.subfieldName !== subfield) return false;
  const needle = keyword.trim().toLocaleLowerCase();
  return !needle || direction.topicName.toLocaleLowerCase().includes(needle) || direction.searchQuery.toLocaleLowerCase().includes(needle);
}
