"""Convert the Report 5 test workbook to the SEP490 Test Cases workbook v2 (Commitment, Test Cases, Demo Scenarios,
Test Runs, Test Statistics). Only facts already recorded in the old workbook and in Report 5 are copied; nothing is
added that was not run. Usage: python build_tc_v2.py <out.xlsx>"""
import re, sys
import openpyxl
from openpyxl.formula.translate import Translator

TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report5_Test_Cases_v2.xlsx"
OLD = r"D:\K9\lumi-gap-docs\docs\reports\LumiGap_Report5_Test_Report.xlsx"
OUT = sys.argv[1]

old = openpyxl.load_workbook(OLD)
PLANNED = "Planned (to be written after Review 2)"

# ---------------- read the old workbook
cases, groups, order = {}, {}, []
for sname in ["WF01", "WF02", "WF03", "WF04", "WF05"]:
    ws = old[sname]
    hdr_row = next(r for r in range(1, 20) if str(ws.cell(r, 1).value or "").strip() == "Test Case ID")
    hdr = {str(ws.cell(hdr_row, c).value).strip(): c for c in range(1, ws.max_column + 1) if ws.cell(hdr_row, c).value}
    g = lambda r, name: (str(ws.cell(r, hdr[name]).value).strip() if name in hdr and ws.cell(r, hdr[name]).value is not None else "")
    rnd = [c for n, c in sorted(hdr.items(), key=lambda x: x[1]) if n.startswith("Round")]
    cur = None
    for r in range(hdr_row + 1, ws.max_row + 1):
        a = str(ws.cell(r, 1).value or "").strip()
        if not a:
            continue
        if not a.startswith("TC-"):
            cur = a
            continue
        rounds = []
        for c in rnd:
            v = str(ws.cell(r, c).value or "").strip()
            d = str(ws.cell(r, c + 1).value or "").strip()
            t = str(ws.cell(r, c + 2).value or "").strip()
            rounds.append((v, d, t))
        cases[a] = {"wf": "WF-0" + sname[-1], "group": cur, "desc": g(r, "Test Case Description"), "proc": g(r, "Test Case Procedure"),
                    "exp": g(r, "Expected Results"), "pre": g(r, "Pre-conditions"), "note": g(r, "Note"), "owner": g(r, "Owner"),
                    "auto": g(r, "Automation"), "file": g(r, "Existing test file"), "trace": g(r, "Traceability"), "rounds": rounds}
        order.append(a)
print("old cases", len(cases))
assert len(cases) == 79, len(cases)

FEAT = {"F01": "FR-14", "F02": "FR-15", "F03": "FR-16", "F04": "FR-17", "F05": "FR-18", "F06": "FR-20", "F07": "FR-48", "F08": "FR-49",
        "F09": "FR-50", "F10": "FR-43", "F11": "FR-45", "F12": "FR-44", "F13": "FR-32", "F14": "FR-33", "F15": "FR-31"}
FBR = {"F01": "BR-01", "F02": "BR-03, BR-06", "F03": "BR-04, BR-07", "F04": "BR-03, BR-06, BR-08", "F05": "BR-07", "F06": "BR-09",
       "F07": "BR-01", "F08": "BR-12", "F09": "BR-12", "F10": "BR-13", "F11": "BR-13", "F12": "BR-13", "F13": "BR-04", "F14": "BR-16", "F15": "BR-04"}
TRANS = {"ST01": "Report: queued -> generating", "ST02": "Report: generating -> ready", "ST03": "Report: generating -> failed", "ST04": "Report: queued -> failed (stuck-job sweep)",
         "ST05": "GapAnalysis: queued -> analyzing", "ST06": "GapAnalysis: analyzing -> ready", "ST07": "GapAnalysis: analyzing -> failed", "ST08": "GapAnalysis: queued -> failed",
         "ST09": "ReviewRequest: REQUESTED -> ACCEPTED", "ST10": "ReviewRequest: REQUESTED -> DECLINED", "ST11": "ReviewRequest: REQUESTED -> EXPIRED",
         "ST12": "ReviewRequest: ACCEPTED -> IN_REVIEW", "ST13": "ReviewRequest: IN_REVIEW -> COMPLETED", "ST14": "ReviewRequest: IN_REVIEW -> REVISION_REQUESTED",
         "ST15": "ReviewRequest: REVISION_REQUESTED -> RESUBMITTED", "ST16": "Submission: submitted -> ready_for_review", "ST17": "Submission: ready_for_review -> under_review",
         "ST18": "VerificationEvidence: (new) -> PENDING", "ST19": "VerificationEvidence: PENDING -> VERIFIED", "ST20": "VerificationEvidence: PENDING -> NEEDS_MORE_INFORMATION",
         "ST21": "VerificationEvidence: PENDING -> REJECTED", "ST22": "VerificationEvidence: PENDING / NEEDS_MORE_INFORMATION -> INVALIDATED",
         "ST23": "PaymentOrder: (new) -> pending", "ST24": "PaymentOrder: pending -> paid"}
