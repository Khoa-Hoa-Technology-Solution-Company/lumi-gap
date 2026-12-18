import { describe, expect, it } from "vitest";
import {
  FORECAST_FEATURES,
  FORECAST_METHODS,
  LEVEL_SHIFT_MIN_JUMP,
  LEVEL_SHIFT_Z,
  LOG_GROWTH_CLIP,
  RELIABILITY_EDGES,
  aucScore,
  brierScore,
  buildForecastRows,
  applyIsotonic,
  applyPlatt,
  fitCalibrator,
  fitIsotonic,
  detectLevelShift,
  evaluateCalibration,
  expectedCalibrationError,
  fitLogistic,
  fitPlatt,
  historicalGrowths,
  labelTopFraction,
  longTrend,
  precisionAtK,
  predictLogistic,
  reliabilityBins,
  shareLogRatio,
  walkForward,
  type ForecastPanel,
  type ForecastRow,
  type YearEvaluation,
} from "../trend.forecast.js";

const toMap = (entries: Record<number, number>) => new Map<number, number>(Object.entries(entries).map(([year, count]) => [Number(year), count]));

describe("shareLogRatio", () => {
  it("is about 0 when the share is unchanged", () => {
    expect(shareLogRatio(2000, 20000, 1000, 10000)).toBeCloseTo(0, 3);
  });

  it("returns null when a total is 0", () => {
    expect(shareLogRatio(5, 0, 5, 100)).toBeNull();
    expect(shareLogRatio(5, 100, 5, 0)).toBeNull();
  });

  it("is positive when the share rises even though the scope also grows", () => {
    // count doubles+, scope doubles: share 10% -> 15%
    expect(shareLogRatio(3000, 20000, 1000, 10000)).toBeGreaterThan(0);
    expect(shareLogRatio(3000, 20000, 1000, 10000)).toBeCloseTo(Math.log(1.5), 2);
  });

  it("is finite with 0 papers in one period (smoothing)", () => {
    expect(Number.isFinite(shareLogRatio(0, 1000, 0, 1000)!)).toBe(true);
    expect(shareLogRatio(0, 1000, 0, 1000)).toBeCloseTo(0, 10);
  });
});

describe("longTrend", () => {
  const scope = toMap({ 2015: 10000, 2016: 10000, 2017: 10000, 2018: 10000, 2019: 10000 });

  it("is positive for a steadily rising share", () => {
    const counts = toMap({ 2015: 100, 2016: 120, 2017: 140, 2018: 160, 2019: 180 });
    expect(longTrend(counts, scope, 2020)).toBeGreaterThan(0);
  });

  it("is 0 for a constant share", () => {
    const counts = toMap({ 2015: 100, 2016: 100, 2017: 100, 2018: 100, 2019: 100 });
    expect(longTrend(counts, scope, 2020)).toBe(0);
  });

  it("is 0 when scope totals are missing", () => {
    const counts = toMap({ 2015: 100, 2016: 120, 2017: 140, 2018: 160, 2019: 180 });
    expect(longTrend(counts, new Map(), 2020)).toBe(0);
    expect(longTrend(counts, toMap({ 2019: 10000 }), 2020)).toBe(0);
  });
});

describe("labelTopFraction", () => {
  it("marks the top 10% of 20 values (2)", () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);
    const labels = labelTopFraction(values, 0.1);
    expect(labels.reduce<number>((sum, l) => sum + l, 0)).toBe(2);
    expect(labels[19]).toBe(1);
    expect(labels[18]).toBe(1);
    expect(labels[17]).toBe(0);
  });

  it("never labels zero or negative values", () => {
    const labels = labelTopFraction([5, 0, -1, -2, 0, 3], 0.9);
    expect(labels).toEqual([1, 0, 0, 0, 0, 1]);
  });

  it("gives at least one 1 when any value is positive", () => {
    const labels = labelTopFraction([-1, -2, 0.1, -3], 0.01);
    expect(labels).toEqual([0, 0, 1, 0]);
  });

  it("gives all 0 when every value is negative", () => {
    expect(labelTopFraction([-1, -2, -3], 0.5)).toEqual([0, 0, 0]);
  });
});

