import { deliverAcademicSafetyEmail } from "../modules/academic-safety/academic-safety.notifications.js";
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

enforcePostgresOnlyRuntime();

const TREND_FOLLOW_JOB = "check-trend-follows";
const TREND_WARM_JOB = "warm-trend-scope";

interface NotificationJob {
  notificationId: string;
}

interface ExpoPushTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

interface ExpoPushResponse {
  data?: ExpoPushTicket | ExpoPushTicket[];
  errors?: Array<{ message?: string }>;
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

  const messages = tokens.map((device) => ({
    to: device.token,
    sound: "default",
    title: notification.title,
    body: notification.message,
    data: {
      notificationId: publicDatabaseId(notification),
      type: notification.type,
      paperId: notification.paperId ?? undefined,
      targetKind: notification.targetKind ?? (notification.paperId ? "paper" : undefined),
      targetId: notification.targetLegacyMongoId ?? notification.targetUuid ?? notification.paperId ?? undefined,
    },
  }));

  // TODO: Nit - Expo limits push requests to 100 messages per request. If a user has >100 registered
  // active devices, we should chunk the `messages` array into slices of 100 before posting to Expo.
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });

  if (!response.ok) {
    throw new Error(`Expo push request failed with HTTP ${response.status}`);
  }

  const payload = (await response.json()) as ExpoPushResponse;
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message ?? "Expo push error").join("; "));
  }

  // TODO: Technical Debt - Expo reports some dead/unregistered tokens asynchronously via receipts
  // (using getPushNotificationReceiptsAsync or the /getReceipts endpoint) later.
  // We currently only check the immediate ticket status for "DeviceNotRegistered". In the future,
  // we should implement a background sync to check receipts and disable dead tokens.
  const tickets = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
  const disabledTokens = tickets
    .map((ticket, index) => ({ ticket, token: tokens[index]?.token }))
    .filter(({ ticket, token }) => token && ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered")
    .map(({ token }) => token!);

  if (disabledTokens.length > 0) {
    await prisma.deviceToken.updateMany({ where: { token: { in: disabledTokens } }, data: { disabledAt: new Date() } });
  }
  await prisma.notification.update({ where: { id: notification.id }, data: { pushSentAt: new Date() } });

  logger.info(
    { notificationId, sent: tickets.filter((ticket) => ticket.status === "ok").length, disabled: disabledTokens.length },
    "push notification sent",
  );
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
  await notificationQueue.add(TREND_FOLLOW_JOB, {}, { repeat: { pattern: env.TREND_FOLLOW_CRON } });
  // Keeps the trend overview fast: its per-topic series are re-fetched before their cache entries expire.
  await notificationQueue.add(TREND_WARM_JOB, {}, { repeat: { pattern: env.TREND_WARM_CRON }, attempts: 2 });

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
  const maintenanceTimer = setInterval(() => void maintenance(), 60000);
  maintenanceTimer.unref();
  void maintenance();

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
