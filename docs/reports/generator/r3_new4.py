"""LumiGap Agent and the admin AI operations center (main fc7b4d98, PRs #168, #169, #170; checked 04/12/2026).
Sources: apps/backend/src/modules/agent/*, modules/admin-ops/*, prisma/agent.prisma, routes/index.ts,
web features/agent/*, features/admin/components/admin-ai-ops.tsx, agent-ai-settings.tsx, pages/home.tsx, layouts/MainLayout.tsx."""

EV4 = "Verified in code on main fc7b4d98; 25 backend unit tests pass (agent 19, admin-ops 6) on 04/12/2026"

NEW_FR4 = {
    "FR-79": {
        "title": "Chat with LumiGap Agent", "actors": "User (signed in); Administrator", "status": "Implemented",
        "summary": "Lets a signed-in user ask the in-app AI assistant questions in a conversation. The agent answers with read-only tools "
                   "(search papers, trends, paper counts, paper detail, own Library, projects, reports and notifications, communities, forum "
                   "categories and posts) and links to in-app pages; it sees the page the user is on, the last 14 messages of the conversation, "
                   "the user's rules, instructions and relevant memories. The web client keeps a conversation list; a conversation can be "
                   "reopened, deleted, or all conversations cleared. The agent uses the AI connection chosen by an administrator for the agent "
                   "(FR-83) or the platform AI connection; it never uses the user's personal AI connection. Web only; the mobile app has no agent.",
        "ac": ["AC-79.1 Sending more than 15 messages within one minute returns HTTP 429 \"You are sending messages too quickly. Please wait a moment.\"",
               "AC-79.2 A retry with the same clientKey returns the stored answer and creates no second message.",
               "AC-79.3 When the AI provider fails, the call returns HTTP 503 and the user message stays without an answer, so a retry runs the model again.",
               "AC-79.4 A user can open or delete only their own conversations (HTTP 404 for another user's conversation).",
               "AC-79.5 Passwords, API keys, tokens and card-like numbers in a message are replaced by [redacted] before the text reaches the model."],
        "trigger": "Home (/home, mode \"Ask LumiGap Agent\", the default); agent launcher on every signed-in page; API /api/v1/agent: POST /messages, "
                   "GET /conversations, DELETE /conversations, GET /conversations/:id, DELETE /conversations/:id.",
        "evidence": "agent/agent.service.ts (sendMessage); agent.tools.ts (READ_TOOLS); agent.memory.ts (redactSensitive); agent.routes.ts; "
                    "web features/agent/components/home-agent-chat.tsx, agent-launcher.tsx",
    },
    "FR-80": {
        "title": "Confirm or Reject an Agent Action", "actors": "User (signed in)", "status": "Implemented",
        "summary": "When the user asks the agent to change something, the agent only proposes the action and shows it under its reply with "
                   "Confirm and Reject. Proposed actions: save or remove a bookmark, mark all notifications read, create a report, add a paper "
                   "to a project, create or update a project, run a research-gap analysis, join a community, create a forum post, reply to a "
                   "forum post. A confirmed action runs with the confirming user's identity through the same service and access check as its "
                   "own API route, and the result is added to the conversation. Report and gap-analysis actions use credits as their own "
                   "features do.",
        "ac": ["AC-80.1 An action not confirmed within 30 minutes becomes EXPIRED and does not run.",
               "AC-80.2 Confirming or rejecting an action that was already handled returns HTTP 409 \"This action was already handled\"; a double click runs the action once.",
               "AC-80.3 A confirmed action that the user may not perform (for example a forum post without the forum:write permission) ends as FAILED with the reason, and nothing is changed.",
               "AC-80.4 A user can confirm or reject only their own actions (HTTP 404 otherwise)."],
        "trigger": "Action card under an agent reply (home chat and launcher); API POST /api/v1/agent/actions/:id/confirm, POST /api/v1/agent/actions/:id/reject.",
        "evidence": "agent/agent.tools.ts (WRITE_TOOLS, proposeAction, runConfirmedAction, ACTION_TTL_MS); agent.service.ts (resolveAction); prisma/agent.prisma (AgentAction)",
    },
    "FR-81": {
        "title": "Personalize LumiGap Agent", "actors": "User (signed in)", "status": "Implemented",
        "summary": "Lets the user choose a persona (assistant, peer or expert), write custom instructions (up to 2,000 characters), add, edit, "
                   "switch off and delete rules (up to 30, 3-500 characters each), and turn memory on or off. With memory on, the agent stores "
                   "long-term memories (fact, preference, habit, goal): the user can add one, the agent saves one when asked to remember, and a "
                   "background job extracts memories from the conversation every third user message. The user can list and delete memories, "
                   "clear all memories and reset the usage habits (tool and topic counters).",
        "ac": ["AC-81.1 Adding a 31st rule returns HTTP 400 \"You can add up to 30 rules\".",
               "AC-81.2 With memory off, no memory is recalled or extracted.",
               "AC-81.3 A user keeps at most 200 memories; beyond that the least important, least recently used automatic memories are removed first.",
               "AC-81.4 A settings update with no field returns HTTP 400 \"Nothing to update\"."],
        "trigger": "Settings > Assistant (/settings/assistant), also from the launcher; API /api/v1/agent: GET and PATCH /settings, DELETE /settings/habits, "
                   "POST /rules, PATCH and DELETE /rules/:id, GET, POST and DELETE /memories, DELETE /memories/:id.",
        "evidence": "agent/agent.service.ts (settings, rules, memories); agent.memory.ts (saveMemory, recallMemories, processMemoryExtraction); "
                    "workers/ai-jobs.worker.ts (agent_memory job); web features/agent/components/agent-settings-section.tsx, agent-persona-picker.tsx",
    },
    "FR-82": {
        "title": "Monitor AI Operations with Early Warnings", "actors": "Administrator", "status": "Implemented",
        "summary": "The admin dashboard shows an AI operations center: early-warning alerts (critical, warning, info) computed by fixed rules "
                   "over live metrics (database, Redis, workers, AI and embedding providers, failed AI work, failed queue jobs, stuck AI jobs, "
                   "OpenAlex sync, content reports, moderation backlog, sign-up spikes, failed agent actions, verification, paper-request and "
                   "appeal backlogs, embedding coverage), each with the measured value and a link to the admin page to open; an overall status; "
                   "and an operations assistant: the agent chat with four admin-only read tools (platform overview, early warnings, recent "
                   "failures with redacted errors, daily activity trend). The administrator can ask the assistant to explain an alert.",
        "ac": ["AC-82.1 Only an administrator can read the alerts (HTTP 403 otherwise).",
               "AC-82.2 \"Spike in failed AI work\" is critical when there are at least 5 failed AI runs, reports or gap analyses in 24 hours and at least twice the previous 24 hours.",
               "AC-82.3 Alerts are ordered critical, warning, info and are given in English or Vietnamese (lang=en|vi).",
               "AC-82.4 A non-administrator asking the agent for an admin tool gets \"This tool is only available to platform administrators.\""],
        "trigger": "Admin dashboard (/admin), AI operations section; API GET /api/v1/admin/ops/alerts?lang=en|vi&refresh=true|false; operations assistant through POST /api/v1/agent/messages.",
        "evidence": "admin-ops/admin-ops.service.ts (evaluateAlerts, overview, recentFailures, activityTrend); admin-ops.routes.ts; agent.tools.ts (ADMIN_TOOLS); "
                    "web features/admin/components/admin-ai-ops.tsx, pages/admin/index.tsx",
    },
    "FR-83": {
        "title": "Configure the Agent AI Connection", "actors": "Administrator", "status": "Implemented",
        "summary": "Lets an administrator add AI connections used only by the agent (name, provider protocol, base URL, API key, one model), list "
                   "the models of a connection, choose the active connection and remove one. The API key is stored encrypted and never "
                   "returned. With no active connection the agent uses the platform AI connection.",
        "ac": ["AC-83.1 At most one agent connection is active at a time.",
               "AC-83.2 A Gemini connection without an API key returns HTTP 400; changing the base URL requires entering the key again.",
               "AC-83.3 Only an administrator can manage agent connections (HTTP 403 otherwise)."],
        "trigger": "Admin > Platform settings (/admin/settings), Agent AI section; API /api/v1/admin/agent-connections: GET /, POST /models, POST /connections, PUT /active, DELETE /connections/:id.",
        "evidence": "agent/agent-ai.service.ts; agent-ai.runtime.ts; agent.routes.ts (agentAdminRouter); prisma/agent.prisma (AgentAiConnection); "
                    "web features/admin/components/agent-ai-settings.tsx",
    },
}

