import os, sys, re, json, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

HERE = os.path.dirname(os.path.abspath(__file__))
TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report4_Software_Design_Document_v2.docx"
OUT = sys.argv[1]
FIG = os.path.join(HERE, "fig")
SHOTS = r"D:\K9\lumi-gap-docs\docs\reports\screenshots"
REPO_DIR = r"D:\K9\lumi-gap-base"  # worktree checked out at the baseline commit
F = lambda n: os.path.join(FIG, n)
D = json.load(open(os.path.join(HERE, "r3_data.json"), encoding="utf8"))
CLS = json.load(open(os.path.join(HERE, "r4_classes.json"), encoding="utf8"))
for _r in CLS[1]:
    if _r[0] == "gapValidationService":
        _r[2] = "Optional expert validation (FR-20): " + _r[2][0].lower() + _r[2][1:]
    if _r[0] == "Prisma models":
        _r[2] = _r[2].rstrip(".") + "; ResearchPlan, ProjectWorkspaceRevision, ProjectFeasibilityAssessment, ProjectActivity (team assessment and research questions)."
_i = next(k for k, _r in enumerate(CLS[1]) if _r[0] == "Prisma models")
CLS[1][_i:_i] = [
    ["projectGapResearchService", "modules/projects/project-gap-research.service.ts",
     "Team assessment of a project gap: assess() records PROPOSED, IN_REVIEW, NEEDS_MORE_EVIDENCE, TEAM_SUPPORTED or REJECTED and allows TEAM_SUPPORTED only under BR-95; derive() adds a research question to the research plan from a TEAM_SUPPORTED gap (BR-96); revise() and link() return the assessment to PROPOSED (BR-97).",
     "assess(), derive(), revise(), link()"],
    ["gap support rules (literature.rules, closure-scope, gap-revision)", "modules/projects/literature.rules.ts, gap-closure/closure-scope.ts, projects/gap-revision.ts",
     "Feasibility guard for team support, closure guard, and NEEDS_MORE_EVIDENCE when a linked source or extraction changes.",
     "assertFeasibleForSupport(), assertGapNotClosed(), invalidateSourceAssessments()"],
]
BASE = "main 471cffb1"
BASE2 = "main 63a7ea51"  # module, worker, migration and model counts (lumi-gap-base checked out at 63a7ea51 on 07/12/2026)
TODAY = "06/12/2026"

# ---------- generated package listing (counted from the code)
mods = sorted(d for d in os.listdir(os.path.join(REPO_DIR, "apps/backend/src/modules")) if os.path.isdir(os.path.join(REPO_DIR, "apps/backend/src/modules", d)))
workers = sorted(f[:-10] for f in os.listdir(os.path.join(REPO_DIR, "apps/backend/src/workers")) if f.endswith(".worker.ts"))
feats = sorted(d for d in os.listdir(os.path.join(REPO_DIR, "apps/web/src/features")) if os.path.isdir(os.path.join(REPO_DIR, "apps/web/src/features", d)))
mob = sorted(d for d in os.listdir(os.path.join(REPO_DIR, "apps/flutter_mobile/lib/features")) if os.path.isdir(os.path.join(REPO_DIR, "apps/flutter_mobile/lib/features", d)))
aipy = sorted(f for f in os.listdir(os.path.join(REPO_DIR, "apps/ai-reviewer/app")) if f.endswith(".py"))
migs = [d for d in os.listdir(os.path.join(REPO_DIR, "apps/backend/prisma/migrations")) if os.path.isdir(os.path.join(REPO_DIR, "apps/backend/prisma/migrations", d))]
prisma_files = sorted(f for f in os.listdir(os.path.join(REPO_DIR, "apps/backend/prisma")) if f.endswith(".prisma"))
n_models = sum(len(re.findall(r"^model \w+", open(os.path.join(REPO_DIR, "apps/backend/prisma", f), encoding="utf8").read(), re.M)) for f in prisma_files)

