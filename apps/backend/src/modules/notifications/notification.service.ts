import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { notificationQueue } from "../../infrastructure/queue.js";
import type { RegisterDeviceTokenInput } from "./dto/device-token.schema.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { announceNotification } from "./notification-events.js";
import { renderNotification, type NotificationLocale, type NotificationTextFields } from "./notification-messages.js";

function verificationRequestId(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  if (!row.type.startsWith("LECTURER_VERIFICATION_") || !row.emailPayload || typeof row.emailPayload !== "object" || Array.isArray(row.emailPayload)) return undefined;
  const value = row.emailPayload.requestId;
  const parsed = typeof value === "string" ? parseDatabaseId(value) : null;
  return parsed?.kind === "uuid" ? parsed.value : undefined;
}
function allocationRevisionId(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (row.type !== "PROJECT_ALLOCATION_UPDATE" || !payload || typeof payload !== "object" || Array.isArray(payload) || payload.allocation !== true || typeof payload.entityId !== "string") return undefined;
  const id = parseDatabaseId(payload.entityId); return id?.kind === "uuid" ? id.value : undefined;
}
function screeningNotification(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (!row.type.startsWith("SCREENING_") || !payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const id = typeof payload.screeningRoundId === "string" ? parseDatabaseId(payload.screeningRoundId) : null;
  const message = typeof payload.screeningMessageId === "string" ? parseDatabaseId(payload.screeningMessageId) : null;
  return id?.kind === "uuid" ? { screeningRoundId: id.value, ...(row.type === "SCREENING_DISCUSSION_MESSAGE" && message?.kind === "uuid" ? { screeningMessageId: message.value } : {}) } : {};
}
function mentorshipRequestId(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (!["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_OFFER_RECEIVED"].includes(row.type) || !payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const id = typeof payload.requestId === "string" ? parseDatabaseId(payload.requestId) : null;
  return id?.kind === "uuid" ? id.value : undefined;
}
function workspaceTaskId(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (!row.type.startsWith("PROJECT_WORKSPACE_") || !payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.taskId !== "string") return undefined;
  const id = parseDatabaseId(payload.taskId);
  return id?.kind === "uuid" ? id.value : undefined;
}
function guidanceNotification(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (!["MENTOR_GUIDANCE_UPDATED", "MENTOR_CHAT_MESSAGE"].includes(row.type) || !payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const access = typeof payload.accessId === "string" ? parseDatabaseId(payload.accessId) : null;
  const feedback = typeof payload.feedbackId === "string" ? parseDatabaseId(payload.feedbackId) : null;
  const section = payload.section;
  return access?.kind === "uuid" && feedback?.kind === "uuid" ? {
    mentorAccessId: access.value, mentorFeedbackId: feedback.value,
    ...(row.type === "MENTOR_CHAT_MESSAGE" && (payload.chatRecipient === "mentor" || payload.chatRecipient === "team")
      ? { mentorChatRecipient: payload.chatRecipient } : {}),
    ...(section === "discussion" || section === "progress" || section === "proposals" ? { mentorGuidanceSection: section } : {}),
  } : {};
}
function workContributionId(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const payload = row.emailPayload;
  if (row.type !== "PROJECT_CONTRIBUTION_UPDATE" || !payload || typeof payload !== "object" || Array.isArray(payload) || payload.evaluation === true || typeof payload.entityId !== "string") return undefined;
  const id = parseDatabaseId(payload.entityId); return id?.kind === "uuid" ? id.value : undefined;
}
function manuscriptNotification(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  if (!["MANUSCRIPT_FEEDBACK_REQUEST", "MANUSCRIPT_INTEGRITY_DECLARATION", "MANUSCRIPT_ATTRIBUTION_REVIEW", "MANUSCRIPT_ATTRIBUTION_RESPONSE"].includes(row.type) || !row.emailPayload || typeof row.emailPayload !== "object" || Array.isArray(row.emailPayload)) return {};
  const manuscript = typeof row.emailPayload.manuscriptId === "string" ? parseDatabaseId(row.emailPayload.manuscriptId) : null;
  const snapshot = typeof row.emailPayload.snapshotId === "string" ? parseDatabaseId(row.emailPayload.snapshotId) : null;
  const record = typeof row.emailPayload.integrityRecordId === "string" ? parseDatabaseId(row.emailPayload.integrityRecordId) : null;
  return manuscript?.kind === "uuid" && snapshot?.kind === "uuid" ? { manuscriptId: manuscript.value, manuscriptSnapshotId: snapshot.value, ...(row.type === "MANUSCRIPT_INTEGRITY_DECLARATION" && record?.kind === "uuid" ? { integrityRecordId: record.value } : {}) } : {};
}

function evaluationNotification(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  const p = row.emailPayload;
  if (row.type !== "PROJECT_CONTRIBUTION_UPDATE" || !p || typeof p !== "object" || Array.isArray(p) || p.evaluation !== true || typeof p.entityId !== "string") return {};
  const id = parseDatabaseId(p.entityId); return id?.kind === "uuid" ? { contributionEvaluationId: id.value } : {};
}

function trendNotification(row: { type: string; emailPayload: Prisma.JsonValue | null }) {
  if (row.type !== "TREND_VERDICT_CHANGED" || !row.emailPayload || typeof row.emailPayload !== "object" || Array.isArray(row.emailPayload)) return {};
  const { topic, openalexTopicId } = row.emailPayload;
  return typeof topic === "string" ? { trendTopic: topic, trendTopicId: typeof openalexTopicId === "string" ? openalexTopicId : undefined } : {};
}

async function user(value: string, db: Prisma.TransactionClient = getPrisma()) { const parsed = parseDatabaseId(value); if (!parsed) return null; return db.user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }, select: { id: true, legacyMongoId: true } }); }
async function target(kind: string | undefined, value: string, db: Prisma.TransactionClient = getPrisma()) { const parsed = parseDatabaseId(value); if (!parsed || !kind) return undefined; const where = parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }; switch (kind) { case "paper": return db.paper.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "report": return db.report.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "gap": return db.researchGap.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "project": return db.project.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "forum_post": return db.forumPost.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "community": return db.community.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "academic_profile_case": return parsed.kind === "uuid" ? db.academicProfileReport.findUnique({ where: { id: parsed.value }, select: { id: true } }).then(row => row ? { id: row.id, legacyMongoId: null } : undefined) : undefined; case "academic_profile": return db.academicProfile.findUnique({ where, select: { id: true, legacyMongoId: true } }) ?? undefined; case "review_request": return parsed.kind === "uuid" ? db.reviewRequest.findUnique({ where: { id: parsed.value }, select: { id: true } }).then((row) => row ? { id: row.id, legacyMongoId: null } : undefined) : undefined; default: return undefined; } }

