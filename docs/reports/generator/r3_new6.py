"""Scheduled AI community posts (main 2d16e2b5, PRs #172, #173, #177) and the trends changes of PR #175; checked 04/12/2026.
Sources: apps/backend/src/modules/community-posts/*, prisma/community-digest.prisma, migrations 20261204090000 and 20261204140000,
workers/community-summary.worker.ts, infrastructure/public-fetch.ts, modules/trends/* (dto/trends.schema.ts, trend.verdict.ts,
trend.openalex-periods.ts), web pages/admin/community-posts.tsx, layouts/AdminLayout.tsx."""

NEW_FR6 = {
    "FR-84": {
        "title": "Schedule AI-Written Community Posts", "actors": "Administrator", "status": "Implemented",
        "summary": "Lets an administrator create schedules that publish an AI-written research news digest to the forum. A schedule has a "
                   "name, a forum category, an optional research community, 1-12 posting times (HH:mm) on chosen days of the week in an IANA "
                   "time zone, up to 10 topics (or the topics of the research community), the sources to use (LumiGap data: papers added or "
                   "published in the last 21 days and shareable research gaps; and/or up to 10 HTTPS RSS or Atom feeds, items of the last 3 "
                   "days), the language (Vietnamese or English), optional editor notes (up to 1,000 characters), an optional illustration with "
                   "a chosen image model, and an on/off switch. At each slot the community-summary worker writes one post from the collected "
                   "sources, cites them as numbered links, adds an AI-disclosure line and publishes it as a forum discussion in the name of the "
                   "administrator who created the schedule. The administrator can also post now, see the last 20 runs of a schedule "
                   "(published, skipped or failed, with the reason) and edit or delete a schedule. Posts are written with the agent AI "
                   "connection (FR-83), otherwise the platform AI connection.",
        "ac": ["AC-84.1 With fewer than 2 new sources the run is SKIPPED with \"Not enough new items for a digest.\" and nothing is posted.",
               "AC-84.2 Post now while a run of the same schedule is queued or running returns HTTP 409 \"A post for this schedule is already being written\".",
               "AC-84.3 A slot more than 30 minutes late (worker not running) is recorded as SKIPPED and is not posted later.",
               "AC-84.4 An RSS feed that is not an HTTPS URL, or contains a user name or password, is refused with HTTP 400 \"RSS feeds must be HTTPS URLs\".",
               "AC-84.5 When the illustration cannot be generated, the post is published without it and the run records \"Image skipped\".",
               "AC-84.6 Only an administrator can manage schedules (HTTP 403 otherwise)."],
        "trigger": "Admin > Scheduled AI posts (/admin/community-posts); API /api/v1/admin/community-posts: GET /targets, GET /, POST /, PUT /:id, "
                   "DELETE /:id, GET /:id/runs, POST /:id/run; public image GET /api/v1/community-post-images/:id.",
        "evidence": "community-posts/community-posts.service.ts (create, tick, executeRun, composeBody); schedule.ts (nextRunAfter); rss.ts; "
                    "infrastructure/public-fetch.ts; workers/community-summary.worker.ts; prisma/community-digest.prisma; "
                    "web pages/admin/community-posts.tsx",
    },
}

# Extensions of existing requirements: FR -> (text appended to the summary, extra acceptance criteria)
FR_EXT6 = {
    "FR-69": (" Since main a81873c5 (PR #179) an excerpt can also be a set of manuscript sections (at most 20) instead of PDF pages: "
              "only the selected sections and the PNG or JPEG figures they include are compiled into a separate PDF, without the rest of "
              "the source, the bibliography or the full-manuscript PDF. The author previews that PDF before sending; the preview is valid "
              "for one hour and is checked again on sending, so the mentor receives the file the author saw. A mentor sees a LaTeX "
              "revision as PDF only.",
              ["AC-69.7 An excerpt must name either sections or PDF pages, not both and not neither (HTTP 400 \"Choose either manuscript sections or PDF pages for the excerpt.\").",
               "AC-69.8 Sending a section excerpt without a preview, or after the one-hour preview expired or the sections changed, returns HTTP 409; a user can request at most 5 section previews per minute."]),
    "FR-11": (" Since main 2d16e2b5 (PR #175) the topic list can be searched by topic, field or subfield name (q) and sorted by trend "
              "verdict, total papers, Sen's slope (steepest rise first) or name, on the server; the fastest-rising topic is chosen from "
              "every tested topic, not only the page shown. In the month and quarter view, works dated exactly 1 January (known only by "
              "year) are left out of the counts, so January and Q1 compare with other months. The most-cited papers of a topic and the "
              "context of the AI explanation use the topic's primary-topic papers only, one record per work.",
              ["AC-11.6 GET /trends with sortBy=slope lists the steepest rising topics first; q filters topics without changing the verdict counts."]),
}

