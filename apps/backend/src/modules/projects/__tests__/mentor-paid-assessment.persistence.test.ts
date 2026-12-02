import { AppError } from "../../../common/exceptions/app-error.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ValidatedMentorAiExplanation } from "@trend/shared-types";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { mentorAssessmentService } from "../mentor-assessment.service.js";
import { creditService } from "../../credits/credit.service.js";
import { MENTOR_AI_EXPLANATION_PROMPT_VERSION } from "../mentor-recommendation.config.js";
import { mentorshipContentService } from "../mentorship-content.service.js";

const enabled = process.env.LECTURER_VERIFICATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw Error("Use an isolated _test database");
describe.skipIf(!enabled).sequential("persisted mentor assessment and deferred credit ledger", () => {
  const db = getPrisma(), ids: string[] = [], projects: string[] = [];
  let owner: string, mentor: string, other: string, projectId: string;
  async function user(credits = 30) {
    const row = await db.user.create({ data: { email: `mentor-assessment-${randomUUID()}@example.test`, fullName: "Synthetic researcher", passwordHash: "not-a-login-hash", credits, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    ids.push(row.id); return row.id;
  }
  beforeAll(async () => {
    owner = await user(); mentor = await user(); other = await user();
    projectId = randomUUID();
    await db.$transaction(async tx => {
      await tx.project.create({ data: { id: projectId, title: "Research assessment fixture", ownerId: owner } });
      await tx.projectMember.create({ data: { projectId, userId: owner, role: "OWNER", status: "ACTIVE" } });
    });
    projects.push(projectId);
  });
  afterAll(async () => {
    await db.creditTransaction.deleteMany({ where: { userId: { in: ids } } });
    await db.project.deleteMany({ where: { id: { in: projects } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  });
  const context = (hash = randomUUID()) => ({ projectId, actorId: owner, mentorId: mentor, locale: "en" as const, contextHash: hash, allowed: true });
  const output = (hash: string): ValidatedMentorAiExplanation => ({ kind: "NEED_EVIDENCE_ASSESSMENT", summary: "A grounded interpretation of a proposed task, without a commitment.", provisionalScope: "Discuss a source traceability table, subject to confirmation.", needNotes: [], evidenceNotes: [], discussionQuestions: ["Which sources should we bring?", "Which task is within your scope?"], uncertainties: [], researchProfile: [], invitationDraft: { text: "A validated draft supplied by the engine fixture", requiresUserReview: true }, contextHash: hash, source: "AI_VALIDATED", validated: true, promptVersion: MENTOR_AI_EXPLANATION_PROMPT_VERSION, generatedAt: new Date().toISOString() });
  const balance = () => creditService.getBalance(owner);
  it("debits exactly five only after saving; read, retries and new default requests reuse the paid result", async () => {
    const ctx = context(), before = await balance(), generate = vi.fn().mockResolvedValue(output(ctx.contextHash)), key = randomUUID();
    const paid = await mentorAssessmentService.analyze(ctx, { requestKey: key }, generate, async () => ctx);
    expect(paid).toMatchObject({ status: "CURRENT", charged: true, cost: 5 });
    expect(await balance()).toBe(before - 5);
    for (const requestKey of [key, randomUUID()]) expect(await mentorAssessmentService.analyze(ctx, { requestKey }, generate, async () => ctx)).toMatchObject({ transactionId: paid.transactionId, charged: false });
    expect(await mentorAssessmentService.read(ctx)).toMatchObject({ status: "CURRENT", transactionId: paid.transactionId, analysis: { invitationDraft: output(ctx.contextHash).invitationDraft } });
    expect(generate).toHaveBeenCalledTimes(1); expect(await balance()).toBe(before - 5);
    const ledger = await creditService.listTransactions({ userId: owner });
    expect(ledger.data.find(item => item.id === paid.transactionId)?.metadata).toBeUndefined();
  });
  it("never discloses old content when needs, locale, mentor, account or access changes", async () => {
    const ctx = context(); await mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, async () => output(ctx.contextHash), async () => ctx);
    for (const changed of [{ ...ctx, contextHash: "new-context" }, { ...ctx, locale: "vi" as const }, { ...ctx, actorId: other }, { ...ctx, mentorId: other }, { ...ctx, allowed: false }]) {
      expect((await mentorAssessmentService.read(changed)).analysis).toBeUndefined();
    }
    expect((await mentorAssessmentService.read({ ...ctx, contextHash: "new-context" })).status).toBe("STALE");
  });
  it("protects concurrent requests across clients and charges the winning generation once", async () => {
    const ctx = context(), before = await balance(); let resolve!: (value: ValidatedMentorAiExplanation) => void;
    const first = mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, () => new Promise(done => { resolve = done; }), async () => ctx);
    await vi.waitFor(() => expect(resolve).toBeTypeOf("function"));
    expect((await mentorAssessmentService.read(ctx)).status).toBe("PROCESSING");
    expect((await creditService.listTransactions({ userId: owner })).data.every(item => item.status !== "pending" && item.status !== "failed")).toBe(true);
    await expect(mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, async () => output(ctx.contextHash), async () => ctx)).rejects.toMatchObject({ statusCode: 409 });
    expect(await balance()).toBe(before); resolve(output(ctx.contextHash)); await first; expect(await balance()).toBe(before - 5);
  });
  it.each(["provider", "fallback", "invalid", "version", "persistence", "stale", "revoked"])("does not debit on %s failure", async failure => {
    const ctx = context(), before = await balance();
    const failSave = failure === "persistence" ? vi.spyOn(creditService, "completeMentorAnalysis").mockRejectedValueOnce(new Error("database unavailable")) : undefined;
    const run = () => mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, async () => {
      if (failure === "provider") throw Error("provider unavailable");
      if (failure === "fallback") return { ...output(ctx.contextHash), source: "DETERMINISTIC_TEMPLATE" };
      if (failure === "version") return { ...output(ctx.contextHash), promptVersion: "obsolete" };
      if (failure === "invalid") return { ...output(ctx.contextHash), invitationDraft: undefined };
      return output(ctx.contextHash);
    }, async () => {
      if (failure === "revoked") throw Object.assign(Error("access revoked"), { statusCode: 403 });
      return failure === "stale" ? { ...ctx, contextHash: "changed" } : ctx;
    });
    await expect(run()).rejects.toBeDefined(); failSave?.mockRestore(); expect(await balance()).toBe(before);
    expect(await db.creditTransaction.count({ where: { userId: owner, action: "mentor_assessment", status: "applied", metadata: { path: ["contextHash"], equals: ctx.contextHash } } })).toBe(0);
  });
  it.each([new AppError(503, "LLM_UNAVAILABLE", "Provider timed out"), new AppError(429, "LLM_QUOTA_EXHAUSTED", "Quota exhausted")])("preserves provider errors without charging or saving a partial result", async error => {
    const ctx = context(), before = await balance();
    await expect(mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, async () => { throw error; }, async () => ctx)).rejects.toBe(error);
    expect(await balance()).toBe(before);
    expect((await mentorAssessmentService.read(ctx)).analysis).toBeUndefined();
    const row = await db.creditTransaction.findFirstOrThrow({ where: { userId: owner, action: "mentor_assessment", metadata: { path: ["contextHash"], equals: ctx.contextHash } } });
    expect(row).toMatchObject({ amount: 0, status: "failed" });
  });
  it("fails before calling AI when credits are insufficient", async () => {
    const actorId = await user(4), ctx = { ...context(), actorId }, generate = vi.fn();
    await expect(mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, generate, async () => ctx)).rejects.toMatchObject({ statusCode: 400 });
    expect(generate).not.toHaveBeenCalled(); expect(await creditService.getBalance(actorId)).toBe(4);
  });
  it("recovers an expired reservation with the same generation key and prevents the old worker from committing", async () => {
    const actorId = await user(), ctx = { ...context(), actorId }, requestKey = randomUUID();
    const first = await creditService.claimMentorAnalysis({ userId: actorId, ...ctx, requestKey, regenerate: false });
    const meta = first.reservation!.metadata as Record<string, unknown>;
    await db.creditTransaction.update({ where: { id: first.reservation!.id }, data: { metadata: { ...meta, leaseUntil: Date.now() - 1 } as never } });
    const recovered = await mentorAssessmentService.analyze(ctx, { requestKey }, async generationKey => { expect(generationKey).toBe(meta.generationKey); return output(ctx.contextHash); }, async () => ctx);
    await expect(creditService.completeMentorAnalysis(first.reservation!.id, first.lease, output(ctx.contextHash), async () => {})).rejects.toMatchObject({ statusCode: 409 });
    await creditService.failMentorAnalysis(first.reservation!.id, first.lease);
    expect((await db.creditTransaction.findUniqueOrThrow({ where: { id: first.reservation!.id } })).status).toBe("applied");
    expect(recovered.transactionId).toBe(first.reservation!.id); expect(await creditService.getBalance(actorId)).toBe(25);
  });
  it("charges a deliberate reanalysis once and keeps retry idempotency", async () => {
    const actorId = await user(), ctx = { ...context(), actorId }, generate = vi.fn().mockResolvedValue(output(ctx.contextHash));
    await mentorAssessmentService.analyze(ctx, { requestKey: randomUUID() }, generate, async () => ctx);
    const requestKey = randomUUID(), fresh = await mentorAssessmentService.analyze(ctx, { requestKey, regenerate: true }, generate, async () => ctx);
    expect(fresh.charged).toBe(true);
    await mentorAssessmentService.analyze(ctx, { requestKey, regenerate: true }, generate, async () => ctx);
    expect(generate).toHaveBeenCalledTimes(2); expect(await creditService.getBalance(actorId)).toBe(20);
  });
  it("keeps recipient drafts separate and reusable drafts intact", async () => {
    const write = (recipientId: string, message: string) => mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", { message, dossier: { researchSummary: "Edited team research brief", expectations: { supportAreas: ["RESEARCH_METHODOLOGY", "Discuss research ethics"] } }, attachmentIds: [], mentorRole: "UNASSIGNED", expectedVersion: 0 }, recipientId);
    await write(mentor, "Edited invitation for the selected mentor");
    expect(await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", undefined, mentor)).toMatchObject({ message: "Edited invitation for the selected mentor", dossier: { researchSummary: "Edited team research brief", expectations: { supportAreas: ["RESEARCH_METHODOLOGY", "Discuss research ethics"] } } });
    await expect(write(mentor, "Stale overwrite")).rejects.toMatchObject({ statusCode: 409 });
    await expect(mentorshipContentService.draft(projectId, other, "PROJECT_TO_LECTURER", undefined, mentor)).rejects.toMatchObject({ statusCode: 403 });
    expect((await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", undefined, other)).message).toBe("");
    expect((await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER")).message).toBe("");
    await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", { message: "", dossier: { researchSummary: "An unfinished project brief", expectations: { supportAreas: ["EXPERIMENT_DESIGN"] } }, mentorRole: "UNASSIGNED", attachmentIds: [], expectedVersion: 0 }, other);
    expect(await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", undefined, other)).toMatchObject({ message: "", version: 1, dossier: { researchSummary: "An unfinished project brief", expectations: { supportAreas: ["EXPERIMENT_DESIGN"] } } });
    expect((await mentorshipContentService.draft(projectId, owner, "PROJECT_TO_LECTURER", undefined, mentor)).message).toBe("Edited invitation for the selected mentor");
  });
});
