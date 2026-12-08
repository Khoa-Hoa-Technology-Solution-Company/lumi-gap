"""Report 7 Final Project Report: final R1-R6 and the Research Component as chapters I-VII, plus front matter and chapter VIII."""
import os, sys, re, copy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder
from collect import collect
from docx.oxml.ns import qn

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report7_Final_Project_Report_v2.docx"
OUT = sys.argv[1]
TOPIC = "Evidence-Checked Research-Gap Detection"

CHAPTERS = [  # (R7 chapter heading, source script)
    ("I. Project Introduction", "build_r1.py"),
    ("II. Project Management Plan", "build_r2.py"),
    ("III. Software Requirement Specification", "build_r3.py"),
    (f"IV. Research Component: {TOPIC}", "build_research.py"),
    ("V. Software Design Description", "build_r4.py"),
    ("VI. Software Testing Documentation", "build_r5.py"),
    ("VII. Release Package & User Guides", "build_r6.py"),
]

b = Builder(TPL)
tbls = b.body.findall(qn("w:tbl"))
from docx.table import Table as _T
b.proto = next(t for t in tbls if _T(t, b.d).rows[0].cells[0].text.strip() == "Objective")  # standard template table style

# ---------- cover
d = b.d
d.tables[1].rows[2].cells[0].paragraphs[0].runs[0].text = "LumiGap - An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers"
for r in d.tables[1].rows[2].cells[0].paragraphs[0].runs[1:]:
    r.text = ""
cov = d.tables[2]


def set_cell(cell, text):
    ps = cell.paragraphs
    for p in ps[1:]:
        p._p.getparent().remove(p._p)
    p = ps[0]
    if p.runs:
        p.runs[0].text = text
        for r in p.runs[1:]:
            r.text = ""
    else:
        p.add_run(text)


set_cell(cov.rows[0].cells[0], "GFA26SE61")
from docx.enum.text import WD_ALIGN_PARAGRAPH
members = ["Le Anh Hoa - SE181702 (leader)", "Nguyen Dinh Thanh - SE182854", "Ho Dinh Anh - SE180670", "Phan Ly Van Khoa - SE181656", "Nguyen Duc Hoang - SE181655"]
cell = cov.rows[1].cells[1]
set_cell(cell, members[0])
first = cell.paragraphs[0]
first.alignment = WD_ALIGN_PARAGRAPH.LEFT
prev = first
for m in members[1:]:
    np_ = copy.deepcopy(first._p)
    prev._p.addnext(np_)
    from docx.text.paragraph import Paragraph as _P
    para = _P(np_, first._parent)
    para.runs[0].text = m
    for r in para.runs[1:]:
        r.text = ""
    prev = para
set_cell(cov.rows[2].cells[1], "Truong Long")
set_cell(cov.rows[3].cells[1], "–")
set_cell(cov.rows[4].cells[1], "FA26SE004")
for p in d.paragraphs[:40]:
    if "<month>" in p.text:
        p.runs[0].text = "- Ho Chi Minh, 11/2026 -"
        for r in p.runs[1:]:
            r.text = ""
        break

