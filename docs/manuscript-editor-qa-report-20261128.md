# LumiGap Manuscript Editor — Stabilization, UX Refinement & Verification Report

**Date:** 2026-11-28
**Branch:** `codex/local-updates-20261128` (baseline reference commit `8273e441f49966998eb84c8e84fb6bf463eb19d1`)
**Scope:** Production stabilization of real PDF compilation & runtime readiness, targeted UI/UX refinements (preserving the existing three-pane architecture), and multi-layer verification across unit, component, isolated Docker TeX Live sandbox, real PostgreSQL/Redis persistence, and full-stack Chromium Playwright E2E workflows.

---

## 1. Executive Summary

The existing LumiGap Manuscript Editor architecture (CodeMirror 6 + Yjs CRDT WebSockets + Tiptap visual mode + BullMQ isolated TeX Live 2022/2025 compiler + Research Integrity Center + GitHub sync + Mentor Feedback delivery) was preserved without redesigning the workspace or replacing working primitives.

### Root Causes Identified & Resolved
1. **PDF Compilation "Not Supported" Root Cause & Readiness Truthfulness**
   - **Operational root cause in local environment:** Both isolated TeX Live images (`lumigap-tex:2022` and `lumigap-tex:2025`) and their local loopback relay (`127.0.0.1:8020`, `127.0.0.1:8025`) existed in Docker but were stopped (`Exited`), `worker:manuscript-compile` was not running, and `.env` did not define `MANUSCRIPT_COMPILER_URL` / `MANUSCRIPT_COMPILER_2025_URL`.
   - **Code root cause:** Backend `compilerAvailability` was evaluated statically at module import time solely by checking whether the env URL string was non-empty. It could not distinguish unconfigured servers from crashed compiler containers or offline BullMQ compile workers.
   - **Fix:** Added live runtime readiness (`getCompilerAvailability` + `assertCompilerReady`) with a 15s bounded health-probe cache (`2.5s` timeout per configured release) and Redis worker heartbeat verification (`worker-heartbeat:worker:manuscript-compile`), exposing typed reasons (`READY`, `COMPILER_NOT_CONFIGURED`, `COMPILER_UNAVAILABLE`, `WORKER_UNAVAILABLE`) without ever leaking internal URLs, ports, or `INTERNAL_SERVICE_KEY`. Executed before opening DB transactions in `manuscriptService.detail()` and `manuscriptService.compile()`.
2. **Low-Contrast `"Gửi giảng viên góp ý"` / `"Send for mentor feedback"` Button**
   - **Root cause:** `<Button size="sm" variant="outline">` applied Tailwind's light `bg-background` inside `.writing-toolbar`, where `.writing-toolbar-actions button { color: inherit }` forced light chrome text (`oklch(.95)`) onto a white button surface.
   - **Fix:** Applied dedicated dark-chrome styling (`.writing-mentor-trigger`) with explicit hover, focus-visible, and disabled states. Measured computed contrast ratio in Chrome: **12.52:1** in both Light and Dark themes (WCAG AAA).
3. **CodeMirror Dark-Mode Syntax Highlighting Readability**
   - **Root cause:** `source-editor.tsx` used CodeMirror's light-only `defaultHighlightStyle`, causing low-contrast dark blue/purple tokens on dark backgrounds.
   - **Fix:** Replaced with CSS-variable-backed `manuscriptHighlightStyle` (`--cm-keyword`, `--cm-comment`, `--cm-string`, `--cm-number`, `--cm-atom`, `--cm-bracket`, `--cm-meta`, `--cm-heading`, `--cm-invalid`) defined separately for light mode and `.dark` mode across `SourceEditor`, `ProposalSourceEditor`, and `SnapshotSourceEditor`.
4. **State-Specific PDF Empty / Unavailable / Error UX**
   - Distinguished `READY` empty state (`"Compile manuscript to preview PDF."` / `"Biên dịch bản thảo để xem trước PDF."`) from `COMPILER_UNAVAILABLE`, `WORKER_UNAVAILABLE`, and `COMPILER_NOT_CONFIGURED`, paired with an actionable `Export source` recovery button while preserving `"Saving source does not compile a PDF."` and retaining the last successful PDF when a later compilation fails.
