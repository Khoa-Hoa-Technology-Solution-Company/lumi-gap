import { publishedScreeningRounds } from "./screening-effective.js";
import type { ScreeningWorkspaceSummary, ScreeningPhase } from "@trend/shared-types";
import type { WorkspaceContext } from "./workspace-access.js";
import { evidenceEligibility } from "./evidence-eligibility.js";
import { evidenceSourceChanged } from "./evidence-presentation.js";
import { batchProjectManuscriptUsage } from "../workspaces/manuscript-citation-usage.js";

/** Project-scoped current acceptance, independent of who submitted a personal ballot. */
export async function acceptedScreeningPapers(c: WorkspaceContext): Promise<NonNullable<ScreeningWorkspaceSummary["acceptedPapers"]>> {
  const rounds = [...(await publishedScreeningRounds(c.tx, c.project.id)).values()]
    .filter(r => r.status === "INCLUDED" && !r.legacyNeedsAudit);
  if (!rounds.length) return [];
  const eligible = await evidenceEligibility(c.tx, c.project.id, rounds.map(r => r.paperId));
  const accepted = rounds.filter(r => eligible.get(r.paperId)?.eligible);
  if (!accepted.length) return [];
  const paperIds = accepted.map(r => r.paperId);
  const [papers, authors, decisions, evidenceRows, documents, projectGaps, analysisSetRevs, synthesisRevs] = await Promise.all([
    c.tx.paper.findMany({
      where: { id: { in: paperIds } },
      select: { id: true, title: true, abstractText: true, doi: true, publicationYear: true, journalName: true, pdfPath: true, paperLink: true, openAccessUrl: true },
    }),
    typeof c.tx.paperAuthor?.findMany === "function"
      ? c.tx.paperAuthor.findMany({ where: { paperId: { in: paperIds } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } })
      : Promise.resolve([]),
    c.tx.screeningFinalDecision.findMany({
      where: { projectId: c.project.id, roundId: { in: accepted.map(r => r.id) } },
      orderBy: { roundVersion: "desc" },
      select: { roundId: true, decision: true, createdAt: true, resolutionType: true, resolverId: true },
    }),
    typeof c.tx.projectEvidenceItem?.findMany === "function"
      ? c.tx.projectEvidenceItem.findMany({
          where: { projectId: c.project.id, paperId: { in: paperIds } },
          select: { id: true, paperId: true, reviewState: true, origin: true, sourceSnapshot: true },
        })
      : Promise.resolve([]),
    typeof c.tx.paperDocument?.findMany === "function"
      ? c.tx.paperDocument.findMany({
          where: { paperId: { in: paperIds } },
          select: { paperId: true, status: true, contentHash: true, sourceHash: true },
        })
      : Promise.resolve([]),
    typeof c.tx.researchGap?.findMany === "function"
      ? c.tx.researchGap.findMany({
          where: { projectId: c.project.id },
          select: { id: true },
          take: 200,
        })
      : Promise.resolve([]),
    typeof c.tx.projectWorkspaceRevision?.findMany === "function"
      ? c.tx.projectWorkspaceRevision.findMany({
          where: { projectId: c.project.id, entityKind: "ANALYSIS_SET" },
          select: { id: true, snapshot: true },
          take: 100,
        })
      : Promise.resolve([]),
    typeof c.tx.projectWorkspaceRevision?.findMany === "function"
      ? c.tx.projectWorkspaceRevision.findMany({
          where: { projectId: c.project.id, entityKind: "SYNTHESIS" },
          select: { id: true, snapshot: true },
          take: 50,
        })
      : Promise.resolve([]),
  ]);
  const gapLinks =
    projectGaps.length && typeof c.tx.gapEvidenceRecord?.findMany === "function"
      ? await c.tx.gapEvidenceRecord.findMany({
          where: { paperId: { in: paperIds }, gapId: { in: projectGaps.map(g => g.id) } },
          select: { paperId: true, gapId: true },
        })
      : [];
  const resolvers = await c.tx.user.findMany({
    where: { id: { in: decisions.flatMap(d => d.resolverId ? [d.resolverId] : []) } },
    select: { id: true, fullName: true },
  });
  const paperMap = new Map(papers.map(p => [p.id, p]));
  const docMap = new Map(documents.map(d => [d.paperId, d]));
  const authorsByPaper = new Map<string, string[]>();
  for (const author of authors) {
    const list = authorsByPaper.get(author.paperId) ?? [];
    list.push(author.displayName);
    authorsByPaper.set(author.paperId, list);
  }
  const resolverMap = new Map(resolvers.map(p => [p.id, p.fullName]));

  const manuscriptUsage = await batchProjectManuscriptUsage(
    c,
    papers.map(p => ({ id: p.id, publicationYear: p.publicationYear, authors: authorsByPaper.get(p.id) ?? [] })),
  );

  // Compute actual downstream usage counts from existing records without duplicating data.
  const gapsByPaper = new Map<string, Set<string>>();
  for (const link of gapLinks) {
    if (!link.paperId) continue;
    const set = gapsByPaper.get(link.paperId) ?? new Set<string>();
    set.add(link.gapId);
    gapsByPaper.set(link.paperId, set);
  }
  const analysisSetCountByPaper = new Map<string, number>();
  for (const rev of analysisSetRevs) {
    const snap = rev.snapshot as { sources?: Array<{ id?: string; paperId?: string }> } | null;
    const seen = new Set<string>();
    for (const src of snap?.sources ?? []) {
      const pid = src.paperId ?? src.id;
      if (pid && paperMap.has(pid) && !seen.has(pid)) {
        seen.add(pid);
        analysisSetCountByPaper.set(pid, (analysisSetCountByPaper.get(pid) ?? 0) + 1);
      }
    }
  }
  const synthesisCountByPaper = new Map<string, number>();
  for (const rev of synthesisRevs) {
    const snap = rev.snapshot as { status?: string; sources?: Array<{ paperId?: string }> } | null;
    if (snap?.status !== "ACCEPTED") continue;
    const seen = new Set<string>();
    for (const src of snap.sources ?? []) {
      if (src.paperId && paperMap.has(src.paperId) && !seen.has(src.paperId)) {
        seen.add(src.paperId);
        synthesisCountByPaper.set(src.paperId, (synthesisCountByPaper.get(src.paperId) ?? 0) + 1);
      }
    }
  }

  return accepted.flatMap(r => {
    const paper = paperMap.get(r.paperId);
    const decision = decisions.find(d => d.roundId === r.id);
    if (!paper || decision?.decision !== "INCLUDED") return [];
    const pEv = evidenceRows.filter(e => e.paperId === r.paperId);
    const doc = docMap.get(r.paperId);
    const verifiedCount = pEv.filter(
      e => e.reviewState === "ACCEPTED" && !evidenceSourceChanged((e.sourceSnapshot ?? {}) as Record<string, unknown>, paper, doc),
    ).length;
    const aiPending = pEv.some(e => e.origin === "AI_SUGGESTED" && e.reviewState === "PENDING");
    const evidenceStatus: "NOT_STARTED" | "AI_SUGGESTED" | "IN_PROGRESS" | "COMPLETED" =
      pEv.length === 0 ? "NOT_STARTED" : verifiedCount > 0 ? "COMPLETED" : aiPending ? "AI_SUGGESTED" : "IN_PROGRESS";
    const usage = manuscriptUsage.get(r.paperId);
    return [{
      paperId: r.paperId,
      roundId: r.id,
      title: paper.title,
      authors: authorsByPaper.get(r.paperId) ?? [],
      publicationYear: paper.publicationYear,
      journalName: paper.journalName,
      phase: r.phase as ScreeningPhase,
      acceptedAt: decision.createdAt.toISOString(),
      isAdjudicated: decision.resolutionType === "ADJUDICATION",
      resolverName: decision.resolverId ? resolverMap.get(decision.resolverId) ?? null : null,
      evidenceSummary: {
        status: evidenceStatus,
        extractionCount: pEv.length,
        verifiedCount,
        eligible: true,
      },
      manuscriptCitationCount: usage?.manuscriptCitationCount ?? 0,
      bibliographyManuscriptCount: usage?.bibliographyManuscriptCount ?? 0,
      citedInManuscripts: usage?.citedInManuscripts ?? [],
      usageSummary: {
        gapCount: gapsByPaper.get(r.paperId)?.size ?? 0,
        analysisSetCount: analysisSetCountByPaper.get(r.paperId) ?? 0,
        synthesisCount: synthesisCountByPaper.get(r.paperId) ?? 0,
      },
    }];
  }).sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt));
}
