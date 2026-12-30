/**
 * Which papers a research brief starts from (spec 2026-12-22-brief-seed-papers-from-openalex-design §3).
 *
 * Papers are chosen on OpenAlex, the same population the forecast counts, so the choice does not depend on what the
 * local corpus happens to hold. Four kinds of query: overviews of the topic, its most cited papers, its most cited
 * papers of the last year and a half, and papers that already do the brief's kind of study. Everything here is pure:
 * the same works always give the same papers.
 */
import type { ResearchBriefSeedRole, TrendForecastResearchKind } from "@trend/shared-types";
import { normalizeOpenAlexWork } from "../api-sync/providers/openalex.normalizer.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { isAiAnalyzableAbstract } from "../papers/paper-workflow.js";
import { LENS_STUDY_TERMS, lensStudySearch } from "../trends/lens-study-terms.js";
import { distinctWorks } from "./research-brief.mapping.js";

/** Bump when the terms, filters or selection change: it is part of the cache key and stored with every brief. */
export const SEED_RULES_VERSION = "seeds-v3";
/** Studies a brief starts from, which is also what the question prompt reads. The overview comes on top of them. */
export const MAX_SEED_PAPERS = 5;
/** Papers a brief can hold, with those the user adds: research_briefs_seed_paper_ids_check. */
export const MAX_BRIEF_PAPERS = 10;
/** Chosen studies plus the reserves that replace one that cannot be imported. */
export const MAX_RANKED_SEEDS = 15;
/** Candidates read per query; a request costs the same for any number up to 200. */
export const SEED_CANDIDATES_PER_QUERY = 50;
/** Years read, ending at the forecast's decision year. */
export const SEED_YEARS = 3;
/** Lens results are ranked by relevance, which alone puts uncited papers first. */
const LENS_MIN_CITATIONS = 5;
const REPRESENTATIVE_SLOTS = 2;
const RECENT_SLOTS = 1;
const LENS_SLOTS = 2;
/** An overview stays useful longer than a study. */
const OVERVIEW_YEARS = 5;
/**
 * OpenAlex scores how well a paper fits its primary topic, 0 to 1. Below this a much cited paper is often about something
 * else (a vending machine under "Energy Efficiency in Computing"), so it is used only when nothing closer is left.
 */
const MIN_TOPIC_FIT = 0.8;
/** Lower for overviews: there are few of them, and one that covers several topics scores lower for each. */
const OVERVIEW_MIN_TOPIC_FIT = 0.5;
/** The broadest title is looked for among overviews cited at least this share of the most cited one. */
const OVERVIEW_MIN_CITED_SHARE = 0.2;
/** With fewer citations than this nobody has relied on the overview yet; the place then stays empty. */
const OVERVIEW_MIN_CITATIONS = 3;
const OVERVIEW_POOL = 10;

/** Reviews and book chapters are left out: the question prompt needs a concrete method, dataset or setting. */
const SEED_TYPES = "article|preprint|conference-paper";

export const SEED_LENS_KINDS: readonly TrendForecastResearchKind[] = ["field-validation", "reproducibility", "transfer"];

export interface SeedWindow { yearFrom: number; yearTo: number }

export interface SeedCandidate {
  /** Bare OpenAlex id (W…). */
  openalexId: string;
  title: string;
  doi: string | null;
  publicationYear: number;
  citationCount: number;
  /** OpenAlex's score for the paper's primary topic, 0 to 1; 0 when it gives none. */
  topicFit: number;
}

export interface RankedSeed extends SeedCandidate {
  role: ResearchBriefSeedRole;
}

export interface LensCandidates {
  kind: TrendForecastResearchKind;
  candidates: SeedCandidate[];
}

/** What the queries found, each list in the order OpenAlex returned it. */
export interface SeedPools {
  overview: readonly SeedCandidate[];
  representative: readonly SeedCandidate[];
  recent: readonly SeedCandidate[];
  lenses: readonly LensCandidates[];
}

export function seedWindow(decisionYear: number): SeedWindow {
  return { yearFrom: decisionYear - SEED_YEARS + 1, yearTo: decisionYear };
}

/** The lenses a brief needs papers for: its own, or all three when it was opened from a topic. */
export function seedLenses(directionKind: TrendForecastResearchKind | null): readonly TrendForecastResearchKind[] {
  return directionKind ? [directionKind] : SEED_LENS_KINDS;
}

/** Every seed query reads the topic's own English papers with an abstract, published when `published` says. */
function topicFilter(topicId: string, published: string, types: string): string {
  if (!/^T\d+$/.test(topicId)) throw new Error(`Invalid OpenAlex topic id: ${topicId}`);
  return [`primary_topic.id:${topicId}`, published, "has_abstract:true", "language:en", `type:${types}`].join(",");
}

/** Filter of the representative query, which every lens query narrows down. */
export function seedTopicFilter(topicId: string, window: SeedWindow): string {
  return topicFilter(topicId, `publication_year:${window.yearFrom}-${window.yearTo}`, SEED_TYPES);
}

