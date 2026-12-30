/**
 * Title words that mark a paper as a study of one of the three research kinds. Read by the choice of a brief's starting
 * papers and by the "no study of this kind" label of the forecast, so both mean the same thing by "of this kind".
 */
import type { TrendForecastResearchKind } from "@trend/shared-types";

/**
 * Matched exactly (no stemming). Narrower than LENS_SEARCH_TERMS of the coverage figures on purpose: a bare
 * "replication" also finds data replication, "reproducible" is mostly praise for a tool, "cross-cultural" and
 * "cross-country" are mostly a subject of study, and "real-world data" is a kind of health record. Check a change with
 * eval:brief-seeds and bump SEED_RULES_VERSION.
 */
export const LENS_STUDY_TERMS: Record<TrendForecastResearchKind, readonly string[]> = {
  reproducibility: ["reproducibility", "replicability", "replication study", "conceptual replication", "reproducible evaluation", "re-evaluation"],
  transfer: ["cross-dataset", "domain shift", "distribution shift", "out-of-distribution", "cross-domain generalization", "domain generalization", "domain adaptation", "cross-lingual transfer"],
  "field-validation": ["real-world deployment", "real-world evaluation", "in the wild", "field study", "field trial", "field experiment", "randomized controlled trial", "clinical validation"],
};

/** The terms as an OpenAlex search value: joined with OR, multi-word and hyphenated terms quoted. */
export function lensStudySearch(kind: TrendForecastResearchKind): string {
  return LENS_STUDY_TERMS[kind].map((term) => (/[\s-]/.test(term) ? `"${term}"` : term)).join(" OR ");
}
