# LumiGap — Simplify Mentor Recommendation with Explainable Rule-Based Matching

> **Scope:** Technical design and implementation plan only. This document does not change application code, API behavior, Prisma schema, or existing recommendation features.
>
> **Evidence labels:** **VERIFIED CURRENT IMPLEMENTATION** means traced to source/runtime callsites; **STATIC ANALYSIS** means repository inspection only; **PROPOSED DESIGN** is a future behavior; **EXECUTED TEST RESULT** reports a command run for this audit; **NOT VERIFIED** means the available source does not establish the claim; **OPEN QUESTION** requires product or domain confirmation.

**Audit snapshot:** 2026-12-10, branch `fix/mentor-review-section-pdf`, commit `e41f5a124eb52f4950ff426da6b3975e8cbedd30`. The checkout already contained a large set of modified tracked files; findings describe the inspected worktree, not a clean-HEAD reconstruction. The previously referenced `docs/audit/mentor-recommendation-current-state.md` is absent because it was deleted at the user's request. This design therefore traces repository source directly and does not rely on that report.

## 1. Current Implementation Summary

### 1.1 Creation and discovery are already separate flows

**VERIFIED CURRENT IMPLEMENTATION**

- The project creation form has a preliminary lecturer lookup in step 2. It calls the generic academic support search with a short page size, and keeps the selected lecturer in a local draft/session state. On creation, it redirects to Project Support with an `inviteMentor` query parameter; it does not create a mentor relationship or grant project access. See [create-project-form.tsx#L246-L269](../../apps/web/src/features/projects/components/create-project-form.tsx#L246-L269) and [create-project-form.tsx#L343-L413](../../apps/web/src/features/projects/components/create-project-form.tsx#L343-L413).
- Project creation already accepts title, idea/description, primary field, optional related areas, keywords and optional research classification. The backend stores these fields and creates a basic research plan without requiring the student to run research-needs analysis first. See [project.controller.ts#L17-L38](../../apps/backend/src/modules/projects/project.controller.ts#L17-L38) and [project.service.ts#L349-L391](../../apps/backend/src/modules/projects/project.service.ts#L349-L391).
- The Support workspace mounts a project-specific panel after a project exists. Its Find flow calls the project-specific `GET /projects/:id/available-mentors`; it is distinct from the generic pre-creation search. See [project-detail.tsx#L301-L306](../../apps/web/src/pages/projects/project-detail.tsx#L301-L306), [academic-support.tsx#L1458-L1459](../../apps/web/src/pages/academics/academic-support.tsx#L1458-L1459), and [project.routes.ts#L408-L421](../../apps/backend/src/modules/projects/project.routes.ts#L408-L421).
- Research-needs analysis and evidence explanations have separate routes. They are optional flows and do not gate the ordinary Support Find list. See [project.routes.ts#L403-L415](../../apps/backend/src/modules/projects/project.routes.ts#L403-L415).

**DESIGN IMPLICATION:** Keep the creation lookup simple. Apply project-specific matching only in Support after project creation. Keep a preselected lecturer as a draft choice and require the existing invitation flow before any relationship or access is created.

### 1.2 Current project-specific candidate selection and ranking

**VERIFIED CURRENT IMPLEMENTATION**

- `mentorshipDiscoveryService.mentors` uses configured mentorship terms when present; otherwise it builds query terms from the project field, search area, related areas and keywords. It reads `mentorshipClassification` before `researchClassification`. The latter fields have different purposes: project classification is the project record, while mentorship classification is an approved/shared discovery snapshot. See [mentorship-discovery.service.ts#L46-L63](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L46-L63) and [collaboration.prisma#L1-L38](../../apps/backend/prisma/collaboration.prisma#L1-L38).
- The candidate SQL applies account, role/position, visibility/search opt-in, trusted mailbox and support-enabled restrictions. In accepting mode it also checks capacity, same-project active/pending relationships and cooldown restrictions. Candidate ordering first places currently inviteable rows ahead, then uses capped profile field/topic/method/skill/keyword overlap counts and stable name/id ordering. See [mentorship-discovery.service.ts#L93-L143](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L93-L143) and [mentorship-discovery.service.ts#L168-L178](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L168-L178).
- For a project-specific search, the service loads only the first 120 rows from that SQL ordering into the current hybrid rerank head. It evaluates and sorts that head, while later pages can contain the un-reranked SQL tail. Thus the current list is **not** a global relevance order, and publication-only candidates can be missed before publication evidence is loaded. See [mentorship-discovery.service.ts#L43-L43](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L43-L43), [mentorship-discovery.service.ts#L180-L203](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L180-L203), and [mentorship-discovery.service.ts#L365-L385](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L365-L385).
- The engine computes weighted dimensions for taxonomy/topic, publication evidence, declared support, methodology and research stage, then applies score thresholds to legacy tiers. Current configuration includes topic weight 0.30, publication weight 0.25, support weight 0.20 and thresholds. See [mentor-recommendation.config.ts#L1-L64](../../apps/backend/src/modules/projects/mentor-recommendation.config.ts#L1-L64), [mentor-recommendation.engine.ts#L571-L671](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L571-L671), and [mentor-recommendation.engine.ts#L836-L867](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L836-L867).
- Publication evidence currently considers structured topic/keyword metadata and lexical evidence from titles, abstracts and authorized full-text excerpts. The engine assigns different attribution weights to linked identity, self-declared and uncertain publications. This is the current legacy behavior; it is not the proposed default matching rule. See [mentor-recommendation.engine.ts#L429-L556](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L429-L556).
- The ordinary lecturer-list call does not request embeddings from the publication batch loader. An embedding helper exists separately. Do not infer that the current list is semantically embedded or AI ranked merely because those helpers exist. See [mentor-recommendation.engine.ts#L998-L1000](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L998-L1000), [mentor-recommendation.engine.ts#L1200-L1200](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L1200-L1200), and [mentor-recommendation.engine.ts#L1397-L1407](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L1397-L1407).
- The candidate card consumes the legacy recommendation object and evidence fields; evidence dialog and assessment clients also have existing shared contracts. These callsites mean the old engine and types must not be deleted as part of a list-ordering change. See [mentor-candidate-card.tsx#L120-L180](../../apps/web/src/features/projects/components/mentor-candidate-card.tsx#L120-L180), [academic-support.api.ts#L55-L60](../../apps/web/src/features/projects/api/academic-support.api.ts#L55-L60), and [project.ts#L893-L911](../../packages/shared-types/src/project.ts#L893-L911).

**PROPOSED DESIGN:** Replace only project-list relevance classification and ordering with ordinal, explainable rules. Retain the eligibility checks, profile privacy projection, publication evidence display, evidence dialog, invitation lifecycle and any assessment paths still used elsewhere.

### 1.3 Eligibility is separate from relevance

**VERIFIED CURRENT IMPLEMENTATION**

- The recommendation engine exposes `evaluateLecturerEligibility`; the service query additionally constrains discoverability, verification and support settings. These are eligibility/access facts, not academic relevance. See [mentor-recommendation.engine.ts#L193-L239](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L193-L239) and [mentorship-discovery.service.ts#L93-L143](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L93-L143).
- Invitation/request and acceptance paths independently re-check support availability and capacity. Acceptance has a concurrency-safe capacity check. See [project-mentorship.service.ts#L1237-L1251](../../apps/backend/src/modules/projects/project-mentorship.service.ts#L1237-L1251) and [project-mentorship.service.ts#L2120-L2142](../../apps/backend/src/modules/projects/project-mentorship.service.ts#L2120-L2142).

**PROPOSED DESIGN:** Keep three terms distinct in contracts and UI:

1. **Searchable** — profile can be returned under the current viewer's visibility and search policy.
2. **Eligible suggestion** — satisfies all current recommendation hard gates at list-read time.
3. **Inviteable now** — passes the authoritative request checks at action time.

Do not present verified lecturer role/position as verified expertise. A recommendation is a reason to start a conversation, not a finding of competence or a promise to supervise.

### 1.4 Executed evidence and its limits

**EXECUTED TEST RESULT:** Ran the existing backend tests for `query-tag-resolver.test.ts` and `mentor-recommendation.engine.test.ts`: 2 files passed, 91 tests passed. The log also showed Redis connection attempts rejected with `EACCES` on localhost port 6379; Vitest still exited successfully. This confirms those existing unit/helper fixtures only. It does not verify live Redis, PostgreSQL candidate retrieval, real catalog contents, end-to-end privacy behavior, or the proposed rules, which do not yet exist.

## 2. Taxonomy and Data Source Audit

### 2.1 Taxonomy structure and relationships

**VERIFIED CURRENT IMPLEMENTATION / STATIC ANALYSIS**

- The research catalogue is database-backed. `ResearchTopic` stores levels `domain`, `field`, `subfield` and `topic`, a nullable `parentTopicId`, names, explicit aliases and OpenAlex keywords. `Keyword` is a separate database model with its own aliases; it has no foreign key to a `ResearchTopic`. See [scholarly.prisma#L62-L118](../../apps/backend/prisma/scholarly.prisma#L62-L118).
- `resolveResearchClassification` validates active node IDs and returns their level, parent ID, aliases and source/version metadata. Classification input contains node, keyword and skill IDs; it does not record source/confirmation provenance per node. See [research-classification.service.ts#L8-L29](../../apps/backend/src/modules/taxonomy/research-classification.service.ts#L8-L29) and [research-classification.ts#L4-L8](../../packages/shared-types/src/research-classification.ts#L4-L8).
- The topic hierarchy gives a real parent-child path for domain → field → subfield → topic. `PaperTopic` has nullable structured topic, subfield, field and domain IDs. `PaperKeyword` points to a keyword ID/name, not to a topic ID. See [scholarly.prisma#L85-L118](../../apps/backend/prisma/scholarly.prisma#L85-L118) and [scholarly.prisma#L301-L329](../../apps/backend/prisma/scholarly.prisma#L301-L329).
- Explicit aliases exist on both keyword and topic rows. The taxonomy catalogue can search topic names, Vietnamese labels and aliases; classification resolution uses selected active IDs. The legacy mentor engine also normalizes some strings and has exact-ID and string fallback paths; it is not a canonical, provenance-aware alias-to-topic matcher yet. See [research-catalog.service.ts#L5-L16](../../apps/backend/src/modules/taxonomy/research-catalog.service.ts#L5-L16), [research-classification.service.ts#L8-L29](../../apps/backend/src/modules/taxonomy/research-classification.service.ts#L8-L29), and [mentor-recommendation.engine.ts#L321-L427](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts#L321-L427).
- **NOT VERIFIED / no implementation found:** The inspected Prisma models contain no explicit related-topic edge, cross-disciplinary relationship table, or general `relatedTo` mapping. A shared parent does not establish that two sibling topics are closely related. The `Tag` and `PaperTag` models are a separate tagging system, not proof of mentor matching relationships. Do not invent those relationships in the MVP.
- `query-tag-resolver.ts` is a deterministic resolver for literature-search/query tags. Tests contain taxonomy fixtures, including an alias fixture. Repository search did not show this resolver in the mentor recommendation call chain. Reuse only a narrowly extracted canonical-name/alias helper if its contract fits; do not treat its test fixtures or tag ranking as production mentor taxonomy.
- `research-catalog.service.ts` also has a curated technical-skills branch. That branch does not turn skills into research-topic relationships.

### 2.2 Project and lecturer evidence fields

| Source | Current persisted form | Proposed matching use |
|---|---|---|
| Project main field | `Project.researchField` string | Resolve exactly to one active field ID or unambiguous explicit alias; primary-field tie-break. Unresolved/ambiguous strings do not become a fuzzy match. |
| Project related fields | `Project.researchAreas` string array | Resolve exactly to field IDs; separate from the main field. |
| Project specific topics | `Project.researchClassification` JSON with node IDs and resolved node snapshots | Only confirmed/user-declared topic IDs enter direct/close matching. Topic-level IDs are specific topics; field/subfield IDs retain their hierarchy levels. |
| Project keywords | `Project.researchKeywords` strings | Search/filter context and explanation only unless a unique explicit mapping resolves a term to an active taxonomy node. A keyword is not automatically a topic. |
| Lecturer declared profile | `AcademicProfile` strings, classification JSON and privacy settings | Use only fields allowed by the current viewer's server-side privacy projection. Canonical IDs/unique aliases are preferred; no hidden value may affect ordering. |
| Structured publications | `PaperTopic`, `PaperKeyword`, paper visibility and identity-attribution records | Only exact active `PaperTopic.topicId` matches (or a future explicit mapping) qualify as specific publication-topic evidence by default. |

Project has both `researchClassification` and `mentorshipClassification`. Current mentorship settings write an approved classification snapshot separately from the project's working classification. The proposed candidate matcher should use the project's authorized working context; only explicitly approved/projected fields may be included in mentor-facing invitation/dossier content. See [collaboration.prisma#L1-L38](../../apps/backend/prisma/collaboration.prisma#L1-L38), [project.service.ts#L361-L378](../../apps/backend/src/modules/projects/project.service.ts#L361-L378), [project-mentorship.service.ts#L1465-L1489](../../apps/backend/src/modules/projects/project-mentorship.service.ts#L1465-L1489), and [mentorship-two-way.ts#L697-L740](../../apps/backend/src/modules/projects/mentorship-two-way.ts#L697-L740).

### 2.3 Topic suggestion pipeline is present but not a live Support feature

**VERIFIED CURRENT IMPLEMENTATION**

- A backend topic-suggestion queue/service exists. It accepts an explicitly authorized request, uses an input hash/cache, can call OpenAlex text classification or a local fallback, and returns a taxonomy classification with source and generated time. The cache lifetime is short, and the returned suggestion is not durably attached to the project. See [mentorship-topic-suggestions.service.ts#L43-L100](../../apps/backend/src/modules/projects/mentorship-topic-suggestions.service.ts#L43-L100), [project.routes.ts#L413-L415](../../apps/backend/src/modules/projects/project.routes.ts#L413-L415), and [research-classification.ts#L46-L53](../../packages/shared-types/src/research-classification.ts#L46-L53).
- The service's import path can materialize taxonomy rows from provider suggestions. That is a catalogue mutation and is not the proposed behavior for user-triggered project extraction. Production taxonomy additions/relationships should remain under the taxonomy sync/admin process.
- The web component `MentorTopicSuggestions` exists and asks for authorization before submitting approved context. Static callsite search found it in its own file and a test, but not mounted by the current Support screen. It currently adds selected node IDs to a passed value; this alone is not persisted project state. See [mentor-topic-suggestions.tsx#L8-L31](../../apps/web/src/features/projects/components/mentor-topic-suggestions.tsx#L8-L31) and [mentor-journey.test.tsx#L1-L53](../../apps/web/src/features/projects/__tests__/mentor-journey.test.tsx#L1-L53).

**PROPOSED DESIGN:** Reuse the suggestion route/service only after changing the import boundary to active catalogue nodes and adding durable project-local status. No unconfirmed suggestion may silently become a project topic or a recommendation input.

## 3. Final Business Rules and Decision Table

### 3.1 Inputs and prerequisites

**PROPOSED DESIGN**

- Project-specific Find works as soon as a project is created. It does not require a complete Research Plan, methodology, research questions, confirmed mentoring needs or AI research-needs analysis.
- Match context is the current project title, initial idea/description, main field, related fields, explicit keywords and confirmed research classification. Title/description can help suggest topics after explicit user action; raw text is not itself enough to claim a direct academic match.
- At list time, use only current, authorized and privacy-visible lecturer profile evidence and allowed publication metadata. Apply visibility before generating matching features, matched-topic counts, reasons, ordering or evidence responses.
- Searchable/eligible checks run independently of relevance. An ineligible lecturer is not upgraded by strong academic evidence.
- AI may extract/normalize project topics and resolve them to existing active IDs. It may not compare lecturer profiles, infer lecturer ability, invent taxonomy nodes/relations, infer methodology, or promote its own unconfirmed topic to a match.

### 3.2 Four ordinal relevance levels

The internal order is ordinal, not a score. It is never displayed as 0–3, a percentage, a probability or “best mentor.”

| Internal class | Evidence condition | Positive example | Negative and boundary examples |
|---|---|---|---|
| **DIRECTLY_RELATED (Level 3)** | At least one confirmed specific project topic has the same canonical topic ID as a privacy-visible lecturer-declared specific topic, an exact unique explicit alias resolved to that ID, or a reliable linked publication's structured `PaperTopic.topicId`. | Project topic ID T equals lecturer declared topic ID T; or a linked-identity paper has active structured topic ID T. | Same broad field, a keyword string, title/abstract token, semantic similarity, ambiguous alias, hidden profile topic, or uncertain/self-declared publication alone does not qualify. |
| **CLOSELY_RELATED (Level 2)** | No Level 3 evidence. An explicit taxonomy-supported specialization relationship exists: exact same canonical subfield, or a project's specific topic is a descendant of a lecturer-declared subfield on the real parent chain. A future explicit related-topic mapping could qualify only after it exists and has governance/tests. | Project topic P has parent subfield S; lecturer's visible declared specialization is the exact canonical S. | Two sibling topics under S are not close merely because they share S. Same field/domain is not Level 2. No relation found means no Level 2. |
| **SAME_FIELD (Level 1)** | No Level 2/3. Lecturer has an exact canonical field match with the project's main field or one of its related fields. Retain a subreason: `PRIMARY_FIELD_MATCH` or `RELATED_FIELD_MATCH`. | Same main field is a Level 1 primary match; a field in researchAreas is a Level 1 related match. | Same domain alone, similar field names, or unresolved free text does not qualify. |
| **INSUFFICIENT_EVIDENCE (Level 0)** | No permitted exact/supported relationship was found. | No topic, specialization or field evidence resolves. | This says nothing about ability. Exclude from Suggested; manual name search may still show a searchable profile under existing API/policy. |

**Classification boundary:** Select only the highest class whose qualifying evidence exists. Broad terms such as Computer Science, Technology or Research cannot create Level 3. A different specific topic does not become Level 2 solely because it is a sibling of the project topic.

**Open taxonomy limit:** Since no related-topic relation was found, Level 2 is deliberately sparse. The first implementation must not manufacture semantic relatedness to make every section look populated.

### 3.3 Academic evidence rules

1. **Declared expertise:** use `expertiseAreas`, `researchSpecializations`, visible research interests/classification and relevant visible research keywords only after privacy projection. A free-text value qualifies as a topic only when it exactly resolves to one active canonical topic through a normalized name or explicit alias. If ambiguous or unmatched, it remains display/search text, not topic evidence.
2. **Publication topic:** a structured exact topic ID can establish academic topical relation even when the lecturer has not declared that topic. For default recommendation and publication tie-break, require reliable `LINKED_IDENTITY` attribution and an allowed visible work. This supports relevance only; it does not prove supervision quality.
3. **Other publication sources:** self-declared or uncertain works may remain viewable with their provenance if visibility policy allows, but cannot be the sole qualifying evidence for Level 3 and cannot win the trusted-publication tie-break. Their titles/abstracts may appear in the evidence dialog but are excluded from ranking.
4. **Missing metadata:** a publication without structured topic mapping creates no specific-topic match. Do not infer a topic from title, abstract, citation count, paper count or ORCID presence.
5. **No-volume advantage:** publication count, H-index, citation count, venue prestige and work count are never ranking signals. Deduplicate work records by stable paper ID, then normalized DOI, with normalized title as the existing last-resort display dedupe only.
6. **Informational only:** methods, technical skills and declared support types can appear as transparent context. They do not affect relevance or default order without a confirmed, separately handled need. Do not compare support declarations to inferred needs.

### 3.4 Hard eligibility decision

| Check | Suggested list requirement | Action-time requirement |
|---|---|---|
| Active account/status, verified email, verified lecturer role and position, no academic restriction, trusted primary mailbox | Required; reuse current server query and eligibility helper | Re-evaluate through existing service checks |
| Search visibility and discoverability opt-in | Required under current viewer's access policy | Keep existing authorization checks |
| Supervision enabled and capacity available | Required for the accepting/suggestion set | Re-check within the existing transaction before request/accept |
| Conflicting active or pending relationship and cooldown | Apply current project-specific exclusions exactly | Re-check current request policy at action time |
| Expertise or publication relevance | Not an eligibility substitute; compute only after permitted evidence is loaded | Never use relevance to bypass invitation, scope or capacity rules |

The manual-search behavior for currently unavailable profiles must stay as the existing route permits. Do not broaden data exposure as part of this change. If unavailable profiles are returned, label state and disable invitation; the server remains authoritative even if a list was refreshed seconds ago.

### 3.5 Deterministic lexicographic order

Compare candidates in this order, stopping at the first difference:

1. Relevance class descending: Level 3, then Level 2, then Level 1. Level 0 is not in Suggested.
2. Within Level 1 only, primary-field match before related-field match.
3. Trusted linked publication that supports the candidate's actual qualifying class before no such publication. An unrelated publication does not count.
4. Number of distinct matched specific topic IDs descending. De-duplicate aliases and sources by canonical topic ID; exclude fields, broad disciplines, unconfirmed suggestions and duplicate keywords.
5. Remaining configured slots descending, only when capacity values are comparable. A finite value is `maxActiveProjects - activeProjectCount`. If any member of an otherwise tied cohort has null/unbounded capacity, skip this tie-break for that whole cohort so comparison is transitive; do not coerce null to zero or invent a numeric value.
6. Ascending SHA-256 of UTF-8 `projectId + ":" + lecturerId`; use lecturer ID only for a digest collision.

Every rule uses observable data, so unchanged data yields stable ordering. A different project can produce a different final tie order. None of these keys are a suitability score.

## 4. Matching and Ranking Pseudocode

### 4.1 Normalize and build project topic set

**PROPOSED DESIGN**

~~~
function buildProjectContext(project, topicSuggestionState):
    mainFieldId = resolveExactField(project.researchField)
    relatedFieldIds = resolveExactFields(project.researchAreas) - {mainFieldId}

    confirmedTopicIds = activeSpecificTopicIds(project.researchClassification)
    # Ignore any stored AI suggestion that is still unconfirmed or stale.
    confirmedTopicIds += userConfirmedSuggestionIds(topicSuggestionState)
    confirmedTopicIds = uniqueCanonicalIds(confirmedTopicIds)

    return {
        mainFieldId,
        relatedFieldIds,
        confirmedTopicIds,
        normalizedKeywords: exactSearchTerms(project.researchKeywords),
        contextRevision: hashRelevantInputs(project)
    }
~~~

The confirmed suggestions list is a provenance overlay, not a second authority: when a user confirms an AI topic, add its canonical ID to `Project.researchClassification.nodeIds` through the authorized project update path and record that confirmation source. Never use `mentorshipClassification` for an unapproved working topic.

### 4.2 Build lecturer evidence after privacy and eligibility

~~~
function buildLecturerEvidence(viewer, lecturer):
    if !passesCurrentHardEligibility(lecturer):
        return EXCLUDED

    visibleProfile = currentServerSidePrivacyProjection(viewer, lecturer)
    declaredTopicIds = resolveVisibleDeclaredSpecificTopicsExactly(visibleProfile)
    declaredSubfieldIds = visibleCanonicalSubfields(visibleProfile)
    declaredFieldIds = visibleCanonicalFields(visibleProfile)

    linkedVisibleWorks = dedupe(
        visibleWorksWithAttribution(lecturer)
            .filter(work => work.attribution == LINKED_IDENTITY)
    )
    linkedPublicationTopicIds = linkedVisibleWorks
        .flatMap(work => activeStructuredPaperTopicIds(work))
        .unique()

    return { declaredTopicIds, declaredSubfieldIds, declaredFieldIds,
             linkedPublicationTopicIds, linkedVisibleWorks }
~~~

Private fields must not be loaded into this feature object. It is unsafe to compute from hidden data and suppress the explanation later: the result order itself is observable.

### 4.3 Classify and retain reasons

~~~
function classify(project, lecturer):
    directIds = project.confirmedTopicIds
        .intersect(lecturer.declaredTopicIds + lecturer.linkedPublicationTopicIds)
    if directIds.notEmpty():
        return { level: 3, reason: DIRECT_TOPIC, matchedTopicIds: directIds }

    closeIds = project.confirmedTopicIds.filter(projectTopic =>
        lecturer.declaredSubfieldIds.contains(parentSubfield(projectTopic))
    )
    if closeIds.notEmpty():
        return { level: 2, reason: SHARED_SPECIALIZATION_PARENT,
                 matchedTopicIds: closeIds }

    if project.mainFieldId && lecturer.declaredFieldIds.contains(project.mainFieldId):
        return { level: 1, reason: PRIMARY_FIELD_MATCH }

    matchedRelatedFields = project.relatedFieldIds
        .intersect(lecturer.declaredFieldIds)
    if matchedRelatedFields.notEmpty():
        return { level: 1, reason: RELATED_FIELD_MATCH,
                 matchedFieldIds: matchedRelatedFields }

    return { level: 0, reason: NO_SUPPORTED_MATCH }
~~~

If a project classification includes an exact field/subfield chosen by the group but a legacy project field string cannot be resolved, the exact classification ID may still supply field evidence only when its level is known and its main/related role is unambiguous. Do not guess a role from ordering inside an untyped array.

### 4.4 Apply comparator globally, then paginate

~~~
eligibleCandidates = retrieveCompleteEligibleSetInOneSnapshot(project, viewer)
features = eligibleCandidates
    .map(candidate => computePrivacySafeEvidenceAndClass(candidate))
    .filter(candidate => candidate.level > 0)

sort lexicographically by:
    level DESC
    level1PrimaryBeforeRelated
    trustedPublicationSupportingThisLevel DESC
    uniqueSpecificMatchedTopicCount DESC
    comparableRemainingSlots DESC, else skip for tied cohort
    sha256(projectId + ":" + lecturerId) ASC
    lecturerId ASC only on digest collision

return pageAfterGlobalSort(features, page, pageSize)
~~~

No candidate cap may be applied before classification if it can remove a valid publication-only or declared-topic match. If volume requires a database-side order, calculate the same privacy-filtered features in a CTE and apply every comparator key before LIMIT/OFFSET/keyset pagination. Do not claim a global order while retaining a fixed top-120 pre-rank pool.

## 5. Topic Persistence, Privacy and Evidence Rules

### 5.1 Persistence without a Prisma migration (preferred, subject to safety review)

**VERIFIED CURRENT IMPLEMENTATION:** Project already has JSON columns for working `researchClassification`, approved `mentorshipClassification` and private `mentorshipProfile`. The profile is parsed into a strict known shape; unknown keys are dropped. Settings code parses, merges and rewrites this shape. See [collaboration.prisma#L6-L35](../../apps/backend/prisma/collaboration.prisma#L6-L35), [mentorship-two-way.ts#L214-L294](../../apps/backend/src/modules/projects/mentorship-two-way.ts#L214-L294), and [project-mentorship.service.ts#L1465-L1502](../../apps/backend/src/modules/projects/project-mentorship.service.ts#L1465-L1502).

**PROPOSED DESIGN:** Reuse private project JSON only if the projection/redaction audit confirms it cannot reach a lecturer before approval. Extend the typed parser/validator with a small `topicSuggestionState` object rather than adding a Prisma column:

- `contextHash`: hash of normalized title, description, main/related fields, keywords, taxonomy vocabulary/source version. Do not persist a second raw copy of project text.
- `generatedAt`, suggestion source (local/OpenAlex) and provider/catalogue version.
- Suggested active node IDs with state `AI_SUGGESTED`, `USER_CONFIRMED` or `DISMISSED`. Keep source status per suggested node because user-confirmed topics must survive a later regeneration.
- Stale marker derived by comparing current context hash/version; do not store provider confidence as a relevance signal.

`Project.researchClassification.nodeIds` remains the canonical list used for confirmed topics. Existing selected topic IDs are treated as declared input; AI suggestions remain outside the canonical list until a user selects/confirms them. Confirmation writes through the existing authorized project update flow and records the provenance. On context change, mark unconfirmed suggestions stale and offer review/refresh; never overwrite or remove confirmed nodes automatically.

Do not put unconfirmed suggestions in `mentorshipClassification`; that field is an approved/share snapshot. If a complete read/write redaction audit cannot guarantee that private profile JSON remains project-team-only, the no-migration option is unsafe: stop and design the smallest isolated persistence alternative before implementation.

### 5.2 Generation cadence and fallback

- Opening Support or refreshing the candidate list reads persisted suggestions; it does not call AI.
- Generate only after an explicit user action or an explicitly designed context-change refresh action. Refreshing must not be automatic on every list request.
- Local catalogue name/alias resolution runs first. AI only proposes IDs already present and active in the catalogue. Do not upsert taxonomy nodes or relationships from classifier output.
- If the provider is unavailable, retain prior confirmed topics and fall back to declared taxonomy nodes, fields and exact search terms. Show a recoverable state; do not block manual search/invitation.
- Send project text to an external provider only from an explicit, consented action. Send no lecturer profile, expertise, publications, private matching evidence or candidate list to the provider.

### 5.3 Privacy boundary and response projection

- Apply lecturer field-level privacy rules before classification and ranking, using the same server projection/policy as the current academic profile and search services. See [academic-profile.service.ts#L296-L339](../../apps/backend/src/modules/academic-profiles/academic-profile.service.ts#L296-L339) and [mentorship-discovery.service.ts#L93-L126](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts#L93-L126).
- Hidden expertise, specializations, interests, skills, keywords, support settings, research classification and works cannot affect level, subreason, topic count, publication priority, page inclusion, order or evidence response for a viewer who cannot access them.
- Do not expose internal private project text or classification to lecturer-facing invitation snapshots. Keep existing approved-field projection and scope-version checks. A candidate explanation shown to the project team must cite only permitted lecturer evidence and project context the viewer is authorized to see.
- Add a privacy noninterference test: change one hidden profile field or hidden work while holding all visible data constant; the viewer's returned level, ordering and evidence payload must remain byte-for-byte equivalent apart from unrelated timestamps.

### 5.4 Evidence shown to the student

Every explanation must be generated from the same evidence that produced the level and order:

- “Your project and this lecturer share the topic [canonical topic].” — exact ID/unique alias, with the source labeled lecturer profile or linked publication.
- “This lecturer's profile lists a specialization in [subfield]. The project topic is classified under that specialization.” — actual ancestor chain only.
- “This lecturer works in your main/related field [field].” — field-only match, explicitly not a specific-topic match.
- “A linked publication has a structured topic matching [topic].” — show work and attribution/source provenance in the existing evidence dialog.
- “No specific topic evidence found” — only for the Same field group, never as a negative competence judgment.

If metadata is absent or attribution is uncertain, state that limitation. Never say “verified expertise,” “best lecturer,” “perfect match,” “guaranteed suitable,” or imply commitment based on the list.

## 6. Candidate Retrieval, API and Database Design

### 6.1 Candidate retrieval and pagination

**PROPOSED DESIGN**

1. Keep the current RepeatableRead/consistent-snapshot idea and hard eligibility predicates. Audit exact current privacy and cooldown SQL before changing it.
2. Load the complete eligible project-specific candidate set, including lecturers with no profile keyword overlap but a qualifying visible structured publication topic. Do not use publication evidence after a top-120 lexical prefilter.
3. Load only privacy-visible profile evidence and visible, deduplicated works with structured IDs and attribution. Avoid title/abstract/full-text matching for list classification.
4. Compute feature rows and the full order before applying page boundaries. Calculate total from the same eligible set/snapshot.
5. Ensure repeated pages have no duplicates or omissions for an unchanged snapshot. Prefer a cursor containing comparator fields plus the final hash; offset pagination is acceptable if the server reapplies the exact stable order to the whole snapshot.

The current SQL ordering can remain useful as a retrieval optimization only if it cannot exclude eligible matches. A bounded candidate pool changes recall and must be disclosed; a pool of 120 is not a globally ranked result. First measure eligible-candidate volume and query time. If all-candidate application sorting is too expensive, move the same exact feature rules into a query/CTE; do not introduce a hidden weighted approximation.

### 6.2 API and shared type compatibility

- Keep the existing project-specific available-mentors route and response envelope. Add an additive, explicit ordinal field such as `academicRelevance: { class, reasonCodes, matchedTopics, matchedFields }`; do not expose numeric score, confidence or the legacy tier as the new semantic contract.
- Continue to return existing profile availability, source provenance, publication evidence and action capabilities according to existing privacy rules.
- Keep old `recommendation` DTOs/endpoints during migration for clients that still consume assessment, explanation or evidence data. Search all web, backend and Flutter callsites before deprecation. Add a compatibility adapter only where needed; never map an old weighted threshold mechanically to a new ordinal class.
- The simplified Support card must read the new field and not use legacy `RECOMMENDED/EXPLORE/INSUFFICIENT_INFO` to order or label candidates.
- Topic editing should save the working `Project.researchClassification` through the existing authorized project update/settings path where possible. Do not use the mentorship-discovery settings write if it would persist only the approved `mentorshipClassification` snapshot. Confirm the route's authorization/version behavior before wiring the Support editor.
- Keep topic suggestion routes optional and owner/authorized-project guarded. No topic-analysis or needs-analysis API becomes a prerequisite to `GET available-mentors`.

### 6.3 Database and migration stance

**PROPOSED DESIGN:** No Prisma schema migration is currently justified. The project already has canonical classification IDs and JSON storage for project-private mentorship data; the research taxonomy and paper-topic joins already carry hierarchy and structured evidence. Extend runtime types/validation and API projections first.

This no-migration choice depends on the JSON privacy condition in §5.1. If that cannot be proven, propose a minimal project-scoped suggestion-state table/column as a separate reviewed design. Do not overload the approved `mentorshipClassification` snapshot, add a related-topic graph, create duplicate topic-name arrays, or persist raw extracted text.

No new taxonomy model, topic relation, alias service or publication schema is required for the MVP. Reuse exact active node IDs and parent pointers. Existing `PaperKeyword` is not a topic mapping, so do not join it as if it were one.

## 7. Proposed Support UI and Invitation Flow

### 7.1 Information architecture

**PROPOSED DESIGN:** Keep the existing Find / Requests / Mentors tabs and the current Support route. In Find, present a quiet project-context area followed by results:

1. Main field and related fields, with clear labels.
2. Selected project topics and explicit source/status: “Nhóm đã chọn”, “AI gợi ý · chưa xác nhận”, or “Nhóm đã xác nhận”.
3. An edit control using the current taxonomy picker/catalogue. AI topic suggestion is optional and explicitly user-triggered.
4. Search by lecturer name or expertise.
5. Suggested lecturers (Level 3 and Level 2 only), then Same field lecturers (Level 1).
6. Manual search results/empty state, subject to the existing search and visibility rules.

Use the project's existing semantic tokens, flat section headers, compact controls and shared UI components. The Support workspace is a wide workspace; avoid nested cards, parallel ranking colors, score bars, badge clutter and a second design system. Keep the panel usable on narrow screens and in light/dark themes. This is a design recommendation only; no visual implementation or running-app inspection was performed for this document.

### 7.2 Candidate card

Keep only information that helps a group decide whether to start a conversation:

- Avatar, full name, academic position, institution and lecturer-role verification status.
- Current supervision availability and remaining capacity only when the server can state it. Null currently behaves as “no configured cap” in eligibility SQL; confirm preferred wording and do not show it as zero.
- One or two evidence-grounded “Vì sao được gợi ý” reasons.
- Matched canonical topic/field and whether its source is a declared profile or linked publication.
- Relevant publication preview and attribution/source provenance, with “Xem căn cứ” opening the existing evidence view.
- Declared support types as lecturer-provided information, clearly not yet confirmed for this project.
- View profile and Invite supervisor actions, shown/enabled only according to current action permissions.

Do not display ordinal numbers, legacy tiers, internal scores, percentages, AI confidence or expertise-verification claims. Never imply the lecturer has already accepted the proposed scope.

### 7.3 Empty state and actions

- If there are no direct/close candidates, show the Same field section, say that no specific supported topic relation was found, and offer topic editing plus manual search. Do not promote Level 1 to Level 3 to fill space.
- If no same-field lecturer is found, allow manual search under existing authorization and explain that the list has no current taxonomy-backed field match.
- If topics are AI-suggested but unconfirmed, label them and offer confirm/remove. They do not drive the ranking until confirmed.
- If a profile is sparse, explain only that little public profile evidence is available. Do not imply low skill.
- A stale availability state refreshes or returns the existing conflict/error path; the backend revalidates capacity on submit.

### 7.4 Preserve invitation and human confirmation

Keep the present invitation composer, safe project summary, optional requested support areas, lecturer response, proposal versioning, scope confirmation, access policy and relationship lifecycle. The new relevance field is explanatory context only. Do not grant access when a lecturer is selected, shown, invited or sent a request. Both parties still confirm the exact supervision scope under the existing project mentorship service.

## 8. File-by-File Refactoring Plan

No implementation changes are made by this design. The table defines a proposed sequence after approval.

| File / function | Current responsibility | Keep | Simplify / replace | Dependency and risk |
|---|---|---|---|---|
| [create-project-form.tsx](../../apps/web/src/features/projects/components/create-project-form.tsx) | Two-step project creation and generic mentor search | Form fields, generic search, selected draft mentor, post-create Support redirect | No project-specific recommendation here; avoid form redesign | Low. Protect current create payload and do not auto-invite. |
| [project.controller.ts](../../apps/backend/src/modules/projects/project.controller.ts), [project.service.ts](../../apps/backend/src/modules/projects/project.service.ts) | Create/read/update project fields and classification IDs | Existing create and authorized update APIs | Reuse current project classification write for confirmed topics | Verify authorization, optimistic version and that the Support editor writes working classification rather than approved share snapshot. |
| [project-settings-form.tsx](../../apps/web/src/features/projects/components/project-settings-form.tsx) | Edits project settings including classification | Existing taxonomy picker/update payload where available | Reuse picker for Support inline editing or a shared entry point | UI may need an inline wrapper; do not duplicate a second taxonomy system. |
| [academic-support.tsx](../../apps/web/src/pages/academics/academic-support.tsx) | Find/Requests/Mentors and candidate query | Tabs, permissions, query lifecycle, pagination and invitation entry point | Add context/topic strip and separate Suggested / Same field sections; read new ordinal DTO | Main integration point. Maintain owner/team authorization and mobile layout. |
| [mentorship-discovery.service.ts](../../apps/backend/src/modules/projects/mentorship-discovery.service.ts) | Candidate privacy/eligibility query, current SQL ordering and weighted rerank orchestration | Eligibility SQL, privacy projections, cooldown/relation checks, transaction snapshot, publication/evidence wiring where appropriate | Replace limited-pool scoring sort with full ordinal classification and global comparator/pagination | Highest risk: recall, privacy leakage through order, cost and old manual-query semantics. |
| [mentor-recommendation.engine.ts](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts) | Eligibility, weighted score, publication evidence, legacy recommendation/assessment helpers | Eligibility helper, publication visibility/attribution loader, dedupe, evidence-dialog/assessment functions still called | Add/route a pure rule classifier for list ordering; exclude title/abstract and weights from that path | Do not delete the engine wholesale; assessment/explanation and old DTO callsites remain. |
| [mentor-recommendation.config.ts](../../apps/backend/src/modules/projects/mentor-recommendation.config.ts) | Weights, semantic blend and experimental thresholds | Any configuration still used by retained assessment paths | Remove list-ranking weight/threshold usage only after all callers migrate | Premature removal breaks older flows and tests. |
| [mentor-recommendation-helpers.ts](../../apps/web/src/features/projects/components/mentor-recommendation-helpers.ts) | Maps old tiers/status for UI | Adapters still needed by legacy screens | Add explicit ordinal reason presentation; stop tier mapping in Support Find | Avoid silently mapping score thresholds to academic classes. |
| [mentor-candidate-card.tsx](../../apps/web/src/features/projects/components/mentor-candidate-card.tsx) | Candidate status, expertise, evidence and actions | Profile link, availability, invite permissions and evidence access | Present concise evidence-grounded reason(s), no score/tier | Keep all source labels and disabled-action semantics. |
| [mentor-match-evidence-dialog.tsx](../../apps/web/src/features/projects/components/mentor-match-evidence-dialog.tsx), shared evidence DTOs | Detailed recommendation/publication evidence | Provenance, visibility and evidence detail | Make evidence consistent with exact IDs/rules; keep assessment-only details separate | Existing assessment clients may depend on current payload. |
| [mentorship-topic-suggestions.service.ts](../../apps/backend/src/modules/projects/mentorship-topic-suggestions.service.ts), [mentor-topic-suggestions.tsx](../../apps/web/src/features/projects/components/mentor-topic-suggestions.tsx) | Optional queued extraction; UI component currently lacks a production Support callsite | Explicit consent, provider fallback, taxonomy resolution | Persist user-reviewed state; only return active catalogue IDs; do not insert taxonomy from suggestion response; mount in Support | External text consent and existing stale job/cache lifecycle. |
| [mentorship-two-way.ts](../../apps/backend/src/modules/projects/mentorship-two-way.ts) | Strict mentorship-profile parsing and controlled fields shared with mentors | Strict validation and approved-field projections | Add a narrowly validated private suggestion-state field only if redaction audit passes | Unknown JSON fields are dropped; changing parser/projections risks accidental mentor disclosure. |
| [project.routes.ts](../../apps/backend/src/modules/projects/project.routes.ts), [project-mentorship.service.ts](../../apps/backend/src/modules/projects/project-mentorship.service.ts) | Route permissions, discovery, requests, responses and acceptance | Existing route guards, rate limits, version checks, invite and transaction checks | Extend response with ordinal fields; use authorized project update route for topics | Do not route a topic change through the wrong approved-snapshot field. Preserve transactional capacity and relationship lifecycle. |
| [academic-profile.service.ts](../../apps/backend/src/modules/academic-profiles/academic-profile.service.ts) | Public/registered-user profile projection and visibility | Existing privacy policy and field filtering | Reuse projection; fix only a demonstrated gap required by the new feature | A query/projection mismatch could leak via rank even when card fields are hidden. |
| [research-classification.service.ts](../../apps/backend/src/modules/taxonomy/research-classification.service.ts), [research-catalog.service.ts](../../apps/backend/src/modules/taxonomy/research-catalog.service.ts), [research-classification.schema.ts](../../apps/backend/src/modules/taxonomy/research-classification.schema.ts) | Active ID resolution, taxonomy search and input validation | Exact IDs, aliases, hierarchy metadata, active-status checks | Add only a tested exact canonical/alias resolver if needed | No related edge exists; no broad graph or fuzzy inference. |
| [scholarly.prisma](../../apps/backend/prisma/scholarly.prisma), publication loader in [mentor-recommendation.engine.ts](../../apps/backend/src/modules/projects/mentor-recommendation.engine.ts) | Paper, author, visibility, topic and keyword data | Structured paper-topic IDs, attribution, visible works, dedupe | Filter recommendation evidence to structured topic IDs and trusted attribution | No schema migration planned; topic metadata completeness and visible attribution vary. |
| [collaboration.prisma](../../apps/backend/prisma/collaboration.prisma) | Project classification and JSON storage | Existing fields | No schema edit in preferred design | Revisit only if project-private JSON cannot safely store suggestion state. |
| [project.ts](../../packages/shared-types/src/project.ts), [mentor-recommendation.ts](../../packages/shared-types/src/mentor-recommendation.ts), [research-classification.ts](../../packages/shared-types/src/research-classification.ts) | Available mentor, evidence, old tiers and topic contracts | Existing fields used by legacy clients | Additive ordinal DTO and topic provenance status | Audit web/backend/Flutter consumers before removing any old field. |
| [research-needs-analysis.service.ts](../../apps/backend/src/modules/projects/research-needs-analysis.service.ts), [research-needs-panel.tsx](../../apps/web/src/features/projects/components/research-needs-panel.tsx) | Optional project needs analysis | Existing independent workflow where used | No longer make it a data prerequisite for matching or invitation | Keep needs/scope confirmation distinct from inferred topics and academic relevance. |
| Flutter feature callsites | Mobile profile/notification destinations | Existing routes and permissions | No matching implementation was found in inspected Flutter feature callsites; if a mobile candidate surface exists elsewhere, update it to the additive contract | **NOT VERIFIED:** do a full mobile/API client search before removing old DTO fields. |
| Backend and web tests | Existing engine, resolver and Support journey fixtures | Current test suite coverage | Add tests in §9 after design approval | Existing passing tests do not prove new matching or live DB behavior. |

### 8.1 Safe rollout order

1. Add a pure ordinal classifier and tests using explicit synthetic fixtures; do not switch the endpoint yet.
2. Add privacy-safe feature retrieval that includes declared and publication-only candidates, and test complete ordering/pagination against a database-backed fixture.
3. Add the additive shared DTO and candidate-card display. Keep legacy assessment/evidence fields and endpoints.
4. Add persisted topic suggestion state only after validating JSON read/write and all mentor-facing projections; otherwise prepare a separate minimal persistence design.
5. Switch the project-specific endpoint to the new comparator in one atomic server change. Keep the creation lookup and invitation lifecycle intact.
6. Remove old weighted list configuration only after a repository-wide callsite search shows it is not needed by another client or assessment feature.

## 9. Worked Examples and Test Plan

### 9.1 Worked examples

The following four are **SYNTHETIC EXAMPLES**. No claim is made that the named taxonomy entries exist in the live catalogue. Example C uses only the verified structural rule (parent pointers), not a claimed real-world relationship. Example D's digests are actual SHA-256 calculations over the stated synthetic strings, not application test output.

#### Example A — Specific topic beats broad keyword volume

| Input | Lecturer A | Lecturer B |
|---|---|---|
| Project | Main field Computer Science; confirmed specific topic AI in Education; many unrelated project keywords | Same project |
| Profile | Eligible/searchable; declares Computer Science, Data Science, Software Engineering and many broad keywords; no specific topic match | Eligible/searchable; declares exact canonical topic AI in Education; one keyword |
| Publications | None | None |
| Relationship | Primary field only | Exact topic ID |
| Level | Level 1, SAME_FIELD / primary | Level 3, DIRECTLY_RELATED |
| Explanation | “Cùng lĩnh vực chính Computer Science; chưa tìm thấy chủ đề cụ thể trùng.” | “Hồ sơ giảng viên khai báo cùng chủ đề AI in Education.” |

**Expected output:** Lecturer B appears before Lecturer A even though A has more keywords. Keyword volume cannot beat a higher ordinal class.

#### Example B — One relevant linked work breaks an otherwise exact tie

| Input | Lecturer A | Lecturer B |
|---|---|---|
| Project | Confirmed topic Large Language Models (topic ID T) | Same project |
| Profile | Eligible/searchable; declares topic T | Eligible/searchable; declares topic T |
| Publications | One visible work with `LINKED_IDENTITY` attribution and structured `PaperTopic.topicId = T` | No visible structured work |
| Relationship | Exact declared topic; publication independently supports the same level | Exact declared topic |
| Level / unique topics | Level 3 / one topic | Level 3 / one topic |
| Explanation | “Hồ sơ khai báo chủ đề Large Language Models; một công trình được liên kết với hồ sơ có metadata chủ đề tương ứng.” | “Hồ sơ giảng viên khai báo chủ đề Large Language Models.” |

**Expected output:** Lecturer A precedes Lecturer B at comparator step 3. That order says only that an allowed linked work corroborates the same topic. It does not state A is the better supervisor. If A's work had uncertain attribution, this tie-break would not apply.

#### Example C — Exact topic, supported subfield, sibling and field-only cases

Project fixture: specific topic Programming Education (P), its explicit parent subfield S, main field F, related field R. These IDs and labels are synthetic.

| Lecturer fixture | Taxonomy relation | Eligibility | Result | Explanation / order |
|---|---|---|---|---|
| C1 declares exact topic P | Exact topic ID | Pass | Level 3 | “Cùng chủ đề Programming Education”; first |
| C2 declares exact subfield S | P's actual parent pointer is S | Pass | Level 2 | “Chủ đề của nhóm nằm trong chuyên ngành khai báo”; after C1 |
| C3 declares sibling topic Q with parent S | Q is another child of S; no explicit related mapping | Pass | Not Level 2; Level 1 only if C3 separately has field F or R, otherwise Level 0 | Shared parent alone is not a sibling-topic match |
| C4 declares only field F | Exact main field | Pass | Level 1, PRIMARY_FIELD_MATCH | After all Level 2 candidates |
| C5 declares only field R | Exact related field | Pass | Level 1, RELATED_FIELD_MATCH | After C4 when other tie keys are equal |
| C6 has only a domain ancestor in common | Domain is not a field match | Pass | Level 0 | Excluded from Suggested; no broad-domain shortcut |

**Evidence limitation:** The audit verified that the database stores parent pointers and explicit aliases, but did not query live catalogue rows to verify that “Programming Education” or this relationship exists. An existing resolver unit fixture covers an alias (for example, “lda” to “Topic Modeling”), but that fixture belongs to literature tag resolution, not the production mentor matcher. Its passing test does not establish a live mentor taxonomy mapping.

#### Example D — Stable hash tie-break

All previous comparator fields are tied. Synthetic project ID is `synthetic-project-7`; lecturer IDs are `lecturer-a` and `lecturer-b`. Comparator uses ascending hexadecimal SHA-256:

| Candidate | Hash input | SHA-256 |
|---|---|---|
| Lecturer A | `synthetic-project-7:lecturer-a` | `ca50ead99bba2a920c4c869a218f5fd489b5e9a45fe0f8496d90e8b800bc78cf` |
| Lecturer B | `synthetic-project-7:lecturer-b` | `b7b97f8b96bc9426d1e5c6e526948456dcfc81a0472be897b9075c13e8be0ab0` |

**Expected output:** Lecturer B precedes Lecturer A because `b7...` sorts before `ca...`. Refreshing the unchanged candidate set for the same project produces the same order. Another project ID may produce another final tie order.

### 9.2 Acceptance and regression test plan

These tests are proposed for implementation after design approval. Type labels: **U** unit, **I** integration, **DB** database-backed, **UI** web UI, **E2E** end-to-end, **H** human academic review.

| # | Type | Scenario and acceptance |
|---:|---|---|
| 1 | E2E | Project with only title, field and idea can open Find and receive results; no plan completion is required. |
| 2 | I | Project has no keywords; exact topic/field evidence still classifies candidates. |
| 3 | E2E | Project has no methodology; listing and invitation composer remain available. |
| 4 | DB | Interdisciplinary project keeps main and related fields distinct; main-field tie-break wins within Level 1. |
| 5 | U | Exact canonical topic ID produces Level 3. |
| 6 | U | Explicit alias normalizes to one canonical ID and produces the same result as exact ID. |
| 7 | U | Project topic under the lecturer's declared exact subfield ancestor produces Level 2. |
| 8 | U | Unrelated sibling topic sharing only a parent does not produce Level 2. |
| 9 | U | Exact main-field match produces Level 1 primary. |
| 10 | U | Exact related-field match produces Level 1 related and sorts after otherwise tied primary match. |
| 11 | DB | A linked-identity publication with exact structured topic ID can produce Level 3 without declared expertise. |
| 12 | U | Declared exact topic without any publication still produces Level 3. |
| 13 | U/DB | Paper with missing/unmapped structured topic metadata creates no specific-topic match. |
| 14 | U | Topic token appearing only in publication title or abstract creates no level or ranking advantage. |
| 15 | U | Uncertain/self-declared publication attribution cannot be the sole Level 3 basis or win the trusted-publication tie. |
| 16 | DB | Lecturer missing any required account/email/role/position verification gate is excluded from Suggested regardless of relevance. |
| 17 | DB | Capacity reached excludes the lecturer from Suggested and invite submission is rejected by the server. |
| 18 | DB | Null capacity follows verified current semantics; it is not coerced to zero and is labeled without a false numeric count. |
| 19 | DB | Pending invitation, same-project relation and cooldown apply using current rules; direct project search and manual query do not bypass them. |
| 20 | DB | Changing a private expertise field does not change a viewer's level, ordering, count or evidence response. |
| 21 | DB | Changing a private publication/work does not change an unauthorized viewer's list or evidence. |
| 22 | U | Duplicate keywords, aliases and duplicate source rows do not increase matched-topic count or outrank a distinct-topic match. |
| 23 | UI/E2E | With no Level 2/3 candidates, show the Level 1 section, explain the limit, and preserve manual search; do not relabel Level 1. |
| 24 | UI | Sparse profile language says evidence is limited and does not imply low competence. |
| 25 | I/UI | AI/provider unavailable; existing confirmed context and fallback manual search still work. |
| 26 | DB/E2E | Generated topic suggestions persist across Support refresh/reopen and do not trigger generation again. |
| 27 | DB | Context change marks unconfirmed suggestions stale; confirmed topics remain untouched. |
| 28 | UI/DB | User can confirm/remove an AI suggestion; only confirmed IDs enter project classification and ranking. |
| 29 | DB | Regeneration never overwrites a USER_CONFIRMED topic or changes the approved mentorship snapshot. |
| 30 | U | Stable hash comparator produces the expected fixed order for a synthetic project/candidate pair and is deterministic over repeated runs. |
| 31 | DB | Publication-only eligible candidate is not lost to profile keyword SQL order or an early candidate cap. |
| 32 | DB/E2E | Full global ordering is applied before pagination; adjacent pages have no duplicate/missing IDs under one unchanged snapshot. |
| 33 | E2E | Capacity changes after list read but before invite; action is rejected/refreshed by authoritative server check. |
| 34 | E2E | Capacity changes before lecturer acceptance; concurrency-safe accept check rejects over-capacity transition. |
| 35 | E2E | Existing invitation authorization, approved project snapshot, version check, scope confirmation and access lifecycle remain unchanged. |

**Human academic evaluation (H):** Separately review a stratified sample of direct, close, same-field and no-evidence cases with domain experts and student representatives. Ask whether the evidence supports the explanation and category, not who is the “best” lecturer. Record disagreements and taxonomy gaps. Automated tests establish rule consistency, not scholarly validity.

## 10. Risks, Open Questions and Defence Explanation

### 10.1 Risks and mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| No explicit related-topic graph | Level 2 may be sparse; pressure to fill it could create unsupported relations | MVP uses exact subfield/ancestor only. Keep siblings separate. Add mappings only through a separately governed taxonomy design. |
| Topic/classification coverage varies | A good lecturer with no detailed public profile or publication may appear only at field level or in manual search | Do not infer low competence. Keep manual search and evidence-status copy; encourage profile completion without lowering eligibility. |
| Publication attribution and metadata gaps | ORCID/imported/manual works vary in attribution and structured topic completeness | Preserve provenance, require linked identity and structured IDs for ranking, never penalize missing works or use counts. |
| Exhaustive candidate ordering cost | Removing the top-120 cap increases work per search | Measure candidate volume/query latency; use indexed SQL/CTE exact features if required. Never silently truncate high-relevance candidates. |
| Privacy leakage through ordering | Hidden profile evidence can reveal itself even when fields are not returned | Build from server-side privacy-projected data first; add noninterference tests for expertise and works. |
| JSON persistence accidentally reaches mentors | Strict profile parsing and multiple projections make a new JSON field easy to leak or drop | Extend strict schemas deliberately; audit every response/snapshot and test authorized vs mentor-facing views before implementation. Use an isolated storage design if safety cannot be proven. |
| Legacy DTO has score-tier semantics | Existing cards, explanations, clients or tests may still depend on weighted tiers | Add an ordinal DTO; migrate visible Support UI first; retain old engine/fields for other consumers until full callsite audit. |
| Null capacity wording | Runtime treats null as no cap, but UI language may suggest a guaranteed unlimited commitment | Reconfirm intended business semantics; show configuration state, not a promise of acceptance. |
| Free-text field ambiguity | Existing project fields are strings and historical records may not resolve to one canonical node | Exact unique resolution only; retain manual search and do not use fuzzy fallback for relevance. |
| AI suggestion staleness | Project context changes could make old unconfirmed suggestions misleading | Hash only relevant inputs/version; mark pending suggestions stale; retain confirmed topics; require explicit refresh. |
| Search and suggestion eligibility differ | The current API has accepting filters and may have manual-search behavior for non-inviteable profiles | Preserve current route semantics; document the distinction and never let UI state authorize an invitation. |

### 10.2 Open questions before implementation

1. **JSON privacy audit:** Can a validated topic-suggestion state inside `mentorshipProfile` remain project-team-only in every read, invitation snapshot and lecturer-facing endpoint? If not, what is the smallest isolated persistent store that meets that guarantee?
2. **Capacity semantics:** Is null `maxActiveProjects` intentionally “no configured limit” as the current eligibility SQL treats it, or should it mean “unknown”? Which wording is approved for the card?
3. **Level 2 scope:** Is exact subfield ancestry sufficient for MVP, even if many projects receive no close match? Confirm that sibling topics must remain separate absent an explicit relation.
4. **Publication trust:** Confirm linked identity plus structured topic ID as the only publication source eligible to create Level 3/tie priority. Decide separately whether self-declared works should ever be stronger than display-only evidence.
5. **Topic extraction consent:** Should OpenAlex extraction receive the project's title and initial idea only after a fresh explicit user action? Confirm whether local deterministic suggestions can run without external sharing.
6. **Legacy and mobile clients:** Complete repository-wide Flutter/API consumer search before deprecating old tiers or evidence fields. Static inspection of Flutter feature callsites found no active project recommendation client, but this was not a full external-client inventory.
7. **Candidate volume:** What is the measured maximum number of eligible lecturer profiles per project search, and what latency budget applies to full-set ranking?
8. **Field resolution:** How should historical free-text `researchField`/`researchAreas` values that resolve to multiple nodes be reviewed? The matching rule should abstain until this is answered, not guess.
9. **Topic provenance migration:** Existing selected project classification nodes do not record per-node provenance. Treating them as user-declared is safe only if the current write paths require an authorized human selection; verify historical imports/seeds before applying that assumption.

### 10.3 Explanation suitable for a project defence

The system first checks whether a lecturer is searchable and currently eligible to receive a request, using the existing account, verification, privacy and capacity rules. It then compares the team's confirmed research topics to only the lecturer information the viewer is allowed to see. Exact canonical topic matches rank ahead of supported specialization relationships, which rank ahead of sharing a research field. A linked publication can explain or break a tie only when it has structured topic metadata and reliable identity attribution. If the evidence is limited, the system says so instead of judging the lecturer's ability.

The order is deterministic and can be explained one rule at a time. There is no weighted score, match percentage, citation advantage or AI judgement of lecturer quality. AI may suggest project topic labels for the team to review, but only a team's confirmed taxonomy IDs affect matching. The recommendation only helps the team start a conversation; eligibility, invitation, capacity and the mutually confirmed scope remain enforced by the existing human workflow.
