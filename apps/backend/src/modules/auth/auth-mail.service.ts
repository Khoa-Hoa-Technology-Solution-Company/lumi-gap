import { env } from "../../config/env.js";
import {
  emailUrls,
  getCanonicalWebOrigin,
  validatePublicWebOrigin,
  validateWebUrl,
} from "../../infrastructure/mail/email-url.js";
import {
  LUMIGAP_LOGO_ATTACHMENT,
  normalizeDisplayName,
  normalizeLocale,
  renderTransactionalEmail,
  resetMailTransporterForTests,
  sendTransactionalMail,
  type MailLocale,
  type RenderedTransactionalEmail,
} from "../../infrastructure/mail/transactional-mail.js";
import { EMAIL_VERIFICATION_TOKEN_TTL_HOURS } from "./email-verification-token.service.js";

export type { MailLocale };
export { resetMailTransporterForTests };

export const PASSWORD_RESET_TOKEN_TTL_MINUTES = 30;
export const ACCOUNT_INVITATION_TOKEN_TTL_HOURS = 72;

export type AffiliationMailEvent =
  | "SUBMITTED"
  | "RESUBMITTED"
  | "MORE_INFO_REQUIRED"
  | "APPROVED"
  | "REJECTED"
  | "REVOKED";

/** Shared LumiGap layout for authenticated, non-token application notifications. */
export function buildBrandedMail(input: {
  locale: MailLocale;
  subject: string;
  heading?: string;
  greeting: string;
  paragraphs: string[];
  cta: string;
  url: string;
  footer?: string;
  eyebrow?: string;
  preheader?: string;
  contextRows?: Array<{ label: string; value: string }>;
  notice?: { text: string; tone?: "neutral" | "warning" };
  closingParagraphs?: string[];
  kind?: "security" | "account" | "notification";
}): { text: string; html: string } {
  const defaultHeading = input.subject.replace(/\s*[—–-]\s*LumiGap$/i, "").trim() || input.subject;
  const rendered = renderTransactionalEmail({
    locale: input.locale,
    subject: input.subject,
    preheader: input.preheader,
    eyebrow: input.eyebrow,
    heading: input.heading ?? defaultHeading,
    greeting: input.greeting,
    paragraphs: input.paragraphs,
    contextRows: input.contextRows,
    cta: {
      label: input.cta,
      url: validateWebUrl(input.url, "Invalid application email link"),
    },
    notice: input.notice,
    closingParagraphs: input.closingParagraphs,
    footer: input.footer,
    kind: input.kind ?? "notification",
  });
  return { text: rendered.text, html: rendered.html };
}

export function buildEmailVerificationContent(
  name: string,
  verifyUrl: string,
  options: { locale?: MailLocale; ttlHours?: number } = {},
): RenderedTransactionalEmail {
  const locale: MailLocale = options.locale ?? "vi";
  const ttlHours = options.ttlHours ?? EMAIL_VERIFICATION_TOKEN_TTL_HOURS;
  const safeName = normalizeDisplayName(name, locale);
  const normalizedUrl = validateWebUrl(verifyUrl, "Email verification URL");

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "security",
      subject: "Verify your email address — LumiGap",
      preheader: "Confirm your email address to activate your LumiGap account.",
      eyebrow: "Account verification",
      heading: "Verify your email address",
      greeting: `Hi ${safeName},`,
      paragraphs: [
        "Thank you for creating a LumiGap account. Please confirm that you own this email address to activate your account and continue setting up your academic profile.",
      ],
      cta: {
        label: "Verify email",
        url: normalizedUrl,
      },
      notice: {
        text: `This verification link expires in ${ttlHours} hours and can only be used once.`,
      },
      closingParagraphs: [
        "If you did not create a LumiGap account, you can safely ignore this email. Your email address will not be verified without your confirmation.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "security",
    subject: "Xác minh địa chỉ email của bạn — LumiGap",
    preheader: "Xác nhận địa chỉ email để kích hoạt tài khoản LumiGap của bạn.",
    eyebrow: "Xác minh tài khoản",
    heading: "Xác minh địa chỉ email của bạn",
    greeting: `Xin chào ${safeName},`,
    paragraphs: [
      "Cảm ơn bạn đã đăng ký tài khoản LumiGap. Vui lòng xác nhận quyền sở hữu địa chỉ email này để kích hoạt tài khoản và tiếp tục thiết lập hồ sơ học thuật của bạn.",
    ],
    cta: {
      label: "Xác minh email",
      url: normalizedUrl,
    },
    notice: {
      text: `Liên kết xác minh có hiệu lực trong ${ttlHours} giờ và chỉ sử dụng được một lần duy nhất.`,
    },
    closingParagraphs: [
      "Nếu bạn không thực hiện đăng ký tài khoản LumiGap, bạn có thể an toàn bỏ qua email này. Địa chỉ email sẽ không được xác minh nếu bạn không nhấn xác nhận.",
    ],
  });
}

