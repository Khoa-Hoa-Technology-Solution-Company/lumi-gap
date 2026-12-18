# OBJ-01 measurement from the user interface (read-only), 08/12/2026

Status (08/12/2026): these are the OBJ-01 figures used in Reports 1, 5 and 7. The manual support check was not done; obj01_manual_check.csv was prepared from the SQL run of 07/12/2026 (before this batch) and is left unfilled.

Method (the SQL in obj01_metrics.sql cannot be run without access to the VM):
- Citation coverage: on each report page, the prose paragraphs and list items between "Overview" and "Identified Research Gaps"
  with at least 40 characters are counted, and those with at least one [n] citation (same rule as citationCoverage in
  apps/backend/src/modules/llm/grounding.ts, MIN_CITABLE_CHARS = 40). Checked against the markdown returned for
  7032a9bc (6 of 6 by hand).
- Gaps: Research Gaps page, source "Report-generated", for the account. "N evidence" = source papers linked to the gap;
  "May already be answered (k)" = k possible counter papers.
- The code's own evaluation check uses a target of >= 70% average citation coverage
  (evaluation.service.ts, buildReportCitationCoverageCheck, main 85fd442e).

## Account Nguyễn Đức Hoàng (Q11-Q28)

| Q | Report id | Cited / units | Gaps |
|---|---|---|---|
| Q11 | 7032a9bc | 6 / 6 | 2 |
| Q13 | a53c5d3d | 8 / 8 | 3 |
| Q14 | ce9ad337 | 7 / 7 | 3 |
| Q16 | ed920637 | 7 / 7 | 3 |
| Q17 | b59c6a31 | 8 / 8 | 3 |
| Q19 | 9d96fa10 | 9 / 9 | 3 |
| Q20 | 18eccd72 | 7 / 7 | 3 |
| Q22 | c326ec84 | 6 / 6 | 2 |
| Q25 | adfabfd4 | 7 / 7 | 3 |
| Q28 | d7e7d499 | 7 / 7 | 3 |
| Total | 10 reports | 72 / 72 (100%) | 28 |

Gaps (Research Gaps page, 28 report-generated gaps): 28 / 28 with source papers (8 evidence each);
15 / 28 (53.6%) with possible counter papers ("May already be answered").

## Account Lê Anh Hòa (Q01-Q10), measured 08/12/2026 after the user logged in

| Q | Report id | Cited / units | Gaps | Gaps with possible counter papers |
|---|---|---|---|---|
| Q01 | d851eccb | 7 / 7 | 2 | 2 |
| Q02 | e729da22 | 8 / 8 | 2 | 1 |
| Q03 | 056d6edc | 7 / 7 | 2 | 0 |
| Q04 | 6b3f237b | 7 / 7 | 3 | 0 |
| Q05 | 14ce6599 | 8 / 8 | 2 | 0 |
| Q06 | 449a0c7c | 8 / 8 | 3 | 2 |
| Q07 | e41b0079 | 7 / 7 | 2 | 2 |
| Q08 | 02bfbe3f | 7 / 7 | 3 | 3 |
| Q09 | b037baaf | 6 / 6 | 2 | 2 |
| Q10 | 68415127 | 7 / 7 | 3 | 1 |
| Total | 10 reports | 72 / 72 (100%) | 24 | 13 |

The Research Gaps page of the account also lists 5 report-generated gaps from earlier reports; they are not counted.
Every one of the 24 gaps lists 8 source papers ("8 evidence").

## Batch total (20 reports)

- Report prose units with a citation: 144 / 144 (100%).
- Generated gaps with at least one source paper: 52 / 52 (100%).
- Generated gaps with possible counter papers: 28 / 52 (53.8%).
- Not measured here: whether each cited paper supports the claim (manual check, obj01_manual_check.csv), and the SQL "with_both"
  figure, which also requires a paper of kind "supporting" (the page does not show that kind separately).
