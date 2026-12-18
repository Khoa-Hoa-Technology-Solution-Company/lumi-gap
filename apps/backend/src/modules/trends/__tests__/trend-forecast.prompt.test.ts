import { describe, expect, it } from "vitest";
import { LlmContentError } from "../../llm/gemini.client.js";
import {
  FORECAST_SIGNAL_KEYS,
  buildForecastMetrics,
  buildForecastPrompt,
  displayProbabilityPct,
  forecastOutlook,
  validateForecastExplanation,
  type ForecastExplainInput,
  type ForecastLanguage,
} from "../trend-forecast.prompt.js";
import { forecastSignals } from "../trend-forecast.engine.js";
import { FORECAST_FEATURES, type ForecastRow, type LogisticModel } from "../trend.forecast.js";

const makeRow = (overrides: Partial<ForecastRow> = {}): ForecastRow => ({
  topicId: "T10456",
  topicName: "Multi-Agent Systems and Negotiation",
  year: 2026,
  features: { h1Growth: 0.4, prevYearGrowth: 0.2, acceleration: 0.2, longTrend: 0.12, neighborGrowth: 0.1, attentionGrowth: 0.3, size: 7.27 },
  raw: { h1Growth: 0.5, prevYearGrowth: 0.2 },
  levelShift: { suspected: false, z: null },
  outcomeShift: false,
  volume: 1435,
  outcome: null,
  label: null,
  ...overrides,
});

// z = feature (mean 0, std 1), so contribution = feature * weight:
// size -0.727, h1Growth 0.6, attentionGrowth 0.24, acceleration -0.18, prevYearGrowth 0.06, neighborGrowth 0.05, longTrend 0.024
const model: LogisticModel = {
  features: [...FORECAST_FEATURES],
  mean: FORECAST_FEATURES.map(() => 0),
  std: FORECAST_FEATURES.map(() => 1),
  weights: [1.5, 0.3, -0.9, 0.2, 0.5, 0.8, -0.1],
  bias: 0,
};

const makeInput = (language: ForecastLanguage = "vi", overrides: Partial<ForecastExplainInput> = {}): ForecastExplainInput => ({
  topic: { topicId: "T10456", topicName: "Multi-Agent Systems and Negotiation", year: 2026, signals: forecastSignals(model, makeRow()) },
  probability: 0.734,
  horizon: 1,
  trackRecord: { years: 7, k: 20, precisionAtK: 0.814, baseRate: 0.1, auc: 0.945 },
  language,
  papers: [
    { id: "p1", title: "Negotiation among LLM agents", abstractText: "Agents negotiate.", publicationYear: 2025, citationCount: 40 },
    { id: "p2", title: "Multi-agent coordination at scale", abstractText: null, publicationYear: 2026, citationCount: 12 },
  ],
  ...overrides,
});

describe("forecastOutlook", () => {
  it("maps probability to the outlook thresholds", () => {
    expect(forecastOutlook(0.7)).toBe("likely");
    expect(forecastOutlook(0.69)).toBe("possible");
    expect(forecastOutlook(0.4)).toBe("possible");
    expect(forecastOutlook(0.39)).toBe("unlikely");
  });
});

describe("displayProbabilityPct", () => {
  it("caps to 1-99 and rounds", () => {
    expect(displayProbabilityPct(0.999)).toBe(99);
    expect(displayProbabilityPct(0.001)).toBe(1);
    expect(displayProbabilityPct(0.734)).toBe(73);
  });
});

