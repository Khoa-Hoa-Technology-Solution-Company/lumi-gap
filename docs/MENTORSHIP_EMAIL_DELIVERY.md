# Mentorship email delivery

The email switch in Mentor Workspace saves the authenticated user's existing
`AcademicProfile.mentorshipEmailEnabled` preference. It is independent of whether
the lecturer accepts new teams. Turning it on does not replay old notifications
or send a confirmation email.

New invitations, lecturer offers, acceptance/decline decisions, clarification
requests, and mentorship termination use the existing transactional Notification
outbox, BullMQ notification worker, and SMTP mail service. Cancellation, expiry,
internal mentor suggestions, and position-allocation notices remain in-app only.

The worker checks the recipient's active account, verified primary email, and
current preference immediately before delivery. Withdrawn, expired, or already
processed invitations are skipped. Competing workers must claim the same pending
notification before sending. Definite SMTP failures can retry; an uncertain
delivery is retained as `UNCERTAIN` to avoid automatic duplicate email.

## Local setup

Configure the existing root `.env`, never a tracked secret file:

```dotenv
EMAIL_DELIVERY_MODE=smtp
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
BREVO_SMTP_LOGIN=<Login from Brevo SMTP tab>
BREVO_SMTP_KEY=<new private SMTP key>
MAIL_FROM=lienhe@lumigap.io.vn
MAIL_FROM_NAME=LumiGap
```

LumiGap uses Node.js/Nodemailer, not Spring Mail. All three mail paths (auth and
notifications, institutional OTP, project invitations) share the transport and
sender configuration. Port 587 requires STARTTLS even in local development;
certificate verification remains enabled. Connection, greeting and socket timeouts
are 5 seconds. Port 465 uses implicit TLS with `SMTP_SECURE=true`.

`BREVO_SMTP_LOGIN` is the relay login; it is separate from the public sender.
`BREVO_SMTP_KEY` must be an SMTP key, not a REST API key. Verify the sender/domain
in Brevo before sending, and rotate any key disclosed in chat or logs.
`MAIL_FROM` defaults to `lienhe@lumigap.io.vn` and `MAIL_FROM_NAME` to `LumiGap`.
Legacy `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` remain supported when their new
counterparts are absent; the new variables take precedence. No email uses the
relay login as its sender.

Restart the backend and notification worker after changing
environment values (recreate containers when using Compose). The lightweight local launcher must include the
`notifications` worker. The recipient needs an actual mailbox, not a demo
`@lumigap.test` address.

The preferences API returns only the signed-in user's delivery readiness and
recipient address, never SMTP credentials. Settings show when email is off, when
SMTP is unconfigured, or when the account uses a reserved test domain. `READY`
means SMTP is configured; it is not an inbox-delivery receipt.

## Verification

1. Sign in with an active verified lecturer account using a real email address.
2. Enable email notifications; reload and confirm the preference persists.
3. Send a new mentorship invitation from an eligible project owner. The lecturer
   should receive the existing invitation email and open the exact invitation.
4. Accept or decline. Opted-in project recipients receive the decision email.
5. Turn email off and repeat with a new event. In-app notifications remain;
   the email is skipped, including if the preference changed while queued.
6. Check Notification `emailStatus` and `emailSentAt`. `SENT` means SMTP accepted
   the message. Check the actual recipient Inbox/Spam to confirm final receipt.

Targeted automated tests:

- Backend: `src/modules/projects/__tests__/mentorship-mail.service.test.ts`
- Web: `src/features/projects/__tests__/mentoring-preferences.test.tsx`
- Existing PostgreSQL workflow suite:
  `src/modules/projects/__tests__/mentorship-workflow.persistence.test.ts`

Use only an isolated test database for the PostgreSQL suite. Unit tests mock mail
delivery and do not send email to real people.
