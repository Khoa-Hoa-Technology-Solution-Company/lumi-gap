/**
 * Chooses the starting papers of a research brief on OpenAlex and imports them
 * (spec 2026-12-22-brief-seed-papers-from-openalex-design §4).
 *
 * Runs in the ai-jobs worker: the request that creates the brief only queues it. Without OpenAlex it falls back to the
 * topic's papers already in the corpus, never to papers of another topic; with none of those the brief is "failed" and
 * the user can try again.
 */
import type {
  ResearchBriefQuestion,
  ResearchBriefSeedFallbackReason,
  ResearchBriefSeedRole,
  ResearchBriefSelectedQuestion,
  ResearchBriefSourceSnapshot,
  TrendForecastResearchKind,
} from "@trend/shared-types";
import { env } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import { cache } from "../../infrastructure/cache.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { aiJobsQueue, hasLiveJob } from "../../infrastructure/queue.js";
import { fetchOpenAlexPage, OpenAlexRequestError } from "../api-sync/providers/openalex.client.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { isOpenAlexBudgetAvailable } from "../trends/trend.openalex-client.js";
import { importBriefWorks, isRecordOf, localRecords, openAlexProviderId, queueBriefPaperEmbeddings } from "./research-brief-import.js";
import { storedSeedSource, type StoredSeedSource } from "./research-brief.mapping.js";
import { papersByPublicIds, primaryTopicSeedPaperIds } from "./research-brief-papers.js";
import {
  MAX_BRIEF_PAPERS,
  MAX_SEED_PAPERS,
  rankSeeds,
  SEED_CANDIDATES_PER_QUERY,
  SEED_RULES_VERSION,
  seedLensFilter,
  seedLenses,
  seedTopicFilter,
  seedWindow,
  toSeedCandidates,
  type RankedSeed,
} from "./research-brief-seeds.rules.js";

export const RESEARCH_BRIEF_SEEDS_JOB = "research-brief-seeds";

/** requestedAt names the request: a job from an earlier one can no longer claim or write the brief. */
export interface ResearchBriefSeedsJob { briefId: string; requestedAt: string }

const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

const STUCK_AFTER_MS = 5 * 60_000;

const jobId = (briefId: string, requestedAt: Date) => `brief-seeds-${briefId}-${requestedAt.getTime()}`;
const IN_FLIGHT = ["queued", "running"];

/** Queues the selection for a brief already marked queued at requestedAt; a failure marks it failed and is rethrown. */
export async function enqueueSeedSelection(briefId: string, requestedAt: Date): Promise<void> {
  try {
    const data: ResearchBriefSeedsJob = { briefId, requestedAt: requestedAt.toISOString() };
    // Nothing is charged and no LLM is called, so the job is safe to repeat; the queue's own default is one attempt.
    await aiJobsQueue.add(RESEARCH_BRIEF_SEEDS_JOB, data, { jobId: jobId(briefId, requestedAt), attempts: 3, backoff: { type: "exponential", delay: 2000 } });
  } catch (error) {
    await failSeeds({ briefId, requestedAt: requestedAt.toISOString() });
    throw error;
  }
}

/** Ends an unfinished selection. The papers the brief had stay. */
async function failSeeds(job: ResearchBriefSeedsJob): Promise<void> {
  await getPrisma().researchBrief.updateMany({
    where: { id: job.briefId, seedsStatus: { in: IN_FLIGHT }, seedsRequestedAt: new Date(job.requestedAt) },
    data: { seedsStatus: "failed" },
  });
}

interface Selection { ranked: RankedSeed[]; eligiblePapers: number }

/** The ranked papers for a topic and lens: from the cache, or two (one lens) or four (all lenses) OpenAlex requests. */
async function selectOnOpenAlex(topicId: string, directionKind: TrendForecastResearchKind | null, decisionYear: number): Promise<Selection & { works: OpenAlexWork[] }> {
  const key = `brief:seeds:${SEED_RULES_VERSION}:${topicId}:${directionKind ?? "all"}:${decisionYear}`;
  const cached = await cache.get<Selection>(key);
  if (cached) return { ...cached, works: [] };

  const window = seedWindow(decisionYear);
  const search = (filterExpression: string, sort?: string) => fetchOpenAlexPage({ filterExpression, sort, cursor: "*", perPage: SEED_CANDIDATES_PER_QUERY });
  const kinds = seedLenses(directionKind);
  const [representative, ...lenses] = await Promise.all([
    search(seedTopicFilter(topicId, window), "cited_by_count:desc"),
    ...kinds.map((kind) => search(seedLensFilter(topicId, window, kind))),
  ]);
  const ranked = rankSeeds(directionKind, toSeedCandidates(representative!.results), lenses.map((page, index) => ({ kind: kinds[index]!, candidates: toSeedCandidates(page.results) })));
  const selection: Selection = { ranked, eligiblePapers: representative!.total };
  if (ranked.length) await cache.set(key, selection, CACHE_TTL_SECONDS);
  return { ...selection, works: [representative!, ...lenses].flatMap((page) => page.results) };
}

