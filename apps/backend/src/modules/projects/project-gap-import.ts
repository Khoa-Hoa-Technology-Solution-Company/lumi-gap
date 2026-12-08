import type { ImportedGapSource, ImportGapCandidateRequest, ImportGapCandidateResult } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { recordGapPacket } from "./gap-revision.js";
import { expectWorkspaceVersion, jsonSnapshot, withWorkspace, workspaceEvent, workspaceId } from "./workspace-access.js";
import { assertGapNotClosed } from "../gap-closure/closure-scope.js";

export function importedGapSource(value: unknown): ImportedGapSource | undefined {
  const source = (value as { importedFrom?: ImportedGapSource } | null)?.importedFrom;
  return source?.kind === "GLOBAL_GAP" ? source : undefined;
}

/** Import a personal opportunity by explicit consent; never transfer another project's work. */
export async function importGapCandidate(projectId: string, actorId: string, input: ImportGapCandidateRequest): Promise<ImportGapCandidateResult> {
  return withWorkspace(projectId, actorId, { write: true }, async context => {
    const { tx, project } = context;
    const original = await tx.researchGap.findFirst({ where: { ...workspaceId(input.sourceGapId), projectId: null, userId: context.actorId } });
    if (!original) throw AppError.notFound("Personal research opportunity not found");
    await tx.$queryRaw`SELECT id FROM research_gaps WHERE id=${original.id}::uuid FOR UPDATE`;
    const source = await tx.researchGap.findUniqueOrThrow({ where: { id: original.id } });
    // The destination project lock serializes concurrent imports of this identity.
    const prior = await tx.researchGap.findFirst({ where: { projectId: project.id, projectEvidence: { path: ["importedFrom", "gapId"], equals: source.id } } });
    if (prior) return { gapId: publicDatabaseId(prior), projectId: publicDatabaseId(project), alreadyImported: true, status: prior.status as ImportGapCandidateResult["status"] };
    expectWorkspaceVersion(source.version, input.expectedSourceVersion);
    if (source.projectId || source.userId !== context.actorId || source.status !== "active") throw AppError.conflict("The source opportunity is no longer available for import");
    assertGapNotClosed(source);
    const analysis = source.analysisId ? await tx.gapAnalysis.findUnique({ where: { id: source.analysisId } }) : null;
    const report = source.sourceReportId ? await tx.report.findUnique({ where: { id: source.sourceReportId } }) : null;
    const corpus = source.corpusId ? await tx.literatureCorpus.findUnique({ where: { id: source.corpusId } }) : null;
    if ((source.analysisId && (!analysis || analysis.projectId || analysis.userId !== context.actorId)) ||
        (source.sourceReportId && (!report || report.projectId || report.userId !== context.actorId)) ||
        (source.corpusId && (!corpus || corpus.projectId || corpus.ownerId !== context.actorId))) throw AppError.notFound("Personal research opportunity not found");
    const references = await tx.researchGapPaper.findMany({ where: { gapId: source.id }, orderBy: { position: "asc" } });
    const evidence = await tx.gapEvidenceRecord.findMany({ where: { gapId: source.id } });
    // Explicitly linked personal corpus excerpts travel as suggestions, without review status or private records.
    if (evidence.some(row => row.evidenceItemId || row.projectPaperId)) throw AppError.conflict("Review source permissions before importing project evidence");
    const papers = await tx.paper.findMany({ where: { id: { in: [...new Set([...references.map(row => row.paperId), ...evidence.map(row => row.paperId)])] }, dataStatus: "active" }, select: { id: true, title: true, updatedAt: true } });
    const byId = new Map(papers.map(paper => [paper.id, paper]));
    if ([...references, ...evidence].some(row => !byId.has(row.paperId))) throw AppError.conflict("A referenced source is unavailable. Review the original opportunity before importing");
    const importedFrom: ImportedGapSource = {
      kind: "GLOBAL_GAP", gapId: source.id, version: source.version, title: source.title, topic: source.topic,
      importedAt: new Date().toISOString(), sourceUpdatedAt: source.updatedAt.toISOString(), source: source.source as ImportedGapSource["source"],
      ...(source.probe ? { probe: source.probe as ImportedGapSource["probe"] } : {}),
      ...(source.evidenceScopeSize !== null ? { evidenceScopeSize: source.evidenceScopeSize } : {}),
      ...(report ? { sourceReportId: report.id } : {}),
      ...(analysis ? { analysis: { id: analysis.id, topic: analysis.topic, yearFrom: analysis.yearFrom, yearTo: analysis.yearTo, evidenceMode: analysis.evidenceMode, promptVersion: analysis.promptVersion, modelVersion: analysis.modelVersion } } : {}),
      paperReferences: references.flatMap(row => { const paper = byId.get(row.paperId); return paper ? [{ paperId: paper.id, title: paper.title, kind: row.kind, position: row.position, updatedAt: paper.updatedAt.toISOString() }] : []; }),
      evidenceReferences: evidence.map(row => ({
        id: row.id, paperId: row.paperId, kind: row.evidenceKind, type: row.evidenceType,
        ...(row.corpusPaperId && row.excerpt ? { excerpt: row.excerpt, explanation: row.explanation } : {}),
      })),
    };
    const candidate = await tx.researchGap.create({ data: {
      projectId: project.id, userId: context.actorId, topic: source.topic, normalizedTopic: source.normalizedTopic,
      title: source.title, description: source.description, rationale: source.rationale, gapType: source.gapType, scope: source.scope,
      establishedKnowledge: source.establishedKnowledge, observedLimitation: source.observedLimitation, missingEvidence: source.missingEvidence,
      significanceExplanation: source.significanceExplanation, suggestedResearchQuestion: source.suggestedResearchQuestion, assumptions: source.assumptions,
      ...(source.questionFacets ? { questionFacets: jsonSnapshot(source.questionFacets) } : {}),
      source: source.source, origin: source.origin, gapConfidence: source.gapConfidence, researchPriority: source.researchPriority,
      projectEvidence: jsonSnapshot({ importedFrom }), confidence: 0, evidenceConfidence: 0,
      validationStatus: "CANDIDATE", assessmentStatus: "PROPOSED", closureStatus: "NOT_CHECKED", forumShareable: false,
      // Personal analysis/report/corpus identifiers remain only in the provenance snapshot.
    } });
    if (importedFrom.paperReferences.length) await tx.researchGapPaper.createMany({ data: importedFrom.paperReferences.map(ref => ({ gapId: candidate.id, paperId: ref.paperId, kind: ref.kind, position: ref.position })) });
    await recordGapPacket(tx, candidate.id, context.actorId);
    await workspaceEvent(context, "GAP_CREATED", "GAP", candidate.id, { importedFromGapId: source.id, sourceVersion: source.version, version: candidate.version });
    return { gapId: publicDatabaseId(candidate), projectId: publicDatabaseId(project), alreadyImported: false, status: "active" };
  });
}

/**
 * Import a personal opportunity and bring the papers it was built on into the project's literature, so the team can
 * screen them straight away instead of adding each source by hand. A source the project already holds (or that the
 * actor may not add) is skipped; the import itself never fails because of one.
 */
export async function importGapCandidateWithSources(projectId: string, actorId: string, input: ImportGapCandidateRequest): Promise<ImportGapCandidateResult & { addedPaperCount: number }> {
  const result = await importGapCandidate(projectId, actorId, input);
  if (result.alreadyImported) return { ...result, addedPaperCount: 0 };
  const { getPrisma } = await import("../../infrastructure/database/prisma.js");
  const { projectService } = await import("./project.service.js");
  const references = await getPrisma().researchGapPaper.findMany({ where: { gapId: result.gapId }, orderBy: { position: "asc" }, select: { paperId: true } });
  let addedPaperCount = 0;
  for (const paperId of [...new Set(references.map(row => row.paperId))]) {
    try { await projectService.addPaperToProject(projectId, paperId, actorId, "Source of the imported research opportunity"); addedPaperCount++; }
    catch (error) { if (!(error instanceof AppError)) throw error; }
  }
  return { ...result, addedPaperCount };
}
