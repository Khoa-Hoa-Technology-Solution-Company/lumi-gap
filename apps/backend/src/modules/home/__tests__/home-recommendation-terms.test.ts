import { describe, expect, it } from "vitest";
import { recommendationTermPattern } from "../home-research.service.js";

/** PostgreSQL `~*` and a case-insensitive RegExp read these patterns the same way. */
const matches = (term: string, text: string) => new RegExp(recommendationTermPattern(term), "i").test(text);

describe("home recommendation terms", () => {
  it("matches from the start of a word, so a plural still counts", () => {
    expect(matches("neural network", "Graph Neural Networks for Traffic")).toBe(true);
    expect(matches("learning", "Meta-learning at scale")).toBe(true);
    expect(matches("learning", "Unlearning in LLMs")).toBe(false);
  });

  it("a short term must be a whole word", () => {
    expect(matches("AI", "Trustworthy AI-driven care")).toBe(true);
    expect(matches("AI", "Training blockchain models")).toBe(false);
    expect(matches("AI", "Aid for rural schools")).toBe(false);
  });

  it("treats punctuation in a term as plain text", () => {
    expect(matches("C++", "Safer C++ code")).toBe(true);
    expect(matches("(a|b", "a or b")).toBe(false);
    expect(matches(".*", "anything")).toBe(false);
  });
});
