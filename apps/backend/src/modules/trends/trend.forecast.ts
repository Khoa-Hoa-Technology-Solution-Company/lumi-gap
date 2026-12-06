/**
 * Trend forecast backtest (experimental). Pure functions, no DB or I/O.
 *
 * Question: at mid-year Y (data up to 30 June), can the signals of a topic tell
 * whether its share of the IT scope will grow among the fastest by the end of
 * year Y + horizon? It is a forecast, not a verdict: trend.verdict.ts stays the
 * historical description and nothing here changes it.
 *
 * Signals of topic t at mid-year Y (every share is s = n / N of the IT scope, so
 * the growth of the whole scope cancels out; growth is a log ratio of shares):
 *   h1Growth        share of Jan 2–Jun 30 of Y vs the same half of Y − 1
 *   prevYearGrowth  share of year Y − 1 vs year Y − 2
 *   acceleration    h1Growth − prevYearGrowth
 *   longTrend       relative Sen's slope of the share over Y − 5..Y − 1 (fraction per year)
 *   neighborGrowth  h1Growth of the other topics of the same subfield, weighted by their size
 *   attentionGrowth works that carry t as a secondary topic (any field), same halves as h1Growth
 *   size            log(1 + papers of year Y − 1): volume, a control, never evidence of a trend
 *
 * Outcome: log ratio of the share of year Y + horizon to the share of year Y − 1.
 * Label 1: among the eligible topics of year Y, the outcome is positive and in the
 * top `labelTop` fraction ("grows among the fastest").
 *
 * The half year starts on 2 January: OpenAlex dates a work known only by its year
 * on 1 January, so that day is left out (see countsByPeriod in trend.openalex-topics.ts).
 *
 * Noise filters:
 *   - Level shift: a topic flat for years whose share suddenly jumps several-fold
 *     (typically OpenAlex re-classifying recent works) is flagged when h1Growth or
 *     prevYearGrowth is more than LEVEL_SHIFT_Z robust z-scores above its own
 *     history (median and MAD of its yearly share growths over Y − 6..Y − 2,
 *     Leys et al. 2013) and above LEVEL_SHIFT_MIN_JUMP. Flagged rows get no label,
 *     are left out of the neighbours, and are listed apart for a human to check.
 *   - Clipping: growth signals are clipped to ±LOG_GROWTH_CLIP, so one extreme
 *     value cannot push a probability to 100%. Detection uses the raw values.
 */
import { MAD_SCALE } from "./trend.outliers.js";
import { shareTrendStatistics } from "./trend.verdict.js";

export const FORECAST_FEATURES = ["h1Growth", "prevYearGrowth", "acceleration", "longTrend", "neighborGrowth", "attentionGrowth", "size"] as const;
export type ForecastFeature = (typeof FORECAST_FEATURES)[number];

/** Features of the transparent baseline "signal score": every growth signal, z-scored and averaged. Size is left out on purpose. */
export const SIGNAL_SCORE_FEATURES: readonly ForecastFeature[] = ["h1Growth", "acceleration", "longTrend", "neighborGrowth", "attentionGrowth"];

/** Years of complete shares the long trend is measured over. */
export const LONG_TREND_YEARS = 5;
/** Default label: the fastest-growing tenth of the eligible topics. */
export const DEFAULT_LABEL_TOP = 0.1;
/** Default eligibility: papers of the topic in year Y − 1 (a share of a handful of papers is noise). */
export const DEFAULT_MIN_PAPERS = 30;
/** Added to every count before a log ratio, so a topic with 0 papers in one half has a finite growth. */
const SMOOTHING = 0.5;
/** Growth signals are clipped to ±log(4): at most a fourfold rise or fall of the share. */
export const LOG_GROWTH_CLIP = Math.log(4);
/** Yearly growths of the topic's own history the level-shift test compares with (Y − 6..Y − 2). */
export const LEVEL_SHIFT_HISTORY_YEARS = 5;
/** Robust z-score above which a jump is a suspected level shift. */
export const LEVEL_SHIFT_Z = 6;
/** ... and the jump must be at least a 2.5-fold rise of the share. */
export const LEVEL_SHIFT_MIN_JUMP = Math.log(2.5);
/** Floor of the history's scale, so a perfectly flat history does not flag a modest rise. */
export const LEVEL_SHIFT_MIN_SCALE = 0.1;

