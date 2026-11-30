import crypto from "node:crypto";
import type { PaperIngestSource } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { auditService } from "../audit/audit.service.js";
import { taxonomyBackfillService } from "../taxonomy/taxonomy-backfill.service.js";
import { fetchOpenAlexPage } from "./providers/openalex.client.js";
import { hasOpenAlexCitationMetadata, normalizeOpenAlexWork, type NormalizedPaper } from "./providers/openalex.normalizer.js";
import type { OpenAlexWork } from "./providers/openalex.types.js";
import { OPENALEX_PAPER_STATUS, isAiAnalyzableAbstract, lowQualityReason } from "../papers/paper-workflow.js";
import { computeImportedPaperScores } from "../papers/paper-data-quality.js";

/** Why a work is being imported. Stored on the paper when it is first inserted, never changed by later imports. */
export interface IngestOrigin { source: PaperIngestSource; detail?: string }
const ORIGIN_DETAIL_MAX = 300;

export interface RunSyncJob { searchText: string; yearFrom: number; maxPages: number; syncConfigId?: string }
type PaperRow = Awaited<ReturnType<typeof getPrisma>> extends never ? never : any;
type Ingested = { paper: PaperRow; work: OpenAlexWork; action: "insert" | "update" };
export type OpenAlexIngestResult = { records: Ingested[]; fetchedCount: number; insertedCount: number; updatedCount: number; rejectedCount: number; rejectedWorks: Array<{ work: OpenAlexWork; errorMessage: string }> };

export async function runSync(job: RunSyncJob): Promise<any> {
  const prisma = getPrisma(); const provider = await prisma.apiProvider.findUnique({ where: { providerName: "openalex" } }); if (!provider) throw new Error("openalex provider not seeded — run seed:providers first");
  const config = job.syncConfigId ? await prisma.apiSyncConfig.findUnique({ where: { id: job.syncConfigId } }).catch(() => null) : null;
  let run = await prisma.apiSyncRun.create({ data: { syncConfigId: config?.id, providerId: provider.id, runStatus: "running", searchText: job.searchText, startedAt: new Date() } });
  await auditService.log("sync.started", { targetTableName: "api_sync_runs", targetRecordId: run.id, details: job }); let cursor = "*";
  let failure: { error: unknown } | undefined;
  try { for (let page = 0; page < job.maxPages; page++) { const result = await fetchOpenAlexPage({ searchText: job.searchText, yearFrom: job.yearFrom, cursor }); const ingested = await ingestOpenAlexWorks(result.results, provider.id, { origin: { source: "free-text-sync", detail: job.searchText } }); run = await prisma.apiSyncRun.update({ where: { id: run.id }, data: { totalFetched: { increment: ingested.fetchedCount }, totalInserted: { increment: ingested.insertedCount }, totalUpdated: { increment: ingested.updatedCount }, totalDuplicates: { increment: ingested.updatedCount } } }); if (!result.nextCursor || !result.results.length) break; cursor = result.nextCursor; } run = await prisma.apiSyncRun.update({ where: { id: run.id }, data: { runStatus: "succeeded", finishedAt: new Date() } }); } catch (error) { run = await prisma.apiSyncRun.update({ where: { id: run.id }, data: { runStatus: "failed", errorMessage: error instanceof Error ? error.message : String(error), finishedAt: new Date() } }); logger.error({ error, runId: run.id }, "sync run failed"); failure = { error }; }
  await auditService.log("sync.completed", { targetTableName: "api_sync_runs", targetRecordId: run.id, details: { runStatus: run.runStatus, totalFetched: run.totalFetched, totalInserted: run.totalInserted, totalUpdated: run.totalUpdated } });
  if (failure) throw failure.error; // surface the failure so BullMQ retries the job and no analysis is enqueued
  return { ...run, _id: { toString: () => publicDatabaseId(run) } };
}

