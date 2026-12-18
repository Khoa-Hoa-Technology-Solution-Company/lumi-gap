import { createHash } from "node:crypto";
import type { AutoExtractionStatus, ExtractionSuggestion, SaveProjectEvidence } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { paperAnalysisQueue } from "../../infrastructure/queue.js";
import { knowledgeService } from "../knowledge/knowledge.service.js";
import { RAG_INDEX_VERSION, sourceFingerprint } from "../knowledge/knowledge.text.js";
import { evidenceEligibility } from "./evidence-eligibility.js";
import { projectEvidenceService } from "./project-evidence.service.js";
import { withWorkspace, workspaceEvent, type WorkspaceDb } from "./workspace-access.js";

/**
 * Automatic extraction: every paper that is eligible for synthesis gets its AI extractions saved to the project
 * without the researcher having to request the analysis, open the suggestions and save them one by one.
 *
 * The job runs on the paper-analysis queue. It asks the shared index for each paper that has not been analysed yet
 * and saves the AI suggestions of each paper whose analysis is ready. Saved items stay unreviewed (origin
 * AI_SUGGESTED), so the team still verifies them against the source. While papers are still being indexed the job
 * runs again a little later, a bounded number of times.
 */
export const PROJECT_AUTO_EXTRACT_JOB = "project-auto-extract";
export const AUTO_EXTRACT_EVENT = "EVIDENCE_AUTO_EXTRACTED";
const MAX_ROUNDS = 20;
const RETRY_DELAY_MS = 45_000;
const FAILED_RETRY_MS = 24 * 60 * 60 * 1000;

export interface ProjectAutoExtractJob { projectId: string; round?: number }
export interface ProjectAutoExtractResult { created: number; pending: number }

/** Queues one automatic extraction run for a project. Never throws: extraction is a convenience, not a step that may fail a request. */
export async function scheduleProjectAutoExtraction(projectRef: string, options: { round?: number; delay?: number } = {}) {
  try {
    const projectId = await canonicalProjectId(projectRef);
    if (!projectId) return;
    await paperAnalysisQueue.add(
      PROJECT_AUTO_EXTRACT_JOB,
      { projectId, round: options.round ?? 0 } satisfies ProjectAutoExtractJob,
      { deduplication: { id: `project-auto-extract:${projectId}` }, attempts: 3, ...(options.delay ? { delay: options.delay } : {}) },
    );
  } catch (err) {
    logger.warn({ err, projectId: projectRef }, "automatic extraction could not be queued");
  }
}

/** Called once the job has finished (and released its deduplication id): runs again while papers are still being indexed. */
export async function continueProjectAutoExtraction(job: ProjectAutoExtractJob, result: ProjectAutoExtractResult | undefined) {
  const round = job.round ?? 0;
  if (!result?.pending || round + 1 >= MAX_ROUNDS) return;
  await scheduleProjectAutoExtraction(job.projectId, { round: round + 1, delay: RETRY_DELAY_MS });
}

async function canonicalProjectId(ref: string) {
  const parsed = parseDatabaseId(ref);
  if (!parsed) return null;
  if (parsed.kind === "uuid") return parsed.value;
  const row = await getPrisma().project.findUnique({ where: { legacyMongoId: parsed.value }, select: { id: true } });
  return row?.id ?? null;
}

type PaperRow = { id: string; title: string; abstractText: string | null; pdfPath: string | null; openAccessUrl: string | null; uploadedAt: Date | null; dataStatus: string; aiAnalysis: unknown };
type DocumentRow = { paperId: string; status: string; indexVersion: number | string | null; sourceHash: string; updatedAt: Date };

function hasAnalyzableSource(paper: Pick<PaperRow, "title" | "abstractText" | "pdfPath" | "openAccessUrl">) {
  return Boolean(paper.title.trim() && (paper.abstractText?.trim() || paper.pdfPath || paper.openAccessUrl));
}

