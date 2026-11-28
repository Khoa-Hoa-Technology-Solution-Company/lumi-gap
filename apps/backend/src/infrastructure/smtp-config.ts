import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { env } from "../config/env.js";

const LOCAL_SMTP_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "mailpit"]);

export function smtpTransportOptions(): SMTPTransport.Options {
  const host = env.SMTP_HOST?.trim().toLowerCase() ?? "";
  const isLocalCapture = env.NODE_ENV !== "production" && LOCAL_SMTP_HOSTS.has(host) && !env.SMTP_SECURE;
  const hasAuth = Boolean(env.SMTP_USER && env.SMTP_PASS);

  return {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE && !isLocalCapture,
    ...(isLocalCapture ? { ignoreTLS: true } : {}),
    ...(hasAuth ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  };
}

export function smtpSender() {
  return { name: env.MAIL_FROM_NAME, address: env.SMTP_FROM };
}

export function smtpReplyTo(): string | undefined {
  const value = env.MAIL_REPLY_TO?.trim();
  return value || undefined;
}
