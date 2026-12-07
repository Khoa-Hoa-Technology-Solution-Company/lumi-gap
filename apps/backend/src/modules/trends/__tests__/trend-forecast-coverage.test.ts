import { describe, expect, it } from "vitest";
import type { LensCoverage } from "@trend/shared-types";
import { MIN_MEDIAN_FIGURES, buildLensCoverage, coverageWindow, lensMedians, lensSearchClause, opportunityLabel, storedCoverage } from "../trend-forecast-coverage.js";

const at = new Date("2026-12-07T00:00:00Z");
const cov = (kind: LensCoverage["kind"], coverage: number | null): LensCoverage => ({ kind, yearFrom: 2023, yearTo: 2025, topicPapers: 100, lensPapers: Math.round((coverage ?? 0) * 100), coverage, searchTerms: [], computedAt: at.toISOString() });

describe("lensSearchClause", () => {
  it("joins terms with OR and quotes multi-word or hyphenated terms", () => {
    expect(lensSearchClause("reproducibility")).toBe('title_and_abstract.search:replication OR reproducibility OR reproducible OR reproduce OR "re-implementation"');
    expect(lensSearchClause("field-validation")).toContain('"in the wild"');
    expect(lensSearchClause("transfer")).not.toContain(",");
  });
});

describe("coverageWindow", () => {
  it("covers the last three complete years", () => {
    expect(coverageWindow(2025)).toEqual({ yearFrom: 2023, yearTo: 2025 });
  });
});

describe("buildLensCoverage", () => {
  it("sums the window years only and computes the share", () => {
    const topic = new Map([[2022, 999], [2023, 100], [2024, 200], [2025, 300]]);
    const lens = new Map([[2022, 50], [2023, 10], [2024, 20], [2025, 30]]);
    const out = buildLensCoverage("transfer", { yearFrom: 2023, yearTo: 2025 }, topic, lens, at);
    expect(out).toMatchObject({ kind: "transfer", topicPapers: 600, lensPapers: 60, coverage: 0.1, computedAt: at.toISOString() });
    expect(out.searchTerms.length).toBeGreaterThan(0);
  });

  it("returns null coverage for a topic without papers and clamps an inconsistent lens count", () => {
    expect(buildLensCoverage("transfer", { yearFrom: 2023, yearTo: 2025 }, new Map(), new Map(), at).coverage).toBeNull();
    expect(buildLensCoverage("transfer", { yearFrom: 2023, yearTo: 2025 }, new Map([[2024, 5]]), new Map([[2024, 9]]), at)).toMatchObject({ lensPapers: 5, coverage: 1 });
  });
});

describe("opportunityLabel", () => {
  it("labels only rising topics by coverage against the lens median", () => {
    expect(opportunityLabel("likely", cov("transfer", 0.02), 0.05)).toBe("rising_low_coverage");
    expect(opportunityLabel("possible", cov("transfer", 0.05), 0.05)).toBe("rising_covered");
    expect(opportunityLabel("unlikely", cov("transfer", 0.01), 0.05)).toBe("unclear_momentum");
    expect(opportunityLabel("likely", null, 0.05)).toBe("coverage_unknown");
    expect(opportunityLabel("likely", cov("transfer", 0.01), null)).toBe("coverage_not_comparable");
    expect(opportunityLabel("likely", cov("transfer", null), null)).toBe("coverage_unknown");
    expect(opportunityLabel("unlikely", cov("transfer", 0.01), null)).toBe("unclear_momentum");
  });
});

describe("lensMedians", () => {
  it("computes a median per lens over directions that have a figure, when there are at least 5", () => {
    const medians = lensMedians([
      ...[0.1, 0.3, 0.2, 0.4, 0.05].map((value) => ({ kind: "transfer" as const, coverage: cov("transfer", value) })),
      { kind: "transfer", coverage: null },
      { kind: "reproducibility", coverage: cov("reproducibility", 0.02) },
    ]);
    expect(medians.get("transfer")).toBeCloseTo(0.2);
    expect(MIN_MEDIAN_FIGURES).toBe(5);
    expect(medians.get("reproducibility")).toBeNull();
    expect(medians.get("field-validation")).toBeNull();
  });

  it("returns null with four figures", () => {
    const items = [0.1, 0.2, 0.3, 0.4].map((value) => ({ kind: "transfer" as const, coverage: cov("transfer", value) }));
    expect(lensMedians(items).get("transfer")).toBeNull();
  });
});

describe("storedCoverage", () => {
  it("keeps only well-formed lens entries", () => {
    expect(storedCoverage({ transfer: cov("transfer", 0.1), other: { topicPapers: 1 }, reproducibility: "x" })).toEqual({ transfer: cov("transfer", 0.1) });
    expect(storedCoverage(null)).toEqual({});
    expect(storedCoverage([])).toEqual({});
  });
});
