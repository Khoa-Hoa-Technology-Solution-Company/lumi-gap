import type { ISODateString } from "./common.js";
import type { ManuscriptType } from "./manuscript-templates.js";

export type SubmissionType =
  | ManuscriptType
  | "RESEARCH_PROPOSAL"
  | "LITERATURE_REVIEW"
  | "RESEARCH_GAP"
  | "METHODOLOGY"
  | "THESIS_CHAPTER"
  | "THESIS_DRAFT"
  | "RESEARCH_PAPER"
  | "SOFTWARE_RESEARCH_PROJECT";

export type SubmissionStatus =
  | "DRAFT"
  | "WAITING_FEEDBACK"
  | "REVISION_REQUESTED"
  | "FEEDBACK_RECEIVED"
  | "READY_TO_ADVANCE"
  | "SUBMITTED"
  | "AI_PRE_REVIEW"
  | "READY_FOR_REVIEW"
  | "UNDER_REVIEW"
  | "REVISED"
  | "COMPLETED"
  | "REJECTED"
  | "WITHDRAWN";

export interface ReviewAvailabilitySettings {
  availableForReview: boolean;
  acceptedFields: string[];
  acceptedTopics: string[];
  acceptedSubmissionTypes: SubmissionType[];
  maximumActiveReviews: number;
  preferredReviewWorkload?: string;
  availabilityNote?: string;
  temporarilyUnavailableUntil?: ISODateString;
  autoRecommendationEnabled: boolean;
  activeReviewCount: number;
}

export interface ReviewOpportunity {
  id: string;
  title: string;
  abstract?: string;
  submissionType?: SubmissionType;
  researchField?: string;
  researchGoal?: string;
  claimedResearchGap?: string;
  methodology?: string;
  keywords: string[];
  status: SubmissionStatus;
  currentRevisionNumber: number;
  expectedWorkload?: string;
  matchReasons: string[];
  matchScore: number;
  submittedAt: ISODateString;
  authorVisibility: "DOUBLE_BLIND" | "SUMMARY_ONLY";
}

export interface StructuredSubmissionInput {
  projectId: string;
  title: string;
  abstract?: string;
  submissionType?: SubmissionType;
  researchField?: string;
  researchGoal?: string;
  researchQuestions?: string[];
  claimedResearchGap?: string;
  claimedContribution?: string;
  methodology?: string;
  scope?: string;
  keywords?: string[];
  expectedReviewWorkload?: string;
  authorIds?: string[];
  declaredConflictUserIds?: string[];
  mentorId?: string;
  contentSnapshot?: string;
  message?: string;
}

export type HumanReviewRecommendation =
  | "ACCEPT"
  | "MINOR_REVISION"
  | "MAJOR_REVISION"
  | "REJECT";

export type AcademicReviewMode =
  | "GUIDED_FEEDBACK"
  | "STRUCTURED_REVIEW"
  | "RUBRIC_ASSESSMENT";

export type ReviewTemplateSource = "SYSTEM" | "PERSONAL" | "PROJECT";
export type ReviewTemplateStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type ReviewRequestStatus =
  | "REQUESTED"
  | "ACCEPTED"
  | "IN_REVIEW"
  | "SUBMITTED"
  | "REVISION_REQUESTED"
  | "RESUBMITTED"
  | "COMPLETED"
  | "DECLINED"
  | "CANCELLED"
  | "EXPIRED";

export type StructuredAssessment =
  | "MAJOR_ISSUES"
  | "NEEDS_IMPROVEMENT"
  | "ADEQUATE"
  | "STRONG"
  | "NOT_APPLICABLE";

export type OverallAcademicAssessment =
  | "STRONG"
  | "MINOR_REVISION"
  | "MAJOR_REVISION"
  | "NOT_READY"
  | "COMPLETE";

export type ReviewRevisionStatus = "OPEN" | "ADDRESSED" | "ACCEPTED" | "REOPENED";

export interface ReviewCriterionLevelInput {
  label: string;
  description?: string;
  score: number;
}

export interface ReviewTemplateCriterionInput {
  key?: string;
  title: string;
  description?: string;
  required: boolean;
  allowNotApplicable: boolean;
  weight?: number;
  levels?: ReviewCriterionLevelInput[];
}

