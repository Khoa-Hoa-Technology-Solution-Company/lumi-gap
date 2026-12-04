import { z } from "zod";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { authMailService, buildBrandedMail, webOrigin } from "../auth/auth-mail.service.js";
import { currentProjectMembership } from "../authorization/project-membership.js";
import { assertMentorReviewAccess } from "./mentor-review-access.js";
import { emailUrls } from "../../infrastructure/mail/email-url.js";
import {
  classifySmtpFailure,
  formatEmailDate,
  type MailLocale,
} from "../../infrastructure/mail/transactional-mail.js";

export const REVIEW_EMAIL_EVENTS = [
  "REVIEW_REQUESTED",
  "MENTOR_FEEDBACK_REQUESTED",
  "REVIEW_REQUEST_ACCEPTED",
  "REVIEW_REQUEST_DECLINED",
  "REVIEW_SUBMITTED",
  "REVISION_REQUESTED",
  "REVISION_RESUBMITTED",
  "REVIEW_REVISION_VERIFIED",
] as const;

export type ReviewEmailEvent = typeof REVIEW_EMAIL_EVENTS[number];

const payloadSchema = z.object({
  event: z.enum(REVIEW_EMAIL_EVENTS),
  requestId: z.string().uuid(),
  revisionNumber: z.number().int().positive().optional(),
  roundNumber: z.number().int().positive().optional(),
  mentorGuidance: z.boolean().optional(),
}).strict();

export interface BuildReviewMailInput {
  event: ReviewEmailEvent;
  requestId: string;
  recipientName: string;
  manuscriptTitle: string;
  projectTitle?: string;
  revisionNumber?: number;
  roundNumber?: number;
  dueAt?: Date | null;
  mentorGuidance?: boolean;
  locale: MailLocale;
  origin: string;
}

/**
 * Renders branded academic review & mentor manuscript feedback notifications.
 * Confidentiality invariants:
 * - Never includes confidential review prose, rubric scores, or unpublished manuscript text.
 * - Never exposes anonymous reviewer identity.
 * - Links strictly to /review-requests/:requestId (never to an unrestricted live manuscript editor).
 */