b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["21 Oct – 10 Nov 2026", "A, M", "Nguyen Duc Hoang", "Completed Report 4 for LumiGap: C4 container and component views, package diagrams, physical ERDs, state machines and detailed design of WF-01..WF-05 at main 38bd889. Package and ERD sections updated for main 925f1ba and 38bd889 (screening, contribution evaluation, mentor access, tag catalog, For you feed). Workflow names aligned with the Review 2 commitment; diagram titles corrected."],
    ["16 Nov 2026", "A, M, D", "Nguyen Duc Hoang", "Restructured to the SEP490 Report 4 template v2 (ISO/IEC 29110 Software Design, ISO/IEC/IEEE 42010 views): UML component and deployment diagrams, ADR-01..ADR-04, technology stack, generated package listing; conceptual, logical (Chen ERD v1.2) and physical data models; core class design; four key interactions; algorithm pseudocode; API contract table; UI design; AI component design; design traceability. State machines and activity diagrams moved to Report 3. Code baseline: main 471cffb1. Core workflows reduced to WF-01..WF-04; the credit top-up flow (former WF-05) is labelled as supporting."],
    ["17 Nov 2026", "M", "Nguyen Duc Hoang", "Mobile app added to the component and deployment diagrams, runtime blocks, technology stack and package listing. Code baseline moved to main 0be3737 (no design change; the topic-watch module is listed with the corpus modules)."],
    ["25–28 Nov 2026", "M", "Nguyen Duc Hoang", "Code baseline moved to main 40b22ffc; Entity Dictionary 1.3 (3 new foreign keys not drawn: 54 of 123); ERD drawing unchanged and still valid (849 checks). Code baseline moved to main 8f638288 (no new migration, ERD unchanged): deployment view and diagram redrawn for the Azure virtual machine (Caddy, Docker Compose, deploy workflow, daily backup) at lumigap.io.vn; DevOps tools updated."],
    ["30 Nov – 03 Dec 2026", "M, D", "Nguyen Duc Hoang", "Code baseline moved to main 15d04066 (186 migrations, 251 models): ERD drawing unchanged and still valid (849 checks); Entity Dictionary 1.4 (7 new models outside the overview, 2 new foreign keys not drawn: 56 of 125); package listing adds the conferences, api-keys and files modules; key endpoints and AI component add conferences and the platform API key pool. Code baseline moved to main 7e66d811 (187 migrations; the new one widens the platform-key purpose check, no model change, ERD still valid): mobile component and external services add FCM push; activity diagrams of WF-01..WF-05 show the BR at each decision; state machines of VerificationEvidence and Submission use a choice pseudostate after the initial state; component diagram shows provided interfaces (lollipops), the database as a cylinder and dependencies as dashed arrows; conceptual ERD caption updated. Diagrams aligned with the SEP490 diagram rules: component diagram has a system boundary; class diagrams carry BR notes; the Unit Test workbook moved to the v2 template (LumiGap_Report5_Unit_Test.xlsx). Code re-checked on main 471cffb1: ORCID recovery removed from the identity responsibilities and the key endpoints; the OrcidRecoveryRequest table is kept, so the ERD does not change. Section 3.5 adds screenshots of UI-59 Conferences, UI-60 Admin > Conferences and UI-61 Admin > API keys taken on the production site. Section 3.1 adds the methods that perform each Submission and VerificationEvidence transition (main 471cffb1). Baseline main 471cffb1 (193 migrations, 254 models, 48 modules, counted at that commit); section 3.3 adds complexity and failure handling for A1 and A2."],
    ["04 Dec 2026", "A, M, D", "Nguyen Duc Hoang", "Code re-checked on main fc7b4d98 (PRs #167 to #170): module listing and schema counts taken on fc7b4d98; LumiGap Agent and the AI operations center added to the packages (agent, admin-ops), important tables (seven agent_* tables), API contract, AI component design and a new sequence diagram for the confirmed agent action. The logical ERD drawing is unchanged and does not show the agent tables."],
    ["04 Dec 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 2d16e2b5 (PRs #171 to #177): module listing and schema counts taken on main 2d16e2b5; scheduled AI community posts added to the packages (community-posts), important tables (three community_post_* tables), API contract and AI component design. The logical ERD drawing does not show these tables. affiliationVerificationService corrected: affiliation by document was retired on main e9828fb9."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 60cfdeda (PRs #176, #178): openapi.ts now also lists the scheduled community post routes (/admin/community-posts and /community-post-images), next to the agent and AI operations routes merged in PR #171; module listing and schema counts unchanged."],
    ["04 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main f89f36f1 (PR #180, tests only): no design change."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main a81873c5 (PR #179, section excerpts for mentor reviews): no new table, migration or endpoint; POST /submissions/mentor-feedback/preview also accepts selected sections. The UI design section states that no Figma file was produced."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Diagrams aligned with the Report 4 guideline: conceptual ERD redrawn in crow's foot notation; logical ERD redrawn in crow's foot as one diagram per domain (D1..D8, 47 tables with the 6 junction tables, 114 foreign keys; columns, keys and constraints measured on PostgreSQL 16 after prisma migrate deploy of main a81873c5); flowcharts added for A1 and A2 and A2 lines 1, 5 and 7 corrected to the code (no-evidence return, lowSample from minParentPapers, global veto only for a sample that is not low); 3.2 keeps five sequence diagrams for the four riskiest interactions, the LumiGap Agent sequence moved to 3.6."],
    ["06/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 35f91428 (204 migrations, 264 models): review_requests.template_version_id is now optional (mentor guidance without a template) with a CHECK that requires it for formal reviews, and human_reviews adds mentor_action, feedback_only and feedback_integrity_checks; conceptual and logical ERD D5 redrawn (ReviewTemplateVersion to ReviewRequest is now zero or one), logical measurement repeated (940 columns, 144 foreign keys, 111 CHECK, 5 UNIQUE, 79 unique indexes). PayOS sync, cancel and expiry sweep, the administrator write tools of the agent and the ops monitor added to 3.2, the API table and 3.6. The two WF-01 report worker sequences merged into one figure; 3.2 now has four sequence figures and the agent sequence is in 3.6. Generated counts taken on main 35f91428."],
    ["07/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 63a7ea51 (215 migrations, 269 models): the 11 new migrations were read from SQL; they add account_invitations, mentor_chat_reads, trend_forecast_runs, trend_forecast_topics and research_briefs and the nullable columns gap_analyses.research_question, gap_analyses.brief_id and mentorship_requests.accepted_scope, and change no drawn key or relationship. Modules research-briefs and academic-safety added to the package table; trend forecast and research brief routes added to the API table; trend forecast and research brief questions added to 3.6; capabilityService now grants GAP_VALIDATION to verified lecturers; API table adds the routes of FR-17, FR-24, FR-27, FR-36, FR-56, FR-68, FR-77, FR-87, FR-88 and FR-89. Generated counts taken on main 63a7ea51."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 85fd442e (PRs #204 to #210, no new migrations, schema unchanged): Crossref added to the external services of the component and deployment diagrams; endpoints of FR-90 (re-screening proposals) and FR-91 (review integrity tools) added to the API table."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 03a03b5c: WF-02 is Discover and assess research gaps; the project team records team support before a research question is derived (Report 3, FR-92, FR-93, BR-95..BR-97) and expert validation is optional (FR-20); projectGapResearchService and its rules added to the WF-02 classes, the project research endpoints to the API table, and FR-92 and FR-93 to the design traceability in place of FR-20, which is now Should."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Conceptual and logical ERD figures re-rendered with the baseline main 8c530090 (215 migrations, all replayed on PostgreSQL 16) and Entity Dictionary 1.5; the drawn tables, keys and relationships are unchanged."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Logical ERD pages D1..D8 re-laid out for readability: straight lines without bends, no line passing through a table, tables spaced so that markers and FK labels do not overlap; 0 line crossings on D1, D2, D4..D8 and 1 on D3. Tables, columns, foreign keys and cardinalities are unchanged."],
])
b.fill("II. Software Design Description", []) if "II. Software Design Description" in b.headings() else None
for h in b.headings():
    if h.startswith("II.") and h != "II. Software Design Description":
        b.fill(h, [])

comp_rows = [
    ["Mobile app", "Android and iOS client for discovery, trends, reports, gaps, conferences, projects with team chat and invitations, submissions list, communities and forum, review requests, bookmarks, notifications with FCM push, credits and profile, with Google sign-in (PKCE); opens the web app for other features.", "Flutter (Dart), Riverpod, go_router, Dio, flutter_secure_storage", "REST API (HTTPS JSON, SSE)"],
    ["Web client (SPA)", "User interface for every workflow; calls the API with a JWT bearer token; opens a WebSocket for manuscript co-editing.", "React 18, Vite 6, Tailwind, TanStack Query, Zustand; nginx", "REST API (HTTPS, sync); collaboration gateway (WSS, async)"],
    ["REST API", "Mounts every module under /api/v1, plus /health, /ready, /api-docs; authentication, capability checks, Zod validation, rate limits; business services; publishes jobs.", "Node 22, Express 5, Prisma 7", "PostgreSQL (SQL), Redis (BullMQ), file storage, AI reviewer, external services"],
    ["Collaboration gateway", "Real-time co-editing of LaTeX files between project members (Yjs updates persisted in manuscript_updates).", "ws + Yjs, inside the API process", "Web client (WSS); PostgreSQL"],
    ["Background workers", "13 BullMQ worker processes: report, gaps, ai-jobs, embedding, paper-analysis, notification, corpus-validation, community-summary, manuscript-compile, sync, openalex-ingest, tagging, topic-backfill.", "Node 22 (backend image), BullMQ", "Redis (consume jobs), PostgreSQL, LLM providers, OpenAlex, SMTP, AI reviewer, compiler"],
    ["AI reviewer service", "Internal service for paper review, format check, pre-review and text extraction (X-Internal-Key); also hosts a standalone reviewer UI.", "Python 3.12, FastAPI, SQLite", "Gemini or OpenAI (AI_PROVIDER)"],
    ["LaTeX compiler", "Sandboxed LaTeX compilation; optional (COMPILER_NOT_CONFIGURED when no URL is set).", "apps/backend/compiler (server.py, sandbox.c)", "manuscript-compile worker (HTTP)"],
    ["PostgreSQL 16 + pgvector", f"System of record ({n_models} Prisma models, {len(migs)} SQL migrations) and vector similarity search.", "pgvector/pgvector:0.8.1-pg16", "API, workers"],
    ["Redis 7", "Job queues, LLM response cache, optional rate-limit store, worker heartbeats.", "redis:7-alpine, ioredis, BullMQ", "API, workers"],
    ["File storage", "PDFs, submission revisions, verification evidence, profile images.", "Local volume, Cloudflare R2 (S3 API) or Cloudinary (STORAGE_PROVIDER)", "API, workers"],
]
b.fill("1.1 System Architecture", [
    ("p", "**Architecture style.** A modular monolith API with separate worker processes: one Express application holds all business modules, long-running AI and ingestion work runs in BullMQ workers, and two process boundaries exist only where the runtime differs (Python AI reviewer) or the input is untrusted (LaTeX compiler). The reasons are recorded in ADR-01 and ADR-03."),
    ("fig", F("R4_Component_Diagram.png"), "UML component diagram of the LumiGap runtime blocks", 16),
    ("table", "Runtime blocks", ["Component", "Responsibility", "Technology", "Communicates with"], comp_rows, [16, 40, 20, 24], 9),
])

b.fill("1.2 Deployment View", [
    ("p", "docker-compose.yml defines the whole stack for local and test environments (PostgreSQL, Redis, the API, the web client, the AI reviewer and every worker). "
          "Production uses the same file with the override deploy/vps/docker-compose.vps.yml on one Azure virtual machine (Ubuntu Server 24.04 LTS): only Caddy publishes ports 80 and 443 and obtains Let's Encrypt certificates for lumigap.io.vn and api.lumigap.io.vn; PostgreSQL, Redis, the API, the web client, the AI reviewer and the 12 worker containers are reachable only inside the Docker network; the API and workers run the compiled JavaScript with node. "
          "The deploy workflow (.github/workflows/deploy-azure.yml) runs the typecheck on every push to main that changes code, connects to the virtual machine with an SSH key restricted to deploy/vps/deploy.sh (git pull --ff-only, docker compose up -d --build) and checks /ready. "
          "The migrate service applies the migrations before the API starts, and deploy/vps/backup-db.sh makes a daily database dump. The older Jenkinsfile pipeline (lumigap.uk) is still in the repository but is not used by this deployment. Report 6, section 2, describes the installation steps."),
    ("fig", F("R4_Deployment_Diagram.png"), "UML deployment diagram of the production environment (Azure virtual machine)", 16),
    ("table", "Environments", ["Environment", "Where", "What runs", "Notes"], [
        ["Local / test", "docker-compose.yml on a developer machine", "postgres (host port 5433), redis (6379), backend (4000), web (8080), ai-reviewer (8001), 12 worker services, one-shot jwt-keys and migrate; libretranslate (profile translation) and seed (profile seed) only on request", "Single command start; seed data for demo accounts"],
        ["CI", "GitHub Actions (ubuntu-latest)", "PostgreSQL (pgvector) and Redis service containers; migrations, typecheck, unit and integration tests", "The separate deploy workflow deploys main after its own typecheck"],
        ["Production", "One Azure virtual machine (docker-compose.yml + deploy/vps override)", "caddy (80, 443), web, backend, postgres, redis, ai-reviewer, 12 workers; one-shot migrate and jwt-keys", "https://lumigap.io.vn and https://api.lumigap.io.vn; LibreTranslate, the manuscript-compile worker and the LaTeX compiler are not started; daily pg_dump"],
    ], [14, 22, 40, 24], 9),
])

def adr(rows):
    return ("table", "Architecture decision " + rows[0][1].split(" ")[0], ["Field", "Content"], rows, [22, 78])


b.fill("1.3 Architecture Decisions", [
    ("p", "ADR-04 is the team's recorded decision (docs/adr/0001-collaborative-latex.md). ADR-01..ADR-03 were reconstructed from the code and must be confirmed by the team; their rejected alternatives describe the options visible in the design, not a recorded comparison."),
    ("h4", "ADR-01 Modular monolith API with BullMQ worker processes"),
    adr([["ADR ID and title", "ADR-01 Modular monolith API with BullMQ worker processes"],
         ["Context", "AI reports, gap analyses, embeddings and OpenAlex ingestion take seconds to hours and call rate-limited external services; HTTP requests must stay short and credits must be refunded on failure."],
         ["Decision", "Keep all business modules in one Express application; run long work as BullMQ jobs in separate worker processes built from the same image; store job state in PostgreSQL rows (queued, generating/analyzing, ready, failed)."],
         ["Rejected alternatives", "One microservice per domain (more deployment and data-consistency work for a five-person team); running AI calls inside the request (timeouts, no retry or refund)."],
         ["Consequences / trade-offs", "Simple deployment and shared code; retries, backoff and stuck-job sweeps are needed; workers scale per queue but share the database."],
         ["Status", "Implemented; to be confirmed by the team as a recorded decision."]]),
    ("h4", "ADR-02 PostgreSQL with pgvector as the single data store"),
    adr([["ADR ID and title", "ADR-02 PostgreSQL with pgvector for relational data and vector search"],
         ["Context", "Reports and gaps need semantic retrieval over the corpus, joined with relational data (projects, credits, reviews)."],
         ["Decision", "Store embeddings in PostgreSQL with pgvector (HNSW index with cosine distance) next to full-text search (GIN), accessed through Prisma and raw SQL."],
         ["Rejected alternatives", "A separate vector database (second store to back up and keep consistent)."],
         ["Consequences / trade-offs", "One backup and one transaction boundary; vector search performance depends on PostgreSQL tuning (risk R-04 in Report 2 is about providers, query plans are checked in testing)."],
         ["Status", "Implemented; to be confirmed by the team."]]),
    ("h4", "ADR-03 Separate Python AI reviewer service"),
    adr([["ADR ID and title", "ADR-03 Separate Python service for PDF review and format checking"],
         ["Context", "PDF layout and text extraction rely on Python libraries (pypdf, pdfplumber, docling-core, tesseract OCR)."],
         ["Decision", "Run the AI reviewer as an internal FastAPI service called over HTTP with an X-Internal-Key header and fixed timeouts (5 s presets, 60 s format check, 180 s review)."],
         ["Rejected alternatives", "Re-implementing PDF analysis in Node."],
         ["Consequences / trade-offs", "Two runtimes to build and deploy; in production the service runs as its own container on the virtual machine (section 1.2)."],
         ["Status", "Implemented in docker-compose; production deployment open."]]),
    ("h4", "ADR-04 Native collaborative LaTeX editor with isolated compilation"),
    adr([["ADR ID and title", "ADR-04 (repository ADR 0001) Native collaborative LaTeX with durable snapshots and isolated compilation"],
         ["Context", "Project members need simultaneous manuscript editing inside LumiGap; imported files and compile input are untrusted."],
         ["Decision", "Option A: CodeMirror 6 + Yjs with an authenticated WebSocket gateway in the API, PostgreSQL persistence of updates and snapshots, and a separate disposable compiler."],
         ["Rejected alternatives", "Option B: licensed self-hosted Overleaf Server Pro (separate stack, licence, permission mapping). Option C: hand-off to Overleaf Cloud (fails the in-product editing requirement)."],
         ["Consequences / trade-offs", "Moderate editor and gateway work and substantial compiler-security work; reuses LumiGap identity, policy and storage."],
         ["Status", "Accepted 14/10/2026; Option A implemented with a custom ws gateway (Hocuspocus not used)."]]),
])

b.fill("1.4 Technology Stack", [
    ("table", "Technology stack", ["Group", "Technology and version", "Purpose", "Reason"], [
        ["Mobile", "Flutter (Dart SDK ^3.12), Riverpod 3, go_router 17, Dio 5, flutter_secure_storage, fl_chart, flutter_markdown", "Android and iOS client", "Shares the REST API with the web client"],
        ["Frontend", "React 18.3, Vite 6.4, TypeScript 5.9, Tailwind CSS 3.4, React Router 6.30, TanStack Query 5, Zustand 5, CodeMirror 6 + Yjs 13.6, KaTeX, pdfjs-dist, recharts", "Web client and manuscript editor", "–"],
        ["Backend", "Node.js 22, Express 5.2, Prisma 7.10 (@prisma/adapter-pg), Zod, BullMQ, ioredis, ws, pino", "REST API, workers, collaboration gateway", "One language across web and API (shared types package)"],
        ["AI", "Google Gemini (@google/genai; models from GEMINI_MODEL_FAST / GEMINI_MODEL_DEEP; 768-dimension embeddings), optional Ollama, user-supplied Gemini or OpenAI-compatible endpoints; Python 3.12 + FastAPI AI reviewer", "Reports, gaps, review, embeddings", "See ADR-03"],
        ["Data", "PostgreSQL 16 + pgvector 0.8.1, Redis 7, local / Cloudflare R2 / Cloudinary storage", "System of record, queues, files", "See ADR-02"],
        ["DevOps", "pnpm 11.3, Turborepo 2, Docker / Docker Compose, Caddy 2, nginx 1.27 (web image), GitHub Actions (CI and deploy)", "Build, CI, deployment", "The Jenkinsfile is kept but not used by the current deployment"],
        ["Test", "Vitest, supertest, Playwright, pytest, flutter_test", "Unit, integration, browser, AI-reviewer and mobile widget tests", "–"],
    ], [12, 46, 22, 20], 9),
])

pkg_rows = []
GROUP = {"auth": "Identity", "academic-profiles": "Identity", "identity": "Identity", "verification": "Identity", "authorization": "Identity", "user-ai": "Identity", "github": "Identity",
         "papers": "Corpus", "search": "Corpus", "retrieval": "Corpus", "embeddings": "Corpus", "knowledge": "Corpus", "scoring": "Corpus", "literature": "Corpus", "bookmarks": "Corpus",
         "api-sync": "Corpus", "trends": "Corpus", "conferences": "Corpus", "taxonomy": "Corpus", "tags": "Corpus", "topic-backfill": "Corpus", "topic-watch": "Corpus",
         "llm": "AI analysis", "mcp": "AI analysis", "reports": "AI analysis (WF-01)", "gaps": "AI analysis (WF-02)", "gap-closure": "AI analysis (WF-02)", "quality": "AI analysis", "ai-jobs": "AI analysis",
         "projects": "Collaboration", "workspaces": "Collaboration", "communities": "Collaboration", "forum": "Collaboration", "recruitment": "Collaboration", "personalization": "Collaboration",
         "submissions": "Submission and review (WF-03)", "reviews": "Submission and review (WF-03)", "credits": "Operations (credits)", "notifications": "Operations", "audit": "Operations",
         "admin": "Operations", "api-keys": "Operations", "files": "Operations", "pipeline": "Operations", "evaluation": "Operations", "analytics": "Operations", "home": "Operations", "agent": "AI assistant", "admin-ops": "Operations", "community-posts": "Operations", "academic-safety": "Identity", "research-briefs": "Collaboration"}
from collections import defaultdict
grp = defaultdict(list)
for m in mods:
    grp[GROUP.get(m, "Other")].append(m)
RESP = {"Identity": "Registration, login, token rotation, Google OIDC, ORCID linking and public-record import, academic profiles and lecturer verification (WF-04), academic profile reports and appeals, capabilities, personal AI connections, GitHub connection.",
        "Corpus": "Papers, search and retrieval, embeddings, RAG chunks, scoring, literature corpora, bookmarks, OpenAlex sync and ingestion, taxonomy, tags and tag suggestions, topic backfill, trends and the weekly trend forecast (FR-86), conference calls for papers and discovery.",
        "AI analysis": "LLM providers and cache, MCP tools for deep reports, quality evaluation, AI run tracking.",
        "AI analysis (WF-01)": "Report creation, RAG pipeline, evidence collection, artifact status.",
        "AI analysis (WF-02)": "Gap analysis pipeline, directions, optional expert validation (FR-20), Gap Closure Protocol; the team assessment, team support and research questions of a project gap (FR-92, FR-93) are in the projects module.",
        "Collaboration": "Research briefs (FR-85), research projects (members, mentorship, screening, contribution evaluation, integrity cases, chat), manuscript workspaces, communities, forum, recruitment, For you feed.",
        "Submission and review (WF-03)": "Submissions and revisions, AI pre-review queueing, review requests, assignments, human reviews, templates, peer-review access rules.",
        "Operations (credits)": "Credit ledger, credit policy, PayOS top-up (supporting flow).",
        "Operations": "Notifications, audit log, admin user management, platform API key pool, file uploads, pipeline status, evaluation, analytics, home dashboard, AI operations early warnings (FR-82), scheduled AI community posts (FR-84).",
        "AI assistant": "LumiGap Agent (FR-79..FR-81, FR-83): conversations, read-only tools, actions that run only after the user confirms them, long-term memories recalled with pgvector, rules, personas and the agent AI connection.",
        "Other": "–"}
for g in ["Identity", "Corpus", "AI analysis", "AI analysis (WF-01)", "AI analysis (WF-02)", "AI assistant", "Collaboration", "Submission and review (WF-03)", "Operations (credits)", "Operations", "Other"]:
    if grp.get(g):
        pkg_rows.append([f"backend modules - {g}: " + ", ".join(grp[g]), RESP[g]])
pkg_rows += [["backend core: app.ts, server.ts, routes, config, common, infrastructure, generated", "Express app and router table, environment validation, middleware (auth, validate, rate limit, upload), Prisma client, BullMQ queues, Redis, storage providers, logger, readiness."],
             [f"backend workers ({len(workers)}): " + ", ".join(workers), "One BullMQ consumer process each."],
             [f"web features ({len(feats)}): " + ", ".join(feats), "Feature folders of the React client (API clients, hooks, components)."],
             [f"mobile app features ({len(mob)}): " + ", ".join(mob), "Flutter feature folders (data, providers, presentation) in apps/flutter_mobile/lib/features; core holds config, network (Dio client), router, storage, theme and i18n."],
             ["web shell: main.tsx, App.tsx, routes, layouts, pages, components, services, stores, i18n, theme", "Bootstrap, lazy route table, layouts, shared UI primitives, axios client with token refresh, translations."],
             [f"ai-reviewer app ({len(aipy)} Python files)", "FastAPI entry, internal routes, review and format-check logic, PDF extraction, PDF-to-LaTeX, SQLite access, security."],
             ["packages/shared-types", "TypeScript contracts shared by backend and web."]]
b.fill("1.5 Package / Module Structure", [
    ("p", f"Generated listing: folder names were read from the repository with a Python script (os.listdir) on {BASE2}, {TODAY}. Counts: {len(mods)} backend modules, {len(workers)} worker entry points (12 have a Docker Compose service; manuscript-compile has none), {len(feats)} web feature folders, {len(aipy)} AI-reviewer Python files. "
          "The grouping into bounded contexts is the team's; it matches section 1.1 (modules call each other through services; workers reuse the same modules)."),
    ("table", "Packages and modules", ["Package / module", "Responsibility"], pkg_rows, [52, 48], 9),
])

b.fill("2.1 Conceptual Data Model", [
    ("p", "The conceptual model shows what the business manages, without data types, keys or join tables. It is the same 41-entity scope as the logical ERD (39 strong and 2 weak entities in eight domains). Cardinalities read as business sentences, for example: one user places many payment orders; one submission has many revisions; one review request is assessed by many human reviews. "
          "The diagram uses crow's foot notation: || exactly one, o| zero or one, |{ one or many, o{ zero or many, read from the entity at the other end. Entities with many relationships (User, Project) are drawn larger so that the line ends stay apart. One page per domain is kept in docs/diagrams/LumiGap_ERD_Conceptual_CrowsFoot.drawio."),
    ("fig", F("R4_Conceptual_ERD_CrowsFoot.png"), "Conceptual ERD (crow's foot, no attributes, keys or junction tables)", 16.5),
    ("table", "Main business entities", ["Entity", "Definition", "Key business attributes"], [
        ["User", "A person with an account on LumiGap.", "e-mail, system role, account status"],
        ["AcademicProfile", "The academic identity of a user.", "academic role, institution, position, verification status"],
        ["VerificationEvidence", "Evidence submitted to verify a lecturer position or affiliation.", "status, revision, decision"],
        ["Paper", "A scholarly work in the corpus.", "title, abstract, year, DOI"],
        ["Report", "An analytical report generated from evidence.", "question, depth, status"],
        ["GapAnalysis / ResearchGap", "An analysis run and the candidate gaps it produced; a project gap also carries the team's assessment.", "topic, status; title, rationale, validation status, assessment status"],
        ["GapValidation", "One expert's vote on a gap (optional expert validation).", "decision"],
        ["Project", "A research team workspace.", "title, status, visibility"],
        ["Submission / SubmissionRevision", "An artefact submitted for review and its immutable versions.", "status; revision number, file"],
        ["ReviewRequest / HumanReview", "An invitation to review and the review rounds.", "status, due date; outcome, responses"],
        ["ReviewTemplate / ReviewTemplateVersion", "A rubric and its published versions.", "scope; criteria"],
        ["CreditTransaction / PaymentOrder", "Credit ledger entries and PayOS top-up orders.", "amount, action; order code, status"],
        ["Community / ForumPost / ForumComment", "Academic groups and their discussions.", "name; thread type, content"],
    ], [26, 44, 30], 9),
    ("p", "Business rules that govern relationships: BR-09 (when expert validation is requested, two distinct experts decide it), BR-95 (team support needs reviewed supporting evidence and a feasibility assessment), BR-10 (members join a project only through invitations), BR-12 (a formal review needs a verified lecturer and a published template version; a mentor guidance request needs no template, BR-79), BR-13 (one pending verification request per user), BR-16 (a paid order credits once)."),
])

b.fill("2.2 Logical Data Model", [
    ("p", "The logical model has 269 application tables on main 63a7ea51, unchanged on main 85fd442e (264 on main 35f91428); more than 25, so it is drawn as one crow's foot diagram per domain (D1 to D8, the same domains as the conceptual model). The eight diagrams show the 41 business tables and the 6 junction tables that realise the N:M relationships (report_papers, gap_analysis_papers, research_gap_papers, project_members, project_papers, community_memberships), with 114 foreign keys. "
          "Columns, types, NOT NULL, primary keys, foreign keys, single-column UNIQUE and the CHECK and UNIQUE constraints on the shown columns were measured from PostgreSQL 16 after prisma migrate deploy of main 35f91428 (204 migrations): 940 columns, 144 foreign keys, 111 CHECK and 5 UNIQUE constraints, 79 unique indexes on the 47 tables. The 11 migrations from main 35f91428 to main 63a7ea51 were read from their SQL instead of measured again: they add 5 tables that are not drawn (account_invitations, mentor_chat_reads, trend_forecast_runs, trend_forecast_topics, research_briefs) and, on the drawn tables, the nullable columns gap_analyses.research_question, gap_analyses.brief_id (foreign key to research_briefs) and mentorship_requests.accepted_scope (jsonb); no drawn key or relationship changed. A full replay of all 215 migrations of main 8c530090 on PostgreSQL 16 (08/12/2026) confirmed this: the 47 drawn tables, their keys and relationships are the same, and the diagrams now carry that baseline. Each table shows its key, the foreign keys of the drawn relationships and the business attributes of the Entity Dictionary; the count of other constraints is given in the table and the full list is in the physical schema (2.3). "
          "Tables of another domain are drawn grey and dashed with their primary key only; tables with many foreign keys are drawn larger so that the line ends stay apart. Source: docs/diagrams/LumiGap_ERD_Logical_CrowsFoot.drawio (one page per domain). The agent_* and community_post_* tables are outside the 47 drawn tables and are described in the table below."),
    ("fig", F("R4_Logical_ERD_D1_identity.png"), "Logical ERD D1: identity and academic verification (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D2_corpus.png"), "Logical ERD D2: scholarly corpus (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D3_analysis.png"), "Logical ERD D3: research analysis (AI) (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D4_project.png"), "Logical ERD D4: projects and collaboration (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D5_review.png"), "Logical ERD D5: manuscript and peer review (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D6_community.png"), "Logical ERD D6: community and forum (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D7_credit.png"), "Logical ERD D7: credits and payments (crow's foot)", 16),
    ("fig", F("R4_Logical_ERD_D8_ops.png"), "Logical ERD D8: notifications and system operations (crow's foot)", 16),
    ("table", "Important tables", ["Table", "Description", "Primary key", "Foreign keys", "Constraints / indexes"], [
        ["users", "Accounts", "id (UUID)", "accountStatusChangedById -> users", "unique e-mail"],
        ["agent_conversations, agent_messages", "Agent conversations and their messages (FR-79)", "id (UUID)", "userId -> users (ON DELETE CASCADE); conversationId -> agent_conversations (ON DELETE CASCADE)", "unique (conversation_id, role, client_key): one answer per user message"],
        ["agent_actions", "Changes proposed by the agent, run after confirmation (FR-80)", "id (UUID)", "userId -> users; conversationId -> agent_conversations (both ON DELETE CASCADE)", "status PENDING / CONFIRMED / REJECTED / FAILED / EXPIRED (no CHECK); index (user_id, status)"],
        ["agent_memories", "Long-term memories of one user (FR-81)", "id (UUID)", "userId -> users (ON DELETE CASCADE)", "unique (user_id, content_hash); embedding vector(768)"],
        ["agent_settings, agent_rules", "Persona, instructions, habits and rules of one user (FR-81)", "user_id / id (UUID)", "userId -> users (ON DELETE CASCADE)", "persona default assistant"],
        ["community_post_schedules", "Schedules of AI community posts (FR-84)", "id (UUID)", "categoryId, researchCommunityId -> communities; authorId -> users (all ON DELETE CASCADE)", "CHECK language in (vi, en); CHECK instructions <= 1000 characters; index (enabled, next_run_at)"],
        ["community_post_runs, community_post_images", "One run of a schedule and the stored illustration (FR-84)", "id (UUID)", "scheduleId -> community_post_schedules (ON DELETE CASCADE); postId -> forum_posts, imageId -> community_post_images (ON DELETE SET NULL)", "CHECK status in (QUEUED, RUNNING, PUBLISHED, SKIPPED, FAILED); CHECK trigger in (SCHEDULE, MANUAL); CHECK mime_type in (image/png, image/jpeg, image/webp)"],
        ["agent_ai_connections", "AI connections used only by the agent (FR-83)", "id (UUID)", "createdById -> users (ON DELETE SET NULL)", "partial unique index: at most one active; CHECK provider in (gemini, openai-compatible); key stored encrypted"],
        ["reports", "Analytical reports (WF-01)", "id", "userId -> users; projectId -> projects; creditTransactionId -> credit_transactions", "status queued / generating / ready / failed (no CHECK)"],
        ["gap_analyses, research_gaps", "Gap analysis runs and candidate gaps (WF-02)", "id", "userId, projectId, analysisId", "validation_status default CANDIDATE; assessment_status default PROPOSED (gap_assessment_check)"],
        ["submissions, submission_revisions", "Submissions and immutable revisions (WF-03)", "id", "projectId; submissionId; currentRevisionId (not unique)", "revision number per submission"],
        ["review_requests, reviewer_assignments, human_reviews", "Review workflow (WF-03)", "id", "submission, revision, reviewer, template version", "status CHECK on review_requests"],
        ["verification_evidence", "Lecturer and affiliation verification (WF-04)", "id", "userId; institutionId; previousRequestId", "status CHECK"],
        ["credit_transactions, payment_orders", "Credit ledger and PayOS orders (credit top-up)", "id", "userId; orderId", "unique idempotency key; unique order code"],
        ["paper_authors, paper_topics", "Weak entities of papers", "(paper_id, position)", "paperId -> papers; authorId / topicId (nullable)", "–"],
    ], [18, 22, 12, 28, 20], 9),
    ("p", "**Deliberate denormalisation.** Eight foreign keys copy a fact that is reachable through drawn relationships, for example human_reviews.submission_id (also reachable through the review request) and review_requests.project_id; they exist for access checks and simple queries. They are listed as category C in the Entity Dictionary."),
    ("p", "**Identifier rule.** Every strong entity uses a UUID primary key generated by the application; legacy 24-character identifiers are still accepted on input. PayOS orders use a numeric order code, and credit charges use idempotency keys such as payos:<orderCode>."),
])

