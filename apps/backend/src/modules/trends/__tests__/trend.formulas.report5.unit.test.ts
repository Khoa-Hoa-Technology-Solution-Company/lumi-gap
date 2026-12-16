import { describe, expect, it } from "vitest";
import { fillMissingYears, yoyGrowthPct, cagrPct, linearSlope, truncateToCompleteYears } from "../trend.formulas.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-009: fillMissingYears — Annual publication counts", () => {
  // Sort local counts and fill gaps within the requested years with zero.
  // Read the output as an ordered list of years with paper counts.
  it("UT-044 [N] 2022 has 8 papers and 2020 has 2.", () => {
    expect(fillMissingYears([{ year: 2022, count: 8 }, { year: 2020, count: 2 }])).toEqual([{ year: 2020, count: 2 }, { year: 2021, count: 0 }, { year: 2022, count: 8 }]);
  });

  it("UT-045 [B] No records or year limits.", () => {
    expect(fillMissingYears([])).toEqual([]);
  });

  it("UT-046 [B] No records from 2020 to 2021.", () => {
    expect(fillMissingYears([], 2020, 2021)).toEqual([{ year: 2020, count: 0 }, { year: 2021, count: 0 }]);
  });

  it("UT-047 [N] Limit counts of 2, 5 and 9 to 2021.", () => {
    expect(fillMissingYears([{ year: 2020, count: 2 }, { year: 2021, count: 5 }, { year: 2022, count: 9 }], 2021, 2021)).toEqual([{ year: 2021, count: 5 }]);
  });
});

describe("Report 5 FN-010: yoyGrowthPct — Annual growth", () => {
  // Calculate the percentage change over the last year. Use one as the minimum denominator.
  // Counts start in 2020 and follow consecutive years.
  it("UT-048 [N] Annual counts of 10, 15", () => {
    expect(yoyGrowthPct([{ year: 2020, count: 10 }, { year: 2021, count: 15 }])).toBe(50);
  });

  it("UT-049 [N] Annual counts of 20, 10", () => {
    expect(yoyGrowthPct([{ year: 2020, count: 20 }, { year: 2021, count: 10 }])).toBe(-50);
  });

  it("UT-050 [B] Annual counts of 0, 5", () => {
    expect(yoyGrowthPct([{ year: 2020, count: 0 }, { year: 2021, count: 5 }])).toBe(500);
  });

  it("UT-051 [B] Annual counts of 7", () => {
    expect(yoyGrowthPct([{ year: 2020, count: 7 }])).toBe(0);
  });

  it("UT-052 [B] Annual counts of 10, 0", () => {
    expect(yoyGrowthPct([{ year: 2020, count: 10 }, { year: 2021, count: 0 }])).toBe(-100);
  });
});

describe("Report 5 FN-011: cagrPct — Compound annual growth", () => {
  // Return an annual percentage only when there is a time span and a positive base.
  // Counts start in 2020 and follow consecutive years.
  it("UT-053 [N] Annual counts of 10, 20, 40", () => {
    expect(cagrPct([{ year: 2020, count: 10 }, { year: 2021, count: 20 }, { year: 2022, count: 40 }])).toBe(100);
  });

  it("UT-054 [N] Annual counts of 8, 4", () => {
    expect(cagrPct([{ year: 2020, count: 8 }, { year: 2021, count: 4 }])).toBe(-50);
  });

  it("UT-055 [B] Annual counts of 0, 6", () => {
    expect(cagrPct([{ year: 2020, count: 0 }, { year: 2021, count: 6 }])).toBe(null);
  });

  it("UT-056 [B] Annual counts of 8", () => {
    expect(cagrPct([{ year: 2020, count: 8 }])).toBe(null);
  });

  it("UT-057 [N] Annual counts of 3, 3", () => {
    expect(cagrPct([{ year: 2020, count: 3 }, { year: 2021, count: 3 }])).toBe(0);
  });
});

describe("Report 5 FN-012: linearSlope — Change in paper counts", () => {
  // Estimate the change in papers per year from the local series.
  // Counts start in 2020 and follow consecutive years.
  it("UT-058 [N] Annual counts of 2, 4, 6", () => {
    expect(linearSlope([{ year: 2020, count: 2 }, { year: 2021, count: 4 }, { year: 2022, count: 6 }])).toBe(2);
  });

  it("UT-059 [N] Annual counts of 8, 5, 2", () => {
    expect(linearSlope([{ year: 2020, count: 8 }, { year: 2021, count: 5 }, { year: 2022, count: 2 }])).toBe(-3);
  });

  it("UT-060 [B] Annual counts of 7", () => {
    expect(linearSlope([{ year: 2020, count: 7 }])).toBe(0);
  });

  it("UT-061 [N] Annual counts of 4, 4, 4", () => {
    expect(linearSlope([{ year: 2020, count: 4 }, { year: 2021, count: 4 }, { year: 2022, count: 4 }])).toBe(0);
  });
});

describe("Report 5 FN-055: truncateToCompleteYears — Partial calendar years", () => {
  // Exclude observations after the last complete year from the trend calculation.
  // The source has observations for 2020, 2021 and 2022.
  it("UT-261 [B] Last complete year is 2022", () => {
    expect(truncateToCompleteYears([{ year: 2020, count: 2 }, { year: 2021, count: 5 }, { year: 2022, count: 9 }], 2022).map(point => point.year)).toEqual([2020, 2021, 2022]);
  });

  it("UT-262 [N] Last complete year is 2021", () => {
    expect(truncateToCompleteYears([{ year: 2020, count: 2 }, { year: 2021, count: 5 }, { year: 2022, count: 9 }], 2021).map(point => point.year)).toEqual([2020, 2021]);
  });

  it("UT-263 [B] Last complete year is 2019", () => {
    expect(truncateToCompleteYears([{ year: 2020, count: 2 }, { year: 2021, count: 5 }, { year: 2022, count: 9 }], 2019).map(point => point.year)).toEqual([]);
  });

  it("UT-264 [B] Last complete year is 2020", () => {
    expect(truncateToCompleteYears([{ year: 2020, count: 2 }, { year: 2021, count: 5 }, { year: 2022, count: 9 }], 2020).map(point => point.year)).toEqual([2020]);
  });
});
