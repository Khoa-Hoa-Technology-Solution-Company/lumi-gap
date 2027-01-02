import type { CreditRole } from "./project-contributions.js";
import type { ProjectChatReference } from "./project.js";

export const mentorPermissions = ["OVERVIEW_VIEW", "PAPERS_VIEW", "PAPERS_COMMENT", "PAPERS_SUGGEST", "GAPS_VIEW", "GAPS_COMMENT", "GAPS_RECOMMEND", "TASKS_VIEW", "TASKS_SUGGEST", "TASKS_ASSIGN", "MANUSCRIPTS_VIEW", "MANUSCRIPTS_COMMENT", "MANUSCRIPTS_SUGGEST", "MANUSCRIPTS_REVIEW", "MENTOR_CHAT", "SUBMISSIONS_VIEW", "CONTRIBUTIONS_VIEW"] as const;
export type MentorPermission = typeof mentorPermissions[number];
export interface MentorChatConversation {
  projectId: string;
  projectTitle: string;
  accessId: string;
  latestMessage: { id: string; preview: string; createdAt: string; own: boolean } | null;
  unreadCount: number;
  canWrite: boolean;
}
export interface MentorChatInbox {
  items: MentorChatConversation[];
  totalUnread: number;
  page: number;
  hasNext: boolean;
}
export interface MentorChatInboxQuery {
  page?: number;
  q?: string;
  unread?: "true";
  projectId?: string;
  accessId?: string;
}
export const mentorDefaultPermissions: readonly MentorPermission[] = ["OVERVIEW_VIEW", "MENTOR_CHAT", "TASKS_ASSIGN"];
export type MentorPaperAccessMode = "VIEW" | "COMMENT";
export interface MentorPaperShareInput { kind: "PAPER"; resourceId: string; accessMode: MentorPaperAccessMode; expectedVersion: number; message?: string }
export type MentorPreset = "OBSERVER" | "ADVISOR" | "REVIEWER";
export const mentorPresets: Record<MentorPreset, readonly MentorPermission[]> = {
  OBSERVER: ["OVERVIEW_VIEW", "PAPERS_VIEW", "GAPS_VIEW", "TASKS_VIEW", "MANUSCRIPTS_VIEW", "SUBMISSIONS_VIEW", "CONTRIBUTIONS_VIEW"],
  ADVISOR: ["OVERVIEW_VIEW", "PAPERS_VIEW", "PAPERS_COMMENT", "PAPERS_SUGGEST", "GAPS_VIEW", "GAPS_COMMENT", "GAPS_RECOMMEND", "TASKS_VIEW", "TASKS_SUGGEST", "TASKS_ASSIGN", "MANUSCRIPTS_VIEW", "MANUSCRIPTS_COMMENT", "MANUSCRIPTS_SUGGEST", "MENTOR_CHAT", "SUBMISSIONS_VIEW", "CONTRIBUTIONS_VIEW"],
  REVIEWER: mentorPermissions.filter(permission => permission !== "TASKS_ASSIGN"),
};
export const mentorResourceKinds = ["OVERVIEW", "PAPER", "GAP", "TASK", "MILESTONE", "MANUSCRIPT", "SUBMISSION", "CONTRIBUTION"] as const;
export type MentorResourceKind = typeof mentorResourceKinds[number];
export interface MentorShareInput { kind: MentorResourceKind; resourceId: string; sectionKey: string; title: string; content: string }
export interface MentorPolicyInput { preset: MentorPreset; permissions: MentorPermission[]; expiresAt: string | null; shares?: MentorShareInput[] }
export interface MentorAccessPolicy { id: string; requestId: string; relationshipId: string | null; version: number; preset: MentorPreset; permissions: MentorPermission[]; expiresAt: string | null; revokedAt: string | null; effective: boolean }
export function mentorAllowsDirectAssignment(policy: { preset: string; permissions: readonly string[] }): boolean {
  return policy.permissions.includes("MENTOR_CHAT") && (policy.preset === "ADVISOR" || policy.permissions.includes("TASKS_ASSIGN"));
}
export interface MentorPaperMetadata { authors: string[]; publicationYear: number; doi: string | null; source: string | null; originalUrl: string | null; paperHref?: string | null }
export interface MentorSharedResource extends MentorShareInput { message?: string | null; paper?: MentorPaperMetadata | null; canUnshare?: boolean; hasPdf?: boolean; accessMode?: MentorPaperAccessMode | null; canComment?: boolean; id: string; createdAt: string; revokedAt: string | null }
export type MentorResourceSummary = Omit<MentorSharedResource, "content">;
export interface MentorRelatedTaskSummary {
  id: string;
  title: string;
  status: string;
  dueAt?: string | null;
  completedAt?: string | null;
  assigneeName?: string | null;
  assigneeId?: string | null;
  version?: number;
}
export interface MentorFeedbackResultEntry {
  id: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  report: MentorTaskResultReport;
  review?: MentorTaskResultReview;
}
export interface MentorFeedback {
  /** Conversation metadata calculated from replies visible in this mentor channel. */
  replyCount?: number;
  awaitingResponse?: boolean;
  proposalWithdrawn?: boolean;
  canReportResult?: boolean;
  assignmentShare?: { id: string; title: string };
  authorAvatarUrl?: string;
  handledByAvatarUrl?: string;
  chatReference?: ProjectChatReference | null;
  bodyOmitted?: boolean;
}
export const mentorGuidanceSections = ["discussion", "progress", "proposals", "messages"] as const;
export type MentorGuidanceSection = typeof mentorGuidanceSections[number];
export const guidanceTaskStates = ["AWAITING_TEAM", "IN_PROGRESS", "AWAITING_REVIEW", "NEEDS_SUPPLEMENT", "DONE", "OVERDUE"] as const;
export type GuidanceTaskState = typeof guidanceTaskStates[number];
export function mentorGuidanceSection(intent?: MentorGuidanceIntent | null): Exclude<MentorGuidanceSection, "messages"> {
  return intent?.taskProposal ? "proposals" : intent?.type === "CHECK_IN" ? "progress" : "discussion";
}
export interface MentorTaskResultReview {
  outcome: "NEEDS_SUPPLEMENT" | "CONFIRMED";
  note: string;
  authorName: string;
  createdAt: string;
}
export interface ReviewMentorTaskResultInput {
  resultId: string;
  outcome: MentorTaskResultReview["outcome"];
  note: string;
  clientKey: string;
}
export interface MentorFeedback { recommendedPaper?: { id: string; title: string; inProject: boolean } | null; guidance?: MentorGuidanceIntent; resultReport?: MentorTaskResultReport; relatedTasks?: MentorRelatedTaskSummary[]; linkedProposals?: MentorFeedback[]; resultReports?: MentorFeedbackResultEntry[]; id: string; authorId: string; authorName: string; mentor: boolean; shareId: string | null; replyToId: string | null; kind: "MESSAGE" | "COMMENT" | "SUGGESTION" | "REVIEW"; body: string; creditRoles: CreditRole[]; status: "PENDING" | "ACCEPTED" | "REJECTED" | "RESOLVED" | "ASSIGNED" | "WITHDRAWN"; version: number; handledById: string | null; handledByName?: string; handledAt: string | null; response: string; resultingRevisionRef?: string | null; createdAt: string }
export interface MentorAgreement { id: string; proposedById: string; creditRoles: CreditRole[]; acknowledgement: string; note: string; status: "PROPOSED" | "ACCEPTED" | "REJECTED" | "WITHDRAWN"; respondedById: string | null; createdAt: string }
export interface MentorProjectTeamMember {
  id: string;
  name: string;
  role: "OWNER" | "MEMBER";
  avatarUrl?: string | null;
  academicRole?: string | null;
  institutionName?: string | null;
  department?: string | null;
  programName?: string | null;
  headline?: string | null;
  researchInterests?: string[];
  skills?: string[];
  publicHandle?: string | null;
  profileAccessible?: boolean;
}
export interface MentorProjectBasics {
  summary: string | null;
  researchField: string | null;
  researchAreas?: string[];
  researchStage?: string | null;
  status: string;
  team: MentorProjectTeamMember[];
}
export const mentorResourceCategories = ["ALL", "MANUSCRIPT_REPORT", "REFERENCE_PAPER", "RESEARCH_PLAN", "RESEARCH_GAP"] as const;
export type MentorResourceCategory = typeof mentorResourceCategories[number];
export const mentorResourceSorts = ["newest", "oldest", "title"] as const;
export type MentorResourceSort = typeof mentorResourceSorts[number];
export type MentorResourcePermissionLabel = "VIEW_ONLY" | "COMMENT" | "REVIEW_ASSIGNED";
export type MentorResourceSourceKind = "EXPLICIT_SHARE" | "REVIEW_REQUEST";
export interface MentorResourceVersionEntry {
  revisionId: string;
  revisionNumber: number;
  originalFileName?: string | null;
  contentType?: string | null;
  createdAt: string;
  reviewRequestId?: string | null;
  assignmentId?: string | null;
  reviewId?: string | null;
  reviewStatus?: string | null;
}
export interface MentorResourceReviewLink {
  requestId: string;
  assignmentId: string;
  revisionId: string;
  revisionNumber: number;
  status: string;
  createdAt: string;
}
export interface MentorReviewResource { id: string; submissionId: string; title: string; revisionId: string; revisionNumber: number; status: string; createdAt: string }
export interface MentorResourceInboxItem {
  id: string;
  canonicalKey?: string;
  projectId: string;
  projectTitle: string;
  sharedByName?: string;
  accessId: string;
  category?: Exclude<MentorResourceCategory, "ALL">;
  sourceKinds?: MentorResourceSourceKind[];
  permissionMode?: MentorResourcePermissionLabel;
  documentType?: string | null;
  originalFileName?: string | null;
  latestRevisionNumber?: number | null;
  latestRevisionId?: string | null;
  sharedVersionCount?: number;
  versions?: MentorResourceVersionEntry[];
  reviewRequests?: MentorResourceReviewLink[];
  sharedAt?: string;
  resource: MentorResourceSummary;
}
export interface MentorResourceInboxQuery {
  q?: string;
  projectId?: string;
  paperId?: string;
  resourceId?: string;
  category?: MentorResourceCategory;
  sort?: MentorResourceSort;
  pageSize?: number;
}
export interface MentorResourceInbox extends MentorAccessPage<MentorResourceInboxItem> {
  unfilteredTotal: number;
  projects: { id: string; title: string }[];
  categoryCounts?: Record<MentorResourceCategory, number>;
}
export interface MentorWorkspaceLatestMessage {
  id: string;
  preview: string;
  authorName: string;
  own: boolean;
  createdAt: string;
}
/** Read-only, minimal publication progress summary shown to active mentors (no internal portal URLs, IDs, or reviewer feedback). */
export interface MentorPublicationStatusItem {
  id: string;
  venueName: string;
  venueType: "JOURNAL" | "CONFERENCE" | "WORKSHOP" | "PREPRINT" | "OTHER";
  status: import("./research-trust.js").PublicationAttemptStatus;
  manuscriptTitle?: string | null;
  correspondingAuthorName?: string | null;
  submittedAt?: string | null;
  revisionDeadline?: string | null;
  acceptedAt?: string | null;
  publishedAt?: string | null;
  doi?: string | null;
  publicationUrl?: string | null;
}
export interface MentorAccessWorkspace { viewerId: string; projectId: string; title: string; assignableMembers?: MentorTaskAssignee[]; basics?: MentorProjectBasics; publications?: MentorPublicationStatusItem[]; canManage: boolean; readOnly: boolean; page: number; pageSize: number; total: number; hasNext: boolean; policies: { confirmedSupportNeeds?: string[]; mentoringScope?: Pick<import("./project.js").MentorshipInitialAgreement, "agreedSupportAreas" | "sharedSupportAreas" | "sharedNeeds" | "needConfirmations">; policy: MentorAccessPolicy; mentorRole?: string | null; startedAt?: string; mentorInstitution?: string | null; mentorAvatarUrl?: string | null; mentorPublicHandle?: string | null; mentorProfileAccessible?: boolean; mentorId: string; mentorName: string; invitationState: "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "EXPIRED"; unreadCount?: number; pendingWorkCount?: number; pendingWorkSignature?: string | null; latestMessage?: MentorWorkspaceLatestMessage | null; reviewResources?: MentorReviewResource[]; shares: MentorResourceSummary[] }[] }
export interface MentorAccessPage<T> { items: T[]; total: number; page: number; pageSize: number; hasNext: boolean }
/** Only tasks assigned to the authenticated mentor in this project. */
export interface MentorAssignedTask {
  id: string;
  title: string;
  description: string;
  status: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
  dueAt: string | null;
  blockedReason: string;
  submissionId: string | null;
}

/** Explicit guidance intent is stored with the existing immutable FEEDBACK_CREATED event. */
export type ProgressPeriodPreset = "SINCE_LAST" | "7D" | "14D" | "30D" | "CUSTOM";
export interface ProgressMetricsCounts {
  tasksCompleted: number;
  tasksInProgress: number;
  tasksBlocked: number;
  milestonesCompleted: number;
  milestonesTotal: number;
  papersScreened: number;
  papersIncluded: number;
  papersTotal: number;
  evidenceCount: number;
  gapsCount: number;
  manuscriptUpdates: number;
}
export interface ProgressPeriodSpec {
  preset: ProgressPeriodPreset;
  from?: string;
  to?: string;
  previousCheckInAt?: string | null;
}
export interface ProgressMetricsSnapshot {
  period: ProgressPeriodSpec;
  inPeriod: ProgressMetricsCounts;
  cumulative: ProgressMetricsCounts;
  computedAt: string;
}
export interface ProgressEvidenceRef {
  kind: "SHARE" | "TASK" | "MILESTONE" | "GAP" | "MANUSCRIPT" | "PAPER";
  id: string;
  label: string;
  shareId?: string;
}
export interface ProgressIncludedSections {
  metrics: boolean;
  tasks: boolean;
  milestones: boolean;
  screening: boolean;
  evidence: boolean;
  gaps: boolean;
  manuscripts: boolean;
}
export interface ProgressReportProvenance {
  computedAt: string;
  senderId: string;
  senderName: string;
  recipientMentorId: string;
  recipientMentorName: string;
  accessId: string;
}
export interface AssignMentorTaskInput {
  title: string;
  expectedOutcome: string;
  assigneeId: string;
  dueAt?: string | null;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  shareId?: string | null;
  sourceFeedbackId?: string | null;
  clientKey: string;
}
export interface AssignMentorTaskResult { feedbackId: string; taskId: string }
export type MentorTaskAssignee = Pick<MentorProjectTeamMember, "id" | "name" | "role" | "avatarUrl">;

export interface MentorTaskProposal {
  title: string;
  expectedOutcome: string;
  suggestedDueAt?: string | null;
  sourceFeedbackId?: string | null;
  sourceReportTitle?: string | null;
  evidenceSummary?: string;
}
export interface MentorTaskResultReport {
  taskId: string;
  taskTitle: string;
  taskStatus: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
  summary: string;
  evidenceShareId?: string | null;
  evidenceTitle?: string | null;
  limitations?: string;
  reportedAt: string;
}
export interface MentorCheckIn {
  completed: string;
  difficulties: string;
  questions: string;
  nextSteps: string;
  agreedFrequency?: string;
  period?: ProgressPeriodSpec;
  metrics?: ProgressMetricsSnapshot;
  includedSections?: ProgressIncludedSections;
  evidenceRefs?: ProgressEvidenceRef[];
  provenance?: ProgressReportProvenance;
}
export interface MentorGuidanceIntent {
  type: "QUESTION" | "SUGGESTION" | "CHECK_IN";
  title: string;
  responseRequested: boolean;
  recommendedPaperId?: string;
  checkIn?: MentorCheckIn;
  taskProposal?: MentorTaskProposal;
  resultReport?: MentorTaskResultReport;
}
export interface ProgressMetricsPreview {
  period: ProgressPeriodSpec;
  inPeriod: ProgressMetricsCounts;
  cumulative: ProgressMetricsCounts;
  computedAt: string;
  lastCheckInAt: string | null;
  shareableEvidence: Array<{
    shareId: string;
    kind: MentorResourceKind;
    resourceId: string;
    title: string;
  }>;
  recentTasks: Array<{
    id: string;
    title: string;
    status: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
    completedAt: string | null;
    blockedReason?: string;
  }>;
}
export interface AcceptMentorTaskProposalInput {
  expectedVersion: number;
  clientKey: string;
  mode: "CREATE" | "LINK";
  title?: string;
  description?: string;
  assigneeId?: string | null;
  dueAt?: string | null;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  milestoneId?: string | null;
  existingTaskId?: string;
  response?: string;
}
export interface AcceptMentorTaskProposalResult {
  feedbackId: string;
  feedbackVersion: number;
  status: "ACCEPTED";
  taskId: string;
  taskVersion: number;
  taskTitle: string;
  mode: "CREATE" | "LINK";
}
export interface ReportMentorTaskResultInput {
  taskId: string;
  summary: string;
  evidenceShareId?: string | null;
  limitations?: string;
  clientKey: string;
}
