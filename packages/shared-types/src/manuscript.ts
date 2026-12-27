export interface ManuscriptPdfImport {
  mode?: "layout" | "structured";
  id: string;
  status: "queued" | "processing" | "ready" | "failed";
  phase?: "converting" | "compiling" | "comparing";
  compilation?: { status: "success" | "failed" | "unavailable"; diagnostics?: string };
  expiresAt: string;
  pageCount?: number;
  wordCount?: number;
  warnings?: string[];
  preview?: string;
  error?: string;
  layout?: { pageCount: number; tableCount: number; blockCount: number; unmappedBlocks: number; warnings?: string[] };
  comparison?: {
    status: "compared" | "unavailable";
    sourcePages?: number; generatedPages?: number; comparedPages?: number;
    textCoverage?: number; numericCoverage?: number; visualSimilarity?: number; contentBoundsDeviation?: number;
    warnings?: string[];
  };
}

import type { ManuscriptType, ManuscriptTemplate, ManuscriptTemplateMetadata } from "./manuscript-templates.js";
export * from "./manuscript-templates.js";
export interface ManuscriptSourceVersionLink { projectId: string; manuscriptId: string; snapshotId: string; }
export type ManuscriptFileKind = "TEXT" | "ASSET" | "FOLDER";
export interface ManuscriptFile {
  id: string; path: string; kind: ManuscriptFileKind; version: number; sequence: number;
  sizeBytes: number; mimeType: string | null; checksum: string | null; updatedAt: string;
}
export interface ManuscriptFeedbackSummary {
  snapshotId: string; snapshotLabel: string; requestedAt: string;
  status: "PENDING" | "RESPONDED" | "RESOLVED" | "ENDED";
}
export type ManuscriptOwnershipScope = "PERSONAL_DRAFT" | "COLLABORATIVE";
export type ManuscriptDeleteBlockReason =
  | "PROJECT_ARCHIVED"
  | "COLLABORATIVE_MANUSCRIPT"
  | "HAS_SUBMISSIONS_OR_REVIEWS"
  | "NOT_CREATOR_OR_OWNER"
  | "ALREADY_DELETED";
export interface ManuscriptRemoteBindingSummary { provider: "GITHUB"; repository: string; branch: string; }
export interface ManuscriptGovernanceSummary {
  ownershipScope: ManuscriptOwnershipScope;
  createdBy: { id: string; name: string; avatarUrl?: string | null };
  contributors: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  contributorCount: number;
  snapshotCount: number;
  submissionCount: number;
  reviewThreadCount: number;
  commentCount: number;
  hasReviewsOrSubmissions: boolean;
  remoteBinding: ManuscriptRemoteBindingSummary | null;
  canArchive: boolean;
  canUnarchive: boolean;
  canRestore: boolean;
  deleteBlockedReason: ManuscriptDeleteBlockReason | null;
  requiresCoAuthorApprovalForDelete: boolean;
  approvalStatus: "NOT_APPLICABLE" | "REQUIRES_COAUTHOR_APPROVAL" | "PROTECTED_RECORD";
}
export const MANUSCRIPT_TRASH_RETENTION_DAYS = 30;
export interface ManuscriptSummary {
  attributionLockSnapshotId?: string | null;
  id: string; projectId: string; title: string; description: string; documentType: ManuscriptType;
  documentTypeLabel?: string | null;
  templateMetadata?: ManuscriptTemplateMetadata | null;
  template: ManuscriptTemplate; version: number; mainFileId: string | null; archived: boolean;
  archivedAt?: string | null;
  deletedAt?: string | null;
  purgeAt?: string | null;
  daysRemaining?: number;
  createdAt: string; updatedAt: string; canWrite: boolean;
  canDelete?: boolean;
  canPurge?: boolean;
  collaborators?: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  latestFeedback?: ManuscriptFeedbackSummary | null;
  governance?: ManuscriptGovernanceSummary;
}
export type ManuscriptCompilerReason =
  | "READY"
  | "COMPILER_NOT_CONFIGURED"
  | "COMPILER_UNAVAILABLE"
  | "WORKER_UNAVAILABLE";
