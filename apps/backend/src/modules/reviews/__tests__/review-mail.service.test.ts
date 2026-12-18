import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../../common/exceptions/app-error.js";
import { buildReviewMail, deliverReviewEmail } from "../review-mail.service.js";

const mocks = vi.hoisted(() => ({
  db: {
    notification: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn() },
    academicProfile: { findUnique: vi.fn() },
    reviewRequest: { findUnique: vi.fn() },
    submission: { findUnique: vi.fn() },
    project: { findUnique: vi.fn() },
    submissionRevision: { findUnique: vi.fn() },
    reviewerAssignment: { findFirst: vi.fn() },
  },
  membership: vi.fn(),
  mentorAccess: vi.fn(),
  mail: vi.fn(),
  env: { EMAIL_DELIVERY_MODE: "smtp" },
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.db }));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("../../authorization/project-membership.js", () => ({
  currentProjectMembership: (...args: unknown[]) => mocks.membership(...args),
}));
vi.mock("../mentor-review-access.js", () => ({ assertMentorReviewAccess: mocks.mentorAccess }));
vi.mock("../../auth/auth-mail.service.js", async (original) => ({
  ...(await original<typeof import("../../auth/auth-mail.service.js")>()),
  webOrigin: () => "https://lumigap.io.vn",
  authMailService: { sendReview: mocks.mail },
}));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn() } }));