export function buildWelcomeEmailContent(
  name: string,
  appUrl: string,
  options: { locale?: MailLocale } = {},
): RenderedTransactionalEmail {
  const locale: MailLocale = options.locale ?? "vi";
  const safeName = normalizeDisplayName(name, locale);
  const normalizedUrl = validateWebUrl(appUrl, "Welcome URL");

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "account",
      subject: "Welcome to LumiGap!",
      preheader: "Your LumiGap email is verified. Complete your academic profile to get started.",
      eyebrow: "Account activated",
      heading: "Welcome to LumiGap!",
      greeting: `Hi ${safeName},`,
      paragraphs: [
        "Your email address has been verified and your LumiGap account is now active. Here is how to get started:",
      ],
      bulletItems: [
        { lead: "1. Complete your academic profile", text: "Add your role, institution, and research areas." },
        { lead: "2. Discover literature & trends", text: "Search scientific papers and analyze evidence-backed research gaps." },
        { lead: "3. Collaborate on research projects", text: "Organize team manuscripts, academic reviews, and mentoring workspaces." },
        { lead: "4. Optional ORCID connection", text: "Connect your ORCID iD in settings whenever you want to display verified public works." },
      ],
      cta: {
        label: "Open LumiGap",
        url: normalizedUrl,
      },
      footer: "This is an automated account activation message from LumiGap. Please do not reply directly.",
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "account",
    subject: "Chào mừng bạn đến với LumiGap!",
    preheader: "Email của bạn đã được xác minh. Hoàn thiện hồ sơ học thuật để bắt đầu trên LumiGap.",
    eyebrow: "Kích hoạt tài khoản thành công",
    heading: "Chào mừng bạn đến với LumiGap!",
    greeting: `Xin chào ${safeName},`,
    paragraphs: [
      "Địa chỉ email của bạn đã được xác minh thành công và tài khoản LumiGap hiện đã sẵn sàng sử dụng. Bạn có thể bắt đầu ngay với các bước sau:",
    ],
    bulletItems: [
      { lead: "1. Thiết lập hồ sơ học thuật", text: "Cập nhật vai trò, đơn vị công tác và hướng nghiên cứu của bạn." },
      { lead: "2. Khám phá tài liệu & xu hướng", text: "Tra cứu bài báo khoa học và phân tích khoảng trống nghiên cứu có bằng chứng." },
      { lead: "3. Cộng tác dự án nghiên cứu", text: "Quản lý bản thảo, phản biện học thuật và kết nối giảng viên hướng dẫn." },
      { lead: "4. Liên kết ORCID (tùy chọn)", text: "Kết nối định danh ORCID trong cài đặt bất cứ lúc nào để đồng bộ công trình công khai." },
    ],
    cta: {
      label: "Bắt đầu với LumiGap",
      url: normalizedUrl,
    },
    footer: "Đây là email xác nhận kích hoạt tài khoản tự động từ LumiGap. Vui lòng không trả lời trực tiếp.",
  });
}

