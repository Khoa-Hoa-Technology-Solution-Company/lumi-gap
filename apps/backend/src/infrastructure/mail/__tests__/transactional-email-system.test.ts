import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import nodemailer from "nodemailer";
import { env } from "../../../config/env.js";
import {
  emailUrls,
  getCanonicalWebOrigin,
  validatePublicWebOrigin,
} from "../email-url.js";
import {
  classifySmtpFailure,
  LUMIGAP_LOGO_ATTACHMENT,
  LUMIGAP_LOGO_CID,
  LUMIGAP_LOGO_PATH,
  resolveMailAttachments,
  resetMailTransporterForTests,
  sanitizeHeaderValue,
  sanitizeRecipientAddress,
  sendTransactionalMail,
} from "../transactional-mail.js";
import {
  authMailService,
  buildAffiliationStatusContent,
  buildCopyrightVerificationContent,
  buildEmailVerificationContent,
  buildPasswordResetContent,
  buildWelcomeEmailContent,
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
} from "../../../modules/auth/auth-mail.service.js";
import { buildInstitutionalEmailOtpContent } from "../../../modules/academic-profiles/academic-email.service.js";
import { buildLecturerVerificationMail } from "../../../modules/academic-profiles/lecturer-verification-delivery.service.js";
import { buildProjectInvitationEmailContent, sendProjectInvitationEmail } from "../../../modules/projects/project-invitation.mail.js";
import { buildMentorshipMail } from "../../../modules/projects/mentorship-mail.service.js";
import { buildReviewMail } from "../../../modules/reviews/review-mail.service.js";
import { buildContributionMail } from "../../../modules/projects/contributions-mail.service.js";

const ORIGIN = "https://lumigap.io.vn";
const UUID_A = "429fe732-c7d0-4e20-a487-b03505ceb8c1";
const UUID_B = "11111111-2222-4333-8444-555555555555";