# ---------- front matter (written last, numbered after the chapters by the builder counters only for tables/figures inside)
b.fill("Abstract", [
    ("p", "Undergraduate students who start research move between separate tools for searching papers, analysing literature, writing and getting feedback, and they often claim research gaps from incomplete reading. "
          "LumiGap is a web platform with a companion mobile app that keeps this path in one place: it generates analytical reports whose statements cite papers of an OpenAlex-based corpus, proposes research gaps with supporting and counter evidence that the project team assesses and supports before it derives a research question (expert validation is optional), supports project teams with a collaborative manuscript editor, and runs structured peer review by lecturers whose positions are verified."),
    ("p", "The product implements 93 functional requirements (FR-79..FR-83, LumiGap Agent and the AI operations center, added from main fc7b4d98, and FR-84, scheduled AI community posts, added from main 2d16e2b5, on 04/12/2026; FR-85..FR-89, research briefs, the trend forecast, account activation, research outputs and project completion, added from main 63a7ea51 on 07/12/2026; FR-90 and FR-91 added from main 85fd442e and FR-92 and FR-93, team support and research questions of WF-02, from main 03a03b5c on 08/12/2026), of which 23 are Must requirements of the four core workflows, credit top-up and account access. In the test run of 02/12/2026 on main 471cffb1, 127 of the 139 test cases of the test workbook passed and all 127 unit cases passed; one case failed (TC-F07-05, an open defect), and eleven cases were not run: ten need a staging environment or external services and TC-F12-05 waits for its rewritten test (DFID-03). On 08/12/2026, 34 cases were added for the 9 Must requirements that had none (FR-01..FR-05, FR-19, FR-51, FR-92 and FR-93) and run on main c9d2f58b (RUN-19): 33 passed and one failed (TC-F22-01: the API refused every new review template, defect DFID-04); after the fix on an unmerged branch all 34 passed (RUN-21). With these runs, 131 of the 139 committed cases pass (94.2%), and 165 of 173 with the added cases after the DFID-04 fix (RUN-21). The five end-to-end workflow cases were run on 06–07/12/2026 on production (RUN-18: TC-WF01 and TC-WF05 passed) and on 08/12/2026 on a local stack of main f6580fa7 (RUN-20: TC-WF03 and TC-WF04 passed; TC-WF01 and TC-WF02 stopped on the AI quota and TC-WF05 on the missing PayOS keys), so 4 of 5 workflows passed end to end and TC-WF02 is still pending. The 25 unit tests of LumiGap Agent and the AI operations center passed on main fc7b4d98 (RUN-09, 04/12/2026), and 99 unit tests of the agent rules, community posts and trends passed on main 2d16e2b5 (RUN-10, 04/12/2026). On the code of main 2d16e2b5, the full backend suite in a CI-like environment had no failure (3,306 passed, 1,214 database tests not run), the web suite passed 2,917 of 2,918 (the one failure passed when run again) and 168 of 168 integration tests passed (RUN-11); in the database suites of open business rules 50 of 55 tests passed, and the 4 failures were tests older than the code (RUN-12), which were updated in PR #180 and passed on main f89f36f1 with 54 of 55 tests passed and 1 browser test not run (RUN-14); the 21 business-rule tests added in PR #178 passed on main 60cfdeda (RUN-13). A critical defect in concurrent credit refunds is fixed on a branch but not yet merged into the main branch. "
          "The research component compares three ways of filtering research-gap candidates by the share that experts judge genuine; its design is complete and the experiment has not been run yet."),
])
b.fill("Acknowledgement", [
    ("p", "The team thanks the supervisor, Mr. Truong Long, for his guidance and reviews throughout the capstone project."),
])
ACR = [["ADR", "Architecture Decision Record"], ["AI", "Artificial Intelligence"], ["API", "Application Programming Interface"], ["BR", "Business Rule"],
       ["CI", "Continuous Integration"], ["ERD", "Entity Relationship Diagram"], ["FR", "Functional Requirement"], ["LLM", "Large Language Model"],
       ["MoSCoW", "Must, Should, Could, Won't (priority)"], ["NFR", "Non-Functional (quality) Requirement"], ["NS", "Non-Screen function"], ["OBJ", "Project Objective"],
       ["OIDC", "OpenID Connect"], ["PB", "Problem statement"], ["QO", "Quality Objective"], ["RACI", "Responsibility matrix (does, reviews, supports, informed)"],
       ["RAG", "Retrieval-Augmented Generation"], ["RQ", "Research Question"], ["SDD", "Software Design Description"], ["SRS", "Software Requirement Specification"],
       ["SSE", "Server-Sent Events"], ["TC", "Test Case"], ["UC", "Use Case"], ["UI", "User Interface (screen)"], ["WF", "Core Workflow"], ["WP", "Work Package"]]
GLOSS = [["Corpus", "The scholarly papers stored in LumiGap, imported from OpenAlex"], ["Evidence", "Papers or excerpts that support or contradict a claim or a gap"],
         ["Research gap", "A candidate under-explored research question, advisory until the project team supports it; expert validation is optional"], ["Credit", "Platform currency charged for AI work; 1 credit = 100 VND"],
         ["Submission / revision", "An artefact submitted for review and its immutable versions"], ["Verified lecturer", "A lecturer whose position an administrator approved from evidence"]]
