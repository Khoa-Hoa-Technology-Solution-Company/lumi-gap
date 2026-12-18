import { z } from "zod";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { currentProjectMembership } from "../authorization/project-membership.js";
import { emailUrls } from "../../infrastructure/mail/email-url.js";
import { classifySmtpFailure, type MailLocale } from "../../infrastructure/mail/transactional-mail.js";

const payloadSchema = z.object({
  projectId: z.string().uuid(),
  entityId: z.string().uuid(),
  allocation: z.boolean(),
  evaluation: z.boolean().optional(),
  event: z.string().max(120).optional(),
  version: z.number().int().nonnegative().optional(),
}).strict();

export type ContributionMailEventKind =
  | "ATTRIBUTED"
  | "CORRECTED"
  | "SUBMITTED"
  | "CONFIRMED"
  | "DISPUTED"
  | "EVALUATION_DECIDED"
  | "ALLOCATION_SUBMITTED"
  | "ROSTER_CHANGED"
  | "ROSTER_CHALLENGED"
  | "ALLOCATION_UPDATED"
  | "GENERIC";

export function classifyContributionEvent(
  rawEvent: string | undefined,
  allocation: boolean,
  evaluation: boolean,
): ContributionMailEventKind {
  const upper = (rawEvent ?? "").toUpperCase();
  if (evaluation || upper.startsWith("EVALUATION_")) return "EVALUATION_DECIDED";
  if (allocation) {
    if (upper === "ALLOCATION_SUBMITTED") return "ALLOCATION_SUBMITTED";
    if (upper === "ROSTER_CHANGED") return "ROSTER_CHANGED";
    if (upper === "ROSTER_CHALLENGED") return "ROSTER_CHALLENGED";
    return "ALLOCATION_UPDATED";
  }
  if (upper === "ATTRIBUTED") return "ATTRIBUTED";
  if (upper === "CORRECTED") return "CORRECTED";
  if (upper === "SUBMITTED") return "SUBMITTED";
  if (upper === "CONFIRM" || upper === "CONFIRMED" || upper === "ACCEPT" || upper === "ACCEPTED") return "CONFIRMED";
  if (upper === "DISPUTE" || upper === "DISPUTED" || upper === "OBJECT" || upper === "OBJECTION" || upper === "REJECT" || upper === "REJECTED" || upper === "CHALLENGE") return "DISPUTED";
  return "GENERIC";
}

