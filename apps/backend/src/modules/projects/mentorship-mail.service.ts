import { z } from "zod";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { dispatchMentorshipNotifications, type MentorshipEmailPayload, type MentorshipEvent } from "./mentorship-notifications.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { emailUrls } from "../../infrastructure/mail/email-url.js";
import { classifySmtpFailure } from "../../infrastructure/mail/transactional-mail.js";

const events = [
  "MENTORSHIP_REQUEST_RECEIVED",
  "MENTORSHIP_OFFER_RECEIVED",
  "MENTORSHIP_REQUEST_ACCEPTED",
  "MENTORSHIP_OFFER_ACCEPTED",
  "MENTORSHIP_REQUEST_DECLINED",
  "MENTORSHIP_OFFER_DECLINED",
  "MENTORSHIP_INFO_REQUESTED",
  "MENTORSHIP_TERMS_CHANGED",
  "MENTORSHIP_CANCELLED",
  "MENTORSHIP_EXPIRED",
  "MENTORSHIP_ENDED",
  "MENTORSHIP_SUGGESTED",
  "MENTORSHIP_SUGGESTION_PLANNED",
  "MENTORSHIP_SUGGESTION_INVITED",
  "MENTORSHIP_SUGGESTION_DISMISSED",
  "MENTORSHIP_POSITION_FILLED",
] as const;

const payloadSchema = z.object({
  event: z.enum(events),
  projectId: z.string().uuid(),
  projectTitle: z.string().max(100),
  actorName: z.string().max(200),
  requestId: z.string().uuid().optional(),
  expiresAt: z.string().datetime().optional(),
}).strict();

