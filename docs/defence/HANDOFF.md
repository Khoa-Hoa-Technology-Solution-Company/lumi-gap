# HANDOFF — Defence deck (paused 07/12/2026)

## Request
New defence deck in docs/defence/, 3 stages with 3 stop points (see the pasted prompt): Stage 1 WORKFLOWS.md, Stage 2 SLIDE_PLAN.md, Stage 3 design directions → DESIGN.md → LumiGap_Defence.pptx.

## Done
- Stage 1: `WORKFLOWS.md` written and sent (stop point 1). 17 production screenshots in `screens/` (read-only walk-through, account with ADMIN role).
- Nothing committed. Commits go only to branch docs/review2-cleanup, author HoangNDxFPT, no co-author trailer.

## Open at pause
- User asked to grant permissions to two existing users: hoangnguyenduc674@gmail.com and hoangndse181655@fpt.edu.vn.
- Measured on main 6bc02862: the admin API has no capability-grant route (`admin/admin.routes.ts`; UpdateUser takes only fullName and institution).
  - Lecturer capabilities (REVIEW_ARTIFACT, STRUCTURED_REVIEW, MENTOR_PROJECT) come only from `policyCapabilities()` when the account has a verified e-mail, academic role LECTURER and an admin-approved position (`identity/identity-foundation.rules.ts:63`). Path: the user submits 1–6 PDFs at /settings/verification/lecturer, then an admin approves at /admin/academic-verifications.
  - GAP_VALIDATION is not granted by any code path; it needs a manual `user_capabilities` row (source other than SYSTEM_POLICY_V1) inserted by the team lead.
- Next step was: look up both users read-only on /admin/users (search box) to see their academic role, e-mail and position status, then tell the user which part the UI can do.

## Still waiting on the user
- Q-A: keep 4 core workflows (demo WF-01..03) or reduce to 3.
- Q-B: demo WF-02 steps 1–5 only, or get GAP_VALIDATION granted first.
- Q-C: lecturer and student-author screens for WF-03/WF-04.
- Q-D: location of attachment.txt.
