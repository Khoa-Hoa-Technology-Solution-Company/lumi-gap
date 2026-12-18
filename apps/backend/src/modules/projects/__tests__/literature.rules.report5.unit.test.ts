import { describe, expect, it } from "vitest";
import { distinctPaperCount } from "../literature.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-026: distinctPaperCount — Distinct evidence sources", () => {
  // Count each paper once when several extracts refer to it.
  // Each extract carries a paper ID.
  it("UT-126 [N] P1 and P2", () => {
    expect(distinctPaperCount([{ paperId: "P1" }, { paperId: "P2" }])).toBe(2);
  });

  it("UT-127 [B] Three extracts from P1", () => {
    expect(distinctPaperCount([{ paperId: "P1" }, { paperId: "P1" }, { paperId: "P1" }])).toBe(1);
  });

  it("UT-128 [B] No extracts", () => {
    expect(distinctPaperCount([])).toBe(0);
  });

  it("UT-129 [N] P1, P2, P1 and P3", () => {
    expect(distinctPaperCount([{ paperId: "P1" }, { paperId: "P2" }, { paperId: "P1" }, { paperId: "P3" }])).toBe(3);
  });
});
