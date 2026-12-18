import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Research_Component_Report_v2.docx"
OUT = sys.argv[1]
TOPIC = "Evidence-Checked Research-Gap Detection"

REFS = [
    "[1] D. R. Swanson, \"Fish oil, Raynaud's syndrome, and undiscovered public knowledge,\" Perspectives in Biology and Medicine, vol. 30, no. 1, pp. 7-18, 1986.",
    "[2] P. Lewis et al., \"Retrieval-augmented generation for knowledge-intensive NLP tasks,\" in Advances in Neural Information Processing Systems (NeurIPS), 2020.",
    "[3] J. Priem, H. Piwowar, and R. Orr, \"OpenAlex: A fully-open index of scholarly works, authors, venues, institutions, and concepts,\" arXiv:2205.01833, 2022.",
    "[4] Z. Ji et al., \"Survey of hallucination in natural language generation,\" ACM Computing Surveys, vol. 55, no. 12, 2023.",
    "[5] Q. Wang, D. Downey, H. Ji, and T. Hope, \"SciMON: Scientific inspiration machines optimized for novelty,\" in Proc. ACL, 2024.",
    "[6] C. Si, D. Yang, and T. Hashimoto, \"Can LLMs generate novel research ideas? A large-scale human study with 100+ NLP researchers,\" arXiv:2409.04109, 2024.",
]

b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["18/11/2026", "A", "Nguyen Duc Hoang", "First version on the SEP490 Research Component template v2: RC-1..RC-4 drafted for the research-gap detection module (topic chosen by the team on 18/11/2026); RC-5 and RC-6 wait for the experiment. Supervisor confirmation of RC-1..RC-4: TBD."],
    ["03/12/2026", "M", "Nguyen Duc Hoang", "Sub-sections 1.1-6.4 added as in the SEP490 Research Component sample; research tasks RT-1..RT-4 listed (owners TBD); results still not run."],
    ["08/12/2026", "M", "Nguyen Duc Hoang", "Aligned with WF-02 on main 03a03b5c (Report 3): a gap is used once the project team records team support (BR-95, BR-96); expert validation is optional (BR-09). The scope sentence of section 1 and sections 1.1 and 6.2 reworded; the research design is unchanged."],
])
heads = b.headings()
rc_title = next(h for h in heads if h.startswith("II."))
b.rename_heading(rc_title, f"II. Research Component: {TOPIC}")
b.fill(f"II. Research Component: {TOPIC}", [
    ("p", "This component studies one module of LumiGap: how research-gap candidates are produced and filtered before the project team assesses them (WF-02; FR-17, FR-92; BR-08, BR-95; AI-02); expert validation is optional (FR-20, BR-09). "
          "Sections 1-4 must be confirmed by the supervisor before the experiment starts; sections 5 and 6 are completed when results exist. Product details are in Reports 1-5 and are referenced, not repeated."),
])

b.fill("1. Research Introduction (RC-1)", [
    ("h3", "1.1 Background and Problem"),
    ("p", "**Context.** Large language models can read many papers quickly and propose research directions, and recent studies test whether such ideas are novel and feasible [5], [6]. Retrieval-augmented generation grounds the output in retrieved documents [2], but models still produce plausible statements that the sources do not support [4]. The idea of finding knowledge that the literature implies but does not state goes back to literature-based discovery [1]."),
    ("p", "**Problem.** In LumiGap a research gap is a candidate under-explored question shown to undergraduate researchers (PB-02). A gap that is not real wastes the project team's review time (and an expert's time when expert validation is requested) and can mislead a student. The product therefore adds two checks after the LLM: a statistical observed/expected test on corpus counts (BR-08, Report 4 section 3.3 A2) and a global check on OpenAlex counts [3] with a search for papers that may already answer the gap. Whether these checks improve the gaps that experts accept has not been measured."),
    ("h3", "1.2 Research Question"),
    ("table", "Research questions", ["RQ", "Alternatives compared", "Metric", "Context", "Product link"], [
        ["RQ-1", "A: LLM candidates from the evidence pack only (baseline). B: A + local observed/expected test (maxRatio 0.5, alpha 0.05 with Bonferroni correction). C: B + global OpenAlex veto and possible-counter search (current pipeline).",
         "Precision of candidates judged genuine by two experts; number of candidates kept per topic", "Computing and software topics of the LumiGap corpus; same topics, evidence packs and model for A, B and C", "PB-02, FR-17, BR-08, AI-02"],
        ["RQ-2", "Observed/expected ratio and p-value of the local test versus the expert decision (VALIDATED or REJECTED)",
         "Area under the ROC curve; precision at the current threshold", "Gaps that reached an expert decision through FR-20", "FR-20, BR-09"],
    ], [8, 34, 20, 22, 16], 9),
    ("h3", "1.3 Objectives and Scope"),
    ("p", "**Objective.** Measure how much each check improves the share of gap candidates that experts judge genuine, and whether the statistical signal agrees with expert decisions."),
    ("p", "**Scope.** In scope: candidate generation and filtering in the gap pipeline. Out of scope: report generation, research directions, the Gap Closure Protocol and the quality of the user interface. The result applies to the computing topics and the model version used; it is not a claim about other disciplines (LI-03)."),
    ("p", "**Significance.** For users: fewer false gaps reach experts and students. For the product: evidence to keep, tune or remove a check, recorded as a change to ADR or BR-08."),
])

