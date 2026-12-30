import type { EvidenceOverviewEntry, PlanQuestion, ResearchSynthesisWorkspace } from "@trend/shared-types";
import type { z } from "zod";
import type { evidenceWorkspaceSchema } from "./dto/project-research.schema.js";
import { withWorkspace } from "./workspace-access.js";
import { evidenceEligibility } from "./evidence-eligibility.js";
import { evidenceCaptureKind, evidenceScope, evidenceStatus, extractionQuestions, evidenceSourceChanged } from "./evidence-presentation.js";
import { evaluatePaperFullTextStatus } from "./screening-fulltext.js";
import { summarizeEvidenceProgress } from "./evidence-progress.js";
import { AUTO_EXTRACT_EVENT, autoExtractionStatus, scheduleProjectAutoExtraction } from "./project-auto-extraction.service.js";
import { collectPaperLinkedResearchQuestions } from "./screening-review-context.js";

function cleanAiList(value: unknown, maxItems: number): string[] {
  const rawList = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/\s*;\s*/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawList) {
    const trimmed = entry.replace(/\s+/g, " ").trim();
    if (!trimmed || trimmed.length < 4) continue;
    // Skip chunked RAG fragments truncated mid-word with trailing "..." when cleaner items exist
    const norm = trimmed.toLocaleLowerCase("en");
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseClusterAiProfile(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const summaryParts = cleanAiList(obj.summary, 4);
  const fullSummary = summaryParts.find(s => !s.endsWith("...") && !s.endsWith("…")) ?? summaryParts[0] ?? null;
  const summary = fullSummary && fullSummary.length > 360 ? `${fullSummary.slice(0, 357)}…` : fullSummary;
  const methods = cleanAiList(obj.methods, 4);
  const dataset = cleanAiList(obj.dataset, 3);
  const findings = cleanAiList(obj.findings, 4);
  const limitations = cleanAiList(obj.limitations, 4);
  const sourceKind = typeof obj.sourceKind === "string" && obj.sourceKind.trim() ? obj.sourceKind.trim() : null;
  if (!summary && !methods.length && !dataset.length && !findings.length && !limitations.length) return undefined;
  return { summary, methods, dataset, findings, limitations, sourceKind };
}

/** Pagination is by project paper. Detailed comparison fields are limited to the clusters view. */
export const projectEvidenceWorkspaceService = {
  async get(projectId: string, actorId: string, query: z.infer<typeof evidenceWorkspaceSchema>): Promise<ResearchSynthesisWorkspace> {
    let extractionPending: string | null = null;
    const workspace = await withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
      const forClusters = query.view === "CLUSTERS";
      const eligibilityRead = evidenceEligibility(tx, project.id);
      const where = {
        projectId: project.id,
        ...(forClusters ? {
          paperId: { in: [...await eligibilityRead].filter(([, access]) => access.eligible).map(([id]) => id) },
        } : {}),
      };
      const [eligibility, links, rows, plan] = await Promise.all([
        eligibilityRead,
        tx.projectPaper.findMany({ where, select: { paperId: true, tags: true, collectionName: true, notes: true, updatedAt: true } }),
        tx.projectEvidenceItem.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] }),
        tx.researchPlan.findUnique({ where: { projectId: project.id }, select: { questions: true } }),
      ]);
      const questions = (Array.isArray(plan?.questions) ? plan.questions : []) as unknown as PlanQuestion[];
      const [papers, revisions, documents, authors, projectFiles, extractedMarkers, screeningRqsByPaper] = await Promise.all([
        tx.paper.findMany({ where: { id: { in: links.map(link => link.paperId) } }, select: { id: true, title: true, doi: true, publicationYear: true, journalName: true, paperLink: true, abstractText: true, pdfPath: true, paperStatus: true, openAccessUrl: true, uploadedAt: true, dataStatus: true, aiAnalysis: true } }),
        tx.projectWorkspaceRevision.findMany({ where: { projectId: project.id, entityKind: "EXTRACTION", entityId: { in: rows.map(row => row.id) } }, select: { id: true, entityId: true } }),
        tx.paperDocument.findMany({ where: { paperId: { in: links.map(link => link.paperId) } }, select: { paperId: true, status: true, contentHash: true, sourceHash: true, indexVersion: true, updatedAt: true } }),
        tx.paperAuthor.findMany({ where: { paperId: { in: links.map(link => link.paperId) } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } }),
        tx.projectPaperFile.findMany({ where: { projectId: project.id, paperId: { in: links.map(link => link.paperId) } }, select: { paperId: true } }),
        tx.projectActivity.findMany({ where: { projectId: project.id, type: AUTO_EXTRACT_EVENT }, select: { idempotencyKey: true } }),
        collectPaperLinkedResearchQuestions(
          tx,
          project.id,
          links.map(link => link.paperId),
          questions.map(({ id, text }) => ({ id, text })),
          { includeEvidence: false, onlyCurrentPlanQuestions: true },
        ),
      ]);
      const extracted = new Set(extractedMarkers.map(marker => marker.idempotencyKey));
      const authorsByPaper = new Map<string, string[]>();
      for (const author of authors) { const list = authorsByPaper.get(author.paperId) ?? []; list.push(author.displayName); authorsByPaper.set(author.paperId, list); }
      const fileCountByPaper = new Map<string, number>();
      for (const file of projectFiles) fileCountByPaper.set(file.paperId, (fileCountByPaper.get(file.paperId) ?? 0) + 1);
      const paperById = new Map(papers.map(paper => [paper.id, paper]));
      const documentByPaper = new Map(documents.map(document => [document.paperId, document]));
      const revisionIds = new Map<string, Set<string>>();
      for (const revision of revisions) { const ids = revisionIds.get(revision.entityId) ?? new Set<string>(); ids.add(revision.id); revisionIds.set(revision.entityId, ids); }
      const byPaper = new Map<string, Array<typeof rows[number] & { relatedQuestions: Array<{ id: string; text: string }>; verificationStatus: NonNullable<EvidenceOverviewEntry["verificationStatus"]> }>>();
      for (const row of rows) {
        const entries = byPaper.get(row.paperId) ?? [];
        entries.push({ ...row, relatedQuestions: extractionQuestions(row.sourceSnapshot as Record<string, unknown>, questions, revisionIds.get(row.id) ?? new Set()), verificationStatus: evidenceStatus(row, !eligibility.get(row.paperId)?.eligible || evidenceSourceChanged(row.sourceSnapshot as Record<string, unknown>, paperById.get(row.paperId), documentByPaper.get(row.paperId))) });
        byPaper.set(row.paperId, entries);
      }
      const themes = [...new Set([...links.flatMap(link => link.tags), ...rows.flatMap(row => row.themes)])].sort();
      const needle = query.q.toLocaleLowerCase();
      const items = links.flatMap(link => {
        const paper = paperById.get(link.paperId), access = eligibility.get(link.paperId);
        if (!paper || !access || query.paperId && paper.id !== query.paperId || query.eligibility === "ELIGIBLE" && !access.eligible) return [];
        const entries = byPaper.get(link.paperId) ?? [];
        const screeningQuestions = screeningRqsByPaper.get(link.paperId) ?? [];
        const matching = entries.filter(row => (!query.questionId || row.relatedQuestions.some(question => question.id === query.questionId)) && (!query.status || row.verificationStatus === query.status) && (!query.theme || link.tags.includes(query.theme) || row.themes.includes(query.theme)));
        const screeningMatchesQuestion = Boolean(query.questionId && !query.status && screeningQuestions.some(question => question.id === query.questionId) && (!query.theme || link.tags.includes(query.theme)));
        if ((query.questionId || query.status) && !matching.length && !screeningMatchesQuestion) return [];
        if (query.theme && !link.tags.includes(query.theme) && !matching.length) return [];
        if (needle && ![paper.title, paper.doi ?? "", ...link.tags, ...matching.flatMap(row => [row.claim, row.methodology, row.results, row.limitations, row.context, row.population, row.quotation, ...row.themes])].some(value => value.toLocaleLowerCase().includes(needle))) return [];
        const selected = [...matching].sort((a, b) => Number(b.verificationStatus === "VERIFIED") - Number(a.verificationStatus === "VERIFIED"));
        const compact = (value: string) => value.length > 180 ? `${value.slice(0, 177)}…` : value;
        const projectFileCount = fileCountByPaper.get(paper.id) ?? 0;
        const ft = evaluatePaperFullTextStatus({
          pdfPath: paper.pdfPath,
          paperStatus: paper.paperStatus,
          openAccessUrl: paper.openAccessUrl,
          paperLink: paper.paperLink,
          projectFileCount,
        });
        const contributorCount = new Set(entries.map(row => row.extractedById)).size;
        // Each column takes the first extraction that fills it, verified ones first.
        const ranked = [...entries].sort((a, b) => Number(b.verificationStatus === "VERIFIED") - Number(a.verificationStatus === "VERIFIED"));
        const kindOf = (row: typeof entries[number]) => evidenceCaptureKind(row.sourceSnapshot as Record<string, unknown>);
        const findingRow = ranked.find(row => kindOf(row) === "FINDING") ?? ranked.find(row => !["METHOD", "DATASET", "LIMITATION"].includes(kindOf(row) ?? "")) ?? ranked[0];
        const highlights = entries.length ? {
          methodology: compact(ranked.find(row => row.methodology.trim())?.methodology ?? ""),
          finding: compact(findingRow?.claim ?? ""),
          ...(findingRow && kindOf(findingRow) ? { findingKind: kindOf(findingRow) } : {}),
          limitations: compact(ranked.find(row => row.limitations.trim())?.limitations ?? ""),
        } : undefined;
        // An eligible paper without extractions is being extracted automatically (or cannot be).
        const autoExtraction = access.eligible && !entries.length ? autoExtractionStatus(paper, documentByPaper.get(paper.id), extracted) : undefined;
        if (autoExtraction === "RUNNING") extractionPending = project.id;
        return [{ paperId: paper.id, title: paper.title, doi: paper.doi, publicationYear: paper.publicationYear || null,
          authors: authorsByPaper.get(paper.id) ?? [], journalName: paper.journalName ?? null, paperLink: paper.paperLink ?? paper.openAccessUrl ?? null,
          fullTextAvailable: ft.fullTextAvailable,
          fullTextStatus: ft.fullTextStatus,
          projectFileCount,
          contributorCount,
          ...(query.paperId ? { abstractText: paper.abstractText ?? null } : {}),
          notes: link.notes ?? null,
          paperUpdatedAt: link.updatedAt?.toISOString(),
          ...access,
          ...(autoExtraction ? { autoExtraction } : {}),
          ...(highlights ? { highlights } : {}),
          extractionCount: entries.length, verifiedCount: entries.filter(row => row.verificationStatus === "VERIFIED").length,
          themes: [...new Set([...link.tags, ...entries.flatMap(row => row.themes)])],
          questions: questions
            .filter(question =>
              entries.some(row => row.relatedQuestions.some(related => related.id === question.id)) ||
              screeningQuestions.some(sq => sq.id === question.id),
            )
            .map(({ id, text }) => ({ id, text })),
          ...(screeningQuestions.length ? { screeningQuestions } : {}),
          entries: selected.filter((row, index) => index === 0 || row.relatedQuestions.some(question => selected.findIndex(entry => entry.relatedQuestions.some(related => related.id === question.id)) === index)).map(row => ({ id: row.id, version: row.version, origin: row.origin as "HUMAN" | "AI_SUGGESTED", reviewState: row.reviewState as EvidenceOverviewEntry["reviewState"], claim: compact(row.claim), methodology: compact(row.methodology), results: compact(row.results), limitations: compact(row.limitations), themes: row.themes, relatedQuestions: row.relatedQuestions, verificationStatus: row.verificationStatus, sourceScope: evidenceScope(row.sourceSnapshot as Record<string, unknown>), evidenceKind: evidenceCaptureKind(row.sourceSnapshot as Record<string, unknown>) })),
        }];
      }).sort((a, b) => a.title.localeCompare(b.title) || a.paperId.localeCompare(b.paperId));
      const total = items.length;
      const page = items.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
      const linksByPaper = new Map(links.map(link => [link.paperId, link]));
      const pageItems = forClusters ? page.map(paper => {
        const link = linksByPaper.get(paper.paperId)!;
        const rawPaper = paperById.get(paper.paperId) as (typeof papers[number] & { aiAnalysis?: unknown }) | undefined;
        const aiProfile = parseClusterAiProfile(rawPaper?.aiAnalysis);
        return {
          ...paper,
          abstractText: rawPaper?.abstractText ?? null,
          clusterDetails: {
            tags: link.tags,
            collectionName: link.collectionName,
            hasProjectFile: (fileCountByPaper.get(paper.paperId) ?? 0) > 0,
            evidence: (byPaper.get(paper.paperId) ?? []).map(row => ({
              claim: row.claim,
              methodology: row.methodology,
              population: row.population,
              results: row.results,
              limitations: row.limitations,
              sourceScope: evidenceScope(row.sourceSnapshot as Record<string, unknown>),
            })),
            ...(aiProfile ? { aiProfile } : {}),
          },
        };
      }) : page;
      // Progress of the evidence step over every eligible project paper, whatever the filters and page.
      const summary = summarizeEvidenceProgress(links.map(link => ({ eligible: Boolean(paperById.get(link.paperId) && eligibility.get(link.paperId)?.eligible), entries: byPaper.get(link.paperId) ?? [] })));
      return { items: pageItems, questions: questions.map(({ id, text }) => ({ id, text })), themes, total, page: query.page, pageSize: query.pageSize, hasNext: query.page * query.pageSize < total, summary };
    });
    // Covers papers that were added or became eligible before automatic extraction existed. Deduplicated per project.
    if (extractionPending) await scheduleProjectAutoExtraction(extractionPending);
    return workspace;
  },
};
