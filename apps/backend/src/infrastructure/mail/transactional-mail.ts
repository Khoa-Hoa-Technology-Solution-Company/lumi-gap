import crypto from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env.js";
import { logger } from "../logger.js";
import { smtpReplyTo, smtpSender, smtpTransportOptions } from "../smtp-config.js";
import { validateWebUrl } from "./email-url.js";

export type MailLocale = "vi" | "en";

export type MailEventCategory =
  | "email_verification"
  | "welcome"
  | "password_reset"
  | "institutional_email_otp"
  | "copyright_claim_verification"
  | "affiliation_status"
  | "academic_verification_status"
  | "project_invitation"
  | "mentorship"
  | "review"
  | "contributions"
  | "orcid_recovery";

export interface EmailAttachmentSpec {
  filename: string;
  path: string;
  cid: string;
  contentType: string;
  contentDisposition: "inline";
}

export const LUMIGAP_LOGO_CID = "lumigap-logo";
export const LUMIGAP_LOGO_PATH = fileURLToPath(
  new URL("../../modules/auth/assets/lumigap-logo.png", import.meta.url),
);

export const LUMIGAP_LOGO_ATTACHMENT: EmailAttachmentSpec = {
  filename: "lumigap-logo.png",
  path: LUMIGAP_LOGO_PATH,
  cid: LUMIGAP_LOGO_CID,
  contentType: "image/png",
  contentDisposition: "inline",
};

export function logoAssetExists(): boolean {
  return existsSync(LUMIGAP_LOGO_PATH);
}

export function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (ch) => entities[ch]!);
}

/**
 * Prevents CRLF header injection in Subject, To, Reply-To, and other single-line headers.
 */
export function sanitizeHeaderValue(value: string, fieldName = "header"): string {
  const cleaned = value.replace(/[\r\n\0]+/g, " ").trim();
  if (!cleaned) {
    throw new Error(`Invalid empty email ${fieldName}`);
  }
  return cleaned;
}

export function sanitizeRecipientAddress(value: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error("Invalid recipient email header");
  }
  const trimmed = value.trim();
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(trimmed)) {
    throw new Error("Invalid recipient email address");
  }
  return trimmed;
}

export function normalizeDisplayName(value: string | undefined | null, locale: MailLocale): string {
  const clean = (value ?? "").replace(/[\r\n\0]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean) return clean;
  return locale === "vi" ? "bạn" : "there";
}

export function normalizeLocale(value: unknown, fallback: MailLocale = "vi"): MailLocale {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "en" || lower.startsWith("en-") || lower.startsWith("en_")) return "en";
    if (lower === "vi" || lower.startsWith("vi-") || lower.startsWith("vi_")) return "vi";
  }
  return fallback;
}

export function resolveLocaleFromAcceptLanguage(
  headerValue: string | undefined,
  fallback: MailLocale = "vi",
): MailLocale {
  if (!headerValue) return fallback;
  const parts = headerValue.split(",").map((part) => part.split(";")[0]?.trim().toLowerCase() ?? "");
  for (const tag of parts) {
    if (tag === "vi" || tag.startsWith("vi-")) return "vi";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return fallback;
}

export function formatEmailDate(date: Date, locale: MailLocale): string {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
    timeZoneName: "short",
  }).format(date);
}

export interface EmailContextRow {
  label: string;
  value: string;
}

export interface TransactionalEmailTemplateInput {
  locale: MailLocale;
  subject: string;
  preheader?: string;
  eyebrow?: string;
  heading?: string;
  greeting: string;
  paragraphs: string[];
  contextRows?: EmailContextRow[];
  bulletItems?: Array<{ lead?: string; text: string }>;
  otpCode?: string;
  cta?: {
    label: string;
    url: string;
    showFallbackLink?: boolean;
  };
  notice?: {
    text: string;
    tone?: "neutral" | "warning";
  };
  closingParagraphs?: string[];
  signOff?: string;
  footer?: string;
  /**
   * Distinguishes mandatory security/account messages (no preference-management line)
   * from optional academic notifications where users can manage preferences.
   */
  kind?: "security" | "account" | "notification";
}

export interface RenderedTransactionalEmail {
  subject: string;
  text: string;
  html: string;
  attachments: EmailAttachmentSpec[];
}