b.fill("2.3 Physical Schema", [
    ("p", f"Generated from the code: the physical schema is defined by {len(prisma_files)} Prisma schema files in apps/backend/prisma and {len(migs)} SQL migrations in apps/backend/prisma/migrations (counted on {BASE2}, {TODAY}; {n_models} models). "
          "Foreign keys and unique constraints were taken from the migrations by replaying them in order with a Python script (the same input as the ERD validation). A schema-only dump (pg_dump --schema-only) of the release database should be attached as an appendix when the release is tagged."),
    ("table", "Important indexes", ["Index", "Table", "Type", "Reason"], [
        ["paper_chunks_embedding_idx", "paper_chunks", "HNSW, vector_cosine_ops", "Semantic retrieval for reports and gaps"],
        ["paper_chunks_text_idx", "paper_chunks", "GIN on to_tsvector('simple', text)", "Keyword retrieval and fallback when embedding fails"],
        ["papers_search_document_gin", "papers", "GIN on search_document", "Full-text paper search"],
        ["academic_profiles_research_classification_gin", "academic_profiles", "GIN on research_classification (JSON)", "Lecturer and mentor matching by research classification"],
        ["Unique constraints (321 in total)", "various", "UNIQUE", "Idempotency keys, order codes, one membership per user and project, one pending verification"],
    ], [30, 18, 24, 28], 9),
    ("p", "Differences between the schema and the logical ERD: status values that are allowed but never written (for example Submission accepted/rejected/withdrawn; PaymentOrder cancelled and expired are written since main 35f91428) and three relationships that are 1:1 in business terms but 1:N in the database (accepted answer, current revision, resubmission) are documented in the Entity Dictionary."),
])

