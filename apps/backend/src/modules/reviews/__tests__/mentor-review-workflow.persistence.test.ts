import * as knowledgeSource from "../../knowledge/knowledge.source.js";
import { pdfStorageService } from "../../../infrastructure/pdf-storage.service.js";
import { mentorAccessService } from "../../projects/mentor-access.service.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, unlink, rmdir, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { tokenService } from "../../auth/token.service.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { submissionRouter } from "../../submissions/submission.routes.js";
import { humanReviewRouter, reviewRequestRouter, reviewTemplateRouter } from "../review.routes.js";
import { projectMentorshipService as consent } from "../../projects/project-mentorship.service.js";
import { mentorWorkspaceService as queue } from "../../projects/mentor-workspace.service.js";
import { mentorWorkspaceQuerySchema } from "../../projects/dto/mentor-workspace.schema.js";
import { submissionService as submissions } from "../../submissions/submission.service.js";
import { reviewRequestService as requests } from "../review-request.service.js";
import { reviewService as reviews } from "../review.service.js";
import { manuscriptService as writing } from "../../workspaces/manuscript.service.js";
import { scientificIntegrityChecks, type AcademicReviewInput } from "@trend/shared-types";
import { notificationQueue } from "../../../infrastructure/queue.js";
import { notificationService } from "../../notifications/notification.service.js";
import { dispatchReviewNotifications, reviewNotificationRecoveryConditions } from "../review-notifications.js";
import { requireAuth } from "../../../common/middleware/auth.js";
import { academicProfileRouter } from "../../academic-profiles/academic-profile.routes.js";
const storage = vi.hoisted(() => ({ path: "" }));
vi.mock("../../../infrastructure/queue.js", async importOriginal => ({ ...(await importOriginal<typeof import("../../../infrastructure/queue.js")>()), notificationQueue: { add: vi.fn().mockResolvedValue({}) }, aiJobsQueue: { add: vi.fn().mockResolvedValue({}) } }));
vi.mock("../../../infrastructure/pdf-storage.service.js", () => ({ pdfStorageService: { savePdf: vi.fn(async () => ({ uri: "test:pinned-pdf" })), deletePdf: vi.fn(), getSignedDownloadUrl: vi.fn(async () => null), resolveLocalPath: vi.fn(() => storage.path) } }));
const enabled = process.env.MENTOR_REVIEW_WORKFLOW_INTEGRATION === "1";
if (enabled && new URL(process.env.DATABASE_URL!).pathname !== "/codex_mentorship_gap_import_test" && !/^\/codex_mentor_workspace_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL!).pathname)) throw Error("Use the isolated mentor workspace runner");