export function renderTransactionalEmail(
  input: TransactionalEmailTemplateInput,
): RenderedTransactionalEmail {
  const locale = input.locale;
  const subject = sanitizeHeaderValue(input.subject, "subject");
  const heading = (input.heading ?? subject).trim();
  const preheader = (input.preheader ?? input.paragraphs[0] ?? subject).replace(/[\r\n]+/g, " ").trim();
  const safeCtaUrl = input.cta ? validateWebUrl(input.cta.url, "Email CTA URL") : undefined;

  const brandSubtitle = locale === "vi"
    ? "Nền tảng nghiên cứu học thuật & hợp tác khoa học"
    : "Academic research & collaboration platform";

  const defaultFooter = input.kind === "notification"
    ? (locale === "vi"
        ? "Email tự động từ LumiGap. Bạn có thể quản lý tùy chọn nhận email trong cài đặt Hỗ trợ học thuật."
        : "Automated email from LumiGap. Manage your notification email preferences in Academic Support settings.")
    : (locale === "vi"
        ? "Đây là email hệ thống tự động từ LumiGap. Vui lòng không trả lời trực tiếp email này."
        : "This is an automated system message from LumiGap. Please do not reply directly.");

  const footer = input.footer ?? defaultFooter;
  const signOff = input.signOff ?? (locale === "vi" ? "Trân trọng,\nĐội ngũ LumiGap" : "Best regards,\nThe LumiGap Team");

  // Build HTML sections
  const bodyBlocks: string[] = [];

  bodyBlocks.push(`<p style="margin:0 0 16px;color:#172b4d;font-size:15px;line-height:1.65;">${escapeHtml(input.greeting)}</p>`);

  for (const p of input.paragraphs) {
    if (!p.trim()) continue;
    bodyBlocks.push(`<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">${escapeHtml(p)}</p>`);
  }

  if (input.otpCode) {
    const cleanOtp = escapeHtml(input.otpCode.trim());
    const otpLabel = locale === "vi" ? "Mã xác minh một lần (OTP)" : "One-time verification code (OTP)";
    bodyBlocks.push(`
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 22px;background:#f4f7fc;border:1px solid #d9e3f4;border-radius:12px;">
        <tr><td align="center" style="padding:20px 16px;">
          <p style="margin:0 0 8px;color:#475569;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">${otpLabel}</p>
          <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#102a56;">${cleanOtp}</p>
        </td></tr>
      </table>`);
  }

  if (input.contextRows && input.contextRows.length > 0) {
    const rowsHtml = input.contextRows
      .filter((row) => row.value.trim().length > 0)
      .map(
        (row) => `
          <tr>
            <td valign="top" style="padding:7px 12px 7px 0;color:#64748b;font-size:13px;font-weight:700;white-space:nowrap;width:140px;">${escapeHtml(row.label)}</td>
            <td valign="top" style="padding:7px 0;color:#102a56;font-size:14px;line-height:1.5;overflow-wrap:anywhere;">${escapeHtml(row.value)}</td>
          </tr>`,
      )
      .join("");
    if (rowsHtml) {
      bodyBlocks.push(`
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 22px;background:#f8fafd;border:1px solid #e5eaf2;border-radius:10px;">
          <tr><td style="padding:12px 18px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rowsHtml}</table>
          </td></tr>
        </table>`);
    }
  }

  if (input.bulletItems && input.bulletItems.length > 0) {
    const itemsHtml = input.bulletItems
      .map((item, idx) => {
        const isLast = idx === input.bulletItems!.length - 1;
        const marginBottom = isLast ? "0" : "8px";
        const leadPart = item.lead
          ? `<strong style="color:#102a56;">${escapeHtml(item.lead)}</strong> — `
          : "";
        return `<p style="margin:0 0 ${marginBottom};color:#334155;font-size:14px;line-height:1.6;">${leadPart}${escapeHtml(item.text)}</p>`;
      })
      .join("");
    bodyBlocks.push(`
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 22px;background:#f8fafd;border:1px solid #e5eaf2;border-radius:10px;">
        <tr><td style="padding:16px 20px;">${itemsHtml}</td></tr>
      </table>`);
  }

  if (input.cta && safeCtaUrl) {
    const escapedUrl = escapeHtml(safeCtaUrl);
    bodyBlocks.push(`
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px auto;">
        <tr><td align="center" style="border-radius:9px;background:#155eef;">
          <a href="${escapedUrl}" style="display:inline-block;padding:14px 28px;border:1px solid #155eef;border-radius:9px;color:#ffffff;font-size:15px;font-weight:700;line-height:1.25;text-decoration:none;">${escapeHtml(input.cta.label)}</a>
        </td></tr>
      </table>`);
  }

  if (input.notice) {
    const isWarn = input.notice.tone === "warning";
    const bg = isWarn ? "#fffbeb" : "#f7f9fc";
    const border = isWarn ? "#fde68a" : "#e5eaf2";
    const color = isWarn ? "#92400e" : "#475569";
    bodyBlocks.push(`
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px;background:${bg};border:1px solid ${border};border-radius:10px;">
        <tr><td style="padding:13px 16px;color:${color};font-size:14px;line-height:1.55;">${escapeHtml(input.notice.text)}</td></tr>
      </table>`);
  }

  if (input.closingParagraphs) {
    for (const p of input.closingParagraphs) {
      if (!p.trim()) continue;
      bodyBlocks.push(`<p style="margin:0 0 14px;color:#64748b;font-size:14px;line-height:1.6;">${escapeHtml(p)}</p>`);
    }
  }

  if (input.cta && safeCtaUrl && input.cta.showFallbackLink !== false) {
    const escapedUrl = escapeHtml(safeCtaUrl);
    const fallbackHint = locale === "vi"
      ? "Nếu nút phía trên không hoạt động, hãy sao chép và dán liên kết sau vào trình duyệt:"
      : "If the button above does not work, copy and paste this link into your browser:";
    bodyBlocks.push(`
      <p style="margin:18px 0 6px;color:#64748b;font-size:13px;line-height:1.5;">${fallbackHint}</p>
      <p style="margin:0 0 18px;overflow-wrap:anywhere;word-break:break-all;font-size:13px;line-height:1.55;"><a href="${escapedUrl}" style="color:#155eef;">${escapedUrl}</a></p>`);
  }

  const signOffHtml = signOff
    .split("\n")
    .map((line) => escapeHtml(line))
    .join("<br>");
  bodyBlocks.push(`<p style="margin:20px 0 0;color:#475569;font-size:14px;line-height:1.6;">${signOffHtml}</p>`);

  const eyebrowHtml = input.eyebrow
    ? `<p style="margin:0 0 8px;color:#475569;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(input.eyebrow)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#172b4d;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f6fb;padding:28px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e5eaf2;border-radius:14px;overflow:hidden;">
          <tr><td align="center" style="padding:26px 28px 22px;border-bottom:1px solid #edf1f6;">
            <img src="cid:${LUMIGAP_LOGO_CID}" width="184" alt="LumiGap" style="display:block;width:184px;max-width:100%;height:auto;border:0;font-size:22px;font-weight:700;color:#102a56;">
          </td></tr>
          <tr><td style="padding:28px 32px 10px;">
            ${eyebrowHtml}
            <h1 style="margin:0;color:#102a56;font-size:24px;font-weight:700;line-height:1.3;">${escapeHtml(heading)}</h1>
          </td></tr>
          <tr><td style="padding:12px 32px 30px;color:#334155;font-size:15px;line-height:1.65;">
            ${bodyBlocks.join("\n")}
          </td></tr>
          <tr><td style="padding:18px 32px 22px;border-top:1px solid #edf1f6;background:#fafbfd;text-align:center;">
            <p style="margin:0 0 4px;color:#102a56;font-size:14px;font-weight:700;">LumiGap</p>
            <p style="margin:0 0 8px;color:#64748b;font-size:13px;">${escapeHtml(brandSubtitle)}</p>
            <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5;">${escapeHtml(footer)}</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  // Build plain-text alternative (fully useful when HTML/images are disabled)
  const textLines: string[] = [
    `LumiGap — ${heading}`,
    "",
    input.greeting,
    "",
    ...input.paragraphs.filter((p) => p.trim().length > 0),
  ];

  if (input.otpCode) {
    textLines.push("", `${locale === "vi" ? "Mã xác minh (OTP)" : "Verification code (OTP)"}: ${input.otpCode.trim()}`);
  }

  if (input.contextRows && input.contextRows.length > 0) {
    const validRows = input.contextRows.filter((row) => row.value.trim().length > 0);
    if (validRows.length > 0) {
      textLines.push("");
      for (const row of validRows) {
        textLines.push(`${row.label}: ${row.value}`);
      }
    }
  }

  if (input.bulletItems && input.bulletItems.length > 0) {
    textLines.push("");
    for (const item of input.bulletItems) {
      textLines.push(`- ${item.lead ? `${item.lead}: ` : ""}${item.text}`);
    }
  }

  if (input.cta && safeCtaUrl) {
    textLines.push("", `${input.cta.label}:`, safeCtaUrl);
  }

  if (input.notice) {
    textLines.push("", input.notice.text);
  }

  if (input.closingParagraphs && input.closingParagraphs.length > 0) {
    for (const p of input.closingParagraphs) {
      if (p.trim()) textLines.push("", p);
    }
  }

  textLines.push("", signOff, "", `LumiGap — ${brandSubtitle}`, footer);

  return {
    subject,
    text: textLines.join("\n"),
    html,
    attachments: [LUMIGAP_LOGO_ATTACHMENT],
  };
}

// ============================================================================
// Centralized Pooled SMTP Transport & Error Classification
// ============================================================================

const TRANSIENT_CONNECTION_CODES = new Set([
  "ECONNECTION",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

const AMBIGUOUS_SOCKET_CODES = new Set([
  "ETIMEDOUT",
  "ESOCKET",
  "ECONNRESET",
  "EPIPE",
]);

export type SmtpFailureCategory =
  | "PERMANENT_SMTP_ERROR"
  | "TRANSIENT_SMTP_ERROR"
  | "UNCERTAIN_DELIVERY";

export interface SmtpFailureClassification {
  category: SmtpFailureCategory;
  retryable: boolean;
  permanent: boolean;
  uncertain: boolean;
  outboxStatus: "PENDING" | "FAILED" | "UNCERTAIN";
  smtpCode?: number;
  errorCode?: string;
}

/**
 * Classifies SMTP delivery failures consistently across direct sends and outbox workers:
 * - 5xx / EAUTH -> PERMANENT -> FAILED (never retry indefinitely)
 * - DATA-stage failure or post-connect socket timeout -> UNCERTAIN (never auto-duplicate)
 * - 4xx or pre-DATA connection errors (ECONNREFUSED / ENOTFOUND / EAI_AGAIN) -> TRANSIENT -> PENDING
 */
export function classifySmtpFailure(error: unknown): SmtpFailureClassification {
  const err = error as { code?: string; responseCode?: number; command?: string } | null;
  const errorCode = typeof err?.code === "string" ? err.code : undefined;
  const smtpCode = typeof err?.responseCode === "number" ? err.responseCode : undefined;

  if (errorCode === "EAUTH" || (smtpCode !== undefined && smtpCode >= 500)) {
    return {
      category: "PERMANENT_SMTP_ERROR",
      retryable: false,
      permanent: true,
      uncertain: false,
      outboxStatus: "FAILED",
      smtpCode,
      errorCode,
    };
  }

  // Never automatically resend when DATA submission outcome is unknown.
  if (err?.command === "DATA" || (errorCode && AMBIGUOUS_SOCKET_CODES.has(errorCode))) {
    return {
      category: "UNCERTAIN_DELIVERY",
      retryable: false,
      permanent: false,
      uncertain: true,
      outboxStatus: "UNCERTAIN",
      smtpCode,
      errorCode,
    };
  }

  if (
    (smtpCode !== undefined && smtpCode >= 400 && smtpCode < 500)
    || (errorCode && TRANSIENT_CONNECTION_CODES.has(errorCode))
  ) {
    return {
      category: "TRANSIENT_SMTP_ERROR",
      retryable: true,
      permanent: false,
      uncertain: false,
      outboxStatus: "PENDING",
      smtpCode,
      errorCode,
    };
  }

  return {
    category: "UNCERTAIN_DELIVERY",
    retryable: false,
    permanent: false,
    uncertain: true,
    outboxStatus: "UNCERTAIN",
    smtpCode,
    errorCode,
  };
}

let cachedTransportKey: string | null = null;
let cachedTransporter: Transporter | null = null;

function transportConfigKey(): string {
  const passHash = crypto.createHash("sha256").update(env.SMTP_PASS ?? "", "utf8").digest("hex").slice(0, 16);
  return [
    env.SMTP_HOST ?? "",
    String(env.SMTP_PORT),
    String(env.SMTP_SECURE),
    env.SMTP_USER ?? "",
    passHash,
    env.NODE_ENV,
  ].join("|");
}

function getPooledTransporter(): Transporter {
  const key = transportConfigKey();
  if (cachedTransporter && cachedTransportKey === key) {
    return cachedTransporter;
  }
  if (cachedTransporter) {
    try { cachedTransporter.close(); } catch { /* ignore */ }
  }
  cachedTransporter = nodemailer.createTransport({
    ...smtpTransportOptions(),
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
  });
  cachedTransportKey = key;
  return cachedTransporter;
}

export function resetMailTransporterForTests(): void {
  if (cachedTransporter) {
    try { cachedTransporter.close(); } catch { /* ignore */ }
  }
  cachedTransporter = null;
  cachedTransportKey = null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SendTransactionalMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachmentSpec[];
  event: MailEventCategory;
  /** Number of SMTP attempts for pre-DATA transient errors (defaults to 2 for direct sends, 1 for worker-managed retries). */
  maxAttempts?: number;
}

/**
 * Ensures any HTML referencing cid:lumigap-logo always carries the matching inline PNG attachment.
 */
export function resolveMailAttachments(
  html: string | undefined,
  provided?: EmailAttachmentSpec[],
): EmailAttachmentSpec[] | undefined {
  const list = [...(provided ?? [])];
  if (html && html.includes(`cid:${LUMIGAP_LOGO_CID}`) && !list.some((item) => item.cid === LUMIGAP_LOGO_CID)) {
    list.push(LUMIGAP_LOGO_ATTACHMENT);
  }
  return list.length > 0 ? list : undefined;
}

/**
 * Single centralized delivery entry point for all LumiGap backend emails.
 * - Never logs raw tokens, OTPs, links, or recipient addresses.
 * - Rejects CRLF header injection.
 * - Automatically attaches inline CID logo when referenced in HTML.
 */
export async function sendTransactionalMail(input: SendTransactionalMailInput): Promise<boolean> {
  if (env.EMAIL_DELIVERY_MODE === "disabled") return false;
  if (env.EMAIL_DELIVERY_MODE === "log") {
    logger.info({ event: input.event }, "DEV email delivery suppressed; configure SMTP to send real emails");
    return false;
  }

  const to = sanitizeRecipientAddress(input.to);
  const subject = sanitizeHeaderValue(input.subject, "subject");
  const replyTo = smtpReplyTo();
  const attachments = resolveMailAttachments(input.html, input.attachments);
  const maxAttempts = Math.max(1, input.maxAttempts ?? 2);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const transporter = getPooledTransporter();
      const info = await transporter.sendMail({
        from: smtpSender(),
        ...(replyTo ? { replyTo: sanitizeHeaderValue(replyTo, "replyTo") } : {}),
        to,
        subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
        ...(attachments ? { attachments } : {}),
      });
      logger.info(
        {
          event: `mail.${input.event}.smtp_accepted`,
          messageId: info.messageId,
          acceptedCount: Array.isArray(info.accepted) ? info.accepted.length : 0,
        },
        "Transactional email accepted by SMTP relay",
      );
      return true;
    } catch (error) {
      lastError = error;
      const classification = classifySmtpFailure(error);
      logger.warn(
        {
          event: `mail.${input.event}.smtp_error`,
          attempt,
          errorClass: classification.category,
          smtpCode: classification.smtpCode,
          errorCode: classification.errorCode,
        },
        "Transactional email delivery attempt failed",
      );
      if (!classification.retryable || attempt >= maxAttempts) {
        throw error;
      }
      await sleep(500 * attempt);
    }
  }
  throw lastError;
}
