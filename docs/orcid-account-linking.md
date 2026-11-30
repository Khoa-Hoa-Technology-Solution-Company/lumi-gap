# ORCID account linking

Implemented 7 November 2026. Account linking reuses `AcademicIdentityLink`, the existing identity manager, identity visibility/removal APIs, bearer authentication, PostgreSQL, Redis and the audit logger. It is separate from Google sign-in and does not create a LumiGap account or session.

## Setup and exact callback

Set backend environment variables only. No `VITE_` secret is needed:

```dotenv
ORCID_CLIENT_ID=
ORCID_CLIENT_SECRET=
ORCID_BASE_URL=https://sandbox.orcid.org
ORCID_REDIRECT_URI=http://localhost:8080/integrations/orcid/callback
```

The exact local callback to register with ORCID is **`http://localhost:8080/integrations/orcid/callback`**. This is a web application route, following LumiGap's GitHub linking pattern. It submits the code to the authenticated backend callback, not to a public backend GET endpoint. Use the actual web origin/port if running Vite directly, for example `http://localhost:5173/integrations/orcid/callback`. Start and callback must use the same browser origin and tab; `localhost` and `127.0.0.1` are different origins.

For production, use `ORCID_BASE_URL=https://orcid.org` and the registered HTTPS web callback `https://lumigap.io.vn/integrations/orcid/callback` (exact path `/integrations/orcid/callback`). Only these two official ORCID origins (`https://orcid.org` and `https://sandbox.orcid.org`) are accepted. Redirect configuration rejects credentials, query strings, fragments, other callback paths and nonlocal HTTP. Sandbox and production use separate ORCID clients/accounts. Use separate application databases for sandbox testing; when intentionally reusing a database, disconnect old sandbox links before switching environments. Sandbox ownership is labeled separately and never used to infer production publication authorship.

Blank/missing client ID or secret disables the connection without breaking the app or other manual academic profiles. Availability returns `configured: false`; the button explains the missing setup. `.env.example` contains placeholders only. No production secret or deployment was changed.

