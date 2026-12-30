/**
 * Literature coverage of forecast research directions (spec 2026-12-07-trend-to-project-journey §4.2).
 *
 * For a topic and a lens (field-validation, reproducibility, transfer): how many works whose primary topic it is, over
 * the last COVERAGE_YEARS complete years, mention the lens keywords in title or abstract. OpenAlex counts on its side
 * (group_by requests, 1 credit each, cached 7 days: one for the topic and two per lens); no work record is downloaded.
 *
 * It is a keyword estimate: it misses papers that use other words and counts papers that only mention a term. It says
 * where to look first, never that a gap exists. Gaps are confirmed by the evidence-grounded Gap Analysis only.
 */
import type { LensCoverage, OpportunityLabel, TrendForecastOutlook, TrendForecastResearchKind } from "@trend/shared-types";
import { LENS_STUDY_TERMS, lensStudySearch } from "./lens-study-terms.js";
import { openAlexYearCounts } from "./trend.openalex-client.js";
import { DEFAULT_WORK_TYPES_CLAUSE } from "./trend.openalex-scope.js";

/** Complete years the coverage is measured over (project convention). */
export const COVERAGE_YEARS = 3;

/**
 * Keywords per lens, searched in title and abstract with OR. First version; tune them with the coverage eval
 * (spec §7) and bump COVERAGE_TERMS_VERSION, which is stored with every figure.
 */
export const LENS_SEARCH_TERMS: Record<TrendForecastResearchKind, readonly string[]> = {
  reproducibility: ["replication", "reproducibility", "reproducible", "reproduce", "re-implementation"],
  transfer: ["cross-dataset", "domain shift", "out-of-distribution", "generalization", "transferability"],
  "field-validation": ["real-world", "deployment", "in the wild", "field study", "clinical validation"],
};
export const COVERAGE_TERMS_VERSION = "lens-terms-v1";

export const LENS_KINDS = Object.keys(LENS_SEARCH_TERMS) as TrendForecastResearchKind[];

