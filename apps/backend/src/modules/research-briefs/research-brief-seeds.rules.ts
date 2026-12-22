/**
 * Which papers a research brief starts from (spec 2026-12-22-brief-seed-papers-from-openalex-design §3).
 *
 * Papers are chosen on OpenAlex, the same population the forecast counts, so the choice does not depend on what the
 * local corpus happens to hold. Two kinds of query: papers that already work with the brief's lens, and the topic's
 * most cited recent papers. Everything here is pure: the same works always give the same papers.
 */
import type { TrendForecastResearchKind } from "@trend/shared-types";
import { normalizeOpenAlexWork } from "../api-sync/providers/openalex.normalizer.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import { isAiAnalyzableAbstract } from "../papers/paper-workflow.js";
import { distinctWorks } from "./research-brief.mapping.js";

/** Bump when the terms, filters or selection change: it is part of the cache key and stored with every brief. */
export const SEED_RULES_VERSION = "seeds-v1";
export const MAX_SEED_PAPERS = 5;
/** Papers a brief can hold, with those the user adds: research_briefs_seed_paper_ids_check. */
export const MAX_BRIEF_PAPERS = 10;
/** Chosen papers plus the reserves that replace one that cannot be imported. */
export const MAX_RANKED_SEEDS = 15;
/** Candidates read per query. */
export const SEED_CANDIDATES_PER_QUERY = 25;
/** Years read, ending at the forecast's decision year. */
export const SEED_YEARS = 3;
/** Lens results are ranked by relevance, which alone puts uncited papers first. */
const LENS_MIN_CITATIONS = 5;
const DIRECTION_LENS_SLOTS = 3;
const TOPIC_LENS_SLOTS = 1;

/** Reviews and book chapters are left out: the question prompt needs a concrete method, dataset or setting. */
const SEED_TYPES = "article|preprint|conference-paper";

export const SEED_LENS_KINDS: readonly TrendForecastResearchKind[] = ["field-validation", "reproducibility", "transfer"];

/**
 * Lens keywords, matched exactly (no stemming) in title and abstract. Narrower than LENS_SEARCH_TERMS of the coverage
 * figures on purpose: a bare "replication" also finds data replication, "reproducible" is mostly praise for a tool, and
 * "real-world data" is a kind of health record. Check a change with eval:brief-seeds and bump SEED_RULES_VERSION.
 */
export const SEED_LENS_TERMS: Record<TrendForecastResearchKind, readonly string[]> = {
  reproducibility: ["reproducibility", "replicability", "replication study", "reproducible evaluation", "re-evaluation"],
  transfer: ["cross-dataset", "domain shift", "out-of-distribution", "cross-domain generalization", "domain adaptation"],
  "field-validation": ["real-world deployment", "real-world evaluation", "in the wild", "field study", "clinical validation"],
};

export interface SeedWindow { yearFrom: number; yearTo: number }

export interface SeedCandidate {
  /** Bare OpenAlex id (W…). */
  openalexId: string;
  title: string;
  doi: string | null;
  publicationYear: number;
  citationCount: number;
}

export interface RankedSeed extends SeedCandidate {
  /** The lens whose query found the paper; null for a representative paper of the topic. */
  lens: TrendForecastResearchKind | null;
}

export interface LensCandidates {
  kind: TrendForecastResearchKind;
  candidates: SeedCandidate[];
}

export function seedWindow(decisionYear: number): SeedWindow {
  return { yearFrom: decisionYear - SEED_YEARS + 1, yearTo: decisionYear };
}

/** The lenses a brief needs papers for: its own, or all three when it was opened from a topic. */
export function seedLenses(directionKind: TrendForecastResearchKind | null): readonly TrendForecastResearchKind[] {
  return directionKind ? [directionKind] : SEED_LENS_KINDS;
}

