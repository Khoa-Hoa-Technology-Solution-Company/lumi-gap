# Academic identity system and profile header

Implemented locally on 28 November 2026. No commit, push, deployment, database
migration, account verification change or real outbound collaboration request was performed.
Existing unrelated working-tree edits were preserved. The browser fixtures
fulfill application API calls locally and never change a real user's records.

## Source audit

Read `AGENTS.md`, `CLAUDE.md`, `PRODUCT.md`, `docs/DESIGN_LANGUAGE.md`,
`docs/shared-academic-profile.md`, `docs/student-affiliation-verification.md`,
`docs/lecturer-verification-workflow.md` and `docs/orcid-account-linking.md`.
Checked current shared profile contracts and backend serializers, identity
services, OAuth connection semantics and lecturer eligibility gates.

The existing model separates self-declared academic role, current institutional
affiliation, lecturer role/position verification, account email ownership and
provider-connected identifiers. Backend eligibility requires both the lecturer
role and its canonical position verification. Public profile serialization
already filters private verification evidence, affiliation history, emails and
scholarly links. The redesign reuses those contracts without expanding access.

Audited personal/public profile routes, community author bylines/avatars and
author hovercards, mentor candidate/preview components, project member summaries,
review attribution and contribution presentations. Broad reuse is limited to
surfaces with adequate authorized identity data. Anonymous review and authorship
presentation were left unchanged. A project/team role does not certify academic
position or manuscript authorship.

Confirmed UI issues: long collaboration text competed with the name; cover and
multiple owner actions used unnecessary space; role, verified facts and
availability shared similar badges; the header exposed only an FPT-specific
indicator; ORCID used a fingerprint or a hand-built `iD` label. Some existing
profile test mocks also lacked the ORCID import hooks already used by the page.

## Implementation and reused components

- The optional uploaded cover and avatar paths, editing and failed-image
  fallbacks remain intact. The default cover is now an 80/96 px navy strip with
  a lightweight SVG knowledge-network pattern. Fallback initials use the brand
  color, without a decorative gradient.
- The name is 24/28 px and dominant. The single academic verification control
  flows with the name, including its last line on narrow displays. Role and
  institution remain visible. Specialty, public handle and ORCID share compact
  supporting metadata instead of competing chips.
- The existing `profileIdentity` / `AcademicIdentitySummary` now reuse the typed
  resolver. `AcademicVerificationBadge` reuses the shadcn Tooltip and Radix
  **non-modal Dialog**, since this checkout has no shared Popover primitive.
  The dialog supports click/tap, Escape, outside dismissal and focus restoration.
  Tooltips contain only non-interactive supplementary text. No new dependency
  was installed.
- One primary Edit profile button remains. Public preview, share and existing
  cover editing use the existing DropdownMenu primitive and existing handlers.
  All five owner tabs, visitor tabs, counts, legacy URLs and embedded tab logic
  remain unchanged.
- The shared summary is used in community bylines and author previews. Inside
  the existing author hovercard it uses a descriptive variant, avoiding a second
  focus-managed interaction nested inside that hovercard. Author avatar scope
  stays the server's explicit FPT-affiliation flag; its verification color is
  academic blue rather than availability green. Mentor candidate cards reuse
  the compact details control only for the existing verified-lecturer flag.

## Verification presentation matrix

| Canonical facts | Indicator / details |
| --- | --- |
| Student, lecturer or researcher role only | Neutral role; no verified scope |
| Verified primary account email only | No prominent academic verification indicator |
| Named, current institutional affiliation with status `VERIFIED` | Affiliation scope, for FPT and non-FPT institutions |
| FPT affiliation verified, student role self-declared | Verified affiliation only; no claim of verified current enrollment |
| Lecturer role `VERIFIED` and canonical position `VERIFIED` | Lecturer-position scope; affiliation is listed independently if verified |
| Role, academic title, institution name, publications, mentoring or ORCID alone | No lecturer-position scope |
| Pending, rejected, expired, invalidated or unverified scope | Corresponding scope omitted; an independently valid scope may remain |
| Past affiliation, missing current flag or missing institution name | No affiliation scope |
| Researcher with authenticated ORCID but no verified affiliation | Independent ORCID link; no academic verification indicator |
| Demo profile | Visible demo disclosure; neutral verification mark and explicit synthetic-record explanation |

The resolver never reads documents, student IDs, private emails, administrative
notes or OAuth secrets. The details component accepts only an allowlisted list
of scope kind and display value. It explicitly states that verification does
not certify research, mentoring or review competence. The backend remains the
authority for all capabilities.

## Availability rules

The long green name-row pill is removed. A separate text-and-dot row below the
identity shows at most two relevant states. Student/researcher ordering starts
with research collaboration. Lecturer ordering prioritizes mentoring and review.
Existing configured/effective mentoring preferences, capacity gates and verified
position requirements are preserved. The owner header also respects a declared
temporary review pause without changing the saved preference. A closed state
uses explicit text. Dots do not pulse or imply that the person is online.
Complete settings remain in the existing Collaboration tab.

## ORCID rules and sources

The existing OAuth, disconnect, import and visibility APIs remain in use. The
header's small ORCID link is separate from academic verification. Provider
authentication requires `OAUTH`, `CONNECTED` and `PROVIDER_CONNECTED` together.
Manual identifiers show the official unauthenticated mark and translated
`(unauthenticated)` suffix. Invalid or stale OAuth connections, hidden links,
invalid checksums and unsafe/conflicting record URLs are omitted. Sandbox links
are owner-only and labeled. All links use a canonical HTTPS ORCID record URI.

