import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { assertLiveRequestSession } from "../../../common/middleware/auth.js";
import { auditService } from "../../audit/audit.service.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { authService } from "../../auth/auth.service.js";
import { passwordService } from "../../auth/password.service.js";
import { adminService } from "../admin.service.js";

describe.sequential("admin user management, lifecycle & security persistence", () => {
  const marker = crypto.randomUUID().slice(0, 8);
  const trackedUserIds = new Set<string>();
  const trackedProjectIds = new Set<string>();
  const capturedEmails: Array<{ kind: string; to: string; token: string }> = [];

  const adminActorEmail = `admin-actor-${marker}@lumigap.test`;
  const adminActorPassword = "AdminPassword123!";
  let adminActorId = "";

  const googleAdminEmail = `google-admin-${marker}@lumigap.test`;
  let googleAdminId = "";

  function mockMailSuccess() {
    vi.spyOn(authMailService, "sendAccountInvitation").mockImplementation(async (to, _name, rawToken) => {
      capturedEmails.push({ kind: "invitation", to, token: rawToken });
      return true;
    });
    vi.spyOn(authMailService, "sendAdminEmailChange").mockImplementation(async (to, _name, rawToken) => {
      capturedEmails.push({ kind: "admin_email_change", to, token: rawToken });
      return true;
    });
    vi.spyOn(authMailService, "sendPasswordReset").mockImplementation(async (to, _name, rawToken) => {
      capturedEmails.push({ kind: "password_reset", to, token: rawToken });
      return true;
    });
    vi.spyOn(authMailService, "sendEmailVerification").mockImplementation(async (to, _name, rawToken) => {
      capturedEmails.push({ kind: "email_verification", to, token: rawToken });
      return true;
    });
    vi.spyOn(authMailService, "sendWelcomeEmail").mockResolvedValue(true);
  }

  beforeAll(async () => {
    const prisma = getPrisma();
    const hash = await passwordService.hash(adminActorPassword);

    const primaryAdmin = await prisma.user.create({
      data: {
        email: adminActorEmail,
        fullName: `Primary Test Admin ${marker}`,
        passwordHash: hash,
        role: "admin",
        systemRole: "ADMIN",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
        admissionBasis: "ADMIN",
      },
    });
    adminActorId = primaryAdmin.id;
    trackedUserIds.add(primaryAdmin.id);
    await prisma.userEmail.create({
      data: {
        userId: primaryAdmin.id,
        normalizedEmail: adminActorEmail,
        isPrimary: true,
        purpose: "ACCOUNT",
        verifiedAt: new Date(),
      },
    });

    const gAdmin = await prisma.user.create({
      data: {
        email: googleAdminEmail,
        fullName: `Google Test Admin ${marker}`,
        passwordHash: null,
        googleId: `google-sub-admin-${marker}`,
        role: "admin",
        systemRole: "ADMIN",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
        admissionBasis: "ADMIN",
      },
    });
    googleAdminId = gAdmin.id;
    trackedUserIds.add(gAdmin.id);
    await prisma.userEmail.create({
      data: {
        userId: gAdmin.id,
        normalizedEmail: googleAdminEmail,
        isPrimary: true,
        purpose: "ACCOUNT",
        verifiedAt: new Date(),
      },
    });
    await prisma.oAuthAccount.create({
      data: {
        userId: gAdmin.id,
        provider: "GOOGLE",
        providerAccountId: `google-sub-admin-${marker}`,
        email: googleAdminEmail,
      },
    });
  }, 20_000);

  afterEach(() => {
    vi.restoreAllMocks();
    capturedEmails.length = 0;
  });

  afterAll(async () => {
    const prisma = getPrisma();
    if (trackedProjectIds.size > 0) {
      await prisma.project.deleteMany({
        where: { id: { in: [...trackedProjectIds] } },
      });
    }
    const ids = [...trackedUserIds];
    if (ids.length > 0) {
      await prisma.accountInvitation.deleteMany({
        where: {
          OR: [
            { userId: { in: ids } },
            { invitedById: { in: ids } },
            { confirmedById: { in: ids } },
            { revokedById: { in: ids } },
          ],
        },
      });
      await prisma.auditLog.deleteMany({
        where: { OR: [{ userId: { in: ids } }, { targetRecordId: { in: ids } }] },
      });
      await prisma.user.deleteMany({
        where: { id: { in: ids } },
      });
    }
  }, 20_000);

  it("creates passwordless user with truthful mail failure, resends without duplicate, and activates via single-use token", async () => {
    const email = `invitee-user-${marker}@lumigap.test`;

    vi.spyOn(authMailService, "sendAccountInvitation").mockRejectedValueOnce(new Error("SMTP connection timed out"));

    const created = await adminService.createUser(adminActorId, {
      email,
      fullName: "Invited Researcher",
      institution: "FPT University",
      role: "USER",
      sendInvite: true,
      locale: "vi",
    });
    trackedUserIds.add(created.user.id);

    expect(created.invitation?.deliveryStatus).toBe("FAILED");
    expect(created.invitation?.lastDeliveryError).toContain("SMTP connection timed out");
    expect(created.invitation?.status).toBe("PENDING");
    expect(created.user.activationState).toBe("INVITED_PENDING");

    // Account cannot log in before activation
    await expect(
      authService.login({ email, password: "AnyPassword123!" }),
    ).rejects.toThrow();

    // Duplicate email rejected cleanly
    await expect(
      adminService.createUser(adminActorId, {
        email,
        fullName: "Duplicate Researcher",
        role: "USER",
        sendInvite: false,
        locale: "vi",
      }),
    ).rejects.toThrow(/already registered/i);

    // Resend succeeds without creating duplicate user
    mockMailSuccess();
    const resent = await adminService.resendInvitation(adminActorId, created.user.id, { locale: "en" });
    expect(resent.deliveryStatus).toBe("SENT");
    expect(await getPrisma().user.count({ where: { email } })).toBe(1);

    const inviteMail = capturedEmails.find((m) => m.kind === "invitation" && m.to === email);
    expect(inviteMail?.token).toBeTruthy();

    // Inspect invitation metadata
    const inspected = await authService.inspectAccountInvitation(inviteMail!.token);
    expect(inspected).toMatchObject({
      valid: true,
      intendedRole: "USER",
      status: "PENDING",
    });
    expect(inspected.maskedEmail).toContain("@");

    // Activate account
    const activated = await authService.activateAccount({
      token: inviteMail!.token,
      password: "UserActivated123!",
    });
    expect(activated.activated).toBe(true);
    expect(activated.awaitingAdminConfirmation).toBe(false);
    expect(activated.email).toBe(email);

    // Replaying the same activation token fails
    await expect(
      authService.activateAccount({
        token: inviteMail!.token,
        password: "AnotherPassword123!",
      }),
    ).rejects.toThrow();

    // User can now log in with the self-chosen password
    const login = await authService.login({ email, password: "UserActivated123!" });
    expect(login.user.email).toBe(email);
    expect(login.tokens.accessToken).toBeTruthy();
  }, 20_000);

  it("enforces two-step audited admin invitation and requires re-authentication to confirm promotion", async () => {
    const email = `invitee-admin-${marker}@lumigap.test`;
    mockMailSuccess();

    const invited = await adminService.inviteAdmin(adminActorId, {
      email,
      fullName: "Candidate Administrator",
      institution: "LumiGap Operations",
      reason: "Appointed as platform governance administrator",
      locale: "en",
    });
    trackedUserIds.add(invited.user.id);

    expect(invited.user.role).toBe("USER");
    expect(invited.invitation?.intendedRole).toBe("ADMIN");
    expect(invited.invitation?.deliveryStatus).toBe("SENT");

    const inviteMail = capturedEmails.find((m) => m.kind === "invitation" && m.to === email);
    expect(inviteMail?.token).toBeTruthy();

    const inspected = await authService.inspectAccountInvitation(inviteMail!.token);
    expect(inspected.intendedRole).toBe("ADMIN");
    expect(inspected.valid).toBe(true);

    // Recipient activates -> MUST remain USER until explicit admin confirmation
    const activated = await authService.activateAccount({
      token: inviteMail!.token,
      password: "CandidateAdminPass123!",
    });
    expect(activated.awaitingAdminConfirmation).toBe(true);
    expect(activated.email).toBe(email);
    expect((await getPrisma().user.findUniqueOrThrow({ where: { id: invited.user.id } })).systemRole).toBe("USER");

    const candidateLogin = await authService.login({ email, password: "CandidateAdminPass123!" });
    expect(candidateLogin.user.systemRole).toBe("USER");

    // Wrong confirmation password must be rejected
    await expect(
      adminService.confirmAdminInvitation(adminActorId, invited.user.id, {
        reason: "Verified identity and onboarding checklist",
        confirmPassword: "WrongPassword123!",
      }),
    ).rejects.toThrow(/re-authentication|password/i);

    // Valid confirmation promotes to ADMIN, revokes prior USER sessions, and logs ADMIN_ROLE_GRANTED
    const confirmed = await adminService.confirmAdminInvitation(adminActorId, invited.user.id, {
      reason: "Verified identity and onboarding checklist",
      confirmPassword: adminActorPassword,
    });
    expect(confirmed.role).toBe("ADMIN");

    await expect(
      assertLiveRequestSession({ headers: { authorization: `Bearer ${candidateLogin.tokens.accessToken}` } }),
    ).rejects.toThrow();

    const grantAudit = await getPrisma().auditLog.findFirst({
      where: { targetRecordId: invited.user.id, actionName: "ADMIN_ROLE_GRANTED" },
    });
    expect(grantAudit).not.toBeNull();

    // Demote back using Google-only admin with confirmEmail re-auth
    const demoted = await adminService.updateRole(googleAdminId, invited.user.id, "USER", {
      role: "USER",
      reason: "Test cleanup demotion via Google-only admin",
      confirmEmail: googleAdminEmail,
    });
    expect(demoted.role).toBe("USER");
  }, 20_000);

  it("blocks ADMIN promotion without verified email and rolls back role change if required audit log fails", async () => {
    const prisma = getPrisma();
    const unverifiedEmail = `unverified-promo-${marker}@lumigap.test`;
    const hash = await passwordService.hash("UserPass123!");
    const target = await prisma.user.create({
      data: {
        email: unverifiedEmail,
        fullName: "Unverified Candidate",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: null,
      },
    });
    trackedUserIds.add(target.id);

    await expect(
      adminService.updateRole(adminActorId, target.id, "ADMIN", {
        role: "ADMIN",
        reason: "Should fail without verified email",
        confirmPassword: adminActorPassword,
      }),
    ).rejects.toThrow(/verified|verify/i);

    // Verify email, then simulate required audit log failure -> DB role must roll back
    await prisma.user.update({ where: { id: target.id }, data: { emailVerifiedAt: new Date() } });
    vi.spyOn(auditService, "logRequired").mockRejectedValueOnce(new Error("Simulated audit storage outage"));

    await expect(
      adminService.updateRole(adminActorId, target.id, "ADMIN", {
        role: "ADMIN",
        reason: "Audit failure must abort role grant",
        confirmPassword: adminActorPassword,
      }),
    ).rejects.toThrow(/Simulated audit storage outage/);

    const reloaded = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(reloaded.systemRole).toBe("USER");
  }, 20_000);

  it("tracks logical sessions across rotations and >10 sessions, revokes single session safely, and persists reuse revocation", async () => {
    const email = `sessions-user-${marker}@lumigap.test`;
    const otherEmail = `sessions-other-${marker}@lumigap.test`;
    const password = "SessionPassword123!";
    const hash = await passwordService.hash(password);
    const prisma = getPrisma();

    const user = await prisma.user.create({
      data: {
        email,
        fullName: "Session Test User",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    const otherUser = await prisma.user.create({
      data: {
        email: otherEmail,
        fullName: "Other Session User",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    trackedUserIds.add(user.id);
    trackedUserIds.add(otherUser.id);

    // Create 2 real login sessions
    const sessionA = await authService.login(
      { email, password },
      { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0", ipAddress: "203.0.113.11" },
    );
    const sessionB = await authService.login(
      { email, password },
      { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1", ipAddress: "198.51.100.22" },
    );

    // Rotate session A -> logical session count MUST stay 2 (not 3)
    const rotatedA = await authService.refresh(
      sessionA.tokens.refreshToken,
      { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0", ipAddress: "203.0.113.11" },
    );

    const afterRotate = await adminService.listUserSessions(user.id, { scope: "active", page: 1, pageSize: 20 });
    expect(afterRotate.summary.activeSessionCount).toBe(2);
    expect(afterRotate.summary.totalSessionCount).toBe(2);

    // Replaying the already-rotated refresh token triggers REUSE_DETECTED and MUST commit revocation (no rollback!)
    await expect(
      authService.refresh(sessionA.tokens.refreshToken),
    ).rejects.toThrow();

    // Session A's newest access token is now rejected, while Session B remains active!
    await expect(
      assertLiveRequestSession({ headers: { authorization: `Bearer ${rotatedA.accessToken}` } }),
    ).rejects.toThrow();
    await expect(
      assertLiveRequestSession({ headers: { authorization: `Bearer ${sessionB.tokens.accessToken}` } }),
    ).resolves.toBeUndefined();

    // Add 11 more logins so total active sessions = 12 (> 10 cap test)
    for (let i = 0; i < 11; i++) {
      await authService.login({ email, password }, { ipAddress: `203.0.113.${60 + i}` });
    }

    const detail = await adminService.getUser(user.id);
    expect(detail.sessionSummary.activeSessionCount).toBe(12);
    expect(detail.sessionSummary.totalSessionCount).toBe(13); // 12 active + 1 terminated security

    const activeList = await adminService.listUserSessions(user.id, { scope: "active", page: 1, pageSize: 20 });
    const targetSessionId = activeList.data[0]!.id;

    // Cross-user single-session revoke (IDOR check) must fail with 404
    await expect(
      adminService.revokeSession(adminActorId, otherUser.id, targetSessionId, "Cross-user IDOR probe"),
    ).rejects.toThrow(/not found/i);

    // Single-session revoke terminates only that session
    const revokedOne = await adminService.revokeSession(
      adminActorId,
      user.id,
      targetSessionId,
      "Revoke lost device",
    );
    expect(revokedOne.sessionId).toBe(targetSessionId);
    expect(revokedOne.revokedTokens).toBeGreaterThanOrEqual(1);

    const afterSingleRevoke = await adminService.listUserSessions(user.id, { scope: "active", page: 1, pageSize: 20 });
    expect(afterSingleRevoke.summary.activeSessionCount).toBe(11);

    // Revoke all remaining sessions returns exact logical session count (11)
    const revokedAll = await adminService.revokeSessions(adminActorId, user.id, "Security sweep");
    expect(revokedAll.revokedSessions).toBe(11);
    expect(revokedAll.revokedTokens).toBeGreaterThanOrEqual(11);

    // History view shows all terminated sessions
    const history = await adminService.listUserSessions(user.id, { scope: "history", page: 1, pageSize: 20 });
    expect(history.summary.activeSessionCount).toBe(0);
    expect(history.summary.totalSessionCount).toBe(13);
    expect(history.data.some((s) => s.status === "TERMINATED_SECURITY")).toBe(true);
    expect(history.data.some((s) => s.status === "REVOKED_BY_ADMIN")).toBe(true);
  }, 30_000);

  it("enforces verified admin email-change consistency while preserving independent institutional emails", async () => {
    const prisma = getPrisma();
    const oldEmail = `email-old-${marker}@gmail.com`;
    const newEmail = `email-new-${marker}@gmail.com`;
    const instEmail = `student-${marker}@fpt.edu.vn`;
    const otherPrimaryEmail = `conflict-${marker}@lumigap.test`;
    const password = "EmailChangePass123!";
    const hash = await passwordService.hash(password);

    const user = await prisma.user.create({
      data: {
        email: oldEmail,
        fullName: "Email Consistency User",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    const other = await prisma.user.create({
      data: {
        email: otherPrimaryEmail,
        fullName: "Conflict Owner",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    trackedUserIds.add(user.id);
    trackedUserIds.add(other.id);

    await prisma.userEmail.createMany({
      data: [
        { userId: user.id, normalizedEmail: oldEmail, isPrimary: true, purpose: "ACCOUNT", verifiedAt: new Date() },
        { userId: user.id, normalizedEmail: instEmail, isPrimary: false, purpose: "INSTITUTIONAL", verifiedAt: new Date() },
        { userId: other.id, normalizedEmail: otherPrimaryEmail, isPrimary: true, purpose: "ACCOUNT", verifiedAt: new Date() },
      ],
    });

    // Active session + password reset token prior to email change
    const login = await authService.login({ email: oldEmail, password });
    mockMailSuccess();
    const resetRes = await adminService.sendPasswordReset(adminActorId, user.id, {
      reason: "User requested admin recovery assistance",
      locale: "en",
    });
    expect(resetRes.delivery).toBe("SENT");
    const oldResetToken = capturedEmails.find((m) => m.kind === "password_reset")!.token;

    // Conflict with another user's email must be rejected
    await expect(
      adminService.requestEmailChange(adminActorId, user.id, {
        newEmail: otherPrimaryEmail,
        reason: "Should fail due to conflict",
        locale: "en",
      }),
    ).rejects.toThrow(/already linked/i);

    // Valid email change request sends confirmation link without mutating User.email yet
    const changeReq = await adminService.requestEmailChange(adminActorId, user.id, {
      newEmail,
      reason: "User migrated personal mailbox",
      locale: "en",
    });
    expect(changeReq.delivery).toBe("SENT");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe(oldEmail);

    const confirmToken = capturedEmails.find((m) => m.kind === "admin_email_change")!.token;
    const verified = await authService.verifyEmail(confirmToken);
    expect(verified).toMatchObject({
      verified: true,
      purpose: "ADMIN_EMAIL_CHANGE",
      updatedEmail: newEmail,
    });

    // User.email and primary UserEmail are atomically synced; institutional email preserved!
    const refreshedUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(refreshedUser.email).toBe(newEmail);

    const emails = await prisma.userEmail.findMany({ where: { userId: user.id } });
    expect(emails.find((e) => e.normalizedEmail === newEmail && e.isPrimary && e.verifiedAt)).toBeTruthy();
    expect(emails.find((e) => e.normalizedEmail === instEmail && e.purpose === "INSTITUTIONAL" && e.verifiedAt)).toBeTruthy();

    // Old session and old password-reset token are invalidated
    await expect(
      assertLiveRequestSession({ headers: { authorization: `Bearer ${login.tokens.accessToken}` } }),
    ).rejects.toThrow();
    await expect(
      authService.resetPassword({ token: oldResetToken, newPassword: "NewResetPass123!" }),
    ).rejects.toThrow();

    // Can log in with new email
    const newLogin = await authService.login({ email: newEmail, password });
    expect(newLogin.user.email).toBe(newEmail);
  }, 20_000);

  it("preserves owned research projects and academic profile when suspending and restoring a user", async () => {
    const prisma = getPrisma();
    const email = `academic-preserve-${marker}@fpt.edu.vn`;
    const hash = await passwordService.hash("AcademicPass123!");
    const user = await prisma.user.create({
      data: {
        email,
        fullName: "Academic Researcher",
        passwordHash: hash,
        role: "user",
        systemRole: "USER",
        accountStatus: "ACTIVE",
        isActive: true,
        emailVerifiedAt: new Date(),
        academicProfileType: "lecturer",
      },
    });
    trackedUserIds.add(user.id);

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          title: `Preserved Research Project ${marker}`,
          ownerId: user.id,
        },
      });
      await tx.projectMember.create({
        data: {
          projectId: created.id,
          userId: user.id,
          role: "OWNER",
        },
      });
      return created;
    });
    trackedProjectIds.add(project.id);

    await adminService.updateStatus(adminActorId, user.id, "SUSPENDED", "Temporary compliance review");

    const projectAfterSuspend = await prisma.project.findUnique({ where: { id: project.id } });
    expect(projectAfterSuspend).not.toBeNull();
    expect(projectAfterSuspend?.ownerId).toBe(user.id);

    const restored = await adminService.updateStatus(adminActorId, user.id, "ACTIVE", "Compliance review completed");
    expect(restored.accountStatus).toBe("ACTIVE");
    expect(restored.academicProfileType).toBe("lecturer");
  }, 20_000);
});
