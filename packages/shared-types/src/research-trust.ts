import type { CreditRole, ContributionCategoryKey } from "./project-contributions.js";
import type {
  ProjectAiDataPolicy,
  ProjectExportPolicy,
  ProjectExternalLookupPolicy,
  ProjectVisibility,
} from "./project.js";
import type { WorkspacePerson } from "./project-workspace.js";

export type ProjectAuditEventCategory =
  | "MEMBERSHIP"
  | "MANUSCRIPT"
  | "ACCESS_EXPORT"
  | "SETTINGS_PRIVACY"
  | "INTEGRITY_SECURITY";

export interface ProjectSecurityEventView {
  id: string;
  type: string;
  category?: ProjectAuditEventCategory;
  actor: WorkspacePerson | null;
  entityKind: string | null;
  entityId: string | null;
  artifactVersion: number | null;
  checksumSha256: string | null;
  reason: string | null;
  visibility: string | null;
  createdAt: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface ProjectSecurityOverview {
  projectId: string;
  visibility: ProjectVisibility;
  exportPolicy: ProjectExportPolicy;
  aiDataPolicy: ProjectAiDataPolicy;
  externalLookupPolicy: ProjectExternalLookupPolicy;
  canManage: boolean;
  canExportSource: boolean;
  activeMemberCount: number;
  formerMemberCount: number;
  activeMentorCount: number;
  totalEventCount?: number;
  latestEventAt?: string | null;
  recentEvents: ProjectSecurityEventView[];
}

export interface ProjectAuditEventsQuery {
  page?: number;
  pageSize?: number;
  q?: string;
  category?: ProjectAuditEventCategory;
  from?: string;
  to?: string;
}

export interface ProjectAuditEventsPage {
  items: ProjectSecurityEventView[];
  meta: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
  };
}

