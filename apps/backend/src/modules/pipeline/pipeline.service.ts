import { STALE_SYNC_RUN_MS } from "../api-sync/stale-runs.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { RETRYABLE_QUEUE_NAMES } from "./pipeline.queues.js";
import type { Job } from "bullmq";
import type { Queue } from "bullmq";
import { aiJobsQueue, apiSyncQueue, communityPostsQueue, communitySummaryQueue, corpusValidationQueue, embeddingQueue, gapsQueue, notificationQueue, openAlexIngestQueue, paperAnalysisQueue, reportQueue, taggingQueue, topicBackfillQueue, TREND_FORECAST_SCHEDULER_ID, trendForecastQueue } from "../../infrastructure/queue.js";
import { readWorkerHeartbeats, type WorkerHeartbeatRecord } from "../../infrastructure/worker-heartbeat.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";

const STUCK_GENERATING_MS = 5 * 60_000;
const STUCK_QUEUED_MS = 30 * 60_000;
const BACKLOG_THRESHOLD = 50;
const HIGH_QUEUE_LATENCY_MS = 10 * 60_000;
const WORKER_HEARTBEAT_STALE_MS = 2 * 60_000;

export type PipelineQueueName =
  | "manuscript-compile"
  | "api-sync"
  | "openalex-ingest"
  | "corpus-validation"
  | "embedding"
  | "paper-analysis"
  | "report"
  | "gaps"
  | "notifications"
  | "ai-jobs"
  | "community-summary"
  | "community-posts"
  | "tagging"
  | "topic-backfill"
  | "trend-forecast";

export interface PipelineQueueStatus {
  name: PipelineQueueName;
  label: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
  paused: number;
  oldestPendingJobAgeSeconds: number | null;
  isBacklogged: boolean;
  hasFailures: boolean;
}

export interface PipelineFailedJob {
  queue: string;
  jobId: string;
  name: string;
  failedReason: string;
  attemptsMade: number;
  maxAttempts: number;
  isExhausted: boolean;
  timestamp?: string;
}

export interface PipelineRecommendation {
  severity: "info" | "warning" | "critical";
  title: string;
  description: string;
}

export interface PipelineStatus {
  generatedAt: string;
  redis: {
    ok: boolean;
    error: string | null;
  };
  queues: PipelineQueueStatus[];
  recentFailedJobs: PipelineFailedJob[];
  workers: {
    expected: number;
    alive: number;
    stale: number;
    missing: number;
    heartbeats: PipelineWorkerHeartbeat[];
  };
  corpus: {
    totalPapers: number;
    activePapers: number;
    analyzablePapers: number;
    embeddedPapers: number;
    pendingEmbedding: number;
    aiAnalyzedPapers: number;
    pendingAiAnalysis: number;
    embeddingCoveragePct: number;
    aiAnalysisCoveragePct: number;
  };
  stale: {
    reportsQueuedTooLong: number;
    reportsGeneratingTooLong: number;
    gapsQueuedTooLong: number;
    gapsAnalyzingTooLong: number;
    syncRunningTooLong: number;
  };
  sync: {
    running: boolean;
    latestRun: null | {
      id: string;
      status: string;
      searchText?: string;
      startedAt?: string;
      finishedAt?: string;
      totalFetched?: number;
      totalInserted?: number;
      totalUpdated?: number;
      totalDuplicates?: number;
      totalRejected?: number;
    };
  };
  recommendations: PipelineRecommendation[];
}

export interface PipelineWorkerHeartbeat {
  workerName: string;
  queueName: PipelineQueueName;
  status: "alive" | "stale" | "missing";
  ageSeconds: number | null;
  lastSeenAt: string | null;
  startedAt: string | null;
  hostname?: string;
  pid?: number;
}

type QueueCountsLike = Partial<Record<"waiting" | "wait" | "active" | "delayed" | "failed" | "completed" | "paused", number>>;

