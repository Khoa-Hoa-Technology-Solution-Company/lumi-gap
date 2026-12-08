import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report6_Software_User_Guides_v2.docx"
OUT = sys.argv[1]
SHOT = lambda n: os.path.join(r"D:\K9\lumi-gap-docs\docs\reports\screenshots", n)
REPO = "https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap"
BASE = "main 471cffb1"


def cmd(lines):
    return [("p", l) for l in lines]


b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["18/11/2026", "A", "Nguyen Duc Hoang", "First version of Report 6 on the SEP490 template v2 (ISO/IEC 29110 Software Configuration, Product Operation Guide, Software User Documentation): deliverable package, installation with Docker Compose, native and mobile, configuration and demo data, user documentation for WF-01..WF-04 and the credit top-up flow, operation and maintenance, troubleshooting. Code baseline main 471cffb1."],
    ["25–28/11/2026", "M", "Nguyen Duc Hoang", "Updated for main 40b22ffc: 168 migrations; other functions table adds the mentor workspace, mentor review, trends and followed topics, tasks and Trash. Updated for main 8f638288: running system at lumigap.io.vn; production installation on one virtual machine (deploy/vps); daily backup script; blank EMAIL_DELIVERY_MODE means disabled; mentor review suggestions."],
    ["30/11 – 03/12/2026", "M, D", "Nguyen Duc Hoang", "Updated for main 15d04066: 186 migrations; mobile defaults now point to production; configuration adds PUBLIC_WEB_ORIGIN, the API key pool, conference discovery, suggested tags and continuous workers; other functions add conferences, ORCID import and recovery, two-way mentorship and the new admin screens. Updated for main 7e66d811: 187 migrations; configuration adds FCM_SERVICE_ACCOUNT_JSON_BASE64 (mobile push). Code re-checked on main 471cffb1: ORCID recovery was removed from the code, so the other functions and administration rows no longer describe it. Section 3 adds screenshots of Conferences, Admin > Conferences and Admin > API keys from the production site. Baseline main 471cffb1 (193 SQL migrations), the same as Report 4."],
    ["04/12/2026", "A", "Nguyen Duc Hoang", "Updated for main fc7b4d98: sections 3.6 (LumiGap Agent) and 3.7 (AI operations center for administrators) added."],
    ["04/12/2026", "A", "Nguyen Duc Hoang", "Updated for main 2d16e2b5: section 3.8 (scheduled AI community posts for administrators) added, no screenshot taken yet; lecturer verification: a request is invalidated by a change of position or institution only (academic-profile.service.ts)."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Clean-clone installation tested (main a81873c5) and a restore rehearsed on disposable databases; screenshots of sections 3.1 to 3.5 retaken on the current interface and two screenshots added to section 3.8, all from the local clean installation with demo data."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Database scripts row: 202 SQL migrations, as in Report 4. Mentor review row: excerpts of selected sections (main a81873c5, PR #179)."],
    ["06/12/2026", "M", "Nguyen Duc Hoang", "Updated for main 35f91428: 204 migrations; configuration adds PAYOS_ORDER_TTL_MINUTES and the OPS_MONITOR settings; section 3.5 adds Check status, Cancel payment and the link expiry; section 3.7 adds the operations actions with Confirm and the alert notifications; troubleshooting adds the notification worker. Screenshots were not retaken for these changes and the clean installation was not repeated on this baseline."],
    ["07/12/2026", "M", "Nguyen Duc Hoang", "Updated for main 63a7ea51: 215 migrations; configuration adds the TREND_FORECAST settings; WF-02 states that every verified lecturer can vote and lists the conflict-of-interest rule; Other functions add the forecast tab of Trends, saved research directions, leaving a project, research outcomes and completion, mentor task assignment, account activation and user invitations. Production runs main 63a7ea51 (confirmed by the team on 07/12/2026); seven screenshots added and the WF-02 validation queue retaken with a verified lecturer account from the production site (Trends forecast, saved research directions, research outcomes and closeout, Add / Invite user); nothing was created or changed on production."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Updated for main 85fd442e (no new migrations): configuration adds CROSSREF_MAILTO and the GitHub manuscript sync settings including GITHUB_CALLBACK_URL."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Updated for main 03a03b5c: section 3.2 renamed WF-02 Discover and assess research gaps; it now describes the team assessment, team support and research question steps of the project Research gaps tab, with labels taken from the web code, and expert validation as an optional step; no new screenshot."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Mobile app: the Android release APK 1.0.0 (versionCode 1, debug-signed, production API) is recorded in section 1 with its SHA-256, and section 2.2 (C. Mobile app) explains how to install it."],
    ["06/12/2026", "M", "Nguyen Duc Hoang", "Section 3.5: three screenshots from the production site after a real 10,000 VND top-up (paid order, Check status on a pending order, Cancel payment). The clean installation was not repeated on main 35f91428."],
    ["05/12/2026", "M", "Nguyen Duc Hoang", "Screenshots of section 3 retaken on the production site lumigap.io.vn (administrator account, e-mail and internal endpoints hidden); captions name the source."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Release tag release-1.0 (commit d7850f2e) recorded in section 1; the source, AI reviewer, compiler, mobile and database links now point to the tag."],
])
for h in b.headings():
    if h.startswith("II."):
        b.fill(h, [])

