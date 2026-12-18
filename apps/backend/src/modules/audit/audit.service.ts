import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../infrastructure/logger.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { redactAuditDetails } from "../admin/admin-redaction.js";

export interface AuditOptions {
  userId?: string;
  targetTableName?: string;
  targetRecordId?: string;
  details?: unknown;
}

type AuditDbClient = Prisma.TransactionClient | ReturnType<typeof getPrisma>;

async function resolveActorUuid(db: AuditDbClient, rawUserId?: string): Promise<string | null> {
  if (!rawUserId) return null;
  const parsed = parseDatabaseId(rawUserId);
  if (!parsed) return null;
  if (parsed.kind === "uuid") return parsed.value;
  const user = await db.user.findUnique({
    where: { legacyMongoId: parsed.value },
    select: { id: true },
  });
  return user?.id ?? null;
}

/**
 * Cross-cutting audit logger.
 * - `log()` is non-fatal for routine telemetry so auxiliary logging does not break user flows.
 * - `logRequired()` writes inside the caller's Prisma transaction and propagates failures so
 *   sensitive administrative/security mutations cannot commit without a durable audit trail.
 */
export const auditService = {
  async log(actionName: string, opts: AuditOptions = {}): Promise<void> {
    try {
      const prisma = getPrisma();
      const userId = await resolveActorUuid(prisma, opts.userId);
      const safeDetails = opts.details === undefined ? undefined : redactAuditDetails(opts.details);
      await prisma.auditLog.create({
        data: {
          actionName,
          userId,
          targetTableName: opts.targetTableName,
          targetRecordId: opts.targetRecordId,
          details: safeDetails === undefined ? undefined : safeDetails as never,
        },
      });
    } catch (err) {
      logger.warn({ err, actionName }, "audit log write failed (non-fatal)");
    }
  },

  async logRequired(tx: AuditDbClient, actionName: string, opts: AuditOptions = {}): Promise<void> {
    const userId = await resolveActorUuid(tx, opts.userId);
    const safeDetails = opts.details === undefined ? undefined : redactAuditDetails(opts.details);
    await tx.auditLog.create({
      data: {
        actionName,
        userId,
        targetTableName: opts.targetTableName,
        targetRecordId: opts.targetRecordId,
        details: safeDetails === undefined ? undefined : safeDetails as never,
      },
    });
  },
};