export interface QueueAdapter {
  name: PipelineQueueName;
  label: string;
  getJobCounts(): Promise<QueueCountsLike>;
  getOldestPendingJob(): Promise<null | Pick<Job, "id" | "timestamp">>;
  getFailedJobs(): Promise<Array<Pick<Job, "id" | "name" | "failedReason" | "attemptsMade" | "timestamp" | "opts">>>;
}

interface CorpusRepository {
  countTotalPapers(): Promise<number>;
  countActivePapers(): Promise<number>;
  countAnalyzablePapers(): Promise<number>;
  countEmbeddedPapers(): Promise<number>;
  countAiAnalyzedPapers(): Promise<number>;
}

interface StaleRepository {
  countReportsQueuedBefore(before: Date): Promise<number>;
  countReportsGeneratingBefore(before: Date): Promise<number>;
  countGapsQueuedBefore(before: Date): Promise<number>;
  countGapsAnalyzingBefore(before: Date): Promise<number>;
  countSyncRunningBefore(before: Date): Promise<number>;
}

interface SyncRepository {
  getLatestRun(): Promise<PipelineStatus["sync"]["latestRun"]>;
  hasFreshRunningRun(since: Date): Promise<boolean>;
}

interface HeartbeatRepository {
  getHeartbeats(): Promise<WorkerHeartbeatRecord[]>;
}

export interface PipelineStatusDeps {
  now?: () => Date;
  queueAdapters: QueueAdapter[];
  hasForecastSchedule?: () => Promise<boolean>;
  corpusRepository: CorpusRepository;
  staleRepository: StaleRepository;
  syncRepository: SyncRepository;
  heartbeatRepository: HeartbeatRepository;
}

export function createPipelineStatusService(deps: PipelineStatusDeps) {
  const now = deps.now ?? (() => new Date());

  return {
    async getStatus(): Promise<PipelineStatus> {
      const generatedAt = now();

      const [queueResult, corpus, stale, sync, workers] = await Promise.all([
        inspectQueues(deps.queueAdapters, generatedAt),
        getCorpus(deps.corpusRepository),
        getStale(deps.staleRepository, generatedAt),
        getSync(deps.syncRepository, generatedAt),
        getWorkers(deps.heartbeatRepository, generatedAt, deps.hasForecastSchedule),
      ]);

      return {
        generatedAt: generatedAt.toISOString(),
        redis: queueResult.redis,
        queues: queueResult.queues,
        recentFailedJobs: queueResult.recentFailedJobs,
        workers,
        corpus,
        stale,
        sync,
        recommendations: buildRecommendations(queueResult.redis, queueResult.queues, workers, corpus, stale),
      };
    },
  };
}

async function inspectQueues(queueAdapters: QueueAdapter[], currentTime: Date): Promise<{
  redis: PipelineStatus["redis"];
  queues: PipelineQueueStatus[];
  recentFailedJobs: PipelineFailedJob[];
}> {
  try {
    const queueResults = await Promise.all(
      queueAdapters.map(async (queue) => {
        const [counts, oldestPendingJob, failedJobs] = await Promise.all([
          queue.getJobCounts(),
          queue.getOldestPendingJob(),
          queue.getFailedJobs(),
        ]);
        const waiting = getCount(counts, "waiting") + getCount(counts, "wait");
        const active = getCount(counts, "active");
        const delayed = getCount(counts, "delayed");
        const failed = getCount(counts, "failed");
        const completed = getCount(counts, "completed");
        const paused = getCount(counts, "paused");

        return {
          status: {
            name: queue.name,
            label: queue.label,
            waiting,
            active,
            delayed,
            failed,
            completed,
            paused,
            oldestPendingJobAgeSeconds: oldestPendingJob
              ? Math.max(0, Math.floor((currentTime.getTime() - oldestPendingJob.timestamp) / 1000))
              : null,
            isBacklogged: waiting + delayed > BACKLOG_THRESHOLD,
            hasFailures: failed > 0,
          } satisfies PipelineQueueStatus,
          failedJobs: failedJobs.map((job) => {
            const maxAttempts = getMaxAttempts(job);
            return {
              queue: queue.name,
              jobId: String(job.id ?? ""),
              name: job.name,
              failedReason: sanitizeReason(job.failedReason),
              attemptsMade: job.attemptsMade,
              maxAttempts,
              isExhausted: job.attemptsMade >= maxAttempts,
              timestamp: job.timestamp ? new Date(job.timestamp).toISOString() : undefined,
            };
          }),
        };
      }),
    );

    return {
      redis: { ok: true, error: null },
      queues: queueResults.map((result) => result.status),
      recentFailedJobs: queueResults.flatMap((result) => result.failedJobs).slice(0, 10),
    };
  } catch (err) {
    return {
      redis: { ok: false, error: errorMessage(err) },
      queues: [],
      recentFailedJobs: [],
    };
  }
}

