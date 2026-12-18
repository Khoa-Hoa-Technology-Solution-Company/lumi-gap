import type { GapAssessment } from "@trend/shared-types";

export type GapSourceFilter = "all" | "ai" | "team" | "imported";
export type GapAssessmentFilter = "all" | GapAssessment;

export const GAP_SOURCE_FILTERS: Array<[GapSourceFilter, string]> = [
  ["all", "All sources"],
  ["ai", "AI analysis"],
  ["team", "Team proposals"],
  ["imported", "Imported ideas"],
];

/** List-query parameters for a source filter of the project's gap list. */
export function gapSourceQuery(source: GapSourceFilter): { origin?: "HUMAN" | "AI_ASSISTED"; imported?: boolean } {
  if (source === "ai") return { origin: "AI_ASSISTED", imported: false };
  if (source === "team") return { origin: "HUMAN", imported: false };
  if (source === "imported") return { imported: true };
  return {};
}
