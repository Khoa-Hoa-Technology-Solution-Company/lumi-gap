import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { screeningService as service } from "../screening.service.js";
import { screeningCaseService as cases } from "../screening-case.service.js";
import { projectSourcesService as sources } from "../project-sources.service.js";
import { projectMentorshipService as mentors } from "../project-mentorship.service.js";
import { mentorPresets } from "@trend/shared-types";
import { screeningObligationsService as obligations } from "../screening-obligations.js";
import type { ScreeningChoice, ScreeningStageMode } from "@trend/shared-types";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) } }));
const enabled = process.env.SCREENING_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Isolated test DB required");
describe.skipIf(!enabled).sequential("versioned stage protocols on PostgreSQL", () => {
  const db = getPrisma();
  let owner: string, a: string, b: string, judge: string;
  const key = () => randomUUID();
  beforeAll(async () => {
    const ids = [];
    for (const name of ["Protocol owner", "Reviewer A", "Reviewer B", "Independent judge"]) {
      const u = await db.user.create({ data: { fullName: name, email: `${key()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: u.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } }); ids.push(u.id);
    }
    [owner, a, b, judge] = ids as [string, string, string, string];
  });
  afterAll(disconnectPostgres);
  async function fixture(mode: ScreeningStageMode = "SINGLE_STAGE", fulltext = false, criteria = ["Wrong population"]) {
    const project = await createProjectFixture({ data: { title: "Stage protocol", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [a, b, judge].map(userId => ({ projectId: project.id, userId })) });
    const paper = await db.paper.create({ data: { title: "Actual university population study", abstractText: "A controlled study of adult learners.", ...(fulltext ? { openAccessUrl: "https://example.org/paper.pdf" } : {}), publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: project.id, paperId: paper.id, addedById: owner } });
    await service.configure(project.id, owner, { screeningMode: mode, reviewMode: "INDEPENDENT", requiredReviewers: 2, consensusPolicy: "UNANIMOUS", expectedVersion: 0, aiAssisted: false, inclusionCriteria: ["Adult learners"], exclusionCriteria: criteria, researchQuestions: [], preferredAdjudicatorId: judge, clientKey: key() });
    const result = await service.start(project.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() });
    const roundId = result.roundIds![0]!;
    await service.assign(project.id, owner, { roundIds: [roundId], reviewerIds: [a, b], mode: "MANUAL", dueAt: null, clientKey: key() });
    return { id: project.id, paperId: paper.id, roundId };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  async function vote(f: Fixture, actor: string, decision: ScreeningChoice, exclusionReason = "Wrong population") {
    const round = await service.detail(f.id, actor, f.roundId), slot = round.assignments.find(x => x.id === round.myAssignmentId)!;
    await service.submit(f.id, actor, f.roundId, { assignmentId: slot.id, expectedRevision: slot.revision, decision, exclusionReason: decision === "EXCLUDE" ? exclusionReason : "", comment: "Evidence checked against the source", fullTextReference: round.phase === "FULL_TEXT" ? "Actual source PDF p. 3, population" : undefined, confirmed: true, clientKey: key() });
  }
  async function fulltextFixture(criteria = ["Wrong population"]) {
    const f = await fixture("TWO_STAGE", true, criteria);
    await vote(f, a, "INCLUDE"); await vote(f, b, "INCLUDE");
    const next = await db.screeningRound.findFirstOrThrow({ where: { projectId: f.id, paperId: f.paperId, active: true } });
    await service.assign(f.id, owner, { roundIds: [next.id], reviewerIds: [a, b], mode: "MANUAL", dueAt: null, clientKey: key() });
    return { ...f, parentId: f.roundId, roundId: next.id };
  }
  const choices: ScreeningChoice[] = ["INCLUDE", "EXCLUDE", "UNSURE"];
  for (const context of ["single", "title", "full"] as const) {
    for (const first of choices) for (const second of choices) {
      it(`${context}: ${first}+${second} persists the stage outcome and acceptance correctly`, async () => {
        const f = context === "full" ? await fulltextFixture() : await fixture(context === "title" ? "TWO_STAGE" : "SINGLE_STAGE", true);
        if (first === "UNSURE" || second === "UNSURE") {
          for (const [actor, decision] of [[a, first], [b, second]] as const) {
            if (decision === "UNSURE") await expect(vote(f, actor, decision)).rejects.toMatchObject({ statusCode: 400 });
            else await vote(f, actor, decision);
          }
          const count = first === second ? 0 : 1;
          expect(await service.detail(f.id, a, f.roundId)).toMatchObject({ completed: count, finalDecision: null });
          expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe((context === "full" ? 2 : 0) + count);
          return;
        }
        await vote(f, a, first);
        const partial = await service.detail(f.id, b, f.roundId);
        expect(partial.completed).toBe(1); expect(partial.hiddenReviews).toBe(true); expect(partial.reviews).toHaveLength(0); expect(partial.finalDecision).toBeNull();
        await vote(f, b, second);
        const round = await service.detail(f.id, a, f.roundId);
        expect(round.status).toBe(first !== second ? "CONSENSUS_REQUIRED" : first === "INCLUDE" ? "INCLUDED" : "EXCLUDED");
        expect(round.completed).toBe(2);
        const summary = await service.workspaceSummary(f.id, a);
        const currentTasks = summary.automaticTasks!.filter(t => !t.endedAt);
        const needsClarification = first !== second;
        expect(currentTasks.map(t => t.actionType)).toEqual(needsClarification ? ["DISCUSSION"] : []);
        expect(summary.acceptedPapers?.length).toBe(round.status === "INCLUDED" && context !== "title" ? 1 : 0);
        expect(summary.myEvaluations?.find(x => x.roundId === f.roundId)?.myDecision).toBe(first);
        expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(context === "full" ? 4 : 2);
      });
    }
  }
  it("waits for a real fulltext source, then resumes once with empty independent round 2 ballots", async () => {
    const f = await fixture("TWO_STAGE"); await vote(f, a, "INCLUDE"); await vote(f, b, "INCLUDE");
    let row = await service.detail(f.id, owner, f.roundId);
    expect(row.status).toBe("WAITING_FULLTEXT"); expect(row.extractionReady).toBe(false);
    expect(await db.screeningRound.count({ where: { projectId: f.id } })).toBe(1);
    expect((await service.workspaceSummary(f.id, owner)).pendingInformation).toHaveLength(1);
    const command = () => ({ expectedVersion: row.version, reason: "Fulltext source attached and checked", confirmed: true as const, clientKey: key() });
    await expect(service.resumeFullText(f.id, a, f.roundId, command())).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.resumeFullText(f.id, owner, f.roundId, command())).rejects.toMatchObject({ statusCode: 409 });
    const pdf = await PDFDocument.create(); pdf.addPage();
    await sources.upload(f.id, owner, f.paperId, Buffer.from(await pdf.save()));
    row = await service.detail(f.id, owner, f.roundId);
    const input = command();
    const [one, two] = await Promise.all([service.resumeFullText(f.id, owner, f.roundId, input), service.resumeFullText(f.id, owner, f.roundId, input)]);
    expect(one.roundId).toBe(two.roundId);
    const next = await service.detail(f.id, owner, one.roundId!);
    expect(next.phase).toBe("FULL_TEXT"); expect(next.completed).toBe(0); expect(next.assignments).toHaveLength(0); expect(next.settings.screeningMode).toBe("TWO_STAGE");
  });
  it("retains both explicit exclusion reasons with a free-text criterion or no indexed abstract", async () => {
    for (const missing of ["criteria", "source"]) {
      const f = await fixture("SINGLE_STAGE", false, missing === "criteria" ? [] : ["Wrong population"]);
      if (missing === "source") await db.paper.update({ where: { id: f.paperId }, data: { abstractText: null } });
      await vote(f, a, "EXCLUDE"); await vote(f, b, "EXCLUDE");
      const row = await service.detail(f.id, a, f.roundId);
      expect(row.status).toBe("EXCLUDED"); expect(row.finalDecision?.decision).toBe("EXCLUDED");
      expect(row.reviews.map(review => review.exclusionReason)).toEqual(["Wrong population", "Wrong population"]);
    }
  });
  it("resolves a conflict through a ballot revision and retains the prior votes", async () => {
    const f = await fixture(); await vote(f, a, "INCLUDE"); await vote(f, b, "EXCLUDE");
    let row = await service.detail(f.id, a, f.roundId);
    expect(row.status).toBe("CONSENSUS_REQUIRED");
    row = await service.detail(f.id, b, f.roundId);
    await service.reassess(f.id, b, f.roundId, { expectedRevision: row.myReview!.revision, decision: "INCLUDE", reason: "Confirmed the population from source", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });
    row = await service.detail(f.id, a, f.roundId);
    expect(row.status).toBe("INCLUDED"); expect(row.resolutionType).toBe("CONSENSUS_AFTER_DISCUSSION");
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
    await expect(service.reassess(f.id, a, f.roundId, { decision: "EXCLUDE", reason: "Changed after final conclusion", exclusionReason: "Wrong population", confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("rejects direct parent reopening without invalidating the accepted full-text decision", async () => {
    const f = await fulltextFixture(); await vote(f, a, "INCLUDE"); await vote(f, b, "INCLUDE");
    const parent = await service.detail(f.id, owner, f.parentId);
    await expect(service.reopen(f.id, owner, f.parentId, { expectedVersion: parent.version, assignmentId: parent.assignments[0]!.id, reason: "Recheck initial source population evidence", confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 409 });
    expect((await db.screeningRound.findUniqueOrThrow({ where: { id: f.roundId } })).active).toBe(true);
    expect((await service.workspaceSummary(f.id, a)).acceptedPapers).toHaveLength(1);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(4);
    expect(await db.screeningFinalDecision.count({ where: { projectId: f.id } })).toBe(2);
    expect(await db.screeningAudit.count({ where: { projectId: f.id, type: "DEPENDENCY_INVALIDATED" } })).toBe(0);
  });
  it("does not create a third-party case or give the former adjudicator a vote", async () => {
    const f = await fixture(); await vote(f, a, "INCLUDE"); await vote(f, b, "EXCLUDE");
    const row = await service.detail(f.id, a, f.roundId);
    expect(row.canRequestAdjudication).toBe(false);
    await expect(cases.request(f.id, a, f.roundId, { expectedVersion: row.version, confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
    expect((await service.detail(f.id, judge, f.roundId)).consensus?.canUpdate).toBe(false);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
  });

  it("preserves both full-text exclusion reasons in the consensus decision", async () => {
    const f = await fulltextFixture(["Wrong population", "Wrong method"]);
    await vote(f, a, "EXCLUDE", "Wrong population"); await vote(f, b, "EXCLUDE", "Wrong method");
    const row = await service.detail(f.id, b, f.roundId);
    expect(row.status).toBe("EXCLUDED");
    for (const reason of ["Wrong population", "Wrong method"]) expect(row.finalDecision?.exclusionReason).toContain(reason);
    expect(row.reviewHistory).toHaveLength(2);
  });

  it("keeps an in-flight single-stage protocol immutable when future rounds change to two stages", async () => {
    const f = await fixture(); await vote(f, a, "INCLUDE");
    await service.configure(f.id, owner, { screeningMode: "TWO_STAGE", reviewMode: "INDEPENDENT", requiredReviewers: 2, consensusPolicy: "UNANIMOUS", expectedVersion: 1, aiAssisted: false, inclusionCriteria: ["New criteria"], exclusionCriteria: ["New exclusion"], researchQuestions: [], clientKey: key() });
    await vote(f, b, "INCLUDE");
    const row = await service.detail(f.id, a, f.roundId);
    expect(row.settings).toMatchObject({ version: 1, screeningMode: "SINGLE_STAGE", inclusionCriteria: ["Adult learners"] });
    expect(row.outcome).toBe("FINAL_INCLUDED"); expect(row.extractionReady).toBe(true);
    expect(await db.screeningRound.count({ where: { projectId: f.id } })).toBe(1);
  });

  it("does not treat a missed discussion deadline as consent or grant a deciding vote", async () => {
    const f = await fixture(); await vote(f, a, "EXCLUDE"); await vote(f, b, "INCLUDE");
    await db.screeningRound.update({ where: { id: f.roundId }, data: { consensusStartedAt: new Date(Date.now() - 49 * 3600000), consensusDeadline: new Date(Date.now() - 3600000) } });
    const row = await service.detail(f.id, a, f.roundId);
    expect(row.finalDecision).toBeNull();
    expect(row.canRequestAdjudication).toBe(false);
    expect(await db.screeningAdjudicationCase.count({ where: { projectId: f.id } })).toBe(0);
    expect((await service.workspaceSummary(f.id, a)).acceptedPapers).toHaveLength(0);
  });

  it("does not grant a lecturer a deciding vote via legacy preferences", async () => {
    const f = await fixture("TWO_STAGE");
    const lecturer = await db.user.create({ data: { fullName: "Independent lecturer", email: `${key()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: lecturer.id, academicRole: "LECTURER", primaryPosition: "LECTURER", roleVerificationStatus: "VERIFIED", positionStatus: "VERIFIED", supportAvailability: { enabled: true } } });
    await db.project.update({ where: { id: f.id }, data: { mentorshipSummary: "A research project about university populations and controlled review methodology", mentorshipNeeds: "Independent methodology guidance", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const request = await mentors.request(f.id, owner, { mentorUserId: lecturer.id, message: "Please advise our research methodology", idempotencyKey: key(), access: { preset: "ADVISOR", permissions: [...mentorPresets.ADVISOR], expiresAt: null } });
    await mentors.accept(f.id, request.id, lecturer.id, "Accepted research advisory role", request.accessPolicy?.version);
    await service.configure(f.id, owner, { screeningMode: "TWO_STAGE", reviewMode: "INDEPENDENT", requiredReviewers: 2, consensusPolicy: "UNANIMOUS", expectedVersion: 1, aiAssisted: false, inclusionCriteria: ["Adult learners"], exclusionCriteria: ["Wrong population"], researchQuestions: [], preferredAdjudicatorId: lecturer.id, clientKey: key() });
    // New round receives the newly versioned policy; do not mutate the old snapshot.
    const paper = await db.paper.create({ data: { title: "Second actual source for lecturer review", abstractText: "Study population needs verification.", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: f.id, paperId: paper.id, addedById: owner } });
    const start = await service.start(f.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() });
    const current = { ...f, paperId: paper.id, roundId: start.roundIds![0]! };
    await service.assign(f.id, owner, { roundIds: [current.roundId], mode: "MANUAL", reviewerIds: [a, b], dueAt: null, clientKey: key() });
    await vote(current, a, "INCLUDE"); await vote(current, b, "EXCLUDE");
    const row = await service.detail(f.id, a, current.roundId);
    await expect(cases.request(f.id, a, current.roundId, { expectedVersion: row.version, confirmed: true, clientKey: key() })).rejects.toMatchObject({ statusCode: 409 });
    expect((await obligations.list(f.id, lecturer.id)).filter(task => !task.endedAt)).toEqual([]);
    expect((await service.detail(f.id, a, current.roundId)).finalDecision).toBeNull();
    expect((await service.workspaceSummary(f.id, a)).acceptedPapers).toHaveLength(0);
  });
});
