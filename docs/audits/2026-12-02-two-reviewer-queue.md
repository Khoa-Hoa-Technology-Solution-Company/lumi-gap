# Two-reviewer queue correction

## Cause and local correction

LumiGap2 had two eligible reviewers, but its saved project policy and the second round of DOI `10.1111/hir.12295` both explicitly used `SIMPLE / 1 reviewer`. The queue correctly displayed the frozen round's one slot. Adding a member does not silently rewrite an existing research protocol.

At the user's request, the local project was changed to `INDEPENDENT / 2 reviewers` through the existing `screeningService.configure` operation. The unclaimed, unsubmitted second round was replaced through the existing `start` operation. Round 3 now has two empty slots. The old round remains in history.

Application-service verification confirmed that both eligible members can claim round 3, both see it in their queues, and its actual assignment/submission counts are 0/2 and 0/2. No live account was automatically assigned a slot. The two historical reviews, two final decisions and other existing rounds remained unchanged.

## UI changes

- Queue cards identify single or independent assessment explicitly.
- Single-reviewer queues describe their actual one-review policy.
- Teams whose saved policy is still single-reviewer receive an explanation; authorized owners can open the existing workflow configuration screen.
- `Review now` is translated into Vietnamese.

No database model, migration, review assignment mechanism or claim policy was added.

## Verification

- Four focused PostgreSQL integration tests passed: two-person upgrade/history preservation, concurrent final-slot claims, preventing duplicate slots for one person and idempotent retries. Twenty-nine unrelated cases were filtered out in this focused run.
- Fourteen queue UI tests passed, including correct single-review counts and sequential acquisition of the two independent slots.
- The broader opt-in legacy screening-slots suite also exposed 15 existing assertions against superseded policies, including automatic claim expiry, adjudication outcomes and workflow version 10. These remain outside this change; the complete legacy suite is not green.
- Web/backend typechecks and scoped frontend/backend lint passed.

Local configuration was updated; no commit, push or deployment was performed.
