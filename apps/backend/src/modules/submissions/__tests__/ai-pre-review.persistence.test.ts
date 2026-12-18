import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { aiJobsQueue } from "../../../infrastructure/queue.js";
import { auditService } from "../../audit/audit.service.js";
import { aiReviewerClient, type AiPreReviewResponse } from "../../papers/ai-reviewer.client.js";
import { extractPdfPages, readStoredPdf } from "../../knowledge/knowledge.source.js";
import { retrieve } from "../../retrieval/retriever.js";
import { AI_PRE_REVIEW_JOB, aiPreReviewJobId, submissionService } from "../submission.service.js";

// Never enqueue real jobs from tests: a running dev worker would call the AI reviewer.
vi.mock("../../../infrastructure/queue.js", () => ({ aiJobsQueue: { add: vi.fn().mockResolvedValue(undefined) } }));

vi.mock("../../retrieval/retriever.js", () => ({ retrieve: vi.fn().mockResolvedValue([]) }));
vi.mock("../../knowledge/knowledge.source.js", () => ({ readStoredPdf: vi.fn(), extractPdfPages: vi.fn() }));

const aiResponse: AiPreReviewResponse = {
  status: "completed",
  provider: "test-provider",
  model: "test-model",
  analysis: {
    summary: "Pre-review summary for the test.",
    goal_alignment: { assessment: "Aligned", evidence_ids: [] },
    rq_coverage: [],
    unsupported_claims: [],
    citation_issues: [],
    contribution_comparison: "Comparable to prior work.",
    review_focus_areas: ["Methodology"],
    limitations: [],
  },
};