NEW_UC4 = [
    ["UC-70", "Chat with LumiGap Agent", "User", "Ask questions, get answers with papers and page links, manage conversations (FR-79)."],
    ["UC-71", "Confirm or Reject an Agent Action", "User", "Review an action the agent proposes and confirm or reject it (FR-80)."],
    ["UC-72", "Personalize LumiGap Agent", "User", "Persona, instructions, rules and memories of the agent (FR-81)."],
    ["UC-73", "Monitor AI Operations", "Administrator", "Read early warnings and ask the operations assistant (FR-82)."],
    ["UC-74", "Configure the Agent AI Connection", "Administrator", "Add, activate and remove the AI connection used by the agent (FR-83)."],
]

# Web screens; rows of D["screens"]: [number, group, name, description]
NEW_UI4 = [
    ["69", "AI assistant", "Home with \"Ask LumiGap Agent\" and the agent launcher (/home, every signed-in page)", "Agent chat, conversation list and action cards (FR-79, FR-80)."],
    ["70", "AI assistant", "Settings > Assistant (/settings/assistant)", "Persona, instructions, rules, memories and habits of the agent (FR-81)."],
    ["71", "Administration", "Admin dashboard: AI operations center (/admin)", "Early-warning alerts and operations assistant (FR-82)."],
    ["72", "Administration", "Admin > Platform settings: Agent AI (/admin/settings)", "AI connections used only by the agent (FR-83)."],
]
UI_EXTRA4 = {}

