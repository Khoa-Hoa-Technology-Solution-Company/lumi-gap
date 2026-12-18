import os, sys
import docx
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report2_Project_Management_Plan_v2.docx"
OLD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "src", "LumiGap_Report2_Project_ManagementPlan_v2.docx")
OUT = sys.argv[1]
FIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fig")
REPO = "https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap"

# ---- WBS rows from the approved Report 2 baseline (284 MD)
old = docx.Document(OLD)
wbs = []
for t in old.tables:
    if [c.text.strip() for c in t.rows[0].cells][:2] == ["#", "WBS Item"]:
        for r in t.rows[1:]:
            v = [c.text.strip() for c in r.cells]
            if v[0] and not v[0].endswith("00") and v[0] not in ("FE-01", "FE-02", "FE-03", "FE-04", "FE-05", "FE-06", "FE-07", "FE-08", "EX-01") and v[3]:
                v[1] = v[1].replace("Report 7 Implementation: consolidate implementation and deployment evidence", "Report 7 Final Project Report: consolidate the final reports and write the conclusion")
                wbs.append(v)
        break


def wp_of(code):
    c = code
    if c.startswith("P0") or c.startswith("8."):
        return "WP1"
    if c.startswith(("1.", "2.")) or c == "X02":
        return "WP2"
    if c.startswith("6."):
        return "WP3"
    if c.startswith("7."):
        return "WP4"
    if c.startswith(("3.", "4.", "5.")) or c == "X01":
        return "WP5"
    return "WP6"


WPN = {"WP1": "WP1 Platform and operations", "WP2": "WP2 Research discovery and intelligence",
       "WP3": "WP3 Submissions, human review and academic identity", "WP4": "WP4 Account and credits",
       "WP5": "WP5 Projects, community and AI paper support", "WP6": "WP6 Requirements, documentation, verification and coordination"}
OWN = {'P01': 'Hoa', 'P02': 'Thanh', 'P03': 'Thanh', 'P04': 'Hoa', '1.1': 'Khoa', '1.2': 'Khoa', '1.3': 'Khoa', '1.4': 'Khoa', '1.5': 'Khoa', '2.1': 'Khoa', '2.2': 'Khoa', '2.3': 'Khoa', '2.4': 'Khoa', '2.5': 'Khoa', '6.1': 'Hoa', '6.2': 'Hoa', '3.1': 'Thanh', '3.2': 'Thanh', '3.3': 'Thanh', '3.4': 'Thanh', '3.5': 'Thanh', '4.1': 'Thanh', '4.2': 'Thanh', '4.3': 'Thanh', '4.4': 'Thanh', '5.1': 'Anh', '5.2': 'Anh', '5.3': 'Anh', '5.4': 'Anh'}
for v in wbs:
    if v[4] == "TBD" and v[0] in OWN:
        v[4] = OWN[v[0]]
rows, tot = [], {}
for wp in WPN:
    items = [v for v in wbs if wp_of(v[0]) == wp]
    s = sum(int(v[3]) for v in items)
    tot[wp] = s
    for v in items:
        rows.append([WPN[wp], f"{v[0]} {v[1]}", v[3], f"Expert judgement, {v[2].lower()}", v[4]])
grand = sum(tot.values())
assert grand == 284, grand
rows.append(["Total", "", str(grand), "", ""])

