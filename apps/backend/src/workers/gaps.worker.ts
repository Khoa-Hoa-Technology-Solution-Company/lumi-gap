import { UnrecoverableError, Worker } from "bullmq";
import { enforcePostgresOnlyRuntime } from "../infrastructure/database/postgres-only-runtime.js";
import { connectPostgres, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { getPrisma } from "../infrastructure/database/prisma.js";
import { makeConnection, QUEUE_NAMES } from "../infrastructure/queue.js";
import { logger } from "../infrastructure/logger.js";
import { startWorkerHeartbeat } from "../infrastructure/worker-heartbeat.js";
import { sweepStuckGapAnalyses } from "../modules/gaps/gap-sweep.js";
import { DISCOVERY_SYNTHESIS_FAILURE } from "../modules/gaps/discovery-synthesis.js";
import { markClosureCheckFailed, runGapClosureCheck } from "../modules/gap-closure/closure.runner.js";
import { GAP_CLOSURE_JOB, type GapClosureJob } from "../modules/gap-closure/closure.rules.js";
import { sweepStuckClosureChecks } from "../modules/gap-closure/closure.sweep.js";
import { GAP_CORPUS_ENRICH_JOB, gapsService, REPORT_GAP_FANOUT_JOB, type GapCorpusEnrichJob, type GapJob, type ReportGapFanoutJob } from "../modules/gaps/gaps.service.js";
import { withUserAi } from "../modules/user-ai/user-ai.runtime.js";
import { projectSynthesisService } from "../modules/projects/project-synthesis.service.js";
import { SYNTHESIS_JOB, type SynthesisJob } from "../modules/projects/research-synthesis.js";

enforcePostgresOnlyRuntime();

/**
 * Standalone gaps worker — a SEPARATE Node process from the API.
 * Run with: pnpm --filter backend worker:gaps
 *
 * Consumes the "gaps" BullMQ queue: each "gap-analysis" job is one gap-analysis
 * pipeline run (embed → vector search → Gemini → persist); each "report-gap-fanout"
 * job copies a finished report's gaps into research_gaps; each "gap-closure-check" job is one logged
 * search + AI screening of the Gap Closure Protocol (it never decides). Concurrency 1 keeps us inside the
 * Gemini free-tier rate limit; BullMQ retries transient failures (5 attempts,
 * exponential backoff). Non-retryable errors short-circuit via UnrecoverableError.
 */

/** Generic user-facing failure text — raw error internals stay in server logs. */
const USER_FACING_FAILURE = "Gap analysis failed. Please try again later.";
const USER_FACING_CLOSURE_FAILURE = "Gap closure check failed. Please try again later.";
const USER_FACING_FANOUT_FAILURE = "Research gaps could not be created from this report. Please try again later.";

async function main() {
  await connectPostgres();
  const stopHeartbeat = startWorkerHeartbeat({ workerName: "worker:gaps", queueName: QUEUE_NAMES.gaps });

  // A hard-killed worker leaves analyses frozen; fail them (with a credit refund) unless their job is still live.
  const swept = await sweepStuckGapAnalyses();
  await projectSynthesisService.sweep();
  if (swept > 0) {
    logger.warn({ swept }, "swept stuck gap analyses");
  }

  const sweptClosure = await sweepStuckClosureChecks();
  if (sweptClosure > 0) {
    logger.warn({ swept: sweptClosure }, "swept stuck gap closure checks");
  }

  const worker = new Worker(
    QUEUE_NAMES.gaps,
    async (job) => {
      logger.info({ jobId: job.id, attempt: job.attemptsMade + 1 }, "gap job received");
      try {
        if (job.name === SYNTHESIS_JOB) {
          const input = job.data as SynthesisJob;
          await withUserAi(input.userId, () => projectSynthesisService.run(input));
          return;
        }
        // Report fan-out only copies stored gaps and scores probes — no LLM call, so no personal AI binding.
        if (job.name === REPORT_GAP_FANOUT_JOB) {
          await gapsService.fanOutGapsFromReport(job.data as ReportGapFanoutJob);
          return;
        }
        // Corpus enrichment only reads OpenAlex and writes papers — no LLM call, so no personal AI binding.
        if (job.name === GAP_CORPUS_ENRICH_JOB) return await gapsService.runCorpusEnrichment(job.data as GapCorpusEnrichJob);
        if (job.name === GAP_CLOSURE_JOB) {
          const closure = job.data as GapClosureJob;
          const check = await getPrisma().gapClosureCheck.findUnique({ where: { id: closure.checkId }, select: { createdById: true } });
          if (check) await withUserAi(check.createdById, () => runGapClosureCheck(closure));
          else await runGapClosureCheck(closure);
          return;
        }
        const input = job.data as GapJob;
        const analysis = await getPrisma().gapAnalysis.findUnique({ where: { id: input.analysisId }, select: { userId: true } });
        if (analysis) await withUserAi(analysis.userId, () => gapsService.runGapPipeline(input));
        else await gapsService.runGapPipeline(input);
      } catch (err) {
        // Non-retryable errors (e.g. output truncation) skip the backoff dance.
        if (err instanceof Error && (err as { nonRetryable?: boolean }).nonRetryable) {
          throw new UnrecoverableError(err.message);
        }
        throw err;
      }
    },
    { connection: makeConnection(), concurrency: 1 },
  );

  worker.on("completed", (job) => logger.info({ jobId: job.id }, "gap job completed"));
  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, attempt: job?.attemptsMade, err }, "gap job failed");
    // Out of retries (or unrecoverable) → surface a SAFE message to the user;
    // the raw error stays in the log line above.
    const exhausted = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    const unrecoverable = err instanceof UnrecoverableError;
    if (job?.name === SYNTHESIS_JOB) {
      if (exhausted || unrecoverable) void projectSynthesisService.fail(job.data as SynthesisJob).catch(error => logger.error({ err: error }, "Synthesis failure cleanup failed"));
      return;
    }
    // A failed fan-out leaves the ready report intact, but its owner is told the gaps were not created.
    // Only our own non-retryable errors carry a user-facing message; anything else gets the generic text.
    if (job && job.name === REPORT_GAP_FANOUT_JOB && (exhausted || unrecoverable)) {
      const { reportId } = job.data as ReportGapFanoutJob;
      void gapsService.notifyReportGapFanoutFailed(reportId, unrecoverable ? err.message : USER_FACING_FANOUT_FAILURE).catch((error) => logger.error({ err: error, reportId }, "could not notify report gap fan-out failure"));
    } else if (job && job.name === GAP_CLOSURE_JOB && (exhausted || unrecoverable)) {
      const { checkId } = job.data as GapClosureJob;
      void markClosureCheckFailed(checkId, USER_FACING_CLOSURE_FAILURE).catch((error) => logger.error({ err: error, checkId }, "could not mark gap closure check failed"));
    } else if (job && job.name !== REPORT_GAP_FANOUT_JOB && job.name !== GAP_CORPUS_ENRICH_JOB && (exhausted || unrecoverable)) {
      const { analysisId } = job.data as GapJob;
      const message = unrecoverable && err.message === DISCOVERY_SYNTHESIS_FAILURE ? DISCOVERY_SYNTHESIS_FAILURE : USER_FACING_FAILURE;
      void gapsService.markAnalysisFailed(analysisId, message).catch(error => logger.error({ err: error }, "could not mark gap analysis failed"));
    }
  });

  logger.info("gaps worker listening on gaps queue");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "gaps worker shutting down");
    await stopHeartbeat();
    await worker.close();
    await disconnectPostgres();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.fatal({ err }, "gaps worker crashed on startup");
  process.exit(1);
});
