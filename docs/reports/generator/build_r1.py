import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report1_Project_Introduction_v2.docx"
OUT = sys.argv[1]
FIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fig")
REPO = "https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap"
TBD = "TBD"

b = Builder(TPL)
b.cover("– Ho Chi Minh, December 2026 –")
b.record_of_changes([
    ["23–24 Sep 2026", "A, M", "Nguyen Duc Hoang", "Completed Report 1 for LumiGap based on the confirmed target scope, current implementation baseline and product requirements. Refined the Major Features section and consolidated the target scope into eight traceable feature groups."],
    ["21 Oct – 05 Nov 2026", "A, M, D", "Nguyen Duc Hoang", "Review 2 update: added four implemented sub-features to the feature map and redrew it as PlantUML diagrams; corrected the product-naming statement; limitations LI-01..LI-09 renumbered. Feature map and scope updated with collaborative screening, contribution evaluation, mentor access and the tag catalog (main 925f1ba). Feature map updated with the For you feed (main 38bd889)."],
    ["16 Nov 2026", "A, M, D", "Nguyen Duc Hoang", "Restructured to the SEP490 Report 1 template v2 (ISO/IEC 29110-5-1-2:2025): added problems PB-01..PB-03 with a data-flow context diagram, solution mapping, functional scope with core workflows WF-01..WF-04 (credit top-up through PayOS, WF-05 in the Review 2 commitment, is now a supporting flow), quality summary, objectives OBJ-01..OBJ-04, deliverables, work packages WP1..WP6, applied theory and the register-changes section. The Existing Systems review moved to section 4 (summary) and to the Research Component literature review. Code baseline: main 019749f. Core workflows reduced to WF-01..WF-04; credit top-up through PayOS (former WF-05) is a supporting flow."],
    ["17–18 Nov 2026", "M", "Nguyen Duc Hoang", "Mobile app added to the project: software type, scope (section 5.1), limitation LI-10, deliverables and the context diagram note; Ho Dinh Anh leads the mobile app. Code re-checked on main 0be3737: feature groups G3-G5 list ORCID linking, mentorship applications, literature matrix and feasibility, manuscript integrity records and topic watches (specified in Report 3 as FR-60..FR-65). Mobile scope updated for main 59f3fe4 (PR #97): community tab and forum, project invitations, review center, lecturer verification status; LI-10 narrowed."],
    ["25–28 Nov 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 40b22ffc: feature groups G1, G2 and G5 list trend analysis phase 2, mentor scientific reviews, the mentor workspace, the Kanban task board and the Trash (Report 3, FR-66..FR-71). Team main areas rewritten from each member's commits on main 8f638288. Code re-checked on main 8f638288: running system moved to https://lumigap.io.vn (Azure virtual machine); deployment package lists deploy/vps and the deploy workflow."],
    ["30 Nov – 03 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 15d04066: feature groups G1, G3, G4 and G5 list conferences, ORCID import and recovery, suggested tags, the platform API key pool and two-way mentorship (Report 3, FR-72..FR-77); team main areas updated from the new commits. Code re-checked on main 7e66d811: mobile scope and LI-10 updated (Google sign-in, onboarding, conferences, submissions list, public profiles, credits, push notifications); context diagram adds the push services (FCM). Context diagram redrawn in the Wiegers style: the system is one ellipse. Code re-checked on main 471cffb1: ORCID recovery was removed from the code and from feature group G3. WP1 Platform and operations is led by Le Anh Hoa; WP5 is led by Nguyen Dinh Thanh (projects) and Ho Dinh Anh (communities) (team decision). Section 7 uses the single deliverables list shared with Report 2, section 10 (products and documents with due weeks and milestones). Section 10 filled by comparing the approved register FA26SE004 with the code of main 471cffb1: 10 changes (applications, AI service, events, advisor analytics, data export, real-time forum, added features, non-functional targets, research method, domain scope); dates taken from the commits on main that made each change. PB-01 evidence: global survey on research tool usage (Kramer and Bosman, 2016); PB-01 also cites Nogueira et al. (2025); PB-03 evidence: Sharma et al. (2022) and Morales, Grineski and Collins (2024); every problem now cites published evidence. PB-02 evidence: published survey of 305 medical students (Pan, Xie and Zhang, 2026) added; team interview records still TBD. Checklist review: class FA26SE004_GFA61 filled; OBJ-04 uses the Critical / Major scale of Reports 2 and 5; LI-10 no longer lists credit top-up (the mobile app tops up through PayOS since main 471cffb1)."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main fc7b4d98: feature groups G1 and G4 list the LumiGap Agent and the AI operations center (Report 3, FR-79..FR-83); both added to the table of changes from the register."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 2d16e2b5: feature group G4 lists scheduled AI community posts (Report 3, FR-84), added to the table of changes; team areas updated from the commits."],
    ["05 Dec 2026", "M", "Nguyen Duc Hoang", "Section 6: rationale for OBJ-01 added under the objectives table, citing the PB-01 and PB-02 evidence of section 3 (Nogueira et al., 2025; Pan, Xie and Zhang, 2026); the OBJ-01 target stays TBD."],
    ["07 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 63a7ea51: feature group G1 lists the trend forecast and research briefs (Report 3, FR-85, FR-86); G4 lists account invitations and session control (FR-36, FR-87); G5 lists leaving a project and ownership transfer, mentor task assignment and chat inbox, GitHub binding and research sources, research outputs and publication attempts, and project completion (FR-24, FR-27, FR-68, FR-88, FR-89)."],
    ["07 Dec 2026", "M", "Nguyen Duc Hoang", "Section 10 checked against the approved register and main 63a7ea51: by agreement with the supervisor, each change counts as agreed on the date of the commit on main that made it; rows without code use the date of the commit that recorded them (06/12/2026, d7d98a56); the features of 07/12/2026 (FR-24, FR-36, FR-68, FR-85..FR-89) added to the features row; all rows refer to main 63a7ea51."],
    ["07 Dec 2026", "M", "Nguyen Duc Hoang", "Section 2: one main area per member, taken from the code each member added on main 63a7ea51; Phan Ly Van Khoa's e-mail corrected to the one in the approved register."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Section 10 completed against the approved register: seven rows added (institutional repository, Quality Guard and topic validation, research groups, advisor review queue, AI pipeline and notification settings, work packages, release and dissemination) and the non-functional row lists every register figure; section 9 adds the Agile process and UML 2 modelling of register item 3.2.e; feature-map captions state the notation; cover date December 2026. This submission contains the rows of 04-08 Dec 2026."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 85fd442e (PRs #204 to #210): Crossref added to the context diagram (twelve external systems; it was already called for DOI lookup); section 10 baseline moved to 85fd442e and re-screening proposals and reviewer integrity tools added to the features-added row (07/12/2026, b6ba726b)."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Section 6: OBJ-01 measured on the batch of 20 gold questions (citations 144/144, gaps with a source paper 52/52, gaps with possible counter papers 28/52); target set at 70% for the citation and source-paper shares, the threshold of the evaluation check in the code; these are automatic counts, the manual support check was not done. Section 7: the mobile app has no published release build."],
    ["08 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 03a03b5c: WF-02 renamed Discover and assess research gaps; PB-02, G1 and the scope now say the project team assesses a gap and records team support before a research question is derived, and expert validation is optional (Report 3, FR-92, FR-93)."],
])

b.fill("II. Project Introduction", [])

b.fill("1. Project Information", [
    ("table", "Project information", ["Field", "Value"], [
        ["Project name (English)", "LumiGap - An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers"],
        ["Project name (Vietnamese)", "LumiGap - Hệ thống quản lý học thuật và phát hiện khoảng trống nghiên cứu thông minh dành cho sinh viên"],
        ["Project code", "FA26SE004"],
        ["Group name / Class / Semester", "GFA26SE61 / FA26SE004_GFA61 / Fall 2026 (FA26)"],
        ["Software type (web, mobile, desktop, AI-enabled)", "Web application and mobile app (Flutter, Android and iOS), AI-enabled"],
        ["Repository link", REPO],
        ["Running system link", "https://lumigap.io.vn (API: https://api.lumigap.io.vn)"],
        ["Document folder link", REPO + "/tree/main/docs (diagram sources in docs/diagrams)"],
    ], [40, 60]),
])

b.fill("2. Project Team", [
    ("table", "Project team and main areas", ["Full name", "Student code", "Role", "Email", "Main area"], [
        ["Truong Long", "–", "Supervisor", "longt5@fpt.edu.vn", "Supervision and milestone reviews"],
        ["Le Anh Hoa", "SE181702", "Team leader", "hoalase181702@fpt.edu.vn", "Research gap analysis and the Gap Closure Protocol"],
        ["Nguyen Dinh Thanh", "SE182854", "Member", "thanhndse182854@fpt.edu.vn", "Research project workspace"],
        ["Ho Dinh Anh", "SE180670", "Member", "anhhdse180670@fpt.edu.vn", "Flutter mobile app"],
        ["Phan Ly Van Khoa", "SE181656", "Member", "khoaplvse181656@fpt.edu.vn", "Trend analysis"],
        ["Nguyen Duc Hoang", "SE181655", "Member", "hoangndse181655@fpt.edu.vn", "Requirements and documentation (Reports 1-7, Research Component)"],
    ], [15, 11, 11, 27, 36], 9),
    ("p", "Each member's main area is the product area with the largest share of the code lines that member added on main 63a7ea51 (lock files, JSON, images, SQL migrations and the initial import commit 3085ebbd not counted; for the documentation lead, the docs folder). Detailed responsibilities per work item are given in Report 2, section 4."),
])

b.fill("3. Context & Problem Statement", [
    ("p", "**Current situation.** Undergraduate research at a university usually starts with a broad topic and a large, fragmented body of scholarly literature. "
          "Students search for papers, try to understand how studies relate, look for limitations or contradictory findings, and then turn those observations "
          "into a research question, usually inside a small team supervised by a lecturer. Each stage is done in a different tool: academic search engines for "
          "discovery, literature-mapping tools for connections, AI assistants for synthesis, chat and spreadsheets for team coordination, and writing platforms "
          "for manuscripts and review. The people affected most are undergraduate students with little research experience, and the lecturers who supervise "
          "and review their work."),
    ("table", "Problems", ["ID", "Problem", "Cause", "Impact", "Evidence"], [
        ["PB-01", "The research workflow is fragmented across separate tools.",
         "Each existing tool covers one stage only (search, mapping, synthesis or writing); none links literature evidence to the later project and review work.",
         "Students lose the path from a source paper to the gap, the project decision and the review outcome; supervisors cannot see why a direction was chosen.",
         "Review of four tools in section 4 (Semantic Scholar, Elicit, ResearchRabbit, Overleaf). Published global survey of 20,663 researchers and others involved in research: tool use was measured separately for 17 research activities, from discovery, analysis and writing to publication, outreach and assessment, drawn from a list of over 600 tools for 30 activities in seven workflow phases (Kramer and Bosman, 2016, F1000Research 5, 692, doi:10.12688/f1000research.8414.1). A 2025 interview study of 8 researchers found that they use one tool to find sources, another to summarise or verify them and a third to draft, with each stage operating in isolation (Nogueira et al., 2025, arXiv:2512.11661, preprint)."],
        ["PB-02", "Research gaps are claimed from incomplete reading.",
         "Inexperienced students have no systematic view of the literature and no check of supporting and counter evidence before choosing a gap.",
         "Research questions are weak or not novel, and the problem is often found late, at supervisor review.",
         "Published survey of 305 medical students at a Chinese university (137 undergraduates, 168 doctoral students): literature critique and research-gap identification was rated the most challenging general academic writing skill (mean 3.82, SD 0.82) (Pan, Xie and Zhang, 2026, Humanities and Social Sciences Communications 13, 841, doi:10.1057/s41599-026-07167-2)."],
        ["PB-03", "Supervision, collaboration and review happen informally.",
         "Finding a qualified lecturer or collaborators, and reviewing manuscripts, runs through personal contacts, chat and e-mail with no shared record.",
         "Lecturer positions and reviewer qualifications are not verified, review decisions and contributions are not traceable, and students wait for help.",
         "Published interview study of 12 computing faculty at a large public university: the difficulty of finding a faculty sponsor is a main barrier to undergraduate research experiences (Sharma, Nair, Guo, Palea and Lee, 2022, Proceedings of ICER 2022, doi:10.1145/3501385.3543976). A 2024 survey of 514 undergraduates in NSF Research Experiences for Undergraduates programmes found recurring patterns of inadequate mentoring, most often in emotional support and in educational and career guidance (Morales, Grineski and Collins, 2024, Annals of the New York Academy of Sciences, doi:10.1111/nyas.15186)."],
    ], [8, 18, 26, 26, 22], 9.5),
    ("fig", os.path.join(FIG, "R1_Context_Diagram.png"),
     "Context diagram: LumiGap exchanges research data with four user roles and twelve external systems (data flows only; LumiGap is one black box)", 15.5),
    ("p", "The diagram source is kept in the repository as docs/diagrams/report1/R1_Context_Diagram.drawio, with a rendered .svg."),
])

b.fill("4. Proposed Solution", [
    ("p", "LumiGap is a web platform with a companion mobile app that keeps the research path in one place: scholarly discovery over an OpenAlex-based corpus, evidence-grounded "
          "analytical reports, research-gap analysis with supporting and counter evidence, team assessment and team support with optional expert validation, research project workspaces with a "
          "collaborative manuscript editor, academic communities, verified lecturer profiles for mentoring and review, and structured human review of "
          "submissions. AI is an assistive layer for retrieval, summarisation and analysis; final academic decisions stay with researchers, lecturers and "
          "assigned reviewers."),
    ("table", "Problem to solution mapping", ["Problem", "Solution", "Expected value"], [
        ["PB-01", "One platform where search, reports, gaps, projects, manuscripts and submissions are linked records: a gap keeps its evidence papers, a project links its gaps and papers, a submission keeps every revision and review (WF-01, WF-03).",
         "The path from evidence to review outcome can be followed inside one system."],
        ["PB-02", "Evidence-grounded reports and gap analysis that show supporting and counter evidence for each gap, followed by the project team's assessment and team support (expert validation is optional) and the Gap Closure Protocol (WF-01, WF-02).",
         "Gaps are checked against evidence and supported by the project team before a research question is derived from them."],
        ["PB-03", "Lecturer position verification with evidence, mentor discovery and project recruitment, structured human review with versioned rubrics and blind access, and a contribution record (WF-03, WF-04).",
         "Supervision and review are done by verified people and leave a traceable record."],
    ], [12, 58, 30]),
    ("p", "**Difference from current practice.** The table below summarises the reviewed tools. Each is strong at one stage; LumiGap's difference is the link between stages, not a better search engine or editor."),
    ("table", "Existing tools compared with LumiGap", ["System", "Strongest overlap with LumiGap", "What LumiGap adds"], [
        ["Semantic Scholar", "Search, paper discovery, recommendations, topic exploration", "Links discovery to evidence-backed gaps, projects, collaboration and review."],
        ["Elicit", "Evidence synthesis, reports, screening, traceable citations", "Extends synthesis into gap-to-project work, collaboration, academic identity and review."],
        ["ResearchRabbit", "Literature mapping, collections, discovery of connections", "Turns discovered relationships into gap evidence, project scope and validation."],
        ["Overleaf", "Collaborative academic writing, review, version history", "Connects manuscripts and reviews with literature evidence, project context and verified reviewers."],
    ], [18, 40, 42]),
])

b.fill("5.1 Functional Scope", [
    ("p", "The scope is grouped into five feature groups. The core workflows WF-01..WF-04 are the ones demonstrated and verified end to end. The Review 2 commitment listed a fifth workflow, WF-05 Top up credits through PayOS; on 16/11/2026 the team made it a supporting flow, because it serves the paid AI features rather than the research process. It is still specified and tested (Report 3, Report 5). "
          "A group is marked MVP when it contains a core workflow or supports all of them (accounts and credits); groups marked Extension are implemented beyond the core workflows and are accepted after them. "
          "Details are specified in Report 3."),
    ("table", "Functional scope", ["Feature group", "Actor", "Core workflow", "MVP / Extension"], [
        ["G1 Research discovery and intelligence: keyword and semantic search, paper detail, publication trends, evidence-grounded reports, research gaps with team assessment and team support, optional expert validation, Gap Closure Protocol, trend verdicts with emerging keywords and followed topics, a weekly forecast of fast-growing topics and research briefs that turn a forecast direction into a project, conference calls for papers with submission advice; LumiGap Agent, an in-app AI assistant that answers questions and proposes changes that run only after the user confirms them",
         "Guest, Researcher / Student, Gap validation expert", "WF-01 Generate an evidence-grounded analytical report\nWF-02 Discover and assess research gaps", "MVP"],
        ["G2 Submissions and human review: submissions with immutable revisions, review requests, versioned rubrics, blind review, author responses, mentor scientific reviews",
         "Researcher / Student (author), Lecturer / Reviewer, External reviewer", "WF-03 Submit a manuscript for peer review and revise it", "MVP"],
        ["G3 Academic identity and community: academic profiles, institutional e-mail and lecturer position verification, ORCID linking with public-record import, communities and forum, moderation",
         "Researcher / Student, Lecturer, Community moderator, Administrator", "WF-04 Verify a lecturer's academic position", "MVP"],
        ["G4 Account, credits and administration: registration and Google sign-in, notifications, PayOS credit top-up, user and corpus administration with account invitations and session control, OpenAlex ingestion and topic watches, suggested tags, conference catalogue, platform API key pool, pipeline monitoring, AI operations center with early warnings for administrators, scheduled AI-written community posts",
         "Researcher / Student, Administrator", "Supporting: credit top-up through PayOS (former WF-05)", "MVP"],
        ["G5 Research projects and AI paper support: project workspace with a Kanban task board and Trash, membership with leaving and ownership transfer, recruitment, mentor access with direct task assignment and a chat inbox, mentor workspace and supervision roles, two-way mentorship proposals, collaborative screening, mentorship applications, literature matrix with limitations and feasibility, collaborative LaTeX manuscript editor with integrity records, GitHub binding and verified research sources, research outputs and publication attempts, project completion and reopening, AI format check and pre-review",
         "Project owner / member, Lecturer (mentor)", "–", "Extension"],
    ], [40, 22, 25, 13]),
    ("p", "The three figures below show the sub-features of each group as implemented (feature map drawn from main 38bd889; features added later, such as ORCID linking, mentorship applications, manuscript integrity records, the literature matrix, topic watches, the mentor workspace, mentor reviews, trend analysis phase 2, the Kanban board and the Trash, conferences, the API key pool, ORCID public-record import, suggested tags and two-way mentorship, are specified in Report 3 as FR-60..FR-77; academic profile reports are FR-78; the LumiGap Agent and the AI operations center, added on 03-04/12/2026, are FR-79..FR-83; scheduled AI community posts, added on 04/12/2026, are FR-84)."),
    ("p", "**Mobile app.** The Flutter app for Android and iOS uses the same REST API and covers sign-in and registration, home, search and paper detail, trends, reports, research gaps, projects with team chat and invitations, communities and the forum, the review center (accept or decline review requests), bookmarks, notifications with push notifications, rankings, profile with lecturer verification status, paper requests, Google sign-in with academic onboarding, conferences with AI advice, the submissions list, public academic profiles, credits and usage, and the administrator sync screen; links to features it does not have open the web app. Report 3, section 5, lists its screens."),
    ("fig", os.path.join(FIG, "R1_FeatureMap_Part1a_Discovery_Intelligence.png"), "Feature map, part 1 (mind map of the scope, not a UML model): research discovery and intelligence", 16),
    ("fig", os.path.join(FIG, "R1_FeatureMap_Part1b_AI_Support_Projects.png"), "Feature map, part 2 (mind map of the scope, not a UML model): AI paper support and research projects", 16),
    ("fig", os.path.join(FIG, "R1_FeatureMap_Part2_Community.png"), "Feature map, part 3 (mind map of the scope, not a UML model): community, account and administration", 16),
])

b.fill("5.2 Quality Requirements Summary", [
    ("p", "The quality attributes below (ISO/IEC 25010) matter most for LumiGap. Metrics and thresholds are written in Report 3, section 7."),
    ("table", "Most important quality attributes", ["Quality attribute", "Why it matters for LumiGap"], [
        ["Security (confidentiality, authenticity)", "Private manuscripts, blind review identities, personal AI keys and payment callbacks must be protected; a leak breaks trust in the review process."],
        ["Functional correctness of AI output", "Reports and research gaps are only useful if every claim is grounded in real papers of the corpus; unsupported citations mislead students."],
        ["Reliability (fault tolerance, recoverability)", "Core workflows depend on external services (LLM providers, OpenAlex, PayOS, SMTP); failures must degrade safely, and credit balances must not change twice."],
        ["Performance efficiency", "Search and report generation run over a large corpus with vector retrieval; slow responses make the discovery workflow unusable."],
    ], [32, 68]),
])

b.fill("5.3 Limitations & Exclusions", [
    ("table", "Limitations and exclusions", ["ID", "Limitation or exclusion", "Reason"], [
        ["LI-01", "AI-generated reports, gaps, recommendations, summaries and review assistance are advisory only.", "Academic judgement belongs to researchers, lecturers, supervisors and assigned reviewers."],
        ["LI-02", "No guarantee of exhaustive literature coverage or that a suggested gap is globally novel.", "Results depend on the configured scholarly-data providers and the selected analysis scope."],
        ["LI-03", "Evaluation focuses on software and computing research.", "Cross-domain papers are searchable, but equal validation quality is not guaranteed for every discipline."],
        ["LI-04", "Not a journal publishing platform, institutional repository, plagiarism-certification service or formal peer-review replacement.", "Outside the project domain and legal mandate."],
        ["LI-05", "Lecturers, reviewers and project supporters are not assigned automatically.", "Participation requires explicit consent or an authorised assignment; private access follows object-scoped policy."],
        ["LI-06", "An ORCID, GitHub, Google Scholar or other profile URL does not by itself verify identity, position or expertise.", "Verification comes only from platform evidence or an approved workflow."],
        ["LI-07", "No general social network, entertainment feed, unrestricted private messaging or non-academic marketplace.", "Outside the academic purpose of the product."],
        ["LI-08", "Payments are limited to buying platform credits through PayOS.", "Peer-to-peer payments, research-service payouts and a financial marketplace are outside the product purpose."],
        ["LI-09", "Features that use external scholarly, AI, translation, storage or payment services can be limited by their outages, quotas or policy changes.", "These services are not under the team's control."],
        ["LI-10", "The mobile app does not cover every feature: the manuscript editor, creating a submission, writing a structured review, submitting lecturer verification evidence, personal AI connections, the Gap Closure Protocol, the literature matrix, the mentor workspace and recruitment openings are used through the web app.", "These screens exist only in the web client; the mobile app opens the web app for them."],
    ], [9, 50, 41]),
])

b.fill("6. Project Objectives", [
    ("p", "Targets marked TBD must be agreed by the team and the supervisor before they are measured; the Final Report (section VIII.1) checks each objective against measured results. "
          "The 0 Critical / Major defect gate and the acceptance-criteria gate come from the quality targets in Report 2."),
    ("table", "Project objectives", ["ID", "Objective", "Linked problem", "Metric", "Target", "How measured"], [
        ["OBJ-01", "Reports and research gaps are grounded in corpus evidence.", "PB-01, PB-02",
         "Share of report claims and generated gaps that link to at least one source paper in the corpus; share of gaps showing both supporting and counter evidence",
         "At least 70% for the share of report claims with a citation and for the share of gaps with a source paper (threshold of the system's own evaluation check, evaluation.service.ts); the counter-evidence share is reported without a target", "Evaluation on a labelled set of gold cases (planned in Report 5 and in the Research Component Report); evidence links checked by a member"],
        ["OBJ-02", "A manuscript goes from submission to human review and revision with blind access preserved.", "PB-01, PB-03",
         "Pass rate of WF-03 acceptance test cases; number of reviewer or author identity leaks", "100% of mandatory WF-03 cases pass; 0 leaks",
         "System and acceptance tests on the release candidate (Report 5)"],
        ["OBJ-03", "Only lecturers with a verified position can mentor and review.", "PB-03",
         "Share of mentoring and review actions performed by accounts with a verified position; WF-04 acceptance pass rate", "100% (no unverified account can act); 100% of mandatory WF-04 cases pass",
         "Access-denial integration tests and WF-04 acceptance tests"],
        ["OBJ-04", "The release is stable and credit payments are applied exactly once.", "PB-01",
         "Open Critical / Major defects at release; duplicate-webhook test result of the credit top-up flow", "0 open Critical / Major defects; 0 double credits",
         "Defect log of Report 5 at release; PayOS replay integration test"],
    ], [9, 21, 10, 26, 14, 20], 9),
    ("p", "OBJ-01 targets the two problems with published evidence in section 3: under PB-02, literature critique and research-gap identification was rated the most challenging academic writing skill (Pan, Xie and Zhang, 2026); under PB-01, researchers find, summarise and draft with separate tools, each stage in isolation (Nogueira et al., 2025, preprint). "
          "These studies show why grounding matters; they do not measure the OBJ-01 metric. The metric was measured on 08/12/2026 on a batch of 20 gold questions run on the production system (Balanced reports, English, all years): 144 of 144 prose paragraphs and list items of the 20 reports carry at least one citation (100%); 52 of 52 generated gaps link to source papers in the corpus (100%); 28 of 52 gaps (53.8%) show possible counter papers. These are automatic counts (docs/reports/evidence/obj01_ui_measurement.md); whether each cited paper supports its claim was not checked by hand. The team set the target on 08/12/2026 at the 70% threshold the system already uses in its evaluation check; the measured batch meets it for both shares."),
])

b.fill("7. Deliverables", [
    ("p", "Week 1 starts on 07/09/2026, the week of the first commit on main; the iteration dates are in Report 2, section 3."),
    ("table", "Deliverables", ["Deliverable", "Format", "Location / delivery channel", "Due"], [
        ['LumiGap web application (web client, API, background workers)', 'Running system', 'https://lumigap.io.vn', 'Week 12 (M5), final defence'],
        ['LumiGap mobile app (Android, iOS)', 'Flutter source code; no release build published yet (no GitHub release on 08/12/2026)', REPO + ' (apps/flutter_mobile)', 'Week 12 (M5)'],
        ['AI reviewer service and LaTeX compiler sidecar', 'Source code and Docker images', REPO + ' (apps/ai-reviewer, apps/backend/compiler)', 'Week 12 (M5)'],
        ['Source code (monorepo) and database schema with migrations', 'Git repository with tag release-1.0 (planned); Prisma schema and SQL migrations', REPO + ' (apps/backend/prisma)', 'Week 12 (M5)'],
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
])

b.fill("8. Work Packages", [
    ("table", "Work packages", ["Package", "Goal", "Output", "Lead"], [
        ["WP1 Platform and operations", "Monorepo, schema and migrations, authorisation, CI, Docker deployment, administration and OpenAlex ingestion.", "Running platform with CI and deployment; corpus ingestion and pipeline monitoring.", "Le Anh Hoa"],
        ["WP2 Research discovery and intelligence", "Search, trends, evidence-grounded reports, gap analysis and validation.", "WF-01 and WF-02 running end to end.", "Phan Ly Van Khoa"],
        ["WP3 Submissions, human review and academic identity", "Submission lifecycle, review requests, rubrics, blind review, lecturer verification.", "WF-03 and WF-04 running end to end.", "Le Anh Hoa"],
        ["WP4 Account and credits", "Registration and sign-in, notifications, PayOS orders and credit ledger.", "Credit top-up flow (supporting) running end to end.", "Nguyen Dinh Thanh"],
        ["WP5 Projects, community and AI paper support", "Project workspace, recruitment, mentor access, screening, manuscript editor, communities, AI format check and pre-review.", "Extension features of group G5 and the community part of G3.", "Nguyen Dinh Thanh (projects); Ho Dinh Anh (communities)"],
        ["WP6 Requirements, documentation and acceptance", "Reports 1-7, traceability, acceptance checklist and evidence.", "Reports and the acceptance evidence package.", "Nguyen Duc Hoang"],
    ], [22, 34, 28, 16]),
    ("p", "The web user interface for every package is built by Ho Dinh Anh. The mobile app (Flutter) is led by Ho Dinh Anh and covers the features listed in section 5.1. Report 2 breaks the packages into tasks and estimates."),
])

b.fill("9. Applied Theory & Practice", [
    ("p", "The list below is derived from the implemented system and covers the Theory & Practical items of the approved register (3.2.e): an Agile process and UML 2 modelling."),
    ("bullets", [
        "Apply an Agile iterative process (six two-week iterations, each ending with a demo; sprint planning and the backlog in Jira project TORI; Report 2, section 3) to plan and track the project.",
        "Apply UML 2 modelling (use case, activity, class, sequence, state machine, component and deployment diagrams) to the requirements and design in Reports 3 and 4.",
        "Apply retrieval-augmented generation (vector embeddings in PostgreSQL pgvector plus keyword search) to evidence-grounded reports and gap analysis.",
        "Apply relational data modelling (Chen ERD, normalised schema with foreign keys and unique constraints) to the LumiGap database.",
        "Apply finite state machines to the lifecycles of submissions, review requests and verification requests.",
        "Apply asynchronous job queues (Redis and BullMQ, retries, heartbeats) to OpenAlex ingestion, AI runs and manuscript compilation.",
        "Apply OAuth 2.0 / OpenID Connect to Google sign-in and ORCID account linking.",
        "Apply signed webhooks and idempotent transactions to PayOS credit top-ups.",
        "Apply conflict-free replicated data types (Yjs) to real-time collaborative manuscript editing.",
        "Apply ISO/IEC 29110 work products and ISO/IEC 25010 quality characteristics to project documentation and requirements.",
    ]),
])

b.fill("10. Changes from Approved Register", [
    ("p", "The rows below compare the approved capstone register of FA26SE004 (17/08/2026) with the code of main 85fd442e and Reports 3-5. The project name has followed the register from the start; the team and supervisor are unchanged. The team and the supervisor agreed that a change counts as agreed on the date of the commit on main that made it; the last column gives that date and commit. Changes without code (features not built, targets and scope) count as agreed on the date of the commit that recorded them in this report."),
    ("table", "Changes from the approved register", ["Register item", "Original content", "New content", "Reason", "Agreed with supervisor on"], [['Software type and applications', 'Web platform with three web applications: student, faculty advisor and administrator (3.2.f).', 'One web application whose screens depend on the role, plus a Flutter mobile app for Android and iOS that uses the same REST API (section 5.1).', 'One code base for all roles.', '12/09/2026 (3085ebbd: web app, Flutter app and backend in one platform)'], ['AI gap discovery service', 'Python microservice that queries OpenAlex and Semantic Scholar, with a RAG pipeline and a Quality Guard (3.2.f (2), task package 2).', 'Gap analysis runs in the Node.js backend (modules/gaps) over the OpenAlex-based corpus; Semantic Scholar is not called (only an optional key exists in the configuration). The Python service apps/ai-reviewer performs AI paper review.', 'Architecture as built on main 85fd442e (Report 4).', '12/09/2026 (3085ebbd: gap modules in the backend)'], ['Research events and competitions', 'Faculty and administrators post competitions, seminars and workshops, with domain targeting and deadline reminders (3.2.b (4)).', 'Conference calls for papers: administrators create, edit and delete conferences and run conference discovery; users browse them and get AI submission advice. Lecturers do not post events.', 'Scope as built; conferences cover the academic-opportunity need.', '28/11/2026 (7e6e74f1: conference management and recommendation)'], ['Advisor analytics on supervised students', 'Analytics on submission frequency, revisions, forum engagement and workspace progress of supervised students (3.2.2).', "Not built. The analytics module gives search statistics only: a public summary, the user's own history and an administrator dashboard.", 'Not in the implemented scope.', '06/12/2026 (d7d98a56: recorded in Report 1; not built)'], ['Data export', 'Administrators export platform reports in PDF and CSV (3.2.3).', 'Not built; main 85fd442e has no administrator report export in PDF or CSV.', 'Not in the implemented scope.', '06/12/2026 (d7d98a56: recorded in Report 1; not built)'], ['Real-time forum', 'Forum updates propagate within 2 seconds via WebSocket (3.2.d).', 'The forum has no WebSocket channel; WebSocket (Yjs) is used by the collaborative manuscript editor.', 'Scope as built.', '23/09/2026 (12beac04: forum foundation)'], ['Institutional knowledge repository', 'Accepted papers are published in an internal institutional knowledge repository (3.2.b (1)).', 'Not built. A submission ends as COMPLETED, REJECTED or WITHDRAWN; LumiGap is not an institutional repository (LI-04).', 'Outside the project domain and legal mandate (LI-04).', '06/12/2026 (d7d98a56: recorded in Report 1 as LI-04; not built)'], ['Quality Guard and topic validation', 'A rules-based Quality Guard filters generic, weak or indirect gaps, and a Topic Validation Engine scores topics on novelty, feasibility, evidence fit and scope fit with rewrite suggestions (3.2.b (2), 3.3.b).', 'The AI checks each candidate gap against possible counter evidence and keeps, narrows or drops it (gaps/gap-refine.ts); the team records its assessment with supporting and counter evidence and a feasibility assessment, experts validate with a quorum of two, and the Gap Closure Protocol checks novelty against the literature. No four-criteria topic score is computed.', 'Gap quality is judged on evidence and by people; AI output is advisory (LI-01).', '27/10/2026 (8f967d0d: gap check against counter evidence)'], ['Research groups and discussion circles', 'Students and advisors create research groups and reading circles with a group topic and group threads (3.2.1, 3.2.2).', 'Communities with their own forum threads and moderators; project teams work in the research project workspace (G5).', 'Communities and projects cover group discussion and team work.', '23/09/2026 (12beac04: forum foundation with communities)'], ['Advisor review queue and split-pane review', "Students submit to a selected advisor's review queue; the advisor reviews the paper beside its AI gap analysis report (3.2.1, 3.2.2).", 'The author sends review requests to chosen lecturers or external reviewers, who accept or decline; reviews use versioned rubrics and blind access in a review workspace (WF-03). The review workspace does not show an AI gap analysis report.', 'Review is kept separate from gap analysis; scope as built.', '23/11/2026 (c6246a28: review workspace)'], ['AI pipeline and notification settings', 'Administrators configure the AI gap pipeline (domain taxonomy, quality thresholds, LLM prompt templates) and notification rules and templates (3.2.3).', 'Administrators use the taxonomy catalogue and tags, the platform API key pool and the agent AI connections; gap thresholds are environment settings (for example GAP_COUNTER_MIN_SIMILARITY), and prompts and e-mail templates are fixed in the code.', 'Scope as built.', '28/11/2026 (c186b3b5: platform API key pool)'], ['Work packages', 'Task packages 1-6 by layer and application: core API, AI microservice, student web application, advisor and administrator web applications, integration and deployment, documentation (3.2.g).', 'Work packages WP1-WP6 by product part and workflow (section 8; Report 2).', 'One web application serves all roles (first row); the packages follow the core workflows.', '06/12/2026 (d7d98a56: recorded in Report 1)'], ['Release and dissemination', 'Open-source platform named GapFinder, deployed on institutional infrastructure; gap corpus and evaluation rubric released as public benchmarks (3.3.d).', 'The platform is named LumiGap, as in the register title (3.1), and runs on an Azure virtual machine at https://lumigap.io.vn; no benchmark is released because the research experiment has not been run (Research Component Report).', 'Name follows the register title; hosting as built.', '26/11/2026 (a20b1e27: deployment to the virtual machine)'], ['Features added during development', 'Not in the register.', 'PayOS credit top-up (12/09/2026, 3085ebbd), literature matrix (23/09/2026, e23958a0), lecturer verification (26/09/2026, b26b7de1), collaborative LaTeX manuscript editor (14/10/2026, ed551b05), Gap Closure Protocol (16/10/2026, 4463dac2), GitHub connection (20/10/2026, 5ca50a7e), research projects with screening (30/10/2026, 09c89f27), ORCID linking (07/11/2026, edda3795), mentorship applications and manuscript integrity records (12/11/2026, f98705d8), LumiGap Agent with confirmed actions (03/12/2026, 664403ac), AI operations center for administrators (04/12/2026, 9bae9449), scheduled AI community posts (04/12/2026, 30cb6970), trend forecast of fast-growing topics (07/12/2026, c758c7fd), research briefs (07/12/2026, c4dca884), account invitations and session control, leaving a project and ownership transfer, mentor task assignment and chat inbox, GitHub binding and research sources, research outputs and publication attempts, project completion and reopening (07/12/2026, f889d915), re-screening proposals and integrity tools for reviewers with Crossref reference and DOI checks (07/12/2026, b6ba726b); see section 5.1 and Report 3.', 'Needs found during development.', '12/09/2026 - 07/12/2026 (first commit of each feature, listed in New content)'], ['Non-functional targets', '60 s per 10,000-word paper, 500 ms for 95% of requests, AES-256 at rest, 1,000 concurrent users and 50,000 submissions, 99% uptime and 95% for the AI service, 97% of monthly use cases without critical failure, critical flows within 5 user interactions, 70% unit test coverage (3.2.d).', 'The thresholds the team now uses are in Report 3, section 7; the register figures have not been measured and are not claimed.', 'No measurement yet.', '06/12/2026 (d7d98a56: recorded in Report 1; no code change)'], ['Research questions and method', 'RQ1-RQ3; ablation B1-B4 on at least 500 SE papers; experiment with 30 students and 5 mentors, Mann-Whitney U test (3.3).', 'Research Component Report: RQ-1 compares pipeline configurations on gap candidates and RQ-2 is a correlation study on gaps already decided by experts; no experiment with students is planned; the experiment has not been run yet.', 'Method narrowed to data the product already holds.', '18/11/2026 (6704038f: research evaluation flow)'], ['Domain scope', 'Software Engineering sub-fields only; other fields out of scope (3.3.c).', 'Evaluation focuses on software and computing research; papers of other fields can be searched, without equal validation quality (LI-03).', 'Scope as built.', '06/12/2026 (d7d98a56: recorded in Report 1; no code change)']], [15, 24, 31, 16, 14], 9),
])

bad = b.check_clean()
print("left-over guidance:", bad)
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab)
