"""Changes from main 35f91428 to main 63a7ea51, checked 07/12/2026.
Sources (read with git show origin/main:<path>):
- b2afb6e7 identity/identity-foundation.rules.ts (policyCapabilities), authorization/capability.service.ts (list,
  assertGapValidation), gaps/gap-validation.service.ts (validationViewer, reviewerProjectConflicts), gaps/gaps.routes.ts.
"""

# FR field fixes: (FR id, field, old text, new text). The old text must exist.
FR_FIX8 = [
    ("FR-20", "status", "Partial", "Implemented"),
    ("FR-20", "desc", "Status: Partial.", "Status: Implemented."),
    ("FR-20", "rules",
     "PARTIAL: no code path grants GAP_VALIDATION automatically (policy capabilities do not include it); it must be inserted in user_capabilities by an operator.",
     "Since main 63a7ea51 a verified lecturer (active account, verified e-mail, academic role LECTURER with VERIFIED role status "
     "and VERIFIED position, no academic restriction) receives GAP_VALIDATION from the capability policy, together with "
     "REVIEW_ARTIFACT, STRUCTURED_REVIEW and MENTOR_PROJECT. Another user, an administrator included, can vote only with an "
     "ACTIVE GAP_VALIDATION row that was not written by the policy (source other than SYSTEM_POLICY_V1). The right is checked "
     "again inside the vote transaction."),
    ("FR-20", "rules",
     "project members cannot validate their project's gap externally.",
     "project members cannot validate their project's gap externally; an expert who owns the project, was a member of it at any "
     "time, or is or was its mentor (ACTIVE or ENDED) does not see the gap in the queue (conflict of interest)."),
]

FR_EXT8 = {
    "FR-20": ("",
              ["AC-20.4 A verified lecturer who has no conflict with the gap's project sees it in the validation queue and can vote "
               "without any manual grant; a lecturer whose position is no longer VERIFIED gets HTTP 403 \"GAP_VALIDATION capability is "
               "no longer active\"."]),
}

BRX_FIX8 = {
    "BR-09": ("Constraint", "Team policy; GAP_VALIDATION_QUORUM; identity-foundation.rules.ts (policyCapabilities)", "Hard",
              "Verified lecturers hold GAP_VALIDATION automatically since main 63a7ea51; other users need a manual grant."),
}

ACTOR_FIX8 = ("A user holding the capability GAP_VALIDATION.",
              "A verified lecturer (granted GAP_VALIDATION automatically), or a user with a manual GAP_VALIDATION grant.")

UC14_PRE_FIX8 = ("the expert holds GAP_VALIDATION and is not the creator or a project member.",
                 "the expert holds GAP_VALIDATION (every verified lecturer does) and is not the creator, a present or former "
                 "project member, or a present or former mentor of the project.")

