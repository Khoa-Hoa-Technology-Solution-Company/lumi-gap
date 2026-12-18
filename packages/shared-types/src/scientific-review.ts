/** Policy versions frozen by the request origin or published template guideline. */
export const SCIENTIFIC_REVIEW_POLICY = "LumiGap Scientific Manuscript Review Rubric v1.0";
export const SCIENTIFIC_REVIEW_POLICY_V2 = "LumiGap Scientific Manuscript Review Rubric v2.0";
export const SCIENTIFIC_REVIEW_POLICIES = [
  SCIENTIFIC_REVIEW_POLICY,
  SCIENTIFIC_REVIEW_POLICY_V2,
] as const;
export const scientificIntegrityChecks = [
  { key: "authorship", title: "Authorship and contribution declarations", allowNotApplicable: false },
  { key: "borrowing", title: "Source attribution and unsupported borrowing", allowNotApplicable: false },
  { key: "data", title: "Data fabrication or falsification concerns", allowNotApplicable: true },
  { key: "sources", title: "Source credibility and citation accuracy", allowNotApplicable: false },
  { key: "conflicts", title: "Conflicts of interest disclosed", allowNotApplicable: false },
  { key: "ai_disclosure", title: "Applicable AI-use disclosures", allowNotApplicable: true },
  { key: "ethics", title: "Applicable research ethics approvals", allowNotApplicable: true },
  { key: "confidentiality", title: "Confidentiality and sensitive data handling", allowNotApplicable: true },
] as const;

export type ScientificIntegrityCheckKey = (typeof scientificIntegrityChecks)[number]["key"];

export type ScientificIntegrityCheckStatus =
  | "CHECKED"
  | "CONCERN"
  | "INSUFFICIENT_EVIDENCE"
  | "NOT_APPLICABLE";

export type IntegrityExecutionStatus =
  | "NOT_RUN"
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "UNAVAILABLE"
  | "RESTRICTED"
  | "STALE";

export type ReviewIntegrityToolId =
  | "similarity"
  | "references"
  | "ai_assistant"
  | "research_evidence";

export interface ReviewCitationSourceDetail {
  key: string;
  title?: string;
  authors?: string;
  year?: string;
  doi?: string;
  provider?: string;
  verificationStatus:
    | "VERIFIED"
    | "MISMATCH"
    | "UNVERIFIED"
    | "RETRACTED"
    | "CORRECTED"
    | "MISSING_ENTRY";
  reason?: string;
  locator?: string;
  statusNoticeDoi?: string;
  checkedAt: string;
}

export interface ReviewExternalSimilarityReport {
  id: string;
  provider: "Turnitin" | "iThenticate" | "Other";
  customProviderName?: string;
  reportId?: string;
  checkedAt: string;
  similarityPercent?: number | null;
  reportUrl?: string;
  attachmentReference?: string;
  scope?: string;
  notes?: string;
  provenance:
    | "PROVIDER_VERIFIED"
    | "MENTOR_UPLOADED"
    | "DOCUMENT_ATTACHED"
    | "USER_DECLARED";
  uploadedByName?: string;
  revisionId: string;
  matchesRevision: boolean;
  recordedAt: string;
}

export interface ReviewIntegrityToolSummary {
  toolId: ReviewIntegrityToolId;
  status: IntegrityExecutionStatus;
  summary: string;
  findingCount: number;
  updatedAt?: string;
  canRun: boolean;
  unavailableReason?: string;
}

export type IntegrityAiFindingCategory =
  | "REAL_CONCERN"
  | "INSUFFICIENT_EVIDENCE"
  | "NOT_FOUND_IN_SCOPE"
  | "OUT_OF_SHARED_SCOPE"
  | "NOT_RELEVANT_TO_EXCERPT";

export interface ReviewIntegrityAiSuggestion {
  id: string;
  criterionKey: ScientificIntegrityCheckKey;
  findingId?: string;
  category: IntegrityAiFindingCategory;
  title: string;
  rationale: string;
  /** AI may only suggest CONCERN, INSUFFICIENT_EVIDENCE, or NOT_APPLICABLE (never auto-suggests CHECKED). */
  suggestedStatus?: Exclude<ScientificIntegrityCheckStatus, "CHECKED"> | null;
  suggestedExplanation: string;
  suggestedClarification?: string;
  locator?: string;
  evidenceQuote?: string;
  scopeLimitationNote?: string;
  createdAt: string;
}

export interface IntegrityFeedbackComparison {
  revisionNumber: number;
  total: number;
  items: Array<{
    feedback: string;
    status: "ADDRESSED" | "PARTIAL" | "NOT_ADDRESSED" | "UNCLEAR";
    evidenceQuote?: string;
    pageNumber?: number;
  }>;
}

export interface ReviewIntegrityWorkspaceState {
  revisionId: string;
  revisionNumber: number;
  reviewScopeMode: "FULL" | "EXCERPT";
  sharedSectionTitles?: string[];
  analyzedPageCount?: number | null;
  actualFindingCount?: number;
  missingEvidenceCount?: number;
  tools: ReviewIntegrityToolSummary[];
  citationSources: ReviewCitationSourceDetail[];
  similarityReport: ReviewExternalSimilarityReport | null;
  aiSuggestions?: ReviewIntegrityAiSuggestion[];
  aiLimitations?: string[];
  feedbackComparison?: IntegrityFeedbackComparison;
  dismissedSuggestionIds?: string[];
  aiJobStatus: IntegrityExecutionStatus;
  aiJobId?: string;
  canAttachSimilarity: boolean;
  canRunChecks: boolean;
}

export type IntegrityFindingSeverity = "INFO" | "WARNING" | "BLOCKER";

export interface IntegrityToolFinding {
  id: string;
  criterionKey: ScientificIntegrityCheckKey;
  checker: string;
  code: string;
  severity: IntegrityFindingSeverity;
  title: string;
  description: string;
  sourceProvider: string;
  locator?: string;
  evidenceRef?: string;
  limitations?: string;
  recommendedAction?: string;
  checkedAt: string;
}

export type IntegrityEvidenceAccessState = "AVAILABLE" | "EMPTY" | "RESTRICTED";

export interface IntegrityEvidenceFact {
  label: string;
  value: string;
  tone?: "neutral" | "info" | "attention";
}

export interface IntegrityEvidencePreview {
  access: IntegrityEvidenceAccessState;
  facts: IntegrityEvidenceFact[];
  advisoryNotes?: string[];
  executionStatus?: IntegrityExecutionStatus;
  checkedAt?: string;
  findings?: IntegrityToolFinding[];
  limitations?: string[];
}

export type ReviewIntegrityEvidenceMap = Partial<Record<ScientificIntegrityCheckKey, IntegrityEvidencePreview>>;

export function requiresScientificIntegrity(guidelines: readonly string[] = [], origin?: string, assessment?: { formalReviewRequired?: boolean; internalApproval?: boolean }) {
  return (assessment ? Boolean(assessment.formalReviewRequired || assessment.internalApproval) : origin === "MENTOR_GUIDANCE")
    || SCIENTIFIC_REVIEW_POLICIES.some(policy => guidelines.includes(policy));
}
