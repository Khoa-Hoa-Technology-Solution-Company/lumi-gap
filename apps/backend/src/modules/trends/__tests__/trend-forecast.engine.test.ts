import { describe, expect, it } from "vitest";
import { applyIsotonic, applyPlatt, type ForecastPanel } from "../trend.forecast.js";
import {
  FORECAST_CALIBRATION_WINDOW,
  FORECAST_FIRST_YEAR,
  FORECAST_MIN_PAPERS,
  FORECAST_TOP_K,
  applyStoredCalibration,
  forecastDecisionYear,
  resolveEngineOptions,
  runForecastEngine,
} from "../trend-forecast.engine.js";

describe("forecastDecisionYear", () => {
  it("uses the previous year until July is over", () => {
    expect(forecastDecisionYear(new Date(Date.UTC(2026, 6, 31)))).toBe(2025);
    expect(forecastDecisionYear(new Date(Date.UTC(2026, 0, 1)))).toBe(2025);
  });
  it("moves to the current year in August", () => {
    expect(forecastDecisionYear(new Date(Date.UTC(2026, 7, 1)))).toBe(2026);
    expect(forecastDecisionYear(new Date(Date.UTC(2026, 11, 7)))).toBe(2026);
  });
});

describe("resolveEngineOptions", () => {
  it("fills the production defaults", () => {
    expect(resolveEngineOptions()).toMatchObject({
      firstYear: FORECAST_FIRST_YEAR,
      horizon: 1,
      k: FORECAST_TOP_K,
      minPapers: FORECAST_MIN_PAPERS,
      attention: true,
      raw: false,
      calibration: "isotonic",
      calibrationWindow: FORECAST_CALIBRATION_WINDOW,
    });
  });
  it("keeps explicit values", () => {
    expect(resolveEngineOptions({ k: 5, raw: true, calibration: "platt" })).toMatchObject({ k: 5, raw: true, calibration: "platt" });
  });
});

describe("applyStoredCalibration", () => {
  it("is the identity for none", () => {
    expect(applyStoredCalibration({ method: "none", fittedOn: [] }, 0.37)).toBe(0.37);
  });
  it("applies platt scaling", () => {
    const params = { a: 1.5, b: -0.4 };
    expect(applyStoredCalibration({ method: "platt", params, fittedOn: [2020] }, 0.3)).toBeCloseTo(applyPlatt(params, 0.3), 12);
  });
  it("interpolates isotonic steps", () => {
    const params = { x: [0.2, 0.6], y: [0.1, 0.5] };
    const cal = { method: "isotonic" as const, params, fittedOn: [2020] };
    expect(applyStoredCalibration(cal, 0.4)).toBeCloseTo(0.3, 10);
    expect(applyStoredCalibration(cal, 0.4)).toBeCloseTo(applyIsotonic(params, 0.4), 12);
    expect(applyStoredCalibration(cal, 0.0)).toBe(0.1);
    expect(applyStoredCalibration(cal, 0.9)).toBe(0.5);
  });
});

const years = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** 40 topics over 2008-2025; every fourth topic grows steadily, the rest are flat with small deterministic wiggle. */
function syntheticPanel(): ForecastPanel {
  const all = years(2008, 2025);
  const topics = Array.from({ length: 40 }, (_, i) => ({ id: `T${i + 1}`, name: `Topic ${i + 1}`, subfieldId: `S${i % 4}` }));
  const yearCounts = topics.map((_, i) => new Map(all.map((y) => [y, i % 4 === 0 ? Math.round(100 * 1.18 ** (y - 2008)) : 200 + ((i * 7 + y * 3) % 11)])));
  const scopeYear = new Map(all.map((y) => [y, yearCounts.reduce((sum, m) => sum + m.get(y)!, 0)]));
  const h1Counts = new Map(all.map((y) => [y, new Map(topics.map((t, i) => [t.id, Math.round(yearCounts[i]!.get(y)! * 0.45)]))]));
  const h1Scope = new Map(all.map((y) => [y, [...h1Counts.get(y)!.values()].reduce((a, b) => a + b, 0)]));
  return { topics, yearCounts, scopeYear, h1Counts, h1Scope };
}

describe("runForecastEngine", () => {
  const options = { firstYear: 2012, minPapers: 20, k: 5 };

  it("ranks by raw probability with valid probabilities and a track record", () => {
    const result = runForecastEngine(syntheticPanel(), 2025, 2024, options);
    expect(result.ranked.length).toBeGreaterThan(0);
    for (let i = 1; i < result.ranked.length; i++) expect(result.ranked[i - 1]!.rawProbability).toBeGreaterThanOrEqual(result.ranked[i]!.rawProbability);
    for (const item of result.ranked) {
      expect(item.rawProbability).toBeGreaterThanOrEqual(0);
      expect(item.rawProbability).toBeLessThanOrEqual(1);
      expect(item.probability).toBeGreaterThanOrEqual(0);
      expect(item.probability).toBeLessThanOrEqual(1);
    }
    expect(result.trackRecord).not.toBeNull();
    expect(result.trackRecord!.k).toBe(5);
    expect(result.trackRecord!.years).toBeGreaterThan(0);
    expect(result.decisionYear).toBe(2025);
  });

  it("throws when firstYear is after the last backtest year", () => {
    expect(() => runForecastEngine(syntheticPanel(), 2025, 2024, { ...options, firstYear: 2024 })).toThrow(/firstYear/);
  });
});
