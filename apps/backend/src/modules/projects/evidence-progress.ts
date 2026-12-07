import type { EvidenceProgressSummary, EvidenceVerificationStatus } from "@trend/shared-types";

/** Progress of the evidence step over the project's eligible papers. PURE — no I/O. */
export function summarizeEvidenceProgress(
  papers: Array<{ eligible: boolean; entries: Array<{ verificationStatus: EvidenceVerificationStatus; limitations: string }> }>,
): EvidenceProgressSummary {
  const summary: EvidenceProgressSummary = { eligiblePapers: 0, papersWithExtraction: 0, extractions: 0, verifiedExtractions: 0, needsVerification: 0, papersWithVerified: 0, verifiedWithLimitations: 0 };
  for (const paper of papers) {
    if (!paper.eligible) continue;
    summary.eligiblePapers += 1;
    if (paper.entries.length) summary.papersWithExtraction += 1;
    summary.extractions += paper.entries.length;
    const verified = paper.entries.filter(entry => entry.verificationStatus === "VERIFIED");
    summary.verifiedExtractions += verified.length;
    summary.needsVerification += paper.entries.filter(entry => entry.verificationStatus === "DRAFT" || entry.verificationStatus === "NEEDS_VERIFICATION").length;
    if (verified.length) summary.papersWithVerified += 1;
    summary.verifiedWithLimitations += verified.filter(entry => entry.limitations.trim()).length;
  }
  return summary;
}