TYPE = lambda n: ("Controller / router" if re.search(r"Router|Controller", n) else "Worker" if "worker" in n.lower() else "Entity (Prisma models)" if n.startswith("Prisma") else
                  "Domain rules" if re.search(r"rules|helpers|policy|access", n) else "Client / adapter" if re.search(r"[Cc]lient|provider|Storage", n) else "UI" if re.search(r"Page|page|UI|ui|Api\b|api", n) else "Service")
BRMAP = [("reportService", "BR-03, BR-06"), ("creditService", "BR-04"), ("ragService", "BR-07"), ("report.worker", "BR-07"), ("gapsService", "BR-03, BR-06, BR-08"),
         ("gap evidence", "BR-08"), ("gapValidation", "BR-09"), ("gap-validation.rules", "BR-09"), ("projectGapResearchService", "BR-95, BR-96, BR-97"), ("gap support rules", "BR-95, BR-97"), ("capabilityService", "BR-09, BR-12"), ("reviewRequestService", "BR-12"),
         ("reviewService", "BR-12"), ("peer-review-access", "BR-12"), ("academicProfileService", "BR-13"), ("lecturerVerificationService", "BR-13"), ("payosService", "BR-04, BR-16")]
cls_rows = []
for wf, tb in enumerate(CLS, 1):
    for r in tb:
        name = r[0]
        if TYPE(name) == "UI":
            continue
        br = next((v for k, v in BRMAP if k in name), "–")
        cls_rows.append([f"{name} ({'credit top-up' if wf == 5 else 'WF-0' + str(wf)})", TYPE(name), r[2], br])
