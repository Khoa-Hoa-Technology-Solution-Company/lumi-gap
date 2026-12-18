# LumiGap – Plan to measure AI-01..AI-06 and set their acceptance thresholds

Prepared 05/12/2026 for the team and the supervisor. Code reference: main a81873c5.
Status: **plan only. Nothing has been measured, and no threshold is set.** Report 3 keeps "TBD" until the team and the supervisor agree a number from these measurements.

## 1. Why a measurement comes first

Report 3 (section "AI features") lists six AI features whose acceptance threshold is TBD. A threshold the team cannot measure is not checkable, so the order is:

1. Fix a metric and a small gold set for each feature (this plan, `AI_Gold_Cases.xlsx`).
2. Run the feature once on the gold set with a real AI key and record the outputs (`collect.py` for AI-01..AI-03; by hand for AI-04..AI-06).
3. Two members label the outputs independently, then settle disagreements (the supervisor decides when they cannot agree).
4. Compute the baseline with a 95% bootstrap interval (`score.py`).
5. Meet the supervisor and agree each threshold. Write it in Report 3 and the measured result in Report 5.

Proposed rule for step 5 (the team may choose another): threshold = lower bound of the 95% interval of the measured baseline, rounded down to 0.05, unless the supervisor asks for a higher target. Then the current version passes by construction, and later versions are checked against it.

## 2. Metric per feature

| AI | Feature (Report 3) | Metric | Gold set | Unit labelled | Collected by |
|---|---|---|---|---|---|
| AI-01 | Evidence-grounded report | **Claim support rate** = claims labelled SUPPORTED / all claims. A claim is a sentence of the report body that states a fact about the literature. A claim with no citation counts as NOT_SUPPORTED. Also recorded, not thresholded: the system's own citation coverage (`groundingChecks.citationCoverage.pct`). | 15 research questions | Each claim, checked against the abstract (or full text) of the cited paper | `collect.py ai01` |
| AI-02 | Research-gap analysis | **Genuine-gap precision** = candidates labelled GENUINE / candidates shown. Report also Cohen's kappa of the two labellers. | 20 topics (the RQ-1 topic list of the Research Component, once fixed) | Each candidate gap | `collect.py ai02` |
| AI-03 | Opt-in LLM re-rank | **nDCG@10** of the re-ranked order and of the vector order on the same query, with graded relevance 0/1/2. Threshold form: re-rank nDCG@10 ≥ vector nDCG@10 (no loss), or a minimum gain. | 20 search queries | Each (query, paper) pair in the union of both top-20 lists | `collect.py ai03` |
| AI-04 | AI paper review and format check | **Format-issue recall** = known issues found / known issues planted; **false findings per PDF**. | 10 PDFs, each with a list of known format issues | Each known issue, each reported finding | By hand (Paper tools > Format check) |
| AI-05 | Project AI assistant | **Grounded answer rate** = answers labelled GROUNDED / answers. GROUNDED: every factual statement is backed by a cited project source. | 20 questions on one seeded project with fixed papers | Each answer | By hand (project chat) |
| AI-06 | Screening suggestions | **Agreement with the human decision** (% and Cohen's kappa) on include / exclude. | 30 papers with an agreed human decision under fixed criteria | Each paper | By hand (screening round > AI suggestion) |

AI-02 is also the research question RQ-1 of the Research Component. Its experiment (configurations A, B, C, blind labels) is the full version of this measurement; the AI-02 threshold should be taken from that experiment, and this sheet can hold configuration C only if the experiment is not run in time.

## 3. Labelling rules

- Two members label every unit without seeing each other's labels; a member who wrote a gold case does not label its output alone.
- Labels per sheet: AI-01 SUPPORTED / PARTIAL / NOT_SUPPORTED / NOT_A_CLAIM (a sentence that states no fact about the literature, such as a heading or a transition, is NOT_A_CLAIM and left out; PARTIAL counts as not supported and is reported apart); AI-02 GENUINE / NOT_GENUINE / UNSURE (UNSURE counts as not genuine); AI-03 relevance 0 / 1 / 2; AI-05 GROUNDED / NOT_GROUNDED; AI-06 INCLUDE / EXCLUDE.
- After independent labelling, fill the `final` column by discussion; the supervisor settles what the two cannot agree.
- Record who labelled and the date in the sheet. Keep the raw outputs (`runs/` folder) unchanged as evidence.

## 4. Run setup

- Environment: the clean-install stack of Report 6 (main a81873c5) with the demo seed, or staging when it exists. Record the commit, the model (`GEMINI_MODEL_FAST`, `GEMINI_MODEL_DEEP`) and the date in the `Run` sheet.
- AI key: a new Gemini key placed in `.env` by a member. The key pasted in chat earlier must be revoked.
- Account: the seeded student account (it has enough credits). Credentials are read from environment variables, never stored in the scripts.
- A report costs credits and Gemini quota: 15 reports, 20 gap analyses and 20 re-ranked searches fit in one day of the free tier only if run in batches; `collect.py` waits between calls and can resume.

## 5. Commands

```
pip install openpyxl
$env:LUMIGAP_EMAIL = "<seeded student e-mail>"
$env:LUMIGAP_PASSWORD = "<its password>"
python collect.py --base http://localhost:4000 --book AI_Gold_Cases.xlsx ai01
python collect.py --base http://localhost:4000 --book AI_Gold_Cases.xlsx ai02
python collect.py --base http://localhost:4000 --book AI_Gold_Cases.xlsx ai03
python score.py --book AI_Gold_Cases.xlsx
```

`collect.py` reads the gold cases, calls the API, saves each raw response under `runs/<feature>/`, and writes the units to label (claims, candidate gaps, query–paper pairs) into the workbook. `score.py` reads the labels and prints each metric with its 95% interval and the agreement between labellers, and writes them to the `Summary` sheet.

## 6. What goes into the reports afterwards

| Report | Change |
|---|---|
| R3 | Each "Acceptance threshold … TBD" replaced by the agreed metric and number, with the date of the supervisor meeting |
| R5 | A run row (RUN-17…) per feature: commit, model, gold set size, result, interval, pass or fail against the threshold; the workbook and `runs/` as evidence |
| R7 | Chapter VI result for OBJ-01 and the AI rows, inherited from R3 and R5 |
| Research Component | AI-02 / RQ-1 results table, if the experiment is run |

## 7. Who does what

| Step | Owner (team to confirm) |
|---|---|
| Write gold cases (questions, topics, queries, PDFs, project questions, screening set) | Team, one member per feature |
| Run `collect.py`, keep `runs/` | Documentation lead |
| Independent labelling (2 per feature) | Two members other than the case author |
| Settle disagreements | Supervisor |
| Agree thresholds | Team and supervisor |
