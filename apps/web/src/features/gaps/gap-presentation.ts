import type { ResearchGapItem } from "@trend/shared-types";

export type GapStrengthTone = "teal" | "apricot" | "secondary";

export interface GapStrength {
  /** English source label; pass through t(). */
  label: string;
  /** English source explanation; pass through t(). */
  tooltip: string;
  variant: GapStrengthTone;
}

/** Maps the corpus evidence status of a gap to its pill label, tooltip and colour. */
export function gapStrength(status: ResearchGapItem["evidenceStatus"]): GapStrength {
  if (status === "confirmed") {
    return {
      label: "Under-explored",
      tooltip: "Far fewer papers cover both topics than independence would predict. A ranking signal, not proof that the gap is open.",
      variant: "teal",
    };
  }
  if (status === "weak") {
    return {
      label: "Weak signal",
      tooltip: "The system found a possible gap, but corpus evidence is sparse or inconclusive.",
      variant: "apricot",
    };
  }
  return {
    label: "AI-only from report",
    tooltip: "An AI suggestion from a report, without a saved corpus comparison. Human review is still required.",
    variant: "secondary",
  };
}