export interface ManuscriptCompilerAvailability {
  available: boolean;
  reason: ManuscriptCompilerReason | string;
  versions?: ManuscriptTexLive[];
  configuredVersions?: ManuscriptTexLive[];
}
export interface ManuscriptDetail extends ManuscriptSummary {
  canManageAttribution?: boolean;
  canSendMentorFeedback?: boolean;
  canRequestIndependentReview?: boolean;
  canManageGithub?: boolean;
  canExportSource?: boolean;
  compilerSettings?: { engine: ManuscriptEngine; texLiveVersion: ManuscriptTexLive; revision: number };
  files: ManuscriptFile[]; collaborators: Array<{ id: string; name: string }>;
  compiler: ManuscriptCompilerAvailability;
}
export type ManuscriptTexLive = "2022" | "2025";
export type ManuscriptEngine = "pdflatex" | "xelatex" | "lualatex";
export type ManuscriptSyncQuery = { direction: "forward"; path: string; line: number } | { direction: "inverse"; page: number; x: number; y: number };
export interface ManuscriptSyncLocation { path?: string; line?: number; page?: number; x?: number; y?: number }
export interface ManuscriptCompilation {
  id: string; snapshotId: string; sourceVersion: number; engine: ManuscriptEngine; texLiveVersion?: ManuscriptTexLive;
  status: "QUEUED" | "COMPILING" | "SUCCESS" | "FAILED" | "BLOCKED" | "TIMED_OUT";
  diagnostics: string; toolchain: string | null; checksum: string | null;
  createdAt: string; completedAt: string | null;
}
export interface ManuscriptPdfExportIntegrity {
  /** Summary for the locked version only. No participant details are exposed. */
  lockedReview?: {
    submitted: boolean;
    submissionId?: string;
    needsAttention: boolean;
    progress?: { confirmed: number; total: number };
  };
  doubleBlind?: boolean;
  teamSize: number;
  requiresAuthorshipVerification: boolean;
  authorshipVerified: boolean;
  checkId: string | null;
  snapshotId: string;
  sourceVersion: number;
  pdfSha256: string | null;
  blockingReason: string | null;
}
export interface ManuscriptPdfVerificationResult {
  doubleBlind?: boolean;
  verified: boolean;
  status: "VERIFIED" | "UNVERIFIED_DRAFT" | "NOT_FOUND";
  sha256: string;
  sourceVersion?: number;
  compiledAt?: string | null;
  verifiedAt?: string | null;
  authors?: Array<{ order: number; name: string; creditRoles: string[] }>;
}
export interface ManuscriptCompilationState {
  latest: ManuscriptCompilation | null;
  successful: ManuscriptCompilation | null;
  exportIntegrity?: ManuscriptPdfExportIntegrity | null;
}
export interface CreateManuscript {
  title: string; documentType: ManuscriptType; template: ManuscriptTemplate; description: string;
  documentTypeLabel?: string;
  clientKey: string; researchLink?: { kind: "QUESTION" | "GAP"; id: string } | null;
}
export interface SnapshotFile {
  id: string; path: string; kind: ManuscriptFileKind; sequence: number; checksum: string | null;
  text?: string; sizeBytes: number; mimeType: string | null;
}
export interface ManuscriptManifest { title: string; documentType: ManuscriptType; documentTypeLabel?: string | null; templateMetadata?: ManuscriptTemplateMetadata | null; mainFileId: string; files: SnapshotFile[]; }
export interface CreateManuscriptSnapshot {
  label: string; clientKey: string; minimumSequences: Record<string, number>;
  /** Reuse an identical saved source version when compiling repeatedly. */
  reuseUnchanged?: boolean;
  /** An old snapshot without complete private writing state must not be reused for this analysis. */
  writingEvidence?: boolean;
}
export interface ManuscriptSnapshot {
  collaboration?: { comments: number; suggestions: number } | null;
  id: string; label: string; sourceVersion: number; checksum: string; createdAt: string;
  digestSha256?: string;
  createdBy: { id: string; name: string }; manifest?: ManuscriptManifest;
  canComment?: boolean; canResolve?: boolean; canExportSource?: boolean; formalRevisionId?: string | null;
  formalAssignmentId?: string | null;
  submissionId?: string | null;
}
export type ManuscriptCitationPolicy =
  | "APPROVED"
  | "BACKGROUND_REFERENCE"
  | "EXCLUDED_EXCEPTION_REQUIRED"
  | "NEEDS_SCREENING";

