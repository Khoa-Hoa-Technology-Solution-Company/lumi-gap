# LumiGap — Core Workflows for the Defence Deck

Stage 1 deliverable (stop point 1). Sources, in order of authority:

1. Code on `main` 6bc02862 (repository `lumi-gap-base`, merge of PR #201, read on 07/12/2026).
2. Production https://lumigap.io.vn, read-only walk-through on 07/12/2026 with one account (system role ADMIN, academic role Lecturer, position not verified). Screens are in `docs/defence/screens/`.
3. Report 1 (problems PB-01..PB-03), Report 3 (FR, BR, UC, MSG codes, generator `build_r3.py`), Report 5 workbook v2.8 (`LumiGap_Report5_Test_Cases.xlsx`).
4. "Workflow là gì" deck (7 components, 5 quick checks, 2–4 core workflows of 3–7 steps).

Markers: **[CHƯA RÕ]** = not confirmed in code or production; **[CẦN SỐ LIỆU: …]** = a number or screen still missing.

---

## 1. Rules taken from the four reference documents

| Source | Rule used here |
|---|---|
| Workflow là gì | A workflow has 7 components: code and name, actor, trigger, precondition, steps and decisions, result, exceptions. Name it verb + business object. 3–7 steps. |
| Workflow là gì | Keep a candidate only if it passes the 5 checks: (Q1) a clear trigger, (Q2) a business result of value, (Q3) a state or data change, (Q4) at least one business-rule branch or exception, (Q5) it can be told in business language. |
| Workflow là gì | Choose 2–4 core workflows; each must answer a pain point. Everything else is a secondary flow. Spec includes traceability FR · UI · Service · TC. |
| SEP490 template | Slide 07 Business Flow, 08 State Machine, 12 Sequence, 16 Traceability and 17–20 Demo Plan / Demo WF-01..03 are built from these workflows. The template has **3** demo slots. |
| SEP490 sample (PRMS) | Each demo slide shows actor, steps, the business rule that fires, and the expected result on screen. |

---

## 2. Candidate workflows and the 5-check filter

| Candidate | Q1 trigger | Q2 value | Q3 state change | Q4 BR / exception | Q5 business language | Decision |
|---|---|---|---|---|---|---|
| Generate an evidence-grounded report | ✔ question on /reports | ✔ cited report | ✔ `reports.status` queued → generating → ready / failed; credit charge / refund | ✔ BR-03, BR-04, BR-06, BR-07 | ✔ | **Core WF-01** |
| Analyse research gaps and validate them with experts | ✔ topic on /research-gaps | ✔ evidence-backed gap | ✔ `gap_analyses.status`; `research_gaps.validation_status` | ✔ BR-08, BR-09 quorum 2 | ✔ | **Core WF-02** |
| Submit a manuscript for review and revise it | ✔ /submissions/new | ✔ completed review round | ✔ `review_requests.status` (10 states) | ✔ BR-12, BR-17, expiry 14 days, COI | ✔ | **Core WF-03** |
| Verify a lecturer's academic position | ✔ "Start verification" | ✔ verified lecturer, reviewer capabilities | ✔ `verification_evidence` status, capabilities | ✔ BR-13, MSG33 | ✔ | **Core WF-04** (see question Q-A) |
| Top up credits through PayOS | ✔ "Top up credits" | ✔ credits added | ✔ `payment_orders.status`, `credit_transactions` | ✔ BR-04, BR-16 | ✔ | Supporting flow (as in Report 3) |
| Search the literature | ✔ | ✔ | ✘ no state change | ✘ | ✔ | Secondary (feature, not workflow) |
| Explore trends | ✔ | ✔ | ✘ | ✘ | ✔ | Secondary |
| Ask LumiGap Agent | ✔ | ✔ | partial (sessions) | partial (confirm before change) | ✔ | Secondary |
| Create a project and screen papers | ✔ | ✔ | ✔ | ✔ BR-10, BR-18 | ✔ | Secondary (large; not tied to one pain point alone) |
| AI paper review / format check | ✔ | ✔ | partial | partial | ✔ | Secondary |
| Forum / community posting | ✔ | weak | ✔ | ✔ BR-14 | ✔ | Secondary |
| Mentoring request | ✔ | ✔ | ✔ | ✔ BR-11 | ✔ | Secondary |

Pain points (Report 1): **PB-01** research workflow fragmented across tools; **PB-02** gaps claimed from incomplete reading; **PB-03** supervision, collaboration and review happen informally.

| Core workflow | Pain point it answers |
|---|---|
| WF-01 | PB-01 (search → evidence → report in one record) |
| WF-02 | PB-02 (gap checked against supporting and counter evidence, then by experts) |
| WF-03 | PB-03 (review traceable, revisions immutable) |
| WF-04 | PB-03 (reviewer and supervisor qualifications verified) |

---

## 3. Core workflow specifications

### WF-01 Generate an evidence-grounded analytical report

| Component | Content |
|---|---|
| Actor | Researcher / student (primary); LLM provider, report worker (system) |
| Trigger | The user asks a research question on **Reports** (`/reports`). |
| Precondition | Signed in, account ACTIVE, e-mail verified (BR-01); enough credits for the chosen depth. |
| Steps | 1. Enter topic and research question (Step 1 Setup). 2. **Review Evidence Pack**: system retrieves candidate papers free of charge; user removes or adds papers (FR-14). 3. Choose depth: fast 20, standard 50, deep 100 credits (BR-03). 4. Confirm: system checks credits and rate limits, charges once and queues the report (FR-15). 5. Report worker retrieves evidence, calls the LLM, stores the report with citations. 6. User reads the report; every citation `[n]` opens a paper in the evidence pack. |
| Decisions | Enough credits? (BR-03) · Limit reached? (BR-06) · Provider failure permanent? (BR-07) |
| Result | Report `ready`, citations map to evidence papers (production label "AI-Verified Report", "Grounded (8)"). |
| Exceptions | E1 insufficient credits → MSG12, no report. E2 limit → MSG13 / MSG14. E3 no evidence → MSG21 at preview. E4 permanent failure → `failed`, credits refunded once (FR-16, BR-04). |
| States | `reports.status`: queued → generating → ready / failed |

### WF-02 Analyse research gaps and validate them with experts

| Component | Content |
|---|---|
| Actor | Researcher / student (gap owner); gap-validation expert; gaps worker, LLM |
| Trigger | The user starts a grounded gap analysis on **Research Gaps** (`/research-gaps`). |
| Precondition | Verified e-mail; 30 credits. For validation: the expert holds capability `GAP_VALIDATION` and is neither the creator nor a project member. |
| Steps | 1. Define the topic and year range. 2. Review the exact evidence papers (free). 3. Start the analysis: 30 credits charged, analysis queued (FR-17). 4. Worker applies the observed/expected corpus test and counter evidence (BR-08), stores candidate gaps (`CANDIDATE`). 5. Owner optionally runs the closure check (10 credits, refunded on failure) and requests expert validation → `UNDER_VALIDATION`. 6. Experts vote; system resolves the status with quorum 2 (`resolveValidationStatus`, FR-20, BR-09). |
| Decisions | Corpus signal strong enough? (BR-08) · Voter has capability and no conflict? (BR-09) · Quorum reached? |
| Result | Gap `VALIDATED` or `REJECTED` with evidence; `REFINED` sends it back to the owner. |
| Exceptions | E1 selected mode < 3 papers → HTTP 400. E2 limit → MSG15. E3 no capability → HTTP 403, no vote stored. E4 owner edits a gap → back to `CANDIDATE`. E5 analysis failed → retry creates a new analysis (FR-18). |
| States | `gap_analyses.status`: queued → analyzing → ready / failed · `research_gaps.validation_status`: CANDIDATE → UNDER_VALIDATION → VALIDATED / REJECTED / REFINED |

### WF-03 Submit a manuscript for peer review and revise it

| Component | Content |
|---|---|
| Actor | Author (project member); verified lecturer or invited external reviewer |
| Trigger | The author sends a manuscript for feedback (`/submissions/new`). |
| Precondition | Author is a project member; reviewer is an eligible peer (verified lecturer, verified e-mail, no conflict of interest). |
| Steps | 1. Upload the PDF: submission and revision 1 stored (FR-48). 2. Optional AI pre-review. 3. Request review with a published template version (FR-49) → `REQUESTED`. 4. Reviewer accepts → `ACCEPTED` / `IN_REVIEW`. 5. Reviewer submits the structured review (weighted rubric) (FR-50) → `SUBMITTED`. 6. Outcome: `COMPLETED` or `REVISION_REQUESTED`; author uploads a new immutable revision → `RESUBMITTED`. |
| Decisions | Reviewer eligible? (BR-12, `eligiblePeerReviewer`) · Accepted within 14 days? · Revision needed? |
| Result | A completed review round attached to a specific, immutable revision. |
| Exceptions | E1 reviewer not verified → MSG34. E2 self review → MSG35. E3 former project member (REMOVED/LEFT) or ENDED mentor → conflict of interest, refused (new since 35f91428). E4 not accepted in 14 days → `EXPIRED`. E5 edit after submit → MSG36. E6 request cancelled → `CANCELLED`; reviewer declines → `DECLINED`. |
| States | `review_requests.status`: REQUESTED, ACCEPTED, DECLINED, IN_REVIEW, SUBMITTED, REVISION_REQUESTED, RESUBMITTED, COMPLETED, CANCELLED, EXPIRED |

### WF-04 Verify a lecturer's academic position

| Component | Content |
|---|---|
| Actor | Lecturer candidate; administrator |
| Trigger | The lecturer clicks **Start verification** (`/settings/verification/lecturer`). |
| Precondition | Academic role LECTURER; no request already PENDING (BR-13). |
| Steps | 1. Upload 1–6 PDF evidence files and submit (FR-43) → `PENDING`. 2. Administrator opens **Lecturer Verification** (`/admin/academic-verifications`), filters by status. 3. Administrator checks the evidence (access is audited). 4. Decision: approve, ask for more information, reject (FR-45). 5. System updates the status and recomputes capabilities (`REVIEW_ARTIFACT`, `STRUCTURED_REVIEW`, `MENTOR_PROJECT`). |
| Decisions | Already pending? (MSG33) · Evidence sufficient? |
| Result | `VERIFIED` lecturer who can mentor and review (feeds WF-03). |
| Exceptions | E1 second request while pending → MSG33. E2 non-PDF rejected. E3 position or institution changed → `INVALIDATED` (FR-44). E4 `NEEDS_MORE_INFORMATION` → lecturer resubmits. |
| States | NOT_SUBMITTED, PENDING, NEEDS_MORE_INFORMATION, VERIFIED, REJECTED, EXPIRED, INVALIDATED (`verification_evidence` CHECK) |

### Supporting flow: top up credits through PayOS

Trigger "Top up credits" on `/settings/credits` → amount ≥ 10,000 VND, multiple of 100 (BR-63) → pending order and PayOS link → signed webhook → credits added once with idempotency key (BR-16) → order `paid`. Exceptions: cancel, expire after TTL, forged or duplicate webhook. States `payment_orders.status`: pending, paid, cancelled, expired, failed.

---

## 4. Traceability FR → screen → class → table → test

| WF | FR | Screen (production) | Backend class / file | Tables | Tests (workbook v2.8 + code) |
|---|---|---|---|---|---|
| WF-01 | FR-14..16 | `user_reports-new.jpg`, `user_reports-list-ready.jpg`, `user_report-detail-cited.jpg` | `reports/report.service.ts`, `report.evidence.ts`, `rag.service.ts`, `artifact-status.rules.ts`, `credits/credit-policy.ts` | `reports`, `report_papers`, `credit_transactions` | TC-WF01 **Passed** (RUN-18, manual); TC-F03-04 Pending; `report5-v2-wf01-wf02.persistence.test.ts` |
| WF-02 | FR-17..20 | `user_research-gaps.jpg`, `user_research-gaps-queue.jpg`, `user_research-gap-detail.jpg`, `user_research-gap-validation-candidate.jpg`, `user_gap-validation-queue-noright.jpg` | `gaps/gaps.service.ts`, `gap-validation.service.ts`, `gap-validation.rules.ts`, `gap-closure/closure.access.ts` | `gap_analyses`, `research_gaps`, `gap_validations`, `gap_closure_checks` | TC-WF02 Pending; TC-F04-04 Pending; `gap-validation-quorum.persistence.test.ts`, `gap-validation-access.persistence.test.ts` |
| WF-03 | FR-48..51 | `user_submissions-empty.jpg`, `user_academic-review.jpg` [CẦN SỐ LIỆU: screens of a submission with a review round — needs author + lecturer accounts] | `submissions/submission.service.ts`, `reviews/review-request.service.ts`, `review.service.ts`, `academic-review.rules.ts` | `submissions`, `submission_revisions`, `review_requests`, `human_reviews`, `reviewer_assignments` | TC-WF03 Pending (not executed); TC-F08-04 Pending; `report5-v2-wf03.persistence.test.ts`, `peer-review.persistence.test.ts` |
| WF-04 | FR-43..45 | `user_lecturer-verification-start.jpg`, `admin_academic-verifications.jpg` | `academic-profiles/lecturer-verification.service.ts`, `lecturer-approval.policy.ts`, `authorization/capability.service.ts` | `academic_profiles`, `verification_evidence`, `user_capabilities` | TC-WF04 Pending (not executed); TC-F12-05 Pending; `position-verification.lifecycle.test.ts`, `admin-lecturer-verification-gate.persistence.test.ts` |
| PayOS | FR-32..33 | `user_credits-usage.jpg` | `credits/credit.service.ts`, `payos.service.ts` | `payment_orders`, `credit_transactions` | TC-WF05 **Passed** (RUN-18); TC-F13-04 Pending; `payos.service.test.ts` |

Test totals for slide 21 (workbook v2.8): 139 cases, 129 passed, 1 failed (TC-F07-05, DFID-02), 9 pending; E2E workflows 2 of 5 passed (TC-WF01, TC-WF05).

---

## 5. Secondary workflows (one line each, appendix or slide 06)

Literature search (`user_literature-search.jpg`, 166,535 papers on production), trends, LumiGap Agent (`user_home-agent.jpg`), projects and screening, AI paper review and format check, forum and communities, mentoring, admin user management (`admin_users.jpg`: 15 users, 15 active, 1 e-mail unverified on 07/12/2026).

---

## 6. Code vs production mismatches found

| # | Finding | Evidence | Impact on the defence |
|---|---|---|---|
| M1 | **`GAP_VALIDATION` grant changed on main 63a7ea51 (07/12, commit b2afb6e7).** On 6bc02862 no code granted it. Since 63a7ea51 `policyCapabilities()` grants it to every verified lecturer; other users (admins included) need a manual grant row. Production on 07/12 still showed "This page is for verified experts with research-gap validation rights." for the admin account (not a lecturer). | `identity/identity-foundation.rules.ts` (`policyCapabilities`), `authorization/capability.service.ts` (`assertGapValidation`), `user_gap-validation-queue-noright.jpg` | WF-02 steps 5–6 can be demoed with two verified lecturer accounts that have no link to the gap's project, production runs 63a7ea51 since 07/12/2026 (confirmed by Verity), so this works now: on 07/12/2026 a newly verified lecturer account saw the queue with 1 gap waiting (`lecturer_gap-validation-queue.jpg`); the admin account is refused because admins need a manual grant. |
| M2 | `/submissions` and `/reviews` are not in the sidebar (`nav-config.ts`); they are reached from projects, the manuscript editor and the academic support page. | `web/src/components/layout/app-shell/nav-config.ts`, `user_nav-menu.jpg` | Demo script must open WF-03 from a project, or by URL. |
| M3 | The report draft on production still holds a test question ("qzxv blorptang…") from RUN-18 DS-01b. | `user_reports-new.jpg` | Retake that screen with a clean question before it goes into a slide. |
| M4 | Corpus counts differ: search shows 166,535 papers, the gap detail says "Counted over 166,519 corpus papers". | `user_literature-search.jpg`, `user_research-gap-detail.jpg` | Use one figure on slides and say it is the count on 07/12/2026. [CHƯA RÕ] which query each uses. |
| M5 | The account used for screenshots has academic role Lecturer but the position is not verified, so the lecturer workspace and review flows are not visible. | `user_lecturer-verification-start.jpg` | [CẦN SỐ LIỆU: screens as a verified lecturer and as a student author]. |

Screens captured (17): see `docs/defence/screens/`. The avatar menu was not saved because it shows a personal e-mail address.

---

## 7. Questions for approval (stop point 1)

- **Q-A** The template has 3 demo slots (slides 18–20). Keep 4 core workflows as in Reports 1 and 3 and demo WF-01..WF-03 live (WF-04 shown as the precondition step of WF-03), or reduce to 3 core workflows?
- **Q-B** For WF-02, demo only steps 1–5 on production (because of M1), or ask the team to grant `GAP_VALIDATION` to a demo expert account first?
- **Q-C** Please sign in as a verified lecturer, and then as a student author, so that the WF-03 and WF-04 screens can be captured.
- **Q-D** Where is `attachment.txt` (the "Trước buổi bảo vệ" checklist and demo rules)?
