import type { WorkspacePage, WorkspacePerson } from "./project-workspace.js";
import type { ProjectScreeningStatus } from "./project.js";
import type { PaperAiAnalysis, PaperTopic } from "./paper.js";
import type { PaperKnowledge } from "./knowledge.js";
import type { FeasibilitySummary } from "./project-literature.js";

export type PaperReadingSourceKind =
  | "PROJECT_PDF"
  | "CORPUS_PDF"
  | "EXTERNAL_FULLTEXT_PDF"
  | "EXTERNAL_FULLTEXT_HTML"
  | "EXTERNAL_LANDING_PAGE"
  | "DOI_RESOLVER"
  | "ABSTRACT_ONLY"
  | "METADATA_ONLY";

export type PaperReadingSourceAvailability =
  | "METADATA_ONLY"
  | "ABSTRACT_AVAILABLE"
  | "EXTERNAL_LANDING_PAGE"
  | "FULLTEXT_LINK_UNVERIFIED"
  | "EXTERNAL_FULLTEXT_AVAILABLE"
  | "AUTHORIZED_CORPUS_PDF"
  | "AUTHORIZED_PROJECT_PDF"
  | "ACCESS_RESTRICTED"
  | "SOURCE_UNAVAILABLE";

export type FullTextStatus =
  | "AUTHORIZED_PROJECT_PDF"
  | "AUTHORIZED_CORPUS_PDF"
  | "EXTERNAL_PDF_LINK"
  | "LANDING_PAGE_ONLY"
  | "UNAVAILABLE";

export interface PaperReadingSource {
  id: string;
  kind: PaperReadingSourceKind;
  label: string;
  provider?: string;
  version?: string;
  mediaType?: string;
  availability: PaperReadingSourceAvailability;
  accessState: "AUTHORIZED" | "EXTERNAL_OPEN" | "REQUIRES_ENTITLEMENT" | "RESTRICTED" | "UNAVAILABLE";
  verificationState: "VERIFIED_STORAGE" | "URL_PATTERN_PDF" | "UNVERIFIED_EXTERNAL" | "NOT_APPLICABLE";
  license?: string | null;
  verifiedAt?: string;
  documentVersion?: string;
  contentHash?: string;
  byteSize?: number;
  url?: string;
  fileId?: string;
  readableInWorkspace: boolean;
  usableForFullTextScreening: boolean;
}

export interface ProjectPaperCachedTranslation {
  targetLanguage: string;
  sourceLanguage: string;
  translatedTitle: string;
  translatedAbstract: string;
  provider: string;
  updatedAt: string;
}

export interface PaperAnalysisProvenance {
  analysisSourceScope: "abstract" | "full_text" | "unknown";
  indexedSourceKind: string | null;
  knowledgeStatus: PaperKnowledge["status"];
  pdfAvailable: boolean;
  pdfIndexed: boolean;
  bibliographicKind: string | null;
  studyTypeClassified: boolean;
  findingsOriginNote: "UNCLASSIFIED_SOURCE_STATEMENTS";
}

export interface ProjectPaperAnalysis {
  paperId: string; title: string; screeningStatus: ProjectScreeningStatus; analysis: PaperAiAnalysis | null; knowledge: PaperKnowledge;
  analysisProvenance?: PaperAnalysisProvenance;
  authors?: string[]; publicationYear?: number | null; journalName?: string | null; doi?: string | null;
  abstractText?: string | null; paperLink?: string | null; fullTextAvailable?: boolean;
  fullTextStatus?: FullTextStatus;
  sources?: PaperReadingSource[];
  projectFiles?: Array<{ id: string; sha256: string; byteSize: number; createdAt: string; uploadedByName?: string }>;
  corpusPdf?: { available: boolean; paperStatus: string; requiresEntitlement: boolean; downloadCost?: number | null };
  bibliographic?: {
    openalexId?: string | null;
    arxivId?: string | null;
    pubmedId?: string | null;
    language?: string | null;
    paperKind?: string | null;
    primaryProvider?: string | null;
    openAccessStatus?: string | null;
    openAccessUrl?: string | null;
    licenseName?: string | null;
    citationCount?: number;
    fwci?: number | null;
    referencedWorksCount?: number;
    relatedWorksCount?: number;
    keywords?: string[];
    topics?: PaperTopic[];
    dataQualityScore?: number;
    metadataUpdatedAt?: string;
  };
  cachedTranslations?: ProjectPaperCachedTranslation[];
}

export type ScreeningPhase = "TITLE_ABSTRACT" | "FULL_TEXT";
export type EvidenceReviewState = "PENDING" | "ACCEPTED" | "REJECTED";
export type EvidenceVerificationStatus = "DRAFT" | "NEEDS_VERIFICATION" | "VERIFIED" | "REVISIT";
export type EvidenceSourceScope = "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED";
export type EvidenceCaptureKind =
  | "FINDING"
  | "METHOD"
  | "DATASET"
  | "LIMITATION"
  | "CONCEPT"
  | "FUTURE_WORK"
  | "CRITIQUE"
  | "OTHER";
