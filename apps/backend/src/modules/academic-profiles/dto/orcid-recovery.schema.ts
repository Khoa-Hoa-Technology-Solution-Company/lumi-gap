import { z } from "zod";

export const orcidRecoveryProofSchema = z.object({ proofToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const createOrcidRecoverySchema = orcidRecoveryProofSchema.extend({
  clientKey: z.string().uuid(), ownershipEvidence: z.string().trim().min(30).max(2000),
}).strict();
export const orcidRecoveryParamsSchema = z.object({ requestId: z.string().uuid() }).strict();
export const orcidRecoveryActionSchema = z.object({
  action: z.enum(["CANCEL", "CONSENT", "DISPUTE"]), expectedVersion: z.number().int().positive(), confirmed: z.literal(true),
}).strict();
export const completeOrcidRecoverySchema = orcidRecoveryProofSchema.extend({ expectedVersion: z.number().int().positive(), confirmed: z.literal(true) }).strict();
export const reviewOrcidRecoverySchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]), expectedVersion: z.number().int().positive(),
  reasonCode: z.enum(["OWNERSHIP_VERIFIED", "INSUFFICIENT_EVIDENCE", "CONFLICTING_CLAIM"]),
  ownershipVerified: z.boolean().default(false),
  verificationBasis: z.enum(["OLD_ACCOUNT_RECOVERY", "VERIFIED_ACCOUNT_RECORDS"]).optional(),
  verificationReference: z.string().trim().min(20).max(2000).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.decision === "APPROVE" && (!value.ownershipVerified || !value.verificationBasis || !value.verificationReference || value.reasonCode !== "OWNERSHIP_VERIFIED")) {
    ctx.addIssue({ code: "custom", message: "Independently verified ownership and an auditable reference are required", path: ["ownershipVerified"] });
  }
  if (value.decision === "REJECT" && value.reasonCode === "OWNERSHIP_VERIFIED") ctx.addIssue({ code: "custom", message: "Choose the rejection reason", path: ["reasonCode"] });
});