b.fill("Definition and Acronyms", [
    ("p", "Business terms are defined in chapter III, section 1; the most frequent terms and the acronyms are listed here."),
    ("p", "Cross-references: inside chapters I-VII, Report 1, 2, 3, 4, 5 and 6 mean chapters I, II, III, V, VI and VII of this document, and the Research Component Report means chapter IV. Figures and tables are numbered once for the whole document."),
    ("table", "Acronyms", ["Acronym", "Definition"], ACR, [25, 75], 9),
    ("table", "Main terms", ["Term", "Definition"], GLOSS, [25, 75], 9),
])

# ---------- chapters I-VII from the final reports
b.rename_heading("IV. Research Component: <Research Topic>", f"IV. Research Component: {TOPIC}")
for chapter, script in CHAPTERS:
    ops = collect(script)
    intro = []
    for op in ops:
        kind, a, c = op
        if kind == "rename":
            if a.startswith("II. Research Component"):
                continue
            b.rename_heading(a, c)
        elif kind == "fill":
            if re.match(r"^(II|III)\. ", a) and not a.startswith("III. References"):
                intro += c  # the report-level heading (e.g. "II. Project Introduction") becomes the chapter introduction
            elif a == "III. References":
                continue  # research references are merged into the final References
            else:
                b.fill_in(chapter, a, c)
        elif kind == "append":
            b.append_after(a, c)
    b.fill(chapter, intro)

