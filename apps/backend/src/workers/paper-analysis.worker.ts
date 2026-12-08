import { UnrecoverableError, Worker } from "bullmq";
import { enforcePostgresOnlyRuntime } from "../infrastructure/database/postgres-only-runtime.js";
import { env } from "../config/env.js";
import { connectPostgres, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { makeConnection, PAPER_ANALYSIS_BACKLOG_JOB, paperAnalysisQueue, QUEUE_NAMES } from "../infrastructure/queue.js";
import { logger } from "../infrastructure/logger.js";
import { collapseBacklogJobs } from "../infrastructure/queue-maintenance.js";
import { startWorkerHeartbeat } from "../infrastructure/worker-heartbeat.js";
import { runPaperAnalysis, type RunPaperAnalysisJob } from "../modules/papers/paper-analysis.service.js";
import { withUserAi } from "../modules/user-ai/user-ai.runtime.js";
import {
  continueProjectAutoExtraction,
  PROJECT_AUTO_EXTRACT_JOB,
  runProjectAutoExtraction,
  type ProjectAutoExtractJob,
  type ProjectAutoExtractResult,
} from "../modules/projects/project-auto-extraction.service.js";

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
      // Saving a project's AI extractions is database work only; the indexing it asks for runs as its own job.
      if (job.name === PROJECT_AUTO_EXTRACT_JOB) return runProjectAutoExtraction(job.data as ProjectAutoExtractJob);
      const input = job.data as RunPaperAnalysisJob;
      const isBacklog = !input.paperIds?.length;
      // The cron job and a triggered job can both arrive while a backlog run is going; a second run would only race
      // the first for the same papers, so it ends at once and the running one carries on.
      if (isBacklog && backlogRunning) return { skipped: "another backlog run is in progress" };
      if (isBacklog) backlogRunning = true;
      try {
        const result = await (input.userId ? withUserAi(input.userId, () => runPaperAnalysis(input)) : runPaperAnalysis(input));
        return { ...result, continueBacklog: shouldContinue(input, result) };
      } catch (err) {
        if (err instanceof Error && (err as { nonRetryable?: boolean }).nonRetryable) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      } finally {
        if (isBacklog) backlogRunning = false;
      }
    },
    // A user's targeted job runs beside the backlog run; deduplication keeps it to one backlog run at a time.
    { connection: makeConnection(), concurrency: env.PAPER_ANALYSIS_WORKER_CONCURRENCY },
  );

  worker.on("completed", (job, result: { continueBacklog?: boolean } | undefined) => {
    logger.info({ jobId: job.id }, "paper analysis job completed");
    // Queued only once the finished run has released its deduplication id, like the backlog run below.
    if (job.name === PROJECT_AUTO_EXTRACT_JOB) {
      void continueProjectAutoExtraction(job.data as ProjectAutoExtractJob, result as ProjectAutoExtractResult | undefined);
      return;
    }
    // Queued only now, once the finished job has released the deduplication id, so the next run is deduplicated too.
    if (result?.continueBacklog) {
      void paperAnalysisQueue.add("continue-paper-analysis", {} satisfies RunPaperAnalysisJob, { ...PAPER_ANALYSIS_BACKLOG_JOB, delay: 5_000 })
        .catch((err) => logger.warn({ err }, "could not queue the next paper analysis run"));
    }
  });
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err }, "paper analysis job failed"));

  await collapseBacklogJobs(paperAnalysisQueue, (job) => job.name !== PROJECT_AUTO_EXTRACT_JOB && !(job.data as RunPaperAnalysisJob)?.paperIds?.length)
    .catch((err) => logger.warn({ err }, "could not collapse duplicate backlog jobs"));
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

/** In-process guard: at most one backlog run per worker process, even with PAPER_ANALYSIS_WORKER_CONCURRENCY > 1. */
let backlogRunning = false;

/**
 * Drains the backlog instead of waiting for the next cron tick: a backlog run that ended on its paper or time budget
 * asks for the next run at once. It stops by itself when no candidates are left or the AI provider refuses (quota
 * used up, key rejected); the hourly cron tries again later.
 */
function shouldContinue(input: RunPaperAnalysisJob, result: Awaited<ReturnType<typeof runPaperAnalysis>>): boolean {
  if (!env.PAPER_ANALYSIS_CONTINUOUS || input.paperIds?.length || input.userId) return false;
  if (result.stoppedBy === "provider") {
    logger.warn({ reason: result.providerError }, "paper analysis paused: the AI provider refused; the cron retries later");
    return false;
  }
  return Boolean(result.stoppedBy) && result.analyzed > 0;
}

main().catch((err) => {
  logger.fatal({ err }, "paper analysis worker crashed on startup");
  process.exit(1);
});
