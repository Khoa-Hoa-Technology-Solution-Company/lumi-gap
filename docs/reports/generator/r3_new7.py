"""Changes from main a81873c5 to main 35f91428, checked 06/12/2026.
Sources: 4003f68f (reviews/review-request.service.ts, review.service.ts, mentor-review-request.ts, migrations 20261205120000 and
20261205130000), c82dfa69 (credits/payos.service.ts, credit.routes.ts, workers/notification.worker.ts, config/env.ts),
762d9552 and c4647dfb (agent/agent.tools.ts, admin-ops/admin-ops.service.ts, pipeline/pipeline.queues.ts),
ea3bef2e (admin-ops/ops-monitor.service.ts, infrastructure/worker-heartbeat.ts, workers/notification.worker.ts)."""

FR_EXT7 = {
    "FR-69": (" Since main 35f91428 (05/12/2026) the author chooses the purpose of a mentor request: guidance feedback or a formal "
              "academic assessment. A guidance request needs no review template: the mentor writes feedback items, each marked as "
              "requiring action or not and optionally linked to an integrity check, and closes the round with one outcome. Send "
              "feedback completes the round (assessment COMPLETE; next step CONTINUE, or SELF_REVISE when an item requires action); "
              "request resubmission sets the next step RESUBMIT. When the full manuscript is shared the mentor can apply a published "
              "template, and internal readiness approval (STRONG) needs one. A formal assessment pins a published template when it "
              "is requested and needs the full manuscript.",
              ["AC-69.9 A formal assessment requested on a section or page excerpt returns HTTP 400 \"Formal assessment requires the full manuscript\".",
               "AC-69.10 Internal readiness approval without a review template returns HTTP 400 \"Select an assessment template and complete the applicable checks before approving\".",
               "AC-69.11 Removing the template of a formal assessment returns HTTP 403 \"This review requires its assigned template\".",
               "AC-69.12 Completing a guidance round while earlier required changes are unresolved returns HTTP 409 and the round stays open."]),
    "FR-32": (" Since main 35f91428 the payment link expires PAYOS_ORDER_TTL_MINUTES (default 15) minutes after it is created, and PayOS "
              "returns the user to Settings > Credits (/settings/credits), where the web and mobile apps check the order again.",
              ["AC-32.3 A new payment link carries an expiry PAYOS_ORDER_TTL_MINUTES after its creation."]),
    "FR-33": (" Since main 35f91428 the owner of a pending order can check it again or cancel it (POST /credits/payos/orders/:orderCode/sync "
              "and /cancel); both ask PayOS for the current state first, so a payment made just before a cancel is credited. A payment "
              "PayOS reports as paid with the order amount is credited once per order code, even when the order was already closed as "
              "cancelled or expired. Every minute the notification worker reconciles pending orders older than the expiry plus 2 "
              "minutes: paid orders are credited, cancelled or expired links are closed, and a link that is still payable with "
              "nothing paid is cancelled at PayOS and the order marked expired.",
              ["AC-33.3 Cancelling an order that is no longer pending returns HTTP 400 and changes nothing.",
               "AC-33.4 Checking or cancelling another user's order returns HTTP 404; more than 20 order actions per minute by one user are refused.",
               "AC-33.5 A payment whose amount differs from the order returns HTTP 400 and adds no credits."]),
    "FR-80": (" Since main 35f91428 the agent of an administrator can also propose operations actions: retry failed jobs (up to 100) or "
              "clean failed jobs of a queue, pause or resume a queue, start the embedding or paper-analysis backlog, retry or cancel "
              "one AI run, lock (SUSPENDED or DISABLED) or unlock an account, and sign a user out of every device. Pausing a queue, "
              "changing an account status and signing a user out need a reason (3-500 characters). The role is checked when the "
              "action is proposed and again, from the database, when it is confirmed; queue changes are written to the audit log "
              "with via=agent.",
              ["AC-80.5 Confirming an administrator action after the account was demoted or locked returns HTTP 403 and nothing changes.",
               "AC-80.6 Retrying failed jobs of the report, gaps, ai-jobs or community-posts queue is refused and no job is retried."]),
    "FR-82": (" Since main 35f91428 the operations assistant also reads worker status (with starts and losses in the last 24 hours), "
              "queue status, failed jobs, stuck work, AI operations, audit logs, the moderation queue and users (at most 10 results), "
              "and opens admin pages. The notification worker evaluates the alerts again every OPS_MONITOR_INTERVAL_MS (default 5 "
              "minutes) and notifies all administrators when a critical or warning alert starts or escalates, or a critical alert "
              "clears; it sends a daily digest at OPS_DIGEST_CRON (default 01:00 UTC, 08:00 in Vietnam). Worker start, stop, loss and "
              "return events are kept for 14 days. OPS_MONITOR_ENABLED=false turns the monitor off.",
              ["AC-82.5 An alert that is unchanged between two monitor runs sends no notification; the same critical alert is announced at most once per hour and the same warning at most once per 6 hours."]),
}

