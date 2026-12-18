import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { researchCatalogService } from "../research-catalog.service.js";
import { researchCatalogQuerySchema } from "../research-catalog.routes.js";
import { researchClassificationSchema } from "../research-classification.schema.js";
import { buildTaxonomyUpsertSql } from "../taxonomy-sync.service.js";
import { createProjectSchema, updateProjectSchema } from "../../projects/project.controller.js";
import { projectService } from "../../projects/project.service.js";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) }, aiJobsQueue: { add: vi.fn().mockResolvedValue({}) } }));
const enabled = process.env.PROJECT_INVITATIONS_INTEGRATION === "1";
if (enabled && (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname))) throw new Error("Isolated local database required");
describe.skipIf(!enabled).sequential("project classification and active catalogue contracts", () => {
  const db = getPrisma(), marker = randomUUID();
  let owner: string, domain: string, field: string, subfield: string, topic: string, keyword: string;
  beforeAll(async () => {
    owner = (await db.user.create({ data: { email: `classification-${marker}@example.org`, fullName: "Classification fixture", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } })).id;
    await db.academicProfile.create({ data: { userId: owner, academicRole: "STUDENT", primaryPosition: "STUDENT" } });
    domain = (await db.researchTopic.create({ data: { level: "domain", topicName: `Domain ${marker}`, labelVi: `Nhóm ${marker}` } })).id;
    field = (await db.researchTopic.create({ data: { level: "field", topicName: `Field ${marker}`, parentTopicId: domain, labelVi: `Lĩnh vực ${marker}` } })).id;
    subfield = (await db.researchTopic.create({ data: { level: "subfield", topicName: `Subfield ${marker}`, parentTopicId: field, aliases: [`alias ${marker}`] } })).id;
    topic = (await db.researchTopic.create({ data: { level: "topic", topicName: `Topic ${marker}`, parentTopicId: subfield } })).id;
    keyword = (await db.keyword.create({ data: { keywordName: `Keyword ${marker}`, normalizedName: `keyword ${marker}` } })).id;
  });
  afterAll(disconnectPostgres);

  it("validates each catalogue level and rejects malformed lookup IDs instead of silently browsing", () => {
    for (const level of ["domain", "field", "subfield", "topic", "keyword", "skill"]) expect(researchCatalogQuerySchema.parse({ level }).q).toBe("");
    expect(() => researchCatalogQuerySchema.parse({ level: "invented" })).toThrow();
    expect(() => researchCatalogQuerySchema.parse({ level: "field", ids: "bad" })).toThrow();
  });
  it("returns active results, aliases, Vietnamese hierarchy and mixed-level saved selections", async () => {
    for (const [level, id] of [["domain", domain], ["field", field], ["subfield", subfield], ["topic", topic], ["keyword", keyword]]) {
      expect(await researchCatalogService.search({ level: level!, q: marker })).toContainEqual(expect.objectContaining({ id }));
    }
    expect(await researchCatalogService.search({ level: "subfield", q: `alias ${marker}` })).toContainEqual(expect.objectContaining({ id: subfield, context: `Domain ${marker} › Field ${marker}`, contextVi: `Nhóm ${marker} › Lĩnh vực ${marker}` }));
    expect((await researchCatalogService.search({ level: "field", q: "", ids: `${field},${topic}` })).map(row => row.id)).toEqual(expect.arrayContaining([field, topic]));
    expect(await researchCatalogService.search({ level: "topic", q: `missing-${marker}` })).toEqual([]);
  });
  it("keeps admin-disabled taxonomy and Vietnamese labels unchanged when OpenAlex updates its owned fields", async () => {
    const externalId = `fixture-${marker}`;
    const hidden = await db.researchTopic.create({ data: { topicName: "Old name", level: "field", status: "hidden", openalexId: externalId, labelVi: "Tên quản trị viên", aliases: [marker] } });
    await db.$executeRaw(buildTaxonomyUpsertSql("field", [{ level: "field", openalexId: externalId, topicName: "Updated name", description: null, worksCount: 10, openalexKeywords: [], parentOpenalexId: null, parentId: domain }]));
    expect(await db.researchTopic.findUniqueOrThrow({ where: { id: hidden.id } })).toMatchObject({ status: "hidden", labelVi: "Tên quản trị viên", aliases: [marker], topicName: "Updated name" });
    expect(await researchCatalogService.search({ level: "field", q: "", ids: hidden.id })).toEqual([]);
  });
  it("requires a primary area on creation and area edits, enforces a combined maximum of three and keeps unrelated legacy patches valid", () => {
    const valid = { title: "Study", researchAreas: ["Computer Science", "Biology", "Medicine"] };
    expect(createProjectSchema.parse(valid).researchAreas).toHaveLength(3);
    for (const areas of [[], ["CS", "cs"], ["Computer Science", "Computer  Science"], ["CS", "Bio", "Medicine", "Education"]]) expect(() => createProjectSchema.parse({ title: "Study", researchAreas: areas })).toThrow();
    expect(() => createProjectSchema.parse({ title: "Study" })).toThrow();
    expect(() => createProjectSchema.parse({ ...valid, researchField: "Education" })).toThrow();
    expect(() => updateProjectSchema.parse({ researchAreas: [] })).toThrow();
    expect(updateProjectSchema.parse({ title: "Legacy title edit" }).title).toBe("Legacy title edit");
  });
  it("persists explicit classification IDs separately from areas/keywords and restores automatically resolved parents", async () => {
    const input = { nodeIds: [topic, field, subfield, domain], keywordIds: [keyword], skillIds: [] };
    expect(researchClassificationSchema.parse(input).nodeIds).toHaveLength(4);
    const project = await projectService.createProject({ title: "Classification roundtrip", researchAreas: ["Computer Science", "Biology"], keywords: ["Custom keyword"], researchClassification: { ...input, nodeIds: [topic] } }, owner);
    expect(project.researchAreas).toEqual(["Computer Science", "Biology"]);
    expect(project.keywords).toEqual(["Custom keyword"]);
    const reloaded = await projectService.getProjectById(project._id, owner);
    expect(reloaded.researchClassification?.nodeIds).toEqual([topic]);
    expect(reloaded.researchClassification?.nodes.map(node => node.id)).toEqual(expect.arrayContaining([topic, subfield, field, domain]));
    const saved = await projectService.updateProject(project._id, { researchField: "Education", expectedVersion: reloaded.version }, owner);
    expect(saved.researchAreas).toEqual(["Education", "Biology"]);
    expect(saved.researchClassification?.nodeIds).toEqual([topic]);
    const edited = await projectService.updateProject(project._id, { researchClassification: { ...input, nodeIds: [topic, field] }, expectedVersion: saved.version }, owner);
    expect(edited.researchClassification?.nodeIds).toEqual([topic, field]);
    expect(edited.researchAreas).toEqual(["Education", "Biology"]);
    expect(edited.keywords).toEqual(["Custom keyword"]);
    await expect(projectService.updateProject(project._id, { researchField: "Extra", researchAreas: ["A", "B", "C"] }, owner)).rejects.toMatchObject({ statusCode: 400 });
  });
  it("preserves existing legacy areas and canonical selections on unrelated edits", async () => {
    const project = await createProjectFixture({ data: { title: "Legacy", ownerId: owner, status: "ACTIVE", researchAreas: [], researchField: "Historical field" } });
    const saved = await projectService.updateProject(project.id, { title: "Legacy renamed" }, owner);
    expect(saved.researchAreas).toEqual([]);
    expect(saved.researchField).toBe("Historical field");
  });
});
