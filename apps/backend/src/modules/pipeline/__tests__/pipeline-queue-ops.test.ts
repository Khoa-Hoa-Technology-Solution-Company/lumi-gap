import { beforeEach, describe, expect, it, vi } from "vitest";

function fakeJob(id: string, state: string) {
  return { id, getState: vi.fn().mockResolvedValue(state), retry: vi.fn() };
}
const queues = vi.hoisted(() => {
  const make = (name: string) => ({ name, getJob: vi.fn(), getFailed: vi.fn(), isPaused: vi.fn(), pause: vi.fn(), resume: vi.fn(), clean: vi.fn() });
  return { embedding: make("embedding"), report: make("report"), forecast: make("trend-forecast") };
});

vi.mock("../../../infrastructure/queue.js", () => ({
  embeddingQueue: queues.embedding, reportQueue: queues.report,
  apiSyncQueue: {}, openAlexIngestQueue: {}, corpusValidationQueue: {}, paperAnalysisQueue: {}, gapsQueue: {}, notificationQueue: {},
  aiJobsQueue: {}, communitySummaryQueue: {}, communityPostsQueue: {}, taggingQueue: {}, topicBackfillQueue: {},
  trendForecastQueue: queues.forecast, TREND_FORECAST_SCHEDULER_ID: "trend-forecast-weekly",
}));
vi.mock("../../../infrastructure/worker-heartbeat.js", () => ({ readWorkerHeartbeats: vi.fn() }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({}) }));

const { listPipelineFailedJobs, PIPELINE_QUEUE_NAMES, pipelineQueueOps } = await import("../pipeline.service.js");

beforeEach(() => vi.clearAllMocks());

describe("pipeline queue operations", () => {
  it("exposes trend forecast failures to the pipeline", async () => {
    queues.forecast.getFailed.mockResolvedValue([
      { id: "forecast-1", name: "run", failedReason: "OpenAlex unavailable", attemptsMade: 2, opts: { attempts: 2 } },
    ]);

    expect(PIPELINE_QUEUE_NAMES).toContain("trend-forecast");
    await expect(listPipelineFailedJobs({ queue: "trend-forecast", limit: 5 })).resolves.toMatchObject([
      { queue: "trend-forecast", jobId: "forecast-1", isExhausted: true },
    ]);
    expect(queues.forecast.getFailed).toHaveBeenCalledWith(0, 4);
  });

  it("retries only jobs that are still failed, with a fresh attempt count", async () => {
    const failed = fakeJob("1", "failed");
    const alreadyRetried = fakeJob("2", "waiting");
    queues.embedding.getJob.mockImplementation(async (id: string) => ({ "1": failed, "2": alreadyRetried })[id]);
    await expect(pipelineQueueOps.retryFailed("embedding", ["1", "2", "3"])).resolves.toEqual({ retried: 1, skipped: ["2", "3"] });
    expect(failed.retry).toHaveBeenCalledWith("failed", { resetAttemptsMade: true, resetAttemptsStarted: true });
    expect(alreadyRetried.retry).not.toHaveBeenCalled();
  });

  it("retries the newest failed jobs when no ids are given", async () => {
    const jobs = [fakeJob("a", "failed"), fakeJob("b", "failed")];
    queues.embedding.getFailed.mockResolvedValue(jobs);
    await expect(pipelineQueueOps.retryFailed("embedding")).resolves.toEqual({ retried: 2, skipped: [] });
    expect(queues.embedding.getFailed).toHaveBeenCalledWith(0, 99);
  });

  it("refuses queues whose jobs must not be rerun as-is, and unknown queues", async () => {
    await expect(pipelineQueueOps.retryFailed("report")).rejects.toThrow("cannot be retried");
    expect(queues.report.getFailed).not.toHaveBeenCalled();
    await expect(pipelineQueueOps.pause("nope")).rejects.toThrow("Unknown queue");
  });

  it("pauses and resumes idempotently", async () => {
    queues.embedding.isPaused.mockResolvedValueOnce(true);
    await expect(pipelineQueueOps.pause("embedding")).resolves.toEqual({ paused: true, alreadyPaused: true });
    expect(queues.embedding.pause).not.toHaveBeenCalled();
    queues.embedding.isPaused.mockResolvedValueOnce(false);
    await expect(pipelineQueueOps.pause("embedding")).resolves.toEqual({ paused: true, alreadyPaused: false });
    expect(queues.embedding.pause).toHaveBeenCalledOnce();
    queues.embedding.isPaused.mockResolvedValueOnce(false);
    await expect(pipelineQueueOps.resume("embedding")).resolves.toEqual({ paused: false, wasPaused: false });
    expect(queues.embedding.resume).not.toHaveBeenCalled();
  });

  it("cleans failed jobs older than the given hours", async () => {
    queues.report.clean.mockResolvedValue(["x", "y"]);
    await expect(pipelineQueueOps.cleanFailed("report", 48)).resolves.toEqual({ removed: 2 });
    expect(queues.report.clean).toHaveBeenCalledWith(48 * 3_600_000, 1000, "failed");
  });
});