/** The last year and a half: enough time to be cited at all, and too little to be among the most cited of three years. */
export function seedRecentFilter(topicId: string, decisionYear: number): string {
  return topicFilter(topicId, `from_publication_date:${decisionYear - 1}-07-01,to_publication_date:${decisionYear}-12-31`, SEED_TYPES);
}

export function seedOverviewFilter(topicId: string, decisionYear: number): string {
  return `${topicFilter(topicId, `publication_year:${decisionYear - OVERVIEW_YEARS + 1}-${decisionYear}`, `${SEED_TYPES}|review`)},title.search.exact:survey OR review OR overview OR tutorial`;
}

export function seedLensFilter(topicId: string, window: SeedWindow, kind: TrendForecastResearchKind): string {
  return `${seedTopicFilter(topicId, window)},cited_by_count:>${LENS_MIN_CITATIONS - 1},title_and_abstract.search.exact:${lensStudySearch(kind)}`;
}

const words = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * True when the title names the lens. An abstract that only mentions "reproducible" or "real-world deployment" in passing
 * is usually about something else (seeds eval of 2026-12-22), so such a paper is not presented as a study of that kind.
 */
export function titleNamesLens(title: string, kind: TrendForecastResearchKind): boolean {
  const text = words(title);
  return LENS_STUDY_TERMS[kind].some((term) => text.includes(words(term)));
}

/** Overviews OpenAlex did not type as "review", and model release notes: neither is one study a question can build on. */
const NOT_A_STUDY_TITLE = /\b(?:surveys?|reviews?|overview|roadmap|tutorial|perspectives?|technical report|(?:system|model) card)\b/i;

/**
 * Titles that present the paper as an overview of a field: "A systematic review…", "Survey of…", "…: a brief overview",
 * "…: Survey, …". The bare word is not enough: "Event Management System for Webinars and Survey" is about questionnaires.
 */
const OVERVIEW_TITLES = [
  /\b(?:systematic|scoping|literature|comprehensive|critical|state-of-the-art|mapping|rapid|brief|short|mini|concise|structured|narrative|bibliometric|theoretical|technical|integrative)(?:[\s-]+(?:and\s+)?[\w-]+){0,2}[\s-]+(?:surveys?|reviews?|overview|tutorial)\b/i,
  /\b(?:surveys?|reviews?|overview|tutorial)\s+(?:of|on|and)\b/i,
  /(?:^|[:.?–—]\s*|\s-\s*)an?\s+(?:[\w-]+\s+){0,5}(?:survey|review|overview|tutorial)\b/i,
  /[:.?–—]\s*(?:[\w-]+\s+){0,3}(?:survey|review|overview|tutorial)\b\s*(?:$|[,:])/i,
  /(?:^|[:.?–—]\s*)(?:survey|review|overview|tutorial)\s*[,:]/i,
  /\ba (?:survey|review|overview|tutorial)$/i,
];
/** "Review" as the thing studied, and "survey" as a way to collect answers. */
const NOT_AN_OVERVIEW_TITLE = /\b(?:peer|code|product|customer|online|app|user|movie|paper|pull request) reviews?\b|\breviewers?\b|\bsurvey (?:data|responses?|of (?:students|teachers|developers|practitioners|users))\b/i;
/** Title words that say how a paper is written, not what it is about. */
const GENERIC_TITLE_WORDS = new Set("a an the of for and in on to with from by at is are as how what using use based via into its their towards toward new study review survey overview systematic literature comprehensive tutorial critical scoping brief analysis approach approaches recent research future directions challenges opportunities applications trends landscape perspective state art impact".split(" "));

const isStudyTitle = (title: string) => !NOT_A_STUDY_TITLE.test(title);
const isOverviewTitle = (title: string) => OVERVIEW_TITLES.some((form) => form.test(title.trim())) && !NOT_AN_OVERVIEW_TITLE.test(title);

/** Usable studies in the order OpenAlex returned them; one record per work. */
export const toSeedCandidates = (works: readonly OpenAlexWork[]) => toCandidates(works, isStudyTitle);
/** Usable overviews in the order OpenAlex returned them; one record per work. */
export const toOverviewCandidates = (works: readonly OpenAlexWork[]) => toCandidates(works, isOverviewTitle);

function toCandidates(works: readonly OpenAlexWork[], accepts: (title: string) => boolean): SeedCandidate[] {
  const usable = works.flatMap((work): SeedCandidate[] => {
    const paper = normalizeOpenAlexWork(work);
    const openalexId = paper.externalIds.openalexId;
    if (!openalexId || !accepts(paper.title) || !isAiAnalyzableAbstract(paper.abstractText)) return [];
    return [{ openalexId, title: paper.title, doi: paper.externalIds.doi ?? null, publicationYear: paper.publicationYear, citationCount: paper.citationCount, topicFit: work.primary_topic?.score ?? 0 }];
  });
  return distinctWorks(usable);
}