export interface ForecastTopic {
  id: string;
  name: string;
  subfieldId?: string;
}

/** Everything the features and outcomes are computed from. Topic ids are upper-case short ids ("T10028"). */
export interface ForecastPanel {
  topics: ForecastTopic[];
  /** Papers per full publication year, primary topic, in the order of `topics`. */
  yearCounts: Array<Map<number, number>>;
  /** N_t: papers of the whole IT scope per full year. */
  scopeYear: Map<number, number>;
  /** year → topic id → papers of Jan 2–Jun 30 with that primary topic. */
  h1Counts: Map<number, Map<string, number>>;
  /** year → papers of the whole IT scope in Jan 2–Jun 30. */
  h1Scope: Map<number, number>;
  /** year → topic id → works of Jan 2–Jun 30 that carry the topic as a non-primary topic. Absent: attentionGrowth is 0. */
  h1Secondary?: Map<number, Map<string, number>>;
}

export interface ForecastRow {
  topicId: string;
  topicName: string;
  subfieldId?: string;
  /** Decision year Y: features use data up to 30 June of Y. */
  year: number;
  /** Growth signals clipped to ±clip. */
  features: Record<ForecastFeature, number>;
  /** Unclipped growths, for display and the level-shift test. */
  raw: { h1Growth: number; prevYearGrowth: number };
  /** Suspected level shift (re-classification) by mid-Y; such a row has no label. */
  levelShift: { suspected: boolean; z: number | null };
  /** The outcome itself looks like a level shift (per-year outcome growth tested against the same history); no label. */
  outcomeShift: boolean;
  /** Papers of year Y − 1. */
  volume: number;
  /** Outcome log share ratio, null when year Y + horizon is not complete. */
  outcome: number | null;
  /** 1 when the topic grows among the fastest, null when the outcome is unknown. */
  label: 0 | 1 | null;
}