# ---------- chapter VIII
b.fill("VIII. Conclusion", [])
b.fill("1. Achievements vs Objectives", [
    ("p", "The system runs in production at https://lumigap.io.vn (web) and https://api.lumigap.io.vn (API) on one Azure virtual machine, redeployed by the GitHub Actions deploy workflow on every push to main (chapter V, section 1.2); the mobile app is built from source. Results come from chapter VI."),
    ("table", "Achievements vs objectives", ["Objective", "Target", "Result", "Status (met / partly / not met)", "Evidence"], [
        ["OBJ-01 Reports and gaps grounded in corpus evidence", "At least 70% of report claims cited and of gaps with a source paper", "Batch of 20 gold questions on production, 08/12/2026: 144/144 report paragraphs and list items cited (100%); 52/52 gaps with a source paper (100%); 28/52 gaps with possible counter papers (53.8%, no target)", "Met: both shares at 100% against the 70% target", "Chapter IV, RC-5; docs/reports/evidence/obj01_ui_measurement.md"],
        ["OBJ-02 Submission to human review with blind access", "100% of mandatory WF-03 cases pass; 0 identity leaks", "All WF-03 integration and state-transition cases passed; the end-to-end case TC-WF03 passed on a local stack of main f6580fa7 on 08/12/2026 (RUN-20; the AI pre-review step was not verified because the AI quota was used up)", "Met", "Chapter VI, sections 2-3; workbook https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/tree/docs/review2-cleanup/docs/testing"],
        ["OBJ-03 Only verified lecturers mentor and review", "100% of unverified attempts refused; WF-04 cases pass", "Access-denial and WF-04 integration cases passed; the end-to-end case TC-WF04 passed on a local stack of main f6580fa7 on 08/12/2026 (RUN-20)", "Met", "Chapter VI, sections 2-3; workbook https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/tree/docs/review2-cleanup/docs/testing"],
        ["OBJ-04 Stable release; payments applied once", "0 open Critical / Major defects; 0 double credits", "Duplicate webhook credited once; defect DFID-01 (Critical) is fixed on a branch but open on main; DFID-02 (Major, proposed: PDFs over 10 MiB fail with HTTP 500) was found on 30/11/2026", "Partly met", "Chapter VI, section 4; workbook https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/tree/docs/review2-cleanup/docs/testing"],
    ], [22, 18, 30, 14, 16], 9),
])
b.fill("2. Limitations & Future Work", [
    ("table", "Limitations and future work", ["Limitation", "Category", "Impact", "Priority", "Next step"], [
        ["The fix for DFID-01 (lost refunds under concurrent failures) is not merged into main", "Product", "Users can lose credits when several AI jobs fail at the same time", "High", "Review and merge branch test/report5-committed-cases; re-run TC-N1 on main"],
        ["No staging environment", "Testing", "The end-to-end workflow tests ran only on production (WF-01, WF-05, RUN-18) and on a local stack (WF-03, WF-04, RUN-20); TC-WF02 and the latency requirement NFR-08 are not measured; validation with users has not been held", "High", "Provision staging with seed data, a corpus fixture and PayOS test keys; run TC-WF01..05 and TC-N4; hold the validation session"],
        ["Pull requests are merged without review", "Process", "QO-02 is not met: 0 of 199 pull requests merged into main have a review; each author checks and merges their own pull request", "Medium", "Require one approving review from another member in the branch protection of main"],
        ["The research experiment and the AI quality thresholds are not measured", "Data", "The AI acceptance thresholds (AI-01..AI-06) remain TBD", "Medium", "Run the RQ-1 experiment after supervisor confirmation; set thresholds from its results"],
    ], [26, 10, 26, 10, 28], 9),
])
b.fill("3. AI Usage Statement", [
    ("p", "Each member declared the AI tools they used (03/12/2026; chapter II, section 8). Differences from the draft policy in chapter II, section 8: none recorded."),
    ("table", "AI usage", ["Work item", "AI tool", "Extent of use", "Verified by"], [
        ["Code changes", "ChatGPT (Nguyen Dinh Thanh, Phan Ly Van Khoa, Le Anh Hoa; including OpenAI Codex: 26 branches named codex/... on 30/11/2026); Claude (Phan Ly Van Khoa, Le Anh Hoa, Ho Dinh Anh)", "Drafting code changes", "Check by the author of the pull request and green CI before merge (no second reviewer)"],
        ["Reports R1-R7 and the Research Component (drafting, restructuring, diagram generation, checks against the code)", "Claude (Claude Code), Nguyen Duc Hoang", "Drafted and restructured the documents and diagrams; every fact was checked against the code on main", "Nguyen Duc Hoang (documentation lead); technical owners to confirm their sections"],
        ["Requirements, tests and other work", "ChatGPT, Claude (tools declared by the members doing the work)", "Drafting tests and requirement wording", "Check by the author of the pull request; documentation lead"],
    ], [28, 24, 28, 20], 9),
    ("p", "AI inside the product (separate from the team's use): Google Gemini by default, optional Ollama and user-supplied providers, for reports, gap analysis, paper review and the project assistant (chapter III, section 4.6; chapter V, section 3.6)."),
])
b.fill("4. Individual Contribution", [
    ("p", "Generated with git on 04/12/2026 from origin/main (f89f36f1): main areas come from the files each member changed and the commit subjects; commits exclude merge commits; pull-request merges count merge commits made by the member on GitHub. PRs reviewed come from the GitHub REST API on 05/12/2026: no pull request of the repository has a submitted GitHub review (a search for pull requests reviewed by each member returned 0, and the review lists of 10 sampled pull requests were empty); pull requests were checked by the member who merged them, which the PRs merged column shows. Merged pull requests authored, from the same API: Thanh 46, Anh 36, Khoa 26, Hoa 45, Hoang 16. Issues closed are the issues of the Jira project TORI in status Done, by assignee, on 05/12/2026 (42 of 84 issues are Done; 25 are In Review, 6 In Progress, 11 To Do; every Done issue has an assignee)."),
    ("table", "Individual contribution", ["Member", "Main areas", "Commits", "PRs merged", "PRs reviewed", "Issues closed"], [
        ["Nguyen Dinh Thanh", "Backend and database; project workspace (Kanban, screening), manuscripts, mentorship (two-way proposals, consent-based mentor discovery) and mentor review, academic profiles and ORCID import, e-mail verification, credits", "94", "64 (merged by member)", "0", "1"],
        ["Ho Dinh Anh", "Flutter mobile app (parity with the web, Google sign-in, push notifications); communities, personalization, forum and moderation fixes (TORI-82..85); CI test repairs; AI grounding and hybrid retrieval", "74", "38 (merged by member)", "0", "10"],
        ["Phan Ly Van Khoa", "Trend analysis (including topic sorting and search); OpenAlex sync and ingestion, taxonomy, tagging and tag suggestions, reports, paper quality evaluation, API key import; web UI rebuild to the approved mock (app shell, home and sign-in pages)", "66", "33 (merged by member)", "0", "8"],
        ["Le Anh Hoa", "Team leader; planning and integration; gap analysis and Gap Closure Protocol, AI connections and the platform API key pool, conferences, LumiGap Agent, the AI operations center and scheduled AI community posts, paper-analysis and embedding workers, web redesign, environment setup, deployment to the Azure VM", "72", "47 (merged by member)", "0", "14"],
        ["Nguyen Duc Hoang", "Requirements, documentation (Reports 1-7, Research Component), diagrams, acceptance evidence; tests of the business rules (agent limits, accounts, conferences, review dates), the API contract of the agent and community posts, and repair of four out-of-date mentorship tests", "43", "24 (merged by member)", "0", "9"],
    ], [20, 30, 10, 16, 12, 12], 9),
    ("p", "Commit counts are not the only measure: the documentation lead's evidence is Reports 1-7, the Research Component Report and the diagram sources in docs/diagrams."),
])
b.fill("5. Acceptance Record", [("p", "Not applicable: the project has no external customer or partner organisation.")])
REFS = [
    "[1] ISO/IEC 29110-5-1-2:2025, Systems and software engineering - Lifecycle profiles for Very Small Entities (VSEs) - Part 5-1-2: Management and engineering guide: Generic profile group: Basic profile.",
    "[2] ISO/IEC/IEEE 29148, Systems and software engineering - Life cycle processes - Requirements engineering.",
    "[3] ISO/IEC 25010:2023, Systems and software engineering - Systems and software Quality Requirements and Evaluation (SQuaRE) - Product quality model.",
    "[4] ISO/IEC/IEEE 42010, Software, systems and enterprise - Architecture description.",
    "[5] K. Wiegers and J. Beatty, Software Requirements, 3rd ed. Microsoft Press, 2013.",
    "[6] D. R. Swanson, \"Fish oil, Raynaud's syndrome, and undiscovered public knowledge,\" Perspectives in Biology and Medicine, vol. 30, no. 1, pp. 7-18, 1986.",
    "[7] P. Lewis et al., \"Retrieval-augmented generation for knowledge-intensive NLP tasks,\" in Advances in Neural Information Processing Systems (NeurIPS), 2020.",
    "[8] J. Priem, H. Piwowar, and R. Orr, \"OpenAlex: A fully-open index of scholarly works, authors, venues, institutions, and concepts,\" arXiv:2205.01833, 2022.",
    "[9] Z. Ji et al., \"Survey of hallucination in natural language generation,\" ACM Computing Surveys, vol. 55, no. 12, 2023.",
    "[10] Q. Wang, D. Downey, H. Ji, and T. Hope, \"SciMON: Scientific inspiration machines optimized for novelty,\" in Proc. ACL, 2024.",
    "[11] C. Si, D. Yang, and T. Hashimoto, \"Can LLMs generate novel research ideas? A large-scale human study with 100+ NLP researchers,\" arXiv:2409.04109, 2024.",
]
b.fill("References", [("p", r) for r in REFS] + [("p", "Chapter IV cites the same list ([6]-[11]). Every source must be opened and read by a member before submission.")])

print("left-over guidance:", b.check_clean())
import re as _re
def _renumber_chapter_iv():
    """Chapter IV comes from the Research Component Report, whose list is [1]-[6]; here they are [6]-[11]."""
    from docx.text.paragraph import Paragraph as _P
    from docx.oxml.ns import qn as _qn
    inside = False
    for el in b.d.element.body.iterchildren():
        if el.tag == _qn("w:p"):
            t = _P(el, b.d).text.strip()
            if t.startswith("IV. Research Component"):
                inside = True
                continue
            if inside and t.startswith("V. Software Design"):
                break
        if not inside:
            continue
        for tnode in el.iter(_qn("w:t")):
            if tnode.text and "[" in tnode.text:
                tnode.text = _re.sub(r"\[(\d)\]", lambda m: f"[{int(m.group(1)) + 5}]" if 1 <= int(m.group(1)) <= 6 else m.group(0), tnode.text)
_renumber_chapter_iv()
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab)