describe.skipIf(!enabled).sequential("scoped mentor delivery and revision workflow", () => {
  const db = getPrisma();
  let owner: string, mentor: string, secondMentor: string, stranger: string, project: string, policy: string, invitation: string;
  let submission: string, v1: string, v2: string, assignment: string, request: string, firstReview: string, revisionItem: string;
  let sourceWorkspace: string, sourceSnapshot: string;
  let server: ReturnType<express.Express["listen"]>, base: string, directory: string;
  let finishInteractive: (() => void) | undefined;
  let interactiveFixture: { submissionId: string; requestId: string; projectId?: string; assignmentId?: string; scenarios?: Record<string, { requestId: string; projectId: string; assignmentId: string }> } | undefined;
  const sessions = new Map<string, string>();
  const headers = (id: string) => ({ Authorization: `Bearer ${tokenService.signAccessToken({ sub: id, systemRole: "USER", sessionId: sessions.get(id)! }).token}`, "Content-Type": "application/json" });
  const read = (extra = {}) => queue.read(mentor, mentorWorkspaceQuerySchema.parse(extra));
  async function user(lecturer: boolean) {
    const row = await db.user.create({ data: { email: `${randomUUID()}@workflow.invalid`, fullName: lecturer ? "Verified mentor" : "Research author", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(), admissionBasis: "INVITATION" } });
    await db.academicProfile.create({ data: { userId: row.id, academicRole: lecturer ? "LECTURER" : "STUDENT", primaryPosition: lecturer ? "LECTURER" : "STUDENT", roleVerificationStatus: lecturer ? "VERIFIED" : "SELF_DECLARED", positionStatus: lecturer ? "VERIFIED" : "NOT_SUBMITTED", supportAvailability: { enabled: lecturer }, reviewAvailability: { enabled: true, maximumActiveReviews: 20 } } });
    const familyId = randomUUID(); sessions.set(row.id, familyId);
    await db.refreshToken.create({ data: { userId: row.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } });
    return row.id;
  }
  async function input(assessment: AcademicReviewInput["overallAssessment"], changes = false): Promise<AcademicReviewInput> {
    const workspace = await reviews.getReview(assignment, mentor);
    return { expectedRevisionId: workspace.artifactRevision!.id, expectedRoundNumber: workspace.roundNumber, clientKey: randomUUID(), overallAssessment: assessment, overallComment: "Evaluate the comparison group and reproducibility of the proposed method.", responses: workspace.criteria.map(c => ({ criterionKey: c.key, performanceLevelId: c.levels.find(level => level.score === 4)!.id, comment: "Reasoned academic feedback with section evidence." })), integrityChecks: Object.fromEntries(scientificIntegrityChecks.map(c => [c.key, { status: "CHECKED" as const }])), requiredRevisions: changes ? [{ priority: "MAJOR", description: "Document the comparison group and its selection criteria.", locator: "Methods" }] : [] };
  }
  beforeAll(async () => {
    owner = await user(false); mentor = await user(true); secondMentor = await user(true); stranger = await user(true);
    project = (await createProjectFixture({ data: { ownerId: owner, title: "Scoped mentor review study", status: "ACTIVE", mentorshipSummary: "A study of reproducible evaluation methods and clear evidence.", mentorshipNeeds: "Research methodology", mentorshipDiscovery: "SEEKING_MENTOR" } })).id;
    const pending = await consent.request(project, owner, { mentorUserId: mentor, message: "Please guide the design of our reproducible study", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null } });
    invitation = pending.id; policy = (await db.mentorAccess.findUniqueOrThrow({ where: { requestId: invitation } })).id;
    directory = await mkdtemp(join(tmpdir(), "lumigap-review-")); storage.path = join(directory, "assigned.pdf");
    await writeFile(storage.path, "%PDF-1.4\nPinned manuscript v1\n%%EOF");
    const app = express(); app.use(express.json()); app.use("/submissions", submissionRouter); app.use("/reviews", humanReviewRouter); app.use("/review-requests", reviewRequestRouter);
    app.use("/review-templates", reviewTemplateRouter);
    if (process.env.MENTOR_REVIEW_INTERACTIVE_UI === "1") {
      app.use("/api/v1/submissions", submissionRouter); app.use("/api/v1/reviews", humanReviewRouter); app.use("/api/v1/review-requests", reviewRequestRouter); app.use("/api/v1/academic-profiles", academicProfileRouter);
      app.get("/api/v1/projects/academic-support/workspace", requireAuth, async (req, res) => res.json({ success: true, data: await queue.read(req.user!.sub, mentorWorkspaceQuerySchema.parse(req.query)) }));
      app.get("/qa/session/:role", async (req, res) => {
        const id = req.params.role === "student" ? owner : mentor;
        const actor = await db.user.findUniqueOrThrow({ where: { id } });
        res.json({ user: { id, fullName: actor.fullName, email: actor.email, systemRole: "USER" }, tokens: { accessToken: headers(id).Authorization.slice(7), refreshToken: "isolated-test-session" }, fixture: interactiveFixture });
      });
      app.post("/qa/finish", (_req, res) => { res.json({ success: true }); finishInteractive?.(); });
    }
    app.use(errorHandler);
    server = app.listen(process.env.MENTOR_REVIEW_INTERACTIVE_UI === "1" ? 4001 : 0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve)); base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => { if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } if (directory) { await unlink(storage.path); await rmdir(directory); } await disconnectPostgres(); });

  it("rejects delivery to a pending mentor atomically and leaves no broken manuscript, request or task", async () => {
    const before = await db.submission.count({ where: { projectId: project } });
    await expect(submissions.create({ projectId: project, title: "Not yet authorized", contentSnapshot: "Private text", mentorId: mentor }, undefined, owner, "user")).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.submission.count({ where: { projectId: project } })).toBe(before);
    expect(await db.reviewRequest.count({ where: { projectId: project } })).toBe(0);
    expect(await db.projectTask.count({ where: { projectId: project } })).toBe(0);
    expect((await read()).items).toEqual([]);
  });
  it("accepts supervision without project membership and sends a version-bound request without broad sharing", async () => {
    const version = (await db.mentorAccess.findUniqueOrThrow({ where: { id: policy } })).version;
    await consent.accept(project, invitation, mentor, "Agreed to guide this research", version);
    expect(await db.projectMember.count({ where: { projectId: project, userId: mentor } })).toBe(0);
    const created = await submissions.create({ projectId: project, title: "Reproducible methods", submissionType: "RESEARCH_PAPER", mentorId: mentor }, { buffer: Buffer.from("%PDF-1.4\nPinned manuscript v1\n%%EOF"), originalname: "study.pdf", size: 40 }, owner, "user");
    submission = created.submission.id; v1 = created.revision.id;
    const sent = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: submission, reviewerId: mentor } }); assignment = sent.id; request = sent.reviewRequestId!;
    expect(sent).toMatchObject({ mentorAccessId: policy, artifactRevisionId: v1, status: "accepted" });
    expect(await db.reviewRequest.findUniqueOrThrow({ where: { id: request } })).toMatchObject({ status: "ACCEPTED", respondedAt: null, expiresAt: null });
    expect((await db.mentorAccess.findUniqueOrThrow({ where: { id: policy } })).permissions).toEqual(["MENTOR_CHAT"]);
    expect(await db.mentorResourceShare.count({ where: { accessId: policy } })).toBe(0);
    expect(await db.projectTask.count({ where: { targetId: submission } })).toBe(0);
    expect((await read()).items[0]).toMatchObject({ kind: "MANUSCRIPT_REVIEW", version: 1, href: `/review-requests/${request}` });
    const scopedSubmission = await fetch(`${base}/submissions/${submission}`, { headers: headers(mentor) });
    expect(scopedSubmission.status).toBe(200);
    const scopedData = (await scopedSubmission.json()).data;
    expect(scopedData.revisions.map((revision: { id: string }) => revision.id)).toEqual([v1]);
    expect(scopedData.authors).toBeUndefined();
    expect((await fetch(`${base}/submissions/${submission}`, { headers: headers(stranger) })).status).toBe(403);
    expect(await db.notification.count({ where: { userId: mentor, targetUuid: request, type: "REVIEW_REQUESTED" } })).toBe(1);
    const timeline = await submissions.history(submission, owner, "user");
    expect(timeline.sourceManuscriptWritable).toBe(false);
    expect(timeline.versions[0]).toMatchObject({ id: v1, originalFileName: "study.pdf", hasPdf: true });
    expect(timeline.reviewRequests[0]).toMatchObject({ id: request, revisionId: v1, revisionNumber: 1, origin: "MENTOR_GUIDANCE", reviewerId: mentor, status: "ACCEPTED", canView: true });
    expect(timeline.reviewRequests[0]!.createdAt).toBeTruthy();

    const policyState = await db.mentorAccess.findUniqueOrThrow({ where: { id: policy } });
    await mentorAccessService.configure(project, owner, policy, {
      preset: "ADVISOR", permissions: ["MENTOR_CHAT", "SUBMISSIONS_VIEW"], expiresAt: null,
      expectedVersion: policyState.version, reason: "Share an approved excerpt independently",
    });
    const excerpt = await mentorAccessService.share(project, owner, policy, {
      kind: "SUBMISSION", resourceId: submission, sectionKey: "", title: "Approved excerpt",
      content: "Only this excerpt is shared.", expectedVersion: policyState.version + 1,
    });
    const item = (await mentorAccessService.inbox(mentor)).items.find(row => row.resource.id === excerpt.id);
    expect(item?.reviewRequests).toContainEqual(expect.objectContaining({ requestId: request, revisionId: v1, status: "ACCEPTED" }));
    await mentorAccessService.unshare(project, owner, policy, excerpt.id, {
      expectedVersion: policyState.version + 2, reason: "Close the excerpt grant", confirmed: true,
    });
    await mentorAccessService.configure(project, owner, policy, {
      preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null,
      expectedVersion: policyState.version + 3, reason: "Restore fixture permissions",
    });
  });
  it("opens the assigned PDF through authenticated endpoints and refuses other reviewers, edits, and guessed versions", async () => {
    expect(await requests.detail(request, mentor)).toMatchObject({ status: "ACCEPTED", directMentorDelivery: true });
    expect(await db.notification.count({ where: { userId: owner, targetUuid: request, type: "REVIEW_REQUEST_ACCEPTED" } })).toBe(0);
    expect((await fetch(`${base}/reviews/${assignment}`)).status).toBe(401);
    expect((await fetch(`${base}/reviews/${assignment}`, { headers: headers(mentor) })).status).toBe(200);
    expect((await fetch(`${base}/reviews/${assignment}`, { headers: headers(stranger) })).status).toBe(404);
    const pdf = await fetch(`${base}/submissions/${submission}/revisions/${v1}/download`, { headers: headers(mentor) }); expect(pdf.status).toBe(200); expect(await pdf.text()).toContain("Pinned manuscript v1");
    expect((await fetch(`${base}/submissions/${submission}/revisions/${randomUUID()}/download`, { headers: headers(mentor) })).status).toBe(404);
    await expect(submissions.createVersion(submission, { content: "Unauthorized change", summary: "Try to edit", expectedRevisionNumber: 1 }, mentor, "user")).rejects.toMatchObject({ statusCode: 403 });
    vi.mocked(pdfStorageService.getSignedDownloadUrl).mockResolvedValueOnce("https://storage.example.invalid/private-review.pdf?signature=fixture-only");
    const privatePdf=await fetch(base+"/submissions/"+submission+"/revisions/"+v1+"/download",{headers:headers(mentor),redirect:"manual"});
    expect(privatePdf.status).toBe(200);expect(privatePdf.headers.get("location")).toBeNull();
    expect(privatePdf.headers.get("cache-control")).toBe("private, no-store");
    expect(privatePdf.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await privatePdf.text()).toContain("Pinned manuscript v1");
    vi.mocked(pdfStorageService.getSignedDownloadUrl).mockReset().mockResolvedValue(null);

  });
  it.skipIf(process.env.MENTOR_DOCUMENTS_BROWSER !== "1")("navigates the combined documents and review entry on desktop and mobile", async () => {
    const { chromium, expect: uiExpect } = await import("@playwright/test");
    const { createApp } = await import("../../../app.js");
    const origin = process.env.MENTOR_DOCUMENTS_WEB_ORIGIN ?? "http://127.0.0.1:4377";
    if (!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)) throw Error("Use a local web origin");
    const app = createApp().listen(0, "127.0.0.1");
    await new Promise<void>(resolve => app.once("listening", resolve));
    const apiOrigin = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
    const browser = await chromium.launch();
    let closing = false;
    const errors: string[] = [];
    try {
      for (const [language, width, academicLabel, resourcesLabel, reviewLabel, progressLabel] of [
        ["en", 1440, "Documents & reviews", "Shared resources", "Review requests", "In Progress"],
        ["vi", 390, "Tài liệu & đánh giá", "Tài liệu chia sẻ", "Yêu cầu đánh giá", "Đang đánh giá"],
      ] as const) {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const token = headers(mentor).Authorization.slice(7);
        await context.addInitScript(({ language, id, token, origin }) => {
          if (location.origin !== origin) return;
          localStorage.setItem("lumigap.uiLanguage", language);
          localStorage.setItem("trend-auth", JSON.stringify({ state: { user: { id, systemRole: "USER", onboarding: { completed: true } }, tokens: { accessToken: token, refreshToken: "isolated-document-fixture" } }, version: 1 }));
        }, { language, id: mentor, token, origin });
        await context.route(`${origin}/api/v1/**`, async route => {
          const url = new URL(route.request().url());
          try {
            const response = await route.fetch({ url: `${apiOrigin}${url.pathname}${url.search}` });
            await route.fulfill({ response });
          } catch {
            if (!closing) await route.abort().catch(() => undefined);
          }
        });
        const page = await context.newPage();
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
          if (message.type() === "error" && message.text().startsWith("[LumiGap] Rendering failed")) errors.push(message.text());
        });
        try {
          await page.goto(`${origin}/mentor-workspace?view=resources`);
          const workspace = page.getByRole("main");
          await uiExpect(workspace.getByRole("heading", { name: academicLabel, exact: true })).toBeVisible({ timeout: 25_000 });
          const nav = workspace.getByRole("navigation", { name: academicLabel });
          await uiExpect(nav.getByRole("link", { name: resourcesLabel })).toHaveAttribute("aria-current", "page");
          if (language === "en") {
            await uiExpect(page.locator(".mentor-shell-sidebar").getByRole("link", { name: academicLabel })).toHaveAttribute("aria-current", "page");
          }
          const document = workspace.getByRole("link", { name: "Reproducible methods", exact: true });
          await uiExpect(document).toHaveAttribute("href", new RegExp(`requestId=${request}.*revisionId=${v1}`), { timeout: 25_000 });
          await nav.getByRole("link", { name: reviewLabel }).click();
          await uiExpect(nav.getByRole("link", { name: reviewLabel })).toHaveAttribute("aria-current", "page");
          const filter = workspace.locator("select").filter({ has: page.locator('option[value="progress"]') });
          await filter.selectOption({ label: `${progressLabel} (1)` });
          const review = workspace.locator("article").filter({ hasText: "Reproducible methods" });
          await uiExpect(review).toBeVisible();
          await uiExpect(review.locator(`a[href*="requestId=${request}"]`)).toBeVisible();
          await page.reload();
          await uiExpect(filter).toHaveValue("progress");
          await page.goBack();
          await uiExpect(filter).toHaveValue("incoming");
          await page.goBack();
          await uiExpect(document).toBeVisible();
          await page.goForward();
          await uiExpect(nav.getByRole("link", { name: reviewLabel })).toHaveAttribute("aria-current", "page");
          await page.goForward();
          await uiExpect(filter).toHaveValue("progress");
          await review.locator(`a[href*="requestId=${request}"]`).click();
          await uiExpect(page).toHaveURL(new RegExp(`view=review-request.*requestId=${request}`));
          await uiExpect(workspace.getByText("Reproducible methods", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
          if (width === 390) expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        } finally {
          await context.close();
        }
      }
      expect(errors).toEqual([]);
    } finally {
      closing = true;
      await browser.close();
      app.closeAllConnections();
      await new Promise<void>((resolve, reject) => app.close(error => error ? reject(error) : resolve()));
    }
  }, 150_000);

  it("keeps version-bound review access after a direct paper share is revoked", async () => {
    const p=await db.paper.create({data:{title:"Independently shared paper",publicationYear:2026,primaryProvider:"user",abstractText:"Study methods"}});
    await db.projectPaper.create({data:{projectId:project,paperId:p.id,addedById:owner}});
    const access=await db.mentorAccess.findUniqueOrThrow({where:{id:policy}});
    const shared=await mentorAccessService.share(project,owner,policy,{kind:"PAPER",resourceId:p.id,accessMode:"COMMENT",expectedVersion:access.version});
    await mentorAccessService.unshare(project,owner,policy,shared.id,{expectedVersion:access.version+1,reason:"Stop direct sharing only",confirmed:true});
    expect((await reviews.getReview(assignment,mentor)).artifactRevision!.id).toBe(v1);
    expect((await db.reviewRequest.findUniqueOrThrow({where:{id:request}})).status).not.toBe("CANCELLED");
    expect((await mentorAccessService.workspace(project,owner)).policies[0]!.reviewResources?.map(r=>r.revisionId)).toContain(v1);
  });
  it("requests changes, sends feedback notifications, and moves both queue projections to waiting", async () => {
    const payload = await input("MAJOR_REVISION", true);
    const response = await fetch(`${base}/reviews/${assignment}/submit`, { method: "POST", headers: headers(mentor), body: JSON.stringify(payload) }); expect(response.status).toBe(200);
    const saved = (await response.json()).data; firstReview = saved.review.id; revisionItem = saved.requiredRevisions[0].id;
    expect((await read()).items).toEqual([]);
    const global = await read({ status: "WAITING" }), scoped = await read({ status: "WAITING", projectId: project });
    expect(global.items).toEqual(scoped.items); expect(global.items[0]).toMatchObject({ status: "WAITING", version: 1 });
    expect(scoped.facets).toMatchObject({ WAITING: 1, DONE: 0, ACTIONABLE: 0 });
    expect(scoped.items[0]).toMatchObject({ roundNumber: 1, submittedAt: expect.any(String) });
    expect(await db.notification.count({ where: { userId: owner, targetUuid: request, type: "REVISION_REQUESTED" } })).toBe(1);
    expect((await requests.detail(request, owner)).reviews[0]!.overallComment).toBe(payload.overallComment);
  });
  it("keeps a new v2 draft private until explicit resubmission", async () => {
    v2 = (await submissions.createVersion(submission, { content: "# Methods\nA comparison group is selected by predeclared criteria.", summary: "Describe the comparison group", expectedRevisionNumber: 1 }, owner, "user")).id;
    expect((await reviews.getReview(assignment, mentor)).artifactRevision!.id).toBe(v1);
    const visible = await submissions.listRevisions(submission, mentor, "user"); expect(visible.map(v => v.id)).toEqual([v1]);
    expect((await submissions.history(submission, mentor, "user")).currentRevisionId).toBe(v1);
    expect((await fetch(`${base}/submissions/${submission}/revisions/${v2}/download`, { headers: headers(mentor) })).status).toBe(404);
    expect(JSON.stringify(await requests.detail(request, mentor))).not.toContain("predeclared criteria");
  });
  it("keeps submitted feedback successful and durable when notification transport is unavailable", async () => {
    const sent = await submissions.create({ projectId: project, title: "Notification resilience", submissionType: "RESEARCH_PAPER", mentorId: mentor, contentSnapshot: "# Methods\nA reproducible study." }, undefined, owner, "user");
    const task = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id, reviewerId: mentor } });
    await requests.accept(task.reviewRequestId!, mentor);
    vi.mocked(notificationQueue.add).mockRejectedValueOnce(new Error("Notification transport unavailable"));
    const payload: AcademicReviewInput = { clientKey: randomUUID(), expectedRevisionId: sent.revision.id, expectedRoundNumber: 1, commentOnly: true, overallComment: "The methods are clear; consider documenting the random seed.", responses: [] };
    const response = await fetch(`${base}/reviews/${task.id}/submit`, { method: "POST", headers: headers(mentor), body: JSON.stringify(payload) });
    expect(response.status).toBe(200);
    const replay = await fetch(`${base}/reviews/${task.id}/submit`, { method: "POST", headers: headers(mentor), body: JSON.stringify(payload) });
    expect(replay.status).toBe(200);
    expect(await db.humanReview.count({ where: { assignmentId: task.id, status: "SUBMITTED" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: owner, targetUuid: task.reviewRequestId, type: "REVIEW_SUBMITTED" } })).toBe(1);
    const recoverable = await db.notification.findMany({ where: { userId: owner, targetUuid: task.reviewRequestId, dispatchedAt: null, OR: reviewNotificationRecoveryConditions } });
    expect(recoverable).toHaveLength(1);
    await dispatchReviewNotifications(recoverable);
    expect((await db.notification.findUniqueOrThrow({ where: { id: recoverable[0].id } })).dispatchedAt).not.toBeNull();
  });
  it("rolls back manuscript delivery if its durable notification cannot be persisted", async () => {
    const before = await db.submission.count({ where: { projectId: project } });
    const failure = vi.spyOn(notificationService, "create").mockRejectedValueOnce(new Error("Notification persistence failed"));
    try {
      await expect(submissions.create({ projectId: project, title: "Atomic delivery failure", contentSnapshot: "A manuscript", submissionType: "RESEARCH_PAPER", mentorId: mentor }, undefined, owner, "user")).rejects.toThrow("Notification persistence failed");
      expect(await db.submission.count({ where: { projectId: project } })).toBe(before);
      expect(await db.reviewRequest.count({ where: { submissionId: { in: (await db.submission.findMany({ where: { title: "Atomic delivery failure" }, select: { id: true } })).map(row => row.id) } } })).toBe(0);
    } finally { failure.mockRestore(); }
  });

  it("serializes simultaneous delivery requests without duplicate assignments, tasks or notifications", async () => {
    const sent = await submissions.create({ projectId: project, title: "Concurrent review requests", contentSnapshot: "# Methods\nA concurrency check.", submissionType: "RESEARCH_PAPER" }, undefined, owner, "user");
    const template = (await db.reviewRequest.findUniqueOrThrow({ where: { id: request } })).templateVersionId;
    const input = { submissionId: sent.submission.id, reviewerId: mentor, templateVersionId: template, purpose: "MENTOR_GUIDANCE" as const };
    const results = await Promise.allSettled([requests.create(input, owner), requests.create(input, owner)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    expect(await db.reviewerAssignment.count({ where: { submissionId: sent.submission.id, reviewerId: mentor } })).toBe(1);
    expect(await db.projectTask.count({ where: { targetId: sent.submission.id } })).toBe(0);
    const delivered = await db.reviewRequest.findFirstOrThrow({ where: { submissionId: sent.submission.id } });
    const notifications = await db.notification.findMany({ where: { targetUuid: delivered.id, type: "REVIEW_REQUESTED" } });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ messageKey: "reviews.mentor_review_requested", messageParams: { title: "Concurrent review requests", revision: 1 } });
    const decline = await fetch(`${base}/review-requests/${delivered.id}/decline`, {
      method: "POST", headers: headers(mentor), body: JSON.stringify({ reason: "Concurrency verification complete" }),
    });
    expect(decline.status).toBe(403);
    expect(await db.reviewRequest.findUniqueOrThrow({ where: { id: delivered.id } })).toMatchObject({ status: "ACCEPTED", respondedAt: null });
    await requests.cancel(delivered.id, owner);
  });
  it("resubmits v2, retains immutable v1 feedback and exposes only the newly delivered version", async () => {
    await requests.resubmit(request, owner, { revisionId: v2, responses: [{ revisionItemId: revisionItem, responseText: "Comparison group criteria are now recorded in Methods." }] });
    const workspace = await reviews.getReview(assignment, mentor); expect(workspace.artifactRevision!.id).toBe(v2); expect(workspace.artifactContent).toContain("predeclared criteria");
    expect(workspace.comparisonVersions.map(v => v.id)).toEqual([v1, v2]);
    const roundHistory = await requests.detail(request, mentor);
    expect(roundHistory.reviews[0]!).toMatchObject({ id: firstReview, assignmentId: assignment, revisionId: v1, roundNumber: 1, artifactRevision: { id: v1, revisionNumber: 1 } });
    expect(roundHistory.reviews[0]!.templateVersion?.id).toBe(roundHistory.templateVersion.id);
    const beforeReads = { reviews: await db.humanReview.count({ where: { assignmentId: assignment } }), contributions: await db.researchContribution.count({ where: { contributorId: mentor, submissionId: submission } }) };
    await requests.detail(request, mentor); await submissions.listRevisions(submission, mentor, "user");
    expect(await db.humanReview.count({ where: { assignmentId: assignment } })).toBe(beforeReads.reviews);
    expect(await db.researchContribution.count({ where: { contributorId: mentor, submissionId: submission } })).toBe(beforeReads.contributions);
    const history = await submissions.history(submission, owner, "user");
    expect(history.reviewRequests.find(row => row.id === request)).toMatchObject({ revisionId: v2, revisionNumber: 2, status: "RESUBMITTED" });
    const oldReview = history.versions.find(row => row.id === v1)!.reviews.find(row => row.id === firstReview)!;
    expect(oldReview.requestId).toBe(request);
    expect(oldReview.requiredRevisions.find(row => row.id === revisionItem)!.responses[0]).toMatchObject({ submissionRevisionId: v2, responseText: "Comparison group criteria are now recorded in Methods." });
    expect((await read()).items[0]).toMatchObject({ version: 2, kind: "MANUSCRIPT_REVIEW" });
    // The separate comment-only request in this project has already completed.
    expect((await read({ projectId: project })).facets).toMatchObject({ ACTIONABLE: 1, WAITING: 0, DONE: 1 });
    expect((await read({ projectId: project })).items.find(item => item.sourceId === request)).toMatchObject({ status: "TODO", version: 2 });
    await requests.resolveRevisionItem(request, revisionItem, "ACCEPTED", mentor, v2);
    await requests.resolveRevisionItem(request, revisionItem, "ACCEPTED", mentor, v2);
    await expect(requests.resolveRevisionItem(request, revisionItem, "REOPENED", mentor, v2)).rejects.toMatchObject({ statusCode: 409 });
    const approved = await reviews.saveReview(assignment, mentor, {
      ...await input("STRONG"),
      overallAssessment: undefined,
      mentorOutcome: "INTERNAL_APPROVAL",
    }, true);
    expect(approved.review).toMatchObject({ overallAssessment: "STRONG", revisionId: v2, roundNumber: 2 });
    expect((await db.humanReview.findUniqueOrThrow({ where: { id: firstReview } })).revisionId).toBe(v1);
    expect((await db.submission.findUniqueOrThrow({ where: { id: submission } })).status).toBe("READY_TO_ADVANCE");
  });
  it("keeps two mentors' drafts independent and aggregates another accepted project", async () => {
    const p = await createProjectFixture({ data: { ownerId: owner, title: "Another guided team", status: "ACTIVE" } });
    const invitation2 = await db.mentorshipRequest.create({ data: { projectId: p.id, requestedBy: owner, mentorUserId: mentor, status: "ACCEPTED" } });
    const relation = await db.mentorRelationship.create({ data: { projectId: p.id, mentorUserId: mentor, sourceRequestId: invitation2.id } });
    await db.mentorAccess.create({ data: { projectId: p.id, requestId: invitation2.id, relationshipId: relation.id, mentorUserId: mentor, configuredById: owner, permissions: ["MENTOR_CHAT"] } });
    await submissions.create({ projectId: p.id, title: "Another team's draft", submissionType: "RESEARCH_PAPER", contentSnapshot: "A second private study", mentorId: mentor }, undefined, owner, "user");
    expect((await read()).summary.projects).toBe(2); expect((await read()).items.some(i => i.projectId === p.id)).toBe(true);
    const invite = await consent.request(project, owner, { mentorUserId: secondMentor, mentorRole: "SECONDARY", message: "Please review another perspective on our methods", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null } });
    await consent.accept(project, invite.id, secondMentor, "Agreed", invite.accessPolicy?.version);
    const tpl = (await db.reviewRequest.findUniqueOrThrow({ where: { id: request } })).templateVersionId;
    const a = await requests.create({ submissionId: submission, reviewerId: mentor, templateVersionId: tpl, purpose: "MENTOR_GUIDANCE" }, owner);
    const b = await requests.create({ submissionId: submission, reviewerId: secondMentor, templateVersionId: tpl, purpose: "MENTOR_GUIDANCE" }, owner);
    await requests.accept(a.id, mentor); await requests.accept(b.id, secondMentor);
    await Promise.all([[a.assignment.id, mentor, "First mentor's private draft"], [b.assignment.id, secondMentor, "Second mentor's private draft"]].map(([id, reviewer, comment]) => reviews.saveReview(id, reviewer, { responses: [], commentOnly: true, overallComment: comment, expectedRevisionId: v2, expectedRoundNumber: 1 }, false)));
    expect((await reviews.getReview(a.assignment.id, mentor)).review!.overallComment).toBe("First mentor's private draft");
    expect((await reviews.getReview(b.assignment.id, secondMentor)).review!.overallComment).toBe("Second mentor's private draft");
    await expect(reviews.getReview(b.assignment.id, mentor)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("keeps a legacy LaTeX review pinned without exposing its source snapshot", async () => {
    const manuscript = await writing.create(project, owner, { title: "Source-bound study", documentType: "RESEARCH_PROPOSAL", template: "PROPOSAL", description: "", clientKey: randomUUID() });
    sourceWorkspace = manuscript.id;
    sourceSnapshot = (await writing.snapshot(project, owner, sourceWorkspace, { label: "Delivered v1", clientKey: randomUUID(), minimumSequences: {} })).id;
    const sent = await submissions.create({ projectId: project, title: "Source-bound study", submissionType: "RESEARCH_PROPOSAL", manuscriptSnapshotId: sourceSnapshot, mentorId: mentor }, undefined, owner, "user");
    const assigned = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id, reviewerId: mentor } });
    await requests.accept(assigned.reviewRequestId!, mentor);
    const workspace = await reviews.getReview(assigned.id, mentor);
    // Legacy snapshot-only deliveries have no live-source association. The
    // canonical mentor-send workflow persists this association explicitly.
    expect((await submissions.history(sent.submission.id, owner, "user")).sourceManuscriptWritable).toBe(false);
    await db.submission.update({ where: { id: sent.submission.id }, data: { sourceManuscriptId: sourceWorkspace } });
    expect((await submissions.history(sent.submission.id, owner, "user")).sourceManuscriptWritable).toBe(true);
    expect((await submissions.history(sent.submission.id, mentor, "user")).sourceManuscriptWritable).toBe(false);
    if (process.env.MENTOR_REVIEW_QA_OUTPUT) {
      await mkdir(dirname(process.env.MENTOR_REVIEW_QA_OUTPUT), { recursive: true });
      await writeFile(process.env.MENTOR_REVIEW_QA_OUTPUT, JSON.stringify(workspace));
    }
    expect(workspace.artifactRevision).toMatchObject({ id: sent.revision.id, contentType: "PDF" });
    expect(workspace.artifactContent).toBeUndefined();
    expect(workspace.manuscriptSource).toBeUndefined();
    expect((await writing.viewSnapshot(project, owner, sourceWorkspace, sourceSnapshot)).manifest).toBeTruthy();
    await expect(writing.viewSnapshot(project, mentor, sourceWorkspace, sourceSnapshot)).rejects.toMatchObject({ statusCode: 404 });
    await expect(writing.detail(project, mentor, sourceWorkspace)).rejects.toMatchObject({ statusCode: 404 });
    const privateSnapshot = await writing.snapshot(project, owner, sourceWorkspace, { label: "Not sent to reviewer", clientKey: randomUUID(), minimumSequences: {} });
    await expect(writing.viewSnapshot(project, mentor, sourceWorkspace, privateSnapshot.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(writing.viewSnapshot(project, stranger, sourceWorkspace, sourceSnapshot)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("scopes integrity evidence strictly to the assigned snapshot and sanitizes persisted integrity notes", async () => {
    const sent = await submissions.create({ projectId: project, title: "Integrity scoped persistence check", submissionType: "RESEARCH_PAPER", manuscriptSnapshotId: sourceSnapshot, mentorId: mentor }, undefined, owner, "user");
    const assigned = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id, reviewerId: mentor } });
    await requests.accept(assigned.reviewRequestId!, mentor);
    const otherSnapshot = (await writing.snapshot(project, owner, sourceWorkspace, { label: "Unshared private snapshot", clientKey: randomUUID(), minimumSequences: {} })).id;
    const hex64 = "a".repeat(64);
    await db.manuscriptIntegrityRecord.createMany({
      data: [
        { projectId: project, workspaceId: sourceWorkspace, snapshotId: sourceSnapshot, kind: "AI_DECLARATION", version: 1, content: { disclosure: "Language polishing only on delivered snapshot", externalUsage: [{ tool: "Grammarly", category: "EDITING" }] }, evidenceDigest: hex64, checksum: hex64, createdById: owner, clientKey: randomUUID(), commandHash: hex64 },
        { projectId: project, workspaceId: sourceWorkspace, snapshotId: otherSnapshot, kind: "RIGHTS_DECLARATION", version: 1, content: { restrictions: "PRIVATE_UNSHARED_SNAPSHOT_SECRET" }, evidenceDigest: hex64, checksum: hex64, createdById: owner, clientKey: randomUUID(), commandHash: hex64 },
      ],
    });
    const wsRes = await fetch(`${base}/reviews/${assigned.id}`, { headers: headers(mentor) });
    expect(wsRes.status).toBe(200);
    const workspace = (await wsRes.json()).data;
    expect(workspace.integrityEvidence).toBeTruthy();
    expect(workspace.integrityEvidence.ai_disclosure.access).toBe("AVAILABLE");
    expect(JSON.stringify(workspace.integrityEvidence.ai_disclosure)).toContain("Language polishing only");
    expect(workspace.integrityEvidence.confidentiality.access).toBe("EMPTY");
    expect(JSON.stringify(workspace.integrityEvidence)).not.toContain("PRIVATE_UNSHARED_SNAPSHOT_SECRET");
    const baseIntegrity = Object.fromEntries(scientificIntegrityChecks.map((c) => [c.key, { status: "CHECKED" as const }]));
    const concernPayload: AcademicReviewInput = {
      expectedRevisionId: workspace.artifactRevision.id,
      expectedRoundNumber: workspace.roundNumber,
      clientKey: randomUUID(),
      overallAssessment: "STRONG",
      overallComment: "Methods are clear, but dataset provenance requires clarification.",
      responses: workspace.criteria.map((c: { key: string; levels: Array<{ id: string; score: number }> }) => ({ criterionKey: c.key, performanceLevelId: c.levels.find((l) => l.score === 4)!.id, comment: "Reasoned feedback." })),
      integrityChecks: {
        ...baseIntegrity,
        authorship: { status: "CHECKED", note: "Stale note must be stripped on save" },
        data: { status: "CONCERN", note: "  Clarify raw dataset provenance and preprocessing steps.  " },
      },
      requiredRevisions: [{ priority: "MAJOR", description: "Provide dataset provenance appendix.", locator: "Data" }],
    };
    const blockedRes = await fetch(`${base}/reviews/${assigned.id}/submit`, { method: "POST", headers: headers(mentor), body: JSON.stringify(concernPayload) });
    expect(blockedRes.status).toBe(409);
    const allowedRes = await fetch(`${base}/reviews/${assigned.id}/submit`, { method: "POST", headers: headers(mentor), body: JSON.stringify({ ...concernPayload, overallAssessment: "MAJOR_REVISION" }) });
    expect(allowedRes.status).toBe(200);
    const persisted = await db.humanReview.findFirstOrThrow({ where: { assignmentId: assigned.id, status: "SUBMITTED" } });
    const persistedChecks = persisted.integrityChecks as Record<string, { status: string; note?: string }>;
    expect(persistedChecks.authorship).toEqual({ status: "CHECKED" });
    expect(persistedChecks.data).toEqual({ status: "CONCERN", note: "Clarify raw dataset provenance and preprocessing steps." });
  });
  it("blocks cancelled, expired and revoked review grants without deleting submitted evidence", async () => {
    const pending = await db.reviewRequest.findFirstOrThrow({ where: { projectId: { not: project }, requesterId: owner, status: "ACCEPTED", respondedAt: null } });
    await requests.cancel(pending.id, owner);
    await expect(requests.accept(pending.id, mentor)).rejects.toMatchObject({ statusCode: 403 });
    const legacySubmission = await submissions.create({ projectId: pending.projectId, title: "Previously delivered feedback", contentSnapshot: "A private draft", submissionType: "RESEARCH_PAPER", mentorId: mentor }, undefined, owner, "user");
    const legacy = await db.reviewRequest.findFirstOrThrow({ where: { submissionId: legacySubmission.submission.id } });
    await db.reviewRequest.update({ where: { id: legacy.id }, data: { status: "REQUESTED", expiresAt: new Date(Date.now() + 86_400_000) } });
    const legacyAssignment = await db.reviewerAssignment.findFirstOrThrow({ where: { reviewRequestId: legacy.id } });
    await db.reviewerAssignment.update({ where: { id: legacyAssignment.id }, data: { status: "assigned" } });
    expect(await requests.detail(legacy.id, mentor)).toMatchObject({ status: "REQUESTED", directMentorDelivery: true });
    await expect(requests.decline(legacy.id, mentor)).rejects.toMatchObject({ statusCode: 403 });
    await expect(requests.accept(legacy.id, stranger)).rejects.toMatchObject({ statusCode: 403 });
    await requests.accept(legacy.id, mentor);
    await requests.accept(legacy.id, mentor);
    expect(await db.reviewRequest.findUniqueOrThrow({ where: { id: legacy.id } })).toMatchObject({ status: "ACCEPTED", respondedAt: null, expiresAt: null });
    expect(await db.notification.count({ where: { userId: owner, targetUuid: legacy.id, type: "REVIEW_REQUEST_ACCEPTED" } })).toBe(0);
    expect((await reviews.getReview(legacyAssignment.id, mentor)).artifactRevision?.id).toBe(legacy.artifactRevisionId);
    await requests.cancel(legacy.id, owner);

    const expiredSubmission = await submissions.create({ projectId: pending.projectId, title: "Expiring review", contentSnapshot: "A private draft", submissionType: "RESEARCH_PAPER", mentorId: mentor }, undefined, owner, "user");
    const expiring = await db.reviewRequest.findFirstOrThrow({ where: { submissionId: expiredSubmission.submission.id } });
    await db.reviewRequest.update({ where: { id: expiring.id }, data: { status: "REQUESTED", expiresAt: new Date(Date.now() - 1000) } });
    await db.reviewerAssignment.updateMany({ where: { reviewRequestId: expiring.id }, data: { status: "assigned" } });
    await expect(requests.accept(expiring.id, mentor)).rejects.toMatchObject({ statusCode: 403 });
    expect((await db.reviewRequest.findUniqueOrThrow({ where: { id: expiring.id } })).status).toBe("EXPIRED");
    await db.mentorAccess.update({ where: { id: policy }, data: { revokedAt: new Date() } });
    expect((await read({ projectId: project }).catch(error => error.statusCode))).toBe(404);
    expect((await fetch(`${base}/reviews/${assignment}`, { headers: headers(mentor) })).status).toBe(403);
    expect((await fetch(`${base}/submissions/${submission}/revisions/${v1}/download`, { headers: headers(mentor) })).status).toBe(403);
    await expect(writing.viewSnapshot(project, mentor, sourceWorkspace, sourceSnapshot)).rejects.toMatchObject({ statusCode: 404 });
    expect((await db.humanReview.findUniqueOrThrow({ where: { id: firstReview } })).revisionId).toBe(v1);
  });
  it("does not leak revoked manuscript metadata or feedback through review list endpoints", async () => {
    const list = await fetch(`${base}/reviews`, { headers: headers(mentor) });
    expect(list.status).toBe(200);
    const body = await list.json();
    expect(body.data.some((row: { id: string }) => row.id === assignment)).toBe(false);
    expect(JSON.stringify(body)).not.toContain("Reproducible methods");
    const center = await fetch(`${base}/review-requests`, { headers: headers(mentor) });
    expect(center.status).toBe(200);
    const requestsBody = await center.json();
    expect(requestsBody.data.incoming.some((row: { id: string }) => row.id === request)).toBe(false);
    expect(JSON.stringify(requestsBody)).not.toContain("Reproducible methods");
  });
  it("creates and publishes a personal review template through the authenticated API", async () => {
    const endpoint = base + "/review-templates";
    const data = {
      name: "Research methods feedback",
      source: "PERSONAL",
      artifactType: "RESEARCH_PROPOSAL",
      publish: true,
      reviewMode: "STRUCTURED_REVIEW",
      guidelines: ["Check reproducibility."],
      criteria: [{ title: "Methods", required: true, allowNotApplicable: false }],
    };
    const post = (body: object) => fetch(endpoint, { method: "POST", headers: headers(mentor), body: JSON.stringify(body) });

    const created = await post(data);
    expect(created.status, await created.clone().text()).toBe(201);
    expect(await created.json()).toMatchObject({
      data: { name: data.name, source: "PERSONAL", status: "PUBLISHED", activeVersion: {
        status: "PUBLISHED", reviewMode: data.reviewMode, guidelines: data.guidelines, criteria: [{ title: "Methods" }],
      } },
    });
    const invalid = await post({ ...data, source: "PROJECT", unexpected: true });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    const invalidRubric = await post({ ...data, reviewMode: "RUBRIC_ASSESSMENT" });
    expect(invalidRubric.status).toBe(400);
    const anonymous = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    expect(anonymous.status).toBe(401);
  });

  it("saves and publishes a draft for an owned project with a migrated identifier", async () => {
    const migrated = await createProjectFixture({ data: {
      title: "Template publication fixture", ownerId: owner, status: "ACTIVE", legacyMongoId: "6ab33f1537802fe30d387530",
    } });
    const endpoint = base + "/review-templates";
    const body = {
      name: "Rubric for the project",
      source: "PROJECT",
      projectId: migrated.legacyMongoId,
      publish: false,
      reviewMode: "RUBRIC_ASSESSMENT",
      criteria: [{ title: "Evidence", levels: [{ label: "Needs evidence", score: 0 }, { label: "Supported", score: 1 }] }],
    };
    const post = (payload: object, actor: string) => fetch(endpoint, {
      method: "POST", headers: headers(actor), body: JSON.stringify(payload),
    });
    expect((await post(body, mentor)).status).toBe(403);
    const created = await post(body, owner);
    expect(created.status, await created.clone().text()).toBe(201);
    const { data } = await created.json();
    expect(data).toMatchObject({ projectId: migrated.id, status: "DRAFT", activeVersion: { status: "DRAFT" } });

    const edited = await fetch(endpoint + "/" + data.id + "/versions", {
      method: "PUT", headers: headers(owner), body: JSON.stringify({
        name: "Updated project rubric", reviewMode: body.reviewMode, artifactType: null, criteria: body.criteria,
      }),
    });
    expect(edited.status, await edited.clone().text()).toBe(200);
    const published = await fetch(endpoint + "/" + data.id + "/publish", { method: "POST", headers: headers(owner) });
    expect(published.status, await published.clone().text()).toBe(200);
    expect(await published.json()).toMatchObject({ data: { name: "Updated project rubric", status: "PUBLISHED" } });
  });

  it.skipIf(process.env.MENTOR_REVIEW_INTERACTIVE_UI !== "1")("serves disposable real-API fixtures for manual student and mentor UI verification", async () => {
    const lifecycleScenarios = process.env.MENTOR_LIFECYCLE_QA === "1" ? ["Todo", "In progress", "Waiting", "Resubmitted", "Completed"] : ["Methods team", "Evidence team"];
    for (const scenario of lifecycleScenarios) {
      const title = `UI audit: ${scenario}`;
      const p = await createProjectFixture({ data: { ownerId: owner, title, status: "ACTIVE", mentorshipSummary: "A study of reproducible academic methods", mentorshipNeeds: "Methodology", mentorshipDiscovery: "SEEKING_MENTOR" } });
      const invite = await consent.request(p.id, owner, { mentorUserId: mentor, message: "Please guide this reproducible study", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null } });
      await consent.accept(p.id, invite.id, mentor, "Accepted", invite.accessPolicy?.version);
      const sent = await submissions.create({ projectId: p.id, title: `${title}: manuscript`, submissionType: "RESEARCH_PAPER", mentorId: mentor, contentSnapshot: "# Research question\nHow can evaluation be reproduced?\n\n# Methods\nWe document the dataset, baselines and evaluation protocol.\n\n# Results\nInitial observations and limitations are reported transparently." }, undefined, owner, "user");
      const assigned = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id } });
      interactiveFixture ??= { submissionId: sent.submission.id, requestId: assigned.reviewRequestId!, projectId: p.id, assignmentId: assigned.id, scenarios: {} };
      if (process.env.MENTOR_LIFECYCLE_QA === "1") {
        const requestId = assigned.reviewRequestId!;
        interactiveFixture.scenarios![scenario] = { requestId, projectId: p.id, assignmentId: assigned.id };
        await requests.accept(requestId, mentor);
        const current = await reviews.getReview(assigned.id, mentor);
        const payload: AcademicReviewInput = { clientKey: randomUUID(), expectedRevisionId: current.artifactRevision!.id, expectedRoundNumber: 1, overallAssessment: "MAJOR_REVISION", overallComment: "Clarify the comparison group and document the reproducibility protocol.", responses: current.criteria.map(c => ({ criterionKey: c.key, performanceLevelId: c.levels.find(level => level.score === 4)!.id, comment: "Methods are clear; please supply the protocol." })), integrityChecks: Object.fromEntries(scientificIntegrityChecks.map(check => [check.key, { status: "CHECKED" as const }])), requiredRevisions: [{ priority: "MAJOR", description: "Document the comparison group", locator: "Methods" }] };
        if (scenario === "In progress") await reviews.saveReview(assigned.id, mentor, payload, false);
        if (["Waiting", "Resubmitted"].includes(scenario)) await reviews.saveReview(assigned.id, mentor, payload, true);
        if (scenario === "Resubmitted") {
          const v2 = await submissions.createVersion(sent.submission.id, { content: "# Revised methods\nComparison criteria and reproducibility protocol added in version two.", summary: "Address the comparison criteria", expectedRevisionNumber: 1 }, owner, "user");
          const item = await db.reviewRevisionItem.findFirstOrThrow({ where: { reviewId: { in: (await db.humanReview.findMany({ where: { assignmentId: assigned.id } })).map(review => review.id) } } });
          await requests.resubmit(requestId, owner, { revisionId: v2.id, responses: [{ revisionItemId: item.id, responseText: "Comparison criteria added in Methods, version 2." }] });
        }
        if (scenario === "Completed") await reviews.saveReview(assigned.id, mentor, { ...payload, commentOnly: true, overallAssessment: undefined, responses: [], requiredRevisions: [] }, true);
      }
    }
    console.log("Disposable UI API ready on 127.0.0.1:4001; finish via the local QA harness.");
    await new Promise<void>((resolve, reject) => { finishInteractive = resolve; const timeout = setTimeout(() => reject(Error("UI verification timed out")), 25 * 60000); timeout.unref(); });
  }, 26 * 60000);
  it("rechecks a scoped reviewer after storage finishes and refuses a concurrently ended mentorship",async()=>{
    const slowMentor=await user(true), p=await createProjectFixture({data:{ownerId:owner,title:"Slow storage authorization",status:"ACTIVE",mentorshipSummary:"A reproducible study requiring methodological review.",mentorshipNeeds:"Methods",mentorshipDiscovery:"SEEKING_MENTOR"}});
    const invitation=await consent.request(p.id,owner,{mentorUserId:slowMentor,message:"Please guide our study methods",idempotencyKey:randomUUID()});await consent.accept(p.id,invitation.id,slowMentor,"Agreed",invitation.accessPolicy?.version);
    const sent=await submissions.create({projectId:p.id,title:"Concurrent storage read",mentorId:slowMentor}, {buffer:Buffer.from("%PDF-1.4\nPinned manuscript v1\n%%EOF"),originalname:"read.pdf",size:40}, owner,"user");
    const assigned=await db.reviewerAssignment.findFirstOrThrow({where:{submissionId:sent.submission.id,reviewerId:slowMentor}});await requests.accept(assigned.reviewRequestId!,slowMentor);
    const relation=await db.mentorRelationship.findFirstOrThrow({where:{sourceRequestId:invitation.id}});
    const reader=vi.spyOn(knowledgeSource,"readStoredPdf").mockImplementationOnce(async()=>{await consent.end(p.id,relation.id,owner);return Buffer.from("%PDF-1.4\nRevoked content must not be sent");});
    try {const response=await fetch(base+"/submissions/"+sent.submission.id+"/revisions/"+sent.revision.id+"/download",{headers:headers(slowMentor),redirect:"manual"});expect([403,404]).toContain(response.status);expect(await response.text()).not.toContain("Revoked content must not be sent");expect(response.headers.get("cache-control")).toBe("private, no-store");}
    finally {reader.mockRestore();}
  });

  it("submits item-only feedback, keeps draft modes isolated, and gives the author the correct next step", async () => {
    const reviewer = await user(true);
    const fixture = await createProjectFixture({ data: { ownerId: owner, title: "Item-only project", status: "ACTIVE", mentorshipSummary: "A reproducible evaluation of student research methods.", mentorshipNeeds: "Methodology", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const invitation = await consent.request(fixture.id, owner, { mentorUserId: reviewer, message: "Please review the research methods", idempotencyKey: randomUUID() });
    await consent.accept(fixture.id, invitation.id, reviewer, "Accepted", invitation.accessPolicy?.version);
    const coauthor = await user(false);
    await db.projectMember.create({ data: { projectId: fixture.id, userId: coauthor, role: "MEMBER", status: "ACTIVE" } });
    const sent = await submissions.create({ projectId: fixture.id, title: "Feedback on the method", submissionType: "RESEARCH_PAPER", mentorId: reviewer, authorIds: [owner, coauthor], contentSnapshot: "# Methods\nEvaluation protocol." }, undefined, owner, "user");
    const task = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id, reviewerId: reviewer } });
    await requests.accept(task.reviewRequestId!, reviewer);
    const workspace = await reviews.getReview(task.id, reviewer);
    const criterion = workspace.criteria[0]!;
    const feedback: AcademicReviewInput = {
      expectedRevisionId: sent.revision.id,
      expectedRoundNumber: 1,
      feedbackOnly: true,
      mentorAction: "SELF_REVISE",
      responses: [],
      requiredRevisions: [{ priority: "MINOR", description: "Explain why this protocol was selected.", locator: "Methodology" }],
    };
    const submit = (payload: AcademicReviewInput) => fetch(`${base}/reviews/${task.id}/submit`, { method: "POST", headers: headers(reviewer), body: JSON.stringify(payload) });
    expect((await submit({ ...feedback, requiredRevisions: [] })).status).toBe(400);
    expect((await submit({ ...feedback, requiredRevisions: [], mentorAction: "RESUBMIT", overallComment: "   " })).status).toBe(400);
    const draft = await reviews.saveReview(task.id, reviewer, {
      ...feedback,
      expectedDraftUpdatedAt: null,
      overallAssessment: "STRONG",
      responses: [{ criterionKey: criterion.key, performanceLevelId: criterion.levels[0]!.id }],
      integrityChecks: { authorship: { status: "CHECKED" } },
    }, false);
    expect(draft.review.mentorAction).toBe("SELF_REVISE");
    expect(draft.responses).toHaveLength(1);
    expect((await requests.detail(task.reviewRequestId!, coauthor)).reviews).toHaveLength(0);
    const stale = await submit({ ...feedback, expectedDraftUpdatedAt: null });
    expect(stale.status).toBe(409);
    const final = {
      ...feedback,
      commentOnly: true,
      expectedDraftUpdatedAt: draft.review.updatedAt.toISOString(),
      clientKey: randomUUID(),
      feedbackIntegrityChecks: { sources: { status: "CONCERN" as const, note: "Please clarify the source of the dataset." } },
    };
    const [response, retry] = await Promise.all([submit(final), submit(final)]);
    expect([response.status, retry.status]).toEqual([200, 200]);
    expect(await db.humanReview.count({ where: { assignmentId: task.id, status: "SUBMITTED" } })).toBe(1);
    const detail = await requests.detail(task.reviewRequestId!, owner);
    expect(detail.status).toBe("COMPLETED");
    expect(detail.reviews[0]).toMatchObject({
      overallComment: null, overallAssessment: null, weightedScore: null, responses: [],
      feedbackOnly: true, mentorAction: "SELF_REVISE", recommendation: "SELF_REVISION",
      integrityChecks: { sources: { status: "CONCERN", note: "Please clarify the source of the dataset." } },
      requiredRevisions: [expect.objectContaining({ locator: "Methodology" })],
    });
    expect(await db.notification.count({ where: { userId: owner, targetUuid: task.reviewRequestId, type: "REVISION_REQUESTED" } })).toBe(0);
    expect((await requests.detail(task.reviewRequestId!, coauthor)).reviews[0]?.mentorAction).toBe("SELF_REVISE");
    expect(await db.notification.count({ where: { userId: coauthor, targetUuid: task.reviewRequestId, type: "REVIEW_SUBMITTED" } })).toBe(1);
    expect((await db.submission.findUniqueOrThrow({ where: { id: sent.submission.id } })).status).toBe("completed");
  });

  it("allows comment-only mentor RESUBMIT without requiredRevisions items", async () => {
    const reviewer = await user(true);
    const fixture = await createProjectFixture({ data: { ownerId: owner, title: "Comment-only resubmit project", status: "ACTIVE", mentorshipSummary: "A reproducible study of feedback workflows.", mentorshipNeeds: "Methodology", mentorshipDiscovery: "SEEKING_MENTOR" } });
    const invitation = await consent.request(fixture.id, owner, { mentorUserId: reviewer, message: "Please review our draft", idempotencyKey: randomUUID() });
    await consent.accept(fixture.id, invitation.id, reviewer, "Accepted", invitation.accessPolicy?.version);
    const sent = await submissions.create({ projectId: fixture.id, title: "Draft needing clarification", submissionType: "RESEARCH_PAPER", mentorId: reviewer, authorIds: [owner], contentSnapshot: "# Draft\nNeeds clearer methodology." }, undefined, owner, "user");
    const task = await db.reviewerAssignment.findFirstOrThrow({ where: { submissionId: sent.submission.id, reviewerId: reviewer } });
    await requests.accept(task.reviewRequestId!, reviewer);

    const payload: AcademicReviewInput = {
      expectedRevisionId: sent.revision.id,
      expectedRoundNumber: 1,
      feedbackOnly: true,
      mentorAction: "RESUBMIT",
      overallAssessment: "MINOR_REVISION",
      overallComment: "Please explain how the evaluation sample was chosen before resubmitting.",
      responses: [],
      requiredRevisions: [],
      clientKey: randomUUID(),
    };
    const response = await fetch(`${base}/reviews/${task.id}/submit`, { method: "POST", headers: headers(reviewer), body: JSON.stringify(payload) });
    expect(response.status).toBe(200);
    const detail = await requests.detail(task.reviewRequestId!, owner);
    expect(detail.status).toBe("REVISION_REQUESTED");
    expect(detail.reviews[0]).toMatchObject({
      overallComment: payload.overallComment,
      feedbackOnly: true,
      mentorAction: "RESUBMIT",
      requiredRevisions: [],
    });
  });
});
