# Mentor Recommendation Phase 1

## 1. Summary of changes

Implemented deterministic, explainable academic relevance for Project Support Find. Project-specific suggestions now use canonical taxonomy evidence, global candidate retrieval before pagination, and a rule-only explanation dialog. Manual search, project creation, invitations, relationship creation, and existing AI assessment callsites remain in place.

## 2. Final implemented business rules

- **DIRECTLY_RELATED:** an exact active topic ID from the project matches an expertise declaration or a visible, identity-linked publication's structured `PaperTopic.topicId`.
- **CLOSELY_RELATED:** the project and lecturer share an exact canonical subfield, or a project topic is a child of a lecturer-declared subfield. Sibling topics and shared domains do not qualify.
- **SAME_FIELD:** a canonical field matches the project's primary or related field. Valid taxonomy ancestors can supply the field; primary and related matches remain distinct.
- **INSUFFICIENT_EVIDENCE:** no supported match. This class stays out of automatic suggestions and remains available to manual search for lecturers who pass the existing searchable-profile policy.
- Names and explicit aliases resolve only when they identify one active node at the permitted taxonomy level. Ambiguous or custom terms are not guessed. Broad project field labels cannot create topic matches.
- Privacy projection occurs in SQL before matching. The new publication path reads only active paper rows, structured topic IDs, and verified identity attribution; it does not load publication titles, abstracts, full text, embeddings, or counts.
- Automatic suggestions require the existing searchable/verified/support-enabled eligibility conditions plus current capacity, relationship, pending-request, and cooldown checks. Existing action-time checks remain authoritative.
- Ordering is lexicographic: relevance class; primary before related field inside `SAME_FIELD`; identity-linked supporting publication inside `DIRECTLY_RELATED`; distinct matched topic IDs; comparable remaining slots; then SHA-256 of `projectId:lecturerId` with lecturer ID as collision fallback. A nullable capacity value disables slot ordering for its whole tied cohort.

## 3. Modified files and reasons

- `apps/backend/src/modules/projects/mentor-academic-relevance.ts` — pure ordinal classification and deterministic ranking.
- `apps/backend/src/modules/projects/mentorship-discovery.service.ts` — privacy-first taxonomy resolution, eligibility projection, full project candidate retrieval, global ranking and post-ranking pagination. Project Support no longer invokes the weighted evaluator.
- `apps/backend/src/modules/projects/mentor-recommendation.engine.ts` — added a narrow, batched structured-topic lookup for trusted publication matches; legacy loader behavior remains the default for other callsites.
- `packages/shared-types/src/mentor-recommendation.ts`, `packages/shared-types/src/project.ts` — additive `academicRelevance` DTO contract with reason codes, matched taxonomy nodes, evidence sources, and suggestion eligibility; no score or legacy tier mapping.
- `apps/web/src/pages/academics/academic-support.tsx` — kept manual search first, added owner-authorized taxonomy editing with the existing versioned project update hook, and grouped automatic results into Suggested and Same field.
- `apps/web/src/features/projects/components/mentor-candidate-card.tsx` — displays concise taxonomy rationale and marks support areas as lecturer-declared for the new flow.
- `apps/web/src/features/projects/components/mentor-match-evidence-dialog.tsx` — shows local rule evidence for the new DTO without calling the legacy evidence or AI endpoints; legacy callers keep the existing dialog.
- `apps/backend/src/modules/projects/__tests__/mentor-academic-relevance.test.ts`, `apps/backend/src/modules/projects/__tests__/mentor-discovery.persistence.test.ts`, `apps/web/src/features/projects/__tests__/mentor-recommendation.test.tsx` — unit, persistence, pagination-contract, and UI regression coverage.

## 4. Before/after recommendation flow

**Before:** project-specific Find fetched a fixed top-120 head pool, used legacy weighted recommendation signals derived from project needs, methods, support, and other dimensions, then appended a SQL-paginated tail.