b.fill("1. Deliverable Package", [
    ("p", "The release tag release-1.0 marks the defence version (commit d7850f2e on main, created 08/12/2026; Report 2, section 9). The links below point to the tag; the configuration and counts in this guide were measured on " + BASE + " and the later commits named in each section."),
    ("table", "Deliverable package", ["Artefact", "Version / tag", "Location", "Notes"], [
        ["Source code (monorepo)", "release-1.0 (commit d7850f2e)", REPO, "apps/web, apps/backend, apps/ai-reviewer, apps/flutter_mobile, packages/shared-types"],
        ["Web application", "lumigap-web image (Dockerfile.web)", "https://lumigap.io.vn", "React SPA served by nginx behind Caddy"],
        ["API and background workers", "lumigap-backend image (Dockerfile.backend)", "https://api.lumigap.io.vn/api/v1", "One image for the API and the workers (12 run in production); API docs at /api-docs"],
        ["AI reviewer service", "lumigap-ai-reviewer image", REPO + "/tree/release-1.0/apps/ai-reviewer", "Started by docker-compose, also on the production virtual machine (Report 4, section 1.2)"],
        ["LaTeX compiler", "apps/backend/compiler", REPO + "/tree/release-1.0/apps/backend/compiler", "Optional; required for manuscript compilation; not started in production"],
        ["Mobile app (Android, iOS)", "Flutter 1.0.0+1 (pubspec); Android release APK app-release.apk, package com.lumigap.flutter_mobile 1.0.0 (versionCode 1), built 08/12/2026, signed with the Android debug key, SHA-256 9f13c18884b393b1344316ec9be2fbdbb6f64e8a89dd4669ad807ba83bb1b9ac; no iOS build", REPO + "/tree/release-1.0/apps/flutter_mobile", "Built with flutter run / flutter build; API address set with API_BASE_URL"],
        ["Database scripts", "Prisma schema and 215 SQL migrations (main 63a7ea51; the same 215 on release-1.0)", REPO + "/tree/release-1.0/apps/backend/prisma", "Applied by the migrate service; seed scripts seed.ts and seed-*.ts"],
        ["AI models", "Configured, not shipped", "Google Gemini API", "Models set by GEMINI_MODEL_FAST, GEMINI_MODEL_DEEP and GEMINI_EMBEDDING_MODEL (768 dimensions); no model files are delivered"],
        ["Documents", "Reports 1-7 and Research Component Report", "Course submission system; diagram sources in docs/diagrams", ".docx and PDF"],
    ], [20, 22, 30, 28], 9),
])

