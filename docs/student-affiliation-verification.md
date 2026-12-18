# Open academic identity and optional institutional email

## Registration and routing

Registration accepts valid personal, FPT and other institutional emails. Password and existing Google ownership verification remain supported. Email ownership is independent of academic role, institutional affiliation and position verification.

Member routing: login/register → email ownership verification → academic onboarding → `/home`. Administrators retain their existing system workspace. FPT verification never gates core research tools. Core APIs check active account and verified primary email; existing object membership, visibility and assignment rules still apply.

## Three-step onboarding

1. Search active `Institution` records and select an institution, or use the controlled Other institution input. Choose Student, Researcher or Lecturer.
2. Student selects an existing `AcademicProgram` or enters a program/major, stored through the same model. Researcher and Lecturer provide current position. All declarations remain self-declared.
3. Select required Research Areas from existing paper field taxonomy and default academic fields. Research Interests are optional tags.

Drafts are stored in session storage per account, preserved on save failure and removed on completion. The API validates all required fields and institution/program membership. Retrying upserts the same profile and current affiliation. Existing biography, skills, identities and featured works are preserved. There are no onboarding document uploads, Campus requirement, Student ID requirement, or Internal/External choices.

API: `GET /api/v1/auth/academic-onboarding/options?q=&institutionId=`; `PATCH /api/v1/auth/me/academic-profile`.

## Separate identity dimensions

- `systemRole`: USER or ADMIN, never selected through academic onboarding.
- `academicRole`: STUDENT, RESEARCHER or LECTURER; editable in Profile/Settings.
- `Affiliation`: selected institution and current/primary state; self-declaration does not grant institution-specific privileges.
- Position verification: independently reviewed; selecting Lecturer does not verify employment.
- `ReviewerAssignment` and `MentorRelationship`: explicit relationships to individual artifacts/projects.
- Legacy participant scope is retained for compatibility and institution-specific contribution approval. It does not restrict core workflows or appear as an External User badge.

Core capabilities are recalculated from live ownership/account state, including old users without persisted project grants. Stale review/mentor grants are filtered against current Lecturer and position verification. Identity edits invalidate the relevant privileged verification; identical onboarding retries preserve valid verification.

## Optional institutional email

Approved institutional domains are centralized in `InstitutionDomain`. Settings → Security and the existing Lecturer verification form share institutional-email status, challenge and OTP verification APIs. Institutional email is optional for Students, Researchers and Lecturers. Its ownership is independent of the primary login email and does not prove current enrolment or employment.

Ordinary users do not submit Student ID, documents or manual affiliation requests. The legacy student/manual affiliation workflow is retired; historical requests and decisions remain subject to the existing private retention rules. Pending legacy requests are retired without automatically approving them. Admin action queues focus on explicitly requested Lecturer position verification.

Optional email APIs under `/api/v1/academic-profiles/me/institutional-email`: `GET /status`, `POST /challenge`, `POST /verify`, and `DELETE /`. Trusted emails may belong to a different institution from the selected profile institution; both facts remain distinct. Institutional aliases never become password-login or recovery aliases. Removal cannot delete a primary/account email and is restricted when supporting an active Lecturer verification.

Profile displays self-declared Education for Students, with verification details progressively disclosed and a canonical Settings management link. Public profiles omit private email addresses, documents and notes. Scoped badges identify only actual institutional email, affiliation or Lecturer position verification. ORCID is independent and optional.

## Google and mailbox provenance

The validated Google subject is the login identity. Gmail and a consistent Workspace hosted domain can establish current mailbox ownership. A third-party Google email without matching `hd` cannot do so from `email_verified` alone. New such accounts use restricted sessions and the existing direct-mail confirmation flow. Anonymous confirmation cannot activate an account pre-bound to a weak Google identity; the initiating Google session or independent password-reset recovery is required.

Unfamiliar Google subjects never silently attach by matching primary or secondary email. Existing users link Google explicitly in Settings after password confirmation; state, nonce, PKCE, initiating-browser cookies and a live session are checked. Provider email changes preserve the account ID and primary email.

Private mailbox proofs reuse `AcademicVerificationEvidence` (`MAILBOX_*`, SYSTEM source). Google proof is bound to the validated subject; direct email/OTP proof remains independent. Old timestamps are not retroactively labelled Google-authoritative. Legacy Google users keep ordinary research access; targeted direct email re-verification restores sensitive mailbox actions and existing valid Lecturer approval without repeating Admin approval. No schema migration is introduced for this provenance ledger.

## Private evidence and retention

Storage supports authenticated Cloudinary raw objects, private R2 or private local storage. Admin evidence downloads are authorized, audited, uncached and proxied; temporary URLs are not returned to public DTOs. MIME, size, PDF signature and owner key checks remain enforced. Self-review is blocked, conflicting decisions are serialized, and privilege fields cannot be submitted by the client.

`AFFILIATION_EVIDENCE_RETENTION_DAYS` defaults to 30 and is configurable. Final decisions and superseded requests expire; active requests remain available. Evidence cleanup runs at startup/hourly. Durable deletion intents cover interrupted uploads, account disable and raw SQL account deletion cascades. Private Student ID/note metadata is removed when its evidence retention expires. Review history and verification outcomes remain.

## Formal review and mentoring

All three academic roles use normal research, Forum, citation and collaboration workflows. Formal Academic Review requires active, email-verified Lecturer + independently verified Lecturer position + valid ReviewerAssignment + artifact access. Researcher and Student can give ordinary feedback but cannot perform formal Lecturer review, even with stale grants. Verified non-FPT Lecturers follow the same assignment rules. Mentorship acceptance requires the same Lecturer verification and an explicit requested relationship; account/role changes and relationship updates are rechecked transactionally.

One existing Home prioritizes role-relevant research tasks, assigned reviews, revisions and mentorship relationships; no role-specific applications are introduced.

## Migration and verification

`20261007000200_open_academic_onboarding` backfills only missing valid academic roles, synchronizes ownership already verified by existing primary UserEmail records and revokes invalid old formal authority. It preserves profiles, affiliations, identities, programs, completion timestamps and review history. No existing columns are dropped and no email is inferred verified from its domain.

Tests use an isolated scratch PostgreSQL database and Redis. They cover open registration, non-FPT onboarding/projects, optional institutional email, retired legacy requests, evidence privacy, retention/deletion, role transitions, stale capability denial, assignment-bound review, provenance, secure Google linking, progressive UI, refresh/error recovery, language preference and routing. See [the unified identity audit](audits/2026-12-01-unified-auth-identity/README.md) for commands and verified coverage.

Existing Lecturer evidence requirements and retention policies continue to apply. This change does not introduce FEID or replace the existing ORCID OAuth, consent or recovery workflows.