const bareId = (work: OpenAlexWork) => (work.id ?? "").replace("https://openalex.org/", "");

interface ChosenSeed { paperId: string; chosenAs: ResearchBriefSeedRole | null }

/**
 * Turns ranked OpenAlex papers into up to five local ones, moving on to the next in rank when one cannot be used.
 * A paper the corpus holds is reused as it is. One that was rejected or is still a draft is skipped, never imported
 * again: an import recomputes data_status and would bring it back.
 */
async function localSeeds(selection: Selection & { works: OpenAlexWork[] }, topicName: string): Promise<ChosenSeed[]> {
  const { ranked } = selection;
  const rows = await localRecords(ranked);
  const localOf = (paper: RankedSeed) => rows.filter((row) => isRecordOf(row, paper));
  const usable = ranked.filter((paper) => localOf(paper).every((row) => row.dataStatus === "active"));
  // An active record without a usable abstract (a forum citation) cannot ground a question; importing it fills the abstract.
  const reusable = (paper: RankedSeed) => localOf(paper).find((row) => row.isAiAnalyzable)?.id;

  const works = new Map(selection.works.map((work) => [bareId(work), work]));
  const chosen: ChosenSeed[] = [];
  let providerId: string | null | undefined;
  let inserted = 0;
  for (let next = 0; next < usable.length && chosen.length < MAX_SEED_PAPERS;) {
    const batch = usable.slice(next, next + MAX_SEED_PAPERS - chosen.length);
    next += batch.length;
    const toImport = batch.filter((paper) => !reusable(paper));
    const imported = new Map<string, string>();
    if (toImport.length && providerId === undefined) providerId = await openAlexProviderId();
    if (toImport.length && providerId) {
      const missing = toImport.map((paper) => paper.openalexId).filter((id) => !works.has(id));
      if (missing.length) {
        const page = await fetchOpenAlexPage({ filterExpression: `openalex_id:${missing.join("|")}`, cursor: "*", perPage: missing.length });
        for (const work of page.results) works.set(bareId(work), work);
      }
      const result = await importBriefWorks(toImport.flatMap((paper) => works.get(paper.openalexId) ?? []), providerId, topicName);
      inserted += result.insertedCount;
      for (const record of result.records) if (record.paper.dataStatus === "active" && record.paper.isAiAnalyzable) imported.set(bareId(record.work), String(record.paper.id));
    }
    for (const paper of batch) {
      const paperId = reusable(paper) ?? imported.get(paper.openalexId);
      if (paperId && !chosen.some((seed) => seed.paperId === paperId)) chosen.push({ paperId, chosenAs: paper.lens ?? "topic" });
    }
  }
  if (inserted) await queueBriefPaperEmbeddings();
  return chosen;
}

type SeedBriefRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getPrisma>["researchBrief"]["findUnique"]>>>;

/** Papers a new selection must not drop: those a question cites and those the user added, most important first. */
async function papersToKeep(row: SeedBriefRow, source: StoredSeedSource | null): Promise<string[]> {
  const selected = row.selectedQuestion as Partial<ResearchBriefSelectedQuestion> | null;
  const questions = Array.isArray(row.questions) ? (row.questions as unknown as ResearchBriefQuestion[]) : [];
  const cited = async (ids: readonly string[]) => (await papersByPublicIds(ids)).map((paper) => paper.id);
  return [
    ...(await cited(selected?.paperIds ?? [])),
    ...(source?.addedPaperIds ?? []),
    ...(await cited(questions.flatMap((question) => question.paperIds ?? []))),
  ];
}

