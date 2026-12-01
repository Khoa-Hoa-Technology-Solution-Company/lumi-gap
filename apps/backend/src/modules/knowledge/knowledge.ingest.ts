import { aiModel } from "../user-ai/user-ai.runtime.js";
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { isUsableSearchVector } from "../../infrastructure/database/postgres-paper-search.js";
import { getEmbeddingProvider } from "../embeddings/embedding.factory.js";
import { cachedGenerateJSON } from "../llm/llm.run.js";
import { sanitizeForPrompt, UNTRUSTED_DATA_PREAMBLE } from "../llm/grounding.js";
import { logger } from "../../infrastructure/logger.js";
import { isEmptyPaperAnalysis, sanitizePaperAnalysis, withAnalysisMetadata, type PaperAnalysisContent } from "../papers/paper-ai-analysis.js";
import { UnusableExtractionOutputError } from "../api-keys/extraction-ai.js";
import { chunkPages, digest, normalizeText, RAG_INDEX_VERSION, RELATION_KINDS, sourceFingerprint, validateRelations } from "./knowledge.text.js";
import { loadPaperSource } from "./knowledge.source.js";
import type { GroundedRelation } from "./knowledge.types.js";

const PASSAGE_BATCH_SIZE = 8;
const ANALYSIS_PROMPT_VERSION = `${RAG_INDEX_VERSION}-questions-v3`;

/**
 * How long a "processing" paper belongs to the run that claimed it. The run renews it after every passage batch, so
 * only a run that died (worker restart, crash) lets it lapse; then another run may take the paper over.
 */
export const PAPER_INDEX_LEASE_MS = 15 * 60 * 1000;

/** Another run holds this paper right now: not a failure, the paper is simply skipped by this run. */
export class PaperIndexBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaperIndexBusyError";
  }
}

