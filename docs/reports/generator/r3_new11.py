"""L11: WF-02 team support on main 03a03b5c, checked 08/12/2026.
Sources (origin/main 03a03b5c):
- projects/project-gap-research.service.ts: assess() (TEAM_SUPPORTED guards, reviewedEvidence confirmation, validationStatus kept
  CANDIDATE or REFINED), derive() (TEAM_SUPPORTED only, 20 questions per plan, clientKey idempotency), revise() and link()
  (assessmentStatus back to PROPOSED).
- projects/gap-revision.ts: invalidateSourceAssessments (NEEDS_MORE_EVIDENCE when a linked source or extraction changes).
- projects/literature.rules.ts: assertFeasibleForSupport; gap-closure/closure-scope.ts: assertGapNotClosed.
- projects/workspace-access.ts: expectWorkspaceVersion ("This item changed. Reload before saving again", HTTP 409).
- projects/dto/project-research.schema.ts: assessGapSchema (rationale at least 3 characters), deriveQuestionSchema.
- projects/project-research.routes.ts: POST /gaps/:itemId/assessment.
- migration 20261014000400_collaborative_research: research_gaps.assessment_status default PROPOSED, gap_assessment_check.
- test gaps/__tests__/project-gap-discovery.persistence.test.ts ("requires explicit evidence review and retains candidate status
  after team support", "allows review and rejection without approving AI source extractions").
- gaps/gap-validation.service.ts: requestValidation does not depend on the assessment status (expert validation is optional).
"""

NEW_FR11 = {
    "FR-92": {
        "title": "Assess a Gap Candidate and Record Team Support",
        "actors": "Project member (write access)",
        "status": "Implemented",
        "summary": "Records the assessment of a project gap candidate (PROPOSED, IN_REVIEW, NEEDS_MORE_EVIDENCE, TEAM_SUPPORTED or "
                   "REJECTED, with a rationale of at least 3 characters), and records team support only when the conditions of "
                   "BR-95 hold, confirming in the same step the AI-suggested discovery evidence of the candidate that the member "
                   "has reviewed. Recording team support leaves the expert validation status of the gap unchanged (CANDIDATE or "
                   "REFINED). Every assessment freezes the evidence packet of the gap version.",
        "ac": ["AC-92.1 Recording team support while AI-suggested evidence of the candidate is linked but not confirmed returns "
               "HTTP 409 and the status is unchanged.",
               "AC-92.2 Recording team support without a feasibility assessment returns HTTP 400 \"Record a feasibility "
               "assessment before recording team support\".",
               "AC-92.3 Recording team support without reviewed SUPPORTING evidence returns HTTP 400 \"Review and link supporting "
               "evidence before recording team support\".",
               "AC-92.4 Recording team support for a gap that a closure check found CLOSED returns HTTP 409.",
               "AC-92.5 A stale expectedVersion returns HTTP 409 \"This item changed. Reload before saving again\".",
               "AC-92.6 After team support the assessment status is TEAM_SUPPORTED and the validation status stays CANDIDATE."],
        "trigger": "Project > Research gaps tab; API POST /api/v1/projects/:id/research/gaps/:itemId/assessment.",
        "evidence": "projects/project-gap-research.service.ts (assess); literature.rules.ts (assertFeasibleForSupport); "
                    "gap-closure/closure-scope.ts (assertGapNotClosed); project-gap-discovery.persistence.test.ts",
    },
    "FR-93": {
        "title": "Derive a Research Question from a Supported Gap",
        "actors": "Project member (write access)",
        "status": "Implemented",
        "summary": "Adds a research question to the project's research plan from a team-supported gap and stores the gap version "
                   "and the evidence revisions the question rests on. A repeated request with the same client key returns the "
                   "same question.",
        "ac": ["AC-93.1 Deriving a question from a gap that is not TEAM_SUPPORTED returns HTTP 400 \"Record team support before "
               "deriving a research question\".",
               "AC-93.2 Deriving a question into a plan that already holds 20 questions returns HTTP 400 \"This plan already "
               "contains 20 questions\".",
               "AC-93.3 Reusing a client key with a different text returns HTTP 409 \"This request key belongs to another "
               "question\"; the same key with the same text returns the same question."],
        "trigger": "Project > Research gaps tab (derive question); API of the project research plan.",
        "evidence": "projects/project-gap-research.service.ts (derive); dto/project-research.schema.ts (deriveQuestionSchema)",
    },
}

GWT11 = {
    "FR-92": "Given a candidate whose AI-suggested evidence is linked but not confirmed, when a member records team support, then "
             "HTTP 409 is returned and the status is unchanged (AC-92.1). Given no feasibility assessment, when a member records team "
             "support, then HTTP 400 \"Record a feasibility assessment before recording team support\" is returned (AC-92.2). Given "
             "no reviewed SUPPORTING evidence, when a member records team support, then HTTP 400 \"Review and link supporting "
             "evidence before recording team support\" is returned (AC-92.3). Given a gap that a closure check found CLOSED, when a "
             "member records team support, then HTTP 409 is returned (AC-92.4). Given a stale expectedVersion, when a member saves "
             "an assessment, then HTTP 409 is returned (AC-92.5). Given reviewed SUPPORTING evidence and a FEASIBLE verdict, when a "
             "member records team support with the evidence confirmed, then the assessment status is TEAM_SUPPORTED and the "
             "validation status stays CANDIDATE (AC-92.6).",
    "FR-93": "Given a gap that is not TEAM_SUPPORTED, when a member derives a question, then HTTP 400 \"Record team support before "
             "deriving a research question\" is returned (AC-93.1). Given a plan with 20 questions, when a member derives a question, "
             "then HTTP 400 is returned (AC-93.2). Given a client key already used for another text, when it is reused, then HTTP "
             "409 is returned; given the same key and text, then the same question is returned (AC-93.3).",
}

