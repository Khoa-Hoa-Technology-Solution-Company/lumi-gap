"""Test cases added on 30/11/2026 so that each mandatory feature reaches the v2 minimum of 7 (main path, alternative
flow, 3 data-or-rule, 2 exception-or-permission). Sources: Report 3 FR-14..FR-50 (rules, abnormal flows, ACs), R3 4.4 and
the Unit Test workbook. -05/-06 at Component level point to existing unit cases that were run on 09/11/2026; every other
new case has not been run (result left empty)."""

AI = "AI-generated – chờ rà soát (30/11/2026); not run yet"
UT_RUN = ("Passed", "09/11/2026", "Nguyen Duc Hoang (automated, Vitest)")


def ut(fn, sheet, case, kind, rel, what):
    return {"type": "Feature: data or rule", "level": "Component", "tech": "Boundary value" if kind == "B" else "Equivalence partitioning",
            "rel": rel, "desc": f"{what} ({'boundary' if kind == 'B' else 'abnormal'} case of {fn})",
            "pre": f"Unit Test workbook LumiGap_Report5_Unit_Test.xlsx, sheet {sheet}; dependencies mocked as in that sheet",
            "proc": f"Run the unit case {sheet} {case} (pnpm --filter backend test)", "data": f"Inputs of {sheet} {case}",
            "exp": f"Output or exception as confirmed in {sheet} {case}", "auto": "Auto", "run": UT_RUN,
            "note": f"Points to the Unit Test workbook ({sheet} {case}); executed 09/11/2026 (Passed)"}


def sysflow(rel, desc, pre, proc, exp, data="Seeded demo accounts (apps/backend/prisma/seed.ts)"):
    return {"type": "Feature: alternative flow", "level": "System", "tech": "Use case testing", "rel": rel, "desc": desc, "pre": pre,
            "proc": proc, "data": data, "exp": exp, "auto": "Manual", "run": None, "note": AI}


def api(rel, desc, pre, proc, exp, tech="Equivalence partitioning", typ="Feature: exception or permission", data="Test users created by the suite; no real personal data"):
    return {"type": typ, "level": "Integration", "tech": tech, "rel": rel, "desc": desc, "pre": pre, "proc": proc, "data": data,
            "exp": exp, "auto": "Manual", "run": None, "note": AI + "; to be automated with Vitest + supertest"}


def todo(typ, level, rel, what):
    return {"type": typ, "level": level, "tech": "Other" if False else "Equivalence partitioning", "rel": rel,
            "desc": f"TODO: {what}", "pre": "TODO", "proc": "TODO", "data": "TODO", "exp": "TODO", "auto": "Manual", "run": None,
            "note": AI + "; TODO for the team: no documented case left for this slot"}