b.fill("2. Installation & Configuration", [
    ("p", "The recommended installation runs everything in Docker Compose. A native installation and the mobile app are described after it. "
          "Installation from a fresh clone was tested on 05/12/2026 (main a81873c5) on a Windows 11 computer with Docker Desktop 29.6.1, following steps A.1 to A.5: docker compose config passed, all services started, the migrate and seed services completed, /health returned OK, /ready reported PostgreSQL and Redis reachable, /api/v1/auth/me returned HTTP 401 without a token and the seeded administrator signed in. The first start failed until GEMINI_API_KEY was set (the backend refuses to start without it, as step A.2 says); a placeholder value was used, so AI features were not exercised. The computer was not newly installed, so the compose project was named lumigap-cleaninstall and the PostgreSQL and Redis host ports were changed to avoid another running stack."),
])
b.fill("2.1 System Requirements", [
    ("table", "System requirements", ["Item", "Requirement"], [
        ["Hardware", "About 8 GB of memory for Docker with all workers running (fewer workers need less); free disk space for images, the database and uploads (size depends on the corpus)."],
        ["Software", "Docker with Docker Compose. Optional for a native run: Node.js 22 and pnpm 11.3. For the mobile app: Flutter SDK with Dart ^3.12, Android Studio or Xcode. Python 3.12 is only needed inside the AI reviewer container."],
        ["External services / accounts", "Required: a Google Gemini API key. Optional: OpenAlex API key (ingestion), Google OAuth client, ORCID client, PayOS test keys including the checksum key, SMTP account, Cloudflare R2 or Cloudinary, GitHub OAuth app, LibreTranslate."],
    ], [24, 76], 9),
])
b.fill("2.2 Installation Steps", [
    ("p", "**A. Docker Compose (recommended)**"),
    *cmd(["1. git clone " + REPO + ".git && cd lumi-gap",
          "2. cp .env.example .env    (Windows PowerShell: Copy-Item .env.example .env); set GEMINI_API_KEY and replace the example passwords. With Node installed, pnpm setup creates .env with random secrets instead.",
          "3. docker compose config -q    (checks the configuration)",
          "4. docker compose up -d --build    (the migrate service applies all migrations; the API and workers start after it)",
          "5. docker compose --profile seed up seed    (loads the demo accounts and data; development only)",
          "6. Open http://localhost:8080 and sign in with a demo account from section 2.3."]),
    ("p", "**Check the installation.** docker compose ps -a shows every service running or completed; curl http://localhost:4000/health returns OK; http://localhost:4000/ready returns ready (PostgreSQL and Redis reachable); curl http://localhost:8080/api/v1/auth/me returns HTTP 401 without a token; the seeded administrator can sign in."),
    ("p", "**B. Native development run**"),
    *cmd(["1. pnpm install && pnpm setup    (then set GEMINI_API_KEY in .env)",
          "2. pnpm docker:infra    (starts only PostgreSQL and Redis)",
          "3. pnpm --filter backend db:migrate:deploy && pnpm --filter backend db:seed",
          "4. pnpm dev:backend    (API on http://localhost:4000) and, in a second terminal, pnpm dev:web (web on http://localhost:3000)",
          "5. Optional: pnpm --filter backend dev:workers for background jobs; docker compose up -d --build ai-reviewer for AI review."]),
    ("p", "**C. Mobile app**"),
    *cmd(["1. Install the Flutter SDK (Dart ^3.12) and an Android emulator or a device.",
          "2. Set API_BASE_URL and WEB_ORIGIN in the root .env. The defaults in app_config.dart point to production (https://api.lumigap.io.vn/api/v1 and https://lumigap.io.vn); for a local backend on the Android emulator use API_BASE_URL=http://10.0.2.2:4000/api/v1.",
          "3. pnpm dev:flutter_mobile    (writes public-config.json and runs flutter run with --dart-define-from-file)"]),
    ("p", "To install without building, copy app-release.apk to an Android device (Android 7.0, API 24, or newer; arm64-v8a, armeabi-v7a or x86_64), allow installation from this source and open the file. This APK calls the production API https://api.lumigap.io.vn/api/v1. It is signed with the Android debug key, so it cannot be published on Google Play, and a later build signed with a release key installs only after this one is removed."),
    ("p", "**D. Production on one virtual machine (deploy/vps, docs/DEPLOY_AZURE.md)**"),
    *cmd(["1. On a fresh Ubuntu 24.04 server: bash deploy/vps/bootstrap-server.sh <deploy-user> \"<ssh-public-key>\"    (Docker, deploy user, 4 GB swap, firewall for SSH, HTTP and HTTPS only)",
          "2. Point the web domain and api.<domain> to the server, clone the repository as the deploy user and create .env with LUMIGAP_DOMAIN, API_DOMAIN and the production secrets.",
          "3. bash deploy/vps/deploy.sh    (docker compose with the deploy/vps override: Caddy obtains the certificates; migrations run before the API)",
          "4. bash deploy/vps/first-run.sh    (OpenAlex provider and taxonomy), register an account in the web app, then bash deploy/vps/make-admin.sh <email>",
          "5. Add deploy/vps/backup-db.sh to the deploy user's crontab; set the repository secrets of the deploy workflow so that every push to main redeploys."]),
])
b.fill("2.3 Configuration & Demo Data", [
    ("table", "Main environment variables (values are never written in this report)", ["Variable", "Meaning"], [
        ["GEMINI_API_KEY, GEMINI_MODEL_FAST, GEMINI_MODEL_DEEP, GEMINI_EMBEDDING_MODEL", "Default AI provider and models; LLM_PROVIDER switches to Ollama"],
        ["POSTGRES_*, DATABASE_URL, REDIS_URL", "Database and queue connection; host ports POSTGRES_HOST_PORT (default 5433) and REDIS_HOST_PORT"],
        ["JWT_* (RS256 key paths, issuer, audience, TTLs)", "Session tokens (access 15 min, refresh 7 days by default)"],
        ["INTERNAL_SERVICE_KEY, AI_REVIEWER_URL", "Shared key and address of the AI reviewer service"],
        ["AI_CONNECTION_ENCRYPTION_KEY", "Encrypts personal AI keys"],
        ["STORAGE_PROVIDER, R2_*, CLOUDINARY_*", "File storage: local, r2 or cloudinary"],
        ["EMAIL_DELIVERY_MODE, SMTP_*", "E-mail: disabled (default, also when the value is left blank), log or smtp"],
        ["GOOGLE_CLIENT_*, ORCID_CLIENT_*, GITHUB_*", "Sign-in and account linking; GitHub manuscript sync needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, and production sets GITHUB_CALLBACK_URL to https://<domain>/integrations/github/callback"],
        ["PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY", "Credit top-up; without the checksum key webhooks are refused"],
        ["PAYOS_ORDER_TTL_MINUTES", "Minutes before a PayOS payment link expires (default 15, 5 to 1440)"],
        ["OPS_MONITOR_ENABLED, OPS_MONITOR_INTERVAL_MS, OPS_DIGEST_CRON", "Administrator alert notifications: on by default, every 300000 ms (5 minutes), daily digest at 0 1 * * * (01:00 UTC)"],
        ["OPENALEX_API_KEY, OPENALEX_MAILTO, SYNC_CRON, TOPIC_WATCH_*", "Scholarly data ingestion and daily topic watches"],
        ["CROSSREF_MAILTO", "Optional contact e-mail sent to Crossref (polite pool) by the reference and DOI checks; blank sends requests without a contact address"],
        ["API_BASE_URL, WEB_ORIGIN", "Mobile app: API address and web address for links"],
        ["PUBLIC_WEB_ORIGIN", "Web address used in verification, password-reset and welcome e-mails; required (HTTPS) in production"],
        ["FCM_SERVICE_ACCOUNT_JSON_BASE64", "Firebase service account (base64) for push notifications to the mobile app; unset means no push, in-app notifications still work"],
        ["API_KEY_POOL_STRATEGY", "Platform API key pool: failover (default) or spread; keys themselves are added in Admin > API keys"],
        ["CONFERENCE_DISCOVERY_URL, CONFERENCE_DISCOVERY_CRON", "Conference discovery source (ccf-deadlines) and daily schedule (default 30 2 * * *)"],
        ["TAG_SUGGEST_FIELD_IDS, TAG_SUGGEST_MIN_PAPERS, TAG_SUGGEST_MAX", "Suggested tags: OpenAlex fields (default 17), minimum papers (30), pending suggestions (20)"],
        ["TREND_FORECAST_CRON, TREND_FORECAST_MIN_PAPERS, TREND_FORECAST_EXPLAIN_TOP, TREND_FORECAST_LANGUAGES", "Weekly trend forecast: schedule (default 0 5 * * 1, Monday 05:00 UTC), minimum papers per topic (100, at least 10), topics explained by the AI (10, 0 to 50), languages of the explanations (vi,en)"],
        ["EMBED_CONTINUOUS, PAPER_ANALYSIS_CONTINUOUS", "Keep the embedding and paper-analysis workers draining their backlog (default true)"],
    ], [42, 58], 9),
    ("table", "Demo accounts", ["Actor", "Username", "Password", "Purpose in demo"], [
        ["Administrator", "admin@lumigap.com", "Seed password (see seed.ts)", "Lecturer verification decisions (WF-04), corpus and pipeline administration"],
        ["Verified lecturer / gap validation expert", "lecturer@fpt.edu.vn", "Seed password in seed.ts", "Optional expert validation (WF-02), peer review (WF-03), mentoring"],
        ["Student", "student@fpt.edu.vn", "Seed password in seed.ts", "Reports (WF-01), gap analysis and team support (WF-02), submissions (WF-03), credit top-up"],
        ["Forum demo users", "minh.anh.nguyen@lumigap.demo, hoang.tran@lumigap.demo, thanh.pham@lumigap.demo", "Seed password in seed.ts", "Community and forum content"],
    ], [20, 28, 22, 30], 9),
    ("p", "Demo passwords are seed values for local demonstrations only; change them before any shared demo. Running the seed again resets demo data and passwords. Full reset: pnpm docker:reset (deletes the database, Redis, uploads, reviewer data and Docker JWT keys) followed by steps A.4 and A.5."),
])


