import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Prisma, ProjectInvitation } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationQueue } from "../../infrastructure/queue.js";
import { notificationService } from "../notifications/notification.service.js";
import { classifySmtpFailure } from "../../infrastructure/mail/transactional-mail.js";
import { sendProjectInvitationEmail } from "./project-invitation.mail.js";

const payloadSchema = z.object({ invitationId: z.string().uuid(), tokenHash: z.string(), envelope: z.string() }).strict();
const encryptionKey = () => createHash("sha256").update("lumigap:project-invitation:v1:").update(env.INTERNAL_SERVICE_KEY).digest();

function seal(token: string, invitationId: string) {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
  cipher.setAAD(Buffer.from(invitationId));
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function open(envelope: string, invitationId: string) {
  const value = Buffer.from(envelope, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), value.subarray(0, 12));
  decipher.setAuthTag(value.subarray(12, 28));
  decipher.setAAD(Buffer.from(invitationId));
  return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString("utf8");
}

/** Durable outbox and in-app notification commit together with the invitation. */
export async function queueProjectInvitation(tx: Prisma.TransactionClient, invite: ProjectInvitation, token: string, recipient?: { userId: string; emailVerified: boolean }) {
  const userId = recipient?.userId ?? invite.invitedUserId ?? undefined;
  const needsVerification = recipient?.emailVerified === false;
  const profile = userId ? await tx.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } }) : null;
  const vi = profile?.notificationLocale !== "en";
  return notificationService.create({
    userId,
    title: needsVerification
      ? vi ? "Xác minh email để nhận lời mời" : "Verify email to view your invitation"
      : vi ? "Lời mời tham gia dự án" : "Project invitation",
    message: needsVerification
      ? vi ? "Bạn có lời mời tham gia dự án. Xác minh email để xem và trả lời lời mời." : "You have a project invitation. Verify your email to view and respond to it."
      : vi ? "Bạn có lời mời tham gia dự án. Mở danh sách lời mời để xem và trả lời." : "You have a project invitation. Open your invitations to review and respond.",
    type: needsVerification ? "project_invitation_email_verification" : "project_invitation",
    ...(!needsVerification ? { targetKind: "project" as const, targetId: invite.projectId } : {}),
    eventKey: `PROJECT_INVITATION_${invite.id}_${invite.tokenHash}`,
    emailStatus: "PENDING",
    emailPayload: { invitationId: invite.id, tokenHash: invite.tokenHash!, envelope: seal(token, invite.id) },
  }, tx);
}

/** Enqueue only after commit, including recipients who do not have a verified account.
 * The durable outbox remains recoverable when Redis is unavailable. Never send SMTP
 * in the HTTP transaction or make a committed invitation fail because enqueue failed. */
export async function dispatchProjectInvitation(notificationId: string) {
  try {
    await notificationQueue.add("send-push", { notificationId }, { jobId: notificationId });
    await getPrisma().notification.updateMany({ where: { id: notificationId }, data: { dispatchedAt: new Date() } });
  } catch {
    logger.warn({ notificationId }, "Project invitation persisted; worker will retry dispatch");
  }
}

export async function deliverProjectInvitationEmail(notificationId: string) {
  const db = getPrisma();
  const notification = await db.notification.findUnique({ where: { id: notificationId } });
  if (!notification || notification.emailStatus !== "PENDING") return;
  const payload = payloadSchema.safeParse(notification.emailPayload);
  if (!payload.success) return;
  const invite = await db.projectInvitation.findUnique({ where: { id: payload.data.invitationId } });
  const project = invite ? await db.project.findUnique({ where: { id: invite.projectId } }) : null;
  if (!invite || !project || project.deletedAt || project.status === "ARCHIVED" || invite.status !== "PENDING" || invite.expiresAt <= new Date() || invite.tokenHash !== payload.data.tokenHash) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED", emailPayload: {} } });
    return;
  }
  const claim = await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SENDING", emailClaimedAt: new Date() } });
  if (!claim.count) return;
  try {
    const [inviter, invitedUser, invitedProfile] = await Promise.all([
      db.user.findUnique({ where: { id: invite.invitedById }, select: { fullName: true } }),
      invite.invitedUserId
        ? db.user.findUnique({ where: { id: invite.invitedUserId }, select: { fullName: true } })
        : Promise.resolve(null),
      invite.invitedUserId
        ? db.academicProfile.findUnique({ where: { userId: invite.invitedUserId }, select: { notificationLocale: true } })
        : Promise.resolve(null),
    ]);
    const locale = invitedProfile?.notificationLocale === "en" ? "en" : "vi";
    const sent = await sendProjectInvitationEmail({
      email: invite.email,
      projectTitle: project.title,
      inviterName: inviter?.fullName || (locale === "vi" ? "Thành viên LumiGap" : "A LumiGap member"),
      recipientName: invitedUser?.fullName ?? undefined,
      message: invite.message ?? undefined,
      expiresAt: invite.expiresAt,
      token: open(payload.data.envelope, invite.id),
      locale,
    });
    await db.notification.update({ where: { id: notificationId }, data: { emailStatus: sent ? "SENT" : "SKIPPED", emailSentAt: sent ? new Date() : null, emailPayload: {} } });
  } catch (error) {
    const classification = classifySmtpFailure(error);
    await db.notification.update({ where: { id: notificationId }, data: { emailStatus: classification.outboxStatus } });
    logger.warn({ notificationId, code: classification.errorCode, smtpCode: classification.smtpCode, retryable: classification.retryable }, "Project invitation email delivery failed");
    if (classification.retryable) throw error;
  }
}

/** External recipients have no account yet, so their email jobs must also be recoverable. */
export async function recoverProjectInvitationEmails() {
  const db = getPrisma();
  const rows = await db.notification.findMany({ where: { eventKey: { startsWith: "PROJECT_INVITATION_" }, emailStatus: "PENDING" }, take: 50, orderBy: { createdAt: "asc" } });
  for (const row of rows) {
    try { await deliverProjectInvitationEmail(row.id); }
    catch { /* Definite failures stay pending for the next worker tick. */ }
  }
}
