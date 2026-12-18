import type { ISODateString } from "./common.js";
import type { LensCoverage, TrendForecastLanguage, TrendForecastOutlook, TrendForecastResearchKind, TrendForecastSignals } from "./trend.js";

/**
 * Research brief: the context a user carries from a trend forecast to a research project.
 * Spec: docs/superpowers/specs/2026-12-07-trend-to-project-journey-design.md.
 */
export type ResearchBriefStatus = "DRAFT" | "CONVERTED" | "ARCHIVED";
export type ResearchBriefSourceKind = "FORECAST_DIRECTION" | "FORECAST_TOPIC" | "TOPIC_TREND";

/** The forecast facts a brief was created from, copied so the brief outlives pruned forecast runs. */
export interface ResearchBriefSourceSnapshot {
  decisionYear: number;
  horizon: number;
  dataCutoff: ISODateString;
  scopeVersion: string;
  probability: number;
  outlook: TrendForecastOutlook;
  signals: TrendForecastSignals;
  /** Template question, scope, evidence and search query of the forecast direction; absent for a topic without one. */
  direction?: { kind: TrendForecastResearchKind; researchQuestion: string; scope: string; evidenceToSeek: string; searchQuery: string };
}

/** One candidate research question. */
export interface ResearchBriefQuestion {
  question: string;
  scope: string;
  evidenceToSeek: string;
  /** Why the question is timely, citing only forecast numbers; empty for template questions. */
  whyNow: string;
  /** Public ids of seed papers the question builds on. */
  paperIds: string[];
  kind: TrendForecastResearchKind | null;
  /** template: the forecast's rule-based question; ai: rewritten by the LLM. */
  origin: "template" | "ai";
}

export interface ResearchBriefSelectedQuestion extends Omit<ResearchBriefQuestion, "origin"> {
  /** True once the user changed the text. */
  edited: boolean;
}

export interface ResearchBriefSeedPaper {
  id: string;
  title: string;
  publicationYear: number | null;
  citationCount: number;
  doi: string | null;
}

export interface ResearchBrief {
  id: string;
  status: ResearchBriefStatus;
  sourceKind: ResearchBriefSourceKind;
  forecastRunId: string | null;
  topicId: string;
  topicName: string;
  subfieldName: string | null;
  directionKind: TrendForecastResearchKind | null;
  language: TrendForecastLanguage;
  source: ResearchBriefSourceSnapshot;
  seedPapers: ResearchBriefSeedPaper[];
  questions: ResearchBriefQuestion[];
  selectedQuestion: ResearchBriefSelectedQuestion | null;
  /** AI question generation: template until requested; poll the brief while queued or running. */
  questionsStatus: ResearchBriefQuestionsStatus;
  /** Why the last generation failed (credit refunded); null otherwise. */
  questionsError: string | null;
  /** Literature coverage per lens (one for a direction brief, three for a topic brief); empty until computed. */
  coverage: LensCoverage[];
  /** Latest gap analysis started from this brief, with its status; null before one runs. */
  gapAnalysis: { id: string; status: string; gapCount: number } | null;
  projectId: string | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export type ResearchBriefSummary = Pick<ResearchBrief, "id" | "status" | "topicId" | "topicName" | "subfieldName" | "directionKind" | "projectId" | "createdAt" | "updatedAt"> & {
  probability: number;
  selectedQuestion: string | null;
};

/** POST /research-briefs */
export interface CreateResearchBriefRequest {
  forecastRunId: string;
  topicId: string;
  directionKind?: TrendForecastResearchKind;
  language?: TrendForecastLanguage;
}

/** PATCH /research-briefs/:id */
export interface UpdateResearchBriefRequest {
  selectedQuestion?: ResearchBriefSelectedQuestion | null;
  seedPaperIds?: string[];
  status?: "DRAFT" | "ARCHIVED";
}

/** POST /research-briefs/:id/project: the project form values plus what to carry over. */
export interface CreateProjectFromBriefRequest {
  title: string;
  description?: string;
  keywords?: string[];
  researchField?: string;
  researchAreas?: string[];
  idempotencyKey?: string;
  attachSeedPapers?: boolean;
  /** Add the papers approved as evidence in the brief's gap analysis and mark them included. Default true. */
  attachGapPapers?: boolean;
  followTopic?: boolean;
}

export interface CreateProjectFromBriefResponse {
  projectId: string;
  /** Seed or evidence papers already in the project or no longer available. */
  skippedPaperIds: string[];
  /** Evidence papers from the brief's gap analysis that were added and marked included. */
  includedPaperIds: string[];
  /** Evidence papers that were added but could not be marked included (they wait for screening). */
  notIncludedPaperIds: string[];
  tasksCreated: number;
  followed: boolean;
  trendSnapshotSaved: boolean;
}

/** Why some lenses of a brief have no coverage figure after a compute request. */
export type BriefCoverageUnavailableReason = "openalex_budget_exhausted" | "openalex_unavailable";

/** POST /research-briefs/:id/coverage. Coverage is an OpenAlex keyword estimate, never a gap verdict. */
export interface ComputeBriefCoverageResponse {
  brief: ResearchBrief;
  /** Null when every lens of the brief has a figure. */
  unavailableReason: BriefCoverageUnavailableReason | null;
}

/** State of the AI question generation of a brief (spec §4.1). */
export type ResearchBriefQuestionsStatus = "template" | "queued" | "running" | "ready" | "failed";

/** POST /research-briefs/:id/questions. */
export interface GenerateBriefQuestionsResponse {
  brief: ResearchBrief;
  /** False when nothing was queued and no credit was charged. */
  queued: boolean;
  /** Why nothing was queued: the corpus has no seed paper to ground the questions on. */
  reason: "no_seed_papers" | null;
  /** Credits charged (0 when not queued). A cache hit is refunded by the worker. */
  creditCost: number;
}