describe("buildForecastRows", () => {
  const years = [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022];
  const scopeYear = new Map(years.map((y) => [y, 10000]));
  const topics = [
    { id: "T1", name: "A", subfieldId: "S1" },
    { id: "T2", name: "B", subfieldId: "S1" },
    { id: "T3", name: "C", subfieldId: "S2" },
    { id: "T4", name: "D", subfieldId: "S1" }, // too small
    { id: "T5", name: "E", subfieldId: "S1" },
  ];
  const yearCounts = [
    toMap({ 2015: 100, 2016: 110, 2017: 120, 2018: 130, 2019: 140, 2020: 200, 2021: 300, 2022: 400 }),
    toMap({ 2015: 200, 2016: 190, 2017: 180, 2018: 170, 2019: 160, 2020: 150, 2021: 140, 2022: 130 }),
    toMap({ 2015: 50, 2016: 55, 2017: 60, 2018: 65, 2019: 70, 2020: 100, 2021: 110, 2022: 120 }),
    toMap({ 2015: 1, 2016: 1, 2017: 1, 2018: 1, 2019: 1, 2020: 5, 2021: 5, 2022: 5 }),
    toMap({ 2015: 60, 2016: 60, 2017: 60, 2018: 60, 2019: 60, 2020: 80, 2021: 80, 2022: 90 }),
  ];
  const h = (entries: Record<string, number>) => new Map(Object.entries(entries));
  const h1Counts = new Map([
    [2019, h({ T1: 60, T2: 90, T3: 30, T4: 2, T5: 30 })],
    [2020, h({ T1: 100, T2: 70, T3: 50, T4: 2, T5: 40 })],
    [2021, h({ T1: 150, T2: 65, T3: 55, T4: 3, T5: 40 })],
  ]);
  const h1Scope = toMap({ 2019: 5000, 2020: 5000, 2021: 5000 });
  const h1Secondary = new Map([
    [2020, h({ T1: 10, T2: 20, T3: 5 })],
    [2021, h({ T1: 40, T2: 20, T3: 5 })],
  ]);
  const panel: ForecastPanel = { topics, yearCounts, scopeYear, h1Counts, h1Scope, h1Secondary };
  const options = { horizon: 1, minPapers: 30, labelTop: 0.5, lastCompleteYear: 2022 };

  it("excludes topics below minPapers", () => {
    const rows = buildForecastRows(panel, 2021, options);
    expect(rows.map((r) => r.topicId)).toEqual(["T1", "T2", "T3", "T5"]);
  });

  it("computes h1Growth, prevYearGrowth and acceleration", () => {
    const rows = buildForecastRows(panel, 2021, options);
    const a = rows.find((r) => r.topicId === "T1")!;
    expect(a.volume).toBe(200);
    expect(a.features.h1Growth).toBeCloseTo(shareLogRatio(150, 5000, 100, 5000)!, 10);
    expect(a.features.prevYearGrowth).toBeCloseTo(shareLogRatio(200, 10000, 140, 10000)!, 10);
    expect(a.features.acceleration).toBeCloseTo(a.features.h1Growth - a.features.prevYearGrowth, 10);
    expect(a.features.size).toBeCloseTo(Math.log1p(200), 10);
    expect(a.features.h1Growth).toBeGreaterThan(0);
    expect(rows.find((r) => r.topicId === "T2")!.features.h1Growth).toBeLessThan(0);
  });

  it("computes neighborGrowth as the volume-weighted h1Growth of the other topics in the subfield", () => {
    const rows = buildForecastRows(panel, 2021, options);
    const byId = new Map(rows.map((r) => [r.topicId, r]));
    const b = byId.get("T2")!;
    const e = byId.get("T5")!;
    const a = byId.get("T1")!;
    const expected = (b.features.h1Growth * b.volume + e.features.h1Growth * e.volume) / (b.volume + e.volume);
    expect(a.features.neighborGrowth).toBeCloseTo(expected, 10);
    // the small topic T4 (ineligible) takes no part
    expect(b.features.neighborGrowth).toBeCloseTo((a.features.h1Growth * a.volume + e.features.h1Growth * e.volume) / (a.volume + e.volume), 10);
  });

  it("gives 0 neighborGrowth to a topic alone in its subfield", () => {
    const rows = buildForecastRows(panel, 2021, options);
    expect(rows.find((r) => r.topicId === "T3")!.features.neighborGrowth).toBe(0);
  });

  it("computes attentionGrowth from secondary counts, 0 when absent", () => {
    const rows = buildForecastRows(panel, 2021, options);
    expect(rows.find((r) => r.topicId === "T1")!.features.attentionGrowth).toBeCloseTo(shareLogRatio(40, 5000, 10, 5000)!, 10);
    const without = buildForecastRows({ ...panel, h1Secondary: undefined }, 2021, options);
    expect(without.every((r) => r.features.attentionGrowth === 0)).toBe(true);
    // 2019 secondary missing -> attention 0 for decision year 2020
    const rows2020 = buildForecastRows(panel, 2020, options);
    expect(rows2020.every((r) => r.features.attentionGrowth === 0)).toBe(true);
  });

  it("assigns outcome and labels when the outcome year is complete", () => {
    const rows = buildForecastRows(panel, 2021, options);
    const a = rows.find((r) => r.topicId === "T1")!;
    expect(a.outcome).toBeCloseTo(shareLogRatio(400, 10000, 200, 10000)!, 10);
    expect(rows.every((r) => r.label === 0 || r.label === 1)).toBe(true);
    expect(a.label).toBe(1);
    expect(rows.find((r) => r.topicId === "T2")!.label).toBe(0);
    expect(rows.filter((r) => r.label === 1).length).toBe(2);
  });

  it("leaves outcome and label null when year + horizon > lastCompleteYear", () => {
    const rows = buildForecastRows(panel, 2021, { ...options, lastCompleteYear: 2021 });
    expect(rows.length).toBe(4);
    expect(rows.every((r) => r.outcome === null && r.label === null)).toBe(true);
  });

  it("returns no rows when the half-year data of a year is missing", () => {
    expect(buildForecastRows(panel, 2017, options)).toEqual([]);
  });
});