async function getWorkers(
  repository: HeartbeatRepository,
  currentTime: Date,
  hasForecastSchedule?: () => Promise<boolean>,
): Promise<PipelineStatus["workers"]> {
  const [seen, forecastScheduled] = await Promise.all([
    repository.getHeartbeats().catch(() => []),
    hasForecastSchedule?.().catch(() => false) ?? false,
  ]);
  const observedNames = new Set<string>(seen.map((heartbeat) => heartbeat.workerName));
  // The persisted scheduler outlives the heartbeat and identifies stacks that run the forecast worker.
  const expected = forecastScheduled || observedNames.has(FORECAST_WORKER.workerName)
    ? [...EXPECTED_WORKERS, FORECAST_WORKER]
    : EXPECTED_WORKERS;
  const observed = seen.map((heartbeat) => toWorkerHeartbeat(heartbeat, currentTime));
  const missing = expected.filter((worker) => !observedNames.has(worker.workerName)).map((worker) => ({
    workerName: worker.workerName,
    queueName: worker.queueName,
    status: "missing" as const,
    ageSeconds: null,
    lastSeenAt: null,
    startedAt: null,
  }));
  const heartbeats = [...observed, ...missing];

  return {
    expected: expected.length,
    alive: heartbeats.filter((heartbeat) => heartbeat.status === "alive").length,
    stale: heartbeats.filter((heartbeat) => heartbeat.status === "stale").length,
    missing: heartbeats.filter((heartbeat) => heartbeat.status === "missing").length,
    heartbeats,
  };
}

function toWorkerHeartbeat(record: WorkerHeartbeatRecord, currentTime: Date): PipelineWorkerHeartbeat {
  const lastSeenAt = new Date(record.lastSeenAt);
  const ageSeconds = Number.isFinite(lastSeenAt.getTime())
    ? Math.max(0, Math.floor((currentTime.getTime() - lastSeenAt.getTime()) / 1000))
    : null;

  return {
    workerName: record.workerName,
    queueName: record.queueName,
    status: ageSeconds !== null && ageSeconds * 1000 <= WORKER_HEARTBEAT_STALE_MS ? "alive" : "stale",
    ageSeconds,
    lastSeenAt: record.lastSeenAt,
    startedAt: record.startedAt,
    hostname: record.hostname,
    pid: record.pid,
  };
}

async function getCorpus(repository: CorpusRepository): Promise<PipelineStatus["corpus"]> {
  const [totalPapers, activePapers, analyzablePapers, embeddedPapers, aiAnalyzedPapers] = await Promise.all([
    repository.countTotalPapers(),
    repository.countActivePapers(),
    repository.countAnalyzablePapers(),
    repository.countEmbeddedPapers(),
    repository.countAiAnalyzedPapers(),
  ]);

  const pendingEmbedding = Math.max(0, analyzablePapers - embeddedPapers);
  const pendingAiAnalysis = Math.max(0, analyzablePapers - aiAnalyzedPapers);

  return {
    totalPapers,
    activePapers,
    analyzablePapers,
    embeddedPapers,
    pendingEmbedding,
    aiAnalyzedPapers,
    pendingAiAnalysis,
    embeddingCoveragePct: pct(embeddedPapers, analyzablePapers),
    aiAnalysisCoveragePct: pct(aiAnalyzedPapers, analyzablePapers),
  };
}

