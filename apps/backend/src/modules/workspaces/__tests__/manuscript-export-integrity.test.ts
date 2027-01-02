import { describe, it, expect, vi, beforeEach } from "vitest";
import { PDFDocument } from "pdf-lib";

const mockReadManuscriptAttribution = vi.fn();
const mockGetPrisma = vi.fn();
const mockNotificationCreate = vi.fn();

vi.mock("../manuscript-attribution.service.js", () => ({
  readManuscriptAttribution: (...args: unknown[]) => mockReadManuscriptAttribution(...args),
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => mockGetPrisma(),
}));

vi.mock("../../notifications/notification.service.js", () => ({
  notificationService: {
    create: (...args: unknown[]) => mockNotificationCreate(...args),
  },
}));

import {
  evaluateManuscriptExportIntegrity,
  stampUnverifiedDraftPdf,
  notifyUnverifiedSourceExport,
  verifyManuscriptPdfBySha256,
} from "../manuscript-export-integrity.js";

describe("manuscript-export-integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("stampUnverifiedDraftPdf", () => {
    it("stamps top/bottom draft watermark banners onto a valid PDF", async () => {
      const sourceDoc = await PDFDocument.create();
      sourceDoc.addPage([595, 842]);
      const originalBytes = await sourceDoc.save();

      const stamped = await stampUnverifiedDraftPdf(originalBytes, 4);

      expect(stamped.watermarked).toBe(true);
      expect(stamped.bytes.length).toBeGreaterThan(originalBytes.length);
      expect(Buffer.from(stamped.bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");

      // Re-loading the stamped bytes verifies the resulting PDF is structurally valid.
      const reloaded = await PDFDocument.load(stamped.bytes);
      expect(reloaded.getPageCount()).toBe(1);
    });

    it("never returns unstamped bytes if marking the draft fails", async () => {
      const mockBytes = new Uint8Array(Buffer.from("%PDF-1.4 mock-bytes"));
      await expect(stampUnverifiedDraftPdf(mockBytes, 2)).rejects.toMatchObject({ statusCode: 409 });
    });
  });

  describe("evaluateManuscriptExportIntegrity", () => {
    it("counts required acknowledgments once and reports feedback and submissions for the locked version only", async () => {
      const tx = {
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "owner" }) },
        projectMember: { findMany: vi.fn().mockResolvedValue([{ userId: "member" }]) },
      } as never;
      const check = {
        checkId: "c1", snapshotId: "s1", attributionLockSnapshotId: "s1", readyForInternalSubmission: false,
        proposedAuthors: [{ userId: "owner" }, { userId: "member" }],
        acknowledgements: [{ userId: "helper" }, { name: "External" }],
        publicationPolicy: { requireAcknowledgementPermission: true }, pendingAuthorIds: [],
        requiredReleaseIds: ["helper"], pendingAcknowledgementIds: ["helper"], unresolvedDisputes: [], blockingReasons: [],
      };
      const evaluate = () => evaluateManuscriptExportIntegrity(tx, "p1", "m1", "s1", 3, "owner");
      mockReadManuscriptAttribution.mockResolvedValue(check);
      expect((await evaluate()).lockedReview).toEqual({
        submitted: false, needsAttention: false, progress: { confirmed: 2, total: 3 },
      });
      mockReadManuscriptAttribution.mockResolvedValue({ ...check, unresolvedDisputes: [{ source: "ATTRIBUTION_CLARIFICATION" }] });
      expect((await evaluate()).lockedReview?.needsAttention).toBe(true);
      mockReadManuscriptAttribution.mockResolvedValue({ ...check, sealed: true, officialSubmissionId: "paper", readyForInternalSubmission: true,
        pendingAcknowledgementIds: [], requiredReleaseIds: [] });
      expect((await evaluate()).lockedReview).toEqual({ submitted: true, submissionId: "paper", needsAttention: false });
      mockReadManuscriptAttribution.mockResolvedValue({ ...check, attributionLockSnapshotId: "s2" });
      expect((await evaluate()).lockedReview).toBeUndefined();
    });

    it("grants the solo exemption only after checking collaboration history", async () => {
      mockReadManuscriptAttribution.mockResolvedValue({ soloExportEligible: true, checkId: null });
      const tx = {
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
        projectMember: { findMany: vi.fn().mockResolvedValue([{ userId: "u-owner" }]) },
      } as never;

      const result = await evaluateManuscriptExportIntegrity(
        tx,
        "p1",
        "m1",
        "s1",
        3,
        "u-owner",
        "a".repeat(64),
      );

      expect(result).toEqual({
        teamSize: 1,
        requiresAuthorshipVerification: false,
        authorshipVerified: true,
        checkId: null,
        snapshotId: "s1",
        sourceVersion: 3,
        pdfSha256: "a".repeat(64),
        blockingReason: null,
      });
      expect(mockReadManuscriptAttribution).toHaveBeenCalledOnce();
      mockReadManuscriptAttribution.mockResolvedValue({ soloExportEligible: false, checkId: "pending", readyForInternalSubmission: false, blockingReasons: ["Contributor left the team"] });
      const afterRemoval = await evaluateManuscriptExportIntegrity(tx, "p1", "m1", "s1", 3, "u-owner");
      expect(afterRemoval.authorshipVerified).toBe(false);
      expect(afterRemoval.requiresAuthorshipVerification).toBe(true);
    });

    it("marks multi-member projects as unverified draft when attribution is incomplete", async () => {
      const tx = {
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
        projectMember: {
          findMany: vi.fn().mockResolvedValue([{ userId: "u-owner" }, { userId: "u-2" }]),
        },
      } as never;
      mockReadManuscriptAttribution.mockResolvedValue({
        checkId: null,
        readyForInternalSubmission: false,
        blockingReasons: ["No attribution check saved for this snapshot."],
      });

      const result = await evaluateManuscriptExportIntegrity(tx, "p1", "m1", "s1", 2, "u-owner");

      expect(result.teamSize).toBe(2);
      expect(result.requiresAuthorshipVerification).toBe(true);
      expect(result.authorshipVerified).toBe(false);
      expect(result.blockingReason).toBe("No attribution check saved for this snapshot.");
    });

    it("requires authorship verification and draft watermarks for research proposals and presentations in multi-member projects", async () => {
      for (const documentType of ["RESEARCH_PROPOSAL", "PRESENTATION"] as const) {
        const tx = {
          project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
          projectMember: {
            findMany: vi.fn().mockResolvedValue([{ userId: "u-owner" }, { userId: "u-2" }]),
          },
          draftWorkspace: {
            findFirst: vi.fn().mockResolvedValue({ documentType }),
          },
        } as never;
        mockReadManuscriptAttribution.mockResolvedValue({
          checkId: null,
          readyForInternalSubmission: false,
          blockingReasons: ["No attribution check saved for this snapshot."],
        });

        const result = await evaluateManuscriptExportIntegrity(tx, "p1", "m1", "s1", 1, "u-owner");

        expect(result.requiresAuthorshipVerification).toBe(true);
        expect(result.authorshipVerified).toBe(false);
      }
    });

    it("marks multi-member projects as verified when attribution check is ready", async () => {
      const tx = {
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
        projectMember: {
          findMany: vi.fn().mockResolvedValue([{ userId: "u-owner" }, { userId: "u-2" }, { userId: "u-3" }]),
        },
      } as never;
      mockReadManuscriptAttribution.mockResolvedValue({
        checkId: "chk-1",
        readyForInternalSubmission: true,
        blockingReasons: [],
      });

      const result = await evaluateManuscriptExportIntegrity(tx, "p1", "m1", "s1", 5, "u-owner", "b".repeat(64));

      expect(result.teamSize).toBe(3);
      expect(result.requiresAuthorshipVerification).toBe(true);
      expect(result.authorshipVerified).toBe(true);
      expect(result.checkId).toBe("chk-1");
      expect(result.blockingReason).toBeNull();
    });

    it("recognizes verified attribution from a sibling snapshot sharing the exact same source checksum", async () => {
      const tx = {
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
        projectMember: {
          findMany: vi.fn().mockResolvedValue([{ userId: "u-owner" }, { userId: "u-2" }]),
        },
        manuscriptSnapshot: {
          findUnique: vi.fn().mockResolvedValue({ checksum: "same-source-checksum" }),
          findMany: vi.fn().mockResolvedValue([{ id: "snap-verified-sibling" }]),
        },
      } as never;
      mockReadManuscriptAttribution
        .mockResolvedValueOnce({
          checkId: null,
          snapshotId: "snap-compiled",
          readyForInternalSubmission: false,
          blockingReasons: ["No attribution check saved for this snapshot."],
        })
        .mockResolvedValueOnce({
          checkId: "chk-sibling",
          snapshotId: "snap-verified-sibling",
          readyForInternalSubmission: true,
          blockingReasons: [],
        });

      const result = await evaluateManuscriptExportIntegrity(tx, "p1", "m1", "snap-compiled", 2, "u-owner", "f".repeat(64));

      expect(result.authorshipVerified).toBe(true);
      expect(result.checkId).toBe("chk-sibling");
      expect(result.snapshotId).toBe("snap-verified-sibling");
      expect(result.blockingReason).toBeNull();
    });
  });

  describe("notifyUnverifiedSourceExport", () => {
    it("notifies active teammates excluding the exporter", async () => {
      const tx = {
        notification: { create: vi.fn() },
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }) },
        projectMember: {
          findMany: vi.fn().mockResolvedValue([
            { userId: "u-owner" },
            { userId: "u-2" },
            { userId: "u-3" },
          ]),
        },
        user: { findUnique: vi.fn().mockResolvedValue({ fullName: "Nguyen Dinh Thanh" }) },
      } as never;

      await notifyUnverifiedSourceExport(tx, "p1", "m1", "Paper Draft", "u-owner", 7, "snap-7");

      expect(mockNotificationCreate).toHaveBeenCalledTimes(2);
      const recipients = mockNotificationCreate.mock.calls.map(call => call[0].userId).sort();
      expect(recipients).toEqual(["u-2", "u-3"]);
      expect(mockNotificationCreate.mock.calls[0]?.[0]).toMatchObject({
        type: "MANUSCRIPT_UNVERIFIED_EXPORT",
        targetKind: "project",
        targetId: "p1",
      });
    });
  });

  describe("verifyManuscriptPdfBySha256", () => {
    it("verifies an anonymous PDF without publishing identities or roles", async () => {
      mockGetPrisma.mockReturnValue({
        manuscriptCompilation: { findFirst: vi.fn().mockResolvedValue({ id: "c", snapshotId: "s" }) },
        manuscriptSnapshot: { findUnique: vi.fn().mockResolvedValue({ id: "s", projectId: "p", workspaceId: "m", sourceVersion: 1 }) },
        project: { findUnique: vi.fn().mockResolvedValue({ ownerId: "owner" }) },
        $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb({})),
      });
      mockReadManuscriptAttribution.mockResolvedValue({
        checkId: "private", readyForInternalSubmission: true, publicationPolicy: { doubleBlind: true },
        proposedAuthors: [{ displayName: "Secret Name", creditRoles: ["SOFTWARE"] }],
      });
      const result = await verifyManuscriptPdfBySha256("a".repeat(64));
      expect(result).toMatchObject({ verified: true, doubleBlind: true });
      expect(result).not.toHaveProperty("authors");
    });
    it("rejects malformed hashes without querying the database", async () => {
      const result = await verifyManuscriptPdfBySha256("not-a-sha256");

      expect(result).toEqual({
        verified: false,
        status: "NOT_FOUND",
        sha256: "not-a-sha256",
      });
      expect(mockGetPrisma).not.toHaveBeenCalled();
    });

    it("returns NOT_FOUND when no compilation matches the hash", async () => {
      const sha = "c".repeat(64);
      mockGetPrisma.mockReturnValue({
        manuscriptCompilation: { findFirst: vi.fn().mockResolvedValue(null) },
      });

      const result = await verifyManuscriptPdfBySha256(sha.toUpperCase());

      expect(result).toEqual({ verified: false, status: "NOT_FOUND", sha256: sha });
    });

    it("returns UNVERIFIED_DRAFT when compilation exists but attribution is incomplete", async () => {
      const sha = "d".repeat(64);
      const completedAt = new Date("2026-12-23T10:00:00.000Z");
      mockGetPrisma.mockReturnValue({
        manuscriptCompilation: {
          findFirst: vi.fn().mockResolvedValue({
            id: "comp-1",
            snapshotId: "snap-1",
            completedAt,
          }),
        },
        manuscriptSnapshot: {
          findUnique: vi.fn().mockResolvedValue({
            id: "snap-1",
            projectId: "p1",
            workspaceId: "m1",
            sourceVersion: 4,
          }),
        },
        project: {
          findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }),
        },
        $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb({})),
      });
      mockReadManuscriptAttribution.mockResolvedValue({
        checkId: null,
        readyForInternalSubmission: false,
        proposedAuthors: [],
      });

      const result = await verifyManuscriptPdfBySha256(sha);

      expect(result).toEqual({
        verified: false,
        status: "UNVERIFIED_DRAFT",
        sha256: sha,
        sourceVersion: 4,
        compiledAt: completedAt.toISOString(),
      });
    });

    it("returns VERIFIED with confirmed authors and CRediT roles without private content", async () => {
      const sha = "e".repeat(64);
      const completedAt = new Date("2026-12-23T10:00:00.000Z");
      mockGetPrisma.mockReturnValue({
        manuscriptCompilation: {
          findFirst: vi.fn().mockResolvedValue({
            id: "comp-2",
            snapshotId: "snap-2",
            completedAt,
          }),
        },
        manuscriptSnapshot: {
          findUnique: vi.fn().mockResolvedValue({
            id: "snap-2",
            projectId: "p1",
            workspaceId: "m1",
            sourceVersion: 6,
          }),
        },
        project: {
          findUnique: vi.fn().mockResolvedValue({ ownerId: "u-owner" }),
        },
        $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb({})),
      });
      mockReadManuscriptAttribution.mockResolvedValue({
        checkId: "chk-2",
        readyForInternalSubmission: true,
        verifiedAt: "2026-12-23T11:30:00.000Z",
        proposedAuthors: [
          { order: 1, displayName: "Nguyen Dinh Thanh", creditRoles: ["CONCEPTUALIZATION", "WRITING_ORIGINAL_DRAFT"] },
          { order: 2, name: "Thanh Dinh", creditRoles: ["METHODOLOGY"] },
        ],
      });

      const result = await verifyManuscriptPdfBySha256(sha);

      expect(result).toEqual({
        verified: true,
        status: "VERIFIED",
        sha256: sha,
        sourceVersion: 6,
        compiledAt: completedAt.toISOString(),
        verifiedAt: "2026-12-23T11:30:00.000Z",
        authors: [
          { order: 1, name: "Nguyen Dinh Thanh", creditRoles: ["CONCEPTUALIZATION", "WRITING_ORIGINAL_DRAFT"] },
          { order: 2, name: "Thanh Dinh", creditRoles: ["METHODOLOGY"] },
        ],
      });
    });
  });
});
