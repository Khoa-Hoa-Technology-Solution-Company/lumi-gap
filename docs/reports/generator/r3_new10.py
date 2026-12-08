"""L9: changes on main 85fd442e (PRs #204 to #210, 07-08/12/2026), checked 08/12/2026.
Sources (origin/main 85fd442e):
- projects/screening-rescreen-policy.ts (REVIEWER_SELF_RESCREEN_WINDOW_HOURS = 48, evaluateRescreenRestrictions,
  isPaperUsedDownstream, evaluateRescreenGovernance), screening.service.ts (proposeRescreen, respondRescreenProposal),
  screening.routes.ts, dto/screening.schema.ts (screeningRescreenProposalSchema, screeningRescreenProposalRespondSchema).
- reviews/review.routes.ts (humanReviewRouter /:assignmentId/integrity-tools, /run, /suggestions/decision,
  /similarity-report), review-integrity-tools.service.ts, pdf-reference-checker.ts (Crossref + OpenAlex),
  review-ai-integrity.ts (applyScopeAwareGuardrails).
- workspaces/integrity-tool-engine.ts (runToolAssistedIntegrityChecks), integrity-doi-lookup.ts (lookupExternalDois),
  manuscript-integrity.service.ts.
Feature commits: b6ba726b (07/12/2026, merged by PR #205), ecc87345 and 33062a9b (08/12/2026, UI only).
"""

FR_EXT10 = {
    "FR-62": (" Since main 85fd442e the integrity check also runs tool-assisted checks on the manuscript revision: DOIs found in "
              "the text are looked up on Crossref and OpenAlex (only the DOI is sent, at most 25 per run), which reports DOIs that "
              "do not resolve and works marked as retracted or corrected. When the project's external lookup policy is "
              "LOCAL_CORPUS_ONLY no network call is made and the check is reported as unavailable.",
              []),
}

NEW_FR10 = {
    "FR-90": {
        "title": "Propose and Approve a Re-screening", "actors": "Screening reviewer assigned to the round; project owner",
        "status": "Implemented",
        "summary": "Lets a reviewer reopen a finalized screening decision on a paper. A reviewer assigned to the round may reopen it "
                   "directly only within 48 hours of finalization, only once, and only if the paper is not yet used downstream "
                   "(evidence items, gap evidence links, analysis sets, accepted syntheses or manuscript citations). Otherwise the "
                   "reviewer sends a re-screening proposal with a reason of at least 5 characters, and the project owner approves "
                   "or declines it with an optional note. The owner can reopen a round directly. Proposals, approvals and refusals "
                   "are recorded in the screening audit and notified to the people involved.",
        "ac": ["AC-90.1 Only a reviewer assigned to the round can propose a re-screening (HTTP 403 otherwise); the project owner "
               "receives HTTP 409 because the owner reopens the round directly.",
               "AC-90.2 A proposal for a round that still qualifies for a direct reopening, or a second proposal while one is "
               "pending, returns HTTP 409.",
               "AC-90.3 Responding to a proposal that does not exist or was already handled returns HTTP 409."],
        "trigger": "Project > Screening; API POST /api/v1/projects/:id/research/screening-v2/rounds/:roundId/rescreen-proposals, "
                   "POST .../rescreen-proposals/:proposalId/respond.",
        "evidence": "projects/screening-rescreen-policy.ts; screening.service.ts (proposeRescreen, respondRescreenProposal); "
                    "dto/screening.schema.ts",
    },
    "FR-91": {
        "title": "Run Integrity Tools on a Review Assignment",
        "actors": "Reviewer on a scientific review assignment; Crossref, OpenAlex and the LLM provider (external)",
        "status": "Implemented",
        "summary": "Gives the reviewer of a scientific review assignment (FR-69) advisory integrity tools on the shared revision. "
                   "The reference checker extracts the reference list and in-text citations from the authorized revision, "
                   "resolves references by DOI or by title, author and year on Crossref and OpenAlex, and flags unresolved, "
                   "duplicate, missing and retracted references. The AI integrity assistant reads only the authorized pages and "
                   "returns suggestions per review criterion; it never fills the reviewer's assessment, and the reviewer can "
                   "dismiss or restore each suggestion. The reviewer can also attach a similarity report (Turnitin, iThenticate or "
                   "another provider) with a link.",
        "ac": ["AC-91.1 A read-only assignment, or an archived or completed project, returns HTTP 409.",
               "AC-91.2 With the project's AI data policy DISABLED the AI assistant cannot be run; with the external lookup "
               "policy LOCAL_CORPUS_ONLY the reference checker makes no network call and reports it as unavailable.",
               "AC-91.3 An AI suggestion that cites a page or quote not found in the authorized pages is dropped or stripped of "
               "the page number (applyScopeAwareGuardrails)."],
        "trigger": "Review workspace; API GET /api/v1/reviews/:assignmentId/integrity-tools, POST .../integrity-tools/run, "
                   "POST .../integrity-tools/suggestions/decision, POST .../similarity-report.",
        "evidence": "reviews/review-integrity-tools.service.ts; pdf-reference-checker.ts; review-ai-integrity.ts; review.routes.ts",
    },
}

NEW_BR10 = [
    ["BR-93", "A reviewer may reopen a finalized screening decision directly only within 48 hours, only once and only while the "
              "paper is not used downstream; any other re-screening needs a proposal approved by the project owner (FR-90)."],
    ["BR-94", "Integrity tools are advisory: AI suggestions never change the reviewer's assessment, external lookups send only "
              "DOIs or reference metadata and are off under LOCAL_CORPUS_ONLY, and the AI assistant is off when the project's AI "
              "data policy is DISABLED (FR-62, FR-91)."],
]
NEW_BRX10 = {
    "BR-93": ["Constraint", "screening-rescreen-policy.ts (REVIEWER_SELF_RESCREEN_WINDOW_HOURS = 48)", "Hard", "–"],
    "BR-94": ["Constraint", "Team policy (research integrity); review-integrity-tools.service.ts; integrity-doi-lookup.ts", "Hard", "–"],
}
NEW_BR_FR10 = {"BR-93": ["FR-90"], "BR-94": ["FR-62", "FR-91"]}

NEW_UC10 = [
    ["UC-82", "Propose a Re-screening", "Screening reviewer; project owner", "Reopen a finalized decision or send a proposal the owner approves or declines (FR-90)."],
    ["UC-83", "Check a Manuscript under Review", "Reviewer", "Run the reference checker and the AI integrity assistant and attach a similarity report (FR-91)."],
]
NEW_AUTH10 = [
    ["Propose a re-screening (assigned reviewer); approve or decline it (project owner)", "", "C", "C", "C", ""],
    ["Run integrity tools on a review assignment (assigned reviewer)", "", "", "C", "", ""],
]
