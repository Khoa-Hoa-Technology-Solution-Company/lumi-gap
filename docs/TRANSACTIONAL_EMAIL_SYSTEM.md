# LumiGap Transactional Email System — Catalog, Policy & Production Runbook

## 1. Shared Architecture

All LumiGap backend outbound emails flow through a single centralized infrastructure:

- **Canonical URL builder**: `apps/backend/src/infrastructure/mail/email-url.ts` (`PUBLIC_WEB_ORIGIN`, validated against HTTPS in production, rejecting credentials, localhost, and non-root paths such as `/home`).
- **Shared branded renderer & pooled transport**: `apps/backend/src/infrastructure/mail/transactional-mail.ts` (`renderTransactionalEmail`, `sendTransactionalMail`, `classifySmtpFailure`, `sanitizeHeaderValue`, `sanitizeRecipientAddress`).
- **Official inline CID logo**: `apps/backend/src/modules/auth/assets/lumigap-logo.png`, copied into `dist/modules/auth/assets/` by `apps/backend/scripts/copy-auth-mail-assets.mjs` during `pnpm --filter backend build`, and automatically attached (`cid:lumigap-logo`, `image/png`, `inline`) whenever HTML references `cid:lumigap-logo`.
- **SMTP configuration**: `apps/backend/src/infrastructure/smtp-config.ts` + `apps/backend/src/config/mail-environment.ts` (supports Brevo relay separation `BREVO_SMTP_LOGIN`/`BREVO_SMTP_KEY` + public `MAIL_FROM`/`MAIL_FROM_NAME` + optional `MAIL_REPLY_TO`).
- **Durable outbox & worker**: Prisma `Notification` table (`emailStatus`: `PENDING`, `SENDING`, `SENT`, `SKIPPED`, `FAILED`, `UNCERTAIN`) processed by `apps/backend/src/workers/notification.worker.ts` on BullMQ.

## 2. Event-to-Channel Policy & Email Catalog

| Category | Event | Channel Policy | Preference Override | Recipient | Locale Source | CTA Route | Delivery Path |
|---|---|---|---|---|---|---|---|
| Security | Account email verification | Mandatory email | Cannot disable | Registering / unverified user | Request `locale` -> `vi` | `/verify-email?token=...` | Direct (`authMailService`) |
| Account | Welcome email | One-time post-activation email | Idempotent (`welcomeEmailSentAt`) | Newly verified primary account | Request `locale` -> `vi` | `/onboarding/academic-profile` | Direct (`authMailService`) |
| Security | Password reset | Mandatory email | Cannot disable | Active user account | Profile `notificationLocale` -> request `locale` / `Accept-Language` -> `vi` | `/reset-password?token=...` | Direct (`authMailService`) |
| Security | Institutional email OTP | Mandatory email | Cannot disable | Authenticated user verifying institutional email | Profile `notificationLocale` -> `vi` | In-app code entry (no link needed) | Direct (`academicEmailDelivery`) |
| Security | Copyright claim verification | Mandatory email | Cannot disable | External/public claimant | `vi` (default) / caller `locale` | `/copyright/verify?token=...&claim=...` | Direct (`authMailService`) |
| Account decision | Affiliation verification (`SUBMITTED`, `RESUBMITTED`, `MORE_INFO_REQUIRED`, `APPROVED`, `REJECTED`, `REVOKED`) | Account decision email + in-app | Essential account decision | Applicant | Profile `notificationLocale` -> `vi` | `/settings/academic` | Direct (`authMailService`) |
| Account decision | Lecturer verification (`SUBMITTED`, `SUPPLEMENTED`, `MORE_INFO_REQUIRED`, `APPROVED`, `REJECTED`, `REVOKED`) | Account decision email + in-app | Essential account decision | Lecturer applicant | Profile `notificationLocale` -> `en`/`vi` | `/settings/verification/lecturer?requestId=...` | Outbox + `worker:notifications` |
| Collaboration | Project invitation | Transactional invitation email + in-app | Essential invite | Existing or external invitee | Invitee profile `notificationLocale` (if existing account) -> `vi` | `/invitations/:token` | Encrypted outbox + `worker:notifications` |
| Academic (Optional) | Mentorship (`REQUEST_RECEIVED`, `OFFER_RECEIVED`, `REQUEST_ACCEPTED`, `OFFER_ACCEPTED`, `REQUEST_DECLINED`, `OFFER_DECLINED`, `INFO_REQUESTED`, `TERMS_CHANGED`, `ENDED`) | Optional email + in-app | `AcademicProfile.mentorshipEmailEnabled` | Verified lecturer / project team | Profile `notificationLocale` | `/academic-support?view=...` or `/projects/:id?tab=support` | Outbox + `worker:notifications` |
| Academic (Optional) | Academic review & mentor feedback (`REVIEW_REQUESTED`, `MENTOR_FEEDBACK_REQUESTED`, `REVIEW_REQUEST_ACCEPTED`, `REVIEW_REQUEST_DECLINED`, `REVIEW_SUBMITTED`, `REVISION_REQUESTED`, `REVISION_RESUBMITTED`) | Optional email + in-app | `AcademicProfile.mentorshipEmailEnabled` | Assigned reviewer / requester / active team | Profile `notificationLocale` | `/review-requests/:requestId` | Outbox + `worker:notifications` |
| Academic (Optional) | Research contributions (`ATTRIBUTED`, `CORRECTED`, `SUBMITTED`, `CONFIRMED`, `DISPUTED`, `EVALUATION_*`, active `ALLOCATION_*`) | Optional email + in-app | `AcademicProfile.mentorshipEmailEnabled` | Authorized active project members / mentors | Profile `notificationLocale` | `/projects/:id/contribution-review` or `/projects/:id/allocation` | Outbox + `worker:notifications` |
| In-app only | Mentorship internal suggestions, cancellations, expiry, position-filled; review cancellations, template swaps, per-item verification; ordinary edits, chat messages, comments, AI jobs | In-app only (`emailStatus: SKIPPED` or null) | N/A | Project members / admins | UI locale | In-app | In-app notification |