The flow follows the [official authenticated iD tutorial](https://info.orcid.org/documentation/api-tutorials/api-tutorial-get-and-authenticated-orcid-id/) and [ORCID integration FAQ](https://info.orcid.org/documentation/integration-and-api-faq/). It requests only `/authenticate`, with `response_type=code`, authorization at `/oauth/authorize`, and backend form-encoded exchange at `/oauth/token`.

## APIs and browser flow

| Method | Path under `/api/v1` | Purpose |
| --- | --- | --- |
| GET | `/academic-profiles/me/orcid` | Authenticated availability and SANDBOX/PRODUCTION environment. |
| POST | `/academic-profiles/me/orcid/start` | Strict empty body; returns official authorization URL and random state. |
| POST | `/academic-profiles/me/orcid/callback` | `{state, code}` or `{state, error}`, never caller-supplied identity/trust fields. |
| PATCH | `/academic-profiles/me/academic-identities/:identityId` | Existing visibility API; ownership value cannot be changed while connected. |
| DELETE | `/academic-profiles/me/academic-identities/:identityId` | Existing owned-identity removal, also invalidates pending ORCID authorization. |

Start/callback use `requireAuth`, the existing response envelope, private/no-store headers and `createRateLimiter`. A provider redirect reaches the dedicated web callback outside the main app layout. The page removes temporary code/state from the URL, checks its tab-bound pending record and original user, and posts through the authenticated API client. StrictMode does not exchange twice. Completion refreshes existing profile queries and offers a fixed link back to `/profile`. Errors never display provider response bodies or `error_description`.

## State, persistence and concurrency

State is 32 random bytes, stored under a SHA-256 Redis key for ten minutes. It binds the canonical user ID, refresh-token session family, creation time, provider/client/redirect configuration and original identity revision. A per-user latest-flow marker invalidates older starts. Wrong account/session attempts do not consume the original state. Atomic `GETDEL` prevents replay and competing exchanges. Redis failures fail closed.

The browser additionally binds pending authorization to its tab/user in sessionStorage. No bearer or provider token is stored there. A changed/logged-out account must restart linking rather than attach another user's ORCID.

Backend exchange has a ten-second timeout, a 16 KB response limit, HTTPS official-origin destination and redirect rejection. The returned identifier must be canonical and pass the existing ORCID checksum validator. The response must contain a bearer token and `/authenticate` grant. Provider names do not overwrite local names. Access/refresh tokens are immediately discarded, never persisted, logged, returned, or used to read research records.

Successful persistence rechecks the account/session, locks the account and active session rows, and compares the latest-flow marker and identity revision. A late provider response cannot recreate a disconnected identity or overwrite a concurrent edit. The existing manual link is upgraded in place, preserving visibility; a new link defaults to PRIVATE. Only this successful exchange sets `OAUTH`, `CONNECTED`, and `PROVIDER_CONNECTED`. Manual APIs cannot supply those fields. Visibility changes preserve trust; connected identity values require disconnect first.

The handwritten migration `20261107100000_orcid_oauth_identity` adds a partial unique index on provider-connected ORCID identifiers and requires a connected identifier. Existing per-user ORCID uniqueness and provider-connection checks are retained. Multiple unverified claims do not reserve an identifier. Concurrent verified ownership claims are resolved by the database constraint; a duplicate reports a conflict without revealing the other account. Pre-existing conflicting OAuth ownership causes migration failure for explicit review, not silent reassignment.

Audit actions record start, success, cancellation, failure and disconnect with safe actor/identity/environment metadata. They contain no code, state, tokens, secret, provider body or academic assertions. Existing audit retention policy applies.

Disconnect removes the LumiGap ownership association and releases the unique identifier. This linking-only integration stores no token to revoke remotely. Users can additionally remove LumiGap from their ORCID trusted organizations. Disconnect is not a request to delete the ORCID record.

## Academic verification boundary

ORCID proves account ownership at connection time. It does not verify lecturer status, employment, affiliation, research skills, publication authorship by name, or mentoring quality. No role, affiliation, verification evidence, capability or mentor relationship is changed. Existing lecturer verification and mutual-consent gates remain authoritative.

## Verification and delivery

The isolated runner `apps/backend/scripts/test-academic-identity-matching.mjs --env-file <local-env-file>` derives local PostgreSQL database `lumigap_identity_matching_test` and Redis database 14. It applies forward migrations only to that database. It uses synthetic clients and mocked ORCID responses, not real ORCID credentials. No app database was migrated.

Executed coverage includes provider success/denial/failure, malformed identifiers/scopes/token metadata, bounded responses, missing credentials, sandbox/production endpoints, manual upgrade, privacy, actor/session binding, expiration, replay, superseded flows, duplicate ownership races, disconnect/late callbacks, session revocation, authenticated routes and forged-field rejection. Frontend covers availability, manual-link upgrade, start failures, callback success/error/cancellation, StrictMode, tab/user/expiry checks, URL cleanup and safe provider destinations. Exact final totals are recorded with the companion lecturer-matching handoff.

ORCID files added: `orcid-oauth.service.ts`, `orcid-oauth-state.ts`, `orcid-oauth.routes.ts`, `dto/orcid-oauth.schema.ts`, `__tests__/orcid-oauth.persistence.test.ts` under backend academic-profiles; web `features/academic-profile/orcid-authorization.ts`, `pages/orcid-callback.tsx`, and `__tests__/orcid-callback.test.tsx`; the migration and this document. Existing identity service/schema/routes, environment validation, identity UI/API/hooks/tests, shared academic-profile types, API constants, app routes and EN/VI locales were integrated rather than replaced.

Remaining real-provider steps: obtain sandbox credentials, register the exact callback, apply reviewed migrations to a development/staging database, restart with the four environment values, then test real grant/denial, reconnect, cross-account duplicates, disconnect and browser session changes. Repeat with separate production credentials and HTTPS only after review. Automated mocks do not establish compatibility with a real registered ORCID client. No commit, push or deployment is included.

---

## End-to-End ORCID Public Record Integration (Phases 2–13)

Extended on 28 November 2026 to turn ORCID into a reusable scholarly identity and research evidence integration while strictly complying with the **ORCID Public API Terms of Service** (non-commercial academic use, `/authenticate` + `/read-public` only, no Member API scopes, no fake write-back).

### Additional APIs (`/api/v1/academic-profiles/me/orcid/...`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/me/orcid/sync-status` | Returns connection state, last sync/attempt timestamps, and imported record counts. |
| GET | `/me/orcid/import-preview` | Fetches the user's public ORCID v3.0 record via backend `/read-public` client credentials, reconciles works by normalized DOI / external ID against LumiGap's `Paper` corpus (and bounded OpenAlex DOI lookup), and returns a short-lived server-bound preview token without mutating profile data. |
| POST | `/me/orcid/import` | Validates the preview token and active ORCID link, idempotently imports user-selected works, education, employment, keywords, websites, and conflict-safe biography into `orcid_imported_records` / `orcid_sync_states`. Never modifies verified affiliations or lecturer verification. |
| POST | `/me/orcid/refresh` | Controlled, rate-limited user-initiated refresh that updates previously imported items, flags withdrawn public ORCID items (`withdrawn_at`), respects user removal tombstones (`removed_by_user_at`), and never auto-publishes new records. |
| PATCH | `/me/orcid/records/:recordId` | Updates per-record visibility (`PRIVATE` / `REGISTERED_USERS` / `PUBLIC`). |
| DELETE | `/me/orcid/records/:recordId` | Marks an imported record as user-removed so future refreshes do not resurrect it. |
| DELETE | `/me/orcid` | Accepts optional `{ removeImportedRecords?: boolean }`; cancels pending flows/previews, marks sync state `DISCONNECTED`, stops derived public exposure, and optionally removes imported records while preserving edited text and sealed historical snapshots. |

### Downstream Integrations & Integrity Boundaries

1. **Mentor & Reviewer Discovery**: `batchLoadLecturerPublications` and `lecturerMatchEvidence` batch-load visible, non-sandbox, non-withdrawn `orcid_imported_records` (`WORK`), deduplicated strictly by `paperId`, normalized DOI, and normalized title against `PaperAuthor` and `AcademicFeaturedWork`. Zero outbound ORCID calls occur during search or rendering, and lecturers without ORCID are never penalized.
2. **Contribution Recognition**: `researchContributions` and `manuscriptContributionStatement` attach an optional authenticated ORCID reference when the contributor's ORCID link visibility allows it. ORCID never influences credit or authorship eligibility.
3. **Manuscript Attribution & LaTeX Export**: Authors with a connected ORCID can explicitly authorize sharing their authenticated ORCID on a manuscript snapshot (`orcidSharingConsent: true` during attribution decision or self-edit). Owners cannot forge authenticated ORCID consent for co-authors; manually typed ORCIDs are tagged `MANUAL`. CRediT statements (`text` and `latex`) include consented ORCID URIs cleanly without requiring extra LaTeX packages.
4. **Research Integrity Center**: Surfaces contextual `authorOrcidEvidence` (`AUTHENTICATED_SHARED`, `MANUALLY_DECLARED`, `CONNECTED_NOT_SHARED`, `NOT_CONNECTED`, `CHANGED_SINCE_SNAPSHOT`). Purely informational—never an integrity score, fraud accusation, or submission blocker.
5. **Anonymous Peer Review**: Anonymous review payloads never expose reviewer or author ORCID data.
6. **Flutter Mobile (`apps/flutter_mobile`)**: Mobile profile currently reads basic account metadata. Full native ORCID OAuth in Flutter requires registering a dedicated mobile redirect URI / custom scheme or Universal Link with ORCID and configuring `ASWebAuthenticationSession` / Chrome Custom Tabs; until registered, ORCID linking and import remain web-managed at `https://lumigap.io.vn/profile?tab=academic`.


## Conflict resolution and account recovery (30 November 2026)

A provider-confirmed duplicate returns `409 CONFLICT` with allowlisted `details.reason=ORCID_ALREADY_LINKED`, the authenticated ORCID iD/environment, and an opaque five-minute application proof. No holding-account name, email, user id, provider token or raw provider error is returned. Ordinary concurrent profile changes retain the ordinary retry path. Sandbox/production ownership mismatches are not eligible for automated recovery.

The callback now presents two localized paths: sign out and disconnect from the original account, or first try the existing password recovery flow and then submit ownership evidence for support review. Request status/history and old-account consent/dispute actions are available from **Profile → Academic → ORCID association support requests**. Administrators use `/admin/orcid-recovery`; this queue is independent of Lecturer verification.

One additive `orcid_recovery_requests` table is necessary because the repository has no account-security recovery case model. It retains PENDING, APPROVED, REJECTED, CANCELLED, EXPIRED and COMPLETED cases, optimistic versions and private ownership-verification references. A partial unique index prevents duplicate pending/approved requests from the same destination for an ORCID/environment. The existing authenticated-ORCID unique index remains authoritative and is not weakened.

Recovery requires an active verified destination account and session plus fresh ORCID OAuth. A request lasts seven days. The short-lived proof is stored only in Redis under a digest, bound to destination, session family, provider configuration/environment, latest OAuth flow, and both identity revisions. It is single-use. It is never a provider credential. The browser keeps it only in memory. New OAuth starts, disconnects, transfers and session revocation invalidate stale proof/flows.

Approval alone does not change ownership. It requires either explicit consent from the original authenticated account or an independent authorized administrator's review establishing ownership of the original LumiGap account. Admin approval requires a verification basis, positive ownership attestation and an auditable private reference; an administrator cannot review their own source/destination request. ORCID OAuth alone and user-supplied evidence alone never grant approval. Insufficient evidence must be rejected. Staff must actually perform the independent verification; the software cannot determine the truth of an off-platform support investigation.

Completion requires another OAuth proof issued after approval. The transaction locks accounts in deterministic order, revalidates both accounts/session, request version/status/expiry, approval, exact original association and fresh proof, invalidates both accounts' OAuth flows, disconnects synchronization/import previews, removes the original link and establishes a PRIVATE provider-connected destination link. Original imported records remain private on the original account; edited featured-work text remains stored for its owner but disconnected ORCID-derived mirrors are filtered from public/discovery/dossier output. Import/refresh rechecks the live identity under the account lock, including after network responses. The destination may import public ORCID records afresh.

Projects, Lecturer verification, capabilities, mentorships, reviews, contributions and sealed manuscript snapshots are never transferred. The external ORCID record is never deleted or changed. Removing authorization at ORCID does not release local ownership. Failed SQL operations roll back the association, case, audit and notification rows. A consumed Redis proof remains invalid on rollback, so the user must authenticate again before retrying.

Existing notifications, branded transactional mail and the notification worker outbox notify both stored account channels. Messages and private request views do not disclose the other account. The original account can dispute a pending/approved request; a completed transfer can also be reported, without automatically reversing ownership. Administrators investigate these reports separately; account merging and automatic reversal are intentionally out of scope.

New APIs below `/api/v1`:

| Method | Path | Purpose |
| --- | --- | --- |
| GET/POST | `/academic-profiles/me/orcid/recovery` | Own/involving cases; submit fresh proof and bounded ownership evidence. |
| GET | `/academic-profiles/me/orcid/recovery/:requestId` | Private party-scoped status and safe history. |
| POST | `/academic-profiles/me/orcid/recovery/:requestId/respond` | Explicit cancel, original-account consent or dispute. |
| POST | `/academic-profiles/me/orcid/recovery/:requestId/complete` | Approved, fresh-proof, idempotent transaction. |
| GET | `/admin/orcid-recovery` | Paginated authorized support queue. |
| POST | `/admin/orcid-recovery/:requestId/review` | Versioned independent ownership review. |

Apply `20261130000300_orcid_recovery` with the existing Prisma migrate-deploy command before running this feature. It has been verified only on local isolated `codex_mentorship_gap_import_test`; no application/production migration, commit, push or deployment was performed. No extra environment variables, OAuth scopes or provider credentials are required. Real-provider OAuth/SMTP remain staging acceptance steps; automated tests use synthetic provider responses and a mocked delivery transport.