# ---------------------------------------------------------------- L2 and L3 (main 63a7ea51)
# Sources: research-briefs/research-brief.service.ts, research-brief.routes.ts, credits/credit-policy.ts
# (generate_brief_questions: 5); trends/trend-forecast.engine.ts, trend.forecast.ts, trend-forecast.prompt.ts,
# trend-forecast.service.ts, trend.routes.ts, workers/trend-forecast.worker.ts, config/env.ts (TREND_FORECAST_*);
# web pages/trends.url.ts, pages/research-briefs.
NEW_FR8 = {
    "FR-85": {
        "title": "Plan a Research Brief", "actors": "User", "status": "Implemented",
        "summary": "Lets a user save a research direction as a research brief and turn it into a project. A brief is started from a "
                   "topic of the latest completed trend forecast (FR-86) and one of its research directions; it keeps a snapshot of the "
                   "topic, the chosen seed papers and the language. The user can (1) estimate literature coverage for three lenses "
                   "(field validation, reproducibility, transfer) from OpenAlex keyword counts over the last 3 years, (2) ask the AI for "
                   "research questions grounded on the seed papers, (3) choose one question, edit the brief, archive or restore it, and "
                   "(4) start a project from it. A gap analysis can also be started from the brief with its research question (the analysis keeps brief_id and research_question), and the brief lists these evidence-checked gaps. Starting a project fills the research plan from the selected question, records the "
                   "activity PROJECT_CREATED_FROM_BRIEF, attaches the seed papers if asked, creates starter tasks, saves a trend snapshot "
                   "and follows the topic if asked; these last steps are best effort and their result is reported. A brief is DRAFT, "
                   "CONVERTED (became a project) or ARCHIVED.",
        "ac": ["AC-85.1 A brief cannot be started from a topic flagged as a level shift (HTTP 400).",
               "AC-85.2 A second open brief for the same owner, topic and direction is refused with HTTP 409 \"You already have an open brief for this topic and direction\".",
               "AC-85.3 Asking for questions charges 5 credits up front; the credits are refunded once on a cache hit or a failure, and nothing is charged or queued when the brief has no seed paper.",
               "AC-85.4 Asking for questions while they are queued or running returns HTTP 409 \"Questions are already being generated for this brief\".",
               "AC-85.5 Starting a project without a selected question returns HTTP 409 \"Choose a research question before starting a project\"; an archived brief must be restored first; a CONVERTED brief can no longer be edited (HTTP 409).",
               "AC-85.6 More than 60 brief writes or 10 question requests per user per hour return HTTP 429."],
        "trigger": "Saved research directions (/research-briefs, /research-briefs/:id); API /api/v1/research-briefs: POST /, GET /, GET /:id, PATCH /:id, POST /:id/coverage, POST /:id/questions, POST /:id/project.",
        "evidence": "research-briefs/research-brief.service.ts (create, update, computeCoverage, requestQuestions, createProject); research-brief.routes.ts; credits/credit-policy.ts (generate_brief_questions); ai-jobs queue (RESEARCH_BRIEF_QUESTIONS_JOB); web pages/research-briefs",
    },
    "FR-86": {
        "title": "Forecast Fast-Growing Research Topics", "actors": "Guest, User, Administrator", "status": "Implemented",
        "summary": "Forecasts which research topics are likely to grow fastest in the next year. Once a week the trend-forecast worker "
                   "builds a topic-by-year panel from the corpus, keeps topics with at least 100 papers (TREND_FORECAST_MIN_PAPERS), "
                   "and trains a logistic model on up to seven signals (growth in the first half-year, growth of the previous year, "
                   "acceleration, long-term trend, growth of neighbouring topics, attention growth and size). A topic counts as fast "
                   "growing when its share of publications grows among the fastest 10% of topics from the last complete year to the end "
                   "of the year after the decision year (production run of 07/12/2026: decision year 2026, growth from 2025 to the end "
                   "of 2027, 309 ranked topics). The model is checked with a walk-forward backtest "
                   "and its probabilities are calibrated (isotonic) on the last 3 years. Topics whose share jumps suddenly (level "
                   "shift) are listed apart and not forecast. The outlook is \"likely\" at a probability of 0.7 or more and \"possible\" "
                   "from 0.4. The AI explains the top topics (TREND_FORECAST_EXPLAIN_TOP, default 10) and writes a field summary in "
                   "Vietnamese and English. The Trends page opens on this forecast.",
        "ac": ["AC-86.1 Before the first completed run the forecast endpoint returns no forecast (null) and the page says so.",
               "AC-86.2 A topic flagged as a level shift is shown in a separate list without a probability and cannot start a research brief.",
               "AC-86.3 Only an administrator can queue a forecast run (HTTP 403 otherwise); repeated requests within the same hour use the same job."],
        "trigger": "Trends, tab Forecast (/trends); API GET /api/v1/trends/forecast?lang&limit&includeFlagged (guest allowed); admin POST /api/v1/trends/forecast/refresh (HTTP 202).",
        "evidence": "trends/trend-forecast.engine.ts (FORECAST_MIN_PAPERS, resolveEngineOptions); trend.forecast.ts (FORECAST_FEATURES, DEFAULT_LABEL_TOP); trend-forecast.prompt.ts (outlook); trend-forecast.service.ts; trend.controller.ts; workers/trend-forecast.worker.ts; prisma models TrendForecastRun, TrendForecastTopic",
    },
}

