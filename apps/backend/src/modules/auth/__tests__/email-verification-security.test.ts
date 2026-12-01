import crypto from "node:crypto";
import express from "express";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { env } from "../../../config/env.js";
import { authService } from "../auth.service.js";
import { authMailService } from "../auth-mail.service.js";
import { emailVerificationRateLimitService } from "../email-verification-rate-limit.service.js";
import { replaceActiveEmailVerificationToken } from "../email-verification-token.service.js";
import { affiliationService } from "../../verification/affiliation.service.js";
import { capabilityService } from "../../authorization/capability.service.js";
import { hashOpaqueToken } from "../token.service.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { authRouter } from "../auth.routes.js";
import { academicProfileRouter } from "../../academic-profiles/academic-profile.routes.js";
import { communityRouter } from "../../communities/community.routes.js";
import { creditRouter } from "../../credits/credit.routes.js";
import { userAiRouter } from "../../user-ai/user-ai.routes.js";
import { githubRouter } from "../../github/github.routes.js";

describe("email verification rate limiting (cooldown, hourly, daily, failure policy)", () => {
  const originalStore = env.RATE_LIMIT_STORE;
  const originalCd = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS;
  const originalHour = env.EMAIL_VERIFICATION_RESEND_MAX_PER_HOUR;
  const originalDay = env.EMAIL_VERIFICATION_RESEND_MAX_PER_DAY;

  beforeEach(() => {
    env.RATE_LIMIT_STORE = "memory";
    env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = 60;
    env.EMAIL_VERIFICATION_RESEND_MAX_PER_HOUR = 3;
    env.EMAIL_VERIFICATION_RESEND_MAX_PER_DAY = 5;
    emailVerificationRateLimitService.resetForTests();
  });

  afterEach(() => {
    env.RATE_LIMIT_STORE = originalStore;
    env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = originalCd;
    env.EMAIL_VERIFICATION_RESEND_MAX_PER_HOUR = originalHour;
    env.EMAIL_VERIFICATION_RESEND_MAX_PER_DAY = originalDay;
  });

  it("enforces 60s cooldown on SENT, skips 60s cooldown on FAILED, and enforces hourly/daily caps", async () => {
    const email = `rl-${crypto.randomUUID()}@example.test`;
    const userId = crypto.randomUUID();
    const t0 = 1_700_000_000_000;

    // A confirmed SMTP failure does not burn the 60s cooldown, but still decrements hourly/daily budget.
    const afterFail = await emailVerificationRateLimitService.record(email, userId, "FAILED", t0);
    expect(afterFail.allowed).toBe(true);
    expect(afterFail.remainingHourly).toBe(2);
    expect(afterFail.remainingDaily).toBe(4);

    // A successful send starts the 60s cooldown.
    const afterSent = await emailVerificationRateLimitService.record(email, userId, "SENT", t0 + 2_000);
    expect(afterSent.allowed).toBe(false);
    expect(afterSent.reason).toBe("COOLDOWN");
    expect(afterSent.retryAfterSeconds).toBe(60);

    // After 61s, allowed again; 3rd attempt hits HOURLY_LIMIT.
    const afterCooldown = await emailVerificationRateLimitService.inspect(email, userId, t0 + 63_000);
    expect(afterCooldown.allowed).toBe(true);
    const afterThird = await emailVerificationRateLimitService.record(email, userId, "SENT", t0 + 63_000);
    expect(afterThird.allowed).toBe(false);
    expect(afterThird.reason).toBe("HOURLY_LIMIT");
    expect(afterThird.remainingHourly).toBe(0);

    // Two hours later, hourly resets, two more attempts hit DAILY_LIMIT (total 5).
    const t2h = t0 + 2 * 60 * 60 * 1_000;
    await emailVerificationRateLimitService.record(email, userId, "SENT", t2h);
    const afterFifth = await emailVerificationRateLimitService.record(email, userId, "SENT", t2h + 70_000);
    expect(afterFifth.allowed).toBe(false);
    expect(afterFifth.reason).toBe("DAILY_LIMIT");
    expect(afterFifth.remainingDaily).toBe(0);
  });
});