b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["23 Sep 2026", "A", "Nguyen Duc Hoang", "Completed Report 2 for LumiGap: WBS, estimation, risks, process, deliverables, responsibilities and configuration management."],
    ["21 Oct – 05 Nov 2026", "M", "Nguyen Duc Hoang", "Review 2 update: WBS coverage note for capabilities found in the code; CI and tool facts checked against the repository. Review 2 date and task owners updated. WBS coverage note updated with the For you feed (main 38bd889)."],
    ["16 Nov 2026", "A, M, D", "Nguyen Duc Hoang", "Restructured to the SEP490 Report 2 template v2 (ISO/IEC 29110 Project Plan): quality objectives QO-01..QO-05, tasks grouped by work package WP1..WP6, iterations with demo goals and a Gantt chart, responsibility matrix, eight risks with signals, verification and validation, AI usage policy, version control strategy and project records. The 284 MD baseline is unchanged. Training plan and communications plan removed (not in the template; meetings are linked in section 11). Iteration 6 goal updated: credit top-up is a supporting flow; core workflows are WF-01..WF-04."],
    ["17 Nov 2026", "M", "Nguyen Duc Hoang", "Mobile app added: tools table, testing tools, the list of capabilities not yet estimated, and a responsibility row (Ho Dinh Anh does the work; review and support as for the web interface)."],
    ["25–28 Nov 2026", "M", "Nguyen Duc Hoang", "Not-yet-estimated capabilities updated for main 40b22ffc. Tools and release rows updated for main 8f638288: deploy workflow to the Azure virtual machine, lumigap.io.vn, daily database backup script."],
    ["30 Nov – 03 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 15d04066: AI-assistant row updated (26 codex branches); plan, schedule and tools unchanged. Section 11: Jira board link added; supervisor meetings are in person without minutes; change requests are recorded in Report 1, section 10, and defects in the Report 5 defect log (no Jira filters). QO-01 is measured on that defect log. Iteration dates set from the commit history: week 1 starts on 07/09/2026 (first commit on main 12/09/2026); commits per iteration added. Capabilities outside the WBS baseline listed as tasks X10-X29 with owners (team decision for the LaTeX editor, GitHub connection and Gap Closure Protocol; commits for the others); estimated afterwards from commit-days (177 MD, outside the 284 MD baseline). Owners for the 29 tasks marked TBD: P01-P04 Le Anh Hoa and Nguyen Dinh Thanh, WP2 tasks Phan Ly Van Khoa, 6.1-6.2 Le Anh Hoa, 3.1-4.4 Nguyen Dinh Thanh, 5.1-5.4 Ho Dinh Anh (team decisions). Section 10 uses the single deliverables list shared with Report 1, section 7. Sections 6 and 8: AI tools declared by each member (ChatGPT, Claude) replace the TBD entries. Responsibility matrix: the leader (Hoa) approves every work item; where Hoa does the work, Hoang or Khoa approves. Aligned with the SEP490 Report 2 sample: the responsibility matrix uses RACI letters; figure captions name the diagram source in the repository."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Tasks X30 LumiGap Agent and X31 AI operations center added, estimated from the commits on main fc7b4d98; total of added tasks 180 MD."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Task X32 scheduled AI community posts added, estimated from the commits on main 2d16e2b5; total of added tasks 181 MD."],
    ["07 Dec 2026", "M", "Nguyen Duc Hoang", "Tasks X33 trend forecast and X34 research briefs added, estimated from the commits on main 63a7ea51; total of added tasks 183 MD."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Checklist review: section 1 restates OBJ-01..OBJ-04 and links each quality objective to them; the TBD on AI assistance in the estimates replaced by the facts of the baseline and the commit-day method; tools table: Python dependencies in requirements.txt, Crossref added; requirement checks name where the checked commit is recorded; branch prefixes kan-, test/ and refactor/ added; tags: only review-2 exists, r4-submitted was not created; mobile release build: none published. QO-02 measured (0 of 199 merged pull requests reviewed, not met); Definition of Done, review rules, AI verification rows and risk R-03 now describe the real practice: the author checks and merges their own pull request; Figure 2 step 5 relabelled Self-check."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Deliverables (section 10): the release tag row says the tag release-1.0 is set on the defence version and is not yet created, as in Report 1."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Release tag release-1.0 created on commit d7850f2e (main, 08/12/2026): the tags paragraph and the deliverables row now name it; r4-submitted and r5-submitted were not created."],
])
b.fill("II. Project Management Plan", [])

b.fill("1. Project Objectives", [
    ("p", "The project objectives come from Report 1, section 6, where their metrics and targets are defined: OBJ-01 reports and research gaps are grounded in corpus evidence; "
          "OBJ-02 a manuscript goes from submission to human review and revision with blind access preserved; OBJ-03 only lecturers with a verified position can mentor and review; "
          "OBJ-04 the release is stable and credit payments are applied exactly once. The quality objectives below are the gates the team tracks itself; each names its data source and the project objective it supports."),
    ("table", "Quality objectives", ["ID", "Quality objective", "Threshold", "Data source", "Supports"], [
        ["QO-01", "No open defect of severity Critical or Major at release", "0 open Critical / Major", "Defect log of Report 5 and the Test Cases workbook, at the release tag", "OBJ-04"],
        ["QO-02", "Every change to main is merged through a reviewed pull request", "100% of merged pull requests have at least one review by a member other than the author", "GitHub pull request history", "OBJ-04"],
        ["QO-03", "The CI pipeline is green on main", "Typecheck, unit tests and academic-verification integration tests pass on every push to main", "GitHub Actions workflow CI (.github/workflows/ci.yml)", "OBJ-04"],
        ["QO-04", "Every business rule and state transition is tested", "Each BR in Report 3 and each allowed or forbidden transition has at least one test case with a recorded result", "Coverage matrix, Report 5 section 7", "OBJ-02, OBJ-03"],
        ["QO-05", "Critical modules are covered by unit tests", "80% branch coverage for the selected critical modules (authorisation, matching, contribution and revision rules)", "Vitest coverage report", "OBJ-02, OBJ-03"],
    ], [8, 29, 29, 22, 12]),
    ("p", "QO-02 measured on 08/12/2026 from the GitHub pull request history: 0 of 199 pull requests merged into main have a review; each author checks and merges their own pull request (section 7). QO-02 is not met (docs/reports/evidence/qo02_pr_review_2026-12-08.md)."),
])

