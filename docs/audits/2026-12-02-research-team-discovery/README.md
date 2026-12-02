# Mentor Discovery & Research Team Profile

Implemented and verified locally in `D:/lumi-gap` on 2026-12-02. Prepared for a Git review branch at the user's request; no deployment.

## Changes

- Discovery cards include approved research context, current team size, authorized shared-profile count, mentoring needs, seeking status and **Xem hồ sơ dự án**.
- Replaced the long side sheet with a centered 1080px / 88dvh decision workspace: **Tổng quan**, **Hồ sơ nhóm**, **Nhu cầu hướng dẫn**, **Tài liệu**. One content scroll, fixed header/footer, accessible underline tabs and mobile/dark layouts.
- Reused the invitation member renderer for flat member profiles, declared expertise, research methods, responsibilities, authorized academic links and featured works with provenance. Hidden members contribute counts only. Team skills are factual and deduplicated.
- Sharing settings show internal member statuses, one sharing count and lecturer preview. Each member manages only their own existing contextual consent and responsibility. Ordinary active members can preview the sanitized dossier through the existing endpoint; this grants no discovery-management or invitation privileges.
- Backend counts include active accounts/members only. Discovery listing loads consent summaries in batches. Profiles and field privacy are checked on every dossier read; PRIVATE profiles remain hidden.
- Invitation content stays frozen. Reads intersect frozen members with current consent, membership, account status, field privacy, authorized works and links. New profile values and members are never backfilled. Withdrawal also applies to historical/accepted snapshots; stored snapshots remain unchanged.
- Dossier proposal availability explains current capacity, accepting status and prospective-policy blockers. Existing proposal submission rechecks eligibility, version, access policy, duplicate requests and capacity. Existing notifications, email, private conversations, acceptance and revocation are retained.
- No new database models, migrations, AI calls or ranking algorithms.

## Task files

| Area | Files |
| --- | --- |
| Shared contracts | `packages/shared-types/src/project.ts` |
| Server projection / consent | `apps/backend/src/modules/projects/mentorship-two-way.ts`, `mentorship-dossier.ts` |
| Discovery / proposal availability | `apps/backend/src/modules/projects/mentorship-discovery.service.ts`, `project-mentorship.service.ts` |
| Dossier presentation | `apps/web/src/features/projects/components/research-team-dossier-sheet.tsx`, `mentorship-invitation-team-tab.tsx`; `apps/web/src/features/projects/research-team-dossier.css` |
| Sharing / discovery UI | `apps/web/src/features/projects/components/mentor-discovery-settings.tsx`, `member-profile-consent-card.tsx`; `apps/web/src/pages/academics/academic-support.tsx` |
| Localization | `apps/web/src/i18n/locales/supervisor-invitation.ts` |
| Server regressions | `apps/backend/src/modules/projects/__tests__/mentorship-two-way.test.ts`, `mentor-discovery.persistence.test.ts`, `mentorship-dossier.persistence.test.ts`, `mentorship-http.persistence.test.ts`, `mentorship-workflow.persistence.test.ts` |
| Web regressions | `apps/web/src/features/projects/__tests__/two-way-mentorship.test.tsx`, `mentor-discovery-settings.test.tsx` |

The HTTP tests now exercise the existing formal proposal API instead of treating the legacy application endpoint as a consent request. The allowlist regression includes the new aggregate shared-profile count.

## Verification

- Shared package build: passed.
- Web `tsc -b`: passed. Backend `tsc --noEmit`: passed.
- Scoped ESLint over the 18 changed TypeScript/TSX files: passed.
- Web: **111 passed** across academic-support, two-way mentorship, discovery settings, invitation dossier, supervisor invitation form and conversation suites.
- Backend: **80 passed**, one optional older browser test skipped. Six suites cover discovery pagination/eligibility, consent/authorization, current and frozen projections, formal offers via authenticated HTTP, private conversations, lifecycle, access revocation, notifications and email. Tests used a fresh isolated local PostgreSQL database; the runner removed it afterward.
- Playwright: **8 scenarios passed**, with actual React components and synthetic API data. Desktop 1440px, mobile 390px, dark mode, short 540/620px viewports, solo/partial/full sharing, internal sharing settings, lecturer preview and capacity blocking. Checked four tabs, one main scroll, fixed footer, horizontal overflow, profile links and keyboard tab navigation. No page errors.
- Main local API `/health`, `/ready`, and web `localhost:8080`: HTTP 200. The additional UI fixture server was stopped after verification.

Local runner/logs: `.cache/discovery-integration.mjs`, `.cache/discovery-integration.log`, `.cache/discovery-backend-types.log`, `.cache/discovery-lint.log`; web logs and Playwright harness under `apps/web/.cache/`.

## Screenshots

- [Discovery listing](desktop-listing.png)
- [Overview](desktop-overview.png)
- [Team profiles](desktop-team.png)
- [Mentoring needs](desktop-needs.png)
- [Documents](desktop-documents.png)
- [Sharing settings](sharing-desktop.png)
- [Mobile profiles](mobile-team.png)
- [Short mobile dark mode](mobile-dark-short-needs.png)
- [Machine-readable browser results](browser-results.json)

## Limits

Browser screenshots use synthetic data with the real components, rather than an authenticated personal account. Authorization and persistence were tested separately against PostgreSQL and real authenticated HTTP handlers. SMTP delivery to a live mailbox was not exercised.

An open lecturer dossier refreshes every 30 seconds and on focus; local consent changes invalidate the relevant queries immediately. Each API read applies current authorization. Existing invitation snapshots only display the originally approved fields that remain authorized; they deliberately do not acquire newly added profile details.