b.fill("3.1 Core Class Design", [
    ("p", "The backend follows a router / controller / service / Prisma model pattern per module; business rules live in services and in small pure rule modules (for example academic-review.rules.ts, gap-validation.rules.ts) so that they can be unit-tested. The two figures show the core of WF-01 (generation pipeline) and WF-03 (submission and review); the class diagrams of the other workflows follow the same pattern and are kept in docs/diagrams/report4."),
    ("fig", F("R4_WF01_Class_b.png"), "Class diagram: WF-01 report generation pipeline; notes name the BR each class implements", 15.5),
    ("fig", F("R4_WF03_Class_a.png"), "Class diagram: WF-03 submission and review; the note names the BR the router enforces", 15),
    ("table", "Core classes and modules", ["Class", "Type", "Responsibility", "BR implemented"], cls_rows, [26, 14, 46, 14], 9),
    ("p", "The class diagrams do not draw the state-changing operations. The table below names the method that performs each transition of the Submission and VerificationEvidence state machines (Report 3, section 4.4, tables Submission transitions and VerificationEvidence transitions), checked on main 471cffb1."),
    ("table", "Transitions and the methods that perform them", ["Entity", "Transition", "Method (file)"], [
        ["Submission", "[start] -> submitted", "submissionService.create (submissions/submission.service.ts)"],
        ["Submission", "submitted -> ready_for_review", "submissionService.processAiPreReview (submissions/submission.service.ts)"],
        ["Submission", "-> under_review", "reviewRequestService.create, reviewRequestService.acceptExternalInvitation (reviews/review-request.service.ts)"],
        ["Submission", "-> under_review / revision_requested / completed / revised (recomputed)", "refreshSubmissionReviewStatus (reviews/peer-review-access.ts)"],
        ["Submission", "-> revised", "submissionService.createVersion, submissionService.addRevision (submissions/submission.service.ts)"],
        ["VerificationEvidence", "[start] -> PENDING; NEEDS_MORE_INFORMATION -> superseded, new PENDING", "submitLecturerVerification (academic-profiles/lecturer-verification.service.ts)"],
        ["VerificationEvidence", "[start] -> VERIFIED (institutional e-mail)", "institutionalEmailVerificationService.verifyChallenge (academic-profiles/institutional-email-verification.service.ts)"],
        ["VerificationEvidence", "PENDING -> VERIFIED / NEEDS_MORE_INFORMATION / REJECTED", "academicProfileService.decideVerification (academic-profiles/academic-profile.service.ts)"],
        ["VerificationEvidence", "PENDING / NEEDS_MORE_INFORMATION -> INVALIDATED", "academicProfileService.updateMine (academic-profiles/academic-profile.service.ts)"],
    ], [20, 36, 44], 9),
])