function documentIsCurrent(paper: PaperRow, document: DocumentRow | undefined) {
  return document?.status === "ready" && document.indexVersion === RAG_INDEX_VERSION && document.sourceHash === sourceFingerprint(paper);
}

/** Idempotency key of the project activity that records one paper analysis as extracted. */
export function autoExtractMarker(paperId: string, aiAnalysis: unknown) {
  return `${AUTO_EXTRACT_EVENT}:${paperId}:${analysisHashOf(aiAnalysis).slice(0, 32)}`;
}

/** What the workspace shows for an eligible paper that has no extraction yet. `done` holds the recorded markers. */
export function autoExtractionStatus(paper: PaperRow, document: DocumentRow | undefined, done: ReadonlySet<string | null>): AutoExtractionStatus {
  if (paper.dataStatus !== "active" || !hasAnalyzableSource(paper)) return "UNAVAILABLE";
  // Analysed and already processed, yet nothing was saved: the analysis had nothing to extract.
  if (documentIsCurrent(paper, document)) return paper.aiAnalysis && !done.has(autoExtractMarker(paper.id, paper.aiAnalysis)) ? "RUNNING" : "UNAVAILABLE";
  if (document?.status === "failed" && document.sourceHash === sourceFingerprint(paper)) return "FAILED";
  return "RUNNING";
}

export function analysisHashOf(aiAnalysis: unknown) {
  return createHash("sha256").update(JSON.stringify(aiAnalysis)).digest("hex");
}

