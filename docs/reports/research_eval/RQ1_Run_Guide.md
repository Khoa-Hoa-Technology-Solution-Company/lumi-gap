# RQ-1 experiment: how to run it

Research Component Report, sections 2 and 4 (RT-1..RT-4). Written 06/12/2026 from the code of main 35f91428
(`apps/backend/src/modules/gaps`). Nothing in this guide has been run yet.

## 0. Before you start

1. The supervisor has confirmed RC-1..RC-4 (slide R4: "The experiment starts after the supervisor confirms the research design").
2. The topic list is fixed **before** any run (RT-1): 20 computing topics (10 if labels are short, see RC-2 risks),
   written in `docs/reports/research_eval/topics.txt`, one topic per line, and committed. Do not change it after the first run.
3. Write down the environment you run on (it goes into RC-5.1):
   - commit of the backend (`git rev-parse HEAD` on the server, or the deployed image tag);
   - `GEMINI_MODEL_DEEP` (default `gemini-3.1-flash-lite`), `GAP_UNDEREXPLORED_MAX_RATIO` (0.5),
     `GAP_UNDEREXPLORED_ALPHA` (0.05), `GAP_MIN_PARENT_PAPERS` (5), `GAP_GLOBAL_EVIDENCE_ENABLED` (must be `true`),
     `GAP_COUNTER_PER_GAP` (3), `GAP_COUNTER_OPENALEX_PER_GAP` (3);
   - whether `OPENALEX_API_KEY` is set;
   - the date of the runs.

## 1. One run per topic gives all three configurations

The code does **not** drop a candidate because of the statistical tests. Every run stores all LLM candidates with
their counts, and the tests only set flags and the score:

| Config | Definition in the code | How to select it from one run |
|---|---|---|
| A (baseline, LLM only) | every candidate the LLM returned | all `research_gaps` rows of the analysis, including `status = 'dismissed'` |
| B (A + local test) | local observed/expected test passes: `min(a,b) >= 5`, `ratio = nAB / (a*b/N) <= 0.5`, Poisson `P(X <= nAB) <= 0.05 / k` (`gap-evidence.ts`, `observedVsExpected`) | recompute from `intersection_count`, `parent_counts`, `evidence_scope_size`; `k` = number of gaps of the same analysis whose `probe` has `topicA` and `topicB` |
| C (B + global veto + counter search, current) | `underExplored` after the OpenAlex veto, and not dropped by the counter-paper check | `evidence_confidence >= 0.5` **and** `status <> 'dismissed'` |

So you need **20 runs, not 60**. This also makes the comparison fair by construction: A, B and C share the same
candidates, model, prompt and evidence pack. (The report, RC-2 Resources and RC-4, still says about 60 runs and
"disabling the steps"; update that text when the method is confirmed.)

Notes:
- `evidence_confidence >= 0.5` happens only when the gap is under-explored after the veto (`0.5 + 0.5*(1-ratio)`);
  otherwise the value is at most 0.25.
- The OpenAlex count is best-effort. When it fails, `global_evidence` is NULL and C equals B for that gap.
  Count these rows and report them.
- A candidate without a probe (`probe` NULL) can never pass B or C.

## 2. Run the analyses (RT-2)

Who: one member with an account that has at least 30 credits per topic (600 for 20 topics; a new account starts with 1,000).

Where: the deployed site (lumigap.io.vn) uses the real corpus. A local Docker stack only makes sense if its corpus
is the same; the demo seed is too small.

For each topic in `topics.txt`, in order:
1. Start a standalone gap analysis (not inside a project) with exactly the topic text; no year filter unless the
   topic list fixes one for every topic. API: `POST /api/v1/gaps/analyze` with `{"topic": "..."}`.
2. Wait until the analysis is `ready` (`GET /api/v1/gaps/analyze/:id`). If it is `failed`, run it once more and write that down.
3. Record the analysis id, the topic and the time in `docs/reports/research_eval/runs.csv`
   (`topic,analysis_id,started_at,status,note`).

Limits: at most 10 gap analyses per hour per user (`GAPS_MAX_PER_HOUR`), so 20 topics take at least two hours.
Run each topic **once**: a second run of the same topic with the same papers returns the cached answer.

## 3. Export the candidates

Needs read access to the database (an administrator of the server). Put the analysis ids from `runs.csv` in the list:

```sql
select a.id as analysis_id, a.topic, a.model_version, a.prompt_version, a.created_at,
       g.id as gap_id, g.title, g.description, g.rationale, g.status,
       g.refinement->>'action' as refine_action,
       g.probe->>'topicA' as topic_a, g.probe->>'topicB' as topic_b,
       g.intersection_count, (g.parent_counts->>'a')::int as parent_a, (g.parent_counts->>'b')::int as parent_b,
       g.evidence_scope_size, g.evidence_confidence,
       g.global_evidence is not null as has_global
from gap_analyses a
join research_gaps g on g.analysis_id = a.id
where a.id in ('<id1>', '<id2>')
order by a.topic, g.created_at;
```

Save the result as `candidates.csv`. Check that `model_version` and `prompt_version` are the same on every row.

## 4. Blind labelling (RT-3)

1. Make a sheet with one row per candidate (all of A, because B and C are subsets of A): random row order, a
   random code per row, and only topic, title, description and rationale. No status, scores, flags or configuration.
2. Two labellers (two members with research experience or two verified lecturers) label each row **genuine** or
   **not genuine**, each in their own copy, without talking.
3. Compute Cohen's kappa on the two copies. The supervisor settles each disagreement; the settled label is final.

## 5. Score (RT-4)

For each configuration:
- precision = genuine candidates in the set / candidates in the set, with a 95% bootstrap interval
  (resample topics, 10,000 times);
- kept candidates per topic (mean and range);
- genuine kept.

Decision rule (slide R3): keep a check only if precision rises **and** the intervals do not overlap.

## 6. Record

Fill the Research Component Report, section 5: environment from step 0, number of topics and candidates, failed
runs, rows without OpenAlex counts, kappa, the results table (replaces "not run" on slide R4), error analysis, and the
decision on each check (ADR or BR-08). Commit `topics.txt`, `runs.csv`, `candidates.csv`, the two label copies and
the settled labels.
