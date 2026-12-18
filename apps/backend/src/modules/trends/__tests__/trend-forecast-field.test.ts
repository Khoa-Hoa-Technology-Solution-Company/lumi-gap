import { describe, expect, it } from "vitest";
import type { TrendForecastSignals } from "@trend/shared-types";
import { LlmContentError } from "../../llm/gemini.client.js";
import {
  FIELD_TOP_TOPICS,
  OTHER_SUBFIELD,
  SUBFIELD_MIN_TOPICS,
  buildFieldMetrics,
  summarizeForecastBySubfield,
  validateFieldSummary,
  type FieldForecastTopic,
  type FieldSummaryInput,
} from "../trend-forecast-field.js";
import type { ForecastLanguage } from "../trend-forecast.prompt.js";

const signals = (overrides: Partial<TrendForecastSignals> = {}): TrendForecastSignals => ({
  firstHalfShareChangePct: 20,
  lastYearShareChangePct: 15,
  longTrendPctPerYear: 8,
  neighborShareChangePct: 5,
  secondaryAttentionChangePct: 30,
  acceleration: "faster",
  papersLastYear: 500,
  strongest: [],
  ...overrides,
});

const makeTopic = (id: string, subfieldName: string | null, probability: number, rawProbability = probability): FieldForecastTopic => ({
  topicId: id,
  topicName: `Topic ${id}`,
  subfieldName,
  probability,
  rawProbability,
  signals: signals(),
});

describe("summarizeForecastBySubfield", () => {
  it("groups by subfield and sends null or blank names to OTHER_SUBFIELD", () => {
    const stats = summarizeForecastBySubfield([makeTopic("T1", "AI", 0.5), makeTopic("T2", null, 0.5), makeTopic("T3", "   ", 0.5), makeTopic("T4", "AI", 0.5)], 0.1);
    const byName = new Map(stats.map((s) => [s.subfieldName, s]));
    expect(byName.get("AI")?.topics).toBe(2);
    expect(byName.get(OTHER_SUBFIELD)?.topics).toBe(2);
    expect(stats).toHaveLength(2);
  });

  it("computes expectedFastGrowers, lift, likely and possible", () => {
    const [stat] = summarizeForecastBySubfield([makeTopic("T1", "AI", 0.8), makeTopic("T2", "AI", 0.7), makeTopic("T3", "AI", 0.5), makeTopic("T4", "AI", 0.4), makeTopic("T5", "AI", 0.1)], 0.2);
    expect(stat.expectedFastGrowers).toBe(2.5); // 2.5 exactly
    expect(stat.lift).toBe(2.5); // 2.5 / (5 * 0.2)
    expect(stat.likely).toBe(2);
    expect(stat.possible).toBe(2);
    expect(stat.topics).toBe(5);
  });

  it("rounds expectedFastGrowers to 1 decimal and lift to 2 decimals", () => {
    const [stat] = summarizeForecastBySubfield([makeTopic("T1", "AI", 0.333), makeTopic("T2", "AI", 0.333), makeTopic("T3", "AI", 0.333)], 0.3);
    expect(stat.expectedFastGrowers).toBe(1); // 0.999
    expect(stat.lift).toBe(1.11); // 0.999 / 0.9
  });

  it("marks subfields below SUBFIELD_MIN_TOPICS as small and sorts them after non-small ones regardless of lift", () => {
    const big = Array.from({ length: SUBFIELD_MIN_TOPICS }, (_, i) => makeTopic(`B${i}`, "Big", 0.1));
    const small = [makeTopic("S1", "Small", 0.99), makeTopic("S2", "Small", 0.99)];
    const stats = summarizeForecastBySubfield([...small, ...big], 0.1);
    expect(stats.map((s) => s.subfieldName)).toEqual(["Big", "Small"]);
    expect(stats[0].small).toBe(false);
    expect(stats[1].small).toBe(true);
    expect(stats[1].lift).toBeGreaterThan(stats[0].lift);
  });

  it("sorts non-small subfields by lift descending", () => {
    const low = Array.from({ length: 8 }, (_, i) => makeTopic(`L${i}`, "Low", 0.1));
    const high = Array.from({ length: 8 }, (_, i) => makeTopic(`H${i}`, "High", 0.6));
    const stats = summarizeForecastBySubfield([...low, ...high], 0.1);
    expect(stats.map((s) => s.subfieldName)).toEqual(["High", "Low"]);
  });

  it("keeps at most 3 topTopics ordered by rawProbability desc", () => {
    const topics = [makeTopic("T1", "AI", 0.5, 0.2), makeTopic("T2", "AI", 0.5, 0.9), makeTopic("T3", "AI", 0.5, 0.5), makeTopic("T4", "AI", 0.5, 0.7), makeTopic("T5", "AI", 0.5, 0.1)];
    const [stat] = summarizeForecastBySubfield(topics, 0.1);
    expect(stat.topTopics.map((t) => t.topicId)).toEqual(["T2", "T4", "T3"]);
  });
});

