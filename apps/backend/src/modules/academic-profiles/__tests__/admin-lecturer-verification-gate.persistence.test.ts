import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { academicProfileService as profiles } from "../academic-profile.service.js";
import { assessLecturerApproval } from "../lecturer-approval.policy.js";
import { buildLecturerVerificationMail } from "../lecturer-verification-delivery.service.js";
import { VerificationRequestSchema } from "../dto/academic-profile.schema.js";
import { verificationEvidenceStorage } from "../verification-evidence-storage.service.js";
import { recordMailboxOwnership } from "../../identity/email-ownership.service.js";
import { projectMentorshipService } from "../../projects/project-mentorship.service.js";
import { mentorshipDiscoveryService } from "../../projects/mentorship-discovery.service.js";
import { passwordService } from "../../auth/password.service.js";
import { authService } from "../../auth/auth.service.js";
import { createApp } from "../../../app.js";
import type { AcademicVerificationRequest } from "@trend/shared-types";

const enabled = process.env.LECTURER_VERIFICATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) {
  throw new Error("Use an isolated _test database");
}

describe.skipIf(!enabled).sequential("admin lecturer verification gate & cross-module consistency", () => {
  const db = getPrisma();
  const marker = randomUUID().replaceAll("-", "").slice(0, 12);
  const domain = `gate-uni-${marker}.edu.vn`;
  const userIds: string[] = [];
  const storageKeys: Array<{ key: string; owner: string }> = [];
  const password = "AdminGatePassword123!";
  let passwordHash: string;
  let institutionId: string;
  let adminId: string;
  let admin2Id: string;
  let normalUserId: string;
  let server: Server;
  let base: string;
  let adminToken: string;
  let normalUserToken: string;

  const pdf = (label = "appointment") => {
    const buffer = Buffer.from(`%PDF-1.4\n${label}\n%%EOF`);
    return { buffer, size: buffer.length, mimetype: "application/pdf", originalname: `${label}.pdf` };
  };

  async function createLecturerAccount(emailKind: "INSTITUTIONAL" | "PERSONAL", role = "USER") {
    const email = `gate-${randomUUID().slice(0, 8)}@${emailKind === "INSTITUTIONAL" ? domain : "gmail.com"}`;
    const user = await db.user.create({
      data: {
        email,
        passwordHash,
        fullName: `TS. Giảng viên ${randomUUID().slice(0, 4)}`,
        systemRole: role,
        role: role === "ADMIN" ? "admin" : "user",
        academicProfileType: "lecturer",
        institution: "Đại học Kiểm định Gate",
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
        researchInterests: ["AI Systems"],
      },
    });
    userIds.push(user.id);
    await db.academicProfile.create({
      data: {
        userId: user.id,
        academicRole: "LECTURER",
        primaryPosition: "LECTURER",
        positionTitle: "Giảng viên",
        positionCategory: "LECTURER",
        roleVerificationStatus: "SELF_DECLARED",
        positionStatus: "NOT_SUBMITTED",
        profileVisibility: "PUBLIC",
        showInResearcherSearch: true,
        expertiseAreas: ["Machine Learning"],
      },
    });
    await db.affiliation.create({
      data: {
        userId: user.id,
        institutionId,
        institutionName: "Đại học Kiểm định Gate",
        isPrimary: true,
        isCurrent: true,
        positionTitle: "Giảng viên",
        positionCategory: "LECTURER",
      },
    });
    await recordMailboxOwnership(db, user.id, email, "EMAIL_LINK");
    return user;
  }

  async function pendingRequest(userId: string): Promise<AcademicVerificationRequest> {
    const mine = await profiles.getMine(userId);
    return mine.verificationRequests.find(r => r.type === "POSITION" && r.status === "PENDING")!;
  }

  function fullValidApproval(request: AcademicVerificationRequest) {
    const nonEmail = request.sources!.filter(s => s.slot !== 0);
    const isEmailMethod = request.verificationMethod === "INSTITUTIONAL_EMAIL_AND_PROFILE";
    return {
      decision: "approve" as const,
      expectedRevision: request.revision ?? 1,
      assessment: {
        institutionSourceIds: nonEmail.map(s => s.id),
        applicantLink: isEmailMethod
          ? ("VERIFIED_INSTITUTIONAL_MAILBOX" as const)
          : ("TRUSTED_INSTITUTION_RECORD" as const),
        ...(isEmailMethod
          ? {}
          : { linkageReference: nonEmail.find(s => s.reference)?.reference ?? `https://staff.${domain}/faculty/confirmed` }),
        applicantLinked: true,
        currentLecturerClaimSupported: true,
        noMaterialContradiction: true,
        rationale: "Đã đối chiếu nguồn chính thức của đơn vị xác nhận danh tính và vị trí giảng viên hiện tại.",
      },
      checklist: {
        institutionControlled: true,
        identityMatches: true,
        identityBound: true,
        institutionMatches: true,
        currentPositionConfirmed: true,
        noConflicts: true,
        independentEvidence: true,
      },
      evidenceChecks: request.sources!.map(s => ({ id: s.id, status: "VALID" as const })),
    };
  }

  beforeAll(async () => {
    passwordHash = await passwordService.hash(password);
    institutionId = (
      await db.institution.create({
        data: { name: "Đại học Kiểm định Gate", slug: `gate-${marker}`, status: "ACTIVE", isActive: true },
      })
    ).id;
    await db.institutionDomain.create({
      data: {
        institutionId,
        domain,
        type: "BOTH",
        allowSubdomains: true,
        trusted: true,
        status: "ACTIVE",
        verifiedAt: new Date(),
      },
    });
    const admin = await createLecturerAccount("PERSONAL", "ADMIN");
    const admin2 = await createLecturerAccount("PERSONAL", "ADMIN");
    const normalUser = await createLecturerAccount("PERSONAL", "USER");
    adminId = admin.id;
    admin2Id = admin2.id;
    normalUserId = normalUser.id;
    adminToken = (await authService.login({ email: admin.email, password })).tokens.accessToken;
    normalUserToken = (await authService.login({ email: normalUser.email, password })).tokens.accessToken;
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>(resolve => server.on("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    for (const source of await db.verificationEvidenceSource.findMany({ where: { request: { userId: { in: userIds } } } })) {
      if (source.storageKey) {
        const req = await db.verificationEvidence.findUnique({ where: { id: source.requestId } });
        if (req) storageKeys.push({ key: source.storageKey, owner: req.userId });
      }
    }
    for (const { key, owner } of storageKeys) await verificationEvidenceStorage.remove(key, owner);
    await db.academicProfileReport.deleteMany({ where: { OR: [{ reporterId: { in: userIds } }, { targetUserId: { in: userIds } }] } });
    await db.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { targetRecordId: { in: userIds } }] } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.verificationEvidenceDeletion.deleteMany({ where: { userId: { in: userIds } } });
    await db.institutionDomain.deleteMany({ where: { institutionId } });
    await db.institution.delete({ where: { id: institutionId } });
  });

  it("blocks approval when identity passes but position fails (both via checklist and assessment, including direct HTTP API)", async () => {
    const user = await createLecturerAccount("INSTITUTIONAL");
    await profiles.requestVerification(
      user.id,
      VerificationRequestSchema.parse({
        type: "POSITION",
        path: "STANDARD",
        institutionId,
        evidenceType: "INSTITUTIONAL_PROFILE",
        primarySourceType: "OFFICIAL_FACULTY_PROFILE",
        reference: `https://staff.${domain}/people/id-pass-pos-fail`,
      }),
    );
    const request = await pendingRequest(user.id);

    // Case A: assessment says currentLecturerClaimSupported = true, BUT checklist.currentPositionConfirmed = false -> MUST BLOCK
    const checklistMismatch = fullValidApproval(request);
    checklistMismatch.checklist.currentPositionConfirmed = false;
    const directRes1 = await fetch(`${base}/admin/academic-verifications/${request.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(checklistMismatch),
    });
    expect(directRes1.status).toBe(400);

    // Case B: checklist passes, assessment.currentLecturerClaimSupported = false -> MUST BLOCK
    const assessmentMismatch = fullValidApproval(request);
    assessmentMismatch.assessment.currentLecturerClaimSupported = false;
    const directRes2 = await fetch(`${base}/admin/academic-verifications/${request.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(assessmentMismatch),
    });
    expect(directRes2.status).toBe(400);
    expect((await profiles.getMine(user.id)).verificationStatuses.position).toBe("PENDING");
  });

  it("blocks approval when all checklist conditions pass but source, rationale, or independent linkage is missing/invalid", async () => {
    const user = await createLecturerAccount("PERSONAL");
    await profiles.requestVerification(
      user.id,
      VerificationRequestSchema.parse({
        type: "POSITION",
        path: "MANUAL",
        institutionId,
        evidenceType: "DOCUMENT",
        submissionKey: randomUUID(),
        sources: [{ type: "APPOINTMENT_DOCUMENT", sourceKind: "DOCUMENT", documentIndex: 0 }],
      }),
      undefined,
      undefined,
      [pdf("cv-and-appointment")],
    );
    const request = await pendingRequest(user.id);

    // Missing selected source
    const noSource = fullValidApproval(request);
    noSource.assessment.institutionSourceIds = [];
    await expect(profiles.decideVerification(request.id, noSource, adminId)).rejects.toMatchObject({ statusCode: 400 });

    // Missing rationale
    const noRationale = fullValidApproval(request);
    noRationale.assessment.rationale = "   ";
    await expect(profiles.decideVerification(request.id, noRationale, adminId)).rejects.toMatchObject({ statusCode: 400 });

    // Invalid ORCID / unrelated link as linkage reference for manual method
    const orcidLink = fullValidApproval(request);
    orcidLink.assessment.linkageReference = "https://orcid.org/0000-0002-1825-0097";
    await expect(profiles.decideVerification(request.id, orcidLink, adminId)).rejects.toMatchObject({ statusCode: 400 });

    // Unchecked, INCONCLUSIVE, or INVALID source blocks approval even if another source is VALID
    const inconclusiveDoc = fullValidApproval(request);
    inconclusiveDoc.evidenceChecks = inconclusiveDoc.evidenceChecks.map((c, idx) =>
      idx === 0 ? { ...c, status: "INCONCLUSIVE" as const } : c,
    );
    const inconclusivePolicy = await assessLecturerApproval(db, request.id, inconclusiveDoc, adminId);
    expect(inconclusivePolicy.eligible).toBe(false);
    expect(inconclusivePolicy.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ code: "INCONCLUSIVE_EVIDENCE_PRESENT" })]));
    await expect(profiles.decideVerification(request.id, inconclusiveDoc, adminId)).rejects.toMatchObject({ statusCode: 400 });

    const invalidDoc = fullValidApproval(request);
    invalidDoc.evidenceChecks = invalidDoc.evidenceChecks.map(c => ({ ...c, status: "INVALID" as const }));
    const invalidPolicy = await assessLecturerApproval(db, request.id, invalidDoc, adminId);
    expect(invalidPolicy.eligible).toBe(false);
    expect(invalidPolicy.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ code: "INVALID_EVIDENCE_PRESENT" })]));
    await expect(profiles.decideVerification(request.id, invalidDoc, adminId)).rejects.toMatchObject({ statusCode: 400 });

    // Expired/removed document -> EVIDENCE_AVAILABLE fails and blocks approval
    const docSource = request.sources!.find(s => s.slot === 1)!;
    const savedKey = (await db.verificationEvidenceSource.findUniqueOrThrow({ where: { id: docSource.id } })).storageKey!;
    await db.verificationEvidenceSource.update({ where: { id: docSource.id }, data: { storageKey: null } });
    const expiredPolicy = await assessLecturerApproval(db, request.id, fullValidApproval(request), adminId);
    expect(expiredPolicy.eligible).toBe(false);
    expect(expiredPolicy.technicalChecks.find(c => c.code === "EVIDENCE_AVAILABLE")?.passed).toBe(false);
    await expect(profiles.decideVerification(request.id, fullValidApproval(request), adminId)).rejects.toMatchObject({ statusCode: 400 });

    // Restore storageKey and confirm valid institutional URL linkage succeeds
    await db.verificationEvidenceSource.update({ where: { id: docSource.id }, data: { storageKey: savedKey } });
    await profiles.decideVerification(request.id, fullValidApproval(request), adminId);
    expect((await profiles.getMine(user.id)).verificationStatuses.position).toBe("VERIFIED");
  });

  it("enforces adaptive verification, unauthorized access, claim change mid-review, concurrent decision, and full lifecycle", async () => {
    const user = await createLecturerAccount("INSTITUTIONAL");
    const submission1 = VerificationRequestSchema.parse({
      type: "POSITION",
      path: "STANDARD",
      institutionId,
      evidenceType: "DOCUMENT",
      submissionKey: randomUUID(),
      sources: [
        { type: "OFFICIAL_FACULTY_PROFILE", sourceKind: "URL", reference: `https://staff.${domain}/people/lifecycle` },
      ],
    });
    await profiles.requestVerification(user.id, submission1);
    const req1 = await pendingRequest(user.id);

    // Unauthorized non-admin HTTP access blocked (403)
    const nonAdminRes = await fetch(`${base}/admin/academic-verifications/${req1.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${normalUserToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(fullValidApproval(req1)),
    });
    expect(nonAdminRes.status).toBe(403);

    // Self-approval blocked (409)
    await expect(profiles.decideVerification(req1.id, fullValidApproval(req1), user.id)).rejects.toMatchObject({ statusCode: 409 });

    // Institutional email automated check passes for STANDARD path without needing institution contact
    const stdPolicy = await assessLecturerApproval(db, req1.id, fullValidApproval(req1), adminId);
    expect(stdPolicy.eligible).toBe(true);
    expect(stdPolicy.technicalChecks.find(c => c.code === "INSTITUTION_MAILBOX_VERIFIED")?.passed).toBe(true);

    // More info without completing approval checklist -> creates NEEDS_MORE_INFORMATION, exposes sanitized reviewOutcome & evidence status to lecturer
    const req1SourceId = req1.sources!.find(s => s.slot !== 0)!.id;
    await profiles.decideVerification(
      req1.id,
      {
        decision: "more_info",
        expectedRevision: 1,
        reason: "Vui lòng bổ sung quyết định bổ nhiệm hiện hành.",
        note: "PRIVATE INTERNAL ADMIN NOTE",
        evidenceChecks: [{ id: req1SourceId, status: "INVALID", note: "PRIVATE SOURCE NOTE" }],
        reviewOutcome: { identityStatus: "MISMATCH", positionStatus: "UNCHECKED", officialSourceIds: [] },
      },
      adminId,
    );
    const tracking1 = (await profiles.getVerificationStatus(user.id)).lecturer;
    expect(tracking1?.status).toBe("NEEDS_MORE_INFORMATION");
    expect(tracking1?.selectedRequest?.reviewOutcome).toEqual({ identityStatus: "MISMATCH", positionStatus: "UNCHECKED" });
    expect(tracking1?.selectedRequest?.evidence[0]?.reviewStatus).toBe("INVALID");
    expect(JSON.stringify(tracking1)).not.toContain("PRIVATE INTERNAL ADMIN NOTE");
    expect(JSON.stringify(tracking1)).not.toContain("PRIVATE SOURCE NOTE");

    // Resubmit -> creates revision 2
    await profiles.requestVerification(
      user.id,
      VerificationRequestSchema.parse({
        type: "POSITION",
        path: "STANDARD",
        institutionId,
        evidenceType: "DOCUMENT",
        submissionKey: randomUUID(),
        supplementsRequestId: req1.id,
        expectedReviewedAt: tracking1!.selectedRequest!.reviewedAt,
        sources: [
          { type: "OFFICIAL_FACULTY_PROFILE", sourceKind: "URL", reference: `https://staff.${domain}/people/lifecycle-v2` },
        ],
      }),
    );
    const req2 = await pendingRequest(user.id);
    expect(req2.revision).toBe(2);

    // Claim changed mid-review -> 409 Conflict
    const originalName = (await db.user.findUniqueOrThrow({ where: { id: user.id } })).fullName;
    await db.user.update({ where: { id: user.id }, data: { fullName: "Tên đã bị đổi giữa chừng" } });
    await expect(profiles.decideVerification(req2.id, fullValidApproval(req2), adminId)).rejects.toMatchObject({ statusCode: 409 });
    await db.user.update({ where: { id: user.id }, data: { fullName: originalName } });

    // Concurrent Admin review lock: Admin 1 claims -> Admin 2 sees read-only lock & cannot decide until explicit takeover
    const claim1 = await profiles.claimVerificationReview(req2.id, adminId, false);
    expect(claim1.acquired).toBe(true);
    expect(claim1.claim?.isSelf).toBe(true);
    const claim2Blocked = await profiles.claimVerificationReview(req2.id, admin2Id, false);
    expect(claim2Blocked.acquired).toBe(false);
    expect(claim2Blocked.claim?.isSelf).toBe(false);
    await expect(
      profiles.decideVerification(req2.id, { decision: "reject", expectedRevision: 2, reason: "Không thể duyệt khi admin khác đang giữ khóa." }, admin2Id),
    ).rejects.toMatchObject({ statusCode: 409 });
    const takeover = await profiles.claimVerificationReview(req2.id, admin2Id, true);
    expect(takeover.acquired).toBe(true);
    expect(takeover.claim?.isSelf).toBe(true);
    await profiles.releaseVerificationReview(req2.id, admin2Id);

    // Concurrent decisions -> exactly ONE succeeds
    const concurrent = await Promise.allSettled([
      profiles.decideVerification(req2.id, { decision: "reject", expectedRevision: 2, reason: "Chưa đối chiếu được vị trí hiện tại." }, adminId),
      profiles.decideVerification(req2.id, fullValidApproval(req2), admin2Id),
    ]);
    expect(concurrent.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(concurrent.filter(r => r.status === "rejected")).toHaveLength(1);
  });

  it("synchronizes mentor discovery accurately: verified != auto-accepting, appears when enabled, removed immediately after revoke", async () => {
    const lecturer = await createLecturerAccount("INSTITUTIONAL");
    const studentOwner = await db.user.findUniqueOrThrow({ where: { id: normalUserId } });

    await profiles.requestVerification(
      lecturer.id,
      VerificationRequestSchema.parse({
        type: "POSITION",
        path: "STANDARD",
        institutionId,
        evidenceType: "DOCUMENT",
        submissionKey: randomUUID(),
        sources: [
          { type: "OFFICIAL_FACULTY_PROFILE", sourceKind: "URL", reference: `https://staff.${domain}/people/discovery-sync` },
        ],
      }),
    );
    const request = await pendingRequest(lecturer.id);

    // 1. Before approval: not in mentor discovery
    const before = await mentorshipDiscoveryService.mentors(null, studentOwner, { page: 1, pageSize: 20, availability: "all", q: lecturer.fullName });
    expect(before.items.some(m => m._id === lecturer.id)).toBe(false);

    // 2. Approve with an optional applicantMessage: verified, message persisted for tracking & email, mentoring MUST NOT auto-enable!
    const approvalMessage = "Chào mừng thầy/cô tham gia LumiGap. Vui lòng bật nhận hướng dẫn trong Cài đặt khi sẵn sàng.";
    await profiles.decideVerification(request.id, { ...fullValidApproval(request), applicantMessage: approvalMessage }, adminId);
    const verifiedProfile = await profiles.getMine(lecturer.id);
    expect(verifiedProfile.verificationStatuses.position).toBe("VERIFIED");
    expect(verifiedProfile.supportAvailability.enabled).toBe(false);
    const trackingApproved = (await profiles.getVerificationStatus(lecturer.id)).lecturer;
    expect(trackingApproved?.selectedRequest?.applicantMessage).toBe(approvalMessage);
    const approvedNotif = await db.notification.findFirstOrThrow({
      where: { userId: lecturer.id, type: "LECTURER_VERIFICATION_APPROVED" },
      orderBy: { createdAt: "desc" },
    });
    expect(approvedNotif.message).toContain(approvalMessage);
    const approvedMail = buildLecturerVerificationMail(
      "LECTURER_VERIFICATION_APPROVED",
      request.id,
      lecturer.fullName,
      "vi",
      "https://lumigap.test",
      { institutionName: "Đại học Kiểm định Gate", position: "Giảng viên", applicantMessage: approvalMessage },
    );
    expect(approvedMail.text).toContain(approvalMessage);
    expect(approvedMail.html).toContain(approvalMessage);
    const afterApproveBeforeEnable = await mentorshipDiscoveryService.mentors(null, studentOwner, { page: 1, pageSize: 20, availability: "accepting", q: lecturer.fullName });
    expect(afterApproveBeforeEnable.items.some(m => m._id === lecturer.id)).toBe(false);

    // 3. Lecturer explicitly enables mentoring -> appears in mentor discovery!
    await projectMentorshipService.preferences(lecturer.id, { acceptingMentorships: true, maxActiveProjects: 3 });
    const afterEnable = await mentorshipDiscoveryService.mentors(null, studentOwner, { page: 1, pageSize: 20, availability: "accepting", q: lecturer.fullName });
    expect(afterEnable.items.some(m => m._id === lecturer.id)).toBe(true);

    // 4. Admin revokes verification -> immediately removed from mentor discovery & mentoring disabled!
    await profiles.revokeVerification(request.id, { reason: "Không còn giữ vị trí giảng viên tại đơn vị khai báo." }, adminId);
    const afterRevoke = await mentorshipDiscoveryService.mentors(null, studentOwner, { page: 1, pageSize: 20, availability: "all", q: lecturer.fullName });
    expect(afterRevoke.items.some(m => m._id === lecturer.id)).toBe(false);
    const revokedProfile = await profiles.getMine(lecturer.id);
    expect(revokedProfile.verificationStatuses.position).toBe("INVALIDATED");
    expect(revokedProfile.supportAvailability.enabled).toBe(false);
  });
});