function formatDeadline(iso: string, vi: boolean): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  if (vi) {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
  }
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function buildMentorshipMail(
  payload: MentorshipEmailPayload,
  name: string,
  locale: "en" | "vi",
  origin: string,
) {
  const { projectTitle: project, actorName: actor } = payload;
  const vi = locale === "vi";

  const subjects: Record<MentorshipEvent, [string, string]> = {
    MENTORSHIP_POSITION_FILLED: [`Mentor position assigned for ${project}`, `Vị trí hướng dẫn của ${project} đã được phân công`],
    MENTORSHIP_SUGGESTED: [`A teammate suggested a lecturer for ${project}`, `Thành viên đề xuất giảng viên hướng dẫn cho ${project}`],
    MENTORSHIP_SUGGESTION_PLANNED: [`Suggested lecturer added to plan for ${project}`, `Đề xuất giảng viên đã được đưa vào kế hoạch mời cho ${project}`],
    MENTORSHIP_SUGGESTION_INVITED: [`Official invitation sent for your suggested lecturer in ${project}`, `Chủ dự án đã gửi lời mời hướng dẫn chính thức trong ${project}`],
    MENTORSHIP_SUGGESTION_DISMISSED: [`Update on your lecturer suggestion for ${project}`, `Cập nhật đề xuất giảng viên cho ${project}`],
    MENTORSHIP_REQUEST_RECEIVED: [`${actor} invited you to mentor ${project}`, `${actor} mời bạn hướng dẫn nghiên cứu cho ${project}`],
    MENTORSHIP_OFFER_RECEIVED: [`${actor} offered research guidance for ${project}`, `${actor} gửi đề nghị hướng dẫn nghiên cứu cho ${project}`],
    MENTORSHIP_REQUEST_ACCEPTED: [`${actor} accepted your mentorship invitation`, `${actor} đã chấp nhận lời mời hướng dẫn`],
    MENTORSHIP_OFFER_ACCEPTED: [`${project} accepted your mentorship proposal`, `Nhóm ${project} đã chấp nhận đề nghị hướng dẫn của bạn`],
    MENTORSHIP_REQUEST_DECLINED: [`Update on your mentorship invitation for ${project}`, `Cập nhật lời mời hướng dẫn ${project}`],
    MENTORSHIP_OFFER_DECLINED: [`Update on your mentorship proposal for ${project}`, `Cập nhật đề nghị hướng dẫn ${project}`],
    MENTORSHIP_INFO_REQUESTED: [`${actor} requested clarification for ${project}`, `${actor} gửi yêu cầu làm rõ cho ${project}`],
    MENTORSHIP_TERMS_CHANGED: [`${actor} updated mentorship terms for ${project}`, `${actor} đề xuất điều chỉnh nội dung hướng dẫn ${project}`],
    MENTORSHIP_CANCELLED: [`Mentorship invitation withdrawn for ${project}`, `Lời mời hướng dẫn ${project} đã được thu hồi`],
    MENTORSHIP_EXPIRED: [`Mentorship invitation expired for ${project}`, `Lời mời hướng dẫn ${project} đã hết hạn`],
    MENTORSHIP_ENDED: [`Research mentorship ended for ${project}`, `Đã kết thúc hướng dẫn nghiên cứu cho ${project}`],
  };

  const messages: Record<MentorshipEvent, [string, string]> = {
    MENTORSHIP_POSITION_FILLED: [
      "This mentorship position was assigned to another lecturer. Your invitation was closed automatically rather than declined.",
      "Vị trí hướng dẫn này đã được phân công cho giảng viên khác. Lời mời được đóng tự động và không ghi nhận là từ chối.",
    ],
    MENTORSHIP_SUGGESTED: [
      "Review the suggested lecturer inside Research Mentoring.",
      "Xem giảng viên được đề xuất trong mục Hướng dẫn nghiên cứu.",
    ],
    MENTORSHIP_SUGGESTION_PLANNED: [
      "Your suggested lecturer was added to the project's internal plan. No official invitation has been sent yet.",
      "Giảng viên bạn đề xuất đã được đưa vào kế hoạch tìm cố vấn nội bộ. Giảng viên chưa nhận được lời mời chính thức.",
    ],
    MENTORSHIP_SUGGESTION_INVITED: [
      "The project owner sent an official mentorship invitation to the lecturer you suggested.",
      "Chủ dự án đã gửi lời mời hướng dẫn chính thức đến giảng viên bạn đề xuất.",
    ],
    MENTORSHIP_SUGGESTION_DISMISSED: [
      "The project owner dismissed your internal lecturer suggestion.",
      "Chủ dự án đã bỏ qua đề xuất giảng viên nội bộ của bạn.",
    ],
    MENTORSHIP_REQUEST_RECEIVED: [
      `${actor} invited you to serve as research mentor for “${project}” on LumiGap. Review the project overview, team summary, and guidance expectations inside LumiGap before deciding. Opening the link does not accept the invitation.`,
      `${actor} mời bạn làm giảng viên hướng dẫn cho dự án “${project}” trên LumiGap. Vui lòng xem thông tin đề tài, nhóm nghiên cứu và kỳ vọng hướng dẫn trên LumiGap trước khi quyết định. Mở liên kết không tự động chấp nhận lời mời.`,
    ],
    MENTORSHIP_OFFER_RECEIVED: [
      `${actor} sent a research mentorship proposal for “${project}”. Review the lecturer's academic profile and proposed collaboration details before deciding.`,
      `${actor} đã gửi đề nghị hướng dẫn nghiên cứu cho dự án “${project}”. Vui lòng xem hồ sơ giảng viên và nội dung hợp tác trước khi quyết định.`,
    ],
    MENTORSHIP_REQUEST_ACCEPTED: [
      `${actor} accepted your mentorship invitation for “${project}”. You can now coordinate guidance within the shared mentorship scope configured for the project.`,
      `${actor} đã chấp nhận lời mời hướng dẫn cho dự án “${project}”. Nhóm có thể bắt đầu trao đổi và nhận góp ý trong phạm vi chia sẻ được cấp quyền của dự án.`,
    ],
    MENTORSHIP_OFFER_ACCEPTED: [
      `The team behind “${project}” accepted your mentorship proposal. You can now open its authorized mentoring view on LumiGap.`,
      `Nhóm nghiên cứu của dự án “${project}” đã chấp nhận đề nghị hướng dẫn của bạn. Bạn có thể mở không gian hướng dẫn được cấp quyền trên LumiGap.`,
    ],
    MENTORSHIP_REQUEST_DECLINED: [
      `The mentorship invitation for “${project}” was declined. You may continue exploring other available lecturers.`,
      `Lời mời hướng dẫn cho dự án “${project}” đã được từ chối. Bạn có thể tiếp tục tìm kiếm giảng viên phù hợp khác.`,
    ],
    MENTORSHIP_OFFER_DECLINED: [
      `The team decided not to proceed with the mentorship proposal for “${project}” at this time. No further action is required.`,
      `Nhóm chưa tiếp tục với đề nghị hướng dẫn cho dự án “${project}” vào lúc này. Bạn không cần thực hiện thêm thao tác.`,
    ],
    MENTORSHIP_INFO_REQUESTED: [
      `${actor} requested clarification regarding the mentorship invitation for “${project}”. Sign in to LumiGap to read the message and respond.`,
      `${actor} đã gửi yêu cầu làm rõ cho lời mời hướng dẫn dự án “${project}”. Vui lòng đăng nhập LumiGap để xem nội dung và phản hồi.`,
    ],
    MENTORSHIP_TERMS_CHANGED: [
      `${actor} proposed updated mentorship details for “${project}”. Review the latest version before deciding — mentorship activates only after both sides agree to the same version.`,
      `${actor} đã đề xuất điều chỉnh nội dung hướng dẫn cho dự án “${project}”. Vui lòng xem phiên bản mới trước khi quyết định — quan hệ hướng dẫn chỉ được kích hoạt khi cả hai bên đồng thuận cùng một phiên bản.`,
    ],
    MENTORSHIP_CANCELLED: [
      `${actor} withdrew the mentorship invitation for “${project}”. This invitation is no longer active and no response is needed.`,
      `${actor} đã thu hồi lời mời hướng dẫn cho dự án “${project}”. Lời mời này không còn hiệu lực và bạn không cần phản hồi thêm.`,
    ],
    MENTORSHIP_EXPIRED: [
      `The pending mentorship request for “${project}” has expired.`,
      `Lời mời hướng dẫn đang chờ phản hồi cho dự án “${project}” đã hết hạn.`,
    ],
    MENTORSHIP_ENDED: [
      `The research mentorship for “${project}” has ended. Mentor access is no longer active, while previous guidance remains preserved in project history.`,
      `Hoạt động hướng dẫn nghiên cứu cho dự án “${project}” đã kết thúc. Quyền truy cập hướng dẫn đã được thu hồi; các góp ý trước đây vẫn được lưu giữ trong lịch sử dự án.`,
    ],
  };

  const index = vi ? 1 : 0;
  const subject = subjects[payload.event][index];

  let url: string;
  if (["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_OFFER_RECEIVED", "MENTORSHIP_TERMS_CHANGED"].includes(payload.event)) {
    url = emailUrls.mentorshipIncoming(payload.projectId, payload.requestId, origin);
  } else if (payload.event === "MENTORSHIP_INFO_REQUESTED" && payload.requestId) {
    const conversation = new URL(emailUrls.mentorshipIncoming(payload.projectId, payload.requestId, origin));
    conversation.searchParams.set("invitationTab", "conversation");
    url = conversation.href;
  } else if (payload.event === "MENTORSHIP_INFO_REQUESTED" || payload.event === "MENTORSHIP_SUGGESTED") {
    url = emailUrls.projectSupport(payload.projectId, origin);
  } else if (payload.event.endsWith("_ACCEPTED")) {
    url = emailUrls.mentorshipActive(origin);
  } else if (payload.event === "MENTORSHIP_CANCELLED") {
    url = emailUrls.mentorshipHistory(origin, payload.projectId, payload.requestId);
  } else {
    url = emailUrls.mentorshipHistory(origin);
  }

  const cta = payload.event === "MENTORSHIP_REQUEST_RECEIVED"
    ? (vi ? "Xem lời mời hướng dẫn" : "Review mentorship invitation")
    : payload.event === "MENTORSHIP_OFFER_RECEIVED"
      ? (vi ? "Xem đề nghị hướng dẫn" : "Review mentorship proposal")
      : payload.event === "MENTORSHIP_INFO_REQUESTED"
        ? (vi ? "Xem & phản hồi làm rõ" : "View & reply")
        : payload.event === "MENTORSHIP_TERMS_CHANGED"
          ? (vi ? "Xem nội dung cập nhật" : "Review updated details")
          : payload.event === "MENTORSHIP_CANCELLED"
            ? (vi ? "Xem trạng thái lời mời" : "View invitation status")
            : (vi ? "Mở Hướng dẫn nghiên cứu" : "Open Research Mentoring");

  const deadlineText = payload.expiresAt && ["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_TERMS_CHANGED"].includes(payload.event)
    ? formatDeadline(payload.expiresAt, vi)
    : null;
  const contextRows = [
    { label: vi ? "Dự án" : "Project", value: project },
    { label: vi ? "Người gửi" : "From", value: actor },
    ...(deadlineText ? [{ label: vi ? "Hạn phản hồi" : "Response deadline", value: deadlineText }] : []),
  ];

  return {
    subject,
    ...buildBrandedMail({
      locale,
      kind: "notification",
      eyebrow: vi ? "Hướng dẫn nghiên cứu" : "Research mentoring",
      subject,
      greeting: vi ? `Xin chào ${name},` : `Hi ${name},`,
      paragraphs: [messages[payload.event][index]],
      contextRows,
      cta,
      url,
      footer: vi
        ? "Email tự động từ LumiGap. Bạn có thể bật hoặc tắt email hướng dẫn nghiên cứu trong cài đặt Hướng dẫn nghiên cứu."
        : "Automated email from LumiGap. Manage mentorship email preferences in Research Mentoring settings.",
    }),
  };
}

