import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getAiActionCost } from "./credit-policy.js";

export const ANALYSIS_LEASE_MS = 5 * 60_000;
const json = (value: unknown) => value as Prisma.InputJsonObject;
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** A durable reservation holds no money. The successful result and debit commit together. */
export const deferredAnalysisCredit = {
  async claimMentorAnalysis(input: { userId: string; projectId: string; mentorId: string; locale: string; contextHash: string; requestKey: string; regenerate: boolean }) {
    const db = getPrisma();
    return db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${input.userId}::uuid FOR UPDATE`;
      const owner = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { credits: true, isActive: true, accountStatus: true } });
      if (!owner.isActive || owner.accountStatus !== "ACTIVE") throw AppError.forbidden();
      const where = { userId: input.userId, action: "mentor_assessment", targetUuid: input.projectId,
        AND: [{ metadata: { path: ["mentorId"], equals: input.mentorId } }, { metadata: { path: ["locale"], equals: input.locale } }] };
      const idempotencyKey = `mentor-assessment:${input.userId}:${input.projectId}:${input.mentorId}:${input.requestKey}`;
      const retry = await tx.creditTransaction.findUnique({ where: { idempotencyKey } });
      if (retry && (record(retry.metadata).contextHash !== input.contextHash || record(retry.metadata).locale !== input.locale)) throw AppError.conflict("Research context changed; start a new analysis.");
      const scopedWhere = { ...where, AND: [...where.AND, { metadata: { path: ["contextHash"], equals: input.contextHash } }] };
      const saved = retry?.status === "applied" ? retry : !input.regenerate ? await tx.creditTransaction.findFirst({ where: { ...scopedWhere, status: "applied" }, orderBy: { createdAt: "desc" } }) : null;
      if (saved) return { saved, reservation: null, lease: "" };
      const active = await tx.creditTransaction.findFirst({ where: { ...scopedWhere, status: "pending" }, orderBy: { createdAt: "desc" } });
      if (active && Number(record(active.metadata).leaseUntil) > Date.now()) throw AppError.conflict("Analysis is already running. Wait, then retry the same request.", { processing: true });
      // Reclaim an interrupted attempt rather than creating another billable generation.
      const reservation = retry ?? active;
      if (reservation && !["pending", "failed"].includes(reservation.status)) throw AppError.conflict("Analysis attempt is no longer reusable.");
      const cost = getAiActionCost("mentor_assessment");
      if (owner.credits < cost) throw AppError.badRequest("Insufficient credits", { required: cost, available: owner.credits });
      const lease = randomUUID();
      const metadata = { mentorId: input.mentorId, locale: input.locale, contextHash: input.contextHash,
        lease, leaseUntil: Date.now() + ANALYSIS_LEASE_MS, generationKey: record(reservation?.metadata).generationKey ?? randomUUID() };
      const row = reservation
        ? await tx.creditTransaction.update({ where: { id: reservation.id }, data: { status: "pending", metadata: json(metadata) } })
        : await tx.creditTransaction.create({ data: { userId: input.userId, type: "charge", action: "mentor_assessment", amount: 0,
          balanceAfter: owner.credits, targetKind: "project", targetUuid: input.projectId, idempotencyKey, status: "pending", metadata: json(metadata) } });
      return { saved: null, reservation: row, lease };
    });
  },
  async completeMentorAnalysis(id: string, lease: string, analysis: unknown, assertCurrent: (tx: Prisma.TransactionClient) => Promise<void>) {
    return getPrisma().$transaction(async tx => {
      const original = await tx.creditTransaction.findUniqueOrThrow({ where: { id } });
      await tx.$queryRaw`SELECT id FROM users WHERE id=${original.userId}::uuid FOR UPDATE`;
      const row = await tx.creditTransaction.findUniqueOrThrow({ where: { id } });
      if (row.status !== "pending" || record(row.metadata).lease !== lease || Number(record(row.metadata).leaseUntil) <= Date.now()) throw AppError.conflict("Analysis attempt expired. Retry to recover it.");
      await assertCurrent(tx);
      const cost = getAiActionCost("mentor_assessment");
      const charged = await tx.user.updateMany({ where: { id: row.userId, isActive: true, accountStatus: "ACTIVE", credits: { gte: cost } }, data: { credits: { decrement: cost } } });
      if (!charged.count) throw AppError.badRequest("Insufficient credits or inactive account");
      const owner = await tx.user.findUniqueOrThrow({ where: { id: row.userId }, select: { credits: true } });
      return tx.creditTransaction.update({ where: { id }, data: { type: "charge", status: "applied", amount: cost, balanceAfter: owner.credits,
        metadata: json({ ...record(row.metadata), lease: null, leaseUntil: null, analysis }) } });
    }, { timeout: 30_000 });
  },
  async failMentorAnalysis(id: string, lease: string) {
    // CAS prevents a late failed worker from cancelling a recovered attempt or applied payment.
    await getPrisma().creditTransaction.updateMany({ where: { id, status: "pending", metadata: { path: ["lease"], equals: lease } }, data: { status: "failed" } });
  },
};
