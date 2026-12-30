import { describe, expect, it } from "vitest";
import type { TrendForecastResearchKind } from "@trend/shared-types";
import type { OpenAlexWork } from "../../api-sync/providers/openalex.types.js";
import {
  MAX_RANKED_SEEDS,
  MAX_SEED_PAPERS,
  rankOverviews,
  rankSeeds,
  SEED_LENS_KINDS,
  seedLensFilter,
  seedOverviewFilter,
  seedRecentFilter,
  seedTopicFilter,
  seedWindow,
  titleNamesLens,
  toOverviewCandidates,
  toSeedCandidates,
  type LensCandidates,
  type SeedCandidate,
  type SeedPools,
} from "../research-brief-seeds.rules.js";

const window = { yearFrom: 2024, yearTo: 2026 };

function candidate(id: string, overrides: Partial<SeedCandidate> = {}): SeedCandidate {
  return { openalexId: id, title: `Paper ${id}`, doi: null, publicationYear: 2025, citationCount: 10, topicFit: 0.95, ...overrides };
}
const many = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => candidate(`${prefix}${index + 1}`));
const TITLE_TERM: Record<TrendForecastResearchKind, string> = { transfer: "under domain shift", reproducibility: "a reproducibility check", "field-validation": "in the wild" };
/** Candidates of a lens query whose titles name the lens. */
const lens = (kind: TrendForecastResearchKind, candidates: SeedCandidate[]): LensCandidates => ({ kind, candidates: candidates.map((paper) => ({ ...paper, title: `${paper.title} ${TITLE_TERM[kind]}` })) });

/** An abstract of `words` distinct words, long enough to be analysable from about 40. */
function work(id: string, overrides: Partial<OpenAlexWork> = {}, words = 60): OpenAlexWork {
  const index = Object.fromEntries(Array.from({ length: words }, (_, position) => [`word${position}`, [position]]));
  return { id: `https://openalex.org/${id}`, title: `Study ${id}`, publication_year: 2025, cited_by_count: 7, abstract_inverted_index: index, ...overrides };
}

describe("seed filters", () => {
  it("covers three years ending at the decision year", () => {
    expect(seedWindow(2026)).toEqual(window);
  });

  it("restricts every query to the primary topic and the years", () => {
    const base = seedTopicFilter("T10028", window);
    expect(base).toBe("primary_topic.id:T10028,publication_year:2024-2026,has_abstract:true,language:en,type:article|preprint|conference-paper");
    for (const kind of SEED_LENS_KINDS) expect(seedLensFilter("T10028", window, kind).startsWith(`${base},`)).toBe(true);
  });

  it("matches lens terms exactly, quoting phrases, without adding filter separators", () => {
    const filter = seedLensFilter("T10028", window, "reproducibility");
    expect(filter).toContain(',cited_by_count:>4,title_and_abstract.search.exact:reproducibility OR replicability OR "replication study"');
    expect(filter.split(",")).toHaveLength(7);
  });

  it("reads recent papers of the last year and a half, and overviews of five years", () => {
    expect(seedRecentFilter("T10028", 2026)).toBe("primary_topic.id:T10028,from_publication_date:2025-07-01,to_publication_date:2026-12-31,has_abstract:true,language:en,type:article|preprint|conference-paper");
    expect(seedOverviewFilter("T10028", 2026)).toBe("primary_topic.id:T10028,publication_year:2022-2026,has_abstract:true,language:en,type:article|preprint|conference-paper|review,title.search.exact:survey OR review OR overview OR tutorial");
  });

  it("rejects a topic id that could add other filters", () => {
    for (const filter of [() => seedTopicFilter("T1,type:review", window), () => seedRecentFilter("T1,type:review", 2026), () => seedOverviewFilter("T1,type:review", 2026)]) expect(filter).toThrow(/Invalid OpenAlex topic id/);
  });
});