function makeRow(overrides: Partial<ForecastRow["features"]>, label: 0 | 1 | null, year = 2020, id = "T"): ForecastRow {
  const features = Object.fromEntries(FORECAST_FEATURES.map((f) => [f, 0])) as ForecastRow["features"];
  const merged = { ...features, ...overrides };
  return {
    topicId: id,
    topicName: id,
    year,
    features: merged,
    raw: { h1Growth: merged.h1Growth, prevYearGrowth: merged.prevYearGrowth },
    levelShift: { suspected: false, z: null },
    outcomeShift: false,
    volume: 100,
    outcome: label === null ? null : label,
    label,
  };
}

describe("detectLevelShift", () => {
  const flatHistory = [0.02, -0.03, 0.01, 0.0, -0.01];

  it("flags a several-fold jump after a flat history", () => {
    const result = detectLevelShift([Math.log(13), Math.log(1.8)], flatHistory);
    expect(result.suspected).toBe(true);
    expect(result.z).toBeGreaterThan(LEVEL_SHIFT_Z);
  });

  it("does not flag steady growth that continues at a similar pace", () => {
    // ~40% a year for years, then +85%: a real trend, not a step.
    const history = [0.3, 0.45, 0.25, 0.4, 0.35];
    expect(detectLevelShift([Math.log(1.85), Math.log(1.5)], history).suspected).toBe(false);
  });

  it("does not flag a jump below LEVEL_SHIFT_MIN_JUMP, however unusual", () => {
    const zeros = [0, 0, 0, 0, 0];
    expect(Math.log(2)).toBeLessThan(LEVEL_SHIFT_MIN_JUMP);
    expect(detectLevelShift([Math.log(2)], zeros).suspected).toBe(false);
  });

  it("does not test with fewer than 3 history values", () => {
    expect(detectLevelShift([Math.log(20)], [0, 0])).toEqual({ suspected: false, z: null });
  });
});

describe("historicalGrowths", () => {
  it("returns the yearly share growths of Y − 6..Y − 2", () => {
    const scope = new Map([2014, 2015, 2016, 2017, 2018, 2019, 2020].map((y) => [y, 1000]));
    const counts = toMap({ 2014: 10, 2015: 20, 2016: 20, 2017: 20, 2018: 20, 2019: 20, 2020: 999 });
    const growths = historicalGrowths(counts, scope, 2021);
    expect(growths).toHaveLength(5);
    expect(growths[0]).toBeCloseTo(shareLogRatio(20, 1000, 10, 1000)!, 10);
    // 2020 (Y − 1) is not part of the history.
    expect(growths.every((g) => g < 1)).toBe(true);
  });
});

