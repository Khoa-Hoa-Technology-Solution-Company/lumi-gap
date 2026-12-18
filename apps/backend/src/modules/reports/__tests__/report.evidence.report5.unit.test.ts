import { describe, expect, it } from "vitest";
import { mergeReportEvidence, type ReportEvidencePaper } from "../report.evidence.js";

function paper(id: string, source: ReportEvidencePaper["source"]): ReportEvidencePaper {
  return {
    id,
    source,
    title: `Study ${id}`,
    publicationYear: 2024,
    authorNames: ["Linh"],
    score: 0.9,
    abstractText: "A classroom trial of peer feedback.",
  };
}

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.
describe("Report 5 FN-056: mergeReportEvidence — Report sources", () => {
  // Place selected papers first, omit duplicates and stop at the evidence limit.
  // A, B and C are distinct paper IDs.
  it("UT-265 [N] Keep selection order.", () => {
    const result = mergeReportEvidence({
      selected: [paper("B", "selected"), paper("A", "selected")],
      retrieved: [paper("C", "retrieved")],
      maxPapers: 3,
    });
    expect(result.map(item => item.id)).toEqual(["B", "A", "C"]);
  });

  it("UT-266 [N] B occurs in both sets.", () => {
    const result = mergeReportEvidence({
      selected: [paper("B", "selected")],
      retrieved: [paper("B", "retrieved"), paper("C", "retrieved")],
      maxPapers: 3,
    });
    expect(result.map(item => item.id)).toEqual(["B", "C"]);
  });

  it("UT-267 [B] Limit of one paper.", () => {
    const result = mergeReportEvidence({
      selected: [paper("A", "selected"), paper("B", "selected")],
      retrieved: [paper("C", "retrieved")],
      maxPapers: 1,
    });
    expect(result.map(item => item.id)).toEqual(["A"]);
  });

  it("UT-268 [B] Limit of zero.", () => {
    const result = mergeReportEvidence({
      selected: [paper("B", "selected")],
      retrieved: [paper("C", "retrieved")],
      maxPapers: 0,
    });
    expect(result).toEqual([]);
  });

  it("UT-269 [A] Negative limit.", () => {
    const result = mergeReportEvidence({
      selected: [paper("B", "selected")],
      retrieved: [paper("C", "retrieved")],
      maxPapers: -1,
    });
    expect(result).toEqual([]);
  });

  it("UT-270 [N] Use only retrieved records.", () => {
    const result = mergeReportEvidence({
      selected: [],
      retrieved: [paper("B", "retrieved"), paper("C", "retrieved")],
      maxPapers: 2,
    });
    expect(result.map(item => item.id)).toEqual(["B", "C"]);
  });
});