describe("replaceActiveEmailVerificationToken concurrency contract", () => {
  it("locks user row, deletes expired tokens, invalidates prior active token for same email+purpose, and inserts replacement", async () => {
    const calls: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async () => {
        calls.push("lock");
        return [{ id: "u1" }];
      }),
      emailVerificationToken: {
        deleteMany: vi.fn(async () => {
          calls.push("deleteExpired");
          return { count: 1 };
        }),
        updateMany: vi.fn(async () => {
          calls.push("invalidateActive");
          return { count: 1 };
        }),
        create: vi.fn(async () => {
          calls.push("create");
          return { id: "tok-2" };
        }),
      },
    };

    const issuedAt = new Date("2026-11-28T10:00:00.000Z");
    const expiresAt = new Date("2026-11-29T10:00:00.000Z");
    const created = await replaceActiveEmailVerificationToken(tx as never, {
      userId: "00000000-0000-4000-8000-000000000001",
      userEmailId: "00000000-0000-4000-8000-000000000002",
      email: "researcher@example.test",
      purpose: "PRIMARY_EMAIL_VERIFICATION",
      tokenHash: "hash-value",
      deliveryState: "PENDING",
      issuedAt,
      expiresAt,
    });

    expect(created.id).toBe("tok-2");
    expect(calls).toEqual(["lock", "deleteExpired", "invalidateActive", "create"]);
    expect(tx.emailVerificationToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "researcher@example.test",
          purpose: "PRIMARY_EMAIL_VERIFICATION",
          deliveryState: "PENDING",
        }),
      }),
    );
  });
});

