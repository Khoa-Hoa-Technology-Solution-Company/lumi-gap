import { describe, expect, it } from "vitest";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { getNotificationDestination } from "./notification-destination";

it("opens a direct assignment notification in the exact student task drawer", () => {
  expect(getNotificationDestination({ type: "PROJECT_WORKSPACE_ASSIGNMENT", targetKind: "project", targetId: "project-id", workspaceTaskId: "task-id" }, false)).toBe("/projects/project-id?tab=tasks&task=task-id");
});

it("opens each recipient's existing view of the same mentor chat", () => {
  const notice = { type: "MENTOR_CHAT_MESSAGE", targetKind: "project", targetId: "project-a", mentorAccessId: "access-a" } as const;
  expect(getNotificationDestination({ ...notice, mentorChatRecipient: "mentor" }, false))
    .toBe("/mentor-workspace?view=messages&projectId=project-a&mentorAccess=access-a");
  expect(getNotificationDestination({ ...notice, mentorChatRecipient: "team" }, false))
    .toBe("/projects/project-a?tab=chat&channel=mentors&mentorAccess=access-a&guidance=0&guidanceSection=messages");
});

it.each(["REVIEW_REQUESTED", "REVISION_RESUBMITTED"])("keeps the exact formal request for %s in both workspaces", type => {
  const target = getNotificationDestination({ type, targetKind: "review_request", targetId: "request-id" }, false)!;
  expect(target).toBe("/review-requests/request-id");
  expect(mentorWorkspaceDestination(target)).toBe("/mentor-workspace?view=review-request&requestId=request-id");
});

it("opens private invitation messages at the exact request's conversation tab", () => {
  expect(getNotificationDestination({ type: "MENTORSHIP_INFO_REQUESTED", targetKind: "project", targetId: "project/one", mentorshipRequestId: "request/one" }, false)).toBe("/academic-support?view=incoming&invitationProjectId=project%2Fone&requestId=request%2Fone&invitationTab=conversation");
});

it("opens the exact guidance thread and mentor across both role interfaces", () => {
  const href = getNotificationDestination({ type: "MENTOR_GUIDANCE_UPDATED", targetKind: "project", targetId: "project/a", mentorAccessId: "access/b", mentorFeedbackId: "feedback/c" }, false)!;
  const url = new URL(href, "http://localhost");
  expect(url.pathname).toBe("/projects/project%2Fa");
  expect(Object.fromEntries(url.searchParams)).toEqual({ tab: "chat", channel: "mentors", guidance: "1", mentorAccess: "access/b", feedback: "feedback/c" });
});

it.each(["discussion", "progress", "proposals"] as const)("opens a %s update in its section", section => {
  const href = getNotificationDestination({ type: "MENTOR_GUIDANCE_UPDATED", targetKind: "project", targetId: "project", mentorAccessId: "access", mentorFeedbackId: "thread", mentorGuidanceSection: section }, false)!;
  expect(new URL(href, "http://localhost").searchParams.get("guidanceSection")).toBe(section);
});

it("opens mentor paper feedback beside the team's paper detail and retains mentor project context", () => {
  expect(getNotificationDestination({ type: "MENTOR_PAPER_COMMENT", targetKind: "project", targetId: "project-a", paperId: "paper-a" }, false)).toBe("/projects/project-a?tab=papers&source=paper-a&section=mentor-comments");
  for (const type of ["MENTOR_RESOURCE_SHARED", "MENTOR_PAPER_REPLY"]) expect(getNotificationDestination({ type, targetKind: "project", targetId: "project-a", paperId: "paper-a" }, false)).toBe("/mentor-workspace?view=resources&projectId=project-a&paper=paper-a");
});

