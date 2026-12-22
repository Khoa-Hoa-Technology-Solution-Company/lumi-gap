import { describe, expect, it } from "vitest";
import type { TrendForecastResearchKind } from "@trend/shared-types";
import type { OpenAlexWork } from "../../api-sync/providers/openalex.types.js";
import {
  MAX_RANKED_SEEDS,
  MAX_SEED_PAPERS,
  rankSeeds,
  SEED_LENS_KINDS,
  seedLensFilter,
  seedTopicFilter,
  seedWindow,
  titleNamesLens,
  toSeedCandidates,
  type LensCandidates,
  type SeedCandidate,
} from "../research-brief-seeds.rules.js";

const window = { yearFrom: 2024, yearTo: 2026 };

function candidate(id: string, overrides: Partial<SeedCandidate> = {}): SeedCandidate {
  return { openalexId: id, title: `Paper ${id}`, doi: null, publicationYear: 2025, citationCount: 10, ...overrides };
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

  it("rejects a topic id that could add other filters", () => {
    expect(() => seedTopicFilter("T1,type:review", window)).toThrow(/Invalid OpenAlex topic id/);
  });
});

describe("toSeedCandidates", () => {
  it("keeps the order and the fields the selection needs", () => {
    expect(toSeedCandidates([work("W2", { doi: "https://doi.org/10.1/ABC" }), work("W1")])).toEqual([
      { openalexId: "W2", title: "Study W2", doi: "10.1/abc", publicationYear: 2025, citationCount: 7 },
      { openalexId: "W1", title: "Study W1", doi: null, publicationYear: 2025, citationCount: 7 },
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

  it("counts a preprint and its published version once", () => {
    expect(toSeedCandidates([work("W1", { title: "Deep Agents" }), work("W2", { title: "Deep agents." })]).map((paper) => paper.openalexId)).toEqual(["W1"]);
  });
});

describe("titleNamesLens", () => {
  it("accepts hyphens, case and punctuation around the term", () => {
    expect(titleNamesLens("Robot Teaching In-The-Wild: a system", "field-validation")).toBe(true);
    expect(titleNamesLens("Out-of-Distribution Detection", "transfer")).toBe(true);
    expect(titleNamesLens("Mutation testing (Replicability Study)", "reproducibility")).toBe(true);
  });

  it("needs whole words of the right lens", () => {
    expect(titleNamesLens("Training a reproducible text embedder", "reproducibility")).toBe(false);
    expect(titleNamesLens("Data replication for edge servers", "reproducibility")).toBe(false);
    expect(titleNamesLens("Out-of-Distribution Detection", "field-validation")).toBe(false);
  });
});

describe("rankSeeds", () => {
  const ids = (papers: Array<{ openalexId: string }>) => papers.map((paper) => paper.openalexId);
  const seeds = (...args: Parameters<typeof rankSeeds>) => rankSeeds(...args).slice(0, MAX_SEED_PAPERS);

  it("gives a direction brief three papers of its lens, then two representative ones", () => {
    const result = seeds("transfer", many("R", 6), [lens("transfer", many("L", 6))]);
    expect(ids(result)).toEqual(["L1", "L2", "L3", "R1", "R2"]);
    expect(result.map((paper) => paper.lens)).toEqual(["transfer", "transfer", "transfer", null, null]);
  });

  it("gives a topic brief one paper per lens, then two representative ones", () => {
    const result = seeds(null, many("R", 6), [lens("transfer", many("T", 3)), lens("reproducibility", many("P", 3)), lens("field-validation", many("F", 3))]);
    expect(ids(result)).toEqual(["F1", "P1", "T1", "R1", "R2"]);
  });

  it("uses representative papers instead of ones that only mention the lens in the abstract", () => {
    const mentions: LensCandidates = { kind: "transfer", candidates: [...many("M", 5), ...lens("transfer", many("L", 1)).candidates] };
    const ranked = rankSeeds("transfer", many("R", 6), [mentions]);
    expect(ids(ranked)).toEqual(["L1", "R1", "R2", "R3", "R4", "R5", "R6"]);
  });

  it("ignores papers of a lens the brief did not ask for", () => {
    expect(ids(seeds("transfer", many("R", 5), [lens("reproducibility", many("P", 5))]))).toEqual(["R1", "R2", "R3", "R4", "R5"]);
  });

  it("fills from the lens when the topic has too few representative papers", () => {
    expect(ids(seeds("transfer", many("R", 1), [lens("transfer", many("L", 6))]))).toEqual(["L1", "L2", "L3", "R1", "L4"]);
  });

  it("never repeats a work found by two queries, and moves on to the next one", () => {
    const shared = candidate("X", { title: "Reproducibility in the wild" });
    const result = seeds(null, [shared, ...many("R", 4)], [
      { kind: "field-validation", candidates: [shared] },
      { kind: "reproducibility", candidates: [{ ...shared, openalexId: "X2" }, candidate("P2", { title: "A replication study" })] },
    ]);
    expect(ids(result)).toEqual(["X", "P2", "R1", "R2", "R3"]);
  });

  it("keeps a bounded list of reserves and gives the same answer twice", () => {
    const args = ["transfer", many("R", 25), [lens("transfer", many("L", 25))]] as const;
    const ranked = rankSeeds(...args);
    expect(ranked).toHaveLength(MAX_RANKED_SEEDS);
    expect(ids(ranked.slice(5, 7))).toEqual(["L4", "L5"]);
    expect(rankSeeds(...args)).toEqual(ranked);
  });

  it("returns nothing when OpenAlex found nothing", () => {
    expect(rankSeeds(null, [], [])).toEqual([]);
  });
});