b.fill("2. Research Plan (RC-2)", [
    ("table", "Research plan", ["Item", "Plan"], [
        ["Research approach", "Experimental comparison of three pipeline configurations on the same inputs (RQ-1) and a correlation study on existing expert decisions (RQ-2). It fits because the configurations already exist as steps of one pipeline and can be switched without changing the rest of the system."],
        ["Data", "Topics: TBD (proposed 20 computing topics from the corpus, chosen by the team before generation). Candidates: produced by configurations A, B and C for each topic. Labels: two members with research experience or two verified lecturers label each candidate genuine / not genuine without knowing the configuration; disagreements are settled by the supervisor. RQ-2 uses gaps already decided through FR-20. All data stay in the LumiGap database; no personal data is used."],
        ["Resources", "Gemini API quota for about 60 analysis runs (20 topics x 3 configurations); OpenAlex API key for global counts (shared daily credit budget); one test machine with the Docker stack."],
        ["Research tasks in R2", "Under WP2 (research discovery and intelligence) and WP6 (verification); estimates TBD (not in the 284 MD baseline)."],
        ["Risks and fallback", "Too few expert labels: reduce to 10 topics and report the wider uncertainty. OpenAlex quota exhausted: run configuration C on fewer topics and mark it. Too few FR-20 decisions for RQ-2: report RQ-2 as not answerable yet."],
        ["Expected outputs and success indicators", "A labelled candidate set, the precision of A, B and C with spread, and a decision on each check. Success: the comparison is complete and repeatable; a configuration is preferred only if it meets the decision criterion in section 4."],
    ], [24, 76], 9),
    ("h3", "2.1 Research Tasks"),
    ("table", "Research tasks", ["Task", "Content", "Output", "Owner"], [
        ["RT-1", "Choose and fix the topic list before any generation", "Topic list committed in the repository", "TBD"],
        ["RT-2", "Run configurations A, B and C on every topic with the same model version and evidence packs", "Candidate files per configuration, experiment commit recorded", "TBD"],
        ["RT-3", "Label every candidate blind by two labellers; supervisor settles disagreements; report Cohen's kappa", "Labelled candidate set", "TBD"],
        ["RT-4", "Compute precision with intervals, analyse errors and record the decision on each check (ADR or BR-08)", "Results table (section 5), ADR or BR-08 change", "TBD"],
    ], [10, 46, 30, 14], 9),
])