describe("getNotificationDestination", () => {
  it("opens evaluation notifications through the restricted input-review page", () => {
    expect(getNotificationDestination({ type: "PROJECT_CONTRIBUTION_UPDATE", targetKind: "project", targetId: "project/1", contributionEvaluationId: "evaluation/2" }, false)).toBe("/projects/project%2F1/contribution-review?evaluation=evaluation%2F2");
  });
  it("opens only the explicitly shared manuscript snapshot for a mentor", () => {
    expect(getNotificationDestination({ type: "MANUSCRIPT_FEEDBACK_REQUEST", targetKind: "project", targetId: "project/1", manuscriptId: "manuscript/2", manuscriptSnapshotId: "version/3" }, false)).toBe("/projects/project%2F1/manuscripts/manuscript%2F2?snapshot=version%2F3");
  });
  it("takes mentor gap requests to academic support and mentor replies to the team workspace", () => {
    expect(getNotificationDestination({ type: "PROJECT_WORKSPACE_GAP_GUIDANCE", targetKind: "project", targetId: "project/1" }, false)).toBe("/academic-support?projectId=project%2F1&section=gaps");
    expect(getNotificationDestination({ type: "PROJECT_WORKSPACE_MENTOR_FEEDBACK", targetKind: "project", targetId: "project-1" }, false)).toBe("/projects/project-1?tab=overview");
  });
  it("routes Lecturer verification events to private status and Admin review to the authorized queue", () => {
    expect(getNotificationDestination({ type: "LECTURER_VERIFICATION_SUBMITTED", targetKind: null, targetId: null }, false)).toBe("/settings/verification/lecturer");
    expect(getNotificationDestination({ type: "LECTURER_VERIFICATION_REVIEW_REQUESTED", targetKind: null, targetId: null }, true)).toBe("/admin/academic-verifications");
    expect(getNotificationDestination({ type: "LECTURER_VERIFICATION_REVIEW_REQUESTED", targetKind: null, targetId: null }, false)).toBeNull();
  });
  it("opens the exact Lecturer request for the applicant or administrator", () => {
    const notification = { type: "LECTURER_VERIFICATION_SUPPLEMENTED", targetKind: null, targetId: null, verificationRequestId: "request/1?other=value" };
    expect(getNotificationDestination(notification, false)).toBe("/settings/verification/lecturer?requestId=request%2F1%3Fother%3Dvalue");
    expect(getNotificationDestination({ ...notification, type: "LECTURER_VERIFICATION_REVIEW_REQUESTED" }, true)).toBe("/admin/academic-verifications?requestId=request%2F1%3Fother%3Dvalue");
    expect(getNotificationDestination({ ...notification, type: "LECTURER_VERIFICATION_REVIEW_REQUESTED" }, false)).toBeNull();
  });
  it.each(["MENTORSHIP_REQUEST_CREATED", "MENTORSHIP_OFFER_CREATED"])("routes legacy %s to Academic Support", type => {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project/one" }, false)).toBe("/academic-support?projectId=project%2Fone");
  });
  it.each(["MENTORSHIP_REQUEST_RECEIVED", "MENTORSHIP_OFFER_RECEIVED"])("opens %s without requiring project access", type => {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project/one" }, false)).toBe("/academic-support?view=incoming");
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project/one", mentorshipRequestId: "request/one" }, false)).toBe("/academic-support?view=incoming&invitationProjectId=project%2Fone&requestId=request%2Fone");
  });
  it.each(["MENTORSHIP_REQUEST_ACCEPTED", "MENTORSHIP_OFFER_ACCEPTED", "MENTORSHIP_ACCEPTED"])("opens active mentorships for %s", type => {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project" }, false)).toBe("/academic-support?view=active&projectId=project");
  });
  it.each(["MENTORSHIP_REQUEST_DECLINED", "MENTORSHIP_CANCELLED", "MENTORSHIP_EXPIRED", "MENTORSHIP_ENDED", "MENTORSHIP_POSITION_FILLED"])("opens history for %s", type => {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project" }, false)).toBe("/academic-support?view=history");
  });
  it("opens team suggestions and suggestion updates in the project support panel", () => {
    expect(getNotificationDestination({ type: "MENTORSHIP_SUGGESTED", targetKind: "project", targetId: "project/one" }, false)).toBe("/projects/project%2Fone?tab=support");
    expect(getNotificationDestination({ type: "MENTORSHIP_SUGGESTION_PLANNED", targetKind: "project", targetId: "project/one" }, false)).toBe("/projects/project%2Fone?tab=support");
    expect(getNotificationDestination({ type: "MENTORSHIP_SUGGESTION_INVITED", targetKind: "project", targetId: "project/one" }, false)).toBe("/projects/project%2Fone?tab=support");
    expect(getNotificationDestination({ type: "MENTORSHIP_SUGGESTION_DISMISSED", targetKind: "project", targetId: "project/one" }, false)).toBe("/projects/project%2Fone?tab=support");
  });
  it.each(["academic_verification_submitted", "academic_verification_more_info", "academic_verification_approved", "academic_verification_rejected"])("routes %s to private settings", type => {
    expect(getNotificationDestination({ type, targetKind: "academic_profile", targetId: "profile" }, false)).toBe("/settings/academic");
  });
  it.each(["REVIEW_REQUESTED", "REVIEW_REQUEST_CANCELLED", "REVIEW_REQUEST_ACCEPTED", "REVIEW_REQUEST_DECLINED", "REVISION_RESUBMITTED"])("routes %s to Review Center", type => {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project" }, false)).toBe("/reviews");
  });
  it("routes an admin pending submission to moderation", () => {
    expect(getNotificationDestination({ type: "submission_pending", targetKind: "paper", targetId: "paper-1" }, true)).toBe("/admin/papers");
  });

  it("routes a rejected author submission back to editing", () => {
    expect(getNotificationDestination({ type: "submission_rejected", targetKind: "paper", targetId: "paper-1" }, false)).toBe("/settings/submit-paper?edit=paper-1");
  });

  it("resolves supported resource targets", () => {
    expect(getNotificationDestination({ type: "project_update", targetKind: "project", targetId: "project-1" }, false)).toBe("/projects/project-1");
  });

  it("sends project invitees to the explicit inbox instead of opening a recent project", () => {
    expect(getNotificationDestination({ type: "project_invitation", targetKind: "project", targetId: "project-1" }, false)).toBe("/projects?view=invitations&projectId=project-1");
    expect(getNotificationDestination({ type: "project_invitation", targetKind: null, targetId: null }, false)).toBe("/projects?view=invitations");
    expect(getNotificationDestination({ type: "project_invitation_email_verification", targetKind: null, targetId: null }, false)).toBe("/verify-email?returnTo=%2Fprojects%3Fview%3Dinvitations");
  });

  it("sends reviewers to the review center instead of a project they are not in", () => {
    expect(getNotificationDestination({ type: "REVIEW_REQUESTED", targetKind: "project", targetId: "project-1" }, false)).toBe("/reviews");
    expect(getNotificationDestination({ type: "REVISION_RESUBMITTED", targetKind: "project", targetId: "project-1" }, false)).toBe("/reviews");
    expect(getNotificationDestination({ type: "REVIEW_REQUEST_CANCELLED", targetKind: "review_request", targetId: "request-1" }, false)).toBe("/reviews");
  });

  it("opens the review feedback page when the notification targets a review request", () => {
    expect(getNotificationDestination({ type: "REVIEW_SUBMITTED", targetKind: "review_request", targetId: "request-1" }, false)).toBe("/review-requests/request-1");
    expect(getNotificationDestination({ type: "REVIEW_REQUEST_DECLINED", targetKind: "review_request", targetId: "request-1" }, false)).toBe("/review-requests/request-1");
  });

  it("sends review requesters of older project-targeted notifications to the project's artifacts tab", () => {
    expect(getNotificationDestination({ type: "REVIEW_SUBMITTED", targetKind: "project", targetId: "project-1" }, false)).toBe("/projects/project-1?tab=reports");
    expect(getNotificationDestination({ type: "REVISION_REQUESTED", targetKind: "project", targetId: "project-1" }, false)).toBe("/projects/project-1?tab=reports");
  });

  it.each([
    ["FORUM_REPORT_REVIEW", "Forum report needs review", "/admin/trust-safety?tab=reports&status=all"],
    ["FORUM_REPORT_ESCALATED", "Forum report escalated", "/admin/trust-safety?tab=reports&status=escalated"],
    ["FORUM_APPEAL_RECEIVED", "Moderation appeal received", "/admin/trust-safety?tab=appeals"],
    ["FORUM_COPYRIGHT_RECEIVED", "Copyright claim received", "/admin/trust-safety?tab=copyright"],
  ])("routes %s and existing generic alerts to the correct queue", (type, title, destination) => {
    expect(getNotificationDestination({ type, targetKind: null, targetId: null }, true)).toBe(destination);
    expect(getNotificationDestination({ type: "FORUM_MODERATION", title, targetKind: null, targetId: null }, true)).toBe(destination);
    expect(getNotificationDestination({ type, targetKind: null, targetId: null }, false)).toBeNull();
  });

  it("routes a personal appeal update to decisions even for an admin", () => {
    for (const isAdmin of [false, true]) {
      expect(getNotificationDestination({ type: "FORUM_MODERATION", title: "Appeal reviewed", targetKind: null, targetId: null }, isAdmin)).toBe("/forum/moderation");
    }
  });

  it("keeps moderation alerts with a discussion target on that discussion", () => {
    expect(getNotificationDestination({ type: "FORUM_MODERATION", targetKind: "forum_post", targetId: "post-1" }, true)).toBe("/forum/post-1");
  });

  it("recognizes the paper submission type emitted by the backend", () => {
    expect(getNotificationDestination({ type: "paper_submission", targetKind: "paper", targetId: "paper-1" }, true)).toBe("/admin/papers");
  });

  it.each(["affiliation_request_submitted", "affiliation_verified", "affiliation_rejected", "affiliation_needs_more_information"])("routes %s to the authenticated verification settings", (type) => {
    expect(getNotificationDestination({ type, targetKind: "academic_profile", targetId: "profile-id" }, false)).toBe("/settings/academic");
  });
  it("encodes resource IDs so they cannot alter the destination path", () => {
    expect(getNotificationDestination({ type: "FORUM_REPLY", targetKind: "forum_post", targetId: "post/1?tab=other" }, false)).toBe("/forum/post%2F1%3Ftab%3Dother");
  });
});
it("routes allocation notifications to exact restricted revisions and named work to record review", () => {
  expect(getNotificationDestination({ type: "PROJECT_ALLOCATION_UPDATE", targetKind: "project", targetId: "p", allocationRevisionId: "r" }, false)).toBe("/projects/p/allocation?revision=r");
  expect(getNotificationDestination({ type: "PROJECT_CONTRIBUTION_UPDATE", targetKind: "project", targetId: "p", workContributionId: "c" }, false)).toBe("/projects/p/contribution-review?record=c");
});
it("routes adjudicators to the scoped screening packet", () => {
  expect(getNotificationDestination({ type: "SCREENING_ADJUDICATION_ASSIGNED", targetKind: "project", targetId: "p", screeningRoundId: "r" }, false)).toBe("/academic-support/projects/p/screening/r");
});

