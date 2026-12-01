import { DOCS_SECTIONS } from "../../docs-section-ids";
import type { DocsModule } from "../../docs.types";
import { paperScoresEn } from "./en";
import { paperScoresVi } from "./vi";

/**
 * How the per-paper numbers are computed. Keep in sync with the backend:
 * - Quality: apps/backend/src/modules/papers/paper-data-quality.ts
 * - Research signal: apps/backend/src/modules/scoring/paper-score.ts
 */
export const PAPER_SCORES_SECTION_IDS = [
  DOCS_SECTIONS.paperQuality,
  DOCS_SECTIONS.paperResearchSignal,
] as const;

export type PaperScoresSectionId = (typeof PAPER_SCORES_SECTION_IDS)[number];

export const paperScoresDocsModule: DocsModule<PaperScoresSectionId> = {
  id: "paper-scores",
  sectionIds: PAPER_SCORES_SECTION_IDS,
  content: { vi: paperScoresVi, en: paperScoresEn },
};
