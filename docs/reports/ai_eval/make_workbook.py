"""Creates AI_Gold_Cases.xlsx: one sheet of gold cases and one sheet of units to label per AI feature.
Run once: python make_workbook.py  (refuses to overwrite an existing workbook)."""
import os
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "AI_Gold_Cases.xlsx")
HEAD = PatternFill("solid", fgColor="FFF0DF")
BOLD = Font(bold=True, color="C24D08")

# sheet -> (columns, widths, number of blank case rows, label column -> allowed values)
SHEETS = {
    "AI-01 Cases": (["case_id", "query", "topic", "year_from", "year_to", "language", "author", "report_id", "status", "citation_coverage_pct", "note"],
                    [9, 60, 24, 9, 9, 9, 14, 38, 10, 12, 30], 15, {}),
    "AI-01 Claims": (["case_id", "claim_no", "claim", "cited_papers", "label_a", "label_b", "final", "labeller_a", "labeller_b", "comment"],
                     [9, 9, 80, 40, 15, 15, 15, 12, 12, 30], 0, {"label_a": "SUPPORTED,PARTIAL,NOT_SUPPORTED,NOT_A_CLAIM", "label_b": "SUPPORTED,PARTIAL,NOT_SUPPORTED,NOT_A_CLAIM", "final": "SUPPORTED,PARTIAL,NOT_SUPPORTED,NOT_A_CLAIM"}),
    "AI-02 Topics": (["case_id", "topic", "year_from", "year_to", "author", "analysis_id", "status", "candidates", "note"],
                     [9, 50, 9, 9, 14, 38, 10, 11, 30], 20, {}),
    "AI-02 Candidates": (["case_id", "gap_no", "title", "description", "supporting_papers", "label_a", "label_b", "final", "labeller_a", "labeller_b", "comment"],
                         [9, 8, 40, 70, 30, 14, 14, 14, 12, 12, 30], 0, {"label_a": "GENUINE,NOT_GENUINE,UNSURE", "label_b": "GENUINE,NOT_GENUINE,UNSURE", "final": "GENUINE,NOT_GENUINE,UNSURE"}),
    "AI-03 Queries": (["case_id", "query", "author", "vector_top20", "rerank_top20", "note"],
                      [9, 50, 14, 50, 50, 30], 20, {}),
    "AI-03 Judgements": (["case_id", "paper_id", "title", "rank_vector", "rank_rerank", "rel_a", "rel_b", "final", "labeller_a", "labeller_b"],
                         [9, 38, 70, 11, 11, 8, 8, 8, 12, 12], 0, {"rel_a": "0,1,2", "rel_b": "0,1,2", "final": "0,1,2"}),
    "AI-04 PDFs": (["case_id", "pdf_file", "format_preset", "known_issues (one per line)", "known_count", "found_known", "false_findings", "author", "note"],
                   [9, 30, 16, 60, 11, 11, 13, 14, 30], 10, {}),
    "AI-05 Questions": (["case_id", "project", "question", "answer (paste)", "sources cited", "label_a", "label_b", "final", "labeller_a", "labeller_b", "comment"],
                        [9, 20, 50, 70, 30, 15, 15, 15, 12, 12, 30], 20, {"label_a": "GROUNDED,NOT_GROUNDED", "label_b": "GROUNDED,NOT_GROUNDED", "final": "GROUNDED,NOT_GROUNDED"}),
    "AI-06 Screening": (["case_id", "paper_title", "criteria_version", "human_decision", "ai_suggestion", "note"],
                        [9, 70, 14, 15, 15, 30], 30, {"human_decision": "INCLUDE,EXCLUDE", "ai_suggestion": "INCLUDE,EXCLUDE"}),
}

README = [
    "LumiGap AI acceptance thresholds - gold cases and labels. See AI_Acceptance_Threshold_Plan.md.",
    "Nothing in this workbook is a measured result until the Run sheet is filled and the labels are final.",
    "Sheets ending in 'Cases', 'Topics', 'Queries', 'PDFs', 'Questions', 'Screening': the team writes the gold cases (case_id, input columns, author).",
    "Sheets 'AI-01 Claims', 'AI-02 Candidates', 'AI-03 Judgements': filled by collect.py; two members label (label_a, label_b / rel_a, rel_b), then 'final' after discussion.",
    "AI-04, AI-05, AI-06: run by hand in the web app and paste the output or the counts.",
    "Summary: written by score.py. Run: commit, model, date and AI key owner of each collection run.",
]


def main():
    if os.path.exists(OUT):
        sys.exit(f"{OUT} exists; not overwritten")
    wb = Workbook()
    ws = wb.active
    ws.title = "README"
    for i, line in enumerate(README, start=1):
        ws.cell(i, 1, line)
    ws.column_dimensions["A"].width = 140
    run = wb.create_sheet("Run")
    for j, h in enumerate(["feature", "date", "commit", "GEMINI_MODEL_FAST", "GEMINI_MODEL_DEEP", "base_url", "account", "run_by", "raw_folder", "note"], start=1):
        run.cell(1, j, h)
    for name, (cols, widths, rows, lists) in SHEETS.items():
        s = wb.create_sheet(name)
        for j, (h, w) in enumerate(zip(cols, widths), start=1):
            c = s.cell(1, j, h)
            c.fill, c.font = HEAD, BOLD
            c.alignment = Alignment(wrap_text=True, vertical="top")
            s.column_dimensions[c.column_letter].width = w
        prefix = name.split()[0].replace("AI-", "A")
        for i in range(rows):
            s.cell(i + 2, 1, f"{prefix}-{i + 1:02d}")
        for col, values in lists.items():
            j = cols.index(col) + 1
            letter = s.cell(1, j).column_letter
            dv = DataValidation(type="list", formula1=f'"{values}"', allow_blank=True)
            s.add_data_validation(dv)
            dv.add(f"{letter}2:{letter}2000")
        s.freeze_panes = "B2"
    summ = wb.create_sheet("Summary")
    for j, h in enumerate(["feature", "metric", "n", "value", "ci95_low", "ci95_high", "agreement", "kappa", "computed_at", "note"], start=1):
        summ.cell(1, j, h)
    wb.save(OUT)
    print("saved", OUT)


if __name__ == "__main__":
    main()
