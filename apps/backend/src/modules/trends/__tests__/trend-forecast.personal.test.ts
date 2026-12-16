import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ trendForecastRun: { findFirst: vi.fn() }, trendForecastTopic: { findMany: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));

import { trendForecastService } from "../trend-forecast.service.js";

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
