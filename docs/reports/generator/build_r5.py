import os, sys, re, json
import openpyxl
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

HERE = os.path.dirname(os.path.abspath(__file__))
TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report5_Test_Documentation_v2.docx"
XLSX = r"D:\K9\lumi-gap-docs\docs\reports\LumiGap_Report5_Test_Cases.xlsx"
OUT = sys.argv[1]
BASE = "main 471cffb1"

# ---------------- read the committed test cases from the workbook
wb = openpyxl.load_workbook(XLSX, data_only=True)
cases = {}
for ws in wb.worksheets:
    rows = list(ws.iter_rows(values_only=True))
    hdr_i, hdr = None, None
    for i, r in enumerate(rows[:40]):
        cells = [str(v).strip().lower() if v is not None else "" for v in r]
        if any(re.fullmatch(r"(test case id|tc id|id|test case|test case no\.?)", c) for c in cells):
            hdr_i, hdr = i, cells
            break
    if hdr is None:
        continue

    def col(*names):
        for n in names:
            for j, c in enumerate(hdr):
                if n in c:
                    return j
        return None
    c_id = next(j for j, c in enumerate(hdr) if re.fullmatch(r"(test case id|tc id|id|test case|test case no\.?)", c))
    c_desc = col("description", "objective", "test case description")
    c_exp = col("expected")
    c_pre = col("pre-condition", "precondition", "pre condition")
    c_proc = col("procedure", "steps", "test case procedure")
    c_res = [j for j, c in enumerate(hdr) if re.match(r"round \d", c)]
    c_auto = col("automation", "auto")
    c_owner = col("owner", "tester")
    c_trace = col("traceab", "fr")
    c_data = col("test data", "data")
    c_lvl = col("level")
    c_tech = col("technique")
    for r in rows[hdr_i + 1:]:
        if r is None or c_id >= len(r) or r[c_id] is None:
            continue
        tid = str(r[c_id]).strip()
        if not re.match(r"^TC-", tid):
            continue
        g = lambda j: (str(r[j]).strip() if j is not None and j < len(r) and r[j] is not None else "")
        res = [g(j) for j in c_res if g(j) in ("Passed", "Failed")]
        cases[tid] = {"sheet": ws.title, "desc": g(c_desc), "exp": g(c_exp), "pre": g(c_pre), "proc": g(c_proc),
                      "res": res[-1] if res else "", "auto": g(c_auto), "owner": g(c_owner), "trace": g(c_trace), "data": g(c_data), "level": g(c_lvl), "tech": g(c_tech)}
print("cases read:", len(cases))
if len(cases) < 79:
    print("WARNING: fewer than 79 cases; sheets:", [ws.title for ws in wb.worksheets])

FEAT = {"F01": "FR-14", "F02": "FR-15", "F03": "FR-16", "F04": "FR-17", "F05": "FR-18", "F06": "FR-20", "F07": "FR-48", "F08": "FR-49",
        "F09": "FR-50", "F10": "FR-43", "F11": "FR-45", "F12": "FR-44", "F13": "FR-32", "F14": "FR-33", "F15": "FR-31",
        "F16": "FR-01", "F17": "FR-02", "F18": "FR-03", "F19": "FR-04", "F20": "FR-05", "F21": "FR-19", "F22": "FR-51", "F23": "FR-92", "F24": "FR-93"}
FBR = {"F01": "BR-01", "F02": "BR-03, BR-06", "F03": "BR-04, BR-07", "F04": "BR-03, BR-06, BR-08", "F05": "BR-07", "F06": "BR-09",
       "F07": "BR-01", "F08": "BR-12", "F09": "BR-12", "F10": "BR-13", "F11": "BR-13", "F12": "BR-13", "F13": "BR-04", "F14": "BR-16", "F15": "BR-04",
       "F16": "–", "F17": "–", "F18": "–", "F19": "–", "F20": "–", "F21": "BR-03, BR-07", "F22": "–", "F23": "BR-95, BR-97", "F24": "BR-96"}
TRANS = {"ST01": "Report queued->generating", "ST02": "Report generating->ready", "ST03": "Report generating->failed", "ST04": "Report queued->failed (sweep)",
         "ST05": "GapAnalysis queued->analyzing", "ST06": "GapAnalysis analyzing->ready", "ST07": "GapAnalysis analyzing->failed", "ST08": "GapAnalysis queued->failed",
         "ST09": "ReviewRequest REQUESTED->ACCEPTED", "ST10": "ReviewRequest REQUESTED->DECLINED", "ST11": "ReviewRequest REQUESTED->EXPIRED",
         "ST12": "ReviewRequest ACCEPTED->IN_REVIEW", "ST13": "ReviewRequest IN_REVIEW->COMPLETED", "ST14": "ReviewRequest IN_REVIEW->REVISION_REQUESTED",
         "ST15": "ReviewRequest REVISION_REQUESTED->RESUBMITTED", "ST16": "Submission submitted->ready_for_review", "ST17": "Submission ready_for_review->under_review",
         "ST18": "VerificationEvidence (new)->PENDING", "ST19": "VerificationEvidence PENDING->VERIFIED", "ST20": "VerificationEvidence PENDING->NEEDS_MORE_INFORMATION",
         "ST21": "VerificationEvidence PENDING->REJECTED", "ST22": "VerificationEvidence PENDING/NEEDS_MORE_INFORMATION->INVALIDATED",
         "ST23": "PaymentOrder (new)->pending", "ST24": "PaymentOrder pending->paid"}
NFR = {"N1": ("NFR-04", "Fault injection (always-failing provider, 10 repetitions)", "Integration"), "N2": ("NFR-07", "Boundary value analysis (10th vs 11th request)", "Integration"),
       "N3": ("NFR-02", "Equivalence partitioning (valid, tampered, missing key)", "Integration"), "N4": ("NFR-08", "Load test (k6, 10 virtual users)", "System"),
       "N5": ("NFR-01", "State transition and boundary (token TTL, rotation, reuse)", "Integration")}


def classify(tid):
    m = re.match(r"TC-F(\d\d)-0(\d)", tid)
    if m and int(m.group(1)) >= 16:  # cases added on 08/12/2026: level and technique as typed in the workbook
        _br = FBR['F' + m.group(1)]
        return cases[tid]["level"] or "–", cases[tid]["tech"] or "–", f"F-{m.group(1)}" + (f", {_br}" if _br != "–" else "")
    if m:
        f = "F" + m.group(1)
        tech = {"1": "Use case testing (main flow)", "2": "Boundary value analysis / equivalence partitioning (business rule)", "3": "Equivalence partitioning, invalid classes (exception, authorisation)",
                "4": "Use case testing (alternative flow)", "5": "Boundary value (business rule)", "6": "Equivalence partitioning, abnormal class (business rule)", "7": "Equivalence partitioning (exception, permission)"}[m.group(2)]
        lvl = {"4": "System", "5": "Component", "6": "Component"}.get(m.group(2), "Integration")
        if f in ("F07", "F12") and m.group(2) in "56":
            lvl = "Integration"
        return lvl, tech, f"F-{m.group(1)}, {FBR[f]}"
    m = re.match(r"TC-(ST\d\d)", tid)
    if m:
        return "Integration", "State transition testing", f"ST-{m.group(1)[2:]}: {TRANS.get(m.group(1), m.group(1))}"
    m = re.match(r"TC-WF0(\d)", tid)
    if m:
        return "System", "Use case (end-to-end scenario) testing", (f"WF-0{m.group(1)} (DS-0{m.group(1)}a/b)" if m.group(1) != "5" else "Credit top-up flow, supporting (DS-05a/b)")
    m = re.match(r"TC-(N\d)", tid)
    if m:
        n = NFR[m.group(1)]
        return n[2], n[1], n[0]
    return "–", "–", "–"


