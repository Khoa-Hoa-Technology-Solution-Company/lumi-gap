import { describe, expect, it } from "vitest";
import { validateProductionEnvironment, type ProductionEnvironment } from "../production-env-validator.js";

function validEnvironment(): ProductionEnvironment {
  return {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:password@postgres:5432/lumigap",
    REDIS_DEPLOYMENT: "self_hosted",
    REDIS_PASSWORD: "redis-password-that-is-at-least-32-characters",
    REDIS_URL: "redis://default:redis-password-that-is-at-least-32-characters@redis:6379",
    JWT_ACCESS_SECRET: "access-secret-that-is-at-least-32-characters",
    JWT_REFRESH_SECRET: "refresh-secret-that-is-at-least-32-characters",
    GEMINI_API_KEY: "gemini-key",
    CORS_ORIGIN: "https://lumigap.io.vn",
    PUBLIC_WEB_ORIGIN: "https://lumigap.io.vn",
    GOOGLE_CLIENT_ID: "google-client",
    GOOGLE_CLIENT_SECRET: "google-secret",
    GOOGLE_CALLBACK_URL: "https://api.lumigap.io.vn/api/v1/auth/google/callback",
    EMAIL_DELIVERY_MODE: "smtp",
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: "587",
    SMTP_SECURE: "false",
    SMTP_USER: "smtp-user",
    SMTP_PASS: "smtp-pass-secret",
    SMTP_FROM: "LumiGap <no-reply@lumigap.io.vn>",
    RATE_LIMIT_STORE: "redis",
    STORAGE_PROVIDER: "r2",
    R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
    R2_ACCESS_KEY_ID: "r2-access",
    R2_SECRET_ACCESS_KEY: "r2-secret",
    R2_BUCKET: "lumigap",
    TRANSLATION_PROVIDER: "libretranslate",
    LIBRETRANSLATE_URL: "http://libretranslate:5000",
    SYNC_ADMIN_BYPASS: "false",
    OPENALEX_MAILTO: "operator@example.test",
    CROSSREF_MAILTO: "operator@example.test",
  };
}

