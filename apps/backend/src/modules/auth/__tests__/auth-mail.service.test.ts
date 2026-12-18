import { describe, expect, it, vi } from "vitest";
import {
  authMailService,
  buildEmailVerificationContent,
  buildPasswordResetContent,
  buildWelcomeEmailContent,
  resolvePasswordResetOrigin,
} from "../auth-mail.service.js";
import { EMAIL_VERIFICATION_TOKEN_TTL_HOURS } from "../email-verification-token.service.js";
import { env } from "../../../config/env.js";

describe("auth transactional email content and origin validation", () => {
  it("skips disabled verification delivery before resolving a production localhost origin", async () => {
    const original = {
      mode: env.EMAIL_DELIVERY_MODE,
      nodeEnv: env.NODE_ENV,
      origin: env.CORS_ORIGIN,
      publicOrigin: env.PUBLIC_WEB_ORIGIN,
    };
    try {
      env.EMAIL_DELIVERY_MODE = "disabled";
      env.NODE_ENV = "production";
      env.CORS_ORIGIN = "http://localhost:8080";
      env.PUBLIC_WEB_ORIGIN = undefined;
      await expect(authMailService.sendEmailVerification("synthetic@example.test", "secret-test-token")).resolves.toBe(false);
      expect(() => resolvePasswordResetOrigin(env.CORS_ORIGIN, env.NODE_ENV)).toThrow("must use HTTPS");
    } finally {
      env.EMAIL_DELIVERY_MODE = original.mode;
      env.NODE_ENV = original.nodeEnv;
      env.CORS_ORIGIN = original.origin;
      env.PUBLIC_WEB_ORIGIN = original.publicOrigin;
      vi.restoreAllMocks();
    }
  });

  it("renders bilingual branded verification emails with TTL single-source-of-truth and no tracking pixels", () => {
    const verifyUrl = "https://lumigap.io.vn/verify-email?token=single-use-verify-token";

    const viMail = buildEmailVerificationContent("Nguyễn Minh Anh", verifyUrl, {
      locale: "vi",
      ttlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
    });
    expect(viMail.subject).toContain("LumiGap");
    expect(viMail.html).toContain("cid:lumigap-logo");
    expect(viMail.html).toContain("Nguyễn Minh Anh");
    expect(viMail.html).toContain(`${EMAIL_VERIFICATION_TOKEN_TTL_HOURS} giờ`);
    expect(viMail.html).toContain(verifyUrl);
    expect(viMail.html).not.toMatch(/<img[^>]+src="https?:/i);
    expect(viMail.text).toContain(verifyUrl);
    expect(viMail.text).toContain(`${EMAIL_VERIFICATION_TOKEN_TTL_HOURS} giờ`);

    const enMail = buildEmailVerificationContent("Minh Anh", verifyUrl, {
      locale: "en",
      ttlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
    });
    expect(enMail.subject).toContain("Verify your email address");
    expect(enMail.html).toContain("cid:lumigap-logo");
    expect(enMail.html).toContain(`${EMAIL_VERIFICATION_TOKEN_TTL_HOURS} hours`);
    expect(enMail.html).toContain(verifyUrl);
    expect(enMail.html).toContain("can only be used once");
    expect(enMail.text).toContain(verifyUrl);
  });

  it("renders bilingual welcome emails with academic onboarding steps and zero trackers", () => {
    const onboardingUrl = "https://lumigap.io.vn/onboarding/academic-profile";
    const viWelcome = buildWelcomeEmailContent("TS. Phạm Bảo Ngọc", onboardingUrl, { locale: "vi" });
    expect(viWelcome.subject).toContain("Chào mừng");
    expect(viWelcome.html).toContain("cid:lumigap-logo");
    expect(viWelcome.html).toContain("TS. Phạm Bảo Ngọc");
    expect(viWelcome.html).toContain("ORCID");
    expect(viWelcome.html).toContain(onboardingUrl);
    expect(viWelcome.html).not.toMatch(/<img[^>]+src="https?:/i);
    expect(viWelcome.text).toContain(onboardingUrl);

    const enWelcome = buildWelcomeEmailContent("Dr. Bao Ngoc", onboardingUrl, { locale: "en" });
    expect(enWelcome.subject).toContain("Welcome to LumiGap");
    expect(enWelcome.html).toContain("academic profile");
    expect(enWelcome.html).toContain("ORCID");
    expect(enWelcome.html).toContain(onboardingUrl);
    expect(enWelcome.text).toContain(onboardingUrl);
  });

  it("includes the LumiGap branded reset details in HTML and plain text", () => {
    const resetUrl = "https://lumigap.io.vn/reset-password?token=single-use-token";
    const content = buildPasswordResetContent("Nguyễn Đình Thanh", resetUrl);

    expect(content.html).toContain("cid:lumigap-logo");
    expect(content.html).toContain("Reset your password");
    expect(content.html).toContain("Hi Nguyễn Đình Thanh,");
    expect(content.html).toContain("30 minutes");
    expect(content.html).toContain("can only be used once");
    expect(content.html).toMatch(/If you didn(?:'|&#39;)t request a password reset/);
    expect(content.html).toContain(resetUrl);
    expect(content.text).toContain("Hi Nguyễn Đình Thanh,");
    expect(content.text).toContain("If you didn't request a password reset");
    expect(content.text).toContain(resetUrl);
    expect(content.text).toContain("Academic research & collaboration platform");

    const viReset = buildPasswordResetContent("Nguyễn Đình Thanh", resetUrl, { locale: "vi", ttlMinutes: 30 });
    expect(viReset.subject).toContain("Đặt lại mật khẩu");
    expect(viReset.html).toContain("cid:lumigap-logo");
    expect(viReset.html).toContain("30 phút");
    expect(viReset.text).toContain(resetUrl);
  });

  it("escapes user names before inserting into HTML across verification, welcome, and reset emails", () => {
    const xss = `<img src=x onerror="alert('x')">`;
    const escaped = "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;";

    const verify = buildEmailVerificationContent(xss, "https://lumigap.io.vn/verify-email?token=t", { locale: "en" });
    const welcome = buildWelcomeEmailContent(xss, "https://lumigap.io.vn/onboarding/academic-profile", { locale: "en" });
    const reset = buildPasswordResetContent(xss, "https://lumigap.io.vn/reset-password?token=t");

    for (const content of [verify, welcome, reset]) {
      expect(content.html).toContain(escaped);
      expect(content.html).not.toContain(xss);
    }
  });

  it("rejects non-web URLs in verification, welcome, and reset builders", () => {
    expect(() => buildEmailVerificationContent("Researcher", "javascript:alert(1)")).toThrow("must use HTTP(S)");
    expect(() => buildWelcomeEmailContent("Researcher", "data:text/html,evil")).toThrow("must use HTTP(S)");
    expect(() => buildPasswordResetContent("Researcher", "javascript:alert(1)")).toThrow("must use HTTP(S)");
  });

  it("requires HTTPS for deployed links while allowing local HTTP development", () => {
    expect(resolvePasswordResetOrigin("https://lumigap.io.vn/app", "production")).toBe("https://lumigap.io.vn");
    expect(resolvePasswordResetOrigin("http://localhost:8080", "development")).toBe("http://localhost:8080");
    expect(() => resolvePasswordResetOrigin("http://lumigap.io.vn", "production")).toThrow("must use HTTPS");
    expect(() => resolvePasswordResetOrigin("https://user:pass@lumigap.io.vn", "production")).toThrow(
      "must not contain credentials",
    );
  });
});
