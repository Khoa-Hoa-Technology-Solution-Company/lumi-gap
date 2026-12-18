# On-demand Lecturer verification for Mentor activation

Implemented locally in `D:/lumi-gap`. No commit, push, migration or deployment was performed.

## Result

- Ordinary registration and onboarding accept self-declared Student, Researcher or Lecturer roles and a manually selected institution. No student ID, private document or manual affiliation approval is required.
- Institution recognition reuses verified email ownership and the trusted, unambiguous institution-domain registry. Recognition does not verify Lecturer employment or grant mentoring/review permissions.
- The owner’s Collaboration section offers **Đăng ký trở thành Mentor** for a self-declared Lecturer. It navigates to the existing Lecturer verification page; viewing the profile, opening the page or opening its form creates no request.
- Existing pending, supplement, rejected and revoked verification states use the existing tracking/resubmission workflow. Valid Lecturer verification is reused; changing availability does not create another request or replace approval.
- Admin review defaults to Lecturer position claims. Legacy affiliation history remains accessible but read-only. The admin action count excludes retired affiliation and ordinary non-Lecturer position claims. Backend decisions also reject those retired workflows.
- Public ordinary profiles do not show the private verification matrix or unnecessary unverified warnings. Verified badges still derive from verified scopes.
- Backend eligibility, formal review authorization, project permissions, capacity and revocation remain enforced. A new submission key cannot bypass Lecturer eligibility; valid submission replays still return their original receipt after a role change.

## Main files

Backend:

- `apps/backend/src/modules/academic-profiles/academic-identity.policy.ts`
- `apps/backend/src/modules/academic-profiles/academic-profile.service.ts`
- `apps/backend/src/modules/academic-profiles/institutional-identity.service.ts`
- `apps/backend/src/modules/academic-profiles/lecturer-verification.service.ts`
- `apps/backend/src/modules/academic-profiles/student-affiliation.service.ts`
- `apps/backend/src/modules/academic-profiles/legacy-affiliation-retirement.service.ts`
- `apps/backend/src/modules/auth/auth.service.ts`
- `apps/backend/src/modules/auth/auth.controller.ts`
- `apps/backend/src/modules/admin/admin.service.ts`
- `apps/backend/prisma/retire-legacy-affiliation-requests.ts`
- `apps/backend/package.json`

Web and contracts:

- `apps/web/src/features/academic-profile/components/mentor-activation-prompt.tsx`
- `apps/web/src/features/academic-profile/components/academic-profile-view.tsx`
- `apps/web/src/features/academic-profile/components/academic-identity-summary.tsx`
- `apps/web/src/features/academic-profile/components/position-verification-panel.tsx`
- `apps/web/src/features/academic-profile/components/student-affiliation-panel.tsx`
- `apps/web/src/pages/academic-profile-onboarding.tsx`
- `apps/web/src/pages/admin/academic-verifications.tsx`
- `packages/shared-types/src/academic-profile.ts`
- `packages/shared-types/src/user.ts`

Regression suites:

- Backend: `academic-identity.policy.test.ts`, `institution-recognition.test.ts`, `legacy-affiliation-retirement.test.ts`, `adaptive-lecturer.persistence.test.ts`, `student-affiliation.persistence.test.ts`, `auth/__tests__/open-academic-onboarding.persistence.test.ts`.
- Web: `mentor-activation-prompt.test.tsx`, `student-affiliation-panel.test.tsx`, `collaboration-redesign.test.tsx`, `academic-verification-review.test.tsx`.
- Existing capability, shared academic profile, identity component and onboarding suites were also exercised.

## Validation

- Backend policy/capability unit tests: **40 passed**.
- Web profile, onboarding, activation and admin review tests: **63 passed**.
- PostgreSQL integration tests: **79 passed** across adaptive Lecturer verification, ordinary/legacy affiliation, shared academic profiles and open onboarding. Total relevant tests: **182 passed**.
- TypeScript checks: backend and web `tsc --noEmit`, shared-types `tsc -b` passed.
- Scoped ESLint passed for the touched source and test files.
- Scoped `git diff --check` passed.
- Actual browser checks: existing Student profile, synthetic self-declared Lecturer profile, Collaboration activation entry, existing Lecturer verification page, explicit Start verification and cancellation; light/dark mode and 390px width. No horizontal page overflow was observed at 390px. The synthetic account had **zero verification requests** after these checks and was removed.
- Persistence tests use the isolated local `codex_mentorship_gap_import_test` database and a temporary Redis container on port 6393 (removed after validation), with email delivery disabled. Ordinary local application data is not used as a test database.

## Operational limits

- No new database models or migrations. Existing historical approvals and evidence remain subject to their original access and retention rules.
- Existing pending affiliation records can be retired with the idempotent backend command `pnpm identity:retire-legacy-affiliation-requests`. This invalidates pending requests without approving them, preserves history/private evidence, and retains valid existing affiliation status. This command was tested only against the isolated test database; it was not run against production or the ordinary local database.
- Admin approval/rejection/revocation and availability reuse were verified through service/HTTP integration tests; no production approval or email was sent.
- Checks cover the relevant suites, not the entire monorepo CI or a production deployment.