b.fill("2. Tasks & Estimation", [
    ("p", "**Method.** Expert judgement per task in man-days (1 MD = 8 person-hours; two people working one day count as 2 MD), with a complexity rating of Medium or Complex. "
          "Tasks come from the work packages in Report 1, section 8. The baseline totals 284 MD: 182 MD software engineering, 30 MD independent verification, 50 MD requirements and documentation, 12 MD coordination and 10 MD training. "
          "These are planned effort, not time spent."),
    ("p", "**Capacity.** Five members x 12 weeks x 5 working days = 300 MD (60 MD per member), assuming 8 project hours per day; unallocated contingency is 16 MD (5.3%). "
          "The team records actual weekly availability and re-forecasts if the assumption is not met. The 284 MD baseline (23/09/2026) has no separate allowance for AI coding assistance. The tasks added after the baseline (Table 4) are estimated from commit-days, so the work done with AI assistants is already counted in them."),
    ("table", "Effort by work package", ["Work package", "Estimate (MD)"], [[WPN[k], str(v)] for k, v in tot.items()] + [["Total", str(grand)]], [75, 25]),
    ("table", "Tasks and estimates", ["Work package / Feature", "Task", "Estimate (MD)", "Method", "Owner"], rows, [22, 42, 9, 15, 12], 9),
    ("p", "Task P04 keeps the name of the approved baseline (Jenkins deployment pipeline). The deployment now runs through the GitHub Actions deploy workflow to one Azure virtual machine (section 5 and section 7); the estimate is unchanged."),
    ("p", "**Tasks added after the baseline.** The capabilities below were built after the 284 MD baseline was set; each now has a task and an owner (owners of X10-X12 decided by the team, the others taken from the commits on main 471cffb1). They were not estimated in advance, so they are estimated afterwards from the commit history: 1 MD for each day on which a member committed to the files of the capability (main 471cffb1; the squashed first commit 3085ebbd of 12/09/2026 and documentation commits are not counted; trend analysis phase 2 from 16/11/2026). Complexity is Complex at 10 MD or more, or more than 3,000 added lines. The figures are approximate: work without a commit is not counted, a day with commits to two capabilities counts for both, and the Flutter app was already partly built at the first commit. X30 and X31 were added on 04/12/2026 and are counted on main fc7b4d98 (X30: 2 commit-days, 3,099 added lines; X31: 1 commit-day, 460 added lines); X32 was added the same day from main 2d16e2b5 (1 commit-day, 2,211 added lines); X33 and X34 were added on 07/12/2026 and are counted on main 63a7ea51 (X33: 1 commit-day, 6,298 added lines in the forecast files of the backend and the web; X34: 1 commit-day, 3,032 added lines in the research brief files); the user interface redesign, the upgrade of mentor discovery (d6227364, part of X19) the TORI-82..85 fixes of 02-03/12/2026 and the trend sorting and January fixes of PR #175 change existing capabilities and are not new tasks. The 183 MD are outside the 284 MD baseline; together they exceed the 300 MD capacity of section 3, which is recorded as an effort variance."),
    ("table", "Tasks added after the baseline", ["Task", "Capability", "Work package", "Owner", "Estimate (MD)", "Method"], [['X10', 'Collaborative LaTeX manuscript editor', 'WP5', 'Thanh', '19', 'Retrospective (commit-days), complex'], ['X11', 'GitHub manuscript connection', 'WP5', 'Thanh', '4', 'Retrospective (commit-days), medium'], ['X12', 'Gap Closure Protocol', 'WP2', 'Hoa', '7', 'Retrospective (commit-days), complex'], ['X13', 'Personal AI connections', 'WP5', 'Hoa', '9', 'Retrospective (commit-days), medium'], ['X14', 'MCP tool runs', 'WP2', 'Khoa', '3', 'Retrospective (commit-days), medium'], ['X15', 'Research workspace: screening, evidence, synthesis, task board, milestones', 'WP5', 'Thanh', '25', 'Retrospective (commit-days), complex'], ['X16', 'Collaborative screening', 'WP5', 'Thanh', '12', 'Retrospective (commit-days), complex'], ['X17', 'Contribution evaluation and manuscript attribution', 'WP5', 'Thanh', '10', 'Retrospective (commit-days), complex'], ['X18', 'Research integrity cases', 'WP5', 'Thanh', '7', 'Retrospective (commit-days), medium'], ['X19', 'Mentor access and recruitment plans', 'WP5', 'Thanh', '14', 'Retrospective (commit-days), complex'], ['X20', 'Mentorship applications', 'WP5', 'Thanh', '4', 'Retrospective (commit-days), medium'], ['X21', 'Manuscript integrity records', 'WP5', 'Thanh', '2', 'Retrospective (commit-days), medium'], ['X22', 'Mentor workspace and supervision roles', 'WP5', 'Thanh', '7', 'Retrospective (commit-days), medium'], ['X23', 'Mentor scientific reviews', 'WP3', 'Thanh', '10', 'Retrospective (commit-days), complex'], ['X24', 'Kanban task board', 'WP5', 'Thanh', '7', 'Retrospective (commit-days), medium'], ['X25', 'Project and manuscript Trash', 'WP5', 'Thanh', '4', 'Retrospective (commit-days), medium'], ['X26', 'Tag catalog and suggested tags', 'WP1', 'Khoa', '2', 'Retrospective (commit-days), medium'], ['X27', 'Trend analysis phase 2', 'WP2', 'Khoa', '7', 'Retrospective (commit-days), medium'], ['X28', 'For you feed', 'WP2', 'Anh', '5', 'Retrospective (commit-days), complex'], ['X29', 'Flutter mobile app', 'WP5', 'Anh', '19', 'Retrospective (commit-days), complex'], ['X30', 'LumiGap Agent: chat, confirmed actions, rules, memories, agent AI connection', 'WP5', 'Hoa', '2', 'Retrospective (commit-days), complex'], ['X31', 'AI operations center with early warnings', 'WP1', 'Hoa', '1', 'Retrospective (commit-days), medium'], ['X32', 'Scheduled AI-written community posts', 'WP1', 'Hoa', '1', 'Retrospective (commit-days), medium'], ['X33', 'Trend forecast of fast-growing topics', 'WP2', 'Khoa', '1', 'Retrospective (commit-days), complex'], ['X34', 'Research briefs from forecast directions to projects', 'WP2', 'Khoa', '1', 'Retrospective (commit-days), complex'], ['Total', '', '', '', '183', '']], [7, 38, 10, 10, 9, 26], 9),
])