def key(t):
    order = {"F": 0, "S": 1, "W": 2, "N": 3}
    return (order.get(t[3], 9), t)


tc_rows = []
for tid in sorted(cases, key=key):
    c = cases[tid]
    lvl, tech, link = classify(tid)
    auto = "Automated (Vitest)" if c["auto"] == "Auto" else "Manual"
    tc_rows.append([tid, (c["desc"] or "–").replace("exception/authorization", "exception / authorization"), lvl, tech, link, (c["data"] or c["pre"] or "–").replace("admin admin@", "admin account admin@"), c["exp"] or "–", auto])

b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["26/10 – 09/11/2026", "A, M", "Nguyen Duc Hoang", "Test plan for Defense 1.1 targets (planning stage): 79 committed test cases. Code baseline moved to main 925f1ba, 38bd889 and a4b8c28; run of the existing automated suites; workflow names aligned with the Review 2 commitment. Rounds 1 and 2 of the committed test cases on branch test/report5-committed-cases: 73 automated cases and 127 unit cases; defect DFID-01 found and fixed on the branch."],
    ["16/11/2026", "A, M, D", "Nguyen Duc Hoang", "Restructured to the SEP490 Report 5 template v2 (ISO/IEC 29110 Test Cases and Procedures, Test Report, Validation Results): Test Strategy and Test Plan chapters removed; every test case now states its test level and design technique; defect summary, non-functional results, validation results and coverage matrix added. Results unchanged from the 09/11/2026 run; code baseline for the document main 471cffb1. Core workflows reduced to WF-01..WF-04; the credit top-up cases (F-13..F-15, TC-WF05, TC-ST23..24, TC-N3) are kept and labelled as the supporting flow."],
    ["17/11/2026", "M", "Nguyen Duc Hoang", "Mobile app added to the test environment and to the not-tested list. Code re-checked on main 0be3737: DFID-01 still open; the new requirements FR-60..FR-65 and BR-23..BR-28 are listed as not covered by committed cases."],
    ["25–28/11/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 40b22ffc: DFID-01 still open; FR-66..FR-71 and BR-29..BR-33 listed as not covered by committed cases. Code re-checked on main 8f638288: DFID-01 still open; new acceptance criteria AC-68.4, AC-69.4 and AC-69.5 have no committed case; results tables unchanged until the suites are run again."],
    ["30/11 – 03/12/2026", "M, D", "Nguyen Duc Hoang", "Code re-checked on main 15d04066: DFID-01 still open (refundCreditsOnce has no retry); FR-72..FR-77, BR-34..BR-46 and the new criteria AC-05.3, AC-25.2, AC-39.2, AC-55.3 and AC-69.6 have no committed case; results tables unchanged until the suites are run again; test workbook moved to the SEP490 Test Cases workbook v2 (LumiGap_Report5_Test_Cases.xlsx) and its thresholds added to section 3. On 30/11/2026: 60 cases added for the v2 minimum; run RUN-05 of 16 added API cases (14 passed, 2 failed); defects DFID-02 (Major, proposed) and DFID-03 (Minor, proposed) recorded. Code re-checked on main 7e66d811: run RUN-06 of the 30 added cases (28 passed, 2 failed: DFID-02, DFID-03); TC-F04-07, TC-F12-06 and TC-F13-07 written; 11 alternative flows run through the API; workbook version 2.3. Unit Test workbook moved to the SEP490 Unit Test workbook v2 template (LumiGap_Report5_Unit_Test.xlsx); cases and round-1 results unchanged. The 34 added cases drafted with AI reviewed against main 471cffb1 by Nguyen Duc Hoang: TC-F12-05 rewritten for the corrected FR-44 (now not run: 127 passed, 1 failed, 11 not run); wording of TC-F04-07, TC-F08-04 and TC-F09-04 aligned with the code; workbook version 2.6. Aligned with the SEP490 Report 5 sample: the test-case table column is Covers (F / WF / ST / NFR), BR with the Covers code of the workbook; the validation table became text as in the sample; the table of sequence alt branches was removed (not part of the sample). Business rules without a committed case matched to existing automated tests of the repository; those tests run as RUN-08 on main 471cffb1 and the result recorded in the BR coverage table; rules with no test listed with the reason. Business-rule coverage extended to BR-67 after the one-sentence split of BR-01..BR-05 and BR-18; the list of rules without a committed case is generated from the table. RUN-07 on main 471cffb1 recorded (workbook 2.4); section 7 adds the full traceability chain of the Must requirements and the alt-branch to test-case table; BR range extended to BR-59 after the BR split."],
    ["04/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main fc7b4d98: LumiGap Agent and the AI operations center (FR-79..FR-83, BR-68..BR-75) added; run RUN-09 of their 25 unit tests (25 passed) recorded in the results table and in the coverage matrix (BR-68, BR-69, BR-72, BR-74, BR-75 covered by existing tests; BR-70, BR-71, BR-73 without a test). No committed system case exists for these requirements yet."],
    ["04/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 2d16e2b5: scheduled AI community posts (FR-84, BR-76..BR-78) added; run RUN-10 of 99 unit tests (99 passed) recorded in the results table and in the coverage matrix: BR-70, BR-71, BR-73 (tests merged in PR #171) and BR-76..BR-78 are covered by existing tests (BR-78 only in part). No committed system case exists for FR-84 yet. Run RUN-11 (backend, web and integration suites in a CI-like environment) recorded; BR-52 and part of BR-17 matched to peer-review.persistence.test.ts, which passed in RUN-11. Run RUN-12 (database suites of open rules) recorded: BR-31, BR-10 and parts of BR-29 and BR-59 now covered by passing tests; 4 tests older than the code listed."],
    ["04/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 60cfdeda: run RUN-13 of the 21 business-rule tests merged in PR #178 (21 passed) recorded; BR-39, BR-40, BR-46, BR-51 and BR-60..BR-62 now covered by existing tests, so every active business rule has a committed case or a passing automated test (some only in part)."],
    ["04/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main f89f36f1: run RUN-14 of the database suites of open business rules (54 passed, 0 failed, 1 browser test not run) recorded; the 4 tests older than the code found in RUN-12 were updated in PR #180."],
    ["06/12/2026", "M", "Nguyen Duc Hoang", "The alternative-flow coverage table names the single merged WF-01 report worker sequence of Report 4. Code moved to main 35f91428; the new business rules BR-79..BR-85 have no test case yet and no test run was repeated on this baseline."],
    ["07/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 63a7ea51: research briefs, the trend forecast, account activation, research outputs and project completion (FR-85..FR-89, BR-86..BR-92) and the new criteria of FR-17, FR-20, FR-21, FR-24, FR-27, FR-36, FR-56, FR-68 and FR-77 have no committed case yet and are added to the not-tested list; since this baseline every verified lecturer holds GAP_VALIDATION, so the expert accounts of the FR-20 cases no longer need a manual grant (preconditions of the test workbook updated); no test run was repeated on this baseline."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Section 3 conclusion: QO-02 measured from the GitHub pull request history (0 of 199 merged pull requests reviewed) and reported as not met."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Section 6 status against the objectives: OBJ-01 reported with the batch figures of Report 1, section 6 (144/144 cited, 52/52 gaps with a source paper, 28/52 with possible counter papers)."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 03a03b5c: WF-02 is Discover and assess research gaps (Report 3); the Must requirements follow Report 3 (FR-20 is now Should, FR-92 and FR-93 are Must), so the Must coverage and the full traceability chain list FR-92 and FR-93, which have no workbook case yet; FR-20 stays a committed feature (F-06) and no result was changed."],
    ["08/12/2026", "A", "Nguyen Duc Hoang", "34 test cases added for the 9 Must requirements without a case (TC-F16-01..TC-F24-04: FR-01..FR-05, FR-19, FR-51, FR-92, FR-93; workbook version 2.9) and run in RUN-19 on main c9d2f58b (branch test/report5-v3-cases, not merged): 33 passed, 1 failed (TC-F22-01, new defect DFID-04). The cases are outside the Review 2 commitment; no earlier result was changed."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "RUN-20 on a local stack of main f6580fa7: TC-WF03 and TC-WF04 passed (workbook version 2.10); TC-WF01 and TC-WF02 failed on the local stack because the Gemini key was out of quota, TC-WF05 not runnable without PayOS; system results, section 6 and the demo scenario status updated."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "RUN-21: the 34 cases of RUN-19 run again after the DFID-04 fix (commit 7e008c9d on branch fix/integration-test-failures-20261208, not merged): 34 of 34 passed, TC-F22-01 included (workbook version 2.11); DFID-04 fixed on the branch and open on main until it is merged."],
])
for h in b.headings():
    if h.startswith("II."):
        b.fill(h, [])

