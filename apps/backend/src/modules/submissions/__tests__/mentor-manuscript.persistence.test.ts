import { artifactDigest } from "../mentor-review-artifact.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, unlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep, basename } from "node:path";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { submissionRouter } from "../submission.routes.js";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { tokenService, hashOpaqueToken } from "../../auth/token.service.js";
import { pdfStorageService } from "../../../infrastructure/pdf-storage.service.js";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectMentorshipService as consent } from "../../projects/project-mentorship.service.js";
import { manuscriptService as writing } from "../../workspaces/manuscript.service.js";
import * as compiler from "../../workspaces/manuscript-compiler.js";
import { submissionService as submissions } from "../submission.service.js";
import { reviewRequestService as requests } from "../../reviews/review-request.service.js";
import { reviewService as reviews } from "../../reviews/review.service.js";
import { reviewTemplateService } from "../../reviews/review-template.service.js";
import { sourceState } from "../../workspaces/manuscript-source.js";
import { manuscriptReviewSections, scientificIntegrityChecks, type ManuscriptManifest, type MentorManuscriptSendInput } from "@trend/shared-types";
const storage = vi.hoisted(() => ({ directory: "", files: new Map<string, string>(), bytes: new Map<string, Buffer>() }));
vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn() }, aiJobsQueue: { add: vi.fn() }, manuscriptCompileQueue: { add: vi.fn() } }));
vi.mock("../../../infrastructure/pdf-storage.service.js", () => ({ pdfStorageService: {
  savePdf: vi.fn(async (buffer: Buffer) => { const uri = `fixture:${randomUUID()}`, path = join(storage.directory, `${randomUUID()}.pdf`); await writeFile(path, buffer); storage.files.set(uri, path); storage.bytes.set(uri, buffer); return { uri }; }),
  deletePdf: vi.fn(async (uri: string) => { const path = storage.files.get(uri); if (path) await unlink(path).catch(() => undefined); storage.files.delete(uri); storage.bytes.delete(uri); }),
  getSignedDownloadUrl: vi.fn(async () => null), resolveLocalPath: (uri: string) => storage.files.get(uri) ?? null,
} }));
const enabled = process.env.MENTOR_MANUSCRIPT_INTEGRATION === "1" && (/^\/codex_mentor_workspace_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL ?? "postgres://localhost/unused").pathname) || process.env.MENTOR_ARTIFACT_ISOLATED === "1" && new URL(process.env.DATABASE_URL!).pathname === "/codex_mentorship_gap_import_test" && ["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname));
describe.skipIf(!enabled).sequential("real mentor manuscript snapshot/PDF delivery", () => {
  const db = getPrisma(); let owner: string, mentor: string, outsider: string, project: string, pendingMentor: string, policy: string;
  let draft: string, main: string, snapshot: string, compilation: string;
  let result: Awaited<ReturnType<typeof submissions.sendMentorFeedback>>;
  let firstPdf: Buffer;
  const app = express(); app.use(express.json()); app.use("/submissions", submissionRouter); app.use(errorHandler);
  const server = createServer(app); let origin: string;
  async function token(userId: string) { const sessionId = randomUUID(); await db.refreshToken.create({ data: { userId, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3600000) } }); return tokenService.signAccessToken({ sub: userId, systemRole: "USER", sessionId }).token; }
  async function user(lecturer = false) {
    const row = await db.user.create({ data: { fullName: lecturer ? "Verified Mentor" : "Research author", email: `${randomUUID()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(), admissionBasis: "INVITATION" } });
    await db.academicProfile.create({ data: { userId: row.id, primaryPosition: lecturer ? "LECTURER" : "STUDENT", academicRole: lecturer ? "LECTURER" : "STUDENT", roleVerificationStatus: lecturer ? "VERIFIED" : "SELF_DECLARED", positionStatus: lecturer ? "VERIFIED" : "NOT_SUBMITTED", supportAvailability: { enabled: true }, reviewAvailability: { enabled: true, maximumActiveReviews: 20 } } }); return row.id;
  }
  const input = (values: Partial<MentorManuscriptSendInput> = {}): MentorManuscriptSendInput => ({ projectId: project, mentorId: mentor, clientKey: randomUUID(), source: "SNAPSHOT", manuscriptSnapshotId: snapshot, compilationId: compilation, ...values });
  async function prepare() {
    const sealed = await writing.snapshot(project, owner, draft, { label: "Mentor version", clientKey: randomUUID(), minimumSequences: {}, reuseUnchanged: true });
    if (process.env.MENTOR_ARTIFACT_ISOLATED === "1") {
      // Synthetic compiler output; persistence, PDF extraction, HTTP and access checks remain real.
      const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
      for (let page = 1; page <= 3; page++) doc.addPage().drawText(`SOURCE_VERSION_${sealed.sourceVersion}_PAGE_${page}`, { font });
      const bytes = Buffer.from(await doc.save());
      const job = await db.manuscriptCompilation.create({ data: { snapshotId: sealed.id, requestedById: owner, status: "SUCCESS", texLiveVersion: "2022", toolchain: "pdflatex | TeX Live 2022 / synthetic fixture", pdfData: bytes, checksum: artifactDigest(bytes) } });
      return { snapshot: sealed.id, compilation: job.id };
    }
    const job = await writing.compile(project, owner, draft, sealed.id);
    if (job.status !== "SUCCESS") await compiler.processCompilation(job.id);
    const output = await db.manuscriptCompilation.findUniqueOrThrow({ where: { id: job.id } });
    expect(output.status).toBe("SUCCESS"); return { snapshot: sealed.id, compilation: job.id };
  }
  beforeAll(async () => {
    server.listen(0, "127.0.0.1"); await once(server, "listening"); origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    storage.directory = await mkdtemp(join(tmpdir(), "lumigap-mentor-send-"));
    owner = await user(); mentor = await user(true); pendingMentor = await user(true); outsider = await user();
    project = (await createProjectFixture({ data: { title: "Internal review fixture", ownerId: owner, status: "ACTIVE", mentorshipSummary: "A reproducible educational study with explicit evaluation criteria.", mentorshipNeeds: "Research methodology" } })).id;
    const invitation = await consent.request(project, owner, { mentorUserId: mentor, message: "Please guide our reproducible study", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null } });
    await consent.accept(project, invitation.id, mentor, "Accepted research supervision", invitation.accessPolicy?.version);
    policy = (await db.mentorAccess.findUniqueOrThrow({ where: { requestId: invitation.id } })).id;
    await consent.request(project, owner, { mentorUserId: pendingMentor, message: "Please advise this study", idempotencyKey: randomUUID(), access: { preset: "ADVISOR", permissions: ["MENTOR_CHAT"], expiresAt: null } });
    const created = await writing.create(project, owner, { title: "Evidence-based methods", documentType: "RESEARCH_PAPER", template: "ARTICLE", description: "", clientKey: randomUUID() });
    draft = created.id; main = created.mainFileId!; const prepared = await prepare(); snapshot = prepared.snapshot; compilation = prepared.compilation;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); const path = resolve(storage.directory); if (path.startsWith(resolve(tmpdir()) + sep) && basename(path).startsWith("lumigap-mentor-send-")) await rm(path, { recursive: true, force: true }); });
  it("sends the compiled snapshot without upload and deduplicates simultaneous sends", async () => {
    const payload = input({ message: "Please focus on reproducibility." });
    const [a, b] = await Promise.all([submissions.sendMentorFeedback(payload, undefined, owner, "USER"), submissions.sendMentorFeedback(payload, undefined, owner, "USER")]);
    expect(a.requestId).toBe(b.requestId); expect(a.revisionId).toBe(b.revisionId); result = a;
    const revision = await db.submissionRevision.findUniqueOrThrow({ where: { id: a.revisionId } });
    expect(revision).toMatchObject({ manuscriptSnapshotId: snapshot, contentType: "LATEX", revisionNumber: 1 });
    firstPdf = storage.bytes.get(revision.storageUri!)!;
    expect(firstPdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await db.reviewRequest.count({ where: { submissionId: a.submissionId } })).toBe(1);
    expect(await db.reviewerAssignment.count({ where: { submissionId: a.submissionId } })).toBe(1);
    expect(storage.files.size).toBe(1);
    const duplicate = await submissions.sendMentorFeedback(input(), undefined, owner, "USER"); expect(duplicate.requestId).toBe(a.requestId); expect(duplicate.reused).toBe(true);
  });
  it("reuses the exact successful compilation even when the compiler is unavailable", async () => {
    const cached = await writing.compile(project, owner, draft, snapshot, "pdflatex", "2022");
    expect(cached.id).toBe(compilation); expect(cached.status).toBe("SUCCESS");
  });
  it.skipIf(process.env.MENTOR_ARTIFACT_ISOLATED === "1")("compiles only the selected section and stores precisely the preview bytes", async () => {
    const document = await writing.create(project, owner, { title: "Excerpt selection", documentType: "RESEARCH_PAPER", template: "ARTICLE", description: "", clientKey: randomUUID() });
    const latex = [
      "\\documentclass{article}", "\\begin{document}", "\\section{Introduction}",
      "VISIBLE INTRODUCTION.", "\\subsection{Research questions}", "VISIBLE RESEARCH QUESTION.",
      "\\section{Results}", "PRIVATE ADJACENT RESULT.", "\\end{document}",
    ].join("\n");
    await db.manuscriptFile.update({ where: { id: document.mainFileId! }, data: { crdtState: sourceState(latex), version: { increment: 1 }, sequence: { increment: 1 } } });
    await db.draftWorkspace.update({ where: { id: document.id }, data: { version: { increment: 1 } } });
    const saved = await writing.snapshot(project, owner, document.id, { label: "One section", clientKey: randomUUID(), minimumSequences: {} });
    const manifest = (await db.manuscriptSnapshot.findUniqueOrThrow({ where: { id: saved.id } })).manifest as unknown as ManuscriptManifest;
    const sections = manuscriptReviewSections(manifest);
    const scope = { mode: "EXCERPT" as const, sections: [sections.find(section => section.title === "Introduction")!] };
    const compile = vi.spyOn(compiler, "compileSourceFiles");
    try {
      const authorization = `Bearer ${await token(owner)}`;
      const previewResponse = await fetch(`${origin}/submissions/mentor-feedback/preview`, {
        method: "POST", headers: { Authorization: authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project, manuscriptSnapshotId: saved.id, reviewScope: scope }),
      });
      expect(previewResponse.status).toBe(200);
      const previewProof = previewResponse.headers.get("x-review-artifact-proof")!;
      const sectionScopeKey = previewResponse.headers.get("x-review-artifact-scope")!;
      const bytes = Buffer.from(await previewResponse.arrayBuffer());
      const { files } = compile.mock.calls[0]![0];
      expect(files).toHaveLength(1);
      const isolated = Buffer.from(files[0]!.data, "base64").toString("utf8");
      expect(isolated).toContain("VISIBLE INTRODUCTION.");
      expect(isolated).toContain("VISIBLE RESEARCH QUESTION.");
      expect(isolated).not.toContain("PRIVATE ADJACENT RESULT.");
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
      const payload = input({ manuscriptSnapshotId: saved.id, compilationId: undefined, reviewScope: scope, previewChecksum: artifactDigest(bytes), previewProof });
      const altered = Buffer.concat([bytes, Buffer.from("\n% changed")]);
      await expect(submissions.sendMentorFeedback(payload, { buffer: altered, size: altered.length, originalname: "excerpt.pdf" }, owner, "USER")).rejects.toMatchObject({ statusCode: 409 });
      const form = new FormData();
      for (const [key, value] of Object.entries(payload)) if (value !== undefined) form.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
      form.set("pdf", new Blob([bytes], { type: "application/pdf" }), "excerpt.pdf");
      const sentResponse = await fetch(`${origin}/submissions/mentor-feedback`, { method: "POST", headers: { Authorization: authorization }, body: form });
      expect(sentResponse.status).toBe(201);
      const { data: sent } = await sentResponse.json();
      const revision = await db.submissionRevision.findUniqueOrThrow({ where: { id: sent.revisionId } });
      expect(revision).toMatchObject({ contentType: "PDF", manuscriptSnapshotId: null, contentSnapshot: null, reviewScope: scope });
      expect(storage.bytes.get(revision.storageUri!)).toEqual(bytes);
      expect(compile).toHaveBeenCalledOnce();
      const context = await fetch(`${origin}/submissions/mentor-feedback/context?${new URLSearchParams({ projectId: project, manuscriptId: document.id, scope: "EXCERPT", sectionScopeKey })}`, { headers: { Authorization: authorization } });
      expect(context.status).toBe(200);
      expect((await context.json()).data.submission.id).toBe(sent.submissionId);
    } finally {
      compile.mockRestore();
    }
  });
  it("rejects compilation/snapshot mismatches, pending mentors and unauthorized authors", async () => {
    await expect(submissions.sendMentorFeedback(input({ compilationId: randomUUID() }), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 409 });
    await expect(submissions.sendMentorFeedback(input({ mentorId: pendingMentor }), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 403 });
    await expect(submissions.sendMentorFeedback(input(), undefined, outsider, "USER")).rejects.toThrow();
    const activeMember = await user();
    await db.projectMember.create({ data: { projectId: project, userId: activeMember, role: "MEMBER", status: "ACTIVE" } });
    await expect(submissions.sendMentorFeedback(input(), undefined, activeMember, "USER")).rejects.toMatchObject({ statusCode: 403 });
    await expect(submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation, reviewScope: { mode: "FULL" } }, activeMember, "USER")).rejects.toMatchObject({ statusCode: 403 });
    const otherProject = await createProjectFixture({ data: { title: "Other project", ownerId: owner, status: "ACTIVE" } });
    await expect(submissions.sendMentorFeedback(input({ projectId: otherProject.id }), undefined, owner, "USER")).rejects.toThrow();
  });
  it("serves the new multipart and context APIs through real authentication and rejects malformed requests", async () => {
    const auth = await token(owner);
    const form = new FormData();
    for (const [key, value] of Object.entries(input())) if (value !== undefined) form.set(key, String(value));
    const response = await fetch(`${origin}/submissions/mentor-feedback`, { method: "POST", headers: { Authorization: `Bearer ${auth}` }, body: form });
    expect(response.status).toBe(201); expect((await response.json()).data).toMatchObject({ requestId: result.requestId, reused: true });
    const url = `${origin}/submissions/mentor-feedback/context?projectId=${project}&manuscriptId=${draft}`;
    expect((await fetch(url)).status).toBe(401);
    const context = await fetch(url, { headers: { Authorization: `Bearer ${auth}` } });
    expect(context.status).toBe(200); expect((await context.json()).data.submission.id).toBe(result.submissionId);
    expect((await fetch(url, { headers: { Authorization: `Bearer ${await token(mentor)}` } })).status).toBe(403);
    form.set("responses", "invalid-json");
    expect((await fetch(`${origin}/submissions/mentor-feedback`, { method: "POST", headers: { Authorization: `Bearer ${auth}` }, body: form })).status).toBe(400);
  });

  it("serves version history with an open mentor request and no submitted reviews", async () => {
    const url = `${origin}/submissions/${result.submissionId}/history`;
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: `Bearer ${await token(outsider)}` } })).status).toBe(403);

    const response = await fetch(url, { headers: { Authorization: `Bearer ${await token(owner)}` } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        versions: [{ id: result.revisionId, reviews: [] }],
        reviewRequests: [{ id: result.requestId, revisionId: result.revisionId, status: "ACCEPTED" }],
      },
    });
  });

  it("pins Mentor access and v1 PDF while the live source changes", async () => {
    const workspace = await reviews.getReview(result.assignmentId, mentor);
    expect(workspace.artifactRevision).toMatchObject({ id: result.revisionId, contentType: "PDF" });
    expect(workspace.artifactContent).toBeUndefined();
    expect(workspace.manuscriptSource).toBeUndefined();
    expect(workspace.comparisonVersions[0]).toMatchObject({ id: result.revisionId, contentType: "PDF", contentSnapshot: null, hasPdf: true });
    expect((await requests.detail(result.requestId, mentor)).artifactContent).toBeUndefined();
    expect((await submissions.listRevisions(result.submissionId, mentor, "USER"))[0]).toMatchObject({ contentType: "PDF", contentSnapshot: null });
    const mentorVersion = (await submissions.history(result.submissionId, mentor, "USER")).versions[0]!;
    expect(mentorVersion).toMatchObject({ id: result.revisionId, contentType: "PDF", contentSnapshot: null, hasPdf: true });
    expect(mentorVersion.manuscriptSnapshotId).toBeUndefined();
    expect((await submissions.history(result.submissionId, owner, "USER")).versions[0]!.contentSnapshot).toContain("\\documentclass");
    await expect(writing.viewSnapshot(project, mentor, draft, snapshot)).rejects.toMatchObject({ statusCode: 404 });
    const download = await submissions.resolveDownload(result.submissionId, result.revisionId, mentor, "USER");
    expect(download.kind).toBe("buffer");
    if (download.kind === "buffer") expect(Buffer.from(download.content)).toEqual(firstPdf);
    await expect(writing.detail(project, mentor, draft)).rejects.toThrow();
    await db.manuscriptFile.update({ where: { id: main }, data: { crdtState: sourceState("\\documentclass{article}\n\\begin{document}Revised methods and evaluation.\n\\newpage\nDetailed evaluation protocol.\n\\end{document}"), sequence: { increment: 1 }, version: { increment: 1 } } });
    await db.draftWorkspace.update({ where: { id: draft }, data: { version: { increment: 1 } } });
    expect(storage.bytes.get((await db.submissionRevision.findUniqueOrThrow({ where: { id: result.revisionId } })).storageUri!)).toEqual(firstPdf);
  });
  it("requests resubmission without a template and with an explicit obligation independent of severity", async () => {
    const workspace = await reviews.getReview(result.assignmentId, mentor);
    expect(workspace.request?.templateVersionId).toBeNull();
    expect(workspace.criteria).toEqual([]);
    const pinnedReview = { expectedRevisionId: result.revisionId, expectedRoundNumber: workspace.roundNumber, expectedTemplateVersionId: null, responses: [] };
    await expect(reviews.saveReview(result.assignmentId, mentor, { ...pinnedReview, mentorOutcome: "INTERNAL_APPROVAL" }, true)).rejects.toMatchObject({ statusCode: 400 });
    await expect(reviews.saveReview(result.assignmentId, mentor, { ...pinnedReview, mentorOutcome: "REQUEST_RESUBMISSION", requiredRevisions: [{ priority: "MAJOR", requiresAction: false, description: "Consider discussing evaluation." }] }, true)).rejects.toMatchObject({ statusCode: 400 });
    const submittedReview = await reviews.saveReview(result.assignmentId, mentor, {
      ...pinnedReview, clientKey: randomUUID(), mentorOutcome: "REQUEST_RESUBMISSION", revisionSeverity: "MAJOR_REVISION",
      requiredRevisions: [
        { priority: "SUGGESTION", requiresAction: true, description: "Explain the comparison group and evaluation protocol.", locator: "Methods" },
        { priority: "MAJOR", requiresAction: false, description: "Consider adding an optional diagram." },
      ],
    }, true);
    expect(submittedReview.review.overallAssessment).toBe("MAJOR_REVISION");
    expect((await requests.detail(result.requestId, owner)).reviews[0]?.overallAssessment).toBe("MAJOR_REVISION");
    const context = await submissions.mentorFeedbackContext({ projectId: project, manuscriptId: draft }, owner, "USER");
    expect(context.submission?.id).toBe(result.submissionId); const item = context.requests[0]!.items.find(item => !item.optional)!;
    expect(item.priority).toBe("SUGGESTION");
    expect(context.requests[0]!.items.find(item => item.priority === "MAJOR")?.optional).toBe(true);
    const prepared = await prepare(); snapshot = prepared.snapshot; compilation = prepared.compilation;
    await expect(submissions.sendMentorFeedback(input({ submissionId: result.submissionId, expectedRevisionNumber: 1 }), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 400 });
    const payload = input({ submissionId: result.submissionId, expectedRevisionNumber: 1, responses: [{ revisionItemId: item.id, responseText: "The updated methods describe the comparison group and protocol." }] });
    vi.spyOn(requests, "resubmit").mockRejectedValueOnce(new Error("Temporary delivery failure"));
    await expect(submissions.sendMentorFeedback(payload, undefined, owner, "USER")).rejects.toThrow("Temporary delivery failure");
    expect((await reviews.getReview(result.assignmentId, mentor)).artifactRevision?.id).toBe(result.revisionId);
    expect(await db.submissionRevision.count({ where: { submissionId: result.submissionId } })).toBe(2);
    const sent = await submissions.sendMentorFeedback(payload, undefined, owner, "USER");
    expect(sent).toMatchObject({ submissionId: result.submissionId, requestId: result.requestId, revisionNumber: 2 });
    expect(await db.submissionRevision.count({ where: { submissionId: sent.submissionId } })).toBe(2);
    expect((await reviews.getReview(result.assignmentId, mentor)).artifactRevision?.id).toBe(sent.revisionId);
    expect((await db.humanReview.findFirstOrThrow({ where: { assignmentId: result.assignmentId, status: "SUBMITTED" } })).revisionId).toBe(result.revisionId);
  });
  it("keeps external PDF provenance separate and rejects malformed PDF bytes", async () => {
    const doc = await PDFDocument.create(); doc.addPage([300, 400]); const bytes = Buffer.from(await doc.save());
    const sent = await submissions.sendMentorFeedback(input({ source: "PDF", manuscriptSnapshotId: undefined, compilationId: undefined, title: "External manuscript" }), { buffer: bytes, size: bytes.length, originalname: "external.pdf" }, owner, "USER");
    const repeated = await submissions.sendMentorFeedback(input({ source: "PDF", manuscriptSnapshotId: undefined, compilationId: undefined, title: "External manuscript" }), { buffer: bytes, size: bytes.length, originalname: "external.pdf" }, owner, "USER");
    expect(repeated.requestId).toBe(sent.requestId); expect(repeated.reused).toBe(true);
    expect(sent.submissionId).not.toBe(result.submissionId);
    expect(await db.submissionRevision.findUniqueOrThrow({ where: { id: sent.revisionId } })).toMatchObject({ manuscriptSnapshotId: null, contentType: "PDF" });
    await expect(submissions.sendMentorFeedback(input({ source: "PDF", manuscriptSnapshotId: undefined, compilationId: undefined }), { buffer: Buffer.from("%PDF-1.7\nspoof\n%%EOF"), size: 22, originalname: "fake.pdf" }, owner, "USER")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("pins the template for a requested academic assessment and accepts linked feedback for a low rating", async () => {
    const doc = await PDFDocument.create();
    doc.addPage().drawText("Formal assessment fixture");
    const bytes = Buffer.from(await doc.save());
    const sent = await submissions.sendMentorFeedback(input({
      source: "PDF", manuscriptSnapshotId: undefined, compilationId: undefined,
      title: "Formal assessment fixture", formalReviewRequired: true,
    }), { buffer: bytes, size: bytes.length, originalname: "formal.pdf" }, owner, "USER");
    const workspace = await reviews.getReview(sent.assignmentId, mentor);
    expect(workspace.request?.formalReviewRequired).toBe(true);
    expect(workspace.templateVersion?.versionNumber).toBe(2);
    expect(workspace.templateSelection.canChangeTemplate).toBe(false);
    await expect(requests.changeTemplate(sent.requestId, { templateVersionId: null }, mentor)).rejects.toMatchObject({ statusCode: 403 });
    const pinned = { expectedRevisionId: sent.revisionId, expectedRoundNumber: workspace.roundNumber };
    await expect(reviews.saveReview(sent.assignmentId, mentor, {
      ...pinned, feedbackOnly: true, mentorAction: "CONTINUE", overallComment: "Attempt a shortcut.", responses: [],
    }, true)).rejects.toMatchObject({ statusCode: 400 });
    const assessment = {
      ...pinned, overallAssessment: "COMPLETE" as const, overallComment: "The methods need more explanation.",
      responses: workspace.criteria.map((criterion, index) => ({
        criterionKey: criterion.key,
        performanceLevelId: criterion.levels.find(level => level.score === (index === 0 ? 1 : 4))!.id,
      })),
      integrityChecks: Object.fromEntries(scientificIntegrityChecks.map(check => [check.key, { status: "CHECKED" as const }])),
      requiredRevisions: [{ priority: "SUGGESTION" as const, description: "Explain why this design addresses the question.", criterionKey: workspace.criteria[0]!.key }],
    };
    const { overallAssessment: _legacyAssessment, ...revisionDraft } = assessment;
    const draftWithOverallSeverity = await reviews.saveReview(sent.assignmentId, mentor, {
      ...revisionDraft, mentorOutcome: "REQUEST_RESUBMISSION", revisionSeverity: "MINOR_REVISION",
      requiredRevisions: [{ priority: "MAJOR", requiresAction: true, description: "Include a comparison against the baseline." }],
    }, false);
    expect(draftWithOverallSeverity.review.overallAssessment).toBe("MINOR_REVISION");
    await expect(reviews.saveReview(sent.assignmentId, mentor, {
      ...revisionDraft, mentorOutcome: "SEND_FEEDBACK", revisionSeverity: "MAJOR_REVISION",
    }, true)).rejects.toMatchObject({ statusCode: 400 });
    const evidenceGap = { ...assessment.integrityChecks, data: { status: "INSUFFICIENT_EVIDENCE" as const, note: "The materials supplied do not include the supporting data." } };
    await expect(reviews.saveReview(sent.assignmentId, mentor, {
      ...assessment, overallAssessment: "STRONG", integrityChecks: evidenceGap,
    }, true)).rejects.toMatchObject({ statusCode: 409 });
    const saved = await reviews.saveReview(sent.assignmentId, mentor, {
      ...assessment,
      integrityChecks: { ...assessment.integrityChecks, data: { status: "INSUFFICIENT_EVIDENCE" } },
      requiredRevisions: [...assessment.requiredRevisions, {
        priority: "SUGGESTION", integrityCheckKey: "data",
        description: "Identify the archive where the supporting data can be reviewed.",
      }],
    }, true);
    expect(saved.review).toMatchObject({ overallAssessment: "COMPLETE", templateVersionId: workspace.templateVersion?.id });
    expect(saved.requiredRevisions).toHaveLength(2);
    expect(saved.requiredRevisions[1]?.integrityCheckKey).toBe("data");
    const detail = await requests.detail(sent.requestId, owner);
    expect(detail.status).toBe("COMPLETED");
    expect(detail.reviews[0]?.integrityChecks).toMatchObject({ data: { status: "INSUFFICIENT_EVIDENCE" } });
  });

  it("switches a draft between no template and a personal template without moving grades across criteria", async () => {
    const doc = await PDFDocument.create();
    doc.addPage().drawText("Optional template fixture");
    const bytes = Buffer.from(await doc.save());
    const sent = await submissions.sendMentorFeedback(input({
      source: "PDF", manuscriptSnapshotId: undefined, compilationId: undefined, title: "Optional template fixture",
    }), { buffer: bytes, size: bytes.length, originalname: "optional.pdf" }, owner, "USER");
    const makeTemplate = (name: string, title: string, author = mentor) => reviewTemplateService.create({
      name, source: "PERSONAL", artifactType: "RESEARCH_PAPER", reviewMode: "STRUCTURED_REVIEW", publish: true,
      guidelines: [], criteria: [{ key: "focus", title, required: true }],
    }, author, "USER");
    const [first, second, privateTemplate] = await Promise.all([
      makeTemplate("Method assessment", "Research method"),
      makeTemplate("Presentation assessment", "Writing quality"),
      makeTemplate("Private assessment", "Private criterion", outsider),
    ]);
    const initial = await requests.eligibleTemplates(sent.requestId, mentor);
    expect(initial).toMatchObject({ currentTemplateVersionId: null, canUseNoTemplate: true });
    expect(initial.templates.map(template => template.id)).toContain(first.id);
    expect(initial.templates.map(template => template.id)).not.toContain(privateTemplate.id);
    await expect(requests.changeTemplate(sent.requestId, { templateVersionId: privateTemplate.activeVersion!.id }, mentor)).rejects.toMatchObject({ statusCode: 403 });
    await requests.changeTemplate(sent.requestId, { templateVersionId: first.activeVersion!.id, expectedTemplateVersionId: null }, mentor);
    const pin = { expectedRevisionId: sent.revisionId, expectedRoundNumber: 1, expectedTemplateVersionId: first.activeVersion!.id };
    const draft = await reviews.saveReview(sent.assignmentId, mentor, {
      ...pin, mentorOutcome: "SEND_FEEDBACK", overallComment: "Review the connection between goals and methods.",
      responses: [{ criterionKey: "focus", assessment: "NEEDS_IMPROVEMENT" }],
      requiredRevisions: [{ criterionKey: "focus", priority: "MAJOR", requiresAction: false, description: "Explain how these methods answer the question." }],
    }, false);
    const change = { templateVersionId: second.activeVersion!.id, expectedTemplateVersionId: first.activeVersion!.id, expectedRevisionId: sent.revisionId };
    await expect(requests.changeTemplate(sent.requestId, change, mentor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(requests.changeTemplate(sent.requestId, { ...change, expectedDraftUpdatedAt: null, confirmDraftReset: true }, mentor)).rejects.toMatchObject({ statusCode: 409 });
    await requests.changeTemplate(sent.requestId, { ...change, expectedDraftUpdatedAt: draft.review.updatedAt.toISOString(), confirmDraftReset: true }, mentor);
    const switched = await reviews.getReview(sent.assignmentId, mentor);
    expect(switched.responses).toEqual([]);
    expect(switched.criteria[0]?.title).toBe("Writing quality");
    expect(switched.review?.overallComment).toBe(draft.review.overallComment);
    expect(switched.requiredRevisions).toEqual([expect.objectContaining({ description: draft.requiredRevisions[0]!.description, criterionKey: undefined, requiresAction: false })]);
    await requests.changeTemplate(sent.requestId, { templateVersionId: null, expectedTemplateVersionId: second.activeVersion!.id }, mentor);
    const freeForm = await reviews.getReview(sent.assignmentId, mentor);
    expect(freeForm.criteria).toEqual([]);
    expect(freeForm.requiredRevisions).toHaveLength(1);
    await reviews.saveReview(sent.assignmentId, mentor, {
      expectedRevisionId: sent.revisionId, expectedRoundNumber: 1, expectedTemplateVersionId: null,
      mentorOutcome: "SEND_FEEDBACK", responses: [], requiredRevisions: [{ description: "Clarify the opening sentence.", priority: "MINOR", requiresAction: true }],
    }, true);
    const detail = await requests.detail(sent.requestId, owner);
    expect(detail.templateVersion).toBeUndefined();
    expect(detail.reviews[0]).toMatchObject({ templateVersionId: null, mentorAction: "SELF_REVISE", overallAssessment: null });
  });

  it("pins full and focused artifacts separately, rejects forged focus and preserves canonical history", async () => {
    const full = await db.submission.findUniqueOrThrow({ where: { sourceManuscriptId: draft } });
    const preview = await submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation, reviewScope: { mode: "FOCUSED", locator: "Methods, original PDF page 2" } }, owner, "USER");
    expect(preview.bytes).toEqual(Buffer.from((await db.manuscriptCompilation.findUniqueOrThrow({ where: { id: compilation } })).pdfData!));
    await expect(submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation, reviewScope: { mode: "FOCUSED", sections: [{ filePath: "secret.tex", title: "Forged section", fromLine: 1, toLine: 99 }] } }, owner, "USER")).rejects.toMatchObject({ statusCode: 409 });
    expect((await db.submission.findUniqueOrThrow({ where: { id: full.id } })).currentRevisionId).toBe(full.currentRevisionId);
    await expect(submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation }, mentor, "USER")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("isolates excerpts, deduplicates exact artifacts, serves only authorized PDFs and cannot alter canonical readiness", async () => {
    const canonical = await db.submission.findUniqueOrThrow({ where: { sourceManuscriptId: draft } });
    const preview = await submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation, reviewScope: { mode: "EXCERPT", pages: [2] } }, owner, "USER");
    const payload = input({ reviewScope: { mode: "EXCERPT", pages: [2] }, previewChecksum: preview.checksum });
    const sent = await submissions.sendMentorFeedback(payload, undefined, owner, "USER");
    const duplicate = await submissions.sendMentorFeedback({ ...payload, clientKey: randomUUID() }, undefined, owner, "USER");
    expect(duplicate.revisionId).toBe(sent.revisionId); expect(duplicate.requestId).toBe(sent.requestId);
    const other = await submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: snapshot, compilationId: compilation, reviewScope: { mode: "EXCERPT", pages: [1] } }, owner, "USER");
    const second = await submissions.sendMentorFeedback(input({ reviewScope: { mode: "EXCERPT", pages: [1] }, previewChecksum: other.checksum }), undefined, owner, "USER");
    expect(second.submissionId).not.toBe(sent.submissionId); expect(sent.submissionId).not.toBe(canonical.id);
    const revision = await db.submissionRevision.findUniqueOrThrow({ where: { id: sent.revisionId } });
    expect(revision).toMatchObject({ manuscriptSnapshotId: null, contentSnapshot: null, contentType: "PDF" });
    expect(await PDFDocument.load(storage.bytes.get(revision.storageUri!)!).then(doc => doc.getPageCount())).toBe(1);
    await requests.accept(sent.requestId, mentor);
    const workspace = await reviews.getReview(sent.assignmentId, mentor);
    expect(workspace.artifactContent).toBeUndefined(); expect(workspace.manuscriptSource).toBeUndefined();
    expect(workspace.artifactRevision?.reviewScope).toMatchObject({ mode: "EXCERPT", pages: [2] });
    expect(JSON.stringify(workspace.artifactRevision)).not.toContain(snapshot);
    const download = await submissions.resolveDownload(sent.submissionId, sent.revisionId, mentor, "USER");
    expect(download.kind).toBe("buffer"); if (download.kind === "buffer") expect(artifactDigest(download.content)).toBe(preview.checksum);
    await expect(submissions.resolveDownload(canonical.id, canonical.currentRevisionId!, outsider, "USER")).rejects.toThrow();
    await expect(submissions.addRevision(sent.submissionId, "unsafe replacement", { buffer: firstPdf, size: firstPdf.length, originalname: "full.pdf" }, owner, "USER")).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.submission.findUniqueOrThrow({ where: { id: canonical.id } })).toMatchObject({ currentRevisionId: canonical.currentRevisionId, status: canonical.status });
    await expect(submissions.sendMentorFeedback(input({ reviewScope: { mode: "EXCERPT", pages: [2] }, previewChecksum: "0".repeat(64) }), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 409 });
    const context = await submissions.mentorFeedbackContext({ projectId: project, submissionId: sent.submissionId }, owner, "USER");
    expect(context.submission?.sourceManuscriptId).toBe(draft);
    expect(context.submission?.reviewScope).toMatchObject({ mode: "EXCERPT", pages: [2] });
    await requests.accept(second.requestId, mentor);
    const secondWorkspace = await reviews.getReview(second.assignmentId, mentor);
    const excerptReview = { expectedRevisionId: second.revisionId, expectedRoundNumber: secondWorkspace.roundNumber, clientKey: randomUUID(), overallComment: "Only the selected page was reviewed.", responses: [] };
    await expect(reviews.saveReview(second.assignmentId, mentor, { ...excerptReview, mentorOutcome: "INTERNAL_APPROVAL" }, true)).rejects.toMatchObject({ statusCode: 400 });
    expect(secondWorkspace.templateSelection.canChangeTemplate).toBe(true);
    const templates = await requests.eligibleTemplates(second.requestId, mentor);
    expect(templates.canChangeTemplate).toBe(true);
    await requests.changeTemplate(second.requestId, {
      templateVersionId: templates.suggestedTemplateVersionId!,
      expectedRevisionId: second.revisionId,
      expectedTemplateVersionId: null,
    }, mentor);
    const scopedWorkspace = await reviews.getReview(second.assignmentId, mentor);
    const [scoredCriterion, outsideCriterion, lackingCriterion] = scopedWorkspace.criteria;
    const level = scoredCriterion!.levels.at(-1)!;
    const scored = { criterionKey: scoredCriterion!.key, performanceLevelId: level.id, comment: "The shared page provides the evidence for this score." };
    const outside = { criterionKey: outsideCriterion!.key, scopeStatus: "OUTSIDE_SCOPE" as const };
    const lacking = { criterionKey: lackingCriterion!.key, scopeStatus: "INSUFFICIENT_EVIDENCE" as const };
    const assessment = { ...excerptReview, overallAssessment: "COMPLETE" as const };
    await expect(reviews.saveReview(second.assignmentId, mentor, {
      ...assessment, responses: [outside, lacking],
    }, true)).rejects.toMatchObject({ statusCode: 400 });
    await expect(reviews.saveReview(second.assignmentId, mentor, {
      ...assessment, responses: [{ ...scored, scopeStatus: "OUTSIDE_SCOPE" }],
    }, false)).rejects.toMatchObject({ statusCode: 400 });
    const draftAssessment = await reviews.saveReview(second.assignmentId, mentor, {
      ...assessment, feedbackOnly: true, overallAssessment: undefined, responses: [scored, outside, lacking],
    }, false);
    expect(draftAssessment.responses).toEqual(expect.arrayContaining([
      expect.objectContaining({ criterionKey: scored.criterionKey, score: level.score }),
      expect.objectContaining({ ...outside, score: null }),
      expect.objectContaining({ ...lacking, score: null }),
    ]));
    const assessed = await reviews.saveReview(second.assignmentId, mentor, {
      ...assessment, expectedDraftUpdatedAt: draftAssessment.review.updatedAt.toISOString(),
      responses: [scored, outside, lacking],
      requiredRevisions: [{ priority: "SUGGESTION", description: "Define the abbreviation on the shared page." }],
    }, true);
    expect(assessed.review).toMatchObject({ feedbackOnly: false, weightedScore: null, revisionId: second.revisionId });
    expect(assessed.requiredRevisions).toHaveLength(1);
    const sharedReview = (await requests.detail(second.requestId, owner)).reviews[0]!;
    expect(sharedReview.responses).toEqual(expect.arrayContaining([
      expect.objectContaining({ ...outside, score: null }),
      expect.objectContaining({ ...lacking, score: null }),
    ]));
    const historyResponse = await fetch(`${origin}/submissions/${second.submissionId}/history`, {
      headers: { Authorization: `Bearer ${await token(owner)}` },
    });
    expect(historyResponse.status).toBe(200);
    expect(await historyResponse.json()).toMatchObject({
      success: true,
      data: {
        versions: [{
          id: second.revisionId,
          reviews: [{
            id: assessed.review.id,
            weightedScore: null,
            responses: expect.arrayContaining([
              expect.objectContaining({ criterionKey: scored.criterionKey, score: level.score, scopeStatus: null }),
              expect.objectContaining({ ...outside, score: null }),
              expect.objectContaining({ ...lacking, score: null }),
            ]),
          }],
        }],
        reviewRequests: [{ id: second.requestId, revisionId: second.revisionId, status: "COMPLETED" }],
      },
    });
    const listed = (await submissions.listMine(owner, "USER", project)).find(item => item.id === second.submissionId)!;
    expect(listed.reviewScope).toMatchObject({ mode: "EXCERPT", pages: [1] });
    expect(listed.reviewSummary).toMatchObject({ hasCompletedInternalApproval: false, state: "COMPLETED" });

    await reviews.saveReview(sent.assignmentId, mentor, { expectedRevisionId: sent.revisionId, expectedRoundNumber: workspace.roundNumber, clientKey: randomUUID(), mentorOutcome: "REQUEST_RESUBMISSION", responses: [], requiredRevisions: [{ priority: "MAJOR", description: "Clarify the selected-page method.", locator: "Excerpt page 1, original page 2" }] }, true);
    const revisionContext = await submissions.mentorFeedbackContext({ projectId: project, submissionId: sent.submissionId }, owner, "USER");
    const issue = revisionContext.requests[0]!.items[0]!;
    await db.manuscriptFile.update({ where: { id: main }, data: { crdtState: sourceState("\\documentclass{article}\n\\begin{document}Study overview.\n\\newpage\nUpdated selected-page method.\n\\end{document}"), sequence: { increment: 1 }, version: { increment: 1 } } });
    await db.draftWorkspace.update({ where: { id: draft }, data: { version: { increment: 1 } } });
    const next = await prepare();
    const nextPreview = await submissions.previewMentorArtifact({ projectId: project, manuscriptSnapshotId: next.snapshot, compilationId: next.compilation, reviewScope: { mode: "EXCERPT", pages: [2] } }, owner, "USER");
    const revised = await submissions.sendMentorFeedback(input({ submissionId: sent.submissionId, expectedRevisionNumber: 1, manuscriptSnapshotId: next.snapshot, compilationId: next.compilation, reviewScope: { mode: "EXCERPT", pages: [2] }, previewChecksum: nextPreview.checksum, responses: [{ revisionItemId: issue.id, responseText: "The selected page now explains the method." }] }), undefined, owner, "USER");
    expect(revised).toMatchObject({ submissionId: sent.submissionId, requestId: sent.requestId, revisionNumber: 2 });
    expect((await reviews.getReview(sent.assignmentId, mentor)).artifactRevision?.id).toBe(revised.revisionId);
    expect((await db.humanReview.findFirstOrThrow({ where: { assignmentId: sent.assignmentId, status: "SUBMITTED" } })).revisionId).toBe(sent.revisionId);
    expect((await db.submission.findUniqueOrThrow({ where: { id: canonical.id } })).currentRevisionId).toBe(canonical.currentRevisionId);
    const followUp = { expectedRevisionId: revised.revisionId, expectedRoundNumber: 2, feedbackOnly: true, mentorAction: "CONTINUE" as const, responses: [] };
    await expect(reviews.saveReview(sent.assignmentId, mentor, followUp, true)).rejects.toMatchObject({ statusCode: 409 });
    await requests.resolveRevisionItem(sent.requestId, issue.id, "ACCEPTED", mentor, revised.revisionId);
    await reviews.saveReview(sent.assignmentId, mentor, followUp, true);
    expect((await requests.detail(sent.requestId, owner)).status).toBe("COMPLETED");

  });

  it("rechecks sender and source after file storage, preserving authorization across races", async () => {
    const save = vi.mocked(pdfStorageService.savePdf), original = save.getMockImplementation()!;
    save.mockImplementationOnce(async (...args) => { const stored = await original(...args); await db.user.update({ where: { id: owner }, data: { isActive: false } }); return stored; });
    try { await expect(submissions.sendMentorFeedback(input(), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 401 }); }
    finally { await db.user.update({ where: { id: owner }, data: { isActive: true } }); }
    save.mockImplementationOnce(async (...args) => { const stored = await original(...args); await db.draftWorkspace.update({ where: { id: draft }, data: { archivedAt: new Date() } }); return stored; });
    try { await expect(submissions.sendMentorFeedback(input(), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 404 }); }
    finally { await db.draftWorkspace.update({ where: { id: draft }, data: { archivedAt: null } }); }
    expect(await db.submissionRevision.count({ where: { submissionId: result.submissionId } })).toBe(2);
  });
  it("revocation blocks both review access and new sends without deleting feedback", async () => {
    await db.mentorAccess.update({ where: { id: policy }, data: { revokedAt: new Date() } });
    await expect(reviews.getReview(result.assignmentId, mentor)).rejects.toThrow();
    await expect(submissions.sendMentorFeedback(input(), undefined, owner, "USER")).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.humanReview.count({ where: { assignmentId: result.assignmentId, status: "SUBMITTED" } })).toBe(1);
  });
});