b.fill("3. Schedule & Iterations", [
    ("p", "The team plans six two-week iterations (weeks 1-12). Each iteration ends with a demo of something that runs; milestone gates M1-M5 are supervisor reviews of the deliverables listed. "
          "Week 1 starts on Monday 07/09/2026, the week of the first commit on main (12/09/2026); the dates below follow from it. Review 2 on 05/11/2026 falls in week 9, milestone M3. Commits on main 471cffb1 per iteration: It1 3, It2 30, It3 77, It4 49, It5 52, It6 54; work continued after week 12 (30 commits from 30/11 to 02/12/2026; 31 more non-merge commits reached main by fc7b4d98 on 04/12/2026 and 10 more by main 2d16e2b5)."),
    ("table", "Iterations", ["Iteration", "Dates", "Demo goal", "Main items", "Gate"], [
        ["It1", "Weeks 1-2 (07/09 - 20/09/2026)", "Users sign in and search the corpus", "Scope baseline, Report 1, monorepo, schema and migrations, authentication", "–"],
        ["It2", "Weeks 3-4 (21/09 - 04/10/2026)", "Role-based access works and CI is green", "Authorisation, private file access, CI pipeline, Docker deployment, Report 2", "M1 (week 3): Report 2, technical baseline"],
        ["It3", "Weeks 5-6 (05/10 - 18/10/2026)", "Search, trends and the forum run end to end", "Discovery, publication trends, communities and forum, Report 3", "M2 (week 6): Report 3 SRS"],
        ["It4", "Weeks 7-8 (19/10 - 01/11/2026)", "WF-01 and WF-02 run end to end", "Evidence-grounded reports, research gaps, expert validation, project collaboration", "–"],
        ["It5", "Weeks 9-10 (02/11 - 15/11/2026)", "WF-03 runs end to end", "Submissions, revisions, review requests, rubrics, blind review, Report 4", "M3 (week 9): Report 4 SDD"],
        ["It6", "Weeks 11-12 (16/11 - 29/11/2026)", "WF-04 and the credit top-up flow run end to end; release candidate passes acceptance", "Lecturer verification, PayOS credits, AI paper checks, acceptance tests, Reports 5-7", "M4 (week 11): integration; M5 (week 12): release and final reports"],
    ], [9, 11, 24, 36, 20]),
    ("fig", os.path.join(FIG, "R2_Gantt.png"), "Gantt chart: six two-week iterations, each ending with a demo, the deadlines of Report 1-7 and the supervisor confirmation of the Research Component parts 1-4. Source: docs/diagrams/report2/R2_Gantt.drawio", 16),
])

