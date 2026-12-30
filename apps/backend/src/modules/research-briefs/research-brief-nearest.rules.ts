/**
 * Which OpenAlex papers are shown as closest to an AI question (spec 2026-12-22-brief-seed-papers-from-openalex-design
 * §4.7). Pure: the search itself is in research-brief-nearest.service.ts.
 *
 * OpenAlex wants every word of a plain search in the paper, and 14 of 29 keyword sets written by the model then found
 * nothing (2026-12-22). So the search asks for any of the words, and the papers are ranked here by the words they have.
 *
 * A rare word says more than a common one. Counted alike, "independent", "gaussian" and "mixture" outweighed the name
 * the question was about ("MDPFuzz", 3 papers) and only papers on statistics were shown (2026-12-30).
 */
import type { ResearchBriefNearestPaper } from "@trend/shared-types";
import { normalizeOpenAlexWork } from "../api-sync/providers/openalex.normalizer.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { distinctWorks } from "./research-brief.mapping.js";

/** Bump when the words, filter or ranking change: it is part of the cache key. */
export const NEAREST_RULES_VERSION = "nearest-v2";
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

/** Roughly the papers a word is searched among; only the ratio to a word's own count matters. */
const SEARCHED_PAPERS = 100_000_000;
/** Words rarer than this weigh the same, so one name nobody else uses cannot rule out every other paper. */
const RAREST_COUNT = 1_000;
/** Count assumed for a generic word, to save the request that would ask for it. */
const GENERIC_COUNT = 2_000_000;
/** Part of the words' total weight a paper must have. */
const MIN_WEIGHT_SHARE = 0.5;

/** The words to search for, most specific first; empty when the keywords say too little. */
export function nearestSearchWords(searchQuery: string): string[] {
  const words = [...new Set(searchQuery.toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, " ").split(/\s+/).map((word) => word.replace(/^-+|-+$/g, "")).filter((word) => word.length > 1 && !STOP_WORDS.has(word)))];
  const specific = words.filter((word) => !GENERIC_WORDS.has(word));
  if (!specific.length || words.length < 2) return [];
  return [...specific, ...words.filter((word) => GENERIC_WORDS.has(word))].slice(0, MAX_SEARCH_WORDS);
}

/** Words whose number of papers has to be looked up; the others get GENERIC_COUNT. */
export const isGenericWord = (word: string) => GENERIC_WORDS.has(word);

/** How much each word says about the subject. A word no paper has is left out: it cannot tell papers apart. */
export function wordWeights(words: readonly string[], counts: ReadonlyMap<string, number>): Map<string, number> {
  return new Map(words.flatMap((word) => {
    const count = counts.get(word) ?? GENERIC_COUNT;
    return count > 0 ? [[word, Math.log(SEARCHED_PAPERS / Math.max(count, RAREST_COUNT))] as const] : [];
  }));
}

/**
 * The searches for a question: any of the words, and the rarest one with any other. The second is needed because the
 * first page of the first search can be filled by papers that have only common words.
 */
export function nearestSearches(words: readonly string[], counts: ReadonlyMap<string, number>): string[] {
  const known = words.filter((word) => counts.get(word) !== 0);
  if (known.length < 2) return [];
  const rarest = known.reduce((best, word) => ((counts.get(word) ?? GENERIC_COUNT) < (counts.get(best) ?? GENERIC_COUNT) ? word : best));
  return [`${rarest} AND (${known.filter((word) => word !== rarest).join(" OR ")})`, known.join(" OR ")];
}

/** No topic filter, unlike the starting papers: the closest work is often filed under a neighbouring topic. */
export function nearestFilter(search: string, decisionYear: number): string {
  return [
    `title_and_abstract.search:${search}`,
    `publication_year:${decisionYear - NEAREST_YEARS + 1}-${decisionYear}`,
    "has_abstract:true",
    `type:${NEAREST_TYPES}`,
  ].join(",");
}

const tokens = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const singular = (word: string) => word.replace(/ies$/, "y").replace(/s$/, "");
/**
 * Same word up to its ending ("forecast" and "forecasting"). Short words match only in singular and plural, and a name
 * with a digit only as it is: "CodeT5" is not "code", nor is "Defects4J" "defects".
 */
function sameWord(word: string, token: string): boolean {
  if (word === token) return true;
  if (/\d/.test(word) || /\d/.test(token)) return false;
  return singular(word) === singular(token) || (word.length > 4 && token.startsWith(word.slice(0, Math.max(5, word.length - 3))) && token.length <= word.length + 3);
}

/**
 * Papers whose title and abstract have at least two of the words and half of their total weight, the most weight first,
 * then in the order given. Fewer papers, or none, is better than papers on another subject.
 */
export function rankNearest(weights: ReadonlyMap<string, number>, works: readonly OpenAlexWork[]): ResearchBriefNearestPaper[] {
  const sum = (words: readonly string[]) => words.reduce((total, word) => total + weights.get(word)!, 0);
  const words = [...weights.keys()];
  const enough = sum(words) * MIN_WEIGHT_SHARE;
  const found = works.flatMap((work) => {
    const paper = normalizeOpenAlexWork(work);
    const openalexId = paper.externalIds.openalexId;
    if (!openalexId || !/^W\d{1,20}$/.test(openalexId)) return [];
    const text = [...new Set(tokens(`${paper.title} ${paper.abstractText ?? ""}`))];
    const matched = words.filter((word) => tokens(word).every((part) => text.some((token) => sameWord(part, token))));
    const weight = sum(matched);
    if (matched.length < 2 || weight < enough) return [];
    return [{ weight, paper: { openalexId, title: paper.title, publicationYear: paper.publicationYear || null, citationCount: paper.citationCount, doi: paper.externalIds.doi ?? null } }];
  });
  return distinctWorks(found.sort((a, b) => b.weight - a.weight).map((item) => item.paper));
}

/** The papers to show for a question: the closest ones the brief does not list already. */
export function pickNearest(ranked: readonly ResearchBriefNearestPaper[], listed: ReadonlyArray<{ openalexId: string | null; title: string; doi: string | null }>): ResearchBriefNearestPaper[] {
  const ids = new Set(listed.map((paper) => paper.openalexId));
  // distinctWorks keeps the first of two records of one work, so the listed papers go first and are cut off again.
  return distinctWorks<{ title: string; doi: string | null }>([...listed, ...ranked])
    .filter((paper): paper is ResearchBriefNearestPaper => ranked.includes(paper as ResearchBriefNearestPaper) && !ids.has((paper as ResearchBriefNearestPaper).openalexId))
    .slice(0, MAX_NEAREST_PAPERS);
}