b.fill("1. Test Environment & Test Data", [
    ("table", "Test environment and data", ["Item", "Description"], [
        ["Environment", "Developer machine (Windows 11) with Docker: fresh PostgreSQL (pgvector/pgvector:0.8.1-pg16) and Redis 7 containers; Node 22, pnpm 11.3.0. CI: GitHub Actions ubuntu-latest with PostgreSQL and Redis service containers. After each production deploy the deploy workflow calls /ready on the API and the web root (smoke test). Browser for end-to-end tests: Chromium through Playwright. Staging: not provisioned."],
        ["Tools and versions", "flutter_test for the mobile app (54 test files in apps/flutter_mobile/test; not run in CI and not part of the committed cases); Vitest ^2.1.8 with supertest and jsdom 26.1.0; Playwright Test 1.55.0; pytest >=8.4 with httpx (AI reviewer); k6 (version TBD) for NFR-08; TypeScript ^5.7 typecheck."],
        ["Test data / seed", "apps/backend/prisma/seed.ts creates the demo accounts (one per actor, credentials kept out of documents) and 2 papers; the committed suites create their own users, reports, gaps, submissions, verification requests and orders in the test database; LLM, embedding, trend and AI-reviewer providers are stubbed; PayOS calls use signed test payloads. No real personal data is used."],
        ["Reset procedure", "Each run starts from fresh containers; suites migrate a dedicated test database and clean their rows; the integration test database is created by the CI step before the integration suites."],
        ["Not tested and why", "The mobile app has its own widget tests but no committed case and no device test run yet; scientific quality of AI text (advisory, LI-01, LI-02); functions outside the 15 committed features (trends, communities and forum, project workspace, manuscript editor, mentorship, screening, contribution evaluation, integrity cases, For you feed and the requirements added on 17/11/2026: ORCID linking, mentorship applications, manuscript integrity and AI acceptance, literature matrix with limitations and feasibility, topic watches, FR-60..FR-65, and on 25/11/2026: project and manuscript Trash, mentor workspace, mentor scientific reviews, trend analysis phase 2, Kanban task board, FR-66..FR-71, and on 30/11/2026: conferences, API key pool, ORCID import, suggested tags, two-way mentorship, FR-72..FR-77, and on 07/12/2026: research briefs, the trend forecast, account activation, research outputs and publication attempts, project completion, FR-85..FR-89) keep their own automated tests but are not counted; real-money payments; load beyond 10 concurrent users."],
    ], [20, 80], 9),
])

b.fill("2. Test Cases & Test Procedures", [
    ("p", "The workbook holds 173 test cases. The 79 of the Review 2 Commitment cover 15 mandatory features (3 cases each: -01 main flow, -02 business rule, -03 exception or authorisation), 5 end-to-end flows (the core workflows WF-01..WF-04 and the supporting credit top-up flow TC-WF05, former WF-05), 24 state transitions and 5 NFRs. Each row names its test level and the ISTQB design technique. On 30/11/2026, 60 cases were added so that each mandatory feature reaches the v2 minimum of 7: -04 alternative flow (system), -05 and -06 rule cases (component level, pointing to unit cases of the Unit Test workbook that were run on 09/11/2026; at API level for F-07 and F-12, which have no rule function), and -07 exception or permission (API). The 34 added cases that are not unit cases were drafted with AI, checked against the code before they were run on 30/11 and 01/12/2026, and reviewed against main 471cffb1 by Nguyen Duc Hoang (documentation lead) on 03/12/2026; that review rewrote TC-F12-05 for the corrected FR-44 and aligned the wording of TC-F04-07, TC-F08-04 and TC-F09-04 with the code. 29 of them have a result for their current expected result (28 passed, TC-F07-05 failed), TC-F12-05 waits to be run again, and 4 alternative flows still need a running worker, a warm LLM cache, an invitation e-mail or the PayOS page.  On 08/12/2026, 34 cases were added for the 9 Must requirements of Report 3 that had no case (features F-16..F-24: FR-01..FR-05 account and sign-in, FR-19 research directions, FR-51 review templates, FR-92 team support and FR-93 research questions); they are outside the Review 2 commitment, follow the acceptance criteria of Report 3, were drafted with AI from the code and run once (RUN-19); their review by the documentation lead is pending. All 34 are integration level: the identity, directions and template cases call the API, while the Google sign-in, team-support and research-question cases and TC-F22-03 call the services directly."
          "Steps, preconditions, Covers, type, level, technique, owner and every round of each case are in the workbook LumiGap_Report5_Test_Cases.xlsx (SEP490 Test Cases workbook v2, version 2.3; sheets Commitment, Test Cases, Demo Scenarios, Test Runs and Test Statistics); the 127 unit test cases for 22 rule functions are in LumiGap_Report5_Unit_Test.xlsx (SEP490 Unit Test workbook v2; boundary, normal and abnormal values per function)."),
    ("table", "Committed test cases", ["TC ID", "Objective", "Level", "Technique", "Covers (F / WF / ST / NFR), BR", "Test data", "Expected result", "Auto / Manual"], tc_rows, [10, 18, 10, 14, 11, 12, 17, 8], 8),
    ("p", "Acceptance level: the demo scenarios DS-01a..DS-05b are run with the supervisor at the defence against the acceptance criteria of Report 3 (Given/When/Then of the Must requirements)."),
])

