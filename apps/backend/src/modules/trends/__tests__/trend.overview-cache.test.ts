import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  cache: { get: vi.fn(), set: vi.fn() },
  openAlex: vi.fn(),
  local: vi.fn(),
  budget: { available: true },
}));
vi.mock("../../../infrastructure/cache.js", async (importActual) => ({ ...(await importActual<object>()), cache: mocks.cache }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({}) }));
vi.mock("../trend.openalex-overview.js", () => ({ getOpenAlexTrendsOverview: mocks.openAlex }));
vi.mock("../trend.postgres.js", () => ({ getPostgresTrendsOverview: mocks.local, getPostgresTrendPeriods: vi.fn() }));
vi.mock("../trend.openalex-client.js", async (importActual) => ({ ...(await importActual<object>()), isOpenAlexBudgetAvailable: () => mocks.budget.available }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: vi.fn() }));
vi.mock("../../llm/gemini.client.js", () => ({ LlmContentError: class extends Error {} }));
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ aiModel: () => "test-model" }));

const { trendService, trendOverviewCacheKey, TREND_OVERVIEW_CACHE_TTL_SECONDS } = await import("../trend.service.js");
const { TrendsOverviewQuerySchema } = await import("../dto/trends.schema.js");

const mobileQuery = TrendsOverviewQuerySchema.parse({ yearFrom: "2011", yearTo: "2026", limit: "30", minPapers: "1", sortBy: "trend" });
const page = { topics: [{ topic: "Federated learning" }], computedAt: "2026-12-03T00:00:00.000Z", missing: undefined };

describe("trend overview: a computed page is reused, a fallback or failure is not", () => {
  beforeEach(() => {
    mocks.store.clear();
    vi.clearAllMocks();
    mocks.budget.available = true;
    mocks.cache.get.mockImplementation(async (key: string) => mocks.store.get(key) ?? null);
    mocks.cache.set.mockImplementation(async (key: string, value: unknown) => { mocks.store.set(key, value); });
    mocks.openAlex.mockResolvedValue(page);
    mocks.local.mockResolvedValue({ topics: [] });
  });

  it("computes once, stores the plain page for the TTL, then answers from the cache", async () => {
    const first = await trendService.overview(mobileQuery);
    const second = await trendService.overview(mobileQuery);
    expect(mocks.openAlex).toHaveBeenCalledTimes(1);
    expect(mocks.cache.set).toHaveBeenCalledWith(trendOverviewCacheKey(mobileQuery), expect.anything(), TREND_OVERVIEW_CACHE_TTL_SECONDS);
    expect(first).toEqual(second);
    expect(first).toEqual({ topics: [{ topic: "Federated learning" }], computedAt: "2026-12-03T00:00:00.000Z", dataSource: "openalex" });
  });

  it("concurrent misses share one computation", async () => {
    await Promise.all([trendService.overview(mobileQuery), trendService.overview(mobileQuery), trendService.overview(mobileQuery)]);
    expect(mocks.openAlex).toHaveBeenCalledTimes(1);
  });

  it("different queries do not share a page; the same query built in another order does", async () => {
    await trendService.overview(mobileQuery);
    await trendService.overview({ ...mobileQuery, limit: 10 });
    expect(mocks.openAlex).toHaveBeenCalledTimes(2);
    const reordered = Object.fromEntries(Object.entries(mobileQuery).reverse()) as typeof mobileQuery;
    expect(trendOverviewCacheKey(reordered)).toBe(trendOverviewCacheKey(mobileQuery));
    expect(trendOverviewCacheKey({ ...mobileQuery, yearFrom: undefined })).toBe(trendOverviewCacheKey((({ yearFrom: _omit, ...rest }) => rest)(mobileQuery) as typeof mobileQuery));
  });

  it("a personal list has its own page, shared by people with the same topics", async () => {
    await trendService.overview(mobileQuery);
    await trendService.overview(mobileQuery, ["T1", "T2"]);
    await trendService.overview(mobileQuery, ["T1", "T2"]);
    await trendService.overview(mobileQuery, ["T1"]);
    expect(mocks.openAlex.mock.calls.map((call) => call[1])).toEqual([undefined, ["T1", "T2"], ["T1"]]);
  });

  it("the key moves with the year: the default window and last complete year depend on it", () => {
    expect(trendOverviewCacheKey(mobileQuery, new Date("2026-12-31T00:00:00Z"))).not.toBe(trendOverviewCacheKey(mobileQuery, new Date("2027-01-02T00:00:00Z")));
  });

  it("the local fallback is answered but not cached, so OpenAlex is tried again next time", async () => {
    mocks.budget.available = false;
    await expect(trendService.overview(mobileQuery)).resolves.toMatchObject({ dataSource: "local" });
    expect(mocks.cache.set).not.toHaveBeenCalled();
    mocks.budget.available = true;
    await expect(trendService.overview(mobileQuery)).resolves.toMatchObject({ dataSource: "openalex" });
  });

  it("an OpenAlex failure falls back without caching; without Redis every request computes", async () => {
    mocks.openAlex.mockRejectedValueOnce(new Error("openalex down"));
    await expect(trendService.overview(mobileQuery)).resolves.toMatchObject({ dataSource: "local" });
    expect(mocks.cache.set).not.toHaveBeenCalled();
    mocks.cache.get.mockResolvedValue(null);
    mocks.cache.set.mockResolvedValue(undefined);
    await trendService.overview(mobileQuery);
    await trendService.overview(mobileQuery);
    expect(mocks.openAlex).toHaveBeenCalledTimes(3);
  });
});
