import { createHash } from "node:crypto";
import type { AdminOrcidRecoveryView, OrcidRecoveryView } from "@trend/shared-types";
import { Prisma, type OrcidRecoveryRequest } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { orcidActor, lockOrcidSession, cancelPendingOrcid } from "./orcid-oauth-state.js";
import { consumeOrcidRecoveryProof, readOrcidRecoveryProof, type OrcidRecoveryProof } from "./orcid-recovery-proof.js";
import { orcidImportService } from "./orcid-import.service.js";
import { createOrcidRecoverySchema, orcidRecoveryActionSchema, orcidRecoveryParamsSchema, reviewOrcidRecoverySchema, completeOrcidRecoverySchema } from "./dto/orcid-recovery.schema.js";
import { orcidRecoveryNotification, dispatchOrcidRecoveryNotifications } from "./orcid-recovery-delivery.js";

type Db = Prisma.TransactionClient;
const table = "orcid_recovery_requests";
const active = ["PENDING", "APPROVED"];
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function verifiedActor(input: string, tx: Db = getPrisma()) {
  const id = await orcidActor(input);
  const user = await tx.user.findUniqueOrThrow({ where: { id } });
  if (!user.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt) throw AppError.forbidden("A verified active account is required");
  return user;
}
async function locks(tx: Db, ids: string[]) {
  await tx.$queryRaw`SELECT id FROM users WHERE id IN (${Prisma.join([...new Set(ids)].sort().map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR NO KEY UPDATE`;
}
async function audit(tx: Db, row: OrcidRecoveryRequest, actorId: string, event: string) {
  await tx.auditLog.create({ data: { userId: actorId, actionName: `ORCID_RECOVERY_${event}`, targetTableName: table, targetRecordId: row.id, details: { status: row.status, reasonCode: row.reasonCode, environment: row.environment } } });
}
async function changed(tx: Db, row: OrcidRecoveryRequest, actorId: string, event: string, adminNotice = false) {
  await audit(tx, row, actorId, event);
  await orcidRecoveryNotification(tx, row, event, adminNotice);
}
async function expire(tx: Db, row: OrcidRecoveryRequest, actorId: string) {
  if (!active.includes(row.status) || row.expiresAt > new Date()) return row;
  const result = await tx.orcidRecoveryRequest.update({ where: { id: row.id }, data: { status: "EXPIRED", version: { increment: 1 }, reasonCode: "EXPIRED" } });
  await changed(tx, result, actorId, "EXPIRED");
  return result;
}
async function view(tx: Db, row: OrcidRecoveryRequest, actorId: string, admin = false): Promise<OrcidRecoveryView | AdminOrcidRecoveryView> {
  if (!admin && row.destinationUserId !== actorId && row.sourceUserId !== actorId) throw AppError.notFound();
  const source = row.sourceUserId === actorId, destination = row.destinationUserId === actorId;
  const status = active.includes(row.status) && row.expiresAt <= new Date() ? "EXPIRED" : row.status as OrcidRecoveryView["status"];
  const events = await tx.auditLog.findMany({ where: { targetTableName: table, targetRecordId: row.id, actionName: { startsWith: "ORCID_RECOVERY_" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 50 });
  return {
    id: row.id, orcid: row.orcid, environment: row.environment as OrcidRecoveryView["environment"], status, version: row.version,
    createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString(), completedAt: row.completedAt?.toISOString(),
    disputed: Boolean(row.disputedAt), viewer: admin ? "ADMIN" : source ? "SOURCE" : "DESTINATION", reasonCode: row.reasonCode ?? undefined,
    history: [...events.map(event => ({ event: event.actionName.replace("ORCID_RECOVERY_", ""), at: event.createdAt.toISOString() })),
      ...(status === "EXPIRED" && row.status !== "EXPIRED" ? [{ event: "EXPIRED", at: row.expiresAt.toISOString() }] : [])],
    canCancel: destination && active.includes(status), canConsent: source && status === "PENDING" && !row.disputedAt,
    canDispute: source && ["PENDING", "APPROVED", "COMPLETED"].includes(status) && !row.disputedAt,
    canComplete: destination && status === "APPROVED" && !row.disputedAt,
    ...(destination || admin ? { ownershipEvidence: row.ownershipEvidence } : {}),
    ...(admin ? { sourceUserId: row.sourceUserId, destinationUserId: row.destinationUserId, verificationReference: row.verificationReference ?? undefined, approvalBasis: row.approvalBasis ?? undefined } : {}),
  };
}
async function currentProof(tx: Db, proof: OrcidRecoveryProof, requireActiveSource = true) {
  const [source, destination] = await Promise.all([
    tx.academicIdentityLink.findUnique({ where: { id: proof.sourceIdentity.id } }),
    tx.academicIdentityLink.findFirst({ where: { userId: proof.userId, provider: "ORCID" } }),
  ]);
  if (!source || source.userId !== proof.sourceUserId || source.identifier !== proof.identifier || source.verificationStatus !== "PROVIDER_CONNECTED"
    || source.updatedAt.toISOString() !== proof.sourceIdentity.updatedAt
    || source.profileUrl !== `${proof.environment === "SANDBOX" ? "https://sandbox.orcid.org" : "https://orcid.org"}/${proof.identifier}`
    || (destination?.id ?? null) !== (proof.targetIdentity?.id ?? null)
    || destination && (destination.updatedAt.toISOString() !== proof.targetIdentity?.updatedAt || destination.verificationStatus === "PROVIDER_CONNECTED")) {
    throw AppError.conflict("The ORCID association changed. Authenticate again before continuing.");
  }
  if (requireActiveSource) await verifiedActor(proof.sourceUserId, tx);
  await verifiedActor(proof.userId, tx);
  return { source, destination };
}
async function scoped(input: string, sessionId: string, requestId: string, operation: (tx: Db, row: OrcidRecoveryRequest, actorId: string) => Promise<void>, admin = false) {
  const actor = await verifiedActor(input), id = orcidRecoveryParamsSchema.parse({ requestId }).requestId, db = getPrisma();
  const initial = await db.orcidRecoveryRequest.findUnique({ where: { id } });
  if (!initial || !admin && ![initial.sourceUserId, initial.destinationUserId].includes(actor.id)) throw AppError.notFound();
  const result = await db.$transaction(async tx => {
    await locks(tx, [initial.sourceUserId, initial.destinationUserId, actor.id]);
    await lockOrcidSession(tx, actor.id, sessionId);
    const user = await verifiedActor(actor.id, tx);
    if (admin && user.systemRole !== "ADMIN") throw AppError.forbidden();
    let row = await tx.orcidRecoveryRequest.findUniqueOrThrow({ where: { id } });
    row = await expire(tx, row, actor.id);
    await operation(tx, row, actor.id);
    return view(tx, await tx.orcidRecoveryRequest.findUniqueOrThrow({ where: { id } }), actor.id, admin);
  }, { maxWait: 10000, timeout: 15000 });
  await dispatchOrcidRecoveryNotifications();
  return result;
}

export const orcidRecoveryService = {
  async create(input: string, sessionId: string, raw: unknown) {
    const command = createOrcidRecoverySchema.parse(raw), actor = await verifiedActor(input), db = getPrisma();
    const hash = digest([command.proofToken, command.ownershipEvidence]);
    const prior = await db.orcidRecoveryRequest.findUnique({ where: { destinationUserId_submissionKey: { destinationUserId: actor.id, submissionKey: command.clientKey } } });
    if (prior) {
      await db.$transaction(tx => lockOrcidSession(tx, actor.id, sessionId));
      if (prior.submissionHash !== hash) throw AppError.conflict("Request key was already used");
      return view(db, prior, actor.id);
    }
    const { proof } = await readOrcidRecoveryProof(command.proofToken, actor.id, sessionId);
    const result = await db.$transaction(async tx => {
      await locks(tx, [actor.id, proof.sourceUserId]); await lockOrcidSession(tx, actor.id, sessionId);
      const previous = await tx.orcidRecoveryRequest.findUnique({ where: { destinationUserId_submissionKey: { destinationUserId: actor.id, submissionKey: command.clientKey } } });
      if (previous) { if (previous.submissionHash !== hash) throw AppError.conflict("Request key was already used"); return view(tx, previous, actor.id); }
      const checked = await readOrcidRecoveryProof(command.proofToken, actor.id, sessionId);
      await currentProof(tx, checked.proof, false);
      const rows = await tx.orcidRecoveryRequest.findMany({ where: { destinationUserId: actor.id, orcid: proof.identifier, environment: proof.environment, status: { in: active } } });
      for (const row of rows) {
        const current = await expire(tx, row, actor.id);
        if (active.includes(current.status)) {
          await consumeOrcidRecoveryProof(command.proofToken, checked.raw);
          return view(tx, current, actor.id);
        }
      }
      await consumeOrcidRecoveryProof(command.proofToken, checked.raw);
      const row = await tx.orcidRecoveryRequest.create({ data: {
        destinationUserId: actor.id, sourceUserId: proof.sourceUserId, sourceIdentityId: proof.sourceIdentity.id,
        orcid: proof.identifier, environment: proof.environment, submissionKey: command.clientKey, submissionHash: hash,
        ownershipEvidence: command.ownershipEvidence, oauthVerifiedAt: new Date(proof.createdAt), expiresAt: new Date(Date.now() + 7 * 86400000),
      } });
      await changed(tx, row, actor.id, "REQUESTED", true);
      return view(tx, row, actor.id);
    }, { maxWait: 10000, timeout: 15000 });
    await dispatchOrcidRecoveryNotifications(); return result;
  },
  async list(input: string) {
    const actor = await verifiedActor(input), db = getPrisma();
    const rows = await db.orcidRecoveryRequest.findMany({ where: { OR: [{ destinationUserId: actor.id }, { sourceUserId: actor.id }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30 });
    return Promise.all(rows.map(row => view(db, row, actor.id)));
  },
  async detail(input: string, requestId: string) {
    const actor = await verifiedActor(input), db = getPrisma(), id = orcidRecoveryParamsSchema.parse({ requestId }).requestId;
    const row = await db.orcidRecoveryRequest.findUnique({ where: { id } });
    if (!row) throw AppError.notFound(); return view(db, row, actor.id);
  },
  async respond(input: string, sessionId: string, requestId: string, raw: unknown) {
    const command = orcidRecoveryActionSchema.parse(raw);
    return scoped(input, sessionId, requestId, async (tx, row, actorId) => {
      const source = row.sourceUserId === actorId;
      if (command.action === "CANCEL" ? row.destinationUserId !== actorId : !source) throw AppError.forbidden();
      const target = command.action === "CANCEL" ? "CANCELLED" : command.action === "CONSENT" ? "APPROVED" : row.status === "COMPLETED" ? "COMPLETED" : "REJECTED";
      if (command.action === "DISPUTE" && row.disputedAt || command.action === "CANCEL" && row.status === target
        || command.action === "CONSENT" && row.status === "APPROVED" && row.approvalBasis === "OLD_ACCOUNT_CONTROL") return;
      if (row.version !== command.expectedVersion) throw AppError.conflict("Request changed. Reload it before responding.");
      if (command.action === "DISPUTE" ? ![...active, "COMPLETED"].includes(row.status) : command.action === "CONSENT" ? row.status !== "PENDING" : !active.includes(row.status)) throw AppError.conflict("This request is no longer actionable");
      const updated = await tx.orcidRecoveryRequest.update({ where: { id: row.id }, data: {
        status: target, version: { increment: 1 }, reasonCode: command.action === "DISPUTE" ? "DISPUTED" : command.action === "CONSENT" ? "OWNERSHIP_VERIFIED" : "CANCELLED",
        ...(command.action === "DISPUTE" ? { disputedAt: new Date() } : {}),
        ...(command.action === "CONSENT" ? { approvalBasis: "OLD_ACCOUNT_CONTROL", reviewedById: actorId, reviewedAt: new Date() } : {}),
      } });
      await changed(tx, updated, actorId, command.action === "CONSENT" ? "OWNER_APPROVED" : command.action === "DISPUTE" ? "DISPUTED" : "CANCELLED", command.action === "DISPUTE");
    });
  },
  async adminList(input: string, page = 1) {
    const actor = await verifiedActor(input); if (actor.systemRole !== "ADMIN") throw AppError.forbidden();
    const db = getPrisma(), rows = await db.orcidRecoveryRequest.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 25, skip: (page - 1) * 25 });
    return { items: await Promise.all(rows.map(row => view(db, row, actor.id, true) as Promise<AdminOrcidRecoveryView>)), total: await db.orcidRecoveryRequest.count() };
  },
  async review(input: string, sessionId: string, requestId: string, raw: unknown) {
    const command = reviewOrcidRecoverySchema.parse(raw);
    return scoped(input, sessionId, requestId, async (tx, row, actorId) => {
      if ([row.sourceUserId, row.destinationUserId].includes(actorId)) throw AppError.forbidden("Review requires an independent administrator");
      if (row.status !== "PENDING" || row.disputedAt || row.version !== command.expectedVersion) throw AppError.conflict("This request changed or can no longer be reviewed");
      if (command.decision === "APPROVE") { await verifiedActor(row.sourceUserId, tx); await verifiedActor(row.destinationUserId, tx); }
      const updated = await tx.orcidRecoveryRequest.update({ where: { id: row.id }, data: {
        status: command.decision === "APPROVE" ? "APPROVED" : "REJECTED", version: { increment: 1 }, reasonCode: command.reasonCode,
        approvalBasis: command.decision === "APPROVE" ? "ADMIN_REVIEW" : null, reviewedById: actorId, reviewedAt: new Date(),
        verificationReference: command.verificationReference ? `${command.verificationBasis ?? "REJECTED"}: ${command.verificationReference}` : null,
      } });
      await changed(tx, updated, actorId, updated.status);
    }, true);
  },
  async complete(input: string, sessionId: string, requestId: string, raw: unknown) {
    const command = completeOrcidRecoverySchema.parse(raw);
    return scoped(input, sessionId, requestId, async (tx, row, actorId) => {
      if (row.destinationUserId !== actorId) throw AppError.forbidden();
      if (row.status === "COMPLETED") return;
      if (row.status !== "APPROVED" || row.disputedAt || row.version !== command.expectedVersion || !row.reviewedAt || !row.approvalBasis) throw AppError.conflict("Explicit ownership approval is required before transfer");
      const { proof, raw: proofRaw } = await readOrcidRecoveryProof(command.proofToken, actorId, sessionId);
      if (proof.createdAt < row.reviewedAt.getTime()) throw AppError.forbidden("Authenticate ORCID again after ownership approval");
      if (proof.identifier !== row.orcid || proof.environment !== row.environment || proof.sourceUserId !== row.sourceUserId || proof.sourceIdentity.id !== row.sourceIdentityId) throw AppError.conflict("The ORCID association no longer matches this request");
      const { source, destination } = await currentProof(tx, proof);
      await consumeOrcidRecoveryProof(command.proofToken, proofRaw);
      // Invalidation is fail-closed. SQL changes, audit and notifications share one transaction.
      await cancelPendingOrcid(row.sourceUserId); await cancelPendingOrcid(actorId);
      await tx.academicIdentityLink.delete({ where: { id: source.id, userId: row.sourceUserId, updatedAt: source.updatedAt } });
      await orcidImportService.handleOrcidDisconnected(tx, row.sourceUserId, { removeImportedRecords: false });
      await orcidImportService.handleOrcidDisconnected(tx, actorId, { removeImportedRecords: false });
      const data = { identifier: row.orcid, profileUrl: source.profileUrl, connectionMethod: "OAUTH", status: "CONNECTED", verificationStatus: "PROVIDER_CONNECTED", visibility: "PRIVATE" };
      if (destination) await tx.academicIdentityLink.update({ where: { id: destination.id, userId: actorId, updatedAt: destination.updatedAt }, data });
      else await tx.academicIdentityLink.create({ data: { ...data, userId: actorId, provider: "ORCID" } });
      const completed = await tx.orcidRecoveryRequest.update({ where: { id: row.id }, data: { status: "COMPLETED", completedAt: new Date(), version: { increment: 1 } } });
      await changed(tx, completed, actorId, "COMPLETED");
      await tx.auditLog.create({ data: { userId: row.sourceUserId, actionName: "academic_profile.orcid.disconnected", targetTableName: "academic_identity_links", targetRecordId: row.sourceIdentityId, details: { recoveryRequestId: row.id } } });
      // No academic profile, role, project, review, contribution or sealed snapshot is moved.
    });
  },
};
