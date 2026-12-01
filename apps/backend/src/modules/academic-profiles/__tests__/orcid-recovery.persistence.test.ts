import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import type { Server } from "node:http";
import { env } from "../../../config/env.js";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { redis } from "../../../infrastructure/redis.js";
import { orcidOauthService as oauth, orcidOAuthService } from "../orcid-oauth.service.js";
import { orcidRecoveryService as recovery } from "../orcid-recovery.service.js";
import { orcidImportService } from "../orcid-import.service.js";
import { academicProfileService } from "../academic-profile.service.js";
import { batchLoadLecturerPublications } from "../../projects/mentor-recommendation.engine.js";
import { fetchOrcidPublicRecord } from "../orcid-record.client.js";
import { orcidLatestKey, orcidStateKey } from "../orcid-oauth-state.js";
import { orcidConfigurationDigest, orcidStateDigest } from "../orcid-oauth-state.js";
import { orcidRecoveryProofKey } from "../orcid-recovery-proof.js";
import { deliverOrcidRecoveryEmail } from "../orcid-recovery-delivery.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { mountOrcidRecoveryRoutes } from "../orcid-recovery.routes.js";
import { requireVerifiedAuth, requireSystemRole } from "../../../common/middleware/auth.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { tokenService } from "../../auth/token.service.js";
import type { OrcidOwnershipConflict, OrcidRecoveryView } from "@trend/shared-types";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) } }));
vi.mock("../orcid-record.client.js", async original => ({ ...await original<typeof import("../orcid-record.client.js")>(), fetchOrcidPublicRecord: vi.fn() }));
const enabled = process.env.ORCID_RECOVERY_INTEGRATION === "1";
if (enabled && (new URL(env.DATABASE_URL!).pathname !== "/codex_mentorship_gap_import_test" || !["localhost", "127.0.0.1"].includes(new URL(env.DATABASE_URL!).hostname))) throw Error("Use the isolated local recovery test database");
const nativeFetch = globalThis.fetch;
describe.skipIf(!enabled).sequential("ORCID recovery ownership, integrity and isolation", () => {
  const db = getPrisma(), orcid = "0000-0002-1825-0097";
  const users: string[] = [], keys: string[] = [];
  let source: string, destination: string, other: string, admin: string;
  let sourceLink: string, session: string, sourceSession: string, otherSession: string, adminSession: string;
  let server: Server | undefined;
  async function user(systemRole: "ADMIN" | "USER" = "USER") {
    const row = await db.user.create({ data: { email: `${randomUUID()}@recovery.invalid`, fullName: `PRIVATE-NAME-${randomUUID()}`, emailVerifiedAt: new Date(), systemRole } }); users.push(row.id);
    await db.academicProfile.create({ data: { userId: row.id, academicRole: "STUDENT", primaryPosition: "STUDENT", roleVerificationStatus: "SELF_DECLARED", positionStatus: "NOT_SUBMITTED" } });
    const familyId = randomUUID(); await db.refreshToken.create({ data: { userId: row.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } });
    return [row.id, familyId] as const;
  }
  beforeEach(async () => {
    vi.restoreAllMocks(); env.ORCID_CLIENT_ID = "APP-RECOVERY-SYNTHETIC"; env.ORCID_CLIENT_SECRET = "synthetic-only";
    env.ORCID_BASE_URL = "https://sandbox.orcid.org"; env.ORCID_REDIRECT_URI = "http://localhost:8080/integrations/orcid/callback"; env.EMAIL_DELIVERY_MODE = "disabled";
    [source, sourceSession] = await user(); [destination, session] = await user(); [other, otherSession] = await user(); [admin, adminSession] = await user("ADMIN");
    sourceLink = (await db.academicIdentityLink.create({ data: { userId: source, provider: "ORCID", identifier: orcid, profileUrl: `https://sandbox.orcid.org/${orcid}`, connectionMethod: "OAUTH", verificationStatus: "PROVIDER_CONNECTED", status: "CONNECTED", visibility: "PUBLIC" } })).id;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ orcid, token_type: "bearer", scope: "/authenticate", access_token: "synthetic-only-token" })));
    vi.mocked(fetchOrcidPublicRecord).mockResolvedValue({ person: {}, "activities-summary": {} });
  });
  afterEach(async () => {
    vi.restoreAllMocks(); vi.unstubAllGlobals();
    if (server) await new Promise<void>(resolve => server!.close(() => resolve())); server = undefined;
    await db.academicIdentityLink.deleteMany({ where: { userId: { in: users } } });
  });
  afterAll(async () => { if (keys.length) await redis.del(...keys); await redis.quit(); await disconnectPostgres(); });
  async function proof(userId = destination, sid = session): Promise<OrcidOwnershipConflict> {
    const flow = await oauth.start(userId, sid); keys.push(orcidStateKey(flow.state), orcidLatestKey(userId));
    try { await oauth.callback(userId, sid, { state: flow.state, code: "synthetic-code" }); throw Error("Expected conflict"); }
    catch (error) {
      expect(error).toMatchObject({ statusCode: 409, details: { reason: "ORCID_ALREADY_LINKED", orcid, environment: "SANDBOX" } });
      const details = (error as { details: OrcidOwnershipConflict }).details;
      keys.push(orcidRecoveryProofKey(details.proofToken)); return details;
    }
  }
  const evidence = "I can provide independent account recovery records through the existing verified support channel.";
  async function request(userId = destination, sid = session) {
    const conflict = await proof(userId, sid);
    return recovery.create(userId, sid, { proofToken: conflict.proofToken, clientKey: randomUUID(), ownershipEvidence: evidence });
  }
  async function approve(row: OrcidRecoveryView) {
    return recovery.review(admin, adminSession, row.id, { decision: "APPROVE", expectedVersion: row.version, reasonCode: "OWNERSHIP_VERIFIED", ownershipVerified: true, verificationBasis: "VERIFIED_ACCOUNT_RECORDS", verificationReference: "Synthetic verification case reference, independently checked by the test reviewer." });
  }
  async function complete(row: OrcidRecoveryView, userId = destination, sid = session) {
    const conflict = await proof(userId, sid);
    return recovery.complete(userId, sid, row.id, { proofToken: conflict.proofToken, expectedVersion: row.version, confirmed: true });
  }
  it("returns only the authenticated ORCID and a short-lived bound proof, without linking or disclosing the holder", async () => {
    const conflict = await proof();
    expect(Object.keys(conflict).sort()).toEqual(["environment", "orcid", "proofExpiresAt", "proofToken", "reason"]);
    expect(await redis.ttl(orcidRecoveryProofKey(conflict.proofToken))).toBeGreaterThan(290);
    expect(JSON.stringify(conflict)).not.toMatch(/PRIVATE-NAME|recovery.invalid|synthetic-only-token/);
    expect(await db.academicIdentityLink.count({ where: { userId: destination } })).toBe(0);
  });
  it("requires proof bound to account/session/environment; expiry, supersession and replay fail closed", async () => {
    const p = await proof(), body = { proofToken: p.proofToken, clientKey: randomUUID(), ownershipEvidence: evidence };
    await expect(recovery.create(other, otherSession, body)).rejects.toMatchObject({ statusCode: 403 });
    await expect(recovery.create(destination, otherSession, body)).rejects.toMatchObject({ statusCode: 403 });
    const row = await recovery.create(destination, session, body);
    expect((await recovery.create(destination, session, body)).id).toBe(row.id);
    await expect(recovery.create(destination, session, { ...body, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    const expired = await proof(); await redis.del(orcidRecoveryProofKey(expired.proofToken));
    await expect(recovery.create(destination, session, { ...body, clientKey: randomUUID(), proofToken: expired.proofToken })).rejects.toMatchObject({ statusCode: 403 });
    const superseded = await proof(); await proof();
    await expect(recovery.create(destination, session, { ...body, clientKey: randomUUID(), proofToken: superseded.proofToken })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("keeps provider environments and revoked sessions separate from valid ownership proof", async () => {
    const p = await proof(), body = { proofToken: p.proofToken, clientKey: randomUUID(), ownershipEvidence: evidence };
    env.ORCID_BASE_URL = "https://orcid.org";
    await expect(recovery.create(destination, session, body)).rejects.toMatchObject({ statusCode: 403 });
    env.ORCID_BASE_URL = "https://sandbox.orcid.org";
    const row = await recovery.create(destination, session, body), approved = await approve(row);
    const fresh = await proof();
    await db.refreshToken.updateMany({ where: { userId: destination }, data: { revokedAt: new Date() } });
    await expect(recovery.complete(destination, session, row.id, { proofToken: fresh.proofToken, expectedVersion: approved.version, confirmed: true })).rejects.toMatchObject({ statusCode: 401 });
    expect(await db.academicIdentityLink.findUnique({ where: { id: sourceLink } })).not.toBeNull();
  });
  it("keeps duplicate submissions idempotent and rejects a changed key reuse", async () => {
    const p = await proof(), body = { proofToken: p.proofToken, clientKey: randomUUID(), ownershipEvidence: evidence };
    const results = await Promise.allSettled([recovery.create(destination, session, body), recovery.create(destination, session, body)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(2);
    expect(await db.orcidRecoveryRequest.count({ where: { destinationUserId: destination } })).toBe(1);
    await expect(recovery.create(destination, session, { ...body, ownershipEvidence: `${evidence} Different claim` })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("does not allow OAuth alone, forged review or self-review to transfer an association", async () => {
    const row = await request();
    await expect(complete(row)).rejects.toMatchObject({ statusCode: 409 });
    await expect(recovery.review(admin, adminSession, row.id, { decision: "APPROVE", expectedVersion: row.version, reasonCode: "OWNERSHIP_VERIFIED" })).rejects.toThrow();
    await expect(recovery.adminList(destination)).rejects.toMatchObject({ statusCode: 403 });
    await db.user.update({ where: { id: destination }, data: { systemRole: "ADMIN" } });
    await expect(recovery.review(destination, session, row.id, { decision: "APPROVE", expectedVersion: row.version, reasonCode: "OWNERSHIP_VERIFIED", ownershipVerified: true, verificationBasis: "OLD_ACCOUNT_RECOVERY", verificationReference: evidence })).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.academicIdentityLink.findUnique({ where: { id: sourceLink } })).not.toBeNull();
  });
  it("rejects insufficient evidence and expires requests without transferring ownership", async () => {
    const row = await request();
    const rejected = await recovery.review(admin, adminSession, row.id, { decision: "REJECT", expectedVersion: row.version, reasonCode: "INSUFFICIENT_EVIDENCE" });
    expect(rejected.status).toBe("REJECTED"); await expect(complete(rejected)).rejects.toMatchObject({ statusCode: 409 });
    const next = await request(); await db.orcidRecoveryRequest.update({ where: { id: next.id }, data: { expiresAt: new Date(0) } });
    expect((await recovery.detail(destination, next.id)).status).toBe("EXPIRED");
    await expect(complete(next)).rejects.toMatchObject({ statusCode: 409 });
    expect((await db.academicIdentityLink.findUniqueOrThrow({ where: { id: sourceLink } })).userId).toBe(source);
  });
  it("requires a fresh post-approval OAuth proof and performs an atomic private transfer without moving academic authority", async () => {
    const row = await request(), beforeApproval = await proof(), approved = await approve(row);
    await expect(recovery.complete(destination, session, row.id, { proofToken: beforeApproval.proofToken, expectedVersion: approved.version, confirmed: true })).rejects.toMatchObject({ statusCode: 403 });
    const imported = await db.orcidImportedRecord.create({ data: { userId: source, identityLinkId: sourceLink, orcid, environment: "SANDBOX", recordType: "WORK", sourceKey: randomUUID(), title: "Old public work", visibility: "PUBLIC" } });
    const sourceProfile = await db.academicProfile.findUniqueOrThrow({ where: { userId: source } });
    const mirror = await db.academicFeaturedWork.create({ data: { profileId: sourceProfile.id, kind: "PAPER", title: "Edited local ORCID mirror", source: "ORCID", position: 0 } });
    const profile = await db.academicProfile.findUniqueOrThrow({ where: { userId: destination } });
    const result = await complete(approved);
    expect(result.status).toBe("COMPLETED");
    expect(await db.academicIdentityLink.findUnique({ where: { id: sourceLink } })).toBeNull();
    expect(await db.academicIdentityLink.findFirst({ where: { userId: destination, provider: "ORCID" } })).toMatchObject({ identifier: orcid, visibility: "PRIVATE", verificationStatus: "PROVIDER_CONNECTED" });
    expect(await db.orcidImportedRecord.findUnique({ where: { id: imported.id } })).toMatchObject({ userId: source, identityLinkId: null, visibility: "PRIVATE" });
    expect((await db.orcidSyncState.findUniqueOrThrow({ where: { userId: source } })).status).toBe("DISCONNECTED");
    expect(await db.academicProfile.findUniqueOrThrow({ where: { userId: destination } })).toEqual(profile);
    expect(await db.mentorRelationship.count({ where: { mentorUserId: destination } })).toBe(0);
    expect(await db.academicFeaturedWork.findUnique({ where: { id: mirror.id } })).toMatchObject({ title: "Edited local ORCID mirror" });
    expect((await academicProfileService.getPublic(source, other)).featuredWorks.some(work => work.title === mirror.title)).toBe(false);
    expect((await academicProfileService.getMine(source)).featuredWorks.some(work => work.title === mirror.title)).toBe(true);
    expect((await batchLoadLecturerPublications([source])).get(source)).toEqual([]);
    expect(await db.notification.count({ where: { type: "ORCID_RECOVERY_COMPLETED", userId: { in: [source, destination] } } })).toBe(2);
    expect((await recovery.complete(destination, session, row.id, { proofToken: "x".repeat(43), expectedVersion: approved.version, confirmed: true })).status).toBe("COMPLETED");
  });
  it("allows explicit original-account consent, cancel and dispute; none grants automatic ownership", async () => {
    const row = await request();
    await expect(recovery.respond(destination, session, row.id, { action: "CONSENT", expectedVersion: row.version, confirmed: true })).rejects.toMatchObject({ statusCode: 403 });
    const approved = await recovery.respond(source, sourceSession, row.id, { action: "CONSENT", expectedVersion: row.version, confirmed: true });
    expect(approved.status).toBe("APPROVED");
    const disputed = await recovery.respond(source, sourceSession, row.id, { action: "DISPUTE", expectedVersion: approved.version, confirmed: true });
    expect(disputed.status).toBe("REJECTED"); await expect(complete(disputed)).rejects.toMatchObject({ statusCode: 409 });
    const next = await request(); expect((await recovery.respond(destination, session, next.id, { action: "CANCEL", expectedVersion: next.version, confirmed: true })).status).toBe("CANCELLED");
  });
  it("records a post-transfer unauthorized report without reversing ownership or exposing another account", async () => {
    const done = await complete(await approve(await request()));
    const report = await recovery.respond(source, sourceSession, done.id, { action: "DISPUTE", expectedVersion: done.version, confirmed: true });
    expect(report).toMatchObject({ status: "COMPLETED", disputed: true });
    expect(await db.academicIdentityLink.findFirst({ where: { userId: destination, provider: "ORCID" } })).not.toBeNull();
    expect(JSON.stringify(report)).not.toContain(destination); expect(report).not.toHaveProperty("ownershipEvidence");
  });
  it("serializes concurrent completions and prevents competing approved transfers", async () => {
    const a = await approve(await request()), b = await approve(await request(other, otherSession));
    const [p, q] = await Promise.all([proof(), proof(other, otherSession)]);
    const results = await Promise.allSettled([
      recovery.complete(destination, session, a.id, { proofToken: p.proofToken, expectedVersion: a.version, confirmed: true }),
      recovery.complete(other, otherSession, b.id, { proofToken: q.proofToken, expectedVersion: b.version, confirmed: true }),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await db.academicIdentityLink.count({ where: { provider: "ORCID", identifier: orcid, verificationStatus: "PROVIDER_CONNECTED" } })).toBe(1);
  });
  it("rolls back unlink, synchronization and case status on failure; consumed proof cannot be replayed", async () => {
    const approved = await approve(await request()), p = await proof();
    vi.spyOn(orcidImportService, "handleOrcidDisconnected").mockRejectedValueOnce(Error("Simulated failure"));
    await expect(recovery.complete(destination, session, approved.id, { proofToken: p.proofToken, expectedVersion: approved.version, confirmed: true })).rejects.toThrow("Simulated failure");
    expect(await db.academicIdentityLink.findUnique({ where: { id: sourceLink } })).not.toBeNull();
    expect((await db.orcidRecoveryRequest.findUniqueOrThrow({ where: { id: approved.id } })).status).toBe("APPROVED");
    expect(await db.notification.count({ where: { type: "ORCID_RECOVERY_COMPLETED", userId: destination } })).toBe(0);
    await expect(recovery.complete(destination, session, approved.id, { proofToken: p.proofToken, expectedVersion: approved.version, confirmed: true })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("prevents a stale OAuth callback or public-record refresh from restoring the source association", async () => {
    const approved = await approve(await request());
    let resolveRecord!: (record: Record<string, unknown>) => void;
    vi.mocked(fetchOrcidPublicRecord).mockReturnValueOnce(new Promise(resolve => { resolveRecord = resolve; }));
    const refresh = orcidImportService.refreshImportedRecords(source); const rejected = expect(refresh).rejects.toMatchObject({ statusCode: 409 });
    await vi.waitFor(() => expect(resolveRecord).toBeTypeOf("function"));
    await complete(approved); resolveRecord({ person: {}, "activities-summary": {} }); await rejected;
    expect((await db.orcidSyncState.findUniqueOrThrow({ where: { userId: source } })).status).toBe("DISCONNECTED");
    expect(await db.academicIdentityLink.findFirst({ where: { userId: source, provider: "ORCID" } })).toBeNull();
  });
  it("invalidates a source OAuth exchange that was already in flight when transfer completed", async () => {
    const approved = await approve(await request());
    const flow = "q".repeat(43), link = await db.academicIdentityLink.findUniqueOrThrow({ where: { id: sourceLink } });
    keys.push(orcidStateKey(flow), orcidLatestKey(source));
    await redis.set(orcidStateKey(flow), JSON.stringify({ userId: source, sessionId: sourceSession, createdAt: Date.now(), config: orcidConfigurationDigest(), identity: { id: link.id, updatedAt: link.updatedAt.toISOString() } }), "EX", 600);
    await redis.set(orcidLatestKey(source), orcidStateDigest(flow), "EX", 600);
    let release!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }));
    const inFlight = oauth.callback(source, sourceSession, { state: flow, code: "old-code" });
    const rejected = expect(inFlight).rejects.toMatchObject({ statusCode: 403 });
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await complete(approved);
    release(Response.json({ orcid, token_type: "bearer", scope: "/authenticate", access_token: "synthetic" }));
    await rejected;
    expect(await db.academicIdentityLink.findFirst({ where: { userId: source, provider: "ORCID" } })).toBeNull();
  });
  it("delivers a private security notice once to the stored verified address without exposing another account", async () => {
    const row = await request();
    const notification = await db.notification.findFirstOrThrow({ where: { userId: source, type: "ORCID_RECOVERY_REQUESTED" } });
    const send = vi.spyOn(authMailService, "sendOrcidRecovery").mockResolvedValue(true);
    env.EMAIL_DELIVERY_MODE = "smtp";
    await Promise.all([deliverOrcidRecoveryEmail(notification.id), deliverOrcidRecoveryEmail(notification.id)]);
    expect(send).toHaveBeenCalledTimes(1);
    const owner = await db.user.findUniqueOrThrow({ where: { id: source } }), requester = await db.user.findUniqueOrThrow({ where: { id: destination } });
    expect(send.mock.calls[0]![0]).toBe(owner.email);
    const content = JSON.stringify(send.mock.calls[0]![2]);
    expect(content).toContain(row.id); expect(content).not.toContain(requester.email); expect(content).not.toContain(requester.fullName); expect(content).not.toContain(evidence);
    expect((await db.notification.findUniqueOrThrow({ where: { id: notification.id } })).emailStatus).toBe("SENT");
  });
  it("releases the original association only through an explicit disconnect and permits ordinary reconnect", async () => {
    await orcidOAuthService.disconnect(source);
    const flow = await oauth.start(destination, session); keys.push(orcidStateKey(flow.state), orcidLatestKey(destination));
    expect(await oauth.callback(destination, session, { state: flow.state, code: "synthetic" })).toMatchObject({ identity: { identifier: orcid } });
  });
  it("protects authenticated HTTP, private case details, strict payloads and live administrator authorization", async () => {
    const app = express(), router = express.Router(), adminRouter = express.Router();
    app.use(express.json()); adminRouter.use(requireVerifiedAuth, requireSystemRole("ADMIN")); mountOrcidRecoveryRoutes(router, adminRouter); app.use(router); app.use("/admin", adminRouter); app.use(errorHandler);
    server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server!.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, row = await request();
    const headers = { authorization: `Bearer ${tokenService.signAccessToken({ sub: destination, systemRole: "USER", sessionId: session }).token}`, "Content-Type": "application/json" };
    expect((await nativeFetch(`${base}/me/orcid/recovery`)).status).toBe(401);
    const own = await nativeFetch(`${base}/me/orcid/recovery/${row.id}`, { headers }); expect(own.status).toBe(200); expect(own.headers.get("cache-control")).toBe("private, no-store");
    expect(JSON.stringify(await own.json())).not.toMatch(/PRIVATE-NAME|recovery.invalid|sourceUserId|verificationReference/);
    expect((await nativeFetch(`${base}/me/orcid/recovery`, { method: "POST", headers, body: JSON.stringify({ proofToken: "x".repeat(43), clientKey: randomUUID(), ownershipEvidence: evidence, sourceUserId: source }) })).status).toBe(400);
    expect((await nativeFetch(`${base}/admin/orcid-recovery`, { headers })).status).toBe(403);
    await expect(recovery.detail(other, row.id)).rejects.toMatchObject({ statusCode: 404 });
    await db.user.update({ where: { id: admin }, data: { systemRole: "USER" } });
    await expect(approve(row)).rejects.toMatchObject({ statusCode: 403 });
  });
});
