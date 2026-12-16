import { describe, expect, it } from "vitest";
import { isRerankRequested, isAutoTagsRequested } from "../dto/search.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-007: isRerankRequested — Search result ranking", () => {
  // Enable AI ranking when the request explicitly selects it.
  // Read the ranking option before search runs.
  it("UT-035 [N] The value is yes.", () => {
    expect(isRerankRequested("yes")).toBe(true);
  });

  it("UT-036 [N] The value is false.", () => {
    expect(isRerankRequested(false)).toBe(false);
  });

  it("UT-037 [B] The parameter is absent.", () => {
    expect(isRerankRequested(undefined)).toBe(false);
  });

  it("UT-038 [B] The parameter has no value.", () => {
    expect(isRerankRequested("")).toBe(true);
  });

  it("UT-039 [A] Unrecognized value", () => {
    expect(isRerankRequested("abc")).toBe(false);
  });
});

describe("Report 5 FN-008: isAutoTagsRequested — Automatic search tags", () => {
  // Enable tags by default and respect the final choice when the parameter repeats.
  // Read the tagging option from the query.
  it("UT-040 [N] Tags are on.", () => {
    expect(isAutoTagsRequested("on")).toBe(true);
  });

  it("UT-041 [N] Tags are off.", () => {
    expect(isAutoTagsRequested("OFF")).toBe(false);
  });

  it("UT-042 [B] No option supplied", () => {
    expect(isAutoTagsRequested(undefined)).toBe(true);
  });

  it("UT-043 [B] The query sends yes and then no.", () => {
    expect(isAutoTagsRequested(["yes", "no"])).toBe(false);
  });
});
