# Report 5 unit regression tests

The Report 5 matrix is maintained as 291 Vitest tests for 60 backend functions in
22 files. Each file lives beside its module under `src/modules/*/__tests__/` and
ends in `.report5.unit.test.ts`. Test names keep the original `UT-001` through
`UT-291` identifiers and function groups keep `FN-001` through `FN-060`.

These tests import application functions directly and assert their return values,
schema validation results or structured `AppError` status and code. Expected
values are written in the tests. They are never copied from observed results.
The suite has no dependency on the old temporary script, Excel files or recorded
result JSON. Dates are fixed in the fixtures so deadline tests do not age.

## Run from the repository root

Use the repository's Node and pnpm versions and install its locked dependencies
as described in the root README. Build `@trend/shared-types` as part of the normal
workspace setup. No database, Redis, external API credentials or live AI provider
is needed for this suite.

```bash
pnpm --filter backend test:report5:unit
pnpm --filter backend test:report5:unit:watch
pnpm --filter backend typecheck:report5:unit
```

The dedicated typecheck includes these test files, which the normal backend
production TypeScript configuration excludes. It uses generated Prisma types
through existing imports. If they have not been generated in a fresh checkout,
run `pnpm --filter backend db:generate` first, as for the normal backend typecheck.

Run one case by its stable identifier:

```bash
pnpm --filter backend test:report5:unit -t "UT-110"
```

Write machine-readable results with the installed Vitest JSON reporter:

```bash
pnpm --filter backend test:report5:unit --reporter=json --outputFile=coverage/report5-unit-results.json
```

The output path is relative to `apps/backend`. The `coverage/` directory is ignored
by Git. The reporter preserves test names and observed Passed/Failed results and
the process exits with a nonzero code if a test fails. Keep that output with the
date and source revision when preparing a new report.

## CI and report interpretation

The existing backend `vitest.config.ts` includes `src/**/*.test.ts`, so the normal
`pnpm --filter backend test` and the existing CI test step also discover these
files. The separate command provides a quick way to run only the Report 5 matrix.

The 291 cases are distributed as 106 normal (`N`), 91 abnormal (`A`) and
94 boundary (`B`) cases. These counts describe the input mix. A passing abnormal
case means the invalid operation was rejected as expected.

A pass rate applies only to the tests executed by that command. The runner above
does not measure branch coverage or run the separate 523-test repository sample
recorded in the old report. Running this matrix successfully does not establish
the success rate of the entire backend, browser workflows or Android app.

## Run the access and record protection checks separately

The integration suites create users, sessions, project records and queue entries.
Use disposable PostgreSQL with pgvector and a dedicated Redis instance. Set
`NODE_ENV=test`, `DATABASE_URL` for a migrated database ending in `_test`,
`REDIS_URL` for the isolated queue, and `EMAIL_DELIVERY_MODE=disabled`.
Use local test secrets and leave external workers stopped. Run from the repository
root in PowerShell after applying migrations to the test database.

```powershell
$env:REPORT5_INTEGRATION = '1'
pnpm --filter backend exec vitest run report5-access.persistence.test.ts report5-batch.persistence.test.ts --maxWorkers=1 --minWorkers=1 --testTimeout=45000
```

The checks cover guest ranking limits, saved trend explanations, report quality
jobs, unpublished rubrics and deletion when a review must be retained. Confirm
that the runner actually executed the cases. Without the opt-in flag it skips them.

For synthesis and closed-gap rules, use a separate migrated local database named
`codex_mentorship_0123456789ab_test`. Change `DATABASE_URL` to that database
before running the following command.

```powershell
$env:REPORT5_INTEGRATION = '0'
pnpm --filter backend exec vitest run research-synthesis.persistence.test.ts --maxWorkers=1 --minWorkers=1
```

Keep these results separate from the 291 unit cases. A single scenario may
exercise several requirements, and a targeted service retest only confirms the
steps it executed.