const INVITATION_EVENTS = new Set<MentorshipEvent>([
  "MENTORSHIP_REQUEST_RECEIVED",
  "MENTORSHIP_OFFER_RECEIVED",
  "MENTORSHIP_TERMS_CHANGED",
]);

export async function deliverMentorshipEmail(notificationId: string) {
  const db = getPrisma();
  const notification = await db.notification.findUnique({ where: { id: notificationId } });
  if (!notification || notification.emailStatus !== "PENDING" || !notification.userId) return;

  const [user, profile] = await Promise.all([
    db.user.findUnique({ where: { id: notification.userId } }),
    db.academicProfile.findUnique({ where: { userId: notification.userId } }),
  ]);
  const parsed = payloadSchema.safeParse(notification.emailPayload);

  const isInvitationEvent = parsed.success && INVITATION_EVENTS.has(parsed.data.event);
  // An outbox retry must not send an invitation that was withdrawn, expired, or accepted meanwhile.
  if (isInvitationEvent) {
    const invitation = parsed.data.requestId
      ? await db.mentorshipRequest.findFirst({ where: { id: parsed.data.requestId, projectId: parsed.data.projectId } })
      : null;
    if (!invitation || invitation.status !== "PENDING" || (invitation.expiresAt && invitation.expiresAt <= new Date())) {
      await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
      return;
    }
  } else if (parsed.success && parsed.data.event === "MENTORSHIP_CANCELLED" && parsed.data.requestId) {
    const cancelled = await db.mentorshipRequest.findFirst({ where: { id: parsed.data.requestId, projectId: parsed.data.projectId } });
    if (!cancelled || !["CANCELLED", "CANCELED_BY_PROJECT"].includes(cancelled.status)) {
      await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
      return;
    }
  }

  if (
    !parsed.success
    || !user?.isActive
    || user.accountStatus !== "ACTIVE"
    || !user.emailVerifiedAt
    || profile?.mentorshipEmailEnabled === false
    || env.EMAIL_DELIVERY_MODE !== "smtp"
  ) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  const content = buildMentorshipMail(
    parsed.data,
    user.fullName,
    profile?.notificationLocale === "vi" ? "vi" : "en",
    webOrigin(),
  );
  const claim = await db.notification.updateMany({
    where: { id: notificationId, emailStatus: "PENDING" },
    data: { emailStatus: "SENDING", emailClaimedAt: new Date() },
  });
  if (!claim.count) return;

  // Pre-SMTP race guard: re-verify invitation state after claiming SENDING so a concurrent withdrawal aborts before SMTP.
  if (isInvitationEvent && parsed.data.requestId) {
    const liveBeforeSend = await db.mentorshipRequest.findFirst({
      where: { id: parsed.data.requestId, projectId: parsed.data.projectId },
    });
    if (!liveBeforeSend || liveBeforeSend.status !== "PENDING" || (liveBeforeSend.expiresAt && liveBeforeSend.expiresAt <= new Date())) {
      await db.notification.update({
        where: { id: notificationId },
        data: { emailStatus: "SKIPPED", emailSentAt: null },
      });
      if (liveBeforeSend && ["CANCELLED", "CANCELED_BY_PROJECT"].includes(liveBeforeSend.status)) {
        await db.notification.updateMany({
          where: { eventKey: `MENTORSHIP_CANCELLED:${parsed.data.requestId}:${notification.userId}`, emailStatus: "PENDING" },
          data: { emailStatus: "SKIPPED" },
        });
      }
      return;
    }
  }

  let deliveredOrUncertain = false;
  try {
    const delivered = await authMailService.sendMentorship(user.email, content.subject, content);
    deliveredOrUncertain = Boolean(delivered);
    await db.notification.update({
      where: { id: notificationId },
      data: { emailStatus: delivered ? "SENT" : "SKIPPED", emailSentAt: delivered ? new Date() : null },
    });
  } catch (error) {
    const classification = classifySmtpFailure(error);
    if (classification.outboxStatus === "UNCERTAIN") deliveredOrUncertain = true;
    await db.notification.update({
      where: { id: notificationId },
      data: { emailStatus: classification.outboxStatus },
    });
    logger.warn(
      { notificationId, code: classification.errorCode, smtpCode: classification.smtpCode, retryable: classification.retryable },
      "Mentorship email delivery failed",
    );
    if (classification.retryable) throw error;
  }

  // Post-SMTP race guard: if the invitation was withdrawn while SMTP was in-flight and delivery succeeded or is uncertain,
  // promote any skipped withdrawal notification for this recipient to PENDING so they receive the short withdrawal email.
  if (deliveredOrUncertain && isInvitationEvent && parsed.data.requestId) {
    const liveAfterSend = await db.mentorshipRequest.findFirst({
      where: { id: parsed.data.requestId, projectId: parsed.data.projectId },
    });
    if (liveAfterSend && ["CANCELLED", "CANCELED_BY_PROJECT"].includes(liveAfterSend.status)) {
      const promoted = await db.notification.updateMany({
        where: {
          eventKey: `MENTORSHIP_CANCELLED:${parsed.data.requestId}:${notification.userId}`,
          emailStatus: "SKIPPED",
        },
        data: { emailStatus: "PENDING", dispatchedAt: null },
      });
      if (promoted.count > 0) {
        await dispatchMentorshipNotifications();
      }
    }
  }
}
