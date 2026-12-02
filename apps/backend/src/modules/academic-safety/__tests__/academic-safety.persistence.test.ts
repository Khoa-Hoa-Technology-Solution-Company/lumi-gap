import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { academicSafetyService as safety } from "../academic-safety.service.js";
import { academicReportSchema, caseQuery } from "../academic-safety.schema.js";
import { academicProfileService as profiles } from "../../academic-profiles/academic-profile.service.js";
import { capabilityService } from "../../authorization/capability.service.js";
import { assertReviewerInTransaction } from "../../reviews/peer-review-access.js";
import { recordMailboxOwnership } from "../../identity/email-ownership.service.js";
import { passwordService } from "../../auth/password.service.js";
import { authService } from "../../auth/auth.service.js";
import { createApp } from "../../../app.js";
import { notificationService } from "../../notifications/notification.service.js";
import { assessLecturerApproval } from "../../academic-profiles/lecturer-approval.policy.js";
import type { AcademicVerificationDecision } from "@trend/shared-types";
import { deliverAcademicSafetyEmail } from "../academic-safety.notifications.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { env } from "../../../config/env.js";

const enabled = process.env.LECTURER_VERIFICATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Use an isolated _test database");
describe.skipIf(!enabled).sequential("academic profile safety with PostgreSQL and HTTP", () => {
  const db = getPrisma(), marker = randomUUID(), domain = `safety-${marker}.edu`, password = "SafetyFixture123!";
  let institutionId: string, admin: string, otherAdmin: string, reporter: string, target: string, outsider: string, passwordHash: string, server: Server, base: string;
  const created: string[] = [];
  async function account(role = "STUDENT", systemRole = "USER") {
    const row = await db.user.create({ data: { email: `${randomUUID()}@example.com`, fullName: "Safety fixture person", passwordHash, emailVerifiedAt: new Date(), isActive: true, accountStatus: "ACTIVE", systemRole, institution: "Safety fixture university", onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: row.id, academicRole: role, primaryPosition: role, positionCategory: role, positionTitle: role === "LECTURER" ? "Lecturer" : "Student", profileVisibility: "PUBLIC" } });
    await db.affiliation.create({ data: { userId: row.id, institutionId, institutionName: "Safety fixture university", isPrimary: true, isCurrent: true } });
    await recordMailboxOwnership(db, row.id, row.email, "EMAIL_LINK"); created.push(row.id); return row.id;
  }
  async function credential(userId: string) {
    const profile = await db.academicProfile.findUniqueOrThrow({ where: { userId } }), user = await db.user.findUniqueOrThrow({ where: { id: userId } }), now = new Date();
    const row = await db.verificationEvidence.create({ data: { userId, academicProfileId: profile.id, institutionId, verificationType: "POSITION", sourceType: "INSTITUTIONAL_PROFILE", verificationMethod: "MANUAL_INSTITUTIONAL_EVIDENCE", status: "VERIFIED", reviewedAt: now, reviewedById: admin, metadata: { claimedName: user.fullName, institutionName: "Safety fixture university", institutionId, primaryPosition: "LECTURER", positionCategory: "LECTURER", academicRole: "LECTURER", positionTitle: "Lecturer" } } });
    await db.academicProfile.update({ where: { userId }, data: { academicRole: "LECTURER", positionTitle: "Lecturer", primaryPosition: "LECTURER", positionCategory: "LECTURER", positionStatus: "VERIFIED", roleVerificationStatus: "VERIFIED", roleVerifiedAt: now, verifiedAt: now, supportAvailability: { enabled: true }, reviewAvailability: { enabled: true } } });
    return row;
  }
  const report = (userId = target, category = "FALSE_LECTURER_POSITION") => safety.report(reporter, academicReportSchema.parse({ targetUserId: userId, category, claimScope: category === "FALSE_LECTURER_POSITION" ? "POSITION" : "PROFILE", description: "Please check the current institution position against the official staff record.", evidenceLinks: [`https://${domain}/people/current`] }));
  const claim = async (id: string) => { const row = await safety.details(id, admin, true); return safety.claim(id, admin, { expectedVersion: row.version }); };
  beforeAll(async () => {
    vi.spyOn(notificationService, "dispatch").mockResolvedValue();
    passwordHash = await passwordService.hash(password);
    institutionId = (await db.institution.create({ data: { name: "Safety fixture university", slug: `safety-${marker}`, isActive: true, status: "ACTIVE" } })).id;
    await db.institutionDomain.create({ data: { institutionId, domain, trusted: true, status: "ACTIVE", type: "BOTH" } });
    admin = await account("STUDENT", "ADMIN"); otherAdmin = await account("STUDENT", "ADMIN"); reporter = await account(); target = await account("LECTURER"); outsider = await account();
    await credential(target);
    server = createApp().listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.on("listening", resolve)); base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  });
  afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); vi.restoreAllMocks(); });

  it("captures only permitted profile claim fields, keeps reporting separate from credentials and rejects self/duplicates", async () => {
    const row = await report();
    expect(row.status).toBe("SUBMITTED"); expect(row.snapshot).toMatchObject({ provenance: "AUTHORIZED_PUBLIC_PROFILE", institution: "Safety fixture university" });
    expect(JSON.stringify(row)).not.toContain("passwordHash"); expect(JSON.stringify(row)).not.toContain("example.com");
    await expect(report()).rejects.toMatchObject({ statusCode: 409 });
    await expect(safety.report(target, academicReportSchema.parse({ targetUserId: target, category: "OTHER", claimScope: "PROFILE", description: "A meaningful description about this academic profile" }))).rejects.toMatchObject({ statusCode: 400 });
    expect(await capabilityService.list(target)).toContain("MENTOR_PROJECT");
    expect((await db.academicProfile.findUniqueOrThrow({ where: { userId: target } })).academicRestrictionCaseId).toBeNull();
    await expect(safety.details(row.id, target)).rejects.toMatchObject({ statusCode: 404 });
    await expect(safety.details(row.id, outsider)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("does not punish a profile after multiple independent reports", async () => {
    for (let i = 0; i < 3; i++) { const user = await account(); await safety.report(user, academicReportSchema.parse({ targetUserId: target, category: "IMPERSONATION", claimScope: "PROFILE", description: "Please investigate this identity claim without assuming that an allegation is proof." })); }
    expect(await capabilityService.list(target)).toContain("MENTOR_PROJECT"); expect((await db.academicProfile.findUniqueOrThrow({ where: { userId: target } })).positionStatus).toBe("VERIFIED");
  });

  it("requires system Admin ownership, handles concurrent versions and gives reporters sanitized dismissal", async () => {
    const row = await report(await account(), "OTHER");
    await expect(safety.claim(row.id, outsider, { expectedVersion: row.version })).rejects.toMatchObject({ statusCode: 403 });
    const cases = await Promise.allSettled([admin, otherAdmin].map(id => safety.claim(row.id, id, { expectedVersion: row.version })));
    expect(cases.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const current = await safety.details(row.id, admin, true), owner = current.assignedToId!;
    await expect(safety.decide(row.id, owner, { expectedVersion: row.version, action: "DISMISS", reason: "No reliable grounds were found" })).rejects.toMatchObject({ statusCode: 409 });
    await safety.decide(row.id, owner, { expectedVersion: current.version, action: "DISMISS", reason: "PRIVATE investigation details that the reporter must never receive", internalNote: "PRIVATE admin working note" });
    const safe = await safety.details(row.id, reporter); expect(safe.status).toBe("DISMISSED"); expect(safe.events).toEqual([]); expect(JSON.stringify(safe)).not.toContain("PRIVATE");
  });

  it("delivers a clarification to the right user, preserves response provenance and never auto-closes on profile edits", async () => {
    const userId = await account(); const row = await report(userId, "INCORRECT_AFFILIATION"), owned = await claim(row.id);
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "CLARIFY", reason: "Please confirm your current institution or correct your public profile.", internalNote: "PRIVATE REPORTER IDENTITY" });
    let received = await safety.details(row.id, userId); expect(received.canRespond).toBe(true);
    expect(received.description).toBeUndefined(); expect(received.evidenceLinks).toBeUndefined(); expect(JSON.stringify(received)).not.toContain(reporter); expect(JSON.stringify(received)).not.toContain("PRIVATE");
    await db.user.update({ where: { id: userId }, data: { institution: "Corrected institution" } });
    expect((await safety.details(row.id, userId)).status).toBe("AWAITING_CLARIFICATION");
    await expect(safety.respond(row.id, outsider, { expectedVersion: received.version, message: "I am not the owner of this academic profile", evidenceLinks: [] })).rejects.toMatchObject({ statusCode: 404 });
    received = await safety.respond(row.id, userId, { expectedVersion: received.version, message: "I have clarified my institution; here is my current official profile.", evidenceLinks: [`https://${domain}/person`] });
    expect(received.status).toBe("UNDER_REVIEW");
    const adminCase = await safety.details(row.id, admin, true); expect(adminCase.events.at(-1)?.kind).toBe("RESPONSE");
    await safety.decide(row.id, admin, { expectedVersion: adminCase.version, action: "RESOLVE", reason: "The current profile information has been clarified." });
    expect((await safety.details(row.id, reporter)).status).toBe("RESOLVED");
  });

  it("restricts formal APIs without removing ordinary research and supports independently reviewed recovery", async () => {
    const userId = await account("LECTURER"); await credential(userId); const row = await report(userId), owned = await claim(row.id);
    await expect(safety.decide(row.id, admin, { expectedVersion: owned.version, action: "RESTRICT", reason: "Review of current role needs a scoped temporary hold" })).rejects.toMatchObject({ statusCode: 400 });
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "RESTRICT", reason: "Formal Lecturer capabilities are temporarily restricted while the institutional contradiction is reviewed.", findings: "Official dated staff record contradicts this exact current position claim." });
    expect(await capabilityService.list(userId)).not.toContain("MENTOR_PROJECT"); expect(await capabilityService.list(userId)).toContain("CREATE_RESEARCH_PROJECT");
    expect((await profiles.getMine(userId)).academicSafety?.caseId).toBe(row.id);
    expect(JSON.stringify(await profiles.getPublic(userId))).not.toContain("academicSafety");
    await expect(assertReviewerInTransaction(db, userId)).rejects.toMatchObject({ statusCode: 403 });
    let received = await safety.details(row.id, userId); expect(received.canAppeal).toBe(true);
    received = await safety.appeal(row.id, userId, { expectedVersion: received.version, reason: "The institution has corrected the dated record; please review the updated public evidence.", evidenceLinks: [`https://${domain}/updated`] });
    expect(received.canAppeal).toBe(false);
    await expect(safety.appeal(row.id, userId, { expectedVersion: received.version, reason: "Repeated appeal must not create another decision or bypass the existing pending appeal.", evidenceLinks: [] })).rejects.toMatchObject({ statusCode: 409 });
    await expect(safety.decideAppeal(received.appeals[0]!.id, admin, { expectedVersion: 1, decision: "OVERTURNED", reason: "Evidence supports removing the temporary academic restriction" })).rejects.toMatchObject({ statusCode: 403 });
    await safety.decideAppeal(received.appeals[0]!.id, otherAdmin, { expectedVersion: 1, decision: "OVERTURNED", reason: "The updated independent institution record resolves the contradiction." });
    expect(await capabilityService.list(userId)).toContain("MENTOR_PROJECT");
    expect((await db.academicProfile.findUniqueOrThrow({ where: { userId } })).supportAvailability).toMatchObject({ enabled: false });
  });

  it("does not restore an independently invalidated credential when a restriction appeal succeeds", async () => {
    const userId = await account("LECTURER"); await credential(userId); const row = await report(userId), owned = await claim(row.id);
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "RESTRICT", reason: "Temporary hold pending investigation of this current position.", findings: "Official institution source requires reconciliation with the position claim." });
    let received = await safety.details(row.id, userId); received = await safety.appeal(row.id, userId, { expectedVersion: received.version, reason: "Please reassess this temporary academic hold using the additional institutional record.", evidenceLinks: [] });
    await db.academicProfile.update({ where: { userId }, data: { positionStatus: "INVALIDATED", roleVerificationStatus: "INVALIDATED" } });
    await safety.decideAppeal(received.appeals[0]!.id, otherAdmin, { expectedVersion: 1, decision: "OVERTURNED", reason: "Hold lifted; separate position invalidation still requires new verification." });
    expect(await capabilityService.list(userId)).not.toContain("MENTOR_PROJECT");
  });

  it("ends active mentorship, cancels pending invitations, revokes resource grants and preserves feedback", async () => {
    const userId = await account("LECTURER"); await credential(userId);
    const createProject = (title: string) => db.$transaction(async tx => {
      const project = await tx.project.create({ data: { title, ownerId: reporter } });
      await tx.projectMember.create({ data: { projectId: project.id, userId: reporter, role: "OWNER", status: "ACTIVE" } });
      return project;
    });
    const project = await createProject("Safety lifecycle fixture");
    const accepted = await db.mentorshipRequest.create({ data: { projectId: project.id, mentorUserId: userId, requestedBy: reporter, status: "ACCEPTED", respondedAt: new Date() } });
    const relationship = await db.mentorRelationship.create({ data: { projectId: project.id, mentorUserId: userId, sourceRequestId: accepted.id } });
    const access = await db.mentorAccess.create({ data: { projectId: project.id, requestId: accepted.id, relationshipId: relationship.id, mentorUserId: userId, configuredById: reporter, permissions: ["OVERVIEW_VIEW"] } });
    const feedback = await db.mentorFeedback.create({ data: { projectId: project.id, accessId: access.id, authorId: userId, kind: "COMMENT", body: "Historical academic feedback must remain intact.", clientKey: randomUUID() } });
    const project2 = await createProject("Pending invitation fixture");
    const invitation = await db.mentorshipRequest.create({ data: { projectId: project2.id, mentorUserId: userId, requestedBy: reporter } });
    const submission = await db.submission.create({ data: { projectId: project2.id, createdById: reporter, title: "Historical manuscript", status: "under_review" } });
    const revision = await db.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: reporter, contentSnapshot: "# Original methods and evidence", contentType: "MARKDOWN", sizeBytes: 31 } });
    await db.submission.update({ where: { id: submission.id }, data: { currentRevisionId: revision.id } });
    const template = await db.reviewTemplate.create({ data: { name: `Safety guided feedback ${marker}` } });
    const templateVersion = await db.reviewTemplateVersion.create({ data: { templateId: template.id, versionNumber: 1, reviewMode: "GUIDED_FEEDBACK", status: "PUBLISHED" } });
    const reviewRequest = await db.reviewRequest.create({ data: { submissionId: submission.id, projectId: project2.id, requesterId: reporter, templateVersionId: templateVersion.id, artifactRevisionId: revision.id, status: "IN_REVIEW" } });
    const assignment = await db.reviewerAssignment.create({ data: { submissionId: submission.id, reviewRequestId: reviewRequest.id, artifactRevisionId: revision.id, reviewerId: userId, assignedById: reporter, anonymousCode: `SAFETY-${randomUUID()}`, status: "accepted" } });
    const row = await report(userId), owned = await claim(row.id);
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "REVOKE", reason: "Official institution findings confirm the current appointment claim is false.", findings: "The institution identified this exact current claim and confirmed the contradiction." });
    expect((await db.mentorRelationship.findUniqueOrThrow({ where: { id: relationship.id } })).status).toBe("ENDED");
    expect((await db.mentorshipRequest.findUniqueOrThrow({ where: { id: invitation.id } })).status).toBe("CANCELLED");
    expect((await db.mentorAccess.findUniqueOrThrow({ where: { id: access.id } })).revokedAt).not.toBeNull();
    expect((await db.mentorFeedback.findUniqueOrThrow({ where: { id: feedback.id } })).body).toContain("Historical academic feedback");
    expect((await db.reviewRequest.findUniqueOrThrow({ where: { id: reviewRequest.id } })).status).toBe("CANCELLED");
    expect((await db.reviewerAssignment.findUniqueOrThrow({ where: { id: assignment.id } })).status).toBe("cancelled");
    expect((await db.submissionRevision.findUniqueOrThrow({ where: { id: revision.id } })).contentSnapshot).toBe("# Original methods and evidence");
    const notices = await db.notification.findMany({ where: { userId: reporter, targetUuid: project.id } });
    expect(notices.length).toBeGreaterThan(0); expect(JSON.stringify(notices)).not.toContain("claim is false");
    let received = await safety.details(row.id, userId); received = await safety.appeal(row.id, userId, { expectedVersion: received.version, reason: "Please reassess this decision with updated evidence from the institution.", evidenceLinks: [] });
    await safety.decideAppeal(received.appeals[0]!.id, otherAdmin, { expectedVersion: 1, decision: "OVERTURNED", reason: "Reverification remains necessary, while the adverse finding has been reconsidered." });
    expect((await db.mentorRelationship.findUniqueOrThrow({ where: { id: relationship.id } })).status).toBe("ENDED");
    expect((await db.mentorAccess.findUniqueOrThrow({ where: { id: access.id } })).revokedAt).not.toBeNull();
    expect(await capabilityService.list(userId)).not.toContain("MENTOR_PROJECT");
  });

  it("binds revocation to the exact credential, preserves history and provides a new-verification path", async () => {
    const userId = await account("LECTURER"), old = await credential(userId), row = await report(userId), owned = await claim(row.id);
    await new Promise(resolve => setTimeout(resolve, 5)); const fresh = await credential(userId);
    await expect(safety.decide(row.id, admin, { expectedVersion: owned.version, action: "REVOKE", reason: "Current position claim was contradicted by official institution evidence.", findings: "This report references the old credential, not the newer reviewed position." })).rejects.toMatchObject({ statusCode: 409 });
    await expect(profiles.revokeVerification(old.id, { reason: "Historical credential must not revoke a newer position" }, admin)).rejects.toMatchObject({ statusCode: 409 });
    await profiles.revokeVerification(fresh.id, { reason: "The institution confirms that this current appointment is no longer valid." }, admin);
    expect((await db.verificationEvidence.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("VERIFIED");
    expect((await db.verificationEvidence.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe("INVALIDATED");
    expect(await capabilityService.list(userId)).not.toContain("STRUCTURED_REVIEW");
    const administrative = await db.academicProfileReport.findFirstOrThrow({ where: { targetUserId: userId, verificationRequestId: fresh.id, decision: "REVOKE" } });
    const received = await safety.details(administrative.id, userId); expect(received.canAppeal).toBe(true); expect(received.snapshot?.provenance).toBe("ADMIN_VERIFICATION_REVIEW");
    await safety.appeal(administrative.id, userId, { expectedVersion: received.version, reason: "Please independently reassess the direct current-position revocation and its supporting evidence.", evidenceLinks: [] });
  });

  it("upholds a scoped restriction without restoring formal capabilities or closing the ordinary account", async () => {
    const userId = await account("LECTURER"); await credential(userId); const row = await report(userId), owned = await claim(row.id);
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "RESTRICT", reason: "Formal academic capabilities are held pending a reliable clarification of the current position.", findings: "The official dated record materially contradicts the claim under review." });
    const received = await safety.details(row.id, userId), appeal = await safety.appeal(row.id, userId, { expectedVersion: received.version, reason: "Please independently review the evidence submitted about this current academic position.", evidenceLinks: [] });
    await safety.decideAppeal(appeal.appeals[0]!.id, otherAdmin, { expectedVersion: 1, decision: "UPHELD", reason: "The independent review finds the current material contradiction remains unresolved." });
    expect((await safety.details(row.id, userId)).appeals[0]!.status).toBe("UPHELD"); expect((await safety.details(row.id, userId)).canAppeal).toBe(false);
    expect(await capabilityService.list(userId)).not.toContain("MENTOR_PROJECT"); expect(await capabilityService.list(userId)).toContain("BASIC_RESEARCH");
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).accountStatus).toBe("ACTIVE");
  });

  it("keeps ordinary student cases out of Lecturer-only operations", async () => {
    const userId = await account(), row = await report(userId, "OTHER"), owned = await claim(row.id);
    await expect(safety.decide(row.id, admin, { expectedVersion: owned.version, action: "REVOKE", reason: "This student profile should be corrected through ordinary moderation.", findings: "There is no verified Lecturer claim." })).rejects.toMatchObject({ statusCode: 409 });
    expect(await capabilityService.list(userId)).toContain("CREATE_RESEARCH_PROJECT");
  });

  it("supports targeted re-verification for a migrated verified position without a historic request row", async () => {
    const userId = await account("LECTURER");
    await db.academicProfile.update({ where: { userId }, data: { positionStatus: "VERIFIED", roleVerificationStatus: "VERIFIED", verifiedAt: new Date() } });
    const row = await report(userId), owned = await claim(row.id);
    expect(owned.verificationRequestId).toBeUndefined();
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "REVERIFY", reason: "Please provide current institution evidence for the migrated Lecturer position.", findings: "The dated institution record requires a new assessment of the current employment claim." });
    const received = await safety.details(row.id, userId); expect(received.canRespond).toBe(true); expect(received.canAppeal).toBe(true);
    expect((await db.academicProfile.findUniqueOrThrow({ where: { userId } })).positionStatus).toBe("INVALIDATED");
    expect(await capabilityService.list(userId)).not.toContain("MENTOR_PROJECT"); expect(await capabilityService.list(userId)).toContain("BASIC_RESEARCH");
  });

  it("keeps legacy public IDs interoperable while storing stable UUID actors and assignment ownership", async () => {
    const source = await account(), subject = await account(), reviewer = await account("STUDENT", "ADMIN");
    const legacySource = randomUUID().replaceAll("-", "").slice(0, 24), legacySubject = randomUUID().replaceAll("-", "").slice(0, 24), legacyReviewer = randomUUID().replaceAll("-", "").slice(0, 24);
    for (const [id, legacyMongoId] of [[source, legacySource], [subject, legacySubject], [reviewer, legacyReviewer]]) await db.user.update({ where: { id }, data: { legacyMongoId } });
    const row = await safety.report(legacySource, academicReportSchema.parse({ targetUserId: legacySubject, category: "OTHER", claimScope: "PROFILE", description: "Please investigate the current institution claim for this legacy account." }));
    expect((await db.academicProfileReport.findUniqueOrThrow({ where: { id: row.id } })).reporterId).toBe(source); expect(row.targetUserId).toBe(subject);
    const claimed = await safety.claim(row.id, legacyReviewer, { expectedVersion: row.version }); expect(claimed.assignedToMe).toBe(true);
    await safety.decide(row.id, legacyReviewer, { expectedVersion: claimed.version, action: "DISMISS", reason: "The current institution claim has no actionable discrepancy." });
    expect((await safety.details(row.id, legacySource)).status).toBe("DISMISSED");
  });

  it("rate-limits authenticated report submission and never changes the reported credentials", async () => {
    const source = await account(), user = await db.user.findUniqueOrThrow({ where: { id: source } }), token = (await authService.login({ email: user.email, password })).tokens.accessToken;
    const statuses: number[] = [];
    for (let index = 0; index < 6; index++) {
      const response = await fetch(`${base}/profile-reports`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ targetUserId: target, category: "OTHER", claimScope: "PROFILE", description: "Please investigate the official institution information shown on this profile." }) }); statuses.push(response.status);
    }
    expect(statuses[0]).toBe(201); expect(statuses.at(-1)).toBe(429); expect(statuses.filter(s => s === 201)).toHaveLength(1);
    expect(await capabilityService.list(target)).toContain("MENTOR_PROJECT");
  });

  it("delivers only an authorized generic email deep link, never reporter identity or private case evidence", async () => {
    const userId = await account(), row = await report(userId, "OTHER"), owned = await claim(row.id);
    await safety.decide(row.id, admin, { expectedVersion: owned.version, action: "CLARIFY", reason: "Please explain the current public academic affiliation.", internalNote: "PRIVATE ADMIN ONLY" });
    const notification = await db.notification.findFirstOrThrow({ where: { userId, eventKey: { startsWith: `ACADEMIC_SAFETY:${row.id}:` } } });
    const mode = env.EMAIL_DELIVERY_MODE; env.EMAIL_DELIVERY_MODE = "smtp";
    const send = vi.spyOn(authMailService, "sendAcademicSafety").mockResolvedValue(true);
    try {
      await deliverAcademicSafetyEmail(notification.id);
      const serialized = JSON.stringify(send.mock.calls); expect(serialized).not.toContain("PRIVATE"); expect(serialized).not.toContain(reporter); expect(serialized).toContain("profile-reports"); expect(serialized).toContain("received");
      const forged = await db.notification.create({ data: { userId: outsider, title: "Private case", message: "No access", type: "ACADEMIC_SAFETY_CASE", eventKey: `ACADEMIC_SAFETY:${row.id}:forged`, emailStatus: "PENDING", emailPayload: { reportId: row.id } } });
      await deliverAcademicSafetyEmail(forged.id); expect(send).toHaveBeenCalledTimes(1); expect((await db.notification.findUniqueOrThrow({ where: { id: forged.id } })).emailStatus).toBe("SKIPPED");
    } finally { env.EMAIL_DELIVERY_MODE = mode; send.mockRestore(); }
  });

  it("validates safe links without fetching evidence and refuses unauthorized claim records", async () => {
    for (const url of ["http://example.com", "https://127.0.0.1/private", "https://user:pass@example.com", "https://localhost/private", "https://example.com:8443/file"]) expect(academicReportSchema.safeParse({ targetUserId: target, category: "OTHER", claimScope: "PROFILE", description: "Please check the institution position displayed on this profile", evidenceLinks: [url] }).success).toBe(false);
    await expect(safety.report(reporter, academicReportSchema.parse({ targetUserId: target, category: "OTHER", claimScope: "OUTPUT", claimRecordId: randomUUID(), description: "This output is not public and must not be added to a report snapshot" }))).rejects.toMatchObject({ statusCode: 404 });
  });

  it("requires authenticated reporting, rejects community moderators on Admin endpoints and persists notifications", async () => {
    const unauth = await fetch(`${base}/profile-reports`); expect(unauth.status).toBe(401);
    const user = await db.user.findUniqueOrThrow({ where: { id: outsider } }), token = (await authService.login({ email: user.email, password })).tokens.accessToken;
    const response = await fetch(`${base}/admin/profile-reports`, { headers: { Authorization: `Bearer ${token}` } }); expect(response.status).toBe(403);
    const own = await safety.list(target, caseQuery.parse({ view: "received" })); expect(own.data.every(r => r.viewerRole === "SUBJECT")).toBe(true);
    expect(await db.notification.count({ where: { eventKey: { startsWith: "ACADEMIC_SAFETY:" } } })).toBeGreaterThan(0);
  });

  it("uses one backend approval policy for preview and commit with manual linkage, source provenance and stale checks", async () => {
    const userId = await account("LECTURER"), profile = await db.academicProfile.findUniqueOrThrow({ where: { userId } }), user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const request = await db.verificationEvidence.create({ data: { userId, academicProfileId: profile.id, institutionId, verificationType: "POSITION", sourceType: "INSTITUTIONAL_PROFILE", verificationMethod: "MANUAL_INSTITUTIONAL_EVIDENCE", status: "PENDING", metadata: { claimedName: user.fullName, institutionName: "Safety fixture university", institutionId, positionTitle: "Lecturer", primaryPosition: "LECTURER", positionCategory: "LECTURER", academicRole: "LECTURER" }, sources: { create: [{ slot: 1, type: "OFFICIAL_STAFF_DIRECTORY", sourceKind: "URL", reference: `https://${domain}/people/current`, urlTrustStatus: "REGISTRY_APPROVED" }] } }, include: { sources: true } });
    const input: AcademicVerificationDecision = { decision: "approve", expectedRevision: 1, evidenceChecks: request.sources.map(s => ({ id: s.id, status: "VALID" })), assessment: { institutionSourceIds: request.sources.map(s => s.id), applicantLink: "TRUSTED_INSTITUTION_RECORD", linkageReference: `https://${domain}/people/current`, applicantLinked: true, currentLecturerClaimSupported: true, noMaterialContradiction: true, rationale: "Official current staff record independently links this account's applicant and the claimed position." } };
    expect((await assessLecturerApproval(db, request.id, { ...input, assessment: undefined } as never, admin)).eligible).toBe(false);
    expect((await assessLecturerApproval(db, request.id, { ...input, assessment: { ...input.assessment!, applicantLinked: false } } as never, admin)).blockers).toContainEqual({ code: "APPLICANT_LINK_NOT_ESTABLISHED" });
    expect((await assessLecturerApproval(db, request.id, input as never, admin)).eligible).toBe(true);
    const linkage = await db.academicVerificationEvidence.create({ data: { profileId: profile.id, value: institutionId, type: "TRUSTED_SSO_FACULTY", source: "SYSTEM", status: "VALIDATED", createdAt: new Date(), validatedAt: new Date() } });
    const trusted = { ...input, assessment: { ...input.assessment!, applicantLink: "EXISTING_TRUSTED_EVIDENCE", linkageSourceId: linkage.id, linkageReference: undefined } };
    expect((await assessLecturerApproval(db, request.id, trusted as never, admin)).eligible).toBe(true);
    await db.academicVerificationEvidence.update({ where: { id: linkage.id }, data: { status: "REJECTED" } });
    expect((await assessLecturerApproval(db, request.id, trusted as never, admin)).blockers).toContainEqual({ code: "EXISTING_LINKAGE_EVIDENCE_REQUIRED" });
    await expect(profiles.decideVerification(request.id, trusted as never, admin)).rejects.toMatchObject({ statusCode: 400 });
    const stale = await assessLecturerApproval(db, request.id, { ...input, expectedRevision: 2 } as never, admin); expect(stale.eligible).toBe(false);
    await profiles.decideVerification(request.id, input as never, admin);
    expect(await capabilityService.list(userId)).toContain("MENTOR_PROJECT");
    expect(JSON.stringify(await profiles.getMine(userId))).not.toContain("Official current staff record independently");
  });
});
