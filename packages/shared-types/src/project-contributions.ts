import type { WorkspaceLink, WorkspacePage, WorkspacePerson } from "./project-workspace.js";

export const creditRoles = ["CONCEPTUALIZATION", "DATA_CURATION", "FORMAL_ANALYSIS", "FUNDING_ACQUISITION", "INVESTIGATION", "METHODOLOGY", "PROJECT_ADMINISTRATION", "RESOURCES", "SOFTWARE", "SUPERVISION", "VALIDATION", "VISUALIZATION", "WRITING_ORIGINAL_DRAFT", "WRITING_REVIEW_EDITING"] as const;
export type CreditRole = typeof creditRoles[number];
export type ContributionParticipation = "LEAD" | "EQUAL" | "SUPPORTING" | "UNSPECIFIED";
export type ContributionReconciliationStatus = "NOT_REVIEWED" | "PENDING" | "CONFIRMED" | "NEEDS_CLARIFICATION" | "DISPUTED" | "SUPERSEDED";
export interface ContributionExternalEvidence { kind: "LINK" | "REPOSITORY" | "COMMIT" | "PULL_REQUEST" | "DATASET" | "EXPERIMENT_REPORT"; url: string; label: string; version?: string; scope?: string }

export const contributionCategories = [
  "CONCEPTUALIZATION_METHODOLOGY",
  "LITERATURE_DATA",
  "EXECUTION_VALIDATION",
  "WRITING_REVISION",
] as const;
export type ContributionCategoryKey = typeof contributionCategories[number];

export const defaultContributionCategoryWeights: Record<ContributionCategoryKey, number> = {
  CONCEPTUALIZATION_METHODOLOGY: 2500,
  LITERATURE_DATA: 2000,
  EXECUTION_VALIDATION: 3500,
  WRITING_REVISION: 2000,
};

export function inferContributionCategoryFromRoles(roles: readonly CreditRole[]): ContributionCategoryKey {
  if (roles.some((r) => r === "CONCEPTUALIZATION" || r === "METHODOLOGY")) {
    return "CONCEPTUALIZATION_METHODOLOGY";
  }
  if (roles.some((r) => r === "DATA_CURATION" || r === "RESOURCES")) {
    return "LITERATURE_DATA";
  }
  if (roles.some((r) => r === "WRITING_ORIGINAL_DRAFT" || r === "WRITING_REVIEW_EDITING" || r === "VISUALIZATION")) {
    return "WRITING_REVISION";
  }
  return "EXECUTION_VALIDATION";
}

export type ContributionArtifactLink = WorkspaceLink | { kind: "RESEARCH_OUTPUT_VERSION" | "TASK" | "SUBMISSION" | "SUBMISSION_REVISION" | "HUMAN_REVIEW" | "SYNTHESIS" | "RESEARCH_DECISION" | "PROJECT_ACTIVITY"; id: string };
/** Exact original action, independently of supporting artifacts. Stored in existing declaration history. */
export type ContributionSourceRecord = { kind: "PROJECT_ACTIVITY" | "HUMAN_REVIEW" | "MENTOR_FEEDBACK" | "SYNTHESIS"; id: string };
export interface ResolvedContributionArtifactRef {
  kind: ContributionArtifactLink["kind"];
  id: string;
  available: boolean;
  label?: string | null;
}