describe("buildForecastRows noise filters", () => {
  const years = [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021];
  const scopeYear = new Map(years.map((y) => [y, 100000]));
  const h = (entries: Record<string, number>) => new Map(Object.entries(entries));
  // T9 is flat at ~200 a year, then its first half jumps twentyfold: a re-classification, not a trend.
  const topics = [
    { id: "T8", name: "steady", subfieldId: "S" },
    { id: "T9", name: "jump", subfieldId: "S" },
  ];
  const yearCounts = [
    toMap({ 2013: 100, 2014: 130, 2015: 170, 2016: 220, 2017: 290, 2018: 380, 2019: 490, 2020: 640, 2021: 830 }),
    toMap({ 2013: 200, 2014: 205, 2015: 198, 2016: 202, 2017: 199, 2018: 201, 2019: 200, 2020: 2000, 2021: 2100 }),
  ];
  const panel: ForecastPanel = {
    topics,
    yearCounts,
    scopeYear,
    h1Counts: new Map([
      [2018, h({ T8: 180, T9: 100 })],
      [2019, h({ T8: 240, T9: 2000 })],
    ]),
    h1Scope: toMap({ 2018: 50000, 2019: 50000 }),
  };
  const options = { horizon: 1, minPapers: 30, labelTop: 0.5, lastCompleteYear: 2021 };

  it("flags the jump, gives it no label and keeps it out of the neighbours", () => {
    const rows = buildForecastRows(panel, 2019, options);
    const steady = rows.find((r) => r.topicId === "T8")!;
    const jump = rows.find((r) => r.topicId === "T9")!;
    expect(jump.levelShift.suspected).toBe(true);
    expect(jump.label).toBeNull();
    expect(steady.levelShift.suspected).toBe(false);
    expect(steady.label).not.toBeNull();
    expect(steady.features.neighborGrowth).toBe(0);
  });

  it("clips growth signals to ±LOG_GROWTH_CLIP but keeps the raw value", () => {
    const jump = buildForecastRows(panel, 2019, options).find((r) => r.topicId === "T9")!;
    expect(jump.raw.h1Growth).toBeGreaterThan(LOG_GROWTH_CLIP);
    expect(jump.features.h1Growth).toBeCloseTo(LOG_GROWTH_CLIP, 10);
  });

  it("turns both filters off with clip Infinity and detectLevelShifts false", () => {
    const jump = buildForecastRows(panel, 2019, { ...options, clip: Number.POSITIVE_INFINITY, detectLevelShifts: false }).find((r) => r.topicId === "T9")!;
    expect(jump.levelShift.suspected).toBe(false);
    expect(jump.features.h1Growth).toBe(jump.raw.h1Growth);
    expect(jump.label).not.toBeNull();
  });

  it("drops the label of a topic whose outcome is itself a level shift", () => {
    // First halves stay flat, so nothing is visible by mid-2019; the jump lands in 2020, inside the outcome 2018 → 2020.
    const flatHalves = { ...panel, h1Counts: new Map([[2018, h({ T8: 180, T9: 100 })], [2019, h({ T8: 240, T9: 101 })]]) };
    const rows = buildForecastRows(flatHalves, 2019, options);
    const jump = rows.find((r) => r.topicId === "T9")!;
    expect(jump.levelShift.suspected).toBe(false);
    expect(jump.outcomeShift).toBe(true);
    expect(jump.label).toBeNull();
  });
});

describe("fitLogistic + predictLogistic", () => {
  it("ranks a high-h1Growth row above a low one with a positive h1Growth weight", () => {
    const rows: ForecastRow[] = [];
    for (let i = 0; i < 40; i++) {
      const h1Growth = (i - 20) / 20 + 0.5; // -0.5 .. 1.45
      rows.push(makeRow({ h1Growth, size: (i % 5) / 5 }, h1Growth > 0.5 ? 1 : 0, 2020, `T${i}`));
    }
    const model = fitLogistic(rows, ["h1Growth", "size"]);
    expect(model.features).toEqual(["h1Growth", "size"]);
    expect(model.weights[0]!).toBeGreaterThan(0);
    const high = predictLogistic(model, makeRow({ h1Growth: 1.4 }, null));
    const low = predictLogistic(model, makeRow({ h1Growth: -0.4 }, null));
    expect(high).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(0.5);
    expect(low).toBeLessThan(0.5);
  });

  it("ignores unlabelled rows", () => {
    const rows = [makeRow({ h1Growth: 1 }, 1), makeRow({ h1Growth: -1 }, 0), makeRow({ h1Growth: 100 }, null)];
    const model = fitLogistic(rows, ["h1Growth"]);
    expect(model.mean[0]).toBeCloseTo(0, 10);
  });
});

describe("aucScore", () => {
  it("is 1 for a perfect ranking", () => {
    expect(aucScore([0.1, 0.2, 0.8, 0.9], [0, 0, 1, 1])).toBe(1);
  });
  it("is 0 for a reversed ranking", () => {
    expect(aucScore([0.9, 0.8, 0.2, 0.1], [0, 0, 1, 1])).toBe(0);
  });
  it("is 0.5 when all scores tie", () => {
    expect(aucScore([1, 1, 1, 1], [0, 1, 0, 1])).toBe(0.5);
  });
  it("is null with a single class", () => {
    expect(aucScore([1, 2, 3], [1, 1, 1])).toBeNull();
    expect(aucScore([1, 2, 3], [0, 0, 0])).toBeNull();
  });
});

describe("precisionAtK", () => {
  it("returns the share of positives in the top k", () => {
    expect(precisionAtK([0.9, 0.8, 0.7, 0.1], [1, 0, 1, 0], 2)).toBe(0.5);
    expect(precisionAtK([0.9, 0.8, 0.7, 0.1], [1, 1, 0, 0], 2)).toBe(1);
  });
  it("uses all rows when k exceeds the length", () => {
    expect(precisionAtK([0.9, 0.8, 0.7, 0.1], [1, 0, 1, 0], 10)).toBe(0.5);
  });
  it("is null for empty input or non-positive k", () => {
    expect(precisionAtK([], [], 3)).toBeNull();
    expect(precisionAtK([1], [1], 0)).toBeNull();
  });
});

