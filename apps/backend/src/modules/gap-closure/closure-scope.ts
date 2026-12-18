import { createHash } from "node:crypto";
import { AppError } from "../../common/exceptions/app-error.js";
import type { ResearchGap } from "../../generated/prisma/client.js";

const facetKeys = ["population", "intervention", "comparison", "outcome", "context"] as const;

function facetValues(value: unknown) {
  const facets = (value ?? {}) as Record<string, unknown>;
  return facetKeys.map(key => typeof facets[key] === "string" ? facets[key].trim() : "");
}

type GapScope = Pick<ResearchGap, "description" | "scope" | "assumptions" | "suggestedResearchQuestion"> & { questionFacets: unknown };

export function gapScopeHash(gap: GapScope) {
  return createHash("sha256").update(JSON.stringify([
    gap.description.trim(), gap.scope?.trim() ?? "", gap.assumptions.trim(),
    gap.suggestedResearchQuestion?.trim() ?? "", facetValues(gap.questionFacets),
  ])).digest("hex");
}

export function closureMatchesGap(gap: GapScope, check: { gapScopeHash: string | null; question: string; facets: unknown }) {
  return check.gapScopeHash === gapScopeHash(gap)
    && Boolean(gap.suggestedResearchQuestion?.trim())
    && gap.suggestedResearchQuestion?.trim() === check.question.trim()
    && JSON.stringify(facetValues(gap.questionFacets)) === JSON.stringify(facetValues(check.facets));
}

export function assertGapNotClosed(gap: { closureStatus: string }) {
  if (gap.closureStatus === "CLOSED") throw AppError.conflict("A closure check found an answer to this gap. Revise the question or scope before continuing");
}

export const clearGapClosure = { closureStatus: "NOT_CHECKED", latestClosureCheckId: null } as const;
export const WITNESS_EVIDENCE_TYPE = "CLOSURE_WITNESS";
