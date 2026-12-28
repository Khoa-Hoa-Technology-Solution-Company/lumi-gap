export const mentorWorkKinds = ["TASK", "MANUSCRIPT_REVIEW", "PROPOSAL_REVIEW", "MENTOR_QUESTION"] as const;
export type MentorWorkKind = typeof mentorWorkKinds[number];
export type MentorWorkStatus = "TODO" | "IN_PROGRESS" | "BLOCKED" | "WAITING" | "DONE";
export type MentorWorkPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type MentorWorkPrioritySource = "USER" | "DEFAULT";
export type MentorProjectFilter = "ALL" | "ATTENTION" | "NO_PENDING";
export type MentorProjectSort = "attention" | "updated" | "name";
export interface MentorReviewCurrentState {
  reviewId: string;
  revisionId: string;
  roundNumber: number;
  status: string;
  updatedAt?: string;
  submittedAt?: string;
}
export interface MentorReviewPreviousFeedback {
  reviewId: string;
  revisionId: string;
  roundNumber: number;
  version?: number;
  submittedAt: string;
  href: string;
}
export interface MentorReviewWorkContext {
  assignmentId: string;
  revisionId: string;
  version: number;
  roundNumber: number;
  requestStatus: string;
  currentReview?: MentorReviewCurrentState;
  previousFeedback?: MentorReviewPreviousFeedback;
  unresolvedRevisionCount?: number;
}
export interface MentorWorkQuery {
  page?: number; pageSize?: number; q?: string; projectId?: string; kind?: MentorWorkKind | "REVIEW";
  status?: MentorWorkStatus | "ACTIONABLE" | "OVERDUE" | "ALL"; sort?: "priority" | "deadline";
  projectPage?: number; projectSearch?: string; projectFilter?: MentorProjectFilter; projectSort?: MentorProjectSort; item?: string;
}
export interface MentorWorkItem {
  id: string; sourceId: string; kind: MentorWorkKind; title: string; description: string;
  projectId: string; projectTitle: string; sender: string; status: MentorWorkStatus;
  priority: MentorWorkPriority; prioritySource?: MentorWorkPrioritySource;
  dueAt: string | null; updatedAt: string;
  /** When this version was sent, or when the task or discussion was created. */
  sentAt?: string;
  needsAction: boolean; overdue: boolean; blocked: boolean; blockedReason?: string | null;
  version: number | null;
  href: string; action: "VIEW" | "REVIEW" | "RESPOND";
  accessIssue?: "MANUSCRIPT_NOT_SHARED";
  canContactTeam?: boolean;
  readOnly?: boolean;
  roundNumber?: number;
  submittedAt?: string;
  reviewContext?: MentorReviewWorkContext;
  guidanceType?: "QUESTION" | "CHECK_IN" | "SUGGESTION" | null;
}
export interface MentorProjectSummary {
  id: string; title: string; researchField: string | null; status: string;
  teamLead: string; teamSize: number; researchStage: string | null; pendingCount: number; updatedAt: string;
  overdueCount?: number; waitingCount?: number;
  mentorRole?: string; startedAt?: string; sharedCount?: number; completedCount?: number; canChat?: boolean;
}
export interface MentorWorkspaceData {
  /** Personal requests for the current locked round, independent of work queue pagination. */
  pendingAttributions?: Array<{
    projectId: string;
    projectTitle: string;
    manuscriptId: string;
    manuscriptTitle: string;
    snapshotId: string;
    sourceVersion: number;
    role: "AUTHOR" | "ACKNOWLEDGED" | "CONTRIBUTOR";
  }>;
  items: MentorWorkItem[];
  /** Counts share project/search/kind scope, excluding status, item and pagination. */
  facets?: Record<NonNullable<MentorWorkQuery["status"]>, number>;
  meta: { page: number; pageSize: number; total: number; totalPages: number };
  projects: MentorProjectSummary[];
  /** Counts across all authorized projects matching projectSearch, excluding projectFilter and pagination. */
  projectFacets?: Record<MentorProjectFilter, number>;
  projectMeta: { page: number; pageSize: number; total: number; totalPages: number };
  projectOptions: { id: string; title: string }[];
  recentActivity?: MentorWorkItem[];
  summary: {
    projects: number; needsResponse: number; overdue: number; blocked: number; manuscripts: number; invitations: number;
    completed?: number; waiting?: number; sharedResources?: number; totalStudents?: number;
  };
  generatedAt: string;
}
