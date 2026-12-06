import { Worker } from "bullmq";
import { env } from "../config/env.js";
import { enforcePostgresOnlyRuntime } from "../infrastructure/database/postgres-only-runtime.js";
import { connectPostgres, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { logger } from "../infrastructure/logger.js";
import { makeConnection, QUEUE_NAMES, TREND_FORECAST_JOB, TREND_FORECAST_SCHEDULER_ID, trendForecastQueue } from "../infrastructure/queue.js";
import { startWorkerHeartbeat } from "../infrastructure/worker-heartbeat.js";
import { trendForecastService } from "../modules/trends/trend-forecast.service.js";

enforcePostgresOnlyRuntime();

async function main() {
  await connectPostgres();
  const worker = new Worker(
    QUEUE_NAMES.trendForecast,
    async (job) => {
      // Platform key on purpose (no withUserAi): the forecast is shared by every user, so it must not depend on one personal connection.
      const result = await trendForecastService.run({ triggeredById: (job.data as { triggeredById?: string | null } | undefined)?.triggeredById ?? null });
      return result;
    },
    { connection: makeConnection(), concurrency: 1 },
  );
  worker.on("completed", (job, result) => logger.info({ jobId: job.id, result }, "trend forecast completed"));
  worker.on("failed", (job, error) => logger.error({ jobId: job?.id, error }, "trend forecast failed"));
  await worker.waitUntilReady();

  // Upserted by id, so restarts and cron changes replace the schedule instead of stacking one.
  await trendForecastQueue.upsertJobScheduler(
    TREND_FORECAST_SCHEDULER_ID,
    { pattern: env.TREND_FORECAST_CRON, tz: "UTC" },
    { name: TREND_FORECAST_JOB, data: {}, opts: { removeOnComplete: { count: 20 }, removeOnFail: { count: 20 } } },
  );
  const stopHeartbeat = startWorkerHeartbeat({ workerName: "worker:trend-forecast", queueName: QUEUE_NAMES.trendForecast });
  logger.info({ cron: env.TREND_FORECAST_CRON }, "Trend forecast worker listening on trend-forecast queue");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Trend forecast worker shutting down");
    await stopHeartbeat();
    await worker.close();
    await disconnectPostgres();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  logger.fatal({ error }, "Trend forecast worker crashed on startup");
  process.exit(1);
});