ppl = ["Nguyen Dinh Thanh", "Ho Dinh Anh", "Phan Ly Van Khoa", "Le Anh Hoa", "Nguyen Duc Hoang"]
raci = []
for t in old.tables:
    if t.rows[0].cells[0].text.strip() == "Responsibility":
        for r in t.rows[1:]:
            v = [c.text.strip() for c in r.cells]
            v[0] = v[0].replace("Report 7 Implementation documentation", "Report 7 Final Project Report documentation")
            raci.append(v)
        break
# mobile app row (17/11/2026): lead confirmed by the team; reviewer and supporters follow the web-interface row
web_row = next(r for r in raci if r[0].startswith("Web interface"))
raci.insert(raci.index(web_row) + 1, ["Mobile app (Flutter)"] + web_row[1:])
assert all(sum(1 for x in v[1:] if x == "D") == 1 for v in raci)
# RACI letters as in the SEP490 sample: does the work -> R, reviews and approves -> A, supports -> C, informed -> I
raci = [[v[0]] + [{"D": "R", "R": "A", "S": "C", "I": "I"}.get(x, x) for x in v[1:]] for v in raci]
COLS = ["Thanh", "Anh", "Khoa", "Hoa", "Hoang"]
HOA_R_APPROVER = {"Project planning": "Hoang", "Community, submission": "Khoa", "Independent system": "Hoang"}
for v in raci:
    cells = v[1:]
    approver = "Hoa"
    if cells[COLS.index("Hoa")] == "R":
        approver = next(p for k, p in HOA_R_APPROVER.items() if v[0].startswith(k))
    cells = ["C" if x == "A" else x for x in cells]
    cells[COLS.index(approver)] = "A"
    v[1:] = cells
assert all(v[1:].count("R") == 1 and v[1:].count("A") == 1 for v in raci)
b.fill("4. Team & Responsibilities", [
    ("p", "Legend (RACI): R = responsible, does the work (exactly one per row); A = accountable, reviews and approves the result (always a different person from R); C = consulted; I = informed. "
          "Technical owners remain responsible for the factual accuracy of what they contribute to the reports."),
    ("table", "Responsibility matrix", ["Work item", "Thanh", "Anh", "Khoa", "Hoa", "Hoang"], raci, [40, 12, 12, 12, 12, 12], 9),
])