describe("brierScore", () => {
  it("is the mean squared error of the probabilities", () => {
    // (0.1^2 + 0.2^2 + 0.5^2) / 3 = 0.3 / 3
    expect(brierScore([0.9, 0.2, 0.5], [1, 0, 1])).toBeCloseTo(0.1, 10);
  });
  it("is null when empty", () => {
    expect(brierScore([], [])).toBeNull();
  });
});

describe("walkForward", () => {
  const rowsByYear = new Map<number, ForecastRow[]>();
  for (let year = 2016; year <= 2021; year++) {
    const rows: ForecastRow[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push(makeRow({ h1Growth: i / 10, prevYearGrowth: (i % 3) / 10, size: i / 5 }, i >= 7 ? 1 : 0, year, `T${year}-${i}`));
    }
    rowsByYear.set(year, rows);
  }
  const results = walkForward(rowsByYear, { horizon: 1, k: 3, features: ["h1Growth", "prevYearGrowth", "size"], minTrainYears: 3 });

  it("evaluates only years with enough training years", () => {
    // test year Y trains on y + 1 <= Y - 1; 2020 -> 2016..2018 (3 years), 2019 -> only 2 years
    expect(results.map((r) => r.year)).toEqual([2020, 2021]);
  });

  it("counts only training-year rows", () => {
    expect(results.map((r) => r.trainRows)).toEqual([30, 40]);
    for (const r of results) {
      expect(r.topics).toBe(10);
      expect(r.positives).toBe(3);
    }
  });

  it("reports metrics for every method", () => {
    for (const r of results) {
      for (const method of FORECAST_METHODS) {
        expect(r.auc).toHaveProperty(method);
        expect(r.precisionAtK).toHaveProperty(method);
      }
      expect(r.auc.momentum).toBe(1);
      expect(r.precisionAtK.momentum).toBe(1);
      expect(r.brier).not.toBeNull();
    }
  });
});

type Sample = { probability: number; label: 0 | 1 };

/** Deterministic samples: `n` copies of probability `p`, the first round(n * rate) of every 100 labelled 1 (rate in whole percent). */
function samplesAt(p: number, n: number, ratePct: number): Sample[] {
  return Array.from({ length: n }, (_, i) => ({ probability: p, label: (i % 100 < ratePct ? 1 : 0) as 0 | 1 }));
}

describe("fitPlatt + applyPlatt", () => {
  it("pulls overconfident probabilities towards the observed rates", () => {
    const samples = [...samplesAt(0.99, 200, 60), ...samplesAt(0.01, 200, 40)];
    const scaling = fitPlatt(samples);
    expect(scaling.a).toBeGreaterThan(0);
    expect(scaling.a).toBeLessThan(1);
    const high = applyPlatt(scaling, 0.99);
    const low = applyPlatt(scaling, 0.01);
    expect(high).toBeGreaterThan(0.5);
    expect(high).toBeLessThan(0.75);
    expect(low).toBeGreaterThan(0.25);
    expect(low).toBeLessThan(0.5);
  });

  it("leaves already calibrated probabilities almost unchanged", () => {
    const samples = [...samplesAt(0.2, 1000, 20), ...samplesAt(0.8, 1000, 80)];
    const scaling = fitPlatt(samples);
    expect(Math.abs(scaling.a - 1)).toBeLessThan(0.1);
    expect(Math.abs(scaling.b)).toBeLessThan(0.1);
    expect(Math.abs(applyPlatt(scaling, 0.2) - 0.2)).toBeLessThan(0.03);
    expect(Math.abs(applyPlatt(scaling, 0.8) - 0.8)).toBeLessThan(0.03);
  });

  it("returns the identity when only one class is present", () => {
    expect(fitPlatt(samplesAt(0.7, 20, 100))).toEqual({ a: 1, b: 0 });
    expect(fitPlatt(samplesAt(0.7, 20, 0))).toEqual({ a: 1, b: 0 });
    expect(fitPlatt([])).toEqual({ a: 1, b: 0 });
  });

  it("stays finite for probabilities of exactly 0 and 1", () => {
    const samples: Sample[] = [
      ...samplesAt(1, 50, 70),
      ...samplesAt(0, 50, 30),
    ];
    const scaling = fitPlatt(samples);
    expect(Number.isFinite(scaling.a)).toBe(true);
    expect(Number.isFinite(scaling.b)).toBe(true);
    for (const p of [0, 1, 0.5]) {
      const out = applyPlatt(scaling, p);
      expect(Number.isFinite(out)).toBe(true);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(out).toBeLessThanOrEqual(1);
    }
  });

  it("is monotone for a > 0", () => {
    for (const scaling of [{ a: 0.3, b: 0.2 }, { a: 1, b: 0 }, { a: 2.5, b: -1 }]) {
      const pairs: Array<[number, number]> = [[0.01, 0.02], [0.1, 0.3], [0.3, 0.5], [0.5, 0.51], [0.6, 0.99]];
      for (const [low, high] of pairs) expect(applyPlatt(scaling, high)).toBeGreaterThan(applyPlatt(scaling, low));
    }
  });

  it("preserves the ranking of a fitted scaling on the training samples", () => {
    const scaling = fitPlatt([...samplesAt(0.99, 200, 60), ...samplesAt(0.01, 200, 40)]);
    expect(scaling.a).toBeGreaterThan(0);
    expect(applyPlatt(scaling, 0.9)).toBeGreaterThan(applyPlatt(scaling, 0.1));
  });
});

