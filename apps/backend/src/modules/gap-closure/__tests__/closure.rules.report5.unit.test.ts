import { describe, expect, it } from "vitest";
import { normalizeDoi, quoteAppearsIn, effectiveLabel, calibrationOutcome, falseNoveltyBound, decideClosure } from "../closure.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-014: normalizeDoi — Source identifiers", () => {
  // Remove DOI prefixes and return a lowercase DOI only for a valid identifier.
  // Use the identifier supplied by the paper source.
  it("UT-066 [N] https://doi.org/10.1234/ABC", () => {
    expect(normalizeDoi("https://doi.org/10.1234/ABC")).toBe("10.1234/abc");
  });

  it("UT-067 [N] DOI prefix and surrounding spaces", () => {
    expect(normalizeDoi(" DOI: 10.5678/XY ")).toBe("10.5678/xy");
  });

  it("UT-068 [A] Missing suffix", () => {
    expect(normalizeDoi("10.1234/")).toBe(null);
  });

  it("UT-069 [B] Three digits after the dot", () => {
    expect(normalizeDoi("10.123/A")).toBe(null);
  });

  it("UT-070 [B] Nine digits after the dot", () => {
    expect(normalizeDoi("10.123456789/B")).toBe("10.123456789/b");
  });
});

describe("Report 5 FN-015: quoteAppearsIn — Evidence quotations", () => {
  // Match the quote to the source after normalizing case and spacing. Require at least 20 characters.
  // The source reads “Research evidence supports this finding.”
  it("UT-071 [N] RESEARCH   evidence supports", () => {
    expect(quoteAppearsIn("RESEARCH   evidence supports", "Research evidence supports this finding.")).toBe(true);
  });

  it("UT-072 [A] Research evidence contradicts", () => {
    expect(quoteAppearsIn("Research evidence contradicts", "Research evidence supports this finding.")).toBe(false);
  });

  it("UT-073 [B] First 19 characters", () => {
    expect(quoteAppearsIn("Research evidence s", "Research evidence supports this finding.")).toBe(false);
  });

  it("UT-074 [B] First 20 characters", () => {
    expect(quoteAppearsIn("Research evidence su", "Research evidence supports this finding.")).toBe(true);
  });

  it("UT-075 [A] No quotation supplied", () => {
    expect(quoteAppearsIn(null, "Research evidence supports this finding.")).toBe(false);
  });
});

describe("Report 5 FN-016: effectiveLabel — Screening decisions", () => {
  // Prefer the human decision. Require a verified quote for an AI claim that a paper answers the question.
  // Evaluate one screened paper.
  it("UT-076 [N] Human says PARTIAL. AI says ANSWERS.", () => {
    expect(effectiveLabel({ id: "D1", humanLabel: "PARTIAL", aiLabel: "ANSWERS", aiQuoteVerified: true })).toBe("PARTIAL");
  });

  it("UT-077 [N] AI says ANSWERS with a verified quote.", () => {
    expect(effectiveLabel({ id: "D1", aiLabel: "ANSWERS", aiQuoteVerified: true })).toBe("ANSWERS");
  });

  it("UT-078 [A] AI says ANSWERS without a verified quote.", () => {
    expect(effectiveLabel({ id: "D1", aiLabel: "ANSWERS", aiQuoteVerified: false })).toBeUndefined();
  });

  it("UT-079 [B] AI says UNRELATED without a quote.", () => {
    expect(effectiveLabel({ id: "D1", aiLabel: "UNRELATED" })).toBe("UNRELATED");
  });
});

describe("Report 5 FN-017: calibrationOutcome — Calibration search", () => {
  // Distinguish a missed answer from an incomplete search.
  // Search for a known answer and inspect the screened papers.
  it("UT-080 [N] A reviewer found the answer.", () => {
    expect(calibrationOutcome([{ id: "D1", humanLabel: "ANSWERS" }])).toBe("FOUND");
  });

  it("UT-081 [N] Only unrelated papers were found.", () => {
    expect(calibrationOutcome([{ id: "D1", humanLabel: "UNRELATED" }])).toBe("MISSED");
  });

  it("UT-082 [A] One search failed.", () => {
    expect(calibrationOutcome([], 1)).toBe("PENDING");
  });

  it("UT-083 [B] A paper has no label yet.", () => {
    expect(calibrationOutcome([{ id: "D1" }])).toBe("PENDING");
  });

  it("UT-084 [B] The search returned no papers.", () => {
    expect(calibrationOutcome([])).toBe("MISSED");
  });
});

describe("Report 5 FN-018: falseNoveltyBound — Risk of missing prior work", () => {
  // Add the two risk estimates and cap the result at one.
  // Supply the screening error bound followed by the search error bound.
  it("UT-085 [N] 0.12 and 0.03", () => {
    expect(falseNoveltyBound(0.12, 0.03)).toBe(0.15);
  });

  it("UT-086 [B] Both are zero.", () => {
    expect(falseNoveltyBound(0, 0)).toBe(0);
  });

  it("UT-087 [B] 0.7 and 0.3", () => {
    expect(falseNoveltyBound(0.7, 0.3)).toBe(1);
  });

  it("UT-088 [B] 0.85 and 0.4", () => {
    expect(falseNoveltyBound(0.85, 0.4)).toBe(1);
  });
});

describe("Report 5 FN-048: decideClosure — Research gap decision", () => {
  // Close a gap with a witness. Otherwise check the error bound and record why a decision is withheld.
  // D1 has a human label. The maximum risk is 0.125.
  it("UT-228 [N] D1 answers the question.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "ANSWERS" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: { pHat: 0.0625 },
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "TRANSFER" },
    })).toMatchObject({ decision: "CLOSED", reasons: [], witnessDocumentId: "D1" });
  });

  it("UT-229 [B] The bound equals the limit.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: { pHat: 0.0625 },
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "TRANSFER" },
    })).toMatchObject({ decision: "OPEN_CERTIFIED", reasons: [] });
  });

  it("UT-230 [B] The bound exceeds the limit.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: { pHat: 0.063 },
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "TRANSFER" },
    })).toMatchObject({ decision: "ABSTAIN", reasons: ["BOUND_EXCEEDS_MAX"] });
  });

  it("UT-231 [A] Search failed.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 1,
      maxFalseNovelty: 0.125,
      coverage: { pHat: 0.0625 },
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "TRANSFER" },
    })).toMatchObject({ decision: "ABSTAIN", reasons: ["SEARCH_ERRORS"] });
  });

  it("UT-232 [A] No coverage estimate.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: null,
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "TRANSFER" },
    })).toMatchObject({ decision: "ABSTAIN", reasons: ["NO_COVERAGE"] });
  });

  it("UT-233 [A] Judge type differs.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: { pHat: 0.0625 },
      calibration: { epsHat: 0.0625, judgeKind: "AI", mode: "TRANSFER" },
    })).toMatchObject({ decision: "ABSTAIN", reasons: ["CALIBRATION_JUDGE_MISMATCH"] });
  });

  it("UT-234 [N] In situ calibration needs no transfer estimate.", () => {
    expect(decideClosure({
      documents: [{ id: "D1", humanLabel: "PARTIAL" }],
      searchErrors: 0,
      maxFalseNovelty: 0.125,
      coverage: null,
      calibration: { epsHat: 0.0625, judgeKind: "HUMAN", mode: "IN_SITU" },
    })).toMatchObject({ decision: "OPEN_CERTIFIED", reasons: [] });
  });
});