b.fill("5. Resources, Tools & Infrastructure", [
    ("table", "Resources and tools", ["Category", "Tool / resource", "Purpose", "Version / plan"], [
        ["Languages and frameworks", "TypeScript, Express 5, React 18, Vite 6; Python with FastAPI", "Web client, API, workers; AI reviewer service", "Versions pinned in package.json and pnpm-lock.yaml; apps/ai-reviewer/requirements.txt"],
        ["Database", "PostgreSQL 16 with pgvector; Prisma", "Relational data, vector search, schema migrations", "Prisma 7.10"],
        ["Queue and cache", "Redis 7, BullMQ", "Background jobs, retries, caching, worker heartbeats", "In use"],
        ["AI services in the product", "Google Gemini (default LLM and embeddings), optional Ollama, user-supplied Gemini or OpenAI-compatible providers", "Reports, gap analysis, AI review", "In use"],
        ["External services", "OpenAlex, Crossref, Google OAuth, ORCID, PayOS, LibreTranslate, SMTP, GitHub", "Metadata, DOI and retraction checks, sign-in, account linking, payments, translation, e-mail, manuscript sync", "In use"],
        ["File storage", "Local private volume, Cloudflare R2 or Cloudinary (STORAGE_PROVIDER)", "Manuscripts, avatars, evidence files", "In use"],
        ["Mobile", "Flutter (Dart SDK ^3.12), Riverpod, go_router, Dio, flutter_secure_storage", "Android and iOS client using the same REST API", "In use"],
        ["IDE", "Visual Studio Code", "Development", "In use"],
        ["AI assistant (team)", "ChatGPT (OpenAI, including Codex: 26 branches named codex/... on 30/11/2026) and Claude (Anthropic), declared per member in section 8", "Drafting code, tests, requirements and documents", "In use"],
        ["CI / hosting", "GitHub Actions (CI and the deploy workflow); Docker Compose; Caddy at lumigap.io.vn", "Build, test, deploy", "One Azure virtual machine (Azure for Students, docs/DEPLOY_AZURE.md)"],
        ["Testing", "Vitest, Playwright, pytest, flutter_test", "Unit, integration, browser, AI-reviewer and mobile widget tests", "In use"],
        ["Diagrams and documents", "diagrams.net (draw.io), PlantUML, Microsoft Word, Markdown", "Report figures and documents", "Sources in docs/diagrams"],
        ["Project management", "Jira Software (project TORI), Discord", "Work items and daily coordination", "In use"],
    ], [18, 36, 28, 18]),
])

b.fill("6. Risks", [
    ("p", "The eight risks below are specific to LumiGap. The team reviews them weekly and after a failed milestone or incident; R-02 and R-03 come from AI use."),
    ("table", "Risks", ["ID", "Risk", "Likelihood", "Impact", "Mitigation", "Signal"], [
        ["R-01", "Scope grows beyond the baseline (further manuscript-editor and workspace features)", "High", "High", "Estimate and approve extensions before building them; core workflows first.", "Capabilities in the code that no task names (section 2) keep increasing."],
        ["R-02 (AI)", "Reports or gaps cite papers that do not support the claim", "High", "High", "Check evidence IDs and excerpts; evaluate gold cases; flag unsupported output.", "Gold-case evaluation shows claims without a matching source excerpt."],
        ["R-03 (AI)", "AI-generated code or tests pass CI but do not check the business rule", "High", "High", "Every BR has at least one hand-reviewed test; the author removes tests without a BR or acceptance assertion before merging.", "BR coverage in the Report 5 matrix below 100% at the end of an iteration."],
        ["R-04", "LLM quota, timeout or cost exceeds limits", "High", "High", "Cache, bounded retry, usage monitoring, explicit degraded behaviour.", "Provider errors or timeouts in AI-run logs; credit refunds rising."],
        ["R-05", "Blind review or private manuscript access leaks identity", "Medium", "High", "Test API projections, files and notifications; block release on any leak.", "An access-denial or projection test fails."],
        ["R-06", "A PayOS replay or invalid webhook changes the credit balance", "Medium", "High", "Verify signatures; idempotent transactions; test duplicate and failed callbacks.", "Two ledger entries for one order code."],
        ["R-07", "Cross-service integration fails although unit tests pass", "High", "High", "Run Node/Python, Redis, database and browser checks in a reproducible Docker topology.", "Integration or browser smoke test fails on the release candidate."],
        ["R-08", "Member availability is below the 300 MD assumption", "High", "High", "Record weekly hours; re-forecast loads; defer extension features.", "Planned items not demoed at an iteration end."],
    ], [9, 22, 10, 9, 27, 23], 9),
])