NEW_BR7 = [
    ["BR-79", "A mentor guidance request needs no review template; a formal assessment and every peer review use a published template version pinned when the request is made (FR-69, BR-12)."],
    ["BR-80", "Internal readiness approval by a mentor needs a review template and the full manuscript; a section or page excerpt receives feedback only (FR-69)."],
    ["BR-81", "A PayOS order still pending PAYOS_ORDER_TTL_MINUTES (default 15) plus 2 minutes after creation is reconciled with PayOS and closed as expired or cancelled unless PayOS reports it paid (FR-32, FR-33)."],
    ["BR-82", "A payment that PayOS confirms with the order amount is credited once per order code, also when the order was already closed as cancelled or expired (FR-33, BR-16)."],
    ["BR-83", "An operations action proposed by the agent runs only after an administrator confirms it and only while the confirming account is an active administrator (FR-80)."],
    ["BR-84", "Failed jobs of the report, gaps, ai-jobs and community-posts queues are never retried as they are (FR-80)."],
    ["BR-85", "Administrators are notified only of alert changes, at most once per hour for the same critical alert and once per 6 hours for the same warning (FR-82)."],
]
NEW_BRX7 = {
    "BR-79": ["Constraint", "Team policy; review-request.service.ts; review_requests_template_required_check", "Hard", "–"],
    "BR-80": ["Constraint", "Team policy; review.service.ts (submitReview)", "Hard", "–"],
    "BR-81": ["Action enabler", "Team policy; payos.service.ts (expireStaleOrders); notification.worker.ts", "Hard", "A link PayOS reports as being paid stays pending for the next pass."],
    "BR-82": ["Constraint", "Team policy; payos.service.ts (settlePaidOrder)", "Hard", "–"],
    "BR-83": ["Constraint", "Team policy; agent.tools.ts (runConfirmedAction); admin-ops.service.ts", "Hard", "–"],
    "BR-84": ["Constraint", "Team policy; pipeline.queues.ts (RETRYABLE_QUEUE_NAMES)", "Hard", "A failed AI run is retried through the AI run retry, within its attempt limit."],
    "BR-85": ["Action enabler", "Team policy; ops-monitor.service.ts (diffAlerts, REPEAT_WINDOW_MS)", "Hard", "–"],
}
NEW_BR_FR7 = {"BR-79": ["FR-69"], "BR-80": ["FR-69"], "BR-81": ["FR-32", "FR-33"], "BR-82": ["FR-33"],
              "BR-83": ["FR-80"], "BR-84": ["FR-80"], "BR-85": ["FR-82"]}

NEW_NS7 = [
    ["24", "Operations monitor", "notification worker (ops-monitor every 5 minutes, ops-digest daily)",
     "Evaluates the early-warning rules again, notifies administrators of alert changes and sends the daily digest (FR-82)."],
    ["25", "PayOS order sweep", "notification worker (maintenance tick every minute)",
     "Reconciles pending PayOS orders past their expiry with PayOS (FR-32, FR-33)."],
]
