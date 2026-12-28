import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import express from "express";
import { Client } from "pg";
import { mentorPresets, type MentorPolicyInput, type MentorShareInput } from "@trend/shared-types";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { initializeMentorAccess } from "../mentor-access.service.js";
import { mentorshipPreview } from "../project-mentorship.service.js";
import { readMentorChatInbox } from "../mentor-chat-inbox.service.js";
import { projectMentorshipService as consent } from "../project-mentorship.service.js";
import { mentorAccessService as service, validateMentorPermissions } from "../mentor-access.service.js";
import { mentorAccessRouter } from "../mentor-access.routes.js";
import { canAccessProjectAsMentor } from "../academic-relationship-access.js";
import { withWorkspace } from "../workspace-access.js";
import { canDeliverWorkspaceNotification } from "../workspace-notification-access.js";
import { manuscriptService as writing } from "../../workspaces/manuscript.service.js";
import { requireAuth } from "../../../common/middleware/auth.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { tokenService, hashOpaqueToken } from "../../auth/token.service.js";
import { assignMentorTaskSchema, mentorPolicySchema, mentorShareSchema, mentorAgreementSchema, mentorFeedbackSchema, mentorResourceInboxSchema, mentorPaperShareSchema } from "../dto/mentor-access.schema.js";
import { projectMentorshipController, mentorshipParamsSchema, respondMentorshipSchema } from "../project-mentorship.controller.js";
import { validate } from "../../../common/middleware/validate.js";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return {
    QUEUE_NAMES: {}, EMBEDDING_BACKLOG_JOB: {}, PAPER_ANALYSIS_BACKLOG_JOB: {},
    notificationQueue: queue(), aiJobsQueue: queue(), openAlexIngestQueue: queue(), apiSyncQueue: queue(),
    embeddingQueue: queue(), paperAnalysisQueue: queue(), corpusValidationQueue: queue(), reportQueue: queue(),
    gapsQueue: queue(), taggingQueue: queue(), topicBackfillQueue: queue(), manuscriptCompileQueue: queue(),
    communitySummaryQueue: queue(), communityPostsQueue: queue(), trendForecastQueue: queue(),
    TREND_FORECAST_JOB: "run", TREND_FORECAST_SCHEDULER_ID: "trend-forecast-weekly",
    hasLiveJob: vi.fn().mockResolvedValue(false),
  };
});
const enabled = process.env.MENTOR_ACCESS_INTEGRATION === "1";
if (enabled && (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname))) throw new Error("Mentor access tests require a local isolated _test database");
const advisor = (): MentorPolicyInput => ({ preset: "ADVISOR", permissions: [...mentorPresets.ADVISOR], expiresAt: null });

describe("mentor policy validation", () => {
  it("rejects administration rights, duplicate permissions and unscoped manuscript sections", () => {
    expect(respondMentorshipSchema.safeParse({ expectedPreviewToken: "invalid" }).success).toBe(false);
    expect(respondMentorshipSchema.safeParse({ expectedPreviewToken: "a".repeat(64) }).success).toBe(true);
    expect(mentorPolicySchema.safeParse({ ...advisor(), permissions: ["ADMIN"] }).success).toBe(false);
    expect(mentorPolicySchema.safeParse({ ...advisor(), permissions: ["MENTOR_CHAT", "MENTOR_CHAT"] }).success).toBe(false);
    expect(mentorShareSchema.safeParse({ kind: "MANUSCRIPT", resourceId: randomUUID(), sectionKey: "", title: "Abstract", content: "Approved text" }).success).toBe(false);
    expect(() => validateMentorPermissions(["MANUSCRIPTS_REVIEW"])).toThrow();
    expect(mentorAgreementSchema.safeParse({ creditRoles: ["SUPERVISION", "SUPERVISION"], acknowledgement: "Approved acknowledgement", clientKey: randomUUID() }).success).toBe(false);
    expect(mentorFeedbackSchema.safeParse({ kind: "MESSAGE", body: "Feedback", creditRoles: ["SUPERVISION", "SUPERVISION"], clientKey: randomUUID() }).success).toBe(false);
    for (const preset of Object.values(mentorPresets)) expect(() => validateMentorPermissions(preset)).not.toThrow();
  });
});