export interface EvidenceWorkflowInput {
  questionIds?: string[];
  draft?: boolean;
  sourceScope?: EvidenceSourceScope;
  evidenceKind?: EvidenceCaptureKind;
}
export type GapAssessment = "PROPOSED" | "IN_REVIEW" | "NEEDS_MORE_EVIDENCE" | "TEAM_SUPPORTED" | "REJECTED";
export interface EvidenceContent {
  claim: string; quotation: string; locator: string; context: string; methodology: string;
  population: string; results: string; limitations: string; themes: string[];
  /** Values of the project's custom literature-matrix criteria, keyed by criterion id. */
  criteriaValues?: Record<string, string>;
}
export interface ProjectEvidence extends EvidenceContent {
  id: string; projectId: string; paperId: string; version: number; origin: "HUMAN" | "AI_SUGGESTED";
  reviewState: EvidenceReviewState; reviewRationale: string; extractedById: string;
  reviewedById: string | null; reviewedAt: string | null; createdAt: string; updatedAt: string;
  sourceSnapshot: Record<string, unknown>; sourceTitle: string; sourceNeedsReview?: boolean;
  verificationStatus?: EvidenceVerificationStatus; sourceScope?: EvidenceSourceScope;
  sourceScopeOrigin?: "SYSTEM" | "DECLARED";
  evidenceKind?: EvidenceCaptureKind;
  extractedByName?: string; reviewedByName?: string | null;
  relatedQuestions?: Array<{ id: string; text: string }>;
  relatedGaps?: Array<{ id: string; title: string }>;
}
export interface ProjectEvidencePage extends WorkspacePage<ProjectEvidence> { legacyGapId?: string }
export interface ProjectPaperNote {
  id: string;
  projectId: string;
  paperId: string;
  authorId: string;
  authorName: string;
  content: string;
  quote: string;
  locator: string;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
}
export interface ProjectPaperNoteList {
  items: ProjectPaperNote[];
  legacyNote: string | null;
}
export interface SaveProjectEvidence extends EvidenceContent, EvidenceWorkflowInput { paperId: string; origin: "HUMAN" | "AI_SUGGESTED"; clientKey: string; sourceChunkId?: string; corpusPaperId?: string; analysisHash?: string }
export type EvidenceOverviewEntry = Pick<ProjectEvidence, "id" | "version" | "origin" | "reviewState" | "claim" | "methodology" | "results" | "limitations" | "themes" | "relatedQuestions" | "verificationStatus" | "sourceScope" | "evidenceKind">;
/** Automatic extraction of a project paper's AI suggestions, see the paper-analysis worker. */
export type AutoExtractionStatus = "RUNNING" | "FAILED" | "UNAVAILABLE";
export interface ResearchSynthesisPaper {
  paperId: string; title: string; doi: string | null; publicationYear: number | null;
  authors?: string[]; journalName?: string | null; paperLink?: string | null; fullTextAvailable?: boolean;
  fullTextStatus?: FullTextStatus;
  projectFileCount?: number;
  contributorCount?: number;
  abstractText?: string | null;
  notes?: string | null; paperUpdatedAt?: string;
  eligible: boolean; screeningStatus: string; eligibilityReason: string | null;
  /** One line per column across all of the paper's extractions, verified ones first, so the table needs no per-extraction browsing. */
  highlights?: { methodology: string; finding: string; findingKind?: EvidenceCaptureKind; limitations: string };
  /** Set on an eligible paper with no extraction yet: its AI extractions are being saved automatically, failed, or cannot be made. */
  autoExtraction?: AutoExtractionStatus;
  entries: EvidenceOverviewEntry[]; extractionCount: number; verifiedCount: number;
  questions: Array<{ id: string; text: string }>;
  /** ResearchPlan questions linked to this paper during screening, used to pre-select RQs when creating new extractions. */
  screeningQuestions?: Array<{ id: string; text: string }>;
  themes: string[];
  clusterDetails?: {
    tags: string[];
    collectionName: string | null;
    hasProjectFile: boolean;
    evidence: Array<Pick<ProjectEvidence, "claim" | "methodology" | "population" | "results" | "limitations" | "sourceScope">>;
    aiProfile?: {
      summary: string | null;
      methods: string[];
      dataset: string[];
      findings: string[];
      limitations: string[];
      sourceKind: string | null;
    };
  };
}
export interface PrivatePdfUploadResult {
  id: string;
  sha256: string;
  byteSize: number;
  duplicate?: boolean;
  identityStatus?: "DOI_MATCHED" | "UNVERIFIED";
  pageCount?: number;
}
/** Project-wide progress of the evidence step, independent of the list filters and page. */
export interface EvidenceProgressSummary {
  /** Project papers eligible for analysis (included by screening). */
  eligiblePapers: number;
  papersWithExtraction: number;
  extractions: number;
  verifiedExtractions: number;
  /** Draft or awaiting a check against the source. */
  needsVerification: number;
  papersWithVerified: number;
  /** Verified extractions that record a limitation (input of the limitations view). */
  verifiedWithLimitations: number;
}
export interface ResearchSynthesisWorkspace extends WorkspacePage<ResearchSynthesisPaper> {
  questions: Array<{ id: string; text: string }>; themes: string[];
  summary?: EvidenceProgressSummary;
}
export interface ExtractionSuggestion {
  corpusPaperId?: string;
  analysisHash?: string;
  paperId: string;
  content: EvidenceContent;
  provenance: "CORPUS_EXTRACTION_UNREVIEWED" | "PAPER_ANALYSIS_UNREVIEWED";
  evidenceKind?: EvidenceCaptureKind;
  sourceChunkId?: string;
  sourceScope?: EvidenceSourceScope;
}

