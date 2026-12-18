# Simplify Research Contribution Workspace

## Findings

The working tree already had canonical research-activity projection, source-linked declarations, revision history, evidence manifests, contributor acknowledgement, independent-peer checks and solo self-recording. These remain the authority. The editor was an inline, very long form: 14 role cards per selected person, all roster members visible, several simultaneous evidence pickers, a default execution category, and separate save/open/submit steps. Contextual entry points also preselected suggested roles. The workspace exposed a fourth Overview tab alongside the three requested groups.

## Changes

- One shared 800px dialog, responsive to mobile, with exactly three sections: work, contributors and evidence. Header/footer remain visible while one main body scrolls. Existing entry points use this editor; the personal portfolio no longer nests it inside another open dialog.
- Work date uses today or the linked source date. Category follows explicitly selected roles; users can adjust it. Existing declaration categories are retained, while projected activity categories do not override the new declaration's roles.
- Only selected contributors are shown. An on-demand picker adds eligible participants without assigning roles. Compact searchable multi-select retains all 14 canonical roles, bilingual names, definitions, examples and official sources. Participation levels remain optional. The default picker used by manuscript attribution is unchanged.
- One evidence CTA opens the relevant task, research artifact, manuscript scope/version, authorized review/mentor feedback, external-link or text input. The list preserves names, types and available versions; reference IDs remain canonical. Manuscript scope is explicit and never expands to every manuscript. Result/milestone fields are optional. Private source names are resolved only after existing authorization succeeds; stale artifact choices are hidden after errors.
- Draft save and immediate submit use existing APIs. A client-side receipt coordinator recovers an uncertain create before editing the same record, reuses a saved record after submit failure, and preserves expected-version checks for corrections. Failed reads or sends retain the form. Duplicate-source errors can open the existing declaration.
- The backend's existing people response now supplies `canSelfRecord` from the authenticated actor and active project roster. The CTA never infers solo eligibility from form selection. Save/submit/review authorization and state transitions are unchanged.
- Navigation has Contributions, Integrity and Credit recognition. Existing Overview, declaration, manuscript and allocation-history deep links remain readable. No percentage allocation or authorship ranking was introduced.

No new database models, migrations, contribution-tracking service or confirmation workflow were created. Historical declarations, categories, original activities, evidence manifests, privacy, RBAC and revision/challenge policies were preserved. Source role suggestions require explicit user confirmation.

## Relevant files

- `apps/web/src/features/projects/components/contribution-editor.tsx`: extracted shared dialog and form.
- `apps/web/src/features/projects/components/contribution-evidence-composer.tsx`: one on-demand evidence selector.
- `apps/web/src/features/projects/utils/contribution-editor-persistence.ts`: existing-API save/submit receipt recovery.
- `work-contributions.tsx`, `credit-role-picker.tsx`, `project-contributions-workspace.tsx`, `research-contributions-panel.tsx`, `personal-contribution-profile.tsx`, `workspace-common.tsx`: existing entry points and reusable presentation.
- `apps/web/src/features/projects/project-contributions.css` and `apps/web/src/i18n/locales/research-contribution.ts`: layout, responsive/dark presentation and Vietnamese/English copy.
- `apps/backend/src/modules/projects/work-contributions.service.ts`, shared contribution types and web API typing: roster eligibility and authorized display names.
- Focused editor/persistence tests and existing contribution, portfolio and manuscript-attribution regressions.

## Verification

| Check | Result |
| --- | --- |
| Backend persistence/rules/summary | 58 passed; 2 existing opt-in interactive cases skipped |
| Frontend editor, recovery, workspace, portfolio, attribution and mentor consumers | 72 passed |
| Shared-types build; backend and web typecheck | Passed |
| Scoped ESLint and whitespace checks | Passed |

Backend coverage includes solo, two-person and larger teams, mentor-owned declarations, named-contributor acknowledgement, independent review eligibility, absent/stale evidence, disputes, removed contributors, correction revisions, canonical duplicate prevention, source authorization, project isolation and manuscript scope. Frontend coverage includes explicit role selection, all 14 roles, optional advanced controls, source dates, category inference/history, external versions, partial save/submit failures, uncertain-create and correction receipts, readonly state and existing consumers.

Playwright opened the actual localhost project workspace with a separate local `_test` database and synthetic accounts. It exercised group and solo submissions, multiple roles, task/manuscript/external evidence, a simulated failed submit followed by retry against the same saved ID, contextual task declaration and a duplicate-source 409 returning the original declaration ID. No page errors or horizontal overflow occurred. The form footer remained visible at top, middle and bottom on every requested viewport. Mail delivery was disabled.

Before screenshots:

- [1440×900](before-1440x900.png)
- [1280×800](before-1280x800.png)
- [390×844](before-390x844.png)

After screenshots:

- [1440×900 top](after-1440x900-top.png), [middle](after-1440x900-middle.png), [bottom](after-1440x900-bottom.png)
- [1280×800 top](after-1280x800-top.png), [middle](after-1280x800-middle.png), [bottom](after-1280x800-bottom.png)
- [390×844 top](after-390x844-top.png), [middle](after-390x844-middle.png), [bottom](after-390x844-bottom.png)
- [Mobile dark mode](after-mobile-dark.png)
- [Browser assertions](browser-results.json)

No separate reference image accompanied the brief; visual review used its Minimal Academic Workspace specification and the actual before/after screens. Feedback choices remain limited to sources the existing APIs authorize, with existing pagination. There are no remaining task blockers. The normal application database was not seeded or reset. No commit, push or deployment was performed.