export interface ForecastRowOptions {
  horizon: number;
  minPapers?: number;
  labelTop?: number;
  /** Last complete publication year: outcomes after it are unknown. */
  lastCompleteYear: number;
  /** Clip of the growth signals; Infinity turns clipping off. Default LOG_GROWTH_CLIP. */
  clip?: number;
  /** Flag level shifts (default true). */
  detectLevelShifts?: boolean;
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Yearly share log growths of the LEVEL_SHIFT_HISTORY_YEARS years ending at Y − 2 (growth of y over y − 1). */
export function historicalGrowths(counts: Map<number, number>, scopeYear: Map<number, number>, year: number): number[] {
  const growths: number[] = [];
  for (let y = year - 1 - LEVEL_SHIFT_HISTORY_YEARS; y <= year - 2; y++) {
    const value = shareLogRatio(counts.get(y) ?? 0, scopeYear.get(y) ?? 0, counts.get(y - 1) ?? 0, scopeYear.get(y - 1) ?? 0);
    if (value !== null) growths.push(value);
  }
  return growths;
}

/**
 * Whether the recent growths jump far above the topic's own history: the largest robust z-score
 * (x − median) / max(MAD_SCALE · MAD, LEVEL_SHIFT_MIN_SCALE) among the growths that are at least
 * LEVEL_SHIFT_MIN_JUMP. Fewer than 3 history values: no test.
 */
export function detectLevelShift(recent: number[], history: number[]): { suspected: boolean; z: number | null } {
  if (history.length < 3) return { suspected: false, z: null };
  const center = median(history)!;
  const mad = median(history.map((value) => Math.abs(value - center)))!;
  const scale = Math.max(MAD_SCALE * mad, LEVEL_SHIFT_MIN_SCALE);
  const z = Math.max(...recent.map((value) => (value - center) / scale));
  return { suspected: recent.some((value) => value >= LEVEL_SHIFT_MIN_JUMP && (value - center) / scale > LEVEL_SHIFT_Z), z };
}

/** log(share₁ / share₀) with SMOOTHING added to both counts; null when a total is 0. */
export function shareLogRatio(count1: number, total1: number, count0: number, total0: number): number | null {
  if (!(total1 > 0) || !(total0 > 0)) return null;
  return Math.log((count1 + SMOOTHING) / total1) - Math.log((count0 + SMOOTHING) / total0);
}

/**
 * Relative Sen's slope of the yearly share over the LONG_TREND_YEARS years before `year`, as a fraction per year
 * (relativeChangePct / 100). 0 when it cannot be computed (missing totals, zero median).
 */
export function longTrend(counts: Map<number, number>, scopeYear: Map<number, number>, year: number): number {
  const series = [];
  for (let y = year - LONG_TREND_YEARS; y <= year - 1; y++) {
    const total = scopeYear.get(y) ?? 0;
    if (total <= 0) continue;
    const count = counts.get(y) ?? 0;
    series.push({ year: y, count, sharePct: (count / total) * 100 });
  }
  if (series.length < 2) return 0;
  const relative = shareTrendStatistics(series).relativeChangePct;
  return relative === null ? 0 : relative / 100;
}

/** 1 for the positive values among the top `fraction` (at least one when any is positive), else 0. Ties at the cut-off all get 1. */
export function labelTopFraction(outcomes: number[], fraction: number): Array<0 | 1> {
  const positive = outcomes.filter((value) => value > 0).sort((a, b) => b - a);
  if (positive.length === 0) return outcomes.map(() => 0);
  const take = Math.max(1, Math.round(outcomes.length * fraction));
  const cutoff = positive[Math.min(take, positive.length) - 1]!;
  return outcomes.map((value) => (value > 0 && value >= cutoff ? 1 : 0));
}

/**
 * Feature rows of every eligible topic for decision year `year`. A topic is eligible with at least `minPapers`
 * papers in Y − 1 and non-zero scope totals for the halves and years its features need.
 */
export function buildForecastRows(panel: ForecastPanel, year: number, options: ForecastRowOptions): ForecastRow[] {
  const minPapers = options.minPapers ?? DEFAULT_MIN_PAPERS;
  const labelTop = options.labelTop ?? DEFAULT_LABEL_TOP;
  const h1Now = panel.h1Counts.get(year);
  const h1Prev = panel.h1Counts.get(year - 1);
  const h1ScopeNow = panel.h1Scope.get(year) ?? 0;
  const h1ScopePrev = panel.h1Scope.get(year - 1) ?? 0;
  const secNow = panel.h1Secondary?.get(year);
  const secPrev = panel.h1Secondary?.get(year - 1);
  const outcomeYear = year + options.horizon;
  const outcomeKnown = outcomeYear <= options.lastCompleteYear;
  const clip = options.clip ?? LOG_GROWTH_CLIP;
  const detect = options.detectLevelShifts ?? true;

  const draft: Array<Omit<ForecastRow, "label" | "features"> & { features: Omit<Record<ForecastFeature, number>, "neighborGrowth"> }> = [];
  panel.topics.forEach((topic, index) => {
    const counts = panel.yearCounts[index] ?? new Map<number, number>();
    const volume = counts.get(year - 1) ?? 0;
    if (volume < minPapers || !h1Now || !h1Prev) return;
    const h1Growth = shareLogRatio(h1Now.get(topic.id) ?? 0, h1ScopeNow, h1Prev.get(topic.id) ?? 0, h1ScopePrev);
    const prevYearGrowth = shareLogRatio(volume, panel.scopeYear.get(year - 1) ?? 0, counts.get(year - 2) ?? 0, panel.scopeYear.get(year - 2) ?? 0);
    if (h1Growth === null || prevYearGrowth === null) return;
    const attentionGrowth = secNow && secPrev ? shareLogRatio(secNow.get(topic.id) ?? 0, h1ScopeNow, secPrev.get(topic.id) ?? 0, h1ScopePrev) ?? 0 : 0;
    const outcome = outcomeKnown ? shareLogRatio(counts.get(outcomeYear) ?? 0, panel.scopeYear.get(outcomeYear) ?? 0, volume, panel.scopeYear.get(year - 1) ?? 0) : null;
    const history = historicalGrowths(counts, panel.scopeYear, year);
    const levelShift = detect ? detectLevelShift([h1Growth, prevYearGrowth], history) : { suspected: false, z: null };
    // The outcome spans horizon + 1 years (Y − 1 → Y + horizon): compare its yearly rate with the history.
    const outcomeShift = detect && outcome !== null ? detectLevelShift([outcome / (options.horizon + 1)], history).suspected : false;
    const h1 = clamp(h1Growth, clip);
    const prev = clamp(prevYearGrowth, clip);
    draft.push({
      topicId: topic.id,
      topicName: topic.name,
      ...(topic.subfieldId ? { subfieldId: topic.subfieldId } : {}),
      year,
      volume,
      outcome,
      raw: { h1Growth, prevYearGrowth },
      levelShift,
      outcomeShift,
      features: {
        h1Growth: h1,
        prevYearGrowth: prev,
        acceleration: clamp(h1 - prev, clip),
        longTrend: clamp(longTrend(counts, panel.scopeYear, year), clip),
        attentionGrowth: clamp(attentionGrowth, clip),
        size: Math.log1p(volume),
      },
    });
  });

  // Neighbours: the other eligible, unflagged topics of the same subfield, weighted by their volume.
  const bySubfield = new Map<string, typeof draft>();
  for (const row of draft) if (row.subfieldId && !row.levelShift.suspected) bySubfield.set(row.subfieldId, [...(bySubfield.get(row.subfieldId) ?? []), row]);
  const neighborGrowth = (row: (typeof draft)[number]): number => {
    const others = (row.subfieldId ? bySubfield.get(row.subfieldId) ?? [] : []).filter((other) => other.topicId !== row.topicId);
    const weight = others.reduce((sum, other) => sum + other.volume, 0);
    return weight > 0 ? others.reduce((sum, other) => sum + other.features.h1Growth * other.volume, 0) / weight : 0;
  };

  // Labels rank the unflagged topics only: a re-classified topic's outcome is not a trend either way.
  const clean = draft.filter((row) => !row.levelShift.suspected && !row.outcomeShift);
  const cleanLabels = outcomeKnown ? labelTopFraction(clean.map((row) => row.outcome ?? 0), labelTop) : null;
  const labelOf = new Map(clean.map((row, index) => [row.topicId, cleanLabels ? cleanLabels[index]! : null]));
  return draft.map((row) => ({ ...row, features: { ...row.features, neighborGrowth: clamp(neighborGrowth(row), clip) }, label: labelOf.get(row.topicId) ?? null }));
}

// ---------------------------------------------------------------------------
// Logistic regression (L2, batch gradient descent on standardized features)
// ---------------------------------------------------------------------------

export interface LogisticModel {
  features: ForecastFeature[];
  mean: number[];
  std: number[];
  /** Weights on standardized features: comparable with each other. */
  weights: number[];
  bias: number;
}

export interface LogisticOptions {
  l2?: number;
  iterations?: number;
  learningRate?: number;
}

export function featureMatrix(rows: ForecastRow[], features: readonly ForecastFeature[]): number[][] {
  return rows.map((row) => features.map((feature) => row.features[feature]));
}

/** Column means and standard deviations (population); a constant column gets std 1. */
export function columnStats(matrix: number[][]): { mean: number[]; std: number[] } {
  const width = matrix[0]?.length ?? 0;
  const mean = Array.from({ length: width }, (_, j) => matrix.reduce((sum, row) => sum + row[j]!, 0) / Math.max(matrix.length, 1));
  const std = Array.from({ length: width }, (_, j) => {
    const variance = matrix.reduce((sum, row) => sum + (row[j]! - mean[j]!) ** 2, 0) / Math.max(matrix.length, 1);
    return variance > 1e-12 ? Math.sqrt(variance) : 1;
  });
  return { mean, std };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fitLogistic(rows: ForecastRow[], features: readonly ForecastFeature[], options: LogisticOptions = {}): LogisticModel {
  const l2 = options.l2 ?? 1;
  const iterations = options.iterations ?? 800;
  const learningRate = options.learningRate ?? 0.5;
  const labelled = rows.filter((row) => row.label !== null);
  const raw = featureMatrix(labelled, features);
  const { mean, std } = columnStats(raw);
  const x = raw.map((row) => row.map((value, j) => (value - mean[j]!) / std[j]!));
  const y = labelled.map((row) => row.label!);
  const n = Math.max(x.length, 1);
  const weights = new Array<number>(features.length).fill(0);
  // Start the bias at the base rate so few iterations are spent on it.
  const rate = Math.min(Math.max(y.reduce((sum: number, v) => sum + v, 0) / n, 1e-3), 1 - 1e-3);
  let bias = Math.log(rate / (1 - rate));
  for (let iteration = 0; iteration < iterations; iteration++) {
    const gradW = weights.map((w) => (l2 * w) / n);
    let gradB = 0;
    for (let i = 0; i < x.length; i++) {
      const row = x[i]!;
      const error = sigmoid(bias + row.reduce((sum, value, j) => sum + value * weights[j]!, 0)) - y[i]!;
      for (let j = 0; j < row.length; j++) gradW[j]! += (error * row[j]!) / n;
      gradB += error / n;
    }
    for (let j = 0; j < weights.length; j++) weights[j]! -= learningRate * gradW[j]!;
    bias -= learningRate * gradB;
  }
  return { features: [...features], mean, std, weights, bias };
}

export function predictLogistic(model: LogisticModel, row: ForecastRow): number {
  const z = model.features.reduce((sum, feature, j) => sum + ((row.features[feature] - model.mean[j]!) / model.std[j]!) * model.weights[j]!, model.bias);
  return sigmoid(z);
}

/**
 * Each feature's share of the row's logit: weight · standardized value. Positive pushes the probability up.
 * Sorted by absolute contribution, largest first: what the explanation may call the strongest signals.
 */
export function signalContributions(model: LogisticModel, row: ForecastRow): Array<{ feature: ForecastFeature; contribution: number }> {
  return model.features
    .map((feature, j) => ({ feature, contribution: ((row.features[feature] - model.mean[j]!) / model.std[j]!) * model.weights[j]! }))
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
}

/** Mean of the z-scores (within `rows`) of the given features. */
export function signalScores(rows: ForecastRow[], features: readonly ForecastFeature[] = SIGNAL_SCORE_FEATURES): number[] {
  const matrix = featureMatrix(rows, features);
  const { mean, std } = columnStats(matrix);
  return matrix.map((row) => row.reduce((sum, value, j) => sum + (value - mean[j]!) / std[j]!, 0) / Math.max(features.length, 1));
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

/** Area under the ROC curve (Mann–Whitney U, ties count half); null without both classes. */
export function aucScore(scores: number[], labels: Array<0 | 1>): number | null {
  const order = scores.map((score, index) => ({ score, label: labels[index]! })).sort((a, b) => a.score - b.score);
  const positives = order.filter((item) => item.label === 1).length;
  const negatives = order.length - positives;
  if (positives === 0 || negatives === 0) return null;
  let rankSum = 0;
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.score === order[i]!.score) j++;
    const averageRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (order[k]!.label === 1) rankSum += averageRank;
    i = j + 1;
  }
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

/** Share of positives among the k highest scores (ties broken by input order). */
export function precisionAtK(scores: number[], labels: Array<0 | 1>, k: number): number | null {
  if (scores.length === 0 || k <= 0) return null;
  const top = scores.map((score, index) => ({ score, index })).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, k);
  return top.filter((item) => labels[item.index] === 1).length / top.length;
}

/** Mean squared error of probabilities. */
export function brierScore(probabilities: number[], labels: Array<0 | 1>): number | null {
  if (probabilities.length === 0) return null;
  return probabilities.reduce((sum, p, index) => sum + (p - labels[index]!) ** 2, 0) / probabilities.length;
}

// ---------------------------------------------------------------------------
// Walk-forward backtest
// ---------------------------------------------------------------------------

export const FORECAST_METHODS = ["model", "signalScore", "momentum", "lastYear", "volume"] as const;
export type ForecastMethod = (typeof FORECAST_METHODS)[number];

export interface YearEvaluation {
  year: number;
  topics: number;
  positives: number;
  trainRows: number;
  auc: Record<ForecastMethod, number | null>;
  precisionAtK: Record<ForecastMethod, number | null>;
  brier: number | null;
  /** The model's out-of-sample probabilities of this year and their labels: the input of the calibration. */
  outOfSample: Array<{ probability: number; label: 0 | 1 }>;
}

/** Scores of every method for the rows of one year. `model` is null when there is nothing to train on. */
export function methodScores(rows: ForecastRow[], model: LogisticModel | null): Record<ForecastMethod, number[]> {
  return {
    model: model ? rows.map((row) => predictLogistic(model, row)) : rows.map(() => 0),
    signalScore: signalScores(rows),
    momentum: rows.map((row) => row.features.h1Growth),
    lastYear: rows.map((row) => row.features.prevYearGrowth),
    volume: rows.map((row) => row.volume),
  };
}

/**
 * Walk-forward: the model for test year Y is trained only on decision years Y′ whose outcome was known by mid-Y,
 * i.e. Y′ + horizon ≤ Y − 1. Years with fewer than `minTrainYears` training years are skipped.
 */
export function walkForward(
  rowsByYear: Map<number, ForecastRow[]>,
  options: { horizon: number; k: number; features: readonly ForecastFeature[]; minTrainYears?: number; logistic?: LogisticOptions },
): YearEvaluation[] {
  const minTrainYears = options.minTrainYears ?? 3;
  const years = [...rowsByYear.keys()].sort((a, b) => a - b);
  const evaluations: YearEvaluation[] = [];
  for (const year of years) {
    const test = (rowsByYear.get(year) ?? []).filter((row) => row.label !== null);
    const trainYears = years.filter((y) => y + options.horizon <= year - 1);
    if (test.length === 0 || trainYears.length < minTrainYears) continue;
    const train = trainYears.flatMap((y) => (rowsByYear.get(y) ?? []).filter((row) => row.label !== null));
    const model = fitLogistic(train, options.features, options.logistic);
    const labels = test.map((row) => row.label!);
    const scores = methodScores(test, model);
    const auc = {} as Record<ForecastMethod, number | null>;
    const precision = {} as Record<ForecastMethod, number | null>;
    for (const method of FORECAST_METHODS) {
      auc[method] = aucScore(scores[method], labels);
      precision[method] = precisionAtK(scores[method], labels, options.k);
    }
    evaluations.push({
      year,
      topics: test.length,
      positives: labels.filter((label) => label === 1).length,
      trainRows: train.length,
      auc,
      precisionAtK: precision,
      brier: brierScore(scores.model, labels),
      outOfSample: scores.model.map((probability, index) => ({ probability, label: labels[index]! })),
    });
  }
  return evaluations;
}

// ---------------------------------------------------------------------------
// Calibration (Platt scaling on out-of-sample probabilities)
// ---------------------------------------------------------------------------

/**
 * p′ = σ(a · logit(p) + b). Fitted on probabilities the model gave to years it was not trained on, so it corrects
 * the overconfidence of the logistic model on clipped, nearly separable signals. Monotone: rankings do not change.
 * Source: Platt (1999), "Probabilistic outputs for support vector machines", with his smoothed targets
 * (N₊ + 1)/(N₊ + 2) and 1/(N₋ + 2), which keep a small sample from fitting 0 and 1 exactly.
 */
export interface PlattScaling {
  a: number;
  b: number;
}

const EPS = 1e-6;
const logit = (p: number) => {
  const q = Math.min(1 - EPS, Math.max(EPS, p));
  return Math.log(q / (1 - q));
};

/** Newton's method on the two Platt parameters; identity (a = 1, b = 0) without both classes. */
export function fitPlatt(samples: Array<{ probability: number; label: 0 | 1 }>, iterations = 100): PlattScaling {
  const positives = samples.filter((sample) => sample.label === 1).length;
  const negatives = samples.length - positives;
  if (positives === 0 || negatives === 0) return { a: 1, b: 0 };
  const hi = (positives + 1) / (positives + 2);
  const lo = 1 / (negatives + 2);
  const x = samples.map((sample) => logit(sample.probability));
  const t = samples.map((sample) => (sample.label === 1 ? hi : lo));
  // Cross-entropy against the smoothed targets; the Newton step is halved until it lowers it (Lin, Lin & Weng 2007).
  const loss = (pa: number, pb: number) =>
    x.reduce((sum, xi, i) => {
      const z = pa * xi + pb;
      // log(1 + e^z) − t·z, written to stay finite for large |z|.
      return sum + (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z))) - t[i]! * z;
    }, 0);
  let a = 1;
  let b = 0;
  let current = loss(a, b);
  for (let iteration = 0; iteration < iterations; iteration++) {
    let ga = 0, gb = 0, haa = 1e-9, hab = 0, hbb = 1e-9;
    for (let i = 0; i < x.length; i++) {
      const p = sigmoid(a * x[i]! + b);
      const d = p - t[i]!;
      const w = p * (1 - p);
      ga += d * x[i]!;
      gb += d;
      haa += w * x[i]! * x[i]!;
      hab += w * x[i]!;
      hbb += w;
    }
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    let step = 1;
    while (step > 1e-6 && !(loss(a - step * da, b - step * db) <= current)) step /= 2;
    if (step <= 1e-6) break;
    a -= step * da;
    b -= step * db;
    current = loss(a, b);
    if (Math.abs(step * da) < 1e-9 && Math.abs(step * db) < 1e-9) break;
  }
  return Number.isFinite(a) && Number.isFinite(b) ? { a, b } : { a: 1, b: 0 };
}

