import type { ProjectBriefGapAnalysis } from "@trend/shared-types";
import { env } from "../../config/env.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";

/**
 * Canonical ids of the papers a brief's gap analysis used as evidence, in order: the papers the user approved
 * (selected mode), else the evidence papers linked to its gaps. Empty unless the analysis is the owner's and ready.
 */
export async function briefGapEvidencePaperIds(ownerId: string, gapAnalysisId: string | null): Promise<string[]> {
  if (!gapAnalysisId) return [];
  const analysis = await getPrisma().gapAnalysis.findFirst({ where: { id: gapAnalysisId, userId: ownerId, status: "ready" }, select: { id: true } });
  return analysis ? evidencePaperIds(analysis.id) : [];
}

async function evidencePaperIds(analysisId: string): Promise<string[]> {
  const prisma = getPrisma();
  const selected = await prisma.gapAnalysisPaper.findMany({ where: { analysisId }, orderBy: { position: "asc" }, select: { paperId: true } });
  let ids = selected.map((row) => row.paperId);
  if (!ids.length) {
    const gaps = await prisma.researchGap.findMany({ where: { analysisId }, select: { id: true } });
    if (gaps.length) {
      const links = await prisma.researchGapPaper.findMany({ where: { gapId: { in: gaps.map((gap) => gap.id) }, kind: "evidence" }, orderBy: { position: "asc" }, select: { paperId: true } });
      ids = links.map((row) => row.paperId);
    }
  }
  return [...new Set(ids)].slice(0, env.GAPS_TOP_K);
}

/**
 * The gap analysis of the research brief a project was created from, read only, for the brief's owner.
 * The analysis stays personal (projectId null): it is shown, never moved into the project.
 */
export async function projectBriefGapAnalysis(projectUuid: string, actorId: string): Promise<ProjectBriefGapAnalysis | null> {
  const prisma = getPrisma();
  const brief = await prisma.researchBrief.findFirst({ where: { projectId: projectUuid, ownerId: actorId, gapAnalysisId: { not: null } }, orderBy: { updatedAt: "desc" }, select: { id: true, gapAnalysisId: true } });
  if (!brief?.gapAnalysisId) return null;
  const analysis = await prisma.gapAnalysis.findFirst({ where: { id: brief.gapAnalysisId, userId: actorId }, select: { id: true, legacyMongoId: true, topic: true, researchQuestion: true, status: true, createdAt: true } });
  if (!analysis) return null;
  const [gaps, evidenceIds] = await Promise.all([
    prisma.researchGap.findMany({ where: { analysisId: analysis.id }, orderBy: { createdAt: "asc" }, select: { id: true, legacyMongoId: true, title: true } }),
    analysis.status === "ready" ? evidencePaperIds(analysis.id) : Promise.resolve([] as string[]),
  ]);
  const includedPaperCount = evidenceIds.length
    ? await prisma.projectPaper.count({ where: { projectId: projectUuid, paperId: { in: evidenceIds }, screeningStatus: "INCLUDED" } })
    : 0;
  return {
    briefId: brief.id,
    analysisId: publicDatabaseId(analysis),
    topic: analysis.topic,
    ...(analysis.researchQuestion ? { researchQuestion: analysis.researchQuestion } : {}),
    status: analysis.status as ProjectBriefGapAnalysis["status"],
    createdAt: analysis.createdAt.toISOString(),
    includedPaperCount,
    evidencePaperCount: evidenceIds.length,
    gaps: gaps.map((gap) => ({ id: publicDatabaseId(gap), title: gap.title })),
  };
}
