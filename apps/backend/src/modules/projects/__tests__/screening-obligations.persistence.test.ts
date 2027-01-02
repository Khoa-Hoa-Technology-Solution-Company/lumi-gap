import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { screeningService as screening } from "../screening.service.js";
import { screeningCaseService as cases } from "../screening-case.service.js";
import { screeningObligationsService as tasks } from "../screening-obligations.js";
import { listAssignedScreeningReviews } from "../screening-assigned-reviews.js";
import { projectTasksService as manual } from "../project-tasks.service.js";
import { taskBoardQuerySchema } from "../dto/project-workspace.schema.js";
import type { ScreeningChoice } from "@trend/shared-types";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) } }));
const enabled = process.env.SCREENING_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Isolated test DB required");
describe.skipIf(!enabled).sequential("automatic Screening obligation ledger", () => {
  const db = getPrisma(), key = () => randomUUID();
  let owner: string, a: string, b: string, judge: string;
  beforeAll(async () => {
    const ids = [];
    for (const fullName of ["Task owner", "Task reviewer A", "Task reviewer B", "Task judge"]) {
      const u = await db.user.create({ data: { fullName, email: `${key()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: u.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } }); ids.push(u.id);
    }
    [owner, a, b, judge] = ids as [string, string, string, string];
  });
  afterAll(disconnectPostgres);
  async function fixture(assign = true) {
    const p = await createProjectFixture({ data: { title: "Task handoff", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [a, b, judge].map(userId => ({ projectId: p.id, userId })) });
    const paper = await db.paper.create({ data: { title: "Screening source about university populations", abstractText: "A controlled university population study.", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: p.id, paperId: paper.id, addedById: owner } });
    await screening.configure(p.id, owner, { screeningMode: "SINGLE_STAGE", reviewMode: "INDEPENDENT", requiredReviewers: 2, consensusPolicy: "UNANIMOUS", expectedVersion: 0, aiAssisted: false, inclusionCriteria: ["University populations"], exclusionCriteria: ["Wrong population"], researchQuestions: [], preferredAdjudicatorId: judge, clientKey: key() });
    const start = await screening.start(p.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() });
    const f = { id: p.id, paperId: paper.id, roundId: start.roundIds![0]! };
    if (assign) await screening.assign(f.id, owner, { roundIds: [f.roundId], reviewerIds: [a, b], mode: "MANUAL", dueAt: null, clientKey: key() });
    return f;
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  async function vote(f: Fixture, actor: string, decision: ScreeningChoice) {
    const r = await screening.detail(f.id, actor, f.roundId);
    return screening.submit(f.id, actor, f.roundId, { assignmentId: r.myAssignmentId!, expectedRevision: r.assignments.find(v => v.id === r.myAssignmentId)!.revision, decision, exclusionReason: decision === "EXCLUDE" ? "Wrong population" : "", comment: "Source checked against the population criterion", confirmed: true, clientKey: key() });
  }
  const active = async (f: Fixture, actor: string) => (await tasks.list(f.id, actor)).filter(t => !t.endedAt);
  async function conflict() { const f = await fixture(); await vote(f, a, "INCLUDE"); await vote(f, b, "EXCLUDE"); return f; }

  it("keeps overdue discussion actionable without creating a duplicate obligation or a decision", async () => {
    const f = await conflict();
    const ballots = await db.screeningReview.count({ where: { projectId: f.id } });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 80 * 3600000);
    try {
      const summary = await screening.workspaceSummary(f.id, a);
      expect(summary.pendingDiscussions).toMatchObject([{ roundId: f.roundId, status: "CONSENSUS_REQUIRED" }]);
      expect(summary.myEvaluations).toMatchObject([{ roundId: f.roundId, finalDecision: null }]);
      await screening.workspaceSummary(f.id, b);
      for (const reviewer of [a, b]) expect(await active(f, reviewer)).toMatchObject([{ actionType: "DISCUSSION" }]);
      expect(await db.screeningAudit.count({ where: { roundId: f.roundId, type: "ROUND_CLOSED_UNRESOLVED" } })).toBe(0);
      expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(ballots);
    } finally { vi.useRealTimers(); }
  });

  it("claims create one TODO, opening does not change it, and submission completes only that person's obligation", async () => {
    const f = await fixture(false), clientKey = key();
    await Promise.all([1, 2].map(() => screening.claim(f.id, a, f.roundId, { clientKey })));
    const first = (await active(f, a))[0]!;
    expect(first).toMatchObject({ actionType: "REVIEW", status: "TODO" });
    await screening.detail(f.id, a, f.roundId); await screening.detail(f.id, a, f.roundId);
    expect((await active(f, a))[0]).toEqual(first);
    const submitted = await vote(f, a, "INCLUDE");
    expect(submitted).toHaveProperty("taskFeedback.completedAction", "Gửi phiếu đánh giá");
    expect(await active(f, a)).toHaveLength(0);
    expect((await tasks.list(f.id, a)).find(t => t.id === first.id)?.status).toBe("DONE");
    expect((await screening.workspaceSummary(f.id, a)).myEvaluations?.[0]).toMatchObject({ myDecision: "INCLUDE", groupStatus: "WAITING_REVIEWER" });
    expect(await db.screeningObligation.count({ where: { projectId: f.id, actionType: "REVIEW", assigneeId: a } })).toBe(1);
    expect((await db.screeningObligationEvent.findMany({ where: { obligationId: first.id }, orderBy: { createdAt: "asc" } })).map(event => event.status)).toEqual(["TODO", "DONE"]);
  });

  it("shows the leader's direct assignments to the team without duplicating self-claimed reviews", async () => {
    const f = await fixture(false);
    await screening.claim(f.id, a, f.roundId, { clientKey: key() });
    const dueAt = new Date(Date.now() + 24 * 3600_000).toISOString();
    await screening.assign(f.id, owner, { roundIds: [f.roundId], reviewerIds: [b], mode: "ADD", dueAt, clientKey: key() });

    const page = await listAssignedScreeningReviews(f.id, a, 1);
    expect(page).toMatchObject({
      total: 1,
      items: [{ paperId: f.paperId, roundId: f.roundId, assigneeName: "Task reviewer B", dueAt }],
    });
    expect((await listAssignedScreeningReviews(f.id, owner, 1)).items).toEqual(page.items);
    expect((await active(f, a))[0]).toMatchObject({ actionType: "REVIEW", status: "TODO" });
    expect((await manual.board(f.id, owner, taskBoardQuerySchema.parse({}))).columns.TODO.total).toBe(0);

    const assignmentTask = (await active(f, b))[0];
    expect(assignmentTask).toMatchObject({ actionType: "REVIEW", status: "TODO" });
    await screening.claim(f.id, b, f.roundId, { clientKey: key() });
    expect(await active(f, b)).toEqual([assignmentTask]);
    expect((await listAssignedScreeningReviews(f.id, owner, 1)).items).toEqual(page.items);

    await screening.release(f.id, b, f.roundId, { clientKey: key() });
    await screening.claim(f.id, b, f.roundId, { clientKey: key() });
    expect((await listAssignedScreeningReviews(f.id, owner, 1)).items).toEqual([]);
  });

  it("stops showing submitted or expired leader assignments while preserving their screening history", async () => {
    const f = await fixture();
    expect((await listAssignedScreeningReviews(f.id, owner, 1)).total).toBe(2);
    await vote(f, a, "INCLUDE");
    expect((await listAssignedScreeningReviews(f.id, b, 1)).items).toMatchObject([{ assigneeName: "Task reviewer B" }]);

    await db.screeningAssignment.update({
      where: { roundId_reviewerId: { roundId: f.roundId, reviewerId: b } },
      data: { dueAt: new Date(Date.now() - 13 * 3600_000) },
    });
    expect((await listAssignedScreeningReviews(f.id, owner, 1)).items).toEqual([]);
    expect((await tasks.list(f.id, a)).some(task => task.status === "DONE")).toBe(true);
  });
  it("backfills a pre-existing ballot using its recorded submission time", async () => {
    const f = await fixture(); await vote(f, a, "INCLUDE");
    const ballot = await db.screeningAssignment.findUniqueOrThrow({ where: { roundId_reviewerId: { roundId: f.roundId, reviewerId: a } } });
    // Only in the isolated test DB, emulate a ballot that predates the task ledger.
    await db.screeningObligation.deleteMany({ where: { projectId: f.id } });
    const historical = (await tasks.list(f.id, a))[0]!;
    expect(historical.status).toBe("DONE");
    expect(historical.endedAt).toBe(ballot.submittedAt!.toISOString());
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(1);
  });
  it("keeps release and expiration distinct from completion and creates a new instance on reclaim", async () => {
    const f = await fixture(false);
    await screening.claim(f.id, a, f.roundId, { clientKey: key() });
    await screening.release(f.id, a, f.roundId, { clientKey: key() });
    expect((await tasks.list(f.id, a))[0]?.status).toBe("CANCELLED");
    await screening.claim(f.id, a, f.roundId, { clientKey: key() });
    const where = { roundId: f.roundId, reviewerId: a };
    await db.screeningAssignment.updateMany({ where, data: { dueAt: new Date(Date.now() - 3600000) } });
    expect(await active(f, a)).toHaveLength(1);
    // Simulate opening Tasks before the queue or the maintenance worker.
    await db.screeningAssignment.updateMany({ where, data: { dueAt: new Date(Date.now() - 13 * 3600000) } });
    expect(await active(f, a)).toHaveLength(0);
    const rows = await tasks.list(f.id, a);
    expect(rows.map(t => t.status).sort()).toEqual(["CANCELLED", "EXPIRED"]);
    expect(rows.every(t => t.endedAt)).toBe(true);
    expect(await db.screeningAudit.count({ where: { roundId: f.roundId, type: "CLAIM_EXPIRED" } })).toBe(1);
    await screening.claim(f.id, a, f.roundId, { clientKey: key() });
    expect(await active(f, a)).toHaveLength(1);
    expect(await db.screeningObligation.count({ where: { projectId: f.id } })).toBe(3);
  });
  it("rejects simultaneous adjudication requests without replacing either reviewer's task", async () => {
    const f = await conflict();
    expect((await active(f, a))[0]?.actionType).toBe("DISCUSSION");
    expect((await active(f, b))[0]?.actionType).toBe("DISCUSSION");
    const r = await screening.detail(f.id, a, f.roundId);
    const original = await Promise.all([active(f, a), active(f, b)]);
    await Promise.all([a, b].map(actor => expect(cases.request(f.id, actor, f.roundId, { expectedVersion: r.version, confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 409 })));
    await expect(cases.act(f.id, judge, f.roundId, {
      action: "ACCEPT", caseId: key(), invitationId: key(), expectedCaseVersion: 1, clientKey: key(),
    })).rejects.toMatchObject({ statusCode: 409 });
    await expect(cases.view(f.id, a, f.roundId)).rejects.toMatchObject({ statusCode: 404, message: expect.stringContaining("không có hồ sơ phân xử") });
    expect(await Promise.all([active(f, a), active(f, b)])).toEqual(original);
    expect(await active(f, judge)).toHaveLength(0);
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
  });
  it("keeps a late reviewer responsible during the grace period and accepts a real vote", async () => {
    const f = await fixture(false);
    await screening.claim(f.id, a, f.roundId, { clientKey: key() });
    await db.screeningAssignment.updateMany({ where: { roundId: f.roundId, reviewerId: a }, data: { dueAt: new Date(Date.now() - 3600000) } });
    const [late] = await active(f, a);
    expect(late).toBeDefined();
    await vote(f, a, "INCLUDE");
    expect((await tasks.list(f.id, a)).find(task => task.id === late!.id)?.status).toBe("DONE");
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(1);
  });
  it("agreement after discussion completes the conflict obligations without creating adjudication", async () => {
    const f = await conflict(), r = await screening.detail(f.id, b, f.roundId);
    await screening.reassess(f.id, b, f.roundId, { expectedRevision: r.myReview!.revision, decision: "INCLUDE", reason: "The population is eligible after source comparison", comment: "Confirmed the registered criteria", confirmed: true, clientKey: key() });
    expect(await active(f, a)).toHaveLength(0); expect(await active(f, b)).toHaveLength(0);
    expect((await tasks.list(f.id, b)).find(t => t.actionType === "DISCUSSION")?.status).toBe("DONE");
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
  });
  it("revokes a former candidate's access while keeping the two reviewers' obligations", async () => {
    const f = await conflict();
    await db.projectMember.updateMany({ where: { projectId: f.id, userId: judge }, data: { status: "LEFT" } });
    expect(await active(f, owner)).toHaveLength(0);
    expect(await db.screeningObligation.count({ where: { projectId: f.id, actionType: "ADJUDICATION", endedAt: null } })).toBe(0);
    await expect(tasks.list(f.id, judge)).rejects.toMatchObject({ statusCode: 404 });
    await expect(cases.view(f.id, judge, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("automatic IDs cannot be moved through manual task endpoints; manual tasks still work", async () => {
    const f = await fixture(), automatic = (await active(f, a))[0]!;
    await expect(manual.move(f.id, a, automatic.id, { expectedVersion: 1, expectedBoardVersion: 1, status: "DONE", beforeId: null, blockedReason: "", clientKey: key() })).rejects.toMatchObject({ statusCode: 404 });
    const created = await manual.save(f.id, owner, { title: "Write the literature review", description: "", status: "TODO", blockedReason: "", assigneeId: a, milestoneId: null, dueAt: null, link: null, clientKey: key() });
    const board = await manual.board(f.id, a, { pageSize: 20, todoPage: 1, progressPage: 1, blockedPage: 1, donePage: 1, q: "", sort: "manual" });
    await manual.move(f.id, a, created.id, { expectedVersion: created.version, expectedBoardVersion: board.boardVersion, status: "DONE", beforeId: null, blockedReason: "", clientKey: key() });
    expect((await manual.detail(f.id, a, created.id, { page: 1, pageSize: 20 })).task.status).toBe("DONE");
    expect((await active(f, a))[0]?.status).toBe("TODO");
  });
  it.each(["owner", "other member"] as const)("does not create deciding tasks for the %s on a conflict", async role => {
    const f = await conflict();
    const actor = role === "owner" ? owner : judge;
    const row = await screening.detail(f.id, actor, f.roundId);
    expect(row.consensus?.canUpdate).toBe(false);
    await expect(screening.reassess(f.id, actor, f.roundId, { expectedRevision: 1, decision: "INCLUDE", reason: "Trying to replace a reviewer's decision", confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 403 });
    expect(await active(f, actor)).toEqual([]);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
  });
  it("retains the same two tasks after a rationale update without agreement", async () => {
    const f = await conflict();
    const original = (await Promise.all([active(f, a), active(f, b)])).flat().map(t => t.id);
    await screening.reassess(f.id, a, f.roundId, { expectedRevision: 1, decision: "INCLUDE", reason: "Confirmed eligibility in the methods section", confirmed: true, clientKey: key() });
    expect((await Promise.all([active(f, a), active(f, b)])).flat().map(t => t.id)).toEqual(original);
    expect(await active(f, judge)).toEqual([]);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
  });
});