export function applyPlatt(scaling: PlattScaling, probability: number): number {
  return sigmoid(scaling.a * logit(probability) + scaling.b);
}

/** Default reliability bins: probability ranges whose predicted mean is compared with the observed rate. */
export const RELIABILITY_EDGES = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1] as const;

export interface ReliabilityBin {
  from: number;
  to: number;
  count: number;
  meanPredicted: number | null;
  observedRate: number | null;
}

/** Samples grouped by predicted probability; the last bin includes 1. */
export function reliabilityBins(samples: Array<{ probability: number; label: 0 | 1 }>, edges: readonly number[] = RELIABILITY_EDGES): ReliabilityBin[] {
  return edges.slice(0, -1).map((from, index) => {
    const to = edges[index + 1]!;
    const last = index === edges.length - 2;
    const inBin = samples.filter((sample) => sample.probability >= from && (last ? sample.probability <= to : sample.probability < to));
    return {
      from,
      to,
      count: inBin.length,
      meanPredicted: inBin.length ? inBin.reduce((sum, sample) => sum + sample.probability, 0) / inBin.length : null,
      observedRate: inBin.length ? inBin.filter((sample) => sample.label === 1).length / inBin.length : null,
    };
  });
}

/** Expected calibration error: |mean predicted − observed rate| per bin, weighted by the bin's share of samples. */
export function expectedCalibrationError(samples: Array<{ probability: number; label: 0 | 1 }>, edges: readonly number[] = RELIABILITY_EDGES): number | null {
  if (samples.length === 0) return null;
  return reliabilityBins(samples, edges).reduce((sum, bin) => (bin.count ? sum + (bin.count / samples.length) * Math.abs(bin.meanPredicted! - bin.observedRate!) : sum), 0);
}

