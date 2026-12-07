import { AppError } from "../../common/exceptions/app-error.js";
import type { Prisma, ResearchGap } from "../../generated/prisma/client.js";
import { structuredEvidenceItems } from "./structured-evidence.js";
import { discoveryEvidenceIsCurrent } from "../projects/project-evidence.service.js";

export async function assertSupportingReviewEvidence(tx: Prisma.TransactionClient, gap: ResearchGap) {
  const links = await tx.gapEvidenceRecord.findMany({ where: { gapId: gap.id, evidenceKind: "SUPPORTING" } });
  for (const link of links) {
    if (!link.excerpt?.trim() || !link.explanation.trim()) continue;
    const paper = await tx.paper.findUnique({ where: { id: link.paperId }, select: { dataStatus: true } });
    if (paper?.dataStatus !== "active") continue;
    if (gap.projectId) {
      if (!link.projectPaperId) continue;
      const source = await tx.projectPaper.findFirst({ where: { id: link.projectPaperId, projectId: gap.projectId, paperId: link.paperId, screeningStatus: "INCLUDED" } });
      if (!source) continue;
      if (link.evidenceItemId && link.evidenceRevisionId) {
        const [item, revision] = await Promise.all([
          tx.projectEvidenceItem.findFirst({ where: { id: link.evidenceItemId, projectId: gap.projectId, paperId: link.paperId, reviewState: "ACCEPTED" } }),
          tx.projectWorkspaceRevision.findFirst({ where: { id: link.evidenceRevisionId, projectId: gap.projectId, entityKind: "EXTRACTION", entityId: link.evidenceItemId } }),
        ]);
        if (item && item.version === revision?.version && await discoveryEvidenceIsCurrent({ tx }, item)) return;
        continue;
      }
    }
    if (!link.corpusPaperId) continue;
    const selected = await tx.corpusPaper.findFirst({ where: { id: link.corpusPaperId, paperId: link.paperId, included: true, ...(gap.corpusId ? { corpusId: gap.corpusId } : {}) } });
    if (!selected) continue;
    const corpus = await tx.literatureCorpus.findUnique({ where: { id: selected.corpusId } });
    if (!corpus || corpus.projectId !== gap.projectId || (!gap.projectId && corpus.ownerId !== gap.userId)) continue;
    if (structuredEvidenceItems(selected.evidence).some(item => item.evidenceType === link.evidenceType && item.excerpt === link.excerpt)) return;
  }
  throw AppError.badRequest("Link at least one current supporting extraction before requesting or approving expert validation");
}
