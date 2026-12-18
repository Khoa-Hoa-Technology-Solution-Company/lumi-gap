/**
 * Report 5 (Test Cases workbook v2.1) - WF-03 cases added on 30/11/2026: TC-F07-05, TC-F07-06, TC-F07-07, TC-F08-07, TC-F09-07.
 * Real PostgreSQL, Redis and the submission / review services; corpus retrieval is stubbed. Run with REPORT5_INTEGRATION=1.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AcademicReviewInput } from "@trend/shared-types";

vi.mock("../../retrieval/retriever.js", () => ({ retrieve: vi.fn().mockResolvedValue([]) }));

import { aiJobsQueue } from "../../../infrastructure/queue.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { Report5Harness, report5Enabled, type TestUser } from "../../../test-utils/report5.js";
import { reviewTemplateService } from "../review-template.service.js";

describe.skipIf(!report5Enabled).sequential("Report 5 v2 added WF-03 cases", () => {
  const h = new Report5Harness();
  let L: TestUser;
  const dueAt = new Date(Date.now() + 7 * 86400000).toISOString();

  async function reviewer(label: string) {
    const r = await h.user(label, { academicRole: "LECTURER", lecturerVerified: true });
    await h.db.user.update({ where: { id: r.id }, data: { admissionBasis: "INVITATION" } });
    await h.db.academicProfile.update({ where: { userId: r.id }, data: { reviewAvailability: { enabled: true, maximumActiveReviews: 50 } } });
    await h.db.userCapability.create({ data: { userId: r.id, capability: "STRUCTURED_REVIEW", source: "report5-test" } });
    return r;
  }

  async function world(label: string, withSubmission = true) {
    const A = await h.user(label, { academicRole: "STUDENT" });
    const project = await createProjectFixture({ data: { ownerId: A.id, title: `R5v2 review project ${label} ${h.marker}`, visibility: "PRIVATE" } });
    const t = await reviewTemplateService.create({ name: `R5v2 template ${label} ${h.marker}`, source: "PERSONAL", reviewMode: "RUBRIC_ASSESSMENT", guidelines: [], publish: true, criteria: [
      { key: "method", title: "Method", weight: 2, required: true, levels: [{ label: "Low", score: 2 }, { label: "High", score: 4 }] },
      { key: "evidence", title: "Evidence", weight: 1, required: true, levels: [{ label: "Low", score: 1 }, { label: "High", score: 3 }] },
    ] }, A.id, "USER");
    const v = t.activeVersion!;
    let submissionId = "";
    if (withSubmission) {
      const s = await h.db.submission.create({ data: { projectId: project.id, createdById: A.id, title: `R5v2 manuscript ${label}`, submissionType: "RESEARCH_PAPER", status: "ready_for_review" } });
      await h.db.submissionAuthor.create({ data: { submissionId: s.id, userId: A.id, position: 0 } });
      const r = await h.db.submissionRevision.create({ data: { submissionId: s.id, revisionNumber: 1, uploadedById: A.id, contentSnapshot: "# R5 methods", contentType: "MARKDOWN", sizeBytes: 12 } });
      await h.db.submission.update({ where: { id: s.id }, data: { currentRevisionId: r.id } });
      submissionId = s.id;
    }
    return { A, project, v, submissionId };
  }

  async function upload(who: TestUser, projectId: string, bytes: Buffer) {
    const form = new FormData();
    form.set("projectId", projectId); form.set("title", "R5v2 manuscript upload"); form.set("submissionType", "RESEARCH_PAPER");
    form.set("pdf", new Blob([bytes], { type: "application/pdf" }), "r5v2-manuscript.pdf");
    const response = await fetch(`${h.origin}/api/v1/submissions`, { method: "POST", headers: { Authorization: `Bearer ${who.token}` }, body: form });
    const text = await response.text();
    let body: any; try { body = JSON.parse(text); } catch { body = text; }
    return { status: response.status, body };
  }
  const pdfOfSize = (size: number) => {
    const head = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n");
    const tail = Buffer.from("\ntrailer<<>>\n%%EOF\n");
    return Buffer.concat([head, Buffer.alloc(size - head.length - tail.length, 0x20), tail]);
  };

  beforeAll(async () => {
    await h.start();
    L = await reviewer("v2-lecturer");
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await aiJobsQueue.obliterate({ force: true }).catch(() => undefined);
    await h.stop();
  });

  it("TC-F07-05 PDF size at the 10 MB limit (R3 FR-48): 10 MB accepted, 10 MB + 1 byte rejected", async () => {
    const w = await world("f07-05", false);
    const atLimit = await upload(w.A, w.project.id, pdfOfSize(10 * 1024 * 1024));
    expect(atLimit.status, JSON.stringify(atLimit.body).slice(0, 200)).toBe(201);
    const over = await upload(w.A, w.project.id, pdfOfSize(10 * 1024 * 1024 + 1));
    expect(over.status, JSON.stringify(over.body).slice(0, 200)).toBe(400);
    expect(over.body.error.code).toBe("PDF_TOO_LARGE");
    expect(await h.db.submission.count({ where: { projectId: w.project.id } })).toBe(1);
  });

  it("IT-324 rejects an oversized revision without changing the current version", async () => {
    const w = await world("revision-limit");
    const before = await h.db.submission.findUniqueOrThrow({ where: { id: w.submissionId } });
    const form = new FormData();
    form.set("responseToReview", "Updated the method and evidence sections.");
    form.set("pdf", new Blob([pdfOfSize(10 * 1024 * 1024 + 1)], { type: "application/pdf" }), "revision.pdf");
    const res = await fetch(`${h.origin}/api/v1/submissions/${w.submissionId}/revisions`, {
      method: "POST", headers: { Authorization: `Bearer ${w.A.token}` }, body: form,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "PDF_TOO_LARGE" } });
    expect(await h.db.submissionRevision.count({ where: { submissionId: w.submissionId } })).toBe(1);
    expect(await h.db.submission.findUniqueOrThrow({ where: { id: w.submissionId } })).toMatchObject({
      currentRevisionId: before.currentRevisionId, currentRevisionNumber: before.currentRevisionNumber,
    });
  });

  it("TC-F07-06 a file named .pdf without a %PDF header is rejected", async () => {
    const w = await world("f07-06", false);
    const before = await h.db.submission.count({ where: { projectId: w.project.id } });
    const res = await upload(w.A, w.project.id, Buffer.from("This is a plain text file, not a PDF document.\n"));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("not a valid PDF");
    expect(await h.db.submission.count({ where: { projectId: w.project.id } })).toBe(before);
  });

  it("TC-F07-07 submissions of an archived project are read-only (HTTP 409)", async () => {
    const w = await world("f07-07", false);
    await h.db.project.update({ where: { id: w.project.id }, data: { status: "ARCHIVED" } });
    const res = await upload(w.A, w.project.id, pdfOfSize(4096));
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(409);
    expect(JSON.stringify(res.body)).toContain("Archived projects are read-only");
    expect(await h.db.submission.count({ where: { projectId: w.project.id } })).toBe(0);
  });

  it("TC-F08-07 a project member who is not an author or the owner cannot request a review (HTTP 403)", async () => {
    const w = await world("f08-07");
    const M = await h.user("f08-07-member", { academicRole: "STUDENT" });
    await h.db.projectMember.create({ data: { projectId: w.project.id, userId: M.id, role: "MEMBER", status: "ACTIVE" } });
    const res = await h.api(M, "/review-requests", "POST", { submissionId: w.submissionId, reviewerId: L.id, templateVersionId: w.v.id, dueAt });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(403);
    expect(await h.db.reviewRequest.count({ where: { submissionId: w.submissionId } })).toBe(0);
  });

  it("TC-F09-07 submitting a review with a required criterion missing is refused (HTTP 400); status unchanged", async () => {
    const w = await world("f09-07");
    const req = await h.api(w.A, "/review-requests", "POST", { submissionId: w.submissionId, reviewerId: L.id, templateVersionId: w.v.id, dueAt });
    expect(req.status, JSON.stringify(req.body).slice(0, 200)).toBe(201);
    await h.api(L, `/review-requests/${req.data.id}/accept`, "POST");
    const assignmentId = (await h.db.reviewerAssignment.findFirstOrThrow({ where: { reviewRequestId: req.data.id } })).id;
    const before = (await h.db.reviewRequest.findUniqueOrThrow({ where: { id: req.data.id } })).status;
    const onlyOne: AcademicReviewInput = { overallAssessment: "STRONG", responses: [{ criterionKey: "method", performanceLevelId: w.v.criteria[0].levels[1].id, comment: "Method is described" }], requiredRevisions: [] };
    const res = await h.api(L, `/reviews/${assignmentId}/submit`, "POST", onlyOne);
    expect(res.status).toBe(400);
    expect(res.error?.message).toBe("Complete every required review criterion before submitting");
    expect((await h.db.reviewRequest.findUniqueOrThrow({ where: { id: req.data.id } })).status).toBe(before);
  });
});