describe("buildForecastMetrics", () => {
  const metrics = buildForecastMetrics(makeInput());

  it("takes probability and outlook from the probability", () => {
    expect(metrics.probabilityPct).toBe(73);
    expect(metrics.outlook).toBe("likely");
    expect(metrics.forecastMadeFromFirstHalfOf).toBe(2026);
    expect(metrics.forecastUntilEndOf).toBe(2027);
  });

  it("derives signals from the raw and feature values", () => {
    expect(metrics.signals.firstHalfShareChangePct).toBe(Math.round((Math.exp(0.5) - 1) * 100));
    expect(metrics.signals.firstHalfShareChangePct).toBe(65);
    expect(metrics.signals.lastYearShareChangePct).toBe(22);
    expect(metrics.signals.longTrendPctPerYear).toBe(12);
    expect(metrics.signals.acceleration).toBe("faster than last year");
    expect(metrics.signals.papersLastYear).toBe(1435);
  });

  it("lists the 3 strongest signals ordered by |weight * z| with direction", () => {
    expect(metrics.strongestSignals).toEqual([
      { signal: "papersLastYear", pushes: "down" },
      { signal: "firstHalfShareChangePct", pushes: "up" },
      { signal: "secondaryAttentionChangePct", pushes: "up" },
    ]);
    for (const item of metrics.strongestSignals) expect(FORECAST_SIGNAL_KEYS).toContain(item.signal);
  });

  it("rounds the model track record", () => {
    expect(metrics.modelTrackRecord.precisionAtTopKPct).toBe(81);
    expect(metrics.modelTrackRecord.randomPickPct).toBe(10);
    expect(metrics.modelTrackRecord.backtestYears).toBe(7);
    expect(metrics.modelTrackRecord.topK).toBe(20);
    expect(metrics.modelTrackRecord.auc).toBeCloseTo(0.95, 2);
  });
});

describe("buildForecastPrompt", () => {
  it("contains the METRICS block, paper ids and the output language", () => {
    const prompt = buildForecastPrompt(makeInput("vi"));
    expect(prompt).toContain("<<<METRICS>>>");
    expect(prompt).toContain("<<<END_METRICS>>>");
    expect(prompt).toContain("p1");
    expect(prompt).toContain("p2");
    expect(prompt).toContain("OUTPUT LANGUAGE: Vietnamese.");
    expect(prompt).toContain("T10456");
  });

  it("uses English for language en", () => {
    expect(buildForecastPrompt(makeInput("en"))).toContain("OUTPUT LANGUAGE: English.");
  });
});

const GOOD = {
  vi: {
    summary: "Chủ đề này có khả năng tăng nhanh với xác suất 73%, vì tỷ trọng nửa đầu năm tăng 65%.",
    reason: "Tỷ trọng nửa đầu năm tăng 65% so với cùng kỳ.",
    inventedReason: "Tỷ trọng tăng 37% so với cùng kỳ.",
    certaintySummary: "Chủ đề này chắc chắn sẽ thành xu hướng, xác suất 73%.",
    noHedgeSummary: "Chủ đề này tăng 73% nhanh hơn các chủ đề khác.",
    certaintySuggestion: "Chắc chắn nên đọc bài p1 trước.",
    goodSuggestion: "Đọc các bài tổng quan gần đây về đàm phán đa tác tử.",
    driver: "Có thể do sự quan tâm đến tác tử LLM.",
  },
  en: {
    summary: "The topic is likely to grow fast, with a probability of 73%, as its first-half share rose 65%.",
    reason: "The first-half share rose 65% against the same period last year.",
    inventedReason: "The share rose 37% against the same period last year.",
    certaintySummary: "The topic will definitely become a trend, probability 73%.",
    noHedgeSummary: "The topic grows 73% faster than the others.",
    certaintySuggestion: "Definitely read paper p1 first.",
    goodSuggestion: "Read recent survey papers on multi-agent negotiation.",
    driver: "Interest in LLM agents may be driving it.",
  },
} as const;

