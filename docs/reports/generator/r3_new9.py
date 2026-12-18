"""L4 to L8: changes on main 63a7ea51 (and earlier code never described), checked 07/12/2026.
Sources (lumi-gap-base at 63a7ea51):
- L4 gaps/gaps.routes.ts, gap-validation.service.ts (requestValidation, revisePersonal, evidenceOptions), dto/gaps.schema.ts
  (ResearchQuestionSchema, briefId), gaps.service.ts (gapEvidenceQuery), gap-closure/closure-scope.ts, closure.service.ts;
  migrations gap_analysis_research_question, scope_gap_closure.
- L5 admin/admin.routes.ts, admin.service.ts (createUser, inviteAdmin, resendInvitation, revokeInvitation, confirmAdminInvitation,
  requestEmailChange, sendPasswordReset, sendEmailVerification, listUserSessions, revokeSession, listUserAuditLogs),
  admin-user.policy.ts, auth/auth.routes.ts, auth.service.ts (invitation inspect/activate), auth-mail.service.ts
  (ACCOUNT_INVITATION_TOKEN_TTL_HOURS = 72); web pages/activate-account.
- L6 projects/mentor-access.routes.ts, mentor-access.service.ts (assignTask, withdrawTask, reviewTaskResult, markChatRead),
  mentor-chat-inbox.service.ts, mentor-chat-references.service.ts, research-closeout.service.ts (closeoutMentorship).
- L7 projects/project.routes.ts, project.service.ts (leaveProject, transferOwnership, memberHistory, memberOffboardingImpact,
  leaveImpact), project-workspace.rules.ts, research-closeout.service.ts, research-output.service.ts,
  research-publication-outcome.service.ts, research-integrity-admin.service.ts (submitAppeal, decideAppeal, resolveWithSanctions),
  project-research.routes.ts, common/middleware/upload.ts (uploadPrivateProjectPdf); shared-types research-trust.ts.
- L8 workspaces/manuscript.routes.ts, manuscript-research-sources.service.ts, manuscript-sync.ts, manuscript-repository.ts.
"""

