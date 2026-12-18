import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ trendForecastTopic: { findUnique: vi.fn() }, $executeRaw: vi.fn() }));
const llm = vi.hoisted(() => ({ cachedGenerateJSON: vi.fn() }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));
vi.mock("../../llm/llm.run.js", () => llm);
vi.mock("../trend-forecast.data.js", () => ({ loadForecastPanel: vi.fn(), representativePapers: vi.fn(async () => []) }));

import { LlmContentError } from "../../llm/gemini.client.js";
import { personalAiRuntime, withAiRuntime, type PersonalAiRuntime } from "../../user-ai/user-ai.runtime.js";
import { trendForecastService } from "../trend-forecast.service.js";

const written = { language: "vi", summary: "Có khả năng tăng.", reasons: [{ text: "Tỷ trọng tăng 28%.", signals: ["firstHalfShareChangePct"] }], possibleDrivers: [], suggestions: [], cautions: [] };
const topic = (overrides = {}) => ({
  id: "row-1", topicId: "T12", topicName: "Multimodal Machine Learning Applications", subfieldName: "Computer Vision", probability: 0.74, flagged: false, explanations: {},
  signals: { firstHalfShareChangePct: 28, lastYearShareChangePct: 41, longTrendPctPerYear: 31, neighborShareChangePct: -12, secondaryAttentionChangePct: 27, acceleration: "slower", papersLastYear: 10648, strongest: [{ signal: "lastYearShareChangePct", pushes: "up" }] },
  run: { status: "completed", decisionYear: 2026, horizon: 1, trackRecord: { years: 7, k: 20, precisionAtK: 0.81, baseRate: 0.1, auc: 0.94 } },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.trendForecastTopic.findUnique.mockResolvedValue(topic());
  llm.cachedGenerateJSON.mockResolvedValue({ topicId: "T12", topic: "x", probabilityPct: 74, outlook: "likely", ...written });
});

it("writes the missing explanation from the stored signals and keeps it for later readers", async () => {
  await expect(trendForecastService.explainTopic("run", "T12", "vi")).resolves.toEqual(written);
  const { prompt } = llm.cachedGenerateJSON.mock.calls[0]![0] as { prompt: string };
  expect(prompt).toContain('"firstHalfShareChangePct": 28');
  expect(prompt).toContain("slower than last year");
  const [sql, json, id] = db.$executeRaw.mock.calls[0]!;
  expect((sql as string[]).join("?")).toContain("explanations || ");
  expect(JSON.parse(json as string)).toEqual({ vi: written });
  expect(id).toBe("row-1");
});

it("returns a stored explanation without calling the AI", async () => {
  db.trendForecastTopic.findUnique.mockResolvedValue(topic({ explanations: { vi: written } }));
  await expect(trendForecastService.explainTopic("run", "T12", "vi")).resolves.toEqual(written);
  expect(llm.cachedGenerateJSON).not.toHaveBeenCalled();
});

it("never uses a reader's personal AI connection: the text is shown to everyone", async () => {
  let used: unknown = "unset";
  llm.cachedGenerateJSON.mockImplementation(async () => { used = personalAiRuntime(); return written; });
  await withAiRuntime({ id: "mine" } as PersonalAiRuntime, () => trendForecastService.explainTopic("run", "T12", "vi"));
  expect(used).toBeNull();
});

it("shares one AI call between readers who ask at the same time, and allows a retry after a failure", async () => {
  await Promise.all([trendForecastService.explainTopic("run", "T12", "vi"), trendForecastService.explainTopic("run", "T12", "vi")]);
  expect(llm.cachedGenerateJSON).toHaveBeenCalledTimes(1);
  llm.cachedGenerateJSON.mockRejectedValue(new LlmContentError("bad numbers"));
  await expect(trendForecastService.explainTopic("run", "T12", "vi")).rejects.toMatchObject({ statusCode: 502 });
  expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  llm.cachedGenerateJSON.mockResolvedValue(written);
  await expect(trendForecastService.explainTopic("run", "T12", "vi")).resolves.toEqual(written);
});

it.each([
  ["an unknown topic", null, 404],
  ["a run that did not finish", topic({ run: { ...topic().run, status: "failed" } }), 404],
  ["a flagged topic", topic({ flagged: true }), 400],
  ["a run without a track record", topic({ run: { ...topic().run, trackRecord: {} } }), 400],
])("refuses %s", async (_name, row, statusCode) => {
  db.trendForecastTopic.findUnique.mockResolvedValue(row);
  await expect(trendForecastService.explainTopic("run", "T12", "vi")).rejects.toMatchObject({ statusCode });
  expect(llm.cachedGenerateJSON).not.toHaveBeenCalled();
});