FR_EXT8.update({
    "FR-11": (" Since main 63a7ea51 the Trends page has three tabs, Forecast (FR-86), Topics and Compare, and opens on Forecast; "
              "older links to the dataset or scope view open the Forecast tab.", []),
})

BR_FIX8 = [
    ("BR-03", "mentor assessment 5, and format check 2", "mentor assessment 5, research brief questions 5, and format check 2"),
]

NEW_BR8 = [
    ["BR-86", "Research brief questions cost 5 credits charged before the job is queued; the charge is refunded once when the answer "
              "comes from the cache or the job fails, and no charge is made when the brief has no seed paper (FR-85)."],
    ["BR-87", "A user has at most one open research brief per topic and direction; a brief becomes CONVERTED when it starts a project "
              "and can no longer be edited, and an ARCHIVED brief must be restored before it can start a project (FR-85)."],
    ["BR-88", "The trend forecast uses only topics with at least TREND_FORECAST_MIN_PAPERS papers (default 100); topics with a "
              "suspected level shift are listed apart and get no probability; the outlook is likely at 0.7 or more and possible "
              "from 0.4 (FR-86)."],
]
NEW_BRX8 = {
    "BR-86": ["Computation", "Team policy; credits/credit-policy.ts; research-brief.service.ts (requestQuestions)", "Hard", "–"],
    "BR-87": ["Constraint", "research-brief.service.ts; unique index on research_briefs", "Hard", "–"],
    "BR-88": ["Computation", "trend-forecast.engine.ts; trend-forecast.prompt.ts; TREND_FORECAST_MIN_PAPERS", "Hard", "–"],
}
NEW_BR_FR8 = {"BR-86": ["FR-85"], "BR-87": ["FR-85"], "BR-88": ["FR-86", "FR-11"]}

NEW_UC8 = [
    ["UC-76", "Plan a Research Brief", "User", "Save a forecast direction as a brief, check coverage, generate and choose a research question, and start a project (FR-85)."],
    ["UC-77", "View the Trend Forecast", "Guest, User, Administrator", "Read the forecast of fast-growing topics with explanations; an administrator can queue a new run (FR-86, FR-11)."],
]
NEW_UI8 = [
    ["74", "Research", "Saved research directions (/research-briefs)", "List of the user's briefs by status (FR-85)."],
    ["75", "Research", "Research brief detail (/research-briefs/:id)", "Coverage by lens, AI research questions, selected question and Start project (FR-85)."],
]
UI_FIX8 = [("4", "Topic statistics, verdict filter", "Forecast tab with probabilities, outlook and explanations (FR86), topic statistics, verdict filter")]

NEW_NS8 = [
    ["26", "Trend forecast", "trend-forecast worker (cron TREND_FORECAST_CRON, default Monday 05:00 UTC)", "Builds the weekly forecast run, its topics and the AI explanations; an administrator can queue a run (FR-86)."],
    ["27", "Research brief questions", "ai-jobs worker (RESEARCH_BRIEF_QUESTIONS_JOB)", "Generates research questions for a brief and refunds the credits once on a cache hit or failure (FR-85)."],
]
NEW_MSG8 = [
    ["52", "MSG52", "Toast (HTTP 409)", "Start a project from a brief without a selected question", "Choose a research question before starting a project"],
    ["53", "MSG53", "Inline message", "AI question generation for a brief failed", "The AI could not produce suitable questions. Your credits were refunded; you can retry or use the template question."],
]
NEW_AUTH8 = [
    ["View the trend forecast", "X", "X", "X", "X", "X"],
    ["Research briefs (verified e-mail)", "", "X", "X", "X", "X"],
    ["Queue a trend forecast run", "", "", "", "", "X"],
]