b.fill("3.2 Key Interactions", [
    ("p", "Four interactions were chosen because they are the riskiest: asynchronous AI work with credits, an external payment callback, a state change that must stay immutable, and an access decision by an administrator."),
    ("p", "**(1) WF-01 report generation in the worker.** Risk: a paid AI job can fail half way. The worker claims the row atomically (queued or generating -> generating), builds the evidence pack, generates with the LLM (cache first), and persists the report; when no evidence is found or retries are exhausted, the report is failed and the credits are refunded exactly once (BR-04, BR-07)."),
    ("fig", F("R4_WF01_Seq_Worker.png"), "Sequence: WF-01 report worker: claim, retrieve, generate, persist, notify", 16),
    ("p", "**(2) Credit top-up: PayOS webhook (supporting flow).** Risk: forged or replayed callbacks. The webhook verifies the signature with the checksum key, requires code 00 and an amount equal to the order, adds credits with the idempotency key payos:<orderCode> and marks the order paid; a wrong signature returns HTTP 400 and a replay adds nothing (BR-16). Since main 35f91428 a link expires after PAYOS_ORDER_TTL_MINUTES (default 15); the owner can sync or cancel a pending order, both of which ask PayOS first, and the notification worker reconciles pending orders past the expiry every minute (BR-81). A payment that PayOS confirms is credited once even when the order was already closed (BR-82)."),
    ("fig", F("R4_WF05_Seq_b.png"), "Sequence: PayOS webhook processing (credit top-up)", 13),
    ("p", "**(3) WF-03 structured review round.** Risk: a submitted round must not change and the reviewer must be eligible. Saving a draft sets IN_REVIEW; submitting computes the outcome (COMPLETED or REVISION_REQUESTED) and refreshes the submission status; edits after submission are refused (BR-12, MSG36)."),
    ("fig", F("R4_WF03_Seq_Review_b.png"), "Sequence: WF-03 review round", 13),
    ("p", "**(4) WF-04 verification decision.** Risk: two administrators or a stale request. The decision updates the request only while it is PENDING (guarded update), then updates the profile and the lecturer capabilities; a non-admin gets HTTP 403 (BR-13)."),
    ("fig", F("R4_WF04_Seq_b.png"), "Sequence: WF-04 administrator decision", 14),
])

b.fill("3.3 Algorithm Design", [
    ("p", "Two algorithms are LumiGap's own logic rather than a single API call: the evidence-grounded report pipeline and the under-explored test used to accept a research gap. The LLM call itself is a provider API; the team's work is the evidence pack, the citation checks, the statistical test and the failure handling."),
    ("h4", "A1 Evidence-grounded report pipeline (rag.service.ts runRagPipeline)"),
    ("p", "1  load report r; if r.status = ready then return (idempotent replay)\n"
          "2  claim r: update status to generating only if status in {queued, generating}; if no row updated then return\n"
          "3  try qv <- embed(r.query) except qv <- none (fall back to text retrieval)\n"
          "4  P <- selected papers of r in their order\n"
          "5  P <- P + retrieve(qv, r.query, scope) until maxEvidencePapers   (vector + keyword)\n"
          "6  save P as r.evidenceSnapshot\n"
          "7  if P is empty then markFailed(r, no evidence); refundOnce(r); return\n"
          "8  prompt <- buildPrompt(r.query, numbered P, trend metrics)\n"
          "9  out <- cachedGenerate(prompt)             (deep mode: tool calls; on truncation or malformed output use the classic prompt)\n"
          "10 reject out if markdown missing or shorter than 50 characters (content error)\n"
          "11 accept only citations [n] with 1 <= n <= |P|; record unsupported percentages in groundingChecks (never fail)\n"
          "12 in one transaction: store markdown, gaps, model and prompt version, status ready; link grounding papers\n"
          "13 if out came from the cache then refund the charge once\n"
          "14 on exception: retry with backoff (5 attempts); after the last attempt markFailed(r) and refundOnce(r)"),
    ("h4", "A2 Under-explored test for a candidate gap (gap-evidence.ts)"),
    ("p", "1  input: corpus size N, papers with topic A nA, with topic B nB, with both nAB; number of tests k; thresholds minParentPapers, maxRatio = 0.5, alpha = 0.05; if N <= 0 or min(nA, nB) <= 0 then return not under-explored (no evidence)\n"
          "2  E <- nA * nB / N                       (expected intersection if A and B were independent)\n"
          "3  R <- nAB / E                           (observed / expected)\n"
          "4  p <- PoissonCDF(nAB; E)\n"
          "5  lowSample <- min(nA, nB) < minParentPapers\n"
          "6  underExplored <- not lowSample and R <= maxRatio and p <= alpha / k   (Bonferroni correction)\n"
          "7  if global OpenAlex counts are available and the global sample is not lowSample: repeat 2-6 on them; a global result that is not under-explored vetoes the local one\n"
          "8  keep the gap only if it is grounded in the evidence pack and not answered by a corpus paper found with its own text; otherwise drop or narrow it"),
    ("p", "Section A2 is the method that the Research Component Report can cite when it evaluates gap quality."),
    ("fig", F("R4_Algorithm_A1_Flowchart.png"), "Flowchart of A1, evidence-grounded report pipeline ([n] = pseudocode line)", 13),
    ("fig", F("R4_Algorithm_A2_Flowchart.png"), "Flowchart of A2, under-explored test for a candidate gap ([n] = pseudocode line)", 12),
])

API = [["POST", "/api/v1/auth/register", "Create an account", "FR-01", "Guest"],
       ["POST", "/api/v1/auth/login, /auth/refresh, /auth/logout", "Sign in and manage the session", "FR-02, FR-03", "Guest / User"],
       ["POST", "/api/v1/reports/evidence-preview", "Preview report evidence (free)", "FR-14", "User (verified e-mail)"],
       ["POST", "/api/v1/reports", "Create a queued report and charge credits", "FR-15", "User (verified e-mail)"],
       ["POST", "/api/v1/gaps/analyze, /gaps/analyze/:id/retry", "Start or retry a gap analysis", "FR-17, FR-18", "User"],
       ["POST", "/api/v1/gaps/:id/request-validation, /gaps/:id/validations", "Request optional expert validation and vote", "FR-20", "Owner; expert (GAP_VALIDATION: verified lecturer or manual grant)"],
       ["POST", "/api/v1/projects/:id/research/gaps/:itemId/assessment, /gaps/:itemId/evidence", "Record the team's assessment and team support; link reviewed evidence", "FR-92", "Project member (write access)"],
       ["POST", "/api/v1/projects/:id/research/gaps/:itemId/questions", "Derive a research question from a team-supported gap", "FR-93", "Project member (write access)"],
       ["POST", "/api/v1/submissions, /submissions/:id/ai-pre-review", "Create a submission; request AI pre-review", "FR-48", "Author (project member)"],
       ["POST", "/api/v1/review-requests; accept / decline", "Request a review and answer it", "FR-49", "Author; verified lecturer"],
       ["PUT / POST", "/api/v1/reviews/:assignmentId, /reviews/:assignmentId/submit", "Save and submit a review round", "FR-50", "Assigned reviewer"],
       ["POST", "/api/v1/academic-profiles/me/verification-request", "Submit lecturer verification", "FR-43", "Lecturer"],
       ["PATCH", "/api/v1/admin/academic-verifications/:requestId", "Decide a verification request", "FR-45", "Administrator"],
       ["POST", "/api/v1/credits/payos/create-payment-link", "Create a PayOS top-up", "FR-32", "User"],
       ["POST", "/api/v1/credits/payos/webhook", "Receive the signed PayOS callback", "FR-33", "PayOS (public, signed)"],
       ["POST", "/api/v1/credits/payos/orders/:orderCode/sync, /cancel", "Check a pending order with PayOS again; cancel it", "FR-33", "Order owner"],
       ["GET", "/health, /ready", "Liveness and readiness", "FR-39", "Monitor"],
       ["GET, POST", "/api/v1/conferences, /conferences/recommendations", "List calls for papers; advice for active projects", "FR-72", "Guest / User"],
       ["GET, POST, PATCH", "/api/v1/admin/api-keys, /admin/api-keys/import, /admin/api-keys/:id/test", "Platform API key pool", "FR-74", "Admin"],
       ["GET, POST", "/api/v1/academic-profiles/me/orcid/import-preview, /me/orcid/import, /me/orcid/refresh", "ORCID public-record import", "FR-75", "User (verified e-mail)"],
       ["GET, POST", "/api/v1/tags/suggestions, /tags/suggestions/:id/accept", "Suggested tags", "FR-76", "Admin"],
       ["POST", "/api/v1/projects/:id/mentorship-proposals, /mentorships/:relationshipId/counter-propose", "Two-way mentorship proposals", "FR-77", "Verified lecturer / project team"]]
