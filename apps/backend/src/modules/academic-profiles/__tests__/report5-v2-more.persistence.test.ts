/**
 * Report 5 (Test Cases workbook v2.3) - remaining added cases, run at API level on 01/12/2026:
 * TC-F04-07, TC-F12-06, TC-F13-07 and the alternative flows TC-F01-04, TC-F02-04, TC-F05-04, TC-F06-04, TC-F07-04,
 * TC-F09-04, TC-F10-04, TC-F11-04, TC-F12-04, TC-F14-04, TC-F15-04.
 * Real PostgreSQL, Redis and services; embedding, trend, retrieval and e-mail providers are stubbed. Run with REPORT5_INTEGRATION=1.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const CHECKSUM = vi.hoisted(() => {
  const key = "r5-test-checksum-key-0123456789";
  process.env.PAYOS_CHECKSUM_KEY = key;
  return key;
});

vi.mock("../../embeddings/embedding.factory.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getEmbeddingProvider: () => ({ embed: async () => { throw new Error("embedding disabled in Report 5 tests"); }, embedBatch: async () => { throw new Error("embedding disabled"); }, dimensions: 768 }),
}));
vi.mock("../../retrieval/retriever.js", () => ({ retrieve: vi.fn().mockResolvedValue([]) }));

import { randomUUID } from "node:crypto";
import type { AcademicVerificationRequest } from "@trend/shared-types";
import { academicProfileService as profiles } from "../academic-profile.service.js";
import { VerificationRequestSchema } from "../dto/academic-profile.schema.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { trendService } from "../../trends/trend.service.js";
import { generatePayosSignature } from "../../credits/payos.service.js";
import { aiJobsQueue, reportQueue } from "../../../infrastructure/queue.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { reviewTemplateService } from "../../reviews/review-template.service.js";
import { Report5Harness, report5Enabled, type TestUser } from "../../../test-utils/report5.js";
import { gapsService } from "../../gaps/gaps.service.js";

describe.skipIf(!report5Enabled).sequential("Report 5 v2 remaining added cases", () => {
  const h = new Report5Harness();
  const marker = randomUUID().replaceAll("-", "").slice(0, 12);
  const domain = `r5v2more-${marker}.edu`;
  const word = `alt${marker}`;
  let institutionId = "", otherInstitutionId = "";
  let admin: TestUser;
  const papers: string[] = [];

  async function lecturer(label: string): Promise<TestUser> {
    const u = await h.user(label, { academicRole: "LECTURER", emailDomain: domain });
    await h.db.user.update({ where: { id: u.id }, data: { academicProfileType: "lecturer", institution: "R5 University" } });
    await h.db.academicProfile.update({ where: { userId: u.id }, data: { positionTitle: "Lecturer", positionCategory: "LECTURER", positionStatus: "NOT_SUBMITTED", roleVerificationStatus: "SELF_DECLARED", institutionalEmail: `staff-${label}-${marker}@${domain}` } });
    await h.db.affiliation.create({ data: { userId: u.id, institutionId, institutionName: "R5 University", isPrimary: true, isCurrent: true, positionTitle: "Lecturer", positionCategory: "LECTURER" } });
    await h.proveMailbox(u);
    return u;
  }
  const requestInput = (type: "POSITION" | "AFFILIATION" = "POSITION") => VerificationRequestSchema.parse({ type, path: "STANDARD", institutionId, evidenceType: "INSTITUTIONAL_PROFILE", primarySourceType: "OFFICIAL_FACULTY_PROFILE", reference: `https://staff.${domain}/people/${randomUUID().slice(0, 8)}` });
  async function pending(userId: string, type = "POSITION"): Promise<AcademicVerificationRequest> {
    return (await profiles.getMine(userId)).verificationRequests.find(r => r.type === type && r.status === "PENDING")!;
  }
  const review = (request: AcademicVerificationRequest) => ({
    note: "Report 5 review note", identityBindingMethod: "INSTITUTION_CONTACT" as const, identityBindingReference: "Report 5 independent institution contact",
    checklist: { identityMatches: true, institutionMatches: true, currentPositionConfirmed: true, institutionControlled: true, noConflicts: true, identityBound: true, independentEvidence: true },
    evidenceChecks: request.sources!.map(s => ({ id: s.id, status: "VALID" as const, note: "Report 5 source check" })),
  });
  // Since main 471cffb1 an approval needs the administrator's assessment (lecturer-approval.policy.ts).
  const approval = (request: AcademicVerificationRequest) => ({
    decision: "approve" as const, ...review(request), expectedRevision: request.revision ?? 1,
    assessment: {
      institutionSourceIds: request.sources!.filter(s => s.slot !== 0).map(s => s.id),
      applicantLink: "VERIFIED_INSTITUTIONAL_MAILBOX" as const,
      applicantLinked: true, currentLecturerClaimSupported: true, noMaterialContradiction: true,
      rationale: "Report 5: the official staff page and the verified institutional mailbox establish the applicant and current Lecturer position.",
    },
  });
  async function expert(label: string) {
    const e = await h.user(label, { academicRole: "LECTURER", lecturerVerified: true });
    await h.db.userCapability.create({ data: { userId: e.id, capability: "GAP_VALIDATION", source: "report5-test" } });
    return e;
  }
  async function reviewer(label: string) {
    const r = await h.user(label, { academicRole: "LECTURER", lecturerVerified: true });
    await h.db.user.update({ where: { id: r.id }, data: { admissionBasis: "INVITATION" } });
    await h.db.academicProfile.update({ where: { userId: r.id }, data: { reviewAvailability: { enabled: true, maximumActiveReviews: 50 } } });
    await h.db.userCapability.create({ data: { userId: r.id, capability: "STRUCTURED_REVIEW", source: "report5-test" } });
    return r;
  }

  beforeAll(async () => {
    vi.spyOn(authMailService, "sendLecturerVerification").mockResolvedValue(undefined as never);
    vi.spyOn(trendService, "topic").mockRejectedValue(new Error("trend provider disabled in Report 5 tests"));
    institutionId = (await h.db.institution.create({ data: { name: "R5 University", slug: `r5more-uni-${marker}`, status: "ACTIVE", isActive: true } })).id;
    otherInstitutionId = (await h.db.institution.create({ data: { name: "R5 Other University", slug: `r5more-other-${marker}`, status: "ACTIVE", isActive: true } })).id;
    await h.db.institutionDomain.create({ data: { institutionId, domain, type: "BOTH", allowSubdomains: true, trusted: true, status: "ACTIVE", verifiedAt: new Date() } });
    for (let i = 0; i < 4; i += 1) {
      const row = await h.db.paper.create({ data: { title: `${word} tooling study ${i}`, abstractText: `${word} tooling in software teams, study ${i}.`, publicationYear: 2023, primaryProvider: "openalex", dataStatus: "active" } as never });
      papers.push(row.id);
    }
    await h.start();
    admin = await h.user("admin", { systemRole: "ADMIN" });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    delete process.env.PAYOS_CHECKSUM_KEY;
    await reportQueue.obliterate({ force: true }).catch(() => undefined);
    await aiJobsQueue.obliterate({ force: true }).catch(() => undefined);
    await h.stop();
  });

  // ---------------- WF-01
  it("TC-F01-04 evidence preview falls back to keyword search when embeddings are unavailable (0 credits)", async () => {
    const u = await h.user("f01-04", { credits: 1000 });
    const res = await h.api(u, "/reports/evidence-preview", "POST", { query: `${word} tooling` });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(Array.isArray(res.data.warnings)).toBe(true);
    expect(res.data.warnings.length).toBeGreaterThan(0);
    expect(await h.balance(u.id)).toBe(1000);
  });

  it("TC-F02-04 a report with artifact type LITERATURE_REVIEW and a title is queued and charged 50 credits", async () => {
    const u = await h.user("f02-04", { credits: 1000 });
    const res = await h.api(u, "/reports", "POST", { query: `${word} tooling`, title: "R5 literature review", artifactType: "LITERATURE_REVIEW" });
    expect([200, 201, 202], JSON.stringify(res.body).slice(0, 300)).toContain(res.status);
    const row = await h.db.report.findUniqueOrThrow({ where: { id: res.data.id } });
    expect(row.status).toBe("queued");
    expect((row as any).artifactType).toBe("LITERATURE_REVIEW");
    expect(await h.balance(u.id)).toBe(950);
  });

  // ---------------- WF-02
  it("TC-F05-04 retrying an own failed analysis creates a new queued analysis; the failed one stays failed; 30 credits", async () => {
    const u = await h.user("f05-04", { credits: 1000 });
    const first = await h.api(u, "/gaps/analyze", "POST", { topic: `${word} tooling`, evidenceMode: "selected", selectedPaperIds: papers.slice(0, 3) });
    expect(first.status, JSON.stringify(first.body).slice(0, 300)).toBe(202);
    const failedId = first.data.analysisId as string;
    await gapsService.markAnalysisFailed(failedId, "R5 forced failure");
    const balanceBefore = await h.balance(u.id);
    const res = await h.api(u, `/gaps/analyze/${failedId}/retry`, "POST");
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(202);
    const newId = res.data.analysisId as string;
    expect(newId).not.toBe(failedId);
    expect((await h.db.gapAnalysis.findUniqueOrThrow({ where: { id: newId } })).status).toBe("queued");
    expect((await h.db.gapAnalysis.findUniqueOrThrow({ where: { id: failedId } })).status).toBe("failed");
    expect(await h.balance(u.id)).toBe(balanceBefore - 30);
  });

  it("TC-F06-04 CHALLENGE and REQUEST_EVIDENCE votes keep the gap UNDER_VALIDATION", async () => {
    const owner = await h.user("f06-04-owner", { academicRole: "STUDENT" });
    const gap = await h.db.researchGap.create({ data: { topic: `${word} gap`, normalizedTopic: `${word} gap`, title: "R5 gap candidate", description: "R5 gap description", rationale: "R5 rationale", source: "standalone", userId: owner.id, validationStatus: "UNDER_VALIDATION" } });
    for (const [label, action] of [["f06-04-e1", "CHALLENGE"], ["f06-04-e2", "REQUEST_EVIDENCE"]] as const) {
      const e = await expert(label);
      const { version } = await h.db.researchGap.findUniqueOrThrow({ where: { id: gap.id }, select: { version: true } });
      const res = await h.api(e, `/gaps/${gap.id}/validations`, "POST", { expectedVersion: version, action, comment: `R5 ${action} decision text` });
      expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(201);
    }
    expect((await h.db.researchGap.findUniqueOrThrow({ where: { id: gap.id } })).validationStatus).toBe("UNDER_VALIDATION");
  });

  it("TC-F04-07 a second project-discovery analysis while one is running is refused (HTTP 409); no charge", async () => {
    const owner = await h.user("f04-07", { academicRole: "STUDENT", credits: 1000 });
    const project = await createProjectFixture({ data: { title: `R5 gap project ${marker}`, ownerId: owner.id } });
    for (const paperId of papers.slice(0, 3)) await h.db.projectPaper.create({ data: { projectId: project.id, paperId, addedById: owner.id, screeningStatus: "INCLUDED" } });
    await h.db.gapAnalysis.create({ data: { userId: owner.id, projectId: project.id, topic: `${word} tooling`, evidenceMode: "selected", status: "analyzing" } as never });
    const res = await h.api(owner, "/gaps/analyze", "POST", { topic: `${word} tooling`, evidenceMode: "selected", projectId: project.id, projectDiscovery: true, selectedPaperIds: papers.slice(0, 3) });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(409);
    expect(JSON.stringify(res.body)).toContain("already running");
    expect(await h.balance(owner.id)).toBe(1000);
  });

  // ---------------- WF-03
  it("TC-F07-04 a submission created without asking for a pre-review stays 'submitted' with no AI job", async () => {
    const A = await h.user("f07-04", { academicRole: "STUDENT" });
    const project = await createProjectFixture({ data: { ownerId: A.id, title: `R5 alt project ${marker}`, visibility: "PRIVATE" } });
    const form = new FormData();
    form.set("projectId", project.id); form.set("title", "R5 manuscript f07-04"); form.set("submissionType", "RESEARCH_PAPER");
    form.set("pdf", new Blob([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")], { type: "application/pdf" }), "r5.pdf");
    const response = await fetch(`${h.origin}/api/v1/submissions`, { method: "POST", headers: { Authorization: `Bearer ${A.token}` }, body: form });
    const body = await response.json() as any;
    expect(response.status, JSON.stringify(body).slice(0, 300)).toBe(201);
    const sid = (body.data.submission ?? body.data).id as string;
    expect((await h.db.submission.findUniqueOrThrow({ where: { id: sid } })).status).toBe("submitted");
    expect(await h.db.aiPreReview.count({ where: { submissionId: sid } })).toBe(0);
  });

  it("TC-F09-04 a reviewer who accepted can still decline before submitting a round (DECLINED)", async () => {
    const L = await reviewer("f09-04-lecturer");
    const A = await h.user("f09-04-author", { academicRole: "STUDENT" });
    const project = await createProjectFixture({ data: { ownerId: A.id, title: `R5 alt review ${marker}`, visibility: "PRIVATE" } });
    const t = await reviewTemplateService.create({ name: `R5 alt template ${marker}`, source: "PERSONAL", reviewMode: "RUBRIC_ASSESSMENT", guidelines: [], publish: true, criteria: [
      { key: "method", title: "Method", weight: 1, required: true, levels: [{ label: "Low", score: 1 }, { label: "High", score: 3 }] },
    ] }, A.id, "USER");
    const s = await h.db.submission.create({ data: { projectId: project.id, createdById: A.id, title: "R5 manuscript f09-04", submissionType: "RESEARCH_PAPER", status: "ready_for_review" } });
    await h.db.submissionAuthor.create({ data: { submissionId: s.id, userId: A.id, position: 0 } });
    const r = await h.db.submissionRevision.create({ data: { submissionId: s.id, revisionNumber: 1, uploadedById: A.id, contentSnapshot: "# R5", contentType: "MARKDOWN", sizeBytes: 4 } });
    await h.db.submission.update({ where: { id: s.id }, data: { currentRevisionId: r.id } });
    const req = await h.api(A, "/review-requests", "POST", { submissionId: s.id, reviewerId: L.id, templateVersionId: t.activeVersion!.id, dueAt: new Date(Date.now() + 7 * 86400000).toISOString() });
    expect(req.status, JSON.stringify(req.body).slice(0, 300)).toBe(201);
    expect([200, 204]).toContain((await h.api(L, `/review-requests/${req.data.id}/accept`, "POST")).status);
    const declined = await h.api(L, `/review-requests/${req.data.id}/decline`, "POST", { reason: "R5 cannot review this round" });
    expect([200, 204], String(JSON.stringify(declined.body))).toContain(declined.status);
    expect((await h.db.reviewRequest.findUniqueOrThrow({ where: { id: req.data.id } })).status).toBe("DECLINED");
  });

  // ---------------- WF-04
  it("TC-F10-04 the manual path with two independent sources creates PENDING evidence", async () => {
    const l = await lecturer("f10-04");
    const input = VerificationRequestSchema.parse({ type: "POSITION", path: "MANUAL", institutionId, evidenceType: "INSTITUTIONAL_PROFILE",
      primarySourceType: "OFFICIAL_STAFF_DIRECTORY", reference: `https://staff.${domain}/directory/${marker}`,
      additionalSourceType: "DEPARTMENT_DIRECTORY", additionalReference: `https://cs.${domain}/people/${marker}` });
    await profiles.requestVerification(l.id, input);
    expect((await pending(l.id))?.status).toBe("PENDING");
  });

  it("TC-F11-04 more_info then resubmission creates a new PENDING revision linked to the first request", async () => {
    const l = await lecturer("f11-04");
    await profiles.requestVerification(l.id, requestInput());
    const first = await pending(l.id);
    await profiles.decideVerification(first.id, { decision: "more_info", reason: "Please add an official staff page", ...review(first) }, admin.id);
    await profiles.requestVerification(l.id, requestInput());
    const second = await pending(l.id);
    expect(second.id).not.toBe(first.id);
    const row = await h.db.verificationEvidence.findUniqueOrThrow({ where: { id: second.id } });
    expect(row.status).toBe("PENDING");
    expect((row as any).previousRequestId).toBe(first.id);
    expect((await h.db.verificationEvidence.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("NEEDS_MORE_INFORMATION");
  });

  it("TC-F12-04 a verified lecturer who changes position keeps the record and gets invalidatedAt", async () => {
    const l = await lecturer("f12-04");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    await profiles.decideVerification(request.id, approval(request), admin.id);
    expect((await h.api(l, "/academic-profiles/me", "PATCH", { positionTitle: "Senior Lecturer" })).status).toBe(200);
    const row = await h.db.verificationEvidence.findUniqueOrThrow({ where: { id: request.id } });
    expect(row.invalidatedAt).not.toBeNull();
  });

  it("TC-F12-06 a verified lecturer who changes institution must verify again (position status NOT_SUBMITTED, SELF_DECLARED)", async () => {
    const l = await lecturer("f12-06");
    await profiles.requestVerification(l.id, requestInput());
    const request = await pending(l.id);
    await profiles.decideVerification(request.id, approval(request), admin.id);
    expect((await h.db.academicProfile.findUniqueOrThrow({ where: { userId: l.id } })).positionStatus).toBe("VERIFIED");
    await profiles.updateMine(l.id, { affiliation: { institutionId: otherInstitutionId } } as never);
    const profile = await h.db.academicProfile.findUniqueOrThrow({ where: { userId: l.id } });
    expect(profile.positionStatus).toBe("NOT_SUBMITTED");
    expect(profile.roleVerificationStatus).toBe("SELF_DECLARED");
  });

  // ---------------- WF-05
  it("TC-F13-07 a return URL that is not HTTP(S) is rejected (HTTP 400); no order is created", async () => {
    const u = await h.user("f13-07");
    const res = await h.api(u, "/credits/payos/create-payment-link", "POST", { amountVnd: 10000, returnUrl: "javascript:alert(1)" });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(400);
    expect(await h.db.paymentOrder.count({ where: { userId: u.id } })).toBe(0);
  });

  it("TC-F14-04 a validly signed code-00 webhook for an unknown order is acknowledged; nothing is credited", async () => {
    const u = await h.user("f14-04", { credits: 1000 });
    const data = { orderCode: 900000000 + Math.floor(Math.random() * 9999999), amount: 10000, description: "R5 top-up", accountNumber: "0000000000", reference: "R5REF", transactionDateTime: "2026-12-01 10:00:00", currency: "VND", paymentLinkId: "r5-link", code: "00", desc: "success" };
    const signature = generatePayosSignature(data as never, CHECKSUM);
    const res = await h.api(null, "/credits/payos/webhook", "POST", { code: "00", desc: "success", success: true, data, signature });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(await h.balance(u.id)).toBe(1000);
  });

  it("TC-F15-04 filtering the ledger by type refund returns only refund rows, at most 50 per page", async () => {
    const u = await h.user("f15-04", { credits: 1000 });
    const created = await h.api(u, "/reports", "POST", { query: `${word} ledger` });
    expect([200, 201, 202]).toContain(created.status);
    const { markReportFailed } = await import("../../reports/rag.service.js");
    await markReportFailed(created.data.id, "Report 5 forced failure");
    const res = await h.api(u, "/credits/transactions?type=refund&pageSize=50");
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    const rows = (res.data.items ?? res.data) as Array<{ type: string }>;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(50);
    expect(rows.every(t => t.type === "refund")).toBe(true);
  });
});