async function selectSeeds(row: SeedBriefRow, lastAttempt: boolean): Promise<{ seeds: ChosenSeed[]; source: StoredSeedSource } | null> {
  const directionKind = (row.directionKind as TrendForecastResearchKind | null) ?? null;
  const decisionYear = (row.sourceSnapshot as Partial<ResearchBriefSourceSnapshot> | null)?.decisionYear ?? new Date().getUTCFullYear();
  const window = seedWindow(decisionYear);
  const source = (values: Partial<StoredSeedSource>): StoredSeedSource => ({
    origin: "openalex", eligiblePapers: null, yearFrom: window.yearFrom, yearTo: window.yearTo, fallbackReason: null,
    rulesVersion: SEED_RULES_VERSION, selectedAt: new Date().toISOString(), chosenAs: {}, addedPaperIds: [], ...values,
  });

  let fallbackReason: ResearchBriefSeedFallbackReason;
  if (!env.BRIEF_SEEDS_FROM_OPENALEX) fallbackReason = "disabled";
  else if (!isOpenAlexBudgetAvailable()) fallbackReason = "openalex_budget_exhausted";
  else {
    try {
      const selection = await selectOnOpenAlex(row.topicId, directionKind, decisionYear);
      const seeds = await localSeeds(selection, row.topicName);
      if (seeds.length) return { seeds, source: source({ eligiblePapers: selection.eligiblePapers }) };
      fallbackReason = "no_match";
    } catch (error) {
      if (!(error instanceof OpenAlexRequestError) || (error.retryable && !lastAttempt)) throw error;
      logger.warn({ err: error, briefId: row.id, topicId: row.topicId }, "OpenAlex could not choose the research brief's papers");
      fallbackReason = error.status === 429 ? "openalex_budget_exhausted" : "openalex_unavailable";
    }
  }

  // An outage must not replace papers chosen on OpenAlex or by the user with whatever the corpus holds.
  const current = storedSeedSource(row.seedSource);
  if (row.seedPaperIds.length && (current?.origin === "openalex" || current?.origin === "user")) return null;
  const local = await primaryTopicSeedPaperIds(row.topicId, decisionYear);
  if (!local.length) return null;
  return { seeds: local.map((paperId) => ({ paperId, chosenAs: null })), source: source({ origin: "corpus", fallbackReason, rulesVersion: null }) };
}

export const researchBriefSeedsJob = {
  /** Worker entry. Throws while a retry may help; the worker calls `fail` after the last attempt. */
  async process(job: ResearchBriefSeedsJob, options: { lastAttempt: boolean }): Promise<void> {
    const prisma = getPrisma();
    const mine = { id: job.briefId, seedsRequestedAt: new Date(job.requestedAt) };
    // "running" is claimed again on a retry or after a crashed worker; requestedAt keeps other requests out.
    const claim = await prisma.researchBrief.updateMany({ where: { ...mine, seedsStatus: { in: IN_FLIGHT } }, data: { seedsStatus: "running" } });
    if (claim.count === 0) return;
    const row = await prisma.researchBrief.findUnique({ where: { id: job.briefId } });
    if (!row) return;
    const found = row.status === "DRAFT" ? await selectSeeds(row, options.lastAttempt) : null;
    if (!found) return failSeeds(job);

    const previous = storedSeedSource(row.seedSource);
    const fresh = found.seeds.map((seed) => seed.paperId);
    const seedPaperIds = [...new Set([...fresh, ...(await papersToKeep(row, previous))])].slice(0, MAX_BRIEF_PAPERS);
    const kept = new Set(seedPaperIds);
    const chosenAs = Object.fromEntries([
      ...Object.entries(previous?.chosenAs ?? {}).filter(([paperId]) => kept.has(paperId) && !fresh.includes(paperId)),
      ...found.seeds.flatMap((seed) => (seed.chosenAs ? [[seed.paperId, seed.chosenAs] as const] : [])),
    ]);
    const source: StoredSeedSource = { ...found.source, chosenAs, addedPaperIds: (previous?.addedPaperIds ?? []).filter((paperId) => kept.has(paperId)) };
    // Written only while this request still owns a draft: a user who picked papers or started the project meanwhile wins.
    const done = await prisma.researchBrief.updateMany({
      where: { ...mine, status: "DRAFT", seedsStatus: "running" },
      data: { seedPaperIds, seedSource: source as unknown as Prisma.InputJsonValue, seedsStatus: "ready" },
    });
    if (done.count === 0) return failSeeds(job);
    logger.info({ briefId: job.briefId, topicId: row.topicId, origin: source.origin, papers: fresh.length, lensPapers: found.seeds.filter((seed) => seed.chosenAs && seed.chosenAs !== "topic").length }, "research brief papers ready");
  },

  fail: failSeeds,

  /** Selections whose job was lost (worker or Redis restarted), so the user can ask again. */
  async sweepStuck(): Promise<void> {
    const stuck = await getPrisma().researchBrief.findMany({
      where: { seedsStatus: { in: IN_FLIGHT }, seedsRequestedAt: { lt: new Date(Date.now() - STUCK_AFTER_MS) } },
      select: { id: true, seedsRequestedAt: true },
    });
    let swept = 0;
    for (const { id, seedsRequestedAt } of stuck) {
      if (!seedsRequestedAt || await hasLiveJob(aiJobsQueue, jobId(id, seedsRequestedAt))) continue;
      await failSeeds({ briefId: id, requestedAt: seedsRequestedAt.toISOString() });
      swept += 1;
    }
    if (swept) logger.warn({ swept }, "swept stuck research brief paper selections");
  },
};