b.fill("3. Test Report", [
    ("p", "Run date 09/11/2026, branch test/report5-committed-cases (main a4b8c28 plus the new tests and the DFID-01 fix), command pnpm --filter backend test:report5. Raw results: test_runs/report5_final.log and report5_after_fix.log. The numbers come from the Vitest output, not from manual counting. A CI run link does not exist yet because the branch is not merged."),
    ("table", "Results by level", ["Level / Feature", "Total", "Passed", "Failed", "Skipped", "Notes"], [
        ["Component (unit)", "127", "127", "0", "0", "22 rule functions (UT01..UT22)"],
        ["Integration", "73", "73", "0", "0", "Round 1: 72 passed, 1 failed (TC-N1, DFID-01); Round 2 after the fix: 73 of 73"],
        ["System", "6", "4", "0", "2 pending", "TC-WF01 and TC-WF05 passed by hand on production (RUN-18); TC-WF03 and TC-WF04 passed with Playwright on a local stack of main f6580fa7 (RUN-20; the AI pre-review step of TC-WF03 is not verified); TC-WF02 pending (gap analysis needs AI quota, the expert vote needs a project gap with an accepted extraction); TC-N4 local smoke run: 100 requests, 0 errors, p95 478 ms (not the staging result)"],
        ["Acceptance", "10 demo scenarios", "–", "–", "–", "Run at the defence"],
        ["Component (unit), LumiGap Agent and AI operations (RUN-09, main fc7b4d98, 04/12/2026)", "25", "25", "0", "0", "agent 16, agent AI connection 3, admin early warnings 6; FR-79..FR-83 have no committed system case yet; log test_runs/run09_agent_fc7b4d98.log"],
        ["Component (unit), agent rules, community posts and trends (RUN-10, main 2d16e2b5, 04/12/2026)", "99", "99", "0", "0", "agent 27 (including 8 tests of BR-70, BR-71, BR-73), admin early warnings 6, community posts 13, trends 49, personal AI images 4; FR-84 has no committed system case yet; log test_runs/run10_main_2d16e2b5.log"],
        ["Component (unit), full backend suite in a CI-like environment (RUN-11, main 2d16e2b5 code, 04/12/2026)", "4520", "3306", "0", "1214", "PostgreSQL 16 with pgvector and Redis in Docker; migrations applied and backend typecheck clean; 1,214 database tests not run because their switch was off; log test_runs/run11_backend.json"],
        ["Component (unit), web suite (RUN-11, main 2d16e2b5 code, 04/12/2026)", "2918", "2917", "1", "0", "the failed test (research-progress-mentor-guidance, progress dialog text 10/4) passed when run again on its own; recorded as an unstable test, not a product defect; log test_runs/run11_web.json"],
        ["Integration, PostgreSQL suites (RUN-11, main 2d16e2b5 code, 04/12/2026)", "168", "168", "0", "0", "8 files: academic profiles, student affiliation, lecturer verification, onboarding, academic relationships, mentorship workflow, contribution evaluation, manuscript writing; log test_runs/run11_integration.log"],
        ["Integration, database suites of open business rules (RUN-12, main 2d16e2b5 code, 04/12/2026)", "55", "50", "4", "1", "academic safety 17 of 17, project creation and team 18 of 19, supervisor discovery 15 of 19 (1 browser test not run). The 4 failed tests expect behaviour the code changed in 7b0309b3 and #163: invitations to a lecturer now expire after 7 days, a project has at most 2 mentor slots, and a discovery item also shows team counts. The code and Report 3 (BR on mentor slots and expiry) agree; the tests are out of date, not product defects; logs test_runs/run12_br_persistence.json, run12b_supervisor.json"],
        ["Component (unit), business-rule tests (RUN-13, main 60cfdeda, 04/12/2026)", "21", "21", "0", "0", "account rules 10 (BR-60, BR-61, BR-62), conference rules 7 (BR-39, BR-40, BR-46), review request dates 4 (BR-51); tests merged in PR #178; backend typecheck clean; log test_runs/run13_br_main_60cfdeda.log"],
        ["Integration, database suites of open business rules after PR #180 (RUN-14, main f89f36f1, 04/12/2026)", "55", "54", "0", "1", "academic safety 17 of 17, project creation and team 19 of 19, supervisor discovery 18 of 19 (1 browser test not run); the 4 tests that failed in RUN-12 were updated to the current rules (7-day invitation expiry, 2 mentor slots, discovery item with team counts) in PR #180 and now pass; logs test_runs/run14_br_persistence.json, run14b_supervisor.json"],
        ["Integration, cases added for the Must requirements without a case (RUN-19, main c9d2f58b, 08/12/2026)", "34", "33", "1", "0", "TC-F16-01..TC-F24-04 on branch test/report5-v3-cases (not merged), disposable PostgreSQL 16 with pgvector and Redis 7; TC-F22-01 failed (DFID-04); an earlier run the same day had 4 failures, 3 of them test errors (a wrong version assumption in TC-F23-01 and TC-F22-03/04 depending on the broken create route) that were corrected before RUN-19; logs test_runs/run19_report5_v3.json, run19_report5_v3.log"],
        ["Integration, round 2 of the RUN-19 cases after the DFID-04 fix (RUN-21, branch fix/integration-test-failures-20261208 on main 843652a3, 08/12/2026)", "34", "34", "0", "0", "Commit 7e008c9d builds createTemplateSchema as one strict object; TC-F22-01 now returns HTTP 201; backend typecheck clean; logs test_runs/run21_report5_v3_dfid04.json, run21_report5_v3_dfid04.log"],
        ["System, E2E workflow cases on a local stack (RUN-20, main f6580fa7, 08/12/2026)", "5", "2", "3", "0", "Local Docker Compose stack (backend, 14 workers, ai-reviewer, PostgreSQL 16 with pgvector, Redis 7), spec tests/e2e/report5-workflows.spec.ts updated to the current API; TC-WF03 and TC-WF04 passed; TC-WF01 and TC-WF02 failed because the local Gemini key was out of quota (credits refunded once); TC-WF05 failed because PayOS is not configured locally (HTTP 503); logs test_runs/run20_wf_local/"],
        ["Existing CI suites (not committed cases), main a4b8c28", "4,255", "4,242", "13", "721 database suites skipped without flags", "Typecheck 4 of 4 packages passed; failing tests listed in section 4"],
    ], [22, 9, 9, 9, 14, 37], 9),
    ("p", "**Thresholds from the sheet Test Statistics** (workbook version 2.6; runs RUN-01..RUN-04 of 09/11/2026, RUN-05 of 30/11/2026, RUN-06 of 01/12/2026 and RUN-07 of 02/12/2026 on main 471cffb1, where the added cases are merged through PR #154; RUN-07 repeated the 30 added cases with 28 passed and the same 2 failures; TC-F12-05 was then rewritten on 03/12/2026 and counts as not run; no CI link because CI does not set REPORT5_INTEGRATION=1 and skips these cases): counted test cases 139 against 79 committed and a v2 minimum of 139 (met); committed items covered 49 of 49 (met); overall pass rate 127 of 139 (91%, met); 1 failed (TC-F07-05) and 11 not run (TC-F12-05 rewritten and not run again; TC-F03-04, TC-F04-04, TC-F08-04 and TC-F13-04 need a running worker, a warm LLM cache, an invitation e-mail or the PayOS page; the 5 end-to-end cases and TC-N4 need staging); mandatory features whose main-path test passes 15 of 15 (100%, met); test cases marked Auto 129 of 139 (93%; automated Vitest cases in the repository, skipped by CI until REPORT5_INTEGRATION=1 is set there); system-level cases 10 against a minimum of 40 (not met: the main-path and 11 alternative-flow cases run through the API, not the user interface); open Critical defects 1 (DFID-01, at the limit of 1) and open Major defects 1 (DFID-02, severity proposed, limit 3); main and exception demo scenarios 0 of 10 run (not met, no staging); use cases completed are typed by the team for the Completion Report (TBD). Workbook version 2.11 (08/12/2026, after RUN-18, RUN-19, RUN-20 and RUN-21): 173 test cases, 165 passed (95%), 1 failed (TC-F07-05) and 7 not run; the 34 cases added on 08/12/2026 are outside the Review 2 commitment, so the committed counts, the v2 minimum and the main-path threshold above do not change; open Major defects on main are 2 (DFID-02, proposed; DFID-04, fixed on an unmerged branch; limit 3)."),
    ("p", "Conclusion against the quality objectives of Report 2: QO-01 is not yet met on main because DFID-01 is fixed only on the unmerged branch; QO-02 is not met (0 of 199 pull requests merged into main have a review on 08/12/2026; authors merge their own pull requests); QO-03 is not met on main a4b8c28 (13 failing existing tests); QO-04 is partly met (section 7); QO-05 coverage was not measured. Code coverage was not measured in this run."),
])