async function getStale(repository: StaleRepository, currentTime: Date): Promise<PipelineStatus["stale"]> {
  const queuedBefore = new Date(currentTime.getTime() - STUCK_QUEUED_MS);
  const generatingBefore = new Date(currentTime.getTime() - STUCK_GENERATING_MS);
  const syncRunningBefore = new Date(currentTime.getTime() - STALE_SYNC_RUN_MS);
  const [reportsQueuedTooLong, reportsGeneratingTooLong, gapsQueuedTooLong, gapsAnalyzingTooLong, syncRunningTooLong] =
    await Promise.all([
      repository.countReportsQueuedBefore(queuedBefore),
      repository.countReportsGeneratingBefore(generatingBefore),
      repository.countGapsQueuedBefore(queuedBefore),
      repository.countGapsAnalyzingBefore(generatingBefore),
      repository.countSyncRunningBefore(syncRunningBefore),
    ]);

  return { reportsQueuedTooLong, reportsGeneratingTooLong, gapsQueuedTooLong, gapsAnalyzingTooLong, syncRunningTooLong };
}

async function getSync(repository: SyncRepository, currentTime = new Date()): Promise<PipelineStatus["sync"]> {
  const freshRunningSince = new Date(currentTime.getTime() - STALE_SYNC_RUN_MS);
  const [latestRun, running] = await Promise.all([
    repository.getLatestRun(),
    repository.hasFreshRunningRun(freshRunningSince),
  ]);
  return { latestRun, running };
}

function buildRecommendations(
  redis: PipelineStatus["redis"],
  queues: PipelineQueueStatus[],
  workers: PipelineStatus["workers"],
  corpus: PipelineStatus["corpus"],
  stale: PipelineStatus["stale"],
): PipelineRecommendation[] {
  const recommendations: PipelineRecommendation[] = [];

  if (!redis.ok) {
    recommendations.push({
      severity: "critical",
      title: "Redis/queue unavailable",
      description: `BullMQ queues cannot be inspected: ${redis.error ?? "unknown Redis error"}. Reports, gaps, sync, and embedding workers may stay queued.`,
    });
  }

  const failedQueues = queues.filter((queue) => queue.hasFailures);
  if (failedQueues.length > 0) {
    recommendations.push({
      severity: "warning",
      title: "Queue has failed jobs",
      description: `${failedQueues.map((queue) => queue.label).join(", ")} have failed jobs. Check worker logs before scaling more work.`,
    });
  }

  const backloggedQueues = queues.filter((queue) => queue.isBacklogged);
  if (backloggedQueues.length > 0) {
    recommendations.push({
      severity: "warning",
      title: "Queue backlog is growing",
      description: `${backloggedQueues.map((queue) => queue.label).join(", ")} have more than ${BACKLOG_THRESHOLD} waiting or delayed jobs.`,
    });
  }

  const slowQueues = queues.filter(
    (queue) => queue.oldestPendingJobAgeSeconds !== null && queue.oldestPendingJobAgeSeconds * 1000 > HIGH_QUEUE_LATENCY_MS,
  );
  if (slowQueues.length > 0) {
    recommendations.push({
      severity: "warning",
      title: "Queue latency is high",
      description: `${slowQueues.map((queue) => queue.label).join(", ")} have waiting jobs older than ${Math.floor(HIGH_QUEUE_LATENCY_MS / 60_000)} minutes.`,
    });
  }

  if (workers.stale + workers.missing > 0) {
    recommendations.push({
      severity: "critical",
      title: "Worker heartbeat missing or stale",
      description: `${workers.alive}/${workers.expected} expected workers are alive. Jobs can stay queued when their worker stops reporting.`,
    });
  }

  if (corpus.pendingEmbedding > 0 && corpus.embeddingCoveragePct < 90) {
    recommendations.push({
      severity: "warning",
      title: "Embedding coverage is below target",
      description: `${corpus.pendingEmbedding} analyzable papers are missing embeddings. Run or scale the embedding worker before relying on semantic search/RAG.`,
    });
  }

  if (corpus.pendingAiAnalysis > 0 && corpus.aiAnalysisCoveragePct < 70) {
    recommendations.push({
      severity: "info",
      title: "Structured AI coverage is still warming up",
      description: `${corpus.pendingAiAnalysis} analyzable papers are missing structured AI analysis. Run the paper-analysis worker to improve gaps, directions, reports, and chat grounding.`,
    });
  }

  if (
    stale.reportsQueuedTooLong +
      stale.reportsGeneratingTooLong +
      stale.gapsQueuedTooLong +
      stale.gapsAnalyzingTooLong >
    0
  ) {
    recommendations.push({
      severity: "warning",
      title: "Stale AI work detected",
      description: "Some report or gap jobs have stayed queued/analyzing longer than expected. Restart workers or inspect queue failures.",
    });
  }

  if (stale.syncRunningTooLong > 0) {
    recommendations.push({
      severity: "warning",
      title: "Stale sync run detected",
      description: `${stale.syncRunningTooLong} sync run(s) have stayed running for more than 2 hours. They may be interrupted records rather than active work.`,
    });
  }

  return recommendations;
}