/**
 * Isotonic calibration: the non-decreasing step function of p closest to the labels (pool-adjacent-violators,
 * Zadrozny & Elkan 2002). Unlike Platt's single slope it can follow a curve that is under-confident in the middle and
 * levels off at the top. Each block is stored as (mean probability, observed rate); applying it interpolates linearly
 * between block points and holds the end values outside them.
 */
export interface IsotonicCalibration {
  x: number[];
  y: number[];
}

/** Default smallest block of the isotonic fit: a step built on fewer forecasts is noise (project convention). */
export const ISOTONIC_MIN_BLOCK = 20;

export interface IsotonicOptions {
  /** Blocks smaller than this are merged into a neighbour. Default ISOTONIC_MIN_BLOCK. */
  minBlock?: number;
  /** Rate of a block as (k + 1)/(n + 2) instead of k/n, so no step is exactly 0 or 1. Default true. */
  smooth?: boolean;
}

type IsoBlock = { sumX: number; sumY: number; n: number };

const mergeBlocks = (a: IsoBlock, b: IsoBlock): IsoBlock => ({ sumX: a.sumX + b.sumX, sumY: a.sumY + b.sumY, n: a.n + b.n });

/** Pool adjacent violators over blocks already ordered by x: merge while a block's rate is not below the next one's. */
function pool(blocks: IsoBlock[], rate: (block: IsoBlock) => number): IsoBlock[] {
  const stack: IsoBlock[] = [];
  for (const block of blocks) {
    stack.push(block);
    while (stack.length > 1 && rate(stack[stack.length - 2]!) >= rate(stack[stack.length - 1]!)) {
      const last = stack.pop()!;
      stack.push(mergeBlocks(stack.pop()!, last));
    }
  }
  return stack;
}

