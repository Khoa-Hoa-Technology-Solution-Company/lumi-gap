import { UnrecoverableError, Worker } from "bullmq";
import { enforcePostgresOnlyRuntime } from "../infrastructure/database/postgres-only-runtime.js";
import { env } from "../config/env.js";
import { connectPostgres, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { makeConnection, PAPER_ANALYSIS_BACKLOG_JOB, paperAnalysisQueue, QUEUE_NAMES } from "../infrastructure/queue.js";
import { logger } from "../infrastructure/logger.js";
import { startWorkerHeartbeat } from "../infrastructure/worker-heartbeat.js";
import { runPaperAnalysis, type RunPaperAnalysisJob } from "../modules/papers/paper-analysis.service.js";
import { withUserAi } from "../modules/user-ai/user-ai.runtime.js";

enforcePostgresOnlyRuntime();

/**
 * Standalone structured paper knowledge worker.
 * Run with: pnpm --filter backend worker:paper-analysis
 *
 * Indexes approved PDFs/abstracts into page chunks, vectors and grounded graph
 * relations, versioned by RAG_INDEX_VERSION. Runs scheduled backfills and
 * targeted user jobs outside request handlers.
 */
async function main() {
  await connectPostgres();
  const stopHeartbeat = startWorkerHeartbeat({
    workerName: "worker:paper-analysis",
    queueName: QUEUE_NAMES.paperAnalysis,
  });

  const worker = new Worker(
    QUEUE_NAMES.paperAnalysis,
    async (job) => {
      logger.info({ jobId: job.id, data: job.data }, "paper analysis job received");
      try {
        const input = job.data as RunPaperAnalysisJob;
        const result = await (input.userId ? withUserAi(input.userId, () => runPaperAnalysis(input)) : runPaperAnalysis(input));
        await continueBacklog(input, result);
        return result;
      } catch (err) {
        if (err instanceof Error && (err as { nonRetryable?: boolean }).nonRetryable) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    { connection: makeConnection(), concurrency: 1 },
  );

  worker.on("completed", (job) => logger.info({ jobId: job.id }, "paper analysis job completed"));
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err }, "paper analysis job failed"));

  await collapseDuplicateBacklogJobs().catch((err) => logger.warn({ err }, "could not collapse duplicate backlog jobs"));
  await paperAnalysisQueue.add("scheduled-paper-analysis", {} satisfies RunPaperAnalysisJob, {
    repeat: { pattern: env.PAPER_ANALYSIS_CRON },
    priority: PAPER_ANALYSIS_BACKLOG_JOB.priority,
    attempts: 1,
  });

  logger.info({ cron: env.PAPER_ANALYSIS_CRON }, "paper analysis worker listening on queue");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "paper analysis worker shutting down");
    await stopHeartbeat();
    await worker.close();
    await disconnectPostgres();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

/**
 * Drains the backlog instead of waiting for the next cron tick: a backlog run that ended on its paper or time budget
 * queues the next run at once. It stops by itself when no candidates are left or the AI provider refuses (quota used
 * up, key rejected); the hourly cron tries again later.
 */
async function continueBacklog(input: RunPaperAnalysisJob, result: Awaited<ReturnType<typeof runPaperAnalysis>>) {
  if (!env.PAPER_ANALYSIS_CONTINUOUS || input.paperIds?.length || input.userId) return;
  if (result.stoppedBy === "provider") {
    logger.warn({ reason: result.providerError }, "paper analysis paused: the AI provider refused; the cron retries later");
    return;
  }
  if (!result.stoppedBy || result.analyzed === 0) return;
  // The running job still holds the deduplication id, so the continuation is added without it.
  const { deduplication: _dedup, ...options } = PAPER_ANALYSIS_BACKLOG_JOB;
  await paperAnalysisQueue.add("continue-paper-analysis", {} satisfies RunPaperAnalysisJob, { ...options, delay: 5_000 });
  logger.info({ stoppedBy: result.stoppedBy, analyzed: result.analyzed }, "paper analysis backlog remains; next run queued");
}

/**
 * Before this worker deduplicated backlog jobs, every finished campaign page queued its own full backlog run.
 * Keep one waiting backlog job and drop the copies; targeted "index this paper" jobs are never touched.
 */
async function collapseDuplicateBacklogJobs() {
  const jobs = await paperAnalysisQueue.getJobs(["waiting", "prioritized", "delayed"], 0, 1000);
  const backlog = jobs.filter((job) => job && !job.repeatJobKey && !(job.data as RunPaperAnalysisJob)?.paperIds?.length);
  let removed = 0;
  for (const job of backlog.slice(1)) {
    try { await job.remove(); removed++; } catch { /* already picked up or removed */ }
  }
  if (removed) logger.info({ removed }, "removed duplicate paper analysis backlog jobs");
}

main().catch((err) => {
  logger.fatal({ err }, "paper analysis worker crashed on startup");
  process.exit(1);
});
