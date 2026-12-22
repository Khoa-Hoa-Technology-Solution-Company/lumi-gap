/**
 * Which OpenAlex papers are shown as closest to an AI question (spec 2026-12-22-brief-seed-papers-from-openalex-design
 * §4.7). Pure: the search itself is in research-brief-nearest.service.ts.
 *
 * OpenAlex wants every word of a plain search in the paper, and 14 of 29 keyword sets written by the model then found
 * nothing (2026-12-22). So the search asks for any of the words, and the papers are ranked here by how many they have.
 */
import type { ResearchBriefNearestPaper } from "@trend/shared-types";
import { normalizeOpenAlexWork } from "../api-sync/providers/openalex.normalizer.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { distinctWorks } from "./research-brief.mapping.js";

/** Bump when the words, filter or ranking change: it is part of the cache key. */
export const NEAREST_RULES_VERSION = "nearest-v1";
export const MAX_NEAREST_PAPERS = 3;
/** OpenAlex rejects some searches with more than five OR operators as too heavy. */
const MAX_SEARCH_WORDS = 6;
/** Years searched, ending at the forecast's decision year. */
const NEAREST_YEARS = 8;
const NEAREST_TYPES = "article|review|preprint|conference-paper|book-chapter";

/** Also keeps the search operators AND, OR and NOT out of the filter. */
const STOP_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "is", "not", "of", "on", "or", "the", "to", "using", "via", "vs", "with"]);
/** Words that name the kind of study, not its subject; they are used only when there is room left. */
const GENERIC_WORDS = new Set([
  "analysis", "approach", "data", "dataset", "datasets", "effect", "effectiveness", "effects", "evaluation", "experiment", "field", "framework", "impact", "method", "methods",
  "model", "models", "performance", "real", "real-world", "replicability", "replication", "reproducibility", "reproducible", "results", "robustness", "studies", "study", "system",
  "systems", "transfer", "validation", "world",
]);

/** The words to search for, most specific first; empty when the keywords say too little. */
export function nearestSearchWords(searchQuery: string): string[] {
  const words = [...new Set(searchQuery.toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, " ").split(/\s+/).map((word) => word.replace(/^-+|-+$/g, "")).filter((word) => word.length > 1 && !STOP_WORDS.has(word)))];
  const specific = words.filter((word) => !GENERIC_WORDS.has(word));
  if (!specific.length || words.length < 2) return [];
  return [...specific, ...words.filter((word) => GENERIC_WORDS.has(word))].slice(0, MAX_SEARCH_WORDS);
}

/** No topic filter, unlike the starting papers: the closest work is often filed under a neighbouring topic. */
export function nearestFilter(words: readonly string[], decisionYear: number): string {
  return [
    `title_and_abstract.search:${words.join(" OR ")}`,
    `publication_year:${decisionYear - NEAREST_YEARS + 1}-${decisionYear}`,
    "has_abstract:true",
    `type:${NEAREST_TYPES}`,
  ].join(",");
}

const tokens = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Same word up to its ending ("forecast" and "forecasting"); short words and names must match exactly. */
const sameWord = (word: string, token: string) => word === token || `${word}s` === token || word === `${token}s` || (word.length > 4 && token.startsWith(word.slice(0, Math.max(4, word.length - 3))) && token.length <= word.length + 3);

/** Papers with at least half of the words in title and abstract, most words first, then in OpenAlex's order. */
export function rankNearest(words: readonly string[], works: readonly OpenAlexWork[]): ResearchBriefNearestPaper[] {
  const enough = Math.max(2, Math.ceil(words.length / 2));
  const found = works.flatMap((work) => {
    const paper = normalizeOpenAlexWork(work);
    const openalexId = paper.externalIds.openalexId;
    if (!openalexId || !/^W\d{1,20}$/.test(openalexId)) return [];
    const text = [...new Set(tokens(`${paper.title} ${paper.abstractText ?? ""}`))];
    const matched = words.filter((word) => tokens(word).every((part) => text.some((token) => sameWord(part, token)))).length;
    if (matched < enough) return [];
    return [{ matched, paper: { openalexId, title: paper.title, publicationYear: paper.publicationYear || null, citationCount: paper.citationCount, doi: paper.externalIds.doi ?? null } }];
  });
  return distinctWorks(found.sort((a, b) => b.matched - a.matched).map((item) => item.paper));
}

/** The papers to show for a question: the closest ones the brief does not list already. */
export function pickNearest(ranked: readonly ResearchBriefNearestPaper[], listed: ReadonlyArray<{ openalexId: string | null; title: string; doi: string | null }>): ResearchBriefNearestPaper[] {
  const ids = new Set(listed.map((paper) => paper.openalexId));
  // distinctWorks keeps the first of two records of one work, so the listed papers go first and are cut off again.
  return distinctWorks<{ title: string; doi: string | null }>([...listed, ...ranked])
    .filter((paper): paper is ResearchBriefNearestPaper => ranked.includes(paper as ResearchBriefNearestPaper) && !ids.has((paper as ResearchBriefNearestPaper).openalexId))
    .slice(0, MAX_NEAREST_PAPERS);
}
