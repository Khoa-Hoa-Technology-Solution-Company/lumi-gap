import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { Report5Harness, report5Enabled } from "../../../test-utils/report5.js";
import { reviewTemplateService as templates } from "../../reviews/review-template.service.js";

vi.mock("../../trends/trend.openalex-client.js", async original => ({
  ...await original<typeof import("../../trends/trend.openalex-client.js")>(),
  isOpenAlexBudgetAvailable: () => false,
}));
vi.mock("../../llm/llm.run.js", async original => ({
  ...await original<typeof import("../../llm/llm.run.js")>(),
  cachedGenerateJSON: async () => ({ summary: "Local trend explanation", possibleDrivers: [], language: "en" }),
}));

describe.skipIf(!report5Enabled).sequential("Report 5 access regressions", () => {
  const h = new Report5Harness();
  beforeAll(async () => { await h.start(); });
  afterAll(async () => { await h.stop(); });

  it("ST-005 limits both public rankings endpoints to a preview", async () => {
    const user = await h.user("rank");
    await Promise.all(Array.from({ length: 20 }, (_, i) => h.user("rank" + i)));
    for (const path of ["/auth/rankings", "/auth/rankings/top"]) {
      const guest = await h.api(null, path + "?limit=50");
      expect(guest.status).toBe(200);
      expect(guest.data).toHaveLength(20);
      expect((await h.api(null, path + "?page=2")).status).toBe(401);
    }
    const next = await h.api(user, "/auth/rankings/top?page=2&limit=20");
    expect(next.status).toBe(200);
    expect(next.data[0].rank).toBe(21);
  });

  it("ST-215 only saves explanations for verified users", async () => {
    const verified = await h.user("verified");
    const other = await h.user("unverified");
    await h.db.user.update({ where: { id: other.id }, data: { emailVerifiedAt: null } });
    const body = { topic: "Graphs " + h.marker, language: "en", yearFrom: 2024, yearTo: 2025 };
    for (const actor of [null, other, verified]) {
      const result = await h.api(actor, "/trends/explain", "POST", body);
      expect(result.status).toBe(200);
      expect(result.data.summary).toBe("Local trend explanation");
    }
    const count = (userId: string) => h.db.trendExplanation.count({ where: { userId } });
    expect(await count(other.id)).toBe(0);
    expect(await count(verified.id)).toBe(1);
  });

  it("ST-038 ST-221 denies readers a quality job even after an owner request", async () => {
    const owner = await h.user("owner"), reader = await h.user("reader");
    const project = await createProjectFixture({ data: { ownerId: owner.id, title: "Quality", status: "ACTIVE" } });
    await h.db.projectMember.create({ data: { projectId: project.id, userId: reader.id, role: "MEMBER" } });
    const report = await h.db.report.create({ data: {
      userId: owner.id, projectId: project.id, status: "ready", query: "Analysis",
      markdown: "The first study reports growth [1]. The second study examines transfer [2]. ".repeat(6),
    } });
    const request = { targetKind: "report", targetId: report.id };
    const evaluate = (user: typeof owner) => h.api(user, "/quality/evaluate", "POST", request);
    expect((await evaluate(reader)).status).toBe(403);
    expect((await evaluate(owner)).status).toBe(202);
    expect((await evaluate(reader)).status).toBe(403);
  });

  it("IT-164 hides a project draft from members in both list and detail", async () => {
    const owner = await h.user("owner"), member = await h.user("member");
    const project = await createProjectFixture({ data: { ownerId: owner.id, title: "Rubric visibility", status: "ACTIVE" } });
    await h.db.projectMember.create({ data: { projectId: project.id, userId: member.id, role: "MEMBER" } });
    const draft = await templates.create({
      name: "Draft " + h.marker, source: "PROJECT", projectId: project.id, publish: false,
      reviewMode: "RUBRIC_ASSESSMENT", guidelines: [],
      criteria: ["Method", "Evidence"].map(title => ({
        title, required: true, allowNotApplicable: false, weight: 1,
        levels: [{ label: "Low", score: 1 }, { label: "High", score: 4 }],
      })),
    }, owner.id, "USER");
    expect((await templates.list(member.id)).map(row => row.id)).not.toContain(draft.id);
    await expect(templates.detail(draft.id, member.id, "USER")).rejects.toMatchObject({ statusCode: 404 });
    expect((await templates.detail(draft.id, owner.id, "USER")).hasDraftVersion).toBe(true);
    await templates.publish(draft.id, owner.id, "USER");
    expect((await templates.list(member.id)).map(row => row.id)).toContain(draft.id);
    expect((await templates.detail(draft.id, member.id, "USER")).versions).toHaveLength(1);
  });

  it("IT-164 hides draft criteria and version metadata until publication", async () => {
    const admin = await h.user("admin", { systemRole: "ADMIN" }), reader = await h.user("reader");
    const rubric = {
      name: "Rubric " + h.marker, source: "SYSTEM" as const, publish: true,
      reviewMode: "RUBRIC_ASSESSMENT" as const, guidelines: [],
      criteria: ["Method", "Evidence"].map(title => ({
        title, required: true, allowNotApplicable: false, weight: 1,
        levels: [{ label: "Low", score: 1 }, { label: "High", score: 4 }],
      })),
    };
    const first = await templates.create(rubric, admin.id, "ADMIN");
    await templates.saveVersion(first.id, { ...rubric, criteria: rubric.criteria.map(c => ({ ...c, title: c.title + " revised" })) }, admin.id, "ADMIN");
    const detail = () => templates.detail(first.id, reader.id, "USER");
    const visible = await detail();
    expect(visible.versions).toHaveLength(1);
    expect(visible.hasDraftVersion).toBe(false);
    expect(visible.draftVersionNumber).toBeUndefined();
    expect(JSON.stringify(visible)).not.toContain("Method revised");
    expect((await templates.detail(first.id, admin.id, "ADMIN")).draftVersionNumber).toBe(2);
    await templates.publish(first.id, admin.id, "ADMIN");
    expect(JSON.stringify(await detail())).toContain("Method revised");
  });
});