export function buildPasswordResetContent(
  name: string,
  resetUrl: string,
  options: { locale?: MailLocale; ttlMinutes?: number } = {},
): RenderedTransactionalEmail {
  const locale: MailLocale = options.locale ?? "en";
  const ttlMinutes = options.ttlMinutes ?? PASSWORD_RESET_TOKEN_TTL_MINUTES;
  const safeName = normalizeDisplayName(name, locale);
  const normalizedResetUrl = validateWebUrl(resetUrl, "Password reset URL");

  if (locale === "vi") {
    return renderTransactionalEmail({
      locale: "vi",
      kind: "security",
      subject: "Đặt lại mật khẩu LumiGap của bạn",
      preheader: "Chọn mật khẩu mới cho tài khoản LumiGap của bạn.",
      eyebrow: "Bảo mật tài khoản",
      heading: "Đặt lại mật khẩu của bạn",
      greeting: `Xin chào ${safeName},`,
      paragraphs: [
        "Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản LumiGap của bạn. Nhấn nút bên dưới để chọn mật khẩu mới.",
      ],
      cta: {
        label: "Đặt lại mật khẩu",
        url: normalizedResetUrl,
      },
      notice: {
        text: `Liên kết này sẽ hết hạn sau ${ttlMinutes} phút và chỉ sử dụng được một lần duy nhất.`,
      },
      closingParagraphs: [
        "Nếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể an toàn bỏ qua email này. Mật khẩu hiện tại của bạn sẽ không thay đổi cho đến khi bạn hoàn tất đặt lại mật khẩu.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "en",
    kind: "security",
    subject: "Reset your LumiGap password",
    preheader: "Choose a new password for your LumiGap account.",
    eyebrow: "Account security",
    heading: "Reset your password",
    greeting: `Hi ${safeName},`,
    paragraphs: [
      "We received a request to reset the password for your LumiGap account. Click the button below to choose a new password.",
    ],
    cta: {
      label: "Reset password",
      url: normalizedResetUrl,
    },
    notice: {
      text: `This link will expire in ${ttlMinutes} minutes and can only be used once.`,
    },
    closingParagraphs: [
      "If you didn't request a password reset, you can safely ignore this email. Your password will not be changed until you complete the reset process.",
    ],
  });
}

export function buildAccountInvitationContent(
  name: string,
  activateUrl: string,
  options: {
    locale?: MailLocale;
    ttlHours?: number;
    intendedRole?: "USER" | "ADMIN";
    inviterName?: string;
  } = {},
): RenderedTransactionalEmail {
  const locale: MailLocale = options.locale ?? "vi";
  const ttlHours = options.ttlHours ?? ACCOUNT_INVITATION_TOKEN_TTL_HOURS;
  const isAdminInvite = options.intendedRole === "ADMIN";
  const safeName = normalizeDisplayName(name, locale);
  const normalizedUrl = validateWebUrl(activateUrl, "Account activation URL");
  const contextRows = options.inviterName
    ? [{ label: locale === "vi" ? "Người mời" : "Invited by", value: options.inviterName }]
    : undefined;

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "security",
      subject: isAdminInvite
        ? "You are invited as an administrator on LumiGap"
        : "Activate your LumiGap account",
      preheader: isAdminInvite
        ? "Verify your email and set your password to begin administrator onboarding."
        : "Verify your email address and set your own password to activate your LumiGap account.",
      eyebrow: isAdminInvite ? "Administrator invitation" : "Account invitation",
      heading: isAdminInvite ? "Administrator account invitation" : "Activate your LumiGap account",
      greeting: `Hi ${safeName},`,
      paragraphs: isAdminInvite
        ? [
            "An administrator has invited you to join LumiGap with planned administrator privileges. Use the button below to confirm your email address and choose your own password.",
            "For security, administrator access is not activated automatically. After you complete account activation, an authorized administrator will review and confirm your role elevation.",
          ]
        : [
            "An administrator has created a LumiGap research account for you. Click the button below to verify your email address and choose your own password.",
          ],
      contextRows,
      cta: {
        label: "Verify email & set password",
        url: normalizedUrl,
      },
      notice: {
        text: `This invitation link expires in ${ttlHours} hours and can only be used once. LumiGap never sends passwords by email.`,
      },
      closingParagraphs: [
        "If you did not expect this invitation, you can safely ignore this email. No login credentials are active until you complete setup.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "security",
    subject: isAdminInvite
      ? "Lời mời tham gia quản trị hệ thống — LumiGap"
      : "Kích hoạt tài khoản LumiGap của bạn",
    preheader: isAdminInvite
      ? "Xác minh email và thiết lập mật khẩu để bắt đầu quy trình cấp quyền quản trị viên."
      : "Xác minh địa chỉ email và tự thiết lập mật khẩu để kích hoạt tài khoản LumiGap.",
    eyebrow: isAdminInvite ? "Lời mời quản trị viên" : "Lời mời kích hoạt tài khoản",
    heading: isAdminInvite ? "Lời mời tài khoản quản trị viên" : "Kích hoạt tài khoản LumiGap",
    greeting: `Xin chào ${safeName},`,
    paragraphs: isAdminInvite
      ? [
          "Quản trị viên hệ thống đã gửi lời mời tham gia LumiGap với định hướng cấp quyền quản trị. Vui lòng nhấn nút bên dưới để xác minh email và tự thiết lập mật khẩu đăng nhập.",
          "Vì lý do bảo mật, quyền quản trị không tự động kích hoạt ngay. Sau khi bạn hoàn tất kích hoạt tài khoản, quản trị viên có thẩm quyền sẽ xác nhận nâng quyền và ghi nhận trong nhật ký kiểm toán.",
        ]
      : [
          "Quản trị viên đã tạo tài khoản nghiên cứu LumiGap cho bạn. Vui lòng nhấn nút bên dưới để xác minh địa chỉ email và tự thiết lập mật khẩu đăng nhập.",
        ],
    contextRows,
    cta: {
      label: "Xác minh email & thiết lập mật khẩu",
      url: normalizedUrl,
    },
    notice: {
      text: `Liên kết kích hoạt có hiệu lực trong ${ttlHours} giờ và chỉ sử dụng một lần duy nhất. LumiGap không bao giờ gửi mật khẩu qua email.`,
    },
    closingParagraphs: [
      "Nếu bạn không mong đợi lời mời này, bạn có thể an toàn bỏ qua email. Tài khoản sẽ chưa thể đăng nhập cho đến khi bạn tự hoàn tất thiết lập.",
    ],
  });
}

export function buildAdminEmailChangeContent(
  name: string,
  verifyUrl: string,
  newEmail: string,
  options: { locale?: MailLocale; ttlHours?: number } = {},
): RenderedTransactionalEmail {
  const locale: MailLocale = options.locale ?? "vi";
  const ttlHours = options.ttlHours ?? EMAIL_VERIFICATION_TOKEN_TTL_HOURS;
  const safeName = normalizeDisplayName(name, locale);
  const normalizedUrl = validateWebUrl(verifyUrl, "Email change verification URL");

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "security",
      subject: "Confirm your new primary email address — LumiGap",
      preheader: "Confirm ownership of this email address to complete an administrator-requested email update.",
      eyebrow: "Primary email update",
      heading: "Confirm your new email address",
      greeting: `Hi ${safeName},`,
      paragraphs: [
        "A LumiGap administrator requested to update your account's primary email address to this mailbox. Your email will not change until you confirm ownership below.",
        "Once confirmed, active sessions will be signed out for security and you can sign in using this email address.",
      ],
      contextRows: [{ label: "New primary email", value: newEmail }],
      cta: {
        label: "Confirm new email address",
        url: normalizedUrl,
      },
      notice: {
        text: `This confirmation link expires in ${ttlHours} hours and can only be used once.`,
      },
      closingParagraphs: [
        "If you did not expect this change, ignore this email and contact your LumiGap administrator. Your current primary email will remain unchanged.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "security",
    subject: "Xác nhận thay đổi địa chỉ email chính — LumiGap",
    preheader: "Xác nhận quyền sở hữu địa chỉ email mới để hoàn tất cập nhật email tài khoản LumiGap.",
    eyebrow: "Cập nhật email chính",
    heading: "Xác nhận địa chỉ email mới của bạn",
    greeting: `Xin chào ${safeName},`,
    paragraphs: [
      "Quản trị viên LumiGap đã gửi yêu cầu cập nhật địa chỉ email chính cho tài khoản của bạn sang hộp thư này. Địa chỉ email hiện tại sẽ chưa thay đổi cho đến khi bạn xác nhận bên dưới.",
      "Sau khi xác nhận, toàn bộ phiên đăng nhập cũ sẽ được đăng xuất để đảm bảo an toàn và bạn có thể đăng nhập bằng địa chỉ email mới.",
    ],
    contextRows: [{ label: "Email chính mới", value: newEmail }],
    cta: {
      label: "Xác nhận địa chỉ email mới",
      url: normalizedUrl,
    },
    notice: {
      text: `Liên kết xác nhận có hiệu lực trong ${ttlHours} giờ và chỉ sử dụng một lần duy nhất.`,
    },
    closingParagraphs: [
      "Nếu bạn không yêu cầu thay đổi này, vui lòng bỏ qua email và liên hệ quản trị viên LumiGap. Email hiện tại của bạn sẽ không bị thay đổi.",
    ],
  });
}