### Legacy / Separate Subsystem Boundaries

- **`authMailService.sendAcademicVerificationStatus`**: Legacy helper (0 active callers); retained for backward compatibility and routed through the shared branded renderer.
- **`apps/ai-reviewer/app/storage_mail.py`**: Standalone Python FastAPI storage-subscription mailer (`Liêm Research Paper`, SQLite `storage_email_outbox`, `/?view=storage`). It is **not** wired to LumiGap's PostgreSQL user store or web router (`apps/web/src/routes/app-routes.tsx`). Keep its deployment boundary isolated unless that standalone storage billing feature is explicitly integrated into LumiGap.

## 3. Domain Migration Behavior

- All new outbound emails generate links exclusively from `PUBLIC_WEB_ORIGIN` (e.g., `https://lumigap.io.vn`).
- Previously delivered emails pointing to older domains remain valid only while the reverse proxy (Caddy/Nginx) serves a 301/308 redirect preserving path and query parameters (`token`, `requestId`, `claim`) to `https://lumigap.io.vn`, and only while the underlying token has not expired or been consumed.

## 4. Production Deployment Prerequisites

Configure in private production `.env` (never commit secrets):

```dotenv
NODE_ENV=production
PUBLIC_WEB_ORIGIN=https://lumigap.io.vn
CORS_ORIGIN=https://lumigap.io.vn
EMAIL_DELIVERY_MODE=smtp
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
BREVO_SMTP_LOGIN=<provider-smtp-login>
BREVO_SMTP_KEY=<provider-smtp-key>
MAIL_FROM=<authorized-sender@lumigap.io.vn>
MAIL_FROM_NAME=LumiGap
# Optional monitored support address:
MAIL_REPLY_TO=
ACADEMIC_EMAIL_OTP_SECRET=<random-secret-min-32-chars>
```

Before enabling real production delivery:

1. **Validate environment**: Run `pnpm --filter backend env:validate:production` against the production env file.
2. **Verify logo asset in build/image**: Confirm `apps/backend/dist/modules/auth/assets/lumigap-logo.png` exists after `pnpm --filter backend build` and inside the `lumigap-backend` Docker image.
3. **Run notification worker + Redis**: Ensure `worker-notifications` is running with healthy Redis connectivity (`pnpm --filter backend workers:verify:heartbeats`).
4. **Configure DNS records from your actual email provider** (do not invent record values):
   - **SPF** TXT record authorizing your SMTP relay on the `MAIL_FROM` domain.
   - **DKIM** CNAME/TXT records generated by your SMTP provider (e.g., Brevo domain authentication).
   - **DMARC** TXT record (`_dmarc.lumigap.io.vn`) with reporting (`rua`) and an agreed enforcement policy (`p=none` during initial verification, progressing to `p=quarantine` / `p=reject`).
5. **Monitoring & Recovery**:
   - Monitor Pino structured events `mail.*.smtp_accepted` and `mail.*.smtp_error` (zero raw tokens or recipient emails are logged).
   - Inspect `notifications` rows with `email_status IN ('FAILED', 'UNCERTAIN')`. `FAILED` indicates permanent `5xx`/`EAUTH` rejection (fix sender/recipient config before manual requeue); `UNCERTAIN` indicates post-DATA/socket ambiguity (verify relay logs before deciding whether to resend to prevent duplicate mail).

## 5. Developer Email Previews

Generate synthetic VI + EN HTML and plain-text previews locally:

```bash
pnpm --filter backend mail:preview
```

Outputs are written to `docs/email-previews/index.html` using fake tokens and synthetic fixtures only. Never mount this directory on a public web route.