NFR = {"N1": ("NFR-04", "Retry and refund", "Integration", "Other"), "N2": ("NFR-07", "Rate limiting", "Integration", "Boundary value"),
       "N3": ("NFR-02", "Webhook integrity", "Integration", "Equivalence partitioning"), "N4": ("NFR-08", "Evidence preview latency", "System", "Other"),
       "N5": ("NFR-01", "Session tokens", "Integration", "State transition")}
WFNAME = {"WF-01": "Generate an evidence-grounded analytical report", "WF-02": "Analyze research gaps and validate them with experts",
          "WF-03": "Submit a manuscript for peer review and revise it", "WF-04": "Verify a lecturer's academic position",
          "WF-05": "Top up credits through PayOS (supporting flow, former WF-05)"}


def item_of(tid):
    """(Covers, Type, Level, Technique, Related)"""
    m = re.match(r"TC-F(\d\d)-0(\d)", tid)
    if m:
        f = "F" + m.group(1)
        typ, tech = {"1": ("Feature: main path", "Use case testing"), "2": ("Feature: data or rule", "Boundary value"),
                     "3": ("Feature: exception or permission", "Equivalence partitioning")}[m.group(2)]
        return "F-" + m.group(1), typ, "Integration", tech, f"{FEAT[f]}; {FBR[f]}"
    m = re.match(r"TC-(ST\d\d)", tid)
    if m:
        return "ST-" + m.group(1)[2:], "State transition", "Integration", "State transition", TRANS[m.group(1)]
    m = re.match(r"TC-WF0(\d)", tid)
    if m:
        return "WF-0" + m.group(1), "E2E workflow", "System", "Use case testing", f"WF-0{m.group(1)}; DS-0{m.group(1)}a, DS-0{m.group(1)}b"
    m = re.match(r"TC-(N\d)", tid)
    n = NFR[m.group(1)]
    return n[0], "NFR", n[2], n[3], n[0]


def status(v):
    return v if v in ("Passed", "Failed", "N/A") else ("Pending" if v == PLANNED else "")


from tc_extra import EXTRA, RESULTS, RUN05, DEFECTS, RUN_NOTE, RUN06, NEW06, API_LEVEL_ALT
NEW_IDS = []
wb = openpyxl.load_workbook(TPL)

