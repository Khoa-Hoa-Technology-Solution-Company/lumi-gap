import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import type { Prisma } from "../../generated/prisma/client.js";
import type { ManuscriptPdfExportIntegrity, ManuscriptPdfVerificationResult } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { notificationText } from "../notifications/notification-messages.js";
import { notificationService } from "../notifications/notification.service.js";
import { manuscriptAttributionService, readManuscriptAttribution } from "./manuscript-attribution.service.js";

type Db = Prisma.TransactionClient;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

/**
 * Evaluates whether a manuscript snapshot has verified co-author attribution
 * for clean external export. Solo projects (teamSize <= 1) do not require
 * multi-author verification.
 */
export async function evaluateManuscriptExportIntegrity(
  tx: Db,
  projectId: string,
  manuscriptId: string,
  snapshotId: string | null,
  sourceVersion: number,
  actorId: string,
  pdfSha256: string | null = null,
): Promise<ManuscriptPdfExportIntegrity> {
  const [project, activeMembers, draftMeta] = await Promise.all([
    tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true } }),
    typeof tx.projectMember?.findMany === "function"
      ? tx.projectMember.findMany({
          where: { projectId, status: "ACTIVE" },
          select: { userId: true },
        })
      : Promise.resolve([]),
    typeof tx.draftWorkspace?.findFirst === "function"
      ? tx.draftWorkspace.findFirst({ where: { id: manuscriptId, projectId }, select: { documentType: true } })
      : Promise.resolve(null),
  ]);
  const teamIds = new Set<string>(activeMembers.map(m => m.userId));
  if (project?.ownerId) teamIds.add(project.ownerId);
  const teamSize = Math.max(1, teamIds.size);

  const isInternalArtifact = draftMeta?.documentType === "PRESENTATION" || draftMeta?.documentType === "RESEARCH_PROPOSAL";
  if (teamSize <= 1 || isInternalArtifact) {
    return {
      teamSize,
      requiresAuthorshipVerification: false,
      authorshipVerified: true,
      checkId: null,
      snapshotId,
      sourceVersion,
      pdfSha256,
      blockingReason: null,
    };
  }

  if (!snapshotId) {
    return {
      teamSize,
      requiresAuthorshipVerification: true,
      authorshipVerified: false,
      checkId: null,
      snapshotId,
      sourceVersion,
      pdfSha256,
      blockingReason: "Save this version and complete authorship verification.",
    };
  }

  try {
    const attribution = await readManuscriptAttribution(tx, projectId, manuscriptId, snapshotId, actorId);
    const authorshipVerified = Boolean(attribution.checkId && attribution.readyForInternalSubmission);
    return {
      teamSize,
      requiresAuthorshipVerification: true,
      authorshipVerified,
      checkId: attribution.checkId ?? null,
      snapshotId,
      sourceVersion,
      pdfSha256,
      blockingReason: authorshipVerified ? null : (attribution.blockingReasons[0] ?? null),
    };
  } catch (error) {
    logger.warn({ err: error, projectId, manuscriptId, snapshotId }, "Could not evaluate manuscript attribution for export integrity");
    return {
      teamSize,
      requiresAuthorshipVerification: true,
      authorshipVerified: false,
      checkId: null,
      snapshotId,
      sourceVersion,
      pdfSha256,
      blockingReason: "Complete pre-submission authorship verification in Research Integrity Center.",
    };
  }
}

/**
 * Stamps a centered diagonal translucent watermark across the body of every PDF page
 * plus a discreet footer notice when downloaded from a multi-member project without
 * completed co-author verification. Falls back safely to raw bytes if the PDF cannot be parsed.
 */
export async function stampUnverifiedDraftPdf(
  pdfBytes: Uint8Array,
  sourceVersion: number,
): Promise<{ bytes: Uint8Array; watermarked: boolean }> {
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
    const pages = doc.getPages();
    if (!pages.length) return { bytes: pdfBytes, watermarked: false };

    const mainWatermark = "DRAFT - UNVERIFIED AUTHORSHIP";
    const subWatermark = `LumiGap v${sourceVersion} - Verify co-authors before submission`;
    const bottomLabel = `DRAFT (LumiGap v${sourceVersion}) - Co-author verification incomplete. Verify in LumiGap Research Integrity Center before submission.`;
    const angleDeg = 35;
    const angleRad = (angleDeg * Math.PI) / 180;
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const verticalBands = [0.76, 0.5, 0.24];

    for (const page of pages) {
      const { width, height } = page.getSize();
      const cx = width / 2;

      // 3 evenly spaced diagonal watermarks across upper, middle, and lower body:
      // subtle enough to keep text readable, impossible to crop out cleanly.
      const mainSize = Math.max(18, Math.min(26, width * 0.044));
      const subSize = Math.max(8.5, Math.min(11, width * 0.017));
      const mainWidth = boldFont.widthOfTextAtSize(mainWatermark, mainSize);
      const subWidth = font.widthOfTextAtSize(subWatermark, subSize);
      const lineGap = mainSize * 0.85;

      for (const yRatio of verticalBands) {
        const cy = height * yRatio;
        page.drawText(mainWatermark, {
          x: cx - (mainWidth / 2) * cosA,
          y: cy - (mainWidth / 2) * sinA,
          size: mainSize,
          font: boldFont,
          color: rgb(0.42, 0.45, 0.5),
          opacity: 0.12,
          rotate: degrees(angleDeg),
        });

        const subCx = cx + lineGap * sinA;
        const subCy = cy - lineGap * cosA;
        page.drawText(subWatermark, {
          x: subCx - (subWidth / 2) * cosA,
          y: subCy - (subWidth / 2) * sinA,
          size: subSize,
          font,
          color: rgb(0.42, 0.45, 0.5),
          opacity: 0.15,
          rotate: degrees(angleDeg),
        });
      }

      // Discreet bottom footer reminder
      const bottomSize = 6.75;
      const bottomWidth = font.widthOfTextAtSize(bottomLabel, bottomSize);
      page.drawText(bottomLabel, {
        x: Math.max(16, (width - bottomWidth) / 2),
        y: 10,
        size: bottomSize,
        font,
        color: rgb(0.48, 0.5, 0.55),
        opacity: 0.85,
      });
    }

    const stamped = await doc.save();
    return { bytes: stamped, watermarked: true };
  } catch (error) {
    logger.warn({ err: error, sourceVersion }, "Failed to stamp draft watermark on manuscript PDF; serving original bytes");
    return { bytes: pdfBytes, watermarked: false };
  }
}