export interface ReviewTemplateVersionInput {
  name?: string;
  artifactType?: string | null;
  reviewMode: AcademicReviewMode;
  description?: string;
  guidelines: string[];
  criteria: ReviewTemplateCriterionInput[];
}

export interface CreateReviewTemplateInput extends ReviewTemplateVersionInput {
  name: string;
  artifactType?: string;
  source: ReviewTemplateSource;
  projectId?: string;
  publish?: boolean;
}

export interface ReviewTemplateSummary {
  id: string;
  name: string;
  description?: string;
  source: ReviewTemplateSource;
  artifactType?: string;
  status: ReviewTemplateStatus;
  ownerId?: string;
  projectId?: string;
  canManage?: boolean;
  hasDraftVersion?: boolean;
  draftVersionNumber?: number;
  activeVersion?: ReviewTemplateVersionDetail;
  updatedAt: ISODateString;
}

export interface ReviewTemplateVersionDetail {
  id: string;
  templateId?: string;
  templateName?: string;
  templateSource?: ReviewTemplateSource;
  versionNumber: number;
  reviewMode: AcademicReviewMode;
  description?: string;
  guidelines: string[];
  status: "DRAFT" | "PUBLISHED";
  publishedAt?: ISODateString;
  criteria: Array<Omit<ReviewTemplateCriterionInput, "levels"> & {
    id: string;
    key: string;
    order: number;
    levels: Array<ReviewCriterionLevelInput & { id: string; position: number }>;
  }>;
}

export interface ChangeReviewTemplateInput {
  templateVersionId: string | null;
  expectedTemplateVersionId?: string | null;
  expectedRevisionId?: string;
  expectedDraftUpdatedAt?: string | null;
  confirmDraftReset?: boolean;
  reason?: string;
}

export interface ReviewTemplateSelectionState {
  canChangeTemplate: boolean;
  mandatoryProjectTemplate: boolean;
  hasDraftResponses: boolean;
  draftResponseCount: number;
  submittedRoundCount: number;
}

export interface EligibleReviewTemplatesPayload extends ReviewTemplateSelectionState {
  requestId: string;
  currentTemplateVersionId: string | null;
  assignedTemplateVersionId?: string | null;
  canUseNoTemplate?: boolean;
  artifactRevisionId?: string;
  draftUpdatedAt?: string | null;
  suggestedTemplateVersionId?: string;
  artifactType?: string;
  templates: ReviewTemplateSummary[];
}

export interface CreateReviewRequestInput {
  manuscript?: { projectId: string; manuscriptId: string; snapshotId: string; checkId: string; authorIds: string[] };
  revisionId?: string;
  purpose?: "MENTOR_GUIDANCE" | "PEER_REVIEW";
  submissionId?: string;
  reportId?: string;
  reviewerId: string;
  templateVersionId: string;
  message?: string;
  dueAt?: ISODateString;
}

export interface ResubmitReviewRequestInput {
  revisionId?: string;
  reportId?: string;
  responses: Array<{ revisionItemId: string; responseText: string }>;
}

export type ReviewCriterionScopeStatus = "OUTSIDE_SCOPE" | "INSUFFICIENT_EVIDENCE";

export interface ReviewCriterionResponseInput {
  criterionKey: string;
  comment?: string;
  evidence?: string;
  assessment?: StructuredAssessment;
  performanceLevelId?: string;
  notApplicable?: boolean;
  scopeStatus?: ReviewCriterionScopeStatus;
}

export type FeedbackItemPriority = "MAJOR" | "MINOR" | "SUGGESTION";

export interface RequiredRevisionInput {
  priority: FeedbackItemPriority;
  description: string;
  criterionKey?: string;
  integrityCheckKey?: string;
  requiresAction?: boolean;
  locator?: string;
  quotation?: string;
}

export type MentorFeedbackAction = "CONTINUE" | "SELF_REVISE" | "RESUBMIT";
export type MentorReviewOutcome = "SEND_FEEDBACK" | "REQUEST_RESUBMISSION" | "INTERNAL_APPROVAL";
export type ReviewRevisionSeverity = "MINOR_REVISION" | "MAJOR_REVISION";

