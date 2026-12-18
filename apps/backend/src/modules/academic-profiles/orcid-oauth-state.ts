import { env } from "../../config/env.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { createHash } from "node:crypto";
import { redis } from "../../infrastructure/redis.js";
import { AppError } from "../../common/exceptions/app-error.js";

export const orcidStateDigest = (state: string) => createHash("sha256").update(state).digest("hex");
export const orcidStateKey = (state: string) => `oauth:orcid:state:${orcidStateDigest(state)}`;
export const orcidLatestKey = (userId: string) => `oauth:orcid:latest:${userId}`;
export async function orcidCache<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch { throw AppError.serviceUnavailable("ORCID connection is temporarily unavailable. Please try again."); }
}
/** Called under the same user-row lock as OAuth completion. Fail closed on Redis failure. */
export async function cancelPendingOrcid(userId: string) {
  await orcidCache(() => redis.del(orcidLatestKey(userId)));
}

export const orcidConfigurationDigest = () => orcidStateDigest(JSON.stringify([env.ORCID_BASE_URL, env.ORCID_CLIENT_ID, env.ORCID_REDIRECT_URI]));
export async function orcidActor(input: string) {
  const parsed = parseDatabaseId(input);
  const user = parsed && await getPrisma().user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }, select: { id: true, isActive: true, accountStatus: true } });
  if (!user?.isActive || user.accountStatus !== "ACTIVE") throw AppError.unauthorized();
  return user.id;
}
export async function lockOrcidSession(tx: Prisma.TransactionClient, userId: string, sessionId: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  // Serialize publication of the link with logout/refresh-token revocation.
  await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE user_id = ${userId}::uuid AND family_id = ${sessionId}::uuid AND revoked_at IS NULL AND expires_at > NOW() FOR SHARE`;
  const [user, session] = await Promise.all([
    tx.user.findUnique({ where: { id: userId }, select: { isActive: true, accountStatus: true } }),
    tx.refreshToken.findFirst({ where: { userId, familyId: sessionId, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }),
  ]);
  if (!user?.isActive || user.accountStatus !== "ACTIVE" || !session) throw AppError.unauthorized("Account or session is no longer active");
}
