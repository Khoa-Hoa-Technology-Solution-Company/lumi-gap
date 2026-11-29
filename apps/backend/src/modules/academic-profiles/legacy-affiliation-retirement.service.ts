import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { capabilityService } from "../authorization/capability.service.js";
import { emailRecognisedAffiliation } from "./institutional-identity.service.js";

export const LEGACY_AFFILIATION_RETIREMENT_REASON = "Manual affiliation approval was retired; no decision was made on this request.";

export interface LegacyAffiliationRetirementResult { retired: number; recognised: number; reset: number }

/**
 * Safely retires pending legacy student/affiliation requests. Nothing is approved, evidence rows
 * and files are preserved as history (the existing retention job still governs raw files), and the
 * affiliation falls back to a plain self-declaration unless a verified institutional email proves it.
 * Idempotent: only PENDING / NEEDS_MORE_INFORMATION AFFILIATION rows are touched.
 */
export async function retireLegacyAffiliationRequests(options: { batchSize?: number } = {}): Promise<LegacyAffiliationRetirementResult> {
  const prisma = getPrisma();
  const result: LegacyAffiliationRetirementResult = { retired: 0, recognised: 0, reset: 0 };
  const take = options.batchSize ?? 100;
  for (;;) {
    const batch = await prisma.verificationEvidence.findMany({
      where: { verificationType: "AFFILIATION", status: { in: ["PENDING", "NEEDS_MORE_INFORMATION"] } },
      orderBy: { submittedAt: "asc" }, take,
    });
    if (!batch.length) break;
    for (const request of batch) {
      const now = new Date();
      const recognised = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${request.userId}::uuid FOR UPDATE`;
        const live = await tx.verificationEvidence.findUnique({ where: { id: request.id } });
        if (!live || !["PENDING", "NEEDS_MORE_INFORMATION"].includes(live.status)) return null;
        await tx.verificationEvidence.update({
          where: { id: request.id },
          data: {
            status: "INVALIDATED", supersededAt: now, reviewedAt: now, rejectionReason: LEGACY_AFFILIATION_RETIREMENT_REASON,
            metadata: { ...(live.metadata && typeof live.metadata === "object" && !Array.isArray(live.metadata) ? live.metadata as Record<string, unknown> : {}), retiredLegacyRequest: true, retiredAt: now.toISOString() },
          },
        });
        const current = await tx.affiliation.findFirst({ where: { userId: request.userId, isPrimary: true, isCurrent: true } });
        let proven = false;
        if (current && current.verificationStatus !== "VERIFIED") {
          const recognition = await emailRecognisedAffiliation(request.userId, current.institutionId, tx);
          proven = Boolean(recognition);
          await tx.affiliation.update({ where: { id: current.id }, data: recognition ? recognition.affiliationPatch : { verificationStatus: "NOT_SUBMITTED", verificationSource: "SELF_DECLARED" } });
          await tx.academicProfile.updateMany({ where: { userId: request.userId, affiliationStatus: { in: ["PENDING", "NEEDS_MORE_INFORMATION"] } }, data: { affiliationStatus: recognition ? "VERIFIED" : "NOT_SUBMITTED" } });
        } else {
          await tx.academicProfile.updateMany({ where: { userId: request.userId, affiliationStatus: { in: ["PENDING", "NEEDS_MORE_INFORMATION"] } }, data: { affiliationStatus: current?.verificationStatus === "VERIFIED" ? "VERIFIED" : "NOT_SUBMITTED" } });
        }
        return { proven, reset: !proven && current?.verificationStatus !== "VERIFIED" };
      });
      if (!recognised) continue;
      result.retired += 1;
      if (recognised.proven) result.recognised += 1; else if (recognised.reset) result.reset += 1;
      await auditService.log("AFFILIATION_REQUEST_RETIRED", { userId: request.userId, targetTableName: "verification_evidence", targetRecordId: request.id, details: { approved: false, recognisedFromEmail: recognised.proven } });
      await capabilityService.evaluateWithRetry(request.userId);
    }
  }
  return result;
}
