/**
 * One forecast run on an already loaded panel, no I/O: walk-forward backtest, probability calibration on the most
 * recent out-of-sample years, final model on every known year, and the ranked forecast of the decision year.
 * Shared by the trend-forecast worker (trend-forecast.service.ts) and the backtest script (eval:trends-forecast).
 */
import type { TrendForecastSignals } from "@trend/shared-types";
import type { ForecastTrackRecord } from "./trend-forecast.prompt.js";
import { FORECAST_SIGNAL_KEYS_BY_FEATURE } from "./trend-forecast.prompt.js";
import {
  DEFAULT_LABEL_TOP,
  FORECAST_FEATURES,
  applyIsotonic,
  applyPlatt,
  buildForecastRows,
  evaluateCalibration,
  expectedCalibrationError,
  fitIsotonic,
  fitLogistic,
  fitPlatt,
  predictLogistic,
  signalContributions,
  walkForward,
  type CalibrationMethod,
  type ForecastFeature,
  type ForecastPanel,
  type ForecastRow,
  type IsotonicCalibration,
  type LogisticModel,
  type PlattScaling,
  type YearEvaluation,
} from "./trend.forecast.js";
import { range } from "./trend.utils.js";

/** Production default: a share built on fewer papers is too noisy to forecast (the row builder's own default is lower). */
export const FORECAST_MIN_PAPERS = 100;
export const FORECAST_FIRST_YEAR = 2014;
export const FORECAST_TOP_K = 20;
export const FORECAST_CALIBRATION_WINDOW = 3;

export interface ForecastEngineOptions {
  firstYear?: number;
  horizon?: number;
  labelTop?: number;
  k?: number;
  minPapers?: number;
  /** Include the secondary-topic attention signal (needs `panel.h1Secondary`). */
  attention?: boolean;
  /** Turn the clipping and level-shift filters off (comparison only). */
  raw?: boolean;
  calibration?: CalibrationMethod;
  calibrationWindow?: number;
}

export type StoredCalibration = { method: "isotonic"; params: IsotonicCalibration; fittedOn: number[] } | { method: "platt"; params: PlattScaling; fittedOn: number[] } | { method: "none"; fittedOn: [] };

export interface ForecastRanked {
  row: ForecastRow;
  rawProbability: number;
  probability: number;
}

export interface ForecastEngineResult {
  options: Required<ForecastEngineOptions>;
  decisionYear: number;
  lastCompleteYear: number;
  features: ForecastFeature[];
  rowsByYear: Map<number, ForecastRow[]>;
  evaluations: YearEvaluation[];
  /** Null when no year had enough earlier years to train on. */
  trackRecord: (ForecastTrackRecord & { eceRaw: number | null; eceCalibrated: number | null; brier: number | null }) | null;
  calibration: StoredCalibration;
  calibrate: (probability: number) => number;
  model: LogisticModel;
  /** Eligible topics of the decision year, by raw probability (isotonic steps would tie whole groups). */
  ranked: ForecastRanked[];
  /** Topics with a suspected level shift this year: listed for a human check, not forecast. */
  flagged: ForecastRow[];
}

const mean = (values: Array<number | null>) => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};

/**
 * The current half counts only once it is over; July still lacks most of June's indexing, so the forecast moves to
 * the current year in August.
 */