def wf(title, who, when, steps, result, errors, shots):
    blocks = [("p", f"**Who and when.** {who} {when}"), ("p", "**Steps.**")]
    blocks += [("p", f"{i}. {s}") for i, s in enumerate(steps, 1)]
    blocks += [("p", f"**Expected result.** {result}")]
    for f, cap in shots:
        if os.path.exists(SHOT(f)):
            blocks.append(("fig", SHOT(f), cap, 13))
    blocks.append(("table", f"Common errors: {title}", ["What you see", "Why", "What to do"], errors, [36, 30, 34], 9))
    return blocks


b.rename_heading("3.1 WF-01 <Workflow name>", "3.1 WF-01 Generate an evidence-grounded analytical report")
b.rename_heading("3.2 WF-02 <Workflow name>", "3.2 WF-02 Discover and assess research gaps")
b.fill("3. User Documentation by Workflow", [
    ("p", "Screenshots of section 3 were taken on 05/12/2026 on the production site lumigap.io.vn with an administrator account, except three screenshots of section 3.5 taken on 06/12/2026 after a real top-up; lists that this account has not used, such as its reports and reviews, are shown empty, and e-mail and internal endpoint addresses are hidden. Each workflow runs in the web app; the mobile app also lists reports, gaps and review requests, and opens the web app for the other steps."),
])
b.fill("3.1 WF-01 Generate an evidence-grounded analytical report", wf("WF-01",
    "A student or researcher with a verified e-mail.", "Use it when you start a topic and want a summary of what the literature says, with every statement linked to papers.",
    ["Open Reports and enter your research question; choose the scope or select papers you already know.", "Click Preview evidence to see the papers that will be used (free).",
     "Choose the depth (fast, standard or deep) and confirm; the credit cost is shown before you confirm.", "Wait while the report is generated; the page updates by itself.",
     "Read the report and click a citation number to open the paper it comes from."],
    "A finished report whose statements cite papers of the corpus. If generation fails, the report is marked failed and your credits are returned.",
    [["Insufficient credits (MSG12)", "The report costs more than your balance", "Top up credits (section 3.5) or choose a cheaper depth"],
     ["Too many reports in progress or per hour (MSG13, MSG14)", "At most 2 reports at the same time and 10 per hour", "Wait for running reports to finish, then try again"],
     ["No active evidence papers were found (MSG21)", "The question does not match papers in the corpus", "Use broader words or ask the administrator to import the topic"],
     ["Verify your email to use this research workflow (MSG07)", "Your e-mail address is not verified", "Open the verification link in your mailbox or resend it"]],
    [("FR-14_report-setup.png", "WF-01: report setup (question, language, year range and reasoning profile with its credit cost) (production lumigap.io.vn, 05/12/2026)"), ("FR-15_reports-list.png", "WF-01: list of your reports, empty for this administrator account (production lumigap.io.vn, 05/12/2026)")]))