export interface PersonalContributionHistoryItem {
  id: string;
  title: string;
  category: ContributionCategoryKey;
  source: "MANUAL" | "WORKSPACE" | "LEGACY";
  workDate: string;
  status: string;
  version: number;
  myRoles: CreditRole[];
  participantCount: number;
  acceptedReviewCount: number;
  disputedReviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalAllocationHistoryItem {
  revisionId: string;
  periodId: string;
  periodTitle: string;
  scope: string;
  revision: number;
  status: string;
  myBasisPoints: number;
  myPercentage: string;
  myDecision: "APPROVE" | "DISPUTE" | "PENDING";
  submittedAt: string | null;
  finalizedAt: string | null;
}

export interface PersonalAdvisorContributionItem {
  id: string;
  recordType: "FEEDBACK" | "AGREEMENT";
  kind: string;
  creditRoles: CreditRole[];
  status: string;
  acknowledgementOrSummary: string;
  resultingRevisionRef: string | null;
  createdAt: string;
}

export interface PersonalAcademicReviewItem {
  id: string;
  assignmentId: string;
  submissionId: string;
  submissionTitle: string;
  roundNumber: number;
  status: string;
  overallAssessment: string | null;
  submittedAt: string | null;
}

export interface PersonalManuscriptAttributionItem {
  checkId: string;
  manuscriptId: string;
  manuscriptTitle: string;
  snapshotId: string;
  snapshotLabel: string;
  version: number;
  attributionStatus: ManuscriptAttributionStatus;
  myClassification: "AUTHOR" | "ACKNOWLEDGED" | "OMITTED" | "UNREVIEWED";
  myRoles: CreditRole[];
  myDecision: "CONFIRM" | "CLARIFY" | "DISPUTE" | "PENDING";
  omissionJustification: string | null;
  needsMyConfirmation: boolean;
  updatedAt: string;
}

export interface PersonalIntegrityCaseSummary {
  id: string;
  projectId: string;
  projectTitle: string;
  kind: IntegrityCaseKind;
  status: IntegrityCaseStatus;
  title: string;
  myRole: "REPORTER" | "RESPONDENT";
  targetKind: IntegrityTargetKind;
  targetId: string | null;
  resolutionSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalPublicationOutcomeItem {
  submissionId: string;
  title: string;
  status: string;
  revisionCount: number;
  updatedAt: string;
}

export interface PersonalSystemActivityItem {
  id: string;
  type: string;
  category: ContributionCategoryKey;
  title: string;
  sourceKind: string;
  sourceId: string;
  occurredAt: string;
  evidenceCount: number;
}

export type PersonalContributionRecordKind =
  | "WORK_CONTRIBUTION"
  | "ADVISOR_FEEDBACK"
  | "ADVISOR_AGREEMENT"
  | "ACADEMIC_REVIEW"
  | "MANUSCRIPT_ATTRIBUTION"
  | "SYSTEM_ACTIVITY";

export type PersonalReconciliationState =
  | "RECORDED"
  | "SELF_DECLARED"
  | "PENDING_RESPONSE"
  | "CLARIFICATION_REQUESTED"
  | "ACKNOWLEDGED"
  | "DISPUTED"
  | "HISTORICAL";

export type PersonalContributionConfirmationScope =
  | "INDEPENDENT_PEER"
  | "PARTICIPANT_ACKNOWLEDGEMENT"
  | "ACTIVITY_RESOLUTION"
  | "AGREEMENT_CONSENT"
  | "ATTRIBUTION_CONFIRMATION"
  | "NONE";

export type PersonalEvidenceRelationship =
  | "PRIMARY_SOURCE"
  | "RESULTING_ARTIFACT"
  | "REVIEWED_REVISION"
  | "LINKED_WORKSPACE_ARTIFACT"
  | "EXTERNAL_LINK"
  | "RELATED_CONVERSATION";

export type PersonalEvidenceDestinationKind =
  | "EXACT_RECORD"
  | "EXACT_REVIEW"
  | "SHARED_RESOURCE"
  | "RELATED_CONVERSATION"
  | "EXTERNAL_URL"
  | "METADATA_ONLY";

export interface PersonalContributionEvidenceItem {
  kind: string;
  id: string;
  label: string;
  accessible: boolean;
  versionLabel?: string;
  roundLabel?: string;
  recordedAt?: string | null;
  excerpt?: string | null;
  relationship?: PersonalEvidenceRelationship;
  destinationKind?: PersonalEvidenceDestinationKind;
  unavailableReason?: string | null;
  href?: string;
}

export interface PersonalContributionAcknowledgement {
  userId: string;
  name: string;
  decision: string;
  scope?:
    | "SELF"
    | "INDEPENDENT_PEER"
    | "AFFECTED_CONTRIBUTOR"
    | "AGREEMENT_PARTY"
    | "FEEDBACK_HANDLER"
    | "ATTRIBUTION_CONFIRMATION"
    | "UNDETERMINED";
  version?: number | null;
  note?: string;
  createdAt: string;
}

export interface PersonalContributionHistoryEvent {
  id: string;
  action: string;
  version: number;
  actorName?: string;
  note?: string | null;
  createdAt: string;
}

export interface PersonalContributionRecord {
  sourceRecord?: import("./project-contributions.js").ContributionSourceRecord;
  id: string;
  sourceRecordId: string;
  projectId: string;
  projectTitle: string;
  projectStatus: string;
  projectDeleted: boolean;
  membershipStatus: "OWNER" | "ACTIVE" | "REMOVED" | "LEFT" | "ADVISOR" | "HISTORICAL";
  recordKind: PersonalContributionRecordKind;
  title: string;
  summary: string;
  outcome?: string | null;
  milestoneTitle?: string | null;
  contributorName?: string;
  recordedByName?: string | null;
  category: ContributionCategoryKey;
  workDate: string;
  createdAt?: string;
  updatedAt?: string;
  roles: CreditRole[];
  suggestedRoles?: CreditRole[];
  sourceKind: "SYSTEM_RECORDED" | "SELF_DECLARED" | "TEAM_DECLARED" | "MENTOR_RECORDED" | "IMPORTED";
  reconciliationState: PersonalReconciliationState;
  rawStatus?: string;
  confirmationScope?: PersonalContributionConfirmationScope;
  confirmedVersion?: number | null;
  version: number;
  evidenceCount: number;
  accessibleEvidenceCount?: number;
  evidenceSources: PersonalContributionEvidenceItem[];
  evidenceAccessRestricted: boolean;
  acknowledgements: PersonalContributionAcknowledgement[];
  historyEvents?: PersonalContributionHistoryEvent[];
  workContext?: {
    evidenceNote?: string | null;
    participants: Array<{ userId: string; name: string; roles: CreditRole[] }>;
  };
  advisorFeedbackContext?: {
    kind: string;
    status: string;
    shareId?: string | null;
    shareTitle?: string | null;
    resultingRevisionRef?: string | null;
    response?: string | null;
    handledAt?: string | null;
    handledByName?: string | null;
  };
  advisorAgreementContext?: {
    status: string;
    acknowledgement: string;
    note?: string | null;
    proposedByName?: string | null;
    respondedByName?: string | null;
    respondedAt?: string | null;
  };
  manuscriptContext?: {
    manuscriptId?: string;
    snapshotId?: string;
    snapshotLabel?: string;
    title: string;
    classification?: "AUTHOR" | "ACKNOWLEDGED" | "OMITTED" | "UNREVIEWED";
    attributionStatus?: string;
    publicationStatus?: string;
  };
  reviewContext?: {
    assignmentId: string;
    reviewRequestId?: string | null;
    submissionId: string;
    revisionId?: string | null;
    revisionNumber?: number | null;
    roundNumber: number;
    overallAssessment?: string | null;
    recommendation?: string | null;
    reviewStatus?: string | null;
    commentExcerpt?: string | null;
    overallComment?: string | null;
    weightedScore?: number | null;
    keyStrengths?: string | null;
    keyConcerns?: string | null;
    submittedAt: string;
  };
  waitingOnOthers?: boolean;
  needsMyAction: boolean;
  actionKind?: "ACKNOWLEDGE_CONTRIBUTION" | "CONFIRM_ATTRIBUTION" | "RESPOND_CASE";
  canViewWorkspace: boolean;
  canRequestEdit: boolean;
  canOpenReviewRequest: boolean;
  privacyRedacted: boolean;
}

export type MentorshipHistoryStatus = "ACTIVE" | "COMPLETED" | "ENDED_EARLY" | "ENDED";

export interface PersonalMentorshipRecord {
  status: MentorshipHistoryStatus;
  startedAt: string;
  endedAt?: string;
}

export interface GlobalPersonalContributionProjectSummary {
  mentorships?: PersonalMentorshipRecord[];
  projectId: string;
  title: string;
  membershipStatus: "OWNER" | "ACTIVE" | "REMOVED" | "LEFT" | "ADVISOR" | "HISTORICAL";
  projectStatus: string;
  projectDeleted: boolean;
  canViewWorkspace: boolean;
  canDeclareContribution: boolean;
  recordCount: number;
  pendingCount: number;
  publicationStatus: string | null;
}

export type PersonalContributionExportScope = "FULL_HISTORY" | "CONFIRMED_ONLY";

export interface GlobalPersonalContributionsView {
  userId: string;
  userName: string;
  accountRestricted: boolean;
  orcid?: import("./project-contributions.js").ContributorOrcidReference;
  exportScope?: PersonalContributionExportScope;
  summary: {
    recordedWorkCount: number;
    acknowledgedCount: number;
    independentConfirmedCount?: number;
    waitingOnOthersCount?: number;
    needsMyResponseCount: number;
    projectCount: number;
  };
  projects: GlobalPersonalContributionProjectSummary[];
  items: PersonalContributionRecord[];
  cases: PersonalIntegrityCaseSummary[];
  attributionLimitations: string[];
  meta: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
  };
  generatedAt: string;
  integrityDigestSha256?: string;
}

export interface PersonalContributionHistoryExport {
  mentorships?: PersonalMentorshipRecord[];
  schemaVersion: "LUMIGAP_CONTRIBUTION_EVIDENCE_V1";
  projectId: string;
  projectTitle: string;
  projectStatus?: string;
  projectDeleted?: boolean;
  accountRestricted?: boolean;
  canViewWorkspace?: boolean;
  canDeclareInProject?: boolean;
  canFileReviewRequest?: boolean;
  userId: string;
  userName: string;
  membershipStatus: "OWNER" | "ACTIVE" | "REMOVED" | "LEFT" | "ADVISOR" | "HISTORICAL";
  membershipIntervals: Array<{ joinedAt: string; leftAt: string | null }>;
  workContributions: PersonalContributionHistoryItem[];
  allocations: PersonalAllocationHistoryItem[];
  advisorContributions: PersonalAdvisorContributionItem[];
  academicReviews?: PersonalAcademicReviewItem[];
  manuscriptAttributions?: PersonalManuscriptAttributionItem[];
  integrityCases?: PersonalIntegrityCaseSummary[];
  publicationOutcomes?: PersonalPublicationOutcomeItem[];
  systemActivities?: PersonalSystemActivityItem[];
  unifiedRecords?: PersonalContributionRecord[];
  attributionLimitations?: string[];
  privacyRedacted: boolean;
  generatedAt: string;
  integrityDigestSha256: string;
}

export interface ProjectAdvisorContributionSummary {
  mentorId: string;
  mentorName: string;
  relationshipStatus: "ACTIVE" | "ENDED" | "INVITED";
  agreements: Array<{
    id: string;
    creditRoles: CreditRole[];
    acknowledgement: string;
    status: "PROPOSED" | "ACCEPTED" | "REJECTED" | "WITHDRAWN";
    createdAt: string;
  }>;
  feedbackItems: Array<{
    id: string;
    kind: "MESSAGE" | "COMMENT" | "SUGGESTION" | "REVIEW";
    creditRoles: CreditRole[];
    status: "PENDING" | "ACCEPTED" | "REJECTED" | "RESOLVED";
    shareTitle: string | null;
    resultingRevisionRef: string | null;
    createdAt: string;
  }>;
}

export interface ProposedManuscriptAuthor {
  userId: string;
  name?: string;
  avatarUrl?: string;
  accountEmail?: string;
  order: number;
  creditRoles: CreditRole[];
  rationale: string;
  displayName?: string;
  email?: string;
  affiliation?: string;
  orcid?: string;
  orcidSource?: "AUTHENTICATED" | "MANUAL";
  orcidSharingConsent?: boolean;
  orcidAuthenticatedAt?: string;
  orcidEnvironment?: "PRODUCTION" | "SANDBOX";
  /** True when the viewer is this author and holds a live authenticated ORCID they can opt to share. */
  viewerCanAttachAuthenticatedOrcid?: boolean;
  viewerAuthenticatedOrcid?: string;
  corresponding?: boolean;
  confirmed?: boolean;
  decision?: "CONFIRM" | "CLARIFY" | "DISPUTE" | null;
  decisionNote?: string | null;
  reminderCount?: number;
  lastRemindedAt?: string | null;
  clarificationReply?: ManuscriptAttributionClarificationReply | null;
  resolutionOverride?: ManuscriptAttributionBlockerResolution | null;
}

export type ManuscriptAttributionBlockerResolutionKind =
  | "UNRESPONSIVE_PROCEED"
  | "MENTOR_ADJUDICATION"
  | "PROCEED_WITH_DISSENT";

export interface ManuscriptAttributionBlockerResolution {
  kind: ManuscriptAttributionBlockerResolutionKind;
  targetUserId: string;
  resolvedById: string;
  resolvedByName: string;
  resolvedByRole: "OWNER" | "MENTOR";
  reason: string;
  resolvedAt: string;
}

export interface ManuscriptAttributionClarificationReply {
  targetUserId: string;
  reply: string;
  repliedById: string;
  repliedByName: string;
  repliedAt: string;
}

export type AuthorOrcidEvidenceStatus =
  | "AUTHENTICATED_SHARED"
  | "MANUALLY_DECLARED"
  | "CONNECTED_NOT_SHARED"
  | "NOT_CONNECTED"
  | "CHANGED_SINCE_SNAPSHOT";

export interface AuthorOrcidEvidenceItem {
  userId: string;
  authorName: string;
  avatarUrl?: string;
  email?: string;
  order: number;
  status: AuthorOrcidEvidenceStatus;
  snapshotOrcid?: string;
  snapshotSource?: "AUTHENTICATED" | "MANUAL";
  snapshotEnvironment?: "PRODUCTION" | "SANDBOX";
  profileUrl?: string;
  note: string;
}

export interface ProposedManuscriptAcknowledgement {
  userId?: string | null;
  name: string;
  avatarUrl?: string;
  email?: string;
  affiliation?: string;
  contributionSummary: string;
  creditRoles: CreditRole[];
  permissionNote?: string;
}

export interface ReviewedNonAuthorJustification {
  userId: string;
  name?: string;
  avatarUrl?: string;
  email?: string;
  justification: string;
}

export interface DetectedScopeContributor {
  userId: string;
  name: string;
  avatarUrl?: string;
  email?: string;
  affiliation?: string;
  membershipStatus: "OWNER" | "ACTIVE" | "FORMER" | "ADVISOR";
  sources: string[];
  creditRoles: CreditRole[];
  retainedWords: number;
  allocationPercentage: string | null;
  attributionState: "AUTHOR" | "ACKNOWLEDGED" | "JUSTIFIED_NON_AUTHOR" | "UNREVIEWED";
}

export interface ManuscriptAttributionWorkRecord {
  id: string;
  version: number;
  title: string;
  workDate: string;
  reviewStatus: "CONFIRMED" | "SELF_RECORDED" | "PENDING";
  linked: boolean;
  participants: { userId: string; name: string; creditRoles: CreditRole[] }[];
}

export type ManuscriptAttributionStatus =
  | "UNINITIALIZED"
  | "PENDING_CONFIRMATION"
  | "DISPUTED"
  | "VERIFIED"
  | "SUPERSEDED";

export interface ManuscriptAttributionDecisionView {
  id: string;
  userId: string;
  userName: string;
  avatarUrl?: string;
  email?: string;
  participantKind: "AUTHOR" | "ACKNOWLEDGED" | "CONTRIBUTOR" | "ADVISOR";
  decision: "CONFIRM" | "CLARIFY" | "DISPUTE";
  note: string;
  carriedForward?: boolean;
  createdAt: string;
}

export type ManuscriptAuthorReconciliationStatus =
  | "MATCHED"
  | "MISMATCH"
  | "DOUBLE_BLIND_CONFIRMED"
  | "MANUAL_REVIEW_REQUIRED";

export interface ManuscriptAuthorReconciliation {
  status: ManuscriptAuthorReconciliationStatus;
  doubleBlind: boolean;
  extractedAuthors: string[];
  missingDeclaredAuthors: string[];
  unlistedManuscriptAuthors: string[];
  summary: string;
}

export interface ManuscriptAttributionHistoryItem {
  checkId: string;
  version: number;
  status: ManuscriptAttributionStatus;
  createdAt: string;
  isCurrent: boolean;
}

export interface ManuscriptAttributionCheckView {
  attributionLockSnapshotId?: string | null;
  viewerCanReopen?: boolean;
  canRequestIndependentReview?: boolean;
  officialSubmissionId?: string;
  documentType?: string;
  viewerId?: string;
  checkId: string | null;
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  snapshotLabel: string;
  manuscriptTitle?: string;
  sourceVersion: number;
  snapshotChecksum: string;
  hasSucceededCompilation: boolean;
  version: number;
  status: ManuscriptAttributionStatus;
  proposedAuthors: ProposedManuscriptAuthor[];
  acknowledgements: ProposedManuscriptAcknowledgement[];
  acknowledgementText: string;
  omittedContributors: ReviewedNonAuthorJustification[];
  detectedContributors: DetectedScopeContributor[];
  workContributionRecords?: ManuscriptAttributionWorkRecord[];
  /** Other current/former project members and advisors not yet detected on this manuscript's source files. */
  eligibleProjectParticipants?: DetectedScopeContributor[];
  decisions: ManuscriptAttributionDecisionView[];
  unreviewedContributorIds: string[];
  pendingAuthorIds: string[];
  unresolvedDisputes: Array<{ source: string; userId?: string; summary: string }>;
  readyForInternalSubmission: boolean;
  blockingReasons: string[];
  snapshotDigestSha256: string | null;
  verifiedAt: string | null;
  createdAt: string | null;
  viewerIsProjectOwner?: boolean;
  viewerCanManage: boolean;
  viewerCanDecide: boolean;
  hasActiveMentor?: boolean;
  viewerIsActiveMentor?: boolean;
  amendmentReason?: string | null;
  declarationHistory?: ManuscriptAttributionHistoryItem[];
  isHistoricalDeclaration?: boolean;
  clarificationReplies?: ManuscriptAttributionClarificationReply[];
  blockerResolutions?: ManuscriptAttributionBlockerResolution[];
  externalSubmissionNotice: string;
  publicationPolicy?: ManuscriptPublicationPolicy;
  pendingAcknowledgementIds?: string[];
  /** Follow-up dates are advisory. No author approval is inferred from time. */
  responseDueAt?: string | null;
  omissionReviewUntil?: string | null;
  pendingOmissionIds?: string[];
  requiredReleaseIds?: string[];
  soloExportEligible?: boolean;
  sealed?: boolean;
  authorReconciliation?: ManuscriptAuthorReconciliation;
  /** What the LaTeX source of this exact snapshot currently says (author block + Acknowledgments), so the editor can check the unsaved draft against it. */
  latexAttribution?: {
    authorEntries?: import("./manuscript-latex.js").AttributionLatexAuthorEntry[];
    available: boolean;
    authorMacroFound: boolean;
    authors: string[];
    doubleBlind: boolean;
    acknowledgementsText: string;
  };
  /** Latest declaration from a previous snapshot of this manuscript, pre-filled as an editable draft when this snapshot has not been declared yet. Never carries over positive approvals. */
  inheritedDraft?: {
    sourceSnapshotId: string;
    sourceVersion: number | null;
    proposedAuthors: ProposedManuscriptAuthor[];
    acknowledgements: ProposedManuscriptAcknowledgement[];
    omittedContributors: ReviewedNonAuthorJustification[];
    publicationPolicy?: ManuscriptPublicationPolicy;
    authorReconciliation?: ManuscriptAuthorReconciliation;
  } | null;
}

export interface ManuscriptPublicationPolicy {
  name: string;
  version: string;
  guidanceUrl?: string;
  requireAcknowledgementPermission: boolean;
  doubleBlind?: boolean;
}

export interface CreditContributionStatement {
  standard: string;
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  snapshotChecksum: string;
  attributionCheckId: string;
  attributionDigest: string;
  authors: Array<{ userId: string; name: string; order: number; corresponding: boolean; email: string; affiliation: string; orcid?: string; orcidSource?: "AUTHENTICATED" | "MANUAL"; orcidUri?: string; roles: Array<{ code: CreditRole; id: string; name: string; source: string }> }>;
  acknowledgements: ProposedManuscriptAcknowledgement[];
  policy?: ManuscriptPublicationPolicy;
  text: string;
  latex: string;
}

export interface SaveManuscriptAttributionInput {
  expectedVersion?: number;
  expectedDraftRevision?: number;
  amendmentReason?: string;
  publicationPolicy?: ManuscriptPublicationPolicy;
  proposedAuthors: Array<{
    userId: string;
    order: number;
    creditRoles: CreditRole[];
    rationale?: string;
    displayName?: string;
    email?: string;
    affiliation?: string;
    orcid?: string;
    orcidSource?: "AUTHENTICATED" | "MANUAL";
    orcidSharingConsent?: boolean;
    corresponding?: boolean;
  }>;
  acknowledgements: Array<{
    userId?: string | null;
    name: string;
    affiliation?: string;
    contributionSummary: string;
    creditRoles?: CreditRole[];
    permissionNote?: string;
  }>;
  acknowledgementText?: string;
  omittedContributors: Array<{
    userId: string;
    justification: string;
  }>;
}

export interface ManuscriptAttributionDraft {
  proposedAuthors: SaveManuscriptAttributionInput["proposedAuthors"];
  acknowledgements: ProposedManuscriptAcknowledgement[];
  omittedContributors: SaveManuscriptAttributionInput["omittedContributors"];
  publicationPolicy: ManuscriptPublicationPolicy;
}

export interface ManuscriptAttributionDraftView {
  revision: number;
  draft: ManuscriptAttributionDraft | null;
}

export type IntegrityCaseKind =
  | "CONTRIBUTION_DISPUTE"
  | "ATTRIBUTION_DISPUTE"
  | "DATA_LEAK_INCIDENT";

export type IntegrityCaseStatus =
  | "REPORTED"
  | "CONTAINED"
  | "UNDER_REVIEW"
  | "ESCALATED"
  | "RESOLVED"
  | "CLOSED";

export type IntegrityTargetKind =
  | "WORK_CONTRIBUTION"
  | "ALLOCATION_REVISION"
  | "MANUSCRIPT_ATTRIBUTION"
  | "MANUSCRIPT"
  | "PAPER_FILE"
  | "MENTOR_SHARE"
  | "PROJECT";

export type IntegrityContainmentAction =
  | "RESTRICT_EXPORT_OWNER_ONLY"
  | "SET_PROJECT_PRIVATE"
  | "REVOKE_ACTIVE_MENTOR_SHARES"
  | "RESTRICT_AI_PLATFORM_ONLY";

export interface ResearchIntegrityEventView {
  id: string;
  actor: WorkspacePerson;
  action:
    | "REPORTED"
    | "RESPONSE_ADDED"
    | "EVIDENCE_PRESERVED"
    | "CONTAINMENT_APPLIED"
    | "ESCALATED"
    | "STATUS_CHANGED"
    | "RESOLVED";
  note: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type IntegrityViolationSubtype =
  | "POST_PUBLICATION_OMISSION"
  | "UNAPPROVED_AUTHORSHIP"
  | "UNCREDITED_MENTOR_CONTRIBUTION"
  | "UNAUTHORIZED_PUBLICATION"
  | "FALSE_ATTRIBUTION"
  | "DATA_MISUSE"
  | "CONTRIBUTION_DISPUTE";

export interface IntegrityExternalPublication {
  title?: string;
  doi?: string;
  url?: string;
  venue?: string;
  publishedAt?: string;
  listedAuthors?: string;
  pdfUrl?: string;
}

export interface IntegrityEvidenceHold {
  active: boolean;
  placedAt: string;
  placedById: string;
  reason: string;
  releasedAt?: string | null;
  releasedById?: string | null;
  releaseReason?: string | null;
}

export type IntegrityConclusionType =
  | "NO_VIOLATION"
  | "REMEDIATION_REQUIRED"
  | "WARNING"
  | "TEMP_RESTRICTION"
  | "SUSPEND_ACCOUNT"
  | "DISABLE_ACCOUNT"
  | "INSTITUTIONAL_REFERRAL";

export interface IntegritySanctionRecord {
  id: string;
  userId: string;
  userName?: string;
  decisionType: IntegrityConclusionType;
  reason: string;
  appliedAt: string;
  appliedById: string;
  expiresAt?: string | null;
  accountStatusBefore?: string | null;
  accountStatusAfter?: string | null;
  active: boolean;
  overturnedAt?: string | null;
  overturnedById?: string | null;
  overturnNote?: string | null;
}

export interface IntegrityAppealRecord {
  id: string;
  appellantId: string;
  appellantName?: string;
  reason: string;
  newEvidence?: string;
  submittedAt: string;
  status: "PENDING" | "UPHELD" | "OVERTURNED" | "MODIFIED";
  decidedById?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  accountRestored?: boolean;
}

export interface IntegrityResponseRequestRecord {
  id: string;
  requestedById: string;
  targetUserIds: string[];
  note: string;
  deadlineAt?: string | null;
  requestedAt: string;
}

export interface ResearchIntegrityCaseView {
  id: string;
  projectId: string;
  projectTitle?: string;
  projectDeleted?: boolean;
  kind: IntegrityCaseKind;
  violationSubtype?: IntegrityViolationSubtype | null;
  status: IntegrityCaseStatus;
  reporter: WorkspacePerson;
  respondent: WorkspacePerson | null;
  targetKind: IntegrityTargetKind;
  targetId: string | null;
  title: string;
  description: string;
  evidenceRefs: Array<{ kind: string; id: string; label?: string }>;
  externalPublication?: IntegrityExternalPublication | null;
  evidenceHold?: IntegrityEvidenceHold | null;
  conclusion?: IntegrityConclusionType | null;
  sanctions?: IntegritySanctionRecord[];
  appeals?: IntegrityAppealRecord[];
  responseRequests?: IntegrityResponseRequestRecord[];
  preservedSnapshot: Record<string, unknown> | null;
  containmentActions: IntegrityContainmentAction[];
  escalatedAt: string | null;
  resolvedAt: string | null;
  resolvedBy: WorkspacePerson | null;
  resolutionSummary: string | null;
  events: ResearchIntegrityEventView[];
  viewerCanRespond: boolean;
  viewerCanContain: boolean;
  viewerCanEscalate: boolean;
  viewerCanResolve: boolean;
  viewerCanAppeal?: boolean;
  ownerAdjudicationBlocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateIntegrityCaseInput {
  kind: IntegrityCaseKind;
  violationSubtype?: IntegrityViolationSubtype;
  targetKind: IntegrityTargetKind;
  targetId?: string | null;
  respondentUserId?: string | null;
  title: string;
  description: string;
  evidenceRefs?: Array<{ kind: string; id: string; label?: string }>;
  externalPublication?: IntegrityExternalPublication;
}

export interface AdminIntegrityCaseDossier {
  caseView: ResearchIntegrityCaseView;
  project: {
    id: string;
    title: string;
    status: string;
    deletedAt: string | null;
    ownerId: string;
    ownerName: string;
  };
  participants: Array<{
    userId: string;
    name: string;
    email?: string;
    accountStatus: string;
    projectRole: string;
    membershipStatus: string;
  }>;
  evidenceSummary: {
    workContributions: number;
    mentorFeedbackCount: number;
    mentorAgreementCount: number;
    attributionCheckCount: number;
    evidenceEventCount: number;
  };
  purgeHoldBlocked: boolean;
  purgeHoldReasons: string[];
}

// ==========================================
// End-to-End Research Lifecycle Types
// ==========================================

export type ResearchOutputKind =
  | "DATASET"
  | "SOURCE_CODE"
  | "EXPERIMENT_RESULT"
  | "NOTEBOOK"
  | "AI_MODEL"
  | "RESEARCH_SOFTWARE"
  | "FIGURE_TABLE"
  | "RESEARCH_REPORT"
  | "MANUSCRIPT_ARTIFACT"
  | "OTHER";

export type ResearchOutputStorageKind = "EXTERNAL_LINK" | "PROJECT_FILE" | "GITHUB_REPO" | "INTERNAL_REF";

export type ResearchOutputProvenance = "TEAM_CREATED" | "EXTERNAL_SOURCE" | "DERIVED_PROCESSED";

export type ResearchOutputAccessLevel = "PROJECT_PRIVATE" | "RESTRICTED_METADATA_ONLY" | "EXTERNAL_PUBLIC";

export type ResearchOutputInternalRef = {
  kind: "MANUSCRIPT" | "MANUSCRIPT_SNAPSHOT" | "REPORT" | "EVIDENCE";
  id: string;
  version?: number;
  workspaceId?: string;
};

export interface ResearchOutputRelatedVersion {
  kind: "TASK" | "MILESTONE" | "EVIDENCE" | "CONTRIBUTION" | "QUESTION" | "MANUSCRIPT_SNAPSHOT";
  id: string;
  title: string;
  version: number;
}

export interface ResearchOutputLinkedRefs {
  taskIds?: string[];
  researchQuestionIds?: string[];
  manuscriptIds?: string[];
  snapshotIds?: string[];
  contributionIds?: string[];
  milestoneIds?: string[];
  evidenceIds?: string[];
  versions?: ResearchOutputRelatedVersion[];
  parentOutputVersions?: Array<{ outputId: string; versionLabel?: string; versionId?: string }>;
}

export interface ResearchOutputVersionItem {
  versionId?: string;
  referenceState?: "VERIFIED_IMMUTABLE" | "VERSIONED_UNVERIFIED" | "MUTABLE";
  internalRef?: ResearchOutputInternalRef | null;
  linkedRefs?: ResearchOutputLinkedRefs;
  versionNumber: number;
  versionLabel: string;
  storageKind: ResearchOutputStorageKind;
  externalUrl?: string | null;
  doi?: string | null;
  isImmutableRef?: boolean;
  githubRepo?: {
    owner: string;
    repo: string;
    branch?: string;
    commitSha?: string;
    releaseTag?: string;
    role: "IMPLEMENTATION" | "MANUSCRIPT";
  } | null;
  file?: {
    fileName: string;
    contentType: string;
    sizeBytes: number;
    checksumSha256: string;
  } | null;
  changeNote?: string | null;
  addedBy: WorkspacePerson;
  createdAt: string;
}

export interface ResearchOutputItem {
  id: string;
  projectId: string;
  title: string;
  kind: ResearchOutputKind;
  description?: string | null;
  provenance: ResearchOutputProvenance;
  accessLevel: ResearchOutputAccessLevel;
  license?: string | null;
  archived: boolean;
  addedBy: WorkspacePerson;
  contributorIds: string[];
  contributors?: WorkspacePerson[];
  canAddVersion?: boolean;
  canDownload?: boolean;
  linkedRefs: ResearchOutputLinkedRefs;
  currentVersion: ResearchOutputVersionItem;
  versions: ResearchOutputVersionItem[];
  createdAt: string;
  updatedAt: string;
}

export type PublicationAttemptStatus =
  | "NOT_SUBMITTED"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "REVISION_REQUESTED"
  | "RESUBMITTED"
  | "ACCEPTED"
  | "REJECTED"
  | "WITHDRAWN"
  | "PUBLISHED";

export const publicationStatusTransitions: Record<PublicationAttemptStatus, readonly PublicationAttemptStatus[]> = {
  NOT_SUBMITTED: ["SUBMITTED", "WITHDRAWN"],
  SUBMITTED: ["UNDER_REVIEW", "REVISION_REQUESTED", "ACCEPTED", "REJECTED", "WITHDRAWN", "PUBLISHED"],
  UNDER_REVIEW: ["REVISION_REQUESTED", "ACCEPTED", "REJECTED", "WITHDRAWN"],
  REVISION_REQUESTED: ["RESUBMITTED", "REJECTED", "WITHDRAWN"],
  RESUBMITTED: ["UNDER_REVIEW", "REVISION_REQUESTED", "ACCEPTED", "REJECTED", "WITHDRAWN"],
  ACCEPTED: ["PUBLISHED", "WITHDRAWN"],
  REJECTED: [],
  WITHDRAWN: [],
  PUBLISHED: [],
};

export interface PublicationAttemptEvent {
  version: number;
  status: PublicationAttemptStatus;
  snapshotId: string | null;
  occurredAt: string;
  recordedAt: string;
  recordedBy: WorkspacePerson;
  note: string | null;
}

export interface PublicationAuthorshipComparison {
  status: "MATCHED" | "MISMATCH" | "NO_ATTRIBUTED_SNAPSHOT" | "NO_PUBLISHED_AUTHORS";
  declaredAuthors: string[];
  publishedAuthors: string[];
  missingDeclaredAuthors: string[];
  unlistedPublishedAuthors: string[];
  summary: string;
}

export interface PublicationAttemptItem {
  id: string;
  projectId: string;
  manuscriptId?: string | null;
  snapshotId?: string | null;
  venueName: string;
  venueType?: "CONFERENCE" | "JOURNAL" | "PREPRINT" | "WORKSHOP" | "OTHER";
  submittedAt: string;
  status: PublicationAttemptStatus;
  externalSubmissionId?: string | null;
  externalUrl?: string | null;
  correspondingAuthorId?: string | null;
  revisionDeadline?: string | null;
  publisherFeedback?: string | null;
  doi?: string | null;
  publishedTitle?: string | null;
  publishedAt?: string | null;
  publishedAuthors?: string[];
  version?: number;
  canManage?: boolean;
  history?: PublicationAttemptEvent[];
  acceptedAt?: string | null;
  publicationUrl?: string | null;
  evidenceVersionIds?: string[];
  corpusPaperId?: string;
  suggestAcademicProfile?: boolean;
  verificationState: "SELF_DECLARED" | "EVIDENCE_ATTACHED" | "EXTERNAL_METADATA" | "VERIFIED";
  metadataSource?: "USER" | "CROSSREF" | "OPENALEX" | null;
  authorshipComparison?: PublicationAuthorshipComparison | null;
  recordedBy: WorkspacePerson;
  updatedAt: string;
}

export type ResearchCompletionOutcome =
  | "COMPLETED"
  | "COMPLETED_PUBLISHED"
  | "COMPLETED_UNDER_REVIEW"
  | "COMPLETED_UNPUBLISHED"
  | "COMPLETED_INTERNAL_OUTPUT"
  | "PAUSED"
  | "ENDED_INCOMPLETE";

export interface ResearchCompletionReadiness {
  projectId: string;
  projectTitle: string;
  projectStatus: string;
  outputCount: number;
  manuscriptCount: number;
  finalizedSnapshotCount: number;
  verifiedAttributionCount: number;
  contributionCount: number;
  pendingContributionCount: number;
  incompleteTaskCount?: number;
  activeMentorshipCount: number;
  completedMentorshipCount: number;
  publicationAttemptCount: number;
  publishedCount: number;
  openIntegrityCaseCount: number;
  purgeHoldBlocked: boolean;
  latestCompletionRecord: ResearchCompletionRecordView | null;
  completionHistory?: ResearchCompletionRecordView[];
  notices: string[];
}

export interface ResearchCompletionRecordView {
  id: string;
  projectId: string;
  outcome: ResearchCompletionOutcome;
  summary: string;
  limitations?: string | null;
  recordedBy: WorkspacePerson;
  recordedAt: string;
  projectStatusAfter: string;
  outputCount: number;
  finalizedSnapshotCount: number;
  openIntegrityCaseCountAtRecord: number;
  pendingContributionCountAtRecord: number;
  publicationStatusSummary: string;
  reopenedAt?: string | null;
  reopenedBy?: WorkspacePerson | null;
  reopenReason?: string | null;
}


// ==========================================
// Scientific Integrity & Contribution Types
// ==========================================

export type CitationIssueKind =
  | "NONE"
  | "MISSING_FROM_BIB"
  | "DUPLICATE_KEY"
  | "METADATA_MISMATCH"
  | "UNVERIFIED"
  | "SERVICE_UNAVAILABLE";

export type CitationDoiStatus =
  | "UNCHECKED"
  | "VALID"
  | "INVALID_FORMAT"
  | "NOT_FOUND"
  | "METADATA_MISMATCH"
  | "NO_DOI_SUPPLIED"
  | "SERVICE_UNAVAILABLE";

export interface CitationIntegrityItem {
  key: string;
  citationKey?: string;
  title?: string;
  doi?: string;
  status?: string;
  filePath: string;
  line?: number;
  bibEntry?: {
    type?: string;
    title?: string;
    authors?: string[];
    year?: number;
    doi?: string;
    journal?: string;
  } | null;
  matchedPaperId?: string | null;
  matchedPaperTitle?: string | null;
  doiStatus: CitationDoiStatus;
  issueKind: CitationIssueKind;
  issueMessage: string;
  verifiedById?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  verificationNote?: string | null;
  screeningStatus?: string | null;
  citationPolicy?: "APPROVED" | "BACKGROUND_REFERENCE" | "EXCLUDED_EXCEPTION_REQUIRED" | "NEEDS_SCREENING" | null;
  citationRole?: "STUDY_SOURCE" | "BACKGROUND_REFERENCE" | "EXCLUDED_REFERENCE_CONFIRMED" | "NEEDS_SCREENING_REVIEW" | null;
  screeningWarning?: string | null;
}

export type AiPurpose =
  | "SEARCH"
  | "OUTLINE"
  | "SUMMARY"
  | "LANGUAGE_POLISH"
  | "ANALYSIS"
  | "CODE_ASSISTANCE"
  | "OTHER";

export interface AiTransparencyItem {
  id: string;
  source: "PLATFORM" | "MANUAL_EXTERNAL";
  toolName: string;
  userId: string;
  userName: string;
  purpose: AiPurpose;
  purposeDescription: string;
  affectedScope?: string | null;
  humanOversightVerified: boolean;
  humanOversightNote?: string | null;
  verifiedById?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
  verificationNote?: string | null;
  createdAt: string;
}

export interface MemberCreditItem {
  userId: string;
  name: string;
  email: string;
  role: "OWNER" | "MEMBER" | "ADVISOR";
  creditRoles: CreditRole[];
  systemEvidence: {
    tasksCompleted: number;
    wordsWritten: number;
    papersScreened: number;
    activeDays: number;
  };
  externalContribution?: string | null;
  confirmationStatus: "CONFIRMED" | "PENDING" | "DISPUTED";
  confirmedAt?: string | null;
  confirmationNote?: string | null;
}

export interface AuthorshipRegistryItem {
  userId: string;
  name: string;
  email: string;
  order: number;
  isCorresponding: boolean;
  creditRoles: CreditRole[];
  rationale: string;
  confirmationStatus: "CONFIRMED" | "PENDING" | "DISPUTED";
  confirmationNote?: string | null;
  confirmedAt?: string | null;
}

export interface AccessProvenanceItem {
  userId: string;
  name: string;
  email: string;
  systemRole: string;
  projectRole: "OWNER" | "CONTRIBUTOR" | "AUTHOR" | "COPYRIGHT_HOLDER" | "MENTOR" | "VIEWER";
  documentPermissions: {
    canViewManuscript: boolean;
    canEditManuscript: boolean;
    canComment: boolean;
    mentorScope?: string | null;
  };
  copyrightHolder: boolean;
}

export interface ProjectIntegrityOverview {
  projectId: string;
  projectTitle: string;
  citations: {
    totalCount: number;
    validCount: number;
    brokenCount: number;
    mismatchedCount: number;
    unverifiedCount: number;
    items: CitationIntegrityItem[];
  };
  aiTransparency: {
    platformRunsCount: number;
    manualDeclarationsCount: number;
    unverifiedCount: number;
    items: AiTransparencyItem[];
    declarationSummaryMarkdown: string;
  };
  contributions: {
    members: MemberCreditItem[];
    authors: AuthorshipRegistryItem[];
    allConfirmed: boolean;
  };
  access: {
    roles: AccessProvenanceItem[];
    recentEvents: ProjectSecurityEventView[];
    openDisputesCount: number;
  };
  submissionChecklist: {
    citationsReady: boolean;
    citationsWarning: string | null;
    aiDeclarationsReady: boolean;
    aiWarning: string | null;
    authorshipReady: boolean;
    authorshipWarning: string | null;
    accessReady: boolean;
    accessWarning: string | null;
    readyForOfficialSubmission: boolean;
  };
}

export interface VerifyCitationInput {
  citationKey: string;
  note?: string;
  action: "VERIFY" | "UNVERIFY";
}

export interface DeclareExternalAiInput {
  id?: string;
  toolName: string;
  purpose: AiPurpose;
  purposeDescription: string;
  affectedScope?: string;
  humanOversightVerified: boolean;
  humanOversightNote?: string;
}

export interface UpdateMemberCreditInput {
  memberUserId: string;
  creditRoles: CreditRole[];
  externalContribution?: string;
}

export interface ConfirmCreditInput {
  decision: "CONFIRM" | "DISPUTE";
  note?: string;
}

export interface UpdateAuthorshipInput {
  authors: Array<{
    userId: string;
    order: number;
    isCorresponding: boolean;
    creditRoles: CreditRole[];
    rationale?: string;
  }>;
  copyrightHolders?: string[];
}

export interface ConfirmAuthorshipInput {
  decision: "CONFIRM" | "DISPUTE";
  note?: string;
}
