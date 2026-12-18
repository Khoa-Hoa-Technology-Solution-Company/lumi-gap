# CI and Azure smoke-test fixes — 2026-12-02

Baseline: `2475290d`, the main commit in the reported failed runs. Prepared for a Git review branch at the user's request. No production deployment was performed during verification.

## Evidence

- [CI job](https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/actions/runs/46915561528/job/143582471326): typecheck succeeded, backend unit tests passed (3,172), and web tests had six failures. These involved missing locale entries, obsolete UI structure/action expectations and a preferences mock that did not persist saved state.
- [Azure deployment job](https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/actions/runs/46915561557/job/143588113791): SSH deployment succeeded and the API `/ready` response reported healthy Redis and PostgreSQL. The web request timed out after 10 seconds. Because it was outside an `if` in a Bash script using `-e`, this exited the smoke test before the next retry.
- Independent read-only checks of `https://lumigap.io.vn/` and `https://api.lumigap.io.vn/ready` returned HTTP 200 during diagnosis. The logs establish a web-request timeout, not its underlying network cause.

## Fixes

- Added bilingual coverage for 242 missing UI source strings, retaining existing feature-specific translations through dictionary precedence. All locale keys stay aligned.
- Updated dossier tests for four visible tabs and one active panel; preserved checks for absent progress and anonymous unshared-member counts.
- Updated the parent settings mock to include its own consent control, matching the actual composition. Ordinary members still receive only personal controls.
- Kept Lecturer acceptance inside invitation review and owner proposal acceptance independent of Lecturer verification. Existing server permission checks remain covered.
- Made the preferences fixture persist the returned server state and wait for the saved UI state. Email preference changes remain independent of mentoring availability.
- Strengthened the screening regression to forbid reopening unresolved/mismatched rounds and permit it only for matching final inclusion/exclusion decisions.
- Fixed the smoke test to retry both API and web, reset readiness each attempt and succeed only when both respond successfully together. Persistent failure still exits nonzero after 30 attempts.
- Added three tests that execute the workflow's real Bash block with shell-function substitutes for network access and delays: transient web timeout, delayed API readiness and persistent web failure.
- Ran the later CI academic-integration stage, which the reported run never reached. Updated its preview allowlist for the existing `sharedProfileCount` aggregate, and verification fixtures for non-blocking post-commit enqueue. Idempotent submissions still produce exactly one durable notification; recovery explicitly simulates enqueue failure before exercising the real worker. The runner uses an isolated test database and Redis database 15.

## Changed files

- `.github/workflows/deploy-azure.yml`
- `apps/backend/src/infrastructure/__tests__/deployment-smoke.test.ts`
- `apps/backend/src/modules/academic-profiles/__tests__/adaptive-lecturer.persistence.test.ts`
- `apps/backend/src/modules/projects/__tests__/academic-relationships.persistence.test.ts`
- `apps/web/src/features/academic-profile/__tests__/lecturer-support.test.tsx`
- `apps/web/src/features/projects/__tests__/lecturer-workspace-refinement.test.tsx`
- `apps/web/src/features/projects/__tests__/mentoring-preferences.test.tsx`
- `apps/web/src/features/projects/__tests__/research-mentoring-refinement.test.tsx`
- `apps/web/src/features/projects/__tests__/screening-adjudication.test.tsx`
- `apps/web/src/i18n/locales/mentor-workspace-updates.ts`
- `apps/web/src/i18n/locales/en.ts`
- `apps/web/src/i18n/locales/vi.ts`

## Verification

- Complete web suite: **2,908 passed**, all **306 files**, with the final locale precedence fix.
- Academic integration: **168 passed**, all eight configured CI suites, against isolated local PostgreSQL and Redis database 15.
- Smoke-test regressions: **3 passed**, including permanent-failure behavior.
- Entire i18n test directory: **28 passed**; no locale-coverage exceptions were introduced.
- Web typecheck: passed.
- Scoped ESLint: passed. `git diff --check` passed for the touched files.

Local evidence: `apps/web/.cache/ci-web-final.log`, `apps/web/.cache/ci-i18n-final.log`, `apps/web/.cache/ci-fix-typecheck-final.log`, `.cache/ci-academic-integration-final.log`, `.cache/ci-deployment-smoke-final.log`, `.cache/ci-final-lint.log`.

The verification results above are local. A fresh GitHub Actions run is required to validate this patch on a hosted runner. No production configuration, credentials, application permissions, schema or deployment was changed.
