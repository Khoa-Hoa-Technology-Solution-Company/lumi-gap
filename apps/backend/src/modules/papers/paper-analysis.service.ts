import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { indexPaper, PAPER_INDEX_LEASE_MS, PaperIndexBusyError } from "../knowledge/knowledge.ingest.js";
import { withExtractionAi } from "../api-keys/extraction-ai.js";
import { RAG_INDEX_VERSION } from "../knowledge/knowledge.text.js";
import { LlmKeysUnavailableError, LlmQuotaError } from "../llm/gemini.client.js";
import { AiProviderHttpError } from "../user-ai/provider-http.js";

const FAILED_RETRY_MS = 24 * 60 * 60 * 1000;

export interface RunPaperAnalysisJob {
  userId?: string;
  paperIds?: string[];
  batchSize?: number;
  maxPapers?: number;
  force?: boolean;
}

export interface RunPaperAnalysisResult {
  analyzed: number;
  failed: number;
  skipped: number;
  promptVersion: string;
  /** Why the run ended before the backlog was empty: its paper or time budget ran out, or the AI provider refused. */
  stoppedBy?: "paper-budget" | "time-budget" | "provider";
  providerError?: string;
}

/**
 * An error that will hit every paper the same way: the quota of every key is used up, or the provider rejects the
 * key, endpoint or model. Going on would only mark hundreds of papers failed, so the run stops instead.
 */
export function isProviderWideError(error: unknown): boolean {
  if (error instanceof LlmQuotaError || error instanceof LlmKeysUnavailableError) return true;
  if (error instanceof AiProviderHttpError) return error.nonRetryable || [401, 403, 404].includes(error.status);
  // A Gemini SDK error (generation or embeddings) that still says 401/403 after the key pool tried every key: no key
  // can serve the call (billing, region, revoked key). Our own AppErrors carry `statusCode`, not `status`.
  const status = (error as { status?: unknown } | null)?.status;
  return !(error instanceof AppError) && (status === 401 || status === 403);
}

export async function runPaperAnalysis(job: RunPaperAnalysisJob = {}): Promise<RunPaperAnalysisResult> {
  const batchSize = Math.min(job.batchSize ?? env.PAPER_ANALYSIS_BATCH_SIZE, env.PAPER_ANALYSIS_BATCH_SIZE);
  const maxPapers = Math.min(job.maxPapers ?? env.PAPER_ANALYSIS_MAX_PAPERS_PER_RUN, env.PAPER_ANALYSIS_MAX_PAPERS_PER_RUN);
  const concurrency = Math.max(1, env.PAPER_ANALYSIS_CONCURRENCY);
  // A batch smaller than the pool would leave workers idle while the next batch is fetched.
  const fetchSize = job.paperIds?.length ? batchSize : Math.max(batchSize, concurrency * 2);
  let analyzed = 0;
  let failed = 0;
  let skipped = 0;
  let quotaError: unknown = null;
  const deadline = Date.now() + env.PAPER_ANALYSIS_MAX_RUN_MINUTES * 60_000;
  let outOfTime = false;
  // Only backlog runs have a time budget; a targeted job always finishes its papers.
  const timeUp = () => (outOfTime ||= !job.paperIds?.length && Date.now() > deadline);
  let targetedError: unknown = null;
  const seenIds = new Set<string>();

  type Candidate = Awaited<ReturnType<typeof findAnalysisCandidates>>[number];
  const analyzeOne = async (paper: Candidate) => {
    try {
      if (!paper.title.trim() || (!paper.abstractText?.trim() && !paper.pdfPath && !paper.openAccessUrl)) {
        skipped++;
        return;
      }
      // The LLM part may go to an OpenAI-compatible endpoint from the key pool; embeddings stay on Gemini.
      // Fast backlog mode reads only the abstract; a job for chosen papers (a user's request) reads the full text.
      const abstractOnly = env.PAPER_ANALYSIS_BACKLOG_SOURCE === "abstract" && !job.paperIds?.length;
      const aiAnalysis = await indexPaper(paper.id, Boolean(job.force), withExtractionAi, { abstractOnly }) as { keyTerms?: string[] };
      const mergedKeywords = mergeAiKeyTerms(
        paper.keywords.map((keyword) => ({
          keywordName: keyword.keywordName,
          detectedBy: keyword.detectedBy,
          confidence: keyword.confidence ?? undefined,
        })),
        aiAnalysis.keyTerms ?? [],
      );
      const existingCount = paper.keywords.length;
      const additions = mergedKeywords.slice(existingCount);
      if (additions.length) {
        await getPrisma().paperKeyword.createMany({
          data: additions.map((keyword, index) => ({
            paperId: paper.id,
            keywordName: keyword.keywordName ?? "",
            detectedBy: keyword.detectedBy ?? "ai",
            confidence: keyword.confidence,
            position: existingCount + index,
          })),
          skipDuplicates: true,
        });
      }
      analyzed++;
    } catch (err) {
      // Another run (or a user's targeted job) holds the paper: it is being indexed, not failing.
      if (err instanceof PaperIndexBusyError) { skipped++; return; }
      failed++;
      logger.warn({ err, paperId: publicDatabaseId(paper) }, "paper ai analysis failed");
      // Stop the run when every key's quota is exhausted; targeted jobs must fail so BullMQ retries them.
      if (isProviderWideError(err)) quotaError ??= err;
      else if (job.paperIds?.length) targetedError ??= err;
    }
  };

  while (!quotaError && !targetedError && analyzed + failed + skipped < maxPapers) {
    if (timeUp()) break;
    const remaining = maxPapers - analyzed - failed - skipped;
    const papers = await findAnalysisCandidates(Math.min(fetchSize, remaining), Boolean(job.force), seenIds, job.paperIds);
    if (papers.length === 0) break;
    papers.forEach((paper) => seenIds.add(paper.id));

    // A small pool: up to PAPER_ANALYSIS_CONCURRENCY papers are indexed at once. Per-minute 429s are retried with
    // the provider's delay inside the LLM client; a daily-quota error stops new papers from starting.
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, papers.length) }, async () => {
      while (next < papers.length && !quotaError && !targetedError && !timeUp()) {
        await analyzeOne(papers[next++]!);
      }
    }));
  }

  const processed = analyzed + failed + skipped;
  const stoppedBy = quotaError ? "provider" as const : outOfTime ? "time-budget" as const : processed >= maxPapers ? "paper-budget" as const : undefined;
  logger.info({ analyzed, failed, skipped, concurrency, stoppedBy }, "paper ai analysis run completed");
  // Targeted jobs must fail so BullMQ retries them; a backlog run just ends and the next trigger picks it up again.
  if (job.paperIds?.length && (quotaError || targetedError)) throw quotaError ?? targetedError;
  return {
    analyzed, failed, skipped, promptVersion: RAG_INDEX_VERSION,
    ...(stoppedBy ? { stoppedBy } : {}),
    ...(quotaError ? { providerError: quotaError instanceof Error ? quotaError.message : String(quotaError) } : {}),
  };
}