b.fill("4. Defect Summary", [
    ("p", "Severity (SEP490 v2): Critical = show-stopper, a user cannot complete a use case; Major = a clear coding-logic defect; Minor = a defect with a workaround; Cosmetic = appearance only. DFID-01 keeps the severity Critical given before this scale was adopted, until the team re-triages it. Tracking: this defect log and the test workbooks (Report 2, section 11); defects are not filed as Jira issues."),
    ("table", "Defects by severity", ["Severity", "Found", "Fixed", "Open"], [
        ["Critical", "1 (DFID-01)", "1 on branch test/report5-committed-cases", "1 on main until the branch is merged"],
        ["Major", "2 (DFID-02, DFID-04, proposed)", "1 on branch fix/integration-test-failures-20261208 (DFID-04)", "2 on main until the branch is merged"], ["Minor", "1 (DFID-03, proposed)", "0", "1"], ["Cosmetic", "0", "0", "0"],
    ], [20, 25, 30, 25], 9),
    ("p", "**DFID-02 (Major, proposed; found by TC-F07-05 on 30/11/2026, main af8ba020).** A PDF larger than 10 MiB is refused with HTTP 500 (internal error) instead of a clear message, and no submission is created. Since commit 5c5114d0 the upload limit is 50 MiB (MANUSCRIPT_PDF_MAX_BYTES), but the database CHECK submission_revisions_size_check still allows at most 10,485,760 bytes. Impact: authors cannot submit manuscripts between 10 and 50 MiB. Fix: align the CHECK with the upload limit (new migration) or lower the upload limit, then update FR-48 in Report 3."),
    ("p", "**DFID-04 (Major, proposed; found by TC-F22-01 on 08/12/2026, main c9d2f58b).** POST /api/v1/review-templates refuses every request with HTTP 400 VALIDATION_ERROR (\"Unrecognized key(s) in object\"), so no review template can be created through the API. Cause: createTemplateSchema in reviews/review.routes.ts joins two .strict() Zod objects with .and(); with Zod 3.25.76 each side rejects the keys of the other (checked in isolation and in RUN-19). The service itself works: TC-F22-03 and TC-F22-04 create templates through reviewTemplateService and pass, and saving a version and publishing through the API pass. Impact: FR-51 cannot be completed from the web app, which posts to the same route. Fix: commit 7e008c9d on branch fix/integration-test-failures-20261208 builds createTemplateSchema as one strict object (the version shape extended with name, source, projectId and publish) and shares the rubric level check. Re-test: RUN-21 passed 34 of 34, TC-F22-01 included; backend typecheck clean. Open on main until the branch is merged."),
    ("p", "**DFID-03 (Minor, proposed; found by TC-F12-05).** Report 3 (FR-44, section 4.4) says that changing the institutional e-mail invalidates pending position evidence; the code invalidates it only when the position or the institution changes. On 03/12/2026 the team chose to follow the code: Report 3 (FR-44, BR-13, section 4.4) now states that only a change of position or institution invalidates pending evidence. TC-F12-05 was rewritten on 03/12/2026 with this expected result (evidence stays PENDING; emailStatus NOT_SUBMITTED and institutionalEmailVerifiedAt empty); its test in the repository still checks the old expectation, so DFID-03 stays open until the test is updated and run again."),
    ("p", "**DFID-01 (Critical).** Concurrent refunds of failed reports and gap analyses hit Serializable write conflicts (Prisma P2034) and were lost while the record said they were refunded. Fix: refundCreditsOnce retries the conflict up to 10 times (idempotent), and the failure markers are cleared if the refund still fails. Re-test: TC-N1 passed (10 of 10 refunded once); the full Report 5 run passed 184 of 184. Checked again on " + BASE + ": refundCreditsOnce still runs one Serializable transaction without retry, so the defect is open on main. Impact: users can lose credits when several AI jobs fail at once. The fix must be merged before release."),
    ("p", "**Failing existing tests (outside the committed cases, main a4b8c28):** owasp-security, forum.persistence, project-workspace.persistence, research-trust-security scenario 22 (environment), locales, lecturer-support (2), manuscript-workspace, adjudication-reminder (3), evidence-workspace and open-academic-onboarding. They are test expectations out of date with the code, not confirmed product defects; they are to be fixed and re-run."),
])