b.fill("3. Literature Review (RC-3)", [
    ("h3", "3.1 Search Method"),
    ("p", "**Search.** Planned sources: Google Scholar, ACL Anthology, ACM Digital Library and official OpenAlex documentation; keywords \"literature-based discovery\", \"research gap\", \"LLM research ideation\", \"retrieval-augmented generation\", \"hallucination\"; years 1986 and 2018-2026. The numbers of sources found, screened and read in full: TBD. "
          "Every source below must be opened and read by a member before submission; a source that cannot be found is removed."),
    ("table", "Source selection", ["Step", "Number of sources"], [
        ["Found by the keywords", "TBD (search not yet recorded)"], ["Kept after reading title and abstract", "TBD"], ["Read in full by a member", "TBD"],
    ], [60, 40], 9),
    ("h3", "3.2 Comparison of Approaches"),
    ("table", "Approaches compared", ["Approach", "How it works", "Published results", "Strengths", "Limitations for our problem", "Source"], [
        ["Literature-based discovery", "Links concepts that co-occur with a shared middle term but never with each other", "Classic case: a hypothesis later confirmed by experiments", "Explicit, explainable connections", "Needs curated concepts; does not check whether the link is already studied", "[1]"],
        ["Retrieval-augmented generation", "The model answers from retrieved passages", "Improves factual tasks over a model without retrieval", "Grounds output in sources", "Grounding does not prove that a gap is under-explored", "[2], [4]"],
        ["LLM idea generation with novelty optimisation", "Generates ideas and pushes them away from retrieved prior work", "Ideas judged more novel by automatic and human checks", "Targets novelty directly", "Novelty is judged against a sample of papers, not against corpus counts", "[5]"],
        ["Human evaluation of LLM research ideas", "Experts rate LLM and human ideas blind", "LLM ideas rated more novel but slightly less feasible", "Large blind human study", "Ideas, not evidence-checked gaps; NLP only", "[6]"],
        ["Bibliometric co-occurrence counts", "Compares observed and expected topic co-occurrence in an index", "Used in LumiGap with OpenAlex counts", "Cheap, transparent statistics", "Counts depend on topic tagging quality", "[3]"],
    ], [16, 20, 18, 14, 22, 10], 9),
    ("p", "**Metrics in prior work.** Human ratings of novelty and feasibility [6], automatic novelty against retrieved papers [5] and factual accuracy of generated text [2], [4]. This study uses precision against expert labels, which matches how a gap list is used: experts read the candidates."),
    ("h3", "3.3 Fit–Gap"),
    ("p", "**Fit-Gap.** Fit: prior work shows that LLMs can propose novel ideas and that retrieval helps grounding. Gap: no work we found measures whether a statistical under-exploration check on corpus counts increases the share of genuine gaps that experts accept. This is what RQ-1 tests."),
])

