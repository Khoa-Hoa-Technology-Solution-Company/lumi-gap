import { beforeEach, describe, expect, it, vi } from "vitest";
import { paperService } from "../paper.service.js";

const uploaderId = "00000000-0000-4000-8000-0000000000c1";
const requesterId = "00000000-0000-4000-8000-0000000000c2";
const paperId = "00000000-0000-4000-8000-0000000000d1";

const mocks = vi.hoisted(() => ({
  paperFindUnique: vi.fn(),
  paperUpdate: vi.fn(),
  paperDelete: vi.fn(),
  deletePdf: vi.fn(),
  applyUploadCreditReward: vi.fn(),
  clawbackUploadReward: vi.fn(),
  syncUserPoints: vi.fn(),
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => ({
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        fullName: "Researcher",
        role: "student",
      }),
      findMany: async () => [],
    },
    paper: {
      findUnique: mocks.paperFindUnique,
      update: mocks.paperUpdate,
      delete: mocks.paperDelete,
    },
    paperAuthor: { findMany: async () => [] },
    paperKeyword: { findMany: async () => [] },
    paperTopic: { findMany: async () => [] },
    journal: { findMany: async () => [] },
  }),
}));

vi.mock("../../auth/points.service.js", () => ({
  APPROVED_STATUSES: ["not-downloaded", "downloaded"],
  applyUploadCreditReward: mocks.applyUploadCreditReward,
  clawbackUploadReward: mocks.clawbackUploadReward,
  syncUserPoints: mocks.syncUserPoints,
}));
vi.mock("../../credits/credit.service.js", () => ({ creditService: { refundCreditsOnce: vi.fn() } }));
vi.mock("../../notifications/notification.service.js", () => ({ notificationService: { create: vi.fn() } }));
vi.mock("../../../infrastructure/pdf-storage.service.js", () => ({ pdfStorageService: { deletePdf: mocks.deletePdf } }));

function makePaper(overrides: Record<string, unknown> = {}) {
  return {
    id: paperId,
    legacyMongoId: null,
    doi: "10.1000/reward-test",
    title: "Reward Test Paper",
    abstractText: "Abstract",
    publicationYear: 2026,
    journalId: null,
    requestedById: requesterId,
    uploadedById: uploaderId,
    uploadedAt: new Date("2026-12-30T00:00:00Z"),
    uploadRewardedAt: null,
    uploadCreditReward: 90,
    qualityTier: 2,
    pdfPath: "uploads/test.pdf",
    paperStatus: "pending",
    dataStatus: "draft",
    referencedWorks: [],
    relatedWorks: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.applyUploadCreditReward.mockResolvedValue(undefined);
  mocks.clawbackUploadReward.mockResolvedValue(undefined);
  mocks.syncUserPoints.mockResolvedValue(0);
});

describe("paperService PDF approval reward & clawback hooks", () => {
  it("applies upload reward when admin approves a pending PDF to not-downloaded", async () => {
    const pending = makePaper({ paperStatus: "pending" });
    const approved = makePaper({ paperStatus: "not-downloaded", dataStatus: "active" });
    mocks.paperFindUnique.mockResolvedValueOnce(pending).mockResolvedValueOnce(approved);
    mocks.paperUpdate.mockResolvedValue(approved);

    await paperService.updateStatus(paperId, "not-downloaded");

    expect(mocks.applyUploadCreditReward).toHaveBeenCalledWith(approved);
    expect(mocks.clawbackUploadReward).not.toHaveBeenCalled();
  });

  it("claws back upload reward when admin revokes an already rewarded paper", async () => {
    const rewarded = makePaper({
      paperStatus: "not-downloaded",
      dataStatus: "active",
      uploadRewardedAt: new Date("2026-12-30T01:00:00Z"),
    });
    const rejected = makePaper({ paperStatus: "rejected", dataStatus: "low-quality", uploadRewardedAt: null });
    mocks.paperFindUnique.mockResolvedValueOnce(rewarded).mockResolvedValueOnce(rejected);
    mocks.paperUpdate.mockResolvedValue(rejected);

    await paperService.updateStatus(paperId, "rejected", "Invalid PDF");

    expect(mocks.clawbackUploadReward).toHaveBeenCalledWith(rewarded);
    expect(mocks.applyUploadCreditReward).not.toHaveBeenCalled();
  });

  it("applies upload reward when requester accepts an uploaded PDF", async () => {
    const waiting = makePaper({ paperStatus: "pending-requester-acceptance" });
    const accepted = makePaper({ paperStatus: "downloaded", dataStatus: "active" });
    mocks.paperFindUnique.mockResolvedValueOnce(waiting).mockResolvedValueOnce(accepted);
    mocks.paperUpdate.mockResolvedValue(accepted);

    await paperService.acceptPdf(paperId, requesterId);

    expect(mocks.applyUploadCreditReward).toHaveBeenCalledWith(accepted);
  });

  it("claws back reward and syncs points when admin deletes a rewarded PDF", async () => {
    const rewarded = makePaper({
      paperStatus: "downloaded",
      dataStatus: "active",
      uploadRewardedAt: new Date("2026-12-30T01:00:00Z"),
    });
    const cleared = makePaper({
      pdfPath: null,
      uploadedById: null,
      uploadedAt: null,
      paperStatus: "not-downloaded",
      uploadRewardedAt: null,
    });
    mocks.paperFindUnique.mockResolvedValue(rewarded);
    mocks.paperUpdate.mockResolvedValue(cleared);

    await paperService.deletePaperPdf(paperId);

    expect(mocks.clawbackUploadReward).toHaveBeenCalledWith(rewarded);
    expect(mocks.deletePdf).toHaveBeenCalledWith("uploads/test.pdf");
    expect(mocks.syncUserPoints).toHaveBeenCalledWith(uploaderId);
  });
});
