import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { screeningService as service } from "../screening.service.js";
import { maintainScreeningCases } from "../screening-case-maintenance.js";
import { screeningCaseService as cases } from "../screening-case.service.js";
import { projectMentorshipService as mentors } from "../project-mentorship.service.js";
import { mentorPresets, type ScreeningAdjudicationPacket } from "@trend/shared-types";
import { withWorkspace } from "../workspace-access.js";
import { casePacket } from "../screening-case-context.js";
vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn() }, aiJobsQueue: { add: vi.fn() } }));
const enabled = process.env.SCREENING_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Use an isolated test database");
describe.skipIf(!enabled).sequential("personal ballots and read-only historical adjudication on PostgreSQL", () => {
  const db = getPrisma();
  let owner: string, a: string, b: string, candidate: string, second: string, proposer: string, outsider: string;
  beforeAll(async () => {
    const ids = [];
    for (const fullName of ["Coordinator", "Reviewer A", "Reviewer B", "Independent member", "Second member", "Proposer", "Outsider"]) {
      const u = await db.user.create({ data: { email: `case-${randomUUID()}@example.org`, fullName, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: u.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } });
      ids.push(u.id);
    }
    [owner, a, b, candidate, second, proposer, outsider] = ids as [string, string, string, string, string, string, string];
  });
  afterAll(disconnectPostgres);
  async function fixture(options: { preferred?: string | null; candidates?: string[]; reviewers?: string[]; discuss?: boolean; coordinators?: string[]; submitted?: number } = {}) {
    const p = await createProjectFixture({ data: { title: "Adjudication fixture", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [...new Set([...options.reviewers ?? [a, b], proposer, ...options.candidates ?? [candidate]])].filter(id => id !== owner).map(userId => ({ projectId: p.id, userId })) });
    const paper = await db.paper.create({ data: { title: "Independent population study", abstractText: "The study examines human university participants.", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: p.id, paperId: paper.id, addedById: proposer } });
    await service.configure(p.id, owner, { preferredAdjudicatorId: options.preferred ?? null, adjudicationCoordinatorIds: options.coordinators ?? [], statementWindowHours: 48, expectedVersion: 0, requiredReviewers: 2, consensusPolicy: "UNANIMOUS", aiAssisted: false, reviewMode: "INDEPENDENT", inclusionCriteria: ["University participants"], exclusionCriteria: ["Wrong population"], researchQuestions: ["Does the method help university students?"], stages: ["TITLE_ABSTRACT"], clientKey: randomUUID() });
    const start = await service.start(p.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: randomUUID() });
    const roundId = start.roundIds![0]!;
    await service.assign(p.id, owner, { roundIds: [roundId], mode: "MANUAL", reviewerIds: options.reviewers ?? [a, b], dueAt: null, clientKey: randomUUID() });
    const f = { id: p.id, roundId, paperId: paper.id, reviewers: options.reviewers ?? [a, b] };
    for (const [i, actor] of f.reviewers.slice(0, options.submitted ?? 2).entries()) {
      const r = await service.detail(f.id, actor, roundId);
      await service.submit(f.id, actor, roundId, { assignmentId: r.myAssignmentId!, expectedRevision: r.assignments.find(v => v.reviewerId === actor)!.revision, decision: i === 0 ? "INCLUDE" : "EXCLUDE", comment: `Independent view of ${actor}`, exclusionReason: i === 0 ? "" : "Wrong population", confirmed: true, clientKey: randomUUID() });
    }
    if (options.discuss !== false) for (const actor of f.reviewers) await service.comment(f.id, actor, roundId, { comment: "Compare the population to the registered protocol", clientKey: randomUUID() });
    return f;
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const view = (f: Fixture, actor = a) => cases.view(f.id, actor, f.roundId);
  const reason = "The source population meets the registered criteria";
  async function detail(f: Fixture, actor: string) { return service.detail(f.id, actor, f.roundId); }
  async function reassess(f: Fixture, actor: string, decision: "INCLUDE" | "EXCLUDE") {
    const row = await detail(f, actor);
    return service.reassess(f.id, actor, f.roundId, { expectedRevision: row.assignments.find(v => v.reviewerId === actor)!.revision, decision, reason: "After discussion I verified the population", exclusionReason: decision === "EXCLUDE" ? "Wrong population" : "", comment: "", confirmed: true, clientKey: randomUUID() });
  }
  /**
   * Adjudication was retired by the two-reviewer agreement workflow, so no service call can create a case any more.
   * These rows reproduce what the former workflow stored; see docs/screening-two-reviewer-consensus.md.
   */
  async function historicalCase(f: Fixture, options: { completed?: boolean; adjudicator?: string; role?: string; statements?: string[]; expired?: boolean } = {}) {
    const adjudicator = options.adjudicator ?? candidate;
    const round = await db.screeningRound.update({ where: { id: f.roundId }, data: { status: "NEEDS_RESOLUTION" } });
    const packet = await withWorkspace(f.id, owner, {}, async c => casePacket(c, round));
    const final = options.completed ? await db.screeningFinalDecision.create({ data: { projectId: f.id, roundId: f.roundId, roundVersion: round.version, decision: "INCLUDED", source: "MANUAL", resolutionType: "ADJUDICATION", reason, resolverId: adjudicator, sourceMaterial: "Stored abstract: human university participants", reviewIds: packet.reviews.map(v => v.id) } }) : null;
    await db.screeningRound.update({ where: { id: f.roundId }, data: { status: final ? "INCLUDED" : "CONSENSUS_REQUIRED" } });
    const row = await db.screeningAdjudicationCase.create({ data: { projectId: f.id, roundId: f.roundId, reviewerIds: f.reviewers, requestedByIds: [f.reviewers[0]!], deadline: new Date(Date.now() + (options.expired ? -1 : 1) * 3600000), packet: JSON.parse(JSON.stringify(packet)),
      ...(final ? { active: false, status: "COMPLETED", lockedAt: new Date(), completedAt: new Date(), finalDecisionId: final.id } : { status: "COLLECTING" }) } });
    const invitation = await db.screeningAdjudicationInvitation.create({ data: { projectId: f.id, caseId: row.id, userId: adjudicator, role: options.role ?? "MEMBER", status: "ASSIGNED" } });
    for (const reviewerId of options.statements ?? []) await db.screeningAdjudicationStatement.create({ data: { projectId: f.id, caseId: row.id, reviewerId, packetVersion: 1, revision: 1, useExisting: false, text: `Private supplement of ${reviewerId}` } });
    return { row, invitation, packet };
  }

  it("projects one submitted ballot into history and only the other unfinished assignment into tasks, even when overdue", async () => {
    const f = await fixture({ submitted: 1, discuss: false });
    const first = await service.workspaceSummary(f.id, a), secondReviewer = await service.workspaceSummary(f.id, b);
    expect(first.myActiveClaims).toEqual([]);
    expect(first.pendingDiscussions).toEqual([]);
    expect(first.myEvaluations).toEqual([expect.objectContaining({ myDecision: "INCLUDE", groupStatus: "WAITING_REVIEWER", roundId: f.roundId })]);
    expect(secondReviewer.myActiveClaims).toEqual([expect.objectContaining({ roundId: f.roundId })]);
    expect(secondReviewer.myEvaluations).toEqual([]);
    await db.screeningAssignment.updateMany({ where: { roundId: f.roundId, reviewerId: b }, data: { dueAt: new Date(Date.now() - 1000) } });
    // A missed due date never removes the reviewer from the paper.
    expect((await service.workspaceSummary(f.id, b)).myActiveClaims).toEqual([expect.objectContaining({ roundId: f.roundId })]);
    expect((await detail(f, b)).canReview).toBe(true);
    expect((await service.workspaceSummary(f.id, a)).myEvaluations).toHaveLength(1);
  });
  it.each(["INCLUDE", "EXCLUDE"] as const)("keeping the current %s conclusion with a new reason appends a revision and leaves the disagreement open", async decision => {
    const f = await fixture({ discuss: false }), actor = decision === "EXCLUDE" ? b : a;
    await reassess(f, actor, decision);
    expect((await detail(f, actor))).toMatchObject({ status: "CONSENSUS_IN_PROGRESS", finalDecision: null, myReview: { decision, revision: 2 } });
    const reviews = await db.screeningReview.findMany({ where: { projectId: f.id } });
    expect(reviews).toHaveLength(3);
    expect(reviews.filter(r => r.revision === 1).map(r => r.comment).sort()).toEqual([a, b].map(id => `Independent view of ${id}`).sort());
  });

  it("allows rationale edits while the other reviewer has not submitted and rejects them after submission", async () => {
    const f = await fixture({ submitted: 1, discuss: false });
    const r = await service.detail(f.id, a, f.roundId);
    await service.submit(f.id, a, f.roundId, { assignmentId: r.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", comment: "Updated rationale after checking the research criteria", exclusionReason: "", confirmed: true, clientKey: randomUUID() });
    expect((await service.detail(f.id, a, f.roundId)).myReview).toMatchObject({ decision: "INCLUDE", revision: 2 });
    const other = await service.detail(f.id, b, f.roundId);
    await service.submit(f.id, b, f.roundId, { assignmentId: other.myAssignmentId!, expectedRevision: 1, decision: "EXCLUDE", comment: "Not the registered population", exclusionReason: "Wrong population", confirmed: true, clientKey: randomUUID() });
    await expect(service.submit(f.id, a, f.roundId, { assignmentId: r.myAssignmentId!, expectedRevision: 2, decision: "INCLUDE", comment: "Attempt to edit after both votes", exclusionReason: "", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
  });
  it("preserves each reviewer's original and revised ballots after discussion and automatically agrees", async () => {
    const f = await fixture({ discuss: false });
    for (const actor of f.reviewers) await service.comment(f.id, actor, f.roundId, { comment: "Compare the study population with the protocol", clientKey: randomUUID() });
    const discussionBefore = await service.history(f.id, a, f.roundId, 1, "DISCUSSION");
    await reassess(f, b, "INCLUDE");
    expect(await service.detail(f.id, a, f.roundId)).toMatchObject({ status: "INCLUDED", resolutionType: "CONSENSUS_AFTER_DISCUSSION" });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
    for (const actor of f.reviewers) {
      const discussionAfter = await service.history(f.id, actor, f.roundId, 1, "DISCUSSION");
      expect(discussionAfter.items).toEqual(discussionBefore.items);
      expect(discussionAfter.items.map(item => item.actorId).sort()).toEqual([...f.reviewers].sort());
      expect(discussionAfter.items.every(item => item.details?.comment === "Compare the study population with the protocol")).toBe(true);
    }
  });
  it.each(["two-person team", "one ballot", "disagreement", "final decision"])("never opens an adjudication case: %s", async state => {
    const f = await fixture({ discuss: false, submitted: state === "one ballot" ? 1 : 2, ...(state === "two-person team" ? { reviewers: [owner, a], candidates: [] } : {}) });
    if (state === "two-person team") await db.projectMember.updateMany({ where: { projectId: f.id, userId: { notIn: f.reviewers } }, data: { status: "LEFT" } });
    if (state === "final decision") await reassess(f, b, "INCLUDE");
    const before = await detail(f, f.reviewers[0]!);
    for (const actor of f.reviewers) {
      const row = await detail(f, actor);
      expect(row).toMatchObject({ canRequestAdjudication: false, adjudicationBlockedReason: null });
      expect(row.adjudicationCase ?? null).toBeNull();
      await expect(cases.request(f.id, actor, f.roundId, { expectedVersion: row.version, confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    }
    await expect(cases.request(f.id, outsider, f.roundId, { expectedVersion: before.version, confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
    expect(await db.screeningAdjudicationInvitation.count({ where: { projectId: f.id } })).toBe(0);
    expect(await detail(f, f.reviewers[0]!)).toMatchObject({ status: before.status, version: before.version });
  });

  it("keeps a completed historical adjudication readable by its participants and coordinator only", async () => {
    const f = await fixture({ discuss: false, candidates: [candidate, second] });
    const { row } = await historicalCase(f, { completed: true, statements: [a, b] });
    for (const actor of [a, b, candidate, owner]) {
      const history = await cases.view(f.id, actor, f.roundId, row.id);
      expect(history.case).toMatchObject({ status: "COMPLETED", active: false, canResolve: false, canStart: false, canStatement: false, canCoordinate: false, canReassign: false, canReport: false, candidates: [] });
      expect(history.finalDecision).toMatchObject({ decision: "INCLUDED", reason, resolverName: "Independent member", resolverRole: "MEMBER" });
      expect(history.packet.reviews).toHaveLength(2);
      expect(history.case!.statements.map(s => s.text).sort()).toEqual([a, b].map(id => `Private supplement of ${id}`).sort());
    }
    await expect(view(f, second)).rejects.toMatchObject({ statusCode: 404 });
    await expect(view(f, outsider)).rejects.toMatchObject({ statusCode: 404 });
    const summary = await service.workspaceSummary(f.id, a);
    expect(summary.myEvaluations).toEqual([expect.objectContaining({ myDecision: "INCLUDE", groupStatus: "INCLUDED", isAdjudicated: true, resolverName: "Independent member" })]);
    expect(summary.pendingDiscussions).toEqual([]);
    expect(await service.adjudicationTasks(f.id, candidate)).toEqual([]);
  });
  it("closes an unfinished historical case without deciding, assigning or disclosing a sealed supplement", async () => {
    const f = await fixture({ discuss: false });
    const { row, invitation } = await historicalCase(f, { statements: [a] });
    const ballots = await db.screeningReview.findMany({ where: { projectId: f.id }, orderBy: { id: "asc" } });
    const text = `Private supplement of ${a}`;
    for (const actor of [b, owner]) expect(JSON.stringify(await view(f, actor))).not.toContain(text);
    expect((await view(f, a)).case!.statements.find(s => s.reviewerId === a)).toMatchObject({ text, completed: true, hidden: false });
    expect((await view(f, b)).case!.statements.find(s => s.reviewerId === a)).toMatchObject({ completed: true, hidden: true });
    expect((await view(f, a)).case).toMatchObject({ status: "CANCELLED_AS_RESOLVED", active: false, invitation: null });
    expect(await db.screeningAdjudicationInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).toMatchObject({ status: "REVOKED" });
    await expect(view(f, candidate)).rejects.toMatchObject({ statusCode: 404 });
    expect(await service.adjudicationTasks(f.id, candidate)).toEqual([]);
    expect((await service.workspaceSummary(f.id, candidate)).pendingAdjudications).toEqual([]);
    expect(await db.screeningAdjudicationStatement.count({ where: { caseId: row.id } })).toBe(1);
    expect(await db.screeningReview.findMany({ where: { projectId: f.id }, orderBy: { id: "asc" } })).toEqual(ballots);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
    expect((await detail(f, a)).status).toBe("CONSENSUS_REQUIRED");
  });
  it("maintenance closes an expired historical case once and never treats silence as consent", async () => {
    const f = await fixture({ discuss: false }), { row } = await historicalCase(f, { statements: [a], expired: true });
    await maintainScreeningCases(row.id);
    const closed = await db.screeningAdjudicationCase.findUniqueOrThrow({ where: { id: row.id } });
    expect(closed).toMatchObject({ status: "CANCELLED_AS_RESOLVED", active: false, finalDecisionId: null });
    await maintainScreeningCases(row.id);
    expect(await db.screeningAdjudicationCase.findUniqueOrThrow({ where: { id: row.id } })).toEqual(closed);
    expect(await db.screeningAudit.count({ where: { roundId: f.roundId, type: "ADJUDICATION_CASE_CLOSED" } })).toBe(1);
    expect(await db.screeningAdjudicationStatement.count({ where: { caseId: row.id, reviewerId: b } })).toBe(0);
    expect(await db.notification.count({ where: { userId: candidate, targetUuid: f.id } })).toBe(0);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
  });
  it("refuses every action on a historical case and leaves its packet, invitation and statements unchanged", async () => {
    const f = await fixture({ discuss: false }), { row, invitation } = await historicalCase(f, { statements: [a] });
    const snapshot = async () => ({ row: await db.screeningAdjudicationCase.findUnique({ where: { id: row.id } }), invitations: await db.screeningAdjudicationInvitation.findMany({ where: { caseId: row.id } }), statements: await db.screeningAdjudicationStatement.findMany({ where: { caseId: row.id } }), conflicts: await db.screeningAdjudicationConflict.count({ where: { caseId: row.id } }) });
    const before = await snapshot(), base = () => ({ caseId: row.id, expectedCaseVersion: row.version, clientKey: randomUUID() });
    const why = "Attempt to continue the retired workflow";
    for (const actor of [owner, a, b, candidate]) {
      await expect(cases.act(f.id, actor, f.roundId, { action: "STATEMENT", caseId: row.id, clientKey: randomUUID(), expectedPacketVersion: 1, expectedStatementRevision: 0, useExisting: true })).rejects.toMatchObject({ statusCode: 409 });
      await expect(cases.act(f.id, actor, f.roundId, { ...base(), action: "ACCEPT", invitationId: invitation.id })).rejects.toMatchObject({ statusCode: 409 });
      await expect(cases.act(f.id, actor, f.roundId, { ...base(), action: "START" })).rejects.toMatchObject({ statusCode: 409 });
      await expect(cases.act(f.id, actor, f.roundId, { ...base(), action: "SELECT", candidateId: owner, reason: why })).rejects.toMatchObject({ statusCode: 409 });
      await expect(cases.act(f.id, actor, f.roundId, { ...base(), action: "REASSIGN", reason: why })).rejects.toMatchObject({ statusCode: 409 });
      await expect(cases.act(f.id, actor, f.roundId, { ...base(), action: "REPORT_CONFLICT", invitationId: invitation.id, reason: why })).rejects.toMatchObject({ statusCode: 409 });
    }
    await expect(cases.act(f.id, outsider, f.roundId, { ...base(), action: "START" })).rejects.toMatchObject({ statusCode: 404 });
    expect(await snapshot()).toEqual(before);
  });
  it("reviewer agreement closes a leftover historical case and preserves its history", async () => {
    const f = await fixture({ discuss: false }), { row, packet } = await historicalCase(f, { statements: [a, b] });
    await reassess(f, b, "INCLUDE");
    const history = await cases.view(f.id, a, f.roundId, row.id);
    expect(history.case).toMatchObject({ status: "CANCELLED_AS_RESOLVED", active: false });
    expect(history.finalDecision).toBeNull(); // the agreement is the round's result, never the case's
    expect(history.packet.reviews).toEqual(JSON.parse(JSON.stringify(packet.reviews)));
    expect(await db.screeningAdjudicationInvitation.count({ where: { projectId: f.id, status: "REVOKED" } })).toBe(1);
    expect(await db.screeningAdjudicationStatement.count({ where: { caseId: row.id } })).toBe(2);
    expect(await db.screeningFinalDecision.findMany({ where: { roundId: f.roundId } })).toEqual([expect.objectContaining({ source: "CONSENSUS", resolverId: null, resolutionType: "CONSENSUS_AFTER_DISCUSSION" })]);
  });
  it("shares the saved source page with authorized readers and enriches older packets without rewriting them", async () => {
    const f = await fixture();
    await db.paper.update({ where: { id: f.paperId }, data: { paperLink: "https://example.org/paper-landing", openAccessUrl: "https://example.org/paper.pdf" } });
    await db.projectPaper.update({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } }, data: { sourceReference: "https://example.org/original-import" } });
    const { row } = await historicalCase(f, { completed: true });
    expect((await view(f, a)).packet.sourceUrl).toBe("https://example.org/original-import");
    await expect(view(f, outsider)).rejects.toMatchObject({ statusCode: 404 });
    await db.projectPaper.update({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } }, data: { sourceReference: "not a URL" } });
    expect((await view(f, a)).packet.sourceUrl).toBe("https://example.org/original-import");
    const { sourceUrl: _sourceUrl, ...legacyPacket } = row.packet as unknown as ScreeningAdjudicationPacket;
    await db.screeningAdjudicationCase.update({ where: { id: row.id }, data: { packet: JSON.parse(JSON.stringify(legacyPacket)) } });
    expect((await view(f, a)).packet.sourceUrl).toBe("https://example.org/paper-landing");
    expect((await db.screeningAdjudicationCase.findUniqueOrThrow({ where: { id: row.id } })).packet).toEqual(legacyPacket);
    await db.paper.update({ where: { id: f.paperId }, data: { paperLink: "javascript:alert(1)", openAccessUrl: null } });
    expect((await view(f, a)).packet.sourceUrl).toBeNull();
  });
  it("keeps each historical decision attached to its own case and round", async () => {
    const f = await fixture({ discuss: false }), first = await historicalCase(f, { completed: true });
    await db.screeningRound.update({ where: { id: f.roundId }, data: { version: { increment: 1 } } });
    const later = await historicalCase(f, { statements: [a] });
    const original = await cases.view(f.id, a, f.roundId, first.row.id), current = await cases.view(f.id, a, f.roundId, later.row.id);
    expect(original.finalDecision?.decision).toBe("INCLUDED"); expect(original.case?.status).toBe("COMPLETED");
    expect(current.finalDecision).toBeNull(); expect(current.case?.id).toBe(later.row.id);
    expect(current.caseHistory!.map(h => h.id).sort()).toEqual([first.row.id, later.row.id].sort());
    const unrelated = await fixture({ discuss: false }), other = await historicalCase(unrelated, { completed: true });
    await expect(cases.view(f.id, a, f.roundId, other.row.id)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("database prevents a second active case or a duplicate live invitation even outside the service", async () => {
    const f = await fixture({ discuss: false }), { row } = await historicalCase(f);
    const { id: _id, ...data } = row;
    await expect(db.screeningAdjudicationCase.create({ data: { ...data, packet: data.packet as object } })).rejects.toMatchObject({ code: "P2002" });
    await expect(db.screeningAdjudicationInvitation.create({ data: { projectId: f.id, caseId: row.id, userId: second, role: "MEMBER", status: "ASSIGNED" } })).rejects.toMatchObject({ code: "P2002" });
  });
  it("a historical mentor adjudicator reads only their own packet and pinned source while access lasts", async () => {
    const f = await fixture({ discuss: false });
    const mentor = await db.user.create({ data: { email: `case-mentor-${randomUUID()}@example.org`, fullName: "Primary mentor", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: mentor.id, academicRole: "LECTURER", primaryPosition: "LECTURER", roleVerificationStatus: "VERIFIED", positionStatus: "VERIFIED", supportAvailability: { enabled: true } } });
    await db.project.update({ where: { id: f.id }, data: { mentorshipSummary: "Public research abstract explaining independent screening methodology for a university research project", mentorshipNeeds: "Methodology", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const request = await mentors.request(f.id, owner, { mentorUserId: mentor.id, mentorRole: "PRIMARY", message: "Please advise our methodology", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: [...mentorPresets.ADVISOR], expiresAt: null } });
    await mentors.accept(f.id, request.id, mentor.id, "Accepted", request.accessPolicy?.version);
    const bytes = new Uint8Array(Buffer.from("%PDF-1.7 case fixture"));
    const file = await db.projectPaperFile.create({ data: { projectId: f.id, paperId: f.paperId, uploadedById: owner, content: bytes, sha256: "a".repeat(64), byteSize: bytes.length } });
    await historicalCase(f, { completed: true, adjudicator: mentor.id, role: "PRIMARY_MENTOR" });
    expect(await view(f, mentor.id)).toMatchObject({ canResolve: false, case: { invitation: { userId: mentor.id, role: "PRIMARY_MENTOR" } }, finalDecision: { resolverName: "Primary mentor" } });
    expect(Buffer.from(await cases.source(f.id, mentor.id, f.roundId, file.id)).toString()).toContain("%PDF");
    await expect(cases.source(f.id, mentor.id, f.roundId, randomUUID())).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.board(f.id, mentor.id, { page: 1, pageSize: 20, q: "", filter: "ALL" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.history(f.id, mentor.id, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await db.projectPaperFile.update({ where: { id: file.id }, data: { sha256: "b".repeat(64) } });
    await expect(cases.source(f.id, mentor.id, f.roundId, file.id)).rejects.toMatchObject({ statusCode: 409 });
    await db.mentorAccess.updateMany({ where: { projectId: f.id, mentorUserId: mentor.id }, data: { revokedAt: new Date() } });
    await expect(view(f, mentor.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(cases.source(f.id, mentor.id, f.roundId, file.id)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("freezes project policy into new round snapshots and drops retired adjudicator preferences", async () => {
    const f = await fixture({ preferred: owner, coordinators: [candidate], discuss: false, submitted: 1 });
    const r = await service.detail(f.id, a, f.roundId);
    expect(r.settings).toMatchObject({ workflowVersion: 13, resolutionPolicy: "CONSENSUS", consensusWindowHours: 48, exclusionCriteria: ["Wrong population"], preferredAdjudicatorId: null, adjudicationCoordinatorIds: [] });
    const conf = await service.config(f.id, owner);
    await service.configure(f.id, owner, { reviewMode: "INDEPENDENT", requiredReviewers: 2, consensusPolicy: "UNANIMOUS", aiAssisted: false, inclusionCriteria: ["University participants"], exclusionCriteria: ["Another criterion"], researchQuestions: [], stages: ["TITLE_ABSTRACT"], expectedVersion: conf.settings.version, consensusWindowHours: 72, clientKey: randomUUID() });
    expect((await service.config(f.id, owner)).settings).toMatchObject({ consensusWindowHours: 72, exclusionCriteria: ["Another criterion"] });
    expect((await service.detail(f.id, a, f.roundId)).settings).toMatchObject({ consensusWindowHours: 48, exclusionCriteria: ["Wrong population"], version: r.settings.version });
  });
});
