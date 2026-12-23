import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectMentorshipService as service } from "../project-mentorship.service.js";
import { mentorPlanService } from "../mentor-plan.service.js";
import { canAccessProjectAsMentor } from "../academic-relationship-access.js";
import { projectRouter } from "../project.routes.js";
import { manuscriptRouter } from "../../workspaces/manuscript.routes.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { requestMentorshipSchema } from "../project-mentorship.controller.js";
import { coveredResearchNeedIds } from "../mentorship-two-way.js";
import { researchNeedsAnalysisService } from "../research-needs-analysis.service.js";
import { tokenService, hashOpaqueToken } from "../../auth/token.service.js";
import { mentorRolesService } from "../mentor-roles.service.js";
import { mentorshipPolicy } from "../mentorship-positions.js";
import { mentorshipContentService } from "../mentorship-content.service.js";
import { mentorDefaultPermissions, type ResearchSupportNeed } from "@trend/shared-types";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return { QUEUE_NAMES: {}, notificationQueue: queue(), aiJobsQueue: queue(), apiSyncQueue: queue(), openAlexIngestQueue: queue(), corpusValidationQueue: queue(), embeddingQueue: queue(), paperAnalysisQueue: queue(), reportQueue: queue(), gapsQueue: queue(), taggingQueue: queue(), topicBackfillQueue: queue(), manuscriptCompileQueue: queue(), communitySummaryQueue: queue(), hasLiveJob: vi.fn().mockResolvedValue(false) };
});
const enabled = process.env.MENTOR_WORKSPACE_INTEGRATION === "1";
if (enabled && new URL(process.env.DATABASE_URL!).pathname !== "/codex_mentorship_gap_import_test" && !/^codex_mentor_workspace_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) throw new Error("Isolated supervisor database required");
describe.skipIf(!enabled).sequential("supervisor discovery and invitation", () => {
  const db = getPrisma(); afterAll(disconnectPostgres);
  async function user(lecturer = false, name?: string) {
    const row = await db.user.create({ data: { fullName: name ?? (lecturer ? "Dr. Lecturer" : "Student researcher"), email: `${randomUUID()}@supervisor.invalid`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(), institution: "Research University", researchInterests: ["Evidence synthesis"] } });
    await db.academicProfile.create({ data: { userId: row.id, academicRole: lecturer ? "LECTURER" : "STUDENT", primaryPosition: lecturer ? "LECTURER" : "STUDENT", positionStatus: lecturer ? "VERIFIED" : "NOT_SUBMITTED", roleVerificationStatus: lecturer ? "VERIFIED" : "SELF_DECLARED", positionTitle: lecturer ? "Lecturer" : "Student", expertiseAreas: ["Computer Science"], researchKeywords: ["Clinical evaluation"], skills: ["PyTorch"], supportAvailability: { enabled: lecturer, preferredTopics: ["Medical image analysis"] } } }); return row;
  }
  async function fixture() {
    const owner = await user(), member = await user(), mentor = await user(true), other = await user(true);
    const p = await createProjectFixture({ data: { ownerId: owner.id, title: "Evidence-based research methods", researchField: "Computer Science", researchAreas: ["Medical image analysis", "Clinical evaluation"], description: "PRIVATE ORIGINAL GOAL: Compare reproducible methods in clinical image analysis with a baseline and documented evaluation protocol.", visibility: "PRIVATE", status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: p.id, userId: member.id } }); return { owner, member, mentor, other, p };
  }
  const input = (mentorUserId: string) => ({ mentorUserId, mentorRole: "UNASSIGNED" as const, message: "Your work in medical image analysis aligns with our study. We need guidance on evaluation methods.", idempotencyKey: randomUUID(), dossier: { researchSummary: "Our team compares reproducible methods for clinical image analysis. We are preparing a literature review and need guidance on study design and evaluation.", sharingConfirmed: true as const, additionalMessage: "We would welcome an introductory meeting.", expectations: { supportAreas: ["RESEARCH_METHODOLOGY"], expectedPeriod: "2026-12-01" }, shareRepresentativeProfile: false, shareRepresentativeLinks: false, shareRepresentativeWorks: false, shareTeamOverview: false, shareCompetencies: false } });
  async function auth(id: string) { const sessionId = randomUUID(); await db.refreshToken.create({ data: { userId: id, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3600000) } }); return { Authorization: `Bearer ${tokenService.signAccessToken({ sub: id, systemRole: "USER", sessionId }).token}`, "Content-Type": "application/json" }; }
  async function http() { const app = express(); app.use(express.json()); app.use("/projects/:projectId/manuscripts", manuscriptRouter); app.use("/projects", projectRouter); app.use(errorHandler); const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); return { server, base: `http://127.0.0.1:${(server.address() as { port: number }).port}/projects` }; }

  it("keeps a beginner draft private, allows broad search, and exposes only the approved discovery brief", async () => {
    const { owner, p, mentor } = await fixture();
    await db.project.update({ where: { id: p.id }, data: { title: "12", researchStage: "DISCOVERY" } });
    const file = await db.mentorshipAttachment.create({
      data: { projectId: p.id, uploadedById: owner.id, fileName: "legacy-introduction.pdf", mimeType: "application/pdf", byteSize: 4, sha256: "0".repeat(64), content: Buffer.from("test") },
    });
    const base = { expertise: [], researchAreas: [], supportTypes: [] };
    const draft = await service.settings(p.id, owner.id, {
      ...base, discovery: "CLOSED", summary: "", expectedVersion: p.version,
      mentorshipProfile: { supportUndecided: true, researchObjectives: ["Retain this existing detail"], sharedAttachmentIds: [file.id] },
    });
    expect(draft.mentorshipProfile).toMatchObject({ supportUndecided: true });
    expect((await service.mentors(p.id, owner.id, { q: mentor.email })).items.some(item => item._id === mentor.id)).toBe(true);
    await expect(service.opportunityDossier(p.id, mentor.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.settings(p.id, owner.id, { ...base, discovery: "SEEKING_MENTOR", summary: "1234567890", expectedVersion: draft.version })).rejects.toMatchObject({ statusCode: 400 });

    const discoveryTitle = "Beginning a research project";
    const summary = "Our team does not have a topic yet and would like help getting started.";
    await service.settings(p.id, owner.id, { ...base, discovery: "SEEKING_MENTOR", summary, expectedVersion: draft.version,
      mentorshipProfile: { discoveryTitle, prospectiveAccess: { preset: "ADVISOR", permissions: [...mentorDefaultPermissions], expiresAt: null } },
    });
    const dossier = await service.opportunityDossier(p.id, mentor.id);
    expect(dossier.overview).toMatchObject({ title: "12", discoveryTitle, summary, researchObjectives: [] });
    expect(dossier.overview.guidedResearchStage).toBeUndefined();
    const matches = await service.discovery(mentor.id, { q: discoveryTitle });
    expect(matches.items.find(item => item.id === p.id)).toMatchObject({ title: "12", discoveryTitle });
    expect((await db.project.findUniqueOrThrow({ where: { id: p.id } })).title).toBe("12");
    expect(dossier.needs).toMatchObject({ supportUndecided: true, supportTypes: [] });
    expect(JSON.stringify(dossier)).not.toContain("PRIVATE ORIGINAL GOAL");
    expect(dossier.collaborationTerms.sharedAttachments).toEqual([]);
    await expect(mentorshipContentService.file(file.id, mentor.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(await service.settings(p.id, owner.id)).toMatchObject({
      mentorshipProfile: { researchObjectives: ["Retain this existing detail"], sharedAttachmentIds: [file.id] },
      sharedAttachments: [{ id: file.id }],
    });
    expect(dossier.team.consentedMembers.map(m => m.userId)).toContain(owner.id);
    expect(await db.mentorAccess.count({ where: { projectId: p.id } })).toBe(0);
    expect((await db.project.findUniqueOrThrow({ where: { id: p.id } })).visibility).toBe("PRIVATE");

    const proposal = {
      mentorRole: "UNASSIGNED" as const, consentConfirmed: true as const, supportAreas: ["RESEARCH_DIRECTION" as const],
      message: "I can help the team choose a research question and prepare its first study.",
      expectedDiscoveryVersion: dossier.discoveryVersion, expectedPolicyHash: dossier.collaborationTerms.prospectiveAccess!.policyHash!, idempotencyKey: randomUUID(),
    };
    await expect(service.propose(p.id, mentor.id, { ...proposal, expectedDiscoveryVersion: draft.version })).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.propose(p.id, mentor.id, { ...proposal, expectedPolicyHash: "f".repeat(64) })).rejects.toMatchObject({ statusCode: 409 });
    const request = await service.propose(p.id, mentor.id, proposal);
    expect(request.status).toBe("PENDING");
    expect(await canAccessProjectAsMentor(p.id, mentor.id)).toBe(false);
  });

  it("searches names, verified account email, institution, fields, keywords, skills and preferred topics without leaking private fields", async () => {
    const f = await fixture();
    await db.academicProfile.update({ where: { userId: f.mentor.id }, data: { privacySettings: { researchMethods: ["Qualitative analysis"] } } });
    for (const q of [f.mentor.fullName, f.mentor.email, "Research University", "Computer Science", "Clinical evaluation", "PyTorch", "Medical image analysis"]) expect((await service.mentors(f.p.id, f.owner.id, { q })).items.some(r => r._id === f.mentor.id)).toBe(true);
    const result = await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email }); expect(result.items[0]?.matchedTerms).toContain("Computer Science"); expect(JSON.stringify(result)).not.toContain(f.mentor.email);
    expect((await service.mentors(f.p.id, f.owner.id, { technology: "Qualitative analysis", q: f.mentor.email })).items[0]?._id).toBe(f.mentor.id);
    await db.academicProfile.update({ where: { userId: f.mentor.id }, data: { privacySettings: { expertise: "PRIVATE", researchInterests: "PRIVATE", researchMethods: ["Qualitative analysis"] } } });
    expect((await service.mentors(f.p.id, f.owner.id, { q: "PyTorch" })).items.some(r => r._id === f.mentor.id)).toBe(false);
    expect((await service.mentors(f.p.id, f.owner.id, { technology: "Qualitative analysis", q: f.mentor.email })).items).toEqual([]);
    expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items[0]?.matchedTerms).toEqual([]);
    await db.academicProfile.update({ where: { userId: f.mentor.id }, data: { positionStatus: "NOT_SUBMITTED" } }); expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items).toEqual([]);
  });
  it("labels demo profiles and excludes unavailable lecturers", async () => {
    const f = await fixture(); await db.user.update({ where: { id: f.mentor.id }, data: { fullName: "TS. Demo Lecturer (Demo)" } });
    expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items[0]?.isDemo).toBe(true);
    await db.academicProfile.update({ where: { userId: f.mentor.id }, data: { supportAvailability: { enabled: false } } }); expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items).toEqual([]);
  });
  it("keeps private project context out of invitation defaults and freezes the separately approved summary", async () => {
    const f = await fixture();
    await db.researchPlan.upsert({ where: { projectId: f.p.id }, create: { projectId: f.p.id, searchStrategy: "PyTorch, Clinical evaluation", updatedById: f.owner.id }, update: { searchStrategy: "PyTorch, Clinical evaluation" } });
    const before = await service.settings(f.p.id, f.owner.id); expect(before.invitationDefaults?.summary).toBe(""); expect(before.invitationDefaults?.keywords).toEqual([]); expect(before.invitationDefaults?.researchField).toBeUndefined();
    expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items[0]?.matchedTerms).toContain("PyTorch");
    await expect(service.settings(f.p.id, f.mentor.id)).rejects.toMatchObject({ statusCode: 403 });
    const request = await service.request(f.p.id, f.owner.id, input(f.mentor.id));
    const incoming = await service.requestDetail(f.p.id, request.id, f.mentor.id); expect(incoming.project.summary).toBe(input(f.mentor.id).dossier.researchSummary); expect(incoming.dossier?.additionalMessage).toBe("We would welcome an introductory meeting.");
    expect(JSON.stringify(incoming)).not.toContain("PRIVATE ORIGINAL GOAL"); expect(incoming.dossier?.expectations.supportAreas).toEqual(["RESEARCH_METHODOLOGY"]);
    await db.project.update({ where: { id: f.p.id }, data: { title: "Updated private title", description: "PRIVATE NEW DATA", mentorshipSummary: "New discovery summary" } });
    const frozen = await service.requestDetail(f.p.id, request.id, f.mentor.id); expect(frozen.project.title).toBe(f.p.title); expect(frozen.project.summary).toBe(incoming.project.summary); expect(frozen.dossier?.project.abstract).toBe(incoming.project.summary);
    expect((await db.project.findUniqueOrThrow({ where: { id: f.p.id } })).visibility).toBe("PRIVATE");
  });
  it("invites directly without a shortlist, full-plan capacity or candidate ordering barrier", async () => {
    const f = await fixture();
    for (const lecturer of [f.other, await user(true), await user(true), await user(true)]) await mentorPlanService.change(f.p.id, f.owner.id, { action: "add", mentorUserId: lecturer.id, mentorRole: "PRIMARY", expectedVersion: (await mentorPlanService.read(f.p.id, f.owner.id)).version });
    const before = await mentorPlanService.read(f.p.id, f.owner.id); const request = await service.request(f.p.id, f.owner.id, input(f.mentor.id)); expect(request.status).toBe("PENDING"); expect((await mentorPlanService.read(f.p.id, f.owner.id)).candidates).toHaveLength(before.candidates.length);
    expect(await db.mentorshipRequest.count({ where: { projectId: f.p.id } })).toBe(1);
  });
  it("is idempotent under simultaneous send and accept, notifies once and creates a relationship rather than a project team membership", async () => {
    const f = await fixture(), body = input(f.mentor.id); const [a, b] = await Promise.all([service.request(f.p.id, f.owner.id, body), service.request(f.p.id, f.owner.id, body)]); expect(a.id).toBe(b.id);
    expect(await db.notification.count({ where: { eventKey: `MENTORSHIP_REQUEST_RECEIVED:${a.id}:${f.mentor.id}` } })).toBe(1);
    expect(await canAccessProjectAsMentor(f.p.id, f.mentor.id)).toBe(false); expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items[0]?.mentorshipStatus).toBe("PENDING");
    const [accepted, retried] = await Promise.all([service.accept(f.p.id, a.id, f.mentor.id), service.accept(f.p.id, a.id, f.mentor.id)]); expect(accepted.status).toBe("ACCEPTED"); expect(retried.id).toBe(a.id); expect(await db.mentorRelationship.count({ where: { projectId: f.p.id, mentorUserId: f.mentor.id } })).toBe(1);
    expect(await db.projectMember.count({ where: { projectId: f.p.id, userId: f.mentor.id } })).toBe(0); expect(await canAccessProjectAsMentor(f.p.id, f.mentor.id)).toBe(true); expect((await service.mentors(f.p.id, f.owner.id, { q: f.mentor.email })).items[0]?.mentorshipStatus).toBe("ACTIVE");
    expect(await db.reviewRequest.count({ where: { projectId: f.p.id } })).toBe(0); expect(await db.projectTask.count({ where: { projectId: f.p.id } })).toBe(0); await expect(service.request(f.p.id, f.owner.id, input(f.mentor.id))).rejects.toMatchObject({ statusCode: 409 });
    const changed = structuredClone(body); changed.dossier.researchSummary += " Changed"; await expect(service.request(f.p.id, f.owner.id, changed)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("keeps declined, cancelled and archived invitations from granting access", async () => {
    const f = await fixture(), request = await service.request(f.p.id, f.owner.id, input(f.mentor.id));
    expect(Date.parse(request.expiresAt!) - Date.parse(request.createdAt)).toBeCloseTo(mentorshipPolicy.expiryDays * 86_400_000, -3);
    await service.decline(f.p.id, request.id, f.mentor.id); expect(await canAccessProjectAsMentor(f.p.id, f.mentor.id)).toBe(false);
    const next = await service.request(f.p.id, f.owner.id, input(f.other.id)); await service.cancel(f.p.id, next.id, f.owner.id); expect(await canAccessProjectAsMentor(f.p.id, f.other.id)).toBe(false);
    await db.project.update({ where: { id: f.p.id }, data: { status: "ARCHIVED" } }); await expect(service.request(f.p.id, f.owner.id, input((await user(true)).id))).rejects.toMatchObject({ statusCode: 409 });
    await db.project.update({ where: { id: f.p.id }, data: { deletedAt: new Date(), deletedById: f.owner.id, purgeAt: new Date(Date.now() + 30 * 86400000) } }); await expect(service.request(f.p.id, f.owner.id, input((await user(true)).id))).rejects.toMatchObject({ statusCode: 404 });
  });
  it("rejects incomplete new invitation DTOs, missing consent and forged identities through real HTTP", async () => {
    const f = await fixture(), app = await http(), body = input(f.mentor.id), headers = await auth(f.owner.id), base = `${app.base}/${f.p.id}/mentorships`;
    try {
      for (const value of [{ ...body, dossier: undefined }, { ...body, message: "" }, { ...body, dossier: { ...body.dossier, researchSummary: "" } }, { ...body, dossier: { ...body.dossier, sharingConfirmed: false } }, { ...body, dossier: { ...body.dossier, researchSummary: "test" } }, { ...body, senderId: f.member.id }]) expect((await fetch(base, { method: "POST", headers, body: JSON.stringify(value) })).status).toBe(400);
      expect((await fetch(base, { method: "POST", headers: await auth(f.member.id), body: JSON.stringify(body) })).status).toBe(403);
      const response = await fetch(base, { method: "POST", headers, body: JSON.stringify(body) }); expect(response.status).toBe(201);
      const request = (await response.json()).data;
      const pendingHeaders = await auth(f.mentor.id);
      for (const path of ["/team-chat", "/manuscripts", "/tasks", "/research/evidence"]) {
        expect((await fetch(`${app.base}/${f.p.id}${path}`, { headers })).status, `owner ${path}`).toBe(200);
        expect([403, 404], `pending ${path}`).toContain((await fetch(`${app.base}/${f.p.id}${path}`, { headers: pendingHeaders })).status);
      }
      expect((await service.mine(f.mentor.id, { view: "incoming" })).requests.some(r => r.id === request.id)).toBe(true);
      const foreign = await fixture(); expect((await fetch(`${app.base}/${foreign.p.id}/mentorships/${request.id}`, { headers: pendingHeaders })).status).toBe(404);
      expect(requestMentorshipSchema.safeParse(body).success).toBe(true);
    } finally { app.server.closeAllConnections(); app.server.close(); await once(app.server, "close"); }
  });
  it("reserves places for pending invitations and accepts concurrent responses within capacity", async () => {
    const f = await fixture(), third = await user(true);
    const requests = await Promise.all([f.mentor, f.other].map(mentor => service.request(f.p.id, f.owner.id, input(mentor.id))));
    expect(requests.every(request => request.mentorRole === "UNASSIGNED" && Boolean(request.expiresAt))).toBe(true);
    await expect(service.request(f.p.id, f.owner.id, input(third.id))).rejects.toMatchObject({ statusCode: 409 });
    const results = await Promise.allSettled(requests.map((r, i) => service.accept(f.p.id, r.id, [f.mentor, f.other][i]!.id)));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(2);
    expect(await db.mentorRelationship.count({ where: { projectId: f.p.id, status: "ACTIVE", mentorRole: "UNASSIGNED" } })).toBe(2);
    expect(await db.mentorshipRequest.count({ where: { projectId: f.p.id, status: "PENDING" } })).toBe(0);
    expect(await db.projectMember.count({ where: { projectId: f.p.id, userId: { in: [f.mentor.id, f.other.id, third.id] } } })).toBe(0);
  });
  it("preserves historical named invitations and their explicit expiry without rewriting their snapshots", async () => {
    const f = await fixture();
    const old = await db.mentorshipRequest.create({ data: { projectId: f.p.id, mentorUserId: f.mentor.id, requestedBy: f.owner.id, mentorRole: "PRIMARY", message: "Historical invitation", expiresAt: new Date(Date.now() - 1000), invitationSnapshot: { historical: true }, createdAt: new Date(Date.now() - 7 * 86400000) } });
    await service.expireRequests();
    expect(await db.mentorshipRequest.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ status: "EXPIRED", mentorRole: "PRIMARY", message: old.message, createdAt: old.createdAt, expiresAt: old.expiresAt, invitationSnapshot: old.invitationSnapshot });
    const fresh = await service.request(f.p.id, f.owner.id, input(f.other.id));
    expect(Date.parse(fresh.expiresAt!) - Date.parse(fresh.createdAt)).toBeCloseTo(mentorshipPolicy.expiryDays * 86_400_000, -3);
  });
  it("retires new role operations and preserves pending legacy proposal history", async () => {
    const f = await fixture();
    const request = await service.request(f.p.id, f.owner.id, input(f.mentor.id));
    await service.accept(f.p.id, request.id, f.mentor.id);
    const relationship = await db.mentorRelationship.findFirstOrThrow({ where: { projectId: f.p.id } });
    const assignments = [{ relationshipId: relationship.id, mentorId: f.mentor.id, fullName: f.mentor.fullName, from: "UNASSIGNED", to: "PRIMARY" }];
    const proposal = await db.projectActivity.create({ data: { projectId: f.p.id, actorId: f.owner.id, type: "MENTOR_ROLES_PROPOSED", entityKind: "MENTOR_ROLES", metadata: { ownerId: f.owner.id, assignments } } });
    const rolesInput = { clientKey: randomUUID(), assignments: [{ relationshipId: relationship.id, role: "PRIMARY" as const }] };
    await expect(mentorRolesService.propose(f.p.id, f.owner.id, rolesInput)).rejects.toMatchObject({ statusCode: 409 });
    await expect(mentorRolesService.propose(f.p.id, f.member.id, rolesInput)).rejects.toMatchObject({ statusCode: 403 });
    const workspace = await mentorRolesService.read(f.p.id, f.owner.id);
    expect(workspace.canPropose).toBe(false);
    expect(workspace.proposals[0]).toMatchObject({ id: proposal.id, status: "SUPERSEDED", canConfirm: false, canCancel: false });
    await expect(mentorRolesService.respond(f.p.id, f.mentor.id, proposal.id, "ACCEPT")).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.projectActivity.count({ where: { projectId: f.p.id, type: "MENTOR_ROLES_APPLIED" } })).toBe(0);
    expect((await db.mentorRelationship.findUniqueOrThrow({ where: { id: relationship.id } })).mentorRole).toBe("UNASSIGNED");
    expect((await db.projectActivity.findUniqueOrThrow({ where: { id: proposal.id } })).metadata).toMatchObject({ assignments });
    const foreign = await fixture(); await expect(mentorRolesService.read(foreign.p.id, f.mentor.id)).rejects.toMatchObject({ statusCode: 403 });
  });
  async function briefInput(f: Awaited<ReturnType<typeof fixture>>) {
    const settings = await service.settings(f.p.id, f.owner.id);
    return { mentorUserId: f.mentor.id, mentorRole: "UNASSIGNED" as const, message: "Please guide our clinical evaluation methods.", idempotencyKey: randomUUID(), expectedPreviewToken: settings.invitationContext.token, dossier: { presentation: "BRIEF" as const, researchSummary: "Study clinical AI.", sharingConfirmed: true as const, expectations: { supportAreas: [] } } };
  }
  it("persists custom support in the invitation snapshot and saves only the invited lecturer's explicit response", async () => {
    const f = await fixture(), body = await briefInput(f);
    const custom = "Góp ý hồ sơ đạo đức nghiên cứu";
    const parsed = requestMentorshipSchema.parse({ ...body, dossier: { ...body.dossier, expectations: { supportAreas: ["RESEARCH_METHODOLOGY", custom] } } });
    const request = await service.request(f.p.id, f.owner.id, parsed);
    const detail = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(detail.dossier?.expectations.supportAreas).toEqual(["RESEARCH_METHODOLOGY", custom]);
    const confirmations = [{ needId: `support-${custom.toLowerCase()}`, needTitle: custom, response: "NEEDS_DISCUSSION" as const }];
    await expect(service.accept(f.p.id, request.id, f.other.id, undefined, undefined, undefined, undefined, confirmations)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.accept(f.p.id, request.id, f.mentor.id, undefined, undefined, undefined, undefined, [{ ...confirmations[0]!, needId: "support-unshared" }])).rejects.toMatchObject({ statusCode: 403 });
    await service.accept(f.p.id, request.id, f.mentor.id, undefined, undefined, undefined, undefined, confirmations);
    const saved = await service.requestDetail(f.p.id, request.id, f.owner.id);
    expect(saved.dossier?.expectations.supportAreas).toEqual(["RESEARCH_METHODOLOGY", custom]);
    expect(saved.terms?.needConfirmations).toEqual(confirmations);
    const row = await db.mentorshipRequest.findUniqueOrThrow({ where: { id: request.id } });
    await expect(db.mentorshipRequest.update({ where: { id: row.id }, data: { termsSnapshot: { ...(row.termsSnapshot as object), needConfirmations: [{ ...confirmations[0]!, response: "CAN_SUPPORT" }] } } })).rejects.toThrow("immutable");
    await expect(db.mentorshipRequest.update({ where: { id: row.id }, data: { acceptedScope: {} } })).rejects.toThrow("immutable");
    await expect(db.mentorshipRequest.update({ where: { id: row.id }, data: { invitationSnapshot: {} } })).rejects.toThrow("immutable");
  });
  it("freezes exactly the approved short introduction, representative and team size without hidden project/profile enrichment", async () => {
    const f = await fixture();
    await db.project.update({ where: { id: f.p.id }, data: { mentorshipNeeds: "PRIVATE NEEDS", mentorshipExpertise: ["PRIVATE TECHNOLOGY"], mentorshipResearchAreas: ["PRIVATE DISCOVERY TOPIC"] } });
    await db.academicProfile.update({ where: { userId: f.owner.id }, data: { profileVisibility: "PRIVATE" } });
    await service.updateMyProfileConsent(f.p.id, f.owner.id, { shared: true });
    const input = await briefInput(f), settings = await service.settings(f.p.id, f.owner.id);
    const teamOverviewNote = "The team has mapped the literature and divided work between evaluation and data collection.";
    const body = requestMentorshipSchema.parse({ ...input, dossier: { ...input.dossier, teamOverviewNote } });
    expect(settings.dossierDefaults?.representative).toBeNull();
    const request = await service.request(f.p.id, f.owner.id, body);
    const before = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(before.dossier?.presentation).toBe("BRIEF");
    expect(before.dossier?.project).toMatchObject({ title: settings.invitationContext.title, researchAreas: [], abstract: body.dossier.researchSummary, teamMemberCount: settings.invitationContext.memberCount, keywords: [] });
    expect(before.dossier?.senderDisplayName).toBe(settings.invitationContext.senderDisplayName);
    expect(before.dossier?.whyThisLecturer.message).toBe(body.message);
    expect(before.dossier?.team.representative).toBeNull();
    expect(before.dossier?.team.teamOverviewNote).toBe(teamOverviewNote);
    expect(before.project.mentoringNeeds).toBe(""); expect(before.project.expertise).toEqual([]);
    for (const secret of ["PRIVATE NEEDS", "PRIVATE TECHNOLOGY", "PRIVATE DISCOVERY TOPIC", "PRIVATE ORIGINAL GOAL", f.owner.email]) expect(JSON.stringify(before)).not.toContain(secret);
    await db.user.update({ where: { id: f.owner.id }, data: { fullName: "Changed representative after sending" } });
    await db.projectMember.create({ data: { projectId: f.p.id, userId: f.other.id } });
    await db.project.update({ where: { id: f.p.id }, data: { title: "Changed project after sending", description: "PRIVATE LATER SOURCE" } });
    const after = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(after.dossier).toEqual(before.dossier); expect(after.project).toEqual(before.project); expect(after.requestedBy).toEqual(before.requestedBy);
    await expect(service.requestDetail(f.p.id, request.id, (await user()).id)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("rejects missing/stale preview context and unpreviewed additions, without rejecting unrelated private edits", async () => {
    const f = await fixture(), body = await briefInput(f);
    await expect(service.request(f.p.id, f.owner.id, { ...body, expectedPreviewToken: undefined })).rejects.toMatchObject({ statusCode: 409 });
    expect(requestMentorshipSchema.safeParse({ ...body, dossier: { ...body.dossier, approvedObjective: "Not visible in preview" } }).success).toBe(false);
    await db.projectMember.create({ data: { projectId: f.p.id, userId: f.other.id } });
    await expect(service.request(f.p.id, f.owner.id, body)).rejects.toMatchObject({ statusCode: 409 });
    const refreshed = await briefInput(f);
    await db.project.update({ where: { id: f.p.id }, data: { description: "Unrelated private working notes" } });
    expect((await service.request(f.p.id, f.owner.id, refreshed)).status).toBe("PENDING");
    expect(await db.mentorshipRequest.count({ where: { projectId: f.p.id } })).toBe(1);
  });
  it("attaches public academic profiles by default and rechecks sharing on frozen invitations", async () => {
    const f = await fixture();
    const privateMember = await user();
    await db.academicProfile.update({ where: { userId: privateMember.id }, data: { profileVisibility: "PRIVATE" } });
    await db.projectMember.create({ data: { projectId: f.p.id, userId: privateMember.id } });

    const settings = await service.settings(f.p.id, f.owner.id);
    expect(settings.dossierDefaults?.representative?._id).toBe(f.owner.id);
    expect(settings.dossierDefaults?.shareableMembers.map(member => member._id)).toEqual([f.member.id]);
    const brief = await briefInput(f);
    const input = { ...brief, dossier: { ...brief.dossier, shareRepresentativeProfile: true, shareTeamOverview: true } };
    const request = await service.request(f.p.id, f.owner.id, input);
    const shared = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(shared.dossier?.team.representative?._id).toBe(f.owner.id);
    expect(shared.dossier?.team.sharedMembers.map(member => member._id)).toEqual([f.member.id]);

    await service.updateMyProfileConsent(f.p.id, f.member.id, { shared: false });
    await db.academicProfile.update({ where: { userId: f.owner.id }, data: { profileVisibility: "PRIVATE" } });
    const restricted = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(restricted.dossier?.team.representative).toBeNull();
    expect(restricted.dossier?.team.sharedMembers).toEqual([]);
    expect((await service.settings(f.p.id, f.owner.id)).dossierDefaults?.shareableMembers).toEqual([]);
  });

  it("uses declared needs and versioned specific scope for both directions without exposing internal analysis", async () => {
    const f = await fixture();
    const approved: ResearchSupportNeed = {
      id: "study-criteria", title: "Compare review inclusion criteria", description: "Compare the definitions used in the team's draft criteria.",
      category: "RESEARCH_METHOD", priority: "IMPORTANT", supportType: "LITERATURE_REVIEW",
      source: "GROUP_DECLARED", status: "CONFIRMED", taxonomyNodeIds: [], relatedTerms: ["Evidence synthesis"], rationale: "Internal team decision.",
      sharedWithMentors: true,
    };
    const internal = { ...approved, id: "internal-analysis", title: "Private evaluation plan", description: "INTERNAL MATERIAL", source: "AI_SUGGESTED" as const, status: "SUGGESTED" as const };
    const settings = await service.settings(f.p.id, f.owner.id, {
      discovery: "CLOSED", expectedVersion: f.p.version, summary: "We are reviewing literature and welcome help checking inclusion criteria.",
      expertise: [], researchAreas: ["Computer Science"], supportTypes: ["LITERATURE_REVIEW", "RESEARCH_METHODOLOGY", "ACADEMIC_WRITING"],
      mentorshipProfile: { prospectiveAccess: { preset: "ADVISOR", permissions: [...mentorDefaultPermissions], expiresAt: null } },
      researchNeeds: { needs: [approved, internal] },
    });
    expect(settings.version).toBe(f.p.version + 1);
    await expect(service.settings(f.p.id, f.owner.id, {
      discovery: "CLOSED", expectedVersion: f.p.version, summary: "Stale draft", expertise: [], researchNeeds: { needs: [] },
    })).rejects.toMatchObject({ statusCode: 409 });
    const baseline = await service.settings(f.p.id, f.owner.id);
    const preview = await service.previewTeamDossier(f.p.id, f.owner.id);
    const sharedNeed = preview.needs.researchSupportNeeds![0]!;
    expect(preview.needs.supportTypes).toEqual(["LITERATURE_REVIEW", "RESEARCH_METHODOLOGY", "ACADEMIC_WRITING"]);
    expect(baseline.dossierDefaults?.defaultExpectations.supportAreas).toEqual(expect.arrayContaining(preview.needs.supportTypes));
    expect(preview.needs.researchSupportNeeds).toHaveLength(1);
    expect(sharedNeed).not.toHaveProperty("rationale");
    expect(JSON.stringify(preview)).not.toContain("INTERNAL MATERIAL");
    await expect(service.opportunityDossier(f.p.id, f.mentor.id)).rejects.toMatchObject({ statusCode: 404 });

    const brief = await briefInput(f);
    const input = { ...brief, expectedPreviewToken: baseline.invitationContext.detailsToken,
      dossier: { ...brief.dossier, shareProjectDetails: true, sharedNeedScopeIds: [sharedNeed.scopeId], expectations: { supportAreas: preview.needs.supportTypes } } };
    const profileDossier = { ...input.dossier, discoveryProfileToken: baseline.invitationContext.detailsToken };
    const complete = await service.previewDossier(f.p.id, f.owner.id, { ...input, dossier: profileDossier });
    expect(complete.project.details?.sharedNeeds).toEqual([sharedNeed]);
    expect(JSON.stringify(complete)).not.toContain("INTERNAL MATERIAL");
    await expect(service.previewDossier(f.p.id, f.owner.id, { ...input, dossier: { ...profileDossier, sharedNeedScopeIds: [] } }))
      .rejects.toMatchObject({ statusCode: 409 });
    const invitationPreview = await service.previewDossier(f.p.id, f.owner.id, input);
    expect(invitationPreview.project.details?.sharedNeeds).toEqual([sharedNeed]);
    expect(invitationPreview.project.details).not.toHaveProperty("mentoringNeeds");
    expect(invitationPreview.project.details).not.toHaveProperty("supportUndecided");
    expect(invitationPreview.project.details).not.toHaveProperty("ongoingSupport");
    const invitation = await service.request(f.p.id, f.owner.id, input);
    const detail = await service.requestDetail(f.p.id, invitation.id, f.mentor.id);
    expect(detail.dossier?.project.details?.sharedNeeds).toEqual([sharedNeed]);
    const exact = { needId: sharedNeed.scopeId, needTitle: "Client-supplied title", response: "CAN_SUPPORT" as const };
    const unshared = { ...exact, needId: internal.id };
    await expect(service.accept(f.p.id, invitation.id, f.mentor.id, undefined, undefined, detail.previewToken, 1, [unshared])).rejects.toMatchObject({ statusCode: 403 });
    const broad = { needId: "support-literature_review", needTitle: "Literature review", response: "CAN_SUPPORT" as const };
    expect(coveredResearchNeedIds({ proposalKind: "INVITATION", supportAreas: [], sharedNeeds: [sharedNeed], needConfirmations: [broad] }, [approved])).toEqual(["declared-literature_review"]);
    await service.accept(f.p.id, invitation.id, f.mentor.id, undefined, undefined, detail.previewToken, 1, [broad, exact]);
    const accepted = await service.requestDetail(f.p.id, invitation.id, f.owner.id);
    expect(accepted.initialAgreement?.needConfirmations?.[1]?.needTitle).toBe(approved.title);
    const savedApproved = baseline.mentorshipProfile!.researchSupportNeeds![0]!;
    expect(coveredResearchNeedIds(accepted.terms, [savedApproved])).toContain(approved.id);
    expect(coveredResearchNeedIds(accepted.terms, [{ ...savedApproved, description: "A different task" }])).not.toContain(approved.id);

    await service.settings(f.p.id, f.owner.id, {
      discovery: "SEEKING_MENTOR", expectedVersion: baseline.version, summary: "We have updated the introduction for lecturers.",
      expertise: [], researchAreas: ["Computer Science"], supportTypes: preview.needs.supportTypes,
    });
    const publicProfile = await service.opportunityDossier(f.p.id, f.other.id);
    expect(publicProfile.needs.researchSupportNeeds).toEqual([sharedNeed]);
    expect((await service.requestDetail(f.p.id, invitation.id, f.mentor.id)).dossier?.project.abstract).toBe(invitationPreview.project.abstract);
    const proposal = {
      mentorRole: "UNASSIGNED" as const, supportAreas: [],
      message: "I can review and discuss the literature inclusion criteria with your team.",
      consentConfirmed: true as const, expectedDiscoveryVersion: publicProfile.discoveryVersion,
      expectedPolicyHash: publicProfile.collaborationTerms.prospectiveAccess!.policyHash, idempotencyKey: randomUUID(),
    };
    await expect(service.propose(f.p.id, f.other.id, { ...proposal, expectedDiscoveryVersion: proposal.expectedDiscoveryVersion - 1, needConfirmations: [exact] })).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.propose(f.p.id, f.other.id, { ...proposal, needConfirmations: [unshared] })).rejects.toMatchObject({ statusCode: 400 });
    const offered = await service.propose(f.p.id, f.other.id, { ...proposal, needConfirmations: [{ ...exact, response: "NEEDS_DISCUSSION" }] });
    expect(await canAccessProjectAsMentor(f.p.id, f.other.id)).toBe(false);
    const ownerView = await service.requestDetail(f.p.id, offered.id, f.owner.id);
    await service.accept(f.p.id, offered.id, f.owner.id, undefined, ownerView.accessPolicy?.version, ownerView.previewToken, ownerView.proposalVersion);
    const connected = await service.requestDetail(f.p.id, offered.id, f.owner.id);
    expect(connected.initialAgreement?.needConfirmations).toEqual([{ ...exact, needTitle: approved.title, response: "NEEDS_DISCUSSION" }]);
    expect(coveredResearchNeedIds(connected.terms, [approved])).toEqual([]);
  });

  it("versions the invitation scope against the approved discovery details", async () => {
    const f = await fixture();
    await db.project.update({ where: { id: f.p.id }, data: {
      researchStage: "DESIGN", mentorshipResearchAreas: ["Software Engineering"],
      mentorshipNeeds: "Help with study design", mentorshipSupportTypes: ["RESEARCH_METHODOLOGY"],
    } });
    const brief = await briefInput(f);
    const settings = await service.settings(f.p.id, f.owner.id);
    const body = { ...brief, expectedPreviewToken: settings.invitationContext.detailsToken, dossier: { ...brief.dossier, shareProjectDetails: true } };
    expect(settings.invitationContext.details).toMatchObject({ researchStage: "DESIGN", mentoringNeeds: "Help with study design", supportTypes: ["RESEARCH_METHODOLOGY"] });
    expect(settings.invitationContext.details?.description).toBeUndefined();
    await expect(service.request(f.p.id, f.owner.id, { ...body, expectedPreviewToken: brief.expectedPreviewToken })).rejects.toMatchObject({ statusCode: 409 });
    await db.project.update({ where: { id: f.p.id }, data: { mentorshipNeeds: "Help with data analysis" } });
    await expect(service.request(f.p.id, f.owner.id, body)).rejects.toMatchObject({ statusCode: 409 });
    const fresh = await service.settings(f.p.id, f.owner.id);
    const preview = await service.previewDossier(f.p.id, f.owner.id, body);
    const request = await service.request(f.p.id, f.owner.id, { ...body, expectedPreviewToken: fresh.invitationContext.detailsToken });
    await db.project.update({ where: { id: f.p.id }, data: { description: "PRIVATE LATER DESCRIPTION", mentorshipNeeds: "Later private note" } });
    const received = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(received.dossier?.project.details).toEqual(preview.project.details);
    expect(received.dossier?.project.details).not.toHaveProperty("mentoringNeeds");
    expect(received.dossier?.project.details).not.toHaveProperty("supportUndecided");
    expect(received.dossier?.project.details).not.toHaveProperty("ongoingSupport");
    expect(JSON.stringify(received)).not.toMatch(/PRIVATE (ORIGINAL GOAL|LATER DESCRIPTION)/);
  });
  it("keeps proposals internal until the owner explicitly sends, then links one invitation and one accepted mentor", async () => {
    const f = await fixture();
    await service.suggest(f.p.id, f.member.id, { mentorUserId: f.mentor.id, message: "Their clinical evaluation expertise fits our research." });
    expect(await db.notification.count({ where: { userId: f.mentor.id } })).toBe(0);
    expect(await db.mentorshipRequest.count({ where: { projectId: f.p.id } })).toBe(0);
    const inbox = await service.suggestions(f.p.id, f.owner.id); expect(inbox.items).toHaveLength(1);
    const body = await briefInput(f); await expect(service.request(f.p.id, f.member.id, body)).rejects.toMatchObject({ statusCode: 403 });
    const [first, second] = await Promise.all([service.request(f.p.id, f.owner.id, body), service.request(f.p.id, f.owner.id, body)]); expect(first.id).toBe(second.id);
    expect((await service.suggestions(f.p.id, f.owner.id, { scope: "all" })).items[0]).toMatchObject({ status: "INVITED", requestId: first.id, requestStatus: "PENDING" });
    expect(await db.notification.count({ where: { userId: f.mentor.id, type: "MENTORSHIP_REQUEST_RECEIVED" } })).toBe(1);
    const accepted = await service.accept(f.p.id, first.id, f.mentor.id); expect(accepted.actions.openProject).toBe(true);
    expect((await service.mine(f.mentor.id, { view: "active" })).relationships.some(r => r.projectId === f.p.id)).toBe(true);
    expect(await db.mentorRelationship.count({ where: { projectId: f.p.id, status: "ACTIVE" } })).toBe(1);
    expect(await db.projectMember.count({ where: { projectId: f.p.id, userId: f.mentor.id } })).toBe(0);
    expect(await db.notification.count({ where: { userId: f.member.id, type: "MENTORSHIP_REQUEST_ACCEPTED" } })).toBe(1);
    expect(await db.reviewRequest.count({ where: { projectId: f.p.id } })).toBe(0);
    await service.accept(f.p.id, first.id, f.mentor.id); expect(await db.notification.count({ where: { userId: f.member.id, type: "MENTORSHIP_REQUEST_ACCEPTED" } })).toBe(1);
  });
  it("serializes concurrent accept/cancel and denies the wrong recipient without creating an extra relationship", async () => {
    const f = await fixture(), request = await service.request(f.p.id, f.owner.id, await briefInput(f));
    await expect(service.requestDetail(f.p.id, request.id, f.other.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.accept(f.p.id, request.id, f.other.id)).rejects.toMatchObject({ statusCode: 403 });
    const outcomes = await Promise.allSettled([service.accept(f.p.id, request.id, f.mentor.id), service.cancel(f.p.id, request.id, f.owner.id)]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const final = await db.mentorshipRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(["ACCEPTED", "CANCELED_BY_PROJECT"]).toContain(final.status);
    expect(await db.mentorRelationship.count({ where: { sourceRequestId: request.id } })).toBe(final.status === "ACCEPTED" ? 1 : 0);
  });

  it("pins the explicitly attached discovery profile and rejects stale or expanded scope", async () => {
    const f = await fixture();
    const profile = await service.settings(f.p.id, f.owner.id, {
      discovery: "SEEKING_MENTOR", summary: "We compare evaluation methods for clinical studies.",
      researchAreas: ["Data Science"], expertise: [], supportTypes: ["DATA_ANALYSIS"],
      mentoringNeeds: "Help us assess missing observations.",
      mentorshipProfile: { sharedCollaboration: "Two online meetings per month", ongoingSupport: true,
        progressSummary: { challenges: "PRIVATE CHALLENGE" }, workingMode: "UNAPPROVED LEGACY MODE" },
    });
    const brief = await briefInput(f);
    const token = profile.invitationContext.detailsToken!;
    const input = { ...brief, expectedPreviewToken: token, dossier: { ...brief.dossier,
      shareProjectDetails: true, researchSummary: profile.summary, discoveryProfileToken: token,
      sharedNeedScopeIds: [], expectations: { supportAreas: ["DATA_ANALYSIS"] } } };
    expect(requestMentorshipSchema.safeParse(input).success).toBe(true);
    const [owner, lecturer, preview] = await Promise.all([
      service.previewTeamDossier(f.p.id, f.owner.id), service.opportunityDossier(f.p.id, f.mentor.id),
      service.previewDossier(f.p.id, f.owner.id, input),
    ]);
    const expected = { sharedCollaboration: "Two online meetings per month", ongoingSupport: true,
      mentoringNeeds: "Help us assess missing observations.", supportTypes: ["DATA_ANALYSIS"] };
    for (const visible of [owner.needs, lecturer.needs, preview.project.details]) {
      expect(visible).toMatchObject(expected);
      expect(JSON.stringify(visible)).not.toMatch(/PRIVATE CHALLENGE|UNAPPROVED LEGACY MODE/);
    }
    await expect(service.previewDossier(f.p.id, f.owner.id, { ...input, dossier: {
      ...input.dossier, expectations: { supportAreas: ["EXPERIMENT_DESIGN"] },
    } })).rejects.toMatchObject({ statusCode: 409 });
    const sent = await service.request(f.p.id, f.owner.id, input);
    await service.settings(f.p.id, f.owner.id, {
      discovery: "CLOSED", summary: "An updated profile for future invitations.", expertise: [],
      mentoringNeeds: "Changed needs", mentorshipProfile: { sharedCollaboration: "" },
    });
    await expect(service.previewDossier(f.p.id, f.owner.id, input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.request(f.p.id, f.owner.id, { ...input, idempotencyKey: randomUUID(), mentorUserId: f.other.id })).rejects.toMatchObject({ statusCode: 409 });
    const received = await service.requestDetail(f.p.id, sent.id, f.mentor.id);
    expect(received.dossier?.project).toEqual(preview.project);
    expect((await service.previewTeamDossier(f.p.id, f.owner.id)).needs.sharedCollaboration).toBeUndefined();
  });

  it("accepts a project overview invitation without requested needs or an automatically confirmed scope", async () => {
    const f = await fixture();
    await db.project.update({ where: { id: f.p.id }, data: { mentorshipNeeds: "PRIVATE TEAM NEED", mentorshipSupportTypes: ["RESEARCH_METHODOLOGY"] } });
    const settings = await service.settings(f.p.id, f.owner.id);
    const brief = await briefInput(f);
    const input = {
      ...brief,
      expectedPreviewToken: settings.invitationContext.detailsToken,
      dossier: { ...brief.dossier, shareProjectDetails: true, sharedNeedScopeIds: [] },
    };
    const preview = await service.previewDossier(f.p.id, f.owner.id, input);
    expect(preview.expectations.supportAreas).toEqual([]);
    expect(preview.project.details).not.toHaveProperty("sharedNeeds");
    expect(preview.project.details).not.toHaveProperty("mentoringNeeds");
    expect(preview.project.details).not.toHaveProperty("supportTypes");

    const request = await service.request(f.p.id, f.owner.id, input);
    expect(await canAccessProjectAsMentor(f.p.id, f.mentor.id)).toBe(false);
    const incoming = await service.requestDetail(f.p.id, request.id, f.mentor.id);
    expect(incoming.actions).toMatchObject({ accept: true, decline: true });
    expect(incoming.dossier?.expectations.supportAreas).toEqual([]);
    expect(incoming.dossier?.project.details).not.toHaveProperty("sharedNeeds");
    expect(incoming.dossier?.project.details).not.toHaveProperty("mentoringNeeds");

    await service.accept(f.p.id, request.id, f.mentor.id);
    const accepted = await service.requestDetail(f.p.id, request.id, f.owner.id);
    const row = await db.mentorshipRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.initialAgreement?.supportAreas ?? []).toEqual([]);
    expect(accepted.initialAgreement?.needConfirmations ?? []).toEqual([]);
    expect(row.acceptedScope).toBeNull();
    expect(await canAccessProjectAsMentor(f.p.id, f.mentor.id)).toBe(true);
    expect(await db.mentorRelationship.count({ where: { sourceRequestId: request.id, status: "ACTIVE" } })).toBe(1);
  });

  it("derives sender/recipient/team views from the authenticated account and separates the two snapshot fields", async () => {
    const f = await fixture(), body = await briefInput(f);
    body.dossier.researchSummary = "We compare two clinical image analysis models.";
    body.message = "Please guide our evaluation protocol and statistical analysis.";
    const sent = await service.request(f.p.id, f.owner.id, body);
    expect(sent.viewer).toBe("SENDER");
    const ownerView = await service.requestDetail(f.p.id, sent.id, f.owner.id), mentorView = await service.requestDetail(f.p.id, sent.id, f.mentor.id), memberView = await service.requestDetail(f.p.id, sent.id, f.member.id);
    expect(ownerView.viewer).toBe("SENDER"); expect(ownerView.actions).toMatchObject({ accept: false, decline: false, cancel: true });
    expect(mentorView.viewer).toBe("RECIPIENT"); expect(mentorView.actions).toMatchObject({ accept: true, decline: true, cancel: false });
    expect(memberView.viewer).toBe("TEAM"); expect(memberView.actions).toMatchObject({ accept: false, decline: false, cancel: false });
    expect(ownerView.dossier).toEqual(mentorView.dossier);
    for (const view of [ownerView, mentorView, memberView]) { expect(view.dossier?.project.abstract).toBe(body.dossier.researchSummary); expect(view.dossier?.whyThisLecturer.message).toBe(body.message); }
    await expect(service.cancel(f.p.id, sent.id, f.member.id)).rejects.toMatchObject({ statusCode: 403 });
    const api = await http(); try {
      const res = await fetch(`${api.base}/${f.p.id}/mentorships/${sent.id}?viewerRole=SENDER`, { headers: await auth(f.mentor.id) });
      expect(res.status).toBe(200); expect((await res.json()).data.viewer).toBe("RECIPIENT");
      expect(requestMentorshipSchema.safeParse({ ...body, viewer: "RECIPIENT" }).success).toBe(false);
    } finally { api.server.closeAllConnections(); api.server.close(); await once(api.server, "close"); }
    await service.accept(f.p.id, sent.id, f.mentor.id);
    const reloaded = await service.requestDetail(f.p.id, sent.id, f.owner.id); expect(reloaded.viewer).toBe("SENDER"); expect(reloaded.status).toBe("ACCEPTED"); expect(reloaded.actions).toMatchObject({ accept: false, decline: false, cancel: false });
  });
  it("rejects copied form instructions on new sends but preserves exactly such content in historical snapshots", async () => {
    const f = await fixture(), body = await briefInput(f);
    const helper = "Giới thiệu vấn đề, mục tiêu và hướng nghiên cứu. Không cần một abstract hoàn chỉnh.";
    expect(requestMentorshipSchema.safeParse({ ...body, message: helper }).success).toBe(false);
    expect(requestMentorshipSchema.safeParse({ ...body, dossier: { ...body.dossier, researchSummary: helper } }).success).toBe(false);
    const sent = await service.request(f.p.id, f.owner.id, body);
    const row = await db.mentorshipRequest.findUniqueOrThrow({ where: { id: sent.id } });
    const snapshot = JSON.parse(JSON.stringify(row.invitationSnapshot));
    snapshot.dossier.project.abstract = helper; snapshot.dossier.whyThisLecturer.message = helper; snapshot.project.summary = helper; snapshot.dossierConfig.researchSummary = helper;
    // Seed a historical record at INSERT; the existing trigger correctly forbids rewriting sent content.
    const historical = await db.mentorshipRequest.create({ data: { ...row, acceptedScope: undefined, id: randomUUID(), idempotencyKey: null, status: "DECLINED", respondedAt: new Date(), message: helper, invitationSnapshot: snapshot } });
    const read = await service.requestDetail(f.p.id, historical.id, f.owner.id);
    expect(read.message).toBe(helper); expect(read.dossier?.project.abstract).toBe(helper); expect(read.dossier?.whyThisLecturer.message).toBe(helper);
    expect((await db.mentorshipRequest.findUniqueOrThrow({ where: { id: historical.id } })).invitationSnapshot).toEqual(snapshot);
  });

  it("keeps active supervisors visible when the project team pages through invitation history", async () => {
    const f = await fixture(), sent = await service.request(f.p.id, f.owner.id, await briefInput(f));
    await service.accept(f.p.id, sent.id, f.mentor.id);
    await service.request(f.p.id, f.owner.id, input(f.other.id));
    const page = await service.list(f.p.id, f.owner.id, { page: 2, pageSize: 1 });
    expect(page.requestMeta.totalPages).toBe(2); expect(page.relationships.some(row => row.mentorUser._id === f.mentor.id && row.status === "ACTIVE")).toBe(true);
  });

  it.skipIf(process.env.SUPERVISOR_BROWSER !== "1")("operates member proposal, owner invitation, retry and mentor acceptance in isolated browser sessions", async () => {
    const f = await fixture();
    await db.user.update({ where: { id: f.mentor.id }, data: { fullName: "Dr. Browser Supervisor" } });
    await db.user.update({ where: { id: f.other.id }, data: { fullName: "Dr. Co Supervisor" } });
    const ownerHeaders = await auth(f.owner.id), mentorHeaders = await auth(f.mentor.id), otherHeaders = await auth(f.other.id), memberHeaders = await auth(f.member.id);
    const { supervisorDiscoveryBrowser } = await import("./supervisor-discovery.browser.js");
    await supervisorDiscoveryBrowser(db, { projectId: f.p.id, ownerId: f.owner.id, mentorId: f.mentor.id, ownerToken: ownerHeaders.Authorization.slice(7), mentorToken: mentorHeaders.Authorization.slice(7), otherId: f.other.id, otherToken: otherHeaders.Authorization.slice(7), memberId: f.member.id, memberToken: memberHeaders.Authorization.slice(7) });
  }, 240000);
});
