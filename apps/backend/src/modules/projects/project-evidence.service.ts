import { invalidateSourceAssessments } from "./gap-revision.js";
import type { EvidenceCaptureKind, EvidenceContent, EvidenceSourceScope, EvidenceWorkflowInput, ExtractionSuggestion, PaperAiAnalysis, PlanQuestion, ProjectEvidence, SaveProjectEvidence } from "@trend/shared-types";
import { evidenceEligibility } from "./evidence-eligibility.js";
import { evidenceCaptureKind, evidenceScope, evidenceScopeOrigin, evidenceStatus, extractionQuestions, evidenceSourceChanged } from "./evidence-presentation.js";
import { createHash } from "node:crypto";
import { RAG_INDEX_VERSION, sourceFingerprint } from "../knowledge/knowledge.text.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { matrixCriteriaValues } from "./project-matrix.service.js";
import { withWorkspace, workspaceRevision, workspaceEvent, expectWorkspaceVersion, assertWorkspaceRetry, jsonSnapshot, type WorkspaceContext } from "./workspace-access.js";

export async function researchPaper(context: WorkspaceContext, paperId: string) {
  const link = await context.tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId: context.project.id, paperId } } });
  if (!link) throw AppError.notFound("Project source not found");
  return link;
}
export async function evidenceItem(context: WorkspaceContext, id: string) {
  const row = await context.tx.projectEvidenceItem.findFirst({ where: { id, projectId: context.project.id } });
  if (!row) throw AppError.notFound("Evidence item not found");
  return row;
}
export async function discoveryEvidenceIsCurrent(context: Pick<WorkspaceContext, "tx">, row: { paperId: string; sourceSnapshot: unknown }) {
  const snapshot = row.sourceSnapshot as Record<string, unknown>;
  await context.tx.$queryRaw`SELECT id FROM papers WHERE id = ${row.paperId}::uuid FOR SHARE`;
  await context.tx.$queryRaw`SELECT id FROM paper_documents WHERE paper_id = ${row.paperId}::uuid FOR SHARE`;
  const [paper, document] = await Promise.all([
    context.tx.paper.findUnique({ where: { id: row.paperId } }),
    context.tx.paperDocument.findUnique({ where: { paperId: row.paperId } }),
  ]);
  return Boolean(paper && (!snapshot.analysisId || paper.dataStatus === "active") && !evidenceSourceChanged(snapshot, paper, document ?? undefined));
}
async function workflowMetadata(context: WorkspaceContext, input: EvidenceWorkflowInput) {
  if (input.questionIds) {
    const plan = await context.tx.researchPlan.findUnique({ where: { projectId: context.project.id }, select: { questions: true } });
    const questions = (Array.isArray(plan?.questions) ? plan.questions : []) as unknown as PlanQuestion[];
    if (input.questionIds.some(id => !questions.some(question => question.id === id))) throw AppError.badRequest("Choose a research question from this project");
  }
  return {
    ...(input.questionIds ? { questionIds: input.questionIds } : {}),
    ...(input.draft !== undefined ? { draft: input.draft } : {}),
    ...(input.sourceScope ? { declaredSourceScope: input.sourceScope } : {}),
    ...(input.evidenceKind ? { evidenceKind: input.evidenceKind } : {}),
  };
}

/**
 * Projects a Quick Capture entry into its corresponding structured column when that column is empty,
 * so Literature Matrix, Project Limitations, and Synthesis interpret typed captures accurately
 * without forcing duplicate manual entry or altering legacy records.
 */
