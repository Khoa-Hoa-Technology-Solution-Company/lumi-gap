import type { PaperAiScore } from "@trend/shared-types";
import { computePaperScore } from "../scoring/paper-score.js";
import { isAiAnalyzableAbstract } from "./paper-workflow.js";

/**
 * Metadata completeness of an imported (OpenAlex) paper: the share of 7 fields that are present, 0..1.
 * It is not a scientific merit score. The search card shows it as "Quality" and paper-score blends it at 5%.
 * User uploads use the separate six-dimension rubric in paper-quality.ts, which also sets credits.
 *
 * Documented for users at /docs/paper-quality (apps/web/src/features/docs/content/papers): update it with any change here.
 */
export interface DataQualityInput {
  title?: string | null;
  abstractText?: string | null;
  doi?: string | null;
  journalName?: string | null;
  publicationYear?: number | null;
  authorCount: number;
  openAccessUrl?: string | null;
}

export const DATA_QUALITY_FIELDS = 7;

const present = (value: string | null | undefined) => typeof value === "string" && value.trim().length > 0;

export function computeDataQualityScore(input: DataQualityInput): number {
  const checks = [
    present(input.title),
    // A citation stub in the abstract field does not count; the same floor decides AI eligibility.
    isAiAnalyzableAbstract(input.abstractText?.trim()),
    present(input.doi),
    present(input.journalName),
    Number.isInteger(input.publicationYear) && (input.publicationYear ?? 0) > 0,
    input.authorCount > 0,
    present(input.openAccessUrl),
  ];
  return checks.filter(Boolean).length / DATA_QUALITY_FIELDS;
}

export interface ImportedPaperScoreInput extends DataQualityInput {
  citationCount?: number | null;
  fwci?: number | null;
  citationNormalizedPercentile?: unknown;
}

/** dataQualityScore and aiScore for an imported paper, computed together so the 5% metadata share always matches. */
export function computeImportedPaperScores(input: ImportedPaperScoreInput, now = new Date()): { dataQualityScore: number; aiScore: PaperAiScore } {
  const dataQualityScore = computeDataQualityScore(input);
  const percentile = input.citationNormalizedPercentile;
  const aiScore = computePaperScore(
    {
      publicationYear: input.publicationYear ?? 0,
      citationCount: input.citationCount ?? 0,
      dataQualityScore,
      fwci: input.fwci ?? null,
      citationNormalizedPercentile: percentile && typeof percentile === "object" ? percentile as { value?: number | null } : null,
    },
    now.getFullYear(),
    now.toISOString(),
  );
  return { dataQualityScore, aiScore };
}
