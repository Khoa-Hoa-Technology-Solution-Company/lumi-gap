import { describe, expect, it } from "vitest";
import type { TrendClassification, TrendingTopic } from "@trend/shared-types";
import { buildTopicRows, buildWaveMatrix, collectCitations, summarizeVerdicts, waveLevel } from "../trend-workspace";

function classification(partial: Partial<TrendClassification>): TrendClassification {
  return {
    verdict: "stable", confidence: null, yearsUsed: 5, totalPapers: 100, mannKendall: null, qValue: null,
    senSlope: null, senSlopeCi95: null, relativeChangePct: null, recentRelativeChangePct: null, peakRatio: null, reasons: [],
    ...partial,
  };
}

function topic(name: string, counts: number[], partial: Partial<TrendClassification> = {}): TrendingTopic {
  return {
    topic: name,
    taxonomy: { openalexTopicId: `T-${name}`, fieldName: "AI", subfieldName: "NLP" },
    totalPapers: counts.reduce((a, b) => a + b, 0),
    yearlyBreakdown: counts.map((count, index) => ({ year: 2020 + index, count })),
    classification: classification(partial),
  };
}

const totals = [0, 1, 2, 3].map((index) => ({ year: 2020 + index, count: 100 }));

describe("buildTopicRows", () => {
  it("turns counts into yearly shares and leaves out the running year", () => {
    const [row] = buildTopicRows([topic("A", [10, 20, 30, 40])], totals, 2022);
    expect(row?.years).toEqual([2020, 2021, 2022]);
    expect(row?.shares).toEqual([10, 20, 30]);
    expect(row?.path).toBe("AI › NLP");
    expect(row?.openalexTopicId).toBe("T-A");
  });
});

describe("summarizeVerdicts", () => {
  it("prefers the counts of the response and names the fastest riser", () => {
    const rows = buildTopicRows(
      [topic("A", [1, 2, 3, 4], { verdict: "rising", senSlope: 1.2, relativeChangePct: 3 }), topic("B", [1, 2, 3, 4], { verdict: "rising", senSlope: 0.5, relativeChangePct: 9 })],
      totals,
    );
    const summary = summarizeVerdicts(rows, { rising: 7, saturated: 1, stable: 0, past_peak: 2, declining: 3, insufficient: 0 });
    expect(summary).toMatchObject({ rising: 7, saturated: 1, falling: 5, fastest: { topic: "B", relativeChangePct: 9 } });
  });
});

describe("buildWaveMatrix", () => {
  it("orders topics by peak year and scales each row to its own peak", () => {
    const rows = buildTopicRows([topic("Late", [0, 0, 5, 50]), topic("Early", [50, 5, 0, 0])], totals);
    const { years, rows: wave } = buildWaveMatrix(rows, "peak");
    expect(years).toEqual([2020, 2021, 2022, 2023]);
    expect(wave.map((row) => row.topic)).toEqual(["Early", "Late"]);
    expect(wave[0]?.levels[0]).toBe(4);
    expect(wave[1]?.levels[3]).toBe(4);
  });

  it("maps ratios to five steps", () => {
    expect([0, 0.1, 0.3, 0.5, 0.7, 1].map(waveLevel)).toEqual([0, 0, 1, 2, 3, 4]);
  });
});

describe("collectCitations", () => {
  it("numbers each paper once, in order of first mention", () => {
    const a = { id: "a", title: "A" };
    const b = { id: "b", title: "B" };
    const { sources, drivers } = collectCitations([
      { text: "one", papers: [a, b] },
      { text: "two", papers: [b] },
      { text: "three" },
    ]);
    expect(sources.map((source) => source.id)).toEqual(["a", "b"]);
    expect(drivers.map((driver) => driver.citations)).toEqual([[1, 2], [2], []]);
  });
});