export type ContributionStatus = "DRAFT" | "SUBMITTED" | "ACCEPTED" | "NEEDS_CHANGES" | "DISPUTED" | "SELF_RECORDED";
export interface ContributionInput {
  sourceRecord?: ContributionSourceRecord;
  outcome?: string; milestoneId?: string | null; externalEvidence?: ContributionExternalEvidence[];
  title: string; description: string; category?: ContributionCategoryKey; source: "MANUAL" | "WORKSPACE"; workDate: string;
  participants: { userId: string; roles: CreditRole[]; participation?: Partial<Record<CreditRole, ContributionParticipation>> }[]; evidence: string; evidenceRefs: ContributionArtifactLink[];
}
export interface WorkContribution extends Omit<ContributionInput, "participants" | "category" | "externalEvidence"> {
  externalEvidence?: (ContributionExternalEvidence & { githubVerification?: "VERIFIED" | "UNVERIFIED" })[];
  writingEvidence?: {
    manuscriptId: string;
    reportId: string;
    snapshotId: string;
    inputHash?: string;
    sourceVersion?: number;
    retainedWordUnits?: number;
    fileId?: string;
    line?: number;
  };
  mentorScoped?: boolean;
  recognitionSource?: "SELF_DECLARED" | "MEMBER_DECLARED" | "IMPORTED";
  reconciliationStatus?: ContributionReconciliationStatus;
  confirmation?: { userId: string; name: string; version: number; confirmedAt: string; scope: "REPORTED_WORK_ONLY" } | null;
  id: string; projectId: string; category: ContributionCategoryKey; version: number; status: string; createdBy: WorkspacePerson;
  participants: { userId: string; name: string; roles: CreditRole[]; participation?: Partial<Record<CreditRole, ContributionParticipation>> }[];
  reviews: { userId: string; name: string; version: number; decision: string; note: string; createdAt: string; scope?: "SELF" | "INDEPENDENT_PEER" | "AFFECTED_CONTRIBUTOR" | "UNDETERMINED" }[];
  history: { id: string; action: string; version: number; actorId: string; note: string | null; snapshot: unknown; createdAt: string }[];
  evidenceRefDetails?: ResolvedContributionArtifactRef[];
  evidenceChanged?: boolean;
  createdAt: string; updatedAt: string;
  readOnly: boolean;
  viewerId: string;
  reviewActions: ("ACKNOWLEDGE" | "ACCEPT" | "NEEDS_CHANGES" | "DISPUTE" | "INSUFFICIENT_INFORMATION")[];
  canManage: boolean;
}
export type ContributionPage = WorkspacePage<WorkContribution> & { currentActorId: string };
export interface ContributionPeople {
  items: WorkspacePerson[];
  activeMemberIds?: string[];
  feedbackReferences?: Array<{ kind: "MENTOR_FEEDBACK"; id: string; label: string }>;
  /** Derived from active project membership and the authenticated actor, never form selection. */
  canSelfRecord: boolean;
}
export interface ManuscriptAuthorshipOverviewItem {
  manuscriptId: string;
  manuscriptTitle: string;
  snapshotId: string;
  sourceVersion: number;
  checkId: string;
  version: number;
  status: "PENDING_CONFIRMATION" | "DISPUTED" | "VERIFIED";
  readyForInternalSubmission: boolean;
  verifiedAt: string | null;
  authors: Array<{
    userId: string;
    name: string;
    avatarUrl?: string;
    order: number;
    corresponding: boolean;
    creditRoles: CreditRole[];
    confirmed: boolean;
  }>;
}
export interface ContributionOverview {
  people: Array<{ userId: string; name: string; avatarUrl?: string; declaredRoles: CreditRole[]; independentlyAcknowledgedRoles: CreditRole[] }>;
  distinctArtifactCount: number;
  manuscriptAuthorships?: ManuscriptAuthorshipOverviewItem[];
}
export interface ContributionSummary {
  totalRecords: number;
  independentlyAcknowledged: number;
  pendingForViewer: number;
}
export type ActivityCategory = "PLAN" | "LITERATURE" | "SCREENING" | "EVIDENCE" | "GAP" | "TASK" | "DECISION" | "MANUSCRIPT";
export interface ContributionActivity {
  id: string; type: string; category: ActivityCategory; actor: WorkspacePerson; createdAt: string;
  artifactVersion: number | null; link: ContributionArtifactLink | null;
}
export interface ActivityResult {
  items: ContributionActivity[]; total: number; hasNext: boolean;
  days: { day: string; count: number }[]; members: WorkspacePerson[]; timeZone: string;
}
export type ContributionProvenance = "SYSTEM_RECORDED" | "USER_DECLARED" | "IMPORTED" | "INFERRED";
export interface ResearchContributionRecord {
  sourceRecord?: ContributionSourceRecord;
  activityCount?: number;
  title?: string;
  linkedDeclarationId?: string;
  participants?: WorkspacePerson[];
  workCategory?: ContributionCategoryKey;
  independentlyAcknowledged?: boolean;
  participantAcknowledged?: boolean;
  id: string; projectId: string; actor: WorkspacePerson; participantKind: "MEMBER" | "MENTOR";
  type: string; category: ActivityCategory; description: string; createdAt: string;
  provenance: ContributionProvenance; sourceType: string; sourceId: string;
  manuscriptKeys: string[]; manuscriptVersionId: string | null; artifactVersion: number | null;
  link: ContributionArtifactLink | null; suggestedRoles: CreditRole[]; declaredRoles: CreditRole[];
  status: string; evidence: string;
}
export interface ContributorOrcidReference {
  identifier: string;
  profileUrl: string;
  authenticated: boolean;
  environment: "PRODUCTION" | "SANDBOX";
}
export interface ResearchContributionProfile extends WorkspacePerson {
  participantKind: "MEMBER" | "MENTOR"; recordCount: number; suggestedRoles: CreditRole[];
  orcid?: ContributorOrcidReference;
}
export interface ContributionFilterPerson {
  id: string;
  name: string;
  formerMember: boolean;
}
export interface ResearchContributionResult extends WorkspacePage<ResearchContributionRecord> {
  profiles: ResearchContributionProfile[];
  manuscripts: { key: string; title: string; kind: "DRAFT" | "SUBMISSION" }[];
  currentActorId: string; mentorScoped: boolean;
}
export interface ContributionStatement {
  assurances?: { id: string; version: number; level: "SELF_RECORDED" | "PARTICIPANT_ACKNOWLEDGED" | "INDEPENDENT_PEER" }[];
  pendingReasons?: string[];
  generatedAt?: string; draftStatement?: string; consensusScope?: "DECLARED_CONTRIBUTIONS_ONLY";
  recordVersions?: { id: string; version: number | null; status: string }[];
  scopeKey: string; statement: string | null; ready: boolean; pendingCount: number;
  contributors: { userId: string; name: string; roles: CreditRole[]; orcid?: ContributorOrcidReference }[];
  /** CRediT agreement never determines author eligibility or ordering. */
  determinesAuthorship: false;
}
export interface AllocationRosterPerson extends WorkspacePerson { reasons: string[]; unavailable: boolean }
export interface AllocationPeriodView {
  id: string; title: string; description: string; scope: string; periodStart: string; periodEnd: string;
  policyVersion: string; roster: AllocationRosterPerson[]; historyIncomplete: boolean;
}
export interface AllocationShareInput { userId: string; basisPoints: number; rationale: string }

