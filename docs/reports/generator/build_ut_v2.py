"""Move the Unit Test workbook (old SEP490 .xls form) to SEP490_Report5_Unit_Test_v2.xlsx.
Every function sheet, test case and the round-1 results of 09/11/2026 are copied unchanged; only the layout changes."""
import copy
import xlrd
import openpyxl
from openpyxl.utils import get_column_letter

OLD = r"D:\K9\lumi-gap-docs\docs\reports\LumiGap_Report5_Unit_Test.xls"
TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report5_Unit_Test_v2.xlsx"
OUT = r"D:\K9\lumi-gap-docs\docs\reports\LumiGap_Report5_Unit_Test.xlsx"

old = xlrd.open_workbook(OLD)
wb = openpyxl.load_workbook(TPL)


def txt(v):
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return "" if v is None else str(v).strip()


# ---- function list of the old workbook
fsh = old.sheet_by_name("Functions")
hdr = [txt(x) for x in fsh.row_values(9)]
funcs = []
for r in range(10, fsh.nrows):
    v = fsh.row_values(r)
    if not txt(v[0]):
        continue
    funcs.append({"req": txt(v[1]), "cls": txt(v[2]), "name": txt(v[3]), "code": txt(v[4]), "sheet": txt(v[5]),
                  "desc": txt(v[6]), "pre": txt(v[7]), "file": txt(v[8])})
env = next(txt(fsh.cell_value(r, 1)) or txt(fsh.cell_value(r, 3)) for r in range(fsh.nrows) if txt(fsh.cell_value(r, 0)).startswith("Test Environment"))
stats_note = next(txt(x) for r in range(old.sheet_by_name("Statistics").nrows)
                  for x in old.sheet_by_name("Statistics").row_values(r)[1:2] if txt(old.sheet_by_name("Statistics").cell_value(r, 0)) == "Notes")

# ---- Cover
cv = wb["Cover"]
cv["B4"] = "LumiGap - An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers"
cv["F4"] = "LumiGap team"
cv["B5"] = "FA26SE004"
cv["F5"] = "03/12/2026"
cv["F6"] = "2.1"
cv["B7"] = "main a4b8c28 with the unit tests of branch test/report5-committed-cases (round 1, 09/11/2026)"
rows = [["26/10/2026", "1.0", "Whole document", "A", "Unit test plan: 22 functions, planned unit test cases.", "Review 2 Commitment (BM04), source code main ca8fe4d"],
        ["09/11/2026", "1.1", "Statistics, function sheets", "M", "Round 1: 127 unit test cases run with Vitest, all passed.", "Branch test/report5-committed-cases"],
        ["02/12/2026", "2.0", "Whole document", "M", "Moved to the SEP490 Unit Test workbook v2 template (Covers, test file and software version added); test cases and round-1 results unchanged.", "SEP490_Report5_Unit_Test_v2.xlsx"],
        ["03/12/2026", "2.1", "Functions", "M", "Test environment setup description filled in as in the SEP490 sample.", "SEP490_Report5_Unit_Test_Sample.xlsx"]]
for i, r in enumerate(rows):
    for j, v in enumerate(r):
        cv.cell(11 + i, 1 + j, v)