export function fitIsotonic(samples: Array<{ probability: number; label: 0 | 1 }>, options: IsotonicOptions = {}): IsotonicCalibration {
  const minBlock = options.minBlock ?? ISOTONIC_MIN_BLOCK;
  const rate = options.smooth === false ? (block: IsoBlock) => block.sumY / block.n : (block: IsoBlock) => (block.sumY + 1) / (block.n + 2);
  // Equal probabilities start as one block: a step function has one value per x (clipped signals tie often).
  // Compared with the previous sample's probability, not sumX / n, which drifts by rounding (0.95 · 3 / 3 ≠ 0.95).
  const initial: IsoBlock[] = [];
  let previous: number | null = null;
  for (const sample of [...samples].sort((a, b) => a.probability - b.probability)) {
    const last = initial[initial.length - 1];
    const tie = last !== undefined && sample.probability === previous;
    previous = sample.probability;
    if (tie) {
      last.sumX += sample.probability;
      last.sumY += sample.label;
      last.n += 1;
    } else initial.push({ sumX: sample.probability, sumY: sample.label, n: 1 });
  }
  let blocks = pool(initial, rate);
  // Merge every block under minBlock into the neighbour with the closer rate, then restore monotonicity.
  for (;;) {
    const index = blocks.findIndex((block) => block.n < minBlock);
    if (index === -1 || blocks.length < 2) break;
    const left = index > 0 ? blocks[index - 1]! : null;
    const right = index < blocks.length - 1 ? blocks[index + 1]! : null;
    const target = !left ? index + 1 : !right ? index - 1 : Math.abs(rate(left) - rate(blocks[index]!)) <= Math.abs(rate(right) - rate(blocks[index]!)) ? index - 1 : index + 1;
    const [from, to] = target < index ? [target, index] : [index, target];
    blocks = pool([...blocks.slice(0, from), mergeBlocks(blocks[from]!, blocks[to]!), ...blocks.slice(to + 1)], rate);
  }
  return { x: blocks.map((block) => block.sumX / block.n), y: blocks.map(rate) };
}

