import { describe, expect, it } from "vitest";
import { parseCitedIds, sanitizeIds } from "../grounding.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-019: parseCitedIds — Cited sources", () => {
  // Match citations to available papers in order of first mention. Ignore unknown references.
  // The evidence list contains P1, P2 and P3 in that order.
  it("UT-089 [N] Sources [2, 1] and [2] again.", () => {
    expect(parseCitedIds("[2, 1] and [2]", ["P1", "P2", "P3"])).toEqual(["P2", "P1"]);
  });

  it("UT-090 [A] References [0] and [4].", () => {
    expect(parseCitedIds("[0] and [4]", ["P1", "P2", "P3"])).toEqual([]);
  });

  it("UT-091 [B] Last source [3].", () => {
    expect(parseCitedIds("[3]", ["P1", "P2", "P3"])).toEqual(["P3"]);
  });

  it("UT-092 [A] A citation occurs only inside code.", () => {
    expect(parseCitedIds("`[2]`", ["P1", "P2", "P3"])).toEqual([]);
  });

  it("UT-093 [N] One available and one missing source.", () => {
    expect(parseCitedIds("[2, 5]", ["P1", "P2", "P3"])).toEqual(["P2"]);
  });
});

describe("Report 5 FN-020: sanitizeIds — Allowed evidence", () => {
  // Keep only distinct identifiers from the permitted set.
  // The user may access P1 and P2.
  it("UT-094 [N] P2 followed by P1", () => {
    expect(sanitizeIds(["P2", "P1"], new Set(["P1", "P2"]))).toEqual(["P2", "P1"]);
  });

  it("UT-095 [A] P3 is private.", () => {
    expect(sanitizeIds(["P3"], new Set(["P1", "P2"]))).toEqual([]);
  });

  it("UT-096 [B] P1 occurs twice.", () => {
    expect(sanitizeIds(["P1", "P1"], new Set(["P1", "P2"]))).toEqual(["P1"]);
  });

  it("UT-097 [B] No references", () => {
    expect(sanitizeIds([], new Set(["P1", "P2"]))).toEqual([]);
  });
});