export interface InsertManuscriptCitationInput {
  paperId: string;
  citationPurpose?: "APPROVED" | "EXCLUDED_REFERENCE";
  exceptionReason?: string;
  requireIncluded?: boolean;
}

export interface ManuscriptReference {
  id: string; title: string; authors: string[]; year: number | null; doi: string | null; citationKey: string; bibtex: string;
  journalName?: string | null;
  screeningStatus?: string;
  eligible?: boolean;
  citationPolicy?: ManuscriptCitationPolicy;
  eligibilityReason?: string | null;
  awaitingFullText?: boolean;
  legacyNeedsAudit?: boolean;
  rescreening?: boolean;
  evidenceStatus?: "NOT_STARTED" | "AI_SUGGESTED" | "IN_PROGRESS" | "COMPLETED";
  extractionCount?: number;
  verifiedCount?: number;
  inBib?: boolean;
  citedInTex?: boolean;
  nociteOnly?: boolean;
  metadataWarnings?: string[];
}
export interface ManuscriptContext {
  references: ManuscriptReference[];
  plan: { title: string; objective: string; questions: unknown } | null;
  gaps: Array<{ id: string; title: string; description: string; status: string; limitations: string | null }>;
  evidence: Array<{ id: string; claim: string; interpretation: string; status: string; evidenceRole: string; limitations: string; gapId?: string; paperId?: string; sourceTitle?: string; locator?: string }>;
}
export interface ManuscriptComment {
  id: string; title: string; body: string; status: "OPEN" | "RESOLVED"; version: number;
  conclusion?: string;
  author: { id: string; name: string }; context: { fileId?: string; snapshotId?: string; quote?: string; start?: unknown; end?: unknown };
  mentorRelationshipId: string | null; messages: Array<{ id: string; body: string; author: { id: string; name: string }; createdAt: string }>;
  hasMoreMessages?: boolean;
}
export interface ManuscriptCommentPage { items: ManuscriptComment[]; nextCursor: string | null }
export type ManuscriptSyncState = "CONNECTING" | "SYNCING" | "SAVED" | "RECONNECTING" | "OFFLINE" | "SYNC_ERROR" | "READ_ONLY";
export interface CreateManuscriptSuggestion {
  fileId: string; sourceSequence: number; from: number; to: number;
  original: string; replacement: string; note: string; clientKey: string;
}
export interface ManuscriptSuggestion {
  anchor?: { start: Record<string, unknown>; end: Record<string, unknown>; before: string; after: string } | null;
  id: string; fileId: string; path: string; original: string; replacement: string; note: string;
  revision: number;
  status: "PENDING" | "ACCEPTED" | "REJECTED"; createdAt: string; resolvedAt: string | null;
  author: { id: string; name: string }; resolvedBy: { id: string; name: string } | null;
}
export interface CollaboratorPresence { clientId: number; user: { id: string; name: string; color: string; colorLight: string }; cursor: unknown | null; }