describe.sequential("AI pre-review run by the ai-jobs worker (PostgreSQL)", () => {
  const marker = crypto.randomUUID();
  const prisma = getPrisma();
  const submissionIds: string[] = [];
  let userId = "";
  let projectId = "";

  async function createSubmission(status: string) {
    const submission = await prisma.submission.create({ data: { projectId, createdById: userId, title: `Pre-review ${marker.slice(0, 8)}`, status } });
    submissionIds.push(submission.id);
    return submission;
  }
  const queuedRecord = async (submissionId: string, status = "QUEUED") => prisma.aiPreReview.create({ data: { submissionId, requestedById: userId, status } });

  beforeAll(async () => {
    vi.spyOn(auditService, "log").mockResolvedValue(undefined);
    vi.spyOn(aiReviewerClient, "preReview").mockResolvedValue(aiResponse);
    const user = await prisma.user.create({ data: { fullName: "Pre-review user", email: `pre-review-${marker}@example.test`, systemRole: "ADMIN" } });
    userId = user.id;
    projectId = (await createProjectFixture({ data: { title: `Pre-review ${marker.slice(0, 8)}`, ownerId: userId } })).id;
  });

  afterAll(async () => {
    await prisma.aiPreReview.deleteMany({ where: { submissionId: { in: submissionIds } } });
    await prisma.submissionRevision.deleteMany({ where: { submissionId: { in: submissionIds } } });
    await prisma.submission.deleteMany({ where: { id: { in: submissionIds } } });
    if (projectId) await prisma.project.deleteMany({ where: { id: projectId } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    vi.restoreAllMocks();
  });

  it("queues a QUEUED record and a job keyed by that record", async () => {
    const submission = await createSubmission("submitted");

    const result = await submissionService.runAiPreReview(submission.id, userId, "admin");

    const record = await prisma.aiPreReview.findFirstOrThrow({ where: { submissionId: submission.id } });
    expect(record.status).toBe("QUEUED");
    expect(result).toMatchObject({ status: "QUEUED" });
    expect(aiJobsQueue.add).toHaveBeenCalledWith(AI_PRE_REVIEW_JOB, { preReviewId: record.id }, expect.objectContaining({ jobId: aiPreReviewJobId(record.id) }));
    // The AI call itself belongs to the worker, never to the request.
    expect(aiReviewerClient.preReview).not.toHaveBeenCalled();
  });

  it("stores the result and moves a fresh submission to ready_for_review", async () => {
    const submission = await createSubmission("submitted");
    const record = await queuedRecord(submission.id);

    await submissionService.processAiPreReview({ preReviewId: record.id });

    const done = await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } });
    expect(done).toMatchObject({ status: "COMPLETED", summary: aiResponse.analysis.summary, provider: "test-provider", model: "test-model" });
    expect((await prisma.submission.findUniqueOrThrow({ where: { id: submission.id } })).status).toBe("ready_for_review");
  });

  it("never moves a submission that is already under review back to ready_for_review", async () => {
    const submission = await createSubmission("under_review");
    const record = await queuedRecord(submission.id);

    await submissionService.processAiPreReview({ preReviewId: record.id });

    expect((await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("COMPLETED");
    expect((await prisma.submission.findUniqueOrThrow({ where: { id: submission.id } })).status).toBe("under_review");
  });

  it("sends the markdown manuscript and corpus-related papers to the AI reviewer", async () => {
    const submission = await createSubmission("submitted");
    await prisma.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: userId, sizeBytes: 100, contentType: "MARKDOWN", contentSnapshot: "We propose a new gap detector." } });
    vi.mocked(retrieve).mockResolvedValueOnce([{ id: "paper-public-id", title: "Related paper", abstractText: "Related abstract", authorNames: [], score: 0.9 }]);
    const record = await queuedRecord(submission.id);
    vi.mocked(aiReviewerClient.preReview).mockClear();

    await submissionService.processAiPreReview({ preReviewId: record.id });

    expect(aiReviewerClient.preReview).toHaveBeenCalledWith(expect.objectContaining({
      manuscript_text: "We propose a new gap detector.",
      related_evidence: [{ id: "paper-public-id", title: "Related paper", excerpt: "Related abstract" }],
    }));
  });

  it("still completes without a manuscript when the stored PDF cannot be read", async () => {
    const submission = await createSubmission("submitted");
    await prisma.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: userId, sizeBytes: 100, contentType: "PDF", storageUri: "missing/file.pdf" } });
    vi.mocked(readStoredPdf).mockRejectedValueOnce(new Error("Stored PDF cannot be resolved"));
    const record = await queuedRecord(submission.id);
    vi.mocked(aiReviewerClient.preReview).mockClear();

    await submissionService.processAiPreReview({ preReviewId: record.id });

    expect((await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("COMPLETED");
    const input = vi.mocked(aiReviewerClient.preReview).mock.calls[0]![0];
    expect(input.manuscript_text).toBeUndefined();
    expect(extractPdfPages).not.toHaveBeenCalled();
  });

  it("marks a pre-review as FAILED with a safe message after the last attempt", async () => {
    const submission = await createSubmission("submitted");
    const record = await queuedRecord(submission.id, "PROCESSING");

    await submissionService.failAiPreReview(record.id);

    const failed = await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } });
    expect(failed.status).toBe("FAILED");
    expect(failed.errorMessage).toBe("AI pre-review failed. Please try again later.");
  });

  it("does not overwrite a pre-review that already completed", async () => {
    const submission = await createSubmission("submitted");
    const record = await queuedRecord(submission.id, "COMPLETED");

    await submissionService.failAiPreReview(record.id);

    expect((await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("COMPLETED");
  });

  it("rejects new AI jobs and cancels queued jobs when the project is archived", async () => {
    const submission = await createSubmission("submitted");
    const record = await queuedRecord(submission.id);
    await prisma.project.update({ where: { id: projectId }, data: { status: "ARCHIVED" } });
    vi.mocked(aiJobsQueue.add).mockClear();
    vi.mocked(aiReviewerClient.preReview).mockClear();
    try {
      await expect(submissionService.runAiPreReview(submission.id, userId, "admin")).rejects.toThrow("Archived projects are read-only");
      expect(aiJobsQueue.add).not.toHaveBeenCalled();
      await submissionService.processAiPreReview({ preReviewId: record.id });
      expect((await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("CANCELLED");
      expect(aiReviewerClient.preReview).not.toHaveBeenCalled();
    } finally {
      await prisma.project.update({ where: { id: projectId }, data: { status: "ACTIVE" } });
    }
  });

  it("pins queued analysis to its input revision when a newer version is uploaded", async () => {
    const submission = await createSubmission("submitted");
    const first = await prisma.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: userId, contentType: "MARKDOWN", contentSnapshot: "Original manuscript", sizeBytes: 19 } });
    await prisma.submission.update({ where: { id: submission.id }, data: { currentRevisionId: first.id } });
    const queued = await submissionService.runAiPreReview(submission.id, userId, "admin");
    expect(queued).toMatchObject({ sourceRevisionId: first.id, sourceRevisionNumber: 1 });
    const second = await prisma.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 2, uploadedById: userId, contentType: "MARKDOWN", contentSnapshot: "Updated manuscript", sizeBytes: 18 } });
    await prisma.submission.update({ where: { id: submission.id }, data: { currentRevisionId: second.id, currentRevisionNumber: 2, status: "revised" } });
    vi.mocked(aiReviewerClient.preReview).mockClear();
    await submissionService.processAiPreReview({ preReviewId: queued.id });
    expect(aiReviewerClient.preReview).toHaveBeenCalledWith(expect.objectContaining({ manuscript_text: "Original manuscript" }));
    expect((await submissionService.listAiPreReviews(submission.id, userId, "admin"))[0]).toMatchObject({ status: "COMPLETED", sourceRevisionId: first.id, sourceRevisionNumber: 1 });
    expect((await prisma.submission.findUniqueOrThrow({ where: { id: submission.id } })).status).toBe("revised");
  });
  it("sends only the extracted PDF text and its partial scope to AI, with no hidden snapshot fallback", async () => {
    const submission = await createSubmission("submitted");
    const revision = await prisma.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: 1, uploadedById: userId, contentType: "PDF", storageUri: "isolated-excerpt.pdf", sizeBytes: 120, reviewScope: { mode: "EXCERPT", pages: [2,4], snapshotId: "private-source-reference" } } });
    await prisma.submission.update({ where: { id: submission.id }, data: { currentRevisionId: revision.id } });
    vi.mocked(readStoredPdf).mockResolvedValueOnce(Buffer.from("SCOPED_ARTIFACT_BYTES"));
    vi.mocked(extractPdfPages).mockResolvedValueOnce({ pages: [{ page: 1, text: "Only the selected original page two is available." }] } as Awaited<ReturnType<typeof extractPdfPages>>);
    vi.mocked(retrieve).mockResolvedValueOnce([]);
    vi.mocked(aiReviewerClient.preReview).mockClear();
    const record = await queuedRecord(submission.id);
    await submissionService.processAiPreReview({ preReviewId: record.id });
    expect(readStoredPdf).toHaveBeenLastCalledWith("isolated-excerpt.pdf");
    const payload = vi.mocked(aiReviewerClient.preReview).mock.calls[0]![0];
    expect(payload).toMatchObject({ document_scope: "EXCERPT", shared_original_pages: [2,4] });
    expect(payload.manuscript_text).toContain("Only the selected original page two");
    expect(JSON.stringify(payload)).not.toContain("private-source-reference");
    const saved = await prisma.aiPreReview.findUniqueOrThrow({ where: { id: record.id } });
    expect(saved.limitations.join(" ")).toContain("do not certify the complete manuscript");
  });

});