export function buildCopyrightVerificationContent(input: {
  claimantName?: string;
  verifyUrl: string;
  expiresInMinutes: number;
  locale?: MailLocale;
}): RenderedTransactionalEmail {
  const locale: MailLocale = input.locale ?? "vi";
  const safeName = normalizeDisplayName(input.claimantName, locale);
  const normalizedUrl = validateWebUrl(input.verifyUrl, "Copyright verification URL");

  if (locale === "en") {
    return renderTransactionalEmail({
      locale: "en",
      kind: "security",
      subject: "Verify your email for a LumiGap copyright claim",
      preheader: "Confirm control of your email address so administrators can receive your copyright claim.",
      eyebrow: "Copyright claim verification",
      heading: "Verify your email address",
      greeting: `Hi ${safeName},`,
      paragraphs: [
        "A copyright claim was submitted on LumiGap using this email address. Please confirm that you control this email address so our moderation team can formally receive the submission for review.",
      ],
      cta: {
        label: "Verify copyright claim email",
        url: normalizedUrl,
      },
      notice: {
        text: `This verification link expires in ${input.expiresInMinutes} minutes and can only be used once. Verifying your email confirms address ownership only and does not establish the validity of the copyright claim.`,
      },
      closingParagraphs: [
        "If you did not submit this copyright claim, you can safely ignore this email and no unverified claim will be queued for review.",
      ],
    });
  }

  return renderTransactionalEmail({
    locale: "vi",
    kind: "security",
    subject: "Xác minh email cho yêu cầu bản quyền — LumiGap",
    preheader: "Xác nhận quyền kiểm soát địa chỉ email để hoàn tất gửi yêu cầu bản quyền trên LumiGap.",
    eyebrow: "Xác minh yêu cầu bản quyền",
    heading: "Xác minh địa chỉ email của bạn",
    greeting: `Xin chào ${safeName},`,
    paragraphs: [
      "Một yêu cầu phản ánh bản quyền trên LumiGap vừa được gửi kèm địa chỉ email này. Vui lòng xác nhận bạn là người kiểm soát địa chỉ email này để đội ngũ kiểm duyệt tiếp nhận và xem xét hồ sơ.",
    ],
    cta: {
      label: "Xác minh email yêu cầu bản quyền",
      url: normalizedUrl,
    },
    notice: {
      text: `Liên kết xác minh có hiệu lực trong ${input.expiresInMinutes} phút và chỉ sử dụng được một lần. Việc xác minh email chỉ xác nhận quyền sử dụng địa chỉ email, không đồng nghĩa với việc xác nhận tính hợp lệ của khiếu nại bản quyền.`,
    },
    closingParagraphs: [
      "Nếu bạn không gửi yêu cầu bản quyền này, bạn có thể an toàn bỏ qua email này. Yêu cầu chưa xác minh sẽ không được chuyển sang hàng chờ xử lý.",
    ],
  });
}