b.append_after("A2 Under-explored test for a candidate gap (gap-evidence.ts)", [
    ("p", "**Complexity.** A1 makes one embedding call, one retrieval query bounded by maxEvidencePapers and one LLM call with at most 5 attempts; its work grows linearly with the number of evidence papers P placed in the prompt, O(P), and the provider call dominates the time. A2 runs one count query per probe phrase, O(k) queries for k probes, and compares each p-value with alpha/k (Bonferroni)."),
    ("p", "**Bad input and failure.** Lines 3 and 7 of A1 cover a failed embedding (text retrieval) and an empty evidence set (failed and refunded once); a probe with no corpus count in A2 is not accepted as evidence. The two flowcharts above draw the same numbered lines; [n] in a flowchart box is the pseudocode line."),
])

API += [
    ["POST", "/api/v1/agent/messages", "Send a message to LumiGap Agent (15 per minute)", "FR-79", "User"],
    ["GET, DELETE", "/api/v1/agent/conversations, /agent/conversations/:id", "List, open, delete or clear own conversations", "FR-79", "User"],
    ["POST", "/api/v1/agent/actions/:id/confirm, /agent/actions/:id/reject", "Confirm or reject a proposed action", "FR-80", "User (owner of the action)"],
    ["GET, PATCH, POST, DELETE", "/api/v1/agent/settings, /settings/habits, /rules, /rules/:id, /memories, /memories/:id", "Persona, instructions, rules and memories", "FR-81", "User"],
    ["GET", "/api/v1/admin/ops/alerts?lang&refresh", "Early-warning alerts and live signals", "FR-82", "Administrator"],
    ["GET, POST, PUT, DELETE", "/api/v1/admin/agent-connections, /models, /connections, /active, /connections/:id", "Manage the agent AI connection", "FR-83", "Administrator"],
]
API += [
    ["GET, POST, PUT, DELETE", "/api/v1/admin/community-posts, /targets, /:id, /:id/runs, /:id/run", "Manage schedules of AI community posts, last runs, post now", "FR-84", "Administrator"],
    ["GET", "/api/v1/community-post-images/:id", "Public illustration of a published post", "FR-84", "Public"],
    ["GET", "/api/v1/trends/forecast?lang&limit&includeFlagged", "Latest stored trend forecast (null before the first run)", "FR-86", "Guest, User"],
    ["POST", "/api/v1/trends/forecast/refresh", "Queue a forecast run (HTTP 202; one job per hour)", "FR-86", "Administrator"],
    ["GET, POST, PATCH", "/api/v1/research-briefs, /:id", "Create, list, open and edit own research briefs (60 writes per hour)", "FR-85", "User (verified e-mail)"],
    ["PATCH, GET", "/api/v1/gaps/:id/candidate, /gaps/:id/evidence-options", "Revise a personal candidate gap; list linkable evidence of INCLUDED papers", "FR-17", "Gap owner"],
    ["POST", "/api/v1/admin/users, /users/invite-admin, /users/:id/invitations/resend|revoke, /users/:id/confirm-admin-invitation", "Create users, invite administrators, manage invitations", "FR-36", "Administrator"],
    ["POST, GET", "/api/v1/admin/users/:id/email-change, /send-password-reset, /send-email-verification, /sessions, /sessions/:sessionId/revoke, /audit-logs", "Account recovery, sessions and audit log of a user", "FR-36", "Administrator"],
    ["POST", "/api/v1/auth/invitations/inspect, /auth/invitations/activate", "Check an invitation link and activate the account", "FR-87", "Guest"],
    ["GET, POST", "/api/v1/projects/:id/leave/impact, /:id/leave, /:id/transfer-ownership, /:id/members/history, /:id/members/:memberId/impact", "Leave a project, transfer ownership, member history and offboarding impact", "FR-24", "Project member / owner"],
    ["GET, POST, PATCH", "/api/v1/projects/:id/research-outputs[/:outputId[/versions|/download]], /publication-attempts[/:attemptId], /publication-outcomes[/lookup-doi]", "Versioned research outputs, publication attempts, DOI lookup on Crossref", "FR-88", "Project member"],
       ["POST", "/api/v1/projects/:id/research/screening-v2/rounds/:roundId/rescreen-proposals[/:proposalId/respond]", "Propose a re-screening of a finalized round; the project owner approves or declines it", "FR-90", "Assigned screening reviewer; project owner"],
       ["GET, POST", "/api/v1/reviews/:assignmentId/integrity-tools[/run|/suggestions/decision], /reviews/:assignmentId/similarity-report", "Reference checker (Crossref, OpenAlex), AI integrity suggestions and similarity report on a review assignment", "FR-91", "Assigned reviewer"],
    ["GET, POST", "/api/v1/projects/:id/completion-readiness, /:id/complete, /:id/reopen", "Completion readiness, record completion, reopen", "FR-89", "Project owner"],
    ["POST", "/api/v1/projects/:id/integrity-cases/:caseId/appeal; /api/v1/admin/integrity-cases/:caseId/appeals/:appealId/decide", "Appeal an integrity decision and decide the appeal", "FR-56", "Involved party; Administrator"],
    ["POST, PUT", "/api/v1/projects/:id/mentor-access/:accessId/assignments, /feedback/:itemId/withdraw-assignment, /feedback/:itemId/result-review, /chat-read; GET /api/v1/projects/academic-support/messages", "Mentor task assignment, result review, chat read markers and inbox", "FR-68", "Mentor; project team"],
    ["POST", "/api/v1/projects/:id/mentorships/:relationshipId/closeout", "Close out a mentorship", "FR-77", "Project owner or mentor"],
    ["PUT, DELETE, GET, POST", "/api/v1/projects/:projectId/manuscripts/:id/remote, /sync-preview, /sync-source, /research-sources, /research-sources/adopt, /files/:fileId/writing-attribution", "GitHub binding and synchronization, verified research sources, writing attribution", "FR-27", "Project member (GitHub: owner)"],
    ["POST", "/api/v1/research-briefs/:id/coverage, /:id/questions, /:id/project", "Coverage by lens, AI questions (5 credits, 10 per hour), start a project", "FR-85", "User (owner)"],
]
b.fill("3.4 Interface / API Contract", [
    ("p", "The OpenAPI 3.0 document is served at /openapi.json and as Swagger UI at /api-docs (apps/backend/src/openapi.ts). It is hand-maintained, not generated from the code, and there are no automated contract checks; generating it from the Zod schemas is an open improvement. The table lists the endpoints of the core workflows; full request and response bodies are in the OpenAPI document."),
    ("table", "Key endpoints", ["Method", "Path", "Purpose", "FR", "Role"], API, [10, 34, 26, 12, 18], 9),
])

shots = [("FR-14_report-setup.png", "UI-16 Reports: report setup with evidence preview (WF-01)"),
         ("FR-17_research-gaps.png", "UI-17 Research gaps: analysis and candidate gaps (WF-02)"),
         ("FR-43_lecturer-verification.png", "UI-12 Lecturer verification: evidence submission and status (WF-04)"),
         ("FR-31_credits.png", "UI-11 Settings > Credits: balance, ledger and top-up (credit top-up flow)"),
         ("FR-72_conferences.png", "UI-59 Conferences: open calls, filters and statistics (production lumigap.io.vn, 02/12/2026)"),
         ("FR-73_admin-conferences.png", "UI-60 Admin > Conferences: catalogue and automatic discovery from ccf-deadlines (production lumigap.io.vn, 02/12/2026)"),
         ("FR-74_admin-api-keys.png", "UI-61 Admin > API keys: platform key pool; keys are shown only by their last four characters (production lumigap.io.vn, 02/12/2026)")]
blocks = [
    ("p", "**Design system.** Defined in docs/DESIGN_LANGUAGE.md and implemented as tokens in apps/web/src/theme/globals.css and tailwind.config.js: light and dark modes; pure white light background; primary blue #2563EB (dark mode #3B82F6); navy only for text and the dark background; radius 0.5 rem. "
          "The mobile app uses the same colour tokens as the web client (redesign with web colours on main 0be3737) and a light and dark theme. Shared web components are Radix-based primitives in apps/web/src/components/ui (button, card, dialog, dropdown menu, form, input, sheet, skeleton, table, tooltip, toast via sonner)."),
    ("p", "**States.** Loading uses page-level loading and skeleton components; errors from the API envelope are shown inline or as toasts with the message text (MSG01..MSG45); empty lists show an explanatory message; long AI jobs show their status (queued, generating, ready, failed) and the page polls until a final state. A systematic check of every screen for all four states has not been recorded yet."),
    ("p", "**Representative screens.** Screenshots captured from a local build of main af46d5d (28/10/2026) with demo data; UI-59, UI-60 and UI-61 were captured on the production site on 02/12/2026 (the account name in the administrator sidebar is hidden). UI-62 ORCID recovery was removed on main 471cffb1 and is not shown. No Figma file was produced; the running system and these screenshots are the design reference. Changes made after user testing: none recorded yet (to be filled from the Report 5 validation session)."),
]
for f, cap in shots:
    if os.path.exists(os.path.join(SHOTS, f)):
        blocks.append(("fig", os.path.join(SHOTS, f), cap, 14))
b.fill("3.5 UI Design", blocks)

