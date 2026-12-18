import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture, purgeProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectGapResearchService as research } from "../project-gap-research.service.js";
import { projectEvidenceService as evidence } from "../project-evidence.service.js";
import { projectFeasibilityService as feasibility } from "../project-feasibility.service.js";
import { gapsService } from "../../gaps/gaps.service.js";
import { ListGapsQuerySchema } from "../../gaps/dto/gaps.schema.js";
import { importGapCandidateSchema } from "../dto/project-research.schema.js";

vi.mock("../../../infrastructure/queue.js", () => ({ gapsQueue: { add: vi.fn() }, paperAnalysisQueue: { add: vi.fn() }, notificationsQueue: { add: vi.fn() } }));
vi.mock("../../embeddings/embedding.factory.js", () => ({ getEmbeddingProvider: () => { throw new Error("No external AI in persistence tests"); } }));
const isolated = process.env.NODE_ENV === "test" && process.env.DATABASE_URL?.includes("codex_mentorship_gap_import_test");

describe.skipIf(!isolated).sequential("global opportunity to project candidate (isolated PostgreSQL)", () => {
  const db = getPrisma(), users: string[] = [], projects: string[] = [], gaps: string[] = [], papers: string[] = [], analyses: string[] = [];
  let owner: string, member: string, outsider: string;
  beforeAll(async () => {
    for (const name of ["owner", "member", "outsider"]) users.push((await db.user.create({ data: { email: `${randomUUID()}@gap-import.invalid`, fullName: name, emailVerifiedAt: new Date() } })).id);
    [owner, member, outsider] = users as [string, string, string];
  });
  afterAll(async () => {
    await db.gapEvidenceRecord.deleteMany({ where: { addedById: { in: users } } });
    await db.researchGap.deleteMany({ where: { userId: { in: users } } });
    for (const project of projects) await purgeProjectFixture(project);
    await db.gapAnalysis.deleteMany({ where: { id: { in: analyses } } });
    await db.paper.deleteMany({ where: { id: { in: papers } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  async function fixture() {
    const project = await createProjectFixture({ data: { ownerId: owner, title: "Imported opportunities", visibility: "PRIVATE" } }); projects.push(project.id);
    await db.projectMember.create({ data: { projectId: project.id, userId: member, role: "MEMBER" } });
    const paper = await db.paper.create({ data: { title: "Coastal water evidence", publicationYear: 2024, abstractText: "Only one coastal site was observed.", primaryProvider: "openalex", dataStatus: "active" } }); papers.push(paper.id);
    const analysis = await db.gapAnalysis.create({ data: { userId: owner, topic: "Water quality", yearFrom: 2020, yearTo: 2026, evidenceMode: "selected", promptVersion: "test-prompt", modelVersion: "test-model", status: "ready" } }); analyses.push(analysis.id);
    const source = await db.researchGap.create({ data: { userId: owner, legacyMongoId: randomUUID().replaceAll("-", "").slice(0, 24), topic: "Water quality", normalizedTopic: "water quality", title: "Compare coastal settings", description: "The available study covers one coastal site.", rationale: "Other settings need checking.", source: "standalone", origin: "AI_ASSISTED", analysisId: analysis.id, validationStatus: "VALIDATED", closureStatus: "OPEN_CERTIFIED", assessmentStatus: "TEAM_SUPPORTED", version: 3, suggestedResearchQuestion: "Do findings transfer across coastal settings?" } }); gaps.push(source.id);
    await db.researchGapPaper.create({ data: { gapId: source.id, paperId: paper.id, kind: "supporting", position: 0 } });
    await db.gapEvidenceRecord.create({ data: { gapId: source.id, paperId: paper.id, evidenceKind: "SUPPORTING", evidenceType: "ABSTRACT_REFERENCE", explanation: "Personal reference, not reviewed project evidence", addedById: owner } });
    const input = { sourceGapId: source.id, expectedSourceVersion: source.version };
    return { project, paper, source, analysis, input };
  }
  it("imports a separate candidate with frozen provenance and no included or accepted papers", async () => {
    const { project, paper, source, analysis, input } = await fixture();
    const result = await research.importCandidate(project.id, owner, input);
    const candidate = await db.researchGap.findUniqueOrThrow({ where: { id: result.gapId } });
    expect(candidate).toMatchObject({ projectId: project.id, analysisId: null, sourceReportId: null, corpusId: null, validationStatus: "CANDIDATE", assessmentStatus: "PROPOSED", closureStatus: "NOT_CHECKED", confidence: 0, origin: source.origin, suggestedResearchQuestion: source.suggestedResearchQuestion });
    expect(candidate.id).not.toBe(source.id);
    const view = await research.detail(project.id, member, candidate.id);
    expect(view.importedFrom).toMatchObject({ gapId: source.id, version: 3, analysis: { id: analysis.id, promptVersion: "test-prompt", yearFrom: 2020 }, paperReferences: [{ paperId: paper.id, kind: "supporting" }] });
    expect(view.importedFrom?.evidenceReferences).toEqual([expect.objectContaining({ paperId: paper.id, type: "ABSTRACT_REFERENCE", kind: "SUPPORTING" })]);
    expect(view.canOpenImportSource).toBe(false);
    expect((await research.detail(project.id, owner, candidate.id)).canOpenImportSource).toBe(true);
    expect(view.importSourceChanged).toBe(false);
    expect(view.evidence).toEqual([]);
    // The source papers arrive in the literature for screening, never as included papers.
    expect(await db.projectPaper.findMany({ where: { projectId: project.id }, select: { paperId: true, screeningStatus: true } })).toEqual([{ paperId: paper.id, screeningStatus: "UNDECIDED" }]);
    expect(await db.projectEvidenceItem.count({ where: { projectId: project.id } })).toBe(0);
    expect((await db.researchPlan.findUniqueOrThrow({ where: { projectId: project.id } })).questions).toEqual([]);
    expect(view.history[0]?.snapshot.projectEvidence).toEqual(candidate.projectEvidence);
    expect((await db.researchGap.findUniqueOrThrow({ where: { id: source.id } })).validationStatus).toBe("VALIDATED");
  });
  it("serializes concurrent imports and returns the existing edited candidate without overwriting it", async () => {
    const { project, input, source } = await fixture();
    const results = await Promise.all([research.importCandidate(project.id, owner, input), research.importCandidate(project.id, owner, input)]);
    expect(new Set(results.map(item => item.gapId)).size).toBe(1);
    expect(results.map(item => item.alreadyImported).sort()).toEqual([false, true]);
    expect((await research.importCandidate(project.id, owner, { ...input, sourceGapId: source.legacyMongoId! })).gapId).toBe(results[0]!.gapId);
    await db.researchGap.update({ where: { id: results[0]!.gapId }, data: { title: "Team edits retained", status: "dismissed" } });
    await db.researchGap.update({ where: { id: source.id }, data: { version: { increment: 1 } } });
    expect((await research.importCandidate(project.id, owner, input)).alreadyImported).toBe(true);
    expect((await db.researchGap.findUniqueOrThrow({ where: { id: results[0]!.gapId } })).title).toBe("Team edits retained");
    expect(await db.projectActivity.count({ where: { projectId: project.id, type: "GAP_CREATED" } })).toBe(1);
  });
  it("enforces source ownership, destination membership, archive rules and project isolation", async () => {
    const { project, input } = await fixture();
    await expect(research.importCandidate(project.id, outsider, input)).rejects.toMatchObject({ statusCode: 404 });
    await expect(research.importCandidate(project.id, member, input)).rejects.toMatchObject({ statusCode: 404 });
    const result = await research.importCandidate(project.id, owner, input);
    const second = await createProjectFixture({ data: { ownerId: owner, title: "Other workspace" } }); projects.push(second.id);
    await expect(research.detail(second.id, owner, result.gapId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(research.importCandidate(second.id, owner, { sourceGapId: result.gapId, expectedSourceVersion: 1 })).rejects.toMatchObject({ statusCode: 404 });
    expect((await research.importCandidate(second.id, owner, input)).gapId).not.toBe(result.gapId);
    await db.project.update({ where: { id: second.id }, data: { status: "ARCHIVED" } });
    await expect(research.importCandidate(second.id, owner, input)).rejects.toMatchObject({ statusCode: 409 });
    const imported = await gapsService.list(owner, ListGapsQuerySchema.parse({ projectId: project.id, imported: "true" }));
    expect(imported.gaps.map(item => item.id)).toEqual([result.gapId]);
    expect(imported.gaps[0]?.importedFrom?.gapId).toBe(input.sourceGapId);
    expect((await gapsService.list(owner, ListGapsQuerySchema.parse({}))).gaps.some(item => item.id === result.gapId)).toBe(false);
    const manual = await db.researchGap.create({ data: { projectId: project.id, userId: owner, title: "Human proposal", topic: "Water", normalizedTopic: "water", description: "Human candidate", rationale: "Review scope", origin: "HUMAN", source: "standalone", projectEvidence: { scopePaperCount: 1 } } });
    expect((await gapsService.list(owner, ListGapsQuerySchema.parse({ projectId: project.id, imported: "false" }))).gaps.map(item => item.id)).toEqual([manual.id]);
  });
  it("rejects stale input and detects changed source metadata without rewriting the imported snapshot", async () => {
    const { project, paper, input, source } = await fixture();
    await expect(research.importCandidate(project.id, owner, { ...input, expectedSourceVersion: 2 })).rejects.toMatchObject({ statusCode: 409 });
    const result = await research.importCandidate(project.id, owner, input);
    await db.paper.update({ where: { id: paper.id }, data: { title: "Corrected paper title" } });
    const packet = await research.detail(project.id, owner, result.gapId);
    expect(packet.importSourceChanged).toBe(true);
    expect(packet.importedFrom?.paperReferences[0]?.title).toBe("Coastal water evidence");
    await db.researchGap.update({ where: { id: source.id }, data: { version: 4 } });
    expect((await research.detail(project.id, owner, result.gapId)).importedFrom?.version).toBe(3);
  });
  it("rejects source analyses bound to another project and untrusted client provenance", async () => {
    const { project, source, analysis, input } = await fixture();
    await db.gapAnalysis.update({ where: { id: analysis.id }, data: { projectId: project.id } });
    await expect(research.importCandidate(project.id, owner, input)).rejects.toMatchObject({ statusCode: 404 });
    expect(importGapCandidateSchema.safeParse({ ...input, projectEvidence: { importedFrom: source } }).success).toBe(false);
    expect(importGapCandidateSchema.safeParse({ sourceGapId: "bad", expectedSourceVersion: 1 }).success).toBe(false);
  });
  it("rejects unavailable source references instead of silently losing provenance", async () => {
    const { project, paper, input } = await fixture();
    await db.paper.update({ where: { id: paper.id }, data: { dataStatus: "archived" } });
    await expect(research.importCandidate(project.id, owner, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.researchGap.count({ where: { projectId: project.id } })).toBe(0);
  });
  it("blocks a closed personal opportunity before it can become an unchecked project candidate", async () => {
    const { project, source, input } = await fixture();
    await db.researchGap.update({ where: { id: source.id }, data: { closureStatus: "CLOSED" } });
    await expect(research.importCandidate(project.id, owner, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.researchGap.count({ where: { projectId: project.id } })).toBe(0);
  });
  it("uses existing assessment and version-pinned research questions, then blocks stale evidence", async () => {
    const { project, paper, input } = await fixture();
    const { gapId } = await research.importCandidate(project.id, owner, input);
    await expect(research.assess(project.id, owner, gapId, { status: "TEAM_SUPPORTED", expectedVersion: 1, rationale: "Imported alone is not evidence" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(research.derive(project.id, owner, gapId, { text: "Does it transfer?", expectedVersion: 1, expectedPlanVersion: 1, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    // Explicit team screening and review, separate from the import operation.
    // The import already placed the source in the literature, undecided; the team includes it explicitly.
    // The import opened a screening round for the source; this test stands in for its finished full-text decision.
    await db.screeningRound.updateMany({ where: { projectId: project.id, paperId: paper.id }, data: { status: "INCLUDED", phase: "FULL_TEXT" } });
    await db.projectPaper.update({ where: { projectId_paperId: { projectId: project.id, paperId: paper.id } }, data: { screeningStatus: "INCLUDED" } });
    const content = { claim: "One site does not establish transfer", quotation: "", locator: "Abstract", context: "Coastal settings", methodology: "Observation", population: "One coastal site", results: "Limited scope", limitations: "One site", themes: [] };
    const extraction = await evidence.create(project.id, owner, { ...content, paperId: paper.id, origin: "HUMAN", clientKey: randomUUID() });
    const reviewed = await evidence.review(project.id, owner, extraction.id, { state: "ACCEPTED", expectedVersion: 1, rationale: "Compared with the source", sourceConfirmed: true });
    await research.link(project.id, owner, gapId, { evidenceItemId: reviewed.id, expectedEvidenceVersion: reviewed.version, expectedVersion: 1, kind: "SUPPORTING", explanation: "The sample is bounded to one site" });
    await feasibility.save(project.id, owner, "GAP", gapId, { dataAvailability: 4, expertise: 4, resources: 4, timeline: 4, risk: 4, notes: "" });
    const supported = await research.assess(project.id, owner, gapId, { status: "TEAM_SUPPORTED", expectedVersion: 2, rationale: "Scoped hypothesis grounded in reviewed evidence" });
    const question = await research.derive(project.id, owner, gapId, { text: "Does it transfer?", expectedVersion: supported.version, expectedPlanVersion: 1, clientKey: randomUUID() });
    const plan = await db.researchPlan.findUniqueOrThrow({ where: { projectId: project.id } });
    expect(plan.questions).toEqual([expect.objectContaining({ id: question.questionId, sourceGapId: gapId, sourceGapVersion: supported.version, sourceEvidenceRevisionIds: [expect.any(String)] })]);
    await evidence.update(project.id, owner, reviewed.id, { ...content, claim: "Updated interpretation", expectedVersion: reviewed.version });
    await expect(research.derive(project.id, owner, gapId, { text: "Another question", expectedVersion: supported.version, expectedPlanVersion: 2, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
  });
});