describe("reliabilityBins", () => {
  const probabilities = [0, 0.05, 0.1, 0.29, 0.3, 0.5, 0.9, 1, 1];
  const samples: Sample[] = probabilities.map((probability, i) => ({ probability, label: (i % 2) as 0 | 1 }));
  const bins = reliabilityBins(samples);

  it("has one bin per pair of default edges", () => {
    expect(bins).toHaveLength(RELIABILITY_EDGES.length - 1);
    expect(bins.map((bin) => [bin.from, bin.to])).toEqual([[0, 0.1], [0.1, 0.3], [0.3, 0.5], [0.5, 0.7], [0.7, 0.9], [0.9, 1]]);
  });

  it("counts samples per bin, with an inner edge going to the upper bin and 1 in the last bin", () => {
    expect(bins.map((bin) => bin.count)).toEqual([2, 2, 1, 1, 0, 3]);
  });

  it("gives empty bins count 0 and null means", () => {
    expect(bins[4]).toMatchObject({ count: 0, meanPredicted: null, observedRate: null });
  });

  it("computes the mean prediction and observed rate of a bin", () => {
    // last bin: probabilities 0.9, 1, 1 with labels (index 6, 7, 8) 0, 1, 0
    expect(bins[5]!.meanPredicted).toBeCloseTo((0.9 + 1 + 1) / 3, 10);
    expect(bins[5]!.observedRate).toBeCloseTo(1 / 3, 10);
  });
});

describe("expectedCalibrationError", () => {
  it("is 0 for perfectly calibrated bins", () => {
    const samples = [...samplesAt(0.2, 100, 20), ...samplesAt(0.8, 100, 80)];
    expect(expectedCalibrationError(samples)).toBeCloseTo(0, 10);
  });

  it("matches a hand-computed case", () => {
    // bin [0.1, 0.3): mean 0.2, observed 0.5 -> 0.3, weight 2/4; bin [0.7, 0.9): mean 0.8, observed 1 -> 0.2, weight 2/4
    const samples: Sample[] = [
      { probability: 0.2, label: 1 },
      { probability: 0.2, label: 0 },
      { probability: 0.8, label: 1 },
      { probability: 0.8, label: 1 },
    ];
    expect(expectedCalibrationError(samples)).toBeCloseTo(0.5 * 0.3 + 0.5 * 0.2, 10);
  });

  it("is null for empty input", () => {
    expect(expectedCalibrationError([])).toBeNull();
  });
});

describe("evaluateCalibration", () => {
  const none = Object.fromEntries(FORECAST_METHODS.map((method) => [method, null])) as YearEvaluation["auc"];
  const evaluation = (year: number, outOfSample: Sample[]): YearEvaluation => ({
    year,
    topics: outOfSample.length,
    positives: outOfSample.filter((sample) => sample.label === 1).length,
    trainRows: 0,
    auc: { ...none },
    precisionAtK: { ...none },
    brier: null,
    outOfSample,
  });
  const yearSamples = (year: number): Sample[] => {
    const offset = (year % 3) / 100;
    return [
      { probability: 0.9 - offset, label: 1 },
      { probability: 0.8 - offset, label: 0 },
      { probability: 0.7 - offset, label: 1 },
      { probability: 0.2 + offset, label: 0 },
      { probability: 0.1 + offset, label: 1 },
      { probability: 0.05 + offset, label: 0 },
    ];
  };
  const evaluations = [2018, 2019, 2020, 2021, 2022].map((year) => evaluation(year, yearSamples(year)));

  it("calibrates only years with enough earlier years whose labels were known", () => {
    const result = evaluateCalibration(evaluations, { horizon: 1, minYears: 2 });
    expect(result.years).toEqual([2021, 2022]);
  });

  it("keeps the raw samples of exactly those years and the same labels in the calibrated ones", () => {
    const result = evaluateCalibration(evaluations, { horizon: 1, minYears: 2 });
    expect(result.raw).toEqual([...yearSamples(2021), ...yearSamples(2022)]);
    expect(result.calibrated).toHaveLength(result.raw.length);
    expect(result.calibrated.map((sample) => sample.label)).toEqual(result.raw.map((sample) => sample.label));
    for (const sample of result.calibrated) {
      expect(sample.probability).toBeGreaterThanOrEqual(0);
      expect(sample.probability).toBeLessThanOrEqual(1);
    }
  });

  it("is independent of the order of the evaluations", () => {
    const shuffled = [evaluations[3]!, evaluations[0]!, evaluations[4]!, evaluations[2]!, evaluations[1]!];
    expect(evaluateCalibration(shuffled, { horizon: 1, minYears: 2 })).toEqual(evaluateCalibration(evaluations, { horizon: 1, minYears: 2 }));
  });

  it("returns nothing when there are too few earlier years", () => {
    expect(evaluateCalibration(evaluations.slice(0, 2), { horizon: 1 })).toEqual({ years: [], raw: [], calibrated: [] });
  });
});

