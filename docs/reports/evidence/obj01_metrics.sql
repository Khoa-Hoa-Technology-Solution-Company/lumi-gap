-- OBJ-01 metrics (Report 1, section 6). Read-only: the whole script runs in a READ ONLY transaction
-- and ends with ROLLBACK, so it cannot change data. Schema as on main 63a7ea51.
-- Run on the VM from the repository root:
--   docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml exec -T postgres \
--     sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < docs/reports/evidence/obj01_metrics.sql > obj01_result.txt

BEGIN TRANSACTION READ ONLY;

\echo '== 0. Measurement time'
SELECT now() AS measured_at;

\echo '== 1. Report claims with a citation (reports.grounding_checks.citationCoverage)'
SELECT count(*)                                                            AS reports_ready,
       count(*) FILTER (WHERE grounding_checks IS NULL)                    AS reports_without_checks,
       sum((grounding_checks->'citationCoverage'->>'cited')::int)          AS cited_units,
       sum((grounding_checks->'citationCoverage'->>'paragraphs')::int)     AS all_units,
       round(100.0 * sum((grounding_checks->'citationCoverage'->>'cited')::int)
             / nullif(sum((grounding_checks->'citationCoverage'->>'paragraphs')::int), 0), 1) AS cited_pct,
       min(created_at) AS first_report, max(created_at) AS last_report
FROM reports
WHERE status = 'ready';

\echo '== 2-3. Generated gaps with a source paper, and with both supporting and possible counter papers'
SELECT count(*) AS gaps,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM research_gap_papers p
                                      WHERE p.gap_id = g.id AND p.kind IN ('evidence', 'supporting'))) AS with_source,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM research_gap_papers p WHERE p.gap_id = g.id AND p.kind = 'supporting')
                          AND EXISTS (SELECT 1 FROM research_gap_papers p WHERE p.gap_id = g.id AND p.kind = 'possible_counter')) AS with_both,
       min(created_at) AS first_gap, max(created_at) AS last_gap
FROM research_gaps g
WHERE g.origin = 'AI_ASSISTED' AND g.status = 'active';

\echo '== 2b. Values used in research_gap_papers.kind and gap_evidence_records.evidence_kind'
SELECT 'research_gap_papers' AS source, kind AS value, count(*) FROM research_gap_papers GROUP BY kind
UNION ALL
SELECT 'gap_evidence_records', evidence_kind, count(*) FROM gap_evidence_records GROUP BY evidence_kind
ORDER BY 1, 2;

\echo '== 3b. Gaps with team-recorded evidence of each kind (gap_evidence_records)'
SELECT evidence_kind, count(DISTINCT gap_id) AS gaps FROM gap_evidence_records GROUP BY evidence_kind ORDER BY 1;

\echo '== 4. Fixed sample for the manual check: 20 gaps (same sample on every run)'
SELECT g.id, left(g.title, 120) AS title,
       (SELECT count(*) FROM research_gap_papers p WHERE p.gap_id = g.id AND p.kind = 'supporting')       AS supporting,
       (SELECT count(*) FROM research_gap_papers p WHERE p.gap_id = g.id AND p.kind = 'possible_counter') AS possible_counter
FROM research_gaps g
WHERE g.origin = 'AI_ASSISTED' AND g.status = 'active'
ORDER BY md5(g.id::text)
LIMIT 20;

\echo '== 4b. Fixed sample for the manual check: 10 ready reports'
SELECT r.id, left(coalesce(r.title, r.query), 120) AS title,
       r.grounding_checks->'citationCoverage' AS citation_coverage
FROM reports r
WHERE r.status = 'ready' AND r.grounding_checks IS NOT NULL
ORDER BY md5(r.id::text)
LIMIT 10;

ROLLBACK;
