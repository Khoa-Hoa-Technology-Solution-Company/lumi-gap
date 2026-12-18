import type { AdminVerificationReviewClaim, AdminVerificationReviewClaimResult, VerificationStatus } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";

export const REVIEW_CLAIM_TTL_MS = 5 * 60 * 1000;

type StoredReviewClaim = {
  reviewerId: string;
  reviewerName: string;
  claimedAt: string;
  expiresAt: string;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function parseActiveReviewClaim(
  metadata: unknown,
  currentAdminId?: string,
  now = new Date(),
): AdminVerificationReviewClaim | null {
  const raw = record(record(metadata).activeReviewClaim);
  const reviewerId = typeof raw.reviewerId === "string" ? raw.reviewerId : null;
  const reviewerName = typeof raw.reviewerName === "string" ? raw.reviewerName : null;
  const claimedAt = typeof raw.claimedAt === "string" ? raw.claimedAt : null;
  const expiresAt = typeof raw.expiresAt === "string" ? raw.expiresAt : null;
  if (!reviewerId || !reviewerName || !claimedAt || !expiresAt) return null;
  const expiryMs = Date.parse(expiresAt);
  if (Number.isNaN(expiryMs) || expiryMs <= now.getTime()) return null;
  return {
    reviewerId,
    reviewerName,
    claimedAt,
    expiresAt,
    isSelf: Boolean(currentAdminId && reviewerId === currentAdminId),
  };
}

export function stripActiveReviewClaim(metadata: unknown): Prisma.InputJsonObject {
  const next = { ...record(metadata) };
  delete next.activeReviewClaim;
  return next as Prisma.InputJsonObject;
}

async function resolveAdmin(tx: Prisma.TransactionClient, adminIdInput: string) {
  const parsed = parseDatabaseId(adminIdInput);
  const admin = parsed
    ? await tx.user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value } })
    : null;
  if (!admin?.isActive || admin.accountStatus !== "ACTIVE" || admin.systemRole !== "ADMIN") {
    throw AppError.forbidden("Administrator access required");
  }
  return admin;
}

export async function claimLecturerReview(
  requestIdInput: string,
  adminIdInput: string,
  options: { force?: boolean } = {},
): Promise<AdminVerificationReviewClaimResult> {
  const parsedRequest = parseDatabaseId(requestIdInput);
  if (parsedRequest?.kind !== "uuid") throw AppError.notFound("Verification request not found");
  const requestId = parsedRequest.value;

  return getPrisma().$transaction(async tx => {
    const admin = await resolveAdmin(tx, adminIdInput);
    await tx.$queryRaw`SELECT id FROM verification_evidence WHERE id = ${requestId}::uuid FOR UPDATE`;
    const request = await tx.verificationEvidence.findUnique({ where: { id: requestId } });
    if (!request || request.verificationType !== "POSITION") {
      throw AppError.notFound("Verification request not found");
    }

    const now = new Date();
    if (request.status !== "PENDING") {
      if (record(request.metadata).activeReviewClaim) {
        await tx.verificationEvidence.update({
          where: { id: request.id },
          data: { metadata: stripActiveReviewClaim(request.metadata) },
        });
      }
      return {
        acquired: false,
        requestStatus: request.status as VerificationStatus,
        revision: request.revision,
        claim: null,
      };
    }

    const existing = parseActiveReviewClaim(request.metadata, admin.id, now);
    if (existing && !existing.isSelf && !options.force) {
      return {
        acquired: false,
        requestStatus: "PENDING",
        revision: request.revision,
        claim: existing,
      };
    }

    const nextStored: StoredReviewClaim = {
      reviewerId: admin.id,
      reviewerName: admin.fullName?.trim() || admin.email,
      claimedAt: existing?.isSelf ? existing.claimedAt : now.toISOString(),
      expiresAt: new Date(now.getTime() + REVIEW_CLAIM_TTL_MS).toISOString(),
    };
    const nextMetadata = {
      ...record(request.metadata),
      activeReviewClaim: nextStored,
    } as Prisma.InputJsonObject;

    await tx.verificationEvidence.update({
      where: { id: request.id },
      data: { metadata: nextMetadata },
    });

    if (existing && !existing.isSelf && options.force) {
      await tx.auditLog.create({
        data: {
          userId: admin.id,
          actionName: "LECTURER_VERIFICATION_REVIEW_TAKEN_OVER",
          targetTableName: "verification_evidence",
          targetRecordId: request.id,
          details: { previousReviewerId: existing.reviewerId, previousReviewerName: existing.reviewerName },
        },
      });
    }

    return {
      acquired: true,
      requestStatus: "PENDING",
      revision: request.revision,
      claim: { ...nextStored, isSelf: true },
    };
  });
}

export async function releaseLecturerReview(requestIdInput: string, adminIdInput: string): Promise<{ released: boolean }> {
  const parsedRequest = parseDatabaseId(requestIdInput);
  if (parsedRequest?.kind !== "uuid") return { released: false };
  const requestId = parsedRequest.value;

  return getPrisma().$transaction(async tx => {
    const admin = await resolveAdmin(tx, adminIdInput);
    await tx.$queryRaw`SELECT id FROM verification_evidence WHERE id = ${requestId}::uuid FOR UPDATE`;
    const request = await tx.verificationEvidence.findUnique({ where: { id: requestId } });
    if (!request || request.verificationType !== "POSITION") return { released: false };
    const existing = parseActiveReviewClaim(request.metadata, admin.id);
    if (!existing?.isSelf) return { released: false };
    await tx.verificationEvidence.update({
      where: { id: request.id },
      data: { metadata: stripActiveReviewClaim(request.metadata) },
    });
    return { released: true };
  });
}
