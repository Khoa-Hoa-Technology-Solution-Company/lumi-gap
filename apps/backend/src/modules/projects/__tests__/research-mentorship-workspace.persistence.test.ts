import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mentorAccessService as access } from "../mentor-access.service.js";
import { mentorWorkspaceService as workspace, mentorWorkHref } from "../mentor-workspace.service.js";
import { mentorFeedbackSchema, mentorFeedbackPageSchema } from "../dto/mentor-access.schema.js";
import { mentorWorkspaceQuerySchema } from "../dto/mentor-workspace.schema.js";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectOverviewService } from "../project-overview.service.js";
import { projectTasksService } from "../project-tasks.service.js";
vi.mock("../../../infrastructure/queue.js", async importOriginal => ({ ...(await importOriginal<typeof import("../../../infrastructure/queue.js")>()), notificationQueue: { add: vi.fn().mockResolvedValue({}) }, aiJobsQueue: { add: vi.fn().mockResolvedValue({}) } }));
const enabled = process.env.RESEARCH_MENTORSHIP_INTEGRATION === "1";
// These scenarios do not exercise uploads. Fail closed if a general-file provider is accidentally used.
vi.mock("../../../infrastructure/file-storage.service.js", () => ({ fileStorageService: new Proxy({}, { get() { return () => { throw Error("External general-file storage is disabled in cross-role tests"); }; } }) }));
if (enabled) { const url = new URL(process.env.DATABASE_URL!); if (!/^\/codex_(?:mentorship_gap_import|mentor_workspace_[a-f0-9]{12})_test$/.test(url.pathname) || !["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "5433") throw Error("Isolated local research mentorship database only"); }

describe("explicit guidance contracts", () => {
  it("validates structured check-ins and never treats an ordinary message as actionable guidance", () => {
    const base = { kind: "MESSAGE", body: "Question about data", clientKey: randomUUID() };
    expect(mentorFeedbackSchema.parse(base).guidance).toBeUndefined();
    expect(mentorFeedbackSchema.safeParse({ ...base, guidance: { type: "CHECK_IN", title: "Progress update", responseRequested: false, checkIn: { completed: "Reviewed sources", difficulties: "", questions: "", nextSteps: "Compare protocols" } } }).success).toBe(true);
    for (const guidance of [{ type: "QUESTION", title: "Research question", responseRequested: false }, { type: "CHECK_IN", title: "Empty update", responseRequested: true }, { type: "QUESTION", title: "Context", responseRequested: true, score: 100 }]) expect(mentorFeedbackSchema.safeParse({ ...base, guidance }).success).toBe(false);
    expect(mentorFeedbackSchema.safeParse({ ...base, replyToId: randomUUID(), guidance: { type: "QUESTION", title: "Nested intent", responseRequested: true } }).success).toBe(false);
    expect(mentorFeedbackPageSchema.safeParse({ threadId: "not-a-uuid" }).success).toBe(false);
  });
  it("preserves plan discussion links and gives guidance a canonical exact-feedback link", () => {
    const row = { id: "GUIDANCE:source", kind: "MENTOR_QUESTION" as const, sourceId: "source", projectId: "project", status: "TODO" as const, assignmentId: null };
    expect(mentorWorkHref(row)).toBe("/projects/project?tab=chat&guidance=1&feedback=source");
    expect(mentorWorkHref({ ...row, id: "QUESTION:source" })).toBe("/projects/project/plan-review?discussion=source");
    expect(mentorWorkspaceQuerySchema.safeParse({ item: `GUIDANCE:${randomUUID()}` }).success).toBe(true);
  });
});

describe.skipIf(!enabled).sequential("continuous mentorship PostgreSQL boundaries", () => {
  const db = getPrisma(), projects: string[] = [];
  afterAll(disconnectPostgres);
  async function user(mentor = false) { const u = await db.user.create({ data: { email: `${randomUUID()}@research-guidance.invalid`, fullName: mentor ? "Research mentor" : "Student researcher", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } }); await db.academicProfile.create({ data: { userId: u.id, academicRole: mentor ? "LECTURER" : "STUDENT", primaryPosition: mentor ? "LECTURER" : "STUDENT", roleVerificationStatus: mentor ? "VERIFIED" : "SELF_DECLARED", positionStatus: mentor ? "VERIFIED" : "NOT_SUBMITTED" } }); return u.id; }
  async function fixture(termsSnapshot?: { proposalKind: string; supportAreas: string[]; needConfirmations: Array<{ needId: string; needTitle: string; response: string }> }) {
    const owner = await user(), mentor = await user(true), stranger = await user(true);
    const project = await createProjectFixture({ data: { ownerId: owner, title: `Research guidance ${randomUUID()}`, status: "ACTIVE" } }); projects.push(project.id);
    const request = await db.mentorshipRequest.create({ data: { projectId: project.id, requestedBy: owner, mentorUserId: mentor, status: "ACCEPTED", ...(termsSnapshot ? { termsSnapshot } : {}) } });
    const relation = await db.mentorRelationship.create({ data: { projectId: project.id, mentorUserId: mentor, sourceRequestId: request.id } });
    const policy = await db.mentorAccess.create({ data: { projectId: project.id, requestId: request.id, relationshipId: relation.id, mentorUserId: mentor, configuredById: owner, permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT", "GAPS_VIEW", "GAPS_COMMENT", "TASKS_VIEW", "TASKS_SUGGEST"] } });
    return { owner, mentor, stranger, project: project.id, policy: policy.id, relation: relation.id };
  }
  type Context = Awaited<ReturnType<typeof fixture>>;
  const post = (f: Context, author: string, input: object) => access.comment(f.project, author, f.policy, mentorFeedbackSchema.parse({ kind: "MESSAGE", body: "Which method would make our experiment reproducible?", clientKey: randomUUID(), ...input }));
  const read = (f: Context, extra = {}) => workspace.read(f.mentor, mentorWorkspaceQuerySchema.parse({ projectId: f.project, status: "ALL", ...extra }));
  const intent = (type: "QUESTION" | "CHECK_IN" | "SUGGESTION" = "QUESTION", responseRequested = true) => ({ type, title: "Reproducible methodology", responseRequested, ...(type === "CHECK_IN" ? { checkIn: { completed: "Reviewed 12 sources", difficulties: "Need a control group", questions: responseRequested ? "Can you check the method?" : "", nextSteps: "Prepare the protocol", agreedFrequency: "Every two weeks, agreed with mentor" } } : {}) });

  it("delivers deduplicated exact-thread notifications to the other party, never a second mentor", async () => {
    const f = await fixture();
    const member = await user(); await db.projectMember.create({ data: { projectId: f.project, userId: member, status: "ACTIVE", role: "MEMBER" } });
    const payload = { guidance: intent("CHECK_IN"), clientKey: randomUUID() };
    const question = await post(f, member, payload); await post(f, member, payload);
    const incoming = await db.notification.findMany({ where: { targetUuid: f.project, type: "MENTOR_GUIDANCE_UPDATED" } });
    expect(incoming).toHaveLength(1); expect(incoming[0]).toMatchObject({ userId: f.mentor, emailPayload: { accessId: f.policy, feedbackId: question.id }, emailStatus: "SKIPPED" });
    await post(f, f.mentor, { replyToId: question.id, body: "Please compare the controls before collecting data." });
    const replies = await db.notification.findMany({ where: { targetUuid: f.project, type: "MENTOR_GUIDANCE_UPDATED", userId: { not: f.mentor } } });
    expect(replies.map(n => n.userId).sort()).toEqual([f.owner, member].sort());
    await access.handle(f.project, member, f.policy, question.id, { expectedVersion: 1, status: "RESOLVED", response: "The group has recorded the revised protocol." });
    const alerts = await db.notification.findMany({ where: { targetUuid: f.project, type: "MENTOR_GUIDANCE_UPDATED" } });
    expect(alerts.filter(n => n.userId === f.mentor)).toHaveLength(2);
    expect(alerts.some(n => n.userId === f.stranger)).toBe(false);
    const { notificationService } = await import("../../notifications/notification.service.js");
    expect((await notificationService.list(f.mentor, "user")).find(n => n.type === "MENTOR_GUIDANCE_UPDATED")).toMatchObject({ mentorAccessId: f.policy, mentorFeedbackId: question.id });
  });

  it("validates public paper recommendations without sharing private papers or automatically adding literature", async () => {
    const f = await fixture();
    await db.mentorAccess.update({ where: { id: f.policy }, data: { permissions: { push: ["PAPERS_VIEW", "PAPERS_SUGGEST"] } } });
    const publicPaper = await db.paper.create({ data: { title: "Public comparison protocol", dataStatus: "active", publicationYear: 2025, primaryProvider: "user" } });
    const hidden = await db.paper.create({ data: { title: "PRIVATE unpublished research", dataStatus: "draft", publicationYear: 2025, primaryProvider: "user" } });
    await expect(post(f, f.mentor, { guidance: { ...intent("SUGGESTION"), recommendedPaperId: hidden.id } })).rejects.toMatchObject({ statusCode: 404 });
    const suggestion = await post(f, f.mentor, { guidance: { ...intent("SUGGESTION"), recommendedPaperId: publicPaper.id } });
    let view = await access.feedback(f.project, f.owner, f.policy, 1, undefined, { threadId: suggestion.id });
    expect(view.items[0]).toMatchObject({ recommendedPaper: { id: publicPaper.id, title: publicPaper.title, inProject: false } });
    expect(await db.projectPaper.count({ where: { projectId: f.project } })).toBe(0);
    await db.projectPaper.create({ data: { projectId: f.project, paperId: publicPaper.id, addedById: f.owner } });
    const mentorView = await access.feedback(f.project, f.mentor, f.policy, 1, undefined, { threadId: suggestion.id });
    expect(mentorView.items[0]!.recommendedPaper?.inProject).toBe(false);
    await db.paper.update({ where: { id: publicPaper.id }, data: { dataStatus: "draft" } });
    view = await access.feedback(f.project, f.owner, f.policy, 1, undefined, { threadId: suggestion.id });
    expect(view.items[0]!.recommendedPaper).toBeNull();
    expect(JSON.stringify(view)).not.toContain(publicPaper.title);
  });

  it("prevents team members creating requests a mentor cannot read, and suppresses revoked notification delivery", async () => {
    const f = await fixture();
    const share = await db.mentorResourceShare.create({ data: { accessId: f.policy, projectId: f.project, kind: "SUBMISSION", resourceId: randomUUID(), title: "Unapproved submission", content: "Private research", sharedById: f.owner } });
    await expect(post(f, f.owner, { shareId: share.id, guidance: intent() })).rejects.toMatchObject({ statusCode: 403 });
    const question = await post(f, f.owner, { guidance: intent() });
    const alert = await db.notification.findFirstOrThrow({ where: { targetUuid: f.project, userId: f.mentor, type: "MENTOR_GUIDANCE_UPDATED" } });
    const { canDeliverWorkspaceNotification } = await import("../workspace-notification-access.js");
    expect(await canDeliverWorkspaceNotification(alert)).toBe(true);
    await db.mentorAccess.update({ where: { id: f.policy }, data: { permissions: ["OVERVIEW_VIEW"] } });
    await expect(post(f, f.owner, { guidance: intent() })).rejects.toMatchObject({ statusCode: 403 });
    expect(await canDeliverWorkspaceNotification(alert)).toBe(false);
    await db.mentorAccess.update({ where: { id: f.policy }, data: { revokedAt: new Date() } });
    expect(await canDeliverWorkspaceNotification(alert)).toBe(false);
    expect(await db.mentorFeedback.count({ where: { projectId: f.project } })).toBe(1);
    expect(await db.mentorFeedback.findUnique({ where: { id: question.id } })).not.toBeNull();
  });

  it("selects a gap by exact project-scoped identity and limits legacy notices to explicitly shared recipients", async () => {
    const f = await fixture(), other = await fixture();
    const fields = { userId: f.owner, projectId: f.project, title: "Same title, distinct evidence", topic: "Research", normalizedTopic: "research", description: "A candidate needing evidence.", rationale: "Needs validation", source: "PROJECT", origin: "HUMAN" };
    const gap = await db.researchGap.create({ data: fields }); await db.researchGap.create({ data: fields });
    const catalog = await access.catalog(f.project, f.owner, { page: 1, q: "", kind: "GAP", resourceId: gap.id });
    expect(catalog.items).toHaveLength(1); expect(catalog.items[0]!.content).toContain("v1");
    expect((await access.catalog(other.project, other.owner, { page: 1, q: "", kind: "GAP", resourceId: gap.id })).items).toHaveLength(0);
    await db.mentorResourceShare.create({ data: { accessId: f.policy, projectId: f.project, kind: "GAP", resourceId: gap.id, title: gap.title, content: catalog.items[0]!.content, sharedById: f.owner } });
    const request = await db.mentorshipRequest.create({ data: { projectId: f.project, requestedBy: f.owner, mentorUserId: f.stranger, status: "ACCEPTED" } });
    const relation = await db.mentorRelationship.create({ data: { projectId: f.project, mentorUserId: f.stranger, sourceRequestId: request.id } });
    await db.mentorAccess.create({ data: { projectId: f.project, requestId: request.id, relationshipId: relation.id, mentorUserId: f.stranger, configuredById: f.owner, permissions: ["GAPS_VIEW", "MENTOR_CHAT"] } });
    const { projectGapResearchService } = await import("../project-gap-research.service.js");
    await projectGapResearchService.guidance(f.project, f.owner, gap.id, { note: "Historical gap note remains scoped", expectedVersion: 1, clientKey: randomUUID() });
    const notices = await db.notification.findMany({ where: { targetUuid: f.project, type: "PROJECT_WORKSPACE_GAP_GUIDANCE" } });
    expect(notices.map(notice => notice.userId)).toEqual([f.mentor]);
    expect(await db.researchGap.count({ where: { projectId: f.project } })).toBe(2);
  });

  it.skipIf(process.env.CROSS_ROLE_MENTORSHIP_BROWSER !== "1")("completes persisted guidance workflows in five authenticated browser contexts", async () => {
    const f = await fixture();
    const member = await user(); await db.projectMember.create({ data: { projectId: f.project, userId: member, role: "MEMBER", status: "ACTIVE" } });
    await db.mentorAccess.update({ where: { id: f.policy }, data: { permissions: { push: ["PAPERS_VIEW", "PAPERS_SUGGEST"] } } });
    const request = await db.mentorshipRequest.create({ data: { projectId: f.project, requestedBy: f.owner, mentorUserId: f.stranger, status: "ACCEPTED" } });
    const relation = await db.mentorRelationship.create({ data: { projectId: f.project, mentorUserId: f.stranger, sourceRequestId: request.id } });
    await db.mentorAccess.create({ data: { projectId: f.project, requestId: request.id, relationshipId: relation.id, mentorUserId: f.stranger, configuredById: f.owner, permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"] } });
    const outsider = await user();
    const paper = await db.paper.create({ data: { title: "Cross-role published evaluation protocol", dataStatus: "active", publicationYear: 2025, primaryProvider: "user" } });
    const { tokenService, hashOpaqueToken } = await import("../../auth/token.service.js");
    const session = async (id: string) => {
      const sessionId = randomUUID(); await db.refreshToken.create({ data: { userId: id, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3600000) } });
      return { user: { id, systemRole: "USER", fullName: "Research participant", emailVerifiedAt: new Date().toISOString(), onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"] }, tokens: { accessToken: tokenService.signAccessToken({ sub: id, systemRole: "USER", sessionId }).token, refreshToken: "isolated-test-session" } };
    };
    const { createApp } = await import("../../../app.js");
    const { createServer } = await import("node:http");
    const { once } = await import("node:events");
    const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
    try {
      const { runCrossRoleMentorship } = await import("./mentorship-cross-role.browser.js");
      const gap = await db.researchGap.create({ data: { userId: f.owner, projectId: f.project, title: "Controls in reproducible research", topic: "Research methods", normalizedTopic: "research methods", description: "The team needs to compare the control assumptions in prior work.", rationale: "A candidate direction requiring source validation.", source: "PROJECT", origin: "HUMAN" } });
      await runCrossRoleMentorship({ base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, projectId: f.project, accessId: f.policy, paperId: paper.id, gapId: gap.id, owner: await session(f.owner), member: await session(member), mentor: await session(f.mentor), mentorB: await session(f.stranger), outsider: await session(outsider) });
      expect(await db.mentorFeedback.count({ where: { projectId: f.project, response: "We implemented the comparison protocol and recorded the results.", status: "RESOLVED" } })).toBe(1);
      expect(await db.projectTask.count({ where: { projectId: f.project, targetKind: "MENTOR_FEEDBACK" } })).toBe(1);
      expect(await db.projectPaper.count({ where: { projectId: f.project, paperId: paper.id } })).toBe(1);
      expect(await db.notification.count({ where: { targetUuid: f.project, type: "MENTOR_GUIDANCE_UPDATED", userId: f.stranger } })).toBe(0);
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  }, 240000);

  it("deduplicates intent, keeps chat out of work and follows mentor/team turn-taking until resolved", async () => {
    const f = await fixture(); await post(f, f.owner, { body: "Hello team" });
    const clientKey = randomUUID(), payload = { guidance: intent(), clientKey };
    const question = await post(f, f.owner, payload); expect(await post(f, f.owner, payload)).toEqual(question);
    await expect(post(f, f.owner, { ...payload, guidance: { ...intent(), title: "Changed intent" } })).rejects.toMatchObject({ statusCode: 409 });
    let work = await read(f); expect(work.items).toHaveLength(1); expect(work.items[0]).toMatchObject({ id: `GUIDANCE:${question.id}`, sourceId: question.id, kind: "MENTOR_QUESTION", status: "TODO", needsAction: true });
    expect((await read(f, { item: `GUIDANCE:${question.id}` })).meta.total).toBe(1);
    const mentorReply = await post(f, f.mentor, { replyToId: question.id, body: "Start by defining the comparison group." });
    work = await read(f); expect(work.items[0]).toMatchObject({ status: "WAITING", needsAction: false });
    expect((await read(f, { status: "ACTIONABLE" })).meta.total).toBe(0);
    await post(f, f.owner, { replyToId: mentorReply.id, body: "Should that group use the same dataset?" });
    expect((await read(f)).items[0]).toMatchObject({ status: "TODO", needsAction: true });
    const feedback = await access.feedback(f.project, f.owner, f.policy, 1, undefined, { threadId: question.id });
    expect(feedback.items.some(item => item.replyToId === mentorReply.id)).toBe(true);
    const root = feedback.items.find(item => item.id === question.id)!;
    await expect(access.handle(f.project, f.mentor, f.policy, root.id, { expectedVersion: root.version, status: "RESOLVED", response: "Closed by mentor" })).rejects.toMatchObject({ statusCode: 403 });
    await access.handle(f.project, f.owner, f.policy, root.id, { expectedVersion: root.version, status: "RESOLVED", response: "The group has agreed on the protocol." });
    expect((await read(f)).items[0]).toMatchObject({ status: "DONE", needsAction: false });
    await expect(post(f, f.mentor, { replyToId: mentorReply.id })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("puts only response-requested check-ins in the queue and preserves structured content", async () => {
    const f = await fixture({ proposalKind: "INVITATION", supportAreas: [], needConfirmations: [{ needId: "method", needTitle: "Reproducible methodology", response: "CAN_SUPPORT" }, { needId: "analysis", needTitle: "Data analysis still needs discussion", response: "NEEDS_DISCUSSION" }] });
    expect((await access.workspace(f.project, f.mentor)).policies[0]!.confirmedSupportNeeds).toEqual(["Reproducible methodology"]);
    await post(f, f.owner, { guidance: intent("CHECK_IN", false) });
    const actionable = await post(f, f.owner, { guidance: intent("CHECK_IN", true) });
    expect((await read(f)).items.map(item => item.sourceId)).toEqual([actionable.id]);
    const topics = await access.feedback(f.project, f.mentor, f.policy, 1, undefined, { guidanceOnly: "true" });
    expect(topics.total).toBe(2); expect(topics.items.every(item => item.guidance?.checkIn?.completed === "Reviewed 12 sources")).toBe(true);
  });
  it("keeps contextual questions scoped to active shares and isolates another mentor and project", async () => {
    const f = await fixture(), other = await fixture();
    const share = await db.mentorResourceShare.create({ data: { accessId: f.policy, projectId: f.project, kind: "OVERVIEW", resourceId: f.project, title: "Authorized project direction", content: "Shared overview", sharedById: f.owner } });
    const question = await post(f, f.owner, { shareId: share.id, guidance: intent() });
    expect((await read(f)).items[0]!.sourceId).toBe(question.id);
    const secondRequest = await db.mentorshipRequest.create({ data: { projectId: f.project, requestedBy: f.owner, mentorUserId: f.stranger, status: "ACCEPTED" } });
    const secondRelation = await db.mentorRelationship.create({ data: { projectId: f.project, mentorUserId: f.stranger, sourceRequestId: secondRequest.id } });
    await db.mentorAccess.create({ data: { projectId: f.project, requestId: secondRequest.id, relationshipId: secondRelation.id, mentorUserId: f.stranger, configuredById: f.owner, permissions: ["MENTOR_CHAT", "OVERVIEW_VIEW"] } });
    expect((await workspace.read(f.stranger, mentorWorkspaceQuerySchema.parse({ projectId: f.project, status: "ALL" }))).items).toHaveLength(0);
    await expect(access.feedback(f.project, f.stranger, f.policy, 1)).rejects.toThrow();
    await expect(access.feedback(other.project, other.mentor, other.policy, 1, undefined, { threadId: question.id })).rejects.toThrow();
    await expect(post(f, f.owner, { shareId: randomUUID(), guidance: intent() })).rejects.toThrow();
    await db.mentorResourceShare.update({ where: { id: share.id }, data: { revokedAt: new Date() } });
    expect((await read(f)).items).toHaveLength(0);
    expect((await access.feedback(f.project, f.mentor, f.policy, 1, undefined, { guidanceOnly: "true" })).total).toBe(0);
    await expect(post(f, f.mentor, { replyToId: question.id, shareId: share.id })).rejects.toThrow();
  });
  it("honors view-only paper access for guidance and removes the response obligation after downgrade", async () => {
    const f = await fixture();
    const share = await db.mentorResourceShare.create({ data: { accessId: f.policy, projectId: f.project, kind: "PAPER", resourceId: f.project, accessMode: "COMMENT", title: "Shared paper", content: "Authorized text", sharedById: f.owner } });
    const question = await post(f, f.owner, { shareId: share.id, guidance: intent() });
    expect((await read(f)).items.some(item => item.sourceId === question.id)).toBe(true);
    await db.mentorResourceShare.update({ where: { id: share.id }, data: { accessMode: "VIEW" } });
    expect((await read(f)).items.some(item => item.sourceId === question.id)).toBe(false);
    await expect(post(f, f.mentor, { shareId: share.id, replyToId: question.id })).rejects.toMatchObject({ statusCode: 403 });
    await expect(post(f, f.owner, { shareId: share.id, guidance: intent() })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("creates existing team-managed Tasks with source-feedback attribution without giving mentors management rights", async () => {
    const f = await fixture(); const suggestion = await post(f, f.mentor, { guidance: intent("SUGGESTION"), body: "Specify the protocol before collecting data." });
    expect((await read(f)).items[0]).toMatchObject({ status: "WAITING", needsAction: false });
    const taskInput = { title: "Draft the research protocol", description: "Based on mentor guidance", status: "TODO" as const, blockedReason: "", assigneeId: null, milestoneId: null, dueAt: null, link: { kind: "MENTOR_FEEDBACK" as const, id: suggestion.id }, clientKey: randomUUID() };
    await expect(projectTasksService.save(f.project, f.mentor, taskInput)).rejects.toThrow();
    expect((await projectOverviewService.artifactHref(f.project, f.owner, { kind: "MENTOR_FEEDBACK", id: suggestion.id })).href).toContain(`mentorAccess=${f.policy}&feedback=${suggestion.id}`);
    const task = await projectTasksService.save(f.project, f.owner, taskInput); expect(await projectTasksService.save(f.project, f.owner, taskInput)).toEqual(task);
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ assigneeId: null, targetKind: "MENTOR_FEEDBACK", targetId: suggestion.id, createdById: f.owner });
    const team = await access.feedback(f.project, f.owner, f.policy, 1, undefined, { guidanceOnly: "true" }); expect(team.items[0]!.relatedTasks?.[0]?.id).toBe(task.id);
    const mentor = await access.feedback(f.project, f.mentor, f.policy, 1, undefined, { guidanceOnly: "true" }); expect(mentor.items[0]!.relatedTasks).toBeUndefined();
  });
  it("paginates topics independently of chat and denies reads/writes after revocation", async () => {
    const f = await fixture();
    for (let i=0;i<22;i++) await post(f, f.owner, { guidance: { ...intent(), title: `Research question ${i}` } });
    for (let i=0;i<4;i++) await post(f, f.owner, { body: `Ordinary chat ${i}` });
    const first = await access.feedback(f.project, f.mentor, f.policy, 1, undefined, { guidanceOnly: "true" }); const second = await access.feedback(f.project, f.mentor, f.policy, 2, undefined, { guidanceOnly: "true" });
    expect(first.items).toHaveLength(20); expect(second.items).toHaveLength(2); expect(first.total).toBe(22); expect(new Set([...first.items,...second.items].map(item => item.id)).size).toBe(22);
    await db.mentorAccess.update({ where: { id: f.policy }, data: { revokedAt: new Date() } });
    await expect(access.feedback(f.project, f.mentor, f.policy, 1)).rejects.toThrow(); await expect(post(f, f.owner, { guidance: intent() })).rejects.toThrow();
    expect((await workspace.read(f.mentor, mentorWorkspaceQuerySchema.parse({ status: "ALL" }))).items).toHaveLength(0);
  });
});
