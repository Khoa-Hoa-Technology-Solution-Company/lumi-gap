import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { env } from "../../../config/env.js";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { auditService } from "../../audit/audit.service.js";
import { gapValidationService } from "../gap-validation.service.js";
import { literatureService } from "../../literature/literature.service.js";
import { importGapCandidate } from "../../projects/project-gap-import.js";

describe.sequential("gap expert validation quorum (PostgreSQL)", () => {
  const marker = crypto.randomUUID();
  const prisma = getPrisma();
  let ownerId = "";
  let expertOneId = "";
  let expertTwoId = "";
  let projectId = "";
  let gapId = "";
  let corpusId = "";
  let paperId = "";
  let personalGapId = "";
  let personalCorpusId = "";
  let importedId = "";
  const excerpt = "The study calls for independent replication across institutions.";
  const explanation = "The quoted limitation supports follow-up work at another institution.";

  const statusOf = async () => (await prisma.researchGap.findUniqueOrThrow({ where: { id: gapId } })).validationStatus;
  const decide = (expertId: string, action: "VALIDATE" | "CHALLENGE") =>
    gapValidationService.addValidation(gapId, expertId, { action, comment: `Quorum test decision ${action}` });

  beforeAll(async () => {
    vi.spyOn(auditService, "log").mockResolvedValue(undefined);
    const [owner, expertOne, expertTwo] = await Promise.all(
      ["owner", "expert-one", "expert-two"].map((name) =>
        prisma.user.create({ data: { fullName: `Quorum ${name}`, email: `gap-quorum-${name}-${marker}@example.test`, emailVerifiedAt: new Date() } }),
      ),
    );
    ownerId = owner!.id;
    expertOneId = expertOne!.id;
    expertTwoId = expertTwo!.id;
    await prisma.academicProfile.create({
      data: { userId: expertOneId, academicRole: "LECTURER", roleVerificationStatus: "VERIFIED", positionStatus: "VERIFIED" },
    });
    await prisma.userCapability.create({ data: { userId: expertTwoId, capability: "GAP_VALIDATION", source: "test" } });

    const project = await createProjectFixture({ data: { title: `Gap quorum ${marker.slice(0, 8)}`, ownerId } });
    projectId = project.id;
    const gap = await prisma.researchGap.create({
      data: {
        topic: `gap quorum ${marker}`,
        normalizedTopic: `gap quorum ${marker}`,
        title: "Gap quorum candidate",
        description: "Quorum test gap",
        rationale: "Quorum test rationale",
        source: "standalone",
        userId: ownerId,
        projectId,
        validationStatus: "CANDIDATE",
      },
    });
    gapId = gap.id;
    const paper = await prisma.paper.create({ data: { title: `Replication ${marker}`, primaryProvider: "user", publicationYear: 2025, dataStatus: "active" } });
    paperId = paper.id;
    const corpus = await literatureService.create(ownerId, { projectId, name: "Quorum literature", topic: "Replication studies", picoc: {} });
    corpusId = corpus.id;
    await literatureService.addPaper(corpusId, ownerId, { paperId, included: true, evidence: { limitations: excerpt } });
    await prisma.projectPaper.create({ data: { projectId, paperId, addedById: ownerId, screeningStatus: "INCLUDED" } });
  });

  afterAll(async () => {
    const ids = [gapId, personalGapId, importedId].filter(Boolean);
    await prisma.gapValidation.deleteMany({ where: { gapId: { in: ids } } });
    await prisma.gapEvidenceRecord.deleteMany({ where: { gapId: { in: ids } } });
    await prisma.researchGapPaper.deleteMany({ where: { gapId: { in: ids } } });
    await prisma.researchGap.deleteMany({ where: { id: { in: ids } } });
    await prisma.corpusPaper.deleteMany({ where: { corpusId: { in: [corpusId, personalCorpusId].filter(Boolean) } } });
    await prisma.literatureCorpus.deleteMany({ where: { id: { in: [corpusId, personalCorpusId].filter(Boolean) } } });
    if (projectId) {
      await prisma.projectActivity.deleteMany({ where: { projectId } });
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
    if (paperId) await prisma.paper.deleteMany({ where: { id: paperId } });
    const userIds = [ownerId, expertOneId, expertTwoId].filter(Boolean);
    await prisma.userCapability.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    vi.restoreAllMocks();
  });

  it("uses a quorum of two experts by default", () => {
    expect(env.GAP_VALIDATION_QUORUM).toBe(2);
  });

  it("requires a current supporting extraction before submitting an active gap", async () => {
    await expect(gapValidationService.requestValidation(gapId, ownerId)).rejects.toMatchObject({ statusCode: 400 });
    expect(await statusOf()).toBe("CANDIDATE");
    await gapValidationService.addEvidence(gapId, ownerId, { paperId, evidenceKind: "SUPPORTING", evidenceType: "LIMITATION", excerpt, explanation });
    await expect(gapValidationService.requestValidation(gapId, ownerId, 1)).rejects.toMatchObject({ statusCode: 409 });
    await gapValidationService.requestValidation(gapId, ownerId);
    expect(await statusOf()).toBe("UNDER_VALIDATION");
  });

  it("keeps the gap under validation after the first expert validates, and validates it after the second", async () => {
    await decide(expertOneId, "VALIDATE");
    expect(await statusOf()).toBe("UNDER_VALIDATION");

    await decide(expertTwoId, "VALIDATE");
    expect(await statusOf()).toBe("VALIDATED");
  });

  it("records the status change in the project activity only when the status really changed", async () => {
    const activities = await prisma.projectActivity.findMany({ where: { projectId, type: "GAP_STATUS_CHANGED" }, orderBy: { createdAt: "asc" } });
    // The first decision left the status unchanged, so only the second one logs a change.
    expect(activities).toHaveLength(1);
    expect(activities[0]!.metadata).toMatchObject({ from: "UNDER_VALIDATION", to: "VALIDATED" });
  });

  it("refuses a late decision once the gap reached a final status", async () => {
    await expect(decide(expertOneId, "CHALLENGE")).rejects.toMatchObject({ statusCode: 409 });
    expect(await statusOf()).toBe("VALIDATED");
  });

  it("takes a personal corpus candidate through evidence, requested revision, quorum and project import", async () => {
    const corpus = await literatureService.create(ownerId, { name: "Personal replication corpus", topic: "Replication studies", picoc: {} });
    personalCorpusId = corpus.id;
    await literatureService.addPaper(corpus.id, ownerId, { paperId, included: true, evidence: {} });
    expect(await literatureService.evidenceMap(corpus.id, ownerId)).toMatchObject({ includedPaperCount: 1, includedWithEvidenceCount: 0 });
    await literatureService.removePaper(corpus.id, paperId, ownerId);
    await literatureService.addPaper(corpus.id, ownerId, { paperId, included: true, evidence: { limitations: excerpt } });
    const candidate = await gapValidationService.createCandidate(ownerId, {
      corpusId: corpus.id, topic: "Replication studies", title: "Replication gap", gapType: "CONTEXT_GAP",
      establishedKnowledge: "The effect was studied in one institution.", observedLimitation: "The evidence is concentrated in one institution.",
      missingEvidence: "There is no cross-institution comparison.", significanceExplanation: "The result may depend on local conditions.",
      gapConfidence: "LOW", researchPriority: "MODERATE",
    });
    personalGapId = candidate.id;
    const candidateEvidence = { paperId, evidenceKind: "SUPPORTING" as const, evidenceType: "LIMITATION", excerpt, explanation, expectedVersion: candidate.version };
    await expect(gapValidationService.addEvidence(candidate.id, ownerId, { ...candidateEvidence, excerpt: "An invented quote" })).rejects.toMatchObject({ statusCode: 400 });
    await gapValidationService.addEvidence(candidate.id, ownerId, candidateEvidence);
    const sent = await gapValidationService.requestValidation(candidate.id, ownerId);
    const input = { action: "VALIDATE" as const, comment: "The source supports this narrower candidate.", expectedVersion: sent.version };
    await gapValidationService.addValidation(candidate.id, expertOneId, input);
    await gapValidationService.addValidation(candidate.id, expertTwoId, { ...input, action: "REFINE_SCOPE" });
    await expect(gapValidationService.addValidation(candidate.id, expertTwoId, input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(gapValidationService.requestValidation(candidate.id, ownerId)).rejects.toMatchObject({ statusCode: 409 });
    const revised = await gapValidationService.revisePersonal(candidate.id, ownerId, {
      expectedVersion: sent.version, scope: "Replication across public universities in the same region.",
    });
    await gapValidationService.requestValidation(candidate.id, ownerId);
    await expect(gapValidationService.addValidation(candidate.id, expertOneId, input)).rejects.toMatchObject({ statusCode: 409 });
    await gapValidationService.addValidation(candidate.id, expertOneId, { ...input, expectedVersion: revised.version });
    await gapValidationService.addValidation(candidate.id, expertTwoId, { ...input, expectedVersion: revised.version });
    expect(await prisma.researchGap.findUniqueOrThrow({ where: { id: candidate.id } })).toMatchObject({ validationStatus: "VALIDATED" });
    const imported = await importGapCandidate(projectId, ownerId, { sourceGapId: candidate.id, expectedSourceVersion: revised.version });
    importedId = imported.gapId;
    expect(await prisma.researchGap.findUniqueOrThrow({ where: { id: importedId } })).toMatchObject({
      validationStatus: "CANDIDATE",
      projectEvidence: { importedFrom: { evidenceReferences: [{ excerpt, explanation }] } },
    });
    expect(await prisma.gapEvidenceRecord.count({ where: { gapId: importedId } })).toBe(0);
  });
});