EXTRA = {
    "F01": [
        sysflow("FR-14; BR-01", "Preview with the keyword fallback when embeddings are unavailable",
                "Signed-in student with a verified e-mail; embedding provider stubbed as unavailable",
                "1. Open Reports and enter a query.\n2. Preview evidence.", "HTTP 200 with papers from keyword search and a warning that the keyword fallback was used; 0 credits debited"),
        ut("mergeReportEvidence", "UT02", "UTCID03", "B", "FR-14", "Selected and retrieved papers are capped at maxPapers"),
        ut("mergeReportEvidence", "UT02", "UTCID06", "A", "FR-14", "Invalid merge input"),
        api("FR-14; BR-01", "Account without a verified e-mail cannot preview evidence",
            "Active account whose e-mail is not verified", "POST /api/v1/reports/evidence-preview with a valid query",
            "HTTP 403 (BR-01: a verified e-mail is required); no preview returned"),
    ],
    "F02": [
        sysflow("FR-15; BR-03, BR-06", "Create a report with artifact type LITERATURE_REVIEW and a title from the Reports page",
                "Signed-in student with 10,000 credits", "1. Open Reports.\n2. Choose artifact type Literature review, enter a title and a query.\n3. Generate the report.",
                "The report appears in the list with status queued, artifactType LITERATURE_REVIEW and the given title; 50 credits debited"),
        ut("resolveReportCreditCost", "UT01", "UTCID04", "B", "FR-15; BR-03", "deepAnalysis and fast both true: deep wins (100 credits)"),
        ut("resolveReportCreditCost", "UT01", "UTCID06", "A", "FR-15; BR-03", "Empty request object"),
        api("FR-15", "Year range with yearFrom later than yearTo is rejected",
            "Signed-in student with enough credits", "POST /api/v1/reports with yearFrom = 2024 and yearTo = 2020",
            "HTTP 400 'yearFrom must be <= yearTo'; no report row and no charge"),
    ],
    "F03": [
        sysflow("FR-16; BR-07", "A transient provider error is retried and the report still becomes ready",
                "Report queued; LLM stub fails once with a retryable error, then succeeds", "1. Run the report job.\n2. Let BullMQ retry.\n3. Read the report and the ledger.",
                "Report status ready after the retry; no refund row (the charge stays applied)", data="Report created by the suite"),
        ut("markReportFailed", "UT20", "UTCID04", "B", "FR-16; BR-07", "Failure handling at the edge of the report states"),
        ut("markReportFailed", "UT20", "UTCID06", "A", "FR-16; BR-07", "Failure call for an invalid report"),
        api("FR-16; BR-07", "The failure handler does not touch a report that is already ready",
            "Report in status ready with an applied charge", "Call the failure handler (markReportFailed) for the ready report",
            "Status stays ready; no refund transaction is written", tech="State transition"),
    ],
    "F04": [
        sysflow("FR-17; BR-08", "Cache hit: an analysis answered from the cache refunds its charge",
                "Signed-in student; a ready analysis with the same topic and evidence is cached", "1. Start a gap analysis with the same topic and evidence.\n2. Open the result and the ledger.",
                "Analysis result returned from the cache; the 30-credit charge is refunded (refund row in the ledger)"),
        ut("chargeCreditsCheckedOwned", "UT19", "UTCID03", "B", "FR-17, FR-15; BR-03", "Balance exactly equal to the charge"),
        ut("chargeCreditsCheckedOwned", "UT19", "UTCID04", "A", "FR-17, FR-15; BR-03", "Balance below the charge"),
        api("FR-17", "A second project-discovery analysis while one is running is refused",
            "Project with 3 papers screened INCLUDED and an analysis in status analyzing", "POST /api/v1/gaps/analyze with projectDiscovery=true and the project papers",
            "HTTP 409 'A project analysis is already running ...'; no new analysis and no charge"),
    ],
    "F05": [
        sysflow("FR-18", "Retry a failed analysis from the Research gaps page",
                "Signed-in owner with a failed analysis and enough credits", "1. Open Research gaps.\n2. Click Retry on the failed analysis.",
                "A new analysis appears with status queued; the failed one keeps status failed; 30 credits debited"),
        ut("sweepStuckGapAnalyses", "UT21", "UTCID03", "B", "FR-18; BR-07", "Analysis analyzing for exactly the stuck threshold"),
        ut("sweepStuckGapAnalyses", "UT21", "UTCID05", "A", "FR-18; BR-07", "Sweep input that must not fail an analysis"),
        api("FR-18", "Retry without a session is refused", "A failed analysis exists", "POST /api/v1/gaps/analyze/:id/retry without an access token",
            "HTTP 401; nothing is created and no credits are charged"),
    ],
    "F06": [
        sysflow("FR-20; BR-09", "CHALLENGE and REQUEST_EVIDENCE votes keep the gap under validation",
                "Gap in UNDER_VALIDATION; two experts with GAP_VALIDATION", "1. Expert 1 votes CHALLENGE.\n2. Expert 2 votes REQUEST_EVIDENCE.",
                "Both votes stored (HTTP 201); gap status stays UNDER_VALIDATION"),
        ut("resolveValidationStatus", "UT05", "UTCID07", "B", "FR-20; BR-09", "Quorum reached at exactly 2 decisions"),
        ut("gapValidationConflict", "UT06", "UTCID02", "A", "FR-20; BR-09", "Expert validating their own candidate"),
        api("FR-20; BR-09", "User without the GAP_VALIDATION capability cannot vote",
            "Verified user without GAP_VALIDATION; gap open for validation", "POST /api/v1/gaps/:id/validations with action VALIDATE",
            "HTTP 403 'Verified academic identity and GAP_VALIDATION capability are required'; no vote stored"),
    ],
    "F07": [
        sysflow("FR-48", "Create a submission without requesting an AI pre-review",
                "Signed-in project member with a valid PDF", "1. Open Submissions > New.\n2. Fill the form and upload the PDF.\n3. Save without requesting pre-review.",
                "Submission created with status submitted; no AI job is queued (AC-48.1)"),
        api("FR-48", "PDF size at the 10 MB limit: 10 MB accepted, 10 MB + 1 byte rejected",
            "Signed-in project member", "POST /api/v1/submissions twice: a 10,485,760-byte PDF, then a 10,485,761-byte PDF",
            "First: HTTP 201. Second: HTTP 400; no submission created", tech="Boundary value", typ="Feature: data or rule"),
        api("FR-48", "A file with a .pdf name but no %PDF header is rejected",
            "Signed-in project member", "POST /api/v1/submissions with a text file renamed to paper.pdf",
            "HTTP 400 'Uploaded file is not a valid PDF'; no submission created", typ="Feature: data or rule"),
        api("FR-48", "Submissions of an archived project are read-only",
            "Project in status ARCHIVED; caller is a member", "POST /api/v1/submissions for the archived project",
            "HTTP 409 'Archived projects are read-only'; no submission created"),
    ],
    "F08": [
        sysflow("FR-49; BR-12", "External reviewer accepts an e-mail invitation within 14 days",
                "Author invited an external reviewer by e-mail; token not expired", "1. Open the invitation link.\n2. Verify the invited e-mail.\n3. Accept.",
                "Review request ACCEPTED; submission under_review"),
        ut("canCancelReviewRequest", "UT10", "UTCID04", "B", "FR-49; BR-12", "Cancellation at the overdue window"),
        ut("eligiblePeerReviewer", "UT13", "UTCID02", "A", "FR-49; BR-12", "Reviewer without a VERIFIED lecturer position"),
        api("FR-49; BR-12", "A project member who is not an author or the owner cannot request a review",
            "Submission of project P; caller is a member but not an author or the owner", "POST /api/v1/review-requests for that submission",
            "HTTP 403 'Only an author or project owner can request review'; no request created"),
    ],
    "F09": [
        sysflow("FR-50", "Reviewer declines before submitting a round",
                "Review request ACCEPTED; no round submitted", "1. Open the review request.\n2. Decline.",
                "Request status DECLINED; the author is notified"),
        ut("reviewOutcome", "UT08", "UTCID04", "B", "FR-50; BR-12", "Revision outcome with exactly one required revision"),
        ut("reviewOutcome", "UT08", "UTCID05", "A", "FR-50; BR-12", "Invalid assessment input"),
        api("FR-50", "Submitting a review with a required criterion missing is refused",
            "Accepted assignment with a published template version", "POST /api/v1/reviews/:assignmentId/submit without one required criterion",
            "HTTP 400 'Complete every required review criterion before submitting'; request status unchanged"),
    ],
    "F10": [
        sysflow("FR-43; BR-13", "Manual verification path with two independent sources",
                "Lecturer without a verified institutional e-mail", "1. Open Settings > Lecturer verification.\n2. Choose the manual path and add two independent sources.\n3. Submit.",
                "Evidence PENDING and profile status PENDING; administrators notified"),
        ut("evaluateLecturerVerificationEvidence", "UT14", "UTCID04", "B", "FR-43; BR-13", "Evidence at the edge of the auto-verification rule"),
        ut("evaluateLecturerVerificationEvidence", "UT14", "UTCID01", "A", "FR-43; BR-13", "Evidence that is not eligible"),
        api("FR-43; BR-13", "Account with an unverified e-mail cannot request verification",
            "Lecturer account whose LumiGap e-mail is not verified", "POST /api/v1/academic-profiles/me/verification-request",
            "HTTP 403 'Verify your LumiGap account email first'; no evidence created"),
    ],
    "F11": [
        sysflow("FR-45; BR-13", "Administrator asks for more information and the lecturer resubmits",
                "PENDING request", "1. Admin chooses more_info with a reason.\n2. Lecturer resubmits.",
                "First request NEEDS_MORE_INFORMATION; a new PENDING revision is created with previousRequestId"),
        ut("policyCapabilities", "UT12", "UTCID04", "B", "FR-45; BR-13", "Capabilities right after verification"),
        ut("policyCapabilities", "UT12", "UTCID05", "A", "FR-45; BR-13", "Identity that must not receive lecturer capabilities"),
        api("FR-45; BR-13", "Rejecting with a reason shorter than 10 characters is refused",
            "Administrator; PENDING request", "PATCH /api/v1/admin/academic-verifications/:requestId with decision reject and reason 'no'",
            "HTTP 400 'Explain the required changes or rejection reason in at least 10 characters.'; status stays PENDING", tech="Boundary value"),
    ],
    "F12": [
        sysflow("FR-44; BR-13", "A verified lecturer changes position: only invalidatedAt is set",
                "Evidence VERIFIED", "1. Open Profile.\n2. Change the academic position and save.",
                "Evidence keeps its record and gets invalidatedAt (state diagram: [position change] / invalidatedAt set only)"),
        api("FR-44; BR-13", "Changing the institutional e-mail invalidates PENDING position evidence (R3 FR-44 and section 4.4)",
            "PENDING position evidence", "Update the profile institutional e-mail (profile service updateMine)", "Evidence status INVALIDATED",
            tech="Equivalence partitioning", typ="Feature: data or rule"),
        api("FR-44; BR-13", "A verified lecturer who changes institution must verify again",
            "Position evidence VERIFIED", "Update the profile institution (profile service updateMine)",
            "Profile positionStatus NOT_SUBMITTED and roleVerificationStatus SELF_DECLARED", tech="State transition", typ="Feature: data or rule"),
        api("FR-44; BR-13", "A rejected profile update leaves the evidence unchanged",
            "PENDING evidence", "PATCH the profile with a position change and an invalid field (HTTP 400)",
            "HTTP 400; evidence stays PENDING because the update runs in one transaction"),
    ],
    "F13": [
        sysflow("FR-32; BR-04", "User cancels on the PayOS page",
                "Signed-in user with a pending top-up order", "1. Start a 10,000 VND top-up.\n2. Cancel on the PayOS page.",
                "User returns to the cancel URL; the order stays pending and no credits are added"),
        ut("payosService.createPaymentLink", "UT16", "UTCID02", "B", "FR-32; BR-04", "Amount exactly at MIN_TOPUP_VND"),
        ut("payosService.createPaymentLink", "UT16", "UTCID04", "A", "FR-32; BR-04", "Amount below the minimum"),
        api("FR-32", "A return URL that is not HTTP(S) is rejected",
            "Signed-in user", "POST /api/v1/credits/payos/create-payment-link with amountVnd 10000 and returnUrl javascript:alert(1)",
            "HTTP 400; no payment order created"),
    ],
    "F14": [
        sysflow("FR-33; BR-16", "Webhook for an unknown order is acknowledged without credit",
                "No order with the given orderCode", "Send a validly signed code-00 webhook for an unknown orderCode",
                "HTTP 200 {success:true}; no balance changes", data="Signed PayOS test payload"),
        ut("payosService.handleWebhook", "UT17", "UTCID06", "B", "FR-33; BR-16", "Webhook amount at the order amount"),
        ut("payosService.handleWebhook", "UT17", "UTCID03", "A", "FR-33; BR-16", "Webhook with an invalid signature"),
        api("FR-33; BR-16", "Webhook refused when PAYOS_CHECKSUM_KEY is not configured",
            "Server started without PAYOS_CHECKSUM_KEY", "POST /api/v1/credits/payos/webhook with a code-00 payload",
            "HTTP 503; nothing is credited", data="Signed PayOS test payload"),
    ],
    "F15": [
        sysflow("FR-31; BR-04", "Filter the ledger by refund transactions",
                "Signed-in user with charge and refund rows", "1. Open Settings > Credits.\n2. Filter by type refund.",
                "Only refund rows are listed, at most 50 per page"),
        ut("creditService.refundCreditsOnce", "UT18", "UTCID03", "B", "FR-31, FR-16; BR-04", "Refund of a charge at the edge of the refund rule"),
        ut("creditService.refundCreditsOnce", "UT18", "UTCID04", "A", "FR-31, FR-16; BR-04", "Refund of a charge that cannot be refunded"),
        api("FR-31", "Page size above 50 is rejected", "Signed-in user", "GET /api/v1/credits/transactions?pageSize=51",
            "HTTP 400 VALIDATION_ERROR", tech="Boundary value"),
    ],
}