5. **Bilingual VI/EN Consistency & Narrow-Viewport Toolbar Polish**
   - Localized hardcoded Vietnamese labels in Research Context ([manuscript-editor.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-editor.tsx)), source toolbar ([manuscript-source-toolbar.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-source-toolbar.tsx)), and Citation Picker ([manuscript-citation-picker.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-citation-picker.tsx)).
   - Added `flex-shrink: 0; white-space: nowrap;` on `.writing-cite-toolbar-btn` (caught via visual inspection at `1024px` and `390px`) and bounded `.writing-title h1` to `max-width: min(44ch, 100%)`.
   - Extended `\includegraphics{}` autocomplete in [latex-completion.ts](file:///d:/lumi-gap/apps/web/src/features/manuscripts/latex-completion.ts) to include `.webp`, `.svg`, and `.eps`.

---

## 2. Modified & Added Files

### Shared Types & Backend
- [packages/shared-types/src/manuscript.ts](file:///d:/lumi-gap/packages/shared-types/src/manuscript.ts) — Added `ManuscriptCompilerReason` and `ManuscriptCompilerAvailability` (`configuredVersions`).
- [apps/backend/src/modules/workspaces/manuscript-compiler.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/manuscript-compiler.ts) — Added `configuredCompilerVersions()`, `resetCompilerAvailabilityCache()`, `getCompilerAvailability()`, and `assertCompilerReady()`.
- [apps/backend/src/modules/workspaces/manuscript.service.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/manuscript.service.ts) — Integrated live compiler readiness outside DB transactions in `detail()` and `compile()`.
- [apps/backend/src/modules/workspaces/manuscript-pdf-import.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/manuscript-pdf-import.ts) — Uses `getCompilerAvailability({ requireWorkerHeartbeat: false })` and selects healthy release.

### Frontend
- [apps/web/src/features/manuscripts/manuscript-editor.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-editor.tsx) — Mentor trigger styling class, `compilerReason` & `onExportSource` props to `ManuscriptPdf`, localized Research Context panel.
- [apps/web/src/features/manuscripts/manuscript-pdf.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-pdf.tsx) — State-specific compiler readiness copy & `Export source` recovery action.
- [apps/web/src/features/manuscripts/source-editor.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/source-editor.tsx) — Theme-aware `manuscriptHighlightStyle` using `--cm-*` CSS variables.
- [apps/web/src/features/manuscripts/manuscripts.css](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscripts.css) — Dark-chrome `.writing-mentor-trigger`, Light/Dark `--cm-*` tokens, toolbar responsive wrapping, `.writing-cite-toolbar-btn` `flex-shrink: 0; white-space: nowrap`.
- [apps/web/src/features/manuscripts/manuscript-source-toolbar.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-source-toolbar.tsx) — Localized `"Cite literature"` toolbar button.
- [apps/web/src/features/manuscripts/manuscript-citation-picker.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/manuscript-citation-picker.tsx) — Full VI/EN bilingual support preserving existing Vietnamese terminology.
- [apps/web/src/features/manuscripts/latex-completion.ts](file:///d:/lumi-gap/apps/web/src/features/manuscripts/latex-completion.ts) — Extended `\includegraphics{}` completion to `.png|.jpg|.jpeg|.webp|.pdf|.svg|.eps`.
- [apps/web/src/i18n/locales/manuscripts.ts](file:///d:/lumi-gap/apps/web/src/i18n/locales/manuscripts.ts) — Added VI/EN translations for compiler states and Research Context labels.

### Automated Tests & Harness Config
- [apps/backend/src/modules/workspaces/__tests__/manuscript-compiler.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/__tests__/manuscript-compiler.test.ts) — New unit suite (5 tests) for runtime compiler readiness, worker heartbeat staleness, partial release degradation, caching, and zero secret/URL leakage.
- [apps/backend/src/modules/workspaces/__tests__/manuscript-academic-paper.persistence.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/__tests__/manuscript-academic-paper.persistence.test.ts) — New real isolated TeX Live persistence test compiling a 7-file synthetic scientific paper (sections, PNG figure, equations, table, cross-refs, BibTeX, TeX Live 2022 & 2025, XeLaTeX/LuaLaTeX Vietnamese+English, syntax-error retention, and `\write18` + `/etc/passwd` security rejection).
- [apps/web/src/features/manuscripts/__tests__/manuscript-workspace.test.tsx](file:///d:/lumi-gap/apps/web/src/features/manuscripts/__tests__/manuscript-workspace.test.tsx) — Added tests for `COMPILER_UNAVAILABLE`, `WORKER_UNAVAILABLE`, `COMPILER_NOT_CONFIGURED`, `READY` prompt, `.writing-mentor-trigger`, and localized toolbar button.
- [apps/web/src/features/manuscripts/__tests__/latex-completion.test.ts](file:///d:/lumi-gap/apps/web/src/features/manuscripts/__tests__/latex-completion.test.ts) — Added `.svg`, `.eps`, `.webp` completion assertions.
- [tests/e2e/manuscript-editor-workflows.spec.ts](file:///d:/lumi-gap/tests/e2e/manuscript-editor-workflows.spec.ts) — New real full-stack Chromium E2E suite covering E2E 01–07, contrast assertions, and 8 viewport/theme/language screenshots.
- [playwright.config.ts](file:///d:/lumi-gap/playwright.config.ts) — Optional `E2E_CHROME_CHANNEL` env support without changing default Playwright behavior.
- Updated outdated test fixtures in [manuscripts.persistence.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/__tests__/manuscripts.persistence.test.ts), [manuscript-deletion.persistence.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/__tests__/manuscript-deletion.persistence.test.ts), [mentor-manuscript.persistence.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/submissions/__tests__/mentor-manuscript.persistence.test.ts), and [manuscript-compilation.persistence.test.ts](file:///d:/lumi-gap/apps/backend/src/modules/workspaces/__tests__/manuscript-compilation.persistence.test.ts) to align with stricter rubric v2 (>=2 performance levels) and hardened mentor download/snapshot security invariants.

---

## 3. Strict Verification Matrix

| Area | Status | Evidence Layer | Summary |
| :--- | :--- | :--- | :--- |
| Compiler Docker Sandbox (TeX Live 2022) | **PASS** | Real Docker container (`--read-only`, Landlock + seccomp) | `test_compiler.py`: **20/20 passed** (19.07s) — pdfLaTeX, XeLaTeX, LuaLaTeX, BibTeX, Biber, SyncTeX, SVG/EPS/TikZ, `\write18`/symlink/path-traversal/network blocks |
| Compiler Docker Sandbox (TeX Live 2025) | **PASS** | Real Docker container (`--read-only`, Landlock + seccomp) | `test_compiler.py`: **20/20 passed** (18.11s) |
| Local Compiler Loopback Relay | **PASS** | Python unit + live `/health` probes (`127.0.0.1:8020`, `:8025`) | `test_local_relay.py`: **4/4 passed** (1.58s); both relays return `200 {"available": true}` |
| Runtime Compiler Readiness & Heartbeat | **PASS** | Backend unit + Real full-stack E2E | `manuscript-compiler.test.ts`: **5/5 passed**; real BullMQ worker heartbeat verified in Chromium E2E |
| Backend Manuscript Unit Suites | **PASS** | Vitest (mocked/unit) | **16/16 files passed (173/173 tests)** |
| Frontend Manuscript Component Suites | **PASS** | Vitest + jsdom | **32/32 files passed (263/263 tests)** |
| Real Multi-File Scientific Paper Compilation | **PASS** | Real PostgreSQL 16 + Real Docker TeX Live 2022 & 2025 | `manuscript-academic-paper.persistence.test.ts`: **1/1 passed** (25.86s) — 7 files, PNG figure, equations, table, BibTeX, XeLaTeX/LuaLaTeX VI+EN, error retention, `\write18`/`/etc/passwd` blocked |
| Real HTTP -> BullMQ -> TeX Compilation Suite | **PASS** | Real PostgreSQL 16 + Redis + BullMQ + Docker TeX Live 2022 & 2025 | `manuscript-compilation.persistence.test.ts`: **23/23 passed** (all 7 templates, SyncTeX both ways, timeouts, auth) |
| Multi-Author Yjs WebSocket Concurrency | **PASS** | Real PostgreSQL 16 + WS Gateway (6 simultaneous authors) + 2 real Chromium browsers | `manuscript-sockets.persistence.test.ts`: **1/1 passed** (12.82s); E2E 03: **passed** (13.0s) |
| Core Manuscript Persistence (files, snapshots, comments, suggestions, ZIP) | **PASS** | Real PostgreSQL 16 | `manuscripts.persistence.test.ts`: **26/26 passed**; `manuscript-template.persistence.test.ts`: **13/13 passed**; `manuscript-deletion.persistence.test.ts`: **5/5 passed**; `manuscript-legacy-account.persistence.test.ts`: **3/3 passed** |
| Writing Attribution & Research Integrity Center | **PASS** | Real PostgreSQL 16 + Redis | `manuscript-writing.persistence.test.ts`: **6/6 passed**; `manuscript-integrity.persistence.test.ts`: **18/18 passed** |
| Mentor Manuscript Feedback Delivery | **PASS** | Real PostgreSQL 16 + Real Docker TeX Live | `mentor-manuscript.persistence.test.ts`: **8/8 passed** (5.28s) |
| AI Assistant Persistence & Real Repair Compile | **PASS** | Real PostgreSQL 16 + Real Docker TeX Live (LLM response stubbed) | `manuscript-ai.persistence.test.ts`: **14/14 passed** (25.93s, including real failed-compile repair -> real PDF) |
| Full-Stack Browser E2E 01–07 | **PASS** | Real Chromium + Vite + Express + Yjs WS + BullMQ Worker + Docker TeX Live + Disposable PostgreSQL | `tests/e2e/manuscript-editor-workflows.spec.ts`: **5/5 passed** (2.0m), 0 page errors, 0 horizontal overflow |
| Visual QA (1920/1440/1280/1024/768/390, Light/Dark, VI/EN) | **PASS** | Real Chromium screenshots inspected directly | Contrast verified (**12.52:1**), dark-mode syntax verified, `.writing-cite-toolbar-btn` narrow wrap caught & fixed |
| PDF-to-LaTeX Import Conversion Persistence | **BLOCKED** | Real PostgreSQL 16 + Redis (external Python `ai-reviewer` on `:8001` not running) | `manuscript-pdf-import.persistence.test.ts`: **3/12 passed, 7 failed (`ECONNREFUSED 127.0.0.1:8001`), 2 skipped** |
| Legacy Create-Dialog Mocked E2E Spec | **FAIL** | Playwright (`tests/e2e/manuscript-create-dialog.spec.ts`) | Pre-existing spec has stale selectors (`"Create and open editor"` instead of `"Create and start writing"`, `<select>` instead of template cards); left untouched as out-of-scope, documented for follow-up |
| Typechecks & Production Builds | **PASS** | `tsc` + Vite build + Postgres runtime audit | `@trend/shared-types`, `backend`, and `web` typecheck & build clean (exit code `0`) |

---

## 4. Representative Performance Measurements

Measured during the isolated full-stack Chromium E2E run (`tests/e2e/manuscript-editor-workflows.spec.ts`, Windows host, local Docker PostgreSQL 16 + Redis 7 + Docker TeX Live 2022):

| Metric | Observed Value | Notes |
| :--- | :--- | :--- |
| Initial project -> create manuscript -> editor ready & Yjs synced | **21,128 ms** | Includes first cold Vite dev module compilation + DB create + Yjs handshake |
| File switch (`main.tex` -> `sections/introduction.tex`) | **514 ms** | Includes Yjs provider initialization & sync |
| Real cross-browser Yjs sync (`Author A` -> `Author B`) | **1,485 ms** | End-to-end keystroke -> WS -> server persist -> second Chromium DOM render |
| Real PDF compile (`Compile PDF` -> BullMQ -> Docker TeX Live -> PDF.js canvas render) | **10,604 ms** | Full multi-file paper + BibTeX bibliography + PDF.js canvas paint |
| `"Gửi giảng viên góp ý"` computed contrast (Light / Dark) | **12.52:1 / 12.52:1** | Exceeds WCAG AAA (7:1) |

---

## 5. Visual Verification Screenshots

All captured against real compiled PDF output in isolated Chromium sessions:
- [desktop-1920-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/desktop-1920-light-vi.png)
- [desktop-1440-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/desktop-1440-light-vi.png)
- [desktop-1440-dark-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/desktop-1440-dark-vi.png)
- [desktop-1440-light-en.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/desktop-1440-light-en.png)
- [laptop-1280-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/laptop-1280-light-vi.png)
- [narrow-1024-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/narrow-1024-light-vi.png)
- [tablet-768-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/tablet-768-light-vi.png)
- [mobile-390-light-vi.png](file:///d:/lumi-gap/docs/audits/2026-11-28-manuscript-editor/mobile-390-light-vi.png)

---

## 6. Deployment & Local Activation Prerequisites

To activate live PDF compilation in the local dev server (`http://localhost:8080`) or production (`https://lumigap.io.vn`):

1. **Run the isolated TeX Live containers** (already started locally: `lumi-gap-manuscript-compiler-1`, `lumi-gap-manuscript-compiler-2025-1`, and `lumi-gap-manuscript-compiler-local-relay-1` on `127.0.0.1:8020` / `127.0.0.1:8025`; in production via `docker-compose.yml` internal `manuscript-isolated` network).
2. **Configure backend environment variables** (never commit secrets):
   ```dotenv
   MANUSCRIPT_COMPILER_URL=http://127.0.0.1:8020        # or http://manuscript-compiler:8020 in Docker
   MANUSCRIPT_COMPILER_2025_URL=http://127.0.0.1:8025   # or http://manuscript-compiler-2025:8025 in Docker
   INTERNAL_SERVICE_KEY=<shared secret matching compiler containers>
   ```
3. **Run the BullMQ manuscript compile worker** alongside the backend API:
   ```bash
   pnpm --filter backend worker:manuscript-compile
   ```
   Without this worker running, `GET /api/v1/projects/:projectId/manuscripts/:id` will accurately report `compiler.reason = "WORKER_UNAVAILABLE"` rather than queuing compilations that never complete.

---

## 7. CI Audit & Recommended Follow-ups

- **CI Gap ([.github/workflows/ci.yml](file:///d:/lumi-gap/.github/workflows/ci.yml)):** Current CI runs unit tests and academic-verification integration suites, but does **not** run manuscript persistence suites (`manuscripts.persistence.test.ts`, `manuscript-sockets.persistence.test.ts`, `manuscript-compilation.persistence.test.ts`) or `apps/backend/compiler/test_compiler.py`. Recommended follow-up: add a dedicated CI job with PostgreSQL, Redis, and the compiler container to gate manuscript regressions.
- **Pre-existing Playwright dialog spec:** Update [tests/e2e/manuscript-create-dialog.spec.ts](file:///d:/lumi-gap/tests/e2e/manuscript-create-dialog.spec.ts) selectors (`"Create and start writing"` and template cards) to match the current create-manuscript dialog UI.
- **Optional Python PDF-to-LaTeX service:** Start `apps/ai-reviewer` on port `8001` when verifying `manuscript-pdf-import.persistence.test.ts`.