describe("toSeedCandidates", () => {
  it("keeps the order and the fields the selection needs", () => {
    expect(toSeedCandidates([work("W2", { doi: "https://doi.org/10.1/ABC", primary_topic: { score: 0.9 } }), work("W1")])).toEqual([
      { openalexId: "W2", title: "Study W2", doi: "10.1/abc", publicationYear: 2025, citationCount: 7, topicFit: 0.9 },
      { openalexId: "W1", title: "Study W1", doi: null, publicationYear: 2025, citationCount: 7, topicFit: 0 },
    ]);
  });

  it("drops overviews, model release notes, short abstracts and works without an id", () => {
    const works = [
      work("W1", { title: "A Survey on Agents" }),
      work("W2", { title: "Agents: a systematic review" }),
      work("W3", {}, 5),
      work("W4", { abstract_inverted_index: null }),
      work("W5", { id: undefined }),
      work("W7", { title: "Qwen3 Technical Report" }),
      work("W8", { title: "GPT-4o System Card" }),
      work("W6", { title: "Reviewer assignment with language models" }),
    ];
    expect(toSeedCandidates(works).map((paper) => paper.openalexId)).toEqual(["W6"]);
  });

  it("keeps only titles that present an overview of a field", () => {
    const titles = ["A Survey on Agents", "Agents: a systematic review", "Agents in medicine: Review", "An Overview of Agents", "Automating code review with agents", "Who reviews? Reviewer assignment", "Agents at work: survey data from teachers", "Agents that plan"];
    expect(toOverviewCandidates(titles.map((title, index) => work(`W${index}`, { title }))).map((paper) => paper.title)).toEqual(titles.slice(0, 4));
  });

  it("tells an overview from a paper that only carries the word", () => {
    const overviews = ["Natural Language Reasoning, A Survey", "Social engineering prevention techniques- A survey", "Persistent Laplacians—A Survey", "Pricing Models: Taxonomy and Comprehensive Survey", "Testing with Models: Survey, Landscape, and Vision"];
    const others = ["Event Management System for Webinars and Survey", "Funding priorities: Results from an international survey", "Tool overview A Petri net tool", "Combating Fraudulent Online Survey Takers", "AI Adoption in SMEs: Survey Based on a Framework"];
    const kept = toOverviewCandidates([...overviews, ...others].map((title, index) => work(`W${index}`, { title }))).map((paper) => paper.title);
    expect(kept).toEqual(overviews);
  });

  it("counts a preprint and its published version once", () => {
    expect(toSeedCandidates([work("W1", { title: "Deep Agents" }), work("W2", { title: "Deep agents." })]).map((paper) => paper.openalexId)).toEqual(["W1"]);
  });
});

describe("titleNamesLens", () => {
  it("accepts hyphens, case and punctuation around the term", () => {
    expect(titleNamesLens("Robot Teaching In-The-Wild: a system", "field-validation")).toBe(true);
    expect(titleNamesLens("Out-of-Distribution Detection", "transfer")).toBe(true);
    expect(titleNamesLens("Mutation testing (Replicability Study)", "reproducibility")).toBe(true);
    expect(titleNamesLens("Learning under Distribution Shift", "transfer")).toBe(true);
    expect(titleNamesLens("Tutoring: a randomized controlled trial", "field-validation")).toBe(true);
  });

  it("needs whole words of the right lens", () => {
    expect(titleNamesLens("Training a reproducible text embedder", "reproducibility")).toBe(false);
    expect(titleNamesLens("Data replication for edge servers", "reproducibility")).toBe(false);
    expect(titleNamesLens("Out-of-Distribution Detection", "field-validation")).toBe(false);
  });
});

describe("rankOverviews", () => {
  const topicPapers = ["Large language models as agents", "Training large language models", "Language models for code"].map((title, index) => candidate(`R${index}`, { title }));
  const titles = (papers: SeedCandidate[]) => papers.map((paper) => paper.title);

  it("puts the overview of the whole topic before a more cited one about a single issue", () => {
    const narrow = candidate("O1", { title: "A Survey of Hallucination in Text Generation", citationCount: 100 });
    const broad = candidate("O2", { title: "A Survey of Large Language Models", citationCount: 60 });
    expect(titles(rankOverviews([narrow, broad], topicPapers))).toEqual([broad.title, narrow.title]);
  });

  it("does not take a barely cited overview or one OpenAlex is unsure about just for its title", () => {
    const cited = candidate("O1", { title: "A Survey of Hallucination", citationCount: 100 });
    const uncited = candidate("O2", { title: "A Survey of Large Language Models", citationCount: 5 });
    const unsure = candidate("O3", { title: "Large Language Models: an overview", citationCount: 100, topicFit: 0.3 });
    expect(rankOverviews([unsure, cited, uncited], topicPapers)[0]).toEqual(cited);
    expect(rankOverviews([unsure], topicPapers)).toEqual([unsure]);
    expect(rankOverviews([], topicPapers)).toEqual([]);
  });

  it("leaves the place empty when nobody has cited the only overview", () => {
    const unread = candidate("O1", { title: "A Survey of Large Language Models", citationCount: 1 });
    expect(rankOverviews([unread], topicPapers)).toEqual([]);
  });
});

