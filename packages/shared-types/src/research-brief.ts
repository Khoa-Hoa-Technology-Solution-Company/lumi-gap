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

/** Part of a study a quote shows or a question changes. */
export type ResearchBriefStudyAspect = "method" | "data" | "population" | "setting" | "measure" | "result";

/** A passage copied word for word from a starting paper's title or abstract, checked by the server when it was written. */
export interface ResearchBriefQuote {
  /** Public id of the quoted paper. */
  paperId: string;
  /** What the passage shows; null when the model gave no known aspect. */
  about: ResearchBriefStudyAspect | null;
  text: string;
}

/** How a question differs from one paper that already did this kind of study; never a claim about the whole literature. */
export interface ResearchBriefDifference {
  /** Public id of the compared paper. */
  comparedTo: string;
  dimension: Exclude<ResearchBriefStudyAspect, "result">;
  text: string;
}

/** A paper on OpenAlex that shares most keywords with a question; it may not be in the system. */
export interface ResearchBriefNearestPaper {
  /** Bare OpenAlex id (W…). */
  openalexId: string;
  title: string;
  publicationYear: number | null;
  citationCount: number;
  doi: string | null;
}

/**
 * What an AI question rests on. Absent on template questions and on AI questions written before prompt v4. Written by
 * the server only: PATCH rejects these fields.
 */
export interface ResearchBriefQuestionGrounding {
  quotes?: ResearchBriefQuote[];
  /** Null when the question cites no paper picked for its kind of study. */
  difference?: ResearchBriefDifference | null;
  /** English keywords to look for similar work; absent when the model gave no usable ones. */
  searchQuery?: string;
  /**
   * Up to three papers closest to the question, for the reader to check. Empty: a keyword search found none, which does
   * not mean nobody did it. Null: the search could not run. Absent on questions written before it existed.
   */
  nearestPapers?: ResearchBriefNearestPaper[] | null;
}

/** One candidate research question. */
export interface ResearchBriefQuestion extends ResearchBriefQuestionGrounding {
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
  /** Why OpenAlex selection picked it; null when it did not (a corpus paper, one the user picked, or an older brief). */
  chosenAs: ResearchBriefSeedRole | null;
  openalexId: string | null;
  /** True when the user added it from a question's closest papers. */
  addedByUser: boolean;
}

/**
 * Why a paper was picked: the kind of study it does, "topic" for one of the topic's most cited papers, "recent" for a much
 * cited one of the last year and a half, "overview" for the overview to read first (never given to the AI).
 */
export type ResearchBriefSeedRole = TrendForecastResearchKind | "topic" | "recent" | "overview";

/** Selection of a brief's starting papers: idle for briefs older than the feature; poll the brief while queued or running. */
export type ResearchBriefSeedsStatus = "idle" | "queued" | "running" | "ready" | "failed";

/** Why the papers do not come from OpenAlex. */
export type ResearchBriefSeedFallbackReason = "openalex_unavailable" | "openalex_budget_exhausted" | "no_match" | "disabled";

/** Where a brief's starting papers come from. They are a place to start reading, never a sample of the topic. */
export interface ResearchBriefSeedSource {
  /** openalex: chosen among all matching works; corpus: the topic's papers already in the system; user: picked by hand. */
  origin: "openalex" | "corpus" | "user";
  /** Papers of the topic that met the filters on OpenAlex; null for another origin. */
  eligiblePapers: number | null;
  yearFrom: number | null;
  yearTo: number | null;
  fallbackReason: ResearchBriefSeedFallbackReason | null;
  rulesVersion: string | null;
  selectedAt: ISODateString;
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
  seedsStatus: ResearchBriefSeedsStatus;
  /** Null until papers were selected with this feature. */
  seedSource: ResearchBriefSeedSource | null;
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
  /** Without the grounding: the server copies it from the question it stored. */
  selectedQuestion?: Omit<ResearchBriefSelectedQuestion, keyof ResearchBriefQuestionGrounding> | null;
  seedPaperIds?: string[];
  status?: "DRAFT" | "ARCHIVED";
}

/** POST /research-briefs/:id/papers: adds one of the closest papers of the brief's questions. */
export interface AddResearchBriefPaperRequest {
  openalexId: string;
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
  /** Why nothing was queued: the brief has no seed paper to ground the questions on, or they are still being chosen. */
  reason: "no_seed_papers" | "seeds_pending" | null;
  /** Credits charged (0 when not queued). A cache hit is refunded by the worker. */
  creditCost: number;
}
