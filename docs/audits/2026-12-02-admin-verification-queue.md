# Admin verification queue: supplemented revisions

The default ALL queue and its status counts included superseded requests. The NEEDS_MORE_INFORMATION filter alone excluded them, making two revisions of one Lecturer application look like separate current applications.

`listVerificationRequests` now applies `supersededAt: null` in the common database predicate before fetching, pagination, totals and grouped status counts. No records or documents were deleted. Request history and direct historical detail lookup remain available.

Local read-only verification of `mentor.security@lumigap.test` found two linked revisions, with the older revision already superseded. After the fix, the service returns one queue entry, total 1 and history length 2. The current revision was NEEDS_MORE_INFORMATION at verification time.

Validation:

- PostgreSQL: 6 focused tests passed, including supplemental revisions, counts, pagination, historical detail lookup and the four admin authorization/mentor lifecycle cases.
- Admin UI regression: 9 tests passed.
- Backend TypeScript check and scoped ESLint: passed.
- A broader initial integration run exposed an existing notification test expecting no `notificationService.dispatch` call; the current submission service dispatches the durable notification. This separate expectation was left unchanged. The newly added test's initial fixture validation errors were corrected before the final focused run.
- Native browser verification was blocked by the computer-use tool because it could not reliably determine Chrome's current URL. No visual browser verification is claimed.

No application database mutations, commits, pushes or deployments were performed for this fix. Integration fixtures use an isolated local `_test` database.