export async function ingestOpenAlexWorks(works: OpenAlexWork[], providerId: string, options: { purpose?: "citation"; origin: IngestOrigin }): Promise<OpenAlexIngestResult> {
  const records: Ingested[] = [], rejectedWorks: Array<{ work: OpenAlexWork; errorMessage: string }> = [];
  for (const work of works) { try { const normalized = normalizeOpenAlexWork(work); const result = await upsertPaper(normalized, options.origin, options.purpose); records.push({ ...result, work }); const hash = crypto.createHash("sha256").update(JSON.stringify(work)).digest("hex"); const source = await getPrisma().paperSourceRecord.findFirst({ where: { paperId: result.paper.id, providerId } }); if (source) await getPrisma().paperSourceRecord.update({ where: { id: source.id }, data: { externalRecordId: work.id ?? "", metadataHash: hash, fetchedAt: new Date() } }); else await getPrisma().paperSourceRecord.create({ data: { paperId: result.paper.id, providerId, externalRecordId: work.id ?? "", metadataHash: hash, fetchedAt: new Date() } }); } catch (error) { rejectedWorks.push({ work, errorMessage: error instanceof Error ? error.message : String(error) }); } }
  return { records, fetchedCount: works.length, insertedCount: records.filter((row) => row.action === "insert").length, updatedCount: records.filter((row) => row.action === "update").length, rejectedCount: rejectedWorks.length, rejectedWorks };
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === "";

// Best-effort: a failed link must not lose the ingested paper; the next taxonomy backfill links it.
async function linkTaxonomyBestEffort(prisma: ReturnType<typeof getPrisma>, paperId: string) {
  try { await taxonomyBackfillService.linkPaperTaxonomy(prisma, paperId); } catch (error) { logger.warn({ error, paperId }, "taxonomy link failed; left for backfill"); }
}

// A user-owned row (draft/pending request, project DOI import) only receives OpenAlex enrichment; its workflow state (status fields) and authors/keywords/topics are never touched; isAiAnalyzable is recomputed from the abstract.
async function enrichUserOwnedPaper(existing: any, normalized: NormalizedPaper): Promise<{ action: "update"; paper: any }> {
  const prisma = getPrisma(); const fillable = { abstractText: normalized.abstractText, journalName: normalized.journalName, publicationYear: normalized.publicationYear, publicationDate: normalized.publicationDate, paperKind: normalized.paperKind, language: normalized.language, openAccessStatus: normalized.openAccessStatus, openAccessUrl: normalized.openAccessUrl, licenseName: normalized.licenseName };
  const fills = Object.fromEntries(Object.entries(fillable).filter(([key, value]) => isEmpty((existing as Record<string, unknown>)[key]) && !isEmpty(value)));
  // Only fillable gaps are written, so the abstract after this update is the existing one or the OpenAlex fill.
  // isAiAnalyzable is derived from it (the one workflow-adjacent field enrichment may set); dataStatus stays untouched, so nothing is published.
  const finalAbstract = (fills.abstractText ?? existing.abstractText) as string | null | undefined;
  const data = { ...fills, isAiAnalyzable: isAiAnalyzableAbstract(finalAbstract), ...(isEmpty(existing.openalexId) && normalized.externalIds.openalexId ? { openalexId: normalized.externalIds.openalexId } : {}), citationCount: Math.max(existing.citationCount ?? 0, normalized.citationCount), fwci: normalized.fwci, citationNormalizedPercentile: normalized.citationNormalizedPercentile as never, relatedWorksCount: normalized.relatedWorksCount, referencedWorks: normalized.referencedWorks, relatedWorks: normalized.relatedWorks };
  const paper = await prisma.paper.update({ where: { id: existing.id }, data });
  await linkTaxonomyBestEffort(prisma, paper.id);
  return { action: "update", paper: { ...paper, _id: { toString: () => publicDatabaseId(paper) } } };
}

async function upsertPaper(normalized: NormalizedPaper, origin: IngestOrigin, purpose?: "citation", retried = false): Promise<{ action: "insert" | "update"; paper: any }> {
  const prisma = getPrisma(); const existing = await prisma.paper.findFirst({ where: { OR: [...(normalized.externalIds.doi ? [{ doi: normalized.externalIds.doi }] : []), ...(normalized.externalIds.openalexId ? [{ openalexId: normalized.externalIds.openalexId }] : [])] } });
  const citationMetadata = hasOpenAlexCitationMetadata(normalized);
  if (purpose === "citation") {
    if (!citationMetadata) throw new Error("The provider returned incomplete citation metadata");
    // A DOI import must never republish a draft or rejected record, including one created during lookup.
    if (existing) {
      if (existing.dataStatus !== "active") throw new Error("This paper is not available for public forum references");
      return { action: "update", paper: existing };
    }
  }
  if (existing && existing.primaryProvider !== "openalex") return enrichUserOwnedPaper(existing, normalized);
  const isAiAnalyzable = isAiAnalyzableAbstract(normalized.abstractText);
  const publicCitationMetadata = citationMetadata && (purpose === "citation" || (existing?.dataStatus === "active" && existing.isAiAnalyzable === false));
  const dataStatus = isAiAnalyzable || publicCitationMetadata ? "active" : "low-quality";
  // dataQualityScore + aiScore are derived from the stored row, so they use the final citation count (never lowered on update).
  const citationCount = existing ? Math.max(existing.citationCount, normalized.citationCount) : normalized.citationCount;
  const scores = computeImportedPaperScores({ title: normalized.title, abstractText: normalized.abstractText, doi: normalized.externalIds.doi, journalName: normalized.journalName, publicationYear: normalized.publicationYear, authorCount: normalized.authors.length, openAccessUrl: normalized.openAccessUrl, citationCount, fwci: normalized.fwci, citationNormalizedPercentile: normalized.citationNormalizedPercentile });
  const data = { rejectionReason: dataStatus === "low-quality" ? lowQualityReason(normalized.abstractText) : null, doi: normalized.externalIds.doi, openalexId: normalized.externalIds.openalexId, title: normalized.title, abstractText: normalized.abstractText, journalName: normalized.journalName, publicationYear: normalized.publicationYear, publicationDate: normalized.publicationDate, paperKind: normalized.paperKind, language: normalized.language, openAccessStatus: normalized.openAccessStatus, openAccessUrl: normalized.openAccessUrl, licenseName: normalized.licenseName, citationCount: normalized.citationCount, fwci: normalized.fwci, citationNormalizedPercentile: normalized.citationNormalizedPercentile as never, relatedWorksCount: normalized.relatedWorksCount, primaryProvider: "openalex", paperStatus: OPENALEX_PAPER_STATUS, dataStatus, isAiAnalyzable, referencedWorks: normalized.referencedWorks, relatedWorks: normalized.relatedWorks, dataQualityScore: scores.dataQualityScore, aiScore: scores.aiScore as never };
  let paper;
  // A concurrent worker may insert the same openalex_id/doi between our lookup and create (P2002): re-run the lookup once and take the update path.
  try { paper = existing ? await prisma.paper.update({ where: { id: existing.id }, data: { ...data, citationCount } }) : await prisma.paper.create({ data: { ...data, ingestSource: origin.source, ingestSourceDetail: origin.detail?.trim().slice(0, ORIGIN_DETAIL_MAX) || null } }); } catch (error) { if (!existing && !retried && (error as { code?: string })?.code === "P2002") return upsertPaper(normalized, origin, purpose, true); throw error; }
  await prisma.$transaction(async (tx) => { await Promise.all([tx.paperAuthor.deleteMany({ where: { paperId: paper.id } }), tx.paperKeyword.deleteMany({ where: { paperId: paper.id } }), tx.paperTopic.deleteMany({ where: { paperId: paper.id } })]); if (normalized.authors.length) await tx.paperAuthor.createMany({ data: normalized.authors.map((author) => ({ paperId: paper.id, displayName: author.displayName, position: author.position, isCorresponding: author.isCorresponding })) }); if (normalized.keywords.length) await tx.paperKeyword.createMany({ data: normalized.keywords.map((keyword, position) => ({ paperId: paper.id, keywordName: keyword.keywordName, detectedBy: keyword.detectedBy, confidence: keyword.confidence, position })) }); if (normalized.topics.length) await tx.paperTopic.createMany({ data: normalized.topics.map((topic, position) => ({ paperId: paper.id, ...topic, position })) }); });
  await linkTaxonomyBestEffort(prisma, paper.id);
  return { action: existing ? "update" : "insert", paper: { ...paper, _id: { toString: () => publicDatabaseId(paper) } } };
}
