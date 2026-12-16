import { describe, expect, it } from "vitest";
import { canViewGapValidation } from "../gap-validation.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-057: canViewGapValidation — Sharing gap evidence", () => {
  // Share evidence with independent experts only when the owner has requested validation.
  // Each viewer holds only the role shown.
  it("UT-271 [N] Owner views DRAFT", () => {
    expect(canViewGapValidation({ isCreator: true, isProjectMember: false, isExpert: false }, "DRAFT")).toBe(true);
  });

  it("UT-272 [N] Member views CANDIDATE", () => {
    expect(canViewGapValidation({ isCreator: false, isProjectMember: true, isExpert: false }, "CANDIDATE")).toBe(true);
  });

  it("UT-273 [A] Expert views CANDIDATE", () => {
    expect(canViewGapValidation({ isCreator: false, isProjectMember: false, isExpert: true }, "CANDIDATE")).toBe(false);
  });

  it("UT-274 [B] Expert views UNDER_VALIDATION", () => {
    expect(canViewGapValidation({ isCreator: false, isProjectMember: false, isExpert: true }, "UNDER_VALIDATION")).toBe(true);
  });

  it("UT-275 [N] Expert views VALIDATED", () => {
    expect(canViewGapValidation({ isCreator: false, isProjectMember: false, isExpert: true }, "VALIDATED")).toBe(true);
  });

  it("UT-276 [A] Outsider views VALIDATED", () => {
    expect(canViewGapValidation({ isCreator: false, isProjectMember: false, isExpert: false }, "VALIDATED")).toBe(false);
  });
});
