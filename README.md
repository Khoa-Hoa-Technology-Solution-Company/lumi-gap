# LumiGap

LumiGap is an AI-assisted research workspace for students, lecturers, and researchers. It brings together scientific literature discovery, publication trend analysis, evidence-grounded research reports, and collaboration from literature screening to manuscript review. It was built as an academic capstone at FPT University (WDP301).

## What LumiGap supports

| Area | Capabilities |
| --- | --- |
| Literature discovery | OpenAlex ingestion, keyword and semantic search over the local corpus, research topic catalog, publication trends, paper comparison, and saved literature. |
| Research analysis | Retrieval-augmented generation (RAG) for analytical reports and research gap discovery, evidence review through the Gap Closure Protocol, internal MCP tools, and per-user AI provider connections. |
| Research collaboration | Project workspaces, recruitment, mentor relationships, literature screening and adjudication, submission revisions, and contribution tracking. |
| Manuscripts and review | Real-time LaTeX collaboration, optional GitHub integration and PDF compilation, AI pre-review and format checks, and assigned human review with review templates. |
| Academic community | Academic profiles, optional FPT affiliation verification, communities, forums, notifications, and credits. Formal lecturer review requires position verification and a review assignment. |

The web app covers the full set of workflows described here. The Flutter app supports core mobile workflows such as discovery, projects, communities, and notifications, and opens some web-only links in the browser.

## Production