## Maintain the cases

- Edit the test beside the module whose rule changes. Review the requirement
  before changing an expected result.
- Keep existing UT and FN identifiers stable. Append new identifiers after the
  highest existing number and update the inventory below and the workbook.
- Keep input, expected behavior and the boundary being checked explicit. Avoid
  generating expected values by calling the implementation under test.
- Use fixed dates, local fixtures and the existing Vitest assertions. Keep
  persistence, provider and browser scenarios in their own integration suites.
- Run the dedicated typecheck and regression command after edits. Record actual
  failures and skips in reports rather than replacing them with Passed.

During migration, screening fixtures received a required document ID and mentor
fixtures were reduced to the fields accepted by the function. The tested labels,
permissions and expected results were preserved. UT-253 deliberately supplies
the unknown legacy review state `PENDING` and asserts that resubmission is refused.
Its `@ts-expect-error` documents that abnormal runtime input.

## Function inventory

The following links map the workbook's function and case IDs to maintained tests.

| Function | Case IDs | Count | Test source |
| --- | --- | ---: | --- |
| FN-001 `RegisterSchema` | UT-001–UT-008 | 8 | [auth/dto/auth.schema.ts](../../apps/backend/src/modules/auth/__tests__/dto.auth.schema.report5.unit.test.ts) |
| FN-002 `LoginSchema` | UT-009–UT-012 | 4 | [auth/dto/auth.schema.ts](../../apps/backend/src/modules/auth/__tests__/dto.auth.schema.report5.unit.test.ts) |
| FN-003 `ResetPasswordSchema` | UT-013–UT-018 | 6 | [auth/dto/auth.schema.ts](../../apps/backend/src/modules/auth/__tests__/dto.auth.schema.report5.unit.test.ts) |
| FN-004 `canRequestLecturerVerification` | UT-019–UT-022 | 4 | [academic-profiles/academic-identity.policy.ts](../../apps/backend/src/modules/academic-profiles/__tests__/academic-identity.policy.report5.unit.test.ts) |
| FN-005 `googleMailboxAuthority` | UT-023–UT-027 | 5 | [academic-profiles/academic-identity.policy.ts](../../apps/backend/src/modules/academic-profiles/__tests__/academic-identity.policy.report5.unit.test.ts) |
| FN-006 `CompareBodySchema` | UT-028–UT-034 | 7 | [papers/dto/compare.schema.ts](../../apps/backend/src/modules/papers/__tests__/dto.compare.schema.report5.unit.test.ts) |
| FN-007 `isRerankRequested` | UT-035–UT-039 | 5 | [search/dto/search.schema.ts](../../apps/backend/src/modules/search/__tests__/dto.search.schema.report5.unit.test.ts) |
| FN-008 `isAutoTagsRequested` | UT-040–UT-043 | 4 | [search/dto/search.schema.ts](../../apps/backend/src/modules/search/__tests__/dto.search.schema.report5.unit.test.ts) |
| FN-009 `fillMissingYears` | UT-044–UT-047 | 4 | [trends/trend.formulas.ts](../../apps/backend/src/modules/trends/__tests__/trend.formulas.report5.unit.test.ts) |
| FN-010 `yoyGrowthPct` | UT-048–UT-052 | 5 | [trends/trend.formulas.ts](../../apps/backend/src/modules/trends/__tests__/trend.formulas.report5.unit.test.ts) |
| FN-011 `cagrPct` | UT-053–UT-057 | 5 | [trends/trend.formulas.ts](../../apps/backend/src/modules/trends/__tests__/trend.formulas.report5.unit.test.ts) |
| FN-012 `linearSlope` | UT-058–UT-061 | 4 | [trends/trend.formulas.ts](../../apps/backend/src/modules/trends/__tests__/trend.formulas.report5.unit.test.ts) |
| FN-013 `artifactDeleteError` | UT-062–UT-065 | 4 | [reports/artifact-status.rules.ts](../../apps/backend/src/modules/reports/__tests__/artifact-status.rules.report5.unit.test.ts) |
| FN-014 `normalizeDoi` | UT-066–UT-070 | 5 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-015 `quoteAppearsIn` | UT-071–UT-075 | 5 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-016 `effectiveLabel` | UT-076–UT-079 | 4 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-017 `calibrationOutcome` | UT-080–UT-084 | 5 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-018 `falseNoveltyBound` | UT-085–UT-088 | 4 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-019 `parseCitedIds` | UT-089–UT-093 | 5 | [llm/grounding.ts](../../apps/backend/src/modules/llm/__tests__/grounding.report5.unit.test.ts) |
| FN-020 `sanitizeIds` | UT-094–UT-097 | 4 | [llm/grounding.ts](../../apps/backend/src/modules/llm/__tests__/grounding.report5.unit.test.ts) |
| FN-021 `manuscriptAiSchema` | UT-098–UT-104 | 7 | [workspaces/dto/manuscript-ai.schema.ts](../../apps/backend/src/modules/workspaces/__tests__/dto.manuscript-ai.schema.report5.unit.test.ts) |
| FN-022 `canReadProjectContent` | UT-105–UT-108 | 4 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-023 `assertProjectActionAllowed` | UT-109–UT-114 | 6 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-024 `screeningSubmitSchema` | UT-115–UT-121 | 7 | [projects/dto/screening.schema.ts](../../apps/backend/src/modules/projects/__tests__/dto.screening.schema.report5.unit.test.ts) |
| FN-025 `screeningAssignSchema` | UT-122–UT-125 | 4 | [projects/dto/screening.schema.ts](../../apps/backend/src/modules/projects/__tests__/dto.screening.schema.report5.unit.test.ts) |
| FN-026 `distinctPaperCount` | UT-126–UT-129 | 4 | [projects/literature.rules.ts](../../apps/backend/src/modules/projects/__tests__/literature.rules.report5.unit.test.ts) |
| FN-027 `canConfirmSharedMentorScope` | UT-130–UT-135 | 6 | [projects/project-mentorship.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-mentorship.rules.report5.unit.test.ts) |
| FN-028 `canAcceptMentorRelationship` | UT-136–UT-139 | 4 | [projects/project-mentorship.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-mentorship.rules.report5.unit.test.ts) |
| FN-029 `canEndMentorRelationship` | UT-140–UT-143 | 4 | [projects/project-mentorship.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-mentorship.rules.report5.unit.test.ts) |
| FN-030 `changeFileSchema` | UT-144–UT-148 | 5 | [workspaces/dto/manuscript.schema.ts](../../apps/backend/src/modules/workspaces/__tests__/dto.manuscript.schema.report5.unit.test.ts) |
| FN-031 `compileSchema` | UT-149–UT-153 | 5 | [workspaces/dto/manuscript.schema.ts](../../apps/backend/src/modules/workspaces/__tests__/dto.manuscript.schema.report5.unit.test.ts) |
| FN-032 `snapshotSchema` | UT-154–UT-158 | 5 | [workspaces/dto/manuscript.schema.ts](../../apps/backend/src/modules/workspaces/__tests__/dto.manuscript.schema.report5.unit.test.ts) |
| FN-033 `eligiblePeerReviewer` | UT-159–UT-162 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-034 `canCancelReviewRequest` | UT-163–UT-166 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-035 `canReviewerDeclineRequest` | UT-167–UT-170 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-036 `weightedRubricScore` | UT-171–UT-174 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-037 `isLowRubricScore` | UT-175–UT-178 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-038 `canShowAcademicIdentity` | UT-179–UT-183 | 5 | [forum/forum.rules.ts](../../apps/backend/src/modules/forum/__tests__/forum.rules.report5.unit.test.ts) |
| FN-039 `canExposeForumProject` | UT-184–UT-186 | 3 | [forum/forum.rules.ts](../../apps/backend/src/modules/forum/__tests__/forum.rules.report5.unit.test.ts) |
| FN-040 `deadlineState` | UT-187–UT-191 | 5 | [conferences/conference.rules.ts](../../apps/backend/src/modules/conferences/__tests__/conference.rules.report5.unit.test.ts) |
| FN-041 `assertCanCreateUser` | UT-192–UT-195 | 4 | [admin/admin-user.policy.ts](../../apps/backend/src/modules/admin/__tests__/admin-user.policy.report5.unit.test.ts) |
| FN-042 `assertCanManageUser` | UT-196–UT-200 | 5 | [admin/admin-user.policy.ts](../../apps/backend/src/modules/admin/__tests__/admin-user.policy.report5.unit.test.ts) |
| FN-043 `assertCanInviteAdmin` | UT-201–UT-204 | 4 | [admin/admin-user.policy.ts](../../apps/backend/src/modules/admin/__tests__/admin-user.policy.report5.unit.test.ts) |
| FN-044 `resolveReportCreditCost` | UT-205–UT-208 | 4 | [credits/credit-policy.ts](../../apps/backend/src/modules/credits/__tests__/credit-policy.report5.unit.test.ts) |
| FN-045 `getAiActionCost` | UT-209–UT-214 | 6 | [credits/credit-policy.ts](../../apps/backend/src/modules/credits/__tests__/credit-policy.report5.unit.test.ts) |
| FN-046 `CreatePaymentLinkSchema` | UT-215–UT-221 | 7 | [credits/dto/credit.schema.ts](../../apps/backend/src/modules/credits/__tests__/dto.credit.schema.report5.unit.test.ts) |
| FN-047 `ListTransactionsQuerySchema` | UT-222–UT-227 | 6 | [credits/dto/credit.schema.ts](../../apps/backend/src/modules/credits/__tests__/dto.credit.schema.report5.unit.test.ts) |
| FN-048 `decideClosure` | UT-228–UT-234 | 7 | [gap-closure/closure.rules.ts](../../apps/backend/src/modules/gap-closure/__tests__/closure.rules.report5.unit.test.ts) |
| FN-049 `trashDaysRemaining` | UT-235–UT-239 | 5 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-050 `invitationBelongsToUser` | UT-240–UT-243 | 4 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-051 `projectDeleteError` | UT-244–UT-248 | 5 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-052 `canViewReviewRequest` | UT-249–UT-251 | 3 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-053 `canResubmitReviewRequest` | UT-252–UT-256 | 5 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-054 `nextTemplateVersionNumber` | UT-257–UT-260 | 4 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
| FN-055 `truncateToCompleteYears` | UT-261–UT-264 | 4 | [trends/trend.formulas.ts](../../apps/backend/src/modules/trends/__tests__/trend.formulas.report5.unit.test.ts) |
| FN-056 `mergeReportEvidence` | UT-265–UT-270 | 6 | [reports/report.evidence.ts](../../apps/backend/src/modules/reports/__tests__/report.evidence.report5.unit.test.ts) |
| FN-057 `canViewGapValidation` | UT-271–UT-276 | 6 | [gaps/gap-validation.rules.ts](../../apps/backend/src/modules/gaps/__tests__/gap-validation.rules.report5.unit.test.ts) |
| FN-058 `canReadProjectSummary` | UT-277–UT-281 | 5 | [projects/project-workspace.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-workspace.rules.report5.unit.test.ts) |
| FN-059 `canViewMentorRelationship` | UT-282–UT-286 | 5 | [projects/project-mentorship.rules.ts](../../apps/backend/src/modules/projects/__tests__/project-mentorship.rules.report5.unit.test.ts) |
| FN-060 `reviewOutcome` | UT-287–UT-291 | 5 | [reviews/academic-review.rules.ts](../../apps/backend/src/modules/reviews/__tests__/academic-review.rules.report5.unit.test.ts) |