export function applyIsotonic(calibration: IsotonicCalibration, probability: number): number {
  const { x, y } = calibration;
  if (x.length === 0) return probability;
  if (probability <= x[0]!) return y[0]!;
  if (probability >= x[x.length - 1]!) return y[y.length - 1]!;
  let index = 1;
  while (x[index]! < probability) index++;
  const span = x[index]! - x[index - 1]!;
  return span > 0 ? y[index - 1]! + ((probability - x[index - 1]!) / span) * (y[index]! - y[index - 1]!) : y[index]!;
}

export type CalibrationMethod = "platt" | "isotonic";

/** A fitted calibration as a function of the raw probability. */
export function fitCalibrator(method: CalibrationMethod, samples: Array<{ probability: number; label: 0 | 1 }>): (probability: number) => number {
  if (method === "isotonic") {
    const iso = fitIsotonic(samples);
    return (probability) => applyIsotonic(iso, probability);
  }
  const platt = fitPlatt(samples);
  return (probability) => applyPlatt(platt, probability);
}

export interface CalibrationEvaluation {
  /** Years whose probabilities were calibrated with a calibration fitted on earlier years only. */
  years: number[];
  raw: Array<{ probability: number; label: 0 | 1 }>;
  calibrated: Array<{ probability: number; label: 0 | 1 }>;
}

