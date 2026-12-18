import type { TrendClassification, TrendingTopic, TrendVerdict, YearlyCount } from "@trend/shared-types";

/** One topic of the workspace table, with the yearly share the sparkline and the heatmap draw. */
export interface TrendTopicRow {
  topic: string;
  openalexTopicId?: string;
  /** "Field › Subfield" breadcrumb of the topic, empty when the taxonomy is unknown. */
  path: string;
  verdict: TrendVerdict;
  classification: TrendClassification;
  /** Sen's slope of the yearly share, percentage points per year. */
  slope: number | null;
  /** Relative change of the share, % per year. */
  relativeChangePct: number | null;
  totalPapers: number;
  /** Complete years with a share, ascending; `shares` is aligned to it (percent of all papers of the year). */
  years: number[];
  shares: number[];
}

/** Share of the topic's papers among all papers of the year, in %. Falls back to the raw count when the year total is unknown. */
function yearlyShares(topic: TrendingTopic, totals: Map<number, number>, lastCompleteYear: number | undefined) {
  const years: number[] = [];
  const shares: number[] = [];
  for (const { year, count } of [...topic.yearlyBreakdown].sort((a, b) => a.year - b.year)) {
    if (lastCompleteYear !== undefined && year > lastCompleteYear) continue;
    const total = totals.get(year);
    years.push(year);
    shares.push(total && total > 0 ? (count / total) * 100 : count);
  }
  return { years, shares };
}

export function buildTopicRows(topics: readonly TrendingTopic[], yearlyTotals: readonly YearlyCount[] | undefined, lastCompleteYear?: number): TrendTopicRow[] {
  const totals = new Map((yearlyTotals ?? []).map((entry) => [entry.year, entry.count]));
  return topics.map((topic) => {
    const { years, shares } = yearlyShares(topic, totals, lastCompleteYear);
    const taxonomy = topic.taxonomy;
    return {
      topic: topic.topic,
      openalexTopicId: taxonomy?.openalexTopicId,
      path: [taxonomy?.fieldName, taxonomy?.subfieldName].filter(Boolean).join(" › "),
      verdict: topic.classification.verdict,
      classification: topic.classification,
      slope: topic.classification.senSlope,
      relativeChangePct: topic.classification.relativeChangePct,
      totalPapers: topic.totalPapers,
      years,
      shares,
    };
  });
}

/** Counts behind the header lede: rising topics, topics that are falling or past their peak, and the fastest riser. */
export function summarizeVerdicts(rows: readonly TrendTopicRow[], counts?: Record<TrendVerdict, number>) {
  const count = (verdict: TrendVerdict) => counts?.[verdict] ?? rows.filter((row) => row.verdict === verdict).length;
  const fastest = rows
    .filter((row) => row.verdict === "rising" && row.relativeChangePct !== null)
    .sort((a, b) => (b.relativeChangePct ?? 0) - (a.relativeChangePct ?? 0) || b.totalPapers - a.totalPapers)[0];
  return {
    rising: count("rising"),
    saturated: count("saturated"),
    falling: count("declining") + count("past_peak"),
    fastest: fastest ? { topic: fastest.topic, relativeChangePct: fastest.relativeChangePct as number } : null,
  };
}

export type WaveMode = "peak" | "share";

export interface WaveRow {
  topic: string;
  verdict: TrendVerdict;
  peakYear: number | null;
  /** One level (0..4) per year of the matrix; null when the topic has no value that year. */
  levels: Array<number | null>;
  /** Share in % per year, for the tooltip. */
  shares: Array<number | null>;
}

/** Five colour steps for a ratio in 0..1. */
export function waveLevel(ratio: number): number {
  if (!(ratio > 0)) return 0;
  return Math.min(4, Math.floor(ratio * 5));
}

/** Years x topics matrix, topics ordered by the year their share peaked. "peak" scales each row to its own peak; "share" scales all rows to the largest share. */
export function buildWaveMatrix(rows: readonly TrendTopicRow[], mode: WaveMode): { years: number[]; rows: WaveRow[] } {
  const years = [...new Set(rows.flatMap((row) => row.years))].sort((a, b) => a - b);
  const globalMax = Math.max(0, ...rows.flatMap((row) => row.shares));
  const waveRows = rows
    .filter((row) => row.shares.length > 0)
    .map((row): WaveRow => {
      const peak = Math.max(...row.shares);
      const peakYear = peak > 0 ? row.years[row.shares.indexOf(peak)] ?? null : null;
      const byYear = new Map(row.years.map((year, index) => [year, row.shares[index] as number]));
      const shares = years.map((year) => byYear.get(year) ?? null);
      const levels = shares.map((share) => {
        if (share === null) return null;
        if (mode === "peak") return waveLevel(peak > 0 ? share / peak : 0);
        return waveLevel(globalMax > 0 ? Math.sqrt(share / globalMax) : 0);
      });
      return { topic: row.topic, verdict: row.verdict, peakYear, levels, shares };
    })
    .sort((a, b) => (a.peakYear ?? Infinity) - (b.peakYear ?? Infinity) || a.topic.localeCompare(b.topic));
  return { years, rows: waveRows };
}

export interface CitationSource {
  id: string;
  title: string;
  publicationYear?: number;
}

export interface CitedDriver {
  text: string;
  /** 1-based numbers of the sources this driver rests on. */
  citations: number[];
}

/** Numbers the papers behind the AI drivers once, in order of first mention, so the text can cite them as [1], [2]. */
export function collectCitations(drivers: ReadonlyArray<{ text: string; papers?: CitationSource[] }> | undefined): { sources: CitationSource[]; drivers: CitedDriver[] } {
  const sources: CitationSource[] = [];
  const cited = (drivers ?? []).map((driver) => ({
    text: driver.text,
    citations: (driver.papers ?? []).map((paper) => {
      let index = sources.findIndex((source) => source.id === paper.id);
      if (index === -1) index = sources.push(paper) - 1;
      return index + 1;
    }),
  }));
  return { sources, drivers: cited };
}
