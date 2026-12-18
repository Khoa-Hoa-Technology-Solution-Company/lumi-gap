import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { recordMailboxOwnership } from "../../identity/email-ownership.service.js";
import { hashOpaqueToken } from "../../auth/token.service.js";
import { projectService } from "../project.service.js";
import { deliverProjectInvitationEmail, recoverProjectInvitationEmails } from "../project-invitation-delivery.js";
import { projectTeamChatService } from "../project-team-chat.service.js";
import { notificationService } from "../../notifications/notification.service.js";

const mocks = vi.hoisted(() => ({ enqueue: vi.fn().mockResolvedValue({}), mail: vi.fn().mockResolvedValue(true) }));
vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: mocks.enqueue }, aiJobsQueue: { add: vi.fn().mockResolvedValue({}) } }));
vi.mock("../project-invitation.mail.js", () => ({ sendProjectInvitationEmail: mocks.mail }));

const enabled = process.env.PROJECT_INVITATIONS_INTEGRATION === "1";
if (enabled && (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname))) throw new Error("Invitation delivery tests require an isolated local _test database");

describe.skipIf(!enabled)("project invitation mailbox consent and durable email delivery", () => {
  const db = getPrisma();
  afterAll(disconnectPostgres);
  beforeEach(() => { mocks.mail.mockReset().mockResolvedValue(true); mocks.enqueue.mockReset().mockResolvedValue({}); });
  async function person(verified = true, googleOnly = false) {
    return db.user.create({ data: { email: `invitation-delivery-${randomUUID()}@example.org`, fullName: "Invitation test person", emailVerifiedAt: verified ? new Date() : null, ...(googleOnly ? { googleId: randomUUID() } : {}) } });
  }
  async function fixture(verified = true, googleOnly = false) {
    const owner = await person(), recipient = await person(verified, googleOnly);
    const project = await createProjectFixture({ data: { title: "Research invitation test", ownerId: owner.id, status: "ACTIVE" } });
    return { owner, recipient, project };
  }
  const outbox = (id: string) => db.notification.findFirstOrThrow({ where: { eventKey: { startsWith: `PROJECT_INVITATION_${id}_` } }, orderBy: { createdAt: "desc" } });

  it("requires explicit invitation acceptance before project access or team chat notifications", async () => {
    const { owner, recipient, project } = await fixture();
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const notification = await outbox(invite.id);

    await notificationService.markAsRead(notification.id, recipient.id);
    expect(await db.projectMember.count({ where: { projectId: project.id, userId: recipient.id } })).toBe(0);
    await expect(projectService.getProjectById(project.id, recipient.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(projectTeamChatService.listMessages(project.id, recipient.id, { limit: 20 })).rejects.toMatchObject({ statusCode: 404 });
    await projectTeamChatService.sendMessage(project.id, owner.id, "Private team discussion before acceptance", randomUUID());
    const chatNotifications = { userId: recipient.id, type: "project_team_chat", targetUuid: project.id };
    expect(await db.notification.count({ where: chatNotifications })).toBe(0);
    expect((await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).status).toBe("PENDING");

    await projectService.respondToInvitation(project.id, invite.id, recipient.id, "ACCEPTED");
    expect((await projectService.getProjectById(project.id, recipient.id)).accessRole).toBe("MEMBER");
    await projectTeamChatService.sendMessage(project.id, owner.id, "Team discussion after acceptance", randomUUID());
    expect(await db.notification.count({ where: chatNotifications })).toBe(1);
    expect(await projectTeamChatService.listMessages(project.id, recipient.id, { limit: 20 })).toHaveLength(2);

    await projectService.removeMemberFromProject(project.id, recipient.id, owner.id);
    await expect(projectService.getProjectById(project.id, recipient.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(projectTeamChatService.listMessages(project.id, recipient.id, { limit: 20 })).rejects.toMatchObject({ statusCode: 404 });
    expect(await db.notification.count({ where: chatNotifications })).toBe(1);
  });

  it("sends a selected legacy Google account an email without treating its unproven mailbox as verified", async () => {
    const { owner, recipient, project } = await fixture(true, true);
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    expect(await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).toMatchObject({ email: recipient.email, invitedUserId: null, status: "PENDING" });
    const notification = await outbox(invite.id);
    expect(notification).toMatchObject({ userId: recipient.id, type: "project_invitation_email_verification", targetKind: null, targetUuid: null, targetLegacyMongoId: null });
    const visible = await notificationService.list(recipient.id, "user");
    expect(visible.some(item => item.id === notification.id)).toBe(true);
    expect(JSON.stringify(visible)).not.toContain(project.id);
    expect(JSON.stringify(visible)).not.toContain(project.title);
    expect(mocks.enqueue).toHaveBeenCalledWith("send-push", { notificationId: notification.id }, { jobId: notification.id });
    expect(await projectService.listMyInvitations(recipient.id)).toEqual([]);
    await expect(projectService.respondToInvitation(project.id, invite.id, recipient.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await deliverProjectInvitationEmail(notification.id);
    expect(mocks.mail).toHaveBeenCalledWith(expect.objectContaining({ email: recipient.email, projectTitle: project.title, expiresAt: expect.any(Date) }));
    const token = mocks.mail.mock.calls.at(-1)![0].token;
    expect(hashOpaqueToken(token)).toBe((await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).tokenHash);
    expect(await projectService.getInvitationByToken(token, recipient.id)).toMatchObject({
      identityState: "EMAIL_VERIFICATION_REQUIRED", verificationEmail: recipient.email,
      emailMatches: false, projectId: "", projectTitle: "", invitedEmail: "", inviterName: "",
    });
    expect(await projectService.getInvitationByToken(token)).toMatchObject({
      identityState: "ANONYMOUS", projectId: "", projectTitle: "", invitedEmail: "", verificationEmail: undefined,
    });
    const unrelated = await person();
    expect(await projectService.getInvitationByToken(token, unrelated.id)).toMatchObject({
      identityState: "OTHER_ACCOUNT", projectId: "", projectTitle: "", invitedEmail: "", verificationEmail: undefined,
    });
    await expect(projectService.respondToInvitationByToken(token, unrelated.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await recordMailboxOwnership(db, recipient.id, recipient.email, "EMAIL_LINK");
    expect(await projectService.getInvitationByToken(token, recipient.id)).toMatchObject({
      identityState: "MATCHED", verificationEmail: undefined, emailMatches: true, projectTitle: project.title, invitedEmail: recipient.email,
    });
    await projectService.respondToInvitationByToken(token, recipient.id, "ACCEPTED");
    expect(await db.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: recipient.id } } })).toMatchObject({ status: "ACTIVE", role: "MEMBER" });
  });

  it("allows sending to an unverified account and blocks acceptance until mailbox verification", async () => {
    const { owner, recipient, project } = await fixture(false);
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    expect((await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).invitedUserId).toBeNull();
    await expect(projectService.respondToInvitation(project.id, invite.id, recipient.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.projectMember.count({ where: { projectId: project.id, userId: recipient.id } })).toBe(0);
    await deliverProjectInvitationEmail((await outbox(invite.id)).id);
    const token = mocks.mail.mock.calls.at(-1)![0].token;
    expect(await projectService.getInvitationByToken(token, recipient.id)).toMatchObject({ identityState: "EMAIL_VERIFICATION_REQUIRED", verificationEmail: recipient.email, emailMatches: false });
    const other = await person();
    await db.projectInvitation.update({ where: { id: invite.id }, data: { invitedUserId: other.id } });
    expect(await projectService.getInvitationByToken(token, recipient.id)).toMatchObject({ identityState: "OTHER_ACCOUNT", verificationEmail: undefined, emailMatches: false });
    await expect(projectService.respondToInvitationByToken(token, recipient.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("resolves the recipient again on resend after mailbox verification without granting membership", async () => {
    const { owner, recipient, project } = await fixture(true, true);
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const original = await outbox(invite.id);
    await recordMailboxOwnership(db, recipient.id, recipient.email, "EMAIL_LINK");
    await db.projectInvitation.update({ where: { id: invite.id }, data: { lastSentAt: new Date(Date.now() - 61_000) } });
    await projectService.resendInvitation(project.id, invite.id, owner.id);
    const resent = await outbox(invite.id);
    expect(resent.id).not.toBe(original.id);
    expect(resent).toMatchObject({ userId: recipient.id, type: "project_invitation", targetKind: "project", targetUuid: project.id, isRead: false });
    expect(await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).toMatchObject({ invitedUserId: recipient.id, status: "PENDING" });
    expect((await projectService.listMyInvitations(recipient.id)).some(item => item.id === invite.id)).toBe(true);
    expect(await db.projectMember.count({ where: { projectId: project.id, userId: recipient.id } })).toBe(0);
    await expect(projectService.getProjectById(project.id, recipient.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("notifies an unproven recipient on resend without exposing project details or weakening acceptance", async () => {
    const { owner, recipient, project } = await fixture(true, true);
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    await db.projectInvitation.update({ where: { id: invite.id }, data: { lastSentAt: new Date(Date.now() - 61_000) } });
    await projectService.resendInvitation(project.id, invite.id, owner.id);
    const resent = await outbox(invite.id);
    expect(resent).toMatchObject({ userId: recipient.id, type: "project_invitation_email_verification", targetUuid: null, targetKind: null, isRead: false });
    expect((await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).invitedUserId).toBeNull();
    await expect(projectService.respondToInvitation(project.id, invite.id, recipient.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await expect(projectService.getProjectById(project.id, recipient.id)).rejects.toMatchObject({ statusCode: 404 });
    await deliverProjectInvitationEmail(resent.id);
    expect(mocks.mail).toHaveBeenCalledTimes(1);
  });

  it("does not transfer an already-bound invitation to another account on resend", async () => {
    const { owner, recipient, project } = await fixture();
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const other = await person();
    await db.projectInvitation.update({ where: { id: invite.id }, data: { invitedUserId: other.id, lastSentAt: new Date(Date.now() - 61_000) } });
    await projectService.resendInvitation(project.id, invite.id, owner.id);
    expect((await db.projectInvitation.findUniqueOrThrow({ where: { id: invite.id } })).invitedUserId).toBe(other.id);
    expect((await outbox(invite.id)).userId).toBe(other.id);
    await expect(projectService.respondToInvitation(project.id, invite.id, recipient.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("keeps verified recipients bound, rejects duplicates explicitly and does not send duplicate emails", async () => {
    const { owner, recipient, project } = await fixture();
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const notification = await outbox(invite.id);
    expect(notification.userId).toBe(recipient.id);
    await expect(projectService.inviteMember(project.id, { email: recipient.email }, owner.id)).rejects.toMatchObject({ statusCode: 409, code: "PROJECT_INVITATION_ALREADY_PENDING", details: { invitationId: invite.id } });
    await Promise.all([deliverProjectInvitationEmail(notification.id), deliverProjectInvitationEmail(notification.id)]);
    expect(mocks.mail).toHaveBeenCalledTimes(1);
    expect(await db.notification.findUniqueOrThrow({ where: { id: notification.id } })).toMatchObject({ emailStatus: "SENT", emailPayload: {} });
  });

  it("enqueues external recipients immediately, survives Redis failure and keeps recovery idempotent", async () => {
    const { owner, project } = await fixture();
    mocks.enqueue.mockRejectedValueOnce(new Error("redis unavailable"));
    const email = `external-${randomUUID()}@example.org`;
    const invite = await projectService.inviteMember(project.id, { email }, owner.id);
    const notification = await outbox(invite.id);
    expect(notification).toMatchObject({ userId: null, emailStatus: "PENDING" });
    // The same worker recovery used after startup is able to deliver this durable intent.
    await recoverProjectInvitationEmails();
    expect(mocks.mail).toHaveBeenCalledWith(expect.objectContaining({ email }));
    await deliverProjectInvitationEmail(notification.id);
    expect((await outbox(invite.id)).emailStatus).toBe("SENT");
  });

  it("queues a fresh token on resend and suppresses rotated, cancelled and trashed-project mail", async () => {
    const { owner, recipient, project } = await fixture();
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const first = await outbox(invite.id);
    await db.projectInvitation.update({ where: { id: invite.id }, data: { lastSentAt: new Date(Date.now() - 61_000) } });
    await projectService.resendInvitation(project.id, invite.id, owner.id);
    const next = await outbox(invite.id);
    expect(next.id).not.toBe(first.id);
    expect(mocks.enqueue).toHaveBeenCalledWith("send-push", { notificationId: next.id }, { jobId: next.id });
    await deliverProjectInvitationEmail(first.id);
    await db.project.update({ where: { id: project.id }, data: { deletedAt: new Date(), purgeAt: new Date(Date.now() + 30 * 86400_000) } });
    await deliverProjectInvitationEmail(next.id);
    expect(mocks.mail).not.toHaveBeenCalled();
    expect((await outbox(invite.id)).emailStatus).toBe("SKIPPED");
  });

  it("keeps transient SMTP failures pending and retries only once the transport can deliver", async () => {
    const { owner, recipient, project } = await fixture();
    const invite = await projectService.inviteMember(project.id, { userId: recipient.id }, owner.id);
    const notification = await outbox(invite.id);
    mocks.mail.mockRejectedValueOnce(Object.assign(new Error("temporary SMTP failure"), { code: "EENVELOPE", responseCode: 451 }));
    await expect(deliverProjectInvitationEmail(notification.id)).rejects.toThrow("temporary SMTP failure");
    expect((await outbox(invite.id)).emailStatus).toBe("PENDING");
    await deliverProjectInvitationEmail(notification.id);
    expect((await outbox(invite.id)).emailStatus).toBe("SENT");
  });
});
