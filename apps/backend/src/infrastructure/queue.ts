import { Queue, type JobsOptions, type QueueOptions } from "bullmq";
import { Redis } from "ioredis";
import { env } from "../config/env.js";

/**
 * BullMQ requires `maxRetriesPerRequest: null` and `enableReadyCheck: false`
 * on its Redis connections, so we create dedicated connections rather than
 * sharing the cache Redis client.
 */
function makeConnection() {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

const defaultJobOptions: QueueOptions["defaultJobOptions"] = {
  attempts: 5,
  backoff: { type: "exponential", delay: 2000 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export const QUEUE_NAMES = {
  apiSync: "api-sync",
  openAlexIngest: "openalex-ingest",
  corpusValidation: "corpus-validation",
  embedding: "embedding",
  paperAnalysis: "paper-analysis",
  report: "report",
  gaps: "gaps", // Phase D
  notifications: "notifications",
  aiJobs: "ai-jobs",
  communitySummary: "community-summary",
  communityPosts: "community-posts",
  manuscriptCompile: "manuscript-compile",
  tagging: "tagging",
  topicBackfill: "topic-backfill",
  trendForecast: "trend-forecast",
} as const;

/** Job name of the statistical trend forecast run (modules/trends/trend-forecast.service.ts). */
export const TREND_FORECAST_JOB = "run";
export const TREND_FORECAST_SCHEDULER_ID = "trend-forecast-weekly";

/** Weekly and admin-triggered statistical trend forecast; one run at a time (OpenAlex + LLM, minutes). */
export const trendForecastQueue = new Queue(QUEUE_NAMES.trendForecast, {
  connection: makeConnection(),
  defaultJobOptions: { ...defaultJobOptions, attempts: 2 },
});

export const taggingQueue = new Queue(QUEUE_NAMES.tagging, {
  connection: makeConnection(),
  defaultJobOptions: { ...defaultJobOptions, attempts: 3 },
});

/** On-demand OpenAlex imports for one thin catalogue entry (modules/topic-backfill). */
export const topicBackfillQueue = new Queue(QUEUE_NAMES.topicBackfill, {
  connection: makeConnection(),
  defaultJobOptions: { ...defaultJobOptions, attempts: 3 },
});

export const manuscriptCompileQueue = new Queue(QUEUE_NAMES.manuscriptCompile, {
  connection: makeConnection(), defaultJobOptions,
});

export const apiSyncQueue = new Queue(QUEUE_NAMES.apiSync, {
  connection: makeConnection(),
  defaultJobOptions,
});

/** Million-scale campaign partitions. Kept separate from the legacy topic sync. */
export const openAlexIngestQueue = new Queue(QUEUE_NAMES.openAlexIngest, {
  connection: makeConnection(),
  defaultJobOptions,
});

export const corpusValidationQueue = new Queue(QUEUE_NAMES.corpusValidation, {
  connection: makeConnection(),
  defaultJobOptions: {
    ...defaultJobOptions,
    backoff: { type: "exponential", delay: 10_000 },
  },
});

export const embeddingQueue = new Queue(QUEUE_NAMES.embedding, {
  connection: makeConnection(),
  defaultJobOptions,
});

export const paperAnalysisQueue = new Queue(QUEUE_NAMES.paperAnalysis, {
  connection: makeConnection(),
  defaultJobOptions,
});

/**
 * Options for a "work through the backlog" paper-analysis job (no paperIds). Every sync, campaign page and import
 * asks for one; deduplication keeps at most one waiting or running, instead of one per finished page. A lower
 * priority lets a user's targeted "index this paper" job run first, and no retries: a failed backlog run is
 * picked up again by the next trigger or the hourly cron.
 */
export const PAPER_ANALYSIS_BACKLOG_JOB: JobsOptions = {
  deduplication: { id: "paper-analysis-backlog" },
  priority: 10,
  attempts: 1,
};

/** Same for "embed every paper still missing a vector" jobs: one waiting or running, never one per import. */
export const EMBEDDING_BACKLOG_JOB: JobsOptions = {
  deduplication: { id: "embedding-backlog" },
  attempts: 2,
};

export const reportQueue = new Queue(QUEUE_NAMES.report, {
  connection: makeConnection(),
  defaultJobOptions,
});

export const gapsQueue = new Queue(QUEUE_NAMES.gaps, {
  connection: makeConnection(),
  defaultJobOptions,
});

export const notificationQueue = new Queue(QUEUE_NAMES.notifications, {
  connection: makeConnection(),
  defaultJobOptions,
});

export const aiJobsQueue = new Queue(QUEUE_NAMES.aiJobs, {
  connection: makeConnection(),
  defaultJobOptions: {
    ...defaultJobOptions,
    attempts: 1,
  },
});

export const communitySummaryQueue = new Queue(QUEUE_NAMES.communitySummary, {
  connection: makeConnection(),
  defaultJobOptions: {
    ...defaultJobOptions,
    attempts: 3,
  },
});

/** Scheduled AI community posts: a minute tick plus one job per run. A run is never retried, so a post cannot be published twice. */
export const communityPostsQueue = new Queue(QUEUE_NAMES.communityPosts, {
  connection: makeConnection(),
  defaultJobOptions: { ...defaultJobOptions, attempts: 1 },
});

/** BullMQ states in which a job will still be (re)processed by a worker. */
const LIVE_JOB_STATES = new Set(["waiting", "delayed", "active", "prioritized", "waiting-children"]);

/**
 * True when the queue still holds a job with this custom id that a worker will run.
 * Startup sweeps use it to tell a slow-but-alive job from a lost one.
 */
export async function hasLiveJob(queue: Queue, jobId: string): Promise<boolean> {
  const job = await queue.getJob(jobId);
  return job ? LIVE_JOB_STATES.has(await job.getState()) : false;
}

export { makeConnection };