it("opens the exact project paper for screening notifications without a round", () => {
  for (const type of ["SCREENING_REVIEW_ASSIGNED", "SCREENING_REVIEW_SUBMITTED", "SCREENING_ACTION_REQUIRED"]) {
    expect(getNotificationDestination({ type, targetKind: "project", targetId: "project", paperId: "paper" }, false)).toBe("/projects/project?tab=papers&paper=paper");
  }
});
it("opens a new screening message in the exact round's discussion", () => {
  expect(getNotificationDestination({ type: "SCREENING_DISCUSSION_MESSAGE", targetKind: "project", targetId: "p", paperId: "paper", screeningRoundId: "round" }, false)).toBe("/projects/p?tab=papers&view=my-work&paper=paper&round=round&section=discussion");
});

it("does not reopen retired ORCID recovery from historical notifications", () => {
  const notice = { type: "ORCID_RECOVERY_REQUESTED", targetKind: null, targetId: null, orcidRecoveryRequestId: "case/1?other=value" };
  expect(getNotificationDestination(notice, false)).toBeNull();
  expect(getNotificationDestination({ ...notice, type: "ORCID_RECOVERY_REVIEW_REQUIRED" }, true)).toBeNull();
  expect(getNotificationDestination({ type: "ORCID_RECOVERY_COMPLETED", targetKind: null, targetId: null }, false)).toBeNull();
});

it("routes publication submission notifications to project outcomes for members and mentor workspace for active mentors", () => {
  expect(getNotificationDestination({ type: "PUBLICATION_ATTEMPT_UPDATED", targetKind: "project", targetId: "proj-1" }, false)).toBe(
    "/projects/proj-1?tab=outcomes&outcomeTab=publications",
  );
  expect(getNotificationDestination({ type: "PUBLICATION_RECORDED", targetKind: "project", targetId: "proj-1" }, false)).toBe(
    "/projects/proj-1?tab=outcomes&outcomeTab=publications",
  );
  expect(getNotificationDestination({ type: "MENTOR_PUBLICATION_STATUS_UPDATED", targetKind: "project", targetId: "proj-1" }, false)).toBe(
    "/mentor-workspace?view=project&projectId=proj-1&tab=overview",
  );
});