# ---------------- Cover
cv = wb["Cover"]
cv["B4"] = "LumiGap - An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers"
cv["F4"] = "Nguyen Duc Hoang"
cv["B5"] = "FA26SE004"
cv["F5"] = "03/12/2026"
cv["F6"] = "2.5"
cv["B7"] = "Rounds 1-2: branch test/report5-committed-cases (main a4b8c28 plus the committed tests and the DFID-01 fix); re-checked on main 15d04066"
roc = [["26/10/2026", "1.0", "Whole document", "A", "Test plan with 79 planned test cases (Review 2 Commitment).", "Review 2 Commitment (BM04 v1.0)"],
       ["09/11/2026", "1.1", "Test cases, results", "M", "Rounds 1 and 2 of the committed test cases recorded (73 automated cases; DFID-01 found and fixed on the branch).", "test_runs/report5_final.log, report5_after_fix.log"],
       ["30/11/2026", "2.0", "Whole document", "M", "Moved to the SEP490 Test Cases workbook v2: sheets Commitment, Demo Scenarios and Test Runs added; each case has Covers, Type, Level and Technique. No result changed.", "SEP490_Report5_Test_Cases_v2"],
       ["30/11/2026", "2.1", "Test Cases", "A", "60 test cases added (TC-F01-04 .. TC-F15-07) so that each mandatory feature reaches the v2 minimum of 7; the -05/-06 Component cases point to unit cases run on 09/11/2026; the other 34 are AI-drafted, awaiting review and not run (3 are TODO placeholders).", "Guideline sheet, section 3"],
       ["30/11/2026", "2.2", "Test Cases, Test Runs", "M", "Run RUN-05 of 16 added API cases on main af8ba020: 14 passed, 2 failed (TC-F07-05 DFID-02, TC-F12-05 DFID-03); TC-F12-05 redefined (institutional e-mail) because the institution case duplicated TC-F12-02.", "test_runs/report5_v2_added.log"],
       ["01/12/2026", "2.3", "Test Cases, Test Runs", "M", "RUN-06 on main 7e66d811: 30 added cases, 28 passed, 2 failed (DFID-02, DFID-03 still open); TC-F04-07, TC-F12-06 and TC-F13-07 written and passed; 11 alternative flows run through the API (level Integration).", "test_runs/report5_v2_run06.log"],
       ["02/12/2026", "2.4", "Test Runs", "M", "RUN-07 on main 471cffb1: the same 30 added cases, 28 passed, 2 failed (DFID-02, DFID-03 still open); test data updated for the proven institutional mailbox and the administrator assessment required since 471cffb1.", "test_runs/report5_v2_run07.log"],
       ["03/12/2026", "2.5", "Test Runs", "A", "RUN-08 on main 471cffb1: existing automated tests of the repository that check the business rules without a committed case (47 files); the mapping rule -> test is in Report 5, section 7.", "test_runs/report5_v2_run08.log"]]
for i, row in enumerate(roc):
    for j, v in enumerate(row):
        cv.cell(11 + i, 1 + j, v)

# ---------------- Test Cases
tc = wb["Test Cases"]
for r in range(6, 306):
    for c in range(1, 27):
        if c != 24:
            tc.cell(r, c).value = None
    tc.cell(r, 24).value = f'=IF(LEFT($A{r},3)<>"TC-","",IF(U{r}<>"",U{r},IF(R{r}<>"",R{r},IF(O{r}<>"",O{r},"Pending"))))'
r = 6
last_group = None
items = {}
for tid in order:
    c = cases[tid]
    cov, typ, lvl, tech, rel = item_of(tid)
    grp = c["group"] if c["group"] else c["wf"]
    if grp != last_group:
        tc.cell(r, 1, grp)
        r += 1
        last_group = grp
    vals = {1: tid, 2: c["desc"], 3: cov, 4: typ, 5: c["wf"], 6: lvl, 7: tech, 8: rel, 9: c["pre"], 10: c["proc"] + (f"\nTest file: {c['file']}" if c["file"] else ""),
            11: c["pre"],
            12: c["exp"], 13: "Manual" if c["auto"].lower().startswith("manual") else "Auto", 14: c["owner"], 26: c["note"]}
    for j, v in vals.items():
        tc.cell(r, j, v)
    for k, (v, d, t) in enumerate(c["rounds"][:3]):
        s = status(v)
        if s == "Pending" and k > 0:
            continue  # a later round that was never run stays empty, so the last real result counts
        if s:
            tc.cell(r, 15 + 3 * k, s)
            if s in ("Passed", "Failed"):
                tc.cell(r, 16 + 3 * k, d)
                tc.cell(r, 17 + 3 * k, t)
    if tid == "TC-N1":
        tc.cell(r, 25, "DFID-01")
    items.setdefault(cov, {"wf": c["wf"], "owner": c["owner"], "group": c["group"]})
    r += 1
    m3 = re.match(r"TC-(F\d\d)-03$", tid)
    if m3:
        for k, e in enumerate(EXTRA[m3.group(1)], 4):
            nid = f"TC-{m3.group(1)}-0{k}"
            vals = {1: nid, 2: e["desc"], 3: cov, 4: e["type"], 5: c["wf"], 6: e["level"], 7: e["tech"], 8: e["rel"], 9: e["pre"],
                    10: e["proc"], 11: e["data"], 12: e["exp"], 13: e["auto"], 14: c["owner"], 26: e["note"]}
            for j, v in vals.items():
                tc.cell(r, j, v)
            if e["run"]:
                tc.cell(r, 15, e["run"][0]); tc.cell(r, 16, e["run"][1]); tc.cell(r, 17, e["run"][2])
            if nid in NEW06:
                tc.cell(r, 15, "Passed"); tc.cell(r, 16, RUN06[0]); tc.cell(r, 17, RUN06[1]); tc.cell(r, 13, "Auto")
                note = "Run 01/12/2026 (RUN-06) on main 7e66d811, test file in branch test/report5-v2-cases; drafted with AI, reviewed against the code before the run"
                if nid in API_LEVEL_ALT:
                    tc.cell(r, 6, "Integration")
                    note += "; run through the API, so the level is Integration; the walk-through in the user interface is still to be done"
                tc.cell(r, 26, note)
            if nid in RESULTS:
                tc.cell(r, 15, RESULTS[nid]); tc.cell(r, 16, RUN05[0]); tc.cell(r, 17, RUN05[1])
                tc.cell(r, 13, "Auto")
                tc.cell(r, 26, RUN_NOTE.get(nid, "Run 30/11/2026 (RUN-05), test file in branch test/report5-v2-cases") + "; drafted with AI, reviewed against the code before the run")
                if nid in DEFECTS:
                    tc.cell(r, 25, DEFECTS[nid])
                tc.cell(r, 18, RESULTS[nid]); tc.cell(r, 19, RUN06[0]); tc.cell(r, 20, RUN06[1])
            NEW_IDS.append(nid)
            r += 1
