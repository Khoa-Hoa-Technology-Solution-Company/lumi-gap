import type { Paper, PaperTopic } from "@trend/shared-types";

export function getBestTaxonomyTopic(topics: PaperTopic[]): PaperTopic | null {
  if (!topics || topics.length === 0) return null;
  const hasHierarchy = (topic: PaperTopic) => Boolean(
    topic.domainName || topic.fieldName || topic.subfieldName,
  );

  return topics.find((topic) => topic.isPrimary)
    ?? topics.find(hasHierarchy)
    ?? topics[0]
    ?? null;
}

/** "Top 3%" style figure from the OpenAlex citation percentile (0..1); undefined when absent. */
export function getTopPercent(percentile: number | undefined | null): number | undefined {
  if (percentile === undefined || percentile === null || !Number.isFinite(percentile)) return undefined;
  return Math.min(100, Math.max(1, Math.round((1 - percentile) * 100)));
}

export function isPaperOpenAccess(paper: Pick<Paper, "openAccessUrl" | "openAccessStatus">): boolean {
  return Boolean(paper.openAccessUrl || (paper.openAccessStatus && paper.openAccessStatus !== "closed" && paper.openAccessStatus !== "unknown"));
}

export function stripDoiPrefix(doi: string): string {
  return doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
}

export function stripOpenAlexPrefix(id: string): string {
  return id.replace(/^https?:\/\/openalex\.org\//i, "");
}