async function findAnalysisCandidates(limit: number, force: boolean, seenIds: Set<string>, paperIds?: string[]) {
  const prisma = getPrisma();
  const candidates = await prisma.paper.findMany({
    where: {
      dataStatus: "active",
      id: { ...(paperIds?.length ? { in: paperIds } : {}), ...(seenIds.size ? { notIn: [...seenIds] } : {}) },
      ...(force ? {} : { OR: [
        { document: { is: null } },
        { document: { is: { indexVersion: { not: RAG_INDEX_VERSION } } } },
        { document: { is: { status: "queued" } } },
        // A run that died mid-paper loses its lease and the paper is picked up again. A paper that failed (for
        // example the model found nothing to extract) waits a day, so it does not spend quota on every run.
        { document: { is: { status: "processing", updatedAt: { lt: new Date(Date.now() - PAPER_INDEX_LEASE_MS) } } } },
        { document: { is: { status: "failed", updatedAt: { lt: new Date(Date.now() - FAILED_RETRY_MS) } } } },
      ] }),
    },
    orderBy: [{ citationCount: "desc" }, { publicationYear: "desc" }],
    take: Math.max(limit * 8, limit),
  });
  const selected = candidates.filter((paper) => {
    return Boolean(paper.abstractText?.trim() || paper.pdfPath || paper.openAccessUrl);
  }).slice(0, limit);
  const keywords = await prisma.paperKeyword.findMany({
    where: { paperId: { in: selected.map((paper) => paper.id) } },
    orderBy: { position: "asc" },
  });
  return selected.map((paper) => ({
    ...paper,
    keywords: keywords.filter((keyword) => keyword.paperId === paper.id),
  }));
}

function mergeAiKeyTerms(
  existing: Array<{ keywordName?: string; detectedBy?: string; confidence?: number }>,
  keyTerms: string[],
) {
  const seen = new Set(existing.map((k) => String(k.keywordName ?? "").trim().toLowerCase()).filter(Boolean));
  const additions = keyTerms
    .map((term) => term.trim().toLowerCase())
    .filter((term) => term.length > 0 && !seen.has(term))
    .slice(0, 8)
    .map((keywordName) => ({ keywordName, detectedBy: "ai" as const, confidence: 0.7 }));
  return [...existing, ...additions];
}