FR_EXT9 = {
    # L4
    "FR-17": (" The analysis may carry an optional research question (3-500 characters), which is added to the topic when the "
              "evidence is retrieved and is stored with the analysis (gap_analyses.research_question); an analysis started from a "
              "research brief keeps its brief (FR-85). The owner of a personal candidate gap (one not attached to a project) can "
              "revise its title, scope, established knowledge, observed limitation, missing evidence, significance, suggested "
              "research question and question facets (PATCH /gaps/:id/candidate); a project gap is revised in its project "
              "workspace. GET /gaps/:id/evidence-options lists the structured evidence items of papers screened as INCLUDED that "
              "can be linked to the gap.",
              ["AC-17.4 Revising a gap with an outdated version returns HTTP 409 \"This gap changed. Reload before revising it\"; "
               "saving without any change returns HTTP 400 \"Change the candidate before saving a new revision\"; a project gap returns "
               "HTTP 400 \"Revise this candidate in its project workspace\".",
               "AC-17.5 Only a paper screened as INCLUDED can give evidence to a project gap (HTTP 400 otherwise)."]),
    "FR-20": (" The owner requests validation with POST /gaps/:id/request-validation, optionally with the expected version of the "
              "gap; for a project gap only the project owner can share its private evidence with external experts.",
              ["AC-20.5 Requesting validation of a project gap as a member who is not the owner returns HTTP 403 \"Only the project "
               "owner can share private gap evidence with external experts\"."]),
    "FR-21": (" A closure check is tied to the scope of the gap it checked: the check stores a hash of the gap's description, "
              "scope, assumptions, suggested research question and question facets (gap_closure_checks.gap_scope_hash), and its "
              "result applies only while the gap still has the same scope and question.",
              ["AC-21.3 Starting a check while the gap has changed returns HTTP 409 \"The gap changed. Reload before starting the check\".",
               "AC-21.4 A gap found closed blocks further work with HTTP 409 \"A closure check found an answer to this gap. Revise the "
               "question or scope before continuing\"."]),
    # L5
    "FR-36": (" Since main 63a7ea51 an administrator can also create a user account (role USER only) with or without an e-mail "
              "invitation, invite a new administrator (the new administrator receives admin rights only after activating the account, "
              "verifying the e-mail and being confirmed by an administrator), resend or revoke an invitation (links are valid for 72 "
              "hours), request an e-mail change, send a password reset or an e-mail verification, see the user's sessions and revoke "
              "one or all of them, and read the user's audit log. Mail actions are limited to 30 per administrator per 15 minutes in "
              "production; other changes to 60 per minute. Changing a system role needs the administrator's password or e-mail "
              "confirmation.",
              ["AC-36.3 Creating an account for an e-mail that is already registered returns HTTP 409 \"Email already registered\".",
               "AC-36.4 Resending an invitation for an account that is already active returns HTTP 400 \"This account is already "
               "activated. Use Password Recovery instead.\".",
               "AC-36.5 Confirming an administrator invitation for a user whose e-mail is not verified returns HTTP 400 \"Target user "
               "must verify their primary email before receiving admin privileges.\".",
               "AC-36.6 Sending a password reset to an account that has not been activated returns HTTP 400 \"This account has not "
               "completed initial activation yet. Resend the account invitation instead.\"."]),
    # L6
    "FR-68": (" Since main 63a7ea51 a mentor can assign a task directly to an eligible project member (title, expected outcome, "
              "priority LOW to URGENT, optional due date), withdraw the assignment with a reason before work has started, and review "
              "a reported result as CONFIRMED or NEEDS_SUPPLEMENT. Mentor chat has an inbox across projects "
              "(API GET /api/v1/projects/academic-support/messages) with read markers, and a message can reference project items (papers, tasks and other "
              "shared resources).",
              ["AC-68.5 Assigning a task to a person who is not an eligible project member returns HTTP 400 \"Choose an eligible project member.\".",
               "AC-68.6 Withdrawing an assignment after work has been updated or started returns HTTP 409 \"Discuss changes with the team "
               "once work has been updated or started.\".",
               "AC-68.7 Only the assigned mentor can review a result, and only the latest unreviewed result (HTTP 403 or 409 otherwise)."]),
    "FR-77": (" The mentoring scope accepted by the lecturer is stored with the request (mentorship_requests.accepted_scope). The "
              "project owner or the assigned mentor closes out an active mentorship as COMPLETED or ENDED_EARLY; the closeout keeps "
              "a summary of feedback and agreements.",
              ["AC-77.5 Closing out a mentorship that is already closed returns HTTP 409 \"This mentorship relationship is already closed.\"."]),
    # L7
    "FR-23": (" A member can upload a private PDF for a project paper (at most 10 MB, 20 uploads per hour per user).", []),
    "FR-24": (" Since main 63a7ea51 a member can leave a project after seeing the impact (open tasks to be unassigned, screening "
              "assignments to be revoked); the owner must first transfer ownership to an active member. Before removing a member the "
              "owner sees the same impact, and the member history lists former members (REMOVED or LEFT) with their membership "
              "periods. Finished tasks keep their assignee.",
              ["AC-24.2 The owner who tries to leave gets HTTP 409 \"Transfer ownership before leaving this project\".",
               "AC-24.3 Transferring ownership to a person who is not an active member returns HTTP 409 \"Ownership can only be "
               "transferred to an active member\"."]),
    "FR-56": (" A party involved in or sanctioned by a formally resolved integrity case can appeal once at a time; an administrator "
              "who is not involved decides the appeal as UPHELD, OVERTURNED or MODIFIED, and an overturned decision lifts the "
              "sanctions.",
              ["AC-56.3 An appeal before a formal resolution returns HTTP 409 \"Appeals can only be submitted after a formal resolution "
               "has been recorded.\"; a second pending appeal returns HTTP 409.",
               "AC-56.4 An involved administrator cannot decide the appeal (HTTP 403)."]),
    # L8
    "FR-27": (" The editor can bind a manuscript to a GitHub repository, preview and synchronize the source, import a source "
              "bundle (at most 10 MB) and unbind the repository; only the project owner manages GitHub synchronization. A writer can "
              "list the verified evidence items of the project (research sources, filtered by question or theme) and adopt one as "
              "a cited source of the manuscript, and can see who wrote a part of a file (writing attribution, 30 requests per minute).",
              ["AC-27.2 A user who is not the project owner gets HTTP 403 \"Only the project owner can manage GitHub synchronization\".",
               "AC-27.3 Only a verified evidence item can be adopted as an official source of the manuscript (HTTP 409 otherwise)."]),
}