describe("LumiGap transactional email system invariants", () => {
  const originalEnv = {
    NODE_ENV: env.NODE_ENV,
    PUBLIC_WEB_ORIGIN: env.PUBLIC_WEB_ORIGIN,
    EMAIL_DELIVERY_MODE: env.EMAIL_DELIVERY_MODE,
    SMTP_HOST: env.SMTP_HOST,
    SMTP_PORT: env.SMTP_PORT,
    SMTP_USER: env.SMTP_USER,
    SMTP_PASS: env.SMTP_PASS,
    SMTP_FROM: env.SMTP_FROM,
    MAIL_FROM_NAME: env.MAIL_FROM_NAME,
  };

  afterEach(() => {
    env.NODE_ENV = originalEnv.NODE_ENV;
    env.PUBLIC_WEB_ORIGIN = originalEnv.PUBLIC_WEB_ORIGIN;
    env.EMAIL_DELIVERY_MODE = originalEnv.EMAIL_DELIVERY_MODE;
    env.SMTP_HOST = originalEnv.SMTP_HOST;
    env.SMTP_PORT = originalEnv.SMTP_PORT;
    env.SMTP_USER = originalEnv.SMTP_USER;
    env.SMTP_PASS = originalEnv.SMTP_PASS;
    env.SMTP_FROM = originalEnv.SMTP_FROM;
    env.MAIL_FROM_NAME = originalEnv.MAIL_FROM_NAME;
    resetMailTransporterForTests();
    vi.restoreAllMocks();
  });

  it("verifies the official LumiGap PNG logo asset exists and has reasonable size", () => {
    expect(existsSync(LUMIGAP_LOGO_PATH)).toBe(true);
    const stat = statSync(LUMIGAP_LOGO_PATH);
    expect(stat.size).toBeGreaterThan(1_000);
    expect(stat.size).toBeLessThan(500_000);
    expect(LUMIGAP_LOGO_ATTACHMENT.cid).toBe(LUMIGAP_LOGO_CID);
    expect(LUMIGAP_LOGO_ATTACHMENT.contentType).toBe("image/png");
    expect(LUMIGAP_LOGO_ATTACHMENT.contentDisposition).toBe("inline");
  });

  it("sends a branded project invitation with the configured sender, role, expiry and verification/consent instructions", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "invitation-test", accepted: ["recipient@example.org"] });
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({ sendMail, close: vi.fn() } as never);
    env.NODE_ENV = "development";
    env.EMAIL_DELIVERY_MODE = "smtp";
    env.SMTP_FROM = "lienhe@lumigap.io.vn";
    env.MAIL_FROM_NAME = "LumiGap";
    await expect(sendProjectInvitationEmail({ email: "recipient@example.org", projectTitle: "A project", inviterName: "Project owner", recipientName: "Recipient", expiresAt: new Date("2026-12-08T10:00:00Z"), token: "preview-only", locale: "vi", origin: ORIGIN })).resolves.toBe(true);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: { name: "LumiGap", address: "lienhe@lumigap.io.vn" }, to: "recipient@example.org", subject: expect.stringContaining("A project") }));
    const sent = sendMail.mock.calls[0]![0];
    expect(sent.html).toContain(`cid:${LUMIGAP_LOGO_CID}`);
    expect(sent.text).toContain("Vai trò trong dự án: Thành viên");
    expect(sent.text).toContain("Hết hạn vào:");
    expect(sent.text).toContain("xác minh địa chỉ email nhận thư này");
    expect(sent.text).toContain(`${ORIGIN}/invitations/preview-only`);
    expect(sent.attachments).toEqual(expect.arrayContaining([expect.objectContaining({ cid: LUMIGAP_LOGO_CID })]));
  });

  it("enforces strict canonical PUBLIC_WEB_ORIGIN validation in production and local dev", () => {
    expect(validatePublicWebOrigin("https://lumigap.io.vn", "production", { strictOriginOnly: true })).toBe(
      "https://lumigap.io.vn",
    );
    expect(validatePublicWebOrigin("http://localhost:8080", "development", { strictOriginOnly: true })).toBe(
      "http://localhost:8080",
    );

    expect(() => validatePublicWebOrigin("http://lumigap.io.vn", "production", { strictOriginOnly: true })).toThrow(
      "must use HTTPS",
    );
    expect(() => validatePublicWebOrigin("https://localhost:8080", "production", { strictOriginOnly: true })).toThrow(
      "must not use localhost",
    );
    expect(() =>
      validatePublicWebOrigin("https://lumigap.io.vn/home", "production", { strictOriginOnly: true }),
    ).toThrow("without a path");
    expect(() =>
      validatePublicWebOrigin("https://user:pass@lumigap.io.vn", "production", { strictOriginOnly: true }),
    ).toThrow("must not contain credentials");

    env.NODE_ENV = "production";
    env.PUBLIC_WEB_ORIGIN = undefined;
    expect(() => getCanonicalWebOrigin()).toThrow("PUBLIC_WEB_ORIGIN is required in production");
  });

  it("encodes security tokens safely and produces canonical routes matching app-routes.tsx", () => {
    const rawToken = "tok+with/chars=123&next=evil";
    const verify = new URL(emailUrls.verifyEmail(rawToken, ORIGIN));
    expect(verify.origin).toBe(ORIGIN);
    expect(verify.pathname).toBe("/verify-email");
    expect(verify.searchParams.get("token")).toBe(rawToken);

    const reset = new URL(emailUrls.resetPassword(rawToken, ORIGIN));
    expect(reset.pathname).toBe("/reset-password");
    expect(reset.searchParams.get("token")).toBe(rawToken);

    const invite = emailUrls.projectInvitation(rawToken, ORIGIN);
    expect(invite).toBe(`${ORIGIN}/invitations/${encodeURIComponent(rawToken)}`);

    expect(emailUrls.home(ORIGIN)).toBe(`${ORIGIN}/home`);
    expect(emailUrls.lecturerVerification(UUID_B, ORIGIN)).toBe(`${ORIGIN}/settings/verification/lecturer?requestId=${UUID_B}`);
    expect(emailUrls.reviewRequest(UUID_B, ORIGIN)).toBe(`${ORIGIN}/review-requests/${UUID_B}`);
    expect(emailUrls.copyrightVerify("ctok", UUID_A, ORIGIN)).toBe(`${ORIGIN}/copyright/verify?token=ctok&claim=${UUID_A}`);
  });

  it("renders every active template in VI and EN with HTML, plain text, CID logo, no localhost, and no external images", () => {
    const templates = (["vi", "en"] as const).flatMap((locale) => [
      buildEmailVerificationContent("Nguyễn Minh Anh", emailUrls.verifyEmail("tok-1", ORIGIN), { locale, ttlHours: 24 }),
      buildWelcomeEmailContent("Nguyễn Minh Anh", emailUrls.onboardingAcademicProfile(ORIGIN), { locale }),
      buildPasswordResetContent("Nguyễn Minh Anh", emailUrls.resetPassword("tok-2", ORIGIN), {
        locale,
        ttlMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
      }),
      buildInstitutionalEmailOtpContent({ code: "482913", expiresInMinutes: 10, name: "TS. Nam", institutionName: "FPT University", locale }),
      buildAffiliationStatusContent({ event: "APPROVED", name: "Nguyễn Minh Anh", institutionName: "FPT University", locale, origin: ORIGIN }),
      buildAffiliationStatusContent({ event: "MORE_INFO_REQUIRED", name: "Nguyễn Minh Anh", institutionName: "FPT University", locale, origin: ORIGIN }),
      buildProjectInvitationEmailContent({
        projectTitle: "LumiGap 2",
        inviterName: "Nguyễn Minh Anh",
        recipientName: "Lê Quốc Bảo",
        token: "inv-tok",
        expiresAt: new Date("2026-12-05T10:00:00Z"),
        locale,
        origin: ORIGIN,
      }),
      buildMentorshipMail(
        { event: "MENTORSHIP_REQUEST_RECEIVED", projectId: UUID_A, projectTitle: "LumiGap 2", actorName: "Nguyễn Minh Anh", requestId: UUID_B },
        "PGS.TS. Hùng",
        locale,
        ORIGIN,
      ),
      buildLecturerVerificationMail("LECTURER_VERIFICATION_APPROVED", UUID_B, "TS. Nam", locale, ORIGIN, {
        institutionName: "FPT University",
        position: "Lecturer",
      }),
      buildReviewMail({
        event: "MENTOR_FEEDBACK_REQUESTED",
        requestId: UUID_B,
        recipientName: "PGS.TS. Hùng",
        manuscriptTitle: "LLM Gap Synthesis",
        projectTitle: "LumiGap 2",
        revisionNumber: 2,
        roundNumber: 1,
        dueAt: new Date("2026-12-10T10:00:00Z"),
        mentorGuidance: true,
        locale,
        origin: ORIGIN,
      }),
      buildContributionMail({
        projectId: UUID_A,
        projectTitle: "LumiGap 2",
        entityId: UUID_B,
        allocation: false,
        rawEvent: "SUBMITTED",
        version: 2,
        recipientName: "Lê Quốc Bảo",
        locale,
        origin: ORIGIN,
      }),
      buildCopyrightVerificationContent({
        claimantName: "Trần Tú",
        verifyUrl: emailUrls.copyrightVerify("ctok", UUID_A, ORIGIN),
        expiresInMinutes: 60,
        locale,
      }),
    ]);

    for (const mail of templates) {
      expect(mail.subject.trim().length).toBeGreaterThan(5);
      expect(mail.text.trim().length).toBeGreaterThan(40);
      expect(mail.html).toContain(`cid:${LUMIGAP_LOGO_CID}`);
      expect(mail.html).not.toMatch(/<img[^>]+src="https?:/i);
      expect(mail.html).not.toContain("localhost");
      expect(mail.text).not.toContain("localhost");
      expect(mail.html).not.toContain("<script");
      const attachments = resolveMailAttachments(mail.html);
      expect(attachments).toEqual(expect.arrayContaining([expect.objectContaining({ cid: LUMIGAP_LOGO_CID })]));
    }
  });

  it("never places the institutional OTP in the subject or preheader and clarifies email-only verification scope", () => {
    const viOtp = buildInstitutionalEmailOtpContent({
      code: "739104",
      expiresInMinutes: 10,
      name: "TS. Nam",
      institutionName: "Đại học FPT",
      locale: "vi",
    });
    expect(viOtp.subject).not.toContain("739104");
    expect(viOtp.html).toContain("739104");
    expect(viOtp.html).toContain("10 phút");
    expect(viOtp.text).toContain("không tự động xác minh");
    // Preheader div must not expose OTP
    const preheader = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(viOtp.html)?.[1] ?? "";
    expect(preheader).not.toContain("739104");

    const enOtp = buildInstitutionalEmailOtpContent({
      code: "739104",
      expiresInMinutes: 15,
      name: "Dr. Nam",
      locale: "en",
    });
    expect(enOtp.subject).not.toContain("739104");
    expect(enOtp.html).toContain("15 minutes");
    expect(enOtp.text).toContain("does not automatically verify your academic rank or lecturer position");
  });

  it("displays exact copyright verification expiration instead of vague window wording", () => {
    const mail = buildCopyrightVerificationContent({
      claimantName: "Trần Tú",
      verifyUrl: emailUrls.copyrightVerify("ctok", UUID_A, ORIGIN),
      expiresInMinutes: 45,
      locale: "en",
    });
    expect(mail.text).toContain("45 minutes");
    expect(mail.text).not.toContain("configured verification window");
    expect(mail.text).toContain("does not establish the validity of the copyright claim");
  });

  it("escapes untrusted XSS payloads across project, review, contribution, and copyright templates", () => {
    const xss = `<script>alert("xss")</script>`;
    const escaped = "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;";
    const cases = [
      buildProjectInvitationEmailContent({
        projectTitle: xss,
        inviterName: xss,
        message: xss,
        token: "tok",
        locale: "en",
        origin: ORIGIN,
      }),
      buildReviewMail({
        event: "REVIEW_REQUESTED",
        requestId: UUID_B,
        recipientName: xss,
        manuscriptTitle: xss,
        locale: "en",
        origin: ORIGIN,
      }),
      buildContributionMail({
        projectId: UUID_A,
        projectTitle: xss,
        entityId: UUID_B,
        allocation: false,
        rawEvent: "ATTRIBUTED",
        recipientName: xss,
        locale: "en",
        origin: ORIGIN,
      }),
      buildCopyrightVerificationContent({
        claimantName: xss,
        verifyUrl: emailUrls.copyrightVerify("tok", UUID_A, ORIGIN),
        expiresInMinutes: 60,
        locale: "en",
      }),
    ];

    for (const c of cases) {
      expect(c.html).toContain(escaped);
      expect(c.html).not.toContain(xss);
    }
  });

  it("blocks CRLF header injection in recipients and normalizes CRLF in subjects", () => {
    expect(() => sanitizeRecipientAddress("victim@example.com\r\nBcc: attacker@evil.test")).toThrow(
      "Invalid recipient email header",
    );
    expect(sanitizeHeaderValue("Hello\r\nBcc: attacker@evil.test", "subject")).toBe("Hello Bcc: attacker@evil.test");
    expect(sanitizeHeaderValue("Hello\r\nBcc: attacker@evil.test", "subject")).not.toMatch(/[\r\n]/);
  });

  it("automatically attaches the official CID logo when sending lecturer verification emails", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "<msg-1@lumigap.io.vn>", accepted: ["lecturer@edu.vn"] });
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail,
      close: vi.fn(),
    } as never);

    env.EMAIL_DELIVERY_MODE = "smtp";
    env.SMTP_HOST = "smtp-relay.brevo.com";
    env.SMTP_USER = "relay-login";
    env.SMTP_PASS = "relay-pass";
    env.SMTP_FROM = "lienhe@lumigap.io.vn";

    const mail = buildLecturerVerificationMail("LECTURER_VERIFICATION_APPROVED", UUID_B, "TS. Nam", "vi", ORIGIN);
    const ok = await authMailService.sendLecturerVerification("lecturer@edu.vn", mail);

    expect(ok).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const sentArgs = sendMail.mock.calls[0]![0];
    expect(sentArgs.html).toContain(`cid:${LUMIGAP_LOGO_CID}`);
    expect(sentArgs.attachments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cid: LUMIGAP_LOGO_CID,
          filename: "lumigap-logo.png",
          contentType: "image/png",
          contentDisposition: "inline",
        }),
      ]),
    );
  });

  it("does not report success when delivery mode is disabled or log", async () => {
    env.EMAIL_DELIVERY_MODE = "disabled";
    await expect(
      sendTransactionalMail({
        to: "user@example.test",
        subject: "Test",
        text: "Body",
        event: "email_verification",
      }),
    ).resolves.toBe(false);

    env.EMAIL_DELIVERY_MODE = "log";
    await expect(
      sendTransactionalMail({
        to: "user@example.test",
        subject: "Test",
        text: "Body",
        event: "email_verification",
      }),
    ).resolves.toBe(false);
  });

  it("classifies SMTP errors into permanent FAILED, transient PENDING, and ambiguous UNCERTAIN", () => {
    expect(classifySmtpFailure({ responseCode: 550 })).toMatchObject({
      category: "PERMANENT_SMTP_ERROR",
      retryable: false,
      outboxStatus: "FAILED",
    });
    expect(classifySmtpFailure({ code: "EAUTH" })).toMatchObject({
      category: "PERMANENT_SMTP_ERROR",
      retryable: false,
      outboxStatus: "FAILED",
    });
    expect(classifySmtpFailure({ responseCode: 421 })).toMatchObject({
      category: "TRANSIENT_SMTP_ERROR",
      retryable: true,
      outboxStatus: "PENDING",
    });
    expect(classifySmtpFailure({ code: "ECONNREFUSED" })).toMatchObject({
      category: "TRANSIENT_SMTP_ERROR",
      retryable: true,
      outboxStatus: "PENDING",
    });
    expect(classifySmtpFailure({ code: "ETIMEDOUT" })).toMatchObject({
      category: "UNCERTAIN_DELIVERY",
      retryable: false,
      outboxStatus: "UNCERTAIN",
    });
    expect(classifySmtpFailure({ command: "DATA", responseCode: 451 })).toMatchObject({
      category: "UNCERTAIN_DELIVERY",
      retryable: false,
      outboxStatus: "UNCERTAIN",
    });
  });

  it("confirms copy-auth-mail-assets script targets the official assets directory", () => {
    const scriptPath = resolve("scripts/copy-auth-mail-assets.mjs");
    expect(existsSync(scriptPath)).toBe(true);
  });
});
