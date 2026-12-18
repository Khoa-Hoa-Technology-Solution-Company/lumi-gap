import { env } from "./config/env.js";
import { enforcePostgresOnlyRuntime } from "./infrastructure/database/postgres-only-runtime.js";
import { createApp } from "./app.js";
import { connectPostgres, disconnectPostgres } from "./infrastructure/database/prisma.js";
import { connectRedis, disconnectRedis } from "./infrastructure/redis.js";
import { stopNotificationListener } from "./modules/notifications/notification-events.js";
import { logger } from "./infrastructure/logger.js";
import { cleanupVerificationEvidence } from "./modules/academic-profiles/verification-evidence-retention.service.js";
import { getSharedHomeOverview } from "./modules/home/home.postgres.js";
import { attachManuscriptCollaboration } from "./modules/workspaces/manuscript-collaboration.js";
import { startRevocationSubscriber, stopRevocationSubscriber } from "./modules/workspaces/manuscript-events.js";

enforcePostgresOnlyRuntime();

function printReadyBanner(port: number) {
  const url = `http://localhost:${port}`;
  // Pretty banner so the URL is obvious in the terminal. Printed to stderr-
  // adjacent stdout intentionally — Pino logs go through pino-pretty above,
  // this banner is a one-time human-facing readiness signal.
  const lines = [
    "",
    "  ┌──────────────────────────────────────────────────────────┐",
    "  │  🚀  Backend ready                                       │",
    `  │                                                          │`,
    `  │     Local:    ${url.padEnd(43)}│`,
    `  │     Health:   ${url}/health${" ".repeat(43 - (url + "/health").length)}│`,
    `  │     API:      ${url}/api/v1${" ".repeat(43 - (url + "/api/v1").length)}│`,
    `  │                                                          │`,
    `  │     Env:      ${env.NODE_ENV.padEnd(43)}│`,
    "  └──────────────────────────────────────────────────────────┘",
    "",
  ];
  for (const line of lines) console.log(line);
}

async function main() {
  await connectPostgres();
  logger.info("postgres connected");
  await connectRedis();
  startRevocationSubscriber();
  let cleaningEvidence = false;
  const cleanEvidence = async () => {
    if (cleaningEvidence) return;
    cleaningEvidence = true;
    try { await cleanupVerificationEvidence(); }
    catch { logger.warn("Private verification evidence cleanup failed; will retry"); }
    finally { cleaningEvidence = false; }
  };
  void cleanEvidence();
  const evidenceCleanupTimer = setInterval(() => void cleanEvidence(), 60 * 60 * 1000);
  evidenceCleanupTimer.unref();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "backend listening");
    printReadyBanner(env.PORT);
    // Fills the shared Home/Explore figures when they are missing or old, so the first visitor does not wait for them.
    getSharedHomeOverview().catch((err: unknown) => logger.warn({ err }, "home overview warm-up failed"));
  });
  const closeCollaboration = attachManuscriptCollaboration(server);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close();
    await closeCollaboration();
    await stopRevocationSubscriber();
    clearInterval(evidenceCleanupTimer);
    await disconnectPostgres();
    logger.info("postgres disconnected");
    await stopNotificationListener();
    await disconnectRedis();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.fatal({ err }, "failed to start backend");
  process.exit(1);
});