export const MANUSCRIPT_AI_ACTIONS = ["improve", "continue", "rewrite", "expand", "shorten", "grammar", "translate", "repair", "explain", "citations", "custom"] as const;
export type ManuscriptAiAction = typeof MANUSCRIPT_AI_ACTIONS[number];
export const MANUSCRIPT_AI_SECTION_INTENTS = ["introduction", "related_work", "methodology", "discussion", "custom"] as const;
export type ManuscriptAiSectionIntent = typeof MANUSCRIPT_AI_SECTION_INTENTS[number];
export interface ManuscriptAiSelectedEvidence {
  evidenceId: string;
  expectedVersion: number;
}
export interface ManuscriptAiAdoptedEvidence {
  evidenceId: string;
  version: number;
  paperId: string;
  citationKey: string | null;
  sourceScope?: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED";
  locator?: string | null;
  claim?: string;
}
export const AUTHOR_LAYOUT_MODES = ["identified", "anonymous", "separate"] as const;
export type AuthorLayoutMode = typeof AUTHOR_LAYOUT_MODES[number];
export interface ManuscriptAiInput {
  fileId: string; action: ManuscriptAiAction; from: number; to: number; original: string;
  sourceSequence?: number;
  regenerateOf?: string;
  instruction: string; language: string;
  selectedEvidence?: ManuscriptAiSelectedEvidence[];
  sectionIntent?: ManuscriptAiSectionIntent;
}
export interface ManuscriptAiResult {
  text: string; explanation: string;
  needsContext?: boolean;
  citations: Array<Omit<ManuscriptReference, "evidenceStatus"> & { reason: string; evidenceStatus: "PROJECT_SOURCE" | "REVIEWED_EVIDENCE"; support?: { quote: string; locator: string; kind: "ABSTRACT" | "REVIEWED_EXCERPT" } }>;
  usedEvidence?: ManuscriptAiAdoptedEvidence[];
  warnings: string[];
  scope?: { fileId: string; path: string; sourceSequence: number; sourceVersion: number };
  /** Server assessment; compiler success is never inferred from model prose. */
  repair?: { outcome: "COMPILED" | "WARNINGS" | "NO_CHANGE" | "PROPOSED_FIX"; sourceVersion: number; compilationId: string | null };
}
export interface ManuscriptAiRun {
  id: string; status: "queued" | "running" | "completed" | "failed" | "cancelled";
  input: ManuscriptAiInput; result: ManuscriptAiResult | null; error: string | null;
}

export interface ManuscriptResearchSourceEvidence {
  id: string;
  version: number;
  paperId: string;
  paperTitle: string;
  publicationYear: number | null;
  journalName: string | null;
  authors: string[];
  citationKey: string;
  inBib: boolean;
  citedInTex: boolean;
  claim: string;
  quotation: string;
  locator: string;
  context: string;
  methodology: string;
  population: string;
  results: string;
  limitations: string;
  themes: string[];
  criteriaValues: Record<string, string>;
  origin: "HUMAN" | "AI_SUGGESTED";
  reviewState: "PENDING" | "ACCEPTED" | "REJECTED";
  verificationStatus: "DRAFT" | "NEEDS_VERIFICATION" | "VERIFIED" | "REVISIT";
  sourceScope: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED";
  sourceNeedsReview: boolean;
  eligible: boolean;
  eligibilityReason?: string;
  extractedByName: string;
  reviewedByName: string | null;
  relatedQuestions: Array<{ id: string; text: string }>;
  relatedGaps: Array<{ id: string; title: string; role: string }>;
  adoptedInManuscript?: {
    version: number;
    stale: boolean;
    staleReasons: string[];
    adoptedAt: string;
    mode: "AI" | "MANUAL";
  } | null;
  updatedAt: string;
}

export interface ManuscriptResearchSourceNote {
  paperId: string;
  paperTitle: string;
  publicationYear: number | null;
  authors: string[];
  citationKey: string;
  notes: string;
  tags: string[];
  screeningStatus: string;
  eligible: boolean;
  inBib: boolean;
  citedInTex: boolean;
  updatedAt: string;
}

export interface ManuscriptAdoptedEvidenceRecord {
  evidenceId: string;
  adoptedVersion: number;
  currentVersion: number | null;
  paperId: string;
  paperTitle: string;
  citationKey: string | null;
  claim: string;
  adoptedAt: string;
  adoptedByName: string;
  mode: "AI" | "MANUAL";
  fileId?: string | null;
  sequence?: number | null;
  runId?: string | null;
  stale: boolean;
  staleReasons: string[];
  currentReviewState: string | null;
  eligible: boolean;
}

export interface ManuscriptResearchSourcesResponse {
  evidence: {
    items: ManuscriptResearchSourceEvidence[];
    total: number;
    page: number;
    pageSize: number;
    hasNext: boolean;
  };
  notes: ManuscriptResearchSourceNote[];
  themes: string[];
  questions: Array<{ id: string; text: string }>;
  criteria: Array<{ id: string; label: string }>;
  adoptedEvidence: ManuscriptAdoptedEvidenceRecord[];
}
