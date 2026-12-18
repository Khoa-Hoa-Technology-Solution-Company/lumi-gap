import { resolveMailEnvironment } from "./mail-environment.js";

export type ProductionEnvironment = Record<string, string | undefined>;

const REQUIRED_KEYS = [
  "DATABASE_URL",
  "REDIS_DEPLOYMENT",
  "REDIS_PASSWORD",
  "REDIS_URL",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "GEMINI_API_KEY",
] as const;

const R2_KEYS = ["R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;
const CLOUDINARY_KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
const PLACEHOLDER_PATTERN = /^<[^>]+>$/;

function isMissing(value: string | undefined): boolean {
  return !value || value.trim().length === 0;
}

function isHttpsUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isMailFromAddress(value: string): boolean {
  const trimmed = value.trim();
  if (isEmail(trimmed)) return true;
  const angleMatch = /^[^<>]+<\s*([^<>\s]+)\s*>$/.exec(trimmed);
  return angleMatch?.[1] ? isEmail(angleMatch[1]) : false;
}

export function validateProductionEnvironment(values: ProductionEnvironment): string[] {
  values = resolveMailEnvironment(values);
  const errors: string[] = [];

  for (const [key, value] of Object.entries(values)) {
    if (value && PLACEHOLDER_PATTERN.test(value.trim())) {
      errors.push(`${key} still contains a template placeholder`);
    }
  }

  for (const key of REQUIRED_KEYS) {
    if (isMissing(values[key])) errors.push(`${key} is required`);
  }

  if (values.NODE_ENV !== "production") {
    errors.push("NODE_ENV must be production");
  }
  if (values.SYNC_ADMIN_BYPASS === "true") {
    errors.push("SYNC_ADMIN_BYPASS must be false in production");
  }

  if (!values.DATABASE_URL?.startsWith("postgresql://") && !values.DATABASE_URL?.startsWith("postgres://")) {
    errors.push("DATABASE_URL must use postgresql:// or postgres://");
  }

  if (!values.REDIS_URL?.startsWith("redis://") && !values.REDIS_URL?.startsWith("rediss://")) {
    errors.push("REDIS_URL must use redis:// or rediss://");
  }
  if (values.REDIS_DEPLOYMENT !== "self_hosted") {
    errors.push("REDIS_DEPLOYMENT must be self_hosted");
  }
  if ((values.REDIS_PASSWORD?.length ?? 0) < 32) {
    errors.push("REDIS_PASSWORD must contain at least 32 characters");
  }
  try {
    const redisUrl = new URL(values.REDIS_URL ?? "");
    if (redisUrl.hostname !== "redis") {
      errors.push("Self-hosted REDIS_URL hostname must be redis");
    }
    if (!redisUrl.password) {
      errors.push("Self-hosted REDIS_URL must include a password");
    } else if (decodeURIComponent(redisUrl.password) !== values.REDIS_PASSWORD) {
      errors.push("REDIS_URL password must match REDIS_PASSWORD");
    }
  } catch {
    // The protocol validation above reports malformed or unsupported values.
  }

  if ((values.JWT_ACCESS_SECRET?.length ?? 0) < 32) {
    errors.push("JWT_ACCESS_SECRET must contain at least 32 characters");
  }
  if ((values.JWT_REFRESH_SECRET?.length ?? 0) < 32) {
    errors.push("JWT_REFRESH_SECRET must contain at least 32 characters");
  }
  if (values.JWT_ACCESS_SECRET && values.JWT_ACCESS_SECRET === values.JWT_REFRESH_SECRET) {
    errors.push("JWT access and refresh secrets must be different");
  }

  const corsOrigins = values.CORS_ORIGIN?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [];
  if (corsOrigins.length === 0 || corsOrigins.some((origin) => !isHttpsUrl(origin))) {
    errors.push("CORS_ORIGIN must contain only HTTPS production origins");
  }

  if (isMissing(values.PUBLIC_WEB_ORIGIN)) {
    errors.push("PUBLIC_WEB_ORIGIN is required in production");
  } else if (!isHttpsUrl(values.PUBLIC_WEB_ORIGIN)) {
    errors.push("PUBLIC_WEB_ORIGIN must be an HTTPS URL in production");
  } else {
    try {
      const parsedOrigin = new URL(values.PUBLIC_WEB_ORIGIN!);
      if (parsedOrigin.username || parsedOrigin.password) {
        errors.push("PUBLIC_WEB_ORIGIN must not contain credentials");
      }
      if (["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsedOrigin.hostname.toLowerCase())) {
        errors.push("PUBLIC_WEB_ORIGIN must not use localhost in production");
      }
      if ((parsedOrigin.pathname && parsedOrigin.pathname !== "/") || parsedOrigin.search || parsedOrigin.hash) {
        errors.push("PUBLIC_WEB_ORIGIN must be a bare origin without a path, query, or hash");
      }
    } catch {
      errors.push("PUBLIC_WEB_ORIGIN must be an HTTPS URL in production");
    }
  }

  const emailMode = values.EMAIL_DELIVERY_MODE?.trim() || "disabled";
  if (emailMode === "log") {
    errors.push("EMAIL_DELIVERY_MODE=log is forbidden in production");
  } else if (emailMode === "disabled") {
    errors.push("EMAIL_DELIVERY_MODE must be smtp in production so verification emails can be delivered");
  } else if (emailMode !== "smtp") {
    errors.push("EMAIL_DELIVERY_MODE must be smtp in production");
  } else {
    if (values.BREVO_SMTP_LOGIN || values.BREVO_SMTP_KEY) {
      if (isMissing(values.BREVO_SMTP_LOGIN) || isMissing(values.BREVO_SMTP_KEY)) {
        errors.push("Both Brevo SMTP credentials are required");
      }
      if (values.SMTP_HOST !== "smtp-relay.brevo.com") {
        errors.push("Brevo SMTP credentials require SMTP_HOST=smtp-relay.brevo.com");
      }
    }
    for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"] as const) {
      if (isMissing(values[key])) {
        errors.push(`${key} is required when EMAIL_DELIVERY_MODE=smtp`);
      }
    }
    if (!isMissing(values.SMTP_FROM) && !isMailFromAddress(values.SMTP_FROM!)) {
      errors.push("SMTP_FROM must contain a valid sender email address when EMAIL_DELIVERY_MODE=smtp");
    }
    if (values.MAIL_FROM && !isEmail(values.MAIL_FROM)) {
      errors.push("MAIL_FROM must be a valid sender email address");
    }
    if (values.MAIL_REPLY_TO && !isEmail(values.MAIL_REPLY_TO)) {
      errors.push("MAIL_REPLY_TO must be a valid email address");
    }
    if (values.MAIL_FROM_NAME && (/[\r\n]/.test(values.MAIL_FROM_NAME) || !values.MAIL_FROM_NAME.trim() || values.MAIL_FROM_NAME.length > 200)) {
      errors.push("MAIL_FROM_NAME must be a single line of 1 to 200 characters");
    }
    if (!isMissing(values.SMTP_PORT)) {
      const port = Number(values.SMTP_PORT);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        errors.push("SMTP_PORT must be a valid TCP port (1-65535)");
      } else if (port === 465 && values.SMTP_SECURE === "false") {
        errors.push("SMTP_SECURE must be true when SMTP_PORT=465");
      }
    }
    if (!isMissing(values.SMTP_SECURE) && values.SMTP_SECURE !== "true" && values.SMTP_SECURE !== "false") {
      errors.push("SMTP_SECURE must be true or false");
    }
  }

  if (!isMissing(values.RATE_LIMIT_STORE) && values.RATE_LIMIT_STORE !== "memory" && values.RATE_LIMIT_STORE !== "redis") {
    errors.push("RATE_LIMIT_STORE must be memory or redis");
  }

  if (!isHttpsUrl(values.GOOGLE_CALLBACK_URL)) {
    errors.push("GOOGLE_CALLBACK_URL must be an HTTPS URL");
  } else if (!values.GOOGLE_CALLBACK_URL?.endsWith("/api/v1/auth/google/callback")) {
    errors.push("GOOGLE_CALLBACK_URL must end with /api/v1/auth/google/callback");
  }

  if (isMissing(values.GOOGLE_CLIENT_ID) || isMissing(values.GOOGLE_CLIENT_SECRET)) {
    errors.push("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required for production sign-in");
  }

  const hasAnyOrcidConfig = !isMissing(values.ORCID_CLIENT_ID) || !isMissing(values.ORCID_CLIENT_SECRET) || !isMissing(values.ORCID_REDIRECT_URI);
  if (hasAnyOrcidConfig) {
    if (isMissing(values.ORCID_CLIENT_ID) || isMissing(values.ORCID_CLIENT_SECRET) || isMissing(values.ORCID_REDIRECT_URI)) {
      errors.push("ORCID_CLIENT_ID, ORCID_CLIENT_SECRET, and ORCID_REDIRECT_URI must all be provided when ORCID OAuth is enabled");
    }
    if (!isMissing(values.ORCID_REDIRECT_URI)) {
      if (!isHttpsUrl(values.ORCID_REDIRECT_URI)) {
        errors.push("ORCID_REDIRECT_URI must be an HTTPS URL in production");
      } else {
        try {
          const parsedRedirect = new URL(values.ORCID_REDIRECT_URI!);
          if (parsedRedirect.pathname !== "/integrations/orcid/callback" || parsedRedirect.search || parsedRedirect.hash) {
            errors.push("ORCID_REDIRECT_URI must use the exact /integrations/orcid/callback path");
          }
        } catch {
          errors.push("ORCID_REDIRECT_URI must be an HTTPS URL in production");
        }
      }
    }
  }
  if (!isMissing(values.ORCID_BASE_URL) && values.ORCID_BASE_URL !== "https://orcid.org" && values.ORCID_BASE_URL !== "https://sandbox.orcid.org") {
    errors.push("ORCID_BASE_URL must be https://orcid.org or https://sandbox.orcid.org");
  }

  if (values.STORAGE_PROVIDER === "r2") {
    for (const key of R2_KEYS) {
      if (isMissing(values[key])) errors.push(`${key} is required when STORAGE_PROVIDER=r2`);
    }
    if (!isHttpsUrl(values.R2_ENDPOINT)) errors.push("R2_ENDPOINT must be an HTTPS URL");
  }
  if (values.STORAGE_PROVIDER === "cloudinary") {
    for (const key of CLOUDINARY_KEYS) {
      if (isMissing(values[key])) errors.push(`${key} is required when STORAGE_PROVIDER=cloudinary`);
    }
  }

  if (values.TRANSLATION_PROVIDER === "libretranslate" && isMissing(values.LIBRETRANSLATE_URL)) {
    errors.push("LIBRETRANSLATE_URL is required when TRANSLATION_PROVIDER=libretranslate");
  }

  for (const key of ["OPENALEX_MAILTO", "CROSSREF_MAILTO"] as const) {
    const value = values[key]?.trim();
    if (value && !isEmail(value)) errors.push(`${key} must be a valid email address`);
  }

  return [...new Set(errors)];
}