export function projectTypedEvidenceContent<T extends EvidenceContent>(content: T, evidenceKind?: EvidenceCaptureKind): T {
  const claim = content.claim.trim();
  if (!claim || !evidenceKind) return content;
  const next = { ...content };
  if (evidenceKind === "METHOD" && !next.methodology.trim()) next.methodology = claim;
  if (evidenceKind === "DATASET" && !next.population.trim()) next.population = claim;
  if (evidenceKind === "LIMITATION" && !next.limitations.trim()) next.limitations = claim;
  if (evidenceKind === "CONCEPT" && !next.context.trim()) next.context = claim;
  return next;
}
export async function reviewEvidenceInContext(context: WorkspaceContext, id: string, input: { expectedVersion: number; state: "ACCEPTED" | "REJECTED"; rationale: string }) {
  const row = await evidenceItem(context, id); expectWorkspaceVersion(row.version, input.expectedVersion);
  const link = await researchPaper(context, row.paperId);
  if (input.state === "ACCEPTED" && !(await evidenceEligibility(context.tx, context.project.id, [link.paperId])).get(link.paperId)?.eligible) throw AppError.conflict("The source is no longer included in this project's synthesis");
  if (input.state === "ACCEPTED" && !await discoveryEvidenceIsCurrent(context, row)) throw AppError.conflict("The source changed. Create a new extraction from the current source before confirming it");
  await invalidateSourceAssessments(context.tx, context.project.id, context.actorId, { evidenceItemId: id });
  const next = await context.tx.projectEvidenceItem.update({ where: { id }, data: { reviewState: input.state, reviewRationale: input.rationale, reviewedById: context.actorId, reviewedAt: new Date(), version: { increment: 1 } } });
  await workspaceRevision(context, "EXTRACTION", next); await workspaceEvent(context, "EVIDENCE_REVIEWED", "EXTRACTION", id, { state: input.state }); return next;
}
export const projectEvidenceService = {
  async suggestions(projectId: string, actorId: string, paperId: string) {
    return withWorkspace(projectId, actorId, {}, async context => {
      await researchPaper(context, paperId);
      const corpora = await context.tx.literatureCorpus.findMany({ where: { projectId: context.project.id }, select: { id: true } });
      const rows = await context.tx.corpusPaper.findMany({ where: { paperId, included: true, corpusId: { in: corpora.map(row => row.id) } }, orderBy: { id: "asc" }, take: 20 });
      const suggestions: ExtractionSuggestion[] = rows.flatMap(row => {
        const raw = row.evidence as Record<string, unknown> | null;
        const field = (key: string) => typeof raw?.[key] === "string" ? raw[key].slice(0, 5000) : "";
        if (!field("findings")) return [];
        return [{ corpusPaperId: row.id, paperId, content: { claim: field("findings"), quotation: "", locator: "", context: field("context"), methodology: field("methodology"), population: field("population") || field("dataset"), results: field("outcome"), limitations: field("limitations"), themes: [] }, provenance: "CORPUS_EXTRACTION_UNREVIEWED" as const }];
      });
      const paper = await context.tx.paper.findUniqueOrThrow({ where: { id: paperId } });
      const document = await context.tx.paperDocument.findUnique({ where: { paperId } });
      const analysis = paper.aiAnalysis as unknown as PaperAiAnalysis | null;
      if (analysis && document?.status === "ready" && document.indexVersion === RAG_INDEX_VERSION && document.sourceHash === sourceFingerprint(paper)) {
        const analysisHash = createHash("sha256").update(JSON.stringify(paper.aiAnalysis)).digest("hex");
        const docScope: EvidenceSourceScope = document.sourceKind.toUpperCase() === "ABSTRACT" ? "ABSTRACT" : "FULL_TEXT";
        const relations = typeof context.tx.knowledgeRelation?.findMany === "function"
          ? await context.tx.knowledgeRelation.findMany({
              where: { chunk: { document: { paperId } } },
              include: { chunk: { select: { id: true, pageNumber: true } } },
              take: 100,
            })
          : [];
        const matchAnchor = (relationKind: string, textNeedle: string) => {
          const candidates = relations.filter(rel => rel.kind === relationKind && rel.quote.trim().length > 0);
          if (!candidates.length) return undefined;
          const tokens = new Set((textNeedle.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).slice(0, 16));
          let best = candidates[0];
          let bestScore = -1;
          for (const candidate of candidates) {
            const qLower = candidate.quote.toLowerCase();
            let score = 0;
            for (const token of tokens) if (qLower.includes(token)) score += 1;
            if (score > bestScore) { bestScore = score; best = candidate; }
          }
          if (!best || (tokens.size > 0 && bestScore === 0 && candidates.length > 1)) return undefined;
          return {
            quotation: best.quote,
            locator: best.chunk.pageNumber ? `PDF p. ${best.chunk.pageNumber}` : docScope === "ABSTRACT" ? "Abstract" : "",
            sourceChunkId: best.chunk.id,
          };
        };
        const baseThemes = (analysis.keyTerms ?? []).slice(0, 8);
        const pushItem = (
          evidenceKind: EvidenceCaptureKind,
          claimText: string,
          relationKind: string,
          extra: Partial<EvidenceContent> = {},
        ) => {
          const clean = claimText.trim().slice(0, 5000);
          if (clean.length < 3) return;
          const anchor = matchAnchor(relationKind, clean);
          suggestions.push({
            paperId,
            analysisHash,
            provenance: "PAPER_ANALYSIS_UNREVIEWED",
            evidenceKind,
            sourceScope: docScope,
            ...(anchor?.sourceChunkId ? { sourceChunkId: anchor.sourceChunkId } : {}),
            content: {
              claim: clean,
              quotation: anchor?.quotation ?? "",
              locator: anchor?.locator ?? "",
              context: "",
              methodology: "",
              population: "",
              results: "",
              limitations: "",
              themes: baseThemes,
              ...extra,
            },
          });
        };

        if (typeof analysis.methods === "string" && analysis.methods.trim()) {
          pushItem("METHOD", analysis.methods, "USES_METHOD", { methodology: analysis.methods.trim().slice(0, 5000) });
        }
        if (typeof analysis.dataset === "string" && analysis.dataset.trim()) {
          pushItem("DATASET", analysis.dataset, "USES_DATASET", { population: analysis.dataset.trim().slice(0, 5000) });
        }
        if (Array.isArray(analysis.findings)) {
          for (const finding of analysis.findings.slice(0, 6)) {
            if (typeof finding === "string") pushItem("FINDING", finding, "REPORTS_FINDING");
          }
        }
        if (Array.isArray(analysis.limitations)) {
          for (const lim of analysis.limitations.slice(0, 4)) {
            if (typeof lim === "string") pushItem("LIMITATION", lim, "HAS_LIMITATION", { limitations: lim.trim().slice(0, 5000) });
          }
        }
        if (Array.isArray(analysis.futureWork)) {
          for (const fw of analysis.futureWork.slice(0, 2)) {
            if (typeof fw === "string") pushItem("FUTURE_WORK", fw, "PROPOSES_FUTURE_WORK");
          }
        }
      }
      return suggestions;
    });
  },
  async list(projectId: string, actorId: string, query: { page: number; pageSize: number; q: string; state?: string; itemId?: string; paperId?: string }) {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
      let itemId = query.itemId;
      if (itemId && !await tx.projectEvidenceItem.findFirst({ where: { id: itemId, projectId: project.id }, select: { id: true } })) {
        const legacy = await tx.gapEvidenceRecord.findUnique({ where: { id: itemId } });
        if (!legacy || !await tx.researchGap.findFirst({ where: { id: legacy.gapId, projectId: project.id }, select: { id: true } })) throw AppError.notFound("Evidence item not found");
        if (!legacy.evidenceItemId) return { items: [], total: 0, page: 1, pageSize: query.pageSize, hasNext: false, legacyGapId: legacy.gapId };
        itemId = legacy.evidenceItemId;
      }
      const where = { projectId: project.id, ...(query.paperId ? { paperId: query.paperId } : {}), ...(itemId ? { id: itemId } : {}), ...(query.state ? { reviewState: query.state } : {}), ...(query.q ? { OR: [{ claim: { contains: query.q, mode: "insensitive" as const } }, { methodology: { contains: query.q, mode: "insensitive" as const } }, { context: { contains: query.q, mode: "insensitive" as const } }, { themes: { has: query.q } }] } : {}) };
      const [rows, total] = await Promise.all([tx.projectEvidenceItem.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }), tx.projectEvidenceItem.count({ where })]);
      const eligibility = await evidenceEligibility(tx, project.id, rows.map(row => row.paperId));
      const [papers, documents] = await Promise.all([
        tx.paper.findMany({ where: { id: { in: rows.map(row => row.paperId) } }, select: { id: true, title: true, abstractText: true, pdfPath: true, openAccessUrl: true, uploadedAt: true } }),
        tx.paperDocument.findMany({ where: { paperId: { in: rows.map(row => row.paperId) } }, select: { paperId: true, status: true, contentHash: true, sourceHash: true } }),
      ]);
      const plan = await tx.researchPlan.findUnique({ where: { projectId: project.id }, select: { questions: true } });
      const questions = (Array.isArray(plan?.questions) ? plan.questions : []) as unknown as PlanQuestion[];
      const revisions = await tx.projectWorkspaceRevision.findMany({ where: { projectId: project.id, entityKind: "EXTRACTION", entityId: { in: rows.map(row => row.id) } }, select: { id: true, entityId: true } });
      const gapLinks = await tx.gapEvidenceRecord.findMany({ where: { evidenceItemId: { in: rows.map(row => row.id) } }, select: { evidenceItemId: true, gapId: true } });
      const gaps = await tx.researchGap.findMany({ where: { id: { in: gapLinks.map(link => link.gapId) }, projectId: project.id }, select: { id: true, title: true } });
      const people = await tx.user.findMany({ where: { id: { in: [...new Set(rows.flatMap(row => [row.extractedById, ...(row.reviewedById ? [row.reviewedById] : [])]))] } }, select: { id: true, fullName: true } });
      return { items: rows.map(row => {
        const snapshot = row.sourceSnapshot as Record<string, unknown>, needsReview = !eligibility.get(row.paperId)?.eligible || evidenceSourceChanged(snapshot, papers.find(paper => paper.id === row.paperId), documents.find(document => document.paperId === row.paperId));
        return { ...row, sourceNeedsReview: needsReview, sourceScope: evidenceScope(snapshot), sourceScopeOrigin: evidenceScopeOrigin(snapshot), evidenceKind: evidenceCaptureKind(snapshot), verificationStatus: evidenceStatus(row, needsReview), extractedByName: people.find(person => person.id === row.extractedById)?.fullName ?? "Researcher", reviewedByName: people.find(person => person.id === row.reviewedById)?.fullName ?? null,
          relatedGaps: gaps.filter(gap => gapLinks.some(link => link.evidenceItemId === row.id && link.gapId === gap.id)), relatedQuestions: extractionQuestions(snapshot, questions, new Set(revisions.filter(revision => revision.entityId === row.id).map(revision => revision.id))), sourceTitle: papers.find(paper => paper.id === row.paperId)?.title ?? "" } as unknown as ProjectEvidence;
      }), total, page: query.page, pageSize: query.pageSize, hasNext: query.page * query.pageSize < total };
    });
  },
  async create(projectId: string, actorId: string, input: SaveProjectEvidence) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const { tx, project } = context;
      const prior = await tx.projectEvidenceItem.findUnique({ where: { projectId_extractedById_clientKey: { projectId: project.id, extractedById: context.actorId, clientKey: input.clientKey } } });
      if (prior) { await assertWorkspaceRetry(context, "EXTRACTION", prior.id, input); return prior; }
      const link = await researchPaper(context, input.paperId);
      if (!(await evidenceEligibility(tx, project.id, [link.paperId])).get(link.paperId)?.eligible) throw AppError.badRequest("Include the paper before extracting synthesis evidence");
      const paper = await tx.paper.findUniqueOrThrow({ where: { id: input.paperId } });
      const source: Record<string, unknown> = { paperId: paper.id, paperFingerprint: sourceFingerprint(paper), title: paper.title, doi: paper.doi, publicationYear: paper.publicationYear, screeningStatus: link.screeningStatus, screenedAt: link.screenedAt?.toISOString() ?? null, quoteCheckedAgainstIndexedSource: false, ...await workflowMetadata(context, input) };
      if (input.sourceChunkId) {
        const chunk = await tx.paperChunk.findUnique({ where: { id: input.sourceChunkId }, include: { document: true } });
        if (!chunk || chunk.document.paperId !== paper.id || !input.quotation || !chunk.text.includes(input.quotation)) throw AppError.badRequest("The quotation must match the selected source chunk");
        if (chunk.document.status !== "ready" || chunk.document.indexVersion !== RAG_INDEX_VERSION || chunk.document.sourceHash !== sourceFingerprint(paper)) throw AppError.conflict("The indexed source changed. Reload the current source before extracting");
        Object.assign(source, { sourceKind: chunk.document.sourceKind.toUpperCase(), chunkId: chunk.id, chunkHash: chunk.contentHash, sourceText: chunk.text, documentHash: chunk.document.contentHash, pageNumber: chunk.pageNumber, quoteCheckedAgainstIndexedSource: true });
      } else if (input.quotation && paper.abstractText?.includes(input.quotation)) {
        Object.assign(source, { sourceKind: "ABSTRACT", sourceText: paper.abstractText, contentHash: createHash("sha256").update(paper.abstractText).digest("hex"), quoteCheckedAgainstIndexedSource: true });
      }
      if (input.origin === "AI_SUGGESTED" && !input.corpusPaperId && !input.analysisHash) throw AppError.badRequest("Choose an existing project extraction suggestion");
      if (input.analysisHash) {
        const document = await tx.paperDocument.findUnique({ where: { paperId: paper.id } });
        if (input.origin !== "AI_SUGGESTED" || !paper.aiAnalysis || createHash("sha256").update(JSON.stringify(paper.aiAnalysis)).digest("hex") !== input.analysisHash || document?.status !== "ready" || document.indexVersion !== RAG_INDEX_VERSION || document.sourceHash !== sourceFingerprint(paper)) throw AppError.conflict("Paper analysis changed. Reload the suggestion before saving");
        Object.assign(source, { documentSourceKind: document.sourceKind, analysisHash: input.analysisHash, originalSuggestion: paper.aiAnalysis });
      }
      if (input.corpusPaperId) {
        const corpusPaper = await tx.corpusPaper.findUnique({ where: { id: input.corpusPaperId } });
        const corpus = corpusPaper ? await tx.literatureCorpus.findUnique({ where: { id: corpusPaper.corpusId } }) : null;
        if (!corpusPaper || corpus?.projectId !== project.id || corpusPaper.paperId !== input.paperId || input.origin !== "AI_SUGGESTED") throw AppError.badRequest("Choose an extraction suggestion from this project source");
        Object.assign(source, { corpusPaperId: corpusPaper.id, originalSuggestion: corpusPaper.evidence });
      }
      const { clientKey, paperId, origin, sourceChunkId: _chunk, corpusPaperId: _corpus, analysisHash: _analysis, questionIds: _questions, draft: _draft, sourceScope: _scope, evidenceKind, ...rawContent } = input;
      const content = projectTypedEvidenceContent(rawContent, evidenceKind);
      const row = await tx.projectEvidenceItem.create({ data: { ...content, criteriaValues: await matrixCriteriaValues(context, content.criteriaValues), projectId: project.id, paperId, origin, clientKey, extractedById: context.actorId, sourceSnapshot: jsonSnapshot(source) } });
      await workspaceRevision(context, "EXTRACTION", row, input);
      await workspaceEvent(context, "EVIDENCE_EXTRACTED", "EXTRACTION", row.id);
      return row;
    });
  },
  async update(projectId: string, actorId: string, id: string, input: EvidenceContent & EvidenceWorkflowInput & { expectedVersion: number }) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const row = await evidenceItem(context, id); expectWorkspaceVersion(row.version, input.expectedVersion);
      const { expectedVersion: _version, questionIds: _questions, draft: _draft, sourceScope: _scope, evidenceKind, ...rawContent } = input;
      const content = projectTypedEvidenceContent(rawContent, evidenceKind);
      // The original source snapshot and origin are immutable even when the interpretation is corrected.
      const source: Record<string, unknown> = { ...row.sourceSnapshot as Record<string, unknown>, ...await workflowMetadata(context, input) };
      await invalidateSourceAssessments(context.tx, context.project.id, context.actorId, { evidenceItemId: id });
      const next = await context.tx.projectEvidenceItem.update({ where: { id }, data: { ...content, ...(content.criteriaValues !== undefined ? { criteriaValues: await matrixCriteriaValues(context, content.criteriaValues, row.criteriaValues) } : {}), sourceSnapshot: jsonSnapshot({ ...source, quoteCheckedAgainstIndexedSource: Boolean(content.quotation && typeof source.sourceText === "string" && source.sourceText.includes(content.quotation)) }), reviewState: "PENDING", reviewRationale: "", reviewedById: null, reviewedAt: null, version: { increment: 1 } } });
      await workspaceRevision(context, "EXTRACTION", next); await workspaceEvent(context, "EVIDENCE_REVISED", "EXTRACTION", id);
      return next;
    });
  },
  async review(projectId: string, actorId: string, id: string, input: { expectedVersion: number; state: "ACCEPTED" | "REJECTED"; rationale: string; sourceConfirmed?: boolean }) {
    if (input.state === "ACCEPTED" && input.sourceConfirmed !== true) throw AppError.badRequest("Confirm that you compared the extraction with its source");
    return withWorkspace(projectId, actorId, { write: true }, context => reviewEvidenceInContext(context, id, input));
  },
  async history(projectId: string, actorId: string, id: string) {
    return withWorkspace(projectId, actorId, {}, async context => { await evidenceItem(context, id); return context.tx.projectWorkspaceRevision.findMany({ where: { projectId: context.project.id, entityKind: "EXTRACTION", entityId: id }, orderBy: { version: "desc" }, take: 100 }); });
  },
};
