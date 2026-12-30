import { describe, expect, it } from "vitest";
import { hasScreeningFocus } from "../screening-ai.service.js";

describe("what AI screening needs to know about a project", () => {
  it("accepts a settled question, or the starting direction before there is one", () => {
    expect(hasScreeningFocus({ researchQuestions: ["Does it transfer?"] })).toBe(true);
    expect(hasScreeningFocus({ researchQuestions: [], questionOptions: [{ id: "q1", text: "Does it transfer?" }] })).toBe(true);
    expect(hasScreeningFocus({ researchQuestions: [], researchObjectives: ["Look at how methods transfer"] })).toBe(true);
  });

  it("refuses when the project says nothing about what it looks for", () => {
    expect(hasScreeningFocus({ researchQuestions: [], questionOptions: [], researchObjectives: [] })).toBe(false);
    expect(hasScreeningFocus({ researchQuestions: [] })).toBe(false);
  });
});