# ---- function sheets (copies of the template sheet Function1)
base = wb["Function1"]
for f in funcs:
    sh = old.sheet_by_name(f["sheet"])
    ws = wb.copy_worksheet(base)
    ws.title = f["sheet"]
    ws.sheet_view.showGridLines = base.sheet_view.showGridLines
    get = lambda r, c: txt(sh.cell_value(r, c)) if r < sh.nrows and c < sh.ncols else ""
    lab = {get(r, 0): r for r in range(sh.nrows) if get(r, 0)}
    ws["C2"] = f["code"]; ws["K2"] = f["name"]
    ws["C3"] = get(2, 2); ws["K3"] = get(2, 11)
    ws["C4"] = f["req"]
    ws["C5"] = f["file"]
    ws["C6"] = get(4, 2)
    # clear the template body (rows 12-44) and write the old condition and confirmation blocks
    for r in range(12, 45):
        for c in range(1, 21):
            ws.cell(r, c).value = None
    ws["A11"] = "Condition"; ws["B11"] = "Precondition"
    out = 12
    for r in range(lab["Condition"] + 1, lab["Confirm"]):
        ws.cell(out, 2, get(r, 1) or None); ws.cell(out, 4, get(r, 3) or None)
        for c in range(5, 20):
            if get(r, c):
                ws.cell(out, c + 1, get(r, c))
        out += 1
    for r in range(lab["Confirm"], lab["Result"]):
        if r == lab["Confirm"]:
            ws.cell(out, 1, "Confirm")
        b = get(r, 1)
        ws.cell(out, 2, ("Log / message" if b.lower().startswith("log") else b) or None); ws.cell(out, 4, get(r, 3) or None)
        for c in range(5, 20):
            if get(r, c):
                ws.cell(out, c + 1, get(r, c))
        out += 1
    ws.cell(out, 2, "State change"); ws.cell(out, 4, "Not applicable (pure function)" if "Test DB" not in f["pre"] else "See the test file")
    assert out <= 44, (f["sheet"], out)
    # result rows: type, passed/failed, executed date, defect id
    for k in range(4):
        for c in range(5, 20):
            v = get(lab["Result"] + k, c)
            ws.cell(45 + k, c + 1, v if v else None)
for n in ("Function1", "Function2", "Example"):
    del wb[n]

# ---- Functions sheet
fs = wb["Functions"]
fs["D6"] = env or "1. Node.js 20 or later, TypeScript" + chr(10) + "2. Vitest 2.1.9, run with pnpm --filter backend test" + chr(10) + "3. No database: the rule functions are pure or their dependencies are mocked as written in each sheet"
style_row = [copy.copy(fs.cell(10, c)._style) for c in range(1, 9)]
for i, f in enumerate(funcs):
    r = 10 + i
    vals = [i + 1, f"='{f['sheet']}'!C4", f["cls"], f"='{f['sheet']}'!K2", f"='{f['sheet']}'!C2", f["sheet"], f["desc"], f["pre"]]
    for c, v in enumerate(vals, 1):
        cell = fs.cell(r, c, v); cell._style = copy.copy(style_row[c - 1])
    fs.cell(r, 6).hyperlink = f"#'{f['sheet']}'!A1"

# ---- Statistics sheet
st = wb["Statistics"]
st["B6"] = stats_note
srow = [copy.copy(st.cell(11, c)._style) for c in range(1, 10)]
labels = {r: [st.cell(r, c).value for c in range(1, 10)] for r in range(13, 21)}
lstyle = {r: [copy.copy(st.cell(r, c)._style) for c in range(1, 10)] for r in range(13, 21)}
for r in range(11, 21):
    for c in range(1, 10):
        st.cell(r, c).value = None
n = len(funcs)
for i, f in enumerate(funcs):
    r = 11 + i; s = f["sheet"]
    vals = [i + 1, f"='{s}'!C2", f"='{s}'!A8", f"='{s}'!C8", f"='{s}'!F8", f"='{s}'!K8", f"='{s}'!L8", f"='{s}'!M8", f"='{s}'!N8"]
    for c, v in enumerate(vals, 1):
        cell = st.cell(r, c, v); cell._style = copy.copy(srow[c - 1])
last = 10 + n
shift = last + 2 - 14  # template sub total is on row 14
for r in range(13, 21):
    for c in range(1, 10):
        v = labels[r][c - 1]
        if isinstance(v, str):
            v = v.replace("C11:C13", f"C11:C{last}").replace("D11:D13", f"D11:D{last}").replace("E11:E13", f"E11:E{last}") \
                 .replace("F11:F13", f"F11:F{last}").replace("G11:G13", f"G11:G{last}").replace("H11:H13", f"H11:H{last}").replace("I11:I13", f"I11:I{last}")
            for col in "CDEFGHI":
                v = v.replace(f"{col}14", f"{col}{14 + shift}")
        cell = st.cell(r + shift, c, v); cell._style = copy.copy(lstyle[r][c - 1])
wb.active = wb.sheetnames.index("Cover")
wb.save(OUT)
print("saved", OUT, "functions", n)
