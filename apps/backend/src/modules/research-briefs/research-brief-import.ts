/** Brings OpenAlex papers into the corpus for a research brief (spec 2026-12-22-brief-seed-papers-from-openalex-design §4.2). */
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { EMBEDDING_BACKLOG_JOB, embeddingQueue } from "../../infrastructure/queue.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { ingestOpenAlexWorks } from "../api-sync/sync.service.js";

export interface LocalPaperRow { id: string; openalexId: string | null; doi: string | null; dataStatus: string; isAiAnalyzable: boolean }

/** Records the corpus holds for these papers, by OpenAlex id or DOI, whatever their status. */
export async function localRecords(papers: ReadonlyArray<{ openalexId: string; doi: string | null }>): Promise<LocalPaperRow[]> {
  if (!papers.length) return [];
  const dois = papers.flatMap((paper) => (paper.doi ? [paper.doi] : []));
  return getPrisma().paper.findMany({
    where: { OR: [{ openalexId: { in: papers.map((paper) => paper.openalexId) } }, ...(dois.length ? [{ doi: { in: dois } }] : [])] },
    select: { id: true, openalexId: true, doi: true, dataStatus: true, isAiAnalyzable: true },
  });
}

export const isRecordOf = (row: LocalPaperRow, paper: { openalexId: string; doi: string | null }) => row.openalexId === paper.openalexId || (paper.doi !== null && row.doi === paper.doi);

export async function openAlexProviderId(): Promise<string | null> {
  const id = (await getPrisma().apiProvider.findUnique({ where: { providerName: "openalex" }, select: { id: true } }))?.id ?? null;
  if (!id) logger.error("openalex provider not seeded (run seed:providers); research briefs can only use papers already in the corpus");
  return id;
}

/** Imports works the corpus does not hold in usable form. Callers rule out withdrawn records first: an import would bring them back. */
export async function importBriefWorks(works: OpenAlexWork[], providerId: string, topicName: string) {
  const result = await ingestOpenAlexWorks(works, providerId, { origin: { source: "brief-seed", detail: topicName } });
  if (result.rejectedCount) logger.warn({ rejected: result.rejectedWorks.map((row) => ({ id: row.work.id, error: row.errorMessage })) }, "some research brief papers could not be imported");
  return result;
}

export async function queueBriefPaperEmbeddings(): Promise<void> {
  await embeddingQueue.add("manual-embedding", {}, EMBEDDING_BACKLOG_JOB).catch((error) => logger.warn({ err: error }, "could not queue embeddings for research brief papers"));
}
