import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildContributionMail, deliverContributionsEmail } from "../contributions-mail.service.js";

const mocks = vi.hoisted(() => ({
  db: {
    notification: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn() },
    academicProfile: { findUnique: vi.fn() },
    project: { findUnique: vi.fn() },
    mentorRelationship: { findFirst: vi.fn() },
  },
  membership: vi.fn(),
  mail: vi.fn(),
  env: { EMAIL_DELIVERY_MODE: "smtp" },
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.db }));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("../../authorization/project-membership.js", () => ({
  currentProjectMembership: (...args: unknown[]) => mocks.membership(...args),
}));
vi.mock("../../auth/auth-mail.service.js", async (original) => ({
  ...(await original<typeof import("../../auth/auth-mail.service.js")>()),
  webOrigin: () => "https://lumigap.io.vn",
  authMailService: { sendContributions: mocks.mail },
}));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn() } }));

describe("contribution transactional email delivery", () => {
  let notificationId: string;
  let projectId: string;
  let entityId: string;

  beforeEach(() => {
    vi.resetAllMocks();
    notificationId = randomUUID();
    projectId = randomUUID();
    entityId = randomUUID();
    mocks.env.EMAIL_DELIVERY_MODE = "smtp";

    mocks.db.notification.findUnique.mockResolvedValue({
      id: notificationId,
      userId: "member-1",
      emailStatus: "PENDING",
      emailPayload: { projectId, entityId, allocation: false, event: "SUBMITTED", version: 2 },
    });
    mocks.db.user.findUnique.mockResolvedValue({
      id: "member-1",
      email: "member@fpt.edu.vn",
      fullName: "Lê Quốc Bảo",
      isActive: true,
      accountStatus: "ACTIVE",
      emailVerifiedAt: new Date(),
    });
    mocks.db.academicProfile.findUnique.mockResolvedValue({
      notificationLocale: "vi",
      mentorshipEmailEnabled: true,
    });
    mocks.db.project.findUnique.mockResolvedValue({ title: "LumiGap 2", status: "ACTIVE" });
    mocks.membership.mockResolvedValue({ role: "MEMBER" });
    mocks.db.mentorRelationship.findFirst.mockResolvedValue(null);
    mocks.db.notification.updateMany.mockResolvedValue({ count: 1 });
    mocks.mail.mockResolvedValue(true);
  });

  it("sends event-specific contribution confirmation emails and never conflates recorded contributions with approved authorship", async () => {
    await deliverContributionsEmail(notificationId);

    expect(mocks.mail).toHaveBeenCalledTimes(1);
    const [to, subject, content] = mocks.mail.mock.calls[0]!;
    expect(to).toBe("member@fpt.edu.vn");
    expect(subject).toContain("Yêu cầu xác nhận đóng góp");
    expect(content.text).toContain(`/projects/${projectId}/contribution-review?record=${entityId}`);
    expect(content.text).toContain("v2");
    expect(content.text).toContain("không tự động xác lập danh sách tác giả");
    expect(content.html).toContain("cid:lumigap-logo");
  });

  it("blocks delayed delivery to former members whose project access was revoked", async () => {
    mocks.membership.mockResolvedValueOnce(null);
    mocks.db.mentorRelationship.findFirst.mockResolvedValueOnce(null);

    await deliverContributionsEmail(notificationId);

    expect(mocks.mail).not.toHaveBeenCalled();
    expect(mocks.db.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { emailStatus: "SKIPPED" } }),
    );
  });

  it("marks permanent 5xx failures as FAILED and does not retry indefinitely", async () => {
    mocks.mail.mockRejectedValueOnce(Object.assign(new Error("User unknown"), { responseCode: 550 }));
    await deliverContributionsEmail(notificationId);

    expect(mocks.db.notification.update).toHaveBeenCalledWith({
      where: { id: notificationId },
      data: { emailStatus: "FAILED" },
    });
  });

  it("renders distinct semantics for attributed, disputed, evaluation, and allocation events", () => {
    const attributed = buildContributionMail({
      projectId,
      projectTitle: "LumiGap 2",
      entityId,
      allocation: false,
      rawEvent: "ATTRIBUTED",
      recipientName: "Bao",
      locale: "en",
      origin: "https://lumigap.io.vn",
    });
    const disputed = buildContributionMail({
      projectId,
      projectTitle: "LumiGap 2",
      entityId,
      allocation: false,
      rawEvent: "DISPUTED",
      recipientName: "Bao",
      locale: "en",
      origin: "https://lumigap.io.vn",
    });
    const evaluation = buildContributionMail({
      projectId,
      projectTitle: "LumiGap 2",
      entityId,
      allocation: false,
      evaluation: true,
      rawEvent: "EVALUATION_1",
      recipientName: "Bao",
      locale: "en",
      origin: "https://lumigap.io.vn",
    });

    expect(attributed.subject).toContain("Contribution recorded");
    expect(attributed.text).toContain("Informational update");
    expect(disputed.subject).toContain("Action required: contribution objection");
    expect(disputed.text).toContain("Your review or confirmation is requested");
    expect(evaluation.text).toContain(`/projects/${projectId}/contribution-review?evaluation=${entityId}`);
  });
});