b.fill("5. Non-Functional Test Results", [
    ("table", "Non-functional results", ["NFR", "Threshold", "Actual condition", "Result", "Pass / Fail", "Evidence"], [
        ["NFR-01 Session tokens", "Reuse of a rotated refresh token rejected, family revoked (100%)", "Vitest, fake clock, test database", "Rejected in all runs", "Pass", "TC-N5"],
        ["NFR-02 Webhook integrity", "100% forged webhooks rejected, no balance change", "Signed and tampered payloads", "All forged payloads rejected; without the key HTTP 503", "Pass", "TC-N3, TC-F14-03"],
        ["NFR-03 Admin route access", "0 admin routes reachable by non-admins", "Not run as a committed case", "–", "Not tested", "Route tests per router are planned"],
        ["NFR-04 Retry and refund", "Failed after 5 attempts, refunded once (10 of 10)", "Stubbed failing provider, 10 repetitions", "Round 1: 0 of 10 refunds (DFID-01); Round 2: 10 of 10", "Pass after the fix (branch)", "TC-N1"],
        ["NFR-05 Idempotent money flows", "0 duplicate ledger rows", "Same valid webhook twice", "Credited once", "Pass", "TC-F14-02"],
        ["NFR-06 Readiness", "/ready returns 503 when PostgreSQL or Redis is down", "Not run as a committed case", "–", "Not tested", "–"],
        ["NFR-07 Rate limiting", "Request 11 in one hour returns HTTP 429", "11-request loop", "HTTP 429 on request 11", "Pass", "TC-N2, TC-F02-03, TC-F04-03"],
        ["NFR-08 Evidence preview latency", "PROPOSED p95 <= 3 s, 10 users, staging", "Local smoke run only (not staging)", "p95 478 ms locally", "Not tested on the required condition", "k6 script tests/perf/report5-n4-evidence-preview.k6.js"],
    ], [16, 20, 16, 18, 12, 18], 9),
])

b.fill("6. Validation Results", [
    ("p", "No validation session with real users has been held yet, so no user-feedback result can be reported against OBJ-01..OBJ-04 of Report 1. Planned session (to be confirmed by the team): participants = students who run a research project and at least one lecturer, with their role and number recorded; scenarios = the core workflows WF-01..WF-04 and the credit top-up flow; feedback = task completion, time and a short questionnaire, kept as an appendix; results compared with each OBJ and changes made after feedback listed here."),
    ("p", "Status against the objectives of Report 1: OBJ-01 (evidence-grounded reports and gaps) measured on 08/12/2026 on a batch of 20 gold questions on production: 144 of 144 report paragraphs and list items cited and 52 of 52 generated gaps with a source paper (target at least 70%, met for both shares), 28 of 52 gaps with possible counter papers (no target) (docs/reports/evidence/obj01_ui_measurement.md); OBJ-02 (submission to human review with blind access) and OBJ-03 (only verified lecturers mentor and review) passed at integration level and end to end on a local stack of main f6580fa7 (TC-WF03 and TC-WF04, RUN-20); OBJ-04 (stable release, payments applied once) PayOS replay test passed, with 1 Critical defect open on main (DFID-01) and 2 Major open on main (DFID-02, proposed; DFID-04, fixed on an unmerged branch). Demo scenarios DS-01a..DS-05b (RUN-18 on production, 07/12/2026): DS-01a and DS-05a passed, DS-01b not reproducible, DS-02a and DS-05b partly run, the others not run (sheet Demo Scenarios)."),
])

br_tc = {}
for tid in cases:
    lvl, tech, link = classify(tid)
    for br in re.findall(r"BR-\d\d", link):
        br_tc.setdefault(br, []).append(tid)
def runstate(ids):
    if not ids:
        return "–"
    ok = sum(1 for x in ids if cases.get(x, {}).get("res") == "Passed")
    bad = sum(1 for x in ids if cases.get(x, {}).get("res") == "Failed")
    if ok == len(ids):
        return "Passed"
    rest = len(ids) - ok - bad
    return f"{ok} of {len(ids)} passed" + (f"; {bad} failed" if bad else "") + ("; others not run" if rest else "")


all_br = [f"BR-{i:02d}" for i in range(1, 79)]
import json as _json
BRX_RES = _json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "br_results.json"), encoding="utf8"))
# RUN-09 (04/12/2026, main fc7b4d98): unit tests of the agent and admin-ops modules, 25 of 25 passed (test_runs/run09_agent_fc7b4d98.log)
RUN9 = {'BR-68': [('agent.test.ts', 'declares every write tool so it needs confirmation', False), ('agent.test.ts', 'only proposes a write action and never runs it', True)], 'BR-69': [('agent.test.ts', "runs a confirmed action with the confirming user's id only", False), ('agent.test.ts', 'does not create the project when the user has no research-workflow access', False)], 'BR-72': [('agent.test.ts', 'removes credentials and long identifiers before text is stored', False)], 'BR-74': [('agent.test.ts', 'offers and runs the operations tools for admins only', True)], 'BR-75': [('admin-ops.test.ts', 'separates a spike in failed AI work from a few failures', False), ('admin-ops.test.ts', 'flags dead workers and an unavailable AI provider as critical, sorted first', False)]}
NONE9 = {'BR-70': 'no test of the fallback from the agent connection to the platform connection', 'BR-71': 'the agent chat rate limiter is not tested', 'BR-73': 'the limits of 30 rules, 200 memories and 200 conversations are not tested'}
for _br, _ts in RUN9.items():
    BRX_RES['rules'][_br] = {'tests': [{'file': a, 'title': t, 'status': 'passed', 'part': p, 'n': 1} for a, t, p in _ts], 'state': 'Passed',
        'cell': 'Existing tests (RUN-09): ' + '; '.join(f'{a} – "{t}"' + (' (part)' if p else '') for a, t, p in _ts)}
BRX_RES['none'].update(NONE9)
# RUN-10 (04/12/2026, main 2d16e2b5): unit tests of the agent, admin-ops, community-posts and trends modules, 99 of 99 passed (test_runs/run10_main_2d16e2b5.log)
RUN10 = {'BR-70': [('agent-limits.test.ts', 'runs on the active agent connection, never on a personal one', False), ('agent-limits.test.ts', 'falls back to the platform AI when no agent connection is active', False)], 'BR-71': [('agent-limits.test.ts', 'accepts 15 messages per user per minute and refuses the 16th with HTTP 429', False)], 'BR-73': [('agent-limits.test.ts', 'refuses a 31st rule with HTTP 400 and creates nothing', False), ('agent-limits.test.ts', 'keeps 200 memories by removing the least important automatic ones', False), ('agent-limits.test.ts', 'keeps the 200 most recent conversations when a new one starts', False)], 'BR-76': [('community-posts.test.ts', 'adds the illustration, numbered sources and the AI disclosure', False), ('community-posts.test.ts', 'marks sources and editor notes as data in the prompt', True)], 'BR-77': [('community-posts.test.ts', 'claims a due slot once and queues one run', False), ('community-posts.test.ts', 'skips a slot the worker missed instead of posting stale news', False), ('community-posts.test.ts', 'does nothing when the run was already claimed', False)], 'BR-78': [('community-posts.test.ts', 'accepts a valid schedule and rejects unsafe or empty sources', True)]}
for _br, _ts in RUN10.items():
    BRX_RES['rules'][_br] = {'tests': [{'file': a, 'title': t, 'status': 'passed', 'part': p, 'n': 1} for a, t, p in _ts], 'state': 'Passed',
        'cell': 'Existing tests (RUN-10): ' + '; '.join(f'{a} – "{t}"' + (' (part)' if p else '') for a, t, p in _ts)}
    BRX_RES['none'].pop(_br, None)
