import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { authService } from "../../auth/auth.service.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { academicProfileService } from "../academic-profile.service.js";
import { studentAffiliationService } from "../student-affiliation.service.js";
import { affiliationService } from "../../verification/affiliation.service.js";
import { verificationEvidenceStorage } from "../verification-evidence-storage.service.js";
import { cleanupVerificationEvidence } from "../verification-evidence-retention.service.js";
import { retireLegacyAffiliationRequests } from "../legacy-affiliation-retirement.service.js";
import { assertResearchWorkflowAccess } from "../../authorization/research-access.service.js";
import { adminService } from "../../admin/admin.service.js";
import { createApp } from "../../../app.js";

const enabled = process.env.STUDENT_AFFILIATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Affiliation integration tests require an isolated _test database");

describe.skipIf(!enabled).sequential("ordinary affiliation and retained legacy evidence", () => {
  const db = getPrisma(), marker = randomUUID(), ids: string[] = [];
  const password = "StudentTestPassword123", bytes = Buffer.from("%PDF-1.4\nlegacy test evidence\n%%EOF");
  const keys: { key: string; owner: string }[] = [];
  let institutionId: string, adminId: string, adminToken: string, server: Server, base: string;
  const mail = vi.spyOn(authMailService, "sendEmailVerification").mockResolvedValue(true);
  async function account(role: "STUDENT" | "RESEARCHER" | "LECTURER" = "STUDENT") {
    const email = `affiliation-${randomUUID()}@gmail.com`;
    const created = await authService.register({ email, password, fullName: "Self-declared academic" }); ids.push(created.user.id);
    await authService.verifyEmail(mail.mock.calls.findLast(call => call[0] === email)![1]);
    await authService.updateAcademicProfile(created.user.id, { academicRole: role, institutionId, institutionName: "FPT University", researchAreas: ["Education"], ...(role === "STUDENT" ? { programName: "Education" } : { positionTitle: role === "LECTURER" ? "Lecturer" : "Researcher" }) });
    return { id: created.user.id, email, token: (await authService.login({ email, password })).tokens.accessToken };
  }
  async function legacy(owner: string, status = "PENDING") {
    const profile = await db.academicProfile.findUniqueOrThrow({ where: { userId: owner } });
    const affiliation = await db.affiliation.findFirstOrThrow({ where: { userId: owner, isPrimary: true } });
    const key = await verificationEvidenceStorage.save(owner, bytes); keys.push({ key, owner });
    await db.verificationEvidenceDeletion.deleteMany({ where: { storageKey: key } });
    await db.affiliation.update({ where: { id: affiliation.id }, data: { verificationStatus: status, studentCode: "SE123456" } });
    await db.academicProfile.update({ where: { id: profile.id }, data: { affiliationStatus: status } });
    return db.verificationEvidence.create({ data: { userId: owner, academicProfileId: profile.id, verificationType: "AFFILIATION", sourceType: "DOCUMENT", status, evidenceStorageKey: key, evidenceFileName: "private-card.pdf", evidenceMimeType: "application/pdf", evidenceSizeBytes: bytes.length, metadata: { affiliationId: affiliation.id, studentId: "SE123456", institutionId, institutionName: "FPT University" } } });
  }
  async function http(path: string, token?: string) { return fetch(`${base}/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); }
  beforeAll(async () => {
    institutionId = (await db.institution.findUniqueOrThrow({ where: { slug: "fpt-university" } })).id;
    const admin = await authService.register({ email: `admin-${marker}@gmail.com`, password, fullName: "Admin" }); adminId = admin.user.id; ids.push(adminId);
    await db.user.update({ where: { id: adminId }, data: { systemRole: "ADMIN", role: "admin" } });
    adminToken = (await authService.login({ email: `admin-${marker}@gmail.com`, password })).tokens.accessToken;
    server = createApp().listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.on("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  }, 30_000);
  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    await db.user.deleteMany({ where: { id: { in: ids } } });
    for (const { key, owner } of keys) await verificationEvidenceStorage.remove(key, owner);
    await db.verificationEvidenceDeletion.deleteMany({ where: { userId: { in: ids } } });
    vi.restoreAllMocks();
  });
  it.each(["STUDENT", "RESEARCHER", "LECTURER"] as const)("allows %s to self-declare an institution without documents or an admin request", async role => {
    const user = await account(role);
    await assertResearchWorkflowAccess(user.id);
    expect(await db.verificationEvidence.count({ where: { userId: user.id } })).toBe(0);
    const profile = await academicProfileService.getMine(user.id);
    expect(profile.academicRole).toBe(role); expect(profile.affiliation.affiliationVerificationStatus).toBe("NOT_SUBMITTED");
    await expect(studentAffiliationService.submit(user.id, { type: "AFFILIATION", evidenceType: "DOCUMENT", institutionId, studentId: "SE123456", proofType: "STUDENT_CARD" }, { buffer: bytes, size: bytes.length, mimetype: "application/pdf", originalname: "card.pdf" })).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.verificationEvidence.count({ where: { userId: user.id } })).toBe(0);
    expect((await authService.login({ email: user.email, password })).user.capabilities).not.toContain("MENTOR_PROJECT");
  });
  it("excludes legacy affiliation requests from the admin action count and stops ordinary position approval", async () => {
    const user = await account("RESEARCHER");
    const before = (await adminService.stats()).pendingVerifications;
    await legacy(user.id);
    expect((await adminService.stats()).pendingVerifications).toBe(before);
    const profile = await db.academicProfile.findUniqueOrThrow({ where: { userId: user.id } });
    const request = await db.verificationEvidence.create({ data: { userId: user.id, academicProfileId: profile.id, verificationType: "POSITION", sourceType: "DOCUMENT", status: "PENDING", metadata: { academicRole: "RESEARCHER", targetValue: "Researcher" } } });
    await expect(academicProfileService.decideVerification(request.id, { decision: "approve" }, adminId)).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.verificationEvidence.findUnique({ where: { id: request.id } })).toMatchObject({ status: "PENDING" });
    expect((await adminService.stats()).pendingVerifications).toBe(before);
    expect((await academicProfileService.listVerificationRequests("ALL", 1, 100)).data.some(item => item.request.id === request.id)).toBe(false);
  });
  it("retains legacy documents as private history and forbids further admin decisions", async () => {
    const user = await account(), request = await legacy(user.id);
    expect((await http(`/admin/academic-verifications/${request.id}/evidence`)).status).toBe(401);
    expect((await http(`/admin/academic-verifications/${request.id}/evidence`, user.token)).status).toBe(403);
    await expect(academicProfileService.verificationEvidenceFileLocation(request.id, user.id)).rejects.toMatchObject({ statusCode: 403 });
    const download = await http(`/admin/academic-verifications/${request.id}/evidence`, adminToken);
    expect(download.status).toBe(200); expect(download.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes);
    for (const decision of ["approve", "reject", "more_info"] as const) await expect(academicProfileService.decideVerification(request.id, { decision, reason: "Retired legacy workflow" }, adminId)).rejects.toMatchObject({ statusCode: 409 });
    const published = JSON.stringify(await academicProfileService.getPublic(user.id));
    for (const privateValue of ["evidenceStorageKey", "verificationRequests", "SE123456", "private-card"]) expect(published).not.toContain(privateValue);
    await retireLegacyAffiliationRequests();
    expect(await db.verificationEvidence.findUnique({ where: { id: request.id } })).toMatchObject({ status: "INVALIDATED", evidenceStorageKey: request.evidenceStorageKey, metadata: { studentId: "SE123456", retiredLegacyRequest: true } });
    expect(await retireLegacyAffiliationRequests()).toEqual({ retired: 0, recognised: 0, reset: 0 });
    await assertResearchWorkflowAccess(user.id);
  });
  it("preserves historical approvals and retires NEEDS_MORE_INFORMATION without granting Lecturer rights", async () => {
    const approved = await account(), pending = await account("LECTURER");
    const old = await legacy(approved.id, "VERIFIED"), waiting = await legacy(pending.id, "NEEDS_MORE_INFORMATION");
    await retireLegacyAffiliationRequests();
    expect(await db.verificationEvidence.findUnique({ where: { id: old.id } })).toMatchObject({ status: "VERIFIED" });
    expect(await db.verificationEvidence.findUnique({ where: { id: waiting.id } })).toMatchObject({ status: "INVALIDATED" });
    expect((await authService.login({ email: pending.email, password })).user.capabilities).not.toContain("MENTOR_PROJECT");
  });
  it("recognizes institutional email ownership without verifying Lecturer employment", async () => {
    const email = `institutional-${marker}@fpt.edu.vn`;
    const user = await authService.register({ email, password, fullName: "Institutional Lecturer" }); ids.push(user.user.id);
    await expect(affiliationService.verifyFromEmail(user.user.id, email)).rejects.toMatchObject({ statusCode: 400 });
    await authService.verifyEmail(mail.mock.calls.findLast(call => call[0] === email)![1]);
    await authService.updateAcademicProfile(user.user.id, { academicRole: "LECTURER", institutionId, institutionName: "FPT University", positionTitle: "Lecturer", researchAreas: ["Education"] });
    expect(await db.affiliation.findFirst({ where: { userId: user.user.id, isPrimary: true } })).toMatchObject({ verificationStatus: "VERIFIED", verificationMethod: "INSTITUTIONAL_EMAIL" });
    const profile = await academicProfileService.getMine(user.user.id);
    expect(profile.academicRoleVerificationStatus).not.toBe("VERIFIED");
    expect(await db.verificationEvidence.count({ where: { userId: user.user.id, verificationType: "POSITION" } })).toBe(0);
    expect((await authService.login({ email, password })).user.capabilities).not.toContain("STRUCTURED_REVIEW");
  });
  it("retains the original retention and deletion rules for retired private evidence", async () => {
    const user = await account(), request = await legacy(user.id);
    await retireLegacyAffiliationRequests();
    await db.verificationEvidence.update({ where: { id: request.id }, data: { reviewedAt: new Date("2020-01-01") } });
    await cleanupVerificationEvidence();
    expect(await db.verificationEvidence.findUnique({ where: { id: request.id } })).toMatchObject({ status: "INVALIDATED", evidenceStorageKey: null });
    await expect(academicProfileService.verificationEvidenceFileLocation(request.id, adminId)).rejects.toMatchObject({ statusCode: 404 });
    expect((await db.verificationEvidence.findUniqueOrThrow({ where: { id: request.id } })).metadata).not.toHaveProperty("studentId");
    const disabled = await account(), outstanding = await legacy(disabled.id);
    await db.user.update({ where: { id: disabled.id }, data: { isActive: false, accountStatus: "DISABLED" } });
    expect(await db.verificationEvidence.findUnique({ where: { id: outstanding.id } })).toMatchObject({ status: "INVALIDATED", evidenceStorageKey: null });
    expect(await db.verificationEvidenceDeletion.findUnique({ where: { storageKey: outstanding.evidenceStorageKey! } })).not.toBeNull();
  });
});