b.fill("7. Verification & Validation", [
    ("p", "**Definition of Done.** A software task is done when its author has checked it and merged it through a pull request, CI is green, every business rule it touches has a passing test, and it is shown in the iteration demo. "
          "A document task is done when its technical owner has checked accuracy, the team leader has reviewed the consolidated version and the documentation lead has published it."),
    ("p", "**Review rules.** The author of each pull request checks it (behaviour, denied paths, privacy, data changes and test evidence) and merges it once CI is green. No other member reviews pull requests on GitHub: 0 of 199 merged pull requests have a review (08/12/2026), so QO-02 is not met. Defects are logged with severity, steps, owner and the verifying test; a different member confirms the fix before closing."),
    ("p", "**Automatic gates (CI).** On every push to main that changes code, the deploy workflow (.github/workflows/deploy-azure.yml) runs the typecheck again, deploys main to the Azure virtual machine over SSH and checks /ready on the API (smoke test). On every pull request to main and every push to main, GitHub Actions deploys the migrations, runs the typecheck of all packages, the Vitest suites and the academic-verification integration tests against PostgreSQL (pgvector) and Redis service containers. "
          "Lint, pytest for the AI reviewer and the Playwright browser tests are run by developers before review and are not in the workflow. Whether CI is a required status check in branch protection is not verified."),
    ("p", "**Reviews with the supervisor.** Weekly progress review; milestone reviews M1-M5 (section 3); a demo at the end of every iteration."),
    ("fig", os.path.join(FIG, "R2_ProcessModel_a.png"), "Iteration cycle, build phase: planning, requirements, design, implementation, and the self-check of the pull request by its author before merging. Source: docs/diagrams/report2/R2_ProcessModel_a.drawio", 15),
    ("fig", os.path.join(FIG, "R2_ProcessModel_b.png"), "Iteration cycle, verify phase: tests, acceptance demo, retrospective and milestone review. Source: docs/diagrams/report2/R2_ProcessModel_b.drawio", 15),
])

b.fill("8. AI Usage & Verification Policy", [
    ("p", "Each member declared the AI tools they use (03/12/2026); the activity rows name the tools of the members who do that work. AI built into the product (Gemini and other LLM providers) is specified in Report 3, section 4.6, and is not covered here."),
    ("table", "AI usage and verification", ["Activity", "AI tool", "Used for", "Verified by", "Verification method"], [
        ["Requirements writing", "Claude", "Drafting wording of requirements and acceptance criteria", "Documentation lead and technical owner", "Every requirement is checked against the code or the agreed scope before it enters the report; the commit checked is recorded in the Record of Changes of Report 3 (for example main 85fd442e on 08/12/2026)"],
        ["Code generation", "ChatGPT (including OpenAI Codex), Claude", "Drafting code changes", "Author of the pull request", "The author checks the change and merges it only when CI is green (no second reviewer, section 7)"],
        ["Test generation", "ChatGPT, Claude", "Drafting unit and integration tests", "Author of the pull request", "Each test must assert a business rule or acceptance criterion; tests without such an assertion are removed"],
        ["Diagrams / documents", "Claude", "Drafting diagram sources and document text", "Documentation lead", "Diagrams and facts are checked against the code on a named commit; figures and numbers come from tools, not from the AI"],
    ], [16, 18, 20, 18, 28]),
    ("table", "AI tools declared by each member", ["Member", "AI tools"], [['Le Anh Hoa', 'ChatGPT, Claude'], ['Phan Ly Van Khoa', 'ChatGPT, Claude'], ['Nguyen Dinh Thanh', 'ChatGPT'], ['Ho Dinh Anh', 'Claude'], ['Nguyen Duc Hoang', 'Claude']], [50, 50]),
    ("p", "**Not used** (confirmed by the team on 03/12/2026): meetings with the supervisor and team meetings; approving and merging pull requests (the reviewer reads the code); environment setup and deployment to the Azure virtual machine; creating accounts and configuring external services (Google OAuth, ORCID, PayOS, OpenAlex); running the tests and taking test results and defect counts from the tools; reading the papers cited in the reports and the Research Component; task allocation, RACI and estimates; creating release tags and branch protection rules on GitHub. All other activities use AI support, accepted only after the verification in the table above."),
])