NEW_FR9 = {
    "FR-87": {
        "title": "Activate an Account from an Invitation", "actors": "Guest", "status": "Implemented",
        "summary": "Lets a person who received an account invitation from an administrator (FR-36) open the activation link, see "
                   "the invited e-mail and name, and set a password to activate the account. The link is valid for 72 hours and only "
                   "once; it stops working when it is revoked or the account e-mail changes. An invited administrator still needs an "
                   "administrator's confirmation before receiving admin rights.",
        "ac": ["AC-87.1 An expired link returns HTTP 400 \"This invitation link has expired. Ask an administrator to resend it.\".",
               "AC-87.2 A used link returns HTTP 400 \"This invitation has already been activated.\"; a revoked link returns HTTP 400 "
               "\"This invitation has been revoked by an administrator.\"."],
        "trigger": "Activate account (/activate-account); API POST /api/v1/auth/invitations/inspect and POST /api/v1/auth/invitations/activate.",
        "evidence": "auth/auth.service.ts (invitation inspect and activate); auth-mail.service.ts (ACCOUNT_INVITATION_TOKEN_TTL_HOURS); prisma model AccountInvitation; web pages/activate-account",
    },
    "FR-88": {
        "title": "Record Research Outputs and Publication Outcomes", "actors": "User (project member)", "status": "Implemented",
        "summary": "Lets project members record what the project produced and where it was submitted. A research output has a "
                   "title, a kind (dataset, source code, experiment result, notebook, figure or table, research report, manuscript "
                   "artifact, other), a provenance, an access level and an optional licence; each version is an uploaded file (at "
                   "most 25 MB, signature checked for PDF, PNG, JPEG, WEBP and XLSX), an HTTP(S) link (private or local addresses "
                   "refused) or a DOI, and earlier versions are kept. A publication attempt follows a venue through NOT_SUBMITTED, "
                   "SUBMITTED, UNDER_REVIEW, REVISION_REQUESTED, RESUBMITTED, ACCEPTED, REJECTED, WITHDRAWN and PUBLISHED; a DOI can "
                   "be looked up on Crossref to fill the metadata, and the published authors are compared with the authors declared "
                   "in the manuscript attribution.",
        "ac": ["AC-88.1 An output or version without a file, a link or a DOI returns HTTP 400.",
               "AC-88.2 A file larger than 25 MB is refused; large datasets must be registered by link or DOI.",
               "AC-88.3 Only active project members can download a private project file (HTTP 403 otherwise).",
               "AC-88.4 A malformed DOI returns HTTP 400 \"Invalid DOI format. Expected format like 10.1145/1234567.1234568.\"."],
        "trigger": "Project > Research Outcomes; API /api/v1/projects/:id/research-outputs (GET, POST, PATCH /:outputId, POST /:outputId/versions, GET /:outputId/download), /publication-attempts (GET, POST, PATCH /:attemptId), /publication-outcomes (GET, POST, POST /lookup-doi).",
        "evidence": "projects/research-output.service.ts; research-publication-outcome.service.ts (lookupDoiMetadata, api.crossref.org); shared-types research-trust.ts; web features/projects/components/project-outcomes-workspace.tsx",
    },
    "FR-89": {
        "title": "Complete and Reopen a Project", "actors": "User (project owner)", "status": "Implemented",
        "summary": "Lets the project owner close a project with a recorded outcome: completed and published, completed and under "
                   "review, completed and unpublished, completed with an internal output, paused or ended incomplete. Before "
                   "recording, the owner sees the completion readiness of the project: outputs, publication attempts and published "
                   "items, LaTeX manuscripts and finalized snapshots, verified attribution checks, pending contribution proposals, "
                   "active and finished mentorships and open integrity cases. The project becomes COMPLETED, ON_HOLD (paused) or "
                   "ARCHIVED (when archived at once, which also closes mentor discovery). The owner can reopen a completed, paused or "
                   "archived project; both events are kept in the research evidence log.",
        "ac": ["AC-89.1 Only the project owner can record completion or reopen the project (HTTP 403 otherwise).",
               "AC-89.2 Reopening a project that is not completed, paused or archived returns HTTP 409 \"Only completed, paused, or "
               "archived projects can be reopened.\"."],
        "trigger": "Project > Research Outcomes; API GET /api/v1/projects/:id/completion-readiness, POST /:id/complete, POST /:id/reopen.",
        "evidence": "projects/research-closeout.service.ts (getCompletionReadiness, completeProject, reopenProject); shared-types research-trust.ts (ResearchCompletionOutcome)",
    },
}

