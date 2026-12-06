# AGENTS.md — LumiGap

Instructions for AI coding agents other than Claude Code (Codex, Cursor, Gemini CLI, ...).

**Read [`CLAUDE.md`](CLAUDE.md) first.** It is the single source of truth for this repo's stack, layout and non-negotiable conventions (PostgreSQL-only runtime, LLM calls through `modules/llm`, `createRateLimiter`, Prisma migrations, no secrets in git, no auto-commit). Everything there applies to you too; this file does not repeat it.

Service-specific rules: `apps/ai-reviewer/AGENTS.md` (Python service).

### Frontend Design Contract

For every frontend visual task:

1. Read [`DESIGN.md`](DESIGN.md) before editing frontend code.
2. Read [`docs/design/PROJECT.md`](docs/design/PROJECT.md) for Project Workspace tasks.
3. Read [`docs/design/CHAT.md`](docs/design/CHAT.md) for messaging tasks.
4. Inspect the referenced visual examples (`docs/design/references/linear/`, `docs/design/references/control-ui-team-chat/`).
5. Reuse existing semantic tokens (`apps/web/src/theme/globals.css`), layout variants (`fluid`, `wide`, `contained`, `focused`), and UI components (`apps/web/src/components/ui/*`).
6. Preserve all business logic, API contracts, routes, and permissions.
7. Verify visual changes in the running application (computed styles + desktop/mobile + light/dark) when available.
8. Do not declare a visual task complete without checking its acceptance criteria.

### Mentor Discovery and Mentorship

Follow [the mentor discovery journey](docs/mentor-discovery-journey.md) when changing discovery, recommendations, invitations, proposals, scope or mentor access. Maintain distinct declared needs, internal suggestions and accepted scope. Project only explicitly approved fields to lecturers, validate scope against the shared revision, and preserve authorization and historical snapshots in both directions.

### Research Collaboration Offboarding & Contribution Protection

Follow [the access control & offboarding contract](docs/project-permission-model.md) and [CRediT attribution hardening](docs/credit-attribution-hardening.md) whenever modifying project membership (`removeMemberFromProject`, `leaveProject`, rejoin), mentorship termination (`end`, `mentor-access/revoke`), tasks, screening, reviews, contributions, or manuscript authorship:

- Ending workspace access never deletes contributions, completed tasks (`completedById`), submitted ballots/reviews, historical snapshots, or open integrity disputes.
- Route all member departures through `finalizeMemberDepartureTx` and all mentor terminations through `terminateMentorRelationshipTx` so revocation, audit/ledger, pending-work cleanup, notifications, and `publishMemberRevoked` stay unified and idempotent.
- Never route offboarding notifications for departed users to restricted `/projects/:id` workspace URLs; use `/academics/contributions` or scoped attribution/review routes.
- Block former members and former mentors from independent peer-review admission/recommendation (COI) on the same project.

### Design Documents

- Global design rules: [`DESIGN.md`](DESIGN.md)
- Module index: [`docs/design/README.md`](docs/design/README.md)
- Project Workspace UI (Linear Minimal Productivity): [`docs/design/PROJECT.md`](docs/design/PROJECT.md)
- Messaging UI (Control UI Team Chat): [`docs/design/CHAT.md`](docs/design/CHAT.md)
- Mobile (Flutter) tokens: [`docs/DESIGN_LANGUAGE.md`](docs/DESIGN_LANGUAGE.md) (§11)

Load only documents relevant to the current task. Do not invent unsupported functionality, introduce a parallel design system, or modify global tokens without a justified need.

The block below is managed by `turbo`; leave it in place.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