describe("walkForward outOfSample", () => {
  const rowsByYear = new Map<number, ForecastRow[]>();
  for (let year = 2016; year <= 2021; year++) {
    const rows: ForecastRow[] = [];
    for (let i = 0; i < 10; i++) {
      rows.push(makeRow({ h1Growth: i / 10, prevYearGrowth: (i % 3) / 10, size: i / 5 }, i >= 7 ? 1 : 0, year, `T${year}-${i}`));
    }
    rowsByYear.set(year, rows);
  }
  const results = walkForward(rowsByYear, { horizon: 1, k: 3, features: ["h1Growth", "prevYearGrowth", "size"], minTrainYears: 3 });

  it("has one entry per labelled test row, with probabilities in [0, 1] and the row labels", () => {
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.outOfSample).toHaveLength(r.topics);
      expect(r.outOfSample.map((sample) => sample.label)).toEqual(rowsByYear.get(r.year)!.map((row) => row.label));
      for (const sample of r.outOfSample) {
        expect(sample.probability).toBeGreaterThanOrEqual(0);
        expect(sample.probability).toBeLessThanOrEqual(1);
      }
    }
  });

  it("skips unlabelled rows", () => {
    const withUnlabelled = new Map(rowsByYear);
    withUnlabelled.set(2021, [...rowsByYear.get(2021)!, makeRow({ h1Growth: 5 }, null, 2021, "TX")]);
    const evaluated = walkForward(withUnlabelled, { horizon: 1, k: 3, features: ["h1Growth", "size"], minTrainYears: 3 });
    const last = evaluated.find((r) => r.year === 2021)!;
    expect(last.outOfSample).toHaveLength(10);
    expect(last.outOfSample).toHaveLength(last.topics);
  });
});

describe("fitIsotonic + applyIsotonic", () => {
  const sample = (probability: number, label: 0 | 1) => ({ probability, label });

  it("returns a non-decreasing step function that pools violators", () => {
    // Rates by probability: 0.1 → 1/2, 0.2 → 0/2 (violates), 0.9 → 2/2.
    const iso = fitIsotonic([sample(0.1, 1), sample(0.1, 0), sample(0.2, 0), sample(0.2, 0), sample(0.9, 1), sample(0.9, 1)], { minBlock: 1, smooth: false });
    expect(iso.y).toEqual([0.25, 1]);
    expect(iso.x[0]).toBeCloseTo(0.15, 10);
    for (let i = 1; i < iso.y.length; i++) expect(iso.y[i]!).toBeGreaterThanOrEqual(iso.y[i - 1]!);
  });

  const overconfident = [
    ...Array.from({ length: 100 }, (_, i) => sample(0.02, i < 3 ? 1 : 0)),
    ...Array.from({ length: 20 }, (_, i) => sample(0.3, i < 12 ? 1 : 0)),
    ...Array.from({ length: 20 }, (_, i) => sample(0.97, i < 16 ? 1 : 0)),
  ];

  it("levels off an overconfident top: stated 0.97 maps to the observed rate (unsmoothed)", () => {
    const iso = fitIsotonic(overconfident, { minBlock: 1, smooth: false });
    expect(applyIsotonic(iso, 0.97)).toBeCloseTo(0.8, 10);
    expect(applyIsotonic(iso, 0.999)).toBeCloseTo(0.8, 10);
    expect(applyIsotonic(iso, 0.3)).toBeCloseTo(0.6, 10);
    expect(applyIsotonic(iso, 0.001)).toBeCloseTo(0.03, 10);
  });

  it("smooths each block's rate to (k + 1)/(n + 2) by default", () => {
    const iso = fitIsotonic(overconfident);
    expect(applyIsotonic(iso, 0.97)).toBeCloseTo(17 / 22, 10);
    expect(applyIsotonic(iso, 0.3)).toBeCloseTo(13 / 22, 10);
    expect(applyIsotonic(iso, 0.001)).toBeCloseTo(4 / 102, 10);
  });

  it("merges a block smaller than minBlock into its neighbour, so a few hits cannot make a step of 1", () => {
    const samples = [...Array.from({ length: 50 }, (_, i) => sample(0.5, i < 25 ? 1 : 0)), ...Array.from({ length: 5 }, () => sample(0.99, 1))];
    const iso = fitIsotonic(samples);
    expect(iso.y).toHaveLength(1);
    expect(applyIsotonic(iso, 0.99)).toBeCloseTo(31 / 57, 10);
    expect(fitIsotonic(samples, { minBlock: 1, smooth: false }).y.at(-1)).toBe(1);
  });

  it("never returns exactly 0 or 1 with the defaults", () => {
    const allHits = Array.from({ length: 40 }, () => sample(0.9, 1));
    const allMisses = Array.from({ length: 40 }, () => sample(0.1, 0));
    const iso = fitIsotonic([...allMisses, ...allHits]);
    expect(Math.min(...iso.y)).toBeGreaterThan(0);
    expect(Math.max(...iso.y)).toBeLessThan(1);
  });

  it("interpolates linearly between block points", () => {
    const iso = { x: [0.2, 0.6], y: [0.1, 0.5] };
    expect(applyIsotonic(iso, 0.4)).toBeCloseTo(0.3, 10);
  });

  it("is the identity when fitted on nothing", () => {
    expect(applyIsotonic(fitIsotonic([]), 0.42)).toBe(0.42);
  });
});