NEW_BR4 = [
    ["BR-68", "An action proposed by the agent runs only after the user confirms it, and only within 30 minutes of the proposal (FR-80)."],
    ["BR-69", "A confirmed agent action runs with the confirming user's identity and passes the same access check as its own API route (FR-80)."],
    ["BR-70", "The agent never uses a user's personal AI connection; it uses the active agent connection, otherwise the platform AI connection (FR-79, FR-83)."],
    ["BR-71", "A user sends at most 15 messages to the agent per minute (FR-79)."],
    ["BR-72", "Passwords, API keys, tokens and card-like numbers are redacted before a message reaches the model or is stored as a memory (FR-79, FR-81)."],
    ["BR-73", "A user keeps at most 30 agent rules, 200 memories and 200 conversations; the oldest conversations and the least important automatic memories are removed first (FR-79, FR-81)."],
    ["BR-74", "Admin operations tools and early-warning alerts are available only to administrators (FR-82)."],
    ["BR-75", "Early-warning alerts come from fixed rules over live metrics, not from an AI model (FR-82)."],
]
NEW_BRX4 = {
    "BR-68": ["Constraint", "Team policy; agent.tools.ts (ACTION_TTL_MS), agent.service.ts", "Hard", "–"],
    "BR-69": ["Constraint", "Team policy; agent.tools.ts (runConfirmedAction)", "Hard", "–"],
    "BR-70": ["Constraint", "Team policy; agent-ai.runtime.ts, prisma/agent.prisma", "Hard", "–"],
    "BR-71": ["Constraint", "Team policy; agent.routes.ts (agentChatLimiter)", "Hard", "–"],
    "BR-72": ["Constraint", "Team policy; agent.memory.ts (redactSensitive)", "Hard", "–"],
    "BR-73": ["Computation", "Team policy; agent.service.ts, agent.memory.ts", "Hard", "–"],
    "BR-74": ["Constraint", "Team policy; admin-ops.routes.ts, agent.tools.ts", "Hard", "–"],
    "BR-75": ["Fact", "Team policy; admin-ops.service.ts (evaluateAlerts)", "Hard", "–"],
}
NEW_BR_FR4 = {
    "BR-68": ["FR-80"], "BR-69": ["FR-80"], "BR-70": ["FR-79", "FR-83"], "BR-71": ["FR-79"],
    "BR-72": ["FR-79", "FR-81"], "BR-73": ["FR-79", "FR-81"], "BR-74": ["FR-82"], "BR-75": ["FR-82"],
}
NEW_NS4 = [["22", "Agent memory extraction", "ai-jobs worker (agent_memory job)", "Extracts long-term memories from a conversation every third user message when memory is on (FR-81)."]]
NEW_AUTH4 = [
    ["Chat with LumiGap Agent; confirm agent actions; agent settings", "", "X", "X", "X", "X"],
    ["AI operations center, operations assistant, agent AI connection", "", "", "", "", "X"],
]
NEW_MSG4 = [
    ["46", "MSG46", "In line (HTTP 429)", "More than 15 agent messages in one minute", "You are sending messages too quickly. Please wait a moment."],
    ["47", "MSG47", "In line (HTTP 503)", "The AI provider of the agent fails", "LumiGap Agent is unavailable right now. Please try again in a moment."],
    ["48", "MSG48", "In line (HTTP 409)", "An agent action is confirmed or rejected twice", "This action was already handled"],
    ["49", "MSG49", "In line (HTTP 400)", "A 31st agent rule is added", "You can add up to 30 rules"],
]
