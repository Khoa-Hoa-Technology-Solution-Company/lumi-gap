import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ trendForecastRun: { findFirst: vi.fn() }, trendForecastTopic: { findMany: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));

import { pickHighlights, trendForecastService } from "../trend-forecast.service.js";

const row = (rank: number, flagged = false) => ({
  topicId: `T${rank}`, topicName: `Topic ${rank}`, subfieldName: "Software", rank, flagged, probability: 1 - rank / 100, rawProbability: 0.5, outlook: "likely", explanations: {},
  // Growth against a falling neighbourhood: every topic qualifies for a "transfer" direction.
  signals: { firstHalfShareChangePct: 50 - rank, lastYearShareChangePct: 10, neighborShareChangePct: -60, secondaryAttentionChangePct: 0 },
  coverage: { transfer: { kind: "transfer", yearFrom: 2023, yearTo: 2025, topicPapers: 100, lensPapers: rank, coverage: rank / 100, searchTerms: [], computedAt: "2026-12-01T00:00:00.000Z" } },
});

beforeEach(() => {
  db.trendForecastRun.findFirst.mockResolvedValue({ id: "run", scopeVersion: "it-v2", decisionYear: 2026, horizon: 2, dataCutoff: new Date("2026-06-30"), options: {}, trackRecord: {}, subfieldStats: [{ subfieldName: "Software" }], fieldSummary: {}, createdAt: new Date("2026-12-01"), completedAt: null });
  const ranked = Array.from({ length: 8 }, (_, index) => row(index + 1));
  db.trendForecastTopic.findMany.mockImplementation(async ({ where }: { where: { flagged: boolean } }) => (where.flagged ? [row(20, true), row(21, true)] : ranked));
});

it("keeps the scope-wide rank and probability, and applies the limit to the caller's topics", async () => {
  const full = (await trendForecastService.latest("en", 50))!;
  const mine = (await trendForecastService.latest("en", 1, true, ["T7", "T8", "T21"]))!;
  expect(full.topics).toHaveLength(10);
  expect(mine.topics.map((topic) => topic.topicId)).toEqual(["T7", "T21"]);
  expect(mine.topics[0]).toEqual(full.topics.find((topic) => topic.topicId === "T7"));
  expect(mine.subfields).toEqual(full.subfields);
});

it("gives the caller's topics their own research directions, against the medians of the whole run", async () => {
  const full = (await trendForecastService.latest("en", 50))!;
  const mine = (await trendForecastService.latest("en", 50, true, ["T7", "T8"]))!;
  expect(full.researchDirections.length).toBeGreaterThan(0);
  expect(mine.researchDirections.map((direction) => direction.topicId)).toEqual(["T7", "T8"]);
  expect(mine.researchDirections[0]!.lensMedianCoverage).toBe(full.researchDirections[0]!.lensMedianCoverage);
});

it("gives every field its own strongest topics, so that one field cannot fill the list", async () => {
  const groups = [{ name: "AI", topicIds: ["T1", "T2", "T3", "T4", "T7"] }, { name: "SE", topicIds: ["T7", "T8"] }, { name: "None", topicIds: ["T99"] }];
  const mine = (await trendForecastService.latest("en", 2, true, ["T1", "T2", "T3", "T4", "T7", "T8"], groups))!;
  // T7 belongs to both and goes to the smaller field; T8 is listed although the limit cut it from the table.
  expect(mine.highlights!.map(({ field, topics }) => [field, topics.map((topic) => topic.topicId)])).toEqual([["AI", ["T1", "T2", "T3"]], ["SE", ["T7", "T8"]], ["None", []]]);
  expect((await trendForecastService.latest("en", 50))!.highlights).toBeUndefined();
});

it("repeats a topic rather than leaving a field empty", () => {
  const picked = pickHighlights([{ name: "A", topicIds: ["T1"] }, { name: "B", topicIds: ["T1"] }], [{ topicId: "T1" }]);
  expect(picked.map(({ rows }) => rows.length)).toEqual([1, 1]);
});

it("names the topics of the field summary, also those outside the caller's list", async () => {
  const run = await db.trendForecastRun.findFirst();
  db.trendForecastRun.findFirst.mockResolvedValue({ ...run, fieldSummary: { en: { language: "en", themes: [{ title: "x", text: "y", topicIds: ["T2", "T20", "T404"] }] } } });
  const mine = (await trendForecastService.latest("en", 50, true, ["T7"], []))!;
  expect(mine.summaryTopicNames).toEqual({ T2: "Topic 2", T20: "Topic 20" });
});
