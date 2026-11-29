# Local QA dataset

Run from the checkout used by your local launcher:

```powershell
pnpm --filter backend db:seed:local-qa
```

Requires the configured local PostgreSQL database, generated Prisma client and compatible migrations. The script refuses production and non-loopback databases. It does not migrate or reset the database, call AI providers, send mail or create OAuth credentials.

The seed composes the lecturer workspace, mentor work queue and mentorship history fixtures, plus a dedicated admin and two onboarding/email-verification edge cases. It uses deterministic IDs and reserved `.test` email domains. Existing passwords, profile edits and mentorship/review decisions are preserved on reruns.

Outputs are under `apps/backend/.cache/local-qa/` (ignored by Git):

- `accounts.md`: local password, account roles, suggested scenarios and project links.
- `credentials.json`: randomly generated password saved before inserting accounts.
- `catalogue.json`: account/project catalogue and fixture counts, without password hashes or tokens.
- `last-error.json`: private diagnostic on failure; query errors may contain sensitive arguments.

Keep this folder private. An existing account whose password differs is marked accordingly in the catalogue; the seed never resets it. Retain `credentials.json` to reuse the same password for newly added fixtures after an interrupted run.

Useful accounts:

| Account | Scenario |
|---|---|
| `lw.student.ai@lumigap.test` | Student project owner, mentorship, contributions and revised submission |
| `lw.mentor.lead@lumigap.test` | Verified lecturer, incoming invitations and rubric review round 2 |
| `lecturer.queue@lumigap-workqueue.test` | Work queue pagination, overdue/blocked/completed tasks and multi-round reviews |
| `history.mentor@lumigap-history.test` | Accepted/declined/expired invitations, repeated mentoring episodes and revoked access |
| `lw.student.cyber@lumigap.test` | Researcher account and cybersecurity project |
| `lw.student.private@lumigap.test` | Private academic profile |
| `lw.mentor.outsider@lumigap.test` | Mentor outside private projects |
| `qa.admin@lumigap.test` | System administration |
| `qa.unverified@lumigap.test` | Unverified email and unfinished onboarding |
| `qa.onboarding@lumigap.test` | Verified email with unfinished onboarding |

Other fixtures include available/unavailable mentors, pending/unverified lecturer roles, sparse and complete project dossiers, open/closed mentor discovery and completed/archived projects. Academic identities and credentials are synthetic; they do not establish real institutional or ORCID verification.