FR_FIX11 = [
    ("FR-20", "title", "Validate a Research Gap (Expert Validation)", "Validate a Research Gap (Optional Expert Validation)"),
]
FR_EXT11 = {
    "FR-20": (" Expert validation is optional: neither team support (FR-92) nor a research question (FR-93) needs it.", []),
}

NEW_BR11 = [
    ["BR-95", "Team support (TEAM_SUPPORTED) can be recorded only for a gap that no closure check found CLOSED, that has at least "
              "one SUPPORTING link to a human-accepted, current extraction of a paper still screened INCLUDED, and that has at "
              "least one feasibility assessment with a team verdict other than NOT_FEASIBLE (FR-92)."],
    ["BR-96", "A research question can be derived only from a TEAM_SUPPORTED gap that is not CLOSED and still has current "
              "SUPPORTING evidence, and a research plan holds at most 20 questions (FR-93)."],
    ["BR-97", "Revising a gap or linking new evidence returns its assessment to PROPOSED, and a change to a linked source or "
              "extraction sets it to NEEDS_MORE_EVIDENCE, so team support must be recorded again (FR-92)."],
]
NEW_BRX11 = {
    "BR-95": ["Constraint", "Team method; project-gap-research.service.ts (assess); literature.rules.ts (assertFeasibleForSupport); "
                            "closure-scope.ts (assertGapNotClosed)", "Hard", "–"],
    "BR-96": ["Constraint", "Team method; project-gap-research.service.ts (derive)", "Hard", "–"],
    "BR-97": ["Constraint", "Team method; project-gap-research.service.ts (revise, link); gap-revision.ts "
                            "(invalidateSourceAssessments)", "Hard", "–"],
}
NEW_BR_FR11 = {"BR-95": ["FR-92"], "BR-96": ["FR-93"], "BR-97": ["FR-92"]}

BR_FIX11 = [
    ("BR-08", "candidates need expert validation", "candidates need team support (BR-95); expert validation is optional (BR-09)"),
    ("BR-89", ". Invitation links are valid", "; invitation links are valid"),
    ("BR-90", ". A departing member's", "; a departing member's"),
]
BR09_EXC11 = (" Expert validation is optional: team support (BR-95) and research questions (BR-96) do not need it.")

NEW_UC11 = [
    ["UC-84", "Assess Research Gap Candidate", "Project member", "Link reviewed evidence, record feasibility and the team's "
              "assessment, and record team support (FR-92)."],
    ["UC-85", "Derive Research Question", "Project member", "Add a research question from a team-supported gap to the research "
              "plan (FR-93)."],
]
UC_FIX11 = [("UC-14", "Vote on candidate gaps; quorum 2 (FR-20).", "Optional: vote on candidate gaps; quorum 2 (FR-20).")]

NEW_AUTH11 = [
    ["Assess a gap candidate and record team support (project member with write access)", "", "C", "C", "", ""],
    ["Derive a research question from a supported gap (project member with write access)", "", "C", "C", "", ""],
]

GAP_LIFECYCLE11 = [
    ["[start]", "Gap created in the project (analysis, import of a personal gap, promoted limitation)", "–", "PROPOSED", "System or project member"],
    ["any", "Record an assessment (IN_REVIEW, NEEDS_MORE_EVIDENCE, REJECTED or PROPOSED)", "Write access; rationale of at least 3 characters; current expectedVersion", "chosen status", "Project member"],
    ["any", "Record team support", "BR-95", "TEAM_SUPPORTED", "Project member"],
    ["any", "Revise the gap or link new evidence", "BR-97", "PROPOSED", "Project member"],
    ["any", "A linked source or extraction changes", "BR-97", "NEEDS_MORE_EVIDENCE", "System"],
    ["TEAM_SUPPORTED", "Derive a research question", "BR-96", "TEAM_SUPPORTED (question added to the plan)", "Project member"],
]
GAP_FORBIDDEN11 = ("Forbidden: TEAM_SUPPORTED without reviewed SUPPORTING evidence, without a feasibility assessment, with a "
                   "NOT_FEASIBLE verdict or for a CLOSED gap (BR-95); deriving a question from any status other than TEAM_SUPPORTED "
                   "(BR-96); keeping TEAM_SUPPORTED after the gap is revised or new evidence is linked (BR-97); confirming evidence "
                   "with any status other than TEAM_SUPPORTED (HTTP 400 \"Evidence confirmation is only used when recording team "
                   "support\"); an assessment by a user without write access to the project.")