**After:** project-specific Find retrieves the full SQL-eligible candidate set in one repeatable-read count/row snapshot, projects visible profile fields before matching, batches exact linked-publication topic lookups, classifies and sorts all candidates, then slices pages. Automatic mode returns eligible Level 1–3 matches; manual search retains eligible Level 0 results. Create Project Step 1 and Step 2 were not changed.

## 5. API and shared DTO changes

Added optional `AvailableMentor.academicRelevance` with `relevanceClass`, `reasonCodes`, `matchedTopics` and their provenance sources, `matchedSubfields`, `matchedFields` with primary/related match type, and `eligibleForSuggestion`. The existing endpoint and unrelated legacy evidence/assessment contracts remain available.

## 6. Database changes

No schema or migration changes. Runtime matching reads existing `ResearchTopic`, profile, identity-link, paper-author, paper, and `PaperTopic` data. Project topic edits use the existing authorized `PUT /projects/:id` update with `expectedVersion`; `mentorshipClassification` is not overwritten.

## 7. Test commands and actual results

- `node_modules/.bin/tsc.cmd -p packages/shared-types/tsconfig.json` — passed.
- `node_modules/.bin/tsc.cmd -p apps/backend/tsconfig.json --noEmit` — passed.
- `node_modules/.bin/tsc.cmd -p apps/web/tsconfig.app.json --noEmit` — passed.
- From `apps/backend`: `..\..\node_modules\.bin\vitest.cmd run --config vitest.config.ts src/modules/projects/__tests__/mentor-academic-relevance.test.ts` — **8 passed**.
- From `apps/web`: `..\..\node_modules\.bin\vitest.cmd run --config vitest.config.ts src/features/projects/__tests__/mentor-recommendation.test.tsx` — **42 passed**.
- From `apps/backend`: `..\..\node_modules\.bin\vitest.cmd run --config vitest.config.ts src/modules/projects/__tests__/mentor-discovery.persistence.test.ts` — file compiled, but **7 tests skipped** because `DATABASE_URL` and the isolated mentor discovery test database were unavailable. Persistence, privacy, alias ambiguity, and database-backed pagination are therefore not runtime-verified here.
- `git diff --check -- <changed files>` — passed.
- `pnpm --filter backend exec tsc --noEmit` could not start because pnpm attempted to create a toolchain symlink and Windows returned `EPERM`; the repository-local TypeScript compiler commands above succeeded.

## 8. Screenshots

No screenshot captured. Vite was started on `127.0.0.1:8080`, but the available browser context timed out connecting to that local address, so the Support page could not be inspected. Desktop/mobile and light/dark visual acceptance remain unverified.

## 9. Performance and pagination findings

The top-120 cap is removed from project Support. All SQL-filtered candidates are loaded before recommendation sorting and pagination; exact publication-topic candidates are retrieved by a batched indexed-ID query and do not depend on the normal per-lecturer publication bucket. Count and candidate rows share a repeatable-read transaction. No database performance benchmark was possible without the isolated PostgreSQL test environment.

## 10. Remaining limitations

- Candidate sorting currently holds the complete eligible result set in application memory; volume and latency need measurement against the isolated database.
- Exact matching requires active taxonomy nodes and unique canonical names or aliases. Custom or ambiguous terms need manual search or a taxonomy selection.
- Database-backed privacy and publication visibility tests were added but not executed in this environment.
- UI behavior was typechecked and component-tested, but not visually checked at desktop/mobile breakpoints or in both themes.

## 11. Deferred Phase 2 functionality

No AI topic extraction, extraction persistence, context hashes, AI suggestion state, generation lifecycle, embeddings, new models, or migrations were added. Existing AI assessment remains available to its legacy callsites.

## 12. Regression risks

- Large candidate populations could increase query time and application memory use until measured.
- Taxonomy name/alias ambiguity intentionally reduces automatic matches; labels that do not resolve uniquely fall back to lower supported evidence or manual discovery.
- The persistence suite must be run with the isolated mentor discovery PostgreSQL database before release to verify privacy noninterference, linked-publication retrieval, action eligibility, and global page continuity.
- Invitation, acceptance, capacity, scope, and access services were not changed; their runtime regression suite also remains unverified in this environment.
