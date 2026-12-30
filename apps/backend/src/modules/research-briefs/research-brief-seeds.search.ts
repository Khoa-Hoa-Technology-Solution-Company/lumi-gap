/** Reads the candidates for a brief's starting papers from OpenAlex. Shared by the selection job and the eval scripts. */
import type { TrendForecastResearchKind } from "@trend/shared-types";
import { fetchOpenAlexPage } from "../api-sync/providers/openalex.client.js";
import type { OpenAlexWork } from "../api-sync/providers/openalex.types.js";
import {
  SEED_CANDIDATES_PER_QUERY,
  seedLensFilter,
  seedOverviewFilter,
  seedRecentFilter,
  seedTopicFilter,
  seedWindow,
  toOverviewCandidates,
  toSeedCandidates,
  type SeedPools,
} from "./research-brief-seeds.rules.js";

export interface SeedSearch {
  pools: SeedPools;
  /** Papers of the topic that met the filters of the representative query. */
  eligiblePapers: number;
  /** Papers each lens query matched, in the order of `kinds`. */
  lensTotals: number[];
  works: OpenAlexWork[];
}

/** Three requests for the topic and one per lens, sent together. */
export async function searchSeedPools(topicId: string, kinds: readonly TrendForecastResearchKind[], decisionYear: number): Promise<SeedSearch> {
  const window = seedWindow(decisionYear);
  const search = (filterExpression: string, sort?: string) => fetchOpenAlexPage({ filterExpression, sort, cursor: "*", perPage: SEED_CANDIDATES_PER_QUERY });
  const [representative, recent, overview, lenses] = await Promise.all([
    search(seedTopicFilter(topicId, window), "cited_by_count:desc"),
    search(seedRecentFilter(topicId, decisionYear), "cited_by_count:desc"),
    search(seedOverviewFilter(topicId, decisionYear), "cited_by_count:desc"),
    Promise.all(kinds.map((kind) => search(seedLensFilter(topicId, window, kind)))),
  ]);
  return {
    pools: {
      overview: toOverviewCandidates(overview.results),
      representative: toSeedCandidates(representative.results),
      recent: toSeedCandidates(recent.results),
      lenses: lenses.map((page, index) => ({ kind: kinds[index]!, candidates: toSeedCandidates(page.results) })),
    },
    eligiblePapers: representative.total,
    lensTotals: lenses.map((page) => page.total),
    works: [representative, recent, overview, ...lenses].flatMap((page) => page.results),
  };
}