const makeInput = (language: ForecastLanguage = "vi", overrides: Partial<FieldSummaryInput> = {}): FieldSummaryInput => {
  const topics = [
    ...Array.from({ length: 9 }, (_, i) => makeTopic(`T${100 + i}`, "Artificial Intelligence", i < 2 ? 0.8 : i < 4 ? 0.5 : 0.1)),
    makeTopic("T200", "Security", 0.6),
    makeTopic("T201", null, 0.3),
  ];
  return {
    decisionYear: 2026,
    horizon: 1,
    labelTop: 0.1,
    trackRecord: { years: 7, k: 20, precisionAtK: 0.814, baseRate: 0.1, auc: 0.945 },
    topics,
    subfields: summarizeForecastBySubfield(topics, 0.1),
    flaggedCount: 3,
    language,
    ...overrides,
  };
};

describe("buildFieldMetrics", () => {
  it("counts the overview from the topics", () => {
    const m = buildFieldMetrics(makeInput());
    expect(m.overview.eligibleTopics).toBe(11);
    expect(m.overview.likelyTopics).toBe(2);
    expect(m.overview.possibleTopics).toBe(3); // 0.5, 0.5, 0.6
    expect(m.overview.topicsSetAsideForSuddenJumps).toBe(3);
    expect(m.forecastUntilEndOf).toBe(2027);
  });

  it("caps topTopics at FIELD_TOP_TOPICS and the probability at 1-99", () => {
    const topics = Array.from({ length: FIELD_TOP_TOPICS + 5 }, (_, i) => makeTopic(`T${i}`, "AI", i === 0 ? 0.9999 : i === 1 ? 0.0001 : 0.5));
    const m = buildFieldMetrics(makeInput("en", { topics, subfields: summarizeForecastBySubfield(topics, 0.1) }));
    expect(m.topTopics).toHaveLength(FIELD_TOP_TOPICS);
    expect(m.topTopics[0].probabilityPct).toBe(99);
    expect(m.topTopics[1].probabilityPct).toBe(1);
  });

  it("uses Vietnamese outlook words for vi and English for en", () => {
    const vi = buildFieldMetrics(makeInput("vi"));
    const en = buildFieldMetrics(makeInput("en"));
    expect(vi.topTopics[0].outlookInOutputLanguage).toBe("khả năng cao");
    expect(en.topTopics[0].outlookInOutputLanguage).toBe("likely");
  });

  it("labels topics without a subfield as OTHER_SUBFIELD", () => {
    const m = buildFieldMetrics(makeInput());
    expect(m.topTopics.find((t) => t.topicId === "T201")?.subfield).toBe(OTHER_SUBFIELD);
  });
});

const TEXT = {
  vi: {
    headline: "Tăng trưởng có khả năng tập trung ở Artificial Intelligence.",
    summary: "Trí tuệ nhân tạo có thể dẫn đầu, với xác suất 80% cho các chủ đề mạnh nhất.",
    certainty: "Trí tuệ nhân tạo chắc chắn dẫn đầu, xác suất 80%.",
    noHedge: "Trí tuệ nhân tạo dẫn đầu với 80% chủ đề mạnh nhất.",
    invented: "Trí tuệ nhân tạo có thể tăng 37% trong năm tới.",
    item: "Đọc các bài tổng quan gần đây về trí tuệ nhân tạo.",
    inventedItem: "Theo dõi mức tăng 37% của chủ đề này.",
    ok: "Nhóm chủ đề này có thể tiếp tục tăng.",
  },
  en: {
    headline: "Growth is likely to concentrate in Artificial Intelligence.",
    summary: "Artificial Intelligence may lead, with a probability of 80% for the strongest topics.",
    certainty: "Artificial Intelligence will definitely lead, probability 80%.",
    noHedge: "Artificial Intelligence leads with 80% for the strongest topics.",
    invented: "Artificial Intelligence may grow 37% next year.",
    item: "Read recent survey papers on artificial intelligence.",
    inventedItem: "Follow the 37% rise of this topic.",
    ok: "This group of topics may keep growing.",
  },
} as const;