export function forecastDecisionYear(now: Date): number {
  return now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

export function resolveEngineOptions(options: ForecastEngineOptions = {}): Required<ForecastEngineOptions> {
  return {
    firstYear: options.firstYear ?? FORECAST_FIRST_YEAR,
    horizon: options.horizon ?? 1,
    labelTop: options.labelTop ?? DEFAULT_LABEL_TOP,
    k: options.k ?? FORECAST_TOP_K,
    minPapers: options.minPapers ?? FORECAST_MIN_PAPERS,
    attention: options.attention ?? true,
    raw: options.raw ?? false,
    calibration: options.calibration ?? "isotonic",
    calibrationWindow: options.calibrationWindow ?? FORECAST_CALIBRATION_WINDOW,
  };
}

/** Half years the panel must cover: the year before the first decision year up to the decision year. */
export function forecastHalfYears(options: Required<ForecastEngineOptions>, decisionYear: number): number[] {
  return range(options.firstYear - 1, decisionYear);
}

function fitStoredCalibration(method: CalibrationMethod, recent: YearEvaluation[]): StoredCalibration {
  const samples = recent.flatMap((row) => row.outOfSample);
  const fittedOn = recent.map((row) => row.year);
  if (samples.length === 0) return { method: "none", fittedOn: [] };
  return method === "isotonic" ? { method, params: fitIsotonic(samples), fittedOn } : { method, params: fitPlatt(samples), fittedOn };
}

export function applyStoredCalibration(calibration: StoredCalibration, probability: number): number {
  if (calibration.method === "isotonic") return applyIsotonic(calibration.params, probability);
  if (calibration.method === "platt") return applyPlatt(calibration.params, probability);
  return probability;
}

export function runForecastEngine(panel: ForecastPanel, decisionYear: number, lastCompleteYear: number, engineOptions: ForecastEngineOptions = {}): ForecastEngineResult {
  const options = resolveEngineOptions(engineOptions);
  const { horizon, k, minPapers, labelTop } = options;
  const lastBacktestYear = lastCompleteYear - horizon;
  if (options.firstYear > lastBacktestYear) throw new Error(`firstYear must be at most ${lastBacktestYear} with horizon ${horizon}`);
  const features: ForecastFeature[] = FORECAST_FEATURES.filter((feature) => options.attention || feature !== "attentionGrowth");
  const filterOptions = options.raw ? { clip: Number.POSITIVE_INFINITY, detectLevelShifts: false } : {};

  const rowsByYear = new Map<number, ForecastRow[]>();
  for (const year of range(options.firstYear, lastBacktestYear)) rowsByYear.set(year, buildForecastRows(panel, year, { horizon, minPapers, labelTop, lastCompleteYear, ...filterOptions }));
  const evaluations = walkForward(rowsByYear, { horizon, k, features });

  // Calibration of the forecast: out-of-sample forecasts of the most recent backtest years (accuracy drifts down).
  const recent = [...evaluations].sort((a, b) => a.year - b.year).slice(-options.calibrationWindow);
  const calibration = fitStoredCalibration(options.calibration, recent);
  const calibrate = (probability: number) => applyStoredCalibration(calibration, probability);

  let trackRecord: ForecastEngineResult["trackRecord"] = null;
  if (evaluations.length > 0) {
    // ECE on years calibrated with earlier years only, so the figure is not fitted on itself.
    const tested = evaluateCalibration(evaluations, { horizon, method: options.calibration, window: options.calibrationWindow });
    trackRecord = {
      years: evaluations.length,
      k,
      precisionAtK: mean(evaluations.map((row) => row.precisionAtK.model)) ?? 0,
      baseRate: mean(evaluations.map((row) => row.positives / row.topics)) ?? 0,
      auc: mean(evaluations.map((row) => row.auc.model)) ?? 0,
      eceRaw: tested.raw.length ? expectedCalibrationError(tested.raw) : null,
      eceCalibrated: tested.calibrated.length ? expectedCalibrationError(tested.calibrated) : null,
      brier: mean(evaluations.map((row) => row.brier)),
    };
  }

  const model = fitLogistic([...rowsByYear.values()].flat(), features);
  const currentAll = buildForecastRows(panel, decisionYear, { horizon, minPapers, labelTop, lastCompleteYear, ...filterOptions });
  const ranked = currentAll
    .filter((row) => !row.levelShift.suspected)
    .map((row) => {
      const rawProbability = predictLogistic(model, row);
      return { row, rawProbability, probability: calibrate(rawProbability) };
    })
    .sort((a, b) => b.rawProbability - a.rawProbability);
  const flagged = currentAll.filter((row) => row.levelShift.suspected).sort((a, b) => (b.levelShift.z ?? 0) - (a.levelShift.z ?? 0));

  return { options, decisionYear, lastCompleteYear, features, rowsByYear, evaluations, trackRecord, calibration, calibrate, model, ranked, flagged };
}

const pctChange = (logRatio: number) => Math.round((Math.exp(logRatio) - 1) * 100);

/** Display values of a row's signals, as stored with the forecast and shown on the web page. */
export function forecastSignals(model: LogisticModel, row: ForecastRow): TrendForecastSignals {
  const f = row.features;
  return {
    firstHalfShareChangePct: pctChange(row.raw.h1Growth),
    lastYearShareChangePct: pctChange(row.raw.prevYearGrowth),
    longTrendPctPerYear: Math.round(f.longTrend * 100),
    neighborShareChangePct: pctChange(f.neighborGrowth),
    secondaryAttentionChangePct: pctChange(f.attentionGrowth),
    acceleration: f.acceleration > 0.05 ? "faster" : f.acceleration < -0.05 ? "slower" : "same",
    papersLastYear: row.volume,
    strongest: signalContributions(model, row)
      .slice(0, 3)
      .map((item) => ({ signal: FORECAST_SIGNAL_KEYS_BY_FEATURE[item.feature], pushes: item.contribution >= 0 ? "up" : "down" })),
  };
}
