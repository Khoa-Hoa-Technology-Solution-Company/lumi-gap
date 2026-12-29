import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { screeningService as service } from "../screening.service.js";
import { projectPaperAnalysisService } from "../project-paper-analysis.service.js";
import { evidenceEligibility } from "../evidence-eligibility.js";
import { withWorkspace } from "../workspace-access.js";
import { paperAnalysisQueue } from "../../../infrastructure/queue.js";
import { RAG_INDEX_VERSION, sourceFingerprint } from "../../knowledge/knowledge.text.js";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return {
    QUEUE_NAMES: {},
    notificationQueue: queue(),
    aiJobsQueue: queue(),
    apiSyncQueue: queue(),
    openAlexIngestQueue: queue(),
    corpusValidationQueue: queue(),
    embeddingQueue: queue(),
    paperAnalysisQueue: queue(),
    reportQueue: queue(),
    gapsQueue: queue(),
    taggingQueue: queue(),
    topicBackfillQueue: queue(),
    manuscriptCompileQueue: queue(),
    communitySummaryQueue: queue(),
    hasLiveJob: vi.fn().mockResolvedValue(false),
  };
});

const enabled = process.env.SCREENING_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) {
  throw new Error("Requires isolated test database (*_test)");
}

describe.skipIf(!enabled).sequential("paper screening workspace refactor on PostgreSQL", () => {
  const db = getPrisma();
  const key = () => randomUUID();

  let owner: string;
  let memberA: string;
  let memberB: string;
  let mentor: string;
  let outsider: string;

  beforeAll(async () => {
    const names = ["Solo Owner", "Member A", "Member B", "Project Mentor", "Outsider"];
    const ids: string[] = [];
    for (const fullName of names) {
      const user = await db.user.create({
        data: {
          fullName,
          email: `screen-refactor-${randomUUID()}@example.invalid`,
          emailVerifiedAt: new Date(),
          onboardingCompletedAt: new Date(),
        },
      });
      await db.academicProfile.create({
        data: { userId: user.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" },
      });
      ids.push(user.id);
    }
    [owner, memberA, memberB, mentor, outsider] = ids as [string, string, string, string, string];
  });

  afterAll(disconnectPostgres);

  async function addPaper(projectId: string, title: string, extraPaper: Record<string, unknown> = {}) {
    const paper = await db.paper.create({
      data: {
        title,
        abstractText: `Abstract of ${title}`,
        publicationYear: 2025,
        primaryProvider: "user",
        dataStatus: "active",
        ...extraPaper,
      },
    });
    await db.projectPaper.create({ data: { projectId, paperId: paper.id, addedById: owner } });
    return paper;
  }

  it("updates criteria on untouched rounds and preserves the snapshot of a reopened review", async () => {
    const project = await createProjectFixture({ data: { title: "Screening criteria update", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: project.id, userId: memberA } });
    const policy = {
      reviewMode: "INDEPENDENT" as const, requiredReviewers: 2, screeningMode: "SINGLE_STAGE" as const,
      consensusPolicy: "UNANIMOUS" as const, aiAssisted: false, inclusionCriteria: ["Original population"],
      exclusionCriteria: [], researchQuestions: [],
    };
    await service.configure(project.id, owner, { ...policy, expectedVersion: 0, clientKey: key() });
    const reviewed = await addPaper(project.id, "Source with a submitted screening ballot");
    const untouched = await addPaper(project.id, "Source with no screening ballots");
    const reviewedRoundId = (await service.start(project.id, owner, { paperIds: [reviewed.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds[0]!;
    const untouchedRoundId = (await service.start(project.id, owner, { paperIds: [untouched.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds[0]!;
    await service.claim(project.id, memberA, reviewedRoundId, { clientKey: key() });
    const assignment = await db.screeningAssignment.findUniqueOrThrow({ where: { roundId_reviewerId: { roundId: reviewedRoundId, reviewerId: memberA } } });
    await service.submit(project.id, memberA, reviewedRoundId, {
      assignmentId: assignment.id, expectedRevision: assignment.revision, decision: "INCLUDE", confirmed: true, clientKey: key(),
    });
    await db.screeningAssignment.update({ where: { id: assignment.id }, data: { submittedAt: null, revision: { increment: 1 } } });
    const reviewedBefore = await db.screeningRound.findUniqueOrThrow({ where: { id: reviewedRoundId } });

    const saved = await service.configure(project.id, owner, {
      ...policy, expectedVersion: 1, inclusionCriteria: ["Updated population"], applyToUnsubmittedRounds: true, clientKey: key(),
    });
    expect(saved).toMatchObject({ updatedCriteriaCount: 1 });
    expect(await db.screeningRound.findUniqueOrThrow({ where: { id: reviewedRoundId } })).toEqual(reviewedBefore);
    expect(await db.screeningRound.findUniqueOrThrow({ where: { id: untouchedRoundId } })).toMatchObject({
      active: true, settings: { inclusionCriteria: ["Updated population"] },
    });
  });

  it.each([true, false])("respects the owner's update choice %s when the last reviewer releases an old round", async applyToUnsubmittedRounds => {
    const project = await createProjectFixture({ data: { title: "Review release after workflow update", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: project.id, userId: memberA } });
    const policy = {
      screeningMode: "SINGLE_STAGE" as const, consensusPolicy: "UNANIMOUS" as const, aiAssisted: false,
      inclusionCriteria: [], exclusionCriteria: [], researchQuestions: [],
    };
    await service.configure(project.id, owner, {
      ...policy, reviewMode: "SIMPLE", requiredReviewers: 1, blindReview: false, expectedVersion: 0, clientKey: key(),
    });
    const paper = await addPaper(project.id, "Source with a held review slot");
    const oldRound = (await service.start(project.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds[0]!;
    await service.claim(project.id, memberA, oldRound, { clientKey: key() });
    await service.configure(project.id, owner, {
      ...policy, reviewMode: "INDEPENDENT", requiredReviewers: 2, expectedVersion: 1, applyToUnsubmittedRounds, clientKey: key(),
    });
    expect(await db.screeningRound.findUniqueOrThrow({ where: { id: oldRound } })).toMatchObject({ active: true });
    const released = await service.release(project.id, memberA, oldRound, { clientKey: key() });
    const active = await db.screeningRound.findFirstOrThrow({ where: { projectId: project.id, paperId: paper.id, active: true } });
    expect(released.roundId).toBe(active.id);
    expect(active.id === oldRound).toBe(!applyToUnsubmittedRounds);
    expect(active.settings).toMatchObject({ requiredReviewers: applyToUnsubmittedRounds ? 2 : 1 });
  });

  it("recommends SIMPLE for 1 eligible person (excluding mentors) and INDEPENDENT for >=2 without writes on GET", async () => {
    const project = await createProjectFixture({ data: { title: "Eligibility project", ownerId: owner, status: "ACTIVE" } });
    // Attach an active mentor — mentors MUST NOT count in screeningPeople
    const req = await db.mentorshipRequest.create({
      data: {
        projectId: project.id,
        mentorUserId: mentor,
        requestedBy: owner,
        status: "ACCEPTED",
        respondedAt: new Date(),
      },
    });
    await db.mentorRelationship.create({
      data: {
        projectId: project.id,
        mentorUserId: mentor,
        sourceRequestId: req.id,
        status: "ACTIVE",
      },
    });

    const soloCfg = await service.config(project.id, owner);
    expect(soloCfg.settings).toMatchObject({ reviewMode: "SIMPLE", requiredReviewers: 1, version: 0 });
    expect(soloCfg.teamGuidance).toMatchObject({
      eligibleReviewerCount: 1,
      recommendedReviewMode: "SIMPLE",
      mismatchKind: null,
    });
    expect(await db.screeningSettings.count({ where: { projectId: project.id } })).toBe(0);

    // Mentor cannot configure or submit (workspace hides internals with 404)
    await expect(
      service.configure(project.id, mentor, {
        reviewMode: "SIMPLE",
        screeningMode: "SINGLE_STAGE",
        requiredReviewers: 1,
        expectedVersion: 0,
        consensusPolicy: "UNANIMOUS",
        aiAssisted: false,
        inclusionCriteria: [],
        exclusionCriteria: [],
        researchQuestions: [],
        clientKey: key(),
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Adding 2nd eligible member switches unconfigured recommendation to INDEPENDENT (2)
    await db.projectMember.create({ data: { projectId: project.id, userId: memberA } });
    const teamCfg = await service.config(project.id, owner);
    expect(teamCfg.settings).toMatchObject({ reviewMode: "INDEPENDENT", requiredReviewers: 2, version: 0 });
    expect(teamCfg.teamGuidance).toMatchObject({
      eligibleReviewerCount: 2,
      recommendedReviewMode: "INDEPENDENT",
      mismatchKind: null,
    });
    expect(await db.screeningSettings.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("recovers a legacy solo 0/2 unsubmitted round with audit, auto-claims on write, allows INCLUDE without comment, and excludes solo from Kappa/agreement", async () => {
    const project = await createProjectFixture({ data: { title: "Solo 0/2 legacy", ownerId: owner, status: "ACTIVE" } });
    const paper = await addPaper(project.id, "Solo Legacy 0/2 Study");

    // Simulate legacy solo project configured with 2 independent reviewers and an unsubmitted 0/2 round
    await service.configure(project.id, owner, {
      reviewMode: "INDEPENDENT",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 2,
      expectedVersion: 0,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Relevant scope"],
      exclusionCriteria: ["Out of scope"],
      researchQuestions: ["RQ1"],
      clientKey: key(),
    });
    const started = await service.start(project.id, owner, {
      paperIds: [paper.id],
      phase: "TITLE_ABSTRACT",
      confirmRescreen: false,
      clientKey: key(),
    });
    const legacyRoundId = started.roundIds![0]!;

    // Verify mismatch guidance & recovery metadata before Owner confirms SIMPLE
    const cfgBefore = await service.config(project.id, owner);
    expect(cfgBefore.teamGuidance).toMatchObject({
      eligibleReviewerCount: 1,
      recommendedReviewMode: "SIMPLE",
      mismatchKind: "SOLO_WITH_TWO_REVIEWER_SETTINGS",
    });
    const legacyViewBefore = await service.detail(project.id, owner, legacyRoundId);
    expect(legacyViewBefore.roundRecovery).toMatchObject({
      kind: "UNSUBMITTED_MISMATCH",
      requiresConfigConfirmation: true,
      canReplaceUnsubmitted: false,
    });

    // Owner explicitly confirms SIMPLE + SINGLE_STAGE
    await service.configure(project.id, owner, {
      reviewMode: "SIMPLE",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 1,
      expectedVersion: 1,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Relevant scope"],
      exclusionCriteria: ["Out of scope"],
      researchQuestions: ["RQ1"],
      clientKey: key(),
    });

    const legacyViewAfter = await service.detail(project.id, owner, legacyRoundId);
    expect(legacyViewAfter.roundRecovery).toMatchObject({
      kind: "UNSUBMITTED_MISMATCH",
      requiresConfigConfirmation: false,
      canReplaceUnsubmitted: true,
    });

    // Outsider cannot replace (workspace access denies with 404)
    await expect(
      service.start(project.id, outsider, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: true, clientKey: key() }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Owner replaces unsubmitted mismatched round with audit; old round preserved immutably
    const replaced = await service.start(project.id, owner, {
      paperIds: [paper.id],
      phase: "TITLE_ABSTRACT",
      confirmRescreen: true,
      clientKey: key(),
    });
    const soloRoundId = replaced.roundIds![0]!;
    expect(soloRoundId).not.toBe(legacyRoundId);

    const oldRound = await db.screeningRound.findUnique({ where: { id: legacyRoundId } });
    expect(oldRound?.active).toBe(false);
    expect(await db.screeningAudit.count({ where: { projectId: project.id, type: "ROUND_REPLACED_MISCONFIGURED" } })).toBe(1);

    // Solo detail exposes direct review without manual claim
    const soloView = await service.detail(project.id, owner, soloRoundId);
    expect(soloView).toMatchObject({
      canSoloAutoClaim: true,
      canReview: true,
      myAssignmentId: null,
      settings: expect.objectContaining({ reviewMode: "SIMPLE", requiredReviewers: 1 }),
    });

    // Solo submits INCLUDE WITHOUT manual claim (assignmentId omitted) and WITHOUT comment
    await service.submit(project.id, owner, soloRoundId, {
      expectedRevision: 1,
      decision: "INCLUDE",
      exclusionReason: "",
      comment: "",
      confirmed: true,
      clientKey: key(),
    });

    const finalized = await service.detail(project.id, owner, soloRoundId);
    expect(finalized.status).toBe("INCLUDED");
    expect(finalized.completed).toBe(1);
    expect(finalized.finalDecision).toMatchObject({
      decision: "INCLUDED",
      source: "MANUAL",
      resolverId: owner,
    });
    expect(finalized.finalDecision?.resolutionType ?? null).toBeNull();
    const soloFinalRow = await db.screeningFinalDecision.findFirstOrThrow({ where: { roundId: soloRoundId } });
    expect(soloFinalRow.resolutionType).toBeNull();
    expect(await db.screeningAudit.count({ where: { projectId: project.id, type: "SIMPLE_DECISION_RECORDED" } })).toBe(1);

    // Synced with Evidence Matrix, PRISMA, workspaceSummary — and EXCLUDED from independent agreement / Kappa
    const analytics = await service.analytics(project.id, owner);
    expect(analytics.distribution.INCLUDED).toBe(1);
    expect(analytics.publishedSelection?.TITLE_ABSTRACT.included).toBe(1);
    expect(analytics.finalizedPapers).toBe(1);
    expect(analytics.fullyReviewed).toBe(0);
    expect(analytics.agreementRate).toBeNull();
    expect(analytics.kappa.value).toBeNull();
    expect(analytics.kappa.reason).toBe("NO_PAIRS");
    expect((await service.workspaceSummary(project.id, owner)).acceptedPapers.map(p => p.paperId)).toContain(paper.id);
    const eligibleMap = await withWorkspace(project.id, owner, {}, c => evidenceEligibility(c.tx, c.project.id, [paper.id]));
    expect(eligibleMap.get(paper.id)?.eligible).toBe(true);
  });

  it("handles 1 -> 2 -> 1 team transitions without mutating old rounds, auto-reducing quorum, or letting owner finalize for a missing reviewer", async () => {
    const project = await createProjectFixture({ data: { title: "1->2->1 Transition", ownerId: owner, status: "ACTIVE" } });
    const paper1 = await addPaper(project.id, "Paper One Solo");
    const paper2 = await addPaper(project.id, "Paper Two Understaffed");

    // Step 1: 1 person confirms SIMPLE and finalizes paper1
    await service.configure(project.id, owner, {
      reviewMode: "SIMPLE",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 1,
      expectedVersion: 0,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Criteria A"],
      exclusionCriteria: ["Wrong study design"],
      researchQuestions: [],
      clientKey: key(),
    });
    const r1 = (await service.start(project.id, owner, { paperIds: [paper1.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds![0]!;
    await service.submit(project.id, owner, r1, { expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });

    // Step 2: 1 -> 2 (add memberA)
    await db.projectMember.create({ data: { projectId: project.id, userId: memberA } });
    const cfg1to2 = await service.config(project.id, owner);
    expect(cfg1to2.teamGuidance).toMatchObject({
      eligibleReviewerCount: 2,
      recommendedReviewMode: "INDEPENDENT",
      mismatchKind: "TEAM_WITH_SIMPLE_SETTINGS",
    });

    // Owner confirms INDEPENDENT (2 reviewers); paper1's old SIMPLE round stays immutable
    await service.configure(project.id, owner, {
      reviewMode: "INDEPENDENT",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 2,
      expectedVersion: 1,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Criteria A"],
      exclusionCriteria: ["Wrong study design"],
      researchQuestions: [],
      clientKey: key(),
    });
    expect((await service.detail(project.id, owner, r1)).settings).toMatchObject({ reviewMode: "SIMPLE", requiredReviewers: 1 });

    // Start paper2 under INDEPENDENT (2 reviewers); omitting assignmentId MUST fail
    const r2 = (await service.start(project.id, owner, { paperIds: [paper2.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds![0]!;
    await service.assign(project.id, owner, { roundIds: [r2], reviewerIds: [owner, memberA], mode: "MANUAL", dueAt: null, clientKey: key() });
    await expect(
      service.submit(project.id, owner, r2, { expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Owner submits 1/2 ballot on paper2
    const r2Detail = await service.detail(project.id, owner, r2);
    await service.submit(project.id, owner, r2, {
      assignmentId: r2Detail.myAssignmentId!,
      expectedRevision: 1,
      decision: "INCLUDE",
      exclusionReason: "",
      comment: "",
      confirmed: true,
      clientKey: key(),
    });
    expect((await service.detail(project.id, owner, r2)).completed).toBe(1);

    // Step 3: 2 -> 1 (memberA leaves while r2 has 1/2 submitted ballot)
    await db.projectMember.delete({ where: { projectId_userId: { projectId: project.id, userId: memberA } } });

    const understaffed = await service.detail(project.id, owner, r2);
    // Quorum MUST NOT auto-reduce; status stays IN_REVIEW with recovery guidance
    expect(understaffed.status).toBe("IN_REVIEW");
    expect(understaffed.finalDecision).toBeNull();
    expect(understaffed.roundRecovery).toMatchObject({
      kind: "SUBMITTED_UNDERSTAFFED",
      requiresConfigConfirmation: true,
      canOpenRecoveryRound: false,
    });
    // Cannot replace a submitted round via start()
    await expect(
      service.start(project.id, owner, { paperIds: [paper2.id], phase: "TITLE_ABSTRACT", confirmRescreen: true, clientKey: key() }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Owner confirms SIMPLE (1 reviewer), then opens explicit recovery round via reopenUnresolved with reason
    await service.configure(project.id, owner, {
      reviewMode: "SIMPLE",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 1,
      expectedVersion: 2,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Criteria A"],
      exclusionCriteria: ["Wrong study design"],
      researchQuestions: [],
      clientKey: key(),
    });
    const readyToRecover = await service.detail(project.id, owner, r2);
    expect(readyToRecover.roundRecovery).toMatchObject({
      kind: "SUBMITTED_UNDERSTAFFED",
      requiresConfigConfirmation: false,
      canOpenRecoveryRound: true,
    });

    const recovered = await service.reopenUnresolved(project.id, owner, r2, {
      expectedVersion: readyToRecover.version,
      reason: "Thành viên còn lại đã rời dự án nên mở vòng phục hồi đơn lẻ theo cấu hình mới.",
      reasonCategory: "OTHER",
      clientKey: key(),
    });
    const r2NewId = (recovered as { roundId: string }).roundId;
    expect(r2NewId).not.toBe(r2);

    // Old 1/2 round and its ballot are preserved immutably; new round starts clean with 0 ballots
    const r2Assignments = await db.screeningAssignment.findMany({ where: { roundId: r2 }, select: { id: true } });
    expect(await db.screeningReview.count({ where: { assignmentId: { in: r2Assignments.map(a => a.id) } } })).toBe(1);
    const r2New = await service.detail(project.id, owner, r2NewId);
    expect(r2New).toMatchObject({ completed: 0, settings: expect.objectContaining({ reviewMode: "SIMPLE", requiredReviewers: 1 }) });

    // Submit EXCLUDE with preset criterion and empty comment
    await service.submit(project.id, owner, r2NewId, {
      expectedRevision: 1,
      decision: "EXCLUDE",
      exclusionReason: "Wrong study design",
      comment: "",
      confirmed: true,
      clientKey: key(),
    });
    const r2Final = await service.detail(project.id, owner, r2NewId);
    expect(r2Final.status).toBe("EXCLUDED");
    expect(r2Final.finalDecision).toMatchObject({
      decision: "EXCLUDED",
      exclusionReason: "Wrong study design",
      source: "MANUAL",
    });
    expect(r2Final.finalDecision?.resolutionType ?? null).toBeNull();
  });

  it("handles conflict round missing a reviewer via explicit recovery without owner override, and preserves mutual closure when both reviewers remain", async () => {
    const project = await createProjectFixture({ data: { title: "Conflict Missing Reviewer", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [{ projectId: project.id, userId: memberA }, { projectId: project.id, userId: memberB }] });
    await service.configure(project.id, owner, {
      reviewMode: "INDEPENDENT",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 2,
      expectedVersion: 0,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Scope"],
      exclusionCriteria: ["Wrong method"],
      researchQuestions: [],
      clientKey: key(),
    });

    // Paper 1: Conflict where memberB leaves -> CONFLICT_MISSING_REVIEWER
    const paper1 = await addPaper(project.id, "Conflict Missing Paper");
    const r1 = (await service.start(project.id, owner, { paperIds: [paper1.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds![0]!;
    await service.assign(project.id, owner, { roundIds: [r1], reviewerIds: [memberA, memberB], mode: "MANUAL", dueAt: null, clientKey: key() });
    const aView = await service.detail(project.id, memberA, r1);
    const bView = await service.detail(project.id, memberB, r1);
    await service.submit(project.id, memberA, r1, { assignmentId: aView.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });
    await service.submit(project.id, memberB, r1, { assignmentId: bView.myAssignmentId!, expectedRevision: 1, decision: "EXCLUDE", exclusionReason: "Wrong method", comment: "", confirmed: true, clientKey: key() });

    expect((await service.detail(project.id, owner, r1)).status).toBe("CONSENSUS_REQUIRED");

    // memberB leaves project
    await db.projectMember.delete({ where: { projectId_userId: { projectId: project.id, userId: memberB } } });

    const brokenConflict = await service.detail(project.id, owner, r1);
    expect(brokenConflict.roundRecovery).toMatchObject({
      kind: "CONFLICT_MISSING_REVIEWER",
      requiresConfigConfirmation: false, // 2 eligible people remain (owner + memberA)
      canOpenRecoveryRound: true,
    });
    expect(brokenConflict.canFinalize).toBe(false);

    // Non-owner (memberA) cannot invoke recovery
    await expect(
      service.reopenUnresolved(project.id, memberA, r1, {
        expectedVersion: brokenConflict.version,
        reason: "Non-owner attempting recovery on missing reviewer conflict.",
        clientKey: key(),
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Owner opens recovery round with explicit audit; old conflict ballots preserved immutably
    const recovery = await service.reopenUnresolved(project.id, owner, r1, {
      expectedVersion: brokenConflict.version,
      reason: "Reviewer B đã rời dự án khi đang thảo luận bất đồng, mở vòng độc lập mới.",
      reasonCategory: "OTHER",
      clientKey: key(),
    });
    expect((recovery as { roundId: string }).roundId).not.toBe(r1);
    const r1Assignments = await db.screeningAssignment.findMany({ where: { roundId: r1 }, select: { id: true } });
    expect(await db.screeningReview.count({ where: { assignmentId: { in: r1Assignments.map(a => a.id) } } })).toBe(2);

    // Paper 2: Normal 2-reviewer mutual closure still works intact with owner + memberA
    const paper2 = await addPaper(project.id, "Mutual Closure Paper");
    const r2 = (await service.start(project.id, owner, { paperIds: [paper2.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds![0]!;
    await service.assign(project.id, owner, { roundIds: [r2], reviewerIds: [owner, memberA], mode: "MANUAL", dueAt: null, clientKey: key() });
    const o2 = await service.detail(project.id, owner, r2);
    const a2 = await service.detail(project.id, memberA, r2);
    await service.submit(project.id, owner, r2, { assignmentId: o2.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });
    await service.submit(project.id, memberA, r2, { assignmentId: a2.myAssignmentId!, expectedRevision: 1, decision: "EXCLUDE", exclusionReason: "Wrong method", comment: "", confirmed: true, clientKey: key() });
    const conflict2 = await service.detail(project.id, owner, r2);
    const proposal = await service.proposeAgreement(project.id, owner, r2, {
      expectedVersion: conflict2.version,
      decision: "CLOSED_UNRESOLVED",
      reason: "Hai bên giữ nguyên đánh giá khác nhau sau khi trao đổi chi tiết.",
      reviewIds: conflict2.reviews.map(r => r.id),
      confirmed: true,
      retrieveFullText: false,
      clientKey: key(),
    });
    const a2View = await service.detail(project.id, memberA, r2);
    await service.confirmAgreement(project.id, memberA, r2, {
      expectedVersion: a2View.version,
      proposalId: proposal.id!,
      confirmed: true,
      clientKey: key(),
    });
    expect((await service.detail(project.id, owner, r2)).status).toBe("CLOSED_UNRESOLVED");
  });

  it("enforces Systematic Review TWO_STAGE two-reviewer gate, FULL_TEXT source reference, and serializes concurrent submits", async () => {
    const srProject = await createProjectFixture({ data: { title: "Systematic Review Solo", ownerId: owner, status: "ACTIVE" } });
    // Systematic Review (TWO_STAGE) rejects SIMPLE / 1 reviewer
    await expect(
      service.configure(srProject.id, owner, {
        reviewMode: "SIMPLE",
        screeningMode: "TWO_STAGE",
        requiredReviewers: 1,
        expectedVersion: 0,
        consensusPolicy: "UNANIMOUS",
        aiAssisted: false,
        inclusionCriteria: ["RCT"],
        exclusionCriteria: ["Non-RCT"],
        researchQuestions: [],
        clientKey: key(),
      }),
    ).rejects.toBeDefined();

    await service.configure(srProject.id, owner, {
      reviewMode: "INDEPENDENT",
      screeningMode: "TWO_STAGE",
      requiredReviewers: 2,
      expectedVersion: 0,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["RCT"],
      exclusionCriteria: ["Non-RCT"],
      researchQuestions: [],
      clientKey: key(),
    });
    expect((await service.config(srProject.id, owner)).teamGuidance).toMatchObject({
      eligibleReviewerCount: 1,
      recommendedReviewMode: "INDEPENDENT",
      mismatchKind: "SYSTEMATIC_NEEDS_TWO_REVIEWERS",
    });

    // Add 2nd member and verify TWO_STAGE stage gate (blocks skipping TITLE_ABSTRACT -> FULL_TEXT), then FULL_TEXT source requirement + concurrent submit serialization
    await db.projectMember.create({ data: { projectId: srProject.id, userId: memberA } });
    const paper = await addPaper(srProject.id, "Two-stage Full Text Paper", { pdfPath: "uploads/test.pdf", paperStatus: "downloaded" });
    await expect(
      service.start(srProject.id, owner, { paperIds: [paper.id], phase: "FULL_TEXT", confirmRescreen: false, clientKey: key() }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Pass stage 1 (TITLE_ABSTRACT) with two independent INCLUDE votes -> auto-opens stage 2 (FULL_TEXT)
    const taRoundId = (await service.start(srProject.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: key() })).roundIds![0]!;
    await service.assign(srProject.id, owner, { roundIds: [taRoundId], reviewerIds: [owner, memberA], mode: "MANUAL", dueAt: null, clientKey: key() });
    const taOwner = await service.detail(srProject.id, owner, taRoundId);
    const taMember = await service.detail(srProject.id, memberA, taRoundId);
    await service.submit(srProject.id, owner, taRoundId, { assignmentId: taOwner.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });
    await service.submit(srProject.id, memberA, taRoundId, { assignmentId: taMember.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "", confirmed: true, clientKey: key() });

    const activeFt = await db.screeningRound.findFirstOrThrow({ where: { projectId: srProject.id, paperId: paper.id, active: true, phase: "FULL_TEXT" } });
    const ftRoundId = activeFt.id;
    const oView0 = await service.detail(srProject.id, owner, ftRoundId);
    if (!oView0.myAssignmentId) {
      await service.assign(srProject.id, owner, { roundIds: [ftRoundId], reviewerIds: [owner, memberA], mode: "MANUAL", dueAt: null, clientKey: key() });
    }
    const oView = await service.detail(srProject.id, owner, ftRoundId);

    // FULL_TEXT without fullTextReference >= 10 chars is rejected
    await expect(
      service.submit(srProject.id, owner, ftRoundId, {
        assignmentId: oView.myAssignmentId!,
        expectedRevision: 1,
        decision: "INCLUDE",
        exclusionReason: "",
        comment: "",
        scope: "FULL_TEXT",
        fullTextReference: "short",
        confirmed: true,
        clientKey: key(),
      }),
    ).rejects.toBeDefined();

    // Concurrent submits on the same assignment with different clientKeys serialize cleanly under project lock
    // (either 2nd updates revision to 2 while blind, or rejects on stale revision — NEVER duplicate revisions)
    const results = await Promise.allSettled([
      service.submit(srProject.id, owner, ftRoundId, {
        assignmentId: oView.myAssignmentId!,
        expectedRevision: 1,
        decision: "INCLUDE",
        exclusionReason: "",
        comment: "",
        scope: "FULL_TEXT",
        fullTextReference: "PDF page 4, Methods section verified",
        confirmed: true,
        clientKey: key(),
      }),
      service.submit(srProject.id, owner, ftRoundId, {
        assignmentId: oView.myAssignmentId!,
        expectedRevision: 1,
        decision: "EXCLUDE",
        exclusionReason: "Non-RCT",
        comment: "",
        scope: "FULL_TEXT",
        fullTextReference: "PDF page 4, Methods section verified",
        confirmed: true,
        clientKey: key(),
      }),
    ]);
    expect(results.some(r => r.status === "fulfilled")).toBe(true);
    const reviews = await db.screeningReview.findMany({ where: { assignmentId: oView.myAssignmentId! }, orderBy: { revision: "asc" } });
    const revisions = reviews.map(r => r.revision);
    expect(new Set(revisions).size).toBe(revisions.length);
    const assignmentRow = await db.screeningAssignment.findUniqueOrThrow({ where: { id: oView.myAssignmentId! } });
    expect(assignmentRow.revision).toBe(revisions[revisions.length - 1]);

    // Also verify concurrent submits from BOTH reviewers (owner updating + memberA submitting) serialize cleanly
    const mView = await service.detail(srProject.id, memberA, ftRoundId);
    await service.submit(srProject.id, memberA, ftRoundId, {
      assignmentId: mView.myAssignmentId!,
      expectedRevision: 1,
      decision: "INCLUDE",
      exclusionReason: "",
      comment: "",
      scope: "FULL_TEXT",
      fullTextReference: "PDF page 5, Results verified",
      confirmed: true,
      clientKey: key(),
    });
    const ftAfterBoth = await service.detail(srProject.id, owner, ftRoundId);
    expect(["INCLUDED", "CONSENSUS_REQUIRED"]).toContain(ftAfterBoth.status);
  });

  it("reports honest AI reading provenance (abstract vs full_text vs unknown, PDF available vs indexed) without triggering AI on GET", async () => {
    const project = await createProjectFixture({ data: { title: "AI Provenance Project", ownerId: owner, status: "ACTIVE" } });
    const addSpy = vi.mocked(paperAnalysisQueue.add);
    addSpy.mockClear();

    // Case 1: Paper with PDF available on disk/project, but knowledge/analysis only from abstract (not indexed PDF)
    const paperAbstractOnly = await addPaper(project.id, "Abstract Indexed With PDF", {
      paperKind: "article",
      pdfPath: "uploads/study-1.pdf",
      paperStatus: "downloaded",
      aiAnalysis: { summary: "Neutral summary", methods: ["Survey"], findings: ["Finding A"], sourceKind: "abstract" },
    });

    // Case 2: Paper with AI analysis missing sourceKind -> MUST be "unknown" (never defaulted to "abstract")
    const paperUnknown = await addPaper(project.id, "Unknown Source Scope Paper", {
      paperKind: "article",
      aiAnalysis: { summary: "Legacy summary without sourceKind" },
    });

    // Case 3: Paper with PaperDocument ready from uploaded_pdf -> "full_text" & pdfIndexed: true
    const paperFullText = await addPaper(project.id, "Full Text Indexed Paper", {
      paperKind: "article",
      pdfPath: "uploads/study-3.pdf",
      paperStatus: "downloaded",
    });
    await db.paperDocument.create({
      data: {
        paperId: paperFullText.id,
        status: "ready",
        sourceKind: "uploaded_pdf",
        sourceHash: sourceFingerprint(paperFullText),
        indexVersion: RAG_INDEX_VERSION,
        pageCount: 12,
        indexedAt: new Date(),
        warnings: [],
      },
    });

    const res1 = await projectPaperAnalysisService.get(project.id, owner, paperAbstractOnly.id);
    expect(res1.analysisProvenance).toMatchObject({
      analysisSourceScope: "abstract",
      pdfAvailable: true,
      pdfIndexed: false,
      bibliographicKind: "article",
      studyTypeClassified: false,
      findingsOriginNote: "UNCLASSIFIED_SOURCE_STATEMENTS",
    });

    const res2 = await projectPaperAnalysisService.get(project.id, owner, paperUnknown.id);
    expect(res2.analysisProvenance).toMatchObject({
      analysisSourceScope: "unknown",
      pdfAvailable: false,
      pdfIndexed: false,
      studyTypeClassified: false,
    });

    const res3 = await projectPaperAnalysisService.get(project.id, owner, paperFullText.id);
    expect(res3.analysisProvenance).toMatchObject({
      analysisSourceScope: "full_text",
      pdfAvailable: true,
      pdfIndexed: true,
      studyTypeClassified: false,
    });

    // Zero AI jobs enqueued when opening papers
    expect(addSpy).not.toHaveBeenCalled();
  });

  it("atomically switches legacy solo 0/2 rounds via adoptSoloWorkflow in one transaction and filters placeholder research plan objectives", async () => {
    const project = await createProjectFixture({ data: { title: "One-step Solo Recovery", ownerId: owner, status: "ACTIVE" } });
    // Seed placeholder instructional text in ResearchPlan — MUST NOT appear as real objectives
    await db.researchPlan.upsert({
      where: { projectId: project.id },
      create: {
        projectId: project.id,
        problem: "Giới thiệu vấn đề, mục tiêu và hướng nghiên cứu. Không cần một abstract hoàn chỉnh.",
        objectives: ["Nhập mục tiêu nghiên cứu của nhóm", "Đánh giá hiệu quả đọc tài liệu trong dự án"],
        questions: [],
      },
      update: {
        problem: "Giới thiệu vấn đề, mục tiêu và hướng nghiên cứu. Không cần một abstract hoàn chỉnh.",
        objectives: ["Nhập mục tiêu nghiên cứu của nhóm", "Đánh giá hiệu quả đọc tài liệu trong dự án"],
      },
    });

    const paper1 = await addPaper(project.id, "Solo Adopt Study 1");
    const paper2 = await addPaper(project.id, "Solo Adopt Study 2");
    await service.configure(project.id, owner, {
      reviewMode: "INDEPENDENT",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 2,
      expectedVersion: 0,
      consensusPolicy: "UNANIMOUS",
      aiAssisted: false,
      inclusionCriteria: ["Relevant"],
      exclusionCriteria: ["Out of scope"],
      researchQuestions: [],
      clientKey: key(),
    });
    const started = await service.start(project.id, owner, {
      paperIds: [paper1.id, paper2.id],
      phase: "TITLE_ABSTRACT",
      confirmRescreen: false,
      clientKey: key(),
    });
    const [r1, r2] = started.roundIds! as [string, string];

    const v1 = await service.detail(project.id, owner, r1);
    // Placeholder objective is filtered out while real objective is preserved
    expect(v1.settings.researchObjectives).toEqual(["Đánh giá hiệu quả đọc tài liệu trong dự án"]);
    // Deadlocked 0/2 solo round hides claim/submit and offers one-step atomic solo adoption
    expect(v1.canReview).toBe(false);
    expect(v1.canClaim).toBe(false);
    expect(v1.roundRecovery).toMatchObject({
      kind: "UNSUBMITTED_MISMATCH",
      canAdoptSoloWorkflow: true,
      unsubmittedMismatchCount: 2,
    });

    // Execute one-step atomic adoptSoloWorkflow replacing all 2 unsubmitted 0/2 rounds
    const adopted = await service.adoptSoloWorkflow(project.id, owner, r1, {
      expectedVersion: v1.version,
      applyToFutureRounds: true,
      replaceAllUnsubmitted: true,
      clientKey: key(),
    });
    expect(adopted.replacedCount).toBe(2);
    expect(adopted.roundId).not.toBe(r1);
    expect((await service.config(project.id, owner)).settings).toMatchObject({
      reviewMode: "SIMPLE",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 1,
      blindReview: false,
    });

    // Old rounds preserved immutably; new rounds are active SIMPLE ready for direct solo review
    expect((await db.screeningRound.findUniqueOrThrow({ where: { id: r1 } })).active).toBe(false);
    expect((await db.screeningRound.findUniqueOrThrow({ where: { id: r2 } })).active).toBe(false);
    expect(await db.screeningAudit.count({ where: { projectId: project.id, type: "ROUND_REPLACED_MISCONFIGURED" } })).toBe(2);

    const nextV1 = await service.detail(project.id, owner, adopted.roundId);
    expect(nextV1).toMatchObject({ canSoloAutoClaim: true, canReview: true, roundRecovery: null });
    await service.submit(project.id, owner, adopted.roundId, {
      expectedRevision: 1,
      decision: "INCLUDE",
      exclusionReason: "",
      comment: "",
      confirmed: true,
      clientKey: key(),
    });
    expect((await service.detail(project.id, owner, adopted.roundId)).status).toBe("INCLUDED");
  });
});
