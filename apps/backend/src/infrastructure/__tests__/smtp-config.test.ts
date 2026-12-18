import { randomInt, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendMail: vi.fn().mockResolvedValue({ messageId: "unit-test", accepted: ["recipient@example.test"] }),
  createTransport: vi.fn(),
}));
vi.mock("nodemailer", () => ({ default: { createTransport: mocks.createTransport } }));
vi.mock("../logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { env } from "../../config/env.js";
import { smtpSender, smtpTransportOptions } from "../smtp-config.js";
import { resetMailTransporterForTests } from "../mail/transactional-mail.js";
import { authMailService } from "../../modules/auth/auth-mail.service.js";
import { academicEmailDelivery } from "../../modules/academic-profiles/academic-email.service.js";
import { sendProjectInvitationEmail } from "../../modules/projects/project-invitation.mail.js";

const original = { ...env };
const smtpTestLogin = `smtp-${randomUUID()}@example.test`;
const smtpTestPassword = randomUUID();
const testRecipient = `${randomUUID()}@example.test`;
beforeEach(() => {
  resetMailTransporterForTests();
  vi.clearAllMocks();
  mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail, close: vi.fn() });
  Object.assign(env, { NODE_ENV: "development", EMAIL_DELIVERY_MODE: "smtp",
    SMTP_HOST: "smtp-relay.brevo.com", SMTP_PORT: 587, SMTP_SECURE: false,
    SMTP_USER: smtpTestLogin, SMTP_PASS: smtpTestPassword,
    SMTP_FROM: "lienhe@lumigap.io.vn", MAIL_FROM_NAME: "LumiGap",
    CORS_ORIGIN: "http://localhost:8080", PUBLIC_WEB_ORIGIN: "http://localhost:8080" });
});
afterEach(() => { resetMailTransporterForTests(); Object.assign(env, original); });

describe("shared SMTP transport and sender", () => {
  it("requires STARTTLS, authentication and verified TLS with bounded timeouts", () => {
    expect(smtpTransportOptions()).toMatchObject({
      host: "smtp-relay.brevo.com", port: 587, secure: false, requireTLS: true,
      auth: { user: smtpTestLogin, pass: smtpTestPassword },
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
      tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    });
    expect(smtpSender()).toEqual({ name: "LumiGap", address: "lienhe@lumigap.io.vn" });
  });

  it("keeps implicit TLS supported for existing port 465 deployments", () => {
    env.SMTP_PORT = 465;
    env.SMTP_SECURE = true;
    expect(smtpTransportOptions()).toMatchObject({ port: 465, secure: true, requireTLS: false });
  });

  it.each([
    ["auth and notification mail", () => authMailService.sendPasswordReset(testRecipient, "Researcher", randomUUID())],
    ["institutional email OTP", () => academicEmailDelivery.sendVerificationCode({ email: testRecipient, code: randomInt(0, 1_000_000).toString().padStart(6, "0"), expiresInMinutes: 10 })],
    ["project invitations", () => sendProjectInvitationEmail({ email: testRecipient, projectTitle: "Research", inviterName: "Owner", token: randomUUID() })],
  ] as const)("uses the public sender rather than relay login for %s", async (_label, send) => {
    await send();
    expect(mocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: "smtp-relay.brevo.com", requireTLS: true, connectionTimeout: 10_000,
      pool: true, maxConnections: 5, maxMessages: 100,
      auth: { user: smtpTestLogin, pass: smtpTestPassword },
    }));
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: { name: "LumiGap", address: "lienhe@lumigap.io.vn" },
      to: testRecipient,
    }));
  });
});