export interface SynthesisContent { commonFindings: string; contradictions: string; openQuestions: string }
export interface SynthesisSource extends EvidenceContent {
  id: string; version: number; revisionId: string; paperId: string; projectPaperId: string;
  sourceTitle: string; sourceUpdatedAt: string; paperUpdatedAt: string;
}
export interface ProjectSynthesis extends SynthesisContent {
  id: string; revisionId: string; version: number; status: "DRAFT" | "ACCEPTED" | "QUEUED" | "FAILED";
  sources: SynthesisSource[]; rationale: string; origin: "HUMAN" | "AI_SUGGESTED";
  updatedAt: string; actorId: string; stale: boolean; errorMessage?: string;
}
export interface SaveSynthesis extends SynthesisContent {
  expectedVersion: number; evidence: Array<{ id: string; version: number }>;
}
export interface SynthesisRevision extends SynthesisContent { version: number; status: ProjectSynthesis["status"]; createdAt: string; sourceCount: number }
export interface ProjectResearchQuestion {
  id: string; text: string; sourceGapId?: string; sourceGapVersion?: number;
  sourceGapTitle?: string; evidenceCount: number; needsReview: boolean;
}
export interface ScreeningDecision {
  id: string; reviewerId: string; phase: ScreeningPhase; decision: ProjectScreeningStatus;
  reason: string; version: number; updatedAt: string;
}
export interface ProjectResearchPaper {
  dataStatus?: string;
  id: string; paperId: string; title: string; doi: string | null; publicationYear: number | null;
  journalName: string | null; abstractText: string | null; notes: string | null;
  authors: string[]; paperLink: string | null;
  tags: string[]; collectionName: string | null; importSource: string; sourceReference: string | null;
  screeningStatus: ProjectScreeningStatus; screenedById: string | null; screenedAt: string | null;
  inclusionReason: string | null; exclusionReason: string | null; exclusionNote: string | null;
  updatedAt: string; assignedPhases: ScreeningPhase[]; votes: ScreeningDecision[]; hiddenVotes: boolean; conflict: boolean;
  files: Array<{ id: string; sha256: string; byteSize: number; createdAt: string }>;
}
export interface ProjectResearchLibrary extends WorkspacePage<ProjectResearchPaper> {
  mode: "EXPLORATORY" | "INDEPENDENT"; blinded: boolean; projectVersion: number; canManage: boolean;
  people: WorkspacePerson[];
}
export interface GapResearchView {
  importedFrom?: import("./gaps.js").ImportedGapSource;
  importSourceChanged?: boolean;
  canOpenImportSource?: boolean;
  importedPaperIdsInProject?: string[];
  canContribute: boolean;
  canRequestExpertReview?: boolean;
  relatedLiterature?: Array<{ paperId: string; title: string; publicationYear: number | null; suggestedSupport: boolean }>;
  discussions: Array<{ id: string; title: string; body: string; status: string }>;
  guidance: Array<{ id: string; author: string; note: string; gapVersion: number; attribution: string; createdAt: string }>;
  gap: { id: string; analysisId?: string | null; title: string; description: string; rationale: string; scope: string | null; assumptions: string;
    origin: string; version: number; validationStatus: string; assessmentStatus: GapAssessment; assessmentRationale: string;
    closureStatus?: import("./gap-closure.js").GapClosureStatus; suggestedResearchQuestion?: string | null; questionFacets?: import("./gap-closure.js").QuestionFacets | null };
  evidence: Array<{ id: string; paperId: string; evidenceKind: string; explanation: string; excerpt: string | null;
    evidenceItemId: string | null; evidenceRevisionId: string | null; sourceTitle: string; reviewed: boolean; sourceChanged: boolean;
    evidenceVersion?: number; reviewState?: EvidenceReviewState; discovery?: boolean; claim?: string; methodology?: string; limitations?: string }>;
  questions: Array<{ id: string; text: string; sourceGapVersion?: number }>;
  /** Team feasibility of this candidate; recording team support needs at least one assessment that is not NOT_FEASIBLE. */
  feasibility?: FeasibilitySummary;
  /** Limitations promoted into this candidate. */
  limitations?: Array<{ id: string; statement: string; paperCount: number }>;
  history: Array<{ id: string; version: number; actorId: string | null; createdAt: string; snapshot: Record<string, unknown> }>;
}