export type IntegrityReviewStatus = "CHECKED" | "CONCERN" | "NOT_APPLICABLE" | "INSUFFICIENT_EVIDENCE";

export interface AcademicReviewInput {
  /** Submit mentor comments without a readiness assessment or requested changes. */
  commentOnly?: boolean;
  /** Mentor guidance feedback-first mode: allows overall comment + prioritized items without requiring full rubric scoring. */
  feedbackOnly?: boolean;
  /** Mentor next-step recommendation when using feedback-first mode. */
  mentorAction?: MentorFeedbackAction;
  mentorOutcome?: MentorReviewOutcome;
  revisionSeverity?: ReviewRevisionSeverity;
  clientKey?: string;
  integrityChecks?: Record<string, { status: IntegrityReviewStatus; note?: string }>;
  feedbackIntegrityChecks?: Record<string, { status: "CONCERN"; note?: string }>;
  /** null means the reviewer started from a workspace with no saved draft. */
  expectedDraftUpdatedAt?: string | null;
  expectedRevisionId?: string;
  expectedTemplateVersionId?: string | null;
  expectedRoundNumber?: number;
  keyStrengths?: string;
  keyConcerns?: string;
  overallComment?: string;
  overallAssessment?: OverallAcademicAssessment;
  responses: ReviewCriterionResponseInput[];
  requiredRevisions?: RequiredRevisionInput[];
}

export function isFeedbackItemComplete(item: Pick<RequiredRevisionInput, "description">): boolean {
  return item.description.trim().length >= 3;
}

export function feedbackRequiresAction(item: { priority?: string | null; requiresAction?: boolean | null }): boolean {
  return item.requiresAction ?? item.priority !== "SUGGESTION";
}

export function hasLinkedReviewFeedback(items: RequiredRevisionInput[] | undefined, criterionKey: string): boolean {
  return Boolean(items?.some(item => item.criterionKey === criterionKey && isFeedbackItemComplete(item)));
}

export function hasIntegrityExplanation(input: Pick<AcademicReviewInput, "integrityChecks" | "requiredRevisions">, key: string): boolean {
  return (input.integrityChecks?.[key]?.note?.trim().length ?? 0) >= 10
    || Boolean(input.requiredRevisions?.some(item => item.integrityCheckKey === key && item.description.trim().length >= 10));
}

export function mentorFeedbackIssue(
  input: Pick<AcademicReviewInput, "overallComment" | "requiredRevisions" | "feedbackIntegrityChecks">,
  action: MentorFeedbackAction,
  previous: { unresolved: number; awaitingVerification: number; verified: number },
) {
  const items = input.requiredRevisions ?? [];
  const hasRequiredItem = items.some(item => feedbackRequiresAction(item) && isFeedbackItemComplete(item));
  const hasOverallComment = Boolean(input.overallComment?.trim());
  if (previous.awaitingVerification) return "verifyPrevious";
  if (action !== "RESUBMIT" && previous.unresolved) return "unresolvedPrevious";
  if (action === "RESUBMIT" && !hasRequiredItem && !previous.unresolved && !hasOverallComment) return "resubmitNeedsItem";
  if (action === "SELF_REVISE" && !hasRequiredItem) return "selfReviseNeedsItem";
  const hasClarification = Object.keys(input.feedbackIntegrityChecks ?? {}).some(key => hasIntegrityExplanation({ integrityChecks: input.feedbackIntegrityChecks, requiredRevisions: items }, key));
  if (!hasOverallComment && !items.some(isFeedbackItemComplete) && !hasClarification && !previous.unresolved && !previous.verified) return "missingComment";
  return null;
}

export interface ReviewCriterionDefinition {
  id: string;
  key: string;
  label: string;
  description?: string;
  order: number;
}

export interface ReviewResponseInput {
  criterionKey: string;
  comment: string;
  evidence?: string;
  rating?: number;
}

export interface HumanReviewInput {
  overallComment: string;
  recommendation: HumanReviewRecommendation;
  responses: ReviewResponseInput[];
}

export type ContributionVerificationStatus =
  | "SELF_DECLARED"
  | "PENDING_CONFIRMATION"
  | "VERIFIED_BY_LUMIGAP"
  | "EXTERNALLY_VERIFIED"
  | "REJECTED";
