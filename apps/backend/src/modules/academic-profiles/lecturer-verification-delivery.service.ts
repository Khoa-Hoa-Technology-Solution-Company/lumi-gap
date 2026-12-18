import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText, renderMessage, type NotificationMessageKey } from "../notifications/notification-messages.js";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { emailUrls } from "../../infrastructure/mail/email-url.js";
import { classifySmtpFailure } from "../../infrastructure/mail/transactional-mail.js";

const events = [
  "LECTURER_VERIFICATION_SUBMITTED",
  "LECTURER_VERIFICATION_SUPPLEMENTED",
  "LECTURER_VERIFICATION_APPROVED",
  "LECTURER_VERIFICATION_REJECTED",
  "LECTURER_VERIFICATION_MORE_INFO_REQUIRED",
  "LECTURER_VERIFICATION_REVOKED",
] as const;
export type LecturerDeliveryEvent = typeof events[number];
const payloadSchema = z.object({
  event: z.enum(events), requestId: z.string().uuid(),
  institutionName: z.string().max(300).optional(), position: z.string().max(200).optional(),
  applicantMessage: z.string().max(1000).optional(), revision: z.number().int().positive().optional(),
}).strict();
type MailContext = Pick<z.infer<typeof payloadSchema>, "institutionName" | "position" | "applicantMessage" | "revision">;
const publicText = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) || undefined : undefined;
function mailContext(request: { metadata: Prisma.JsonValue; rejectionReason: string | null; revision: number }): MailContext {
  const metadata = request.metadata && typeof request.metadata === "object" && !Array.isArray(request.metadata) ? request.metadata : {};
  return {
    institutionName: publicText(metadata.institutionName, 300), position: publicText(metadata.positionTitle ?? metadata.targetValue, 200),
    applicantMessage: publicText(request.rejectionReason ?? metadata.applicantMessage, 1000), revision: request.revision,
  };
}
const EVENT_TEXT = {
  LECTURER_VERIFICATION_SUBMITTED: "lecturer.submitted",
  LECTURER_VERIFICATION_SUPPLEMENTED: "lecturer.supplemented",
  LECTURER_VERIFICATION_APPROVED: "lecturer.approved",
  LECTURER_VERIFICATION_REJECTED: "lecturer.rejected",
  LECTURER_VERIFICATION_MORE_INFO_REQUIRED: "lecturer.more_info_required",
  LECTURER_VERIFICATION_REVOKED: "lecturer.revoked",
} as const satisfies Record<LecturerDeliveryEvent, NotificationMessageKey>;
/** The event's title and message without the administrator's note, for the email. */
function eventText(event: LecturerDeliveryEvent, locale: "en" | "vi") {
  return renderMessage(EVENT_TEXT[event], { note: "" }, locale)!;
}

export async function lecturerVerificationNotification(tx: Prisma.TransactionClient, event: LecturerDeliveryEvent, request: { id: string; userId: string; academicProfileId: string | null }) {
  const evidence = await tx.verificationEvidence.findUniqueOrThrow({ where: { id: request.id }, select: { metadata: true, rejectionReason: true, revision: true } });
  const context = mailContext(evidence);
  // A decision carries the administrator's message on its own line; a submission has none.
  const note = ["LECTURER_VERIFICATION_APPROVED", "LECTURER_VERIFICATION_REJECTED", "LECTURER_VERIFICATION_MORE_INFO_REQUIRED", "LECTURER_VERIFICATION_REVOKED"].includes(event) ? context.applicantMessage ?? "" : "";
  const recipientRow = await notificationService.create({ userId: request.userId, ...notificationText(EVENT_TEXT[event], { note }),
    type: event, eventKey: `${event}:${request.id}:${request.userId}`, targetKind: "academic_profile", targetId: request.academicProfileId ?? undefined,
    emailPayload: { event, requestId: request.id, ...context } as Prisma.InputJsonObject, emailStatus: "PENDING",
  }, tx);
  if (["LECTURER_VERIFICATION_SUBMITTED", "LECTURER_VERIFICATION_SUPPLEMENTED"].includes(event)) await notificationService.create({ role: "admin",
    ...notificationText(event === "LECTURER_VERIFICATION_SUPPLEMENTED" ? "lecturer.supplement_review_requested" : "lecturer.review_requested", {
      context: [context.institutionName, context.position].filter(Boolean).map(part => `${part} · `).join(""), revision: context.revision ?? 1,
    }),
    type: "LECTURER_VERIFICATION_REVIEW_REQUESTED", eventKey: `LECTURER_VERIFICATION_REVIEW_REQUESTED:${request.id}`, emailPayload: { requestId: request.id }, emailStatus: "SKIPPED" }, tx);
  return recipientRow;
}

/** Enqueue immediately after commit so lecturer emails send right away; durable outbox recovers if Redis is down. */
export async function dispatchLecturerVerificationNotification(row: { id: string; legacyMongoId: string | null; userId: string | null } | null | undefined) {
  if (!row?.userId) return;
  try {
    await notificationService.dispatch(row);
  } catch {
    logger.warn({ notificationId: row.id }, "Lecturer verification notification persisted; worker will retry dispatch");
  }
}