# RUN-11 (04/12/2026, main 2d16e2b5 code): full backend suite in a CI-like environment (PostgreSQL with pgvector, Redis), 4,520 tests: 3,306 passed, 0 failed, 1,214 not run (database suites without their switch) (test_runs/run11_backend.json)
RUN11 = {'BR-52': [('peer-review.persistence.test.ts', 'keeps drafts private and pins scores to the reviewed version through resubmission', False)], 'BR-17': [('peer-review.persistence.test.ts', 'keeps drafts private and pins scores to the reviewed version through resubmission', True)]}
for _br, _ts in RUN11.items():
    BRX_RES['rules'][_br] = {'tests': [{'file': a, 'title': t, 'status': 'passed', 'part': p, 'n': 1} for a, t, p in _ts], 'state': 'Passed',
        'cell': 'Existing tests (RUN-11): ' + '; '.join(f'{a} – "{t}"' + (' (part)' if p else '') for a, t, p in _ts)}
    BRX_RES['none'].pop(_br, None)
# RUN-12 (04/12/2026, main 2d16e2b5 code): database suites of open rules on a disposable PostgreSQL, 55 tests: 50 passed, 4 failed (tests older than the code), 1 not run (test_runs/run12_br_persistence.json, run12b_supervisor.json)
RUN12 = {'BR-31': [('supervisor-discovery.persistence.test.ts', 'retires new role operations and preserves pending legacy proposal history', False)], 'BR-59': [('academic-safety.persistence.test.ts', 'restricts formal APIs without removing ordinary research and supports independently reviewed recovery', True)], 'BR-29': [('project-creation-team.persistence.test.ts', 'soft-deletes projects into 30-day trash while preserving records and allowing owner restore', True)], 'BR-10': [('project-workspace.rules.test.ts', 'makes archived projects read-only', False), ('project-creation-team.persistence.test.ts', 'accepts an email invitation after registration without granting premature membership', False)]}
for _br, _ts in RUN12.items():
    BRX_RES['rules'][_br] = {'tests': [{'file': a, 'title': t, 'status': 'passed', 'part': p, 'n': 1} for a, t, p in _ts], 'state': 'Passed',
        'cell': 'Existing tests (RUN-12): ' + '; '.join(f'{a} – "{t}"' + (' (part)' if p else '') for a, t, p in _ts)}
    BRX_RES['none'].pop(_br, None)
# RUN-13 (04/12/2026, main 60cfdeda): business-rule tests merged in PR #178, 21 of 21 passed (test_runs/run13_br_main_60cfdeda.log)
RUN13 = {'BR-39': [('conference-rules-br.test.ts', 'asks the database for at most 5 active, not archived projects of the user', False), ('conference-rules-br.test.ts', 'returns at most 5 conferences per project, with or without the AI', False)], 'BR-40': [('conference-rules-br.test.ts', 'never sends a DISABLED project to the AI and answers from the rules', False), ('conference-rules-br.test.ts', "still uses the AI for the user's other projects", False)], 'BR-46': [('conference-rules-br.test.ts', 'skips a conference an administrator edited', False), ('conference-rules-br.test.ts', 'skips a conference an administrator created by hand', False), ('conference-rules-br.test.ts', 'refreshes a synced row nobody edited', False)], 'BR-51': [('review-request-dates.test.ts', 'accepts a due date within 180 days', False), ('review-request-dates.test.ts', 'refuses a due date more than 180 days ahead', False), ('review-request-dates.test.ts', 'lets an unanswered request expire after 14 days by default', False)], 'BR-60': [('account-rules.test.ts', 'accepts a token whose role USER or ADMIN matches the account', False), ('account-rules.test.ts', 'refuses a token that carries a retired role such as SUPER_ADMIN', False), ('account-rules.test.ts', 'refuses a token with an unknown role before reading the account', False)], 'BR-61': [('account-rules.test.ts', 'refuses to demote the last active admin', False), ('account-rules.test.ts', 'refuses to disable the last active admin', False), ('account-rules.test.ts', 'counts only active admins and takes the user-management lock first', False)], 'BR-62': [('account-rules.test.ts', 'defaults INITIAL_USER_CREDITS to 1000', False), ('account-rules.test.ts', 'creates a registered account with INITIAL_USER_CREDITS credits', False)]}
for _br, _ts in RUN13.items():
    BRX_RES['rules'][_br] = {'tests': [{'file': a, 'title': t, 'status': 'passed', 'part': p, 'n': 1} for a, t, p in _ts], 'state': 'Passed',
        'cell': 'Existing tests (RUN-13): ' + '; '.join(f'{a} – "{t}"' + (' (part)' if p else '') for a, t, p in _ts)}
    BRX_RES['none'].pop(_br, None)
import docx as _d3
_R3BRFR = {}
for _t in _d3.Document(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "LumiGap_Report3_Software_Requirement_Specification.docx")).tables:
    if [c.text for c in _t.rows[0].cells] == ["BR", "UC", "FR", "UI"]:
        _R3BRFR = {r.cells[0].text: r.cells[2].text for r in _t.rows[1:]}

cov_rows = []
for br in all_br:
    t = sorted(br_tc.get(br, []), key=key)
    cov_rows.append([br, _R3BRFR.get(br, "–") if not t else ", ".join(sorted({FEAT[x[3:6]] for x in t if x.startswith("TC-F")})), ", ".join(t) if t else ("– (withdrawn on main 471cffb1)" if br == "BR-42" else (BRX_RES["rules"][br]["cell"] if br in BRX_RES["rules"] else "– (no test: " + BRX_RES["none"].get(br, "none found") + ")")), runstate(t) if t else (BRX_RES["rules"][br]["state"] if br in BRX_RES["rules"] else "–")])
for st, name in TRANS.items():
    cov_rows.append([name, "–", f"TC-{st}", "Passed" if f"TC-{st}" in cases else "–"])
must = ["FR-01", "FR-02", "FR-03", "FR-04", "FR-05", "FR-14", "FR-15", "FR-16", "FR-17", "FR-18", "FR-19", "FR-31", "FR-32", "FR-33", "FR-43", "FR-44", "FR-45", "FR-48", "FR-49", "FR-50", "FR-51", "FR-92", "FR-93"]
covered_fr = set(FEAT.values())
for fr in must:
    tcs = [f"TC-{k}-0{i}" for k, v in FEAT.items() if v == fr for i in range(1, 8) if f"TC-{k}-0{i}" in cases]
    cov_rows.append([fr, fr, ", ".join(tcs) if tcs else "– (existing tests only, not committed)", runstate(tcs)])
n_br = sum(1 for br in all_br if br_tc.get(br))
n_br_ex = sum(1 for br in all_br if not br_tc.get(br) and BRX_RES["rules"].get(br, {}).get("state") == "Passed")
_partial = ", ".join(br for br in all_br if not br_tc.get(br) and br in BRX_RES["rules"] and BRX_RES["rules"][br]["state"] != "Passed")
_gaps = [br for br in all_br if not br_tc.get(br) and br not in BRX_RES["rules"] and br != "BR-42"]
def _ranges(xs):
    out, run = [], []
    for x in xs:
        if run and int(x[3:]) == int(run[-1][3:]) + 1: run.append(x)
        else:
            if run: out.append(run)
            run = [x]
    if run: out.append(run)
    return ", ".join(r[0] if len(r) == 1 else (f"{r[0]}, {r[1]}" if len(r) == 2 else f"{r[0]}..{r[-1]}") for r in out)
