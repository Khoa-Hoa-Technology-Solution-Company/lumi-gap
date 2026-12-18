import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ latest: vi.fn(), add: vi.fn() }));
vi.mock("../trend-forecast.service.js", () => ({ trendForecastService: { latest: mocks.latest } }));
vi.mock("../trend.service.js", () => ({ trendService: {} }));
vi.mock("../trend-follow.service.js", () => ({ trendFollowService: {} }));
vi.mock("../../../infrastructure/queue.js", () => ({ TREND_FORECAST_JOB: "run", trendForecastQueue: { add: mocks.add } }));

import { trendController } from "../trend.controller.js";

const makeRes = () => {
  const res: any = {};
  res.json = vi.fn(() => res);
  res.status = vi.fn(() => res);
  return res;
};

it("returns data null before the first forecast run", async () => {
  mocks.latest.mockResolvedValue(null);
  const res = makeRes();
  await trendController.forecast({ query: {} } as any, res, vi.fn());
  expect(mocks.latest).toHaveBeenCalledWith("vi", 50, true, undefined, undefined);
  expect(res.json).toHaveBeenCalledWith({ success: true, data: null });
});

it("queues a manual refresh with an hourly dedupe id and answers 202", async () => {
  mocks.add.mockResolvedValue({ id: "j1" });
  const res = makeRes();
  await trendController.refreshForecast({ user: { sub: "u1" } } as any, res);
  expect(mocks.add).toHaveBeenCalledWith("run", { triggeredById: "u1" }, { jobId: expect.stringMatching(/^trend-forecast-manual-\d{4}-\d{2}-\d{2}T\d{2}$/) });
  expect(res.status).toHaveBeenCalledWith(202);
  expect(res.json).toHaveBeenCalledWith({ success: true, data: { jobId: "j1", queued: true } });
});