export function buildAffiliationStatusContent(input: {
  event: AffiliationMailEvent;
  name?: string;
  institutionName?: string;
  locale?: MailLocale;
  origin?: string;
}): RenderedTransactionalEmail {
  const locale: MailLocale = input.locale ?? "vi";
  const safeName = normalizeDisplayName(input.name, locale);
  const url = emailUrls.academicSettings(input.origin ?? getCanonicalWebOrigin());

  const copy: Record<
    AffiliationMailEvent,
    {
      subject: [string, string];
      heading: [string, string];
      body: [string, string];
      cta: [string, string];
      notice?: [string, string];
    }
  > = {
    SUBMITTED: {
      subject: ["Academic affiliation verification received — LumiGap", "Đã tiếp nhận yêu cầu xác minh đơn vị công tác — LumiGap"],
      heading: ["Affiliation verification received", "Đã tiếp nhận yêu cầu xác minh đơn vị công tác"],
      body: [
        "Your institutional affiliation verification request has been received and is awaiting administrator review. You will be notified once a decision is made or if additional information is needed.",
        "Yêu cầu xác minh đơn vị công tác của bạn đã được tiếp nhận và đang chờ quản trị viên xét duyệt. LumiGap sẽ thông báo ngay khi có kết quả hoặc khi cần bổ sung thông tin.",
      ],
      cta: ["View verification status", "Xem trạng thái xác minh"],
    },
    RESUBMITTED: {
      subject: ["Updated affiliation verification received — LumiGap", "Đã tiếp nhận hồ sơ bổ sung xác minh đơn vị công tác — LumiGap"],
      heading: ["Updated verification request received", "Đã tiếp nhận hồ sơ xác minh bổ sung"],
      body: [
        "Your updated affiliation verification request has been received and queued for review. Previous review history remains preserved in your academic profile settings.",
        "Hồ sơ bổ sung xác minh đơn vị công tác của bạn đã được tiếp nhận và chuyển vào hàng chờ xét duyệt lại. Lịch sử xét duyệt trước đó vẫn được lưu giữ trong cài đặt hồ sơ học thuật.",
      ],
      cta: ["View verification status", "Xem trạng thái xác minh"],
    },
    MORE_INFO_REQUIRED: {
      subject: ["Action required: supplement your affiliation verification — LumiGap", "Cần bổ sung thông tin xác minh đơn vị công tác — LumiGap"],
      heading: ["More information required", "Cần bổ sung thông tin xác minh"],
      body: [
        "An administrator requested additional clarification or updated documents for your affiliation verification request. Sign in to LumiGap to read the review guidance and submit updated evidence.",
        "Quản trị viên cần bạn làm rõ hoặc bổ sung minh chứng cho yêu cầu xác minh đơn vị công tác. Vui lòng đăng nhập vào LumiGap để xem hướng dẫn chi tiết và gửi tài liệu cập nhật.",
      ],
      cta: ["Review & supplement request", "Xem yêu cầu & bổ sung"],
      notice: [
        "For your privacy, detailed evidence instructions and document uploads are kept inside your authenticated LumiGap account.",
        "Để bảo vệ thông tin cá nhân, hướng dẫn chi tiết và tài liệu minh chứng chỉ hiển thị bên trong tài khoản LumiGap đã đăng nhập.",
      ],
    },
    APPROVED: {
      subject: ["Your academic affiliation is verified — LumiGap", "Đã xác minh đơn vị công tác của bạn — LumiGap"],
      heading: ["Academic affiliation verified", "Đã xác minh đơn vị công tác"],
      body: [
        "Your institutional affiliation has been verified on LumiGap. Your verified affiliation status is now active on your academic profile.",
        "Đơn vị công tác của bạn đã được xác minh trên LumiGap. Trạng thái xác minh hiện đã được cập nhật trên hồ sơ học thuật của bạn.",
      ],
      cta: ["Open Academic Profile", "Mở Hồ sơ học thuật"],
    },
    REJECTED: {
      subject: ["Update on your affiliation verification request — LumiGap", "Kết quả yêu cầu xác minh đơn vị công tác — LumiGap"],
      heading: ["Affiliation verification not approved", "Yêu cầu xác minh chưa được chấp nhận"],
      body: [
        "Your institutional affiliation verification request could not be approved. Sign in to LumiGap to view the decision details and submit a new request with updated evidence when ready.",
        "Yêu cầu xác minh đơn vị công tác của bạn chưa được chấp nhận. Vui lòng đăng nhập LumiGap để xem chi tiết quyết định và gửi lại yêu cầu mới với minh chứng cập nhật khi sẵn sàng.",
      ],
      cta: ["View decision details", "Xem chi tiết quyết định"],
      notice: [
        "For privacy and security, review reasons and submitted documents are viewable only after signing in to LumiGap.",
        "Để bảo mật thông tin, lý do chi tiết và hồ sơ minh chứng chỉ hiển thị sau khi bạn đăng nhập vào LumiGap.",
      ],
    },
    REVOKED: {
      subject: ["Academic affiliation verification revoked — LumiGap", "Xác minh đơn vị công tác đã bị thu hồi — LumiGap"],
      heading: ["Affiliation verification revoked", "Xác minh đơn vị công tác đã bị thu hồi"],
      body: [
        "Your institutional affiliation verification is no longer valid. Sign in to LumiGap to review the status and submit updated verification evidence if applicable.",
        "Xác minh đơn vị công tác của bạn hiện không còn hiệu lực. Vui lòng đăng nhập LumiGap để xem trạng thái và nộp lại minh chứng cập nhật nếu phù hợp.",
      ],
      cta: ["Open verification settings", "Mở cài đặt xác minh"],
    },
  };

  const idx = locale === "vi" ? 1 : 0;
  const spec = copy[input.event];

  return renderTransactionalEmail({
    locale,
    kind: "account",
    eyebrow: locale === "vi" ? "Xác minh hồ sơ học thuật" : "Academic profile verification",
    subject: spec.subject[idx],
    heading: spec.heading[idx],
    greeting: locale === "vi" ? `Xin chào ${safeName},` : `Hi ${safeName},`,
    paragraphs: [spec.body[idx]],
    contextRows: input.institutionName
      ? [{ label: locale === "vi" ? "Đơn vị công tác" : "Institution", value: input.institutionName }]
      : undefined,
    cta: {
      label: spec.cta[idx],
      url,
    },
    notice: spec.notice ? { text: spec.notice[idx] } : undefined,
    footer: locale === "vi"
      ? "Email tự động về trạng thái xác minh hồ sơ học thuật trên LumiGap."
      : "Automated email about your academic profile verification status on LumiGap.",
  });
}

