import { z } from "zod";
import type { OrcidRecoveryRequest, Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationService } from "../notifications/notification.service.js";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { classifySmtpFailure } from "../../infrastructure/mail/transactional-mail.js";

const payloadSchema = z.object({ requestId: z.string().uuid(), event: z.string().regex(/^[A-Z_]{1,32}$/) }).strict();
export async function orcidRecoveryNotification(tx: Prisma.TransactionClient, row: OrcidRecoveryRequest, event: string, adminNotice = false) {
  for (const userId of [row.sourceUserId, row.destinationUserId]) {
    const profile = await tx.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } });
    const vi = profile?.notificationLocale === "vi";
    await notificationService.create({
      userId, type: `ORCID_RECOVERY_${event}`, eventKey: `ORCID_RECOVERY_${event}:${row.id}:${row.version}:${userId}`,
      title: vi ? "Cập nhật yêu cầu liên kết ORCID" : "ORCID association request update",
      message: vi ? "Mở hồ sơ học thuật để xem yêu cầu, xác nhận hoặc báo cáo yêu cầu không được phép. Liên kết chỉ chuyển sau khi quyền sở hữu được xác minh." : "Open your academic profile to review, confirm or dispute this request. Ownership verification is required before any transfer.",
      emailPayload: { requestId: row.id, event }, emailStatus: "PENDING",
    }, tx);
  }
  if (adminNotice) await notificationService.create({ role: "admin", type: "ORCID_RECOVERY_REVIEW_REQUIRED", eventKey: `ORCID_RECOVERY_REVIEW_REQUIRED:${row.id}:${row.version}`, title: "ORCID recovery review", message: "An ORCID association request requires ownership verification or dispute review.", emailPayload: { requestId: row.id, event }, emailStatus: "SKIPPED" }, tx);
}
export async function dispatchOrcidRecoveryNotifications() {
  try {
    const rows = await getPrisma().notification.findMany({ where: { eventKey: { startsWith: "ORCID_RECOVERY_" }, userId: { not: null }, dispatchedAt: null }, take: 50, orderBy: { createdAt: "asc" } });
    for (const row of rows) {
      try { await notificationService.dispatch(row); } catch { logger.warn({ notificationId: row.id }, "ORCID recovery notification queued for retry"); }
    }
  } catch { logger.warn("ORCID recovery notification outbox will retry"); }
}
export async function deliverOrcidRecoveryEmail(notificationId: string) {
  const db = getPrisma(), row = await db.notification.findUnique({ where: { id: notificationId } });
  if (!row?.userId || row.emailStatus !== "PENDING") return;
  const payload = payloadSchema.safeParse(row.emailPayload);
  const [user, profile] = await Promise.all([db.user.findUnique({ where: { id: row.userId } }), db.academicProfile.findUnique({ where: { userId: row.userId }, select: { notificationLocale: true } })]);
  const request = payload.success ? await db.orcidRecoveryRequest.findUnique({ where: { id: payload.data.requestId } }) : null;
  if (!payload.success || !user?.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt || !request || ![request.sourceUserId, request.destinationUserId].includes(user.id) || env.EMAIL_DELIVERY_MODE !== "smtp") {
    await db.notification.updateMany({ where: { id: row.id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } }); return;
  }
  const vi = profile?.notificationLocale === "vi";
  const subject = vi ? "Kiểm tra yêu cầu liên kết ORCID của bạn" : "Review your ORCID association request";
  const content = buildBrandedMail({
    locale: vi ? "vi" : "en", subject, greeting: vi ? "Xin chào," : "Hello,", kind: "security",
    paragraphs: [vi ? "Có cập nhật về yêu cầu liên kết ORCID trên tài khoản LumiGap của bạn. Hãy đăng nhập để xem trạng thái hiện tại. Nếu bạn không cho phép yêu cầu này, hãy báo cáo ngay trong hồ sơ học thuật." : "There is an update to an ORCID association request involving your LumiGap account. Sign in to review the current status. If you did not authorize this request, report it from your academic profile."],
    cta: vi ? "Kiểm tra yêu cầu" : "Review request", url: new URL(`/profile?tab=academic&orcidRecovery=${request.id}`, webOrigin()).href,
  });
  const claim = await db.notification.updateMany({ where: { id: row.id, emailStatus: "PENDING" }, data: { emailStatus: "SENDING", emailClaimedAt: new Date() } });
  if (!claim.count) return;
  try {
    const sent = await authMailService.sendOrcidRecovery(user.email, subject, content);
    await db.notification.update({ where: { id: row.id }, data: { emailStatus: sent ? "SENT" : "SKIPPED", emailSentAt: sent ? new Date() : null } });
  } catch (error) {
    const failure = classifySmtpFailure(error);
    await db.notification.update({ where: { id: row.id }, data: { emailStatus: failure.outboxStatus } });
    logger.warn({ notificationId: row.id, code: failure.errorCode }, "ORCID recovery email delivery failed");
    if (failure.retryable) throw error;
  }
}
