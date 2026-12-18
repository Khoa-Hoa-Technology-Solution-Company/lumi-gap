# Research needs analysis and confirmation

Implemented in the existing local checkout at `D:/lumi-gap`, which serves the inspected localhost page. No commit, push or deployment was performed.

## Behavior

- Difficulties are grouped into eight research stages, with an explicit unsure-student option.
- Existing project context feeds practical support tasks, suggested priority, expertise, reasons and material uncertainties. Methodology, implementation, evaluation and writing remain distinct.
- AI runs only on explicit request through the existing cached LLM infrastructure. Its structured output requires exact context citations; invalid or unavailable output falls back to deterministic suggestions.
- Reanalysis adds suggestions while preserving existing IDs, edits, priorities, confirmations and dismissals, including unsaved decisions in the editor.
- Saving updates the existing mentorship profile with authorization, optimistic version checks and an activity record. It refreshes mentor recommendations and clears previously selected assessment/comparison candidates. It does not change research plans or send invitations.

## Files involved in this task

- `apps/web/src/features/projects/components/research-needs-panel.tsx`: staged review, edit/confirm/ignore/restore, priority editing, progress, explicit save and discard handling.
- `apps/web/src/features/projects/mentor-discovery.css`: scoped responsive dialog and task-list styles.
- `apps/web/src/features/projects/components/mentor-recommendation-helpers.ts`: context-derived suggestion provenance.
- `apps/web/src/pages/academics/academic-support.tsx`: clear stale comparison and assessment selections after saving needs.
- `apps/backend/src/modules/projects/research-needs-analysis.service.ts`: context reuse, task generation, prompt, validation, merging and guarded persistence.
- `apps/backend/src/modules/projects/mentor-recommendation.config.ts`: needs prompt/cache version `mentor-needs-v1.1`.
- `apps/backend/src/modules/projects/mentor-recommendation.engine.ts`: preserve dismissed-only choices and flag mixed unconfirmed needs as preliminary.
- `packages/shared-types/src/mentor-recommendation.ts`: challenge stages/options, optional uncertainty, context-suggestion source and shared merge helper.
- `apps/backend/src/modules/projects/__tests__/research-needs-analysis.test.ts` and `apps/web/src/features/projects/__tests__/research-needs-panel.test.tsx`: focused regressions.

Some listed files also contain earlier uncommitted mentor assessment/comparison work; that work was retained.

## Verification

- Backend Vitest: research-needs-analysis (30), mentor-recommendation.engine (13), project-mentorship.rules (7), mentorship-two-way (6): **56 passed**.
- Web Vitest: research-needs-panel (12), mentor-recommendation (20), mentor-comparison (29): **61 passed**.
- Backend and shared-types `tsc --noEmit`, web `tsc -b`: passed.
- Scoped ESLint for the needs service, tests, recommendation configuration/engine, panel, helpers and academic-support page: passed.
- `git diff --check`: passed.
- Actual browser: project support page and deterministic analysis inspected; evaluation/writing appeared as separate suggestions alongside retained confirmed needs. Desktop and 390 × 844 responsive dialog inspected; mobile dialog width was approximately 359px with visible save controls and a dedicated scroll region. Temporary viewport override was reset.

## Limits

- Provider AI responses were exercised through validated mocks; no live provider generation was requested during final verification. Citation and assumption checks reduce unsupported claims but do not establish semantic truth for arbitrary model output; suggestions require human review.
- Existing saved wording is preserved intentionally. Old verbose confirmed needs are not automatically rewritten.
- Existing 16-need limit remains, including dismissed items; the editor explains when the limit is reached.
- Focused suites were run, not the entire repository CI or a production deployment.