export const notificationService = {
  /**
   * Text comes from the catalog: spread `notificationText(key, params)` into the input.
   * It stores the key, the params and the English text (the fallback for old app builds).
   */
  async create(input: NotificationTextFields & { userId?: string | { toString(): string }; role?: string; type: string; paperId?: string | { toString(): string }; targetKind?: "paper" | "report" | "gap" | "project" | "forum_post" | "academic_profile" | "academic_profile_case" | "community" | "review_request"; targetId?: string | { toString(): string }; eventKey?: string; emailPayload?: Prisma.InputJsonValue; emailStatus?: string }, transaction?: Prisma.TransactionClient) {
    const kind = input.targetKind ?? (input.paperId ? "paper" : undefined); const targetValue = input.targetId ?? input.paperId; const recipient = input.userId ? await user(String(input.userId), transaction) : null; if (input.userId && !recipient) throw new Error("Notification user does not exist"); const resolved = targetValue ? await target(kind, String(targetValue), transaction) : undefined; const paper = input.paperId ? await target("paper", String(input.paperId), transaction) : undefined;
    const data = { userId: recipient?.id, role: input.role, title: input.title, message: input.message, messageKey: input.messageKey, messageParams: input.messageParams as Prisma.InputJsonObject | undefined, type: input.type, paperId: paper?.id, targetKind: kind, targetLegacyMongoId: resolved?.legacyMongoId, targetUuid: resolved?.id, eventKey: input.eventKey, emailPayload: input.emailPayload, emailStatus: input.emailStatus };
    const db = transaction ?? getPrisma();
    const row = input.eventKey ? await db.notification.upsert({ where: { eventKey: input.eventKey }, create: data, update: {} }) : await db.notification.create({ data });
    // Live clients hear about it once it is committed (pg_notify waits for the transaction).
    await announceNotification(db, row);
    if (!transaction && row.userId) await notificationService.dispatch(row); return row;
  },
  /** The stored user behind a token subject (uuid or legacy id). */
  async owner(userId: string) { const row = await user(userId); return row ? { id: row.id } : null; },
  async dispatch(row: { id: string; legacyMongoId: string | null; userId: string | null }) {
    if (row.userId) {
      await notificationQueue.add("send-push", { notificationId: publicDatabaseId(row) }, { jobId: publicDatabaseId(row) });
      await getPrisma().notification.update({ where: { id: row.id }, data: { dispatchedAt: new Date() } });
    }
  },
  async registerDeviceToken(userId: string, input: RegisterDeviceTokenInput) {
    const owner = await user(userId); if (!owner) throw new Error("Device-token user does not exist");
    // An older app build sends no locale: keep the one a newer build stored rather than erasing it.
    const locale = input.locale ? { locale: input.locale } : {};
    return getPrisma().deviceToken.upsert({ where: { token: input.token }, create: { userId: owner.id, token: input.token, platform: input.platform, deviceName: input.deviceName, ...locale, lastSeenAt: new Date() }, update: { userId: owner.id, platform: input.platform, deviceName: input.deviceName, ...locale, lastSeenAt: new Date(), disabledAt: null } });
  },
  /**
   * Stops pushes to [token] for this user (sign-out on that device). Only the
   * caller's own token is touched; repeating it is harmless.
   */
  async unregisterDeviceToken(userId: string, token: string): Promise<boolean> {
    const owner = await user(userId);
    if (!owner) return false;
    const { count } = await getPrisma().deviceToken.updateMany({ where: { token, userId: owner.id, disabledAt: null }, data: { disabledAt: new Date() } });
    return count > 0;
  },
  async list(userId: string, role: string, locale: NotificationLocale = "en") { const owner = await user(userId); if (!owner) return []; const prisma = getPrisma(); const rows = await prisma.notification.findMany({ where: role === "admin" ? { OR: [{ userId: owner.id }, { role: "admin" }] } : { userId: owner.id }, orderBy: { createdAt: "desc" } }); const readIds = role === "admin" ? new Set((await prisma.notificationRead.findMany({ where: { userId: owner.id, notificationId: { in: rows.map((row) => row.id) } }, select: { notificationId: true } })).map((entry) => entry.notificationId)) : new Set<string>(); return rows.map((row) => ({ id: publicDatabaseId(row), ...renderNotification(row, locale), type: row.type, paperId: row.paperId, targetKind: row.targetKind ?? (row.paperId ? "paper" : null), targetId: row.targetLegacyMongoId ?? row.targetUuid ?? row.paperId, verificationRequestId: verificationRequestId(row), mentorshipRequestId: mentorshipRequestId(row), allocationRevisionId: allocationRevisionId(row), workContributionId: workContributionId(row), workspaceTaskId: workspaceTaskId(row), ...manuscriptNotification(row), ...screeningNotification(row), ...guidanceNotification(row), ...evaluationNotification(row), ...trendNotification(row), isRead: row.role === "admin" ? readIds.has(row.id) : row.isRead, createdAt: row.createdAt })); },
  async markAsRead(id: string, userId: string) { const parsed = parseDatabaseId(id); const owner = await user(userId); if (!parsed || !owner) return null; const row = await getPrisma().notification.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value } }); if (!row) return null; if (row.role === "admin") { await getPrisma().notificationRead.upsert({ where: { notificationId_userId: { notificationId: row.id, userId: owner.id } }, create: { notificationId: row.id, userId: owner.id }, update: { readAt: new Date() } }); return row; } if (row.userId !== owner.id) return null; return getPrisma().notification.update({ where: { id: row.id }, data: { isRead: true } }); },
  async markAllAsRead(userId: string, role: string) { const owner = await user(userId); if (!owner) return; const prisma = getPrisma(); await prisma.notification.updateMany({ where: { userId: owner.id, isRead: false }, data: { isRead: true } }); if (role === "admin") { const rows = await prisma.notification.findMany({ where: { role: "admin" }, select: { id: true } }); await prisma.notificationRead.createMany({ data: rows.map((row) => ({ notificationId: row.id, userId: owner.id })), skipDuplicates: true }); } },
};
