import { describe, expect, it } from "vitest";
import { computeDataQualityScore, computeImportedPaperScores } from "../paper-data-quality.js";

const complete = {
  title: "Attention Is All You Need",
  abstractText: "a".repeat(300),
  doi: "10.48550/arxiv.1706.03762",
  journalName: "NeurIPS",
  publicationYear: 2017,
  authorCount: 8,
  openAccessUrl: "https://arxiv.org/pdf/1706.03762",
};

describe("computeDataQualityScore", () => {
  it("scores a complete record 1 and an empty one 0", () => {
    expect(computeDataQualityScore(complete)).toBe(1);
    expect(computeDataQualityScore({ authorCount: 0 })).toBe(0);
  });

  it("counts each of the 7 fields once", () => {
    expect(computeDataQualityScore({ ...complete, openAccessUrl: null })).toBeCloseTo(6 / 7);
    expect(computeDataQualityScore({ ...complete, journalName: "  ", doi: "" })).toBeCloseTo(5 / 7);
    expect(computeDataQualityScore({ ...complete, authorCount: 0, publicationYear: 0 })).toBeCloseTo(5 / 7);
  });

  it("does not count a citation stub as an abstract", () => {
    expect(computeDataQualityScore({ ...complete, abstractText: "Proceedings of the 2023 Workshop, pp. 1-10." })).toBeCloseTo(6 / 7);
  });
});

describe("computeImportedPaperScores", () => {
  const now = new Date("2026-11-30T00:00:00.000Z");

  it("feeds the same dataQualityScore into aiScore", () => {
    const { dataQualityScore, aiScore } = computeImportedPaperScores({ ...complete, openAccessUrl: null, citationCount: 156 }, now);
    expect(dataQualityScore).toBeCloseTo(6 / 7);
    expect(aiScore.metadataQualityScore).toBe(0.86);
    expect(aiScore.scoreBasis).toBe("citations-per-year-fallback");
    expect(aiScore.computedAt).toBe(now.toISOString());
    expect(aiScore.finalScore).toBeGreaterThan(0);
  });

  it("uses OpenAlex percentile and FWCI when present and ignores a malformed percentile", () => {
    expect(computeImportedPaperScores({ ...complete, fwci: 1, citationNormalizedPercentile: { value: 0.9 } }, now).aiScore.scoreBasis).toBe("openalex-percentile-fwci");
    expect(computeImportedPaperScores({ ...complete, citationNormalizedPercentile: "0.9" }, now).aiScore.scoreBasis).toBe("citations-per-year-fallback");
  });
});