b.fill("3.2 WF-02 Discover and assess research gaps", wf("WF-02",
    "A student or researcher starts the analysis; project members with write access assess a candidate and record team support. Expert validation is optional: a gap validation expert votes only when the owner requests it (every verified lecturer has the validation right, other users only with a grant from an administrator).", "Use it when you need a research question that the literature has not answered yet.",
    ["Open Research gaps, describe the scope or pick at least 3 papers, and preview the evidence.", "Start the analysis (30 credits) and wait for the candidates.",
     "Read each candidate gap with its supporting and counter evidence; generate research directions if useful.",
     "In your project, open the Research gaps tab and open a candidate: use Link reviewed evidence to link supporting and counter sources, and fill in the Feasibility assessment.",
     "Under Team evaluation, choose the assessment and write the Team assessment rationale. To record team support, tick I checked this source and its interpretation for each AI-suggested source you have checked, then click Save team assessment.",
     "Under Derive a research question, write the question and click Add question to research plan.",
     "Optional: click Request expert validation; experts open Gap validation, read the evidence and vote, and two matching expert votes decide the result."],
    "The candidate is Team supported and its research question is in the project's research plan. If expert validation was requested, the gap is also VALIDATED, REFINED (to be rewritten) or REJECTED.",
    [["Select at least 3 papers (HTTP 400)", "Too few papers in the selected mode", "Add papers or switch to topic mode"],
     ["Gap analysis rate limit exceeded (MSG15)", "At most 10 analyses per hour", "Try again later"],
     ["Review and link supporting evidence before recording team support", "No reviewed supporting source is linked to the candidate", "Link at least one accepted supporting source, then save again"],
     ["Record a feasibility assessment before recording team support", "No feasibility assessment exists, or the team verdict is not feasible", "Fill in the Feasibility assessment first"],
     ["Record team support before deriving a research question", "The candidate is not Team supported", "Record team support, then add the question"],
     ["This item changed. Reload before saving again", "A teammate saved the candidate or the plan meanwhile", "Reload the page and save again"],
     ["The assessment returned to Proposed candidate or Needs more evidence", "The candidate was revised, new evidence was linked, or a linked source changed", "Review the evidence and record team support again"],
     ["You cannot vote (HTTP 403)", "Only experts with the validation right can vote; the gap is hidden from an expert who owns the project, is or was a member, or is or was its mentor", "Complete lecturer verification (WF-04) or ask an administrator for a validation grant"],
     ["The gap returned to CANDIDATE", "The gap or its evidence was edited", "Request validation again if you want expert validation"]],
    [("FR-17_research-gaps.png", "WF-02: gap analysis setup and the list of research gaps (production lumigap.io.vn, 05/12/2026)"), ("FR-20_gap-validation-lecturer.png", "WF-02: gap validation queue of a verified lecturer, who holds the validation right automatically; gaps of the lecturer's own projects are not shown (production lumigap.io.vn, 07/12/2026)")]))
extra = []
extra.append(("h3", "3.3 WF-03 Submit a manuscript for peer review and revise it"))
extra += wf("WF-03", "An author who is a project member submits; a verified lecturer or an invited external reviewer reviews.",
            "Use it when a manuscript or report is ready for structured feedback.",
            ["Open Submissions, choose New submission, attach the PDF (or a finished report) and save; revision 1 is created.", "Optionally request an AI pre-review and read its notes.",
             "Click Request review, choose a reviewer and a published rubric version, and send.", "The reviewer accepts in Review center (web or mobile), writes the review with the rubric and submits it.",
             "If a revision is requested, upload a new revision and resubmit; the reviewer reviews it again."],
            "A completed review round on the current revision, kept unchanged, with the reviewer's comments.",
            [["Reviewer is not a verified lecturer (MSG34)", "Only verified lecturers can do a formal review", "Choose another reviewer or ask the lecturer to verify first"],
             ["You cannot review your own artifact (MSG35)", "Authors and project contributors cannot review", "Choose a reviewer outside the project"],
             ["The request expired", "The reviewer did not accept within 14 days", "Send a new request"],
             ["Submitted review rounds are immutable (MSG36)", "A submitted round cannot be edited", "Answer in the next round"]],
            [("FR-48_new-submission.png", "WF-03: send a manuscript for feedback; a research project is chosen first (production lumigap.io.vn, 05/12/2026)"), ("FR-49_review-center.png", "WF-03: Academic Review page with incoming, in-progress, sent and completed reviews, empty for this administrator account (production lumigap.io.vn, 05/12/2026)")])
extra.append(("h3", "3.4 WF-04 Verify a lecturer's academic position"))
extra += wf("WF-04", "A lecturer submits evidence; an administrator decides.", "Use it once, before mentoring or reviewing.",
            ["Open Settings > Lecturer verification (the mobile app shows the status and opens this page).", "Enter your position and institution and upload 1 to 6 PDF documents (at most 10 MB each); submit.",
             "The administrator opens Admin > Academic verifications, checks the evidence with the checklist and approves, asks for more information, or rejects.",
             "If more information is asked, upload it and submit again."],
            "Your position is VERIFIED and review and mentoring features open for you.",
            [["Lecturer verification is already pending (MSG33)", "One request at a time", "Wait for the decision"],
             ["The file is refused", "Only PDF files up to 10 MB are accepted", "Convert the document to PDF"],
             ["Your request became INVALIDATED", "You changed your position or institution", "Submit new evidence"]],
            [("FR-43_lecturer-verification.png", "WF-04: lecturer verification page of an unverified account; the Lecturer Workspace stays closed until the position is verified (production lumigap.io.vn, 05/12/2026)"), ("FR-45_admin-verifications.png", "WF-04: administrator verification queue with status counts (production lumigap.io.vn, 05/12/2026); e-mail hidden")])