describe.sequential("email verification security & account lifecycle (PostgreSQL persistence)", () => {
  const prisma = getPrisma();
  const createdEmails: string[] = [];
  const originalStore = env.RATE_LIMIT_STORE;
  const originalDeliveryMode = env.EMAIL_DELIVERY_MODE;

  function uniqueEmail(prefix: string, domain = "example.test"): string {
    const email = `${prefix}-${crypto.randomUUID()}@${domain}`;
    createdEmails.push(email);
    return email;
  }

  beforeEach(() => {
    env.RATE_LIMIT_STORE = "memory";
    env.EMAIL_DELIVERY_MODE = "log";
    emailVerificationRateLimitService.resetForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    env.RATE_LIMIT_STORE = originalStore;
    env.EMAIL_DELIVERY_MODE = originalDeliveryMode;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
  });

  it("blocks unverified accounts from restricted routes with 403 EMAIL_VERIFICATION_REQUIRED while allowing verification state", async () => {
    const email = uniqueEmail("unverified-guard");
    vi.spyOn(authMailService, "sendEmailVerification").mockResolvedValue(true);

    const registered = await authService.register({
      email,
      password: "StrongPassword123",
      fullName: "Unverified Researcher",
    });

    const app = express();
    app.use(express.json());
    app.use("/api/v1/auth", authRouter);
    app.use("/api/v1/academic-profiles", academicProfileRouter);
    app.use("/api/v1/communities", communityRouter);
    app.use("/api/v1/credits", creditRouter);
    app.use("/api/v1/user-ai", userAiRouter);
    app.use("/api/v1/github", githubRouter);
    app.use(errorHandler);

    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/api/v1`;
    const authHeader = { Authorization: `Bearer ${registered.tokens.accessToken}` };

    try {
      // Allowed pre-verification endpoints
      const meRes = await fetch(`${base}/auth/me`, { headers: authHeader });
      expect(meRes.status).toBe(200);
      const stateRes = await fetch(`${base}/auth/email/verification-state`, { headers: authHeader });
      expect(stateRes.status).toBe(200);
      const stateBody = (await stateRes.json()).data;
      expect(stateBody.emailVerified).toBe(false);
      expect(stateBody.email).toBe(email);

      // Blocked restricted endpoints
      const restrictedRequests: Array<{ method?: string; path: string; body?: unknown }> = [
        { path: "/auth/search?q=a" },
        { path: "/auth/rankings/me" },
        { method: "POST", path: "/auth/me/emails", body: { email: "extra@example.edu" } },
        { path: "/academic-profiles/me/orcid" },
        { path: "/academic-profiles/me/academic-identities" },
        { method: "POST", path: "/communities", body: { name: "Test Community" } },
        { path: "/credits/balance" },
        { path: "/user-ai/settings" },
        { path: "/github/status" },
      ];

      for (const reqSpec of restrictedRequests) {
        const res = await fetch(`${base}${reqSpec.path}`, {
          method: reqSpec.method ?? "GET",
          headers: {
            ...authHeader,
            ...(reqSpec.body ? { "Content-Type": "application/json" } : {}),
          },
          body: reqSpec.body ? JSON.stringify(reqSpec.body) : undefined,
        });
        expect(res.status, `Expected 403 on ${reqSpec.method ?? "GET"} ${reqSpec.path}`).toBe(403);
        const payload = await res.json();
        expect(payload.error?.code, `Expected EMAIL_VERIFICATION_REQUIRED on ${reqSpec.path}`).toBe(
          "EMAIL_VERIFICATION_REQUIRED",
        );
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("enforces concurrent resend safety, invalidates superseded links, rejects expired/used/disabled tokens, and sends welcome email once", async () => {
    const email = uniqueEmail("lifecycle");
    const capturedTokens: string[] = [];
    vi.spyOn(authMailService, "sendEmailVerification").mockImplementation(async (_to, token) => {
      capturedTokens.push(token);
      return true;
    });
    const welcomeSpy = vi.spyOn(authMailService, "sendWelcomeEmail").mockResolvedValue(true);

    const reg = await authService.register({
      email,
      password: "StrongPassword123",
      fullName: "Lifecycle User",
      locale: "vi",
    });
    expect(capturedTokens).toHaveLength(1);
    const firstToken = capturedTokens[0];

    // Bypass cooldown in rate limit memory to issue a fresh replacement token
    emailVerificationRateLimitService.resetForTests();
    await authService.resendEmailVerification(email, {
      authenticatedUserId: reg.user.id,
      locale: "vi",
    });
    expect(capturedTokens).toHaveLength(2);
    const secondToken = capturedTokens[1];

    // Only one active unconsumed/non-invalidated token exists in PostgreSQL
    const activeCount = await prisma.emailVerificationToken.count({
      where: { userId: reg.user.id, consumedAt: null, invalidatedAt: null },
    });
    expect(activeCount).toBe(1);

    // Superseded first token is rejected with EMAIL_VERIFICATION_SUPERSEDED
    await expect(authService.verifyEmail(firstToken)).rejects.toMatchObject({
      statusCode: 400,
      code: "EMAIL_VERIFICATION_SUPERSEDED",
    });

    // Even if downstream affiliation/capability hooks throw, verification commits and welcome email sends once
    vi.spyOn(affiliationService, "verifyFromEmail").mockRejectedValueOnce(new Error("transient affiliation error"));
    vi.spyOn(capabilityService, "evaluate").mockRejectedValueOnce(new Error("transient capability error"));

    const verified = await authService.verifyEmail(secondToken, reg.user.id);
    expect(verified.verified).toBe(true);
    expect(verified.purpose).toBe("PRIMARY_EMAIL_VERIFICATION");
    expect(verified.sessionMismatch).toBe(false);
    expect(welcomeSpy).toHaveBeenCalledTimes(1);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: reg.user.id } });
    expect(dbUser.emailVerifiedAt).not.toBeNull();
    expect(dbUser.welcomeEmailSentAt).not.toBeNull();

    // Replay of consumed token fails cleanly with EMAIL_VERIFICATION_USED and does not resend welcome email
    await expect(authService.verifyEmail(secondToken)).rejects.toMatchObject({
      statusCode: 400,
      code: "EMAIL_VERIFICATION_USED",
    });
    expect(welcomeSpy).toHaveBeenCalledTimes(1);

    // Unknown token fails with EMAIL_VERIFICATION_INVALID
    await expect(authService.verifyEmail("not-a-valid-token")).rejects.toMatchObject({
      statusCode: 400,
      code: "EMAIL_VERIFICATION_INVALID",
    });
  });

  it("blocks verification when the token is expired, belongs to a disabled account, or matches a different signed-in user", async () => {
    const emailA = uniqueEmail("disabled-check");
    const emailB = uniqueEmail("other-session");
    const tokens: Record<string, string> = {};
    vi.spyOn(authMailService, "sendEmailVerification").mockImplementation(async (to, token) => {
      tokens[to] = token;
      return true;
    });
    vi.spyOn(authMailService, "sendWelcomeEmail").mockResolvedValue(true);

    const regA = await authService.register({ email: emailA, password: "StrongPassword123", fullName: "User A" });
    await authService.register({ email: emailB, password: "StrongPassword123", fullName: "User B" });

    // Expire A's token in DB and confirm EMAIL_VERIFICATION_EXPIRED
    await prisma.emailVerificationToken.updateMany({
      where: { userId: regA.user.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await expect(authService.verifyEmail(tokens[emailA])).rejects.toMatchObject({
      statusCode: 400,
      code: "EMAIL_VERIFICATION_EXPIRED",
    });

    // Unexpire A's token but suspend A's account -> ACCOUNT_UNAVAILABLE and token remains unconsumed
    await prisma.emailVerificationToken.updateMany({
      where: { userId: regA.user.id },
      data: { expiresAt: new Date(Date.now() + 600_000) },
    });
    await prisma.user.update({
      where: { id: regA.user.id },
      data: { isActive: false, accountStatus: "SUSPENDED" },
    });
    await expect(authService.verifyEmail(tokens[emailA])).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_UNAVAILABLE",
    });
    const unconsumed = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: regA.user.id } });
    expect(unconsumed.consumedAt).toBeNull();

    // Verifying B's token while authenticated as A reports sessionMismatch: true
    const mismatchResult = await authService.verifyEmail(tokens[emailB], regA.user.id);
    expect(mismatchResult.verified).toBe(true);
    expect(mismatchResult.sessionMismatch).toBe(true);
  });

  it("prevents account enumeration on unauthenticated resend while returning honest state to authenticated owner", async () => {
    const missingEmail = uniqueEmail("nonexistent");
    const smtpFailEmail = uniqueEmail("smtp-fail");

    // Unauthenticated resend for unknown email returns uniform { accepted: true }
    const unknownRes = await authService.resendEmailVerification(missingEmail);
    expect(unknownRes).toEqual({ accepted: true });

    vi.spyOn(authMailService, "sendEmailVerification").mockRejectedValue(new Error("SMTP down"));
    const reg = await authService.register({ email: smtpFailEmail, password: "StrongPassword123", fullName: "SMTP Fail" });
    expect(reg.verificationEmailDelivery).toBe("FAILED");

    // Unauthenticated resend hides SMTP failure to prevent enumeration
    const anonResend = await authService.resendEmailVerification(smtpFailEmail);
    expect(anonResend).toEqual({ accepted: true });

    // Authenticated owner receives accurate delivery status without throwing
    const ownerResend = await authService.resendEmailVerification(smtpFailEmail, {
      authenticatedUserId: reg.user.id,
    });
    expect(ownerResend.accepted).toBe(false);
    expect(ownerResend.delivery).toBe("FAILED");
  });

  it("requires independent recovery before linking an unfamiliar Google identity and revokes the pre-hijacker sessions", async () => {
    const victimEmail = uniqueEmail("prehijack-victim");
    const secondaryEmail = uniqueEmail("unverified-secondary");
    const ownerEmail = uniqueEmail("secondary-owner");
    const issuedTokens: string[] = [];

    vi.spyOn(authMailService, "sendEmailVerification").mockImplementation(async (_to, token) => {
      issuedTokens.push(token);
      return true;
    });
    vi.spyOn(authMailService, "sendWelcomeEmail").mockResolvedValue(true);

    // Attacker pre-registers victim's email with attacker's password and gets a refresh token
    const attackerReg = await authService.register({
      email: victimEmail,
      password: "AttackerPassword123",
      fullName: "Attacker Squatter",
    });
    const attackerTokenHash = hashOpaqueToken(attackerReg.tokens.refreshToken);

    // A Google email claim alone cannot attach an unfamiliar provider to this account.
    const googleSubject = `google-victim-${crypto.randomUUID()}`;
    const google = { subject: googleSubject, email: victimEmail, emailVerified: true, name: "Real Owner" };
    await expect(authService.googleLogin(google)).rejects.toMatchObject({ code: "GOOGLE_LINK_REQUIRED" });
    let recoveryToken = "";
    vi.spyOn(authMailService, "sendPasswordReset").mockImplementation(async (_to, _name, token) => { recoveryToken = token; return true; });
    await authService.forgotPassword(victimEmail);
    await authService.resetPassword({ token: recoveryToken, newPassword: "RecoveredOwnerPassword123" });
    const ownerSession = await authService.login({ email: victimEmail, password: "RecoveredOwnerPassword123" });
    await authService.authorizeGoogleLink(ownerSession.user.id, "RecoveredOwnerPassword123");
    const sessionId = (await import("../token.service.js")).tokenService.verifyAccessToken(ownerSession.tokens.accessToken).sessionId;
    await authService.linkGoogleIdentity(ownerSession.user.id, sessionId, google);
    const googleSession = await authService.googleLogin(google);
    expect(googleSession.user.id).toBe(attackerReg.user.id);
    expect(googleSession.user.emailVerifiedAt).toBeTruthy();
    const victimDb = await prisma.user.findUniqueOrThrow({ where: { id: attackerReg.user.id } });
    expect(victimDb.passwordHash).not.toBeNull();
    const attackerRefresh = await prisma.refreshToken.findFirstOrThrow({ where: { tokenHash: attackerTokenHash } });
    expect(attackerRefresh.revokedAt).not.toBeNull();
    const auditEvent = await prisma.auditLog.findFirst({
      where: { userId: attackerReg.user.id, actionName: "auth.password_reset.completed" },
    });
    expect(auditEvent).not.toBeNull();
    await expect(
      authService.login({ email: victimEmail, password: "AttackerPassword123" }),
    ).rejects.toMatchObject({ statusCode: 401 });
    await expect(authService.verifyEmail(issuedTokens[0])).rejects.toMatchObject({
      statusCode: 400,
    });

    // Conflicting Google subject for the same verified email is blocked with 409
    await expect(
      authService.googleLogin({
        subject: `google-conflict-${crypto.randomUUID()}`,
        email: victimEmail,
        emailVerified: true,
        name: "Imposter",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Unverified secondary email on another account MUST NOT be auto-linked via Google
    const owner = await prisma.user.create({
      data: { email: ownerEmail, fullName: "Owner", emailVerifiedAt: new Date() },
    });
    await prisma.userEmail.create({
      data: { userId: owner.id, normalizedEmail: secondaryEmail, isPrimary: false, purpose: "INSTITUTIONAL", verifiedAt: null },
    });
    await expect(
      authService.googleLogin({
        subject: `google-sec-${crypto.randomUUID()}`,
        email: secondaryEmail,
        emailVerified: true,
        name: "Secondary Claim",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("allows unverified primary email correction with password check, invalidating old tokens, and allows password reset to verify unverified primary email", async () => {
    const typoEmail = uniqueEmail("typo-initial");
    const fixedEmail = uniqueEmail("fixed-target");
    const captured: Array<{ to: string; token: string }> = [];
    vi.spyOn(authMailService, "sendEmailVerification").mockImplementation(async (to, token) => {
      captured.push({ to, token });
      return true;
    });
    vi.spyOn(authMailService, "sendWelcomeEmail").mockResolvedValue(true);

    const reg = await authService.register({
      email: typoEmail,
      password: "StrongPassword123",
      fullName: "Typo User",
    });
    const oldToken = captured[0].token;

    // Wrong password rejected
    await expect(
      authService.updateUnverifiedEmail(reg.user.id, {
        newEmail: fixedEmail,
        currentPassword: "WrongPassword123",
      }),
    ).rejects.toMatchObject({ statusCode: 401 });

    // Correct password updates primary email, invalidates old token, and sends new token
    const updated = await authService.updateUnverifiedEmail(reg.user.id, {
      newEmail: fixedEmail,
      currentPassword: "StrongPassword123",
      locale: "en",
    });
    expect(updated.user.email).toBe(fixedEmail);
    expect(updated.verificationEmailDelivery).toBe("SENT");
    expect(captured).toHaveLength(2);
    expect(captured[1].to).toBe(fixedEmail);

    // Old token for typoEmail is no longer valid
    await expect(authService.verifyEmail(oldToken)).rejects.toMatchObject({ statusCode: 400 });

    // Password reset on this still-unverified account verifies primary email atomically & sends welcome email once
    let resetToken = "";
    vi.spyOn(authMailService, "sendPasswordReset").mockImplementation(async (_to, _name, token) => {
      resetToken = token;
      return true;
    });
    await authService.forgotPassword(fixedEmail);
    expect(resetToken).toBeTruthy();

    await authService.resetPassword({ token: resetToken, newPassword: `Test-reset-${crypto.randomUUID()}` });
    const dbAfterReset = await prisma.user.findUniqueOrThrow({ where: { id: reg.user.id } });
    expect(dbAfterReset.emailVerifiedAt).not.toBeNull();
    expect(dbAfterReset.welcomeEmailSentAt).not.toBeNull();

    // Token issued before reset is now invalidated
    await expect(authService.verifyEmail(captured[1].token)).rejects.toMatchObject({ statusCode: 400 });
  });
});