function getCount(counts: QueueCountsLike, key: keyof QueueCountsLike): number {
  const value = counts[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function sanitizeReason(reason: unknown): string {
  const text = typeof reason === "string" && reason.trim() ? reason.trim() : "Unknown failure";
  return text.slice(0, 500);
}

function getMaxAttempts(job: Pick<Job, "opts">): number {
  const attempts = job.opts?.attempts;
  return typeof attempts === "number" && Number.isFinite(attempts) && attempts > 0 ? attempts : 1;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function queueAdapter(name: PipelineQueueName, label: string, queue: Queue): QueueAdapter {
  return {
    name,
    label,
    getJobCounts: () => queue.getJobCounts("waiting", "active", "delayed", "failed", "completed", "paused"),
    async getOldestPendingJob() {
      const [job] = await queue.getJobs(["waiting"], 0, 0, true);
      return job ? { id: job.id, timestamp: job.timestamp } : null;
    },
    getFailedJobs: () => queue.getFailed(0, 4),
  };
}

/** Every BullMQ queue the pipeline inspects, in display order. */
const PIPELINE_QUEUES: ReadonlyArray<{ name: PipelineQueueName; label: string; queue: Queue }> = [
  { name: "api-sync", label: "API Sync", queue: apiSyncQueue },
  { name: "openalex-ingest", label: "OpenAlex Campaign Ingest", queue: openAlexIngestQueue },
  { name: "corpus-validation", label: "Corpus Validation", queue: corpusValidationQueue },
  { name: "embedding", label: "Embeddings", queue: embeddingQueue },
  { name: "paper-analysis", label: "Paper Analysis", queue: paperAnalysisQueue },
  { name: "report", label: "Reports", queue: reportQueue },
  { name: "gaps", label: "Research Gaps", queue: gapsQueue },
  { name: "notifications", label: "Notifications", queue: notificationQueue },
  { name: "ai-jobs", label: "AI Runs", queue: aiJobsQueue },
  { name: "community-summary", label: "Community Summaries", queue: communitySummaryQueue },
  { name: "community-posts", label: "Scheduled Community Posts", queue: communityPostsQueue },
  { name: "tagging", label: "Paper Tagging", queue: taggingQueue },
  { name: "topic-backfill", label: "Topic Backfill", queue: topicBackfillQueue },
  { name: "trend-forecast", label: "Trend Forecast", queue: trendForecastQueue },
];

export const PIPELINE_QUEUE_NAMES: readonly PipelineQueueName[] = PIPELINE_QUEUES.map((entry) => entry.name);

/**
 * Failed jobs of one queue (or every queue), newest first, for operations tooling. Only job metadata is returned,
 * never job data, which can hold user input.
 */
export async function listPipelineFailedJobs(input: { queue?: PipelineQueueName; limit: number }): Promise<PipelineFailedJob[]> {
  const limit = Math.min(50, Math.max(1, Math.round(input.limit)));
  const queues = PIPELINE_QUEUES.filter((entry) => !input.queue || entry.name === input.queue);
  const perQueue = await Promise.all(queues.map(async (entry) => (await entry.queue.getFailed(0, limit - 1)).map((job) => {
    const maxAttempts = getMaxAttempts(job);
    return {
      queue: entry.name, jobId: String(job.id ?? ""), name: job.name, failedReason: sanitizeReason(job.failedReason),
      attemptsMade: job.attemptsMade, maxAttempts, isExhausted: job.attemptsMade >= maxAttempts,
      timestamp: job.finishedOn ? new Date(job.finishedOn).toISOString() : job.timestamp ? new Date(job.timestamp).toISOString() : undefined,
    } satisfies PipelineFailedJob;
  })));
  return perQueue.flat().sort((a, b) => (b.timestamp ?? "").localeCompare(a.timestamp ?? "")).slice(0, limit);
}

const MAX_RETRY_BATCH = 100;

function pipelineQueue(name: string): Queue {
  const entry = PIPELINE_QUEUES.find((item) => item.name === name);
  if (!entry) throw AppError.badRequest(`Unknown queue "${name}"`);
  return entry.queue;
}

/** Operator actions on BullMQ queues. Callers must check that the actor is an active admin. */
export const pipelineQueueOps = {
  /** Retries failed jobs of one retryable queue: the given ids, or the newest MAX_RETRY_BATCH failed jobs. */
  async retryFailed(queueName: string, jobIds?: string[]): Promise<{ retried: number; skipped: string[] }> {
    if (!(RETRYABLE_QUEUE_NAMES as readonly string[]).includes(queueName)) {
      throw AppError.badRequest(`Failed jobs of "${queueName}" cannot be retried from here. Retryable queues: ${RETRYABLE_QUEUE_NAMES.join(", ")}`);
    }
    const queue = pipelineQueue(queueName);
    const jobs = jobIds?.length
      ? await Promise.all(jobIds.slice(0, MAX_RETRY_BATCH).map(async (id) => ({ id, job: await queue.getJob(id) })))
      : (await queue.getFailed(0, MAX_RETRY_BATCH - 1)).map((job) => ({ id: String(job.id), job }));
    let retried = 0;
    const skipped: string[] = [];
    for (const { id, job } of jobs) {
      // A job may have been retried or removed since the admin looked; only failed ones are touched.
      if (!job || (await job.getState()) !== "failed") { skipped.push(id); continue; }
      await job.retry("failed", { resetAttemptsMade: true, resetAttemptsStarted: true });
      retried += 1;
    }
    return { retried, skipped };
  },

  /** Pauses a queue for every worker: jobs keep arriving but none start until it is resumed. */
  async pause(queueName: string): Promise<{ paused: boolean; alreadyPaused: boolean }> {
    const queue = pipelineQueue(queueName);
    if (await queue.isPaused()) return { paused: true, alreadyPaused: true };
    await queue.pause();
    return { paused: true, alreadyPaused: false };
  },

  async resume(queueName: string): Promise<{ paused: boolean; wasPaused: boolean }> {
    const queue = pipelineQueue(queueName);
    if (!(await queue.isPaused())) return { paused: false, wasPaused: false };
    await queue.resume();
    return { paused: false, wasPaused: true };
  },

  /** Permanently removes failed jobs older than `olderThanHours` (at most 1000 per call). */
  async cleanFailed(queueName: string, olderThanHours: number): Promise<{ removed: number }> {
    const queue = pipelineQueue(queueName);
    const removed = await queue.clean(Math.max(1, olderThanHours) * 3_600_000, 1000, "failed");
    return { removed: removed.length };
  },
};

export const pipelineService = createPipelineStatusService({
  queueAdapters: PIPELINE_QUEUES.map((entry) => queueAdapter(entry.name, entry.label, entry.queue)),
  hasForecastSchedule: async () => Boolean(await trendForecastQueue.getJobScheduler(TREND_FORECAST_SCHEDULER_ID)),
  corpusRepository: {
    countTotalPapers: () => getPrisma().paper.count(),
    countActivePapers: () => getPrisma().paper.count({ where: { dataStatus: "active" } }),
    countAnalyzablePapers: () => getPrisma().paper.count({ where: { isAiAnalyzable: true } }),
    countEmbeddedPapers: () => getPrisma().$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM papers WHERE is_ai_analyzable = TRUE AND embedding IS NOT NULL
    `.then((rows) => Number(rows[0]?.count ?? 0)),
    countAiAnalyzedPapers: () => getPrisma().paper.count({ where: { isAiAnalyzable: true, aiAnalysis: { not: null as never } } }),
  },
  staleRepository: {
    countReportsQueuedBefore: (before) => getPrisma().report.count({ where: { status: "queued", updatedAt: { lt: before } } }),
    countReportsGeneratingBefore: (before) => getPrisma().report.count({ where: { status: "generating", updatedAt: { lt: before } } }),
    countGapsQueuedBefore: (before) => getPrisma().gapAnalysis.count({ where: { status: "queued", updatedAt: { lt: before } } }),
    countGapsAnalyzingBefore: (before) => getPrisma().gapAnalysis.count({ where: { status: "analyzing", updatedAt: { lt: before } } }),
    countSyncRunningBefore: (before) => getPrisma().apiSyncRun.count({ where: { runStatus: "running", startedAt: { lt: before } } }),
  },
  syncRepository: {
    async getLatestRun() {
      const run = await getPrisma().apiSyncRun.findFirst({ orderBy: { startedAt: "desc" } });
      if (!run) return null;
      return {
        id: publicDatabaseId(run),
        status: run.runStatus,
        searchText: run.searchText ?? undefined,
        startedAt: run.startedAt?.toISOString(),
        finishedAt: run.finishedAt?.toISOString(),
        totalFetched: run.totalFetched,
        totalInserted: run.totalInserted,
        totalUpdated: run.totalUpdated,
        totalDuplicates: run.totalDuplicates,
        totalRejected: 0,
      };
    },
    async hasFreshRunningRun(since) {
      return (await getPrisma().apiSyncRun.count({ where: { runStatus: "running", startedAt: { gte: since } } })) > 0;
    },
  },
  heartbeatRepository: {
    getHeartbeats: readWorkerHeartbeats,
  },
});

const EXPECTED_WORKERS: Array<{ workerName: string; queueName: PipelineQueueName }> = [
  { workerName: "worker:report", queueName: "report" },
  { workerName: "worker:gaps", queueName: "gaps" },
  { workerName: "worker:embedding", queueName: "embedding" },
  { workerName: "worker:paper-analysis", queueName: "paper-analysis" },
  { workerName: "worker:notifications", queueName: "notifications" },
  { workerName: "worker:sync", queueName: "api-sync" },
  { workerName: "worker:openalex-ingest", queueName: "openalex-ingest" },
  { workerName: "worker:corpus-validation", queueName: "corpus-validation" },
  { workerName: "worker:ai-jobs", queueName: "ai-jobs" },
  { workerName: "worker:community-summary", queueName: "community-summary" },
  { workerName: "worker:tagging", queueName: "tagging" },
  { workerName: "worker:topic-backfill", queueName: "topic-backfill" },
];

const FORECAST_WORKER = { workerName: "worker:trend-forecast", queueName: "trend-forecast" } as const;
