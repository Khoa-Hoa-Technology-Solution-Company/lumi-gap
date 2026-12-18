"""Changes from PRs #156-#167 (main fc7b4d98) to requirements that already exist."""
# summary text and acceptance criteria added to existing FRs
FR_EXT5 = {
    "FR-40": (" Since main fc7b4d98 (TORI-82) the vote endpoints are retired: the Helpful count of a thread or response is the number of LIKE reactions from members other than the author, kept up to date on every reaction, and it feeds the Popular sort and the For you quality signal.",
              ["AC-40.3 A LIKE reaction by the author of a post does not change its Helpful count; a LIKE by another member adds one."]),
    "FR-42": (" Since main fc7b4d98 (TORI-82) one decision on a piece of content (hide, restore, remove or the new KEEP_HIDDEN) closes every other live report on that content in the same transaction and notifies those reporters; escalated and copyright reports are closed only by an administrator. KEEP_HIDDEN confirms a hide without changing the content; dismissing a report on hidden content is refused.",
              ["AC-42.2 KEEP_HIDDEN on visible content returns HTTP 409 \"This content is visible. Hide it instead\"; DISMISS_REPORT on hidden content returns HTTP 409 \"This content is hidden. Restore it or keep it hidden\"."]),
    "FR-45": (" Since main fc7b4d98 (#163) an administrator who opens a pending request claims the review for 5 minutes (POST and DELETE /admin/academic-verifications/:requestId/review-claim), so other administrators see who is reviewing it; another administrator can take the review over, which is written to the audit log.",
              []),
    "FR-77": (" Since main fc7b4d98 (#163) the owner can buy an AI mentor assessment for a candidate mentor (5 credits, saved per mentor, language and evidence; GET and POST /projects/:id/available-mentors/:mentorId/explanation), and the owner and the mentor keep one message thread across all versions of an invitation (30 messages per page, at most 50).",
              ["AC-77.4 A saved mentor assessment is shown again without a new charge while the evidence is unchanged; when the evidence changes it is marked outdated."]),
}
# literal text fixes in existing FR fields (FR id, field, old, new)
FR_FIX5 = [
    ("FR-40", "trigger", "/comments, votes, reactions,", "/comments, reactions,"),
    ("FR-40", "desc", "with comments, votes and accepted answers", "with comments, reactions and accepted answers"),
    ("FR-40", "summary", "with comments, votes and accepted answers", "with comments, reactions and accepted answers"),
    ("FR-40", "rules", "votes 90 per minute", "reactions 90 per minute"),
    ("FR-40", "data", "vote -1, 0 or 1", "reaction LIKE, INSIGHTFUL, CELEBRATE, CURIOUS, LOVE, LAUGH, SURPRISED, SAD, AGREE or DISAGREE"),
    ("FR-42", "data", "HIDE_CONTENT, RESTORE_CONTENT, REMOVE_CONTENT", "HIDE_CONTENT, RESTORE_CONTENT, KEEP_HIDDEN, REMOVE_CONTENT"),
]
UC_FIX5 = [("UC-34", "Threads, comments, votes (FR-40).", "Threads, comments, reactions (FR-40).")]
BR_FIX5 = [("BR-03", "and format check 2 (defined", "mentor assessment 5, and format check 2 (defined")]