export function buildContributionMail(input: {
  projectId: string;
  projectTitle?: string;
  entityId: string;
  allocation: boolean;
  evaluation?: boolean;
  rawEvent?: string;
  version?: number;
  recipientName: string;
  locale: MailLocale;
  origin: string;
}): { subject: string; text: string; html: string } {
  const vi = input.locale === "vi";
  const kind = classifyContributionEvent(input.rawEvent, input.allocation, Boolean(input.evaluation));
  const projectLabel = input.projectTitle?.trim() || (vi ? "dự án của bạn" : "your project");

  const url = input.allocation
    ? emailUrls.contributionAllocation(input.projectId, input.entityId, input.origin)
    : emailUrls.contributionReview(input.projectId, input.entityId, Boolean(input.evaluation), input.origin);

  const copy: Record<
    ContributionMailEventKind,
    {
      subject: [string, string];
      body: [string, string];
      cta: [string, string];
      actionRequired: boolean;
    }
  > = {
    ATTRIBUTED: {
      subject: [
        `Contribution recorded in ${projectLabel} — LumiGap`,
        `Bạn được ghi nhận đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A work contribution record has been attributed to you in “${projectLabel}”. Sign in to LumiGap to review the recorded details and verify accuracy.`,
        `Một bản ghi đóng góp công việc mới vừa được ghi nhận có tên bạn trong dự án “${projectLabel}”. Vui lòng đăng nhập LumiGap để kiểm tra tính chính xác của thông tin ghi nhận.`,
      ],
      cta: ["Review contribution record", "Xem ghi nhận đóng góp"],
      actionRequired: false,
    },
    CORRECTED: {
      subject: [
        `Contribution record updated in ${projectLabel} — LumiGap`,
        `Bản ghi đóng góp đã được điều chỉnh trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A contribution record involving you in “${projectLabel}” was updated. Sign in to review the latest version and history.`,
        `Một bản ghi đóng góp liên quan đến bạn trong dự án “${projectLabel}” vừa được chỉnh sửa. Đăng nhập LumiGap để xem phiên bản mới nhất và lịch sử thay đổi.`,
      ],
      cta: ["Review updated record", "Xem bản ghi đã cập nhật"],
      actionRequired: false,
    },
    SUBMITTED: {
      subject: [
        `Confirmation requested: contribution record in ${projectLabel} — LumiGap`,
        `Yêu cầu xác nhận đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A contribution record in “${projectLabel}” has been submitted for team confirmation. Please sign in to confirm or submit feedback on the recorded contribution.`,
        `Một bản ghi đóng góp trong dự án “${projectLabel}” đã được gửi để các thành viên xác nhận. Vui lòng đăng nhập LumiGap để xác nhận hoặc gửi phản hồi nếu cần điều chỉnh.`,
      ],
      cta: ["Review & confirm contribution", "Xem & xác nhận đóng góp"],
      actionRequired: true,
    },
    CONFIRMED: {
      subject: [
        `Contribution confirmation updated in ${projectLabel} — LumiGap`,
        `Cập nhật xác nhận đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A participant confirmed a contribution record in “${projectLabel}”. Sign in to view the current confirmation status.`,
        `Một thành viên đã xác nhận bản ghi đóng góp trong dự án “${projectLabel}”. Đăng nhập LumiGap để xem trạng thái xác nhận hiện tại.`,
      ],
      cta: ["View contribution status", "Xem trạng thái đóng góp"],
      actionRequired: false,
    },
    DISPUTED: {
      subject: [
        `Action required: contribution objection in ${projectLabel} — LumiGap`,
        `Cần xử lý: phản hồi/tranh chấp đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A team member raised an objection or requested changes on a contribution record in “${projectLabel}”. Sign in to review the note and resolve it with your team.`,
        `Một thành viên đã gửi ý kiến phản đối hoặc yêu cầu điều chỉnh đối với bản ghi đóng góp trong dự án “${projectLabel}”. Vui lòng đăng nhập LumiGap để xem chi tiết và trao đổi xử lý cùng nhóm.`,
      ],
      cta: ["Review objection & respond", "Xem phản hồi & xử lý"],
      actionRequired: true,
    },
    EVALUATION_DECIDED: {
      subject: [
        `Contribution evaluation updated in ${projectLabel} — LumiGap`,
        `Cập nhật đánh giá đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A contribution evaluation decision has been recorded in “${projectLabel}”. Sign in to review the outcome and any next steps.`,
        `Một quyết định đánh giá đóng góp vừa được ghi nhận trong dự án “${projectLabel}”. Đăng nhập LumiGap để xem kết quả và các bước tiếp theo.`,
      ],
      cta: ["View evaluation decision", "Xem kết quả đánh giá"],
      actionRequired: false,
    },
    ALLOCATION_SUBMITTED: {
      subject: [
        `Confirmation requested: contribution allocation in ${projectLabel} — LumiGap`,
        `Yêu cầu xác nhận phân bổ đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A contribution allocation revision has been submitted for review in “${projectLabel}”. Sign in to inspect the allocation and record your confirmation.`,
        `Một phiên bản phân bổ đóng góp trong dự án “${projectLabel}” đã được gửi để xem xét. Vui lòng đăng nhập LumiGap để kiểm tra và xác nhận.`,
      ],
      cta: ["Review allocation", "Xem & xác nhận phân bổ"],
      actionRequired: true,
    },
    ROSTER_CHANGED: {
      subject: [
        `Allocation roster updated in ${projectLabel} — LumiGap`,
        `Danh sách phân bổ đóng góp đã thay đổi trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `The participant roster for contribution allocation in “${projectLabel}” was updated. Sign in to review the revised roster.`,
        `Danh sách thành viên tham gia phân bổ đóng góp trong dự án “${projectLabel}” vừa thay đổi. Đăng nhập LumiGap để kiểm tra danh sách cập nhật.`,
      ],
      cta: ["Review updated roster", "Xem danh sách cập nhật"],
      actionRequired: true,
    },
    ROSTER_CHALLENGED: {
      subject: [
        `Action required: allocation roster challenged in ${projectLabel} — LumiGap`,
        `Cần xử lý: khiếu nại danh sách phân bổ trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A member challenged the contribution allocation roster in “${projectLabel}”. Sign in to review the challenge and respond.`,
        `Một thành viên đã gửi khiếu nại về danh sách phân bổ đóng góp trong dự án “${projectLabel}”. Vui lòng đăng nhập LumiGap để xem chi tiết và xử lý.`,
      ],
      cta: ["Review challenge", "Xem chi tiết khiếu nại"],
      actionRequired: true,
    },
    ALLOCATION_UPDATED: {
      subject: [
        `Contribution allocation status updated in ${projectLabel} — LumiGap`,
        `Cập nhật trạng thái phân bổ đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `The contribution allocation in “${projectLabel}” has been updated. Sign in to review the current status.`,
        `Trạng thái phân bổ đóng góp trong dự án “${projectLabel}” vừa được cập nhật. Đăng nhập LumiGap để xem chi tiết.`,
      ],
      cta: ["View allocation status", "Xem trạng thái phân bổ"],
      actionRequired: false,
    },
    GENERIC: {
      subject: [
        `Contribution update in ${projectLabel} — LumiGap`,
        `Cập nhật ghi nhận đóng góp trong ${projectLabel} — LumiGap`,
      ],
      body: [
        `A contribution record in “${projectLabel}” has been updated. Sign in to LumiGap to review the details shared with you.`,
        `Có cập nhật mới về ghi nhận đóng góp trong dự án “${projectLabel}”. Vui lòng đăng nhập LumiGap để xem thông tin được chia sẻ với bạn.`,
      ],
      cta: ["Review contributions", "Xem ghi nhận đóng góp"],
      actionRequired: false,
    },
  };

  const idx = vi ? 1 : 0;
  const spec = copy[kind];
  const contextRows: Array<{ label: string; value: string }> = [
    ...(input.projectTitle ? [{ label: vi ? "Dự án" : "Project", value: input.projectTitle }] : []),
    {
      label: vi ? "Trạng thái" : "Action",
      value: spec.actionRequired
        ? (vi ? "Cần bạn xem xét / xác nhận" : "Your review or confirmation is requested")
        : (vi ? "Thông báo cập nhật" : "Informational update"),
    },
    ...(input.version ? [{ label: vi ? "Phiên bản" : "Version", value: `v${input.version}` }] : []),
  ];

  // Recorded work contributions never automatically confer formal academic authorship.
  const integrityNotice = vi
    ? "Ghi nhận đóng góp công việc phản ánh lịch sử cộng tác trong dự án và không tự động xác lập danh sách tác giả công bố học thuật."
    : "Recorded work contributions document project activity and do not automatically classify a contributor as an approved academic author.";

  return {
    subject: spec.subject[idx],
    ...buildBrandedMail({
      locale: input.locale,
      kind: "notification",
      eyebrow: vi ? "Ghi nhận đóng góp" : "Research contributions",
      subject: spec.subject[idx],
      greeting: vi ? `Xin chào ${input.recipientName},` : `Hi ${input.recipientName},`,
      paragraphs: [spec.body[idx]],
      contextRows,
      cta: spec.cta[idx],
      url,
      notice: { text: integrityNotice },
      footer: vi
        ? "Email tự động từ LumiGap. Nội dung minh chứng chi tiết chỉ hiển thị sau khi đăng nhập."
        : "Automated email from LumiGap. Detailed contribution evidence is viewable only after signing in.",
    }),
  };
}