extra.append(("h3", "3.5 Supporting flow: top up credits through PayOS"))
extra += wf("credit top-up", "Any signed-in user.", "Use it when your balance is too low for a report or an analysis.",
            ["Open Settings > Credits and choose Top up.", "Enter an amount of at least 10,000 VND, in steps of 100 VND (1 credit = 100 VND).", "Pay on the PayOS page within 15 minutes; after that the payment link expires.", "Return to LumiGap: PayOS brings you back to Settings > Credits, which checks the order again; the balance updates when PayOS confirms the payment.", "In the credit activity, press Check status on a pending order to ask PayOS again, or Cancel payment to close a payment you no longer want."],
            "The credits are added once and the order shows as paid.",
            [["The amount is refused", "Below 10,000 VND or not a multiple of 100", "Change the amount"],
             ["The balance did not change", "The payment was not completed or PayOS has not confirmed yet", "Press Check status on the order; a payment PayOS confirms is credited even if the order was closed"],
             ["\"This payment link has expired.\"", "The link was not paid within the time limit (15 minutes by default)", "Start a new top-up"]],
            [("FR-32_topup-dialog.png", "Credits: top-up dialog with the PayOS packages (production lumigap.io.vn, 05/12/2026)"), ("FR-31_credits-paid.png", "Credits after a real 10,000 VND PayOS top-up: balance 1,100 and the order shown as Paid in Top-up history (production lumigap.io.vn, 06/12/2026)"), ("FR-33_check-status.png", "A pending order with Check status and Cancel payment; Check status answers \"Payment is still pending.\" (production lumigap.io.vn, 06/12/2026)"), ("FR-33_cancel-payment.png", "After Cancel payment the order shows as Cancelled and the balance is unchanged (production lumigap.io.vn, 06/12/2026)")])
extra.append(("h3", "3.6 Ask LumiGap Agent (AI assistant)"))
extra += wf("LumiGap Agent", "Any signed-in user (web app; the mobile app has no agent).", "Use it to find papers, check your projects, reports and notifications, or to have it prepare an action for you.",
            ["Open Home: the box \"Ask LumiGap Agent\" is selected by default. On any other page, open the agent launcher in the corner.",
             "Type a question, for example \"Find recent papers on federated learning in healthcare\". The answer lists papers and links to pages of LumiGap.",
             "Ask for a change, for example \"Save this paper to my Library\" or \"Create a project on ...\". The agent shows the action under its reply; nothing has changed yet.",
             "Press Confirm to run the action, or Reject to cancel it. An action that is not confirmed within 30 minutes expires.",
             "Open Settings > Assistant to choose a persona (assistant, peer, expert), write instructions, add rules, switch memory on or off and delete memories."],
            "Answers and actions appear in the conversation; a confirmed action shows its result and a link, for example to the new project.",
            [["\"You are sending messages too quickly\"", "More than 15 messages in one minute", "Wait a minute and send again"],
             ["\"LumiGap Agent is unavailable right now\"", "The AI provider did not answer", "Send the same message again later; it is not lost"],
             ["The action shows Expired or Failed", "Not confirmed within 30 minutes, or you are not allowed to do it (for example, the e-mail is not verified)", "Ask again, or fix the reason shown and ask again"],
             ["Report or gap-analysis action used credits", "These features cost credits as usual", "Check Settings > Credits before confirming"]],
            [("FR-79_agent-chat.png", "LumiGap Agent on the home page: answer to a suggested question with papers and links (production lumigap.io.vn, 05/12/2026)"), ("FR-81_agent-settings.png", "Settings > Assistant: persona, memory and instructions (production lumigap.io.vn, 05/12/2026)")])
extra.append(("h3", "3.7 Administration: AI operations center"))
extra += wf("AI operations center", "Administrators.", "Use it every day to see problems early and to configure the AI used by the agent.",
            ["Open the admin dashboard (/admin). The AI operations section lists early warnings: critical first, then warnings and information, each with the measured value and a link to the page to open.",
             "Press Re-check alerts to read the metrics again (they are cached for 30 seconds).",
             "Ask the operations assistant, or press Ask AI what to do on an alert, to get the likely cause and the steps to fix it.",
             "Ask the assistant about workers, queues, failed jobs, stuck work or the moderation queue. To act, ask it, for example, to retry the failed jobs of a queue, pause a queue or lock an account; it shows the action with Confirm and Reject, and nothing changes until you confirm. Pausing a queue, locking or unlocking an account and signing a user out need a reason.",
             "Watch the notification bell: administrators are notified when an alert starts, gets worse or a critical alert clears, and receive a daily operations digest at 08:00 (Vietnam time).",
             "To choose the AI used by the agent, open Admin > Platform settings, section LumiGap Agent AI connection: add a connection (provider, base URL, API key, model), load its models and make it active, or choose Use platform AI. Without an active connection the agent uses the platform AI connection."],
            "The overall status shows ok, warning or critical; the agent answers with the active agent connection.",
            [["No alerts are shown", "The platform is healthy and quiet", "Nothing to do"],
             ["\"Some metrics could not be read\"", "A metric source failed", "Check the database, Redis and workers in Admin > System health"],
             ["A Gemini connection cannot be saved", "No API key was entered, or the base URL changed", "Enter the key again"],
             ["Confirm on an operations action fails", "The account is no longer an active administrator, or the queue cannot be retried (report, gaps, ai-jobs, community-posts)", "Ask another administrator, or create a new report or analysis instead of retrying"]],
            [("FR-82_admin-ai-ops.png", "Admin dashboard: AI operations center with early warnings and the operations assistant (production lumigap.io.vn, 05/12/2026); e-mail hidden"), ("FR-83_agent-ai-settings.png", "Admin > Platform settings: Agent AI connection (production lumigap.io.vn, 05/12/2026); e-mail and endpoint addresses hidden")])