describe.skipIf(!enabled).sequential("mentor consent and resource access on PostgreSQL", () => {
  const db = getPrisma();
  afterAll(disconnectPostgres);
  async function user(name: string, lecturer = false) {
    const row = await db.user.create({ data: { email: `mentor-access-${randomUUID()}@example.org`, fullName: name, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: row.id, academicRole: lecturer ? "LECTURER" : "RESEARCHER", primaryPosition: lecturer ? "LECTURER" : "RESEARCH_STAFF", roleVerificationStatus: lecturer ? "VERIFIED" : "SELF_DECLARED", positionStatus: lecturer ? "VERIFIED" : "NOT_SUBMITTED", supportAvailability: { enabled: lecturer } } });
    return row.id;
  }
  async function fixture(options: { pending?: boolean; offer?: boolean; policy?: MentorPolicyInput | null; mentorId?: string; title?: string } = {}) {
    const owner = await user("Chủ dự án"), mentor = options.mentorId ?? await user("Cố vấn", true), member = await user("Thành viên"), outsider = await user("Người ngoài");
    const p = await createProjectFixture({ data: { title: options.title ?? "Mentor access test", ownerId: owner, status: "ACTIVE", description: "PRIVATE-TEAM-DESCRIPTION", mentorshipSummary: "Published research abstract about evaluation methods and study design", mentorshipNeeds: "Study design", mentorshipDiscovery: "SEEKING_MENTOR" } });
    await db.projectMember.create({ data: { projectId: p.id, userId: member } });
    const input = { message: "Please help with our methodology", idempotencyKey: randomUUID() };
    // Historical lecturer-origin requests remain supported; new interest uses applications.
    let request: Awaited<ReturnType<typeof consent.request>>;
    if (options.offer) {
      const settings = await consent.settings(p.id, owner);
      const legacy = await db.mentorshipRequest.create({ data: { projectId: p.id, mentorUserId: mentor, requestedBy: mentor, direction: "LECTURER_TO_PROJECT", message: input.message, expiresAt: new Date(Date.now()+86400000), invitationSnapshot: { project: mentorshipPreview(p), previewToken: settings.previewToken! } } });
      await db.$transaction(tx => initializeMentorAccess(tx, legacy, owner, options.policy ?? advisor()));
      request = await consent.requestDetail(p.id, legacy.id, mentor);
    } else request = await consent.request(p.id, owner, { ...input, mentorUserId: mentor, access: options.policy === null ? undefined : options.policy ?? advisor() });
    if (!options.pending) await consent.accept(p.id, request.id, options.offer ? owner : mentor, "Agreed", request.accessPolicy?.version);
    const access = await db.mentorAccess.findUniqueOrThrow({ where: { requestId: request.id } });
    return { id: p.id, owner, mentor, member, outsider, request, access };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  const policy = (f: Fixture) => db.mentorAccess.findUniqueOrThrow({ where: { id: f.access.id } });
  async function share(f: Fixture, input?: MentorShareInput) {
    return service.share(f.id, f.owner, f.access.id, { ...(input ?? { kind: "OVERVIEW", resourceId: f.id, sectionKey: "", title: "Approved overview", content: "Only the published study design" }), expectedVersion: (await policy(f)).version });
  }
  async function configure(f: Fixture, input: MentorPolicyInput) {
    return service.configure(f.id, f.owner, f.access.id, { ...input, expectedVersion: (await policy(f)).version, reason: "Update mentor access deliberately" });
  }
  const message = (extra = {}) => ({ shareId: null, replyToId: null, kind: "MESSAGE" as const, body: "Please clarify the evaluation", creditRoles: ["SUPERVISION" as const], clientKey: randomUUID(), ...extra });
  const revoke = async (f: Fixture) => service.revoke(f.id, f.owner, f.access.id, { expectedVersion: (await policy(f)).version, reason: "Mentorship complete", confirmed: true });

  async function paper(f: Fixture, title = "Methods paper") {
    const row = await db.paper.create({ data: { title, publicationYear: 2026, primaryProvider: "user", abstractText: "A paper about reproducible evaluation methods." } });
    await db.projectPaper.create({ data: { projectId: f.id, paperId: row.id, addedById: f.owner } }); return row;
  }
  const simpleShare = async (f: Fixture, paperId: string, mode: "VIEW" | "COMMENT" = "COMMENT", actor = f.owner) => service.share(f.id, actor, f.access.id, { kind: "PAPER", resourceId: paperId, accessMode: mode, expectedVersion: (await policy(f)).version });
  const chat = (f: Fixture, author: string, body: string, replyToId: string | null = null) =>
    service.comment(f.id, author, f.access.id, { shareId: null, replyToId, kind: "MESSAGE", body, creditRoles: [], clientKey: randomUUID() });

  it("combines three mentoring conversations, scopes messages and advances read cursors monotonically", async () => {
    const a = await fixture({ title: "Inbox Alpha" });
    const b = await fixture({ mentorId: a.mentor, title: "Inbox Beta" });
    const c = await fixture({ mentorId: a.mentor, title: "Inbox Gamma" });
    const unrelated = await fixture({ title: "Other mentor inbox" });
    const pending = await fixture({ mentorId: a.mentor, title: "Pending inbox", pending: true });
    const mentor = a.mentor;
    const read = (query = {}) => readMentorChatInbox(mentor, query);
    expect((await read()).items).toHaveLength(3);
    expect((await read()).items.map(item => item.accessId)).not.toContain(pending.access.id);
    const legacy = await db.mentorFeedback.create({ data: { id: randomUUID(), projectId: a.id, accessId: a.access.id, authorId: a.owner, kind: "MESSAGE", body: "Historical research chat", createdAt: new Date("2026-10-01"), clientKey: randomUUID() } });
    await service.markChatRead(a.id, mentor, a.access.id, legacy.id);
    expect((await read({ q: "ALPHA" })).items[0]).toMatchObject({ latestMessage: { id: legacy.id }, unreadCount: 0 });
    const first = await chat(a, a.owner, "Question from team Alpha");
    const beta = await chat(b, b.owner, "Question from team Beta");
    const second = await chat(a, a.member, "Follow-up from team Alpha");
    const own = await chat(a, mentor, "Answer to team Alpha", first.id);
    const other = await chat(unrelated, unrelated.owner, "Private to the other mentor");
    const secondMentor = await user("Second mentor for Alpha", true);
    const secondChannel = await db.$transaction(async tx => {
      const request = await tx.mentorshipRequest.create({ data: { projectId: a.id, mentorUserId: secondMentor, requestedBy: a.owner, status: "ACCEPTED" } });
      const relationship = await tx.mentorRelationship.create({ data: { projectId: a.id, mentorUserId: secondMentor, sourceRequestId: request.id, startedAt: new Date() } });
      const access = await initializeMentorAccess(tx, request, a.owner);
      return tx.mentorAccess.update({ where: { id: access.id }, data: { relationshipId: relationship.id } });
    });
    const secondMentorMessage = await chat({ ...a, access: secondChannel }, a.owner, "Only for the second mentor");
    const guidance = await service.comment(b.id, b.owner, b.access.id, mentorFeedbackSchema.parse({
      ...message({ body: "Question in structured guidance", creditRoles: [] }),
      guidance: { type: "QUESTION", title: "Structured research question", responseRequested: true },
    }));
    await chat(b, mentor, "Structured reply", guidance.id);
    const beforeShare = await read();
    expect(beforeShare.totalUnread).toBe(3);
    expect(beforeShare.items.map(item => [item.projectTitle, item.latestMessage?.id, item.unreadCount])).toEqual([
      ["Inbox Alpha", own.id, 2], ["Inbox Beta", beta.id, 1], ["Inbox Gamma", undefined, 0],
    ]);
    // Sharing a paper posts a chat card. Comments on the document stay in its own thread.
    const article = await paper(b);
    const shared = await simpleShare(b, article.id);
    const card = await db.mentorFeedback.findFirstOrThrow({
      where: { projectId: b.id, accessId: b.access.id, authorId: b.owner, kind: "MESSAGE", body: article.title, shareId: null },
    });
    await service.comment(b.id, b.owner, b.access.id, message({ shareId: shared.id, kind: "COMMENT", body: "Document feedback" }));
    const inbox = await read();
    expect(inbox.totalUnread).toBe(4);
    expect(inbox.items.map(item => [item.projectTitle, item.latestMessage?.id, item.unreadCount])).toEqual([
      ["Inbox Beta", card.id, 2], ["Inbox Alpha", own.id, 2], ["Inbox Gamma", undefined, 0],
    ]);
    expect((await read({ q: "aLpHa", unread: "true" })).items.map(item => item.accessId)).toEqual([a.access.id]);
    expect((await read({ q: "%" })).items).toEqual([]);
    expect((await read({ page: 2 })).totalUnread).toBe(4);
    expect((await read({ projectId: a.id, accessId: b.access.id })).items).toEqual([]);
    expect((await readMentorChatInbox(secondMentor, {})).items).toMatchObject([{ accessId: secondChannel.id, unreadCount: 1 }]);
    await expect(service.markChatRead(a.id, mentor, secondChannel.id, secondMentorMessage.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.markChatRead(b.id, mentor, b.access.id, guidance.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.markChatRead(b.id, mentor, b.access.id, first.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.markChatRead(unrelated.id, mentor, unrelated.access.id, other.id)).rejects.toMatchObject({ statusCode: 404 });
    await Promise.all([service.markChatRead(a.id, mentor, a.access.id, second.id), service.markChatRead(a.id, mentor, a.access.id, first.id)]);
    expect((await db.mentorChatRead.findUniqueOrThrow({ where: { accessId_userId: { accessId: a.access.id, userId: mentor } } })).messageId).toBe(second.id);
    expect((await read({ unread: "true" })).items.map(item => item.accessId)).toEqual([b.access.id]);
    expect((await service.feedback(a.id, a.owner, a.access.id, 1, undefined, { section: "messages" })).items.map(item => item.id)).toEqual([own.id, second.id, first.id, legacy.id]);
    const notice = await db.notification.findFirstOrThrow({ where: { eventKey: `MENTORSHIP_GUIDANCE:${first.id}:${mentor}` } });
    expect(notice).toMatchObject({ type: "MENTOR_CHAT_MESSAGE", emailPayload: { accessId: a.access.id, feedbackId: first.id, chatRecipient: "mentor" } });
    expect(await canDeliverWorkspaceNotification(notice)).toBe(true);
    await revoke(a);
    expect((await read()).items.map(item => item.accessId)).toEqual([b.access.id, c.access.id]);
    expect(await canDeliverWorkspaceNotification(notice)).toBe(false);
    await expect(service.markChatRead(a.id, mentor, a.access.id, own.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.feedback(a.id, a.owner, a.access.id, 1, undefined, { section: "messages" })).total).toBe(4);
  });

  it("persists chat read cursors and inbox previews across re-invited mentor sessions", async () => {
    const f = await fixture({ title: "Reinvited mentor chat" });
    const msg1 = await chat(f, f.mentor, "Session 1 note A");
    const msg2 = await chat(f, f.mentor, "Session 1 note B");
    const teamMsg = await chat(f, f.owner, "Session 1 team question");
    await revoke(f);

    // Re-invite the exact same mentor into a fresh active mentorship session.
    const secondReq = await consent.request(f.id, f.owner, {
      message: "Please rejoin for phase 2",
      idempotencyKey: randomUUID(),
      mentorUserId: f.mentor,
      access: advisor(),
    });
    await consent.accept(f.id, secondReq.id, f.mentor, "Happy to continue", secondReq.accessPolicy?.version);
    const activeAccess = await db.mentorAccess.findUniqueOrThrow({ where: { requestId: secondReq.id } });
    expect(activeAccess.id).not.toBe(f.access.id);

    // The member received both mentor messages and the owner's question.
    // The owner does not count their own question as unread.
    const before = await service.workspace(f.id, f.member, 1, false, activeAccess.id);
    const activePolicyBefore = before.policies.find(p => p.policy.id === activeAccess.id);
    expect(activePolicyBefore).toMatchObject({ unreadCount: 3, latestMessage: { id: teamMsg.id, own: false } });
    const ownerView = await service.workspace(f.id, f.owner, 1, false, activeAccess.id);
    expect(ownerView.policies.find(p => p.policy.id === activeAccess.id)).toMatchObject({
      unreadCount: 2, latestMessage: { id: teamMsg.id, own: true },
    });

    // Marking read through the NEW active accessId with a message from session 1 must succeed.
    await expect(service.markChatRead(f.id, f.member, activeAccess.id, teamMsg.id)).resolves.toEqual({ messageId: teamMsg.id });
    const after = await service.workspace(f.id, f.member, 1, false, activeAccess.id);
    expect(after.policies.find(p => p.policy.id === activeAccess.id)?.unreadCount).toBe(0);

    // Mentor inbox also surfaces session 1 history and clears unread cleanly after markChatRead.
    const mentorInboxBefore = await readMentorChatInbox(f.mentor, { projectId: f.id, accessId: activeAccess.id });
    expect(mentorInboxBefore.items[0]).toMatchObject({
      accessId: activeAccess.id,
      unreadCount: 1,
      latestMessage: { id: teamMsg.id, preview: "Session 1 team question" },
    });
    await expect(service.markChatRead(f.id, f.mentor, activeAccess.id, teamMsg.id)).resolves.toEqual({ messageId: teamMsg.id });
    const mentorInboxAfter = await readMentorChatInbox(f.mentor, { projectId: f.id, accessId: activeAccess.id });
    expect(mentorInboxAfter.items[0]?.unreadCount).toBe(0);
    expect(msg1.id).not.toBe(msg2.id);
  });

  it.skipIf(process.env.MENTOR_INBOX_BROWSER !== "1")("uses the production mentor and student routes across six inbox viewport sizes", async () => {
    const title = "Inbox Alpha With a Long Research Project Title to Check Truncation and Available Space";
    const a = await fixture({ title });
    const b = await fixture({ mentorId: a.mentor, title: "Inbox Beta" });
    const c = await fixture({ mentorId: a.mentor, title: "Inbox Gamma" });
    for (let n = 1; n <= 15; n++) await fixture({ mentorId: a.mentor, title: `Mentored group ${n.toString().padStart(2, "0")}` });
    const anchor = Date.now() - 60_000;
    await db.mentorFeedback.createMany({ data: Array.from({ length: 24 }, (_, index) => ({
      projectId: a.id, accessId: a.access.id, authorId: a.owner, kind: "MESSAGE",
      body: `Older message ${index + 1} ${"LongUnbrokenResearchWord".repeat(10)}`, createdAt: new Date(anchor + index * 1000), clientKey: randomUUID(),
    })) });
    const latest = await db.mentorFeedback.findFirstOrThrow({ where: { accessId: a.access.id }, orderBy: { createdAt: "desc" } });
    await service.markChatRead(a.id, a.mentor, a.access.id, latest.id);
    await chat(b, b.owner, "A new message from team Beta");
    await db.project.update({ where: { id: a.id }, data: { legacyMongoId: "100000000000000000000001" } });
    const plan = await db.researchPlan.findUniqueOrThrow({ where: { projectId: a.id } });
    const { projectPlanService } = await import("../project-plan.service.js");
    const planView = await projectPlanService.get(a.id, a.owner);
    const approvedPlan = "Research plan approved for mentor review";
    const revision = await db.planRevision.create({ data: {
      projectId: a.id, planId: plan.id, version: plan.version + 1,
      snapshot: JSON.parse(JSON.stringify({ ...planView.content, problem: approvedPlan })),
    } });
    await db.planShare.create({ data: {
      projectId: a.id, relationshipId: a.access.relationshipId!, revisionId: revision.id, sharedById: a.owner,
    } });
    await expect(projectPlanService.get(a.id, a.outsider, revision.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(projectPlanService.get(b.id, a.mentor, revision.id)).rejects.toMatchObject({ statusCode: 404 });
    const question = await db.projectDiscussion.create({ data: {
      projectId: a.id, authorId: a.owner, title: "Question about the approved plan", body: "Can we compare two study groups?",
      category: "MENTOR_QUESTION", targetKind: "PLAN_REVISION", targetId: revision.id,
      mentorRelationshipId: a.access.relationshipId!, clientKey: randomUUID(),
    } });

    const { createApp } = await import("../../../app.js");
    const { authService } = await import("../../auth/auth.service.js");
    const { runMentorInboxBrowser } = await import("./mentor-inbox.browser.js");
    const server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    async function session(id: string) {
      const sessionId = randomUUID();
      await db.refreshToken.create({ data: { userId: id, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3_600_000) } });
      return { user: await authService.me(id), token: tokenService.signAccessToken({ sub: id, systemRole: "USER", sessionId }).token };
    }
    try {
      await runMentorInboxBrowser({
        base: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        alpha: { title, projectId: a.id, accessId: a.access.id },
        beta: { title: "Inbox Beta", projectId: b.id, accessId: b.access.id },
        gamma: { title: "Inbox Gamma", projectId: c.id, accessId: c.access.id },
        sharedPlan: { revisionId: revision.id, discussionId: question.id, text: approvedPlan, question: question.title },
        mentor: await session(a.mentor), student: await session(a.owner),
      });
      expect(await db.mentorFeedback.count({ where: { accessId: a.access.id, body: "Inbox reply from mentor" } })).toBe(1);
      expect(await db.mentorFeedback.count({ where: { accessId: b.access.id, body: "Reply to team Beta" } })).toBe(1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }, 180_000);
  it("allows direct assignment by default once the mentor accepts the invitation", async () => {
    const f = await fixture({ pending: true, policy: null });
    expect(f.access.permissions).toEqual(["OVERVIEW_VIEW", "MENTOR_CHAT", "TASKS_ASSIGN"]);
    await expect(service.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
    await consent.accept(f.id, f.request.id, f.mentor, "Agreed", f.access.version);
    const readAssignees = async () => (await service.workspace(f.id, f.mentor)).assignableMembers?.map(member => member.id);
    expect(await readAssignees()).toEqual(expect.arrayContaining([f.owner, f.member]));
    expect(await db.mentorResourceShare.count({ where: { accessId: f.access.id } })).toBe(0);
    expect(await db.projectMember.count({ where: { userId: f.mentor, projectId: f.id } })).toBe(0);
    const input = assignMentorTaskSchema.parse({ title: "Review the study plan", expectedOutcome: "Summarize the proposed evaluation methods.", assigneeId: f.member, clientKey: randomUUID() });
    const result = await service.assignTask(f.id, f.mentor, f.access.id, input);
    expect(await db.projectTask.findUnique({ where: { id: result.taskId } })).toMatchObject({ assigneeId: f.member, createdById: f.mentor });
    await configure(f, { preset: "REVIEWER", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"], expiresAt: null });
    expect(await readAssignees()).toBeUndefined();
    await expect(service.assignTask(f.id, f.mentor, f.access.id, { ...input, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("shares one paper independently of legacy flags and applies view/comment changes immediately", async () => {
    const f = await fixture(); await configure(f, { preset: "OBSERVER", permissions: ["MENTOR_CHAT"], expiresAt: null });
    const p = await paper(f), unrelated = await paper(f, "Unshared private paper");
    const s = await simpleShare(f, p.id, "VIEW", f.member);
    expect((await service.workspace(f.id,f.member)).policies[0]!.shares[0]!.canUnshare).toBe(true);
    expect((await service.workspace(f.id,f.owner)).policies[0]!.shares[0]!.canUnshare).toBe(true);
    expect((await service.workspace(f.id,f.mentor)).policies[0]!.shares[0]!.canUnshare).toBe(false);
    const otherMember=await user("Another team member"); await db.projectMember.create({data:{projectId:f.id,userId:otherMember}});
    expect((await service.workspace(f.id,otherMember)).policies[0]!.shares[0]!.canUnshare).toBe(false);
    await expect(service.unshare(f.id,otherMember,f.access.id,s.id,{expectedVersion:(await policy(f)).version,confirmed:true,reason:"Not the original sharer"})).rejects.toMatchObject({statusCode:403});
    expect((await service.resource(f.id,f.mentor,f.access.id,s.id))).toMatchObject({ canComment: false, accessMode: "VIEW" });
    await expect(service.comment(f.id,f.mentor,f.access.id,message({shareId:s.id,kind:"COMMENT"}))).rejects.toMatchObject({statusCode:403});
    expect((await service.workspace(f.id,f.mentor)).policies[0]!.shares.map(s=>s.resourceId)).toEqual([p.id]);
    expect(JSON.stringify(await service.workspace(f.id,f.mentor))).not.toContain(unrelated.title);
    expect((await simpleShare(f,p.id,"COMMENT")).id).toBe(s.id);
    await service.comment(f.id,f.mentor,f.access.id,message({shareId:s.id,kind:"COMMENT",body:"Specific paper feedback"}));
    await simpleShare(f,p.id,"VIEW");
    await expect(service.comment(f.id,f.mentor,f.access.id,message({shareId:s.id,kind:"COMMENT"}))).rejects.toMatchObject({statusCode:403});
    expect((await service.feedback(f.id,f.mentor,f.access.id)).items[0]!.body).toBe("Specific paper feedback");
    expect(await db.mentorResourceShare.count({where:{accessId:f.access.id,resourceId:p.id,revokedAt:null}})).toBe(1);
  });

  it("paginates feedback within the requested share without hiding it behind unrelated conversations", async () => {
    const f=await fixture(), p=await paper(f), q=await paper(f,"Second paper");
    const a=await simpleShare(f,p.id), b=await simpleShare(f,q.id);
    await db.mentorFeedback.createMany({data:[...Array.from({length:21},(_,index)=>({projectId:f.id,accessId:f.access.id,shareId:a.id,authorId:f.mentor,kind:"COMMENT",body:"Paper-specific feedback "+index,clientKey:randomUUID(),createdAt:new Date(Date.now()-60000-index*1000)})),...Array.from({length:22},(_,index)=>({projectId:f.id,accessId:f.access.id,shareId:b.id,authorId:f.mentor,kind:"COMMENT",body:"Other paper feedback "+index,clientKey:randomUUID()}))]});
    const first=await service.feedback(f.id,f.mentor,f.access.id,1,a.id), second=await service.feedback(f.id,f.mentor,f.access.id,2,a.id);
    expect(first).toMatchObject({total:21,hasNext:true});expect(first.items).toHaveLength(20);expect(second).toMatchObject({total:21,hasNext:false});expect(second.items).toHaveLength(1);
    expect([...first.items,...second.items].every(item=>item.shareId===a.id)).toBe(true);
    expect(new Set([...first.items,...second.items].map(item=>item.id)).size).toBe(21);
    expect((await service.feedback(f.id,f.owner,f.access.id,1,a.id)).total).toBe(21);
    await expect(service.feedback(f.id,f.mentor,f.access.id,1,randomUUID())).rejects.toMatchObject({statusCode:404});
    await expect(service.feedback(f.id,f.outsider,f.access.id,1,a.id)).rejects.toMatchObject({statusCode:404});
    const foreign=await fixture(), foreignShare=await simpleShare(foreign,(await paper(foreign)).id);
    await expect(service.feedback(f.id,f.mentor,f.access.id,1,foreignShare.id)).rejects.toMatchObject({statusCode:404});
    await service.unshare(f.id,f.owner,f.access.id,a.id,{expectedVersion:(await policy(f)).version,confirmed:true,reason:"No longer shared"});
    await expect(service.feedback(f.id,f.mentor,f.access.id,1,a.id)).rejects.toMatchObject({statusCode:404});
    expect(await db.mentorFeedback.count({where:{shareId:a.id}})).toBe(21);
  });
  it("deduplicates simultaneous paper shares, their events and notifications", async () => {
    const f=await fixture(),p=await paper(f),version=(await policy(f)).version;
    const input={kind:"PAPER" as const,resourceId:p.id,accessMode:"COMMENT" as const,expectedVersion:version};
    const [a,b]=await Promise.all([service.share(f.id,f.owner,f.access.id,input),service.share(f.id,f.owner,f.access.id,input)]);
    expect(a.id).toBe(b.id);
    expect(await db.mentorAccessEvent.count({where:{accessId:f.access.id,type:"RESOURCE_SHARED"}})).toBe(1);
    expect(await db.notification.count({where:{type:"MENTOR_RESOURCE_SHARED",userId:f.mentor,targetUuid:f.id}})).toBe(1);
  });
  it("enforces project/recipient scope, revocation and relationship end in the cross-project inbox", async () => {
    const f=await fixture(),other=await fixture(),pending=await fixture({pending:true});
    const p=await paper(f),q=await paper(other),pendingPaper=await paper(pending);
    await expect(simpleShare(pending,pendingPaper.id)).rejects.toMatchObject({statusCode:409});
    await expect(simpleShare(f,q.id)).rejects.toMatchObject({statusCode:400});
    await expect(simpleShare(f,p.id,"COMMENT",f.outsider)).rejects.toMatchObject({statusCode:404});
    const s=await simpleShare(f,p.id);
    await expect(service.resource(f.id,other.mentor,f.access.id,s.id)).rejects.toMatchObject({statusCode:404});
    expect((await service.inbox(f.mentor)).items.map(i=>i.id)).toContain(s.id);
    const input={expectedVersion:(await policy(f)).version,reason:"Resource no longer needed",confirmed:true as const};
    await service.unshare(f.id,f.owner,f.access.id,s.id,input); await service.unshare(f.id,f.owner,f.access.id,s.id,input);
    expect((await service.inbox(f.mentor)).items.map(i=>i.id)).not.toContain(s.id);
    await expect(service.resource(f.id,f.mentor,f.access.id,s.id)).rejects.toMatchObject({statusCode:404});
    const second=await simpleShare(f,p.id); await revoke(f);
    expect((await service.inbox(f.mentor)).items.map(i=>i.id)).not.toContain(second.id);
    await expect(service.resource(f.id,f.mentor,f.access.id,second.id)).rejects.toMatchObject({statusCode:404});
  });
  it("searches every authorized page by title, author and DOI and preserves project scopes", async () => {
    const f = await fixture(), p = await paper(f, "Oldest shared methodology");
    await db.paper.update({ where: { id: p.id }, data: { doi: "10.5555/mentor-search-" + p.id, journalName: "Methods Journal", paperLink: "https://example.org/research" } });
    await db.paperAuthor.create({ data: { paperId: p.id, displayName: "Nguyen Searchable Author", position: 1 } });
    const old = await simpleShare(f, p.id);
    const extra = Array.from({ length: 21 }, (_, i) => ({ id: randomUUID(), title: `Recent unrelated paper ${i}`, publicationYear: 2026, primaryProvider: "user" }));
    await db.paper.createMany({ data: extra });
    await db.projectPaper.createMany({ data: extra.map(paper => ({ projectId: f.id, paperId: paper.id, addedById: f.owner })) });
    await db.mentorResourceShare.createMany({ data: extra.map(paper => ({ projectId: f.id, accessId: f.access.id, kind: "PAPER", resourceId: paper.id, title: paper.title, content: "Shared abstract", sharedById: f.owner, accessMode: "VIEW" })) });
    expect((await service.inbox(f.mentor)).items.map(i => i.id)).not.toContain(old.id);
    for (const q of ["oldest shared", "SEARCHABLE AUTHOR", p.id]) {
      const result = await service.inbox(f.mentor, 1, { q });
      expect(result.items.map(i => i.id)).toEqual([old.id]);
      expect(result.unfilteredTotal).toBe(22);
      expect(result.items[0]?.resource.paper?.authors).toEqual(["Nguyen Searchable Author"]);
      expect(result.items[0]?.sharedByName).toBe("Chủ dự án");
    }
    expect((await service.inbox(f.mentor, 1, { q: "%" })).total).toBe(0);
    expect((await service.inbox(f.mentor, 1, { projectId: randomUUID() })).total).toBe(0);
    const other = await createProjectFixture({ data: { title: "Second research team", ownerId: f.owner, status: "ACTIVE", mentorshipSummary: "Published research abstract about evaluation methods and study design", mentorshipNeeds: "Study design", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const request = await consent.request(other.id, f.owner, { message: "Please advise our other research team", idempotencyKey: randomUUID(), mentorUserId: f.mentor, access: advisor() });
    await consent.accept(other.id, request.id, f.mentor, "Agreed", request.accessPolicy?.version);
    const access = await db.mentorAccess.findUniqueOrThrow({ where: { requestId: request.id } });
    await db.projectPaper.create({ data: { projectId: other.id, paperId: p.id, addedById: f.owner } });
    const second = await service.share(other.id, f.owner, access.id, { kind: "PAPER", resourceId: p.id, accessMode: "VIEW", expectedVersion: access.version });
    expect((await service.inbox(f.mentor, 1, { q: "searchable author" })).items.map(i => i.id).sort()).toEqual([old.id, second.id].sort());
    expect((await service.inbox(f.mentor, 1, { projectId: other.id })).items.map(i => i.id)).toEqual([second.id]);
    await service.comment(f.id, f.mentor, f.access.id, message({ shareId: old.id, kind: "COMMENT" }));
    expect((await service.feedback(other.id, f.mentor, access.id, 1, second.id)).total).toBe(0);
    await expect(service.comment(other.id, f.mentor, access.id, message({ shareId: old.id, kind: "COMMENT" }))).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.paperShares(f.id, f.mentor, p.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(mentorResourceInboxSchema.safeParse({ projectId: "bad" }).success).toBe(false);
    expect(mentorPaperShareSchema.safeParse({ kind: "PAPER", resourceId: p.id, accessMode: "COMMENT", expectedVersion: 1, message: "x".repeat(2001) }).success).toBe(false);
  });
  it("keeps the share note and paper conversation, notifies each recipient once and preserves history on revoke", async () => {
    const f = await fixture(), p = await paper(f);
    const shared = await service.share(f.id, f.owner, f.access.id, { kind: "PAPER", resourceId: p.id, accessMode: "COMMENT", message: "Please assess this method", expectedVersion: (await policy(f)).version });
    expect((await service.resource(f.id, f.mentor, f.access.id, shared.id)).message).toBe("Please assess this method");
    expect((await service.inbox(f.mentor)).items[0]?.resource.message).toBe("Please assess this method");
    const input = message({ shareId: shared.id, kind: "COMMENT", creditRoles: [], body: "This method fits your research question." });
    const comment = await service.comment(f.id, f.mentor, f.access.id, input);
    await service.comment(f.id, f.mentor, f.access.id, input);
    const notifications = await db.notification.findMany({ where: { type: "MENTOR_PAPER_COMMENT", targetUuid: f.id } });
    expect(notifications.map(n => n.userId).sort()).toEqual([f.owner, f.member].sort());
    expect(notifications.every(n => n.paperId === p.id)).toBe(true);
    await service.comment(f.id, f.member, f.access.id, message({ shareId: shared.id, kind: "COMMENT", creditRoles: [], replyToId: comment.id }));
    expect(await db.notification.count({ where: { type: "MENTOR_PAPER_REPLY", userId: f.mentor, targetUuid: f.id } })).toBe(1);
    await expect(simpleShare(f, p.id, "VIEW", f.member)).rejects.toMatchObject({ statusCode: 403 });
    await simpleShare(f, p.id, "VIEW");
    expect((await service.resource(f.id, f.mentor, f.access.id, shared.id)).message).toBe("Please assess this method");
    expect((await service.resource(f.id, f.owner, f.access.id, shared.id)).canComment).toBe(true);
    await service.unshare(f.id, f.owner, f.access.id, shared.id, { expectedVersion: (await policy(f)).version, confirmed: true, reason: "Stop this direct share" });
    expect((await service.paperShares(f.id, f.owner, p.id)).items.map(i => i.resource.id)).toContain(shared.id);
    expect((await service.feedback(f.id, f.owner, f.access.id, 1, shared.id)).total).toBe(2);
    expect((await service.resource(f.id, f.owner, f.access.id, shared.id)).canComment).toBe(false);
    expect(await db.projectTask.count({ where: { projectId: f.id } })).toBe(0);
    expect(await db.paper.count({ where: { id: p.id } })).toBe(1);
  });
  it.skipIf(process.env.MENTOR_SHARING_BROWSER !== "1")("shares, comments, downgrades and revokes a real resource through two browser sessions", async () => {
    const f=await fixture(), p=await paper(f,"Browser evaluation methods");
    const {PDFDocument,StandardFonts}=await import("pdf-lib"); const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);const page=pdf.addPage([595,842]);page.drawText("Pinned research paper for mentor review",{x:50,y:760,size:18,font});page.drawText("Methods and evaluation evidence. This exact PDF was shared by the team.",{x:50,y:720,size:11,font});const content=new Uint8Array(await pdf.save());
    await db.projectPaperFile.create({data:{projectId:f.id,paperId:p.id,uploadedById:f.owner,content,sha256:"c".repeat(64),byteSize:content.length}});
    const { runMentorSharingBrowser } = await import("./mentor-sharing.browser.js");
    const app=express();app.use(express.json());app.use("/projects/:id/mentor-access",requireAuth,mentorAccessRouter);
    app.get("/projects/academic-support/resources",requireAuth,validate(mentorResourceInboxSchema,"query"),async(req,res)=>{const query=mentorResourceInboxSchema.parse(req.query);res.json({data:await service.inbox(req.user!.sub,query.page,query)});});app.use(errorHandler);
    const server=createServer(app);server.listen(0,"127.0.0.1");await once(server,"listening");
    const session=async(id:string)=>{const sessionId=randomUUID();await db.refreshToken.create({data:{userId:id,familyId:sessionId,tokenHash:hashOpaqueToken(randomUUID()),expiresAt:new Date(Date.now()+3600000)}});return {user:{id,systemRole:"USER",fullName:id===f.owner?"Nhóm nghiên cứu":"Cố vấn"},tokens:{accessToken:tokenService.signAccessToken({sub:id,systemRole:"USER",sessionId}).token,refreshToken:"isolated-test-session"}};};
    try { await runMentorSharingBrowser({base:"http://127.0.0.1:"+(server.address() as {port:number}).port,projectId:f.id,paperId:p.id,title:p.title,owner:await session(f.owner),mentor:await session(f.mentor)});expect(await db.mentorFeedback.count({where:{projectId:f.id,body:"Evidence-based browser feedback"}})).toBe(1); }
    finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
  },120000);
  it("pins a paper PDF, refuses guessed IDs and stops private file reads after revocation", async()=>{
    const f=await fixture(),p=await paper(f);
    const old=await db.projectPaperFile.create({data:{projectId:f.id,paperId:p.id,uploadedById:f.owner,content:new Uint8Array(Buffer.from("Pinned private PDF")),sha256:"a".repeat(64),byteSize:18}});
    const shared=await simpleShare(f,p.id,"VIEW");
    await db.projectPaperFile.create({data:{projectId:f.id,paperId:p.id,uploadedById:f.owner,content:new Uint8Array(Buffer.from("New private upload")),sha256:"b".repeat(64),byteSize:18}});
    expect(Buffer.from((await service.paperPdf(f.id,f.mentor,f.access.id,shared.id)).content).toString()).toBe("Pinned private PDF");
    await expect(service.paperPdf(f.id,f.outsider,f.access.id,shared.id)).rejects.toMatchObject({statusCode:404});
    await expect(service.paperPdf(f.id,f.mentor,f.access.id,old.id)).rejects.toMatchObject({statusCode:404});
    await service.unshare(f.id,f.owner,f.access.id,shared.id,{expectedVersion:(await policy(f)).version,reason:"Revoke private paper",confirmed:true});
    await expect(service.paperPdf(f.id,f.mentor,f.access.id,shared.id)).rejects.toMatchObject({statusCode:404});
    await expect(db.mentorResourceShare.update({where:{id:shared.id},data:{content:"Overwrite research evidence"}})).rejects.toThrow();
  });
  it("exposes only the public preview and proposed policy before two-way consent", async () => {
    const f = await fixture({ pending: true }); await share(f);
    const invitation = (await consent.list(f.id, f.mentor)).requests[0]!;
    expect(invitation.project).toMatchObject({ title: "Mentor access test", summary: "Published research abstract about evaluation methods and study design", teamMemberCount: 2, mentoringNeeds: "Study design" });
    expect(invitation.actions.openProject).toBe(false);
    expect(Object.keys(invitation.project!).sort()).toEqual(["id", "title", "summary", "teamMemberCount", "researchAreas", "mentoringNeeds", "methodologies", "stage", "expertise", "discovery"].sort());
    expect(invitation.accessPolicy?.permissions).toContain("MENTOR_CHAT");
    expect(JSON.stringify(invitation)).not.toContain("PRIVATE-TEAM");
    expect(JSON.stringify(invitation)).not.toContain("Only the published study design");
    await expect(service.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
    await consent.accept(f.id, f.request.id, f.mentor, "Accepted after preview", (await policy(f)).version);
    const view = await service.workspace(f.id, f.mentor);
    expect(view.canManage).toBe(false); expect(view.policies[0]!.shares).toHaveLength(1);
    expect(view.policies[0]!.policy.effective).toBe(true);
    expect(await db.projectMember.count({ where: { projectId: f.id, userId: f.mentor } })).toBe(0);
  });
  it("counts only active team members and the owner once, without revealing their identities", async () => {
    const f = await fixture({ pending: true });
    expect((await consent.settings(f.id, f.owner)).teamMemberCount).toBe(2);
    await db.projectMember.update({ where: { projectId_userId: { projectId: f.id, userId: f.member } }, data: { status: "LEFT" } });
    const preview = (await consent.mine(f.mentor, { view: "incoming" })).requests.find(r => r.id === f.request.id)!.project!;
    expect(preview.teamMemberCount).toBe(2); // Sent aggregate stays part of the immutable invitation.
    expect((await consent.settings(f.id, f.owner)).teamMemberCount).toBe(1);
    expect(JSON.stringify(preview)).not.toContain(f.member);
    await expect(consent.settings(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.catalog(f.id, f.mentor, { page: 1, q: "", kind: "MANUSCRIPT" })).rejects.toMatchObject({ statusCode: 404 });
  });
  it("provides accepted mentors basic context and the active team while keeping internal data private", async () => {
    const f = await fixture();
    const departed = await user("Departed teammate");
    await db.projectMember.create({ data: { projectId: f.id, userId: departed, status: "LEFT" } });
    const view = await service.workspace(f.id, f.mentor);
    expect(view.basics).toMatchObject({ summary: "Published research abstract about evaluation methods and study design", status: "ACTIVE" });
    expect(view.basics!.team.map(p => p.id).sort()).toEqual([f.owner, f.member].sort());
    expect(view.basics!.team.find(p => p.id === f.owner)?.role).toBe("OWNER");
    for (const person of view.basics!.team) {
      expect(Object.keys(person).sort()).toEqual(["academicRole", "avatarUrl", "department", "headline", "id", "institutionName", "name", "profileAccessible", "programName", "publicHandle", "researchInterests", "role", "skills"]);
      expect(person).not.toHaveProperty("email");
      expect(person).not.toHaveProperty("verificationEvidence");
    }
    expect(JSON.stringify(view)).not.toContain("PRIVATE-TEAM-DESCRIPTION");
    expect(JSON.stringify(view)).not.toContain("@example");
    await expect(service.workspace(f.id, f.outsider)).rejects.toMatchObject({ statusCode: 404 });
    await revoke(f);
    await expect(service.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("lists only the signed-in mentor's assigned tasks within the current project and effective policy", async () => {
    const f = await fixture(), other = await fixture();
    const create = (projectId: string, assigneeId: string | null, title: string, deletedAt: Date | null = null) => db.projectTask.create({ data: { projectId, assigneeId, title, createdById: f.owner, clientKey: randomUUID(), deletedAt } });
    const mine = await create(f.id, f.mentor, "My assigned task");
    await create(f.id, f.member, "Team task, private");
    await create(f.id, null, "Unassigned task, private");
    await create(f.id, f.mentor, "Deleted task", new Date());
    await create(other.id, f.mentor, "Other project task");
    const legacyId = randomUUID().replaceAll("-", "").slice(0, 24);
    await db.project.update({ where: { id: f.id }, data: { legacyMongoId: legacyId } });
    for (const projectId of [f.id, legacyId]) {
      const page = await service.tasks(projectId, f.mentor);
      expect(page.total).toBe(1);
      expect(page.items.map(task => task.id)).toEqual([mine.id]);
      expect(JSON.stringify(page)).not.toContain("private");
    }
    await expect(service.tasks(f.id, f.outsider)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.tasks(other.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
    await configure(f, { ...advisor(), permissions: ["MENTOR_CHAT"] });
    expect((await service.tasks(f.id, f.mentor)).items.map(task => task.id)).toEqual([mine.id]);
    await revoke(f);
    await expect(service.tasks(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("opens one relationship conversation for the mentor and every active team member without creating project membership", async () => {
    const f = await fixture();
    for (const [actor, body] of [[f.mentor, "Mentor guidance"], [f.owner, "Owner reply"], [f.member, "Member follow-up"]]) {
      await service.comment(f.id, actor!, f.access.id, message({ body, creditRoles: [] }));
    }
    for (const actor of [f.mentor, f.owner, f.member]) {
      expect((await service.feedback(f.id, actor, f.access.id)).items.map(i => i.body).sort()).toEqual(["Mentor guidance", "Owner reply", "Member follow-up"].sort());
    }
    const other = await fixture();
    await expect(service.feedback(f.id, other.mentor, f.access.id)).rejects.toMatchObject({ statusCode: 404 });
    await db.projectMember.update({ where: { projectId_userId: { projectId: f.id, userId: f.member } }, data: { status: "LEFT" } });
    await expect(service.comment(f.id, f.member, f.access.id, message())).rejects.toMatchObject({ statusCode: 404 });
    expect(await db.projectMember.count({ where: { projectId: f.id, userId: f.mentor } })).toBe(0);
  });
  it("uses the same persisted mentor chat through canonical and legacy project URLs", async () => {
    const f = await fixture(), legacyId = randomUUID().replaceAll("-", "").slice(0, 24);
    await db.project.update({ where: { id: f.id }, data: { legacyMongoId: legacyId } });
    const fromMember = await service.comment(legacyId, f.member, f.access.id, message({ body: "Team message from legacy project URL", creditRoles: [] }));
    const fromMentor = await service.comment(f.id, f.mentor, f.access.id, message({ body: "Mentor response from canonical project URL", replyToId: fromMember.id, creditRoles: [] }));
    const mentorView = await service.feedback(f.id, f.mentor, f.access.id);
    const memberView = await service.feedback(legacyId, f.member, f.access.id);
    expect(mentorView.items.map(item => item.id)).toEqual(memberView.items.map(item => item.id));
    expect(mentorView.items.find(item => item.id === fromMentor.id)?.replyToId).toBe(fromMember.id);
    expect((await service.workspace(legacyId, f.mentor)).policies[0]?.policy.id).toBe(f.access.id);
  });
  it("supports mentor-origin offers without allowing self-granted permissions", async () => {
    const f = await fixture({ pending: true, offer: true });
    await expect(consent.accept(f.id, f.request.id, f.mentor)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.configure(f.id, f.mentor, f.access.id, { ...advisor(), expectedVersion: 1, reason: "Grant myself rights" })).rejects.toMatchObject({ statusCode: 404 });
    await consent.accept(f.id, f.request.id, f.owner);
    expect((await service.workspace(f.id, f.mentor)).policies[0]!.shares).toEqual([]);
    expect(await canAccessProjectAsMentor(f.id, f.mentor)).toBe(true);
    await expect(consent.offer(f.id, f.mentor, { message: "Unauthorized self grant", access: advisor() })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("serializes concurrent invitations and replays only the same payload", async () => {
    const f = await fixture({ pending: true }), other = await user("Concurrent mentor", true);
    await consent.cancel(f.id, f.request.id, f.owner);
    const args = { mentorUserId: other, message: "Please help", idempotencyKey: randomUUID(), access: advisor() };
    const results = await Promise.all([consent.request(f.id, f.owner, args), consent.request(f.id, f.owner, args)]);
    expect(results[0]!.id).toBe(results[1]!.id);
    await expect(consent.request(f.id, f.owner, { ...args, access: undefined })).rejects.toMatchObject({ statusCode: 409 });
    await expect(consent.request(f.id, f.owner, { ...args, idempotencyKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("requires a fresh policy version if permissions or shares change before acceptance", async () => {
    const f = await fixture({ pending: true }); await configure(f, { ...advisor(), permissions: ["MENTOR_CHAT"] });
    await expect(consent.accept(f.id, f.request.id, f.mentor, "stale", 1)).rejects.toMatchObject({ statusCode: 409 });
    await expect(consent.accept(f.id, f.request.id, f.mentor)).rejects.toMatchObject({ statusCode: 409 });
    await consent.accept(f.id, f.request.id, f.mentor, "Read current rights", (await policy(f)).version);
    const event = await db.mentorAccessEvent.findFirstOrThrow({ where: { accessId: f.access.id, type: "ACCESS_ACCEPTED" } });
    expect(event.details).toMatchObject({ acceptedPolicyVersion: 2, permissions: ["MENTOR_CHAT"] });
  });
  it("preserves sent brief snapshots in both consent directions and ignores later private edits", async () => {
    for (const offer of [false, true]) {
      const f = await fixture({ pending: true, offer }), receiver = offer ? f.owner : f.mentor;
      const initial = await consent.requestDetail(f.id, f.request.id, receiver);
      expect(initial.previewToken).toMatch(/^[a-f0-9]{64}$/);
      await db.project.update({ where: { id: f.id }, data: { mentorshipSummary: "An updated approved research abstract", description: "PRIVATE-UPDATED-INTERNAL-NOTES" } });
      const current = await consent.requestDetail(f.id, f.request.id, receiver);
      expect(current.previewToken).toBe(initial.previewToken);
      expect(current.project?.summary).toBe(initial.project?.summary);
      await consent.accept(f.id, f.request.id, receiver, "Reviewed the sent abstract", initial.accessPolicy?.version, initial.previewToken);
      await consent.accept(f.id, f.request.id, receiver, "Retry after success", initial.accessPolicy?.version, initial.previewToken);
      expect(await db.mentorRelationship.count({ where: { sourceRequestId: f.request.id } })).toBe(1);
      expect(await db.projectMember.count({ where: { projectId: f.id, userId: f.mentor } })).toBe(0);
    }
  });
  it("loads an invitation by exact ID independently of pagination and authorizes its project", async () => {
    const f = await fixture({ pending: true }), other = await fixture({ pending: true });
    for (const viewer of [f.owner, f.mentor, f.member]) expect((await consent.requestDetail(f.id, f.request.id, viewer)).id).toBe(f.request.id);
    await expect(consent.requestDetail(f.id, f.request.id, f.outsider)).rejects.toMatchObject({ statusCode: 403 });
    await expect(consent.requestDetail(other.id, f.request.id, other.owner)).rejects.toMatchObject({ statusCode: 404 });
    const otherMentor = await user("Another mentor", true), old = await consent.settings(f.id, f.owner);
    await db.project.update({ where: { id: f.id }, data: { mentorshipNeeds: "Changed support request" } });
    await expect(consent.request(f.id, f.owner, { mentorUserId: otherMentor, message: "Please help", expectedPreviewToken: old.previewToken })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.mentorshipRequest.count({ where: { projectId: f.id } })).toBe(1);
  });
  it("keeps declined, cancelled and expired invitations closed without granting access", async () => {
    for (const state of ["DECLINED", "CANCELLED", "EXPIRED"] as const) {
      const f = await fixture({ pending: true });
      if (state === "DECLINED") await consent.decline(f.id, f.request.id, f.mentor);
      else if (state === "CANCELLED") await consent.cancel(f.id, f.request.id, f.owner);
      else { await db.mentorshipRequest.update({ where: { id: f.request.id }, data: { expiresAt: new Date(Date.now() - 1000) } }); await consent.expireRequests(); }
      await expect(consent.accept(f.id, f.request.id, f.mentor)).rejects.toMatchObject({ statusCode: 409 });
      expect(await canAccessProjectAsMentor(f.id, f.mentor)).toBe(false);
      expect((await service.workspace(f.id, f.owner)).policies[0]!.invitationState).toBe(state === "DECLINED" ? "REJECTED" : state);
    }
  });
  it("enforces ownership, project scope and live membership for every access operation", async () => {
    const f = await fixture(), other = await fixture();
    for (const actor of [f.member, f.mentor, f.outsider]) await expect(service.configure(f.id, actor, f.access.id, { ...advisor(), expectedVersion: f.access.version, reason: "Unauthorized grant" })).rejects.toMatchObject({ statusCode: actor === f.outsider ? 404 : 403 });
    await expect(service.workspace(f.id, f.outsider)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.feedback(other.id, other.owner, f.access.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(share(f, { kind: "OVERVIEW", resourceId: other.id, sectionKey: "", title: "Cross project", content: "Forbidden" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.catalog(f.id, f.mentor, { page: 1, q: "", kind: "MANUSCRIPT" })).rejects.toMatchObject({ statusCode: 404 });
    await db.projectMember.update({ where: { projectId_userId: { projectId: f.id, userId: f.member } }, data: { status: "LEFT" } });
    await expect(service.workspace(f.id, f.member)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("resolves legacy authentication IDs to the canonical agreement party", async () => {
    const f = await fixture(), legacyId = randomUUID().replaceAll("-", "").slice(0, 24);
    await db.user.update({ where: { id: f.mentor }, data: { legacyMongoId: legacyId } });
    const view = await service.workspace(f.id, legacyId);
    expect(view.viewerId).toBe(f.mentor);
    const agreement = await service.proposeAgreement(f.id, legacyId, f.access.id, { creditRoles: ["SUPERVISION"], acknowledgement: "Mentor methodology guidance", note: "", clientKey: randomUUID() });
    expect((await service.agreements(f.id, legacyId, f.access.id)).items[0]!.proposedById).toBe(view.viewerId);
    await expect(service.respondAgreement(f.id, legacyId, f.access.id, agreement.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await service.respondAgreement(f.id, f.owner, f.access.id, agreement.id, "ACCEPTED");
  });
  it("shares only the selected manuscript section, with immutable approved text and no source capabilities", async () => {
    const f = await fixture();
    const manuscript = await writing.create(f.id, f.owner, { title: "Private manuscript", template: "BLANK", documentType: "RESEARCH_PAPER", description: "", clientKey: randomUUID() });
    const detail = await writing.detail(f.id, f.owner, manuscript.id);
    const snapshot = await writing.snapshot(f.id, f.owner, manuscript.id, { label: "Internal revision", clientKey: randomUUID(), minimumSequences: {}, reuseUnchanged: true });
    const shared = await share(f, { kind: "MANUSCRIPT", resourceId: manuscript.id, sectionKey: "abstract", title: "Approved abstract", content: "This is the approved abstract only." });
    const view = await service.workspace(f.id, f.mentor), rendered = JSON.stringify(view);
    expect(view.policies[0]!.shares.map(s => s.sectionKey)).toEqual(["abstract"]);
    expect(rendered).not.toContain("This is the approved abstract only.");
    expect((await service.resource(f.id, f.mentor, f.access.id, shared.id)).content).toBe("This is the approved abstract only.");
    for (const secret of ["documentclass", "\\begin", "mainFileId", "manifest", "Internal revision", "PRIVATE-TEAM"]) expect(rendered).not.toContain(secret);
    for (const call of [() => writing.detail(f.id, f.mentor, manuscript.id), () => writing.fileContent(f.id, f.mentor, manuscript.id, detail.mainFileId!), () => writing.snapshots(f.id, f.mentor, manuscript.id), () => writing.export(f.id, f.mentor, manuscript.id), () => writing.export(f.id, f.mentor, manuscript.id, snapshot.id), () => writing.viewSnapshot(f.id, f.mentor, manuscript.id, snapshot.id)]) await expect(call()).rejects.toMatchObject({ statusCode: 404 });
    await expect(share(f, { kind: "MANUSCRIPT", resourceId: manuscript.id, sectionKey: "results", title: "Source", content: "\\documentclass{article}\\begin{document}secret" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(db.mentorResourceShare.update({ where: { id: shared.id }, data: { content: "Mutated" } })).rejects.toThrow();
    expect((await writing.detail(f.id, f.member, manuscript.id)).canWrite).toBe(true);
    await expect(writing.comment(f.id, f.owner, manuscript.id, { snapshotId: snapshot.id, mentorRelationshipId: f.access.relationshipId!, body: "Legacy whole snapshot sharing", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    await service.comment(f.id, f.mentor, f.access.id, message({ shareId: shared.id, kind: "COMMENT" }));
    await service.unshare(f.id, f.owner, f.access.id, shared.id, { expectedVersion: (await policy(f)).version, reason: "Stop sharing abstract", confirmed: true });
    await expect(service.resource(f.id, f.mentor, f.access.id, shared.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.feedback(f.id, f.mentor, f.access.id)).items).toEqual([]);
    expect((await service.feedback(f.id, f.owner, f.access.id)).total).toBe(1);
  });
  it("blocks legacy mentor research, chat, plan and AI workspace entry points", async () => {
    const f = await fixture(); await share(f);
    await expect(consent.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 403 });
    await expect(withWorkspace(f.id, f.mentor, { mentor: true }, async () => "Private team context")).rejects.toMatchObject({ statusCode: 404 });
    expect(await canDeliverWorkspaceNotification({ type: "PROJECT_WORKSPACE_PLAN_SHARED", targetUuid: f.id, userId: f.mentor })).toBe(false);
    expect(await canDeliverWorkspaceNotification({ type: "PROJECT_WORKSPACE_MENTOR_QUESTION", targetUuid: f.id, userId: f.member })).toBe(true);
    expect(await withWorkspace(f.id, f.member, {}, async c => c.role)).toBe("MEMBER");
  });
  it("removes shared content and its feedback immediately, while retaining team audit history", async () => {
    const f = await fixture(); const s = await share(f);
    await service.comment(f.id, f.mentor, f.access.id, message());
    const p = await policy(f);
    await service.unshare(f.id, f.owner, f.access.id, s.id, { expectedVersion: p.version, reason: "No longer needed", confirmed: true });
    expect((await service.workspace(f.id, f.mentor)).policies[0]!.shares).toEqual([]);
    expect(await service.unshare(f.id, f.owner, f.access.id, s.id, { expectedVersion: p.version, reason: "Stale action", confirmed: true })).toEqual({ id: s.id });
    expect(await db.mentorResourceShare.count({ where: { id: s.id } })).toBe(1);
    expect((await service.history(f.id, f.owner, f.access.id)).items.some(e => e.type === "RESOURCE_REVOKED")).toBe(true);
    expect((await service.history(f.id, f.mentor, f.access.id)).items.every(e => Object.keys(e.details).length === 0)).toBe(true);
  });
  it("removes permissions without exposing hidden content or retaining a posting right", async () => {
    const f = await fixture(); const resource = await share(f); await service.comment(f.id, f.mentor, f.access.id, message());
    await configure(f, { preset: "OBSERVER", permissions: [], expiresAt: null });
    expect((await service.workspace(f.id, f.mentor)).policies[0]!.shares).toEqual([]);
    expect((await service.feedback(f.id, f.mentor, f.access.id)).items).toEqual([]);
    await expect(service.resource(f.id, f.mentor, f.access.id, resource.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.comment(f.id, f.mentor, f.access.id, message())).rejects.toMatchObject({ statusCode: 403 });
    expect((await service.feedback(f.id, f.owner, f.access.id)).total).toBe(1);
  });
  it("uses a dedicated idempotent feedback channel and records handling identity and transitions", async () => {
    const f = await fixture(), input = message();
    const [first, retry] = await Promise.all([service.comment(f.id, f.mentor, f.access.id, input), service.comment(f.id, f.mentor, f.access.id, input)]);
    expect(first.id).toBe(retry.id);
    await expect(service.comment(f.id, f.mentor, f.access.id, { ...input, body: "Different" })).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.projectDiscussion.count({ where: { projectId: f.id } })).toBe(0);
    await expect(service.handle(f.id, f.mentor, f.access.id, first.id, { expectedVersion: 1, status: "ACCEPTED", response: "Self handling" })).rejects.toMatchObject({ statusCode: 403 });
    await service.handle(f.id, f.member, f.access.id, first.id, { expectedVersion: 1, status: "ACCEPTED", response: "We will apply this feedback" });
    let row = (await service.feedback(f.id, f.mentor, f.access.id)).items[0]!;
    expect(row).toMatchObject({ status: "ACCEPTED", handledById: f.member, handledByName: "Thành viên", creditRoles: ["SUPERVISION"] });
    expect(row.handledAt).not.toBeNull();
    await service.handle(f.id, f.owner, f.access.id, first.id, { expectedVersion: row.version, status: "RESOLVED", response: "Updated and checked" });
    row = (await service.feedback(f.id, f.mentor, f.access.id)).items[0]!;
    await expect(service.handle(f.id, f.owner, f.access.id, first.id, { expectedVersion: row.version, status: "ACCEPTED", response: "Reopen silently" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(db.mentorFeedback.update({ where: { id: first.id }, data: { body: "Edit immutable advice" } })).rejects.toThrow();
  });
  it("requires both parties for agreements and does not assign authorship or percentages", async () => {
    const f = await fixture(), input = { creditRoles: ["SUPERVISION" as const], acknowledgement: "Thank you for study design guidance", note: "No automatic authorship", clientKey: randomUUID() };
    const proposal = await service.proposeAgreement(f.id, f.mentor, f.access.id, input);
    expect(await service.proposeAgreement(f.id, f.mentor, f.access.id, input)).toEqual(proposal);
    await expect(service.respondAgreement(f.id, f.mentor, f.access.id, proposal.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.respondAgreement(f.id, f.member, f.access.id, proposal.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    await service.respondAgreement(f.id, f.owner, f.access.id, proposal.id, "ACCEPTED");
    expect((await service.agreements(f.id, f.mentor, f.access.id)).items[0]!.status).toBe("ACCEPTED");
    await expect(service.respondAgreement(f.id, f.owner, f.access.id, proposal.id, "REJECTED")).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.projectMember.count({ where: { projectId: f.id, userId: f.mentor } })).toBe(0);
    expect(await db.researchContribution.count({ where: { projectId: f.id } })).toBe(0);
    await expect(db.mentorAgreement.update({ where: { id: proposal.id }, data: { acknowledgement: "Changed after consent" } })).rejects.toThrow();
  });
  it("serializes revocation with comments and permits security revocation on archived projects", async () => {
    const f = await fixture(); await db.project.update({ where: { id: f.id }, data: { status: "ARCHIVED" } });
    await expect(service.revoke(f.id, f.member, f.access.id, { expectedVersion: f.access.version, reason: "Not the owner", confirmed: true })).rejects.toMatchObject({ statusCode: 403 });
    await expect(configure(f, advisor())).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.comment(f.id, f.owner, f.access.id, message())).rejects.toMatchObject({ statusCode: 409 });
    expect((await policy(f)).revokedAt).toBeNull();
    await revoke(f);
    expect((await db.project.findUniqueOrThrow({ where: { id: f.id } })).status).toBe("ARCHIVED");
    expect((await db.mentorRelationship.findUniqueOrThrow({ where: { id: f.access.relationshipId! } })).status).toBe("ENDED");
    expect(await canAccessProjectAsMentor(f.id, f.mentor)).toBe(false);
    await expect(service.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.history(f.id, f.owner, f.access.id)).items[0]!.type).toBe("ACCESS_REVOKED");
    const g = await fixture();
    const results = await Promise.allSettled([revoke(g), service.comment(g.id, g.mentor, g.access.id, message())]);
    expect(results[0]!.status).toBe("fulfilled");
    await expect(service.comment(g.id, g.mentor, g.access.id, message())).rejects.toMatchObject({ statusCode: 404 });
    expect((await consent.list(g.id, g.mentor)).relationships[0]!.actions.openProject).toBe(false);
  });
  it.each(["expiry", "ended", "ineligible"] as const)("revokes mentor access immediately: %s", async scenario => {
      const f = await fixture();
      if (scenario === "expiry") await db.mentorAccess.update({ where: { id: f.access.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      if (scenario === "ended") await consent.end(f.id, f.access.relationshipId!, f.mentor);
      if (scenario === "ineligible") await db.academicProfile.update({ where: { userId: f.mentor }, data: { roleVerificationStatus: "REJECTED" } });
      expect(await canAccessProjectAsMentor(f.id, f.mentor)).toBe(false);
      await expect(service.workspace(f.id, f.mentor)).rejects.toMatchObject({ statusCode: 404 });
      await expect(service.comment(f.id, f.mentor, f.access.id, message())).rejects.toMatchObject({ statusCode: 404 });
      expect((await consent.list(f.id, f.mentor)).relationships[0]!.actions.openProject).toBe(false);
  });
  it("paginates feedback and audit history with stable ordering", async () => {
    const f = await fixture();
    for (let i = 0; i < 23; i++) await service.comment(f.id, f.mentor, f.access.id, message({ body: `Advice ${i}` }));
    const first = await service.feedback(f.id, f.owner, f.access.id, 1), next = await service.feedback(f.id, f.owner, f.access.id, 2);
    expect(first).toMatchObject({ total: 23, pageSize: 20, hasNext: true }); expect(next.items).toHaveLength(3);
    expect(new Set([...first.items, ...next.items].map(i => i.id)).size).toBe(23);
    expect((await service.history(f.id, f.owner, f.access.id)).hasNext).toBe(true);
  });
  it("protects HTTP authentication, schemas, cache behavior and owner-only routes", async () => {
    const f = await fixture(); await share(f);
    const app = express(); app.use(express.json()); app.use("/projects/:id/mentor-access", requireAuth, mentorAccessRouter);
    app.get("/projects/:id/mentorships/:relationshipId", requireAuth, validate(mentorshipParamsSchema, "params"), projectMentorshipController.detail);
    app.use(errorHandler);
    const server = createServer(app); server.listen(0, "127.0.0.1"); await once(server, "listening");
    const sessionId = randomUUID(); await db.refreshToken.create({ data: { userId: f.mentor, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3600000) } });
    const token = tokenService.signAccessToken({ sub: f.mentor, systemRole: "USER", sessionId }).token;
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" }, base = `http://127.0.0.1:${(server.address() as { port: number }).port}/projects/${f.id}/mentor-access`;
    try {
      const detailUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/projects/${f.id}/mentorships/${f.request.id}`;
      expect((await fetch(detailUrl)).status).toBe(401);
      const detail = await fetch(detailUrl, { headers });
      expect(detail.status).toBe(200); expect(detail.headers.get("cache-control")).toBe("private, no-store");
      const invitation = (await detail.json()).data;
      expect(invitation.id).toBe(f.request.id); expect(invitation.previewToken).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(invitation)).not.toContain("PRIVATE-TEAM-DESCRIPTION");
      expect((await fetch(detailUrl.replace(f.request.id, "invalid"), { headers })).status).toBe(400);
      expect((await fetch(base)).status).toBe(401);
        expect((await fetch(`${base}/tasks`)).status).toBe(401);
        expect((await fetch(`${base}/tasks?page=0`, { headers })).status).toBe(400);
        expect((await fetch(`${base}/tasks?assigneeId=${f.member}`, { headers })).status).toBe(400);
        const taskResponse = await fetch(`${base}/tasks`, { headers });
        expect(taskResponse.status).toBe(200);
        expect(taskResponse.headers.get("cache-control")).toBe("private, no-store");
        expect((await taskResponse.json()).data.items).toEqual([]);
      const sharedPaper = await simpleShare(f, (await paper(f)).id);
      await service.comment(f.id, f.mentor, f.access.id, message({ shareId: sharedPaper.id, kind: "COMMENT", body: "Paper-only HTTP feedback" }));
      const feedbackUrl = base + "/" + f.access.id + "/feedback";
      expect((await fetch(feedbackUrl + "?shareId=invalid", { headers })).status).toBe(400);
      expect((await fetch(feedbackUrl + "?shareId=" + randomUUID(), { headers })).status).toBe(404);
      const filteredFeedback = await fetch(feedbackUrl + "?shareId=" + sharedPaper.id, { headers });
      expect(filteredFeedback.status).toBe(200); expect(filteredFeedback.headers.get("cache-control")).toBe("private, no-store");
      const feedbackData = (await filteredFeedback.json()).data;
      expect(feedbackData.total).toBe(1); expect(feedbackData.items[0].shareId).toBe(sharedPaper.id);
      expect((await fetch(`${base}/papers/${sharedPaper.resourceId}/shares`, { headers })).status).toBe(404);
      await simpleShare(f, sharedPaper.resourceId, "VIEW");
      expect((await fetch(feedbackUrl, { method: "POST", headers, body: JSON.stringify(message({ shareId: sharedPaper.id, kind: "COMMENT" })) })).status).toBe(403);
      expect((await fetch(`${base}/${f.access.id}/shares/${randomUUID()}`, { headers })).status).toBe(404);
      const response = await fetch(base, { headers }); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
      expect(JSON.stringify(await response.json())).not.toContain("PRIVATE-TEAM");
      expect((await fetch(`${base}/catalog`, { headers })).status).toBe(404);
      expect((await fetch(`${base}/${f.access.id}`, { method: "PUT", headers, body: JSON.stringify({ ...advisor(), expectedVersion: (await policy(f)).version, reason: "Self grant" }) })).status).toBe(403);
      expect((await fetch(`${base}/${f.access.id}/feedback`, { method: "POST", headers, body: JSON.stringify({ ...message(), administrator: true }) })).status).toBe(400);
        await revoke(f); expect((await fetch(base, { headers })).status).toBe(404);
        expect((await fetch(`${base}/tasks`, { headers })).status).toBe(404);
    } finally { server.close(); server.closeAllConnections(); }
  });
  it("backfills old consent without auto-sharing, preserving old relationships and immutable history", async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL }); await pg.connect();
    try {
      await pg.query("BEGIN");
      await pg.query("CREATE SCHEMA mentor_migration_probe; SET LOCAL search_path TO mentor_migration_probe; CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE projects(id uuid PRIMARY KEY,owner_id uuid); CREATE TABLE mentorship_requests(id uuid PRIMARY KEY,project_id uuid,mentor_user_id uuid); CREATE TABLE mentor_relationships(id uuid PRIMARY KEY,project_id uuid,mentor_user_id uuid,source_request_id uuid,status text,ended_at timestamptz)");
      const owner = randomUUID(), mentor = randomUUID(), project = randomUUID(), request = randomUUID(), relationship = randomUUID();
      await pg.query("INSERT INTO users VALUES($1),($2)", [owner, mentor]); await pg.query("INSERT INTO projects VALUES($1,$2)", [project, owner]);
      await pg.query("INSERT INTO mentorship_requests VALUES($1,$2,$3)", [request, project, mentor]);
      await pg.query("INSERT INTO mentor_relationships VALUES($1,$2,$3,$4,'ACTIVE',NULL)", [relationship, project, mentor, request]);
      await pg.query(readFileSync(new URL("../../../../prisma/migrations/20261028140000_mentor_resource_access/migration.sql", import.meta.url), "utf8"));
      expect((await pg.query("SELECT relationship_id,permissions FROM mentor_access")).rows[0]).toEqual({ relationship_id: relationship, permissions: [] });
      expect((await pg.query("SELECT count(*)::int n FROM mentor_resource_shares")).rows[0].n).toBe(0);
      expect((await pg.query("SELECT status FROM mentor_relationships")).rows[0].status).toBe("ACTIVE");
    } finally { await pg.query("ROLLBACK"); await pg.end(); }
    const f = await fixture(); await expect(db.mentorAccessEvent.deleteMany({ where: { accessId: f.access.id } })).rejects.toThrow();
  });
});