# Results of the run of 30/11/2026 (RUN-05): branch test/report5-v2-cases on main af8ba020, Vitest + real PostgreSQL/Redis.
RUN05 = ("30/11/2026", "Nguyen Duc Hoang (automated, Vitest; run with Claude Code)")
RESULTS = {t: "Passed" for t in ["TC-F01-07", "TC-F02-07", "TC-F05-07", "TC-F10-07", "TC-F11-07", "TC-F12-07", "TC-F14-07", "TC-F15-07",
                                   "TC-F07-06", "TC-F07-07", "TC-F08-07", "TC-F09-07", "TC-F03-07", "TC-F06-07"]}
RESULTS.update({"TC-F07-05": "Failed", "TC-F12-05": "Failed"})
DEFECTS = {"TC-F07-05": "DFID-02", "TC-F12-05": "DFID-03"}
RUN_NOTE = {
    "TC-F07-05": "Run 30/11/2026 (RUN-05): 10 MB accepted (HTTP 201); 10 MB + 1 byte gave HTTP 500 instead of 400. The upload limit is 50 MiB since 5c5114d0, but the database CHECK submission_revisions_size_check still allows at most 10 MiB, so PDFs between 10 and 50 MiB fail with an internal error (DFID-02). R3 FR-48 still says 10 MB.",
    "TC-F12-05": "Run 30/11/2026 (RUN-05): evidence stayed PENDING. The code invalidates position evidence only on a position or institution change; R3 FR-44 and section 4.4 also list the institutional e-mail (DFID-03: requirement or code to be corrected by the team).",
}


# Run of 01/12/2026 (RUN-06): 30 added cases at API level on main 7e66d811.
RUN06 = ("01/12/2026", "Nguyen Duc Hoang (automated, Vitest; run with Claude Code)")
NEW06 = ["TC-F04-07", "TC-F12-06", "TC-F13-07", "TC-F01-04", "TC-F02-04", "TC-F05-04", "TC-F06-04", "TC-F07-04", "TC-F09-04",
         "TC-F10-04", "TC-F11-04", "TC-F12-04", "TC-F14-04", "TC-F15-04"]
API_LEVEL_ALT = {"TC-F01-04", "TC-F02-04", "TC-F05-04", "TC-F06-04", "TC-F07-04", "TC-F09-04", "TC-F10-04", "TC-F11-04", "TC-F12-04", "TC-F14-04", "TC-F15-04"}