| Service | Address |
| --- | --- |
| Web app | [lumigap.io.vn](https://lumigap.io.vn/) |
| API base | `https://api.lumigap.io.vn/api/v1` |
| API docs | [Swagger UI](https://api.lumigap.io.vn/api-docs/) |
| Health and readiness | [Health](https://api.lumigap.io.vn/health) · [Readiness](https://api.lumigap.io.vn/ready) |

The [Azure deployment workflow](.github/workflows/deploy-azure.yml) typechecks the workspace before deploying `main` to an Azure VM. Docker Compose runs the web app, API, AI Reviewer, BullMQ workers, PostgreSQL with pgvector, and Redis. Caddy terminates HTTPS and proxies web requests and API traffic. See the [Azure deployment runbook](docs/DEPLOY_AZURE.md) for setup, domains, and smoke checks. The repository also retains the [Jenkins deployment runbook for `lumigap.uk`](README_PRODUCTION.md).

## Repository layout

| Path | Stack and purpose |
| --- | --- |
| [`apps/backend/`](apps/backend/) | Node.js 22, Express 5, TypeScript, Prisma 7, PostgreSQL 16 with pgvector, and BullMQ on Redis. Gemini provides default language models and embeddings. |
| [`apps/web/`](apps/web/) | React 18, Vite, Tailwind CSS, shadcn/ui, and TanStack Query. |
| [`apps/flutter_mobile/`](apps/flutter_mobile/) | Flutter/Dart mobile app, built independently of pnpm. |
| [`apps/ai-reviewer/`](apps/ai-reviewer/) | Python 3.12/FastAPI service for AI pre-review, PDF text extraction, and format checks, built independently of pnpm. |
| [`packages/shared-types/`](packages/shared-types/) | Shared TypeScript contracts for the backend and web. pnpm workspaces and Turborepo orchestrate the TypeScript apps and package. |
| [`deploy/`](deploy/), [`docs/`](docs/), [`tests/`](tests/) | Deployment configuration, technical guides, and Playwright end-to-end tests. |
| [`legacy/`](legacy/) | Migration reference from the original project outside the build. |

## Run locally

Run commands from the repository root. You need Git, Docker with Compose v2 and Linux containers, and a `GEMINI_API_KEY` for the default AI provider. For native development, use Node.js 22 and pnpm 11.3.0, the versions used in CI. Mobile development also requires the Flutter SDK and an Android emulator or device.

### Full Docker stack

```bash
cp .env.example .env
# Fill in GEMINI_API_KEY and replace the template secrets in .env.
docker compose up -d --build
```

In PowerShell, use `Copy-Item .env.example .env`. With Node.js installed, `node scripts/setup.mjs` can create `.env` with generated secrets instead of copying the template. Compose applies the checked-in PostgreSQL migrations and generates container JWT keys before starting the API and workers. The default stack includes 12 BullMQ workers, including separate workers for scheduled OpenAlex sync and admin-started ingestion campaigns.

| Local service | Default address |
| --- | --- |
| Web app (Docker) | [localhost:8080](http://localhost:8080/) |
| Web app (Vite) | [localhost:3000](http://localhost:3000/) |
| API docs / readiness | [localhost:4000/api-docs](http://localhost:4000/api-docs/) · [localhost:4000/ready](http://localhost:4000/ready) |
| PostgreSQL / Redis | `localhost:5433` / `localhost:6379` |

### Native backend and web

If the full Docker stack is running, stop it with `docker compose down` before starting the native backend and workers against the same local services.

```bash
pnpm install --frozen-lockfile
pnpm setup
# Fill in GEMINI_API_KEY in the root .env.
docker compose up -d --wait postgres redis
pnpm --filter backend db:migrate:deploy
pnpm --filter backend db:generate
pnpm dev:local
```

`pnpm setup` preserves configured `.env` values and ensures local RS256 keys exist. `pnpm dev:local` starts the native backend, web, and the default native workers. Start `pnpm --filter backend worker:sync` in another terminal for scheduled or admin-triggered OpenAlex sync. Run `docker compose up -d --build ai-reviewer` if you need AI pre-review, PDF extraction, or format checks with the native API.

Use the root [`.env.example`](.env.example) as the local configuration template. Keep `VITE_API_BASE=/api/v1` for proxied web requests. See the [environment variables guide](docs/environment-variables.md) for optional integrations such as SMTP, OAuth, and file storage.

### Demo data and search

After the stack is ready, use `docker compose --profile seed up seed` for Docker or `pnpm --filter backend db:seed` for native development. The seed prints local demo credentials, including `admin@lumigap.com` with password `Admin123456!`. Use these accounts only on local instances. The [mentorship demo guide](docs/mentorship-demo-data.md) covers additional demo scenarios.

The demo seed creates demo records and the OpenAlex provider. To initialize only the provider, run `docker compose exec backend pnpm --filter backend seed:providers` or `pnpm --filter backend seed:providers` on a native setup. To populate the searchable corpus, set `OPENALEX_API_KEY` in `.env`, import papers from the admin UI, and generate embeddings for semantic search. Selecting an OpenAlex filter searches already imported papers. See the [OpenAlex ingestion runbook](docs/OPENALEX_MILLION_INGEST_RUNBOOK.md) for large campaigns.

### Mobile and optional services

- Run `pnpm dev:flutter_mobile`. By default the app talks to the deployed backend (`https://api.lumigap.io.vn/api/v1`) and web (`https://lumigap.io.vn`), so it works on any machine and any device. To test against a backend on this computer, set `API_BASE_URL=http://10.0.2.2:4000/api/v1` in the root `.env` and `WEB_ORIGIN` to `http://10.0.2.2:3000` for Vite or `http://10.0.2.2:8080` for Docker (Android emulator); on a physical device use your computer's LAN IP.
- To use LibreTranslate locally, set `TRANSLATION_PROVIDER=libretranslate` and run `docker compose --profile translation up -d --build`. The default provider is Gemini.
- PDF compilation needs the optional LaTeX compiler and its worker. [Manuscript compilation setup](docs/manuscript-compilation.md)

## Development commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Starts the Docker stack from existing images and runs the Vite web server. Build the images first with `pnpm docker:up`. |
| `pnpm dev:backend` / `pnpm dev:web` | Runs one native app. |
| `pnpm build` / `pnpm typecheck` / `pnpm lint` | Runs the corresponding task across the TypeScript workspace. |
| `pnpm test` | Runs the TypeScript workspace's Vitest suites. |
| `pnpm test:e2e` | Runs Playwright against the running app. Install Chromium with `pnpm exec playwright install chromium` and set `E2E_BASE_URL` when using a URL other than `http://localhost:3000`. |
| `pnpm --filter backend runtime:audit:postgres` | Verifies that the API and workers use the PostgreSQL-only persistence runtime. |
| `pnpm --filter backend workers:verify:heartbeats` | Checks worker heartbeats. |

For database changes, add a checked-in SQL migration and apply it with `pnpm --filter backend db:migrate:deploy`. The `db:migrate:dev` command is disabled to preserve SQL-defined constraints and indexes. See the [Prisma migration guide](docs/prisma-migrations.md) and [repository conventions](CLAUDE.md).

## More documentation

- [Documentation index](docs/README.md)
- [Docker setup and troubleshooting](docs/DEPLOY_WITH_DOCKER.md)
- [API integration guide](docs/API_INTEGRATION_GUIDE.md)
- [Backend guide](apps/backend/README.md) and [web guide](apps/web/README.md)
- [Personal AI connections](docs/PERSONAL_AI_CONNECTIONS.md) and [RAG implementation](docs/rag-implementation.md)

## License

UNLICENSED. Academic project at FPT University.