extra.append(("h3", "3.8 Administration: scheduled AI community posts"))
extra += wf("Scheduled AI posts", "Administrators.", "Use it to keep a forum category or research community supplied with a regular research news digest.",
            ["Open Admin > Scheduled AI posts (/admin/community-posts) and press New schedule.",
             "Enter a name, choose the forum category and, if you want, a research community; add topics or leave them empty to use the community's topics.",
             "Choose the posting times (HH:mm), the days of the week and the time zone.",
             "Choose the sources: LumiGap data (new papers and shareable research gaps) and/or HTTPS RSS feeds; choose the language, an illustration and, if needed, editor notes.",
             "Save. The next run time is shown. Press Post now to publish one post at once, or switch the schedule off to pause it.",
             "Open the run list of a schedule to see each post (published, skipped or failed) with its reason and a link to the forum post."],
            "A forum discussion in your name with the digest, numbered source links and a line saying it was written by LumiGap AI.",
            [["\"Not enough new items for a digest\"", "Fewer than 2 new sources since the last posts", "Add topics or RSS feeds, or wait for new papers"],
             ["\"A post for this schedule is already being written\"", "A run of this schedule is still in progress", "Wait about a minute and refresh the run list"],
             ["\"RSS feeds must be HTTPS URLs\"", "The feed address is not https:// or contains a user name or password", "Use the public HTTPS address of the feed"],
             ["The run shows \"Image skipped\"", "The illustration could not be generated with the chosen model", "Leave the image model empty or choose another one"]],
            [("FR-84_scheduled-posts.png", "Admin > Scheduled AI posts: schedules, active count and next post (production lumigap.io.vn, 05/12/2026); e-mail hidden"), ("FR-84_schedule-form.png", "New AI post schedule: name, category, posting times, days, time zone and sources (production lumigap.io.vn, 05/12/2026); e-mail hidden")])
extra.append(("table", "Other functions", ["Function", "Where", "Short guide"], [
    ["Search and paper detail", "Literature search; mobile Explore tab", "Type keywords; open a paper for metadata, references and translation"],
    ["Trends", "Trends (Forecast, Topics, Compare); mobile Explore tab", "The web page opens on Forecast: topics likely to grow fastest next year, with probability, outlook and AI explanation; Topics and Compare show yearly counts and the trend verdict. The mobile app shows topics and verdicts only"],
    ["Saved research directions (research briefs)", "Trends > Forecast > a research direction; Saved research directions (/research-briefs); web only", "Save a direction as a brief, check literature coverage, generate research questions (5 credits, refunded if the AI fails), choose one and press Start a project; a topic set aside as a sudden jump cannot start a brief"],
    ["Projects and team chat", "Projects; mobile Projects tab", "Create a project, invite members, add papers, chat with the team"],
    ["Communities and forum", "Forum, Communities; mobile Community tab", "Join communities, post questions and discussions"],
    ["Bookmarks, notifications, rankings", "Account area; mobile Profile and Home", "Save papers, read notifications, see your rank"],
    ["ORCID linking", "Settings > Academic", "Connect your ORCID iD through ORCID sign-in"],
    ["Mentorship", "Academic support; Mentor workspace", "Apply as a mentor or invite a verified lecturer; mentors work on their projects, shared papers and feedback in the mentor workspace"],
    ["Mentor review", "Submission or manuscript > Ask mentor", "Ask your mentor for a scientific review of a saved manuscript version, the whole manuscript or an excerpt (selected sections or PDF pages; preview selected sections before sending); answer every major and minor comment before resubmitting (suggestions are optional)"],
    ["Trends and followed topics", "Trends", "See each topic's verdict and emerging keywords; follow a topic to be notified when its trend changes"],
    ["Tasks and Trash", "Project workspace > Tasks; Projects > Trash", "Move tasks across the board columns; a deleted project can be restored for 30 days"],
    ["Conferences", "Conferences", "Filter calls for papers by area, country, rank and deadline; signed in, ask which open conferences fit your active projects"],
    ["ORCID import", "Settings > Academic", "Preview your ORCID public record and import the items you choose; an ORCID iD that is already connected to another LumiGap account cannot be connected again"],
    ["Two-way mentorship", "Project > Mentorship; Academic support", "Publish what mentoring the team needs, choose whether your profile is shared, and answer or counter a lecturer's proposal"],
    ["Leave a project, transfer ownership", "Project > Members", "See what will change (open tasks unassigned), then leave; an owner must first transfer ownership to an active member"],
    ["Research outcomes and completion", "Project > Research Outcomes", "Add research outputs (file up to 25 MB, link or DOI) with versions, follow publication attempts, look up a DOI, check completion readiness, then record completion or reopen the project (owner only)"],
    ["Mentor task assignment and chat inbox", "Mentor workspace; Academic support", "A mentor assigns a task to a project member, withdraws it before work starts and confirms or asks to supplement the reported result; all mentor chats are in one inbox"],
    ["Activate an invited account", "Invitation e-mail > Activate account (/activate-account)", "Open the link within 72 hours and set a password; ask an administrator to resend an expired link"],
    ["Administration: users and invitations", "Admin > Users", "Create a user or invite an administrator, resend or revoke an invitation, send a password reset or e-mail verification, see and revoke sessions, read the user's audit log"],
    ["Administration: conferences, API keys, suggested tags", "Admin > Conferences, API keys, Tags", "Curate the conference list and run discovery; add or import API keys; accept, merge or dismiss suggested tags"],
], [24, 30, 46], 9))
extra += [("fig", SHOT("FR-86_trend-forecast.png"), "Trends > Forecast: the forecast question, decision year, data cutoff and the overall picture written by the AI (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-86_forecast-directions.png"), "Trends > Forecast: research directions with momentum, literature coverage and the signals behind each question (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-85_research-briefs.png"), "Saved research directions: the user's research briefs by status, with the selected question and forecast probability (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-85_brief-detail.png"), "Research brief detail: forecast probability, data cutoff and step 1, the research question with the paid AI suggestion (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-88_research-outputs.png"), "Project > Research Outcomes > Outputs: filter by output type and Add output (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-89_completion-readiness.png"), "Project > Research Outcomes > Closeout: completion readiness and the completion outcome form (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-36_create-invite-user.png"), "Admin > Users > Add / Invite user: create a research user or invite an administrator; the user sets the password from a single-use link (production lumigap.io.vn, 07/12/2026)", 13),
          ("fig", SHOT("FR-72_conferences.png"), "Conferences: open calls, filters and statistics (production lumigap.io.vn, 05/12/2026)", 13),
          ("fig", SHOT("FR-73_admin-conferences.png"), "Admin > Conferences: catalogue and automatic discovery (production lumigap.io.vn, 05/12/2026); e-mail hidden", 13),
          ("fig", SHOT("FR-74_admin-api-keys.png"), "Admin > API keys: platform key pool, keys shown only by their last four characters (production lumigap.io.vn, 05/12/2026); e-mail hidden", 13),
          ]
