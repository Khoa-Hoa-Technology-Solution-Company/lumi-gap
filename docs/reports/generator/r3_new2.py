"""Requirements added on 25/11/2026 for features merged up to main 40b22ffc (verified against the code)."""

NEW_FR2 = {
    "FR-66": {"title": "Move a Project to Trash, Restore and Delete Permanently", "actors": "Project owner; Scheduler", "status": "Implemented",
              "summary": "Moves a project to Trash with deletedAt and purgeAt, lists trashed projects, restores a project within 30 days, deletes it permanently only after the retention period, and purges expired projects in a background job.",
              "ac": ["AC-66.1 Restoring a project whose 30-day window has passed returns HTTP 410 RETENTION_EXPIRED.", "AC-66.2 Permanent deletion before purgeAt returns HTTP 409.", "AC-66.3 Permanent deletion of a project that is not in Trash returns HTTP 409."],
              "trigger": "Projects > Trash; GET /projects/trash, DELETE /projects/:id/permanent; purge run by the notification worker.", "evidence": "projects/project.service.ts; project-workspace.rules.ts; workers/notification.worker.ts"},
    "FR-67": {"title": "Archive, Trash and Restore Manuscripts", "actors": "Project member (author), project owner", "status": "Implemented",
              "summary": "Archives and unarchives manuscripts, moves an unshared personal draft to Trash and restores it, lists compilations, and keeps document-type labels and template metadata from the template registry.",
              "ac": ["AC-67.1 Editing an archived manuscript returns HTTP 409 (read-only).", "AC-67.2 Deleting a manuscript that has submissions or reviews returns HTTP 409 and suggests archiving.", "AC-67.3 A member who is not the creator or the owner cannot delete a personal draft (HTTP 403)."],
              "trigger": "Manuscripts list and editor; DELETE /workspaces/:id, POST /:id/archive, /:id/unarchive, /:id/restore-trash, GET /trash, GET /:id/compilations.", "evidence": "workspaces/manuscript.service.ts; workspaces routes"},
    "FR-68": {"title": "Use the Mentor Workspace, Mentor Suggestions and Supervision Roles", "actors": "Verified lecturer (mentor); project owner", "status": "Implemented",
              "summary": "Gives mentors one workspace with their mentored projects, shared papers and resources and feedback threads; lets project members suggest an available mentor to the project owner, who can dismiss the suggestion with a reason (the member is notified); lets the owner propose supervision roles (primary, secondary or unassigned) that the mentors accept or decline. Since main 8f638288 the workspace shows status counts, the review round and submission time of each item, and keeps items of archived or completed projects read-only.",
              "ac": ["AC-68.1 Only the project owner can propose supervision roles; others get HTTP 403.", "AC-68.2 A second role proposal while one is pending returns HTTP 409.", "AC-68.3 Dismissing a mentor suggestion records the reason and notifies the member who made it.", "AC-68.4 Work items of ARCHIVED or COMPLETED projects are returned read-only; the status filters show counts for All, Actionable, Overdue, To do, In progress, Blocked, Waiting and Done."],
              "trigger": "Mentor workspace (/mentor-workspace); GET /projects/academic-support/workspace, /academic-support/resources, /academic-support/available-mentors, GET /projects/:id/mentor-suggestions, POST /:id/mentor-suggestions/:suggestionId/dismiss, GET/POST /:id/mentorship-roles, POST /:id/mentorship-roles/:proposalId/respond, /mentor-access/:accessId/shares and /feedback.", "evidence": "projects/mentor-workspace.service.ts; mentor-roles.service.ts; project.routes.ts; mentor-access routes"},
    "FR-69": {"title": "Request and Write a Mentor Scientific Review", "actors": "Project member (author); mentor", "status": "Implemented",
              "summary": "Creates a mentor guidance review on a saved manuscript revision, lets the mentor complete a rubric with an academic-integrity checklist and criterion-located items (locator and quotation), and lets the author save response drafts before resubmitting. Since main 8f638288 the review is bound to the reviewed manuscript revision and template version, feedback items can also be suggestions that need no response, and the author sees the shared integrity checklist.",
              "ac": ["AC-69.1 Requesting a mentor review without a saved manuscript revision returns HTTP 400.", "AC-69.2 Submitting with an integrity concern but a note shorter than 10 characters returns HTTP 400.", "AC-69.3 An overall assessment of STRONG with any integrity concern is rejected.", "AC-69.4 A feedback item can be MAJOR, MINOR or SUGGESTION; on resubmission every MAJOR and MINOR item needs an author response, a SUGGESTION does not.", "AC-69.5 The author sees the shared integrity checklist with each item as CHECKED, CONCERN or NOT_APPLICABLE; a note is kept only for CONCERN."],
              "trigger": "Submission or manuscript > Ask mentor; Mentor review entry (/reviews/mentor-entry/:submissionId); POST /submissions/mentor-feedback, GET /submissions/mentor-feedback/context, POST /submissions/:id/mentor-review, PUT /review-requests/:requestId/responses.", "evidence": "reviews/mentor-review-request.ts; reviews/scientific-review.rules.ts; submissions/mentor-manuscript.service.ts"},
    "FR-70": {"title": "Analyse Topic Trends with Emerging Keywords and Followed Topics", "actors": "Guest, User; Scheduler", "status": "Implemented",
              "summary": "Measures each topic's yearly share inside a fixed Information Technology scope over a 15-year window, classifies it as rising, saturated, stable, past peak, declining or insufficient, shows exploratory statistics with robust outliers, compares topics by size band, lists emerging keywords, and lets signed-in users follow topics and be notified when a verdict changes.",
              "ac": ["AC-70.1 A keyword is listed as emerging only with at least 20 papers in the last 3 complete years and at least 70% of its 10-year papers in those years.", "AC-70.2 A verdict computed with an older method version does not trigger a change notification.", "AC-70.3 Following a topic requires sign-in (HTTP 401 for guests)."],
              "trigger": "Trends (/trends, /trends/:topic); GET /trends, /trends/emerging, /trends/:topic, GET/POST/DELETE /trends/follows.", "evidence": "trends/trend.verdict.ts; trend.scope.ts; trend.emerging.ts; trend.cross-topic.ts; trend.eda.ts; trend.outliers.ts; trend-follow.service.ts"},
    "FR-71": {"title": "Track Project Tasks on a Kanban Board", "actors": "Project member", "status": "Implemented",
              "summary": "Shows project tasks in To do, In progress, Blocked and Done columns, returns the Done column in bounded pages ordered by completion time, and keeps subtasks consistent with their parent task.",
              "ac": ["AC-71.1 Reopening or adding an unfinished subtask under a Done parent returns HTTP 409 TASK_PARENT_DONE.", "AC-71.2 The Done column returns a bounded page ordered by completedAt, newest first."],
              "trigger": "Project workspace > Tasks; project task endpoints under /projects/:id.", "evidence": "projects/project-tasks.service.ts; web workspace-task-board.tsx"},
}
NEW_UC2 = [
    ["UC-57", "Manage Project Trash", "Project owner", "Move to Trash, restore within 30 days, delete permanently (FR-66)."],
    ["UC-58", "Archive and Restore Manuscripts", "Project member, Project owner", "Archive, trash and restore manuscripts (FR-67)."],
    ["UC-59", "Work as a Mentor", "Verified lecturer, Project owner", "Mentor workspace, internal mentor suggestions and supervision roles (FR-68)."],
    ["UC-60", "Get a Mentor Scientific Review", "Project member, Mentor", "Request a mentor guidance review and respond to it (FR-69)."],
    ["UC-61", "Explore Trends and Follow Topics", "Guest, User", "Verdicts, emerging keywords, topic comparison and followed topics (FR-70)."],
    ["UC-62", "Track Tasks on the Board", "Project member", "Kanban board for project tasks (FR-71)."],
]
NEW_UI2 = [
    ["57", "Lecturer support", "Mentor workspace (/mentor-workspace)", "Mentored projects, shared resources, feedback threads and role proposals (FR-68)."],
    ["58", "Peer review", "Mentor review entry (/reviews/mentor-entry/:submissionId)", "Starts or opens a mentor scientific review (FR-69)."],
]
UI_EXTRA2 = {"UI-04": ["FR-70"], "UI-20": ["FR-66", "FR-71"], "UI-22": ["FR-67"]}
NEW_BR2 = [
    ["BR-29", "A project moved to Trash can be restored for 30 days (PROJECT_TRASH_RETENTION_DAYS); it can be deleted permanently only after that, and expired projects are purged by a background job (FR-66)."],
    ["BR-30", "A manuscript that has submissions or reviews, or that is shared with co-authors, cannot be deleted directly and must be archived; archived manuscripts are read-only (FR-67)."],
    ["BR-31", "Only the project owner proposes supervision roles (PRIMARY, SECONDARY or UNASSIGNED, the default); one proposal can be pending at a time and the mentors accept or decline it (FR-68)."],
    ["BR-32", "A submitted mentor scientific review must answer every academic-integrity check (checked, concern or not applicable where allowed); a concern needs a note of at least 10 characters, and an overall assessment of STRONG is not allowed while a concern is open (FR-69)."],
    ["BR-33", "Trend verdicts use the share of a topic in a fixed IT scope over 15 complete years; a keyword is emerging only with at least 20 papers in the last 3 years and at least 70% of its 10-year papers there; a verdict change caused by a new method version is not notified (FR-70)."],
]
NEW_BRX2 = {
    "BR-29": ("Constraint", "Team policy; project-workspace.rules.ts", "Hard", "–"),
    "BR-30": ("Constraint", "Team policy (research integrity); manuscript.service.ts", "Hard", "The creator or the project owner can delete an unshared personal draft."),
    "BR-31": ("Constraint", "Team policy; mentor-roles.service.ts", "Hard", "–"),
    "BR-32": ("Constraint", "Team policy (research integrity); scientific-review.rules.ts", "Hard", "Some checks allow not applicable (data, AI disclosure, ethics, confidentiality)."),
    "BR-33": ("Computation", "Team method; trend.verdict.ts, trend.emerging.ts, trend-follow.service.ts", "Hard", "–"),
}
NEW_BR_FR2 = {"BR-29": ["FR-66"], "BR-30": ["FR-67"], "BR-31": ["FR-68"], "BR-32": ["FR-69"], "BR-33": ["FR-70"]}
BR18_APPEND2 = " A round that cannot reach agreement can be closed as unresolved only when both reviewers confirm the closure."
NEW_NS2 = ["19", "Project trash", "notification worker (trash purge)", "Deletes projects whose 30-day Trash period has ended (FR-66)."]
