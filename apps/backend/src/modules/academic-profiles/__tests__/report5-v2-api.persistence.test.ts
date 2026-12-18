/**
 * Report 5 (Test Cases workbook v2.1) - cases added on 30/11/2026 so that each mandatory feature reaches the v2 minimum.
 * API-level cases: TC-F01-07, TC-F02-07, TC-F05-07, TC-F10-07, TC-F11-07, TC-F12-05, TC-F12-07, TC-F14-07, TC-F15-07.
 * Real PostgreSQL and Redis (isolated *_test database); e-mail sending is stubbed. Run with REPORT5_INTEGRATION=1.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { AcademicVerificationRequest } from "@trend/shared-types";
import { academicProfileService as profiles } from "../academic-profile.service.js";
import { VerificationRequestSchema } from "../dto/academic-profile.schema.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { Report5Harness, report5Enabled, type TestUser } from "../../../test-utils/report5.js";

describe.skipIf(!report5Enabled).sequential("Report 5 v2 added API cases", () => {
  const h = new Report5Harness();
  const marker = randomUUID().replaceAll("-", "").slice(0, 12);
  const domain = `r5v2-university-${marker}.edu`;
  let institutionId = "";
  let admin: TestUser;

  async function lecturer(label: string): Promise<TestUser> {
    const u = await h.user(label, { academicRole: "LECTURER", emailDomain: domain });
    await h.db.user.update({ where: { id: u.id }, data: { academicProfileType: "lecturer", institution: "R5 University" } });
    await h.db.academicProfile.update({ where: { userId: u.id }, data: { positionTitle: "Lecturer", positionCategory: "LECTURER", positionStatus: "NOT_SUBMITTED", roleVerificationStatus: "SELF_DECLARED", institutionalEmail: `staff-${label}-${marker}@${domain}` } });
    await h.db.affiliation.create({ data: { userId: u.id, institutionId, institutionName: "R5 University", isPrimary: true, isCurrent: true, positionTitle: "Lecturer", positionCategory: "LECTURER" } });
    await h.proveMailbox(u);
    return u;
  }
  const requestInput = () => VerificationRequestSchema.parse({ type: "POSITION", path: "STANDARD", institutionId, evidenceType: "INSTITUTIONAL_PROFILE", primarySourceType: "OFFICIAL_FACULTY_PROFILE", reference: `https://staff.${domain}/people/${randomUUID().slice(0, 8)}` });
  async function pending(userId: string): Promise<AcademicVerificationRequest> {
    const profile = await profiles.getMine(userId);
    return profile.verificationRequests.find(r => r.type === "POSITION" && r.status === "PENDING")!;
  }
  const review = (request: AcademicVerificationRequest) => ({
    note: "Report 5 review note",
    identityBindingMethod: "INSTITUTION_CONTACT" as const,
    identityBindingReference: "Report 5 independent institution contact",
    checklist: { identityMatches: true, institutionMatches: true, currentPositionConfirmed: true, institutionControlled: true, noConflicts: true, identityBound: true, independentEvidence: true },
    evidenceChecks: request.sources!.map(s => ({ id: s.id, status: "VALID" as const, note: "Report 5 source check" })),
  });
  const evidenceStatus = async (id: string) => (await h.db.verificationEvidence.findUniqueOrThrow({ where: { id } })).status;

  beforeAll(async () => {
    vi.spyOn(authMailService, "sendLecturerVerification").mockResolvedValue(undefined as never);
    institutionId = (await h.db.institution.create({ data: { name: "R5 University", slug: `r5v2-uni-${marker}`, status: "ACTIVE", isActive: true } })).id;
    await h.db.institutionDomain.create({ data: { institutionId, domain, type: "BOTH", allowSubdomains: true, trusted: true, status: "ACTIVE", verifiedAt: new Date() } });
    await h.start();
    admin = await h.user("admin", { systemRole: "ADMIN" });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await h.stop();
  });

  it("TC-F01-07 an account without a verified e-mail cannot preview evidence (BR-01)", async () => {
    const u = await h.user("f01-07");
    await h.db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: null } });
    const res = await h.api(u, "/reports/evidence-preview", "POST", { query: "code review practice" });
    expect(res.status).toBe(403);
    expect(await h.balance(u.id)).toBe(1000);
  });

  it("TC-F02-07 yearFrom later than yearTo is rejected; no report and no charge", async () => {
    const u = await h.user("f02-07", { credits: 1000 });
    const res = await h.api(u, "/reports", "POST", { query: "code review practice", yearFrom: 2024, yearTo: 2020 });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("yearFrom must be <= yearTo");
    expect(await h.db.report.count({ where: { userId: u.id } })).toBe(0);
    expect(await h.balance(u.id)).toBe(1000);
  });

  it("TC-F05-07 retrying an analysis without a session is refused", async () => {
    const res = await h.api(null, `/gaps/analyze/${randomUUID()}/retry`, "POST", {});
    expect(res.status).toBe(401);
  });

  it("TC-F10-07 a lecturer whose LumiGap e-mail is not verified cannot request verification", async () => {
    const l = await lecturer("f10-07");
    await h.db.user.update({ where: { id: l.id }, data: { emailVerifiedAt: null } });
    const res = await h.api(l, "/academic-profiles/me/verification-request", "POST", requestInput());
    expect(res.status).toBe(403);
    expect(await h.db.verificationEvidence.count({ where: { userId: l.id } })).toBe(0);
  });

  it("TC-F11-07 rejecting with a reason shorter than 10 characters is refused; the request stays PENDING", async () => {
    const l = await lecturer("f11-07");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    const res = await h.api(admin, `/admin/academic-verifications/${request.id}`, "PATCH", { decision: "reject", reason: "no", ...review(request) });
    expect(res.status).toBe(400);
    expect(await evidenceStatus(request.id)).toBe("PENDING");
  });

  it("TC-F12-05 changing the institutional e-mail invalidates PENDING position evidence (R3 FR-44, section 4.4)", async () => {
    const l = await lecturer("f12-05");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    await profiles.updateMine(l.id, { institutionalEmail: `new-${marker}@${domain}` } as never);
    expect(await evidenceStatus(request.id)).toBe("INVALIDATED");
    expect(await h.db.academicProfile.findUniqueOrThrow({ where: { userId: l.id } })).toMatchObject({
      positionStatus: "NOT_SUBMITTED", roleVerificationStatus: "SELF_DECLARED", verificationRequestedAt: null,
    });
    expect(await h.db.affiliation.findFirstOrThrow({ where: { userId: l.id, isCurrent: true } })).toMatchObject({ positionStatus: "NOT_SUBMITTED" });
  });

  it("IT-322 keeps the current request when only the letter case of the address changes", async () => {
    const l = await lecturer("case");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    await profiles.updateMine(l.id, { affiliation: { institutionalEmail: `STAFF-CASE-${marker}@${domain}` } });
    expect(await evidenceStatus(request.id)).toBe("PENDING");
  });

  it("IT-323 clearing the address retires only the owner's open request", async () => {
    const a = await lecturer("clear");
    const b = await lecturer("other");
    await profiles.requestVerification(a.id, requestInput());
    await profiles.requestVerification(b.id, requestInput());
    const own = await pending(a.id);
    const other = await pending(b.id);
    await profiles.updateMine(a.id, { affiliation: { institutionalEmail: "" } });
    expect(await evidenceStatus(own.id)).toBe("INVALIDATED");
    expect(await evidenceStatus(other.id)).toBe("PENDING");
    expect(await h.db.academicProfile.findUniqueOrThrow({ where: { userId: a.id } })).toMatchObject({ institutionalEmail: null, institutionalEmailVerifiedAt: null });
  });

  it("TC-F12-07 a rejected profile update (HTTP 400) leaves the evidence PENDING", async () => {
    const l = await lecturer("f12-07");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    const res = await h.api(l, "/academic-profiles/me", "PATCH", { positionTitle: "Senior Lecturer", notAProfileField: true });
    expect(res.status).toBe(400);
    expect(await evidenceStatus(request.id)).toBe("PENDING");
  });

  it("TC-F14-07 the PayOS webhook is refused with HTTP 503 when PAYOS_CHECKSUM_KEY is not set; nothing is credited", async () => {
    expect(process.env.PAYOS_CHECKSUM_KEY ?? "").toBe("");
    const u = await h.user("f14-07", { credits: 1000 });
    const orderCode = Number(String(Date.now()).slice(-9));
    await h.db.paymentOrder.create({ data: { userId: u.id, orderCode: BigInt(orderCode), amount: 10000, credits: 100, status: "pending" } });
    const res = await h.api(null, "/credits/payos/webhook", "POST", { code: "00", desc: "success", success: true, data: { orderCode, amount: 10000, description: "R5 top-up", accountNumber: "0000000000", reference: "R5REF", transactionDateTime: "2026-11-30 22:00:00", currency: "VND", paymentLinkId: "r5-link", code: "00", desc: "success" }, signature: "0".repeat(64) });
    expect(res.status).toBe(503);
    expect(await h.balance(u.id)).toBe(1000);
  });

  it("TC-F15-07 a page size above 50 is rejected", async () => {
    const u = await h.user("f15-07");
    const res = await h.api(u, "/credits/transactions?pageSize=51");
    expect(res.status).toBe(400);
    expect(res.error?.code).toBe("VALIDATION_ERROR");
  });
});
