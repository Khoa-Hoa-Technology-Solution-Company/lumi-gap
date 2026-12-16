import { describe, expect, it } from "vitest";
import { CompareBodySchema } from "../dto/compare.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-006: CompareBodySchema — Paper comparison", () => {
  // Allow two to four paper IDs and reject empty IDs.
  // Use distinct paper IDs unless a value is missing.
  it("UT-028 [A] Number of paper IDs is 0.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: [] })).toMatchObject({ success: false });
  });

  it("UT-029 [B] Number of paper IDs is 1.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P0"] })).toMatchObject({ success: false });
  });

  it("UT-030 [B] Number of paper IDs is 2.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P0", "P1"] })).toMatchObject({ success: true });
  });

  it("UT-031 [N] Number of paper IDs is 3.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P0", "P1", "P2"] })).toMatchObject({ success: true });
  });

  it("UT-032 [B] Number of paper IDs is 4.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P0", "P1", "P2", "P3"] })).toMatchObject({ success: true });
  });

  it("UT-033 [B] Number of paper IDs is 5.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P0", "P1", "P2", "P3", "P4"] })).toMatchObject({ success: false });
  });

  it("UT-034 [A] One of two IDs is empty.", () => {
    expect(CompareBodySchema.safeParse({ paperIds: ["P1", ""] })).toMatchObject({ success: false });
  });
});
