import { describe, expect, it, vi } from "vitest";
import { DISCOVERY_SYNTHESIS_FAILURE, generateDiscoverySynthesis, parseDiscoverySynthesis } from "../discovery-synthesis.js";

describe("discovery synthesis provider output", () => {
  it("accepts canonical string sections", () => {
    const value = { commonFindings: "Different outcomes [1] [2]", contradictions: "", openQuestions: "Replication? [2]" };
    expect(parseDiscoverySynthesis(value, 2)).toEqual(value);
  });
  it("normalizes provider bullet arrays and redundant citation metadata", () => {
    expect(parseDiscoverySynthesis({ commonFindings: ["Finding [1]", "Another [2]"], contradictions: [], openQuestions: ["Replication? [2]"], citingPaperNumbers: [1, 2] }, 2))
      .toEqual({ commonFindings: "Finding [1]\nAnother [2]", contradictions: "", openQuestions: "Replication? [2]" });
  });

  it("preserves every explicitly cited source when normalizing grouped citations", () => {
    const base = { commonFindings: "Different outcomes [ 1, 2 ]", contradictions: "", openQuestions: "Replication? [2; 1]" };
    expect(parseDiscoverySynthesis(base, 2)).toEqual({
      commonFindings: "Different outcomes [1] [2]", contradictions: "", openQuestions: "Replication? [2] [1]",
    });
    expect(() => parseDiscoverySynthesis({ ...base, commonFindings: "Different outcomes [1, 3]" }, 2)).toThrow("cite existing evidence");
  });
  it("does not invent inline citations from redundant metadata", () => {
    expect(() => parseDiscoverySynthesis({ commonFindings: ["Unsupported claim"], contradictions: [], openQuestions: [], citingPaperNumbers: [1] }, 2)).toThrow("cite existing evidence");
  });
  it("rejects missing, invalid, empty and oversized output", () => {
    const base = { commonFindings: "Finding [1]", contradictions: "", openQuestions: "" };
    for (const invalid of [{}, { ...base, commonFindings: "Finding [3]" }, { ...base, commonFindings: "" }, { ...base, commonFindings: [{ text: "Finding [1]" }] }, { ...base, commonFindings: "a".repeat(10001) + " [1]" }, { ...base, unexpected: true }]) {
      expect(() => parseDiscoverySynthesis(invalid, 2)).toThrow();
    }
  });
});

describe("discovery synthesis recovery", () => {
  const valid = { commonFindings: "Different datasets [1] [2]", contradictions: "", openQuestions: "" };

  it("tries a corrective prompt once when the first result is uncited", async () => {
    const generate = vi.fn(async () => parseDiscoverySynthesis(valid, 2));
    generate.mockImplementationOnce(async () => parseDiscoverySynthesis({ ...valid, commonFindings: "Different datasets" }, 2));

    await expect(generateDiscoverySynthesis(generate)).resolves.toEqual(valid);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenNthCalledWith(2, expect.stringContaining("Regenerate a shorter synthesis"));
  });

  it("ends the job with a safe message when the corrective response is also invalid", async () => {
    const generate = vi.fn(async () => parseDiscoverySynthesis({ ...valid, openQuestions: "Missing citation" }, 2));

    await expect(generateDiscoverySynthesis(generate)).rejects.toMatchObject({ message: DISCOVERY_SYNTHESIS_FAILURE, nonRetryable: true });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("leaves provider failures to the normal retry policy", async () => {
    const error = new Error("Provider unavailable");
    const generate = vi.fn().mockRejectedValue(error);

    await expect(generateDiscoverySynthesis(generate)).rejects.toBe(error);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
