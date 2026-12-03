import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificationService } from "../notification.service.js";
import { notificationText } from "../notification-messages.js";

const mocks = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn() },
    reviewRequest: { findUnique: vi.fn() },
    academicProfile: { findUnique: vi.fn() },
    notification: { create: vi.fn(), upsert: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    deviceToken: { updateMany: vi.fn(), upsert: vi.fn() },
  },
  push: vi.fn(),
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.db }));
vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: mocks.push } }));

const userId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const profileId = "33333333-3333-4333-8333-333333333333";
const notificationId = "44444444-4444-4444-8444-444444444444";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.user.findUnique.mockResolvedValue({ id: userId, legacyMongoId: null });
});

describe("notification targets after academic workflow merge", () => {
  it("resolves a new review request in its transaction and waits for commit before dispatch", async () => {
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: userId, legacyMongoId: null }) },
      reviewRequest: { findUnique: vi.fn().mockResolvedValue({ id: requestId }) },
      notification: { create: vi.fn().mockResolvedValue({ id: notificationId, legacyMongoId: null, userId }) },
    };
    await notificationService.create({ userId, ...notificationText("reviews.request_accepted", { actor: "Dr. Lan" }), type: "REVIEW_REQUEST_ACCEPTED", targetKind: "review_request", targetId: requestId }, tx as never);
    expect(tx.reviewRequest.findUnique).toHaveBeenCalledWith({ where: { id: requestId }, select: { id: true } });
    expect(tx.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId, targetKind: "review_request", targetUuid: requestId, targetLegacyMongoId: null }) });
    expect(mocks.db.user.findUnique).not.toHaveBeenCalled();
    expect(mocks.db.reviewRequest.findUnique).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("preserves the original Lecturer delivery event when the same event key is submitted again", async () => {
    const original = { id: notificationId, legacyMongoId: null, userId, emailStatus: "SENT" };
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: userId, legacyMongoId: null }) },
      academicProfile: { findUnique: vi.fn().mockResolvedValue({ id: profileId, legacyMongoId: null }) },
      notification: { create: vi.fn(), upsert: vi.fn().mockResolvedValue(original) },
    };
    const eventKey = `lecturer:${requestId}:submitted`;
    const result = await notificationService.create({ userId, ...notificationText("lecturer.submitted"), type: "LECTURER_VERIFICATION_SUBMITTED", targetKind: "academic_profile", targetId: profileId, eventKey, emailStatus: "PENDING", emailPayload: { requestId } }, tx as never);
    expect(result).toBe(original);
    expect(tx.notification.upsert).toHaveBeenCalledWith({ where: { eventKey }, create: expect.objectContaining({ targetUuid: profileId, emailPayload: { requestId }, emailStatus: "PENDING" }), update: {} });
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("lists both workflows with their destinations while keeping private email payloads out of the response", async () => {
    const base = { id: notificationId, legacyMongoId: null, title: "Update", message: "Review status changed.", userId, role: null, paperId: null, targetLegacyMongoId: null, isRead: false, createdAt: new Date() };
    mocks.db.notification.findMany.mockResolvedValue([
      { ...base, type: "LECTURER_VERIFICATION_MORE_INFO_REQUIRED", targetKind: "academic_profile", targetUuid: profileId, emailPayload: { requestId, applicantMessage: "Private feedback", storageKey: "Private file" } },
      { ...base, type: "REVIEW_SUBMITTED", targetKind: "review_request", targetUuid: requestId, emailPayload: { requestId } },
    ]);
    const rows = await notificationService.list(userId, "user");
    expect(rows[0]).toMatchObject({ verificationRequestId: requestId, targetId: profileId });
    expect(rows[1]).toMatchObject({ targetKind: "review_request", targetId: requestId });
    expect(rows[1].verificationRequestId).toBeUndefined();
    expect(JSON.stringify(rows)).not.toMatch(/Private feedback|Private file|emailPayload/);
  });
});