describe("rankSeeds", () => {
  const ids = (papers: Array<{ openalexId: string }>) => papers.map((paper) => paper.openalexId);
  const pools = (over: Partial<SeedPools> = {}): SeedPools => ({ overview: many("O", 2), representative: many("R", 6), recent: many("N", 3), lenses: [], ...over });
  /** The papers a brief starts from: the overview and the first five studies. */
  const seeds = (kind: TrendForecastResearchKind | null, over: Partial<SeedPools> = {}) => rankSeeds(kind, pools(over)).slice(0, MAX_SEED_PAPERS + 1);

  it("gives a direction brief an overview, two representative papers, a recent one and two of its kind", () => {
    const result = seeds("transfer", { lenses: [lens("transfer", many("L", 6))] });
    expect(ids(result)).toEqual(["O1", "R1", "R2", "N1", "L1", "L2"]);
    expect(result.map((paper) => paper.role)).toEqual(["overview", "topic", "topic", "recent", "transfer", "transfer"]);
  });

  it("gives a topic brief two papers of different kinds, the most cited first", () => {
    const result = seeds(null, { lenses: [
      lens("transfer", [candidate("T1", { citationCount: 20 }), candidate("T2", { citationCount: 90 })]),
      lens("reproducibility", [candidate("P1", { citationCount: 30 })]),
      lens("field-validation", [candidate("F1", { citationCount: 40 })]),
    ] });
    expect(ids(result)).toEqual(["O1", "R1", "R2", "N1", "F1", "T2"]);
  });

  it("fills a place nothing suits with another representative paper", () => {
    const mentions: LensCandidates = { kind: "transfer", candidates: many("M", 5) };
    expect(ids(seeds("transfer", { lenses: [mentions] }))).toEqual(["O1", "R1", "R2", "R3", "R4", "N1"]);
    expect(ids(seeds("transfer", { recent: [], lenses: [lens("reproducibility", many("P", 5))] }))).toEqual(["O1", "R1", "R2", "R3", "R4", "R5"]);
  });

  it("starts from five studies when the topic has no overview", () => {
    const ranked = rankSeeds("transfer", pools({ overview: [] }));
    expect(ranked.some((paper) => paper.role === "overview")).toBe(false);
    expect(ids(ranked.slice(0, MAX_SEED_PAPERS))).toEqual(["R1", "R2", "R3", "R4", "N1"]);
  });

  it("prefers papers OpenAlex is sure about, and uses the others only when none is left", () => {
    const off = (id: string) => candidate(id, { citationCount: 500, topicFit: 0.4 });
    expect(ids(seeds("transfer", { representative: [off("X1"), ...many("R", 4)], recent: [off("X2"), ...many("N", 1)] }))).toEqual(["O1", "R1", "R2", "R3", "R4", "N1"]);
    expect(ids(seeds("transfer", { representative: [off("X1"), ...many("R", 1)], recent: [off("X2")] }))).toEqual(["O1", "R1", "X1", "X2"]);
  });

  it("never repeats a work found by two queries, and moves on to the next one", () => {
    const shared = candidate("R1", { title: "Agents under domain shift" });
    const result = seeds("transfer", { representative: [shared, ...many("R", 3).slice(1)], recent: [{ ...shared, openalexId: "R1b" }, candidate("N2")], lenses: [{ kind: "transfer", candidates: [shared, ...lens("transfer", [candidate("L2")]).candidates] }] });
    expect(ids(result)).toEqual(["O1", "R1", "R2", "R3", "N2", "L2"]);
  });

  it("keeps a bounded list of reserve studies, a single overview, and gives the same answer twice", () => {
    const wide = pools({ representative: many("R", 25), lenses: [lens("transfer", many("L", 25))] });
    const ranked = rankSeeds("transfer", wide);
    expect(ranked).toHaveLength(MAX_RANKED_SEEDS + 1);
    expect(ids(ranked.slice(6, 8))).toEqual(["L3", "L4"]);
    expect(ranked.filter((paper) => paper.role === "overview")).toHaveLength(1);
    expect(rankSeeds("transfer", wide)).toEqual(ranked);
  });

  it("returns nothing when OpenAlex found nothing", () => {
    expect(rankSeeds(null, { overview: [], representative: [], recent: [], lenses: [] })).toEqual([]);
  });
});