b.append_after("3.2 WF-02 Discover and assess research gaps", extra)

b.fill("4. Operation & Maintenance", [
    ("table", "Operation tasks", ["Task", "How"], [
        ["Monitoring", "GET /health (liveness) and GET /ready (PostgreSQL and Redis); Admin > Pipeline shows queues, worker heartbeats, stuck jobs and failures; docker compose logs -f shows structured logs (pino)."],
        ["Scheduled jobs", "Run by the workers: SYNC_CRON (02:00, OpenAlex sync and topic watches), EMBED_CRON (03:00), TAGGING_CRON (03:15), PAPER_ANALYSIS_CRON (04:00); stuck reports and analyses are failed and refunded by sweeps."],
        ["Backup", "Data lives in the Docker volumes postgres-data, redis-data, backend-uploads, ai-reviewer-data and shared-storage-*. In production, deploy/vps/backup-db.sh makes a daily pg_dump and keeps the last 7 dumps; copy the upload volumes and the AI reviewer data separately before any reset. A restore was rehearsed on 05/12/2026 on disposable databases, not on the server: a database built from main f89f36f1 (all migrations and the demo seed) was dumped with the pg_dump -Fc command of deploy/vps/backup-db.sh (1.2 MB) and restored into a new pgvector 0.8.1 PostgreSQL 16 database with pg_restore --no-owner --exit-on-error; the row counts of all 265 tables (1,306 rows), the 1,038 indexes and 611 foreign keys matched and prisma migrate status reported the schema up to date. Restore steps: stop the backend and workers; pg_restore -U <user> -d <empty database> --no-owner --exit-on-error < lumigap-<date>.dump; start the stack. The upload volumes and the AI reviewer data were not part of the rehearsal."],
        ["Updates", "Production: every push to main runs the deploy workflow, which calls deploy/vps/deploy.sh on the virtual machine (git pull, rebuild, migrate, restart). Local: pull the new version, rebuild the backend image (docker compose build backend) and run docker compose run --rm --no-deps migrate before starting the API, so that migrations and the Prisma client match the code."],
        ["AI models", "Change GEMINI_MODEL_FAST / GEMINI_MODEL_DEEP to switch generation models. Changing GEMINI_EMBEDDING_MODEL or its version needs papers to be embedded again by the embedding worker."],
        ["Evidence retention", "Verification evidence files are deleted after ACADEMIC_VERIFICATION_EVIDENCE_RETENTION_DAYS; the request status is kept."],
    ], [20, 80], 9),
])

b.fill("5. Troubleshooting", [
    ("table", "Troubleshooting", ["Problem", "Cause", "Resolution"], [
        ["The API fails with missing columns although migrate status says up to date", "An old backend image holds old migration files", "Rebuild the backend image, then run the migrate service again"],
        ["PostgreSQL does not start on Windows", "A local PostgreSQL already uses port 5432", "Docker publishes PostgreSQL on host port 5433 (POSTGRES_HOST_PORT)"],
        ["PayOS webhooks return HTTP 503", "PAYOS_CHECKSUM_KEY is not set", "Set the PayOS keys including the checksum key"],
        ["Pending PayOS orders never expire and administrators get no alert notifications", "The notification worker is not running", "docker compose up -d worker-notifications and check its log"],
        ["Manuscript compile shows COMPILER_NOT_CONFIGURED", "The compiler URL is not set", "Start the compiler and set MANUSCRIPT_COMPILER_URL"],
        ["AI paper review does not answer", "The AI reviewer container is stopped or failed", "docker compose up -d --build ai-reviewer and check INTERNAL_SERVICE_KEY"],
        ["The OpenAlex ingest worker stays idle", "OPENALEX_API_KEY is missing, or no campaign was started", "Set the key and start a campaign from the tag page"],
        ["Paper translation is not enabled (MSG31)", "TRANSLATION_PROVIDER is disabled", "Set libretranslate or gemini and start the translation profile"],
        ["A security test fails only on one machine", "PDF storage needs Cloudinary credentials there", "Run with local storage or provide the credentials"],
        ["The mobile app does not build", "The local Flutter SDK has Dart older than 3.12", "Upgrade Flutter so that Dart is 3.12 or newer"],
    ], [32, 34, 34], 9),
])

print("left-over guidance:", b.check_clean())
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab)
