import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationService } from "../notifications/notification.service.js";

export type MentorshipEvent = "MENTORSHIP_REQUEST_RECEIVED" | "MENTORSHIP_OFFER_RECEIVED" | "MENTORSHIP_REQUEST_ACCEPTED"
  | "MENTORSHIP_OFFER_ACCEPTED" | "MENTORSHIP_REQUEST_DECLINED" | "MENTORSHIP_OFFER_DECLINED" | "MENTORSHIP_INFO_REQUESTED"
  | "MENTORSHIP_TERMS_CHANGED" | "MENTORSHIP_CANCELLED" | "MENTORSHIP_EXPIRED" | "MENTORSHIP_ENDED" | "MENTORSHIP_SUGGESTED"
  | "MENTORSHIP_SUGGESTION_PLANNED" | "MENTORSHIP_SUGGESTION_INVITED" | "MENTORSHIP_SUGGESTION_DISMISSED"
  | "MENTORSHIP_POSITION_FILLED";
export interface MentorshipEmailPayload {
  event: MentorshipEvent;
  projectId: string;
  projectTitle: string;
  actorName: string;
  requestId?: string;
  expiresAt?: string;
}

// Persist through the existing Notification store inside the domain transaction.
export async function mentorshipNotification(tx: Prisma.TransactionClient, input: {
  event: MentorshipEvent; recordId: string; projectId: string; projectTitle: string; actorId: string; recipients: string[]; eventSuffix?: string;
  expiresAt?: Date | string | null;
  emailStatus?: "PENDING" | "SKIPPED";
  customMessage?: { vi: string; en: string };
}) {
  const actor = await tx.user.findUniqueOrThrow({ where: { id: input.actorId }, select: { fullName: true } });
  const expiresAtIso = input.expiresAt instanceof Date
    ? input.expiresAt.toISOString()
    : typeof input.expiresAt === "string" && input.expiresAt.trim()
      ? input.expiresAt
      : undefined;
  const payload: MentorshipEmailPayload = {
    event: input.event,
    projectId: input.projectId,
    projectTitle: input.projectTitle,
    actorName: actor.fullName,
    ...(["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_OFFER_RECEIVED", "MENTORSHIP_INFO_REQUESTED", "MENTORSHIP_TERMS_CHANGED", "MENTORSHIP_CANCELLED"].includes(input.event) ? { requestId: input.recordId } : {}),
    ...(expiresAtIso ? { expiresAt: expiresAtIso } : {}),
  };
  for (const userId of [...new Set(input.recipients)].filter(id => id !== input.actorId || input.event === "MENTORSHIP_EXPIRED")) {
    const preference = await tx.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } });
    const vi = preference?.notificationLocale === "vi";
    const labels: Record<MentorshipEvent, [string, string]> = {
      MENTORSHIP_POSITION_FILLED: ["Mentor position assigned", "Vị trí mentor đã có người nhận"],
      MENTORSHIP_SUGGESTED: ["Mentor suggested by your team", "Thành viên đề xuất cố vấn"],
      MENTORSHIP_SUGGESTION_PLANNED: ["Suggested mentor added to recruitment plan", "Đề xuất cố vấn được đưa vào kế hoạch mời"],
      MENTORSHIP_SUGGESTION_INVITED: ["Official invitation sent to suggested mentor", "Chủ dự án đã gửi lời mời chính thức"],
      MENTORSHIP_SUGGESTION_DISMISSED: ["Mentor suggestion dismissed", "Đề xuất cố vấn đã được bỏ qua"],
      MENTORSHIP_REQUEST_RECEIVED: ["Mentorship invitation", "Lời mời hướng dẫn"], MENTORSHIP_OFFER_RECEIVED: ["Mentorship proposal received", "Đề nghị hướng dẫn mới"],
      MENTORSHIP_REQUEST_ACCEPTED: ["Mentorship invitation accepted", "Đã chấp nhận lời mời hướng dẫn"], MENTORSHIP_OFFER_ACCEPTED: ["Mentorship proposal accepted", "Đã chấp nhận đề nghị hướng dẫn"],
      MENTORSHIP_REQUEST_DECLINED: ["Mentorship invitation declined", "Đã từ chối lời mời hướng dẫn"], MENTORSHIP_OFFER_DECLINED: ["Mentorship proposal declined", "Đã từ chối đề nghị hướng dẫn"],
      MENTORSHIP_INFO_REQUESTED: ["New mentorship clarification", "Có trao đổi làm rõ mới"],
      MENTORSHIP_TERMS_CHANGED: ["Mentorship terms update proposed", "Có đề xuất điều chỉnh điều kiện hướng dẫn"],
      MENTORSHIP_CANCELLED: ["Mentorship invitation withdrawn", "Lời mời hướng dẫn đã được thu hồi"], MENTORSHIP_EXPIRED: ["Mentorship request expired", "Đề nghị hướng dẫn đã hết hạn"], MENTORSHIP_ENDED: ["Mentorship ended", "Đã kết thúc hướng dẫn"],
    };
    const eventKey = input.eventSuffix
      ? `${input.event}:${input.recordId}:${input.eventSuffix}:${userId}`
      : `${input.event}:${input.recordId}:${userId}`;
    const defaultMessage = input.event === "MENTORSHIP_REQUEST_RECEIVED"
      ? (vi ? `Bạn có lời mời hướng dẫn dự án ${input.projectTitle} từ ${actor.fullName}.` : `You have a supervision invitation for ${input.projectTitle} from ${actor.fullName}.`)
      : input.event === "MENTORSHIP_CANCELLED"
        ? (vi ? `${actor.fullName} đã thu hồi lời mời hướng dẫn cho dự án ${input.projectTitle}. Bạn không cần phản hồi thêm.` : `${actor.fullName} withdrew the mentorship invitation for ${input.projectTitle}. No response is required.`)
        : `${actor.fullName} · ${input.projectTitle}. ${vi ? "Mở Hỗ trợ học thuật để xem cập nhật." : "Open Academic Support to view the update."}`;
    const defaultEmailStatus = ["MENTORSHIP_CANCELLED", "MENTORSHIP_EXPIRED", "MENTORSHIP_SUGGESTED", "MENTORSHIP_SUGGESTION_PLANNED", "MENTORSHIP_SUGGESTION_INVITED", "MENTORSHIP_SUGGESTION_DISMISSED", "MENTORSHIP_POSITION_FILLED"].includes(input.event) ? "SKIPPED" : "PENDING";
    await notificationService.create({ userId, type: input.event, title: labels[input.event][vi ? 1 : 0],
      message: input.customMessage ? (vi ? input.customMessage.vi : input.customMessage.en) : defaultMessage,
      targetKind: "project", targetId: input.projectId, eventKey,
      emailPayload: payload as unknown as Prisma.InputJsonValue,
      // Cancellation email is conditional (only sent if original invitation email was already SENT/SENDING/UNCERTAIN).
      emailStatus: input.emailStatus ?? defaultEmailStatus,
    }, tx);
  }
}
export async function dispatchMentorshipNotifications() {
  // The consent transaction has already committed. Recovery must also cover a failed outbox scan.
  try {
    const rows = await getPrisma().notification.findMany({ where: { eventKey: { startsWith: "MENTORSHIP_" }, dispatchedAt: null }, take: 100 });
    for (const row of rows) {
      try { await notificationService.dispatch(row); }
      catch (err) { logger.warn({ err, notificationId: row.id }, "Mentorship delivery queued for recovery"); }
    }
  } catch (err) {
    logger.warn({ err }, "Mentorship outbox scan queued for recovery");
  }
}