/** A stable UUID for one suggestion, so a retried run reuses the same client key instead of saving the item twice. */
function stableUuid(seed: string) {
  const hex = createHash("sha256").update(seed).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const normalizeClaim = (value: string) => value.toLocaleLowerCase().replace(/\s+/g, " ").trim();

function isAccessError(error: unknown) {
  return error instanceof AppError && [401, 403, 404].includes(error.statusCode);
}

export async function runProjectAutoExtraction(job: ProjectAutoExtractJob): Promise<ProjectAutoExtractResult> {
  const db = getPrisma();
  const project = await db.project.findUnique({ where: { id: job.projectId }, select: { id: true, ownerId: true, deletedAt: true, status: true } });
  if (!project || project.deletedAt || ["ARCHIVED", "COMPLETED"].includes(project.status)) return { created: 0, pending: 0 };

  const eligibility = await evidenceEligibility(db as unknown as WorkspaceDb, project.id);
  const eligibleIds = [...eligibility].filter(([, access]) => access.eligible).map(([id]) => id);
  if (!eligibleIds.length) return { created: 0, pending: 0 };

  const [links, papers, documents, markers] = await Promise.all([
    db.projectPaper.findMany({ where: { projectId: project.id, paperId: { in: eligibleIds } }, select: { paperId: true, addedById: true } }),
    db.paper.findMany({ where: { id: { in: eligibleIds } }, select: { id: true, title: true, abstractText: true, pdfPath: true, openAccessUrl: true, uploadedAt: true, dataStatus: true, aiAnalysis: true } }),
    db.paperDocument.findMany({ where: { paperId: { in: eligibleIds } }, select: { paperId: true, status: true, indexVersion: true, sourceHash: true, updatedAt: true } }),
    db.projectActivity.findMany({ where: { projectId: project.id, type: AUTO_EXTRACT_EVENT }, select: { idempotencyKey: true } }),
  ]);
  const paperById = new Map(papers.map(paper => [paper.id, paper as PaperRow]));
  const documentByPaper = new Map(documents.map(document => [document.paperId, document as DocumentRow]));
  const done = new Set(markers.map(marker => marker.idempotencyKey));

  let created = 0;
  let pending = 0;
  for (const link of links) {
    const paper = paperById.get(link.paperId);
    if (!paper || paper.dataStatus !== "active" || !hasAnalyzableSource(paper)) continue;
    const actors = [...new Set([link.addedById, project.ownerId].filter((id): id is string => Boolean(id)))];
    const document = documentByPaper.get(paper.id);

    if (!documentIsCurrent(paper, document)) {
      // A paper the model could not analyse waits a day instead of being retried on every run.
      if (document?.status === "failed" && document.sourceHash === sourceFingerprint(paper) && document.updatedAt.getTime() > Date.now() - FAILED_RETRY_MS) continue;
      try {
        await knowledgeService.requestIndex(paper.id, false, actors[0]);
        pending++;
      } catch (err) {
        logger.warn({ err, projectId: project.id, paperId: paper.id }, "automatic extraction could not request the paper analysis");
      }
      continue;
    }
    if (!paper.aiAnalysis) continue;

    const analysisHash = analysisHashOf(paper.aiAnalysis);
    const marker = autoExtractMarker(paper.id, paper.aiAnalysis);
    if (done.has(marker)) continue;

    for (const actor of actors) {
      try {
        created += await saveSuggestions(project.id, paper.id, actor, analysisHash, marker);
        break;
      } catch (err) {
        // The person who added the paper may have left the project; the owner saves the extractions instead.
        if (isAccessError(err)) continue;
        logger.warn({ err, projectId: project.id, paperId: paper.id }, "automatic extraction failed for a paper");
        break;
      }
    }
  }
  logger.info({ projectId: project.id, created, pending, round: job.round ?? 0 }, "automatic extraction run completed");
  return { created, pending };
}

async function saveSuggestions(projectId: string, paperId: string, actorId: string, analysisHash: string, marker: string) {
  const suggestions = await projectEvidenceService.suggestions(projectId, actorId, paperId);
  const existing = await getPrisma().projectEvidenceItem.findMany({ where: { projectId, paperId }, select: { claim: true } });
  const known = new Set(existing.map(row => normalizeClaim(row.claim)));
  let created = 0;
  for (const [index, suggestion] of suggestions.entries()) {
    if (suggestion.analysisHash && suggestion.analysisHash !== analysisHash) continue;
    const claim = normalizeClaim(suggestion.content.claim);
    if (!claim || known.has(claim)) continue;
    const input = toEvidenceInput(suggestion, stableUuid(`${marker}:${actorId}:${index}`));
    try {
      await projectEvidenceService.create(projectId, actorId, input);
    } catch (err) {
      if (isAccessError(err) || !input.sourceChunkId) throw err;
      // The passage anchor did not match the indexed chunk word for word: keep the extraction without the anchor.
      const { sourceChunkId: _chunk, ...withoutAnchor } = input;
      await projectEvidenceService.create(projectId, actorId, { ...withoutAnchor, quotation: "", locator: "" });
    }
    known.add(claim);
    created++;
  }
  await withWorkspace(projectId, actorId, { write: true }, context =>
    workspaceEvent(context, AUTO_EXTRACT_EVENT, "PAPER", paperId, { analysisHash, created }, marker),
  ).catch(err => {
    // Another run already recorded this paper.
    if ((err as { code?: string }).code !== "P2002") throw err;
  });
  return created;
}

function toEvidenceInput(suggestion: ExtractionSuggestion, clientKey: string): SaveProjectEvidence {
  return {
    ...suggestion.content,
    paperId: suggestion.paperId,
    origin: "AI_SUGGESTED",
    clientKey,
    ...(suggestion.analysisHash ? { analysisHash: suggestion.analysisHash } : {}),
    ...(suggestion.corpusPaperId ? { corpusPaperId: suggestion.corpusPaperId } : {}),
    ...(suggestion.sourceChunkId ? { sourceChunkId: suggestion.sourceChunkId } : {}),
    ...(suggestion.evidenceKind ? { evidenceKind: suggestion.evidenceKind } : {}),
    ...(suggestion.sourceScope ? { sourceScope: suggestion.sourceScope } : {}),
  };
}