export interface ContributionMatrixShareInput {
  userId: string;
  basisPoints: number;
  rationale?: string;
}

export interface ContributionMatrixCategoryInput {
  category: ContributionCategoryKey;
  weightBasisPoints: number;
  zeroWeightReason?: string;
  evidenceIds?: string[];
  shares: ContributionMatrixShareInput[];
}

export interface ContributionMatrixMemberBreakdown {
  userId: string;
  basisPoints: number;
  percentage: string;
  exactPercentage: string;
  categoryShares: {
    category: ContributionCategoryKey;
    weightBasisPoints: number;
    shareBasisPoints: number;
    weightedBasisPoints: number;
    exactWeightedPercentage: string;
    rationale?: string;
  }[];
}

export interface ContributionMatrixView {
  formulaVersion: "CONTRIBUTION_MATRIX_V1";
  categories: {
    category: ContributionCategoryKey;
    weightBasisPoints: number;
    zeroWeightReason: string;
    evidenceIds: string[];
    shares: {
      userId: string;
      basisPoints: number;
      weightedBasisPoints: number;
      rationale: string;
    }[];
  }[];
  memberTotals: ContributionMatrixMemberBreakdown[];
}

export interface AllocationEvidenceSummaryItem {
  id: string;
  title: string;
  category?: ContributionCategoryKey;
  status: string;
  source?: "MANUAL" | "WORKSPACE";
  workDate?: string;
  evidence?: string;
  evidenceRefs?: ContributionArtifactLink[];
  evidenceRefDetails?: ResolvedContributionArtifactRef[];
  participants: string[];
}

export interface AllocationRevisionView {
  id: string; revision: number; draftVersion: number; status: "DRAFT" | "AWAITING_APPROVAL" | "DISPUTED" | "FINALIZED" | "SUPERSEDED";
  period: AllocationPeriodView; rationale: string; roster: AllocationRosterPerson[]; shares: AllocationShareInput[];
  matrix?: ContributionMatrixView | null;
  approvals: { userId: string; decision: "APPROVE" | "DISPUTE"; explanation: string; createdAt: string }[];
  evidenceSummary: AllocationEvidenceSummaryItem[];
  submittedAt: string | null; finalizedAt: string | null;
  finalizedBy?: WorkspacePerson | null;
  proposedBy?: WorkspacePerson | null;
  selfAcknowledged: boolean; canManage: boolean; canRespond: boolean;
  rosterChallenges: { userId: string; explanation: string; createdAt: string }[];
  canChallengeRoster: boolean;
  evaluationReference?: import("./contribution-evaluation.js").EvaluationAllocationReference | null;
}
export interface AllocationPeriodInput { title: string; description: string; scope: string; periodStart: string; periodEnd: string; clientKey: string }
export interface AllocationDraftInput {
  shares?: AllocationShareInput[];
  matrix?: { categories: ContributionMatrixCategoryInput[] } | null;
  rationale: string;
  clientKey: string;
  evaluationSnapshotId?: string | null;
}

