import type { NotificationItem } from "@trend/shared-types";
import { getTopicTrendTarget } from "@/features/trends/trend-navigation";

const screeningSections = new Map([
  ["SCREENING_DISCUSSION_MESSAGE", "discussion"],
  ["SCREENING_REVIEW_ASSIGNED", "review"],
  ["SCREENING_REVIEW_SUBMITTED", "history"],
]);

export function getNotificationDestination(
  notification: Pick<NotificationItem, "type" | "targetKind" | "targetId"> & Partial<Pick<NotificationItem, "mentorAccessId" | "mentorFeedbackId" | "mentorChatRecipient" | "workspaceTaskId" | "mentorGuidanceSection" | "paperId" | "title" | "screeningRoundId" | "mentorshipRequestId" | "verificationRequestId" | "allocationRevisionId" | "workContributionId" | "contributionEvaluationId" | "manuscriptId" | "manuscriptSnapshotId" | "integrityRecordId" | "trendTopic" | "trendTopicId">>,
  isAdmin: boolean,
): string | null {
  if (notification.type === "ACADEMIC_SAFETY_CASE" && notification.targetId) return isAdmin ? `/admin/trust-safety?scope=academic&case=${encodeURIComponent(notification.targetId)}` : `/profile-reports?case=${encodeURIComponent(notification.targetId)}`;
  if (
    notification.type === "PROJECT_MEMBER_REMOVED" ||
    notification.type === "PROJECT_MOVED_TO_TRASH" ||
    notification.type === "MENTOR_ACCESS_REVOKED" ||
    notification.type === "MENTOR_SHARE_REVOKED" ||
    notification.type.startsWith("INTEGRITY_CASE_") ||
    (notification.targetKind as string | undefined) === "project_contribution_history"
  ) {
    return "/academics/contributions";
  }
  if (notification.type === "MENTOR_PUBLICATION_STATUS_UPDATED" && notification.targetId) {
    return `/mentor-workspace?view=project&projectId=${encodeURIComponent(notification.targetId)}&tab=overview`;
  }
  if (
    (notification.type === "PUBLICATION_RECORDED" || notification.type === "PUBLICATION_ATTEMPT_UPDATED") &&
    notification.targetId
  ) {
    return `/projects/${encodeURIComponent(notification.targetId)}?tab=outcomes&outcomeTab=publications`;
  }
  if (notification.type === "PROJECT_MEMBER_LEFT" && notification.targetId) {
    return `/projects/${encodeURIComponent(notification.targetId)}?tab=tasks&assignee=unassigned`;
  }
  if (notification.type.startsWith("ORCID_RECOVERY_")) return null;
  if (notification.type.startsWith("MENTOR_ROLE_") && notification.targetKind === "project" && notification.targetId) return `/projects/${encodeURIComponent(notification.targetId)}?tab=support`;
  if (notification.type.startsWith("MANUSCRIPT_ATTRIBUTION_") && notification.targetId && notification.manuscriptId && notification.manuscriptSnapshotId) return `/projects/${encodeURIComponent(notification.targetId)}/manuscripts/${encodeURIComponent(notification.manuscriptId)}/attribution/${encodeURIComponent(notification.manuscriptSnapshotId)}`;
  if (notification.type === "MANUSCRIPT_INTEGRITY_DECLARATION" && notification.targetId && notification.manuscriptId && notification.manuscriptSnapshotId && notification.integrityRecordId) return `/projects/${encodeURIComponent(notification.targetId)}/manuscripts/${encodeURIComponent(notification.manuscriptId)}/integrity?snapshot=${encodeURIComponent(notification.manuscriptSnapshotId)}&declaration=${encodeURIComponent(notification.integrityRecordId)}`;
  const section = screeningSections.get(notification.type);
  if (section && notification.targetKind === "project" && notification.targetId && notification.paperId && notification.screeningRoundId) {
    return `/projects/${encodeURIComponent(notification.targetId)}?tab=papers&view=my-work&paper=${encodeURIComponent(notification.paperId)}&round=${encodeURIComponent(notification.screeningRoundId)}&section=${section}`;
  }
  if (["SCREENING_REVIEW_ASSIGNED", "SCREENING_REVIEW_SUBMITTED", "SCREENING_ACTION_REQUIRED", "SCREENING_STAGE_COMPLETED"].includes(notification.type) && notification.targetId) return `/projects/${encodeURIComponent(notification.targetId)}?tab=papers${notification.paperId ? `&paper=${encodeURIComponent(notification.paperId)}` : ""}`;
  if (notification.type === "SCREENING_ADJUDICATION_ASSIGNED" && notification.targetId && notification.screeningRoundId) return `/academic-support/projects/${encodeURIComponent(notification.targetId)}/screening/${encodeURIComponent(notification.screeningRoundId)}`;
  if (notification.type === "PROJECT_CONTRIBUTION_UPDATE" && notification.targetId && notification.contributionEvaluationId) return `/projects/${encodeURIComponent(notification.targetId)}/contribution-review?evaluation=${encodeURIComponent(notification.contributionEvaluationId)}`;
  if (notification.type === "MANUSCRIPT_FEEDBACK_REQUEST" && notification.targetId && notification.manuscriptId && notification.manuscriptSnapshotId) return `/projects/${encodeURIComponent(notification.targetId)}/manuscripts/${encodeURIComponent(notification.manuscriptId)}?snapshot=${encodeURIComponent(notification.manuscriptSnapshotId)}`;
  if (notification.type === "PROJECT_ALLOCATION_UPDATE" && notification.targetId && notification.allocationRevisionId) return `/projects/${encodeURIComponent(notification.targetId)}/allocation?revision=${encodeURIComponent(notification.allocationRevisionId)}`;
  if (notification.type === "PROJECT_CONTRIBUTION_UPDATE" && notification.targetId) return notification.workContributionId ? `/projects/${encodeURIComponent(notification.targetId)}/contribution-review?record=${encodeURIComponent(notification.workContributionId)}` : `/projects/${encodeURIComponent(notification.targetId)}?tab=contributions&contributionTab=work`;
  if (notification.type === "TREND_VERDICT_CHANGED" && notification.trendTopic) return getTopicTrendTarget(notification.trendTopic, notification.trendTopicId);
  if (notification.type === "level_up") return "/rankings";
  if (notification.type.startsWith("PROJECT_WORKSPACE_") && notification.targetId) {
    const id = encodeURIComponent(notification.targetId);
    if (notification.type === "PROJECT_WORKSPACE_GAP_GUIDANCE") return `/academic-support?projectId=${id}&section=gaps`;
    if (["PROJECT_WORKSPACE_PLAN_SHARED", "PROJECT_WORKSPACE_MENTOR_QUESTION"].includes(notification.type)) return `/projects/${id}/plan-review`;
    if (notification.workspaceTaskId) return `/projects/${id}?tab=tasks&task=${encodeURIComponent(notification.workspaceTaskId)}`;
    const tasks = ["PROJECT_WORKSPACE_ASSIGNMENT", "PROJECT_WORKSPACE_MILESTONE"].includes(notification.type);
    return `/projects/${id}?tab=${tasks ? "tasks" : notification.type === "PROJECT_WORKSPACE_MENTOR_FEEDBACK" ? "overview" : "chat"}`;
  }
  const verificationQuery = notification.verificationRequestId ? `?requestId=${encodeURIComponent(notification.verificationRequestId)}` : "";
  if (notification.type === "LECTURER_VERIFICATION_REVIEW_REQUESTED") return isAdmin ? `/admin/academic-verifications${verificationQuery}` : null;
  if (notification.type.startsWith("LECTURER_VERIFICATION_")) return `/settings/verification/lecturer${verificationQuery}`;
  if (notification.type === "MENTOR_GUIDANCE_UPDATED" && notification.targetId && notification.mentorAccessId && notification.mentorFeedbackId) {
    const query = new URLSearchParams({ tab: "chat", channel: "mentors", guidance: "1", mentorAccess: notification.mentorAccessId, feedback: notification.mentorFeedbackId });
    if (notification.mentorGuidanceSection) query.set("guidanceSection", notification.mentorGuidanceSection);
    return `/projects/${encodeURIComponent(notification.targetId)}?${query}`;
  }
  if (notification.type === "MENTOR_CHAT_MESSAGE" && notification.targetId && notification.mentorAccessId) {
    const mentorAccess = notification.mentorAccessId;
    if (notification.mentorChatRecipient === "mentor") {
      return `/mentor-workspace?${new URLSearchParams({ view: "messages", projectId: notification.targetId, mentorAccess })}`;
    }
    if (notification.mentorChatRecipient === "team") {
      return `/projects/${encodeURIComponent(notification.targetId)}?${new URLSearchParams({ tab: "chat", channel: "mentors", mentorAccess, guidance: "0", guidanceSection: "messages" })}`;
    }
  }
  if (notification.type === "MENTORSHIP_APPLICATION_UPDATE") return "/academic-support?view=outgoing";
  if (notification.type === "MENTORSHIP_APPLICANT_UPDATE" && notification.targetId) return `/projects/${encodeURIComponent(notification.targetId)}?tab=support`;
  if (["MENTOR_RESOURCE_SHARED", "MENTOR_PAPER_REPLY"].includes(notification.type)) return `/mentor-workspace?view=resources${notification.targetId ? `&projectId=${encodeURIComponent(notification.targetId)}` : ""}${notification.paperId ? `&paper=${encodeURIComponent(notification.paperId)}` : ""}`;
  if (notification.type === "MENTOR_PAPER_COMMENT" && notification.targetId && notification.paperId) return `/projects/${encodeURIComponent(notification.targetId)}?tab=papers&source=${encodeURIComponent(notification.paperId)}&section=mentor-comments`;
  if (notification.type.startsWith("MENTORSHIP_") || notification.type.startsWith("PROJECT_MENTORSHIP_")) {
    if (["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_OFFER_RECEIVED", "MENTORSHIP_INFO_REQUESTED"].includes(notification.type)) {
      const query = new URLSearchParams({ view: "incoming" });
      if (notification.targetId && notification.mentorshipRequestId) { query.set("invitationProjectId", notification.targetId); query.set("requestId", notification.mentorshipRequestId); }
      if (notification.type === "MENTORSHIP_INFO_REQUESTED" && notification.mentorshipRequestId) query.set("invitationTab", "conversation");
      return `/academic-support?${query}`;
    }
    if (notification.type.endsWith("_ACCEPTED")) {
      const query = new URLSearchParams({ view: "active" });
      if (notification.targetId) query.set("projectId", notification.targetId);
      return `/academic-support?${query}`;
    }
    if (["_DECLINED", "_CANCELLED", "_EXPIRED", "_ENDED", "_POSITION_FILLED"].some(suffix => notification.type.endsWith(suffix))) return "/academic-support?view=history";
    if ((notification.type === "MENTORSHIP_SUGGESTED" || notification.type.startsWith("MENTORSHIP_SUGGESTION_")) && notification.targetId) return `/projects/${encodeURIComponent(notification.targetId)}?tab=support`;
    return notification.targetId ? `/academic-support?projectId=${encodeURIComponent(notification.targetId)}` : "/academic-support";
  }
  if (notification.type.startsWith("academic_verification_")) return "/settings/academic";
  // Reviewers can respond in the review center without project membership.
  if (notification.type === "SUBMISSION_REVISED") return "/mentor-workspace?view=work";
  if (notification.type === "REVIEW_REQUEST_CANCELLED") return "/reviews";
  if (["REVIEW_REQUESTED", "REVISION_RESUBMITTED", "REVIEW_REQUEST_ACCEPTED", "REVIEW_REQUEST_DECLINED", "REVIEW_SUBMITTED", "REVISION_REQUESTED"].includes(notification.type)) {
    if (notification.targetKind === "review_request" && notification.targetId) return `/review-requests/${encodeURIComponent(notification.targetId)}`;
    if (["REVIEW_SUBMITTED", "REVISION_REQUESTED"].includes(notification.type) && notification.targetKind === "project" && notification.targetId) {
      return `/projects/${encodeURIComponent(notification.targetId)}?tab=reports`;
    }
    return "/reviews";
  }
  if (notification.type.startsWith("affiliation_")) return "/settings/academic";
  if (isAdmin && ["submission_pending", "paper_submission"].includes(notification.type)) return "/admin/papers";
  const adminReviewRoutes: Record<string, string> = {
    FORUM_REPORT_REVIEW: "/admin/trust-safety?tab=reports&status=all",
    FORUM_REPORT_ESCALATED: "/admin/trust-safety?tab=reports&status=escalated",
    FORUM_APPEAL_RECEIVED: "/admin/trust-safety?tab=appeals",
    FORUM_COPYRIGHT_RECEIVED: "/admin/trust-safety?tab=copyright",
  };
  const reviewDestination = adminReviewRoutes[notification.type];
  if (isAdmin && typeof reviewDestination === "string") return reviewDestination;
  // Existing alerts used one generic type and had no resource target.
  if (isAdmin && notification.type === "FORUM_MODERATION" && !notification.targetId) {
    const legacyReviewTypes: Record<string, string> = {
      "Forum report needs review": "FORUM_REPORT_REVIEW",
      "Forum report escalated": "FORUM_REPORT_ESCALATED",
      "Moderation appeal received": "FORUM_APPEAL_RECEIVED",
      "Copyright claim received": "FORUM_COPYRIGHT_RECEIVED",
    };
    const reviewType = legacyReviewTypes[notification.title ?? ""];
    const legacyDestination = reviewType ? adminReviewRoutes[reviewType] : undefined;
    if (typeof legacyDestination === "string") return legacyDestination;
  }
  if (!isAdmin && notification.type === "submission_rejected" && notification.targetKind === "paper" && notification.targetId) {
    return `/settings/submit-paper?edit=${encodeURIComponent(notification.targetId)}`;
  }
  // Keep invitations visible instead of auto-opening an unrelated recent project.
  if (notification.type === "project_invitation_email_verification") return "/verify-email?returnTo=%2Fprojects%3Fview%3Dinvitations";
  if (notification.type === "project_invitation") {
    return notification.targetId
      ? `/projects?view=invitations&projectId=${encodeURIComponent(notification.targetId)}`
      : "/projects?view=invitations";
  }
  if (notification.targetId) {
    const routeByKind: Record<NonNullable<NotificationItem["targetKind"]>, string> = {
      paper: "/papers",
      report: "/reports",
      gap: "/gaps",
      project: "/projects",
      forum_post: "/forum",
      academic_profile: "/academics",
      community: "/communities",
      review_request: "/review-requests",
    };
    if (notification.targetKind && routeByKind[notification.targetKind]) return `${routeByKind[notification.targetKind]}/${encodeURIComponent(notification.targetId)}`;
  }
  if (notification.type === "FORUM_MODERATION") return "/forum/moderation";
  if (notification.type === "paper_submission") return isAdmin ? "/admin/papers" : "/settings/my-papers";
  if (notification.type.startsWith("submission")) return isAdmin ? "/admin/papers" : "/settings/my-papers";
  return null;
}
