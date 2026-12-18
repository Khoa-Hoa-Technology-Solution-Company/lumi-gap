# LumiGap Agent (in-app AI assistant)

A floating assistant on every page for signed-in users (web). It answers questions grounded in LumiGap data, proposes
changes that run only after the user confirms them, keeps conversation history, and personalizes answers with
per-user rules and an embedded long-term memory.

## Where things live

| Piece | Location |
|---|---|
| Backend module | `apps/backend/src/modules/agent/` |
| Schema / migration | `apps/backend/prisma/agent.prisma`, `prisma/migrations/20261203120000_ai_agent/` |
| Shared types | `packages/shared-types/src/agent.ts` |
| Web launcher | `apps/web/src/features/agent/components/agent-launcher.tsx` (mounted in `MainLayout`) |
| Home chat box | `apps/web/src/features/agent/components/home-agent-chat.tsx`: default entry of the signed-in Home hero ("Search papers" is the second tab). The floating button is hidden on Home; "Open in side panel" hands the thread to it |
| Shared chat logic | `features/agent/hooks/use-agent-chat.ts`, `components/agent-conversation.tsx` (thread, composer, welcome), `components/agent-message.tsx` |
| User settings | Settings → Assistant (`/settings/assistant`) |
| Admin key | Admin → Settings → "LumiGap Agent AI connection" |

## Request flow

`POST /api/v1/agent/messages` (rate limited, 15/min per user)

1. Stores the user message (idempotent by `clientKey`, so a retry never duplicates it).
2. Loads the last 14 messages, the user's enabled rules, custom instructions, habits, and the memories most similar
   to the message (pgvector cosine on `agent_memories.embedding`, plus core/explicit memories).
3. Calls the model with tools through `generateWithTools` inside `withAgentAi` (see "AI provider").
4. Saves the answer with metadata (tools used, papers, navigation links, proposed action ids).
5. Every 3rd user message (or when the user talks about themselves) queues `agent_memory` on the `ai-jobs` worker,
   which extracts durable facts/preferences/goals and embeds them. **Run `worker:ai-jobs` for memory learning.**

## Tools

Read (run immediately, always scoped to `req.user`): `search_papers`, `get_trends`, `count_papers`, `get_paper`,
`list_my_bookmarks`, `list_my_projects`, `list_my_reports`, `list_my_notifications`, `search_communities`,
`list_forum_categories`, `search_forum_posts`, `open_page`, `remember`.

Write (only create an `agent_actions` row with status `PENDING`, valid 30 minutes): `add_bookmark`,
`remove_bookmark`, `mark_all_notifications_read`, `create_report`, `add_paper_to_project`, `create_project`,
`update_project`, `analyze_research_gaps`, `join_community`, `create_forum_post`, `comment_on_forum_post`. The UI shows
Confirm / Cancel; `POST /agent/actions/:id/confirm` re-validates the stored arguments and runs the existing service with
the confirming user's id. A model can never execute a write on its own. The system prompt tells the agent to act
(propose the action, chaining tools such as search then add) instead of only linking a page.

The agent route only requires a login, so each confirmed action repeats the access check of its own API route:
`assertResearchWorkflowAccess` for projects and gap analysis, `hasPermission(role, "community:join" | "forum:write")`
for communities and forum posts. Services keep their own ownership checks (project managers, community rules).

To add a tool: declare it in `agent.tools.ts` (`READ_TOOLS` or `WRITE_TOOLS` + a Zod schema in `WRITE_ARGS` and a
case in `runConfirmedAction` that repeats the route's guard), call existing services only, never accept a user id
from the model, and add the name to the write-tool line of the system prompt.

## Admin operations (dashboard AI)

The admin dashboard (`/admin`, `pages/admin/index.tsx`) is an operations center with two AI parts
(`features/admin/components/admin-ai-ops.tsx`):

- **Early warnings**: `GET /api/v1/admin/ops/alerts?lang=en|vi[&refresh=true]` (admin only,
  `modules/admin-ops/`). `adminOpsService` combines `adminService.stats()` with 24-hour signals compared with the
  previous 24 hours (failed AI work, sign-ups, active users, content reports, failed agent actions) and evaluates
  fixed rules (`evaluateAlerts`): unhealthy database/Redis/workers/AI providers, AI failure spikes, failed queue jobs,
  stale AI jobs, a failed latest sync, moderation spikes and backlogs, sign-up spikes, review backlogs, low embedding
  coverage and missing telemetry. Each alert has a severity, a localized title/detail and a link to the admin page that
  fixes it. The snapshot is cached for 30 s; `refresh=true` bypasses it. No LLM is involved, so it works without an AI
  key. The web polls it every 60 s.
- **Operations assistant**: the same LumiGap Agent, with its own thread (`lumigap.agent.adminConversation`). For a user
  whose role is `admin`, `agentToolsFor(role)` adds read-only tools (`admin_platform_overview`, `admin_early_warnings`,
  `admin_recent_failures`, `admin_activity_trend`) and the system prompt adds `ADMIN_INSTRUCTIONS` (report structure,
  alert explanations). `runReadTool` re-checks the role, so a non-admin can never run them even if the model asks.
  Errors returned by `admin_recent_failures` are redacted. Each alert has an "Ask AI what to do" button that sends it to
  the assistant.

## Personas

Each user picks how the agent talks (`agent_settings.persona`, migration `20261203130000_agent_persona`):
`assistant` (default, direct and neutral), `peer` (a fellow researcher who brainstorms and asks follow-ups) or
`expert` (a senior advisor with the big picture of the field). The picker is in the Home chat, the side panel and
Settings → Assistant. `PERSONA_INSTRUCTIONS` in `agent.prompt.ts` appends the persona to the end of the system prompt.
A persona changes tone and focus only: the privacy rules and the confirm step stay the same. Changing a persona's text
needs a bump of `PROMPT_VERSION` in `agent.service.ts`.

## AI provider and privacy

- `withAgentAi` uses the admin's active agent connection (`agent_ai_connections`, key encrypted with
  AES-256-GCM bound to `agent:<id>`), else the platform AI connection / env Gemini key.
- A user's personal AI connection is **never** used by the agent, because prompts contain their history and memories.
- Memories, rules and custom instructions pass `redactSensitive` (API keys, tokens, JWTs, private keys, passwords,
  12–19 digit numbers) before they are stored or sent.
- User data is placed in tagged blocks declared untrusted in the system prompt; tool results are treated as content.
- Every query filters by the caller's user id. Deleting a user cascades to all agent tables.
- Users can turn memory off, delete single memories or all, reset habits, and delete conversation history.

## Setup

```bash
pnpm --filter backend db:migrate:deploy   # creates the agent_* tables
pnpm --filter backend worker:ai-jobs      # memory extraction
```

Optional: Admin → Settings → "LumiGap Agent AI connection" to give the agent its own key and model (the model must
support tool/function calling).
