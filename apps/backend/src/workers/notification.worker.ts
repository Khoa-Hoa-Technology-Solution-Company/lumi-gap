import { deliverAcademicSafetyEmail } from "../modules/academic-safety/academic-safety.notifications.js";
import { remindPendingAttributions } from "../modules/workspaces/manuscript-attribution.service.js";
import { maintainScreeningCases } from "../modules/projects/screening-case-maintenance.js";
import { Worker } from "bullmq";
import { enforcePostgresOnlyRuntime } from "../infrastructure/database/postgres-only-runtime.js";
import { connectPostgres, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { getPrisma } from "../infrastructure/database/prisma.js";
import { parseDatabaseId, publicDatabaseId } from "../infrastructure/database/database-id.js";
import { makeConnection, QUEUE_NAMES } from "../infrastructure/queue.js";
import { logger } from "../infrastructure/logger.js";
import { startWorkerHeartbeat } from "../infrastructure/worker-heartbeat.js";
import { deliverMentorshipEmail } from "../modules/projects/mentorship-mail.service.js";
import { deliverLecturerVerificationEmail } from "../modules/academic-profiles/lecturer-verification-delivery.service.js";
import { projectMentorshipService } from "../modules/projects/project-mentorship.service.js";
import { projectService } from "../modules/projects/project.service.js";
import { notificationService } from "../modules/notifications/notification.service.js";
import { reviewNotificationRecoveryConditions } from "../modules/reviews/review-notifications.js";
import { notificationQueue } from "../infrastructure/queue.js";
import { deliverProjectInvitationEmail, recoverProjectInvitationEmails } from "../modules/projects/project-invitation-delivery.js";
import { canDeliverWorkspaceNotification } from "../modules/projects/workspace-notification-access.js";
import { deliverContributionsEmail } from "../modules/projects/contributions-mail.service.js";
import { deliverReviewEmail } from "../modules/reviews/review-mail.service.js";
import { trendFollowService } from "../modules/trends/trend-follow.service.js";
import { trendService } from "../modules/trends/trend.service.js";
import { env } from "../config/env.js";
import { deliverLocalizedPush } from "../modules/notifications/push-delivery.js";
import { renderNotification } from "../modules/notifications/notification-messages.js";
import { payosService } from "../modules/credits/payos.service.js";
import { runOpsMonitorTick, sendOpsDigest } from "../modules/admin-ops/ops-monitor.service.js";

enforcePostgresOnlyRuntime();

const ATTRIBUTION_REMINDERS_JOB = "remind-pending-attributions";
const TREND_FOLLOW_JOB = "check-trend-follows";
const TREND_WARM_JOB = "warm-trend-scope";
const OPS_MONITOR_JOB = "ops-monitor-tick";
const OPS_DIGEST_JOB = "ops-daily-digest";

interface NotificationJob {
  notificationId: string;
}

async function sendPush(notificationId: string): Promise<void> {
  const parsed = parseDatabaseId(notificationId);
  if (!parsed) return;
  const prisma = getPrisma();
  const notification = await prisma.notification.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
  });
  // Retired feature: do not deliver previously queued recovery emails or push links.
  if (notification && (notification.type.startsWith("ORCID_RECOVERY_") || notification.eventKey?.startsWith("ORCID_RECOVERY_"))) {
    await prisma.notification.updateMany({ where: { id: notification.id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }
  if (notification?.eventKey?.startsWith("PROJECT_INVITATION_") && notification.emailStatus === "PENDING") await deliverProjectInvitationEmail(notification.id);
  if (!notification?.userId) {
    logger.info({ notificationId }, "notification has no user target; skipping push");
    return;
  }
  if (notification.emailStatus === "PENDING") {
    const key = notification.eventKey ?? "";
    if (key.startsWith("ACADEMIC_SAFETY:")) {
      await deliverAcademicSafetyEmail(notification.id);
    } else if (key.startsWith("CONTRIBUTIONS:")) {
      await deliverContributionsEmail(notification.id);
    } else if (key.startsWith("LECTURER_VERIFICATION_")) {
      await deliverLecturerVerificationEmail(notification.id);
    } else if (key.startsWith("MENTORSHIP_")) {
      await deliverMentorshipEmail(notification.id);
    } else if (key.startsWith("REVIEW_") || key.startsWith("MENTOR_REVIEW_") || key.startsWith("REVISION_")) {
      await deliverReviewEmail(notification.id);
    }
  }
  if (notification.pushSentAt) return;
  if (!await canDeliverWorkspaceNotification(notification)) {
    await prisma.notification.update({ where: { id: notification.id }, data: { pushSentAt: new Date() } });
    return;
  }

  const tokens = await prisma.deviceToken.findMany({ where: { userId: notification.userId, disabledAt: null } });
  if (tokens.length === 0) {
    logger.info({ notificationId }, "no device tokens for notification target");
    await prisma.notification.update({ where: { id: notification.id }, data: { pushSentAt: new Date() } });
    return;
  }

  const data = Object.fromEntries(
    Object.entries({
      notificationId: publicDatabaseId(notification),
      type: notification.type,
      paperId: notification.paperId ?? undefined,
      targetKind: notification.targetKind ?? (notification.paperId ? "paper" : undefined),
      targetId: notification.targetLegacyMongoId ?? notification.targetUuid ?? notification.paperId ?? undefined,
    }).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0),
  );
  // Each device gets the text in its app language.
  const outcome = await deliverLocalizedPush(tokens, (locale) => {
    const text = renderNotification(notification, locale);
    return { title: text.title, body: text.message,
      // FCM data values must be strings; absent values are left out.
      data };
  });

  if (outcome.disable.length > 0) {
    await prisma.deviceToken.updateMany({ where: { token: { in: outcome.disable }, disabledAt: null }, data: { disabledAt: new Date() } });
  }
  // Nothing reached any device and a provider was briefly unavailable: let BullMQ retry.
  // When at least one device got it, the push counts as sent so a retry never duplicates it.
  if (outcome.retry) throw new Error("Push providers temporarily unavailable; will retry");
  await prisma.notification.update({ where: { id: notification.id }, data: { pushSentAt: new Date() } });

  logger.info({ notificationId, sent: outcome.sent, disabled: outcome.disable.length }, "push notification sent");
}

async function main() {
  await connectPostgres();
  const stopHeartbeat = startWorkerHeartbeat({
    workerName: "worker:notifications",
    queueName: QUEUE_NAMES.notifications,
  });

  const worker = new Worker(
    QUEUE_NAMES.notifications,
    async (job) => {
      if (job.name === ATTRIBUTION_REMINDERS_JOB) return remindPendingAttributions();
      if (job.name === TREND_FOLLOW_JOB) {
        const result = await trendFollowService.checkFollowedTopics();
        logger.info({ jobId: job.id, ...result }, "followed trend topics checked");
        return;
      }
      if (job.name === TREND_WARM_JOB) {
        const result = await trendService.warmScope();
        logger.info({ jobId: job.id, ...result }, "trend scope series warmed");
        return;
      }
      if (job.name === OPS_MONITOR_JOB) {
        const result = await runOpsMonitorTick();
        if (result.raised.length || result.resolved.length || result.workerEvents) logger.info({ jobId: job.id, ...result }, "operations monitor tick");
        return;
      }
      if (job.name === OPS_DIGEST_JOB) {
        logger.info({ jobId: job.id, ...(await sendOpsDigest()) }, "operations digest sent");
        return;
      }
      const { notificationId } = job.data as NotificationJob;
      logger.info({ jobId: job.id, notificationId, attempt: job.attemptsMade + 1 }, "notification push job received");
      await sendPush(notificationId);
    },
    { connection: makeConnection(), concurrency: 5 },
  );

  worker.on("completed", (job) => logger.info({ jobId: job.id }, "notification push job completed"));
  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, attempt: job?.attemptsMade, err }, "notification push job failed");
  });

  // Daily verdict check of followed trend topics. BullMQ dedups by repeat key, so restarts do not stack schedules.
  await notificationQueue.add(ATTRIBUTION_REMINDERS_JOB, {}, { repeat: { every: 60 * 60 * 1000 } });
  await notificationQueue.add(TREND_FOLLOW_JOB, {}, { repeat: { pattern: env.TREND_FOLLOW_CRON } });
  // Keeps the trend overview fast: its per-topic series are re-fetched before their cache entries expire.
  await notificationQueue.add(TREND_WARM_JOB, {}, { repeat: { pattern: env.TREND_WARM_CRON }, attempts: 2 });
  // Operations monitor and daily digest for admins. Schedulers are upserted by id, so restarts and config changes
  // replace the schedule instead of stacking one; a failed tick is not retried because the next one runs anyway.
  if (env.OPS_MONITOR_ENABLED) {
    const once = { attempts: 1, removeOnComplete: { count: 20 }, removeOnFail: { count: 50 } };
    await notificationQueue.upsertJobScheduler(OPS_MONITOR_JOB, { every: env.OPS_MONITOR_INTERVAL_MS }, { name: OPS_MONITOR_JOB, opts: once });
    await notificationQueue.upsertJobScheduler(OPS_DIGEST_JOB, { pattern: env.OPS_DIGEST_CRON }, { name: OPS_DIGEST_JOB, opts: { ...once, attempts: 2 } });
  } else {
    await notificationQueue.removeJobScheduler(OPS_MONITOR_JOB);
    await notificationQueue.removeJobScheduler(OPS_DIGEST_JOB);
  }

  let maintenanceRunning = false;
  const maintenance = async () => {
    if (maintenanceRunning) return;
    maintenanceRunning = true;
    try {
      const db = getPrisma();
      // A worker that died after sending cannot know SMTP delivery outcome.
      await db.notification.updateMany({ where: { emailStatus: "SENDING", emailClaimedAt: { lt: new Date(Date.now() - 5 * 60000) } }, data: { emailStatus: "UNCERTAIN" } });
      await projectMentorshipService.expireRequests();
      await projectService.purgeExpiredTrashedProjects();
      await maintainScreeningCases();
      await recoverProjectInvitationEmails();
      // Drain the existing outbox in stable pages so older pending rows cannot starve later notifications.
      const recoveryStartedAt = new Date();
      let cursor: string | undefined;
      for (;;) {
        const rows = await db.notification.findMany({ where: { createdAt: { lte: recoveryStartedAt }, userId: { not: null }, AND: [{ OR: [{ eventKey: { startsWith: "ACADEMIC_SAFETY:" } }, ...reviewNotificationRecoveryConditions, { eventKey: { startsWith: "MENTORSHIP_" } }, { eventKey: { startsWith: "PROJECT_INVITATION_" } }, { eventKey: { startsWith: "LECTURER_VERIFICATION_" } }, { eventKey: { startsWith: "WORKSPACE:" } }, { eventKey: { startsWith: "CONTRIBUTIONS:" } }] }, { OR: [{ dispatchedAt: null }, { emailStatus: "PENDING" }, { pushSentAt: null }] }] }, take: 100, orderBy: [{ createdAt: "asc" }, { id: "asc" }], ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
        for (const row of rows) {
          const job = await notificationQueue.getJob(publicDatabaseId(row));
          if (job && await job.isFailed()) await job.retry();
          else if (job && await job.isCompleted()) { await job.remove(); await notificationService.dispatch(row); }
          else if (!job) await notificationService.dispatch(row);
        }
        if (rows.length < 100) break;
        cursor = rows[rows.length - 1]!.id;
      }
    } catch (err) { logger.warn({ err }, "Notification recovery will retry on the next maintenance tick"); }
    finally { maintenanceRunning = false; }
  };
  // PayOS orders past their link expiry: credit missed payments, close cancelled or expired links.
  let paymentSweepRunning = false;
  const paymentSweep = async () => {
    if (paymentSweepRunning) return;
    paymentSweepRunning = true;
    try {
      const result = await payosService.expireStaleOrders();
      if (result.checked > 0) logger.info(result, "stale PayOS orders reconciled");
    } catch (err) { logger.warn({ err }, "PayOS order sweep will retry on the next maintenance tick"); }
    finally { paymentSweepRunning = false; }
  };
  const maintenanceTimer = setInterval(() => { void maintenance(); void paymentSweep(); }, 60000);
  maintenanceTimer.unref();
  void maintenance();
  void paymentSweep();

  logger.info("notification worker listening on notifications queue");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "notification worker shutting down");
    clearInterval(maintenanceTimer);
    await stopHeartbeat();
    await worker.close();
    await disconnectPostgres();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.fatal({ err }, "notification worker crashed on startup");
  process.exit(1);
});