export async function indexPaper(
  paperId: string,
  force = false,
  runExtraction: <T>(operation: () => Promise<T>) => Promise<T> = (operation) => operation(),
  options: { abstractOnly?: boolean } = {},
) {
  const prisma = getPrisma();
  const paper = await prisma.paper.findUniqueOrThrow({ where: { id: paperId } });
  if (paper.dataStatus !== "active") throw new Error("Only approved active papers can be indexed in the shared corpus");
  const sourceHash = sourceFingerprint(paper);
  const existing = await prisma.paperDocument.findUnique({ where: { paperId } });
  if (!force && existing?.status === "ready" && existing.sourceHash === sourceHash && existing.indexVersion === RAG_INDEX_VERSION) return paper.aiAnalysis;
  const indexingToken = randomUUID();
  const document = await prisma.$transaction(async (tx) => {
    const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtextextended(${`rag:${paperId}`}, 0)) AS locked`;
    if (!locks[0]?.locked) throw new PaperIndexBusyError("Paper indexing is already being claimed");
    const latest = await tx.paperDocument.findUnique({ where: { paperId } });
    if (latest?.status === "processing" && latest.updatedAt.getTime() > Date.now() - PAPER_INDEX_LEASE_MS) throw new PaperIndexBusyError("Paper indexing is already running");
    return tx.paperDocument.upsert({
      where: { paperId }, create: { paperId, sourceHash, indexingToken, status: "processing" },
      update: { sourceHash, indexingToken, status: "processing", errorMessage: null },
    });
  });
  const renewLease = async () => {
    const heartbeat = await prisma.paperDocument.updateMany({ where: { id: document.id, indexingToken, status: "processing" }, data: { updatedAt: new Date() } });
    if (!heartbeat.count) throw new Error("Paper index lease was superseded by a source update or another job");
  };
  try {
    const source = await loadPaperSource(paper, options);
    const chunks = chunkPages(source.pages, env.RAG_CHUNK_CHARS, env.RAG_MAX_CHUNKS);
    const contentHash = digest(JSON.stringify(chunks.map((chunk) => [chunk.pageNumber, chunk.text])));
    const provider = getEmbeddingProvider("KNOWLEDGE_EMBED");
    if (provider.dimensions !== 768) throw new Error("RAG requires a 768-dimensional embedding provider");
    const batches = Array.from({ length: Math.ceil(chunks.length / PASSAGE_BATCH_SIZE) }, (_, index) => chunks.slice(index * PASSAGE_BATCH_SIZE, (index + 1) * PASSAGE_BATCH_SIZE));
    const { analysis, relations } = await runExtraction(async () => {
      const results = await mapWithConcurrency(batches, env.PAPER_ANALYSIS_PASSAGE_CONCURRENCY, async (batch) => {
        await renewLease();
        return cachedGenerateJSON<{ analysis: PaperAnalysisContent; relations: GroundedRelation[] }>({
          task: "extract", promptVersion: ANALYSIS_PROMPT_VERSION,
          keyParts: { paperId, contentHash, positions: batch.map((chunk) => chunk.position) },
          model: aiModel(),
          prompt: [
            `Paper title: ${sanitizeForPrompt(paper.title)}`,
            `Source coverage: ${source.sourceKind}`,
            "Extract summary, researchQuestions[], methods, dataset, findings[], limitations[], contributions[], futureWork[], keyTerms[] from ONLY the passages. Research questions must be explicitly stated by the source, never inferred. Missing scalars=null, missing lists=[].",
            "Extract what this paper actually did or found. A bibliography or reference entry alone does not support any analysis field or relation. If the passages contain only references, leave all analysis fields empty and return no relations.",
            `Return JSON {analysis: {...}, relations: [{kind, name, quote, chunkPosition}]}. Allowed kinds: ${RELATION_KINDS.join(", ")}.`,
            "Every relation must have an exact verbatim quote (12-1000 characters) from its chunk. Do not infer results, missing experiments, or future work. Entity name is a concise label for the quoted fact. Max 24 relations.",
            ...batch.map((chunk) => `<<<PASSAGE_${chunk.position} page=${chunk.pageNumber ?? "abstract"}>>>\n${sanitizeForPrompt(chunk.text)}\n<<<END_PASSAGE_${chunk.position}>>>`),
          ].join("\n\n"),
          validate: (raw) => {
            if (!raw || typeof raw !== "object") throw new UnusableExtractionOutputError("Invalid knowledge extraction output");
            const output = raw as { analysis?: unknown; relations?: unknown };
            // Some models put the fields at the top level instead of under `analysis`.
            const analysis = sanitizePaperAnalysis(output.analysis ?? output);
            const relations = isEmptyPaperAnalysis(analysis) ? [] : validateRelations(output.relations, batch);
            return { analysis, relations };
          },
          shouldCache: ({ analysis }) => !isEmptyPaperAnalysis(analysis),
          options: { system: `Extract grounded scientific knowledge. ${UNTRUSTED_DATA_PREAMBLE}`, temperature: 0, maxOutputTokens: Math.max(env.PAPER_ANALYSIS_MAX_OUTPUT_TOKENS, 4096) },
        });
      });
      // Results keep the passage order, so the merged analysis does not depend on which batch finished first.
      const relations = results.flatMap((result) => result.relations);
      const analysis = mergeAnalyses(results.map((result) => result.analysis));
      if (isEmptyPaperAnalysis(analysis)) {
        logger.warn({ paperId, chunkCount: chunks.length, model: aiModel() }, "knowledge extraction found no usable fields across the paper");
        throw new UnusableExtractionOutputError("Knowledge extraction returned no content");
      }
      return { analysis, relations };
    });

    // Embedded only after a usable extraction, so a failed paper costs no embedding quota; batches run side by side.
    const vectors: number[][] = (await mapWithConcurrency(batches, env.PAPER_ANALYSIS_PASSAGE_CONCURRENCY, async (batch) => {
      await renewLease();
      const embedded = await provider.embedBatch(batch.map((chunk) => chunk.text));
      if (embedded.length !== batch.length || embedded.some((vector) => !isUsableSearchVector(vector))) throw new Error("Invalid passage embeddings");
      return embedded;
    })).flat();
    const aiAnalysis = { ...withAnalysisMetadata(analysis), sourceKind: source.sourceKind, contentHash, analysisPromptVersion: ANALYSIS_PROMPT_VERSION, warnings: source.warnings };
    await prisma.$transaction(async (tx) => {
      // Lock the paper before comparing, so edits cannot race publication of an old index.
      await tx.$queryRaw`SELECT id FROM papers WHERE id = ${paperId}::uuid FOR UPDATE`;
      const current = await tx.paper.findUniqueOrThrow({ where: { id: paperId } });
      if (current.dataStatus !== "active" || sourceFingerprint(current) !== sourceHash) throw new Error("Paper source changed during indexing; retry with the current source");
      const lease = await tx.paperDocument.findUniqueOrThrow({ where: { id: document.id } });
      if (lease.indexingToken !== indexingToken) throw new Error("Paper index lease was superseded");
      await tx.paperChunk.deleteMany({ where: { documentId: document.id } });
      for (const chunk of chunks) {
        const id = randomUUID();
        const vector = `[${vectors[chunk.position]!.join(",")}]`;
        await tx.$executeRaw`INSERT INTO paper_chunks (id, document_id, position, page_number, text, content_hash, embedding)
          VALUES (${id}::uuid, ${document.id}::uuid, ${chunk.position}, ${chunk.pageNumber}, ${chunk.text}, ${chunk.contentHash}, ${vector}::vector)`;
        for (const relation of relations.filter((row) => row.chunkPosition === chunk.position)) {
          const normalizedName = normalizeText(relation.name).toLowerCase();
          const entity = await tx.knowledgeEntity.upsert({ where: { kind_normalizedName: { kind: relation.kind, normalizedName } }, create: { kind: relation.kind, normalizedName, name: relation.name }, update: {} });
          await tx.knowledgeRelation.create({ data: { chunkId: id, entityId: entity.id, kind: relation.kind, quote: relation.quote } });
        }
      }
      await tx.paper.update({ where: { id: paperId }, data: { aiAnalysis: aiAnalysis as never } });
      await tx.paperDocument.update({ where: { id: document.id }, data: { status: "ready", indexingToken: null, sourceKind: source.sourceKind, contentHash, sourceHash, indexVersion: RAG_INDEX_VERSION, pageCount: source.pageCount, warnings: source.warnings, indexedAt: new Date(), errorMessage: null } });
    }, { timeout: 60000 });
    return aiAnalysis;
  } catch (error) {
    await prisma.paperDocument.updateMany({ where: { id: document.id, sourceHash, indexingToken }, data: { status: "failed", indexingToken: null, errorMessage: error instanceof Error ? error.message.slice(0, 500) : "Indexing failed" } });
    throw error;
  }
}

export function mergeAnalyses(items: PaperAnalysisContent[]): PaperAnalysisContent {
  const list = (key: "researchQuestions" | "findings" | "limitations" | "contributions" | "futureWork" | "keyTerms") => [...new Set(items.flatMap((item) => item[key] ?? []))].slice(0, 32);
  const scalar = (key: "summary" | "methods" | "dataset") => [...new Set(items.flatMap((item) => item[key] ? [item[key]!] : []))].join("; ").slice(0, 4000) || null;
  return { researchQuestions: list("researchQuestions"), summary: scalar("summary"), methods: scalar("methods"), dataset: scalar("dataset"), findings: list("findings"), limitations: list("limitations"), contributions: list("contributions"), futureWork: list("futureWork"), keyTerms: list("keyTerms") };
}

/** Runs `work` over `items` with at most `limit` in flight; results keep the input order. Stops at the first failure. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(Math.max(1, Number(limit) || 1), items.length) }, async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try { results[index] = await work(items[index]!); } catch (error) { failed = true; throw error; }
    }
  }));
  return results;
}