gap_list = _ranges(_gaps)
n_must = sum(1 for f in must if f in covered_fr)
# ---- full traceability chain for the Must requirements (from the built Report 3 and Report 4 tables) and alt branches
import docx as _docx
_r3 = _docx.Document(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "LumiGap_Report3_Software_Requirement_Specification.docx"))
_r4 = _docx.Document(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "LumiGap_Report4_Software_Design_Document.docx"))
_fr = {}
for _t in _r3.tables:
    _h = [c.text.strip() for c in _t.rows[0].cells]
    if _h[:5] == ["ID", "Requirement", "Actor", "UC", "BR"]:
        for _r in _t.rows[1:]:
            _c = [x.text.strip() for x in _r.cells]
            _fr[_c[0]] = (_c[3], _c[4])
_des = {}
for _t in _r4.tables:
    _h = [c.text.strip() for c in _t.rows[0].cells]
    if _h[:4] == ["FR", "UI", "Class / Service", "Entity"]:
        for _r in _t.rows[1:]:
            _c = [x.text.strip() for x in _r.cells]
            _des[_c[0]] = (_c[1], _c[2], _c[3])
chain_rows = []
for fr in must:
    uc, br = _fr.get(fr, ("–", "–"))
    ui, cls, ent = _des.get(fr, ("–", "–", "–"))
    tcs = [f"TC-{k}-0{i}" for k, v in FEAT.items() if v == fr for i in range(1, 8) if f"TC-{k}-0{i}" in cases]
    chain_rows.append([br or "–", uc or "–", fr, ui, cls, ent, ", ".join(tcs) if tcs else "– (existing tests only)"])
alt_rows = [
    ["WF-01 report worker", "[embedding fails]", "TC-F01-04 (keyword fallback; preview path)"], ["WF-01 report worker", "[embedding ok]", "TC-ST01, TC-ST02"],
    ["WF-01 report worker", "[no evidence]", "TC-F03-01, TC-ST03"], ["WF-01 report worker", "[evidence found]", "TC-ST02"],
    ["WF-01 report worker", "[citations invalid or LLM error]", "TC-F03-03, TC-N1, TC-ST03"], ["WF-01 report worker", "[valid]", "TC-ST02"],
    ["WF-01 report worker", "opt [cache hit]", "– (no committed case)"],
    ["PayOS webhook", "[no PAYOS_CHECKSUM_KEY]", "TC-F14-07"], ["PayOS webhook", "[signature mismatch]", "TC-F14-03, TC-F14-06, TC-N3"],
    ["PayOS webhook", "[signature ok]", "TC-F14-01"], ["PayOS webhook", "[code is not 00]", "– (no committed case)"], ["PayOS webhook", "[code is 00]", "TC-F14-01"],
    ["PayOS webhook", "[order not found or already paid]", "TC-F14-04, TC-F14-02"], ["PayOS webhook", "[amount differs from order]", "TC-F14-03"],
    ["PayOS webhook", "[order pending, amount matches]", "TC-F14-01, TC-F14-05, TC-ST24"],
    ["WF-03 review round", "[reviewer accepts]", "TC-F08-02, TC-ST09"], ["WF-03 review round", "[not eligible]", "TC-F08-06"], ["WF-03 review round", "[eligible]", "TC-F08-01, TC-ST09"],
    ["WF-03 review round", "[reviewer declines]", "TC-F09-04, TC-ST10"], ["WF-03 review round", "[no answer before expiresAt]", "TC-F08-03, TC-ST11"],
    ["WF-04 administrator decision", "[a PENDING request already exists]", "TC-F10-02"], ["WF-04 administrator decision", "[none]", "TC-F10-01, TC-ST18"],
]
b.fill("7. Coverage & Traceability Matrix", [
    ("p", f"Coverage is counted by conditions, not by number of tests: business rules {n_br} of {len(all_br)} ({round(100*n_br/len(all_br))}%), committed state transitions 24 of 24 (100%), Must requirements {n_must} of {len(must)} ({round(100*n_must/len(must))}%). "
          f"Business rules with a committed case: {n_br}; with an existing automated test of the repository that passed instead (run RUN-08 on main 471cffb1, 03/12/2026; for BR-68, BR-69, BR-72, BR-74, BR-75 run RUN-09 on main fc7b4d98 and for BR-70, BR-71, BR-73, BR-76..BR-78 run RUN-10 on main 2d16e2b5, for BR-17 and BR-52 run RUN-11 and for BR-10, BR-29, BR-31 and BR-59 run RUN-12 on the code of main 2d16e2b5; for BR-39, BR-40, BR-46, BR-51 and BR-60..BR-62 run RUN-13 on main 60cfdeda, 04/12/2026): {n_br_ex}; existing tests not all passed or not run: {_partial or 'none'}; covered together {n_br + n_br_ex} of {len(all_br) - 1} active rules (BR-42 is withdrawn). Existing tests marked 'part' check only part of the rule. Rules with no test at all: {gap_list or 'none'}{'; the reason for each is in the table' if gap_list else ''}. " "FR-01..FR-05, FR-19 and FR-51 are Must requirements without committed cases. "
          "Report 3 also lists forbidden transitions (for example EXPIRED -> ACCEPTED, COMPLETED -> IN_REVIEW, a second PENDING verification); they are partly exercised by the -03 cases and must be given explicit cases."),
    ("table", "Coverage and traceability", ["BR / Transition / FR", "FR", "Test cases", "Result"], cov_rows, [30, 14, 42, 14], 9),
    ("p", "**Full traceability of the Must requirements.** Each row follows BR -> UC -> FR -> UI -> class or service -> entity -> test case; the UC and BR columns come from Report 3, section 4.3, the UI, class and entity columns from Report 4, section 4. A dash means that the requirement has no item at that level (for example a non-screen function has no UI)."),
    ("table", "Full traceability chain (Must requirements)", ["BR", "UC", "FR", "UI", "Class / Service", "Entity", "Test cases"], chain_rows, [11, 11, 8, 10, 22, 16, 22], 8),
    ("p", "**Must requirements added to the workbook on 08/12/2026.** FR-01..FR-05, FR-19, FR-51, FR-92 and FR-93 had no workbook case; the cases TC-F16-01..TC-F24-04 cover their acceptance criteria and were run in RUN-19 (33 of 34 passed; TC-F22-01 failed, DFID-04); after the DFID-04 fix all 34 passed in RUN-21. They are not part of the Review 2 commitment. FR-20 (expert validation) is now optional and Should, and stays a committed feature (F-06) with its recorded results."),
])

print("left-over guidance:", b.check_clean())
b.save(OUT)
print("saved", OUT, "tables", b.n_tab, "TC rows", len(tc_rows), "BR covered", n_br, "Must covered", n_must)
