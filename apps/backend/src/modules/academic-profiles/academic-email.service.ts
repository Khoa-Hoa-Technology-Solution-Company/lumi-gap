import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { logger } from "../../infrastructure/logger.js";
import {
  normalizeDisplayName,
  normalizeLocale,
  renderTransactionalEmail,
  sendTransactionalMail,
  type MailLocale,
  type RenderedTransactionalEmail,
} from "../../infrastructure/mail/transactional-mail.js";

const OTP_CONTEXT = "academic-institutional-email-v1";

export function generateAcademicEmailOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashAcademicEmailOtp(userId: string, email: string, code: string): string {
  const secret = env.ACADEMIC_EMAIL_OTP_SECRET ?? env.JWT_REFRESH_SECRET;
  if (!secret) throw AppError.serviceUnavailable("Academic email verification is not configured");
  return createHmac("sha256", secret)
    .update(`${OTP_CONTEXT}:${userId}:${email.toLowerCase()}:${code}`)
    .digest("hex");
}

export function academicEmailOtpMatches(expectedHash: string, actualHash: string): boolean {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(actualHash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Renders branded institutional email OTP content.
 * Security invariants:
 * - Never includes the OTP code in the subject or preheader.
 * - Never claims institutional email ownership verifies academic rank or lecturer status.
 */
export function buildInstitutionalEmailOtpContent(input: {
  code: string;
  expiresInMinutes: number;
  name?: string;
  institutionName?: string;
  locale?: MailLocale;
}): RenderedTransactionalEmail {
  const locale = normalizeLocale(input.locale, "vi");
  const safeName = normalizeDisplayName(input.name, locale);

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "security",
      subject: "Verify your institutional email — LumiGap",
      preheader: "Use the one-time verification code inside to confirm your institutional email address.",
      eyebrow: "Institutional email verification",
      heading: "Confirm your institutional email",
      greeting: `Hi ${safeName},`,
      paragraphs: [
        "Enter the six-digit verification code below in LumiGap to confirm that you have access to this institutional email address.",
      ],
      otpCode: input.code,
      contextRows: input.institutionName
        ? [{ label: "Institution", value: input.institutionName }]
        : undefined,
      notice: {
        tone: "warning",
        text: `This code expires in ${input.expiresInMinutes} minutes. Never share this code with anyone — LumiGap staff will never ask for it.`,
      },
      closingParagraphs: [
        "Confirming your institutional email verifies ownership of this email address only; it does not automatically verify your academic rank or lecturer position.",
        "If you did not request this code, you can safely ignore this email.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "security",
    subject: "Mã xác minh email tổ chức — LumiGap",
    preheader: "Nhập mã xác minh một lần trong email để xác nhận địa chỉ email tổ chức của bạn trên LumiGap.",
    eyebrow: "Xác minh email tổ chức",
    heading: "Xác nhận địa chỉ email tổ chức",
    greeting: `Xin chào ${safeName},`,
    paragraphs: [
      "Vui lòng nhập mã xác minh gồm 6 chữ số dưới đây vào LumiGap để xác nhận quyền sử dụng địa chỉ email tổ chức của bạn.",
    ],
    otpCode: input.code,
    contextRows: input.institutionName
      ? [{ label: "Đơn vị công tác", value: input.institutionName }]
      : undefined,
    notice: {
      tone: "warning",
      text: `Mã này có hiệu lực trong ${input.expiresInMinutes} phút. Tuyệt đối không chia sẻ mã cho bất kỳ ai — đội ngũ LumiGap không bao giờ yêu cầu mã OTP của bạn.`,
    },
    closingParagraphs: [
      "Xác nhận email tổ chức chỉ chứng minh quyền sở hữu địa chỉ email này và không tự động xác minh học hàm, chức danh hay vị trí giảng viên.",
      "Nếu bạn không yêu cầu mã này, hãy bỏ qua email này.",
    ],
  });
}

export const academicEmailDelivery = {
  async sendVerificationCode(input: {
    email: string;
    code: string;
    expiresInMinutes: number;
    name?: string;
    institutionName?: string;
    locale?: MailLocale;
  }) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") {
      throw AppError.serviceUnavailable("Institutional email delivery is not configured");
    }
    if (env.EMAIL_DELIVERY_MODE === "log") {
      logger.warn("Institutional email verification requires SMTP; OTPs are not written to logs");
      throw AppError.serviceUnavailable("Institutional email delivery is not configured");
    }
    const rendered = buildInstitutionalEmailOtpContent({
      code: input.code,
      expiresInMinutes: input.expiresInMinutes,
      name: input.name,
      institutionName: input.institutionName,
      locale: input.locale,
    });
    await sendTransactionalMail({
      to: input.email,
      event: "institutional_email_otp",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      attachments: rendered.attachments,
      maxAttempts: 2,
    });
  },
};