describe.each(["vi", "en"] as const)("validateFieldSummary (%s)", (language) => {
  const t = TEXT[language];
  const input = makeInput(language);
  const base = { headline: t.headline, summary: t.summary };

  it("accepts a valid answer and takes the language from the input", () => {
    const result = validateFieldSummary(
      {
        ...base,
        themes: [{ title: "AI", text: t.ok, topicIds: ["T100"] }],
        subfieldOutlook: [{ subfieldName: "Artificial Intelligence", text: t.ok }],
        suggestions: [t.item],
        cautions: [t.ok],
      },
      input,
    );
    expect(result.language).toBe(language);
    expect(result.headline).toBe(t.headline);
    expect(result.summary).toBe(t.summary);
    expect(result.themes).toEqual([{ title: "AI", text: t.ok, topicIds: ["T100"] }]);
    expect(result.subfieldOutlook).toEqual([{ subfieldName: "Artificial Intelligence", text: t.ok }]);
    expect(result.suggestions).toEqual([t.item]);
    expect(result.cautions).toEqual([t.ok]);
  });

  it("rejects a missing headline or summary", () => {
    expect(() => validateFieldSummary({ summary: t.summary }, input)).toThrow(LlmContentError);
    expect(() => validateFieldSummary({ headline: t.headline }, input)).toThrow(/Invalid field summary shape/);
    expect(() => validateFieldSummary({ headline: "  ", summary: t.summary }, input)).toThrow(LlmContentError);
    expect(() => validateFieldSummary(null, input)).toThrow(LlmContentError);
    expect(() => validateFieldSummary("nope", input)).toThrow(LlmContentError);
  });

  it("rejects an invented number in the headline or the summary", () => {
    expect(() => validateFieldSummary({ headline: t.invented, summary: t.summary }, input)).toThrow(/numbers not in the metrics/);
    expect(() => validateFieldSummary({ headline: t.headline, summary: t.invented }, input)).toThrow(LlmContentError);
  });

  it("rejects a certainty word", () => {
    expect(() => validateFieldSummary({ headline: t.headline, summary: t.certainty }, input)).toThrow(/certainty/);
    expect(() => validateFieldSummary({ headline: t.certainty, summary: t.summary }, input)).toThrow(/certainty/);
  });

  it("rejects a summary without a hedge word", () => {
    expect(() => validateFieldSummary({ headline: t.headline, summary: t.noHedge }, input)).toThrow(/forecast wording/);
  });

  it("drops a theme whose topic ids are not in the metrics, keeps lowercase valid ids upper-cased and filters invalid ids", () => {
    const result = validateFieldSummary(
      {
        ...base,
        themes: [
          { title: "Ghost", text: t.ok, topicIds: ["T999"] },
          { title: "Lower", text: t.ok, topicIds: ["t100"] },
          { title: "Mixed", text: t.ok, topicIds: ["T101", "bogus", "t102"] },
        ],
      },
      input,
    );
    expect(result.themes.map((x) => x.title)).toEqual(["Lower", "Mixed"]);
    expect(result.themes[0].topicIds).toEqual(["T100"]);
    expect(result.themes[1].topicIds).toEqual(["T101", "T102"]);
  });

  it("drops subfieldOutlook entries with unknown names, matches case-insensitively and dedupes", () => {
    const result = validateFieldSummary(
      {
        ...base,
        subfieldOutlook: [
          { subfieldName: "Quantum Gardening", text: t.ok },
          { subfieldName: "  artificial INTELLIGENCE ", text: t.ok },
          { subfieldName: "Artificial Intelligence", text: t.item },
          { subfieldName: "security", text: t.ok },
        ],
      },
      input,
    );
    expect(result.subfieldOutlook).toEqual([
      { subfieldName: "Artificial Intelligence", text: t.ok },
      { subfieldName: "Security", text: t.ok },
    ]);
  });

  it("drops list items with an invented number", () => {
    const result = validateFieldSummary({ ...base, suggestions: [t.inventedItem, t.item], cautions: [t.inventedItem] }, input);
    expect(result.suggestions).toEqual([t.item]);
    expect(result.cautions).toEqual([]);
  });

  it("caps themes at 4, subfieldOutlook at 6, suggestions at 4 and cautions at 3", () => {
    const subfields = Array.from({ length: 8 }, (_, i) => `Sub ${String.fromCharCode(65 + i)}`);
    const topics = subfields.map((name, i) => makeTopic(`T${300 + i}`, name, 0.5));
    const big = makeInput(language, { topics, subfields: summarizeForecastBySubfield(topics, 0.1) });
    const result = validateFieldSummary(
      {
        headline: t.headline,
        summary: t.ok,
        themes: topics.map((tp) => ({ title: `Theme ${tp.topicId}`, text: t.ok, topicIds: [tp.topicId] })),
        subfieldOutlook: subfields.map((name) => ({ subfieldName: name, text: t.ok })),
        suggestions: Array.from({ length: 7 }, (_, i) => `${t.item} ${i === 0 ? "a" : i === 1 ? "b" : "c"}${i}`),
        cautions: Array.from({ length: 6 }, () => t.ok),
      },
      big,
    );
    expect(result.themes).toHaveLength(4);
    expect(result.subfieldOutlook).toHaveLength(6);
    expect(result.suggestions).toHaveLength(4);
    expect(result.cautions).toHaveLength(3);
  });
});