export interface ManuscriptContributionDraftInput {
  title?: string;
  description?: string;
  participants?: Array<{ userId: string; roles: CreditRole[] }>;
  confirmDuplicate?: boolean;
  scope?: { fileId: string; sectionIndex?: number };
}

export interface ManuscriptContributionActivitySummary {
  fileEditsCount: number;
  editedFilePaths: string[];
  suggestionsProposed: number;
  suggestionsAcceptedAsAuthor: number;
  suggestionsResolvedAsReviewer: number;
  commentsCount: number;
  snapshotsCreated: number;
  formalReviewsCount: number;
  mentorFeedbackCount: number;
  lastActivityAt: string | null;
}

export type ManuscriptContributorAcknowledgementState =
  | "NONE"
  | "DRAFT_ONLY"
  | "PENDING"
  | "ACKNOWLEDGED"
  | "SELF_RECORDED"
  | "DISPUTED"
  | "NEEDS_CHANGES";

export interface ManuscriptContributorOverviewItem {
  userId: string;
  name: string;
  avatarUrl?: string;
  participantKind: "MEMBER" | "MENTOR";
  membershipStatus: "ACTIVE" | "FORMER" | "MENTOR";
  declaredRoles: CreditRole[];
  acknowledgedRoles: CreditRole[];
  declarationCount: number;
  pendingAcknowledgementCount: number;
  disputedCount: number;
  acknowledgementState: ManuscriptContributorAcknowledgementState;
  activity: ManuscriptContributionActivitySummary;
  retainedWriting: {
    retainedWordUnits: number;
    totalWords: number;
    coverageBasisPoints: number;
    overallBasisPoints: number;
    snapshotVersion: number;
  } | null;
}

export interface ManuscriptFileContributionItem {
  fileId: string;
  path: string;
  kind: "TEXT" | "ASSET" | "FOLDER";
  isMain: boolean;
  totalWords: number | null;
  unknownWordUnits: number | null;
  editors: Array<{
    userId: string;
    name: string;
    updateCount: number;
    lastEditedAt: string | null;
  }>;
  suggestions: {
    total: number;
    pending: number;
    accepted: number;
    rejected: number;
    proposers: WorkspacePerson[];
    resolvers: WorkspacePerson[];
  };
  comments: {
    total: number;
    open: number;
    resolved: number;
    authors: WorkspacePerson[];
  };
  aiAcceptedEdits: number;
  granularity: "FILE_LEVEL";
}

export interface ManuscriptAiReceiptSummary {
  totalRuns: number;
  acceptedEditsCount: number;
  acceptedByFiles: Array<{ fileId: string; path: string; count: number }>;
  externalDeclarationsCount: number;
  notice: string;
}

export interface ManuscriptContributionsSummary {
  projectId: string;
  manuscriptId: string;
  manuscriptTitle: string;
  currentVersion: number;
  viewerId: string;
  canWrite: boolean;
  latestSnapshot: {
    id: string;
    label: string;
    sourceVersion: number;
    createdAt: string;
    isStale: boolean;
  } | null;
  latestWritingReport: import("./manuscript-writing.js").ManuscriptWritingReport | null;
  existingWritingDraftId: string | null;
  attributionCheck: {
    snapshotId: string;
    checkId: string | null;
    status: string;
    readyForInternalSubmission: boolean;
    viewerCanDecide: boolean;
    viewerNeedsDecision?: boolean;
    verifiedNames?: { authors: string[]; acknowledgements: string[]; hasAcknowledgementText: boolean };
    pendingDecisionsCount: number;
    disputedCount: number;
  } | null;
  statement: {
    scopeKey: string;
    ready: boolean;
    pendingCount: number;
    contributorCount: number;
    statement: string | null;
  } | null;
  contributors: ManuscriptContributorOverviewItem[];
  declarations: WorkContribution[];
  viewerActionableDeclarations: WorkContribution[];
  viewerOwnDeclarations: WorkContribution[];
  disputedOrClarificationDeclarations: WorkContribution[];
  files: ManuscriptFileContributionItem[];
  aiReceipts: ManuscriptAiReceiptSummary;
  granularityNotice: string;
}
