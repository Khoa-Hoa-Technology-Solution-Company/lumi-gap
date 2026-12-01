import { randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { redis } from "../../infrastructure/redis.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { orcidCache, orcidConfigurationDigest, orcidLatestKey, orcidStateDigest } from "./orcid-oauth-state.js";

export const orcidRecoveryProofKey = (token: string) => `oauth:orcid:recovery:${orcidStateDigest(token)}`;
const revision = z.object({ id: z.string().uuid(), updatedAt: z.string().datetime() });
const proofSchema = z.object({
  userId: z.string().uuid(), sessionId: z.string().uuid(), identifier: z.string(),
  sourceUserId: z.string().uuid(), sourceIdentity: revision, targetIdentity: revision.nullable(),
  environment: z.enum(["SANDBOX", "PRODUCTION"]), createdAt: z.number(), config: z.string(), flowDigest: z.string(),
}).strict();
export type OrcidRecoveryProof = z.infer<typeof proofSchema>;
type Revision = { id: string; updatedAt: Date } | null;
export async function issueOrcidConflict(tx: Prisma.TransactionClient, input: { userId: string; sessionId: string; identifier: string; flowDigest: string; targetIdentity: Revision }) {
  const owner = await tx.academicIdentityLink.findFirst({ where: { provider: "ORCID", identifier: input.identifier, verificationStatus: "PROVIDER_CONNECTED", userId: { not: input.userId } } });
  if (!owner) return AppError.conflict("Your academic identity changed. Please connect ORCID again.");
  const environment = env.ORCID_BASE_URL === "https://sandbox.orcid.org" ? "SANDBOX" : "PRODUCTION";
  if (owner.profileUrl !== `${env.ORCID_BASE_URL}/${input.identifier}`) {
    return AppError.conflict("This ORCID association belongs to another provider environment. Contact support.", { reason: "ORCID_ENVIRONMENT_CONFLICT", orcid: input.identifier, environment });
  }
  const token = randomBytes(32).toString("base64url"), createdAt = Date.now();
  const proof: OrcidRecoveryProof = {
    userId: input.userId, sessionId: input.sessionId, identifier: input.identifier,
    sourceUserId: owner.userId, sourceIdentity: { id: owner.id, updatedAt: owner.updatedAt.toISOString() },
    targetIdentity: input.targetIdentity ? { id: input.targetIdentity.id, updatedAt: input.targetIdentity.updatedAt.toISOString() } : null,
    environment, createdAt, config: orcidConfigurationDigest(), flowDigest: input.flowDigest,
  };
  await orcidCache(() => redis.set(orcidRecoveryProofKey(token), JSON.stringify(proof), "EX", 300));
  return AppError.conflict("This ORCID iD is already connected to another LumiGap account.", {
    reason: "ORCID_ALREADY_LINKED", orcid: input.identifier, environment, proofToken: token,
    proofExpiresAt: new Date(createdAt + 300000).toISOString(),
  });
}
export async function readOrcidRecoveryProof(token: string, userId: string, sessionId: string) {
  const raw = await orcidCache(() => redis.get(orcidRecoveryProofKey(token)));
  let value: unknown;
  try { value = raw ? JSON.parse(raw) : null; } catch { value = null; }
  const result = proofSchema.safeParse(value);
  if (!result.success || result.data.userId !== userId || result.data.sessionId !== sessionId
    || result.data.config !== orcidConfigurationDigest() || result.data.createdAt > Date.now() || Date.now() - result.data.createdAt >= 300000
    || await orcidCache(() => redis.get(orcidLatestKey(userId))) !== result.data.flowDigest) {
    throw AppError.forbidden("Fresh ORCID authentication is required. Start again from your academic profile.");
  }
  return { proof: result.data, raw: raw! };
}
export async function consumeOrcidRecoveryProof(token: string, raw: string) {
  if (await orcidCache(() => redis.getdel(orcidRecoveryProofKey(token))) !== raw) throw AppError.conflict("ORCID authentication was already used. Authenticate again.");
}