describe.each(["vi", "en"] as const)("validateForecastExplanation (%s)", (language) => {
  const t = GOOD[language];
  const input = makeInput(language);
  const goodReasons = [{ text: t.reason, signals: ["firstHalfShareChangePct"] }];

  it("accepts a good answer and takes probability/outlook from the metrics", () => {
    const result = validateForecastExplanation(
      {
        summary: t.summary,
        reasons: goodReasons,
        possibleDrivers: [{ text: t.driver, paperIds: ["p1"] }],
        suggestions: [t.goodSuggestion],
        cautions: [],
        probabilityPct: 12,
        outlook: "unlikely",
      },
      input,
    );
    expect(result.summary).toBe(t.summary);
    expect(result.probabilityPct).toBe(73);
    expect(result.outlook).toBe("likely");
    expect(result.topicId).toBe("T10456");
    expect(result.topic).toBe("Multi-Agent Systems and Negotiation");
    expect(result.language).toBe(language);
    expect(result.reasons).toEqual([{ text: t.reason, signals: ["firstHalfShareChangePct"] }]);
    expect(result.possibleDrivers).toEqual([{ text: t.driver, paperIds: ["p1"] }]);
    expect(result.suggestions).toEqual([t.goodSuggestion]);
  });

  it("rejects a summary with an invented number", () => {
    const summary = language === "vi" ? "Chủ đề này có khả năng tăng 37% trong năm tới." : "The topic is likely to grow 37% next year.";
    expect(() => validateForecastExplanation({ summary, reasons: goodReasons }, input)).toThrow(/numbers not in the metrics/);
    expect(() => validateForecastExplanation({ summary, reasons: goodReasons }, input)).toThrow(LlmContentError);
  });

  it("rejects a summary with a certainty word", () => {
    expect(() => validateForecastExplanation({ summary: t.certaintySummary, reasons: goodReasons }, input)).toThrow(/certainty/);
  });

  it("rejects a summary without a hedge word", () => {
    expect(() => validateForecastExplanation({ summary: t.noHedgeSummary, reasons: goodReasons }, input)).toThrow(/forecast wording/);
  });

  it("rejects a non-object answer or a missing summary", () => {
    expect(() => validateForecastExplanation("nope", input)).toThrow(/Invalid forecast explanation shape/);
    expect(() => validateForecastExplanation(null, input)).toThrow(LlmContentError);
    expect(() => validateForecastExplanation({ reasons: goodReasons }, input)).toThrow(/Invalid forecast explanation shape/);
    expect(() => validateForecastExplanation({ summary: "   ", reasons: goodReasons }, input)).toThrow(LlmContentError);
    expect(() => validateForecastExplanation({ summary: t.summary }, input)).toThrow(LlmContentError);
  });

  it("rejects when every reason has an unknown signal key", () => {
    expect(() => validateForecastExplanation({ summary: t.summary, reasons: [{ text: t.reason, signals: ["madeUpSignal"] }] }, input)).toThrow(/no reason tied to a signal/);
  });

  it("drops a reason with an invented number but keeps a good one", () => {
    const result = validateForecastExplanation(
      {
        summary: t.summary,
        reasons: [
          { text: t.inventedReason, signals: ["firstHalfShareChangePct"] },
          { text: t.reason, signals: ["lastYearShareChangePct"] },
        ],
      },
      input,
    );
    expect(result.reasons).toEqual([{ text: t.reason, signals: ["lastYearShareChangePct"] }]);
  });

  it("drops suggestions containing a certainty word", () => {
    const result = validateForecastExplanation({ summary: t.summary, reasons: goodReasons, suggestions: [t.certaintySuggestion, t.goodSuggestion] }, input);
    expect(result.suggestions).toEqual([t.goodSuggestion]);
  });

  it("strips unknown paper ids and drops drivers left with none", () => {
    const result = validateForecastExplanation(
      {
        summary: t.summary,
        reasons: goodReasons,
        possibleDrivers: [
          { text: t.driver, paperIds: ["p1", "ghost", "p2"] },
          { text: t.driver, paperIds: ["ghost"] },
        ],
      },
      input,
    );
    expect(result.possibleDrivers).toEqual([{ text: t.driver, paperIds: ["p1", "p2"] }]);
  });

  it("filters unknown signal keys out of a reason that also has a valid one", () => {
    const result = validateForecastExplanation({ summary: t.summary, reasons: [{ text: t.reason, signals: ["bogus", "acceleration", "acceleration"] }] }, input);
    expect(result.reasons).toEqual([{ text: t.reason, signals: ["acceleration"] }]);
  });
});