/** Filter of the representative query; every seed query starts with it, so no seed can be off topic. */
export function seedTopicFilter(topicId: string, window: SeedWindow): string {
  if (!/^T\d+$/.test(topicId)) throw new Error(`Invalid OpenAlex topic id: ${topicId}`);
  return [
    `primary_topic.id:${topicId}`,
    `publication_year:${window.yearFrom}-${window.yearTo}`,
    "has_abstract:true",
    "language:en",
    `type:${SEED_TYPES}`,
  ].join(",");
}

export function seedLensFilter(topicId: string, window: SeedWindow, kind: TrendForecastResearchKind): string {
  const terms = SEED_LENS_TERMS[kind].map((term) => (/[\s-]/.test(term) ? `"${term}"` : term)).join(" OR ");
  return `${seedTopicFilter(topicId, window)},cited_by_count:>${LENS_MIN_CITATIONS - 1},title_and_abstract.search.exact:${terms}`;
}

const words = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * True when the title names the lens. An abstract that only mentions "reproducible" or "real-world deployment" in passing
 * is usually about something else (seeds eval of 2026-12-22), so such a paper is not presented as a study of that kind.
 */
export function titleNamesLens(title: string, kind: TrendForecastResearchKind): boolean {
  const text = words(title);
  return SEED_LENS_TERMS[kind].some((term) => text.includes(words(term)));
}

/** Overviews OpenAlex did not type as "review", and model release notes: neither is one study a question can build on. */
const NOT_A_STUDY_TITLE = /\b(?:surveys?|reviews?|overview|roadmap|tutorial|perspectives?|technical report|(?:system|model) card)\b/i;

/** Usable candidates in the order OpenAlex returned them; one record per work. */
export function toSeedCandidates(works: readonly OpenAlexWork[]): SeedCandidate[] {
  const usable = works.flatMap((work): SeedCandidate[] => {
    const paper = normalizeOpenAlexWork(work);
    const openalexId = paper.externalIds.openalexId;
    if (!openalexId || NOT_A_STUDY_TITLE.test(paper.title) || !isAiAnalyzableAbstract(paper.abstractText)) return [];
    return [{ openalexId, title: paper.title, doi: paper.externalIds.doi ?? null, publicationYear: paper.publicationYear, citationCount: paper.citationCount }];
  });
  return distinctWorks(usable);
}

/**
 * The brief's papers, best first: the first MAX_SEED_PAPERS are the seeds, the rest replace a seed that cannot be used.
 * A direction brief takes up to three papers of its lens and a topic brief up to one per lens; representative papers
 * fill the other places, so a lens that does not suit the topic costs nothing.
 */
export function rankSeeds(directionKind: TrendForecastResearchKind | null, representative: readonly SeedCandidate[], lenses: readonly LensCandidates[]): RankedSeed[] {
  const slots = directionKind ? DIRECTION_LENS_SLOTS : TOPIC_LENS_SLOTS;
  const wanted = seedLenses(directionKind);
  const byLens = wanted.map((kind): RankedSeed[] => {
    const found = lenses.find((lens) => lens.kind === kind)?.candidates ?? [];
    return found.filter((paper) => titleNamesLens(paper.title, kind)).map((paper) => ({ ...paper, lens: kind }));
  });
  const topic = representative.map((paper): RankedSeed => ({ ...paper, lens: null }));

  // Taken one lens at a time, so a paper two lenses found fills one place and the next lens moves on to its next paper.
  const picked: RankedSeed[] = [];
  const add = (paper: RankedSeed) => {
    const next = distinctWorks([...picked, paper]);
    if (next.length === picked.length) return false;
    picked.push(paper);
    return true;
  };
  for (const papers of byLens) {
    let taken = 0;
    for (const paper of papers) {
      if (taken === slots) break;
      if (add(paper)) taken += 1;
    }
  }
  for (const paper of topic) {
    if (picked.length === MAX_SEED_PAPERS) break;
    add(paper);
  }
  for (const paper of [...byLens.flat(), ...topic]) {
    if (picked.length === MAX_RANKED_SEEDS) break;
    add(paper);
  }
  return picked;
}
