import { env } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import { vectorParameter } from "../../infrastructure/database/postgres-paper-search.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { auditService } from "../audit/audit.service.js";
import { getEmbeddingProvider } from "./embedding.factory.js";
import type { EmbeddingProvider } from "./embedding.provider.js";

export interface RunEmbeddingJob {
  /** Override env.EMBED_BATCH_SIZE for this run. */
  batchSize?: number;
  /** Override env.EMBED_MAX_PAPERS_PER_RUN for this run. */
  maxPapers?: number;
}

export interface EmbeddingRunResult {
  totalEmbedded: number;
  totalFailed: number;
  batches: number;
  /** "paper-budget": the run stopped at its paper limit, so more papers are probably waiting. Absent: none left. */
  stoppedBy?: "paper-budget";
}

export interface EmbeddingProvenance {
  embeddingModel: string;
  embeddingVersion: string;
  embeddingDimensions: number;
  embeddingUpdatedAt: Date;
}

/** Input text = title + abstract. Abstract may be missing → still embeddable. */
export function paperEmbeddingText(title: string | null, abstractText: string | null): string {
  return `${title ?? ""}\n\n${abstractText ?? ""}`.trim();
}

export function buildEmbeddingCandidateFilter(provider: EmbeddingProvider): Record<string, unknown> {
  return {
    isAiAnalyzable: true,
    dataStatus: "active",
    $or: [
      { embedding: { $exists: false } },
      { embeddingModel: { $ne: provider.modelName } },
      { embeddingVersion: { $ne: provider.modelVersion } },
      { embeddingDimensions: { $ne: provider.dimensions } },
    ],
  };
}

export function buildEmbeddingProvenance(
  provider: EmbeddingProvider,
  updatedAt = new Date(),
): EmbeddingProvenance {
  return {
    embeddingModel: provider.modelName,
    embeddingVersion: provider.modelVersion,
    embeddingDimensions: provider.dimensions,
    embeddingUpdatedAt: updatedAt,
  };
}

/**
 * Generate vector embeddings for every active, AI-analyzable paper whose
 * vector is absent or stale for the configured model/version/dimensions.
 *
 * Existing vectors without provenance remain readable, but are selected once
 * for a compatibility backfill. A paper drops out after vector + provenance are
 * written atomically.
 */
export async function runEmbedding(job: RunEmbeddingJob = {}): Promise<EmbeddingRunResult> {
  const provider = getEmbeddingProvider();
  const batchSize = job.batchSize ?? env.EMBED_BATCH_SIZE;
  const maxPapers = job.maxPapers ?? env.EMBED_MAX_PAPERS_PER_RUN;

  // Only ACTIVE papers good enough for AI, that don't have a vector yet. The
  // `dataStatus: "active"` gate keeps unreviewed user submissions (draft/pending)
  // out of the embedding quota + semantic index until an admin approves them.
  let totalEmbedded = 0;
  let totalFailed = 0;
  let batches = 0;

  await auditService.log("embedding.run.started", { details: { batchSize, maxPapers } });
  logger.info(
    {
      batchSize,
      maxPapers,
      model: provider.modelName,
      version: provider.modelVersion,
      dims: provider.dimensions,
    },
    "embedding run started",
  );

  while (totalEmbedded + totalFailed < maxPapers) {
    const candidates = await getPrisma().$queryRaw<Array<{ id: string; title: string; abstractText: string | null }>>(Prisma.sql`
      SELECT id, title, abstract_text AS "abstractText"
      FROM papers
      WHERE is_ai_analyzable = true
        AND data_status = 'active'
        AND (
          embedding IS NULL
          OR embedding_model IS DISTINCT FROM ${provider.modelName}
          OR embedding_version IS DISTINCT FROM ${provider.modelVersion}
          OR embedding_dimensions IS DISTINCT FROM ${provider.dimensions}
        )
      ORDER BY (uploaded_by_id IS NOT NULL) DESC, citation_count DESC, publication_year DESC
      LIMIT ${batchSize}
    `);

    if (candidates.length === 0) break;
    batches += 1;

    const texts = candidates.map((p) => paperEmbeddingText(p.title, p.abstractText));

    let vectors: number[][];
    try {
      vectors = await provider.embedBatch(texts);
    } catch (err) {
      // Batch failed (rate limit / network). Papers from earlier batches in this
      // run are already persisted (we store per batch). RETHROW — do not `break`
      // and return — so the worker's job actually FAILS and BullMQ retries it with
      // exponential backoff (a transient blip recovers in minutes instead of
      // waiting for the next daily cron). Returning normally marks the job COMPLETED
      // and no retry ever happens. Throwing also can't loop: it exits runEmbedding.
      totalFailed += candidates.length;
      logger.error(
        { err, batch: batches, size: candidates.length, totalEmbedded, totalFailed },
        "embedding batch failed — rethrowing for BullMQ retry",
      );
      throw err;
    }

    if (
      vectors.length !== candidates.length
      || vectors.some((vector) => vector.length !== provider.dimensions)
    ) {
      throw new Error(
        `Embedding batch shape mismatch: expected ${candidates.length} vectors of ${provider.dimensions} dimensions`,
      );
    }

    const provenance = buildEmbeddingProvenance(provider);
    await Promise.all(
      candidates.map((paper, index) => getPrisma().$executeRaw(Prisma.sql`
        UPDATE papers
        SET embedding = CAST(${vectorParameter(vectors[index]!)} AS vector),
            embedding_model = ${provenance.embeddingModel},
            embedding_version = ${provenance.embeddingVersion},
            embedding_dimensions = ${provenance.embeddingDimensions},
            embedding_updated_at = ${provenance.embeddingUpdatedAt},
            updated_at = now()
        WHERE id = CAST(${paper.id} AS uuid)
          AND is_ai_analyzable = true
          AND data_status = 'active'
      `)),
    );
    totalEmbedded += candidates.length;
    logger.info({ batch: batches, embedded: totalEmbedded }, "embedding batch stored");
  }

  await auditService.log("embedding.run.completed", {
    details: { totalEmbedded, totalFailed, batches },
  });
  logger.info({ totalEmbedded, totalFailed, batches }, "embedding run completed");

  return { totalEmbedded, totalFailed, batches, ...(totalEmbedded + totalFailed >= maxPapers ? { stoppedBy: "paper-budget" as const } : {}) };
}
