import { describe, expect, it } from "vitest";
import type { TrendForecastResearchDirection, TrendForecastSignals } from "@trend/shared-types";
import { forecastResearchTemplates } from "../../trends/trend-forecast-research.js";
import { distinctWorks, buildSourceSnapshot, buildTemplateQuestions, isUniqueViolation, planFromBrief, starterTaskTitles, toBriefSummary } from "../research-brief.mapping.js";

const signals = { firstHalfShareChangePct: 5, lastYearShareChangePct: 1, neighborShareChangePct: 2, longTrendPctPerYear: 3, secondaryAttentionChangePct: 30, acceleration: "same", strongest: [], papersLastYear: 100 } as unknown as TrendForecastSignals;
const direction: TrendForecastResearchDirection = {
  topicId: "T1", topicName: "Graph learning", subfieldName: "AI", kind: "transfer", signals: [],
  researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "Graph learning cross-dataset evaluation",
};

describe("forecastResearchTemplates", () => {
  it("returns one template per lens with the topic name filled in", () => {
    const templates = forecastResearchTemplates("Graph learning", "en");
    expect(templates.map((t) => t.kind).sort()).toEqual(["field-validation", "reproducibility", "transfer"]);
    for (const t of templates) {
      expect(t.researchQuestion).toContain("Graph learning");
      expect(t.searchQuery.startsWith("Graph learning ")).toBe(true);
    }
  });
});

describe("brief mapping", () => {
  it("builds a source snapshot with the direction when present", () => {
    const run = { decisionYear: 2025, horizon: 2, dataCutoff: new Date("2025-06-30T00:00:00Z"), scopeVersion: "it-v1" };
    const topic = { topicId: "T1", topicName: "Graph learning", subfieldName: "AI", probability: 0.42, outlook: "possible", signals };
    expect(buildSourceSnapshot(run, topic)).toEqual({ decisionYear: 2025, horizon: 2, dataCutoff: "2025-06-30", scopeVersion: "it-v1", probability: 0.42, outlook: "possible", signals });
    expect(buildSourceSnapshot(run, topic, direction).direction).toEqual({ kind: "transfer", researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "Graph learning cross-dataset evaluation" });
  });

  it("uses the direction template as the only question, or three lens templates without a direction", () => {
    expect(buildTemplateQuestions("Graph learning", "vi", direction)).toEqual([{ question: "Q?", scope: "S", evidenceToSeek: "E", whyNow: "", paperIds: [], kind: "transfer", origin: "template" }]);
    const all = buildTemplateQuestions("Graph learning", "vi");
    expect(all).toHaveLength(3);
    expect(all.every((q) => q.origin === "template" && q.paperIds.length === 0)).toBe(true);
  });

  it("maps a row to a summary with probability and selected question text", () => {
    const now = new Date("2026-12-07T00:00:00Z");
    const summary = toBriefSummary({ id: "b1", status: "DRAFT", topicId: "T1", topicName: "X", subfieldName: null, directionKind: null, projectId: null, createdAt: now, updatedAt: now, sourceSnapshot: { probability: 0.3 }, selectedQuestion: { question: "Why?" } }, null);
    expect(summary).toMatchObject({ id: "b1", probability: 0.3, selectedQuestion: "Why?", projectId: null });
    expect(toBriefSummary({ id: "b2", status: "DRAFT", topicId: "T1", topicName: "X", subfieldName: null, directionKind: null, projectId: null, createdAt: now, updatedAt: now, sourceSnapshot: {}, selectedQuestion: null }, null)).toMatchObject({ probability: 0, selectedQuestion: null });
  });

  it("derives plan fields, falling back to the topic name for the search strategy", () => {
    const selected = { question: "Why?", scope: "Scope", evidenceToSeek: "", whyNow: "", paperIds: [], kind: null, edited: false };
    expect(planFromBrief(selected, {}, "Graph learning")).toEqual({ problem: "Why?", scope: "Scope", searchStrategy: "Graph learning" });
    expect(planFromBrief(selected, { direction: { kind: "transfer", researchQuestion: "", scope: "", evidenceToSeek: "", searchQuery: "sq" } }, "T").searchStrategy).toBe("sq");
  });

  it("starts the plan from the direction and the user's own description, without a research question", () => {
    const selected = { question: "Why?", scope: "Scope", evidenceToSeek: "", whyNow: "", paperIds: [], kind: null, edited: false };
    expect(planFromBrief(selected, {}, "T", "Why?\n\nScope\n\nMy note").problem).toBe("Why?\n\nScope\n\nMy note");
    expect(planFromBrief(selected, {}, "T", "Only my note").problem).toBe("Why?\n\nOnly my note");
    expect(planFromBrief(selected, {}, "T", "x".repeat(5000)).problem).toHaveLength(5000);
    expect(planFromBrief(selected, {}, "T")).not.toHaveProperty("questions");
  });

  it("has four starter tasks per language, ending with the research question, and detects unique violations", () => {
    expect(starterTaskTitles("vi")).toHaveLength(4);
    expect(starterTaskTitles("vi").at(-1)).toBe("Chốt câu hỏi nghiên cứu");
    expect(starterTaskTitles("en").at(-1)).toBe("Settle the research question");
    expect(starterTaskTitles("en")[0]).toBe("Read the starting papers");
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
    expect(isUniqueViolation({ meta: { code: "23505" } })).toBe(true);
    expect(isUniqueViolation(new Error("x"))).toBe(false);
  });
});

describe("distinctWorks", () => {
  it("keeps one record per title or DOI, in input order", () => {
    const out = distinctWorks([
      { id: "a", title: "BERT: Pre-training of Deep Bidirectional Transformers", doi: null },
      { id: "b", title: "BERT - pre-training of deep bidirectional transformers", doi: "10.1/x" },
      { id: "c", title: "Another paper", doi: "10.1/X" },
      { id: "d", title: "Third paper", doi: null },
    ]);
    expect(out.map((p) => p.id)).toEqual(["a", "d"]);
  });
});