NEW_UC6 = [
    ["UC-75", "Schedule AI-Written Community Posts", "Administrator", "Create, run now, pause, edit and delete schedules of AI news digests posted to the forum (FR-84)."],
]

NEW_UI6 = [
    ["73", "Administration", "Admin > Scheduled AI posts (/admin/community-posts)", "Schedules, posting times, sources, last runs and Post now (FR-84)."],
]

NEW_BR6 = [
    ["BR-76", "A scheduled community post is written only from the sources collected for that run and lists them; it carries an AI-disclosure line, and a source used by one of the last 30 published posts of the schedule is not used again (FR-84)."],
    ["BR-77", "A scheduled post is published at most once per slot: a run is never retried, a slot more than 30 minutes late is skipped, and Post now is refused while a run of the schedule is queued or running (FR-84)."],
    ["BR-78", "RSS feeds of a schedule must be public HTTPS URLs without credentials; every address of the host must be public, at most 10 feeds per schedule (FR-84)."],
]
NEW_BRX6 = {
    "BR-76": ["Constraint", "Team policy; community-posts.service.ts (SYSTEM prompt, composeBody, HISTORY_RUNS)", "Hard", "–"],
    "BR-77": ["Constraint", "Team policy; community-posts.service.ts (tick, runNow); queue.ts (attempts 1)", "Hard", "–"],
    "BR-78": ["Constraint", "Team policy; dto/community-posts.schema.ts; infrastructure/public-fetch.ts", "Hard", "–"],
}
NEW_BR_FR6 = {"BR-76": ["FR-84"], "BR-77": ["FR-84"], "BR-78": ["FR-84"]}

NEW_NS6 = [["23", "Scheduled community posts", "community-summary worker (community-posts queue, tick every minute)",
            "Queues the due schedules every minute and writes and publishes one post per run (FR-84)."]]

NEW_AUTH6 = [["Scheduled AI community posts", "", "", "", "", "X"]]

NEW_MSG6 = [
    ["50", "MSG50", "Toast (HTTP 409)", "Post now while a run of the schedule is in progress", "A post for this schedule is already being written"],
    ["51", "MSG51", "In line (HTTP 400)", "An RSS feed is not an HTTPS URL", "RSS feeds must be HTTPS URLs"],
]

# Code-alignment fixes found on 04/12/2026: supervision role proposals were retired on main fe2255c1 (30/11/2026,
# mentor-roles.service.ts propose/respond always return HTTP 409; test supervisor-discovery.persistence.test.ts).
FR_FIX6 = [
    ("FR-68", "summary",
     "lets the owner propose supervision roles (primary, secondary or unassigned) that the mentors accept or decline.",
     "supervision roles (primary, secondary) were retired on main fe2255c1 (30/11/2026): all mentors of a project have equal standing, a new role proposal or a response to an earlier one is refused, and earlier proposals stay visible as history."),
    ("FR-68", "ac", "AC-68.1 Only the project owner can propose supervision roles; others get HTTP 403.",
     "AC-68.1 A role proposal by the project owner returns HTTP 409 because role assignment is retired; a proposal by anyone else returns HTTP 403."),
    ("FR-68", "ac", "AC-68.2 A second role proposal while one is pending returns HTTP 409.",
     "AC-68.2 Accepting or declining an earlier role proposal returns HTTP 409 and the current mentorship is kept unchanged."),
    # Manual affiliation approval was retired on main e9828fb9 (29/11/2026): student-affiliation.service.ts submit always
    # returns HTTP 400, an administrator decision on an AFFILIATION request returns HTTP 409.
    ("FR-43", "data", "type POSITION|AFFILIATION;",
     "type POSITION (a request of type AFFILIATION is refused with HTTP 400 since main e9828fb9, 29/11/2026: the institution is self-declared in the profile or recognised from a verified institutional e-mail);"),
]
BR_TEXT6 = {
    "BR-31": "Supervision roles are retired (main fe2255c1, 30/11/2026): all mentors of a project have equal standing; a new role proposal or a response to an earlier proposal is refused with HTTP 409, and earlier proposals stay as history (FR-68).",
}
UC_FIX6 = [("UC-59", "Mentor workspace, internal mentor suggestions and supervision roles (FR-68).",
            "Mentor workspace and internal mentor suggestions; supervision roles retired, earlier proposals shown as history (FR-68).")]