print("test case rows to", r - 1, "new", len(NEW_IDS))

# ---------------- Commitment
cm = wb["Commitment"]
cm["D5"] = 79
proto = {col: cm[f"{col}12"].value for col in "FGHIJKLMN"}
for rr in range(12, 112):
    for col in "ABCDE":
        cm[f"{col}{rr}"] = None
    for col in "FGHIJKLMN":
        cm[f"{col}{rr}"] = None


def kind(i):
    return "Feature" if i.startswith("F-") else "Workflow" if i.startswith("WF-") else "Transition" if i.startswith("ST-") else "NFR"


def name(i):
    if i.startswith("F-"):
        g = items[i]["group"] or i
        return re.sub(r"^F-\d\d\s*", "", g)
    if i.startswith("WF-"):
        return f"{i} {WFNAME[i]}: end-to-end main scenario"
    if i.startswith("ST-"):
        return TRANS["ST" + i[3:]]
    return next(f"{v[0]} {v[1]}" for v in NFR.values() if v[0] == i)


ids = sorted(items, key=lambda i: ({"Feature": 0, "Workflow": 1, "Transition": 2, "NFR": 3}[kind(i)], i))
for k, i in enumerate(ids):
    rr = 12 + k
    cm[f"A{rr}"], cm[f"B{rr}"], cm[f"C{rr}"], cm[f"D{rr}"], cm[f"E{rr}"] = i, kind(i), name(i), items[i]["wf"], items[i]["owner"]
    for col, f in proto.items():
        cm[f"{col}{rr}"] = Translator(f, origin=f"{col}12").translate_formula(f"{col}{rr}")
print("commitment items", len(ids))

# ---------------- Demo Scenarios
ds = wb["Demo Scenarios"]
for rr in range(6, 66):
    for c in range(1, 11):
        ds.cell(rr, c).value = None
rr = 6
for n in range(1, 6):
    c = cases[f"TC-WF0{n}"]
    steps = c["proc"].split("\n")
    main = "\n".join(s for s in steps if "Exception" not in s)
    exc = "\n".join(s for s in steps if "Exception" in s) or "See the exception part of the expected result"
    m = re.split(r"\bException:\s*", c["exp"], maxsplit=1)
    exp_main = m[0].replace("Main:", "").strip()
    exp_exc = m[1].strip() if len(m) > 1 else ""
    for sid, typ, st, ex in ((f"DS-0{n}a", "Main", main, exp_main), (f"DS-0{n}b", "Exception", exc, exp_exc)):
        for j, v in enumerate([sid, f"WF-0{n}", typ, c["pre"], st, ex, c["owner"], "Pending", "", "Not run: staging is not provisioned (Report 5, section 1)"], 1):
            ds.cell(rr, j, v)
        rr += 1