describe("mentor guidance notification destinations", () => {
  it("retains guidance references without exposing private email payloads", async () => {
    mocks.db.notification.findMany.mockResolvedValue([{
      id: notificationId, legacyMongoId: null, type: "MENTOR_GUIDANCE_UPDATED", role: null,
      emailPayload: { accessId: requestId, feedbackId: profileId, privateNote: "Private guidance text" },
    }]);
    const rows = await notificationService.list(userId, "user");
    expect(rows[0]).toMatchObject({ mentorAccessId: requestId, mentorFeedbackId: profileId });
    expect(JSON.stringify(rows)).not.toMatch(/emailPayload|Private guidance text/);
  });
});

describe("unregisterDeviceToken", () => {
  it("disables only the caller's active token", async () => {
    mocks.db.deviceToken.updateMany.mockResolvedValue({ count: 1 });
    await expect(notificationService.unregisterDeviceToken(userId, "fcm-token-1234567890")).resolves.toBe(true);
    expect(mocks.db.deviceToken.updateMany).toHaveBeenCalledWith({
      where: { token: "fcm-token-1234567890", userId, disabledAt: null },
      data: { disabledAt: expect.any(Date) },
    });
  });

  it("is harmless for a token already off or owned by someone else", async () => {
    mocks.db.deviceToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(notificationService.unregisterDeviceToken(userId, "fcm-token-1234567890")).resolves.toBe(false);
  });

  it("does nothing for an unknown user", async () => {
    mocks.db.user.findUnique.mockResolvedValue(null);
    await expect(notificationService.unregisterDeviceToken(userId, "fcm-token-1234567890")).resolves.toBe(false);
    expect(mocks.db.deviceToken.updateMany).not.toHaveBeenCalled();
  });
});

describe("notification text in the reader's language", () => {
  it("stores the catalog key, its params and the English text", async () => {
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: userId, legacyMongoId: null }) },
      notification: { create: vi.fn().mockResolvedValue({ id: notificationId, legacyMongoId: null, userId }) },
    };
    await notificationService.create({ userId, ...notificationText("reviews.requested", { actor: "Dr. Lan", title: "Graph RAG" }), type: "REVIEW_REQUESTED" }, tx as never);
    expect(tx.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      messageKey: "reviews.requested",
      messageParams: { actor: "Dr. Lan", title: "Graph RAG" },
      title: "New academic review request",
      message: "Dr. Lan invited you to review “Graph RAG”.",
    }) });
  });

  it("lists keyed rows in the requested language and older rows as stored", async () => {
    const base = { legacyMongoId: null, userId, role: null, paperId: null, targetKind: null, targetLegacyMongoId: null, targetUuid: null, emailPayload: null, isRead: false, createdAt: new Date() };
    mocks.db.notification.findMany.mockResolvedValue([
      { ...base, id: notificationId, type: "REVIEW_REQUESTED", ...notificationText("reviews.requested", { actor: "Dr. Lan", title: "Graph RAG" }) },
      { ...base, id: requestId, type: "paper_submission", title: "Old English title", message: "Old English message", messageKey: null, messageParams: null },
    ]);
    const vi = await notificationService.list(userId, "user", "vi");
    expect(vi[0]).toMatchObject({ title: "Yêu cầu phản biện học thuật mới", message: "Dr. Lan mời bạn phản biện “Graph RAG”." });
    expect(vi[1]).toMatchObject({ title: "Old English title", message: "Old English message" });
    expect(JSON.stringify(vi)).not.toMatch(/messageKey|messageParams/);
    const en = await notificationService.list(userId, "user");
    expect(en[0]).toMatchObject({ title: "New academic review request" });
  });
});

describe("registerDeviceToken", () => {
  beforeEach(() => mocks.db.deviceToken.upsert.mockResolvedValue({ id: notificationId }));

  it("stores the app language with the token", async () => {
    await notificationService.registerDeviceToken(userId, { token: "fcm-token-1234567890", platform: "android", locale: "vi" });
    expect(mocks.db.deviceToken.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ locale: "vi" }),
      update: expect.objectContaining({ locale: "vi", disabledAt: null }),
    }));
  });

  it("keeps a stored language when an older app build registers without one", async () => {
    await notificationService.registerDeviceToken(userId, { token: "fcm-token-1234567890", platform: "android" });
    const call = mocks.db.deviceToken.upsert.mock.calls[0]![0] as { create: object; update: object };
    expect(call.update).not.toHaveProperty("locale");
    expect(call.create).not.toHaveProperty("locale");
  });
});
