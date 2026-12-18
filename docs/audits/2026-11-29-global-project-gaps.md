# Global opportunities and project gap candidates

Implemented in `D:/lumi-gap`, the checkout serving localhost. No commit, push or deployment.

## Behavior

- Global discovery remains available without a project. Personal opportunity cards and details provide Add to project and Create project from idea. Existing project-owned opportunities link to their current workspace instead of being copied across projects.
- Creation reuses the existing wizard, with editable idea text, a separate saved draft and the usual private-project defaults. If creation succeeds but import fails, retry targets that same project.
- Import uses the existing ResearchGap candidate, gap revision packet, project activity and workspace authorization. There are no database model or migration changes and no AI calls.
- The source ID/version, topic, probe, analysis years/mode/model/prompt, paper reference order and evidence reference identities are frozen in the existing JSON metadata and revision snapshot. Source analysis, report and corpus IDs are provenance references, not transferred access grants.
- Imported gaps start at CANDIDATE / PROPOSED / NOT_CHECKED with no inherited expert decisions, closure certification, included project papers or accepted extractions. Private files, extraction text and annotations are not copied.
- Destination project locks prevent concurrent duplicates, including imports using the UUID and legacy alias of the same source. Retrying returns the existing candidate without replacing edits or resurrecting dismissed items. Dismissed/resolved duplicates remain reachable through their status-aware deep link.
- Personal source ownership, source analysis/report/corpus scope, active source metadata and destination contribution permissions are checked on the server. Imports of another project's gap are rejected.
- Imported candidates use the existing results and review drawer, alongside manual and AI candidates. They are paginated, excluded from the manual list and excluded from global results to avoid duplicating the original opportunity there.
- Source changes produce a review notice; saved provenance is not overwritten. Existing project extraction checks, feasibility requirements and version-pinned research-question derivation remain authoritative.
- Contextual navigation links connect discovery, project literature, research questions, mentor support and manuscripts. No plan edits or invitations occur as a result of importing.

## Changed files

Backend:

- `apps/backend/src/modules/projects/project-gap-import.ts`
- `apps/backend/src/modules/projects/project-gap-research.service.ts`
- `apps/backend/src/modules/projects/project-research.controller.ts`
- `apps/backend/src/modules/projects/project-research.routes.ts`
- `apps/backend/src/modules/projects/dto/project-research.schema.ts`
- `apps/backend/src/modules/gaps/gaps.service.ts`
- `apps/backend/src/modules/gaps/gap-presenter.ts`
- `apps/backend/src/modules/gaps/dto/gaps.schema.ts`

Web:

- `apps/web/src/features/gaps/components/gap-project-dialog.tsx`
- `apps/web/src/features/gaps/components/gap-card.tsx`
- `apps/web/src/features/gaps/components/gap-detail-drawer.tsx`
- `apps/web/src/features/gaps/api/gaps.api.ts`
- `apps/web/src/features/projects/api/project-research.api.ts`
- `apps/web/src/features/projects/components/create-project-form.tsx`
- `apps/web/src/features/projects/components/project-gap-results.tsx`
- `apps/web/src/features/projects/components/research-gap-drawer.tsx`
- `apps/web/src/pages/research-gaps.tsx`
- `apps/web/src/pages/projects/project-detail.tsx`

Contracts and tests:

- `packages/shared-types/src/gaps.ts`
- `packages/shared-types/src/project-research.ts`
- `apps/backend/src/modules/projects/__tests__/global-gap-import.persistence.test.ts`
- `apps/web/src/features/gaps/__tests__/gap-project-dialog.test.tsx`
- `apps/web/src/features/projects/__tests__/project-gap-results.test.tsx`
- `apps/web/src/features/projects/__tests__/create-project-form.test.tsx`

## Verification

- Isolated PostgreSQL database `codex_mentorship_gap_import_test`, using the existing migrations: import persistence (7), gap schemas (8), gap presenter (32), existing project discovery persistence (14): **61 tests passed** across the final import run and the preceding discovery run.
- Web: import dialog (5), project results (3), project discovery (23), project creation wizard (10): **41 tests passed**.
- Shared-types build and backend typecheck passed. Scoped backend/web ESLint passed; diff whitespace check passed.
- Web typecheck was run and reports two unrelated existing errors: `InstitutionBrand.chipClassName` is used in `institution-brand.tsx:21` and configured in `institution-branding.ts:47` but missing from its interface. These files were not changed by this task.
- Actual browser: imported a temporary personal opportunity into a QA project; created another private project through the existing wizard and imported its candidate; repeated import returned the same candidate ID; source navigation reopened the original; project literature remained empty and no accepted evidence was created. Inspected desktop and 390 × 844 drawer rendering with no horizontal overflow. Temporary viewport override was reset.
- Both QA projects, their candidates and the temporary personal opportunity were removed after verification, with identity/content guards. Existing user accounts and source papers were retained. Temporary scripts were removed.

## Limits

- Imports intentionally support the caller's personal global opportunities. They do not copy private gaps or evidence from another project.
- Import does not certify novelty or automatically translate a gap into mentor requirements, research questions or a manuscript. Those steps continue through the existing reviewed workflows.
- No live AI generation or full repository CI/deployment was run. Existing unrelated changes in the checkout were preserved.