export function resolvePasswordResetOrigin(configuredOrigin: string, nodeEnv: string): string {
  return validatePublicWebOrigin(configuredOrigin, nodeEnv, { strictOriginOnly: false });
}

export function webOrigin(): string {
  return getCanonicalWebOrigin();
}

export const authMailService = {
  sendAcademicSafety(email: string, subject: string, content: { text: string; html: string }) {
    return sendTransactionalMail({ to: email, subject, ...content, event: "academic_safety", attachments: [LUMIGAP_LOGO_ATTACHMENT], maxAttempts: 1 });
  },
  sendContributions(email: string, subject: string, content: { text: string; html: string }) {
    return sendTransactionalMail({
      to: email,
      subject,
      ...content,
      event: "contributions",
      attachments: [LUMIGAP_LOGO_ATTACHMENT],
      maxAttempts: 1,
    });
  },

  sendReview(email: string, subject: string, content: { text: string; html: string }) {
    return sendTransactionalMail({
      to: email,
      subject,
      ...content,
      event: "review",
      attachments: [LUMIGAP_LOGO_ATTACHMENT],
      maxAttempts: 1,
    });
  },

  sendLecturerVerification(email: string, content: { subject: string; text: string; html: string }) {
    return sendTransactionalMail({
      to: email,
      ...content,
      event: "academic_verification_status",
      attachments: [LUMIGAP_LOGO_ATTACHMENT],
      maxAttempts: 1,
    });
  },

  sendMentorship(email: string, subject: string, content: { text: string; html: string }) {
    return sendTransactionalMail({
      to: email,
      subject,
      ...content,
      event: "mentorship",
      attachments: [LUMIGAP_LOGO_ATTACHMENT],
      maxAttempts: 1,
    });
  },

  /** Legacy helper retained for compatibility; routes through branded renderer with CID logo. */
  sendAcademicVerificationStatus(
    email: string,
    options: { name?: string; locale?: MailLocale } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const locale = normalizeLocale(options.locale, "vi");
    const rendered = buildAffiliationStatusContent({
      event: "SUBMITTED",
      name: options.name,
      locale,
    });
    return sendTransactionalMail({
      to: email,
      event: "academic_verification_status",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      attachments: rendered.attachments,
    });
  },

  sendAffiliationStatus(
    email: string,
    options: {
      event?: AffiliationMailEvent;
      name?: string;
      institutionName?: string;
      locale?: MailLocale;
    } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const rendered = buildAffiliationStatusContent({
      event: options.event ?? "SUBMITTED",
      name: options.name,
      institutionName: options.institutionName,
      locale: normalizeLocale(options.locale, "vi"),
    });
    return sendTransactionalMail({
      to: email,
      event: "affiliation_status",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      attachments: rendered.attachments,
    });
  },

  sendEmailVerification(email: string, token: string, options: { name?: string; locale?: MailLocale } = {}) {
    // Disabled delivery must not build a security link or require a public origin.
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.verifyEmail(token);
    const content = buildEmailVerificationContent(options.name ?? "", url, {
      locale: normalizeLocale(options.locale, "vi"),
      ttlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
    });
    return sendTransactionalMail({
      to: email,
      event: "email_verification",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },

  sendWelcomeEmail(email: string, name: string, locale: MailLocale = "vi") {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.onboardingAcademicProfile();
    const content = buildWelcomeEmailContent(name, url, { locale: normalizeLocale(locale, "vi") });
    return sendTransactionalMail({
      to: email,
      event: "welcome",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },

  sendCopyrightVerification(
    email: string,
    token: string,
    claimId: string,
    options: { claimantName?: string; expiresInMinutes?: number; locale?: MailLocale } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.copyrightVerify(token, claimId);
    const content = buildCopyrightVerificationContent({
      claimantName: options.claimantName,
      verifyUrl: url,
      expiresInMinutes: options.expiresInMinutes ?? env.FORUM_COPYRIGHT_EMAIL_VERIFICATION_MINUTES,
      locale: normalizeLocale(options.locale, "vi"),
    });
    return sendTransactionalMail({
      to: email,
      event: "copyright_claim_verification",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },

  sendPasswordReset(
    email: string,
    name: string,
    token: string,
    options: { locale?: MailLocale; ttlMinutes?: number } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.resetPassword(token);
    const content = buildPasswordResetContent(name, url, {
      locale: normalizeLocale(options.locale, "vi"),
      ttlMinutes: options.ttlMinutes ?? PASSWORD_RESET_TOKEN_TTL_MINUTES,
    });
    return sendTransactionalMail({
      to: email,
      event: "password_reset",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },

  sendAccountInvitation(
    email: string,
    name: string,
    token: string,
    options: {
      locale?: MailLocale;
      ttlHours?: number;
      intendedRole?: "USER" | "ADMIN";
      inviterName?: string;
    } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.activateAccount(token);
    const content = buildAccountInvitationContent(name, url, {
      locale: normalizeLocale(options.locale, "vi"),
      ttlHours: options.ttlHours ?? ACCOUNT_INVITATION_TOKEN_TTL_HOURS,
      intendedRole: options.intendedRole ?? "USER",
      inviterName: options.inviterName,
    });
    return sendTransactionalMail({
      to: email,
      event: "account_invitation",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },

  sendAdminEmailChange(
    newEmail: string,
    name: string,
    token: string,
    options: { locale?: MailLocale; ttlHours?: number } = {},
  ) {
    if (env.EMAIL_DELIVERY_MODE === "disabled") return Promise.resolve(false);
    const url = emailUrls.verifyEmail(token);
    const content = buildAdminEmailChangeContent(name, url, newEmail, {
      locale: normalizeLocale(options.locale, "vi"),
      ttlHours: options.ttlHours ?? EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
    });
    return sendTransactionalMail({
      to: newEmail,
      event: "admin_email_change",
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: content.attachments,
    });
  },
};
