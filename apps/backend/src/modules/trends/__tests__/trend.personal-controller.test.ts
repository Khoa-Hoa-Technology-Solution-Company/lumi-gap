import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ overview: vi.fn(), latest: vi.fn(), personal: vi.fn() }));
vi.mock("../trend-forecast.service.js", () => ({ trendForecastService: { latest: mocks.latest } }));
vi.mock("../trend.service.js", () => ({ trendService: { overview: mocks.overview } }));
vi.mock("../trend-follow.service.js", () => ({ trendFollowService: {} }));
vi.mock("../trend.profile-scope.js", () => ({ getPersonalScope: mocks.personal }));
vi.mock("../../../infrastructure/queue.js", () => ({ TREND_FORECAST_JOB: "run", trendForecastQueue: { add: vi.fn() } }));

import { trendController } from "../trend.controller.js";

const call = async (name: "overview" | "forecast" | "myFields", query: object, sub?: string) => {
  const res: any = { json: vi.fn() };
  await trendController[name]({ query, user: sub ? { sub } : undefined } as any, res, vi.fn());
  return res.json.mock.calls[0]?.[0]?.data;
};

const GROUPS = [{ name: "Cybersecurity", topicIds: ["T10400"] }, { name: "Education", topicIds: ["T14414"] }];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.overview.mockResolvedValue({ topics: [] });
  mocks.latest.mockResolvedValue({ topics: [] });
  mocks.personal.mockResolvedValue({ status: "matched", fields: ["Cybersecurity", "Education"], groups: GROUPS, unmatched: [], topicIds: ["T10400", "T14414"] });
});

it("does not read the profile unless scope=mine is asked for", async () => {
  expect(await call("overview", {}, "u1")).toEqual({ topics: [] });
  expect(await call("forecast", { scope: "all" }, "u1")).toEqual({ topics: [] });
  expect(mocks.personal).not.toHaveBeenCalled();
  expect(mocks.overview.mock.calls[0]?.[1]).toBeUndefined();
});

it("passes the profile topics on and says the list is narrowed", async () => {
  expect(await call("overview", { scope: "mine" }, "u1")).toEqual({ topics: [], listScope: "mine" });
  expect(mocks.personal).toHaveBeenCalledWith("u1");
  expect(mocks.overview).toHaveBeenCalledWith(expect.not.objectContaining({ scope: "mine" }), ["T10400", "T14414"]);
  expect(await call("forecast", { scope: "mine" }, "u1")).toEqual({ topics: [], listScope: "mine" });
  expect(mocks.latest).toHaveBeenCalledWith("vi", 50, true, ["T10400", "T14414"], GROUPS);
});

it("narrows to one field of the profile, and ignores a field that is no longer in it", async () => {
  await call("overview", { scope: "mine", field: "Education" }, "u1");
  expect(mocks.overview).toHaveBeenLastCalledWith(expect.not.objectContaining({ field: "Education" }), ["T14414"]);
  await call("forecast", { scope: "mine", field: "Education" }, "u1");
  expect(mocks.latest).toHaveBeenLastCalledWith("vi", 50, true, ["T14414"], [GROUPS[1]]);
  await call("forecast", { scope: "mine", field: "Chemistry" }, "u1");
  expect(mocks.latest).toHaveBeenLastCalledWith("vi", 50, true, ["T10400", "T14414"], GROUPS);
});

it("shows the whole scope when the profile cannot narrow it, and keeps null before the first forecast", async () => {
  mocks.personal.mockResolvedValue({ status: "anonymous", fields: [], groups: [], unmatched: [], topicIds: [] });
  expect(await call("overview", { scope: "mine" })).toEqual({ topics: [], listScope: "all" });
  expect(mocks.overview.mock.calls[0]?.[1]).toBeUndefined();
  mocks.latest.mockResolvedValue(null);
  expect(await call("forecast", { scope: "mine" })).toBeNull();
  expect(await call("myFields", {})).toMatchObject({ status: "anonymous" });
});
