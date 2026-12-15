import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Report5Harness, report5Enabled } from "../../../test-utils/report5.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";

describe.skipIf(!report5Enabled).sequential("Report deletion with retained reviews", () => {
  const h = new Report5Harness();
  beforeAll(async () => { await h.start(); });
  afterAll(async () => { await h.stop(); });

  for (const status of ["REQUESTED", "COMPLETED"]) {
    it(`ST-220 deletes only owned, eligible reports and keeps the ${status} review`, async () => {
      const owner = await h.user("owner", { academicRole: "STUDENT" });
      const other = await h.user("other", { academicRole: "STUDENT" });
      const db = h.db;
      const project = await createProjectFixture({ data: { ownerId: owner.id, title: "Report batch", status: "ACTIVE" } });
      const projectId = project.id;
      const save = (userId: string, title: string) => db.report.create({
        data: { userId, title, query: title, projectId: userId === owner.id ? projectId : null, status: "ready" },
      });
      const eligible = await save(owner.id, "Eligible");
      const retained = await save(owner.id, "Retained");
      const foreign = await save(other.id, "Other account");
      await db.bookmark.createMany({ data: [eligible, retained].map(r => ({ userId: owner.id, reportId: r.id })) });
      const sub = await db.submission.create({ data: {
        projectId, createdById: owner.id, sourceReportId: retained.id, title: "Protected report",
      } });
      const revision = await db.submissionRevision.create({ data: {
        submissionId: sub.id, revisionNumber: 1, uploadedById: owner.id, sizeBytes: 8, contentSnapshot: "Evidence",
      } });
      const template = await db.reviewTemplate.create({ data: { name: "Evidence" } });
      const version = await db.reviewTemplateVersion.create({ data: {
        templateId: template.id, versionNumber: 1, reviewMode: "RUBRIC_ASSESSMENT",
      } });
      const review = await db.reviewRequest.create({ data: {
        projectId, submissionId: sub.id, requesterId: owner.id, templateVersionId: version.id,
        artifactRevisionId: revision.id, status,
      } });
      const batch = (ids: string[]) => h.api(owner, "/reports", "DELETE", { ids });
      expect((await h.api(other, "/reports", "DELETE", { ids: [eligible.id, retained.id] })).data)
        .toEqual({ deletedCount: 0, retainedIds: [] });
      expect((await batch([retained.id])).status).toBe(409);
      const result = await batch([eligible.id, eligible.id, retained.id, foreign.id]);
      expect(result.status).toBe(200);
      expect(result.data).toEqual({ deletedCount: 1, retainedIds: [retained.id] });
      expect(await db.report.count({ where: { id: eligible.id } })).toBe(0);
      expect(await db.report.count({ where: { id: { in: [foreign.id, retained.id] } } })).toBe(2);
      expect(await db.bookmark.findMany({ where: { userId: owner.id }, select: { reportId: true } }))
        .toEqual([{ reportId: retained.id }]);
      expect(await db.reviewRequest.findUnique({ where: { id: review.id } })).toMatchObject({ status });
      expect((await h.api(other, "/reports/" + retained.id, "DELETE")).status).toBe(404);
      expect((await batch([eligible.id])).data).toEqual({ deletedCount: 0, retainedIds: [] });
    });
  }
});