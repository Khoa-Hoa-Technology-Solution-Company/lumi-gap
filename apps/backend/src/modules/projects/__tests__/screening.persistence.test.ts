import { projectEvidenceService as evidence } from "../project-evidence.service.js";
import { projectSourcesService as sources } from "../project-sources.service.js";
import { gapsService } from "../../gaps/gaps.service.js";
import { AnalyzeGapSchema } from "../../gaps/dto/gaps.schema.js";
import { libraryAssessmentService as library } from "../library-assessment.service.js";
import { projectAnalysisSetService as sets, validateAnalysisSet } from "../project-analysis-set.service.js";
import { discoverySources } from "../../gaps/project-gap-discovery.js";
import { withWorkspace } from "../workspace-access.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { PDFDocument } from "pdf-lib";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { screeningService as service } from "../screening.service.js";
import { screeningEventHub } from "../screening.events.js";
import { notificationService } from "../../notifications/notification.service.js";
import { screeningAiService as ai, validateScreeningAi } from "../screening-ai.service.js";
import { projectScreeningService as legacy } from "../project-screening.service.js";
import { projectService } from "../project.service.js";
import { projectMentorshipService as consent } from "../project-mentorship.service.js";
import { mentorPresets } from "@trend/shared-types";
import { screeningRouter } from "../screening.routes.js";
import { requireAuth } from "../../../common/middleware/auth.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { tokenService, hashOpaqueToken } from "../../auth/token.service.js";
import type { ScreeningChoice } from "@trend/shared-types";
const mocks = vi.hoisted(() => ({ generate: vi.fn(), queue: { getJob: vi.fn().mockResolvedValue(null), add: vi.fn().mockResolvedValue({}) } }));
vi.mock("../../../infrastructure/queue.js", () => ({ aiJobsQueue: mocks.queue, notificationQueue: mocks.queue, gapsQueue: mocks.queue }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: mocks.generate }));
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ withUserAi: (_id: string, run: () => unknown) => run(), withProjectAi: (_project: string, _id: string, run: () => unknown) => run() }));
const enabled = process.env.SCREENING_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Screening tests require an isolated _test database");
describe.skipIf(!enabled).sequential("collaborative screening on isolated PostgreSQL", () => {
  const db = getPrisma(), page = { page: 1, pageSize: 20, q: "", filter: "ALL" as const };
  let owner: string, member: string, peer: string, outsider: string;
  beforeAll(async () => {
    const users: string[] = [];
    for (const name of ["Owner", "Member", "Peer", "Outsider"]) {
      const u = await db.user.create({ data: { email: `screening-${randomUUID()}@example.org`, fullName: name, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } }); users.push(u.id);
      await db.academicProfile.create({ data: { userId: u.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } });
    }
    [owner, member, peer, outsider] = users as [string, string, string, string];
  });
  afterAll(disconnectPostgres);
  async function historicRound(roundId: string) {
    const row = await db.screeningRound.findUniqueOrThrow({ where: { id: roundId } });
    const { workflowVersion: _, ...settings } = row.settings as Record<string, unknown>;
    await db.screeningRound.update({ where: { id: roundId }, data: { settings: JSON.parse(JSON.stringify(settings)) } });
  }
  async function fixture(options: { v3?: boolean; v4?: boolean; legacy?: boolean; assisted?: boolean; count?: number; reviewers?: string[]; simple?: boolean; consensus?: boolean; unblinded?: boolean } = {}) {
    const p = await createProjectFixture({ data: { title: "Screening fixture", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: (options.simple ? [member] : [member, peer]).map(userId => ({ projectId: p.id, userId })) });
    const paper = await db.paper.create({ data: { title: "Machine learning in universities", abstractText: "A study of university students using machine learning.", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: p.id, paperId: paper.id, addedById: owner, screeningStatus: options.legacy ? "INCLUDED" : "UNDECIDED", inclusionReason: options.legacy ? "Historical decision" : null } });
    await service.configure(p.id, owner, { reviewMode: options.simple ? "SIMPLE" : "INDEPENDENT", blindReview: !options.unblinded && !options.simple, resolutionPolicy: options.consensus ? "CONSENSUS" : "ADJUDICATION", expectedVersion: 0, requiredReviewers: options.simple ? 1 : options.count ?? 2, consensusPolicy: "UNANIMOUS", aiAssisted: options.assisted ?? false, inclusionCriteria: options.assisted ? ["University students"] : [], exclusionCriteria: options.assisted ? ["Non-human studies"] : [], researchQuestions: options.assisted ? ["How is machine learning used?"] : [], clientKey: randomUUID() });
    const started = await service.start(p.id, owner, { paperIds: [paper.id], phase: "TITLE_ABSTRACT", confirmRescreen: Boolean(options.legacy), clientKey: randomUUID() }); const roundId = started.roundIds![0]!;
    // Exercise actual pre-V3 immutable snapshots in the existing compatibility suite.
    if (!options.v3 && !options.v4) {
      await historicRound(roundId);
      if (options.unblinded) {
        const snapshot = await db.screeningRound.findUniqueOrThrow({ where: { id: roundId } });
        await db.screeningRound.update({ where: { id: roundId }, data: { settings: { ...(snapshot.settings as Record<string, unknown>), blindReview: false } as never } });
      }
    }
    else {
      const snapshot = await db.screeningRound.findUniqueOrThrow({ where: { id: roundId } });
      await db.screeningRound.update({ where: { id: roundId }, data: { settings: { ...(snapshot.settings as Record<string, unknown>), workflowVersion: options.v4 ? 4 : 3 } as never } });
    }
    await service.assign(p.id, owner, { roundIds: [roundId], mode: "MANUAL", reviewerIds: options.reviewers ?? (options.simple ? [member] : [owner, member]), dueAt: null, clientKey: randomUUID() });
    return { id: p.id, paperId: paper.id, roundId };
  }
  async function submit(f: Awaited<ReturnType<typeof fixture>>, actor: string, decision: ScreeningChoice, extra = {}) {
    let round = await service.detail(f.id, actor, f.roundId);
    if (!round.myAssignmentId && round.canClaim) { await service.claim(f.id, actor, f.roundId, { clientKey: randomUUID() }); round = await service.detail(f.id, actor, f.roundId); }
    const a = round.assignments.find(a => a.id === round.myAssignmentId)!;
    return service.submit(f.id, actor, f.roundId, { assignmentId: a.id, expectedRevision: a.revision, decision, exclusionReason: decision === "EXCLUDE" ? "Population outside criteria" : "", comment: `private-${actor}`, confirmed: true, clientKey: randomUUID(), ...extra });
  }
  async function finalize(f: Awaited<ReturnType<typeof fixture>>, decision: "INCLUDED" | "EXCLUDED" = "INCLUDED", actor = owner) {
    const view = await service.detail(f.id, actor, f.roundId);
    return service.resolve(f.id, actor, f.roundId, { decision, expectedVersion: view.version, reason: "Verified against the registered eligibility criteria", confirmed: true, clientKey: randomUUID() });
  }
  async function collaborative() {
    const p = await createProjectFixture({ data: { title: "Shared research library", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: p.id, userId: member } });
    await db.screeningSettings.create({ data: { projectId: p.id, reviewMode: "COLLABORATIVE", requiredReviewers: 1, blindReview: false, resolutionPolicy: "ADJUDICATION" } });
    const papers = await Promise.all(["First paper", "Second paper"].map(title => db.paper.create({ data: { title, abstractText: "Actual stored abstract for source verification", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } })));
    await db.projectPaper.createMany({ data: papers.map(paper => ({ projectId: p.id, paperId: paper.id, addedById: owner })) });
    return { id: p.id, paperIds: papers.map(p => p.id), paperId: papers[0]!.id };
  }
  async function assess(f: { id: string; paperId: string }, actor: string, decision: ScreeningChoice, override = {}) {
    const board = await service.board(f.id, actor, page), row = board.items.find(p => p.paperId === f.paperId)!;
    return library.assess(f.id, actor, f.paperId, { roundId: row.round?.id ?? null, expectedRevision: row.round?.myReview?.revision ?? 0, settingsVersion: board.settings.version, decision, exclusionReason: decision === "EXCLUDE" ? "Outside our research question" : "", comment: `opinion-${actor}`, clientKey: randomUUID(), ...override });
  }
  async function conflict() {
    const f = await fixture({ v3: true, reviewers: [member, peer] });
    await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE");
    return f;
  }
  async function discuss(f: Awaited<ReturnType<typeof fixture>>) {
    for (const actor of [member, peer]) await service.comment(f.id, actor, f.roundId, { comment: "We discussed the population against the eligibility criteria", clientKey: randomUUID() });
  }
  async function lecturer(f: Awaited<ReturnType<typeof fixture>>) {
    const user = await db.user.create({ data: { email: `adjudicator-${randomUUID()}@example.org`, fullName: "Lecturer", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: user.id, academicRole: "LECTURER", primaryPosition: "LECTURER", roleVerificationStatus: "VERIFIED", positionStatus: "VERIFIED", supportAvailability: { enabled: true } } });
    await db.project.update({ where: { id: f.id }, data: { mentorshipSummary: "Public research abstract explaining independent screening methodology for our research project", mentorshipNeeds: "Methodological adjudication", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const request = await consent.request(f.id, owner, { mentorUserId: user.id, message: "Please advise our review methodology", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: [...mentorPresets.ADVISOR], expiresAt: null } });
    await consent.accept(f.id, request.id, user.id, "Accepted", request.accessPolicy?.version);
    return { id: user.id, access: await db.mentorAccess.findUniqueOrThrow({ where: { requestId: request.id } }) };
  }
  async function reassess(f: { id: string; roundId: string }, actor: string, decision: "INCLUDE" | "EXCLUDE", extra = {}) {
    const view = await service.detail(f.id, actor, f.roundId);
    return service.reassess(f.id, actor, f.roundId, { expectedRevision: view.assignments.find(a => a.id === view.myAssignmentId)!.revision, decision, reason: "Discussion clarified the source population", exclusionReason: decision === "EXCLUDE" ? "Population outside criteria" : "", comment: "", confirmed: true, clientKey: randomUUID(), ...extra });
  }
  /** A finished or understaffed round is never edited: re-screening always opens a new one. */
  async function rescreen<T extends { id: string; roundId: string }>(f: T, actor = owner): Promise<T> {
    const view = await service.detail(f.id, owner, f.roundId);
    const opened = await service.reopenUnresolved(f.id, actor, f.roundId, { expectedVersion: view.version, reason: "New evidence requires another independent review", clientKey: randomUUID() });
    return { ...f, roundId: opened.roundId! };
  }

  async function automatic(teamSize = 3, proposer = owner) {
    const p = await createProjectFixture({ data: { title: "V5 automatic workflow", ownerId: owner, status: "ACTIVE" } });
    if (teamSize > 1) await db.projectMember.createMany({ data: [member, peer, outsider].slice(0, teamSize - 1).map(userId => ({ projectId: p.id, userId })) });
    if (teamSize === 1) await service.configure(p.id, owner, { reviewMode: "SIMPLE", requiredReviewers: 1, expectedVersion: 0, consensusPolicy: "UNANIMOUS", aiAssisted: false, inclusionCriteria: [], exclusionCriteria: [], researchQuestions: [], stages: ["TITLE_ABSTRACT", "FULL_TEXT"], clientKey: randomUUID() });
    const input = { title: "V6 explicitly claimed source", authors: [], reference: "", clientKey: randomUUID() };
    const imported = await sources.import(p.id, proposer, input);
    const round = (await service.board(p.id, owner, page)).items[0]!.round!;
    // This compatibility suite exercises stored pre-v11 protocols. New defaults/modes have their own suite.
    const { screeningMode: _stageMode, ...legacySettings } = round.settings;
    await db.screeningRound.update({ where: { id: round.id }, data: { settings: { ...legacySettings, workflowVersion: 10 } } });

    for (const actor of teamSize === 1 ? [owner] : teamSize === 2 ? [owner, member] : [member, peer]) await service.claim(p.id, actor, round.id, { clientKey: randomUUID() });
    return { id: p.id, paperId: imported.paperId, roundId: round.id, input };
  }

  it.each<[ScreeningChoice, ScreeningChoice]>([["INCLUDE", "EXCLUDE"], ["EXCLUDE", "INCLUDE"]])("%s/%s opens discussion tasks only for the two disagreeing reviewers", async (a, b) => {
    const f = await automatic(4);
    await submit(f, member, a);
    expect((await service.detail(f.id, owner, f.roundId)).classification).toBeNull();
    expect((await service.workspaceSummary(f.id, member)).pendingDiscussions).toHaveLength(0);
    await submit(f, peer, b);
    await db.screeningAssignment.updateMany({ where: { roundId: f.roundId }, data: { dueAt: new Date(Date.now()-86400000) } });
    for (const actor of [member, peer]) {
      const summary = await service.workspaceSummary(f.id, actor);
      expect(summary.myActiveClaims).toHaveLength(0); expect(summary.expiredClaims).toHaveLength(0);
      expect(summary.pendingDiscussions).toEqual([expect.objectContaining({ roundId: f.roundId, classification: "CONFLICT" })]);
      expect(summary.eligibleQueueCount).toBe(0);
      expect((await service.detail(f.id, actor, f.roundId)).assignments.every(a => a.dueAt === null)).toBe(true);
    }
    expect((await service.workspaceSummary(f.id, outsider)).pendingDiscussions).toHaveLength(0);
    expect((await service.workspaceSummary(f.id, owner)).recentProposals[0]).toMatchObject({ classification: "CONFLICT", reviewProgress: { completed: 2, required: 2 } });
    expect((await service.board(f.id, owner, { ...page, status: "CONFLICT" as never })).total).toBe(1);
    const notices = await db.notification.findMany({ where: { eventKey: { startsWith: `SCREENING:${f.roundId}:CONSENSUS_REQUIRED:` } } });
    expect(notices.map(n => n.userId).sort()).toEqual([member, peer].sort());
  });
  it("refuses an uncertain independent ballot without filling the slot or recording a review", async () => {
    const f = await automatic();
    await expect(submit(f, member, "UNSURE")).rejects.toMatchObject({ statusCode: 400 });
    await submit(f, peer, "INCLUDE");
    await expect(submit(f, member, "UNSURE")).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(1);
    const view = await service.detail(f.id, member, f.roundId);
    expect(view).toMatchObject({ completed: 1, canReview: true, hiddenReviews: true, finalDecision: null });
  });
  // Stored snapshots of every earlier workflow follow the two-reviewer agreement rules, see docs/screening-two-reviewer-consensus.md.
  it.each([undefined, 3, 4, 10, 13])("refuses every retired third-party decision command on a workflow %s snapshot", async workflowVersion => {
    const f = await fixture({ v3: true, reviewers: [member, peer] });
    const { workflowVersion: _, ...settings } = (await db.screeningRound.findUniqueOrThrow({ where: { id: f.roundId } })).settings as Record<string, unknown>;
    await db.screeningRound.update({ where: { id: f.roundId }, data: { settings: { ...settings, ...(workflowVersion ? { workflowVersion } : {}), allowConservativeFullText: true } as never } });
    await db.projectMember.create({ data: { projectId: f.id, userId: outsider } });
    await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE"); await discuss(f);
    const ballots = await db.screeningReview.findMany({ where: { projectId: f.id }, orderBy: { id: "asc" } });
    const view = await service.detail(f.id, member, f.roundId);
    expect(view).toMatchObject({ canRequestAdjudication: false, canAdvanceConservatively: false, canFinalize: false, canReopenOwn: false, finalizerAssigned: false });
    const base = () => ({ expectedVersion: view.version, reason: "Attempt to decide in place of the reviewers", confirmed: true as const, clientKey: randomUUID() });
    for (const actor of [owner, member, outsider]) {
      await expect(service.requestAdjudication(f.id, actor, f.roundId, { expectedVersion: view.version, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
      for (const decision of ["INCLUDED", "EXCLUDED", "NEEDS_MORE_INFO"] as const)
        await expect(service.resolve(f.id, actor, f.roundId, { ...base(), decision })).rejects.toMatchObject({ statusCode: 409 });
    }
    await expect(service.finalizer(f.id, owner, f.roundId, { ...base(), finalizerId: outsider })).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.unblind(f.id, owner, f.roundId, base())).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.advanceConservatively(f.id, member, f.roundId, base())).rejects.toMatchObject({ statusCode: 409 });
    for (const actor of [owner, member])
      await expect(service.reopen(f.id, actor, f.roundId, { ...base(), assignmentId: view.myAssignmentId! })).rejects.toMatchObject({ statusCode: 409 });
    expect(await service.detail(f.id, member, f.roundId)).toMatchObject({ status: "CONSENSUS_IN_PROGRESS", version: view.version, finalDecision: null });
    expect(await db.screeningReview.findMany({ where: { projectId: f.id }, orderBy: { id: "asc" } })).toEqual(ballots);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
    expect(await db.screeningAdjudicationCase.count({ where: { roundId: f.roundId } })).toBe(0);
    expect(await db.screeningRound.count({ where: { projectId: f.id } })).toBe(1);
  });
  it("a departed reviewer keeps their ballot, nobody consents for them and only the owner can open a recovery round", async () => {
    const f = await automatic(4); await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE"); await discuss(f);
    await projectService.leaveProject(f.id, member);
    expect((await service.workspaceSummary(f.id, peer)).pendingDiscussions).toEqual([expect.objectContaining({ roundId: f.roundId })]);
    const view = await service.detail(f.id, peer, f.roundId);
    await expect(service.proposeAgreement(f.id, peer, f.roundId, { expectedVersion: view.version, decision: "CLOSED_UNRESOLVED", reason: "The other reviewer has left the project", reviewIds: view.reviews.map(r => r.id), retrieveFullText: false, confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
    await expect(rescreen(f, peer)).rejects.toMatchObject({ statusCode: 403 });
    const next = await rescreen(f);
    expect(next.roundId).not.toBe(f.roundId);
    expect(await db.screeningAssignment.count({ where: { roundId: f.roundId } })).toBe(2);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
    expect(await db.screeningFinalDecision.count({ where: { projectId: f.id } })).toBe(0);
  });
  it("an accepted lecturer receives no packet, task, discussion or vote when reviewers disagree", async () => {
    const f = await automatic(); const mentor = await lecturer(f);
    await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE"); await discuss(f);
    const view = await service.detail(f.id, member, f.roundId);
    expect(await service.adjudicationTasks(f.id, mentor.id)).toEqual([]);
    await expect(service.adjudication(f.id, mentor.id, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.detail(f.id, mentor.id, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.history(f.id, mentor.id, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.board(f.id, mentor.id, page)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.comment(f.id, mentor.id, f.roundId, { comment: "Please clarify the population criterion", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.comment(f.id, peer, f.roundId, { comment: "Please clarify the population criterion", shareWithAdjudicator: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.resolve(f.id, mentor.id, f.roundId, { decision: "INCLUDED", expectedVersion: view.version, reason: "Attempt to decide as an external lecturer", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.projectMember.count({ where: { projectId: f.id, userId: mentor.id } })).toBe(0);
    expect(await db.mentorResourceShare.count({ where: { projectId: f.id } })).toBe(0);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
  });
  it("V6 adds a paper and two non-proposers claim without Owner setup, with idempotent import", async () => {
    const f = await automatic();
    const row = await service.detail(f.id, owner, f.roundId);
    expect(row.settings).toMatchObject({ workflowVersion: 10, reviewMode: "INDEPENDENT", blindReview: true, requiredReviewers: 2, stages: ["TITLE_ABSTRACT"] });
    expect(row.assignments.map(a => a.reviewerId).sort()).toEqual([member, peer].sort());
    await sources.import(f.id, owner, f.input);
    expect(await db.screeningRound.count({ where: { projectId: f.id } })).toBe(1);
    await submit(f, member, "INCLUDE");
    const blinded = await service.detail(f.id, peer, f.roundId);
    expect(blinded.hiddenReviews).toBe(true); expect(blinded.reviews).toHaveLength(0);
    expect(JSON.stringify(await service.analytics(f.id, peer))).not.toContain("private-");
    await submit(f, peer, "INCLUDE");
    expect(await service.detail(f.id, owner, f.roundId)).toMatchObject({ active: true, status: "INCLUDED", extractionReady: true });
    expect(await db.screeningRound.count({ where: { projectId: f.id } })).toBe(1);
    expect(await db.projectPaper.findFirst({ where: { projectId: f.id } })).toMatchObject({ screeningStatus: "INCLUDED" });
    expect((await service.workspaceSummary(f.id, member)).myActiveClaims).toHaveLength(0);
  });
  it("V5 four-person teams still require exactly two assigned reviewers and no Owner or third deciding vote", async () => {
    const f = await automatic(4);
    const view = await service.detail(f.id, owner, f.roundId);
    const reviewers = view.assignments.map(a => a.reviewerId);
    expect((await service.config(f.id, owner)).people).toHaveLength(4);
    expect(reviewers).toHaveLength(2);
    expect(reviewers).not.toContain(owner);
    expect(view).toMatchObject({ assigned: 2, completed: 0, canReview: false, myAssignmentId: null, finalizerAssigned: false });
    for (const actor of [owner, member, peer, outsider]) {
      const personal = await service.detail(f.id, actor, f.roundId);
      expect(personal.canReview).toBe(reviewers.includes(actor));
      if (!reviewers.includes(actor)) await expect(service.submit(f.id, actor, f.roundId, { assignmentId: view.assignments[0]!.id, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "Unauthorized extra ballot", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    }
    for (const actor of reviewers) await submit(f, actor, "EXCLUDE");
    expect(await service.detail(f.id, owner, f.roundId)).toMatchObject({ assigned: 2, completed: 2, status: "EXCLUDED", finalDecision: { source: "CONSENSUS", resolverId: null } });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
  });
  it("V6 two-person default and explicitly configured one-person exception finish without an Owner deciding vote", async () => {
    const pair = await automatic(2, member);
    expect((await service.detail(pair.id, member, pair.roundId)).assignments.map(a => a.reviewerId).sort()).toEqual([owner, member].sort());
    await submit(pair, member, "EXCLUDE"); await submit(pair, owner, "EXCLUDE");
    expect((await service.detail(pair.id, owner, pair.roundId))).toMatchObject({ status: "EXCLUDED", finalDecision: { source: "CONSENSUS", resolverId: null } });
    const solo = await automatic(1);
    await db.projectMember.create({ data: { projectId: solo.id, userId: member } });
    expect((await service.config(solo.id, owner)).settings).toMatchObject({ requiredReviewers: 1, version: 1 });
    expect((await service.detail(solo.id, owner, solo.roundId)).settings).toMatchObject({ reviewMode: "SIMPLE", requiredReviewers: 1 });
    await submit(solo, owner, "EXCLUDE");
    expect((await service.detail(solo.id, owner, solo.roundId))).toMatchObject({ status: "EXCLUDED", canReopenOwn: false, canManage: true });
    const old = await service.detail(solo.id, owner, solo.roundId);
    await service.reopen(solo.id, owner, solo.roundId, { assignmentId: old.myAssignmentId!, expectedVersion: old.version, reason: "Reconsider the source after reading additional material", confirmed: true, clientKey: randomUUID() });
    await submit(solo, owner, "EXCLUDE");
    expect(await db.screeningReview.count({ where: { projectId: solo.id } })).toBe(2);
  });
  it("V8 own ballot revision records agreement automatically after discussion", async () => {
    const f = await automatic(); await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE"); await discuss(f);
    await reassess(f, peer, "INCLUDE");
    const final = await service.detail(f.id, member, f.roundId);
    expect(final.finalDecision).toMatchObject({ source: "CONSENSUS", decision: "INCLUDED", resolverId: null });
    expect(final.resolutionType).toBe("CONSENSUS_AFTER_DISCUSSION");
    expect(final.reviewHistory).toHaveLength(3);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(1);
  });
  it.each(["INCLUDED", "EXCLUDED", "NEEDS_MORE_INFO"] as const)("V8 disallows a common %s proposal and confirmations while preserving individual reviews", async decision => {
    const f = await automatic(); await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE"); await discuss(f);
    const view = await service.detail(f.id, member, f.roundId);
    await expect(service.proposeAgreement(f.id, member, f.roundId, { expectedVersion: view.version, decision, sourceMaterial: "Current stage abstract and eligibility criteria", reason: "Keep for full text to verify the disputed population", retrieveFullText: false, confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.confirmAgreement(f.id, peer, f.roundId, { expectedVersion: view.version, proposalId: randomUUID(), confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect((await service.detail(f.id, member, f.roundId))).toMatchObject({ status: "CONSENSUS_IN_PROGRESS", agreement: null, canProposeAgreement: false, finalDecision: null });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
    expect(await db.screeningAudit.count({ where: { roundId: f.roundId, type: "AGREEMENT_PROPOSED" } })).toBe(0);
  });
  it("V5 begin is a write action, preserves legacy data and never self-claims a third review", async () => {
    const p = await createProjectFixture({ data: { title: "Existing library", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [member, peer].map(userId => ({ projectId: p.id, userId })) });
    const paper = await db.paper.create({ data: { title: "Historically included", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await db.projectPaper.create({ data: { projectId: p.id, paperId: paper.id, addedById: owner, screeningStatus: "INCLUDED", inclusionReason: "Earlier assessment" } });
    expect((await service.board(p.id, member, page)).items[0]?.round).toBeNull();
    await expect(service.begin(p.id, member, paper.id, { confirmRescreen: false, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await service.begin(p.id, member, paper.id, { confirmRescreen: true, clientKey: randomUUID() });
    expect((await service.rounds(p.id, owner, paper.id)).legacy).toBeTruthy();
    expect(await db.screeningRound.count({ where: { projectId: p.id } })).toBe(1);
    await service.begin(p.id, peer, paper.id, { confirmRescreen: true, clientKey: randomUUID() });
    expect(await db.screeningAssignment.count({ where: { projectId: p.id } })).toBe(0);
  });
  it("V5 both catalog add and manual import initialize the same workflow", async () => {
    const p = await createProjectFixture({ data: { title: "Catalog workflow", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: p.id, userId: member } });
    const paper = await db.paper.create({ data: { title: "Catalog source", publicationYear: 2025, primaryProvider: "user", dataStatus: "active" } });
    await projectService.addPaperToProject(p.id, paper.id, owner, "Source matches our question");
    expect((await service.board(p.id, member, page)).items[0]!.round).toMatchObject({ assigned: 0, status: "NOT_REVIEWED" });
  });


  it("V5 preserves Evidence Matrix entries, keeps them accepted during re-screening and returns them for review once the paper is excluded", async () => {
    const f = await automatic(); await submit(f, member, "INCLUDE"); await submit(f, peer, "INCLUDE");
    const content = { claim: "A human-recorded finding", quotation: "", locator: "Results section", context: "University students", methodology: "Qualitative", population: "Students", results: "Observed outcome", limitations: "Small sample", themes: [] };
    const item = await evidence.create(f.id, member, { ...content, paperId: f.paperId, origin: "HUMAN", clientKey: randomUUID() });
    const accepted = await evidence.review(f.id, member, item.id, { expectedVersion: item.version, state: "ACCEPTED", sourceConfirmed: true, rationale: "Verified against the actual full text" });
    const next = await rescreen(f);
    expect(await db.projectEvidenceItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ reviewState: "ACCEPTED", version: accepted.version });
    await submit(next, member, "EXCLUDE"); await submit(next, peer, "EXCLUDE");
    const kept = await db.projectEvidenceItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(kept).toMatchObject({ claim: content.claim, reviewState: "PENDING", version: accepted.version + 1 });
    const listed = await evidence.list(f.id, member, { page: 1, pageSize: 20, q: "" });
    expect(listed.items[0]?.sourceNeedsReview).toBe(true);
    expect((await evidence.history(f.id, member, item.id)).some(r => (r.snapshot as { reviewState?: string }).reviewState === "ACCEPTED")).toBe(true);
  });

  it("V4 enforces the exact reviewer cohort and keeps independent choices hidden until completion", async () => {
    const f = await fixture({ v4: true, unblinded: true, reviewers: [member, peer] });
    await expect(service.assign(f.id, owner, { roundIds: [f.roundId], mode: "MANUAL", reviewerIds: [owner, member, peer], dueAt: null, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    await submit(f, peer, "EXCLUDE");
    for (const actor of [owner, member]) {
      const view = await service.detail(f.id, actor, f.roundId);
      expect(view.hiddenReviews).toBe(true); expect(view.reviews).toHaveLength(0);
      expect(JSON.stringify(await service.history(f.id, actor, f.roundId))).not.toContain(`private-${peer}`);
    }
    const row = await service.detail(f.id, owner, f.roundId);
    await expect(service.unblind(f.id, owner, f.roundId, { expectedVersion: row.version, reason: "Owner attempts early exposure of the other vote", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.comment(f.id, member, f.roundId, { comment: "Cannot discuss unseen choices", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await submit(f, member, "INCLUDE");
    expect((await service.detail(f.id, member, f.roundId)).reviews).toHaveLength(2);
  });
  it("lets a reviewer revise only their own unpublished vote without compromising independence", async () => {
    const f = await fixture({ v4: true, reviewers: [member, peer] });
    await submit(f, member, "INCLUDE");
    const view = await service.detail(f.id, member, f.roundId), own = view.assignments.find(a => a.id === view.myAssignmentId)!;
    await expect(service.submit(f.id, peer, f.roundId, { assignmentId: own.id, expectedRevision: own.revision, decision: "EXCLUDE", exclusionReason: "Population outside criteria", comment: "Overwrite another reviewer", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    await submit(f, member, "EXCLUDE");
    expect((await service.detail(f.id, member, f.roundId)).myReview).toMatchObject({ decision: "EXCLUDE", revision: own.revision + 1 });
    expect((await service.detail(f.id, peer, f.roundId)).reviews).toHaveLength(0);
    await submit(f, peer, "EXCLUDE");
    expect((await service.detail(f.id, owner, f.roundId))).toMatchObject({ independenceCompromised: false, status: "EXCLUDED" });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
  });
  it("closes ordinary reviewer intake during discussion and after agreement", async () => {
    const f = await conflict();
    const assign = () => service.assign(f.id, owner, { roundIds: [f.roundId], mode: "MANUAL" as const, reviewerIds: [owner, member, peer], dueAt: null, clientKey: randomUUID() });
    await expect(assign()).rejects.toMatchObject({ statusCode: 409 });
    await reassess(f, member, "INCLUDE", { reason: "Recheck my opinion with more evidence" });
    await expect(assign()).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.claim(f.id, owner, f.roundId, { clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await reassess(f, peer, "INCLUDE");
    expect((await service.detail(f.id, owner, f.roundId)).status).toBe("INCLUDED");
    await expect(assign()).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.screeningAssignment.count({ where: { roundId: f.roundId } })).toBe(2);
  });
  it("rejects configuration of three ordinary reviewers even under CONSENSUS protocol", async () => {
    await expect(fixture({ v4: true, consensus: true, count: 3, reviewers: [owner, member, peer] })).rejects.toThrow();
  });
  it("accepts no ballot revision or closure proposal after project completion", async () => {
    const f = await conflict(), view = await service.detail(f.id, member, f.roundId);
    await db.project.update({ where: { id: f.id }, data: { status: "COMPLETED" } });
    await expect(reassess(f, member, "EXCLUDE")).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.proposeAgreement(f.id, member, f.roundId, { expectedVersion: view.version, decision: "CLOSED_UNRESOLVED", reason: "We interpret the population criterion differently", reviewIds: view.reviews.map(r => r.id), retrieveFullText: false, confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(0);
  });
  it("advances an agreed title decision to full text without treating it as final extraction approval", async () => {
    const f = await fixture({ v4: true, reviewers: [member, peer] });
    const snapshot = await db.screeningRound.findUniqueOrThrow({ where: { id: f.roundId } });
    await db.screeningRound.update({ where: { id: f.roundId }, data: { settings: { ...(snapshot.settings as Record<string, unknown>), stages: ["TITLE_ABSTRACT", "FULL_TEXT"] } as never } });
    await submit(f, member, "INCLUDE"); await submit(f, peer, "EXCLUDE");
    await reassess(f, peer, "INCLUDE");
    const title = await service.detail(f.id, owner, f.roundId);
    expect(title).toMatchObject({ active: false, extractionReady: false, status: "INCLUDED" });
    const fullText = await db.screeningRound.findFirstOrThrow({ where: { projectId: f.id, paperId: f.paperId, active: true } });
    expect(fullText.phase).toBe("FULL_TEXT");
    expect((await service.detail(f.id, owner, fullText.id))).toMatchObject({ assigned: 2, completed: 0, extractionReady: false });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
  });
  it("V3 prioritizes non-proposers on automatic assignment and falls back for two-person teams", async () => {
    const f = await fixture({ v3: true });
    const imported = await sources.import(f.id, owner, { title: "Unassigned source", authors: [], reference: "", clientKey: randomUUID() });
    const id = (await service.board(f.id, owner, page)).items.find(p => p.paperId === imported.paperId)!.round!.id;
    await service.assign(f.id, owner, { roundIds: [id], mode: "AUTO", reviewerIds: [], dueAt: null, clientKey: randomUUID() });
    expect((await service.detail(f.id, owner, id)).assignments.map(a => a.reviewerId).sort()).toEqual([member, peer].sort());
    await projectService.leaveProject(f.id, peer);
    await service.assign(f.id, owner, { roundIds: [id], mode: "AUTO", reviewerIds: [], dueAt: null, clientKey: randomUUID() });
    expect((await service.detail(f.id, owner, id)).assignments.map(a => a.reviewerId).sort()).toEqual([member, owner].sort());
  });
  it.each(["INCLUDE", "EXCLUDE"] as const)("rejects an extra ordinary reviewer before %s is submitted", async () => {
    const f = await fixture({ v3: true });
    await expect(service.assign(f.id, owner, { roundIds: [f.roundId], mode: "MANUAL", reviewerIds: [owner, member, peer], dueAt: null, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.screeningAssignment.count({ where: { roundId: f.roundId, active: true } })).toBe(2);
  });
  it("V3 advances unanimous title screening to assigned full-text review without granting extraction", async () => {
    const f = await fixture({ v3: true });
    const row = await db.screeningRound.findUniqueOrThrow({ where: { id: f.roundId } });
    await db.screeningRound.update({ where: { id: row.id }, data: { settings: { ...(row.settings as object), stages: ["TITLE_ABSTRACT", "FULL_TEXT"] } } });
    await submit(f, owner, "INCLUDE"); await submit(f, member, "INCLUDE");
    const old = await service.detail(f.id, owner, f.roundId);
    expect(old).toMatchObject({ active: false, status: "INCLUDED", extractionReady: false });
    const next = await db.screeningRound.findFirstOrThrow({ where: { projectId: f.id, paperId: f.paperId, active: true } });
    expect(next.phase).toBe("FULL_TEXT");
    expect((await service.detail(f.id, owner, next.id)).assignments).toHaveLength(2);
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } } })).screeningStatus).not.toBe("INCLUDED");
    await expect(submit({ ...f, roundId: next.id }, owner, "INCLUDE")).rejects.toMatchObject({ statusCode: 400 });
  });
  it("seals actual research question text and reading scope in immutable review versions", async () => {
    const f = await collaborative(), questionId = randomUUID();
    await db.researchPlan.upsert({ where: { projectId: f.id }, create: { projectId: f.id, questions: [{ id: questionId, text: "How does the intervention support learning?" }] }, update: { questions: [{ id: questionId, text: "How does the intervention support learning?" }] } });
    const first = await assess(f, owner, "INCLUDE", { researchQuestionIds: [questionId], scope: "TITLE_ABSTRACT" });
    const v1 = await service.detail(f.id, owner, first.roundId!);
    expect(v1.myReview).toMatchObject({ scope: "TITLE_ABSTRACT", fullTextReference: null, researchQuestions: [{ id: questionId, text: "How does the intervention support learning?" }] });
    await expect(assess(f, owner, "INCLUDE", { scope: "FULL_TEXT" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(assess(f, owner, "INCLUDE", { researchQuestionIds: [randomUUID()] })).rejects.toMatchObject({ statusCode: 409 });
    await assess(f, owner, "INCLUDE", { scope: "FULL_TEXT", fullTextReference: "Team read the licensed institutional PDF, pages 1–12", researchQuestionIds: [questionId] });
    await db.researchPlan.update({ where: { projectId: f.id }, data: { questions: [] } });
    const history = await service.history(f.id, owner, first.roundId!, 1, "HISTORY");
    expect(JSON.stringify(history)).toContain("How does the intervention support learning?");
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2);
    await expect(db.screeningReview.update({ where: { id: v1.myReview!.id }, data: { scope: "FULL_TEXT", fullTextReference: "Overwrite historic reading claim" } })).rejects.toThrow();
  });
  it("allows a sole researcher to select background, reopen it and preserve extracted evidence", async () => {
    const p = await createProjectFixture({ data: { title: "Sole researcher", ownerId: owner, status: "ACTIVE" } });
    await db.screeningSettings.create({ data: { projectId: p.id, reviewMode: "COLLABORATIVE", requiredReviewers: 1, blindReview: false, resolutionPolicy: "ADJUDICATION" } });
    const imported = await sources.import(p.id, owner, { title: "A useful background method", publicationYear: 2025, authors: ["A Researcher"], reference: "", clientKey: randomUUID() });
    const f = { id: p.id, paperId: imported.paperId };
    const a = await assess(f, owner, "INCLUDE");
    let view = await service.detail(f.id, owner, a.roundId!);
    expect(view.finalDecision).toBeNull(); expect(view.completed).toBe(1);
    await service.resolve(f.id, owner, view.id, { decision: "BACKGROUND", expectedVersion: view.version, reason: "Useful context but not an eligible primary study", confirmed: true, clientKey: randomUUID() });
    view = await service.detail(f.id, owner, view.id);
    expect(view.finalDecision?.decision).toBe("BACKGROUND"); expect(view.canReview).toBe(false);
    expect((await service.board(f.id, owner, { ...page, status: "BACKGROUND" })).total).toBe(1);
    expect((await service.analytics(f.id, owner)).distribution.BACKGROUND).toBe(1);
    await expect(assess(f, owner, "INCLUDE")).rejects.toMatchObject({ statusCode: 409 });
    await library.defer(f.id, owner, view.id, { expectedVersion: view.version, reason: "Reconsider for detailed evidence extraction", confirmed: true, clientKey: randomUUID() });
    view = await service.detail(f.id, owner, view.id);
    await service.resolve(f.id, owner, view.id, { decision: "INCLUDED", expectedVersion: view.version, reason: "The method meets our updated eligibility criteria", confirmed: true, clientKey: randomUUID() });
    const content = { claim: "Reported observation", quotation: "", locator: "Methods section", context: "Study context", methodology: "Qualitative", population: "University students", results: "Reported finding", limitations: "Small sample", themes: ["Learning"] };
    const item = await evidence.create(f.id, owner, { ...content, paperId: f.paperId, origin: "HUMAN", clientKey: randomUUID() });
    view = await service.detail(f.id, owner, view.id);
    await library.defer(f.id, owner, view.id, { expectedVersion: view.version, reason: "Review newly identified limitations in the evidence", confirmed: true, clientKey: randomUUID() });
    expect(await db.projectEvidenceItem.findUnique({ where: { id: item.id } })).toMatchObject({ claim: content.claim });
    expect(await db.screeningFinalDecision.count({ where: { roundId: view.id } })).toBe(2);
    expect((await service.rounds(f.id, owner, f.paperId)).legacy).toBeNull();
  });
  it("enforces configured title/full-text stages before official analysis and verifies full-text review context", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE"); await submit(f, member, "INCLUDE");
    // Use an explicit DTO: API-only read metadata is never submitted as configuration.
    const config = await service.config(f.id, owner);
    await service.configure(f.id, owner, { screeningMode: "TWO_STAGE", reviewMode: "INDEPENDENT", expectedVersion: config.settings.version, requiredReviewers: 2, consensusPolicy: "UNANIMOUS", aiAssisted: false, inclusionCriteria: [], exclusionCriteria: [], researchQuestions: [], stages: ["TITLE_ABSTRACT", "FULL_TEXT"], clientKey: randomUUID() });
    const second = await sources.import(f.id, member, { title: "Protocol source", authors: [], reference: "", clientKey: randomUUID() });
    // Imported references start as drafts; analysis sets only accept papers that are active in the catalogue.
    await db.paper.update({ where: { id: second.paperId }, data: { dataStatus: "active" } });
    await expect(service.start(f.id, owner, { paperIds: [second.paperId], phase: "FULL_TEXT", confirmRescreen: false, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    const next = { id: f.id, paperId: second.paperId, roundId: (await service.board(f.id, owner, page)).items.find(p => p.paperId === second.paperId)!.round!.id };
    await service.assign(f.id, owner, { roundIds: [next.roundId], mode: "MANUAL", reviewerIds: [owner, member], dueAt: null, clientKey: randomUUID() });
    await submit(next, owner, "INCLUDE"); await submit(next, member, "INCLUDE");
    expect((await service.detail(next.id, owner, next.roundId)).extractionReady).toBe(false);
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: next.paperId } } })).screeningStatus).not.toBe("INCLUDED");
    await expect(sets.create(f.id, owner, { mode: "OFFICIAL", paperIds: [f.paperId, next.paperId], topic: "Review methods", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    const pdf = await PDFDocument.create(); pdf.addPage();
    await sources.upload(f.id, owner, next.paperId, Buffer.from(await pdf.save()));
    const waiting = await service.detail(f.id, owner, next.roundId);
    expect(waiting.status).toBe("WAITING_FULLTEXT");
    next.roundId = (await service.resumeFullText(f.id, owner, next.roundId, { expectedVersion: waiting.version, reason: "Full text source attached and checked", confirmed: true, clientKey: randomUUID() })).roundId!;
    await service.assign(f.id, owner, { roundIds: [next.roundId], mode: "MANUAL", reviewerIds: [owner, member], dueAt: null, clientKey: randomUUID() });
    await expect(submit(next, owner, "INCLUDE", { scope: "TITLE_ABSTRACT" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(submit(next, owner, "INCLUDE")).rejects.toMatchObject({ statusCode: 400 });
    await submit(next, owner, "INCLUDE", { scope: "FULL_TEXT", fullTextReference: "Licensed PDF read through institutional access" });
    await submit(next, member, "INCLUDE", { scope: "FULL_TEXT", fullTextReference: "Institutional full text, methods and results sections" });
    expect((await service.detail(next.id, owner, next.roundId)).extractionReady).toBe(true);
    expect((await sets.create(f.id, owner, { mode: "OFFICIAL", paperIds: [f.paperId, next.paperId], topic: "Review methods", clientKey: randomUUID() })).id).toBeDefined();
  });
  it("searches stored authors/keywords and pages discussion separately from assessment history", async () => {
    const f = await collaborative();
    await db.paperAuthor.create({ data: { paperId: f.paperId, displayName: "Unique Nguyen Author", position: 1 } });
    await db.paperKeyword.create({ data: { paperId: f.paperId, keywordName: "Rare-methodology-keyword", position: 1 } });
    expect((await service.board(f.id, member, { ...page, q: "Nguyen Author" })).items[0]?.authors).toEqual(["Unique Nguyen Author"]);
    expect((await service.board(f.id, member, { ...page, q: "Rare-methodology" })).total).toBe(1);
    const a = await assess(f, member, "UNSURE");
    await service.comment(f.id, owner, a.roundId!, { comment: "Can we obtain the full text before deciding?", clientKey: randomUUID() });
    const discussion = await service.history(f.id, owner, a.roundId!, 1, "DISCUSSION");
    expect(discussion.total).toBe(1); expect(discussion.items[0]?.actorName).toBe("Owner");
    const history = await service.history(f.id, owner, a.roundId!, 1, "HISTORY");
    expect(history.items.every(item => item.type !== "DISCUSSION")).toBe(true);
  });
  it("notifies only the other reviewer of new clarification messages, idempotently and with a scoped read receipt", async () => {
    const f = await fixture({ v4: true, reviewers: [member, peer] });
    await submit(f, member, "INCLUDE");
    const input = { comment: "Please verify the original source before deciding", clientKey: randomUUID() };
    await expect(service.comment(f.id, member, f.roundId, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.notification.count({ where: { targetUuid: f.id, type: "SCREENING_DISCUSSION_MESSAGE" } })).toBe(0);
    await submit(f, peer, "EXCLUDE");
    await Promise.all([service.comment(f.id, member, f.roundId, input), service.comment(f.id, member, f.roundId, input)]);
    const notices = await db.notification.findMany({ where: { targetUuid: f.id, type: "SCREENING_DISCUSSION_MESSAGE" } });
    expect(notices).toHaveLength(1); expect(notices[0]!.userId).toBe(peer); expect(notices[0]!.isRead).toBe(false);
    const message = await db.screeningAudit.findFirstOrThrow({ where: { roundId: f.roundId, clientKey: input.clientKey } });
    expect(notices[0]!.emailPayload).toEqual({ screeningRoundId: f.roundId, screeningMessageId: message.id });
    expect(notices[0]!.message).not.toContain(input.comment);
    const projected = (await notificationService.list(peer, "student")).find(row => row.id === notices[0]!.id)!;
    expect(projected).toMatchObject({ paperId: f.paperId, screeningRoundId: f.roundId, screeningMessageId: message.id });
    expect(await notificationService.markAsRead(notices[0]!.id, owner)).toBeNull();
    expect((await db.notification.findUniqueOrThrow({ where: { id: notices[0]!.id } })).isRead).toBe(false);
    await notificationService.markAsRead(notices[0]!.id, peer);
    await service.comment(f.id, peer, f.roundId, { ...input, clientKey: randomUUID() });
    expect(await db.notification.count({ where: { userId: member, targetUuid: f.id, type: "SCREENING_DISCUSSION_MESSAGE", isRead: false } })).toBe(1);
    await db.projectMember.updateMany({ where: { projectId: f.id, userId: peer }, data: { status: "REMOVED" } });
    await service.comment(f.id, member, f.roundId, { ...input, clientKey: randomUUID() });
    expect(await db.notification.count({ where: { userId: peer, targetUuid: f.id, type: "SCREENING_DISCUSSION_MESSAGE" } })).toBe(1);
  });
  it("publishes content-free discussion invalidations after commit and does not republish idempotent retries", async () => {
    const f = await collaborative(), assessment = await assess(f, member, "UNSURE");
    const roundId = assessment.roundId!;
    const observed: Array<Promise<{ count: number; keys: string[] }>> = [];
    const leave = screeningEventHub.subscribe(roundId, event => {
      observed.push(db.screeningAudit.count({ where: { roundId, type: "DISCUSSION" } }).then(count => ({ count, keys: Object.keys(event).sort() })));
    });
    try {
      const input = { comment: "Check the full text population", clientKey: randomUUID() };
      await service.comment(f.id, owner, roundId, input);
      expect(await Promise.all(observed)).toEqual([{ count: 1, keys: ["occurredAt", "projectId", "roundId", "type"] }]);
      await service.comment(f.id, owner, roundId, input); expect(observed).toHaveLength(1);
      await expect(service.comment(f.id, outsider, roundId, { ...input, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
      expect(observed).toHaveLength(1);
    } finally { leave(); }
  });
  it("accepts the first opinion on a preassigned collaborative round and returns the actual revision", async () => {
    const f = await collaborative();
    const started = await service.start(f.id, owner, { paperIds: [f.paperId], phase: "TITLE_ABSTRACT", confirmRescreen: false, clientKey: randomUUID() });
    const roundId = started.roundIds![0]!;
    await service.assign(f.id, owner, { roundIds: [roundId], mode: "MANUAL", reviewerIds: [member], dueAt: null, clientKey: randomUUID() });
    const first = await assess(f, member, "INCLUDE", { expectedRevision: 1 });
    expect(first).toMatchObject({ roundId, revision: 1 });
    const second = await assess(f, member, "UNSURE");
    expect(second).toMatchObject({ roundId, revision: 2 });
    const assignment = await db.screeningAssignment.findUniqueOrThrow({ where: { roundId_reviewerId: { roundId, reviewerId: member } } });
    expect((await db.screeningReview.findMany({ where: { assignmentId: assignment.id }, orderBy: { revision: "asc" } })).map(r => r.revision)).toEqual([1, 2]);
  });
  it("preserves explicit collaborative rules and two conflicting opinions and all own revisions", async () => {
    const f = await collaborative();
    expect((await service.config(f.id, owner)).settings.reviewMode).toBe("COLLABORATIVE");
    await assess(f, owner, "INCLUDE"); const second = await assess(f, member, "EXCLUDE");
    const before = await service.detail(f.id, member, second.roundId!);
    expect(before.status).toBe("NEEDS_RESOLUTION"); expect(before.hiddenReviews).toBe(false); expect(before.reviews).toHaveLength(2); expect(before.finalDecision).toBeNull();
    await assess(f, member, "INCLUDE");
    const after = await service.detail(f.id, owner, second.roundId!);
    expect(after.status).toBe("AWAITING_FINALIZATION"); expect(after.myReview?.revision).toBe(1);
    expect(after.reviews.find(r => r.reviewerId === member)?.revision).toBe(2);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
    await expect(assess(f, member, "EXCLUDE", { expectedRevision: 1 })).rejects.toMatchObject({ statusCode: 409 });
    await expect(assess(f, outsider, "INCLUDE")).rejects.toMatchObject({ statusCode: 404 });
  });
  it("allows brief personal opinions, enforces finalizer rights and serializes conflicting decisions", async () => {
    const f = await collaborative(); const a = await assess(f, owner, "INCLUDE"); await assess(f, member, "EXCLUDE");
    await expect(assess(f, member, "EXCLUDE", { exclusionReason: "" })).resolves.toBeDefined();
    const row = await service.detail(f.id, owner, a.roundId!);
    const input = { expectedVersion: row.version, decision: "INCLUDED" as const, reason: "Selected based on the stated methodological relevance", confirmed: true as const, clientKey: randomUUID() };
    await expect(service.resolve(f.id, member, row.id, input)).rejects.toMatchObject({ statusCode: 403 });
    const results = await Promise.allSettled([service.resolve(f.id, owner, row.id, input), service.resolve(f.id, owner, row.id, { ...input, decision: "EXCLUDED", clientKey: randomUUID() })]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.screeningFinalDecision.count({ where: { roundId: row.id } })).toBe(1);
    await expect(assess(f, member, "INCLUDE")).rejects.toMatchObject({ statusCode: 409 });
    const final = await service.detail(f.id, owner, row.id);
    await library.defer(f.id, owner, row.id, { expectedVersion: final.version, reason: "More evidence is required before selecting this source", confirmed: true, clientKey: randomUUID() });
    expect((await service.detail(f.id, owner, row.id)).finalDecision).toBeNull();
    expect(await db.screeningFinalDecision.count({ where: { roundId: row.id } })).toBe(1);
    await assess(f, member, "UNSURE");
  });
  it("does not bypass independent protocols or leak their reviews through draft snapshots", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE");
    await expect(library.assess(f.id, member, f.paperId, { roundId: f.roundId, expectedRevision: 1, settingsVersion: 1, decision: "INCLUDE", exclusionReason: "", comment: "", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    const second = await db.paper.create({ data: { title: "Another source", publicationYear: 2025, dataStatus: "active", primaryProvider: "user" } });
    await db.projectPaper.create({ data: { projectId: f.id, paperId: second.id, addedById: owner } });
    const result = await sets.create(f.id, member, { paperIds: [f.paperId, second.id], mode: "DRAFT", topic: "Research methods", clientKey: randomUUID() });
    expect(JSON.stringify(await sets.get(f.id, member, result.id!))).not.toContain(`private-${owner}`);
    await expect(library.defer(f.id, owner, f.roundId, { expectedVersion: (await service.detail(f.id, owner, f.roundId)).version, reason: "Attempt to bypass mandatory independent review", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("freezes draft snapshots without changing decisions and uses exact sources in discovery", async () => {
    const f = await collaborative(); const before = await db.projectPaper.findMany({ where: { projectId: f.id } });
    const input = { paperIds: f.paperIds, mode: "DRAFT" as const, topic: "Research methods", clientKey: randomUUID() };
    const created = await sets.create(f.id, member, input);
    expect((await sets.create(f.id, member, input)).id).toBe(created.id);
    const snapshot = await sets.get(f.id, owner, created.id!);
    expect(snapshot.mode).toBe("DRAFT"); expect(snapshot.sources).toHaveLength(2); expect(snapshot.hash).toHaveLength(64);
    expect(await db.projectPaper.findMany({ where: { projectId: f.id } })).toEqual(before);
    const sources = await withWorkspace(f.id, owner, {}, c => discoverySources(c, f.paperIds, snapshot.id));
    expect(sources.map(s => s.id).sort()).toEqual([...f.paperIds].sort());
    await expect(withWorkspace(f.id, owner, {}, c => discoverySources(c, f.paperIds))).rejects.toMatchObject({ statusCode: 409 });
    await expect(withWorkspace(f.id, owner, {}, c => validateAnalysisSet(c, snapshot.id, [f.paperId]))).rejects.toMatchObject({ statusCode: 409 });
    const revision = await db.projectWorkspaceRevision.findFirstOrThrow({ where: { entityId: snapshot.id, entityKind: "ANALYSIS_SET" } });
    await expect(db.projectWorkspaceRevision.update({ where: { id: revision.id }, data: { snapshot: {} } })).rejects.toThrow();
    await expect(db.projectWorkspaceRevision.delete({ where: { id: revision.id } })).rejects.toThrow();
    await db.paper.update({ where: { id: f.paperId }, data: { abstractText: "Changed source text" } });
    await expect(withWorkspace(f.id, owner, {}, c => validateAnalysisSet(c, snapshot.id, f.paperIds))).rejects.toMatchObject({ statusCode: 409 });
    expect(await sets.get(f.id, owner, snapshot.id)).toEqual(snapshot);
  });
  it("queues the exact draft set through the real gaps API and records mode, hash and credit charge", async () => {
    const f = await collaborative();
    await db.user.update({ where: { id: member }, data: { credits: 1000 } });
    const result = await sets.create(f.id, member, { paperIds: f.paperIds, mode: "DRAFT", topic: "Research methods", clientKey: randomUUID() });
    const dto = AnalyzeGapSchema.parse({ projectId: f.id, projectDiscovery: true, analysisSetId: result.id!, selectedPaperIds: f.paperIds, topic: "Research methods", evidenceMode: "selected" });
    await expect(gapsService.enqueue(member, { ...dto, topic: "Different configuration" })).rejects.toMatchObject({ statusCode: 409 });
    const analysisId = await gapsService.enqueue(member, dto);
    const run = await gapsService.getAnalysis(member, analysisId);
    expect(run.analysisSetId).toBe(result.id); expect(run.analysisMode).toBe("DRAFT"); expect(run.selectedPaperIds.sort()).toEqual([...f.paperIds].sort());
    expect(mocks.queue.add).toHaveBeenCalledWith("gap-analysis", { analysisId }, { jobId: analysisId });
    const packet = await db.projectWorkspaceRevision.findFirstOrThrow({ where: { entityKind: "GAP_ANALYSIS_INPUT", entityId: analysisId, version: 1 } });
    expect(packet.snapshot).toMatchObject({ analysisSetId: result.id, analysisMode: "DRAFT", analysisSetHash: (await sets.get(f.id, owner, result.id!)).hash });
    expect((await db.user.findUniqueOrThrow({ where: { id: member } })).credits).toBeLessThan(1000);
    expect(await db.screeningFinalDecision.count({ where: { projectId: f.id } })).toBe(0);
  });
  it("requires actual explicit selected finals for official sets and isolates projects", async () => {
    const f = await collaborative(), other = await collaborative();
    const input = { paperIds: f.paperIds, mode: "OFFICIAL" as const, topic: "Research methods", clientKey: randomUUID() };
    await expect(sets.create(f.id, member, input)).rejects.toMatchObject({ statusCode: 403 });
    await db.projectPaper.updateMany({ where: { projectId: f.id }, data: { screeningStatus: "INCLUDED" } });
    await expect(sets.create(f.id, owner, input)).rejects.toMatchObject({ statusCode: 409 });
    for (const paperId of f.paperIds) { const a = await assess({ ...f, paperId }, owner, "INCLUDE"); await finalize({ id: f.id, paperId, roundId: a.roundId! }); }
    const created = await sets.create(f.id, owner, input), snapshot = await sets.get(f.id, member, created.id!);
    expect(snapshot.confirmedById).toBe(owner); expect(snapshot.sources.every(s => s.finalDecisionId)).toBe(true);
    await expect(sets.get(other.id, owner, snapshot.id)).rejects.toMatchObject({ statusCode: 404 });
    await db.projectPaper.create({ data: { projectId: other.id, paperId: f.paperId, addedById: owner } });
    await assess({ id: other.id, paperId: f.paperId }, member, "EXCLUDE");
    expect((await service.board(f.id, owner, page)).items.find(p => p.paperId === f.paperId)?.round?.status).toBe("INCLUDED");
    const selected = (await service.board(f.id, owner, page)).items.find(p => p.paperId === f.paperId)!.round!;
    await library.defer(f.id, owner, selected.id, { expectedVersion: selected.version, reason: "Reconsider current selection with new evidence", confirmed: true, clientKey: randomUUID() });
    await expect(withWorkspace(f.id, owner, {}, c => validateAnalysisSet(c, snapshot.id, f.paperIds))).rejects.toMatchObject({ statusCode: 409 });
    expect((await sets.get(f.id, owner, snapshot.id)).sources[0]?.finalDecisionId).toBe(snapshot.sources[0]?.finalDecisionId);
  });
  it("supports a two-person Simple Review that concludes on its single reviewer's ballot", async () => {
    const f = await fixture({ simple: true });
    expect(await db.projectMember.count({ where: { projectId: f.id } })).toBe(2);
    expect((await service.board(f.id, owner, page)).progress).toEqual({ total: 1, reviewed: 0, finalized: 0, legacy: 0 });
    await expect(finalize(f)).rejects.toMatchObject({ statusCode: 403 });
    await submit(f, member, "INCLUDE");
    const final = await service.detail(f.id, member, f.roundId);
    expect(final).toMatchObject({ status: "INCLUDED", extractionReady: true, finalDecision: { decision: "INCLUDED", source: "MANUAL", resolverId: member } });
    expect((await service.board(f.id, owner, page)).progress).toEqual({ total: 1, reviewed: 1, finalized: 1, legacy: 0 });
    await expect(service.finalizer(f.id, owner, f.roundId, { expectedVersion: final.version, finalizerId: owner, reason: "Take over a decision that is already recorded", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    for (const actor of [owner, member]) await expect(finalize(f, "EXCLUDED", actor)).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(1);
    const metrics = await service.analytics(f.id, owner);
    expect(metrics.resolved).toBe(0); expect(metrics.reviewedPapers).toBe(1); expect(metrics.finalizedPapers).toBe(1); expect(metrics.kappa.value).toBeNull();
  });
  it("requires real reviewer agreement under consensus policy and never concludes from an uncertain single review", async () => {
    const f = await fixture({ consensus: true }); await submit(f, owner, "INCLUDE"); await submit(f, member, "EXCLUDE");
    expect((await service.detail(f.id, owner, f.roundId)).finalDecision).toBeNull();
    await reassess(f, member, "EXCLUDE");
    expect((await service.detail(f.id, owner, f.roundId)).finalDecision).toBeNull();
    await reassess(f, member, "INCLUDE");
    expect((await service.detail(f.id, owner, f.roundId)).finalDecision).toMatchObject({ source: "CONSENSUS", decision: "INCLUDED", resolverId: null });
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(4);
    const unsure = await fixture({ simple: true }); await submit(unsure, member, "UNSURE");
    await expect(finalize(unsure)).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.screeningFinalDecision.count({ where: { projectId: unsure.id } })).toBe(0);
  });
  it("keeps the same paper isolated across projects and prevents DOI duplicates", async () => {
    const f = await fixture({ simple: true }), other = await fixture({ simple: true });
    const paper = await db.paper.findUniqueOrThrow({ where: { id: f.paperId } });
    await projectService.addPaperToProject(other.id, f.paperId, member, "Addresses our first research question");
    await submit(f, member, "INCLUDE");
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } } })).screeningStatus).toBe("INCLUDED");
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: other.id, paperId: f.paperId } } })).screeningStatus).toBe("UNDECIDED");
    expect((await db.paper.findUniqueOrThrow({ where: { id: f.paperId } })).title).toBe(paper.title);
    const view = await service.board(other.id, member, { ...page, proposerId: member, status: "NOT_REVIEWED" });
    const proposed = view.items.find(p => p.paperId === f.paperId)!; expect(proposed.proposalReason).toContain("research question"); expect(proposed.proposer?.id).toBe(member);
    await expect(service.proposal(other.id, owner, f.paperId, { reason: "Overwrite another proposal", expectedUpdatedAt: proposed.updatedAt, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    const doi = `10.1234/${randomUUID()}`;
    await db.paper.update({ where: { id: f.paperId }, data: { doi } });
    const duplicate = await db.paper.create({ data: { title: "Different provider copy", publicationYear: 2025, primaryProvider: "user", dataStatus: "active", doi: `https://doi.org/${doi.toUpperCase()}` } });
    await expect(projectService.addPaperToProject(f.id, duplicate.id, member)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("keeps independent rounds blind even when non-blind review is requested, without leaking through filters", async () => {
    for (const unblinded of [true, false]) {
      const blind = await fixture({ unblinded }); await submit(blind, member, "EXCLUDE");
      expect((await service.config(blind.id, owner)).settings.blindReview).toBe(true);
      expect((await service.detail(blind.id, owner, blind.roundId)).reviews).toEqual([]);
      const board = await service.board(blind.id, owner, { ...page, reviewerId: member, status: "IN_REVIEW" });
      expect(board.items).toHaveLength(1); expect(board.items[0]!.round!.reviews).toEqual([]);
      expect(JSON.stringify(await service.rounds(blind.id, owner, blind.paperId))).not.toContain("Population outside criteria");
      const assigned = await service.detail(blind.id, owner, blind.roundId);
      await expect(service.submit(blind.id, peer, blind.roundId, { assignmentId: assigned.myAssignmentId!, expectedRevision: 1, decision: "INCLUDE", exclusionReason: "", comment: "Overwrite another reviewer", confirmed: true, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    }
  });
  it("returns the saved proposal timestamp, rejects stale edits, and replays retries exactly", async () => {
    const f = await fixture();
    const paper = (await service.board(f.id, owner, page)).items[0]!;
    const input = { expectedUpdatedAt: paper.updatedAt, reason: "Evidence for the first research question", clientKey: randomUUID() };
    const saved = await service.proposal(f.id, owner, f.paperId, input);
    expect(Date.parse(saved.updatedAt!)).toBeGreaterThan(Date.parse(paper.updatedAt));
    expect(await service.proposal(f.id, owner, f.paperId, input)).toEqual(saved);
    await expect(service.proposal(f.id, owner, f.paperId, { ...input, reason: "A conflicting stale edit", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await service.proposal(f.id, owner, f.paperId, { reason: "Updated after reading the complete study", expectedUpdatedAt: saved.updatedAt!, clientKey: randomUUID() });
    expect(await db.screeningAudit.count({ where: { projectId: f.id, type: "PROPOSAL_REASON_UPDATED" } })).toBe(2);
  });
  it("locks proposal edits after the first submitted ballot, including revised and later rounds", async () => {
    const f = await fixture();
    const before = (await service.board(f.id, owner, page)).items[0]!;
    expect(before.canEditProposal).toBe(true); // assignments without ballots do not lock it
    await submit(f, member, "INCLUDE");
    const locked = (await service.board(f.id, owner, page)).items[0]!;
    expect(locked.canEditProposal).toBe(false);
    expect(locked.round!.reviews).toEqual([]); // capability must not reveal a blind ballot
    const edit = () => service.proposal(f.id, owner, f.paperId, { reason: "Attempted change after review", expectedUpdatedAt: locked.updatedAt, clientKey: randomUUID() });
    await expect(edit()).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("đã khóa") });
    await submit(f, member, "INCLUDE");
    expect((await service.board(f.id, owner, page)).items[0]!.canEditProposal).toBe(false);
    await expect(edit()).rejects.toMatchObject({ statusCode: 409 });
    await submit(f, owner, "INCLUDE");
    const next = await rescreen(f);
    expect(await db.screeningAssignment.count({ where: { roundId: next.roundId, submittedAt: { not: null } } })).toBe(0);
    expect((await service.board(f.id, owner, page)).items[0]!.canEditProposal).toBe(false);
    await expect(edit()).rejects.toMatchObject({ statusCode: 409 });
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } } })).proposalReason).toBe(before.proposalReason);
    expect(await db.screeningAudit.count({ where: { projectId: f.id, type: "PROPOSAL_REASON_UPDATED" } })).toBe(0);
  });
  it("serializes proposal edits with first ballot submission and rejects subsequent writes", async () => {
    const f = await fixture();
    const paper = (await service.board(f.id, owner, page)).items[0]!;
    const results = await Promise.allSettled([
      submit(f, member, "INCLUDE"),
      service.proposal(f.id, owner, f.paperId, { reason: "Proposal edit racing the first ballot", expectedUpdatedAt: paper.updatedAt, clientKey: randomUUID() }),
    ]);
    expect(results[0]!.status).toBe("fulfilled");
    if (results[1]!.status === "rejected") expect(results[1]!.reason).toMatchObject({ statusCode: 409 });
    const current = (await service.board(f.id, owner, page)).items[0]!;
    expect(current.canEditProposal).toBe(false);
    await expect(service.proposal(f.id, owner, f.paperId, { reason: "Attempted edit after concurrent submission", expectedUpdatedAt: current.updatedAt, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("locks legacy submitted proposals and keeps the same paper editable in another project", async () => {
    const f = await fixture();
    await db.projectScreeningDecision.create({ data: { projectId: f.id, paperId: f.paperId, reviewerId: member, decision: "INCLUDED" } });
    const paper = (await service.board(f.id, owner, page)).items[0]!;
    expect(paper.canEditProposal).toBe(false);
    await expect(service.proposal(f.id, owner, f.paperId, { reason: "Change a reviewed legacy proposal", expectedUpdatedAt: paper.updatedAt, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    const other = await createProjectFixture({ data: { title: "Separate proposal", ownerId: owner, status: "ACTIVE" } });
    await projectService.addPaperToProject(other.id, f.paperId, owner, "A separate project-specific reason");
    expect((await service.board(other.id, owner, page)).items[0]!.canEditProposal).toBe(true);
  });
  it("keeps choices, comments and derived metrics hidden even from the owner", async () => {
    const f = await fixture(); await submit(f, member, "EXCLUDE");
    const view = await service.detail(f.id, owner, f.roundId);
    expect(view.reviews).toEqual([]); expect(view.completed).toBe(1); expect(view.status).toBe("IN_REVIEW");
    expect(JSON.stringify(await service.board(f.id, owner, page))).not.toContain(`private-${member}`);
    expect(JSON.stringify(await service.history(f.id, owner, f.roundId))).not.toContain("Population outside criteria");
    const metrics = await service.analytics(f.id, owner); expect(metrics.fullyReviewed).toBe(0); expect(metrics.exclusionReasons).toEqual([]); expect(metrics.kappa.value).toBeNull();
    await expect(ai.get(f.id, owner, f.roundId)).rejects.toMatchObject({ statusCode: 403 });
    await submit(f, owner, "EXCLUDE");
    const complete = await service.detail(f.id, member, f.roundId); expect(complete.status).toBe("EXCLUDED"); expect(complete.reviews).toHaveLength(2);
    expect(complete.finalDecision).toMatchObject({ decision: "EXCLUDED", source: "CONSENSUS", resolverId: null });
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: f.paperId } } })).screeningStatus).toBe("EXCLUDED");
  });
  it("serializes simultaneous submissions and retries without duplicate reviews/finals", async () => {
    const f = await fixture(), key = randomUUID();
    await Promise.all([submit(f, owner, "INCLUDE", { clientKey: key }), submit(f, member, "INCLUDE")]);
    await submit(f, owner, "INCLUDE", { clientKey: key });
    expect((await service.detail(f.id, owner, f.roundId)).status).toBe("INCLUDED");
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(2); expect(await db.screeningFinalDecision.count({ where: { projectId: f.id } })).toBe(1);
    await expect(submit(f, owner, "EXCLUDE", { clientKey: key })).rejects.toMatchObject({ statusCode: 409 });
    await expect(submit(f, owner, "INCLUDE")).rejects.toMatchObject({ statusCode: 409 });
  });
  it("records one agreement when both reviewers update at once and preserves original reviews", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE"); await submit(f, member, "EXCLUDE");
    const conflict = await service.detail(f.id, owner, f.roundId); expect(conflict.status).toBe("CONSENSUS_REQUIRED");
    const results = await Promise.allSettled([reassess(f, member, "INCLUDE"), reassess(f, member, "INCLUDE")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.screeningFinalDecision.count({ where: { roundId: f.roundId } })).toBe(1);
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(3);
    await expect(db.screeningReview.updateMany({ where: { projectId: f.id }, data: { comment: "Overwrite" } })).rejects.toThrow();
    expect((await service.detail(f.id, owner, f.roundId)).finalDecision).toMatchObject({ source: "CONSENSUS", decision: "INCLUDED", resolverId: null });
  });
  it("re-screens through a new blind round and keeps the finished round, its ballots and its agreement metrics", async () => {
    const f = await fixture({ reviewers: [member, peer] }); await submit(f, member, "INCLUDE"); await submit(f, peer, "INCLUDE");
    const before = await service.detail(f.id, owner, f.roundId), metrics = await service.analytics(f.id, owner);
    expect(metrics.fullyReviewed).toBe(1); expect(metrics.excludedFromAgreement).toBe(0);
    await expect(reassess(f, member, "EXCLUDE")).rejects.toMatchObject({ statusCode: 409 });
    const next = await rescreen(f);
    await submit(next, member, "EXCLUDE");
    const open = await service.detail(f.id, owner, next.roundId);
    expect(open).toMatchObject({ hiddenReviews: true, reviews: [], finalDecision: null, independenceCompromised: false });
    await submit(next, peer, "EXCLUDE");
    const old = await service.detail(f.id, owner, f.roundId);
    expect(old).toMatchObject({ active: false, status: "INCLUDED" });
    expect(old.finalDecision).toEqual(before.finalDecision); expect(old.reviews).toEqual(before.reviews);
    const history = await service.history(f.id, owner, f.roundId); expect(history.items.filter(i => i.type === "REVIEW_SUBMITTED" && i.details?.review)).toHaveLength(2);
    expect((await db.screeningFinalDecision.findMany({ where: { projectId: f.id }, orderBy: { createdAt: "asc" } })).map(d => d.decision)).toEqual(["INCLUDED", "EXCLUDED"]);
  });
  it("does not allow an owner to bypass an unfinished blind protocol", async () => {
    const f = await fixture(); await submit(f, member, "INCLUDE"); const view = await service.detail(f.id, owner, f.roundId);
    const input = { expectedVersion: view.version, reason: "Team requests an exceptional early discussion", confirmed: true as const, clientKey: randomUUID() };
    await expect(service.unblind(f.id, member, f.roundId, input)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.unblind(f.id, owner, f.roundId, input)).rejects.toMatchObject({ statusCode: 409 });
    expect((await service.detail(f.id, owner, f.roundId)).reviews).toEqual([]);
  });
  it("revokes unfinished work on leaving while keeping submitted work and official results", async () => {
    const f = await fixture({ reviewers: [member, peer] }); await submit(f, member, "INCLUDE");
    await projectService.leaveProject(f.id, peer); expect((await service.detail(f.id, owner, f.roundId)).assigned).toBe(1);
    await expect(submit(f, peer, "INCLUDE")).rejects.toMatchObject({ statusCode: 404 });
    await service.assign(f.id, owner, { roundIds: [f.roundId], mode: "AUTO", reviewerIds: [], dueAt: null, clientKey: randomUUID() });
    await submit(f, owner, "INCLUDE"); await projectService.leaveProject(f.id, member);
    expect((await service.detail(f.id, owner, f.roundId)).status).toBe("INCLUDED"); expect((await service.detail(f.id, owner, f.roundId)).reviews).toHaveLength(2);
    expect((await service.board(f.id, owner, page)).filters.reviewers.some(p => p.id === member)).toBe(true);
  });
  it("snapshots rule changes and preserves historical decisions across rounds", async () => {
    const f = await fixture({ legacy: true });
    await service.configure(f.id, owner, { expectedVersion: 1, reviewMode: "SIMPLE", requiredReviewers: 1, consensusPolicy: "UNANIMOUS", aiAssisted: false, inclusionCriteria: [], exclusionCriteria: [], researchQuestions: [], clientKey: randomUUID() });
    expect((await service.detail(f.id, owner, f.roundId)).settings.requiredReviewers).toBe(2);
    await submit(f, owner, "INCLUDE"); await submit(f, member, "INCLUDE");
    await rescreen(f);
    const history = await service.rounds(f.id, owner, f.paperId); expect(history.items).toHaveLength(2); expect(history.items[0]!.settings.requiredReviewers).toBe(1); expect(history.items[1]!.finalDecision?.decision).toBe("INCLUDED");
    expect(history.legacy).toMatchObject({ status: "INCLUDED", inclusionReason: "Historical decision" });
    await expect(projectService.removePaperFromProject(f.id, f.paperId, owner)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("keeps completed work while revoking the second unfinished assignment", async () => {
    const f = await fixture({ reviewers: [owner, peer] });
    await submit(f, owner, "INCLUDE");
    await projectService.leaveProject(f.id, peer);
    const complete = await service.detail(f.id, owner, f.roundId);
    expect(complete.completed).toBe(1); expect(complete.assigned).toBe(1);
    expect(complete.reviews).toHaveLength(1); expect(complete.hiddenReviews).toBe(true);
  });
  it("rejects legacy bypasses, member shared edits, inactive assignees and cross-project access", async () => {
    const f = await fixture(), other = await fixture();
    await expect(service.detail(f.id, outsider, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.detail(other.id, owner, f.roundId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.assign(f.id, owner, { roundIds: [f.roundId], mode: "MANUAL", reviewerIds: [owner, outsider], dueAt: null, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    await expect(projectService.updateProjectPaper(f.id, f.paperId, { screeningStatus: "INCLUDED" }, member)).rejects.toMatchObject({ statusCode: 403 });
    await expect(legacy.vote(f.id, member, f.paperId, { phase: "TITLE_ABSTRACT", expectedVersion: 1, decision: "INCLUDED", reason: "Bypass" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(legacy.policy(f.id, owner, { mode: "EXPLORATORY", blinded: false, expectedVersion: 1 })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("filters, paginates and records assignment/start events in round history", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE");
    expect((await service.board(f.id, owner, { ...page, filter: "COMPLETED" })).total).toBe(1);
    expect((await service.board(f.id, owner, { ...page, filter: "PENDING" })).total).toBe(0);
    expect((await service.board(f.id, member, { ...page, filter: "PENDING" })).total).toBe(1);
    expect((await service.board(f.id, owner, { ...page, page: 2 })).items).toHaveLength(0);
    const types = (await service.history(f.id, owner, f.roundId)).items.map(i => i.type); expect(types).toContain("ASSIGNED"); expect(types).toContain("ROUND_STARTED");
  });
  it("preserves legacy classifications without counting them as reviewed or finalized and blocks archived writes", async () => {
    const f = await fixture();
    const old = await db.paper.create({ data: { title: "Legacy only", publicationYear: 2020, primaryProvider: "user" } });
    await db.projectPaper.create({ data: { projectId: f.id, paperId: old.id, screeningStatus: "INCLUDED", addedById: owner } });
    const m = await service.analytics(f.id, owner);
    expect(m.distribution.INCLUDED).toBe(0); expect(m.distribution.NOT_REVIEWED).toBe(2); expect(m.fullyReviewed).toBe(0);
    expect(m.reviewedPapers).toBe(0); expect(m.finalizedPapers).toBe(0); expect(m.legacyPapers).toBe(1);
    const board = await service.board(f.id, owner, page);
    expect(board.progress).toEqual({ total: 2, reviewed: 0, finalized: 0, legacy: 1 });
    expect(board.items.find(p => p.paperId === old.id)).toMatchObject({ legacyStatus: "INCLUDED", legacyProvenance: true, round: null });
    expect((await service.board(f.id, owner, { ...page, status: "INCLUDED" })).items).toHaveLength(0);
    expect((await service.board(f.id, owner, { ...page, status: "NOT_REVIEWED" })).items.map(p => p.paperId).sort()).toEqual([old.id, f.paperId].sort());
    expect((await db.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: f.id, paperId: old.id } } })).screeningStatus).toBe("INCLUDED");
    await db.project.update({ where: { id: f.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await expect(submit(f, owner, "INCLUDE")).rejects.toMatchObject({ statusCode: 409 });
    expect((await service.detail(f.id, member, f.roundId)).canReview).toBe(false);
  });
  it("rejects AI without criteria, malformed evidence, and queue failures without touching reviews", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE"); await submit(f, member, "EXCLUDE");
    await expect(ai.request(f.id, owner, f.roundId, randomUUID())).rejects.toMatchObject({ statusCode: 400 });
    const assisted = await fixture({ assisted: true });
    mocks.queue.add.mockRejectedValueOnce(new Error("Queue unavailable"));
    await expect(ai.request(assisted.id, owner, assisted.roundId, randomUUID())).rejects.toMatchObject({ statusCode: 503 });
    expect((await ai.get(assisted.id, owner, assisted.roundId))?.status).toBe("FAILED");
    const run = await ai.request(assisted.id, owner, assisted.roundId, randomUUID());
    mocks.generate.mockImplementationOnce(async options => options.validate({ decision: "INCLUDE", explanation: "Invalid evidence", inclusionCriteria: ["Invented criterion"], exclusionCriteria: [], evidence: [], missingInformation: [] }));
    await expect(ai.process(run.id)).rejects.toThrow();
    expect(await db.screeningReview.count({ where: { projectId: assisted.id } })).toBe(0);
    expect(await db.screeningFinalDecision.count({ where: { projectId: assisted.id } })).toBe(0);
  });
  it("applies the exact additive migration to populated legacy tables without inventing reviews", async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    try {
      await client.query("BEGIN");
      await client.query("CREATE SCHEMA screening_migration_probe; SET LOCAL search_path TO screening_migration_probe; CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE projects(id uuid PRIMARY KEY); CREATE TABLE project_papers(project_id uuid, paper_id uuid, screening_status text, screened_by_id uuid, screened_at timestamptz, inclusion_reason text, exclusion_reason text, exclusion_note text, UNIQUE(project_id,paper_id))");
      const project = randomUUID(), paper = randomUUID(), reviewer = randomUUID();
      await client.query("INSERT INTO users VALUES($1);", [reviewer]); await client.query("INSERT INTO projects VALUES($1)", [project]);
      await client.query("INSERT INTO project_papers(project_id,paper_id,screening_status,screened_by_id,inclusion_reason) VALUES($1,$2,'INCLUDED',$3,'Historical reason')", [project, paper, reviewer]);
      const sql = readFileSync(new URL("../../../../prisma/migrations/20261028120000_collaborative_screening_v2/migration.sql", import.meta.url), "utf8");
      await client.query(sql);
      await client.query(readFileSync(new URL("../../../../prisma/migrations/20261029090000_screening_explicit_finalization/migration.sql", import.meta.url), "utf8"));
      expect((await client.query("SELECT screening_status FROM project_papers")).rows[0].screening_status).toBe("INCLUDED");
      expect((await client.query("SELECT snapshot FROM screening_legacy_records")).rows[0].snapshot).toMatchObject({ provenance: "LEGACY_SHARED_STATUS", status: "INCLUDED", screenedById: reviewer });
      expect((await client.query("SELECT count(*)::int AS n FROM screening_reviews")).rows[0].n).toBe(0);
      expect((await client.query("SELECT count(*)::int AS n FROM screening_assignments")).rows[0].n).toBe(0);
    } finally { await client.query("ROLLBACK"); await client.end(); }
  });
  it("stores AI advisory results separately and survives provider failure or malformed content", async () => {
    const f = await fixture({ assisted: true }), before = await service.detail(f.id, owner, f.roundId);
    const run = await ai.request(f.id, owner, f.roundId, randomUUID());
    const result = { decision: "INCLUDE", explanation: "Metadata matches university population", inclusionCriteria: ["University students"], exclusionCriteria: [], evidence: [{ field: "abstract", quote: "university students" }], missingInformation: ["No full text"] };
    mocks.generate.mockImplementation(async options => options.validate(result)); await ai.process(run.id);
    expect((await ai.get(f.id, member, f.roundId))?.result?.decision).toBe("INCLUDE");
    const after = await service.detail(f.id, owner, f.roundId); expect(after.status).toBe(before.status); expect(after.reviews).toEqual([]); expect(after.finalDecision).toBeNull();
    const next = await ai.request(f.id, owner, f.roundId, randomUUID()); mocks.generate.mockRejectedValueOnce(new Error("Provider timeout")); await expect(ai.process(next.id)).rejects.toThrow("Provider timeout");
    expect(await db.screeningReview.count({ where: { projectId: f.id } })).toBe(0);
    const input = { title: "Study", abstract: "", settings: before.settings };
    expect(() => validateScreeningAi({ ...result, evidence: [{ field: "abstract", quote: "fabricated" }] }, input)).toThrow();
    expect(() => validateScreeningAi({ ...result, confidence: 0.99 }, input)).toThrow();
    const unsure = validateScreeningAi({ ...result, decision: "UNSURE", evidence: [] }, input); expect(unsure.missingInformation).toContain("Không có tóm tắt");
    await expect(db.screeningAiSuggestion.update({ where: { id: run.id }, data: { status: "FAILED" } })).rejects.toThrow();
  });
  it("enforces HTTP authentication, DTO validation, blind output and role checks", async () => {
    const f = await fixture(); await submit(f, owner, "INCLUDE");
    const app = express(); app.use(express.json()); app.use("/projects/:id/research/screening-v2", requireAuth, screeningRouter); app.use(errorHandler);
    const server = createServer(app); server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address() as { port: number };
    const sessionId = randomUUID(); await db.refreshToken.create({ data: { userId: member, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now()+3600000) } });
    const token = tokenService.signAccessToken({ sub: member, systemRole: "USER", sessionId }).token;
    const base = `http://127.0.0.1:${address.port}/projects/${f.id}/research/screening-v2`;
    try {
      expect((await fetch(`${base}/papers`)).status).toBe(401);
      const response = await fetch(`${base}/rounds/${f.roundId}`, { headers: { authorization: `Bearer ${token}` } }); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store"); expect(JSON.stringify(await response.json())).not.toContain(`private-${owner}`);
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      for (const slots of ["ALL", "UNCLAIMED", "LAST_SLOT"]) {
        const queue = await fetch(`${base}/papers?filter=QUEUE&page=1&pageSize=12&q=&slots=${slots}`, { headers });
        expect(queue.status).toBe(200);
        const body = await queue.json();
        expect(body.success).toBe(true); expect(Array.isArray(body.data.items)).toBe(true);
        expect(JSON.stringify(body)).not.toContain(`private-${owner}`);
      }
      expect((await fetch(`${base}/papers?filter=QUEUE&slots=INVALID`, { headers })).status).toBe(400);
      expect((await fetch(`${base}/papers?filter=QUEUE&slots=ALL`)).status).toBe(401);
      expect((await fetch(`${base}/rounds/${f.roundId}/reviews`, { method: "POST", headers, body: JSON.stringify({ decision: "EXCLUDE", confirmed: false }) })).status).toBe(400);
      expect((await fetch(`${base}/rounds/${f.roundId}/resolve`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: 1, reason: "Unauthorized member resolution", decision: "INCLUDED", confirmed: true, clientKey: randomUUID() }) })).status).toBe(409);
    } finally { server.close(); server.closeAllConnections(); }
  });
});