b.fill("3.6 AI Component Design", [
    ("table", "AI components", ["Aspect", "Design"], [
        ["Data flow", "API or worker builds an evidence pack from PostgreSQL (vector + keyword retrieval) -> prompt -> LLM provider -> JSON output -> citation and grounding checks -> stored result linked to evidence papers. PDF review goes API/worker -> AI reviewer service -> Gemini or OpenAI."],
        ["Models and where they run", "Google Gemini by default (fast and deep models set by GEMINI_MODEL_FAST / GEMINI_MODEL_DEEP; 768-dimension embeddings), cloud API; optional Ollama (self-hosted, LLM_PROVIDER=ollama); per-user Gemini or OpenAI-compatible endpoints (keys encrypted with AES-256-GCM, base URLs restricted by AI_ALLOWED_BASE_URLS); AI reviewer uses AI_PROVIDER (Gemini or OpenAI)."],
        ["Prompts and parameters", "Prompt templates are versioned (promptVersion stored with each report); evidence papers are numbered so the model must cite [n]; deep reports may call MCP tools (search_papers, get_trends, count_papers) but cite only the same evidence list."],
        ["LumiGap Agent (FR-79..FR-83)", "One answer per user message: the model is called with the conversation (last 14 messages), the user's rules, instructions and recalled memories (pgvector similarity at least 0.55, plus important and explicit memories) and a tool list; up to 6 model turns. Read tools call the existing services with the user's identity; write tools only store a PENDING agent_actions row, and the action runs after the user confirms it, within 30 minutes, through the same service and access check as its own route. Administrators get extra operations tools: read tools (platform overview, early warnings, recent failures, activity trend, worker and queue status, failed jobs, stuck work, AI operations, audit logs, moderation queue, find users) and, since main 35f91428, write tools (retry or clean failed jobs, pause or resume a queue, start a backlog run, retry or cancel an AI run, lock or unlock an account, revoke sessions) that follow the same confirm-before-write rule; the administrator role is checked again from the database on confirmation (BR-83) and the report, gaps, ai-jobs and community-posts queues are never retried (BR-84). Messages and memories pass redactSensitive (passwords, keys, tokens, card-like numbers) first. The model is the active agent AI connection, otherwise the platform AI connection, never a personal one. A background job (agent_memory, ai-jobs worker) extracts memories every third user message. Early-warning alerts use fixed rules, not a model; an ops monitor job evaluates them every 5 minutes and notifies administrators of changes (BR-85)."],
        ["Trend forecast (FR-86)", "The trend-forecast worker (TREND_FORECAST_CRON, default Monday 05:00 UTC) builds a topic-by-year panel, keeps topics with at least TREND_FORECAST_MIN_PAPERS papers, trains a logistic model on up to seven signals with the label 'share growth among the fastest 10% of topics from the last complete year to the end of the year after the decision year', checks it with a walk-forward backtest and calibrates probabilities with isotonic regression on the last 3 years; level-shift topics are set aside. The LLM only explains the top TREND_FORECAST_EXPLAIN_TOP topics and writes a field summary (TREND_FORECAST_LANGUAGES); the probabilities come from the model, not from the LLM. Stored in trend_forecast_runs and trend_forecast_topics."],
        ["Research brief questions (FR-85)", "POST /research-briefs/:id/questions charges 5 credits, claims the brief (questionsStatus queued) and queues a job on the ai-jobs queue; the worker generates questions from the topic, direction and seed papers and refunds the charge once on a cache hit or a failure. No job and no charge without seed papers."],
        ["Scheduled community posts (FR-84)", "A minute tick on the community-posts queue (community-summary worker) claims each due schedule with a compare-and-set on next_run_at and queues one run; a run is never retried and a slot more than 30 minutes late is skipped. The run collects up to 12 sources (papers of the last 21 days by full-text match, shareable gaps, RSS items of the last 3 days fetched only from public HTTPS addresses), skips sources used by the last 30 published posts, asks the model for a JSON digest that cites the numbered sources, optionally generates an illustration, and publishes a forum post as the schedule's administrator with the source list and an AI-disclosure line. The model is the agent AI connection, otherwise the platform AI connection."],
        ["Guardrails", "Input: schema validation, scope limits, rate limits (10 reports and 10 gap analyses per hour), at most 2 reports in progress. Output: markdown length check, citation range check, source-locator and gap-reference assertions, under-explored statistical test for gaps, expert validation before a gap is trusted, human-only formal review."],
        ["Fallback on error or slowness", "Retries with exponential backoff (5 attempts for reports and gaps, 3 for pre-review, 1 for other AI jobs); deep mode falls back to the classic prompt on truncation; re-rank falls back to vector order with refund; timeouts 60 s / 180 s for the AI reviewer; stuck jobs are failed by sweeps; failed paid jobs are refunded once."],
        ["Logging for later evaluation", "Each run stores model and prompt version, cache key and grounding checks; RAG queries and results are audited (timings, cache hit, papers); AiRun records track AI jobs; the quality module stores LLM-judge evaluations and user ratings shown in the admin evaluation pages."],
    ], [22, 78], 9),
    ("p", "The sequence below shows the confirm-before-write rule of the LumiGap Agent: a write tool only stores a PENDING action, and the change runs through the normal service after the user confirms it."),
    ("fig", F("R4_Agent_Seq_Action.png"), "Sequence: LumiGap Agent proposes an action and the user confirms it (FR-80, BR-68, BR-69)", 15),
])

TR = {"FR-01": ("authService.register", "User, AcademicProfile"), "FR-02": ("authService.login, tokenService", "User"), "FR-03": ("tokenService (rotation)", "User (refresh tokens not in the ERD overview)"),
      "FR-04": ("googleOidcService, oauthExchangeService", "User"), "FR-05": ("authService (e-mail, password reset)", "User"),
      "FR-14": ("reportController.previewEvidence, reportEvidence", "Report, Paper"), "FR-15": ("reportService.create, creditService", "Report, CreditTransaction"),
      "FR-16": ("ragService.markReportFailed, creditService.refundCreditsOnce", "Report, CreditTransaction"), "FR-17": ("gapsService.enqueue / runGapPipeline", "GapAnalysis, ResearchGap, CreditTransaction"),
      "FR-18": ("gapsService.retryAnalysis", "GapAnalysis"), "FR-19": ("gapsService (directions)", "ResearchGap"), 
      "FR-31": ("creditService", "CreditTransaction, PaymentOrder"), "FR-32": ("payosService.createPaymentLink", "PaymentOrder"), "FR-33": ("payosService.handleWebhook, syncOrder, cancelOrder, expireStaleOrders, creditService", "PaymentOrder, CreditTransaction"),
      "FR-43": ("lecturerVerificationService", "VerificationEvidence, AcademicProfile"), "FR-44": ("academicProfileService (profile update)", "VerificationEvidence"),
      "FR-45": ("academicProfileService.decideVerification, capabilityService", "VerificationEvidence, AcademicProfile"), "FR-48": ("submissionService, ai-jobs.worker", "Submission, SubmissionRevision, AiPreReview"),
      "FR-49": ("reviewRequestService", "ReviewRequest, ReviewerAssignment"), "FR-50": ("reviewService, academic-review.rules", "HumanReview, ReviewRequest"), "FR-51": ("review template service", "ReviewTemplate, ReviewTemplateVersion"),
      "FR-92": ("projectGapResearchService.assess, assertFeasibleForSupport, assertGapNotClosed", "ResearchGap, GapEvidenceRecord, ProjectWorkspaceRevision, ProjectFeasibilityAssessment"),
      "FR-93": ("projectGapResearchService.derive", "ResearchGap, ResearchPlan, GapEvidenceRecord, ProjectActivity")}
FR_UI = {}
for row in D["screens"]:
    uid = f"UI-{int(row[0]):02d}"
    for a, c in re.findall(r"FR-(\d+) to FR-(\d+)", row[3]):
        for i in range(int(a), int(c) + 1):
            FR_UI.setdefault(f"FR-{i:02d}", set()).add(uid)
    for x in re.findall(r"FR-(\d+)", row[3]):
        FR_UI.setdefault(f"FR-{int(x):02d}", set()).add(uid)
for _f in ("FR-92", "FR-93"):
    FR_UI.setdefault(_f, set()).add("UI-20")
tr_rows = [[f, ", ".join(sorted(FR_UI.get(f, []))) or "– (non-screen)", TR[f][0], TR[f][1]] for f in sorted(TR, key=lambda x: int(x[3:]))]
b.fill("4. Design Traceability", [
    ("p", "The matrix extends Report 3, section 9, with the class or service and the entity for every Must requirement. Empty UI cells are non-screen functions (FR-16 is run by the report worker, FR-33 by the PayOS webhook, FR-44 by a profile update)."),
    ("table", "Design traceability FR -> UI -> class/service -> entity", ["FR", "UI", "Class / Service", "Entity"], tr_rows, [10, 18, 40, 32], 9),
])

print("left-over guidance:", b.check_clean())
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab, "| modules", len(mods), "workers", len(workers), "feats", len(feats), "migs", len(migs), "models", n_models)