async function hasAuthorizedProjectAccess(projectId: string, userId: string): Promise<boolean> {
  const db = getPrisma();
  const membership = await currentProjectMembership(projectId, userId);
  if (membership) return true;
  const activeMentor = await db.mentorRelationship.findFirst({
    where: { projectId, mentorUserId: userId, status: "ACTIVE" },
    select: { id: true },
  });
  return Boolean(activeMentor);
}

export async function deliverContributionsEmail(id: string) {
  const db = getPrisma();
  const notification = await db.notification.findUnique({ where: { id } });
  if (!notification?.userId || notification.emailStatus !== "PENDING") return;

  const [user, profile] = await Promise.all([
    db.user.findUnique({ where: { id: notification.userId } }),
    db.academicProfile.findUnique({
      where: { userId: notification.userId },
      select: { notificationLocale: true, mentorshipEmailEnabled: true },
    }),
  ]);
  const payload = payloadSchema.safeParse(notification.emailPayload);

  if (
    !payload.success
    || !user?.isActive
    || user.accountStatus !== "ACTIVE"
    || !user.emailVerifiedAt
    || profile?.mentorshipEmailEnabled === false
    || env.EMAIL_DELIVERY_MODE !== "smtp"
  ) {
    await db.notification.updateMany({ where: { id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  // Revalidate recipient authorization and project state before delayed delivery.
  const [authorized, project] = await Promise.all([
    hasAuthorizedProjectAccess(payload.data.projectId, user.id),
    db.project.findUnique({ where: { id: payload.data.projectId }, select: { title: true, status: true } }),
  ]);
  if (!authorized || !project || project.status === "ARCHIVED") {
    await db.notification.updateMany({ where: { id, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  const locale: MailLocale = profile?.notificationLocale === "en" ? "en" : "vi";
  const content = buildContributionMail({
    projectId: payload.data.projectId,
    projectTitle: project.title,
    entityId: payload.data.entityId,
    allocation: payload.data.allocation,
    evaluation: payload.data.evaluation,
    rawEvent: payload.data.event,
    version: payload.data.version,
    recipientName: user.fullName,
    locale,
    origin: webOrigin(),
  });

  const claim = await db.notification.updateMany({
    where: { id, emailStatus: "PENDING" },
    data: { emailStatus: "SENDING", emailClaimedAt: new Date() },
  });
  if (!claim.count) return;

  try {
    const delivered = await authMailService.sendContributions(user.email, content.subject, content);
    await db.notification.update({
      where: { id },
      data: { emailStatus: delivered ? "SENT" : "SKIPPED", emailSentAt: delivered ? new Date() : null },
    });
  } catch (error) {
    const classification = classifySmtpFailure(error);
    await db.notification.update({ where: { id }, data: { emailStatus: classification.outboxStatus } });
    logger.warn(
      { id, code: classification.errorCode, smtpCode: classification.smtpCode, retryable: classification.retryable },
      "Contribution email delivery failed",
    );
    if (classification.retryable) throw error;
  }
}