export function buildLecturerVerificationMail(event: LecturerDeliveryEvent, requestId: string, name: string, locale: "en" | "vi", origin: string, context: MailContext = {}) {
  const vi = locale === "vi", text = eventText(event, locale), subject = text.title;
  const url = emailUrls.lecturerVerification(requestId, origin);
  const cta = event === "LECTURER_VERIFICATION_MORE_INFO_REQUIRED"
    ? (vi ? "Xem yêu cầu bổ sung" : "View requested information")
    : event === "LECTURER_VERIFICATION_REJECTED"
      ? (vi ? "Xem kết quả xét duyệt" : "View review result")
      : event === "LECTURER_VERIFICATION_REVOKED"
        ? (vi ? "Nộp lại minh chứng cập nhật" : "Submit updated evidence")
        : (vi ? "Xem trạng thái xác minh" : "View verification status");
  const claim = [context.institutionName, context.position].filter(Boolean).join(" · ");
  const feedback = ["LECTURER_VERIFICATION_APPROVED", "LECTURER_VERIFICATION_MORE_INFO_REQUIRED", "LECTURER_VERIFICATION_REJECTED", "LECTURER_VERIFICATION_REVOKED"].includes(event) && context.applicantMessage;
  const feedbackLabel = event === "LECTURER_VERIFICATION_APPROVED"
    ? (vi ? "Lời nhắn từ quản trị viên" : "Message from administrator")
    : event === "LECTURER_VERIFICATION_MORE_INFO_REQUIRED"
      ? (vi ? "Nội dung cần bổ sung" : "Requested information")
      : (vi ? "Lý do" : "Reason");
  const contextRows: Array<{ label: string; value: string }> = [];
  if (context.institutionName) contextRows.push({ label: vi ? "Đơn vị công tác" : "Institution", value: context.institutionName });
  if (context.position) contextRows.push({ label: vi ? "Chức danh" : "Position", value: context.position });
  if (event === "LECTURER_VERIFICATION_SUPPLEMENTED" && context.revision) {
    contextRows.push({ label: vi ? "Phiên bản hồ sơ" : "Request revision", value: String(context.revision) });
  }

  return {
    subject,
    ...buildBrandedMail({
      locale,
      kind: "account",
      eyebrow: vi ? "Xác minh hồ sơ học thuật" : "Lecturer verification",
      subject,
      greeting: vi ? `Xin chào ${name},` : `Hi ${name},`,
      paragraphs: [
        ...(claim && contextRows.length === 0 ? [claim] : []),
        text.message,
        ...(feedback ? [`${feedbackLabel}: ${feedback}`] : []),
      ],
      contextRows: contextRows.length > 0 ? contextRows : undefined,
      cta,
      url,
      footer: vi ? "Email tự động về yêu cầu xác minh của bạn trên LumiGap." : "Automated email about your verification request on LumiGap.",
    }),
  };
}

export async function deliverLecturerVerificationEmail(notificationId: string) {
  const db = getPrisma(), row = await db.notification.findUnique({ where: { id: notificationId } });
  if (!row?.userId || row.emailStatus !== "PENDING") return;
  const parsed = payloadSchema.safeParse(row.emailPayload);
  const [user, profile] = await Promise.all([db.user.findUnique({ where: { id: row.userId } }), db.academicProfile.findUnique({ where: { userId: row.userId } })]);
  if (!parsed.success || !user?.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt || env.EMAIL_DELIVERY_MODE !== "smtp") {
    await db.notification.updateMany({ where: { id: row.id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } }); return;
  }
  const request = await db.verificationEvidence.findFirst({ where: { id: parsed.data.requestId, userId: row.userId } });
  const expectedStatus = parsed.data.event === "LECTURER_VERIFICATION_APPROVED"
    ? "VERIFIED"
    : parsed.data.event === "LECTURER_VERIFICATION_REJECTED"
      ? "REJECTED"
      : parsed.data.event === "LECTURER_VERIFICATION_MORE_INFO_REQUIRED"
        ? "NEEDS_MORE_INFORMATION"
        : parsed.data.event === "LECTURER_VERIFICATION_REVOKED"
          ? "INVALIDATED"
          : "PENDING";
  // A delayed email must not ask the applicant to act on a superseded request.
  if (
    !request
    || request.status !== expectedStatus
    || (parsed.data.event !== "LECTURER_VERIFICATION_REVOKED" && (request.invalidatedAt || request.supersededAt))
  ) {
    await db.notification.updateMany({ where: { id: row.id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }
  const mail = buildLecturerVerificationMail(parsed.data.event, request.id, user.fullName, profile?.notificationLocale === "vi" ? "vi" : "en", webOrigin(), { ...mailContext(request), ...parsed.data });
  const claim = await db.notification.updateMany({ where: { id: row.id, emailStatus: "PENDING" }, data: { emailStatus: "SENDING", emailClaimedAt: new Date() } });
  if (!claim.count) return;
  try {
    const sent = await authMailService.sendLecturerVerification(user.email, mail);
    await db.notification.update({ where: { id: row.id }, data: { emailStatus: sent ? "SENT" : "SKIPPED", emailSentAt: sent ? new Date() : null } });
  } catch (error) {
    const classification = classifySmtpFailure(error);
    await db.notification.update({ where: { id: row.id }, data: { emailStatus: classification.outboxStatus } });
    logger.warn({ notificationId, code: classification.errorCode, smtpCode: classification.smtpCode, retryable: classification.retryable }, "Lecturer verification email delivery failed");
    if (classification.retryable) throw error;
  }
}
