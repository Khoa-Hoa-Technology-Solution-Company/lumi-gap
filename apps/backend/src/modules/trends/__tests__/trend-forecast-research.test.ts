import { describe, expect, it } from "vitest";
import type { TrendForecastSignals, TrendForecastTopic } from "@trend/shared-types";
import { buildForecastResearchDirections } from "../trend-forecast-research.js";

function topic(topicId: string, signals: Partial<TrendForecastSignals>, overrides: Partial<TrendForecastTopic> = {}): TrendForecastTopic {
  return {
    rank: 1,
    topicId,
    topicName: `Topic ${topicId}`,
    subfieldName: "Information Systems",
    probability: 0.15,
    rawProbability: 0.15,
    outlook: "unlikely",
    signals: {
      firstHalfShareChangePct: 0,
      lastYearShareChangePct: 0,
      neighborShareChangePct: 0,
      longTrendPctPerYear: 0,
      secondaryAttentionChangePct: 0,
      acceleration: "same",
      strongest: [],
      papersLastYear: 123,
      ...signals,
    },
    flagged: false,
    explanation: null,
    ...overrides,
  };
}

describe("forecast research directions", () => {
  it("surfaces a lower-ranked topic with a contrast and ignores high volume, probability, and flagged jumps", () => {
    const topics = [
      topic("T1", { papersLastYear: 50_000 }, { probability: 0.95, outlook: "likely" }),
      topic("T2", { firstHalfShareChangePct: 6, secondaryAttentionChangePct: 32 }, { rank: 90 }),
      topic("T3", { firstHalfShareChangePct: 80, lastYearShareChangePct: -90 }, { flagged: true }),
    ];

    expect(buildForecastResearchDirections(topics, "vi")).toMatchObject([{
      topicId: "T2", kind: "field-validation",
      signals: [
        { signal: "secondaryAttentionChangePct", changePct: 32 },
        { signal: "firstHalfShareChangePct", changePct: 6 },
      ],
      researchQuestion: expect.stringContaining("Topic T2"),
      evidenceToSeek: expect.stringContaining("cả hai bối cảnh"),
    }]);
    expect(buildForecastResearchDirections([...topics].reverse(), "vi")).toEqual(buildForecastResearchDirections(topics, "vi"));
  });

  it("uses different checks for a reversal across periods and a contrast within a subfield", () => {
    const result = buildForecastResearchDirections([
      topic("T1", { firstHalfShareChangePct: -22, lastYearShareChangePct: 19 }),
      topic("T2", { firstHalfShareChangePct: 22, neighborShareChangePct: -4 }),
      topic("T3", { firstHalfShareChangePct: 22, neighborShareChangePct: 0 }),
    ], "en");

    expect(result).toMatchObject([
      { topicId: "T1", kind: "reproducibility", searchQuery: "Topic T1 benchmark replication" },
      { topicId: "T2", kind: "transfer", searchQuery: "Topic T2 cross-dataset evaluation" },
    ]);
  });

  it("limits examples per lens within a field and retains examples from smaller fields", () => {
    const result = buildForecastResearchDirections([
      topic("T1", { secondaryAttentionChangePct: 20 }),
      topic("T2", { secondaryAttentionChangePct: 35 }),
      topic("T3", { secondaryAttentionChangePct: 50 }),
      topic("T4", { secondaryAttentionChangePct: 25 }, { subfieldName: "Software" }),
    ], "en");

    expect(result.map((row) => row.topicId)).toEqual(["T2", "T3", "T4"]);
  });
});
