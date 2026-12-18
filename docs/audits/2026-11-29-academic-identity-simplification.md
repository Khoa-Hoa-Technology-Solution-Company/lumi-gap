# Academic identity and on-demand Mentor verification

Implemented in `D:/lumi-gap`, building on the earlier on-demand activation work. No commit, push, production data operation or deployment.

## Audit outcome and targeted fixes

- Roles and institution names remain self-declared profile data. Ordinary users need no student ID, document upload, ORCID link or manual affiliation decision. Valid Lecturer verification remains necessary for formal mentoring and protected review.
- Automatic institution recognition uses verified mailbox ownership and the existing exact, trusted, active domain registry. Shared domains identify the registry owner, not an inferred university from a display name. Unknown, untrusted, disabled and look-alike domains do not establish affiliation.
- Google ID tokens continue to use JOSE signature validation with RS256, Google issuer, configured audience, expiration and one-time state/nonce/PKCE. Malformed hosted-domain values are rejected instead of being treated as absent. Inconsistent hosted domains do not qualify for automatic institution recognition. No email claim grants Lecturer employment or mentor eligibility.
- **Fixed institution correction being overwritten on sign-in.** Passive post-activation recognition now preserves an existing selected institution. The verified UserEmail provenance is retained independently. Explicit existing institutional-email linking behavior and change-triggered revocation remain intact.
- **Fixed stale host contribution approval.** Capability reads now check a live verified current position at an active host institution before accepting an existing contribution approval grant. The same predicate is reused during capability evaluation. Project membership and the required contribution counterparty still apply.
- **Fixed incomplete institution prefill.** Onboarding resolves the canonical ID when the account already contains the recognized institution name. Program options default to the recognized institution. The profile editor prefills an empty institution and preserves deliberate edits, including clearing the field. Its institution query cache is scoped to the profile owner.
- **Removed the automatic post-onboarding verification banner.** Verification remains available through the Collaboration entry and existing privileged workflows. Ordinary editing copy no longer warns about re-verification. Changing a genuinely verified Lecturer position or institution still explains the effect on formal mentoring/review.
- Verified institution UI uses a scope-neutral label, avoiding the false implication that historical manual verification came from institutional email. Institution branding stays independent of verification; ORCID stays optional.
- Admin queues remain focused on Lecturer claims. Pending legacy affiliation requests are read-only; the existing idempotent retirement command preserves records and evidence without approving requests. Valid previous approvals remain usable.

## Files changed in this follow-up

Backend:

- `apps/backend/src/modules/auth/auth.service.ts`
- `apps/backend/src/modules/auth/google-oidc.service.ts`
- `apps/backend/src/modules/verification/affiliation.service.ts`
- `apps/backend/src/modules/authorization/capability.service.ts`

Web:

- `apps/web/src/pages/academic-profile-onboarding.tsx`
- `apps/web/src/layouts/MainLayout.tsx`
- `apps/web/src/features/academic-profile/components/academic-profile-inline-editor.tsx`
- `apps/web/src/features/academic-profile/components/student-affiliation-panel.tsx`

Regression tests added/extended:

- `apps/backend/src/modules/auth/__tests__/google-identity-token.test.ts`
- `apps/backend/src/modules/auth/__tests__/open-academic-onboarding.persistence.test.ts`
- `apps/backend/src/modules/verification/__tests__/affiliation-verify-idempotent.test.ts`
- `apps/backend/src/modules/authorization/__tests__/capability.service.test.ts`
- `apps/web/src/features/auth/utils/academic-onboarding.test.tsx`
- `apps/web/src/features/academic-profile/__tests__/shared-academic-profile.test.tsx`

## Validation

- Backend identity, authorization, institution recognition, legacy retirement, email recognition and Google OAuth unit tests: **97 passed** across 11 suites.
- Frontend onboarding, profile editing, activation, admin review, identity presentation and institution branding: **140 passed** across 9 suites.
- PostgreSQL integration: **81 passed** across 4 suites, including real contribution counterparty enforcement, repeated Google sign-ins, Lecturer approval/revocation and legacy affiliation handling. Total relevant tests: **318 passed**.
- Backend and web TypeScript checks passed. Scoped ESLint and whitespace checks passed on the edited files.
- Google token regressions sign tokens with temporary RSA keys at runtime and use a local JWKS; they test invalid signature, issuer, audience, expiration, nonce and hosted-domain data without contacting Google.
- Browser QA used a temporary local account on the isolated browser origin `127.0.0.1:8080`: recognized FPT institution prefill, ordinary Lecturer onboarding, precise affiliation-only verification badge, institution correction to University of Melbourne, removal of the old global verification banner, Collaboration activation entry and existing Lecturer verification page.
- QA database inspection confirmed onboarding completion, the corrected institution, preserved school-email ownership and **zero POSITION verification requests**. The temporary browser account and script were removed.

## Limits and operations

- No new models, application infrastructure or migrations. Existing project, capacity, review assignment and accepted mentorship contracts are preserved.
- Persistence tests use the isolated local `codex_mentorship_gap_import_test` database, a temporary Redis container (removed after validation) and disabled email delivery. Normal local account data is not the integration test database.
- Live Google account consent and provider configuration were not exercised. Token validation is covered cryptographically in tests; sign-in services and repeated-account behavior are covered against PostgreSQL.
- Legacy retirement remains an explicit operational command: `pnpm identity:retire-legacy-affiliation-requests` from the backend workspace. It was not run on production or the ordinary local database.
- Validation covers the relevant suites, not every monorepo test or a production deployment.