/** The part of `list` OpenAlex is sure belongs to the topic first; the order is otherwise kept. */
function closestFirst<T extends SeedCandidate>(list: readonly T[], minFit: number): T[] {
  return [...list.filter((paper) => paper.topicFit >= minFit), ...list.filter((paper) => paper.topicFit < minFit)];
}

const titleWords = (title: string) => new Set(words(title).trim().split(" ").filter((word) => word.length > 1 && !GENERIC_TITLE_WORDS.has(word)).map((word) => word.replace(/s$/, "")));

/**
 * Overviews of the topic, the broadest first. The most cited one is often about a single issue ("hallucination" within
 * topic modeling), so among the well cited ones those whose title uses the topic's most common title words come first.
 */
export function rankOverviews(overviews: readonly SeedCandidate[], topicPapers: readonly SeedCandidate[]): SeedCandidate[] {
  const ordered = closestFirst(overviews.filter((paper) => paper.citationCount >= OVERVIEW_MIN_CITATIONS), OVERVIEW_MIN_TOPIC_FIT);
  const close = ordered.filter((paper) => paper.topicFit >= OVERVIEW_MIN_TOPIC_FIT);
  const candidates = close.length ? close : ordered;
  const pool = candidates.filter((paper) => paper.citationCount >= (candidates[0]?.citationCount ?? 0) * OVERVIEW_MIN_CITED_SHARE).slice(0, OVERVIEW_POOL);

  const titles = new Map([...topicPapers, ...overviews].map((paper) => [paper.openalexId, titleWords(paper.title)]));
  const uses = new Map<string, number>();
  for (const title of titles.values()) for (const word of title) uses.set(word, (uses.get(word) ?? 0) + 1);
  const breadth = (paper: SeedCandidate) => {
    const own = [...titleWords(paper.title)];
    return own.length ? own.reduce((sum, word) => sum + (uses.get(word) ?? 1) - 1, 0) / own.length : 0;
  };
  const broadest = pool.map((paper) => ({ paper, score: breadth(paper) })).sort((a, b) => b.score - a.score).map(({ paper }) => paper);
  return [...broadest, ...ordered.filter((paper) => !pool.includes(paper))];
}

/**
 * The brief's papers: one overview to read first, then up to MAX_SEED_PAPERS studies, then the studies that replace one
 * that cannot be used. The studies are two representative papers of the topic, a recent one and two that already do the
 * brief's kind of study (for a topic brief, of two different kinds). A place nothing suits goes to another
 * representative paper, so a lens that does not suit the topic costs nothing.
 */
export function rankSeeds(directionKind: TrendForecastResearchKind | null, pools: SeedPools): RankedSeed[] {
  const representative = closestFirst(pools.representative, MIN_TOPIC_FIT);
  const recent = closestFirst(pools.recent, MIN_TOPIC_FIT);
  const byLens = seedLenses(directionKind).map((kind): RankedSeed[] => {
    const found = pools.lenses.find((lens) => lens.kind === kind)?.candidates ?? [];
    return found.filter((paper) => titleNamesLens(paper.title, kind)).map((paper) => ({ ...paper, role: kind }));
  });

  const studies: RankedSeed[] = [];
  const add = (paper: SeedCandidate, role: ResearchBriefSeedRole) => {
    if (distinctWorks([...studies, paper]).length === studies.length) return false;
    studies.push({ ...paper, role });
    return true;
  };
  /** Adds the first `count` papers of the list that are not taken yet; true when there were that many. */
  const take = (papers: readonly SeedCandidate[], role: ResearchBriefSeedRole, count: number) => {
    let left = count;
    for (const paper of papers) if (left > 0 && add(paper, role)) left -= 1;
    return left === 0;
  };

  take(representative, "topic", REPRESENTATIVE_SLOTS);
  take(recent, "recent", RECENT_SLOTS);
  if (directionKind) take(byLens[0]!, directionKind, LENS_SLOTS);
  else {
    // The most cited paper of each kind, so that the two places go to different kinds.
    const best = byLens.map((papers) => [...papers].sort((a, b) => b.citationCount - a.citationCount)).sort((a, b) => (b[0]?.citationCount ?? 0) - (a[0]?.citationCount ?? 0));
    let left = LENS_SLOTS;
    for (const papers of best) if (left > 0 && papers.length && take(papers, papers[0]!.role, 1)) left -= 1;
  }
  take(representative, "topic", MAX_SEED_PAPERS - studies.length);
  // Read in the order they are listed: representative, recent, then the brief's kind of study.
  const listed = ["topic", "recent", ...SEED_LENS_KINDS];
  studies.sort((a, b) => listed.indexOf(a.role) - listed.indexOf(b.role));

  for (const paper of byLens.flat()) if (studies.length < MAX_RANKED_SEEDS) add(paper, paper.role);
  take(representative, "topic", MAX_RANKED_SEEDS - studies.length);

  const [overview] = rankOverviews(pools.overview, [...pools.representative, ...pools.recent]);
  return overview ? [{ ...overview, role: "overview" }, ...studies] : studies;
}
