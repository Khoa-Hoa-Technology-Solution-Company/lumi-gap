export interface ReviewQuote {
  text: string;
  page: number;
}

export type ReviewIssueClassification = "Confirmed issue" | "Potential issue" | "Missing information" | "Reviewer suggestion";
export type ReviewIssueSeverity = "critical" | "high" | "medium" | "low";

export interface ReviewIssue {
  category: "novelty" | "methodology" | "experiment" | "reproducibility" | "writing" | "references";
  classification: ReviewIssueClassification;
  severity: ReviewIssueSeverity;
  finding: string;
  evidence: string;
  recommendation: string;
  quotes: ReviewQuote[];
}

export interface ReviewClaim {
  claim: string;
  evidence: string;
  assessment: "Supported" | "Partially Supported" | "Unsupported" | "Cannot Assess";
  quotes: ReviewQuote[];
}

export interface ReviewCriterionAnalysis {
  score: number;
  assessable: boolean;
  evidence: { en: string; vi: string };
  explanation: { en: string; vi: string };
  quotes: ReviewQuote[];
}

export type PaperReviewPaperType =
  | "auto"
  | "empirical"
  | "literature_review"
  | "systematic_review"
  | "methodology";

export type FormatCheckOutcome = "checks_passed" | "needs_manual_review" | "needs_changes";
export type FormatCheckFindingStatus = "pass" | "fail" | "warning" | "not_assessed";

export interface FormatCheckCounts {
  pass: number;
  fail: number;
  warning: number;
  not_assessed: number;
}

export interface FormatCheckFinding {
  rule: string;
  status: FormatCheckFindingStatus;
  page: number | null;
  evidence: string;
  expected: string;
  correction: string;
}

export interface FormatCheckPresetRules {
  page_sizes?: Array<{ width_mm: number; height_mm: number }>;
  tolerance_mm?: number;
  max_pages?: number | null;
  min_text_margins_mm?: { top: number; bottom: number; left: number; right: number } | null;
  body_font_pt?: number | null;
  font_tolerance_pt?: number;
  font_names?: string[];
  columns?: 1 | 2 | null;
  required_sections?: string[];
  manual_checks?: string[];
}

export interface FormatCheckPreset {
  name: string;
  description: string;
  source_url?: string;
  rules?: FormatCheckPresetRules;
}

export interface FormatCheckPageMeasurement {
  page: number;
  width_mm: number;
  height_mm: number;
  char_count: number;
  dominant_font_pt: number | null;
  dominant_font: string | null;
  dominant_font_share: number;
  text_margins_mm: { left: number; right: number; top: number; bottom: number } | null;
  estimated_columns: number | null;
}

export interface PaperFormatCheckResult {
  pdfSha256?: string;
  id: string;
  fileName: string;
  preset: string;
  presetDescription?: string;
  sourceUrl?: string;
  rules?: FormatCheckPresetRules;
  outcome: FormatCheckOutcome;
  passed: boolean;
  counts: FormatCheckCounts;
  findings: FormatCheckFinding[];
  limitations: string[];
  summary: string;
  measurements?: {
    pages?: FormatCheckPageMeasurement[];
    page_count?: number;
  };
  reportMarkdown: string;
  createdAt: string;
}

export interface ProjectManuscriptPdfSource {
  projectId: string;
  projectTitle: string;
  workspaceId: string;
  manuscriptName: string;
  compilationId: string;
  snapshotLabel: string;
  sourceVersion: number;
  compiledAt: string;
  pdfSizeBytes: number;
}

/** Evidence-checked findings stored with an AI paper review. Quotes were verified against the PDF text. */
export interface PaperReviewAnalysis {
  pdfSha256?: string;
  paper_type?: PaperReviewPaperType;
  issues: ReviewIssue[];
  claims: ReviewClaim[];
  reproducibility?: { score: number; available: string[]; missing: string[] } | null;
  validation_warnings: string[];
  criteria?: Record<string, ReviewCriterionAnalysis>;
}