describe("validateProductionEnvironment", () => {
  it("accepts Brevo SMTP variables without legacy credentials or sender settings", () => {
    const values = validEnvironment();
    delete values.SMTP_USER;
    delete values.SMTP_PASS;
    delete values.SMTP_FROM;
    values.SMTP_HOST = "smtp-relay.brevo.com";
    values.BREVO_SMTP_LOGIN = "relay@smtp-brevo.com";
    values.BREVO_SMTP_KEY = "test-only-brevo-credential";
    expect(validateProductionEnvironment(values)).toEqual([]);
    values.MAIL_FROM_NAME = "LumiGap\r\nBcc: victim@example.test";
    expect(validateProductionEnvironment(values)).toContain("MAIL_FROM_NAME must be a single line of 1 to 200 characters");
    delete values.BREVO_SMTP_KEY;
    values.SMTP_HOST = "old-relay.example.test";
    expect(validateProductionEnvironment(values)).toEqual(expect.arrayContaining([
      "Both Brevo SMTP credentials are required", "Brevo SMTP credentials require SMTP_HOST=smtp-relay.brevo.com",
    ]));
  });
  it("accepts a complete production environment", () => {
    expect(validateProductionEnvironment(validEnvironment())).toEqual([]);
  });

  it("accepts Cloudinary storage when Cloudinary credentials are present", () => {
    const values = validEnvironment();
    values.STORAGE_PROVIDER = "cloudinary";
    values.CLOUDINARY_CLOUD_NAME = "demo-cloud";
    values.CLOUDINARY_API_KEY = "cloudinary-key";
    values.CLOUDINARY_API_SECRET = "cloudinary-secret";

    expect(validateProductionEnvironment(values)).toEqual([]);
  });

  it("requires Cloudinary credentials when Cloudinary storage is enabled", () => {
    const values = validEnvironment();
    values.STORAGE_PROVIDER = "cloudinary";

    const errors = validateProductionEnvironment(values);

    expect(errors).toContain("CLOUDINARY_CLOUD_NAME is required when STORAGE_PROVIDER=cloudinary");
    expect(errors).toContain("CLOUDINARY_API_KEY is required when STORAGE_PROVIDER=cloudinary");
    expect(errors).toContain("CLOUDINARY_API_SECRET is required when STORAGE_PROVIDER=cloudinary");
  });

  it("rejects public template placeholders even when they satisfy length checks", () => {
    const values = validEnvironment();
    values.JWT_ACCESS_SECRET = "<required-secret-minimum-32-characters>";
    values.OPENALEX_MAILTO = "<operator-email-address>";

    const errors = validateProductionEnvironment(values);

    expect(errors).toContain("JWT_ACCESS_SECRET still contains a template placeholder");
    expect(errors).toContain("OPENALEX_MAILTO still contains a template placeholder");
  });

  it("rejects unsafe production origins and identical JWT secrets", () => {
    const values = validEnvironment();
    values.CORS_ORIGIN = "http://localhost:5173";
    values.JWT_REFRESH_SECRET = values.JWT_ACCESS_SECRET;

    const errors = validateProductionEnvironment(values);

    expect(errors).toContain("CORS_ORIGIN must contain only HTTPS production origins");
    expect(errors).toContain("JWT access and refresh secrets must be different");
  });

  it("rejects the development-only admin bypass", () => {
    const values = validEnvironment();
    values.SYNC_ADMIN_BYPASS = "true";

    expect(validateProductionEnvironment(values)).toContain(
      "SYNC_ADMIN_BYPASS must be false in production",
    );
  });

  it("rejects external or mismatched Redis configuration", () => {
    const values = validEnvironment();
    values.REDIS_URL = "rediss://default:upstash-password@example.upstash.test:6379";

    const errors = validateProductionEnvironment(values);

    expect(errors).toContain("Self-hosted REDIS_URL hostname must be redis");
    expect(errors).toContain("REDIS_URL password must match REDIS_PASSWORD");
  });

  it("validates optional ORCID OAuth settings when partially or fully provided", () => {
    const partial = validEnvironment();
    partial.ORCID_CLIENT_ID = "APP-123456";
    expect(validateProductionEnvironment(partial)).toContain(
      "ORCID_CLIENT_ID, ORCID_CLIENT_SECRET, and ORCID_REDIRECT_URI must all be provided when ORCID OAuth is enabled",
    );

    const insecure = validEnvironment();
    insecure.ORCID_CLIENT_ID = "APP-123456";
    insecure.ORCID_CLIENT_SECRET = "orcid-secret";
    insecure.ORCID_REDIRECT_URI = "http://lumigap.io.vn/integrations/orcid/callback";
    insecure.ORCID_BASE_URL = "https://evil.example.com";
    const insecureErrors = validateProductionEnvironment(insecure);
    expect(insecureErrors).toContain("ORCID_REDIRECT_URI must be an HTTPS URL in production");
    expect(insecureErrors).toContain("ORCID_BASE_URL must be https://orcid.org or https://sandbox.orcid.org");

    const badPath = validEnvironment();
    badPath.ORCID_CLIENT_ID = "APP-123456";
    badPath.ORCID_CLIENT_SECRET = "orcid-secret";
    badPath.ORCID_REDIRECT_URI = "https://lumigap.io.vn/api/v1/academic-profiles/orcid/callback";
    badPath.ORCID_BASE_URL = "https://orcid.org";
    expect(validateProductionEnvironment(badPath)).toContain(
      "ORCID_REDIRECT_URI must use the exact /integrations/orcid/callback path",
    );

    const validOrcid = validEnvironment();
    validOrcid.ORCID_CLIENT_ID = "APP-123456";
    validOrcid.ORCID_CLIENT_SECRET = "orcid-secret";
    validOrcid.ORCID_REDIRECT_URI = "https://lumigap.io.vn/integrations/orcid/callback";
    validOrcid.ORCID_BASE_URL = "https://orcid.org";
    expect(validateProductionEnvironment(validOrcid)).toEqual([]);
  });

  it("validates PUBLIC_WEB_ORIGIN, SMTP delivery config, and RATE_LIMIT_STORE in production", () => {
    const missingMail = validEnvironment();
    missingMail.EMAIL_DELIVERY_MODE = "log";
    missingMail.PUBLIC_WEB_ORIGIN = "http://localhost:8080";
    missingMail.RATE_LIMIT_STORE = "invalid";

    const errors = validateProductionEnvironment(missingMail);
    expect(errors).toContain("PUBLIC_WEB_ORIGIN must be an HTTPS URL in production");
    expect(errors).toContain("EMAIL_DELIVERY_MODE=log is forbidden in production");
    expect(errors).toContain("RATE_LIMIT_STORE must be memory or redis");

    const disabledMail = validEnvironment();
    disabledMail.EMAIL_DELIVERY_MODE = "disabled";
    expect(validateProductionEnvironment(disabledMail)).toContain(
      "EMAIL_DELIVERY_MODE must be smtp in production so verification emails can be delivered",
    );

    const incompleteSmtp = validEnvironment();
    incompleteSmtp.SMTP_HOST = "";
    incompleteSmtp.SMTP_USER = "";
    incompleteSmtp.SMTP_PASS = "<smtp-password>";
    incompleteSmtp.SMTP_FROM = "no-address";
    incompleteSmtp.SMTP_PORT = "465";
    incompleteSmtp.SMTP_SECURE = "false";

    const smtpErrors = validateProductionEnvironment(incompleteSmtp);
    expect(smtpErrors).toContain("SMTP_HOST is required when EMAIL_DELIVERY_MODE=smtp");
    expect(smtpErrors).toContain("SMTP_USER is required when EMAIL_DELIVERY_MODE=smtp");
    expect(smtpErrors).toContain("SMTP_PASS still contains a template placeholder");
    expect(smtpErrors).toContain("SMTP_FROM must contain a valid sender email address when EMAIL_DELIVERY_MODE=smtp");
    expect(smtpErrors).toContain("SMTP_SECURE must be true when SMTP_PORT=465");
    const missingOrigin = validEnvironment();
    missingOrigin.PUBLIC_WEB_ORIGIN = "";
    expect(validateProductionEnvironment(missingOrigin)).toContain("PUBLIC_WEB_ORIGIN is required in production");

    const pathOrigin = validEnvironment();
    pathOrigin.PUBLIC_WEB_ORIGIN = "https://lumigap.io.vn/home";
    expect(validateProductionEnvironment(pathOrigin)).toContain(
      "PUBLIC_WEB_ORIGIN must be a bare origin without a path, query, or hash",
    );

    const localhostHttpsOrigin = validEnvironment();
    localhostHttpsOrigin.PUBLIC_WEB_ORIGIN = "https://localhost:8080";
    expect(validateProductionEnvironment(localhostHttpsOrigin)).toContain(
      "PUBLIC_WEB_ORIGIN must not use localhost in production",
    );

    const badReplyTo = validEnvironment();
    badReplyTo.MAIL_REPLY_TO = "not-an-email";
    expect(validateProductionEnvironment(badReplyTo)).toContain("MAIL_REPLY_TO must be a valid email address");
  });
});
