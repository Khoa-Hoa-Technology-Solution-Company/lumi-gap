/** Finds the papers closest to a brief's AI questions on OpenAlex, and brings one into the corpus when the user asks (spec §4.7, §4.8). */
import type { ResearchBriefNearestPaper, ResearchBriefQuestion } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { cache, hashKey } from "../../infrastructure/cache.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { fetchOpenAlexWorkById, fetchOpenAlexWorksOnce } from "../api-sync/providers/openalex.client.js";
import { normalizeOpenAlexWork } from "../api-sync/providers/openalex.normalizer.js";
import { isAiAnalyzableAbstract } from "../papers/paper-workflow.js";
import { isOpenAlexBudgetAvailable } from "../trends/trend.openalex-client.js";
import { importBriefWorks, isRecordOf, localRecords, openAlexProviderId, queueBriefPaperEmbeddings } from "./research-brief-import.js";
import { NEAREST_RULES_VERSION, nearestFilter, nearestSearchWords, pickNearest, rankNearest } from "./research-brief-nearest.rules.js";

const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
/** For all questions together: the user is waiting for them. */
const SEARCH_TIMEOUT_MS = 10_000;
const CANDIDATES = 25;
/** Enough to fill the list after the brief's own papers are left out. */
const MAX_CACHED = 15;

async function search(words: string[], decisionYear: number, signal: AbortSignal): Promise<ResearchBriefNearestPaper[]> {
  const key = `brief:nearest:${NEAREST_RULES_VERSION}:${decisionYear}:${hashKey(words)}`;
  const cached = await cache.get<ResearchBriefNearestPaper[]>(key);
  if (cached) return cached;
  const works = await fetchOpenAlexWorksOnce({ filterExpression: nearestFilter(words, decisionYear), cursor: "*", perPage: CANDIDATES, select: "id,doi,title,display_name,publication_year,cited_by_count,abstract_inverted_index" }, signal);
  const ranked = rankNearest(words, works).slice(0, MAX_CACHED);
  await cache.set(key, ranked, CACHE_TTL_SECONDS);
  return ranked;
}

/** The questions with their closest papers, leaving out the listed ones; null for a question whose search failed. */
export async function nearestForQuestions(questions: ResearchBriefQuestion[], listed: Parameters<typeof pickNearest>[1], decisionYear: number): Promise<ResearchBriefQuestion[]> {
  const signal = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
  return Promise.all(questions.map(async (question) => {
    const words = nearestSearchWords(question.searchQuery ?? "");
    if (!words.length) return { ...question, nearestPapers: null };
    try {
      return { ...question, nearestPapers: pickNearest(await search(words, decisionYear, signal), listed) };
    } catch (err) {
      logger.warn({ err, words }, "research brief: could not look for the papers closest to a question");
      return { ...question, nearestPapers: null };
    }
  }));
}

/**
 * The questions with their closest papers: [] when the search found none, null when it could not run. Never throws, so
 * an OpenAlex problem cannot cost the user the questions.
 */
export async function withNearestPapers(questions: ResearchBriefQuestion[], paperIds: readonly string[], decisionYear: number): Promise<ResearchBriefQuestion[]> {
  try {
    if (!isOpenAlexBudgetAvailable()) return questions.map((question) => ({ ...question, nearestPapers: null }));
    const listed = await getPrisma().paper.findMany({ where: { id: { in: [...paperIds] } }, select: { openalexId: true, title: true, doi: true } });
    return await nearestForQuestions(questions, listed, decisionYear);
  } catch (err) {
    logger.warn({ err }, "research brief: could not look for the closest papers");
    return questions.map((question) => ({ ...question, nearestPapers: null }));
  }
}

/** The local uuid of a paper shown as closest, imported when the corpus does not hold it. One lookup, bounded to 10 seconds. */
export async function localNearestPaper(paper: Pick<ResearchBriefNearestPaper, "openalexId" | "doi">, topicName: string): Promise<string> {
  const rows = (await localRecords([paper])).filter((row) => isRecordOf(row, paper));
  if (rows.some((row) => row.dataStatus !== "active")) throw AppError.conflict("This paper is not available in the system");
  const usable = rows.find((row) => row.isAiAnalyzable) ?? rows[0];
  if (usable) return usable.id;

  const providerId = await openAlexProviderId();
  if (!providerId) throw AppError.serviceUnavailable("Paper lookup is unavailable");
  const work = await fetchOpenAlexWorkById(paper.openalexId).catch((err: unknown) => {
    logger.warn({ err, openalexId: paper.openalexId }, "research brief: could not read a paper from OpenAlex");
    throw AppError.serviceUnavailable("OpenAlex did not answer. Please try again.");
  });
  // Without a usable abstract the import would store a low-quality record nobody can open.
  if (!work || !isAiAnalyzableAbstract(normalizeOpenAlexWork(work).abstractText)) throw AppError.conflict("OpenAlex has too little information about this paper to add it");
  const result = await importBriefWorks([work], providerId, topicName);
  const record = result.records[0]?.paper;
  if (!record || record.dataStatus !== "active") throw AppError.serviceUnavailable("Could not import this paper. Please try again.");
  if (result.insertedCount) await queueBriefPaperEmbeddings();
  return String(record.id);
}
