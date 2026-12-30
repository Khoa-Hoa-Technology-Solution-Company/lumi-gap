import { researchBriefStrings } from "@/i18n/locales/research-briefs";
import { trendPersonalStrings } from "@/i18n/locales/trend-personal";
import type { LensCoverage, OpportunityLabel, TrendForecastResearchDirection, TrendForecastResearchKind } from "@trend/shared-types";

/** Translator for the coverage strings: English source strings in, text out (the global `t` from useI18n). */
export type CoverageTranslate = (key: string, values?: Record<string, string | number>) => string;

/** English fallback used when no translator is given: fills {{placeholders}} in the source string. */
export const englishCoverageTranslate: CoverageTranslate = (key, values) =>
  (researchBriefStrings[key as keyof typeof researchBriefStrings] ?? trendPersonalStrings[key as keyof typeof trendPersonalStrings] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));

export const OPPORTUNITY_KEYS: Record<OpportunityLabel, string> = {
  rising_low_coverage: "Coverage opportunity rising low",
  no_study_of_kind: "Coverage opportunity no study of kind",
  rising_covered: "Coverage opportunity rising covered",
  coverage_not_comparable: "Coverage opportunity not comparable",
  unclear_momentum: "Coverage opportunity unclear momentum",
  coverage_unknown: "Coverage opportunity unknown",
};

export const OPPORTUNITY_ORDER: OpportunityLabel[] = ["rising_low_coverage", "no_study_of_kind", "rising_covered", "coverage_not_comparable", "unclear_momentum", "coverage_unknown"];

export const OPPORTUNITY_STYLE: Record<OpportunityLabel, string> = {
  rising_low_coverage: "bg-verdict-rising/15 text-verdict-rising",
  no_study_of_kind: "bg-surface-3 text-foreground-2",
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

export interface OpportunityContext {
  rank?: number;
  total?: number;
  /** decisionYear + horizon: the last year the forecast question covers. */
  horizonEndYear?: number;
  /** Already-translated outlook word (likely / possible / unlikely). */
  outlookWord?: string;
}

/** Same clamp as the momentum axis: a calibrated probability never shows as 0% or 100%. */
function momentumPercent(probability: number, language: string): string {
  return formatCoveragePercent(probability >= 0.99 ? 0.99 : Math.max(0.01, probability), language);
}

/**
 * Lines that explain, from the direction's own numbers, why it carries its opportunity badge.
 * Pure: values that are missing are left out of the sentence or the line, never invented.
 */
export function explainOpportunity(
  direction: TrendForecastResearchDirection,
  context: OpportunityContext,
  language: string,
  t: CoverageTranslate,
): string[] {
  const label = opportunityOf(direction);
  const lines: string[] = [];
  const { probability, coverage, lensMedianCoverage } = direction;

  if (probability !== undefined) {
    const percent = momentumPercent(probability, language);
    const rank = context.rank !== undefined && context.total !== undefined
      ? t("Opportunity why rank part", { rank: context.rank, total: context.total }) : "";
    if (label === "unclear_momentum") {
      const outlook = context.outlookWord ? t("Opportunity why outlook part", { outlook: context.outlookWord }) : "";
      lines.push(t("Opportunity why momentum unclear", { percent, outlook }));
    } else {
      const until = context.horizonEndYear !== undefined ? t("Opportunity why until part", { year: context.horizonEndYear }) : "";
      lines.push(t("Opportunity why momentum", { percent, until, rank }));
    }
  }

  const figures = coverage && coverage.coverage !== null
    ? {
      from: coverage.yearFrom,
      to: coverage.yearTo,
      lensPapers: formatCount(coverage.lensPapers, language),
      topicPapers: formatCount(coverage.topicPapers, language),
      percent: formatCoveragePercent(coverage.coverage, language),
    }
    : null;
  const hasMedian = lensMedianCoverage !== null && lensMedianCoverage !== undefined;
  if (label === "coverage_unknown" || !figures) {
    if (label === "coverage_unknown" || label === "rising_low_coverage" || label === "no_study_of_kind" || label === "rising_covered" || label === "coverage_not_comparable") {
      lines.push(t("Opportunity why coverage unknown"));
    }
  } else if ((label === "rising_low_coverage" || label === "no_study_of_kind") && hasMedian) {
    lines.push(t("Opportunity why coverage low", { ...figures, median: formatCoveragePercent(lensMedianCoverage, language) }));
  } else if (label === "rising_covered" && hasMedian) {
    lines.push(t("Opportunity why coverage covered", { ...figures, median: formatCoveragePercent(lensMedianCoverage, language) }));
  } else if (label !== "unclear_momentum") {
    lines.push(t("Opportunity why coverage not comparable", figures));
  }

  if (coverage && coverage.searchTerms.length > 0) {
    lines.push(t("Opportunity why terms", { terms: coverage.searchTerms.join(", ") }));
  }
  if (label === "no_study_of_kind" && coverage?.sameKind) {
    lines.push(t("Opportunity why no study of kind", { from: coverage.sameKind.yearFrom, to: coverage.sameKind.yearTo, terms: coverage.sameKind.searchTerms.join(", ") }));
  }
  lines.push(t("Opportunity why caveat"));
  return lines;
}
