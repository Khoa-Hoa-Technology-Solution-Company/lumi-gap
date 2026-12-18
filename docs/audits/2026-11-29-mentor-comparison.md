# Mentor comparison improvement

## Confirmed issues

- Comparison repeated generic relationship labels without showing their specific supporting evidence.
- The existing table omitted research methods, specializations and mentoring conditions already available in search results.
- Availability rendering treated states other than capacity reached as accepting new teams.
- Publication provenance was dropped from the search DTO; scope and attribution were not displayed in the comparison.
- Common uncertainties were repeated per candidate, and there was no difference-only view.

## Result

Five comparison groups cover research alignment, declared expertise and methods, academic evidence, mentoring conditions, and decision preparation. Essential project needs appear first. Concrete public evidence accompanies alignment labels. Identical rows span candidate columns; repeated uncertainties and questions appear once, with candidate names when they apply only to a subset.

The difference-only filter retains candidate controls and all five group labels. Candidate names and comparison labels remain visible while scrolling. Mobile columns fit beside the sticky label column, including the last candidate. Removing a candidate from a two-candidate comparison closes the dialog and preserves the remaining selection.

All seven existing availability states are handled. Invitation eligibility also checks capacity, relationship status, verified lecturer status and caller permissions. Assessment and academic profile navigation remain accessible.

No AI calls, per-candidate fetches, database changes or recommendation scoring changes were introduced. Search reuses its existing batched evidence and adds only optional public provenance fields. Application declarations and private mentoring history are excluded.

## Files changed

- `apps/web/src/features/projects/components/mentor-comparison-dialog.tsx`: grouped UI, filtering, navigation and candidate actions.
- `apps/web/src/features/projects/components/mentor-comparison-model.ts`: deterministic comparison, deduplication, availability and safe publication links.
- `apps/web/src/features/projects/mentor-discovery.css`: responsive table, sticky headers/labels and theme-aware styles.
- `apps/web/src/pages/academics/academic-support.tsx`: clear comparison state when project/account scope changes; remove an unused import.
- `packages/shared-types/src/project.ts`: optional public recommendation evidence and publication source.
- `apps/backend/src/modules/projects/mentorship-discovery.service.ts`: retain public evidence/provenance already computed by the batch query.
- `apps/web/src/features/projects/__tests__/mentor-comparison.test.tsx`: 21 comparison tests.
- `apps/web/src/features/projects/__tests__/mentor-recommendation.test.tsx`: adapt the existing comparison test to profile links/router context.

## Validation

- Comparison and related UI tests: **29 passed**.
- Existing recommendation engine tests: **13 passed**.
- Shared-types compilation: passed.
- Web and backend typechecks: passed.
- Scoped ESLint: passed without warnings.
- Scoped `git diff --check`: passed.
- Actual localhost browser: two/three candidates, difference filtering, candidate removal, public evidence and source display, desktop 1280×900, mobile 390×844 with horizontal/vertical scrolling, and dark mode. Temporary viewport/theme changes were restored.

## Remaining limits

Comparison reflects the authorized search result snapshot. Missing or equivalent evidence explicitly produces “Chưa đủ căn cứ để ưu tiên một ứng viên.” Missing publications are not treated as lack of competence. Search does not provide authorized mentoring-history details, so experience is not inferred from workload or private project records. Live invitation rules remain enforced by the existing server workflow.

No commit, push or deployment was performed.

## Relevance-highlighting refinement

This follow-up changes only the comparison dialog, comparison model, new `mentor-comparison-relevance.ts` helper, scoped comparison CSS, and comparison regression tests.

- A compact “Khác biệt đáng chú ý” summary prioritizes directly linked research needs and material mentoring conditions. Ordinary profile differences do not become recommendations.
- Inline term highlights distinguish declarations, academic evidence, confirmed support and unresolved needs. Declarations never become proven experience. Original profile fields and publication provenance remain available.
- Known methods such as Systematic Review and Experimental Design are separated from languages and software tools. Exact catalogue aliases, spacing, case and value order are normalized before differences are counted.
- Shared values and missing fields are consolidated. Difference-only mode retains essential shared needs, missing mentoring conditions and material uncertainties.
- Candidate-specific discussion guidance uses the existing need-to-evidence relationships. Insufficient or equivalent evidence explicitly prevents reliable candidate prioritization.
- Mobile horizontal scrolling, sticky headers, keyboard scrolling and dark-mode term colors were inspected on the actual localhost page. A root-dialog scrolling issue was fixed with `overflow: clip`; temporary theme and viewport changes were restored.

Validation for this follow-up: **37 tests passed** (29 comparison, 8 recommendation UI), web typecheck passed, scoped ESLint passed, and scoped diff whitespace checks passed. Coverage includes relevant/irrelevant terms, aliases, shared missing data, source provenance, unconfirmed needs, all seven availability states and insufficient-evidence guidance.

Limit: highlights use only existing direct evidence relationships and curated exact aliases. Unlinked or unrecognized terms remain plain; no fuzzy title/name matching, ranking algorithm, fit percentage, database change or AI call was added. Invitation and privacy rules are unchanged. No commit, push or deployment was performed.
