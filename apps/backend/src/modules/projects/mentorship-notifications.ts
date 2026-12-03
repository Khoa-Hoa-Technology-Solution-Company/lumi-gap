import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText, type NotificationMessageKey, type NotificationTextFields } from "../notifications/notification-messages.js";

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

const EVENT_TEXT = {
  MENTORSHIP_POSITION_FILLED: "mentorship.position_filled",
  MENTORSHIP_SUGGESTED: "mentorship.suggested",
  MENTORSHIP_SUGGESTION_PLANNED: "mentorship.suggestion_planned",
  MENTORSHIP_SUGGESTION_INVITED: "mentorship.suggestion_invited",
  MENTORSHIP_SUGGESTION_DISMISSED: "mentorship.suggestion_dismissed",
  MENTORSHIP_OFFER_RECEIVED: "mentorship.offer_received",
  MENTORSHIP_REQUEST_ACCEPTED: "mentorship.request_accepted",
  MENTORSHIP_OFFER_ACCEPTED: "mentorship.offer_accepted",
  MENTORSHIP_REQUEST_DECLINED: "mentorship.request_declined",
  MENTORSHIP_OFFER_DECLINED: "mentorship.offer_declined",
  MENTORSHIP_INFO_REQUESTED: "mentorship.info_requested",
  MENTORSHIP_TERMS_CHANGED: "mentorship.terms_changed",
  MENTORSHIP_EXPIRED: "mentorship.expired",
  MENTORSHIP_ENDED: "mentorship.ended",
} as const satisfies Record<Exclude<MentorshipEvent, "MENTORSHIP_REQUEST_RECEIVED" | "MENTORSHIP_CANCELLED">, NotificationMessageKey>;

/** The default text of an event: who acted, on which project. */
function eventText(event: MentorshipEvent, actor: string, project: string): NotificationTextFields {
  if (event === "MENTORSHIP_REQUEST_RECEIVED") return notificationText("mentorship.request_received", { actor, project });
  if (event === "MENTORSHIP_CANCELLED") return notificationText("mentorship.cancelled", { actor, project });
  return notificationText(EVENT_TEXT[event], { actor, project });
}

// Persist through the existing Notification store inside the domain transaction.
export async function mentorshipNotification(tx: Prisma.TransactionClient, input: {
  event: MentorshipEvent; recordId: string; projectId: string; projectTitle: string; actorId: string; recipients: string[]; eventSuffix?: string;
  expiresAt?: Date | string | null;
  emailStatus?: "PENDING" | "SKIPPED";
  /** Replaces the event's default text, for events that need more detail (who was suggested, a note). */
  text?: NotificationTextFields;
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
  const text = input.text ?? eventText(input.event, actor.fullName, input.projectTitle);
  for (const userId of [...new Set(input.recipients)].filter(id => id !== input.actorId || input.event === "MENTORSHIP_EXPIRED")) {
    const eventKey = input.eventSuffix
      ? `${input.event}:${input.recordId}:${input.eventSuffix}:${userId}`
      : `${input.event}:${input.recordId}:${userId}`;
    const defaultEmailStatus = ["MENTORSHIP_CANCELLED", "MENTORSHIP_EXPIRED", "MENTORSHIP_SUGGESTED", "MENTORSHIP_SUGGESTION_PLANNED", "MENTORSHIP_SUGGESTION_INVITED", "MENTORSHIP_SUGGESTION_DISMISSED", "MENTORSHIP_POSITION_FILLED"].includes(input.event) ? "SKIPPED" : "PENDING";
    await notificationService.create({ userId, type: input.event, ...text,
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