export function buildReviewMail(input: BuildReviewMailInput): { subject: string; text: string; html: string } {
  const vi = input.locale === "vi";
  const url = emailUrls.reviewRequest(input.requestId, input.origin);
  const title = input.manuscriptTitle.trim() || (vi ? "Bản thảo nghiên cứu" : "Research manuscript");
  const dueText = input.dueAt ? formatEmailDate(input.dueAt, input.locale) : undefined;

  const copy: Record<
    ReviewEmailEvent,
    {
      eyebrow: [string, string];
      subject: [string, string];
      body: [string, string];
      cta: [string, string];
    }
  > = {
    REVIEW_REQUESTED: {
      eyebrow: ["Academic peer review", "Phản biện học thuật"],
      subject: [
        `Academic review request: ${title} — LumiGap`,
        `Yêu cầu phản biện học thuật: ${title} — LumiGap`,
      ],
      body: [
        `You have received an academic review request for “${title}”. Sign in to LumiGap to review the scope and decide whether to accept or decline this assignment.`,
        `Bạn vừa nhận được một yêu cầu phản biện học thuật cho bản thảo “${title}”. Vui lòng đăng nhập LumiGap để xem phạm vi phản biện và quyết định chấp nhận hoặc từ chối.`,
      ],
      cta: ["Review request details", "Xem yêu cầu phản biện"],
    },
    MENTOR_FEEDBACK_REQUESTED: {
      eyebrow: ["Mentor manuscript feedback", "Góp ý bản thảo từ giảng viên"],
      subject: [
        `Manuscript feedback requested: ${title} — LumiGap`,
        `Nhóm gửi yêu cầu góp ý bản thảo: ${title} — LumiGap`,
      ],
      body: [
        `A research team you mentor requested structured feedback on a saved snapshot of “${title}”. Open the review request on LumiGap to view the exact snapshot and share your guidance.`,
        `Nhóm nghiên cứu bạn đang hướng dẫn vừa gửi yêu cầu góp ý cho một phiên bản đã lưu của bản thảo “${title}”. Vui lòng mở yêu cầu trên LumiGap để xem đúng phiên bản bản thảo và gửi góp ý.`,
      ],
      cta: ["Open feedback request", "Mở yêu cầu góp ý"],
    },
    REVIEW_REQUEST_ACCEPTED: {
      eyebrow: ["Academic peer review", "Phản biện học thuật"],
      subject: [
        `Review request accepted: ${title} — LumiGap`,
        `Yêu cầu phản biện đã được chấp nhận: ${title} — LumiGap`,
      ],
      body: [
        `Your review request for “${title}” has been accepted. You will be notified once feedback is submitted.`,
        `Yêu cầu phản biện cho bản thảo “${title}” đã được chấp nhận. Bạn sẽ nhận thông báo ngay khi góp ý hoặc kết quả phản biện được gửi.`,
      ],
      cta: ["View review status", "Xem trạng thái phản biện"],
    },
    REVIEW_REQUEST_DECLINED: {
      eyebrow: ["Academic peer review", "Phản biện học thuật"],
      subject: [
        `Update on review request: ${title} — LumiGap`,
        `Cập nhật yêu cầu phản biện: ${title} — LumiGap`,
      ],
      body: [
        `The reviewer declined or withdrew from the review request for “${title}”. Sign in to LumiGap to view the status and invite another eligible reviewer if needed.`,
        `Người phản biện đã từ chối hoặc rút khỏi yêu cầu phản biện cho bản thảo “${title}”. Vui lòng đăng nhập LumiGap để xem trạng thái và mời người phản biện khác nếu cần.`,
      ],
      cta: ["View review request", "Xem yêu cầu phản biện"],
    },
    REVIEW_SUBMITTED: {
      eyebrow: ["Academic review feedback", "Kết quả phản biện học thuật"],
      subject: [
        `Review feedback submitted: ${title} — LumiGap`,
        `Đã có phản hồi phản biện cho: ${title} — LumiGap`,
      ],
      body: [
        `Review feedback for “${title}” has been submitted on LumiGap. Sign in to read the full evaluation and comments inside your authorized workspace.`,
        `Phản hồi phản biện cho bản thảo “${title}” đã được gửi trên LumiGap. Vui lòng đăng nhập để xem toàn bộ nhận xét và đánh giá trong không gian được cấp quyền.`,
      ],
      cta: ["Read review feedback", "Xem phản hồi phản biện"],
    },
    REVISION_REQUESTED: {
      eyebrow: ["Revision requested", "Yêu cầu chỉnh sửa bản thảo"],
      subject: [
        `Revisions requested for ${title} — LumiGap`,
        `Yêu cầu chỉnh sửa bản thảo: ${title} — LumiGap`,
      ],
      body: [
        `Revisions have been requested for “${title}”. Sign in to LumiGap to review the required points and prepare your revised manuscript snapshot.`,
        `Bản thảo “${title}” có các điểm cần chỉnh sửa sau vòng phản biện. Vui lòng đăng nhập LumiGap để xem chi tiết nhận xét và chuẩn bị phiên bản bản thảo chỉnh sửa.`,
      ],
      cta: ["View requested revisions", "Xem yêu cầu chỉnh sửa"],
    },
    REVISION_RESUBMITTED: {
      eyebrow: ["Revised manuscript submitted", "Đã nộp bản thảo chỉnh sửa"],
      subject: [
        `Revised manuscript ready for review: ${title} — LumiGap`,
        `Bản thảo chỉnh sửa đã sẵn sàng phản biện: ${title} — LumiGap`,
      ],
      body: [
        `A revised version of “${title}” has been submitted for your review. Open the review request on LumiGap to inspect the updated revision and responses.`,
        `Một phiên bản chỉnh sửa mới của bản thảo “${title}” đã được nộp để bạn xem xét lại. Vui lòng mở yêu cầu trên LumiGap để đối chiếu thay đổi và phản hồi.`,
      ],
      cta: ["Review revised manuscript", "Xem bản thảo chỉnh sửa"],
    },
    REVIEW_REVISION_VERIFIED: {
      eyebrow: ["Revision verification", "Xác nhận chỉnh sửa bản thảo"],
      subject: [
        `Revision response updated: ${title} — LumiGap`,
        `Cập nhật xác nhận chỉnh sửa: ${title} — LumiGap`,
      ],
      body: [
        `A reviewer updated the verification status of your revision response for “${title}”. Sign in to view the decision in your review history.`,
        `Giảng viên/người phản biện đã cập nhật kết quả xác nhận đối với nội dung chỉnh sửa của bản thảo “${title}”. Đăng nhập LumiGap để xem chi tiết trong lịch sử phản biện.`,
      ],
      cta: ["View review history", "Xem lịch sử phản biện"],
    },
  };

  const idx = vi ? 1 : 0;
  const spec = copy[input.event];

  const contextRows: Array<{ label: string; value: string }> = [
    { label: vi ? "Bản thảo" : "Manuscript", value: title },
    ...(input.projectTitle ? [{ label: vi ? "Dự án" : "Project", value: input.projectTitle }] : []),
    ...(input.revisionNumber ? [{ label: vi ? "Phiên bản" : "Revision", value: `v${input.revisionNumber}` }] : []),
    ...(input.roundNumber ? [{ label: vi ? "Vòng phản biện" : "Review round", value: String(input.roundNumber) }] : []),
    ...(dueText ? [{ label: vi ? "Hạn phản hồi" : "Due date", value: dueText }] : []),
  ];

  const confidentialityNotice = vi
    ? "Để bảo mật học thuật và ẩn danh phản biện, toàn văn bản thảo và nhận xét chi tiết chỉ hiển thị sau khi đăng nhập vào LumiGap."
    : "To protect academic confidentiality and reviewer anonymity, manuscript contents and detailed comments are viewable only after signing in to LumiGap.";

  return {
    subject: spec.subject[idx],
    ...buildBrandedMail({
      locale: input.locale,
      kind: "notification",
      eyebrow: spec.eyebrow[idx],
      subject: spec.subject[idx],
      greeting: vi ? `Xin chào ${input.recipientName},` : `Hi ${input.recipientName},`,
      paragraphs: [spec.body[idx]],
      contextRows,
      cta: spec.cta[idx],
      url,
      notice: { text: confidentialityNotice },
      footer: vi
        ? "Email tự động từ LumiGap. Bạn có thể quản lý tùy chọn nhận email trong cài đặt Hỗ trợ học thuật."
        : "Automated email from LumiGap. Manage notification email preferences in Academic Support settings.",
    }),
  };
}

