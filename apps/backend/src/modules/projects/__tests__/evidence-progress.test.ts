import { describe, expect, it } from "vitest";
import { summarizeEvidenceProgress } from "../evidence-progress.js";

describe("summarizeEvidenceProgress", () => {
  it("counts only eligible papers and splits extractions by verification", () => {
    expect(summarizeEvidenceProgress([
      { eligible: true, entries: [{ verificationStatus: "VERIFIED", limitations: "Single site" }, { verificationStatus: "DRAFT", limitations: "" }] },
      { eligible: true, entries: [{ verificationStatus: "NEEDS_VERIFICATION", limitations: "Small sample" }, { verificationStatus: "REVISIT", limitations: "" }] },
      { eligible: true, entries: [] },
      { eligible: false, entries: [{ verificationStatus: "VERIFIED", limitations: "Excluded paper" }] },
    ])).toEqual({ eligiblePapers: 3, papersWithExtraction: 2, extractions: 4, verifiedExtractions: 1, needsVerification: 2, papersWithVerified: 1, verifiedWithLimitations: 1 });
  });

  it("ignores blank limitations on verified extractions", () => {
    expect(summarizeEvidenceProgress([{ eligible: true, entries: [{ verificationStatus: "VERIFIED", limitations: "   " }] }]).verifiedWithLimitations).toBe(0);
  });
});