Original icon files are vendored in `apps/web/public/orcid/`; provenance is in
its README. The published unauthenticated asset is a three-colorway strip; CSS
selects its unchanged green mark rather than recreating or recoloring it.
Guidance checked: [ORCID display guidelines](https://info.orcid.org/documentation/integration-guide/orcid-id-display-guidelines/),
[brand guidelines](https://info.orcid.org/brand-guidelines/),
[integration best practices](https://info.orcid.org/documentation/integration-best-practices/),
and [WAI tooltip pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/).

## Files changed or added for this task

Under `apps/web/src/features/academic-profile/`:

- `utils/academic-identity-presentation.ts`
- `components/academic-verification-badge.tsx`
- `components/research-availability-indicator.tsx`
- `components/orcid-identity-link.tsx`
- `components/academic-identity-summary.tsx`
- `components/academic-profile-view.tsx` and `.css`
- `components/academic-identity-manager.tsx`
- `__tests__/academic-identity-presentation.test.ts`
- `__tests__/academic-identity-components.test.tsx`
- `__tests__/shared-academic-profile.test.tsx`
- `__tests__/collaboration-redesign.test.tsx`

Other scoped files:

- `apps/web/src/features/forum/components/forum-author-avatar.tsx`
- `apps/web/src/features/forum/components/forum-author-byline.tsx`
- `apps/web/src/features/forum/components/forum-author-popover.tsx`
- `apps/web/src/features/projects/components/mentor-candidate-card.tsx`
- `apps/web/src/i18n/locales/academic-profile.ts`
- `apps/web/public/orcid/id-authenticated.png`, `id-unauthenticated.png`, `README.md`
- `tests/fixtures/academic-profile.ts`
- `tests/e2e/academic-identity.fixture.ts`
- `tests/e2e/academic-identity-header.spec.ts`
- This report and the before/after screenshots in this directory.

Task-start copies of previously dirty source files were kept under the ignored
`apps/backend/.cache/academic-identity-system-baseline/` directory. Existing git
diffs contain prior work and must not be treated as this task's patch wholesale.

## Test commands and results

From `apps/web`:

```powershell
pnpm exec vitest run src/features/academic-profile src/features/forum/__tests__/forum-author-avatar.test.tsx src/features/forum/__tests__/forum-author-popover.test.tsx src/features/forum/__tests__/forum-author-card.test.tsx src/features/projects/__tests__/mentor-recommendation.test.tsx src/features/projects/__tests__/mentor-preview.test.tsx --maxWorkers=1 --minWorkers=1
pnpm exec tsc -b --pretty false
pnpm run build
```

Vitest: **25 files, 196 tests passed**. Added resolver and component tests cover
independent verification scopes, pending/rejected/expired/invalidated records,
missing/current/non-host institutions, demo disclosure, ORCID authentication,
privacy, unsafe URLs and checksums, temporary review pauses, availability ordering
and non-nested compact presentation. Existing profile and collaboration suites
retain their editing, embedded-route and settings assertions; obsolete FPT-only
icon assertions now inspect the exact institution scope in the details dialog.

Scoped ESLint and `git diff --check` passed. Typecheck passed. Production build
passed with bundle budgets; its log is `apps/web/.cache/identity-build-final.log`.
No backend code or persistence contract changed, so backend tests were not run.

From repo root:

```powershell
$env:E2E_BASE_URL='http://localhost:8080'
$env:E2E_CHROME_CHANNEL='msedge'
pnpm exec playwright test tests/e2e/academic-identity-header.spec.ts --reporter=line
```

**15 browser tests passed** in Chromium/MS Edge. Coverage includes owner/public
views, student, verified lecturer, unverified affiliation, researcher,
authenticated and manual ORCID, demo, long names/institutions, missing/failed
avatar and cover, hidden ORCID, absence of private verification details, hover,
keyboard activation, Escape/outside dismissal, focus return, real touch-enabled
mobile tap, editing, sharing, public preview and tabs. No real email, request or
OAuth flow was sent. An expected 404 occurs in the deliberate failed-media test.

## Visual QA

Captured 8 task-start screenshots in `before/`. Captured the final representative
matrix in `after/` at **1920, 1440, 1280, 1024, 390 and 320 px**, in Vietnamese and
English, light and dark themes. Inspected the actual rendered student, lecturer,
researcher, unverified, demo and long-name profiles, plus verification dialogs.
Browser checks assert no document-level horizontal overflow. At 320 px the long
name and institution wrap naturally, while navigation remains horizontally
scrollable. Essential identity is visible without opening a tooltip.

Representative comparisons:

- [Before, student desktop](before/student-1440-vi-light.png)
- [After, student desktop](after/student-1440-vi-light.png)
- [Lecturer, mobile dark](after/lecturer-390-vi-dark.png)
- [Long name, 320 px](after/long-320-vi-light.png)
- [Authenticated ORCID](after/researcher-orcid-1280-en-light.png)
- [Unauthenticated ORCID](after/researcher-orcid-manual-390-en-light.png)
- [Demo disclosure](after/demo-1440-vi-light.png)
- [Verification details](after/verification-scopes.png)
- [Touch-enabled mobile details](after/verification-mobile-tap.png)

## Remaining limits

These are deterministic frontend fixtures, not a production login or live ORCID
OAuth test. No production account, sender, authorization rule, verification
record or database was changed. There is no separate researcher certification
or enrollment-proof workflow to display, so none was invented. Compact DTOs do
not carry every scope available on a full profile, and remain limited to the
server's explicit claims. Existing app-wide large-chunk and Browserslist-age
build warnings are outside this UI task; bundle budgets remain enforced.
