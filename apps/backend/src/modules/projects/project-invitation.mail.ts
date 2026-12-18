import { env } from "../../config/env.js";
import { emailUrls, getCanonicalWebOrigin } from "../../infrastructure/mail/email-url.js";
import {
  formatEmailDate,
  normalizeDisplayName,
  normalizeLocale,
  renderTransactionalEmail,
  sendTransactionalMail,
  type MailLocale,
  type RenderedTransactionalEmail,
} from "../../infrastructure/mail/transactional-mail.js";

function singleLine(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").replace(/\s+/g, " ").trim();
}

export interface ProjectInvitationMailInput {
  email: string;
  projectTitle: string;
  inviterName: string;
  token: string;
  message?: string;
  expiresAt?: Date;
  recipientName?: string;
  locale?: MailLocale;
  origin?: string;
}

export function buildProjectInvitationEmailContent(
  input: Omit<ProjectInvitationMailInput, "email">,
): RenderedTransactionalEmail {
  const locale = normalizeLocale(input.locale, "vi");
  const projectTitle = singleLine(input.projectTitle);
  const inviterName = singleLine(input.inviterName);
  const message = input.message ? singleLine(input.message).slice(0, 1000) : undefined;
  const safeRecipient = normalizeDisplayName(input.recipientName, locale);
  const inviteUrl = emailUrls.projectInvitation(input.token, input.origin ?? getCanonicalWebOrigin());
  const expiryText = input.expiresAt ? formatEmailDate(input.expiresAt, locale) : undefined;

  if (locale === "en") {
    const contextRows = [
      { label: "Project", value: projectTitle },
      { label: "Invited by", value: inviterName },
      { label: "Project role", value: "Member" },
      ...(message ? [{ label: "Message", value: message }] : []),
      ...(expiryText ? [{ label: "Expires", value: expiryText }] : []),
    ];
    return renderTransactionalEmail({
      locale: "en",
      kind: "account",
      eyebrow: "Project collaboration invitation",
      subject: `${inviterName} invited you to collaborate on ${projectTitle} — LumiGap`,
      preheader: `${inviterName} invited you to join "${projectTitle}" on LumiGap.`,
      heading: "You are invited to collaborate on a research project",
      greeting: `Hi ${safeRecipient},`,
      paragraphs: [
        `${inviterName} invited you to collaborate on the research project “${projectTitle}” on LumiGap.`,
      ],
      contextRows,
      cta: {
        label: "View invitation",
        url: inviteUrl,
      },
      notice: {
        text: "Viewing this invitation does not join the project. To accept or decline, sign in or create a LumiGap account and verify this email address. You receive project access only after accepting.",
      },
      closingParagraphs: [
        "If you were not expecting this invitation, you can safely ignore this email.",
      ],
    });
  }

  const contextRows = [
    { label: "Dự án", value: projectTitle },
    { label: "Người mời", value: inviterName },
    { label: "Vai trò trong dự án", value: "Thành viên" },
    ...(message ? [{ label: "Lời nhắn", value: message }] : []),
    ...(expiryText ? [{ label: "Hết hạn vào", value: expiryText }] : []),
  ];

  return renderTransactionalEmail({
    locale: "vi",
    kind: "account",
    eyebrow: "Lời mời cộng tác dự án",
    subject: `${inviterName} mời bạn tham gia dự án ${projectTitle} — LumiGap`,
    preheader: `${inviterName} đã mời bạn cộng tác trong dự án "${projectTitle}" trên LumiGap.`,
    heading: "Lời mời cộng tác dự án nghiên cứu",
    greeting: `Xin chào ${safeRecipient},`,
    paragraphs: [
      `${inviterName} mời bạn tham gia cộng tác trong dự án nghiên cứu “${projectTitle}” trên LumiGap.`,
    ],
    contextRows,
    cta: {
      label: "Xem lời mời",
      url: inviteUrl,
    },
    notice: {
      text: "Xem lời mời không tự động tham gia dự án. Để chấp nhận hoặc từ chối, hãy đăng nhập hoặc tạo tài khoản LumiGap và xác minh địa chỉ email nhận thư này. Bạn chỉ có quyền truy cập dự án sau khi chấp nhận.",
    },
    closingParagraphs: [
      "Nếu bạn không mong đợi lời mời này, bạn có thể an toàn bỏ qua email.",
    ],
  });
}

export async function sendProjectInvitationEmail(input: ProjectInvitationMailInput): Promise<boolean> {
  if (env.NODE_ENV === "test") return false;
  if (env.EMAIL_DELIVERY_MODE === "disabled") return false;
  const rendered = buildProjectInvitationEmailContent(input);
  return sendTransactionalMail({
    to: input.email,
    event: "project_invitation",
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    attachments: rendered.attachments,
    maxAttempts: 1,
  });
}