b.fill("4. Methodology and Evaluation Design (RC-4)", [
    ("p", "The pipeline and the under-explored test are described in Report 4, section 3.3 (A1, A2). Configurations A and B are obtained by disabling the global step, or the global and local steps, in the gap pipeline for the experiment run only."),
    ("fig", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fig", "RC_Evaluation_Flow.png"), "Evaluation flow for RQ-1", 16),
    ("table", "Evaluation design", ["Item", "Content"], [
        ["Research question", "RQ-1 (main); RQ-2 (secondary)"],
        ["Alternatives (version, key parameters)", "A: LLM only. B: A + local test (GAP_UNDEREXPLORED maxRatio 0.5, alpha 0.05, Bonferroni over k probes). C: B + global OpenAlex veto and possible-counter search. Same model version (GEMINI_MODEL_DEEP), prompt version and evidence pack for all."],
        ["Baseline", "Configuration A"],
        ["Metrics (name, formula, unit)", "Precision = genuine candidates / all candidates kept (per configuration, with 95% bootstrap interval); kept candidates per topic (count); RQ-2: ROC AUC of the ratio against expert decisions."],
        ["Data or test scenario", "TBD topic list (proposed 20 computing topics), fixed before the run; candidates labelled blind by two people; Cohen's kappa reported for agreement."],
        ["Tuning / evaluation split", "Thresholds are the current product values and are not tuned in this study; if tuning is added later it uses topics separate from the evaluation topics."],
        ["Environment (machine, library versions, number of runs)", "Docker stack on main at the experiment commit (to be recorded); one run per topic and configuration, repeated twice on 5 topics to estimate LLM variation."],
        ["Decision criterion (link NFR-xx)", "Keep a check if it raises precision over the previous configuration and the intervals do not overlap, without removing more than half of the genuine candidates; otherwise record it as not shown to help (links AI-02 acceptance threshold, currently TBD)."],
        ["Threats to validity and mitigation", "Few topics (report intervals); labeller bias (blind labels, two labellers, supervisor tie-break); LLM randomness (repeated runs on a subset); topic tagging errors in counts (report them in the error analysis)."],
    ], [26, 74], 9),
    ("h3", "4.1 Data Collection and Preparation"),
    ("p", "The topic list (TBD; proposed 20 computing topics of the LumiGap corpus) is fixed before generation. For each topic configurations A, B and C produce candidates from the same evidence pack; two labellers mark each candidate genuine or not genuine without knowing the configuration, and the supervisor settles disagreements. RQ-2 uses the gaps that already reached an expert decision through FR-20. No personal data is used; all data stay in the LumiGap database."),
    ("h3", "4.2 Threshold Tuning"),
    ("p", "No threshold is tuned in this study: the checks use the current product values (GAP_UNDEREXPLORED maxRatio 0.5, alpha 0.05 with Bonferroni correction). If tuning is added later, it uses topics separate from the evaluation topics."),
])

b.fill("5. Experiments and Results (RC-5)", [
    ("h3", "5.1 Setup Actually Run"),
    ("p", "Not run yet. The experiment starts after the supervisor confirms sections 1-4; the commit, model version and number of runs will be recorded here."),
    ("h3", "5.2 Results"),
    ("p", "No result is reported. The table is filled from the experiment output files, which will be kept in the repository with the experiment commit."),
    ("table", "Results (to be filled after the experiment)", ["Alternative", "Precision", "Kept per topic", "Genuine kept", "Runs"], [
        ["A (baseline): LLM only", "–", "–", "–", "–"], ["B: + local test", "–", "–", "–", "–"], ["C: + global veto (current)", "–", "–", "–", "–"],
    ], [34, 16, 18, 16, 16], 9),
    ("h3", "5.3 Error Analysis"),
    ("p", "To be written after the experiment: candidates kept by a check but labelled not genuine, and genuine candidates removed by a check, grouped by cause (for example topic tagging errors in the counts)."),
    ("table", "Error types (to be filled after the experiment)", ["Type", "Example", "Count", "Likely cause"], [
        ["Kept by a check but not genuine", "–", "–", "–"], ["Genuine but removed by a check", "–", "–", "–"],
    ], [28, 32, 12, 28], 9),
    ("h3", "5.4 Comparison with Published Results"),
    ("p", "To be written after the experiment, against the related work in section 3.2."),
    ("h3", "5.5 Effect on the Product"),
    ("p", "None yet: LumiGap keeps the current pipeline (configuration C) until the result is known."),
    ("table", "Cost of each configuration (to be filled after the experiment)", ["Configuration", "Time per analysis (median)", "LLM and OpenAlex calls per analysis"], [
        ["A (baseline): LLM only", "–", "–"], ["B: + local test", "–", "–"], ["C: + global veto (current)", "–", "–"],
    ], [40, 30, 30], 9),
])

b.fill("6. Discussion, Conclusion and Future Work (RC-6)", [
    ("h3", "6.1 Answer to the Research Question"),
    ("p", "RQ-1 and RQ-2 cannot be answered yet because the experiment has not been run. The final version will answer each RQ directly, including the case where a check is not better than the baseline."),
    ("h3", "6.2 Meaning for the Product"),
    ("p", "Until the result is known, every gap candidate stays advisory: a research question is derived only after the project team has reviewed the evidence and recorded team support (BR-95, BR-96), and expert validation stays available as an optional check (BR-09)."),
    ("h3", "6.3 Limitations"),
    ("p", "The planned study covers a limited number of topics, one model version and computing topics only (LI-03); its result will not be claimed for other disciplines."),
    ("h3", "6.4 Conclusion and Future Work"),
    ("p", "Next steps: supervisor confirmation of sections 1-4, then tasks RT-1 to RT-4; the decision on each check is recorded as a change to an ADR or to BR-08."),
])

b.fill("III. References", [("p", r) for r in REFS] + [("p", "Status: candidate sources; each must be opened and read by a member before submission.")])
print("left-over guidance:", b.check_clean())
b.save(OUT)
print("saved", OUT, "tables", b.n_tab)
