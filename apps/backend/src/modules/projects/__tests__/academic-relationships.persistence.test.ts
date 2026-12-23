import { mentorAccessService as access } from "../mentor-access.service.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { beforeEach, afterAll, describe, it, expect, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { projectMentorshipService as service } from "../project-mentorship.service.js";
import { mentorshipApplicationsService } from "../mentorship-applications.service.js";
import { academicProfileService } from "../../academic-profiles/academic-profile.service.js";
import { canAccessProjectAsMentor } from "../academic-relationship-access.js";
import { submissionService } from "../../submissions/submission.service.js";
import { env } from "../../../config/env.js";
import { newCreatedAcademicData, removeCreatedAcademicData } from "./academic-test-data.js";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) } }));

// This suite runs only against the scratch database created by the integration harness.
const enabled = process.env.STUDENT_AFFILIATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Use an isolated _test database");

describe.skipIf(!enabled).sequential("academic relationship consent (PostgreSQL)", () => {
  let owner = "", lecturer = "", member = "", unverified = "", admin = "", project = "";
  const created = newCreatedAcademicData();
  beforeEach(async () => {
    const db = getPrisma();
    const ids: string[] = [];
    for (const [name, role, verified] of [["Owner", "STUDENT", false], ["Lecturer", "LECTURER", true], ["Member", "RESEARCHER", false], ["Claimant", "LECTURER", false], ["Admin", "RESEARCHER", false]] as const) {
      const user = await db.user.create({ data: { email: `${crypto.randomUUID()}@example.test`, fullName: name, institution: "University of Melbourne", emailVerifiedAt: new Date(), ...(name === "Admin" ? { systemRole: "ADMIN", role: "admin" } : {}) } });
      ids.push(user.id);
      created.userIds.push(user.id);
      await db.academicProfile.create({ data: { userId: user.id, academicRole: role, primaryPosition: role === "LECTURER" ? "LECTURER" : "STUDENT", positionTitle: role === "LECTURER" ? "Lecturer" : "Student", roleVerificationStatus: verified ? "VERIFIED" : "SELF_DECLARED", positionStatus: verified ? "VERIFIED" : "NOT_SUBMITTED", supportAvailability: { enabled: true } } });
    }
    [owner, lecturer, member, unverified, admin] = ids;
    project = (await createProjectFixture({ data: { ownerId: owner, title: "Safe title", description: "CONFIDENTIAL internal description", mentorshipSummary: "We compare evaluation methods for research studies in student teams.", visibility: "PRIVATE" } })).id;
    await db.projectMember.create({ data: { projectId: project, userId: member, role: "MEMBER", status: "ACTIVE" } });
  });
  afterAll(async () => {
    await removeCreatedAcademicData(created);
    await disconnectPostgres();
  });

  it("allows owner requests and grants scoped access only after Lecturer acceptance", async () => {
    await expect(service.request(project, member, { mentorUserId: lecturer, message: "Help with research methods" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.request(project, owner, { mentorUserId: unverified, message: "Help with research methods" })).rejects.toMatchObject({ statusCode: 403 });
    const request = await service.request(project, owner, { mentorUserId: lecturer, message: "Help evaluate methods" });
    expect(request.status).toBe("PENDING");
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(false);
    await expect(service.workspace(project, lecturer)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.accept(project, request.id, owner)).rejects.toMatchObject({ statusCode: 403 });
    await service.accept(project, request.id, lecturer);
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(true);
    const workspace = await access.workspace(project, lecturer);
    expect(workspace.policies[0].shares).toEqual([]);
    expect(JSON.stringify(workspace)).not.toContain("CONFIDENTIAL");
    const grant = await getPrisma().mentorAccess.findUniqueOrThrow({ where: { requestId: request.id } });
    await access.comment(project, lecturer, grant.id, { kind: "MESSAGE", body: "Consider a control group", shareId: null, replyToId: null, creditRoles: [], clientKey: crypto.randomUUID() });
    expect(await getPrisma().projectMember.count({ where: { projectId: project, userId: lecturer } })).toBe(0);
    await expect(submissionService.assignReviewer(project, { reviewerId: lecturer }, admin)).rejects.toMatchObject({ statusCode: 409 });
    await service.end(project, (await service.accept(project, request.id, lecturer)).relationshipId!, owner, "Study finished");
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(false);
    await expect(service.workspace(project, lecturer)).rejects.toMatchObject({ statusCode: 403 });
    expect(await getPrisma().mentorFeedback.count({ where: { projectId: project } })).toBe(1);
  });

  it("offers require discovery opt-in and a separate invitation with lecturer consent without private content leaks", async () => {
    await expect(service.offer(project, lecturer, { message: "Offer research guidance" })).rejects.toMatchObject({ statusCode: 409 });
    await service.settings(project, owner, { discovery: "SEEKING_MENTOR", summary: "We seek help designing evaluation", expertise: ["Empirical research"] });
    const previews = (await service.discovery(lecturer)).items;
    const preview = previews.find(p => p.id === project)!;
    expect(preview.summary).toContain("evaluation");
    expect(preview.supportTypes).toEqual([]);
    expect(Object.keys(preview).sort()).toEqual(["availableRoles", "discovery", "expertise", "id", "mentoringNeeds", "methodologies", "researchAreas", "researchField", "sharedProfileCount", "stage", "summary", "supportTypes", "teamMemberCount", "title"].sort());
    expect(JSON.stringify(preview)).not.toContain("CONFIDENTIAL");
    await expect(service.discovery(unverified)).rejects.toMatchObject({ statusCode: 403 });
    // An offer is now a mentorship application: only the owner can act on it, and shortlisting is not
    // access. The project stays private until the owner sends an explicit mentor invitation.
    const offer = await service.offer(project, lecturer, { message: "I can mentor this project" });
    const application = await getPrisma().mentorshipApplication.findUniqueOrThrow({ where: { id: offer.id } });
    expect(application.status).toBe("APPLIED");
    expect(await getPrisma().mentorshipRequest.count({ where: { projectId: project } })).toBe(0);
    const act = (actor: string) => mentorshipApplicationsService.action(project, offer.id, actor, { action: "SHORTLIST", expectedVersion: application.version });
    await expect(act(lecturer)).rejects.toMatchObject({ statusCode: 403 });
    await expect(act(member)).rejects.toMatchObject({ statusCode: expect.any(Number) });
    await expect(service.workspace(project, lecturer)).rejects.toMatchObject({ statusCode: 403 });
    const shortlisted = await act(owner);
    expect(shortlisted.status).toBe("SHORTLISTED");
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(false);
    const invitation = await service.request(project, owner, { mentorUserId: lecturer, message: "Please guide our evaluation", applicationId: offer.id, expectedApplicationVersion: shortlisted.version });
    await expect(service.accept(project, invitation.id, owner)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.accept(project, invitation.id, member)).rejects.toMatchObject({ statusCode: 403 });
    await service.accept(project, invitation.id, lecturer);
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(true);
    expect((await getPrisma().project.findUniqueOrThrow({ where: { id: project } })).visibility).toBe("PRIVATE");
  });

  it("serializes duplicate creation and accept/cancel races", async () => {
    const creates = await Promise.allSettled([1, 2].map(() => service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" })));
    expect(creates.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const request = await getPrisma().mentorshipRequest.findFirstOrThrow({ where: { projectId: project } });
    const results = await Promise.allSettled([service.accept(project, request.id, lecturer), service.cancel(project, request.id, owner)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await getPrisma().mentorshipRequest.count({ where: { projectId: project } })).toBe(1);
  });

  it.each(["decline", "cancel"] as const)("enforces availability, %s cooldown, reinvitation and historical expiry", async action => {
    const db = getPrisma();
    await db.academicProfile.update({ where: { userId: lecturer }, data: { supportAvailability: { enabled: false } } });
    await expect(service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" })).rejects.toMatchObject({ statusCode: 409 });
    await db.academicProfile.update({ where: { userId: lecturer }, data: { supportAvailability: { enabled: true } } });
    const request = await service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" });
    await expect(service.cancel(project, request.id, lecturer)).rejects.toMatchObject({ statusCode: 403 });
    const closed = action === "decline"
      ? await service.decline(project, request.id, lecturer)
      : await service.cancel(project, request.id, owner);
    expect(closed.status).toBe(action === "decline" ? "DECLINED" : "CANCELED_BY_PROJECT");
    await expect(service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" })).rejects.toMatchObject({ statusCode: 409 });
    await db.mentorshipRequest.update({ where: { id: request.id }, data: { respondedAt: new Date(0) } });
    // Invitations can be sent directly after cooldown, without restarting a recruitment round.
    const next = await service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" });
    expect(next.id).not.toBe(request.id);
    expect(next.status).toBe("PENDING");
    expect((await db.mentorshipRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe(closed.status);
    await db.mentorshipRequest.update({ where: { id: next.id }, data: { expiresAt: new Date(0) } });
    await expect(service.accept(project, next.id, lecturer)).rejects.toMatchObject({ statusCode: 409 });
    expect((await service.list(project, owner)).requests.find(r => r.id === next.id)?.status).toBe("EXPIRED");
  });

  it("bounds creation by configured requester limit across projects", async () => {
    await getPrisma().mentorshipRequest.createMany({ data: Array.from({ length: env.ACADEMIC_RELATIONSHIP_REQUEST_LIMIT }, () => ({ projectId: project, mentorUserId: lecturer, requestedBy: owner, status: "DECLINED", respondedAt: new Date(0) })) });
    await expect(service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("keeps legacy public Project IDs consistent in relationship responses", async () => {
    const legacy = crypto.randomUUID().replaceAll("-", "").slice(0, 24);
    await getPrisma().project.update({ where: { id: project }, data: { legacyMongoId: legacy } });
    const request = await service.request(legacy, owner, { mentorUserId: lecturer, message: "Help with research methods" });
    expect(request.projectId).toBe(legacy);
    expect(request.project?.id).toBe(legacy);
    await service.accept(legacy, request.id, lecturer);
    expect((await access.workspace(legacy, lecturer)).projectId).toBe(project);
  });

  it("removes current access on verification revocation or role changes and preserves history", async () => {
    const db = getPrisma();
    const request = await service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" });
    await service.accept(project, request.id, lecturer);
    await db.academicProfile.update({ where: { userId: lecturer }, data: { positionStatus: "INVALIDATED" } });
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(false);
    await expect(service.workspace(project, lecturer, "Forbidden note")).rejects.toMatchObject({ statusCode: 403 });
    await db.academicProfile.update({ where: { userId: lecturer }, data: { positionStatus: "VERIFIED", academicRole: "RESEARCHER" } });
    expect(await canAccessProjectAsMentor(project, lecturer)).toBe(false);
    expect((await db.mentorRelationship.findFirstOrThrow({ where: { sourceRequestId: request.id } })).startedAt).not.toBeNull();
    await service.end(project, (await service.list(project, lecturer)).relationships[0]!.id, lecturer);
  });

  it("blocks acceptance after archive or verification changes and isolates requests", async () => {
    const request = await service.request(project, owner, { mentorUserId: lecturer, message: "Help with research methods" });
    await expect(service.list(project, unverified)).rejects.toMatchObject({ statusCode: 403 });
    await getPrisma().academicProfile.update({ where: { userId: lecturer }, data: { roleVerificationStatus: "REJECTED" } });
    await expect(service.accept(project, request.id, lecturer)).rejects.toMatchObject({ statusCode: 403 });
    await getPrisma().academicProfile.update({ where: { userId: lecturer }, data: { roleVerificationStatus: "VERIFIED" } });
    await getPrisma().project.update({ where: { id: project }, data: { status: "ARCHIVED" } });
    await expect(service.accept(project, request.id, lecturer)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("keeps non-FPT Lecturer evidence private, supports more-info and safe concurrent decisions", async () => {
    const db = getPrisma();
    const institution = await db.institution.create({ data: { name: "University of Melbourne", slug: `consent-${crypto.randomUUID()}` } });
    created.institutionIds.push(institution.id);
    await db.affiliation.create({ data: { userId: unverified, institutionId: institution.id, institutionName: institution.name, isPrimary: true, isCurrent: true } });
    const input = { type: "POSITION", path: "MANUAL", institutionId: institution.id, evidenceType: "DOCUMENT", primarySourceType: "EMPLOYMENT_DOCUMENT", additionalSourceType: "APPOINTMENT_DOCUMENT", additionalNote: "PRIVATE-NOTE" } as const;
    const buffer = Buffer.from("%PDF-1.4\nemployment\n%%EOF"), other = Buffer.from("%PDF-1.4\nappointment\n%%EOF");
    const file = { buffer, size: buffer.length, mimetype: "application/pdf", originalname: "employment.pdf" }, additional = { ...file, buffer: other, size: other.length, originalname: "appointment.pdf" };
    await academicProfileService.requestVerification(unverified, input, file, additional);
    let request = await db.verificationEvidence.findFirstOrThrow({ where: { userId: unverified, status: "PENDING" }, include: { sources: true } });
    await expect(academicProfileService.decideVerification(request.id, { decision: "approve" }, member)).rejects.toMatchObject({ statusCode: 403 });
    await expect(academicProfileService.decideVerification(request.id, { decision: "approve" }, unverified)).rejects.toMatchObject({ statusCode: 409 });
    await academicProfileService.decideVerification(request.id, { decision: "more_info", reason: "Provide a current appointment record" }, admin);
    expect((await db.academicProfile.findUniqueOrThrow({ where: { userId: unverified } })).positionStatus).toBe("NEEDS_MORE_INFORMATION");
    await academicProfileService.requestVerification(unverified, input, file, additional);
    request = await db.verificationEvidence.findFirstOrThrow({ where: { userId: unverified, status: "PENDING" }, include: { sources: true } });
    const approval = { decision: "approve" as const, checklist: { identityMatches: true, institutionMatches: true, currentPositionConfirmed: true, institutionControlled: true, noConflicts: true, identityBound: true, independentEvidence: true }, evidenceChecks: request.sources.map(source => ({ id: source.id, status: "VALID" as const })) };
    const decisions = await Promise.allSettled([academicProfileService.decideVerification(request.id, approval, admin), academicProfileService.decideVerification(request.id, { decision: "reject", reason: "Cannot confirm" }, admin)]);
    expect(decisions.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const publicProfile = JSON.stringify(await academicProfileService.getPublic(unverified, member));
    expect(publicProfile).not.toContain("PRIVATE-STAFF-ID");
    expect(publicProfile).not.toContain("PRIVATE-NOTE");
    expect(publicProfile).not.toContain("verificationRequests");
    expect((await db.user.findUniqueOrThrow({ where: { id: unverified } })).isActive).toBe(true);
  });
});