/**
 * Notifies active teammates (excluding the exporter) when someone exports raw LaTeX source
 * from a multi-member project before co-author verification is complete.
 */
export async function notifyUnverifiedSourceExport(
  tx: Db,
  projectId: string,
  manuscriptId: string,
  manuscriptTitle: string,
  actorId: string,
  sourceVersion: number,
  snapshotId?: string,
): Promise<void> {
  if (typeof tx.notification?.create !== "function") return;
  try {
    const [project, activeMembers, actor] = await Promise.all([
      tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true } }),
      tx.projectMember.findMany({ where: { projectId, status: "ACTIVE" }, select: { userId: true } }),
      tx.user.findUnique({ where: { id: actorId }, select: { fullName: true } }),
    ]);
    const recipients = new Set<string>(activeMembers.map(m => m.userId));
    if (project?.ownerId) recipients.add(project.ownerId);
    recipients.delete(actorId);
    if (!recipients.size) return;

    const actorName = actor?.fullName?.trim() || "A team member";
    const safeTitle = manuscriptTitle.slice(0, 120);
    const eventNonce = `${Date.now()}`;
    for (const userId of recipients) {
      await notificationService.create(
        {
          userId,
          type: "MANUSCRIPT_UNVERIFIED_EXPORT",
          ...notificationText("manuscript.unverified_export", { actor: actorName, manuscript: safeTitle, version: sourceVersion }),
          targetKind: "project",
          targetId: projectId,
          eventKey: `MANUSCRIPT_UNVERIFIED_EXPORT:${manuscriptId}:${sourceVersion}:${actorId}:${userId}:${eventNonce}`,
          emailStatus: "SKIPPED",
          emailPayload: { manuscriptId, ...(snapshotId ? { snapshotId } : {}) },
        },
        tx,
      );
    }
  } catch (error) {
    logger.warn({ err: error, projectId, manuscriptId }, "Non-fatal: could not notify teammates of unverified source export");
  }
}

/**
 * Verifies a compiled manuscript PDF SHA-256 hash against LumiGap's recorded compilations
 * and co-author attribution confirmations without exposing private manuscript contents.
 */
export async function verifyManuscriptPdfBySha256(rawSha256: string, actorId: string): Promise<ManuscriptPdfVerificationResult> {
  const sha256 = rawSha256.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(sha256)) {
    return { verified: false, status: "NOT_FOUND", sha256 };
  }

  const db = getPrisma();
  const compilation = await db.manuscriptCompilation.findFirst({
    where: { checksum: sha256, status: "SUCCESS" },
    orderBy: { completedAt: "desc" },
    select: {
      id: true,
      snapshotId: true,
      completedAt: true,
    },
  });

  if (!compilation) {
    return { verified: false, status: "NOT_FOUND", sha256 };
  }

  const snap = await db.manuscriptSnapshot.findUnique({
    where: { id: compilation.snapshotId },
    select: {
      id: true,
      projectId: true,
      workspaceId: true,
      sourceVersion: true,
    },
  });

  if (!snap) {
    return { verified: false, status: "NOT_FOUND", sha256 };
  }

  let attribution;
  try {
    attribution = await manuscriptAttributionService.getAttributionCheck(snap.projectId, actorId, snap.workspaceId, snap.id);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      return { verified: false, status: "NOT_FOUND", sha256 };
    }
    throw error;
  }

  if (!attribution.checkId || !attribution.readyForInternalSubmission) {
    return {
      verified: false,
      status: "UNVERIFIED_DRAFT",
      sha256,
      sourceVersion: snap.sourceVersion,
      compiledAt: compilation.completedAt?.toISOString() ?? null,
    };
  }

  return {
    verified: true,
    status: "VERIFIED",
    sha256,
    sourceVersion: snap.sourceVersion,
    compiledAt: compilation.completedAt?.toISOString() ?? null,
    verifiedAt: attribution.verifiedAt ?? null,
    authors: attribution.proposedAuthors.map(author => ({
      order: author.order,
      name: author.displayName || author.name || "Researcher",
      creditRoles: author.creditRoles,
    })),
  };
}