/**
 * Honest test of the calibration: year Y is calibrated with a scaling fitted on the out-of-sample probabilities of
 * the earlier evaluated years whose labels were known by mid-Y (Y′ + horizon ≤ Y − 1), and only when there are at
 * least `minYears` of them.
 */
export function evaluateCalibration(
  evaluations: YearEvaluation[],
  options: { horizon: number; minYears?: number; method?: CalibrationMethod; window?: number },
): CalibrationEvaluation {
  const minYears = options.minYears ?? 2;
  const method = options.method ?? "platt";
  const sorted = [...evaluations].sort((a, b) => a.year - b.year);
  const result: CalibrationEvaluation = { years: [], raw: [], calibrated: [] };
  for (const evaluation of sorted) {
    const known = sorted.filter((other) => other.year + options.horizon <= evaluation.year - 1);
    // Optionally only the most recent known years: the model's accuracy drifts, so old years overstate it.
    const earlier = options.window ? known.slice(-options.window) : known;
    if (earlier.length < minYears) continue;
    const calibrate = fitCalibrator(method, earlier.flatMap((other) => other.outOfSample));
    result.years.push(evaluation.year);
    result.raw.push(...evaluation.outOfSample);
    result.calibrated.push(...evaluation.outOfSample.map((sample) => ({ probability: calibrate(sample.probability), label: sample.label })));
  }
  return result;
}