export async function deliverReviewEmail(notificationId: string): Promise<void> {
  const db = getPrisma();
  const notification = await db.notification.findUnique({ where: { id: notificationId } });
  if (!notification?.userId || notification.emailStatus !== "PENDING") return;

  const parsed = payloadSchema.safeParse(notification.emailPayload);
  const [user, profile] = await Promise.all([
    db.user.findUnique({ where: { id: notification.userId } }),
    db.academicProfile.findUnique({
      where: { userId: notification.userId },
      select: { notificationLocale: true, mentorshipEmailEnabled: true },
    }),
  ]);

  if (
    !parsed.success
    || !user?.isActive
    || user.accountStatus !== "ACTIVE"
    || !user.emailVerifiedAt
    || profile?.mentorshipEmailEnabled === false
    || env.EMAIL_DELIVERY_MODE !== "smtp"
  ) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  const request = await db.reviewRequest.findUnique({ where: { id: parsed.data.requestId } });
  if (!request) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  const [submission, project, artifactRevision, assignment] = await Promise.all([
    db.submission.findUnique({ where: { id: request.submissionId }, select: { title: true, projectId: true } }),
    db.project.findUnique({ where: { id: request.projectId }, select: { title: true, status: true } }),
    request.artifactRevisionId
      ? db.submissionRevision.findUnique({ where: { id: request.artifactRevisionId }, select: { revisionNumber: true } })
      : Promise.resolve(null),
    db.reviewerAssignment.findFirst({
      where: { reviewRequestId: request.id },
      select: { id: true, reviewerId: true, status: true, dueAt: true, mentorAccessId: true },
    }),
  ]);

  if (!submission || !project || project.status === "ARCHIVED") {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  // Do not send stale action requests if the review request has already expired, been cancelled, or been superseded.
  const isInitialRequestEvent =
    parsed.data.event === "REVIEW_REQUESTED" || parsed.data.event === "MENTOR_FEEDBACK_REQUESTED";
  const isReadyMentorDelivery = parsed.data.event === "MENTOR_FEEDBACK_REQUESTED"
    && request.origin === "MENTOR_GUIDANCE" && request.status === "ACCEPTED" && !request.respondedAt
    && assignment?.status === "accepted" && Boolean(assignment.mentorAccessId);
  const isPendingInvitation = request.status === "REQUESTED" && (!request.expiresAt || request.expiresAt > new Date());
  if (
    isInitialRequestEvent
    && !isPendingInvitation && !isReadyMentorDelivery
  ) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }
  if (
    parsed.data.event === "REVISION_RESUBMITTED"
    && ["CANCELLED", "DECLINED", "EXPIRED"].includes(request.status)
  ) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  // Revalidate recipient authorization before delayed delivery.
  const isAssignedReviewer = assignment?.reviewerId === user.id;
  if (parsed.data.event === "MENTOR_FEEDBACK_REQUESTED" && assignment?.mentorAccessId) {
    try {
      if (!isAssignedReviewer) throw AppError.forbidden();
      await assertMentorReviewAccess(db, request.projectId, user.id, request.submissionId, assignment.id);
    } catch (error) {
      if (!(error instanceof AppError) || ![403, 404].includes(error.statusCode)) throw error;
      await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
      return;
    }
  }
  const isRequester = request.requesterId === user.id;
  const isProjectMember = Boolean(await currentProjectMembership(request.projectId, user.id));
  if (!isAssignedReviewer && !isRequester && !isProjectMember) {
    await db.notification.updateMany({ where: { id: notificationId, emailStatus: "PENDING" }, data: { emailStatus: "SKIPPED" } });
    return;
  }

  const locale: MailLocale = profile?.notificationLocale === "en" ? "en" : "vi";
  const content = buildReviewMail({
    event: parsed.data.event,
    requestId: request.id,
    recipientName: user.fullName,
    manuscriptTitle: submission.title,
    projectTitle: isProjectMember || request.origin === "MENTOR_GUIDANCE" ? project.title : undefined,
    revisionNumber: parsed.data.revisionNumber ?? artifactRevision?.revisionNumber ?? undefined,
    roundNumber: parsed.data.roundNumber,
    dueAt: request.dueAt ?? assignment?.dueAt ?? null,
    mentorGuidance: parsed.data.mentorGuidance ?? request.origin === "MENTOR_GUIDANCE",
    locale,
    origin: webOrigin(),
  });

  const claim = await db.notification.updateMany({
    where: { id: notificationId, emailStatus: "PENDING" },
    data: { emailStatus: "SENDING", emailClaimedAt: new Date() },
  });
  if (!claim.count) return;

  try {
    const delivered = await authMailService.sendReview(user.email, content.subject, content);
    await db.notification.update({
      where: { id: notificationId },
      data: { emailStatus: delivered ? "SENT" : "SKIPPED", emailSentAt: delivered ? new Date() : null },
    });
  } catch (error) {
    const classification = classifySmtpFailure(error);
    await db.notification.update({ where: { id: notificationId }, data: { emailStatus: classification.outboxStatus } });
    logger.warn(
      { notificationId, code: classification.errorCode, smtpCode: classification.smtpCode, retryable: classification.retryable },
      "Review email delivery failed",
    );
    if (classification.retryable) throw error;
  }
}