describe("fitCalibrator", () => {
  it("dispatches to Platt or isotonic", () => {
    const samples = [
      ...Array.from({ length: 50 }, (_, i) => ({ probability: 0.1, label: (i < 5 ? 1 : 0) as 0 | 1 })),
      ...Array.from({ length: 50 }, (_, i) => ({ probability: 0.9, label: (i < 40 ? 1 : 0) as 0 | 1 })),
    ];
    expect(fitCalibrator("isotonic", samples)(0.9)).toBeCloseTo(41 / 52, 10);
    expect(fitCalibrator("platt", samples)(0.9)).toBeCloseTo(applyPlatt(fitPlatt(samples), 0.9), 10);
  });

  it("evaluateCalibration uses the requested method", () => {
    const outOfSample = Array.from({ length: 40 }, (_, i) => ({ probability: i < 20 ? 0.05 : 0.95, label: (i % 20 < (i < 20 ? 2 : 15) ? 1 : 0) as 0 | 1 }));
    const evaluation = (year: number) => ({
      year,
      topics: 40,
      positives: 17,
      trainRows: 0,
      auc: Object.fromEntries(FORECAST_METHODS.map((m) => [m, null])) as never,
      precisionAtK: Object.fromEntries(FORECAST_METHODS.map((m) => [m, null])) as never,
      brier: null,
      outOfSample,
    });
    const result = evaluateCalibration([2018, 2019, 2020, 2021].map(evaluation), { horizon: 1, method: "isotonic" });
    expect(result.years).toEqual([2021]);
    // Fitted on 2018 and 2019: 30 hits among 40 forecasts at 0.95, smoothed.
    expect(result.calibrated.find((s) => s.probability > 0.5)!.probability).toBeCloseTo(31 / 42, 10);
  });

  it("evaluateCalibration with a window fits only the most recent known years", () => {
    // Only 2020's top forecasts were right.
    const evaluation = (year: number) => ({
      year,
      topics: 40,
      positives: year === 2020 ? 20 : 0,
      trainRows: 0,
      auc: Object.fromEntries(FORECAST_METHODS.map((m) => [m, null])) as never,
      precisionAtK: Object.fromEntries(FORECAST_METHODS.map((m) => [m, null])) as never,
      brier: null,
      outOfSample: Array.from({ length: 40 }, (_, i) => ({ probability: i < 20 ? 0.05 : 0.95, label: (i >= 20 && year === 2020 ? 1 : 0) as 0 | 1 })),
    });
    const years = [2018, 2019, 2020, 2021, 2022].map(evaluation);
    const top = (result: ReturnType<typeof evaluateCalibration>) => result.calibrated.filter((s, i) => result.raw[i]!.probability > 0.5).at(-1)!.probability;
    // 2022 is calibrated on 2018–2020 (2021's outcome is not known by mid-2022).
    expect(top(evaluateCalibration(years, { horizon: 1, method: "isotonic", minYears: 1, window: 1 }))).toBeCloseTo(21 / 22, 10);
    expect(top(evaluateCalibration(years, { horizon: 1, method: "isotonic", minYears: 1 }))).toBeCloseTo(21 / 62, 10);
  });
});
