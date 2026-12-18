import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, unknown>();
const cacheMock = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
}));
const prismaMock = vi.hoisted(() => ({
  searchLog: { count: vi.fn() },
  paper: { count: vi.fn(), findMany: vi.fn() },
  user: { count: vi.fn() },
}));
const trendsMock = vi.hoisted(() => vi.fn());

vi.mock("../../../infrastructure/cache.js", () => ({ cache: cacheMock }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prismaMock }));
vi.mock("../../trends/trend.postgres.js", () => ({ getPostgresTrendsOverview: trendsMock }));

vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn() } }));

const { getPostgresHomeOverview, HOME_SHARED_CACHE_KEY, HOME_SHARED_CACHE_TTL_SECONDS, HOME_SHARED_FRESH_SECONDS } = await import("../home.postgres.js");

const trends = {
  yearFrom: 2016, yearTo: 2026, lastCompleteYear: 2025, totalPapersInWindow: 10, yearlyTotalPapers: [], citationTrend: [],
  topics: [], risingKeywords: [], computedAt: new Date("2026-12-03T00:00:00Z"),
};

describe("home overview: the shared part is cached, per-user parts are not", () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
    cacheMock.get.mockImplementation(async (key: string) => store.get(key) ?? null);
    cacheMock.set.mockImplementation(async (key: string, value: unknown) => { store.set(key, value); });
    prismaMock.searchLog.count.mockResolvedValue(7);
    prismaMock.paper.count.mockResolvedValue(1200);
    prismaMock.paper.findMany.mockResolvedValue([]);
    prismaMock.user.count.mockResolvedValue(40);
    trendsMock.mockResolvedValue(trends);
  });

  it("computes once, stores it for the TTL, then answers from the cache", async () => {
    const first = await getPostgresHomeOverview();
    const second = await getPostgresHomeOverview();
    expect(trendsMock).toHaveBeenCalledTimes(1);
    expect(prismaMock.paper.count).toHaveBeenCalledTimes(1);
    expect(cacheMock.set).toHaveBeenCalledWith(HOME_SHARED_CACHE_KEY, expect.anything(), HOME_SHARED_CACHE_TTL_SECONDS);
    expect(first.summary).toEqual({ totalSearches: 7, totalPapers: 1200, uniqueUsers: 40 });
    // A fresh answer has the cached shape: dates as ISO strings.
    expect(first.trends).toEqual(second.trends);
    expect(first.trends.computedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(first.mode).toBe("guest");
  });

  it("answers an old entry at once and refreshes it in the background", async () => {
    await getPostgresHomeOverview();
    const entry = store.get(HOME_SHARED_CACHE_KEY) as { storedAt: number };
    store.set(HOME_SHARED_CACHE_KEY, { ...entry, storedAt: Date.now() - HOME_SHARED_FRESH_SECONDS * 1000 });
    let finish = (_: unknown) => {};
    trendsMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    prismaMock.paper.count.mockResolvedValue(1300);
    // Both visits get the old figures while one refresh is still running.
    const during = await Promise.all([getPostgresHomeOverview(), getPostgresHomeOverview()]);
    expect(during.map((overview) => overview.summary.totalPapers)).toEqual([1200, 1200]);
    expect(trendsMock).toHaveBeenCalledTimes(2);
    finish(trends);
    await vi.waitFor(async () => expect((await getPostgresHomeOverview()).summary.totalPapers).toBe(1300));
    expect(trendsMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the old entry when the background refresh fails", async () => {
    await getPostgresHomeOverview();
    const entry = store.get(HOME_SHARED_CACHE_KEY) as { storedAt: number };
    store.set(HOME_SHARED_CACHE_KEY, { ...entry, storedAt: 0 });
    trendsMock.mockRejectedValueOnce(new Error("db down"));
    await expect(getPostgresHomeOverview()).resolves.toMatchObject({ summary: { totalPapers: 1200 } });
    await expect(getPostgresHomeOverview()).resolves.toMatchObject({ summary: { totalPapers: 1200 } });
  });

  it("concurrent misses share one computation", async () => {
    await Promise.all([getPostgresHomeOverview(), getPostgresHomeOverview(), getPostgresHomeOverview()]);
    expect(trendsMock).toHaveBeenCalledTimes(1);
  });

  it("a failed computation is not cached and the next request tries again", async () => {
    trendsMock.mockRejectedValueOnce(new Error("db down"));
    await expect(getPostgresHomeOverview()).rejects.toThrow("db down");
    expect(cacheMock.set).not.toHaveBeenCalled();
    await expect(getPostgresHomeOverview()).resolves.toMatchObject({ summary: { totalPapers: 1200 } });
    expect(trendsMock).toHaveBeenCalledTimes(2);
  });

  it("without Redis every request still answers", async () => {
    cacheMock.get.mockResolvedValue(null);
    cacheMock.set.mockResolvedValue(undefined);
    await getPostgresHomeOverview();
    await getPostgresHomeOverview();
    expect(trendsMock).toHaveBeenCalledTimes(2);
  });
});
