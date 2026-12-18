# Student-oriented mentor assessment

## Result

The assessment now starts with a concise reason to consider contacting the lecturer and the remaining uncertainty. It translates directly linked expertise into conditional research tasks, prioritizes essential needs, explains common terminology, and gives evidence-specific discussion questions. Unknown terms are explicitly left for clarification rather than assigned an invented meaning.

The default assessment works without AI. A single reading flow covers opportunities, unresolved requirements, student preparation, evidence/provenance, mentoring conditions, questions and optional AI assistance. Sources shared across needs are grouped without merging declarations with publications or lecturer confirmations. Source references navigate within the scroll area. Missing publications never imply insufficient competence.

AI remains an explicit action through the existing authorized, cached LLM service. The revised prompt requests plain-language selection assistance and six practical areas: reasons to contact, concrete tasks, unsupported requirements, student clarification/preparation, candidate-specific questions and proposed scope. Validation rejects unsupported competence claims and confirmation claims for a different need. The cache context includes declaration details, excerpts and directly linked publication terms; the prompt version is `mentor-selection-v2.1`. Existing deterministic fallback is retained.

The existing invitation form now offers optional support areas, all unchecked by default. Only selected areas are shared, and they survive draft recovery. The existing lecturer response controls retain “Can support”, “Needs discussion” and “Outside scope”; choices save only on explicit acceptance. The server checks that the invited lecturer is confirming an area actually shared in the invitation. No new workflow, database model, migration, ranking or AI endpoint was added.

## Changed files for this task

- `apps/web/src/features/projects/components/mentor-assessment-model.ts` (new): conditional task guidance, plain-language definitions and evidence-bound assessment.
- `apps/web/src/features/projects/components/mentor-match-evidence-dialog.tsx`: decision-oriented layout, sources, uncertainties and explicit AI/draft actions.
- `apps/web/src/features/projects/mentor-discovery.css`: assessment typography, one scroll area, responsive layout and theme-aware highlights.
- `apps/web/src/features/projects/components/supervisor-invitation-form.tsx`: optional scope selection and draft recovery.
- `apps/web/src/features/projects/supervisor-invitation.css`: responsive scope choices.
- `apps/web/src/features/projects/components/mentorship-invitation-viewer.tsx`: explains when scope responses are saved.
- `apps/backend/src/modules/projects/mentor-recommendation.engine.ts`: student-friendly prompt/fallback, grounding validation and cache context.
- `apps/backend/src/modules/projects/mentor-recommendation.config.ts`: explanation prompt version.
- `apps/backend/src/modules/projects/project-mentorship.rules.ts`: scope-confirmation authorization rule.
- `apps/backend/src/modules/projects/project-mentorship.service.ts`: enforces the rule against the frozen invitation snapshot.
- `apps/web/src/features/projects/__tests__/mentor-recommendation.test.tsx`: partial coverage, missing/unlinked evidence, essential terms, glossary/stages, provenance, explicit AI, confirmation scope and suppression of cached details after 401/403/404.
- `apps/web/src/features/projects/__tests__/supervisor-invitation-form.test.tsx`: explicit scope sharing and recovery; existing default-empty behavior.
- `apps/web/src/features/projects/__tests__/mentorship-invitation-viewer.test.tsx`: all three lecturer responses save only through acceptance.
- `apps/backend/src/modules/projects/__tests__/mentor-recommendation.engine.test.ts`: AI grounding, per-need confirmation, prompt instructions and cache binding.
- `apps/backend/src/modules/projects/__tests__/project-mentorship.rules.test.ts`: rejects another actor, unshared scope, duplicate needs and non-acceptance responses.

## Validation

- Web: **76 tests passed**, including 20 recommendation/assessment, 29 comparison, 16 invitation form and 11 invitation viewer tests.
- Backend: **25 tests passed**, including 13 recommendation engine, 7 mentorship rules and 5 agreement/history tests.
- Web and backend typechecks passed.
- Scoped ESLint and diff whitespace checks passed.
- Actual localhost rendering inspected on desktop and 390 × 844 mobile, light/dark modes, evidence navigation, keyboard scrolling, missing publications and optional invitation scope. Temporary viewport/theme changes were restored. No invitation was submitted.

## Limits

Terminology definitions use a small exact-alias glossary, not a new inference or scoring engine. Guidance uses existing authorized need-to-evidence links; it cannot validate lecturer competence or commitments. Optional scope confirmation uses the existing eight support-area contracts, not arbitrary custom need IDs; custom requirements remain discussion questions. No real LLM output or database-backed acceptance was invoked during browser testing; AI and acceptance behavior were verified with focused mocked/unit tests. PostgreSQL persistence integration suites were not run.

No commit, push or deployment was performed. Existing unrelated working-tree changes were preserved.