b.fill("9. Version Control Strategy", [
    ("bullets", [
        "Repository: " + REPO + " (monorepo: apps/web, apps/backend, apps/ai-reviewer, apps/flutter_mobile, packages/shared-types, docs).",
        "Branches: main is the integration branch; work happens on short-lived branches named after the Jira issue (tori-<id>-<summary> or kan-<id>-<summary>), feat/..., fix/..., test/..., refactor/... and docs/...; branches created with the AI assistant use codex/....",
        "Merging: through GitHub pull requests with review (section 7). main is protected by branch rules (the GitHub API reports protected = true for main on 03/12/2026); the detailed rules are visible only to repository administrators.",
        "Secrets and .env files are kept out of Git.",
        "Tags: review-2 marks the code used at Review 2 (commit 38bd8898). The planned tags r4-submitted and r5-submitted were not created. release-1.0 marks the defence version (commit d7850f2e on main, created 08/12/2026); it and review-2 are the only tags in the repository.",
        "Documents: reports are stored as .docx and PDF; diagram sources (.drawio, .puml, .svg) are kept in docs/diagrams in the repository and changed through pull requests.",
        "Backups: the data to protect are the PostgreSQL database, the AI reviewer's SQLite data and the file volumes (Report 6, section 4). On the production virtual machine, deploy/vps/backup-db.sh makes a daily pg_dump of the database and keeps the last 7 dumps; the AI reviewer's SQLite data and the file volumes are not covered by it, and a restore has not been rehearsed.",
    ]),
])

b.fill("10. Deliverables & Delivery Instructions", [
    ("table", "Deliverables", ["Deliverable", "Format", "Location / delivery channel", "Due"], [
        ['LumiGap web application (web client, API, background workers)', 'Running system', 'https://lumigap.io.vn', 'Week 12 (M5), final defence'],
        ['LumiGap mobile app (Android, iOS)', 'Flutter source code; no release build published yet (no GitHub release on 08/12/2026)', REPO + ' (apps/flutter_mobile)', 'Week 12 (M5)'],
        ['AI reviewer service and LaTeX compiler sidecar', 'Source code and Docker images', REPO + ' (apps/ai-reviewer, apps/backend/compiler)', 'Week 12 (M5)'],
        ['Source code (monorepo) and database schema with migrations', 'Git repository; tag release-1.0 (commit d7850f2e on main, created 08/12/2026); Prisma schema and SQL migrations', REPO + ' (apps/backend/prisma)', 'Week 12 (M5)'],
        ['Automated test suites (Vitest, Playwright, pytest, flutter_test)', 'Source code and CI reports', REPO + ' (tests folders, GitHub Actions)', 'Week 12 (M5)'],
        ['Deployment package (Docker Compose files, deploy/vps scripts and Caddyfile, GitHub Actions deploy workflow, environment template)', 'Configuration files', REPO, 'Week 12 (M5)'],
        ['Report 1 Project Introduction', '.docx and PDF', 'Course submission system; copies in the document folder', 'Week 1'],
        ['Report 2 Project Management Plan', '.docx and PDF', 'Course submission system; copies in the document folder', 'Week 3 (M1)'],
        ['Report 3 Software Requirement Specification', '.docx and PDF', 'Course submission system; copies in the document folder', 'Week 6 (M2)'],
        ['Report 4 Software Design Document', '.docx and PDF', 'Course submission system; copies in the document folder', 'Week 9 (M3)'],
        ['Research Component Report', '.docx and PDF', 'Course submission system; copies in the document folder', 'With Report 4 (methodology) and week 12 (results)'],
        ['Reports 5-7 (Test Documentation, User Guides, Final Project Report)', '.docx and PDF', 'Course submission system; copies in the document folder', 'Week 12 (M5)'],
        ['Defence slides and backup demo video', '.pptx / PDF and video file', 'Course submission system', 'Before the defence'],
    ], [32, 20, 30, 18]),
    ("p", "This is the same list as Report 1, section 7. Calendar dates follow the Student Guide once confirmed."),
])

b.fill("11. Project Records", [
    ("p", "Project records are produced by the tools and linked here, not copied into the report."),
    ("table", "Project records", ["Record", "Tool", "Link"], [
        ["Progress status", "Jira Software board, project TORI", "https://hoale3014.atlassian.net/jira/software/projects/TORI/boards/2"],
        ["Meeting records", "Supervisor meetings are held in person; no minutes are kept", "– (no written record)"],
        ["Change requests", "No separate change-request record; scope changes are recorded in Report 1, section 10", "Report 1, section 10"],
        ["Correction register (defects)", "Defect log of Report 5 (DFID-xx) and the Test Cases workbook", "Report 5, section 4; docs/testing/LumiGap_Report5_Test_Cases.xlsx"],
        ["Code reviews", "GitHub pull requests", REPO + "/pulls?q=is%3Apr"],
        ["CI runs", "GitHub Actions", REPO + "/actions"],
    ], [24, 40, 36]),
])

print("left-over guidance:", b.check_clean())
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab, "wbs rows", len(rows))