NEW_BR9 = [
    ["BR-89", "An administrator creates only USER accounts directly; a new administrator is invited and receives admin rights only "
              "after activating the account, verifying the e-mail and being confirmed by an administrator. Invitation links are "
              "valid for 72 hours and only once (FR-36, FR-87)."],
    ["BR-90", "The project owner cannot leave or be removed while owning the project; ownership is transferred only to an active "
              "member. A departing member's open tasks are unassigned and finished tasks keep their assignee (FR-24)."],
    ["BR-91", "A closure check applies only to the gap scope and question it checked; when the gap changes, the earlier result no "
              "longer applies (FR-21)."],
    ["BR-92", "Only the project owner records completion or reopens a project; reopening is allowed only from COMPLETED, ON_HOLD "
              "or ARCHIVED (FR-89)."],
]
NEW_BRX9 = {
    "BR-89": ["Constraint", "Team policy; admin-user.policy.ts; auth-mail.service.ts (ACCOUNT_INVITATION_TOKEN_TTL_HOURS)", "Hard", "–"],
    "BR-90": ["Constraint", "project-workspace.rules.ts; project.service.ts (finalizeMemberDepartureTx)", "Hard", "–"],
    "BR-91": ["Constraint", "gap-closure/closure-scope.ts (gapScopeHash, closureMatchesGap)", "Hard", "–"],
    "BR-92": ["Constraint", "research-closeout.service.ts (completeProject, reopenProject)", "Hard", "–"],
}
NEW_BR_FR9 = {"BR-89": ["FR-36", "FR-87"], "BR-90": ["FR-24"], "BR-91": ["FR-21"], "BR-92": ["FR-89"]}

NEW_UC9 = [
    ["UC-78", "Activate an Invited Account", "Guest", "Open an administrator's invitation link and set a password (FR-87)."],
    ["UC-79", "Record Research Outputs and Publications", "User", "Add versioned research outputs, follow publication attempts and look up a DOI (FR-88)."],
    ["UC-80", "Complete or Reopen a Project", "User (project owner)", "Check completion readiness, record the outcome and reopen later (FR-89)."],
    ["UC-81", "Leave a Project or Transfer Ownership", "User", "See the impact, leave the project, or transfer ownership to an active member (FR-24)."],
]
NEW_UI9 = [
    ["76", "Account", "Activate account (/activate-account)", "Invitation details and password form (FR-87)."],
    ["77", "Projects", "Project > Research Outcomes", "Research outputs with versions, publication attempts, completion readiness, Complete and Reopen (FR-88, FR-89)."],
]
NEW_MSG9 = [
    ["54", "MSG54", "Error (HTTP 400)", "Activation link expired", "This invitation link has expired. Ask an administrator to resend it."],
    ["55", "MSG55", "Toast (HTTP 409)", "Owner tries to leave the project", "Transfer ownership before leaving this project"],
]
NEW_AUTH9 = [
    ["Activate an invited account", "X", "", "", "", ""],
    ["Create users, invite administrators, manage invitations and sessions", "", "", "", "", "X"],
    ["Research outputs, publication attempts (project members)", "", "C", "C", "C", "C"],
    ["Complete or reopen a project (project owner)", "", "C", "C", "C", "C"],
]
