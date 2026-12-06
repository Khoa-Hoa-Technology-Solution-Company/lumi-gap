import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { projectMentorshipService as service } from "../project-mentorship.service.js";
import { invitationConversationPreviews } from "../mentorship-conversation.js";
import { canAccessProjectAsMentor } from "../academic-relationship-access.js";
import { clarificationMessageSchema, counterProposalSchema } from "../mentorship-two-way.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) }, aiJobsQueue: { add: vi.fn().mockResolvedValue({}) } }));
const enabled = process.env.UNIFIED_IDENTITY_INTEGRATION === "1";
if (enabled && (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test") || !["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL!).hostname))) throw new Error("Use an isolated local test database");

describe.skipIf(!enabled).sequential("private invitation conversations on PostgreSQL", () => {
  const db = getPrisma(), users: string[] = [], projects: string[] = [];
  const ownerPublicId = randomBytes(12).toString("hex");
  let owner: string, mentor: string, outsider: string;
  beforeAll(async () => {
    for (let i = 0; i < 3; i++) users.push((await db.user.create({ data: { fullName: `Conversation participant ${i}`, email: `conversation-${randomUUID()}@example.test`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(), ...(i === 0 ? { legacyMongoId: ownerPublicId } : {}) } })).id);
    owner = users[0]!; mentor = users[1]!; outsider = users[2]!;
  });
  afterAll(async () => { await db.project.deleteMany({ where: { id: { in: projects } } }); await db.user.deleteMany({ where: { id: { in: users } } }); await disconnectPostgres(); });
  async function fixture(previousRequestId?: string) {
    const project = await createProjectFixture({ data: { title: "Synthetic invitation conversation", ownerId: owner } }); projects.push(project.id);
    const request = await db.mentorshipRequest.create({ data: { projectId: project.id, mentorUserId: mentor, requestedBy: owner, status: "PENDING", expiresAt: new Date(Date.now() + 86_400_000), ...(previousRequestId ? { previousRequestId } : {}) } });
    return { project, request };
  }
  it("sends one-character Vietnamese messages between principals, retries idempotently and never grants mentorship", async () => {
    const { project, request } = await fixture(), clientKey = randomUUID();
    const first = await service.sendMessage(project.id, request.id, ownerPublicId, { body: "  Ừ  ", clientKey });
    const retried = await service.sendMessage(project.id, request.id, ownerPublicId, { body: "Ừ", clientKey });
    expect(first).toMatchObject({ authorId: ownerPublicId, authorRole: "OWNER" });
    expect(retried).toEqual(first);
    expect((await invitationConversationPreviews(db, [request.id], mentor)).get(request.id)?.latest.authorId).toBe(ownerPublicId);
    await expect(service.sendMessage(project.id, request.id, owner, { body: "Changed", clientKey })).rejects.toMatchObject({ statusCode: 409 });
    const reply = await service.sendMessage(project.id, request.id, mentor, { body: "Cần làm rõ\nphương pháp nghiên cứu.", clientKey: randomUUID() });
    expect(reply).toMatchObject({ authorId: mentor, authorRole: "LECTURER" });
    const page = await service.messagePage(project.id, request.id, ownerPublicId);
    expect(page.items).toMatchObject([first, reply]);
    expect(await service.messagePage(project.id, request.id, mentor)).toEqual(page);
    expect((await service.requestDetail(project.id, request.id, ownerPublicId)).clarificationMessages).toMatchObject([first, reply]);
    expect((await db.mentorshipRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe("PENDING");
    expect(await canAccessProjectAsMentor(project.id, mentor)).toBe(false);
    expect(await db.mentorRelationship.count({ where: { projectId: project.id } })).toBe(0);
    const preview = await invitationConversationPreviews(db, [request.id], owner);
    expect(preview.get(request.id)).toMatchObject({ total: 2, latest: { body: "Cần làm rõ\nphương pháp nghiên cứu." } });
    expect((await invitationConversationPreviews(db, [request.id], outsider)).size).toBe(0);
    await expect(service.messagePage(project.id, request.id, outsider)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.sendMessage(project.id, request.id, outsider, { body: "Unauthorized", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("paginates every message across more than twenty revisions without crossing projects or lecturer identities", async () => {
    const { project, request } = await fixture();
    await db.mentorshipRequest.update({ where: { id: request.id }, data: { status: "SUPERSEDED" } });
    const ids = [request.id];
    for (let i = 1; i < 24; i++) ids.push((await db.mentorshipRequest.create({ data: { projectId: project.id, mentorUserId: mentor, requestedBy: i % 2 ? mentor : owner, previousRequestId: ids.at(-1), proposalVersion: i + 1, direction: i % 2 ? "LECTURER_TO_PROJECT" : "PROJECT_TO_LECTURER", status: i === 23 ? "PENDING" : "SUPERSEDED" } })).id);
    await db.mentorshipRequestMessage.createMany({ data: Array.from({ length: 125 }, (_, i) => ({ projectId: project.id, requestId: ids[Math.floor(i / 50)]!, authorId: i % 2 ? mentor : owner, body: `Tin tiếng Việt ${i}`, clientKey: randomUUID(), createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)) })) });
    // Corrupted lineage pointers must not expose another candidate's private conversation.
    const other = await db.mentorshipRequest.create({ data: { projectId: project.id, mentorUserId: outsider, requestedBy: owner, previousRequestId: ids[0], status: "PENDING" } });
    const secret = await db.mentorshipRequestMessage.create({ data: { projectId: project.id, requestId: other.id, authorId: outsider, body: "PRIVATE OTHER LECTURER", clientKey: randomUUID() } });
    const second = await fixture(ids[0]);
    await db.mentorshipRequestMessage.create({ data: { projectId: second.project.id, requestId: second.request.id, authorId: owner, body: "PRIVATE OTHER PROJECT", clientKey: randomUUID() } });
    const latest = await service.messagePage(project.id, ids.at(-1)!, mentor);
    expect(latest.items).toHaveLength(30); expect(latest.items.at(-1)?.body).toBe("Tin tiếng Việt 124");
    const messages = [...latest.items]; let cursor = latest.nextCursor;
    while (cursor) { const page = await service.messagePage(project.id, ids.at(-1)!, owner, { before: cursor }); messages.unshift(...page.items); cursor = page.nextCursor; }
    expect(messages).toHaveLength(125); expect(new Set(messages.map(message => message.id)).size).toBe(125); expect(messages[0]?.body).toBe("Tin tiếng Việt 0");
    expect(JSON.stringify(messages)).not.toContain("PRIVATE OTHER");
    expect((await service.messagePage(project.id, ids[0]!, mentor)).latestRequestId).toBe(ids.at(-1));
    await expect(service.messagePage(project.id, ids.at(-1)!, owner, { before: secret.id })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.messagePage(second.project.id, ids.at(-1)!, owner)).rejects.toMatchObject({ statusCode: 404 });
    expect((await invitationConversationPreviews(db, [ids.at(-1)!], mentor)).get(ids.at(-1)!)?.total).toBe(125);
  });
  it("keeps terminal and expired conversations readable, but refuses new messages", async () => {
    for (const status of ["ACCEPTED", "DECLINED", "CANCELED_BY_PROJECT", "EXPIRED"] as const) {
      const { project, request } = await fixture();
      await service.sendMessage(project.id, request.id, owner, { body: "A retained message", clientKey: randomUUID() });
      await db.mentorshipRequest.update({ where: { id: request.id }, data: { status } });
      expect((await service.messagePage(project.id, request.id, mentor)).total).toBe(1);
      await expect(service.sendMessage(project.id, request.id, mentor, { body: "Late", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    }
    const { project, request } = await fixture();
    await db.mentorshipRequest.update({ where: { id: request.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(service.sendMessage(project.id, request.id, owner, { body: "Expired", clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(clarificationMessageSchema.safeParse({ body: " ", clientKey: randomUUID() }).success).toBe(false);
    expect(clarificationMessageSchema.safeParse({ body: "a".repeat(2001), clientKey: randomUUID() }).success).toBe(false);
    expect(counterProposalSchema.safeParse({ message: "Ừ" }).success).toBe(false);
  });
});
