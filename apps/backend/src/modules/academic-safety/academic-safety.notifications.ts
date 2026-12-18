import { getPrisma } from "../../infrastructure/database/prisma.js";
import { notificationService } from "../notifications/notification.service.js";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { classifySmtpFailure } from "../../infrastructure/mail/transactional-mail.js";

export async function dispatchAcademicSafetyNotifications() {
  try {
    const rows = await getPrisma().notification.findMany({ where: { eventKey: { startsWith: "ACADEMIC_SAFETY:" }, dispatchedAt: null }, take: 100, orderBy: { createdAt: "asc" } });
    for (const row of rows) { try { await notificationService.dispatch(row); } catch { logger.warn({ notificationId: row.id }, "Academic safety notification remains in outbox"); } }
  } catch { logger.warn("Academic safety notification outbox will retry"); }
}

export async function deliverAcademicSafetyEmail(id: string) {
  const db = getPrisma(), row = await db.notification.findUnique({ where: { id } });
  if (!row?.userId || row.emailStatus !== "PENDING" || !row.eventKey?.startsWith("ACADEMIC_SAFETY:")) return;
  const [user, profile] = await Promise.all([db.user.findUnique({ where: { id: row.userId } }), db.academicProfile.findUnique({ where: { userId: row.userId }, select: { notificationLocale: true } })]);
  const reportId = (row.emailPayload as { reportId?: string } | null)?.reportId;
  const report = reportId ? await db.academicProfileReport.findUnique({ where: { id: reportId } }) : null;
  const allowed = report && user?.isActive && user.accountStatus === "ACTIVE" && user.emailVerifiedAt && (user.id === report.targetUserId || user.id === report.reporterId || user.systemRole === "ADMIN");
  if (!allowed || env.EMAIL_DELIVERY_MODE !== "smtp") { await db.notification.updateMany({ where: { id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } }); return; }
  const claimed = await db.notification.updateMany({ where: { id, emailStatus: "PENDING" }, data: { emailStatus: "SENDING", emailClaimedAt: new Date() } });
  if (!claimed.count) return;
  try {
    const vi = profile?.notificationLocale === "vi";
    const subject = vi ? "LumiGap: Cập nhật về hồ sơ học thuật" : "LumiGap: Academic profile update";
    const path = user.systemRole === "ADMIN" && user.id !== report.targetUserId && user.id !== report.reporterId ? `/admin/trust-safety?scope=academic&case=${report.id}` : `/profile-reports?view=${user.id === report.targetUserId ? "received" : "reported"}&case=${report.id}`;
    const content = buildBrandedMail({ locale: vi ? "vi" : "en", kind: "account", subject, greeting: vi ? "Xin chào," : "Hello,", paragraphs: [vi ? "Có cập nhật về một trường hợp hồ sơ học thuật trên LumiGap. Đăng nhập để xem nội dung và phản hồi nếu cần." : "An academic profile case has an update on LumiGap. Sign in to view the update and any requested action."], cta: vi ? "Xem cập nhật" : "View update", url: new URL(path, webOrigin()).href, footer: "LumiGap" });
    const sent = await authMailService.sendAcademicSafety(user.email, subject, content);
    await db.notification.update({ where: { id }, data: { emailStatus: sent ? "SENT" : "SKIPPED", emailSentAt: sent ? new Date() : null } });
  } catch (error) {
    const failure = classifySmtpFailure(error);
    await db.notification.update({ where: { id }, data: { emailStatus: failure.outboxStatus } });
    logger.warn({ notificationId: id, code: failure.errorCode, retryable: failure.retryable }, "Academic safety email delivery failed");
    if (failure.retryable) throw error;
  }
}