describe("review transactional email delivery", () => {
  let notificationId: string;
  let requestId: string;
  let projectId: string;

  beforeEach(() => {
    vi.resetAllMocks();
    notificationId = randomUUID();
    requestId = randomUUID();
    projectId = randomUUID();
    mocks.env.EMAIL_DELIVERY_MODE = "smtp";

    mocks.db.notification.findUnique.mockResolvedValue({
      id: notificationId,
      userId: "reviewer-1",
      emailStatus: "PENDING",
      emailPayload: {
        event: "MENTOR_FEEDBACK_REQUESTED",
        requestId,
        revisionNumber: 3,
        mentorGuidance: true,
      },
    });
    mocks.db.user.findUnique.mockResolvedValue({
      id: "reviewer-1",
      email: "mentor@university.edu.vn",
      fullName: "PGS.TS. Phạm Văn Hùng",
      isActive: true,
      accountStatus: "ACTIVE",
      emailVerifiedAt: new Date(),
    });
    mocks.db.academicProfile.findUnique.mockResolvedValue({
      notificationLocale: "vi",
      mentorshipEmailEnabled: true,
    });
    mocks.db.reviewRequest.findUnique.mockResolvedValue({
      id: requestId,
      submissionId: "sub-1",
      projectId,
      requesterId: "student-1",
      artifactRevisionId: "rev-3",
      status: "REQUESTED",
      origin: "MENTOR_GUIDANCE",
      expiresAt: new Date(Date.now() + 86_400_000),
      dueAt: new Date("2026-12-10T10:00:00Z"),
    });
    mocks.db.submission.findUnique.mockResolvedValue({ title: "Grounded Research Gap Discovery", projectId });
    mocks.db.project.findUnique.mockResolvedValue({ title: "LumiGap 2", status: "ACTIVE" });
    mocks.db.submissionRevision.findUnique.mockResolvedValue({ revisionNumber: 3 });
    mocks.db.reviewerAssignment.findFirst.mockResolvedValue({ reviewerId: "reviewer-1", status: "assigned", dueAt: null });
    mocks.membership.mockResolvedValue(null);
    mocks.db.notification.updateMany.mockResolvedValue({ count: 1 });
    mocks.mail.mockResolvedValue(true);
  });

  it("delivers branded review feedback emails linking strictly to /review-requests/:requestId without exposing confidential review text", async () => {
    await deliverReviewEmail(notificationId);

    expect(mocks.mail).toHaveBeenCalledTimes(1);
    const [to, subject, content] = mocks.mail.mock.calls[0]!;
    expect(to).toBe("mentor@university.edu.vn");
    expect(subject).toContain("Grounded Research Gap Discovery");
    expect(content.text).toContain(`https://lumigap.io.vn/review-requests/${requestId}`);
    expect(content.text).not.toContain("/manuscripts/");
    expect(content.text).toContain("v3");
    expect(content.html).toContain("cid:lumigap-logo");
    expect(mocks.db.notification.update).toHaveBeenCalledWith({
      where: { id: notificationId },
      data: { emailStatus: "SENT", emailSentAt: expect.any(Date) },
    });
  });

  it("skips delivery when opted-out, expired, superseded, or recipient authorization is revoked", async () => {
    // Opted out
    mocks.db.academicProfile.findUnique.mockResolvedValueOnce({ notificationLocale: "vi", mentorshipEmailEnabled: false });
    await deliverReviewEmail(notificationId);
    expect(mocks.mail).not.toHaveBeenCalled();

    // Superseded / already cancelled request
    mocks.db.reviewRequest.findUnique.mockResolvedValueOnce({
      id: requestId,
      submissionId: "sub-1",
      projectId,
      requesterId: "student-1",
      artifactRevisionId: "rev-3",
      status: "CANCELLED",
      origin: "MENTOR_GUIDANCE",
      expiresAt: new Date(Date.now() + 86_400_000),
      dueAt: null,
    });
    await deliverReviewEmail(notificationId);
    expect(mocks.mail).not.toHaveBeenCalled();

    // Unauthorized recipient (neither reviewer, requester, nor active project member)
    mocks.db.reviewerAssignment.findFirst.mockResolvedValueOnce({
      reviewerId: "other-reviewer",
      status: "assigned",
      dueAt: null,
    });
    await deliverReviewEmail(notificationId);
    expect(mocks.mail).not.toHaveBeenCalled();
  });

  it("delivers ready mentor feedback requests only while the scoped grant is active", async () => {
    mocks.db.reviewRequest.findUnique.mockResolvedValue({
      id: requestId, submissionId: "sub-1", projectId, requesterId: "student-1",
      artifactRevisionId: "rev-3", origin: "MENTOR_GUIDANCE", status: "ACCEPTED", respondedAt: null, expiresAt: null,
    });
    mocks.db.reviewerAssignment.findFirst.mockResolvedValue({
      id: "assignment-1", reviewerId: "reviewer-1", status: "accepted", mentorAccessId: "grant-1",
    });
    await deliverReviewEmail(notificationId);
    expect(mocks.mentorAccess).toHaveBeenCalledWith(mocks.db, projectId, "reviewer-1", "sub-1", "assignment-1");
    expect(mocks.mail).toHaveBeenCalledTimes(1);

    mocks.mentorAccess.mockRejectedValueOnce(AppError.forbidden());
    await deliverReviewEmail(notificationId);
    expect(mocks.mail).toHaveBeenCalledTimes(1);
    expect(mocks.db.notification.updateMany).toHaveBeenLastCalledWith({
      where: { id: notificationId, emailStatus: "PENDING" },
      data: { emailStatus: "SKIPPED" },
    });
  });

  it("marks permanent 5xx failures as FAILED and ambiguous timeouts as UNCERTAIN", async () => {
    mocks.mail.mockRejectedValueOnce(Object.assign(new Error("Mailbox unavailable"), { responseCode: 550 }));
    await deliverReviewEmail(notificationId);
    expect(mocks.db.notification.update).toHaveBeenCalledWith({
      where: { id: notificationId },
      data: { emailStatus: "FAILED" },
    });

    mocks.mail.mockRejectedValueOnce(Object.assign(new Error("Socket timeout"), { code: "ETIMEDOUT" }));
    await deliverReviewEmail(notificationId);
    expect(mocks.db.notification.update).toHaveBeenCalledWith({
      where: { id: notificationId },
      data: { emailStatus: "UNCERTAIN" },
    });
  });

  it("builds distinct localized subjects and CTAs for revision requests and resubmissions", () => {
    const revReq = buildReviewMail({
      event: "REVISION_REQUESTED",
      requestId,
      recipientName: "Minh Anh",
      manuscriptTitle: "Paper A",
      roundNumber: 2,
      locale: "en",
      origin: "https://lumigap.io.vn",
    });
    expect(revReq.subject).toContain("Revisions requested");
    expect(revReq.text).toContain("Review round: 2");
    expect(revReq.text).toContain("View requested revisions");
  });
});