/** `title_and_abstract.search` clause: terms joined with OR, multi-word terms quoted. Commas would split the filter, so they are dropped. */
export function lensSearchClause(kind: TrendForecastResearchKind): string {
  const terms = LENS_SEARCH_TERMS[kind].map((term) => term.replace(/[,"]/g, " ").trim()).filter(Boolean);
  return `title_and_abstract.search:${terms.map((term) => (/[\s-]/.test(term) ? `"${term}"` : term)).join(" OR ")}`;
}

/** The last COVERAGE_YEARS complete years, ending at lastCompleteYear. */
export function coverageWindow(lastCompleteYear: number): { yearFrom: number; yearTo: number } {
  return { yearFrom: lastCompleteYear - COVERAGE_YEARS + 1, yearTo: lastCompleteYear };
}

function sumYears(counts: Map<number, number>, yearFrom: number, yearTo: number): number {
  let total = 0;
  for (let year = yearFrom; year <= yearTo; year++) total += counts.get(year) ?? 0;
  return total;
}

/** Builds the coverage figure from the two yearly count maps. Pure. */
export function buildLensCoverage(
  kind: TrendForecastResearchKind,
  window: { yearFrom: number; yearTo: number },
  topicCounts: Map<number, number>,
  lensCounts: Map<number, number>,
  computedAt: Date,
): LensCoverage {
  const topicPapers = sumYears(topicCounts, window.yearFrom, window.yearTo);
  // A lens count can never exceed the topic count it is a subset of; clamp so an inconsistent cache cannot report > 100%.
  const lensPapers = Math.min(sumYears(lensCounts, window.yearFrom, window.yearTo), topicPapers);
  return {
    kind,
    yearFrom: window.yearFrom,
    yearTo: window.yearTo,
    topicPapers,
    lensPapers,
    coverage: topicPapers > 0 ? lensPapers / topicPapers : null,
    searchTerms: [...LENS_SEARCH_TERMS[kind]],
    computedAt: computedAt.toISOString(),
  };
}

function topicFilter(topicId: string, window: { yearFrom: number; yearTo: number }): string {
  return `primary_topic.id:${topicId},publication_year:${window.yearFrom}-${window.yearTo},${DEFAULT_WORK_TYPES_CLAUSE}`;
}

/** Coverage of the given lenses in one topic. The topic total is one request shared by every lens. Throws on OpenAlex failure or exhausted budget. */
export async function fetchTopicLensCoverage(topicId: string, kinds: readonly TrendForecastResearchKind[], lastCompleteYear: number, now = new Date()): Promise<LensCoverage[]> {
  const window = coverageWindow(lastCompleteYear);
  const base = topicFilter(topicId, window);
  const topicCounts = await openAlexYearCounts(base);
  const out: LensCoverage[] = [];
  for (const kind of kinds) {
    const lensCounts = await openAlexYearCounts(`${base},${lensSearchClause(kind)}`);
    // Through the decision year, as the starting papers of a brief are: none here means a brief finds none either.
    const studyWindow = { yearFrom: window.yearFrom, yearTo: lastCompleteYear + 1 };
    const studyCounts = await openAlexYearCounts(`${topicFilter(topicId, studyWindow)},title.search.exact:${lensStudySearch(kind)}`);
    out.push({
      ...buildLensCoverage(kind, window, topicCounts, lensCounts, now),
      sameKind: { papers: sumYears(studyCounts, studyWindow.yearFrom, studyWindow.yearTo), ...studyWindow, searchTerms: [...LENS_STUDY_TERMS[kind]] },
    });
  }
  return out;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A lens median needs at least this many figures; with fewer, one direction would be compared with itself. */
export const MIN_MEDIAN_FIGURES = 5;

/** Median coverage per lens over the items that have a figure; null for a lens with fewer than MIN_MEDIAN_FIGURES. Pure. */
export function lensMedians(items: ReadonlyArray<{ kind: TrendForecastResearchKind; coverage?: LensCoverage | null }>): Map<TrendForecastResearchKind, number | null> {
  const out = new Map<TrendForecastResearchKind, number | null>();
  for (const kind of LENS_KINDS) {
    const figures = items.filter((item) => item.kind === kind && item.coverage?.coverage != null).map((item) => item.coverage!.coverage!);
    out.set(kind, figures.length >= MIN_MEDIAN_FIGURES ? median(figures) : null);
  }
  return out;
}

/** Momentum counts as rising when the calibrated forecast says likely or possible. */
export function isRisingOutlook(outlook: TrendForecastOutlook | undefined): boolean {
  return outlook === "likely" || outlook === "possible";
}

/**
 * The two-axis label of a direction. Coverage is "low" when strictly below the lens median, so with fewer than
 * MIN_MEDIAN_FIGURES figures in the lens there is no median and the label is coverage_not_comparable. Low coverage is
 * worth a look only when somebody has done this kind of study in the topic at all; otherwise the kind may not suit it. Pure.
 */
export function opportunityLabel(outlook: TrendForecastOutlook | undefined, coverage: LensCoverage | null | undefined, lensMedian: number | null | undefined): OpportunityLabel {
  if (!isRisingOutlook(outlook)) return "unclear_momentum";
  if (coverage?.coverage == null) return "coverage_unknown";
  if (lensMedian == null) return "coverage_not_comparable";
  if (coverage.coverage >= lensMedian) return "rising_covered";
  return coverage.sameKind?.papers === 0 ? "no_study_of_kind" : "rising_low_coverage";
}

/** Reads the stored `{ "<lens>": LensCoverage }` map of a forecast topic row. */
export function storedCoverage(value: unknown): Partial<Record<TrendForecastResearchKind, LensCoverage>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Partial<Record<TrendForecastResearchKind, LensCoverage>> = {};
  for (const kind of LENS_KINDS) {
    const item = (value as Record<string, unknown>)[kind];
    if (item && typeof item === "object" && typeof (item as LensCoverage).topicPapers === "number") out[kind] = item as LensCoverage;
  }
  return out;
}
