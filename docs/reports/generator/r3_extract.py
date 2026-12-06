"""Extract FR sections, UC table, screens, BR table etc. from the dumped old R3 text into r3_data.json."""
import re, json

L = open("cur/LumiGap_Report3_v2.txt", encoding="utf8").read().split("\n")
frs = {}
cur = None
field = None
for line in L:
    m = re.match(r"^##### 3\.\d+\.\d+ (.+) \((FR-\d+)\)\s*$", line)
    if m:
        cur = {"title": m.group(1).strip(), "id": m.group(2), "trigger": "", "desc": "", "rules": [], "normal": [],
               "abnormal": [], "ac": [], "evidence": "", "data": []}
        frs[m.group(2)] = cur
        field = None
        continue
    if line.startswith("### ") or line.startswith("#### "):
        cur = None
        continue
    if cur is None:
        continue
    if line.startswith("Function trigger:"):
        cur["trigger"] = line.split(":", 1)[1].strip()
    elif line.startswith("Function description:"):
        cur["desc"] = line.split(":", 1)[1].strip()
    elif line.startswith("Business rules:"):
        field = "rules"
    elif line.startswith("Data and validation:"):
        field = "data"
    elif line.startswith("Normal cases:"):
        field = "normal"
    elif line.startswith("Abnormal cases:"):
        field = "abnormal"
    elif line.startswith("Acceptance criteria:"):
        field = "ac"
    elif line.startswith("Code evidence:"):
        cur["evidence"] = line.split(":", 1)[1].strip()
        field = None
    elif line.startswith("•") and field:
        cur[field].append(line.lstrip("• ").strip())
    elif line.startswith("Screen layout:") or line.startswith("Figure") or line.startswith("Function details:"):
        field = None if not line.startswith("Function details:") else field

for f in frs.values():
    d = f["desc"]
    m = re.search(r"Actors?: (.*?)\. Status: (\w+)", d)
    f["actors"] = m.group(1) if m else ""
    f["status"] = m.group(2) if m else ""
    f["summary"] = re.sub(r"^Actors?: .*?\. Status: \w+[^.]*\.\s*", "", d)


def table_after(header_start):
    out, on = [], False
    for line in L:
        if line.startswith(header_start):
            on = True
            continue
        if on:
            if line.startswith("[/TABLE]"):
                break
            out.append([c.strip() for c in line.strip().strip("|").split("|")])
    return out


ucs = table_after("| ID | Use Case | Actors |")
screens = table_after("| # | Feature | Screen | Description |")
auth = table_after("| Screen / Activity | Guest |")
nsf = table_after("| # | Feature | System Function | Description |")
brs = table_after("| ID | Rule Definition |")
ext = table_after("| Interface | Protocol and data | Direction |")
msgs = table_after("| # | Message code | Message Type |")
json.dump({"frs": frs, "ucs": ucs, "screens": screens, "auth": auth, "nsf": nsf, "brs": brs, "ext": ext, "msgs": msgs},
          open("r3_data.json", "w", encoding="utf8"), ensure_ascii=False, indent=1)
print(len(frs), "FRs;", len(ucs), "UCs;", len(screens), "screens;", len(auth), "auth rows;", len(nsf), "NS;", len(brs), "BRs;", len(ext), "ext;", len(msgs), "msgs")
from collections import Counter
print(Counter(f["status"] for f in frs.values()))
missing = [k for k, f in frs.items() if not f["ac"]]
print("no AC:", missing)
print(sorted(frs, key=lambda x: int(x[3:])) == ["FR-%02d" % i for i in range(1, 60)])
