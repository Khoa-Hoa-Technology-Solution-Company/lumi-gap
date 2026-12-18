# OBJ-01 batch 1 run log

- Account: Lê Anh Hòa (production https://lumigap.io.vn), run by the assistant in the in-app browser on 08/12/2026 with the user's approval: 30 questions, Balanced (standard) reports at 50 credits plus one gap analysis per report, at most 2,400 credits.
- Settings for every report: output language English, publication years All Time, reasoning profile Balanced; evidence pack accepted as retrieved (no paper added or removed).
- Balance before the batch: 2,775 credits.
- A ready report copies its gaps into research_gaps by itself (gaps.service.ts fanOutGapsFromReport, no extra credit), so no separate gap analysis is run; the batch costs 50 credits per question.
- Q11 was refused at 17:33 UTC with HTTP 429 "Report creation rate limit exceeded" (REPORT_MAX_PER_HOUR = 10 per account per hour); no credit was charged. The batch continues after the hourly window resets.
- From Q11 the batch continues on a second account, Nguyễn Đức Hoàng (balance before: 1,000 credits), logged in by the user, with the same settings. The metrics query selects the batch by the report ids below, not by account.
- Production was redeployed around 17:40-17:50 UTC (HTTP 502 seen at 17:44 UTC) while Q11 was being prepared; nothing was submitted during the redeploy. With the user's agreement the batch is cut to 20 questions: Q01-Q10 plus Q11, Q13, Q14, Q16, Q17, Q19, Q20, Q22, Q25, Q28, so that every sub-field has at least one question.

| # | Account |
|---|---|
| Q01-Q10 | Lê Anh Hòa |
| Q11, Q13, Q14, Q16, Q17, Q19, Q20, Q22, Q25, Q28 | Nguyễn Đức Hoàng |

| # | Report id | Status | Gap analysis |
|---|---|---|---|
| Q01 | d851eccb-03e3-43ec-a7e5-6079c77577b3 | ready (checked 08/12/2026) | |
| Q02 | e729da22-f5ad-4f9e-a997-ecbdad0e8ff4 | ready (checked 08/12/2026) | |
| Q03 | 056d6edc-3daa-4c3e-95d9-b86b59590c73 | ready (checked 08/12/2026) | |
| Q04 | 6b3f237b-6eae-4f6e-9ebd-04279235713a | ready (checked 08/12/2026) | |
| Q05 | 14ce6599-b731-450b-bbb5-392a323153a0 | ready (checked 08/12/2026) | |
| Q06 | 449a0c7c-e9c0-40ad-bbd1-cdb14e067b7d | ready (checked 08/12/2026) | |
| Q07 | e41b0079-f4b9-40b6-8d0d-132fd2bc200b | ready (checked 08/12/2026) | |
| Q08 | 02bfbe3f-234b-4bf1-a48c-713aa65b7b2d | ready (checked 08/12/2026) | |
| Q09 | b037baaf-f6ad-47dc-b7c0-f9147c72a545 | ready (checked 08/12/2026) | |
| Q10 | 68415127-5765-4776-993b-b2cc5ed92b9b | ready (checked 08/12/2026) | |
| Q11 | 7032a9bc-defb-4528-921e-cbbfb9da4522 | queued 21:20 UTC, account Hoàng | |
| Q13 | a53c5d3d-9d67-470d-b548-c9dd45d9018c | queued 21:24 UTC, account Hoàng | |
| Q14 | ce9ad337-0f37-499f-970b-a88b75bc9266 | queued 21:28 UTC, account Hoàng | |
| Q16 | ed920637-7ab5-438e-8512-072c5e74016e | queued 21:31 UTC, account Hoàng | |
| Q17 | b59c6a31-0a56-4eda-8c80-a0dae4112742 | queued 21:34 UTC, account Hoàng | |
| Q19 | 9d96fa10-c487-4cec-985a-995ccbe30259 | queued 21:37 UTC, account Hoàng | |
| Q20 | 18eccd72-f9d5-43fb-b2c9-353fcc93e2e2 | queued 21:40 UTC, account Hoàng | |
| Q22 | c326ec84-bc02-40af-9203-f2f9283da662 | queued 21:43 UTC, account Hoàng | |
| Q25 | adfabfd4-0ae7-4dd8-bcc4-38df99d8b384 | queued 21:46 UTC, account Hoàng | |
| Q28 | d7e7d499-04d0-4036-9a25-5c53086752eb | queued 21:49 UTC, account Hoàng | |

At 21:50 UTC: Q11-Q25 shown Ready on the account's report list, Q28 Generating. Balance after the batch: 500 credits on account Hoàng (10 x 50).

At the measurement on 08/12/2026 all 20 reports were ready (obj01_ui_measurement.md).
