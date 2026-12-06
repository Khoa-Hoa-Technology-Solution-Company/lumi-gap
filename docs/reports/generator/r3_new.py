"""Requirements added on 17/11/2026 for features merged after main 38bd889, verified against the code on main 0be3737."""
EV = "Verified in code on main 0be3737; no committed test case yet"

NEW_FR = {
    "FR-60": {"title": "Link an ORCID iD", "actors": "User (signed in); ORCID (external)", "status": "Implemented",
              "summary": "Connects the user's ORCID iD through ORCID OAuth 2.0 (scope /authenticate) and stores it as an academic identity link with status PROVIDER_CONNECTED; the user can disconnect it.",
              "ac": ["AC-60.1 An ORCID iD already connected to another LumiGap account returns HTTP 409.", "AC-60.2 Connecting a second ORCID while one is connected returns HTTP 409.", "AC-60.3 Without ORCID_CLIENT_ID / ORCID_CLIENT_SECRET the start call returns HTTP 503."],
              "trigger": "Settings > Academic > Connect ORCID; GET/POST /academic-profiles/me/orcid, /me/orcid/connect, /me/orcid/callback, DELETE /me/orcid; web callback /integrations/orcid/callback.", "evidence": "academic-profiles/orcid-oauth.routes.ts; orcid-oauth.service.ts"},
    "FR-61": {"title": "Apply to Mentor a Project", "actors": "Verified lecturer (applicant); project owner", "status": "Implemented",
              "summary": "Lets a verified lecturer who is open to mentoring apply to a project that is seeking a mentor; the owner reviews the applicant pool and shortlists or declines, the applicant can withdraw, and both exchange clarification notes before a formal mentorship invitation.",
              "ac": ["AC-61.1 A project member who applies gets HTTP 403.", "AC-61.2 A second application while one is APPLIED, SHORTLISTED, INVITED or ACCEPTED returns HTTP 409.", "AC-61.3 Shortlist or decline by anyone other than the owner returns HTTP 403; a stale expectedVersion returns HTTP 409."],
              "trigger": "Academic support / project mentoring area; GET/POST /projects/:id/mentorship-applications, GET /:applicationId, POST /:applicationId/action (SHORTLIST, DECLINE, WITHDRAW), POST /:applicationId/notes.", "evidence": "projects/mentorship-applications.routes.ts; mentorship-applications.service.ts; academic-relationship-access.ts"},
    "FR-62": {"title": "Record Manuscript Integrity", "actors": "Project member (author)", "status": "Implemented",
              "summary": "Records versioned, checksummed integrity records on a manuscript snapshot (citation audit, AI declaration, rights declaration, policy, readiness report), collects author acknowledgements, and exports the declaration; at project level it verifies citations and records external AI use.",
              "ac": ["AC-62.1 Writing an integrity record on an archived manuscript or a completed project returns HTTP 409.", "AC-62.2 Reusing a command key with different content returns HTTP 409.", "AC-62.3 An AI or rights declaration counts as acknowledged only when every author acknowledged the same evidence digest."],
              "trigger": "Manuscript integrity page (/projects/:projectId/manuscripts/:id/integrity); GET/POST /workspaces/:id/snapshots/:snapshotId/integrity, GET .../declaration, .../export; /projects/:id/scientific-integrity (overview, citations/verify, ai-declarations).", "evidence": "workspaces/manuscript-integrity.routes.ts; manuscript-integrity.service.ts; projects/scientific-integrity.routes.ts"},
    "FR-63": {"title": "Accept an AI Writing Suggestion", "actors": "Project member (author)", "status": "Implemented",
              "summary": "Records that a member accepted an AI writing run into a manuscript file (file, sequence, optional source paper), so AI-assisted text keeps its provenance for the integrity record.",
              "ac": ["AC-63.1 An acceptance is idempotent per client key; the same key with a different payload is rejected."],
              "trigger": "Manuscript editor AI panel; POST /workspaces/:id/ai/:runId/acceptance.", "evidence": "workspaces/manuscript-integrity.routes.ts (aiAcceptanceSchema)"},
    "FR-64": {"title": "Build Literature Matrix, Limitations and Feasibility", "actors": "Project member", "status": "Implemented",
              "summary": "Maintains a comparison matrix of included papers with custom criteria, records limitations backed by reviewed extractions, promotes an open limitation to a gap candidate, and stores per-member feasibility assessments with a team verdict.",
              "ac": ["AC-64.1 A limitation supported by an extraction that is not human-accepted returns HTTP 400.", "AC-64.2 Promoting a limitation that is not OPEN returns HTTP 409.", "AC-64.3 A score of 1 on any dimension makes the verdict NOT_FEASIBLE; scores of 1 or 2 without notes return HTTP 400."],
              "trigger": "Project workspace research tabs; /projects/:id/research/matrix, /matrix/criteria, /limitations, /limitations/:itemId/promote, /feasibility/:targetKind/:targetId.", "evidence": "projects/project-research.routes.ts; project-matrix.service.ts; project-limitation.service.ts; project-feasibility.service.ts; literature.rules.ts"},
    "FR-65": {"title": "Manage Topic Watches", "actors": "Administrator; OpenAlex (external)", "status": "Implemented",
              "summary": "Lets administrators choose catalogue entries (topics, keywords, tags) that the daily OpenAlex job keeps following, with a per-watch limit and a shared daily budget, and run the job on demand.",
              "ac": ["AC-65.1 One daily run imports at most min(TOPIC_WATCH_DAILY_MAX_PAPERS, EMBED_MAX_PAPERS_PER_RUN) new papers (default 500).", "AC-65.2 Watching an entry that is not active returns HTTP 404."],
              "trigger": "Admin > Sync / Tags (catalogue); GET/POST /admin/topic-watches, POST /admin/topic-watches/run, PATCH/DELETE /admin/topic-watches/:id.", "evidence": "topic-watch/topic-watch.routes.ts; topic-watch.service.ts; config/env.ts TOPIC_WATCH_*"},
}
NEW_UC = [
    ["UC-52", "Link ORCID iD", "User; ORCID", "Connect or disconnect an ORCID iD through ORCID OAuth (FR-60)."],
    ["UC-53", "Apply to Mentor a Project", "Verified lecturer, Project owner", "Apply, shortlist, decline, withdraw and clarify before a mentorship invitation (FR-61)."],
    ["UC-54", "Record Manuscript Integrity", "Project member (author)", "Record integrity records and acknowledgements on a snapshot; accept AI suggestions with provenance (FR-62, FR-63)."],
    ["UC-55", "Build Literature Matrix and Assess Feasibility", "Project member", "Compare papers, record limitations, promote to gap candidates, assess feasibility (FR-64)."],
    ["UC-56", "Manage Topic Watches", "Administrator; OpenAlex", "Follow catalogue entries with the daily OpenAlex job (FR-65)."],
]
NEW_UI = [
    ["36", "Research projects", "Manuscript integrity (/projects/:projectId/manuscripts/:id/integrity)", "Integrity records, acknowledgements and export (FR-62, FR-63)."],
    ["37", "Academic identity", "ORCID callback (/integrations/orcid/callback)", "Completes ORCID linking (FR-60)."],
]
UI_EXTRA = {"UI-11": ["FR-60"], "UI-20": ["FR-64"], "UI-30": ["FR-61"], "UI-34": ["FR-65"]}
NEW_BR = [
    ["BR-23", "An ORCID iD can be connected to only one LumiGap account, and an account to one ORCID iD at a time; a connected ORCID proves ownership of the iD only, not an academic position (LI-06) (FR-60)."],
    ["BR-24", "Mentorship applications: only an active, e-mail-verified, verified lecturer who is open to mentoring and not a project member can apply, to a project that is seeking a mentor and to a role that is still open; one live application per project; after a decline the lecturer waits ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS; hourly limit ACADEMIC_RELATIONSHIP_REQUEST_LIMIT; only the owner shortlists or declines and only the applicant withdraws; at most 100 clarification notes; no attachments are shared before selection (FR-61)."],
    ["BR-25", "Manuscript integrity records are append-only and versioned with a checksum; AI and rights declarations count only when every author acknowledged the same evidence digest; records are read-only when the manuscript is archived or the project is completed (FR-62, FR-63)."],
    ["BR-26", "A limitation must be supported by human-accepted extractions of papers that are still included; only an OPEN limitation can be promoted to a gap candidate, once (FR-64)."],
    ["BR-27", "Feasibility is scored 1-5 on data availability, expertise, resources, timeline and risk; a score of 1 by any assessor is a blocker; verdict FEASIBLE when no blocker and mean >= 3.5, CONDITIONAL when no blocker and mean >= 2.5, otherwise NOT_FEASIBLE; scores of 1 or 2 need notes; team support cannot be recorded for a NOT_FEASIBLE candidate (FR-64)."],
    ["BR-28", "The daily topic-watch run imports at most min(TOPIC_WATCH_DAILY_MAX_PAPERS, EMBED_MAX_PAPERS_PER_RUN) new papers (default 500) and re-reads TOPIC_WATCH_OVERLAP_DAYS (default 7) before the last run; free-text sync is off unless SYNC_FREE_TEXT_ENABLED is true (FR-65)."],
]
NEW_BRX = {
    "BR-23": ("Constraint", "Team policy; orcid-oauth.service.ts", "Hard", "–"),
    "BR-24": ("Constraint", "Team policy; mentorship-applications.service.ts", "Hard", "–"),
    "BR-25": ("Constraint", "Team policy (research integrity); manuscript-integrity.service.ts", "Hard", "–"),
    "BR-26": ("Constraint", "Team method; project-limitation.service.ts", "Hard", "–"),
    "BR-27": ("Computation", "Team method; literature.rules.ts", "Hard", "–"),
    "BR-28": ("Constraint", "Team policy (cost control); topic-watch.service.ts, env.ts", "Hard", "Administrators can run the job on demand within the same budget."),
}
NEW_BR_FR = {"BR-23": ["FR-60"], "BR-24": ["FR-61"], "BR-25": ["FR-62", "FR-63"], "BR-26": ["FR-64"], "BR-27": ["FR-64"], "BR-28": ["FR-65"]}
BR18_APPEND = " In team screening mode two assigned reviewers reach a joint decision with exactly two outcomes, Include or Exclude; an exclusion needs a valid exclusion criterion, and asking for more information leaves the round unresolved."
NEW_NS = ["18", "Topic watches", "sync worker (topic-watch run)", "Follows the watched catalogue entries in OpenAlex within the daily budget (FR-65)."]
