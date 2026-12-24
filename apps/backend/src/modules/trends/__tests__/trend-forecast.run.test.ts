import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  trendForecastRun: { create: vi.fn(), update: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  trendForecastTopic: { createMany: vi.fn() },
  $transaction: vi.fn(),
}));
const data = vi.hoisted(() => ({ loadForecastPanel: vi.fn(), representativePapers: vi.fn() }));
const engine = vi.hoisted(() => ({ runForecastEngine: vi.fn() }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: vi.fn() }));
vi.mock("../trend-forecast.data.js", () => data);
vi.mock("../trend-forecast.engine.js", async (importActual) => ({ ...(await importActual<object>()), ...engine }));

import { trendForecastService } from "../trend-forecast.service.js";
import { isOpenAlexRefreshing } from "../trend.openalex-client.js";

const coverageResult = { runId: "run", directions: 0, computed: 0, skipped: 0, budgetExhausted: false };

describe("forecast run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.trendForecastRun.create.mockResolvedValue({ id: "run" });
    db.trendForecastRun.update.mockResolvedValue({});
    db.trendForecastRun.findMany.mockResolvedValue([]);
    data.loadForecastPanel.mockResolvedValue({ panel: {}, subfieldNames: new Map(), missingAttention: 0 });
    engine.runForecastEngine.mockReturnValue({ ranked: [], flagged: [], trackRecord: null, model: {}, calibration: {} });
  });
  afterEach(() => vi.restoreAllMocks());

  it("re-fetches the OpenAlex counts and the coverage instead of reading last week's cache", async () => {
    const refreshing: Record<string, boolean> = {};
    data.loadForecastPanel.mockImplementation(async () => {
      refreshing.panel = isOpenAlexRefreshing();
      return { panel: {}, subfieldNames: new Map(), missingAttention: 0 };
    });
    vi.spyOn(trendForecastService, "fillCoverage").mockImplementation(async () => {
      refreshing.coverage = isOpenAlexRefreshing();
      return coverageResult;
    });

    await expect(trendForecastService.run()).resolves.toMatchObject({ runId: "run" });

    expect(refreshing).toEqual({ panel: true, coverage: true });
    expect(isOpenAlexRefreshing()).toBe(false);
  });

  it("records a failed fetch on the run and stores no forecast, so readers keep the previous one", async () => {
    data.loadForecastPanel.mockRejectedValue(new Error("OpenAlex 503"));

    await expect(trendForecastService.run()).rejects.toThrow("OpenAlex 503");

    expect(db.trendForecastRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "failed", error: "OpenAlex 503" }) }));
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