# ---------------- Test Runs
tr = wb["Test Runs"]
tr["D4"] = "pnpm --filter backend test:report5 (committed cases); pnpm test (existing suites)"
runs = [["RUN-01", "09/11/2026", "test/report5-committed-cases (main a4b8c28 + committed tests)", "Developer machine, Docker PostgreSQL 16 + Redis 7", "Integration cases, round 1", 73, 72, 1, 0, "test_runs/report5_final.log", "Nguyen Duc Hoang"],
        ["RUN-02", "09/11/2026", "test/report5-committed-cases + DFID-01 fix", "Developer machine, Docker PostgreSQL 16 + Redis 7", "Integration cases, round 2 (after the DFID-01 fix)", 73, 73, 0, 0, "test_runs/report5_after_fix.log", "Nguyen Duc Hoang"],
        ["RUN-03", "09/11/2026", "test/report5-committed-cases + DFID-01 fix", "Developer machine (Vitest)", "Component (unit) cases UT01..UT22, workbook LumiGap_Report5_Unit_Test.xlsx", 127, 127, 0, 0, "test_runs/report5_after_fix.log", "Nguyen Duc Hoang"],
        ["RUN-04", "09/11/2026", "main a4b8c28", "Developer machine (Vitest, typecheck)", "Existing suites, not the committed cases", 4255, 4242, 13, 721, "test_runs/backend_a4b8c28.log, web_a4b8c28.log, ci_summary.log", "Nguyen Duc Hoang"],
        ["RUN-05", "30/11/2026", "test/report5-v2-cases (main af8ba020 + 16 added cases)", "Developer machine, Docker PostgreSQL 16 + Redis 7", "Added API cases of 30/11/2026 (TC-Fxx-05..07)", 16, 14, 2, 0, "test_runs/report5_v2_added.log", "Nguyen Duc Hoang (run with Claude Code)"],
        ["RUN-06", "01/12/2026", "test/report5-v2-cases (main 7e66d811 + 30 added cases)", "Developer machine, Docker PostgreSQL 16 + Redis 7", "All 30 added API cases (re-run of RUN-05 and 14 new)", 30, 28, 2, 0, "test_runs/report5_v2_run06.log", "Nguyen Duc Hoang (run with Claude Code)"],
        ["RUN-07", "02/12/2026", "main 471cffb1 (test cases merged through PR #154; test data updated for the new lecturer-verification rules)", "Developer machine, Docker PostgreSQL 16 + Redis 7", "All 30 added API cases", 30, 28, 2, 0, "test_runs/report5_v2_run07.log", "Nguyen Duc Hoang (run with Claude Code)"],
        ["RUN-08", "03/12/2026", "main 471cffb1", "Developer machine, Docker PostgreSQL 16 + Redis 7", "Existing repository tests mapped to business rules without a committed case (47 test files, not committed cases)", 779, 697, 62, 20, "test_runs/report5_v2_run08.log", "Nguyen Duc Hoang (run with Claude Code)"]]
for k, row in enumerate(runs):
    for j, v in enumerate(row, 1):
        tr.cell(6 + k, j, v)

# ---------------- Test Statistics (yellow cells)
ts = wb["Test Statistics"]
ts["D9"] = 1   # DFID-01 open on main
ts["D10"] = 1  # DFID-02 (Major, proposed; to be confirmed by the team)
counts = {}
for tid in order:
    cov, typ, *_ = item_of(tid)
    wf = cases[tid]["wf"]
    k = "F" if typ.startswith("Feature") else "E" if typ == "E2E workflow" else "S" if typ == "State transition" else None
    if k:
        counts[(wf, k)] = counts.get((wf, k), 0) + 1
for base, wf in zip([47, 52, 57, 62, 67], ["WF-01", "WF-02", "WF-03", "WF-04", "WF-05"]):
    ts[f"B{base}"] = wf
    for off, k in ((1, "F"), (2, "E"), (3, "S")):
        ts[f"C{base + off}"] = counts.get((wf, k), 0)
owners = sorted({cases[t]["owner"] for t in order})
for k in range(6):
    ts[f"B{76 + k}"] = owners[k] if k < len(owners) else None
print("owners", owners)
wb.save(OUT)
print("saved", OUT)
